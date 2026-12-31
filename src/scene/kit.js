import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT, STRIKES } from '../layout.js';
import { Batch, canvasTexture, normalTexture, prng } from './util.js';

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

// Geometry is built once with these placeholders; setStyle swaps in the real material of each role.
const ROLE = Object.fromEntries(['lacquer', 'snare', 'hoop', 'chrome', 'dark', 'felt', 'head', 'kickHead', 'cymbal']
  .map((name) => [name, new THREE.MeshBasicMaterial({ name })]));

// ---------------------------------------------------------------- textures

const noiseDots = (ctx, w, h, n, seed, style) => {
  const rand = prng(seed);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = style(rand);
    const s = 0.6 + rand() * 1.8;
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
};

/** Coated drum head: planar map, worn where the sticks land. */
function headTexture({ base, worn, dot, patch, seed }) {
  return canvasTexture(1024, 1024, (ctx, w) => {
    const c = w / 2, rand = prng(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, w);
    for (let i = 0; i < 60; i++) { // uneven coating
      const x = rand() * w, y = rand() * w, r = 60 + rand() * 170;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rand() < 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(90,70,50,.05)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const g = ctx.createRadialGradient(c, c, 10, c, c, w * 0.27);
    g.addColorStop(0, worn);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
    if (dot) {
      ctx.fillStyle = '#141519';
      ctx.beginPath(); ctx.arc(c, c, w * 0.17, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(120,125,135,.5)'; ctx.lineWidth = 3; ctx.stroke();
    }
    if (patch) for (const dx of patch) {
      ctx.fillStyle = '#17181b';
      ctx.beginPath(); ctx.arc(c + dx * w, c, w * 0.075, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(150,150,155,.4)'; ctx.lineWidth = 3; ctx.stroke();
    }
    // Stick marks: short scuffs, denser near the centre.
    for (let i = 0; i < 150; i++) {
      const a = rand() * TAU, r = w * 0.3 * Math.sqrt(rand()) * rand();
      ctx.save();
      ctx.translate(c + Math.cos(a) * r, c + Math.sin(a) * r);
      ctx.rotate(-0.6 + rand() * 1.2 + (rand() < 0.5 ? Math.PI / 2 : 0));
      ctx.fillStyle = dot && r < w * 0.17 ? `rgba(190,190,200,${0.05 + rand() * 0.12})` : `rgba(70,62,55,${0.04 + rand() * 0.1})`;
      ctx.beginPath(); ctx.ellipse(0, 0, 5 + rand() * 13, 1.5 + rand() * 3, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }
    noiseDots(ctx, w, w, 9000, seed + 1, (r) => (r() < 0.5 ? 'rgba(255,255,255,.10)' : 'rgba(40,35,30,.07)'));
    // Shadow of the bearing edge.
    const e = ctx.createRadialGradient(c, c, w * 0.44, c, c, w * 0.5);
    e.addColorStop(0, 'rgba(0,0,0,0)');
    e.addColorStop(1, 'rgba(0,0,0,.42)');
    ctx.fillStyle = e;
    ctx.fillRect(0, 0, w, w);
  });
}

const sparkle = () => canvasTexture(1024, 512, (ctx, w, h) => {
  ctx.fillStyle = '#8c0d17';
  ctx.fillRect(0, 0, w, h);
  noiseDots(ctx, w, h, 34000, 5, (r) => {
    const k = r();
    return k < 0.55 ? `rgba(50,0,6,${0.3 + r() * 0.5})` : k < 0.94 ? `rgba(230,44,40,${0.2 + r() * 0.5})` : `rgba(255,190,150,${0.4 + r() * 0.6})`;
  });
}, { repeat: [3, 1] });

const carbon = () => canvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#0c0d11';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const g = ctx.createLinearGradient(x * 16, y * 16, x * 16 + 16, y * 16 + 16);
    const on = (x + y) % 4 < 2;
    g.addColorStop(0, on ? '#262932' : '#0a0b0e');
    g.addColorStop(1, on ? '#15171d' : '#101218');
    ctx.fillStyle = g;
    ctx.fillRect(x * 16, y * 16, 16, 16);
  }
}, { repeat: [18, 5] });

const maple = () => canvasTexture(1024, 1024, (ctx, w, h) => {
  const rand = prng(77);
  ctx.fillStyle = '#c9873f';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 620; i++) { // long wavy grain
    const y0 = rand() * h, amp = 2 + rand() * 9, ph = rand() * TAU, light = rand() < 0.45;
    ctx.strokeStyle = light ? `rgba(244,196,120,${0.08 + rand() * 0.2})` : `rgba(98,48,14,${0.06 + rand() * 0.2})`;
    ctx.lineWidth = 0.7 + rand() * 2.6;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y0 + Math.sin((x / w) * TAU + ph) * amp + Math.sin((x / w) * TAU * 3 + ph) * amp * 0.3);
    ctx.stroke();
  }
  for (let i = 0; i < 90; i++) { // flame figure across the grain
    const x = rand() * w, g = ctx.createLinearGradient(x, 0, x + 30, 0);
    g.addColorStop(0, 'rgba(255,215,150,0)'); g.addColorStop(0.5, 'rgba(255,215,150,.09)'); g.addColorStop(1, 'rgba(255,215,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 30, h);
  }
}, { repeat: [2, 1] });

