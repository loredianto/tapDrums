import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { LAYOUT, STRIKES } from '../layout.js';
import { canvasTexture, normalTexture, prng } from './util.js';

// Live hits: the sound is immediate, the stick needs this long to reach the drum.
export const LIVE_DELAY = 0.022;

const STICK = { length: 0.406, front: 0.270, radius: 0.0072 };
const FOREARM = 0.27;
const UPPER_ARM = 0.30;

// Everything about an arm is computed for the right side; the left arm lives in a mirrored group.
// Hand space: wrist at the origin, fingers towards -Z, back of the hand towards +Y, thumb towards -X.
const GRIP = new THREE.Vector3(-0.030, -0.040, -0.098);
const GRIP_DIR = new THREE.Vector3(-0.42, -0.10, -1).normalize();
// Flexion in degrees: metacarpal joint, middle joint, last joint, sideways spread.
const FINGERS = {
  index: [38, 66, 32, -3],
  middle: [54, 74, 38, 0],
  ring: [60, 78, 40, 3],
  pinky: [62, 74, 38, 6],
};

const V = () => new THREE.Vector3();
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const UP = new THREE.Vector3(0, 1, 0);

/** Rotation that carries the (dir, up) frame onto the world: `dir` becomes -Z of the frame. */
function frame(dir, up, out) {
  const z = dir.clone().negate().normalize();
  const x = V().crossVectors(up, z).normalize();
  return out.makeBasis(x, V().crossVectors(z, x), z);
}
const GRIP_INV = frame(GRIP_DIR, UP, new THREE.Matrix4()).transpose();

/** Hand position and stick direction at the instant of impact, in right-arm space (x mirrored for the left). */
function impactPose(piece, side) {
  const { on, at } = STRIKES[piece];
  const { pos, tilt } = LAYOUT[on];
  const rot = new THREE.Euler(tilt[0], 0, -tilt[1]);
  const target = new THREE.Vector3(at[0], 0, at[1]).applyEuler(rot).add(V().fromArray(pos));
  const normal = new THREE.Vector3(0, 1, 0).applyEuler(rot);
  target.x *= side;
  normal.x *= side;

  // From the shoulder to the target, then turned inwards as in a matched grip.
  const dir = target.clone().sub(new THREE.Vector3(0.20, target.y, 0.38)).normalize();
  dir.applyAxisAngle(UP, piece.startsWith('ride') || piece.startsWith('crash') ? 0.22 : 0.42);
  dir.projectOnPlane(normal).normalize();
  const crash = piece.startsWith('crash');
  dir.addScaledVector(normal, crash ? -0.42 : -0.17).normalize();
  const reach = STICK.front - (crash ? 0.05 : 0); // crashes are hit with the shoulder of the stick
  const grip = target.clone().addScaledVector(dir, -reach).addScaledVector(normal, STICK.radius);
  return { grip, dir, french: piece.startsWith('ride') ? 0.75 : 0.28 };
}

/** Motion of one hand: a list of strikes, evaluated at any time t. */
class Track {
  constructor(side, home) {
    this.side = side;
    this.poses = {};
    for (const piece of Object.keys(STRIKES)) this.poses[piece] = impactPose(piece, side);
    this.home = this.poses[home];
    this.events = [];
    this.grip = V();
    this.dir = V();
    this.french = 0.28;
    this.lift = 0;
    this._side = V();
  }

  strike(piece, velocity, t) {
    this.sample(t);
    // Keep only what is still useful, then whip from wherever the hand is now.
    this.events = this.events.filter((e) => e.t <= t).slice(-1);
    this.events.push({
      t: t + LIVE_DELAY, start: t, piece, v: velocity,
      from: { grip: this.grip.clone(), dir: this.dir.clone() },
    });
  }