/** Lathe marks run around the cymbal (texture rows); jazz adds hammer dents. */
const grooves = (hammered) => normalTexture(1024, 1024, (ctx, w, h) => {
  const rand = prng(hammered ? 31 : 13);
  for (let y = 0; y < h; y++) {
    const v = 118 + (rand() - 0.5) * 46 + Math.sin(y * 0.55) * 12;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, w, 1);
  }
  for (let i = 0; i < (hammered ? 900 : 90); i++) {
    const x = rand() * w, y = rand() * h, r = hammered ? 9 + rand() * 13 : 16 + rand() * 20;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(10,10,10,${hammered ? 0.5 : 0.14})`);
    g.addColorStop(1, 'rgba(10,10,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}, hammered ? 1.1 : 0.7);

const patina = (dark) => canvasTexture(512, 512, (ctx, w, h) => {
  const rand = prng(dark ? 8 : 9);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 1 + Math.floor(rand() * 4)) {
    ctx.fillStyle = `rgba(60,35,10,${rand() * (dark ? 0.3 : 0.12)})`;
    ctx.fillRect(0, y, w, 1 + rand() * 3);
  }
  for (let i = 0; i < 26; i++) {
    const x = rand() * w, y = rand() * h, r = 30 + rand() * 90, g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(70,35,8,${dark ? 0.3 : 0.1})`);
    g.addColorStop(1, 'rgba(70,35,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
});

const smudges = () => canvasTexture(256, 256, (ctx, w, h) => {
  const rand = prng(21);
  ctx.fillStyle = '#b4b4b4';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const v = 90 + rand() * 165;
    ctx.fillStyle = `rgba(${v},${v},${v},.16)`;
    ctx.beginPath(); ctx.ellipse(rand() * w, rand() * h, 5 + rand() * 40, 2 + rand() * 9, rand() * 3, 0, TAU); ctx.fill();
  }
}, { srgb: false });

// ---------------------------------------------------------------- materials

function createMaterials() {
  const smudge = smudges();
  const grain = normalTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    noiseDots(ctx, w, h, 9000, 3, (r) => (r() < 0.5 ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.35)'));
  }, 0.8, { repeat: [7, 7] });
  const [bright, hammered] = [grooves(false), grooves(true)];
  const [light, dark] = [patina(false), patina(true)];

  const metal = (color, roughness) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, roughnessMap: smudge });
  const paint = (map, extra) => new THREE.MeshPhysicalMaterial({ map, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05, ...extra });
  const skin = (options) => new THREE.MeshStandardMaterial({ map: headTexture(options), normalMap: grain, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.72 });
  const bronze = (color, roughness, normalMap, map) => new THREE.MeshPhysicalMaterial({
    color, metalness: 1, roughness, normalMap, map, normalScale: new THREE.Vector2(0.5, 0.5),
    anisotropy: 0.75, anisotropyRotation: Math.PI / 2, side: THREE.DoubleSide,
  });
  const felt = new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.62 });

  const rockChrome = metal(0xf0f0f4, 0.16), blackNickel = metal(0x8b9099, 0.26), nickel = metal(0xf0dcb8, 0.26);
  const burgundy = paint(sparkle(), { metalness: 0.35 });
  const piano = paint(carbon(), { roughness: 0.3 });
  const honey = paint(maple(), { roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  return {
    rock: {
      lacquer: burgundy, snare: metal(0xe4e4ea, 0.2), hoop: burgundy, chrome: rockChrome, dark: rubber, felt,
      head: skin({ base: '#dcd9d1', worn: 'rgba(84,78,72,.30)', seed: 1 }),
      kickHead: skin({ base: '#d6d3cb', worn: 'rgba(84,78,72,.18)', patch: [0], seed: 2 }),
      cymbal: bronze(0xe6b878, 0.34, bright, light),
    },
    metal: {
      lacquer: piano, snare: metal(0x9298a3, 0.24), hoop: piano, chrome: blackNickel, dark: rubber, felt,
      head: skin({ base: '#d9dbdf', worn: 'rgba(60,62,70,.25)', dot: true, seed: 3 }),
      kickHead: skin({ base: '#cfd1d6', worn: 'rgba(60,62,70,.2)', patch: [-0.07, 0.07], seed: 4 }),
      cymbal: bronze(0xc4c0ba, 0.3, bright, light),
    },
    jazz: {
      lacquer: honey, snare: honey, hoop: honey, chrome: nickel, dark: rubber, felt,
      head: skin({ base: '#e0d2b4', worn: 'rgba(110,80,46,.30)', seed: 5 }),
      kickHead: skin({ base: '#d9c9a8', worn: 'rgba(110,80,46,.24)', seed: 6 }),
      cymbal: bronze(0xb98a45, 0.42, hammered, dark),
    },
  };
}

// ---------------------------------------------------------------- geometry

const lathe = (points, segments = 80) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1);
/** Round bar between two points. */
function bar(batch, role, a, b, r, r2 = r, sides = 14) {
  _a.set(...a); _b.set(...b);
  const length = _a.distanceTo(_b);
  _q.setFromUnitVectors(UP, _b.clone().sub(_a).normalize());
  batch.add(new THREE.CylinderGeometry(r2, r, length, sides), role, _m.clone().compose(_a.clone().add(_b).multiplyScalar(0.5), _q, _one));
}

const cable = (batch, points) => batch.add(
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 40, 0.0032, 6), ROLE.dark);

/** Head: a dish of depth 1 that `scale.y` flattens to a few tenths of a millimetre, or millimetres when hit. */
function headGeometry(r, turn) {
  const rings = 20, seg = 72, pos = [], uv = [], index = [];
  for (let i = 0; i <= rings; i++) {
    const k = i / rings;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * TAU;
      pos.push(Math.cos(a) * r * k, -((1 - k * k) ** 2), Math.sin(a) * r * k);
      uv.push(0.5 + Math.cos(a + turn) * k * 0.5, 0.5 - Math.sin(a + turn) * k * 0.5);
      if (i < rings && j < seg) {
        const p = i * (seg + 1) + j, q = p + seg + 1;
        index.push(p, p + 1, q, q, p + 1, q + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Top bow, rounded edge and underside of a cymbal of radius R. The bow crosses y = 0 near the strike zone. */
function cymbalGeometry(R, { bell = 0.2, rise = 0.022, china = false, flip = false } = {}) {
  const top = [], n = 32, rb = R * bell;
  for (let i = 0; i <= n; i++) {
    const r = 0.006 + (R - 0.006) * (i / n), k = r / R;
    let y = 0.007 * (1 - k * k) - 0.002;
    if (r < rb) y += rise * (0.5 + 0.5 * Math.cos((r / rb) * Math.PI)) ** 0.75;
    if (china && k > 0.76) y += 0.030 * ((k - 0.76) / 0.24) ** 1.35;
    top.push([r, y]);
  }
  const under = top.filter((_, i) => i % 4 === 0).map(([r, y]) => [r - 0.0002, y - 0.0014]).reverse();
  // Two separate skins: sharing the edge would give it sideways normals, which sparkle as a dashed line.
  const g = mergeGeometries([lathe(top, 112), lathe(under, 112)]);
  return flip ? g.applyMatrix4(new THREE.Matrix4().makeScale(1, -1, -1)) : g;
}

/** Flanged steel hoop, tension rods, lugs, vent: everything metallic around a shell. */
function drumHardware(batch, r, depth, lugs, phase) {
  const flange = [[r + 0.001, -0.014], [r + 0.001, 0.006], [r + 0.0028, 0.0095], [r + 0.0068, 0.0105], [r + 0.0095, 0.0085], [r + 0.0085, 0.006], [r + 0.0048, 0.0035], [r + 0.0045, -0.009], [r + 0.015, -0.0105], [r + 0.0155, -0.0135], [r + 0.003, -0.0155], [r + 0.001, -0.014]];
  batch.add(lathe(flange, 96), ROLE.chrome);
  batch.add(lathe(flange, 96), ROLE.chrome, [0, -depth, 0], [Math.PI, 0, 0]);
  const lugY = -Math.min(depth * 0.5, 0.085);
  for (let i = 0; i < lugs; i++) {
    const a = phase + (i / lugs) * TAU, x = Math.cos(a), z = Math.sin(a), R = r + 0.0105;
    batch.add(new THREE.CapsuleGeometry(0.0085, 0.030, 6, 14), ROLE.chrome, [x * (r + 0.006), lugY, z * (r + 0.006)]);
    batch.add(new THREE.CylinderGeometry(0.0026, 0.0026, -lugY, 8), ROLE.chrome, [x * R, lugY / 2, z * R]);
    batch.add(new THREE.CylinderGeometry(0.0062, 0.0062, 0.0022, 14), ROLE.chrome, [x * R, -0.0085, z * R]);
    batch.add(new THREE.BoxGeometry(0.0056, 0.011, 0.0056), ROLE.chrome, [x * R, -0.002, z * R], [0, -a, 0]);
    if (depth > 0.16) batch.add(new THREE.CapsuleGeometry(0.0085, 0.030, 6, 14), ROLE.chrome, [x * (r + 0.006), -depth - lugY, z * (r + 0.006)]);
  }
  const v = phase + Math.PI / lugs + TAU / 4; // air vent, on the side of the drummer
  batch.add(new THREE.TorusGeometry(0.008, 0.0028, 8, 20), ROLE.chrome, [Math.cos(v) * (r + 0.001), -depth * 0.42, Math.sin(v) * (r + 0.001)], [0, Math.PI / 2 - v, 0]);
}

const shell = (r, depth) => new THREE.CylinderGeometry(r, r, depth, 96, 1, true);

/** Double-braced stand from the floor up to `top`, ending with a boom towards `neck` when given. */
function stand(batch, base, height, { spread = 0.25, turn = 0.4, neck } = {}) {
  const [x, z] = base;
  const hub = height * 0.3 < 0.24 ? height * 0.3 : 0.24;
  bar(batch, ROLE.chrome, [x, 0.06, z], [x, height * 0.52, z], 0.0135);
  bar(batch, ROLE.chrome, [x, height * 0.52, z], [x, height, z], 0.0098);
  for (const y of [height * 0.52, hub + 0.06]) {
    batch.add(new THREE.CylinderGeometry(0.0185, 0.0185, 0.034, 20), ROLE.chrome, [x, y, z]);
    batch.add(new RoundedBoxGeometry(0.036, 0.013, 0.007, 2, 0.003), ROLE.chrome, [x + 0.032, y, z]);
  }
  for (let i = 0; i < 3; i++) {
    const a = turn + (i / 3) * TAU, c = Math.cos(a), s = Math.sin(a), foot = [x + c * spread, 0.012, z + s * spread];
    for (const d of [-0.007, 0.007]) { // double braced legs
      const o = [-s * d, 0, c * d];
      bar(batch, ROLE.chrome, [x + o[0], hub, z + o[2]], [foot[0] + o[0], foot[1], foot[2] + o[2]], 0.0042, 0.0042, 8);
      bar(batch, ROLE.chrome, [x + o[0], 0.075, z + o[2]], [x + c * spread * 0.52 + o[0], hub * 0.5, z + s * spread * 0.52 + o[2]], 0.0036, 0.0036, 8);
    }
    batch.add(new THREE.SphereGeometry(0.0165, 14, 10), ROLE.dark, foot);
  }
  if (neck) {
    bar(batch, ROLE.chrome, [x, height, z], neck, 0.0075);
    batch.add(new THREE.SphereGeometry(0.018, 18, 12), ROLE.chrome, [x, height, z]);
    batch.add(new RoundedBoxGeometry(0.044, 0.014, 0.008, 2, 0.003), ROLE.chrome, [x + 0.034, height, z]);
  }
}

/** Dynamic microphone pointing from `at` to `to`, on a short gooseneck that starts from `root`. */
function microphone(batch, at, to, root) {
  const dir = new THREE.Vector3(...to).sub(new THREE.Vector3(...at)).normalize();
  const p = (d) => new THREE.Vector3(...at).addScaledVector(dir, d).toArray();
  bar(batch, ROLE.dark, p(-0.085), p(-0.012), 0.0115, 0.0165, 24);
  bar(batch, ROLE.chrome, p(-0.012), p(-0.006), 0.0178, 0.0178, 24);
  bar(batch, ROLE.dark, p(-0.006), p(0.018), 0.0178, 0.0165, 24);
  batch.add(new THREE.SphereGeometry(0.0165, 20, 12), ROLE.chrome, p(0.018), [0, 0, 0], [1, 0.8, 1]);
  const mid = [(at[0] + root[0]) / 2, Math.max(at[1], root[1]) + 0.012, (at[2] + root[2]) / 2];
  batch.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(...root), new THREE.Vector3(...mid), new THREE.Vector3(...p(-0.05))]), 20, 0.005, 8), ROLE.dark);
  return p(-0.085);
}