  sample(t) {
    let i = this.events.length - 1;
    while (i >= 0 && this.events[i].t > t) i--;
    const prev = this.events[i];
    const next = this.events[i + 1];
    const a = prev ? this.poses[prev.piece] : this.home;
    const t0 = prev ? prev.t : -10;
    const { grip, dir } = this;

    if (next?.from) {
      const b = this.poses[next.piece];
      const k = clamp01((t - next.start) / (next.t - next.start));
      grip.lerpVectors(next.from.grip, b.grip, k * (2 - k));
      dir.lerpVectors(next.from.dir, b.dir, k * k).normalize();
      this.french = b.french;
      this.lift = 0;
      return;
    }

    const up = 1 - Math.exp(-(t - t0) / 0.045);
    const sway = Math.sin(t * 1.7 + this.side) * 0.03 + Math.sin(t * 2.9) * 0.015;
    let b, mix, angle;
    if (next) {
      const gap = next.t - t0;
      b = this.poses[next.piece];
      mix = smooth(Math.max(t0 + Math.min(0.03, gap * 0.1), next.t - 0.4), next.t - Math.min(0.035, gap * 0.2), t);
      const k = clamp01((next.t - t) / Math.min(0.13, gap * 0.5)); // time to impact
      const down = 1 - (1 - k) * (1 - k); // fastest exactly at the impact
      angle = (0.30 + 0.85 * next.v) * Math.min(1, 0.25 + gap / 0.4) * up * down;
    } else {
      b = this.home;
      mix = smooth(t0 + 0.45, t0 + 1.3, t);
      angle = (0.40 + sway) * up;
    }

    grip.lerpVectors(a.grip, b.grip, mix);
    const travel = a.grip.distanceTo(b.grip);
    grip.y += 4 * mix * (1 - mix) * travel * 0.22 + angle * 0.075 + sway * 0.06;
    grip.z += angle * 0.035;
    dir.lerpVectors(a.dir, b.dir, mix).normalize();
    this._side.crossVectors(dir, UP).normalize();
    dir.applyAxisAngle(this._side, angle);
    this.french = a.french + (b.french - a.french) * mix;
    this.lift = angle;
  }
}

/** Elliptical limb along -Z. rings = [[position 0..1, half width, half height], ...]. `folds` wrinkles the cloth. */
function limb(length, rings, seg = 28, steps = 26, folds = 0) {
  if (folds) { seg = 56; steps = 72; }
  const pos = [], uv = [], idx = [];
  const radius = (u, k) => {
    let i = 0;
    while (i < rings.length - 2 && rings[i + 1][0] < u) i++;
    const [u0] = rings[i], [u1] = rings[i + 1];
    return THREE.MathUtils.lerp(rings[i][k], rings[i + 1][k], smooth(u0, u1, u));
  };
  for (let s = 0; s <= steps; s++) {
    const u = s / steps;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2 + Math.PI; // seam underneath
      const z = u * length * 60;
      const wrinkle = Math.sin(z + 2.1 * Math.sin(a * 2 + z * 0.13)) * (0.6 + 0.4 * Math.sin(a * 3 - z * 0.31))
        + 0.5 * Math.sin(z * 1.9 - 3 * Math.cos(a) + 1.3);
      const k = 1 + folds * wrinkle * Math.sin(Math.PI * Math.min(1, u * 1.02));
      pos.push(Math.sin(a) * radius(u, 1) * k, Math.cos(a) * radius(u, 2) * k, -u * length);
      uv.push(i / seg, u);
      if (s < steps && i < seg) {
        const p = s * (seg + 1) + i;
        idx.push(p, p + 1, p + seg + 1, p + 1, p + seg + 2, p + seg + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stickGeometry() {
  // Butt, shaft, shoulder taper, neck and acorn tip; built along -Z with the grip point at the origin.
  const L = STICK.length, r = STICK.radius, back = L - STICK.front;
  const profile = [
    [0, 0], [r * 0.7, 0.001], [r * 0.97, 0.006], [r, 0.014], [r, L * 0.70], [r * 0.86, L * 0.80],
    [r * 0.62, L * 0.90], [r * 0.42, L * 0.955], [r * 0.40, L * 0.964], [r * 0.60, L * 0.972],
    [r * 0.70, L * 0.981], [r * 0.58, L * 0.992], [r * 0.28, L * 0.999], [0, L],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(profile, 20).rotateX(-Math.PI / 2).translate(0, 0, back);
}

function materials() {
  const rand = prng(7);
  const blotches = (ctx, w, h, n, colors, r0, r1, alpha) => {
    for (let i = 0; i < n; i++) {
      const x = rand() * w, y = rand() * h, r = r0 + rand() * (r1 - r0);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const c = colors[(rand() * colors.length) | 0];
      g.addColorStop(0, `rgba(${c},${alpha})`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  };
  const skinBase = (ctx, w, h) => {
    ctx.fillStyle = '#a56f50';
    ctx.fillRect(0, 0, w, h);
    blotches(ctx, w, h, 260, ['176,92,70', '150,84,60', '196,140,108', '122,70,54'], 10, 70, 0.18);
    ctx.fillStyle = 'rgba(96,52,38,.35)';
    for (let i = 0; i < 240; i++) ctx.fillRect(rand() * w, rand() * h, 1.2, 1.2);
  };
  const pores = normalTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const c = 90 + rand() * 80;
      ctx.fillStyle = `rgba(${c},${c},${c},.5)`;
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 1 + rand() * 3, 0.8 + rand(), rand() * 3, 0, 7);
      ctx.fill();
    }
  }, 1.1, { repeat: [2, 2] });
  const skin = (map) => new THREE.MeshPhysicalMaterial({
    map, normalMap: pores, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.52,
    // A red sheen stands in for light scattering under the skin.
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.7, 0.16, 0.08), vertexColors: true,
  });

  const tattoo = canvasTexture(1024, 1024, (ctx, w, h) => {
    skinBase(ctx, w, h);
    ctx.strokeStyle = ctx.fillStyle = 'rgba(22,24,32,.88)';
    ctx.lineJoin = 'miter';
    for (const [y, t] of [[0.30, 26], [0.345, 8], [0.93, 18]]) ctx.fillRect(0, y * h, w, t);
    for (let row = 0; row < 6; row++) { // interlocking blades
      for (let i = 0; i < 8; i++) {
        const x = (i + (row % 2) / 2) * (w / 8), y = (0.42 + row * 0.082) * h, s = 62;
        ctx.beginPath();
        ctx.moveTo(x, y - s);
        ctx.quadraticCurveTo(x + s * 0.25, y - 6, x + s, y);
        ctx.quadraticCurveTo(x + s * 0.2, y + 8, x, y + s);
        ctx.quadraticCurveTo(x - s * 0.2, y + 8, x - s, y);
        ctx.quadraticCurveTo(x - s * 0.25, y - 6, x, y - s);
        if ((row + i) % 3) ctx.fill(); else { ctx.lineWidth = 6; ctx.stroke(); }
      }
    }
  });
  const weave = (scale) => normalTexture(256, 256, (ctx, w, h) => {
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const c = ((x + y) / 4) % 4 < 2 ? 170 : 80;
        ctx.fillStyle = `rgb(${c},${c},${c})`;
        ctx.fillRect(x, y, 4, 4);
      }
    }
  }, 1.4, { repeat: scale });
  const cloth = (color, roughness, repeat) => new THREE.MeshStandardMaterial({
    color, roughness, normalMap: weave(repeat), normalScale: new THREE.Vector2(0.3, 0.3),
  });
  const wood = (base, line) => canvasTexture(256, 1024, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(${line},${0.08 + rand() * 0.2})`;
      ctx.lineWidth = 0.6 + rand() * 2;
      const x = rand() * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + 12, h * 0.3, x - 12, h * 0.6, x + 6, h);
      ctx.stroke();
    }
  });
  const stick = (base, line) => new THREE.MeshPhysicalMaterial({
    map: wood(base, line), roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35,
  });
  return {
    skin: skin(canvasTexture(512, 512, skinBase)), inked: skin(tattoo),
    denim: cloth(0x27364f, 0.86, [10, 14]), black: cloth(0x0c0c0f, 0.8, [10, 14]),
    navy: cloth(0x141a2c, 0.7, [12, 16]), shirt: cloth(0xbdb8ac, 0.75, [14, 18]),
    towel: cloth(0x9e1d18, 0.95, [5, 2]),
    leather: new THREE.MeshStandardMaterial({ color: 0x0b0a0a, roughness: 0.42 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xcfd3da, metalness: 1, roughness: 0.22 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a950, metalness: 1, roughness: 0.2 }),
    dial: new THREE.MeshStandardMaterial({ color: 0xf2ead6, roughness: 0.25 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.7 }),
    hickory: stick('#d9b583', '120,76,34'), dark: stick('#1b1716', '80,70,66'), maple: stick('#e6c99a', '150,104,56'),
  };
}

/** What each style wears between the elbow and the wrist. `u` runs from the elbow (0) to the wrist (1). */
function outfit(M) {
  const g = { rock: new THREE.Group(), metal: new THREE.Group(), jazz: new THREE.Group() };
  const add = (group, geometry, material, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.z = z;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const band = (length, w, h, bulge) => limb(length, [
    [0, w * 0.9, h * 0.9], [0.12, w, h], [0.5, w + bulge, h + bulge], [0.88, w, h], [1, w * 0.9, h * 0.9]], 36, 14);
  const wristAt = (u) => -FOREARM * u;

  // Rock: rolled denim and a towelling sweatband.
  add(g.rock, limb(0.17, [[0, 0.058, 0.057], [0.7, 0.0565, 0.053], [1, 0.0555, 0.051]], 0, 0, 0.022), M.denim, 0.05);
  add(g.rock, band(0.040, 0.0580, 0.0535, 0.0025), M.denim, -0.09);
  add(g.rock, band(0.058, 0.0355, 0.0300, 0.0045), M.towel, wristAt(0.80));

  // Metal: bare tattooed arm, studded leather cuff.
  const cuff = add(g.metal, band(0.046, 0.0355, 0.0295, 0.0015), M.leather, wristAt(0.82));
  const stud = new THREE.ConeGeometry(0.0048, 0.010, 4);
  const studs = new THREE.InstancedMesh(stud, M.metal, 28);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < 28; i++) {
    const a = ((i % 14) / 14) * Math.PI * 2 + (i < 14 ? 0 : Math.PI / 14);
    const n = new THREE.Vector3(Math.sin(a), Math.cos(a), 0);
    m.compose(new THREE.Vector3(n.x * 0.0395, n.y * 0.0335, i < 14 ? -0.014 : -0.032),
      q.setFromUnitVectors(UP, n), new THREE.Vector3(1, 1, 1));
    studs.setMatrixAt(i, m);
  }
  studs.castShadow = true;
  cuff.add(studs);

  // Jazz: midnight-blue jacket with a shirt cuff showing; the watch on the left wrist is added by the caller.
  add(g.jazz, limb(0.245, [[0, 0.061, 0.060], [0.3, 0.0595, 0.056], [0.7, 0.054, 0.049], [1, 0.0485, 0.0425]], 0, 0, 0.016), M.navy, 0.05);
  add(g.jazz, band(0.050, 0.0385, 0.0335, 0.0008), M.shirt, wristAt(0.70));
  return g;
}

function watch(M) {
  const g = new THREE.Group();
  const add = (geo, mat, y, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.rotation.x = rx;
    m.castShadow = true;
    g.add(m);
  };
  add(new THREE.CylinderGeometry(0.0185, 0.0195, 0.008, 40), M.gold, 0.030);
  add(new THREE.CylinderGeometry(0.0160, 0.0160, 0.0086, 40), M.dial, 0.030);
  add(new THREE.BoxGeometry(0.0012, 0.0004, 0.012), M.leather, 0.0345);
  add(limb(0.018, [[0, 0.0345, 0.0290], [1, 0.0345, 0.0290]], 40, 2).translate(0, 0, 0.009), M.leather, 0);
  g.position.z = -FOREARM * 1.005;
  return g;
}

/** Vertex colours: flushed knuckles and finger tips, and a base white for every other skin mesh. */
function flush(geometry, joints = []) {
  const p = geometry.attributes.position;
  const colors = new Float32Array(p.count * 3).fill(1);
  const v = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let near = 0;
    for (const [joint, size] of joints) near = Math.max(near, Math.exp(-((v.distanceTo(joint) / size) ** 2)));
    colors[i * 3] = 1 - near * 0.06;
    colors[i * 3 + 1] = 1 - near * 0.30;
    colors[i * 3 + 2] = 1 - near * 0.30;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function buildHand(gltfScene, material) {
  const root = clone(gltfScene);
  root.updateMatrixWorld(true);
  const bone = (n) => root.getObjectByName(n);
  const wrist = bone('wrist');
  root.traverse((o) => {
    if (!o.isSkinnedMesh || o.geometry.attributes.color) return;
    const joints = [];
    for (const f of Object.keys(FINGERS)) {
      for (const [name, size] of [['phalanx-proximal', 0.013], ['phalanx-intermediate', 0.010], ['phalanx-distal', 0.008], ['tip', 0.010]]) {
        joints.push([bone(`${f}-finger-${name}`).getWorldPosition(V()), size]);
      }
    }
    joints.push([bone('thumb-phalanx-distal').getWorldPosition(V()), 0.011], [bone('thumb-tip').getWorldPosition(V()), 0.011]);
    flush(o.geometry, joints);
  });
  // The file stores the joints as siblings: rebuild the chain so that fingers can bend.
  const chain = (names) => names.reduce((parent, name) => { parent.attach(bone(name)); return bone(name); }, wrist);
  chain(['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip']);
  const rad = Math.PI / 180;
  for (const [finger, [a, b, c, spread]] of Object.entries(FINGERS)) {
    const p = `${finger}-finger-`;
    chain([`${p}metacarpal`, `${p}phalanx-proximal`, `${p}phalanx-intermediate`, `${p}phalanx-distal`, `${p}tip`]);
    bone(`${p}phalanx-proximal`).rotateY(-spread * rad).rotateX(-a * rad);
    bone(`${p}phalanx-intermediate`).rotateX(-b * rad);
    bone(`${p}phalanx-distal`).rotateX(-c * rad);
  }
  // Thumb pressed along the side of the stick.
  bone('thumb-metacarpal').rotateX(-10 * rad).rotateY(-6 * rad);
  bone('thumb-phalanx-proximal').rotateX(-14 * rad);
  bone('thumb-phalanx-distal').rotateX(-22 * rad);

  const inv = wrist.matrixWorld.clone().invert();
  const holder = new THREE.Group();
  root.applyMatrix4(inv);
  holder.add(root);
  root.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.material = material;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      holder.skin = o;
    }
  });
  return holder;
}

class Arm {
  constructor(side, gltfScene, M, home) {
    this.group = new THREE.Group();
    this.group.scale.x = side; // mirrors the whole arm for the left side
    this.track = new Track(side, home);
    this.spread = 0; // moves the shoulders apart, out of a tall frame
    this.hand = buildHand(gltfScene, M.skin);

    this.stick = new THREE.Mesh(stickGeometry(), M.hickory);
    this.stick.castShadow = this.stick.receiveShadow = true;
    this.stick.position.copy(GRIP);
    this.stick.quaternion.setFromRotationMatrix(frame(GRIP_DIR, UP, new THREE.Matrix4()));
    this.hand.add(this.stick);

    this.fore = new THREE.Group();
    this.skin = new THREE.Mesh(flush(limb(FOREARM + 0.012, [
      [0, 0.050, 0.048], [0.22, 0.0525, 0.047], [0.5, 0.045, 0.040], [0.78, 0.0335, 0.0275], [0.93, 0.0290, 0.0225], [1, 0.0285, 0.0215]])), M.skin);
    this.skin.castShadow = this.skin.receiveShadow = true;
    this.clothes = outfit(M);
    if (side < 0) this.clothes.jazz.add(watch(M));
    this.fore.add(this.skin, ...Object.values(this.clothes));

    this.upper = new THREE.Mesh(limb(UPPER_ARM + 0.40, [[0, 0.074, 0.074], [0.6, 0.064, 0.064], [1, 0.057, 0.057]], 0, 0, 0.020).translate(0, 0, 0.35), M.denim);
    this.upper.castShadow = true;
    this.group.add(this.hand, this.fore, this.upper);

    this.up = V(); this.wrist = V(); this.elbow = V(); this.shoulder = V(); this.axis = V(); this.pole = V();
    this.m = new THREE.Matrix4();
  }

  update(t) {
    const { track, up, wrist, elbow, shoulder, axis, pole, m } = this;
    track.sample(t);

    up.set(track.french, 1, 0.15).normalize();
    this.hand.quaternion.setFromRotationMatrix(frame(track.dir, up, m).multiply(GRIP_INV));
    wrist.copy(GRIP).applyQuaternion(this.hand.quaternion).negate().add(track.grip);
    this.hand.position.copy(wrist);

    // Two-bone IK. The shoulder leans forward when the target is out of reach.
    shoulder.set(0.24 + this.spread, 1.08 + track.lift * 0.02, 0.46);
    axis.subVectors(wrist, shoulder);
    const reach = (FOREARM + UPPER_ARM) * 0.97;
    let dist = axis.length();
    axis.divideScalar(dist);
    if (dist > reach) { shoulder.copy(wrist).addScaledVector(axis, -reach); dist = reach; }
    const along = (UPPER_ARM ** 2 - FOREARM ** 2 + dist ** 2) / (2 * dist);
    const height = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2));
    pole.set(0.55, -1, 0.30).projectOnPlane(axis).normalize(); // elbows out and down
    elbow.copy(shoulder).addScaledVector(axis, along).addScaledVector(pole, height);

    this.fore.position.copy(elbow);
    axis.subVectors(wrist, elbow);
    up.set(0, 1, 0).applyQuaternion(this.hand.quaternion);
    this.fore.quaternion.setFromRotationMatrix(frame(axis, up, m));
    this.upper.position.copy(shoulder);
    axis.subVectors(elbow, shoulder);
    this.upper.quaternion.setFromRotationMatrix(frame(axis, UP, m));
  }

  setStyle(style, M) {
    for (const [name, g] of Object.entries(this.clothes)) g.visible = name === style;
    this.skin.material = style === 'metal' ? M.inked : M.skin;
    this.stick.material = { rock: M.hickory, metal: M.dark, jazz: M.maple }[style];
    this.upper.material = { rock: M.denim, metal: M.black, jazz: M.navy }[style];
  }
}

/** Thigh, shin and shoe; the foot follows the pedal. */
class Leg {
  constructor(side, M) {
    this.side = side;
    this.hits = [];
    this.group = new THREE.Group();
    const mesh = (g, m) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = o.receiveShadow = true;
      this.group.add(o);
      return o;
    };
    this.thigh = mesh(limb(0.50, [[0, 0.098, 0.092], [0.5, 0.085, 0.080], [0.85, 0.070, 0.068], [0.95, 0.066, 0.064], [1, 0.03, 0.03]], 0, 0, 0.014), M.denim);
    this.shin = mesh(limb(0.44, [[0, 0.045, 0.045], [0.06, 0.066, 0.066], [0.35, 0.066, 0.068], [0.85, 0.058, 0.062], [1, 0.060, 0.066]], 0, 0, 0.018), M.denim);
    this.shoe = new THREE.Group();
    const body = new THREE.Mesh(limb(0.27, [[0, 0.028, 0.03], [0.08, 0.040, 0.050], [0.35, 0.042, 0.046], [0.72, 0.050, 0.032], [0.92, 0.042, 0.026], [1, 0.02, 0.014]]), M.black);
    const sole = new THREE.Mesh(limb(0.285, [[0, 0.03, 0.010], [0.1, 0.042, 0.013], [0.7, 0.053, 0.013], [0.93, 0.044, 0.013], [1, 0.02, 0.010]]), M.rubber);
    body.position.set(0, 0.035, 0.07);
    sole.position.set(0, 0.0, 0.075);
    body.castShadow = sole.castShadow = true;
    this.shoe.add(body, sole);
    this.group.add(this.shoe);
    this.ankle = V(); this.knee = V(); this.hip = V(); this.axis = V();
    this.m = new THREE.Matrix4();
    this.pedal = V();
  }

  setStyle(style, M) {
    const cloth = { rock: M.denim, metal: M.black, jazz: M.navy }[style];
    this.thigh.material = this.shin.material = cloth;
    // Second pedal for metal, hi-hat pedal otherwise.
    if (this.side > 0) this.pedal.set(style === 'metal' ? 0.17 : 0.10, 0.055, -0.10);
    else if (style === 'metal') this.pedal.set(-0.05, 0.055, -0.10);
    else this.pedal.set(-0.50, 0.055, -0.02);
  }

  update(t) {
    let press = 0;
    for (const h of this.hits) {
      const d = t - h;
      if (d < -0.09 || d > 0.4) continue;
      // Lifts just before the stroke, presses at the impact, then relaxes.
      press += d < 0 ? -Math.sin((d / -0.09) * Math.PI) * 0.7 : Math.exp(-d / 0.07);
    }
    const { ankle, knee, hip, axis, m, pedal } = this;
    ankle.copy(pedal);
    ankle.y += 0.055 - press * 0.022;
    hip.set(this.side * 0.11, 0.56, 0.44);
    knee.set(this.side > 0 ? pedal.x * 0.4 + 0.20 : pedal.x * 0.5 - 0.17, 0.545 - press * 0.014, -0.02);
    this.thigh.position.copy(hip);
    this.thigh.quaternion.setFromRotationMatrix(frame(axis.subVectors(knee, hip), UP, m));
    this.thigh.scale.z = axis.length() / 0.47;
    this.shin.position.copy(knee);
    this.shin.quaternion.setFromRotationMatrix(frame(axis.subVectors(ankle, knee), this._up ??= new THREE.Vector3(0, 0, -1), m));
    this.shin.scale.z = axis.length() / 0.44;
    this.shoe.position.copy(ankle).setY(ankle.y - 0.045);
    this.shoe.rotation.x = 0.16 - press * 0.12;
  }
}

/** Arms, hands, sticks and legs of the player. */
export async function createDrummer(handUrl) {
  const gltf = await new GLTFLoader().loadAsync(handUrl);
  const M = materials();
  const arms = { L: new Arm(-1, gltf.scene, M, 'snare'), R: new Arm(1, gltf.scene, M, 'ride') };
  const legs = { L: new Leg(-1, M), R: new Leg(1, M) };
  const group = new THREE.Group();
  group.add(arms.L.group, arms.R.group, legs.L.group, legs.R.group);

  return {
    group,
    setStyle(style) {
      for (const part of [arms.L, arms.R, legs.L, legs.R]) part.setStyle(style, M);
    },
    setSpread(x) { arms.L.spread = arms.R.spread = x; },
    /** Live hit at time t. Returns when the stick (or the beater) lands. */
    strike(piece, hand, velocity, t) {
      if (piece === 'kick') {
        const { hits } = legs[hand];
        hits.push(t + LIVE_DELAY);
        if (hits.length > 6) hits.shift();
      } else {
        arms[hand].track.strike(piece, velocity, t);
      }
      return t + LIVE_DELAY;
    },
    /** Known future: hands anticipate every hit. `events` = sorted [{ t, piece, hand, velocity }]. */
    setScore(events) {
      for (const side of ['L', 'R']) {
        const mine = events.filter((e) => e.hand === side);
        arms[side].track.events = mine.filter((e) => e.piece !== 'kick').map((e) => ({ t: e.t, piece: e.piece, v: e.velocity }));
        legs[side].hits = mine.filter((e) => e.piece === 'kick').map((e) => e.t);
      }
    },
    update(t) {
      arms.L.update(t);
      arms.R.update(t);
      legs.L.update(t);
      legs.R.update(t);
    },
  };
}