// ---------------------------------------------------------------- motion

/** Last hits of one piece. Motions are sums over them, so a new hit never makes the piece jump. */
class Hits {
  constructor() { this.time = new Float64Array(5).fill(-99); this.vel = new Float64Array(5); this.n = 0; }
  add(t, v) { const i = this.n++ % 5; this.time[i] = t; this.vel[i] = v; }
  /** Damped oscillation that starts from rest at every hit. */
  ring(t, freq, decay) {
    let sum = 0;
    for (let i = 0; i < 5; i++) {
      const age = t - this.time[i];
      if (age > 0 && age < decay * 7) sum += this.vel[i] * Math.exp(-age / decay) * Math.sin(age * freq * TAU);
    }
    return sum;
  }
  /** Envelope of the beater: swings in during the last 30 ms, strikes at the hit, returns in 180 ms. */
  press(t) {
    let out = 0;
    for (let i = 0; i < 5; i++) {
      const age = t - this.time[i];
      if (age > -0.03 && age < 0.18) out = Math.max(out, age < 0 ? (1 + age / 0.03) ** 2 : 1 - THREE.MathUtils.smoothstep(age, 0, 0.18));
    }
    return out;
  }
}

/** The whole kit. `hit` only stores a time: everything moves in `update` as a function of t. */
export function createKit() {
  const group = new THREE.Group();
  const materials = createMaterials();
  const fixed = new Batch(); // everything that never moves
  const drums = {}, cymbals = {}, pedals = [], only = { metal: [], other: [] };

  const node = (name) => {
    const { pos, tilt } = LAYOUT[name];
    const outer = new THREE.Group(), inner = new THREE.Group();
    outer.position.set(...pos);
    outer.rotation.set(tilt[0], 0, -tilt[1]);
    outer.add(inner);
    group.add(outer);
    outer.updateMatrixWorld();
    return { outer, inner, hits: new Hits(), at: (x, y, z) => outer.localToWorld(new THREE.Vector3(x, y, z)).toArray() };
  };

  // Drums
  const DRUMS = { snare: [10, 'snare'], tomHigh: [6, 'lacquer'], tomMid: [6, 'lacquer'], tomFloor: [8, 'lacquer'], kick: [10, 'lacquer'] };
  Object.entries(DRUMS).forEach(([name, [lugs, finish]], i) => {
    const d = drums[name] = node(name), { r, depth } = LAYOUT[name], parts = new Batch();
    const head = d.head = new THREE.Mesh(headGeometry(r + 0.001, name === 'kick' ? 0 : i * 1.3), name === 'kick' ? ROLE.kickHead : ROLE.head);
    head.receiveShadow = true;
    d.inner.add(head);
    parts.add(shell(r, depth), ROLE[finish], [0, -depth / 2, 0]);
    parts.add(new THREE.CircleGeometry(r, 48), ROLE.dark, [0, -depth * 0.96, 0], [-Math.PI / 2, 0, 0]);
    if (name === 'kick') {
      for (const y of [0, -depth]) {
        const s = y ? -1 : 1;
        parts.add(lathe([[r + 0.001, -0.032 * s], [r + 0.001, 0.012 * s], [r + 0.004, 0.015 * s], [r + 0.012, 0.015 * s], [r + 0.015, 0.012 * s], [r + 0.015, -0.032 * s], [r + 0.001, -0.032 * s]], 120), ROLE.hoop, [0, y, 0]);
      }
      for (let k = 0; k < lugs; k++) {
        const a = ((k + 0.5) / lugs) * TAU, x = Math.cos(a), z = Math.sin(a);
        parts.add(new RoundedBoxGeometry(0.022, 0.05, 0.012, 2, 0.004), ROLE.chrome, [x * (r + 0.019), -0.008, z * (r + 0.019)], [0, Math.PI / 2 - a, 0]);
        parts.add(new THREE.CylinderGeometry(0.0032, 0.0032, 0.10, 8), ROLE.chrome, [x * (r + 0.022), -0.07, z * (r + 0.022)]);
        parts.add(new THREE.CapsuleGeometry(0.011, 0.05, 6, 14), ROLE.chrome, [x * (r + 0.012), -0.13, z * (r + 0.012)]);
      }
    } else drumHardware(parts, r, depth, lugs, 0.2 + i * 0.4);
    parts.flush(d.inner);
  });

  // Snare strainer, on the side of the hi-hat.
  const strainer = new Batch();
  strainer.add(new RoundedBoxGeometry(0.018, 0.06, 0.03, 3, 0.004), ROLE.chrome, [-0.19, -0.07, 0.03]);
  strainer.add(new RoundedBoxGeometry(0.008, 0.05, 0.012, 2, 0.003), ROLE.chrome, [-0.205, -0.05, 0.03], [0, 0, 0.35]);
  strainer.flush(drums.snare.inner);

  // Snare stand: basket arms and tripod.
  {
    const { r, depth } = LAYOUT.snare, [x, y, z] = LAYOUT.snare.pos;
    stand(fixed, [x, z], y - depth - 0.08, { spread: 0.21, turn: 0.9 });
    for (let i = 0; i < 3; i++) {
      const a = 0.5 + (i / 3) * TAU, tip = drums.snare.at(Math.cos(a) * (r + 0.018), -depth - 0.016, Math.sin(a) * (r + 0.018));
      bar(fixed, ROLE.chrome, [x, y - depth - 0.09, z], tip, 0.005);
      bar(fixed, ROLE.dark, tip, [tip[0], tip[1] + 0.034, tip[2]], 0.009);
    }
  }
  // Toms hang from a post on the kick; floor tom legs reach the ground.
  {
    const x = 0.065, z = -0.63;
    fixed.add(new RoundedBoxGeometry(0.075, 0.02, 0.06, 3, 0.006), ROLE.chrome, [x, 0.572, z]);
    for (const [name, side] of [['tomHigh', -1], ['tomMid', 1]]) {
      const { r } = LAYOUT[name], px = x + side * 0.018, joint = [px, 0.80, z];
      const grip = drums[name].at(-side * (r + 0.012), -0.10, 0);
      bar(fixed, ROLE.chrome, [px, 0.57, z], joint, 0.0105);
      fixed.add(new THREE.SphereGeometry(0.019, 18, 12), ROLE.chrome, joint);
      bar(fixed, ROLE.chrome, joint, grip, 0.0085);
      fixed.add(new RoundedBoxGeometry(0.022, 0.055, 0.045, 3, 0.005), ROLE.chrome, grip);
    }
    const { r } = LAYOUT.tomFloor;
    for (const a of [0.5, 2.6, 4.5]) {
      const p = drums.tomFloor.at(Math.cos(a) * (r + 0.02), -0.15, Math.sin(a) * (r + 0.02));
      bar(fixed, ROLE.chrome, [p[0], 0.02, p[2]], [p[0], p[1] + 0.05, p[2]], 0.0058);
      fixed.add(new RoundedBoxGeometry(0.03, 0.05, 0.026, 3, 0.005), ROLE.chrome, [p[0], p[1], p[2]], [0, -a, 0]);
      fixed.add(new THREE.CylinderGeometry(0.012, 0.015, 0.034, 16), ROLE.dark, [p[0], 0.017, p[2]]);
    }
    for (const side of [-1, 1]) bar(fixed, ROLE.chrome, [0.10 + side * 0.27, 0.22, -0.74], [0.10 + side * 0.40, 0.01, -0.80], 0.0065);
  }

  // Cymbals: the inner group rocks on the stand.
  const topper = new Batch();
  const cymbal = (name, mesh, hang = true) => {
    const c = cymbals[name] = node(name);
    c.inner.add(mesh);
    mesh.castShadow = mesh.receiveShadow = true;
    if (!hang) return c;
    topper.add(new THREE.CylinderGeometry(0.018, 0.02, 0.012, 24), ROLE.felt, [0, 0.032, 0]);
    topper.add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.004, 20), ROLE.chrome, [0, 0.040, 0]);
    topper.add(new THREE.CylinderGeometry(0.0038, 0.0038, 0.05, 10), ROLE.chrome, [0, 0.045, 0]);
    topper.add(new RoundedBoxGeometry(0.040, 0.013, 0.007, 3, 0.003), ROLE.chrome, [0, 0.052, 0], [0, 0.5, 0]);
    topper.flush(c.outer);
    return c;
  };
  const crashLeft = cymbal('crashLeft', new THREE.Mesh(cymbalGeometry(LAYOUT.crashLeft.r), ROLE.cymbal));
  const crashRight = cymbal('crashRight', new THREE.Mesh(cymbalGeometry(LAYOUT.crashRight.r), ROLE.cymbal));
  const china = new THREE.Mesh(cymbalGeometry(LAYOUT.crashRight.r, { china: true, bell: 0.24, rise: 0.028 }), ROLE.cymbal);
  china.castShadow = china.receiveShadow = true;
  crashRight.inner.add(china);
  only.other.push(crashRight.inner.children[0]);
  only.metal.push(china);
  const ride = cymbal('ride', new THREE.Mesh(cymbalGeometry(LAYOUT.ride.r, { bell: 0.23, rise: 0.024 }), ROLE.cymbal));
  stand(fixed, [-0.66, -1.02], 1.02, { neck: crashLeft.at(0, -0.02, 0), turn: 0.2 });
  stand(fixed, [0.78, -1.08], 1.05, { neck: crashRight.at(0, -0.02, 0), turn: 1.1 });
  stand(fixed, [0.93, -0.68], 0.80, { neck: ride.at(0, -0.02, 0), turn: 0.7 });
  for (const c of [crashLeft, crashRight, ride]) bar(fixed, ROLE.dark, c.at(0, -0.03, 0), c.at(0, 0.0, 0), 0.012);

  // Hi-hat: bottom cymbal still, top one on the rod.
  const hat = cymbal('hihat', new THREE.Mesh(cymbalGeometry(LAYOUT.hihat.r, { bell: 0.27, rise: 0.02 }), ROLE.cymbal), false);
  {
    const { r, pos: [x, y, z] } = LAYOUT.hihat;
    const bottom = new THREE.Mesh(cymbalGeometry(r, { bell: 0.27, rise: 0.02, flip: true }), ROLE.cymbal);
    bottom.position.y = -0.0075;
    bottom.castShadow = bottom.receiveShadow = true;
    hat.outer.add(bottom);
    const clutch = new Batch();
    clutch.add(new THREE.CylinderGeometry(0.017, 0.017, 0.008, 24), ROLE.felt, [0, 0.028, 0]);
    clutch.add(new THREE.CylinderGeometry(0.0105, 0.0105, 0.034, 20), ROLE.chrome, [0, 0.049, 0]);
    clutch.add(new RoundedBoxGeometry(0.032, 0.011, 0.007, 3, 0.003), ROLE.chrome, [0.018, 0.053, 0]);
    clutch.add(new THREE.CylinderGeometry(0.003, 0.003, 0.24, 10), ROLE.chrome, [0, 0.08, 0]);
    clutch.flush(hat.inner);
    stand(fixed, [x, z], y - 0.05, { spread: 0.22, turn: 1.6 });
    fixed.add(new RoundedBoxGeometry(0.085, 0.010, 0.29, 3, 0.004), ROLE.chrome, [x + 0.01, 0.045, z + 0.23], [0.16, 0, 0]);
  }

  // Kick pedals. The board hinges at the heel, the beater on the shaft.
  const pedal = (x, beaterX, list) => {
    const root = new THREE.Group(), board = new THREE.Group(), beater = new THREE.Group(), parts = new Batch();
    parts.add(new RoundedBoxGeometry(0.095, 0.008, 0.34, 3, 0.003), ROLE.dark, [x, 0.006, -0.20]);
    for (const s of [-1, 1]) bar(parts, ROLE.chrome, [x + s * 0.048, 0.01, -0.345], [x + s * 0.040, 0.145, -0.355], 0.007);
    bar(parts, ROLE.chrome, [Math.min(x, beaterX) - 0.055, 0.14, -0.355], [Math.max(x, beaterX) + 0.055, 0.14, -0.355], 0.006);
    bar(parts, ROLE.chrome, [x + 0.055, 0.135, -0.345], [x + 0.055, 0.035, -0.335], 0.0075, 0.0075, 10); // spring
    parts.add(new THREE.CylinderGeometry(0.021, 0.021, 0.013, 24), ROLE.chrome, [x, 0.14, -0.355], [0, 0, Math.PI / 2]);
    parts.flush(root);
    board.position.set(x, 0.022, -0.035);
    parts.add(new RoundedBoxGeometry(0.082, 0.009, 0.285, 3, 0.004), ROLE.chrome, [0, 0, -0.145]);
    for (let i = 0; i < 9; i++) parts.add(new THREE.CapsuleGeometry(0.0022, 0.05, 3, 8), ROLE.dark, [0, 0.0055, -0.04 - i * 0.025], [0, 0, Math.PI / 2]);
    parts.flush(board);
    beater.position.set(beaterX, 0.14, -0.355);
    bar(parts, ROLE.chrome, [0, -0.02, 0], [0, 0.155, 0], 0.0038);
    parts.add(new THREE.CylinderGeometry(0.024, 0.024, 0.042, 28), ROLE.felt, [0, 0.152, 0], [Math.PI / 2, 0, 0]);
    parts.flush(beater);
    root.add(board, beater);
    group.add(root);
    list.push(root);
    pedals.push({ board, beater, hits: new Hits() });
  };
  pedal(0.10, 0.10, only.other);
  pedal(0.17, 0.145, only.metal);
  pedal(-0.05, 0.055, only.metal);

  // Close microphones, with their cables running down to the floor.
  const tails = [
    microphone(fixed, [-0.375, 0.752, -0.275], [-0.27, 0.68, -0.22], [-0.42, 0.62, -0.36]),
    microphone(fixed, drums.tomHigh.at(-0.115, 0.075, -0.165), drums.tomHigh.at(-0.06, 0, -0.07), drums.tomHigh.at(-0.10, -0.02, -0.155)),
    microphone(fixed, drums.tomFloor.at(0.165, 0.075, -0.20), drums.tomFloor.at(0.09, 0, -0.10), drums.tomFloor.at(0.15, -0.02, -0.17)),
  ];
  bar(fixed, ROLE.chrome, [-0.42, 0.62, -0.36], [-0.42, 0.02, -0.40], 0.006);
  fixed.add(new THREE.CylinderGeometry(0.075, 0.08, 0.016, 36), ROLE.dark, [-0.42, 0.008, -0.40]);
  tails.forEach(([x, y, z], i) => cable(fixed, [[x, y, z], [x - 0.05 + i * 0.05, y - 0.02, z - 0.05], [x - 0.04 + i * 0.05, y * 0.45, z - 0.12], [x - 0.06 + i * 0.07, 0.008, z - 0.22], [x - 0.3 + i * 0.3, 0.006, z - 0.6]]));
  fixed.flush(group);

  // Meshes grouped by role, for an instant change of finish.
  const byRole = [];
  group.traverse((o) => o.isMesh && byRole.push([o, o.material.name]));

  // Axis that lowers the struck side of each cymbal.
  const AXIS = {};
  for (const [piece, { on, at: [x, z] }] of Object.entries(STRIKES)) {
    if (cymbals[on]) AXIS[piece] = new THREE.Vector3(z, 0, -x).normalize();
  }
  // Amplitude in radians, swing frequency, decay.
  const SWING = { crashLeft: [0.23, 1.9, 0.42], crashRight: [0.23, 1.75, 0.45], ride: [0.055, 2.6, 0.35], hihat: [0.035, 6, 0.09] };
  for (const [name, c] of Object.entries(cymbals)) c.axis = AXIS[name === 'hihat' ? 'hhClosed' : name].clone();

  const bodies = new Hits(); // the kick shakes the whole kit a little
  const open = { from: 0, to: 0, t: -99 };
  const openness = (t) => open.from + (open.to - open.from) * THREE.MathUtils.smoothstep(t, open.t, open.t + 0.06);

  return {
    group,

    setStyle(style) {
      for (const [mesh, role] of byRole) mesh.material = materials[style][role];
      for (const o of only.metal) o.visible = style === 'metal';
      for (const o of only.other) o.visible = style !== 'metal';
    },

    /** `foot` picks the pedal of a kick in the metal kit. */
    hit(piece, velocity, t, foot = 'R') {
      if (piece === 'kick') {
        drums.kick.hits.add(t, velocity);
        bodies.add(t, velocity);
        pedals[0].hits.add(t, velocity);
        pedals[foot === 'L' ? 2 : 1].hits.add(t, velocity);
        return;
      }
      const { on } = STRIKES[piece];
      if (drums[on]) return drums[on].hits.add(t, velocity);
      const c = cymbals[on];
      c.hits.add(t, piece === 'rideBell' ? velocity * 0.5 : velocity);
      c.axis.copy(AXIS[piece]).applyAxisAngle(UP, Math.sin(c.hits.n * 2.4) * 0.35);
    },

    setHatOpen(isOpen, t) {
      open.from = openness(t);
      open.to = isOpen ? 1 : 0;
      open.t = t;
    },

    update(t) {
      const thump = bodies.ring(t, 11, 0.07);
      for (const name in drums) {
        const { inner, head, hits } = drums[name];
        const big = name === 'kick' ? 0.4 : 1;
        // The head sinks and rings; never above the rim, so that it cannot cross the sticks at rest.
        head.scale.y = 0.0006 + 0.0055 * Math.abs(hits.ring(t, 26, 0.045));
        inner.position.y = -0.004 * big * hits.ring(t, 9, 0.07) + (name === 'kick' ? 0 : 0.0008 * thump);
        inner.rotation.x = 0.016 * big * hits.ring(t, 7, 0.09);
        inner.rotation.z = 0.008 * big * hits.ring(t, 5.5, 0.1);
      }
      for (const name in cymbals) {
        const { inner, axis, hits } = cymbals[name], [amount, freq, decay] = SWING[name];
        inner.quaternion.setFromAxisAngle(axis, amount * hits.ring(t, freq, decay) + 0.010 * hits.ring(t, 21, 0.10));
      }
      cymbals.hihat.inner.position.y = 0.020 * openness(t);
      for (const { board, beater, hits } of pedals) {
        const p = hits.press(t);
        board.rotation.x = 0.27 - 0.15 * p;
        beater.rotation.x = 0.72 - 0.86 * p; // rests leaning back, ends on the head at z = -0.42
      }
    },
  };
}
