import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { Batch, canvasTexture, normalTexture, prng } from './util.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _one = new THREE.Vector3(1, 1, 1);
const _m1 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _e1 = new THREE.Euler();
const _s1 = new THREE.Vector3();

// Colossal industrial bunker dimensions (metres, Y up, drummer faces -Z).
const ROOM_W = 8.4;
const ROOM_HALF_W = ROOM_W * 0.5;
const ROOM_H = 4.65;
const BACK_Z = -4.82;
const FRONT_Z = 2.05;
const FAN_Y = 1.58;
const FAN_INNER_R = 1.28;
const FAN_OUTER_R = 1.48;
const FAN_BLADES = 7;
const FAN_SPEED = -0.38;

function makeTransform(pos, rot = [0, 0, 0], scale = [1, 1, 1]) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
}

/** Ensures non-indexed position/normal/uv layout before manual mergeGeometries calls. */
function prepGeo(geo, matrix) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (matrix) g.applyMatrix4(matrix);
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  }
  return g;
}

function hash2i(a, b) {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Seamless tileable 2D value noise on an integer period. */
function tileNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const n00 = hash2i(x0 + seed * 131, y0 + seed * 59);
  const n10 = hash2i(x1 + seed * 131, y0 + seed * 59);
  const n01 = hash2i(x0 + seed * 131, y1 + seed * 59);
  const n11 = hash2i(x1 + seed * 131, y1 + seed * 59);
  return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
}

function tileFbm(u, v, basePeriod, octaves, seed) {
  let val = 0;
  let amp = 0.5;
  let p = basePeriod;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * tileNoise(u * p, v * p, p, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return val / norm;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Generates all 11 procedural textures deterministically via OffscreenCanvas. */
function createTextures() {
  // 1-3. Wet black industrial concrete floor: color, normal, and high-contrast puddle roughness.
  const floorSize = 1024;
  const puddleGrid = new Float32Array(256 * 256);
  const gritGrid = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 256;
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const macro = tileFbm(u, v, 3, 4, 701);
      const detail = tileFbm(u, v, 12, 3, 919);
      // Generous organic wet concrete puddles with crisp damp transition rims.
      puddleGrid[y * 256 + x] = smoothstep(0.47, 0.57, macro + (detail - 0.5) * 0.14);
      gritGrid[y * 256 + x] = tileFbm(u, v, 16, 3, 409);
    }
  }

  const sampleGrid = (grid, u, v) => {
    const fx = ((u % 1) + 1) % 1 * 256;
    const fy = ((v % 1) + 1) % 1 * 256;
    const x0 = Math.floor(fx) & 255;
    const y0 = Math.floor(fy) & 255;
    const x1 = (x0 + 1) & 255;
    const y1 = (y0 + 1) & 255;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const a = grid[y0 * 256 + x0] * (1 - tx) + grid[y0 * 256 + x1] * tx;
    const b = grid[y1 * 256 + x0] * (1 - tx) + grid[y1 * 256 + x1] * tx;
    return a * (1 - ty) + b * ty;
  };

  const drawFloor = (ctx, w, h, mode) => {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    const slabStep = w / 2;
    for (let y = 0, idx = 0; y < h; y++) {
      const v = y / h;
      const dyJoint = Math.min(y % slabStep, slabStep - (y % slabStep));
      for (let x = 0; x < w; x++, idx += 4) {
        const u = x / w;
        const dxJoint = Math.min(x % slabStep, slabStep - (x % slabStep));
        const joint = 1.0 - smoothstep(1.2, 4.2, Math.min(dxJoint, dyJoint));
        const wet = sampleGrid(puddleGrid, u, v);
        const grit = sampleGrid(gritGrid, u, v);
        const micro = hash2i(x * 3 + 7, y * 5 + 13);

        if (mode === 'color') {
          const dryVal = 26 + grit * 24 + (micro - 0.5) * 9;
          // Wet concrete darkens noticeably while gaining cool slate-black depth.
          const wetShade = 1.0 - wet * 0.46;
          const jointShade = 1.0 - joint * 0.62;
          const base = dryVal * wetShade * jointShade;
          data[idx] = Math.max(4, Math.min(255, Math.round(base * 0.94)));
          data[idx + 1] = Math.max(4, Math.min(255, Math.round(base * 0.98)));
          data[idx + 2] = Math.max(5, Math.min(255, Math.round(base * 1.08)));
          data[idx + 3] = 255;
        } else if (mode === 'height') {
          // Dry concrete is textured & pitted; wet puddles settle flat for mirror reflections.
          const roughH = 132 + (grit - 0.5) * 70 + (micro - 0.5) * 34;
          const calmWater = 138;
          const hVal = roughH * (1 - wet * 0.92) + calmWater * (wet * 0.92) - joint * 92;
          const c = Math.max(0, Math.min(255, Math.round(hVal)));
          data[idx] = data[idx + 1] = data[idx + 2] = c;
          data[idx + 3] = 255;
        } else {
          // Roughness: dry concrete 0.72..0.90, damp transition ~0.35, wet puddle mirror 0.05..0.11.
          const dryR = 186 + grit * 38 + (micro - 0.5) * 14;
          const wetR = 14 + micro * 10;
          const rVal = dryR * (1 - wet) + wetR * wet + joint * 42;
          const c = Math.max(10, Math.min(250, Math.round(rVal)));
          data[idx] = data[idx + 1] = data[idx + 2] = c;
          data[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle heavy studio scuff marks and dragged flight-case scratches across dry zones.
    if (mode !== 'height') {
      const rand = prng(66601);
      for (let i = 0; i < 42; i++) {
        const x1 = rand() * w;
        const y1 = rand() * h;
        const ang = rand() * Math.PI * 2;
        const len = 30 + rand() * 140;
        ctx.strokeStyle = mode === 'color'
          ? `rgba(80,86,96,${0.04 + rand() * 0.07})`
          : `rgba(110,110,110,${0.08 + rand() * 0.12})`;
        ctx.lineWidth = 1 + rand() * 2.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 + Math.cos(ang) * len, y1 + Math.sin(ang) * len);
        ctx.stroke();
      }
    }
  };

  const floorColor = canvasTexture(floorSize, floorSize, (ctx, w, h) => drawFloor(ctx, w, h, 'color'), { repeat: [3.2, 3.2], srgb: true });
  const floorNormal = normalTexture(floorSize, floorSize, (ctx, w, h) => drawFloor(ctx, w, h, 'height'), 2.3, { repeat: [3.2, 3.2] });
  const floorRough = canvasTexture(floorSize, floorSize, (ctx, w, h) => drawFloor(ctx, w, h, 'rough'), { repeat: [3.2, 3.2], srgb: false });

  // 4-5. Raw board-formed bunker concrete walls (formwork panels, tie-rod holes, water streaks).
  const drawWallConcrete = (ctx, w, h, heightMode) => {
    const rand = prng(66602);
    const img = ctx.createImageData(w, h);
    const data = img.data;
    const rows = 4;
    const cols = 2;
    const rowH = h / rows;
    const colW = w / cols;

    for (let y = 0, idx = 0; y < h; y++) {
      const v = y / h;
      const rowId = Math.floor(y / rowH);
      const ry = y - rowId * rowH;
      const hSeam = 1.0 - smoothstep(1.0, 4.0, Math.min(ry, rowH - ry));
      for (let x = 0; x < w; x++, idx += 4) {
        const u = x / w;
        const colId = Math.floor(x / colW);
        const cx = x - colId * colW;
        const vSeam = 1.0 - smoothstep(1.0, 3.5, Math.min(cx, colW - cx));
        const seam = Math.max(hSeam, vSeam);
        const panelTone = (hash2i(colId * 13 + 3, rowId * 29 + 7) - 0.5) * 14;
        const fbm = tileFbm(u, v, 6, 4, 307);
        const pit = hash2i(x * 7 + 11, y * 13 + 5);
        const pitting = pit < 0.035 ? -28 : (pit - 0.5) * 12;

        if (heightMode) {
          const val = 148 + (fbm - 0.5) * 58 + pitting * 0.85 - seam * 86;
          const c = Math.max(0, Math.min(255, Math.round(val)));
          data[idx] = data[idx + 1] = data[idx + 2] = c;
          data[idx + 3] = 255;
        } else {
          const val = 46 + panelTone + (fbm - 0.5) * 28 + pitting * 0.35 - seam * 24;
          data[idx] = Math.max(8, Math.min(255, Math.round(val * 0.96)));
          data[idx + 1] = Math.max(8, Math.min(255, Math.round(val * 0.99)));
          data[idx + 2] = Math.max(10, Math.min(255, Math.round(val * 1.06)));
          data[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    // Circular concrete form-tie recesses and dark downward moisture/soot streaks.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        for (const fx of [0.22, 0.78]) {
          const hx = (c + fx) * colW;
          const hy = (r + 0.5) * rowH;
          if (!heightMode) {
            const streakLen = (0.35 + rand() * 0.55) * rowH;
            const g = ctx.createLinearGradient(hx, hy, hx, hy + streakLen);
            g.addColorStop(0, 'rgba(8,8,10,0.42)');
            g.addColorStop(1, 'rgba(8,8,10,0)');
            ctx.fillStyle = g;
            ctx.fillRect(hx - w * 0.012, hy, w * 0.024, streakLen);
          }
          ctx.fillStyle = heightMode ? 'rgb(42,42,42)' : 'rgb(14,15,18)';
          ctx.beginPath();
          ctx.arc(hx, hy, w * 0.011, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = heightMode ? 'rgb(200,200,200)' : 'rgba(90,94,102,0.35)';
          ctx.lineWidth = Math.max(1, w * 0.0025);
          ctx.stroke();
        }
      }
    }
  };

  const concreteColor = canvasTexture(1024, 1024, (ctx, w, h) => drawWallConcrete(ctx, w, h, false), { repeat: [2.2, 1.4], srgb: true });
  const concreteNormal = normalTexture(512, 512, (ctx, w, h) => drawWallConcrete(ctx, w, h, true), 2.2, { repeat: [2.2, 1.4] });

  // 6-7. Riveted gunmetal industrial steel plates (normal & scratched oiled roughness).
  const drawRivetedSteel = (ctx, w, h, roughMode) => {
    const rand = prng(66603);
    ctx.fillStyle = roughMode ? '#686868' : '#8a8a8a';
    ctx.fillRect(0, 0, w, h);

    const cols = 2;
    const rows = 4;
    const pw = w / cols;
    const ph = h / rows;

    // Slight panel-to-panel mill variation.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const delta = Math.round((hash2i(c * 19 + 5, r * 31 + 11) - 0.5) * 28);
        const v = (roughMode ? 104 : 142) + delta;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(c * pw + 2, r * ph + 2, pw - 4, ph - 4);
      }
    }

    // Horizontal brushed metal grain & wear scratches.
    for (let y = 0; y < h; y += 2) {
      const v = roughMode ? Math.round(78 + rand() * 58) : Math.round(126 + rand() * 30);
      ctx.fillStyle = `rgba(${v},${v},${v},0.30)`;
      ctx.fillRect(0, y, w, 1.4);
    }
    for (let i = 0; i < 480; i++) {
      const x1 = rand() * w;
      const y1 = rand() * h;
      const len = 14 + rand() * 64;
      const a = (rand() - 0.5) * 0.25;
      ctx.strokeStyle = roughMode
        ? (rand() > 0.5 ? 'rgba(42,42,42,0.28)' : 'rgba(185,185,185,0.22)')
        : (rand() > 0.5 ? 'rgba(95,95,95,0.25)' : 'rgba(190,190,190,0.20)');
      ctx.lineWidth = 0.8 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + Math.cos(a) * len, y1 + Math.sin(a) * len);
      ctx.stroke();
    }

    // Recessed beveled plate seams & grime bands.
    ctx.strokeStyle = roughMode ? 'rgb(215,215,215)' : 'rgb(34,34,34)';
    ctx.lineWidth = 4;
    for (let c = 0; c <= cols; c++) {
      ctx.beginPath();
      ctx.moveTo(c * pw, 0);
      ctx.lineTo(c * pw, h);
      ctx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * ph);
      ctx.lineTo(w, r * ph);
      ctx.stroke();
    }

    // Crisp rows of domed industrial rivets framing every steel armor panel.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = c * pw;
        const y0 = r * ph;
        const pad = 12;
        const drawRivet = (rx, ry) => {
          const g = ctx.createRadialGradient(rx, ry, 0.5, rx, ry, 5.2);
          if (roughMode) {
            g.addColorStop(0, 'rgb(52,52,52)');
            g.addColorStop(0.65, 'rgb(96,96,96)');
            g.addColorStop(1, 'rgb(192,192,192)');
          } else {
            g.addColorStop(0, 'rgb(248,248,248)');
            g.addColorStop(0.62, 'rgb(198,198,198)');
            g.addColorStop(0.88, 'rgb(72,72,72)');
            g.addColorStop(1, 'rgb(138,138,138)');
          }
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(rx, ry, 5.2, 0, Math.PI * 2);
          ctx.fill();
        };
        for (let k = 0; k < 5; k++) {
          const rx = x0 + pad + (k / 4) * (pw - pad * 2);
          drawRivet(rx, y0 + pad);
          drawRivet(rx, y0 + ph - pad);
        }
        drawRivet(x0 + pad, y0 + ph * 0.5);
        drawRivet(x0 + pw - pad, y0 + ph * 0.5);
      }
    }
  };

  const steelNormal = normalTexture(512, 512, (ctx, w, h) => drawRivetedSteel(ctx, w, h, false), 2.4, { repeat: [2, 2] });
  const steelRough = canvasTexture(512, 512, (ctx, w, h) => drawRivetedSteel(ctx, w, h, true), { repeat: [2, 2], srgb: false });

  // 8-9. 4x12 guitar cabinet perforated black-gunmetal diamond grille with 4 speaker cones behind.
  const drawCabGrille = (ctx, w, h, heightMode) => {
    ctx.fillStyle = heightMode ? '#222222' : '#08090b';
    ctx.fillRect(0, 0, w, h);

    // Four 12-inch circular speaker cones subtly visible behind the dark metal mesh.
    const centers = [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]];
    for (const [cxF, cyF] of centers) {
      const cx = cxF * w;
      const cy = cyF * h;
      const rad = w * 0.21;
      if (heightMode) {
        ctx.fillStyle = 'rgb(30,30,30)';
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const coneG = ctx.createRadialGradient(cx, cy, rad * 0.16, cx, cy, rad);
        coneG.addColorStop(0.0, '#1a1c20');
        coneG.addColorStop(0.24, '#24272d');
        coneG.addColorStop(0.30, '#0f1014');
        coneG.addColorStop(0.75, '#191b20');
        coneG.addColorStop(0.92, '#0a0b0d');
        coneG.addColorStop(1.0, '#060709');
        ctx.fillStyle = coneG;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();

        // Concentric speaker paper cone ribs.
        ctx.strokeStyle = 'rgba(54,58,66,0.28)';
        ctx.lineWidth = 2;
        for (const rf of [0.46, 0.64, 0.80]) {
          ctx.beginPath();
          ctx.arc(cx, cy, rad * rf, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // Heavy expanded diamond steel grille lattice laid across the whole 4x12 front face.
    const step = 12;
    ctx.strokeStyle = heightMode ? 'rgb(225,225,225)' : '#282c33';
    ctx.lineWidth = heightMode ? 2.8 : 2.5;
    for (let k = -h; k <= w + h; k += step) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + h, h);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(k, h);
      ctx.lineTo(k + h, 0);
      ctx.stroke();
    }

    // Perimeter dark shadow edge where the grille meets the wooden baffle recess.
    if (!heightMode) {
      ctx.strokeStyle = 'rgba(0,0,0,0.78)';
      ctx.lineWidth = 26;
      ctx.strokeRect(0, 0, w, h);
    }
  };

  const cabGrilleColor = canvasTexture(512, 512, (ctx, w, h) => drawCabGrille(ctx, w, h, false), { repeat: [1, 1], srgb: true });
  const cabGrilleNormal = normalTexture(512, 512, (ctx, w, h) => drawCabGrille(ctx, w, h, true), 2.8, { repeat: [1, 1] });

  // 10. Distressed industrial warning stripes (blood red & charcoal black with icy-white border wear).
  const hazardColor = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = prng(66604);
    ctx.fillStyle = '#0e1013';
    ctx.fillRect(0, 0, w, h);

    // Seamless 45-degree diagonal blood-red hazard chevrons.
    const period = 64;
    ctx.fillStyle = '#a3111a';
    for (let k = -h; k < w + h; k += period) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + period * 0.48, 0);
      ctx.lineTo(k + period * 0.48 - h, h);
      ctx.lineTo(k - h, h);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp off-white industrial stencil borders top & bottom.
    ctx.fillStyle = '#c8d0d8';
    ctx.fillRect(0, 0, w, 18);
    ctx.fillRect(0, h - 18, w, 18);
    ctx.fillStyle = '#0a0b0e';
    ctx.fillRect(0, 18, w, 10);
    ctx.fillRect(0, h - 28, w, 10);

    // Heavy chipped metallic wear & dark industrial oil grime.
    for (let i = 0; i < 1600; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const sz = 1.5 + rand() * 7.5;
      const r = rand();
      ctx.fillStyle = r < 0.55
        ? `rgba(8,9,11,${0.18 + rand() * 0.45})`
        : r < 0.85
          ? `rgba(92,98,108,${0.16 + rand() * 0.28})`
          : `rgba(185,194,204,${0.10 + rand() * 0.18})`;
      ctx.fillRect(x, y, sz, 1.5 + rand() * 3.5);
    }
  }, { repeat: [4, 1], srgb: true });

  // 11. Pebbled black amp tolex & industrial rubber drum-mat micro-bump.
  const tolexNormal = normalTexture(512, 512, (ctx, w, h) => {
    const rand = prng(66605);
    ctx.fillStyle = '#787878';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 6) {
      for (let x = 0; x < w; x += 6) {
        const jx = (rand() - 0.5) * 3;
        const jy = (rand() - 0.5) * 3;
        const v = Math.round(145 + rand() * 80);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.beginPath();
        ctx.ellipse(x + 3 + jx, y + 3 + jy, 2.3, 1.8, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, 1.8, { repeat: [4, 4] });

  return {
    floorColor,
    floorNormal,
    floorRough,
    concreteColor,
    concreteNormal,
    steelNormal,
    steelRough,
    cabGrilleColor,
    cabGrilleNormal,
    hazardColor,
    tolexNormal,
  };
}

/** Adds a cylinder segment spanning exact 3D points `p1` to `p2` into `batch`. */
function addSegment(batch, mat, p1, p2, radius, radialSegs = 6) {
  _v1.set(...p1);
  _v2.set(...p2);
  const len = _v1.distanceTo(_v2);
  if (len < 0.001) return;
  const mid = _v3.copy(_v1).add(_v2).multiplyScalar(0.5);
  const dir = _v2.clone().sub(_v1).normalize();
  _q1.setFromUnitVectors(_up, dir);
  _m1.compose(mid, _q1, _s1.set(radius, len, radius));
  batch.add(_unitCyls[radialSegs] || _unitCyls[6], mat, _m1);
}

const _unitCyls = {
  5: new THREE.CylinderGeometry(1, 1, 1, 5),
  6: new THREE.CylinderGeometry(1, 1, 1, 6),
  8: new THREE.CylinderGeometry(1, 1, 1, 8),
  12: new THREE.CylinderGeometry(1, 1, 1, 12),
};

/** Builds a real 4-chord square tubular industrial steel box truss between `p1` and `p2`. */
function addBoxTruss(batch, mat, p1, p2, width = 0.28, bays = 10) {
  const a = new THREE.Vector3(...p1);
  const b = new THREE.Vector3(...p2);
  const axis = b.clone().sub(a);
  const len = axis.length();
  const dir = axis.clone().normalize();
  const ref = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const sideA = new THREE.Vector3().crossVectors(dir, ref).normalize().multiplyScalar(width * 0.5);
  const sideB = new THREE.Vector3().crossVectors(dir, sideA).normalize().multiplyScalar(width * 0.5);

  const offsets = [
    sideA.clone().add(sideB),
    sideA.clone().sub(sideB),
    sideA.clone().negate().sub(sideB),
    sideA.clone().negate().add(sideB),
  ];

  const pt = (f, corner) => a.clone().addScaledVector(dir, f * len).add(offsets[corner]);

  // 4 main heavy steel chords.
  for (let c = 0; c < 4; c++) {
    const start = pt(0, c);
    const end = pt(1, c);
    addSegment(batch, mat, [start.x, start.y, start.z], [end.x, end.y, end.z], 0.020, 6);
  }

  // Bay perimeter rungs & alternating diagonal zigzag lacing along all 4 truss faces.
  for (let i = 0; i <= bays; i++) {
    const f = i / bays;
    if (i === 0 || i === bays || i % 2 === 0) {
      for (let c = 0; c < 4; c++) {
        const q0 = pt(f, c);
        const q1 = pt(f, (c + 1) % 4);
        addSegment(batch, mat, [q0.x, q0.y, q0.z], [q1.x, q1.y, q1.z], 0.009, 5);
      }
    }
    if (i < bays) {
      const fNext = (i + 1) / bays;
      for (let c = 0; c < 4; c++) {
        const cNext = (c + 1) % 4;
        const even = (i + c) % 2 === 0;
        const q0 = pt(even ? f : fNext, c);
        const q1 = pt(even ? fNext : f, cNext);
        addSegment(batch, mat, [q0.x, q0.y, q0.z], [q1.x, q1.y, q1.z], 0.0085, 5);
      }
    }
  }
}

/** Builds a hanging chain of interlocking elongated forged steel torus links. */
function addHangingChain(batch, mat, topPos, length, linkRadius = 0.024, tubeRadius = 0.007, swayDir = [0, 0]) {
  const linkGeo = new THREE.TorusGeometry(linkRadius, tubeRadius, 6, 10);
  linkGeo.scale(0.68, 1.24, 1.0);
  const pitch = linkRadius * 1.62;
  const count = Math.max(4, Math.floor(length / pitch));
  for (let i = 0; i < count; i++) {
    const f = i / Math.max(1, count - 1);
    const y = topPos[1] - i * pitch;
    const x = topPos[0] + swayDir[0] * f * f;
    const z = topPos[2] + swayDir[1] * f * f;
    const rotY = (i % 2) * (Math.PI / 2) + 0.12 * i;
    batch.add(linkGeo, mat, [x, y, z], [0, rotY, 0]);
  }
  // Forged industrial crane hook at bottom of chain.
  const botY = topPos[1] - count * pitch;
  const botX = topPos[0] + swayDir[0];
  const botZ = topPos[2] + swayDir[1];
  const hookGeo = new THREE.TorusGeometry(linkRadius * 1.55, tubeRadius * 1.15, 6, 12, Math.PI * 1.45);
  batch.add(hookGeo, mat, [botX, botY - linkRadius * 0.6, botZ], [0, 0.4, Math.PI * 0.85]);
}

/** Builds a bunker back wall plane with a clean circular cutout for the colossal fan tunnel. */
function buildBackWallWithFanHole() {
  const shape = new THREE.Shape();
  shape.moveTo(-ROOM_HALF_W - 0.15, 0);
  shape.lineTo(ROOM_HALF_W + 0.15, 0);
  shape.lineTo(ROOM_HALF_W + 0.15, ROOM_H + 0.15);
  shape.lineTo(-ROOM_HALF_W - 0.15, ROOM_H + 0.15);
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, FAN_Y, FAN_INNER_R, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geo = new THREE.ShapeGeometry(shape, 40);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + ROOM_HALF_W) / 3.8, pos.getY(i) / 3.2);
  }
  return geo;
}

/** Builds the monumental bunker shell: wet concrete floor, drum mat, raw concrete & riveted steel walls, pipes. */
function buildArchitecture(bgBatch, solidBatch, mats) {
  // Wet black concrete floor.
  bgBatch.add(new THREE.PlaneGeometry(12.2, 11.4), mats.wetConcrete, [0, 0, -1.6], [-Math.PI / 2, 0, 0]);

  // Low-profile ribbed industrial rubber drum mat centered under the kit (y <= 0.008m).
  const kitCx = (LAYOUT.kick.pos[0] + LAYOUT.snare.pos[0]) * 0.5 + 0.06;
  const kitCz = (LAYOUT.kick.pos[2] + LAYOUT.snare.pos[2]) * 0.5 + 0.04;
  bgBatch.add(new THREE.BoxGeometry(2.38, 0.007, 1.92), mats.drumMat, [kitCx, 0.0035, kitCz]);
  // Thin gunmetal bolted edge trim around the drum mat (kept flush at 0.008m).
  bgBatch.add(new THREE.BoxGeometry(2.42, 0.006, 0.045), mats.hazardStripe, [kitCx, 0.004, kitCz - 0.96]);

  // Back raw concrete bunker wall with clean circular cutout for the giant fan.
  bgBatch.add(buildBackWallWithFanHole(), mats.rawConcrete, [0, 0, BACK_Z]);

  // Side raw concrete walls & dark industrial ceiling deck.
  const wallLen = FRONT_Z - BACK_Z + 0.4;
  const wallMidZ = (FRONT_Z + BACK_Z) * 0.5;
  bgBatch.add(new THREE.PlaneGeometry(wallLen, ROOM_H), mats.rawConcrete, [-ROOM_HALF_W, ROOM_H * 0.5, wallMidZ], [0, Math.PI / 2, 0]);
  bgBatch.add(new THREE.PlaneGeometry(wallLen, ROOM_H), mats.rawConcrete, [ROOM_HALF_W, ROOM_H * 0.5, wallMidZ], [0, -Math.PI / 2, 0]);
  bgBatch.add(new THREE.PlaneGeometry(ROOM_W + 0.4, wallLen), mats.rawConcrete, [0, ROOM_H, wallMidZ], [Math.PI / 2, 0, 0]);

  // Concrete structural ceiling coffers & heavy roof girders spanning across the bunker.
  for (const bz of [-4.25, -3.05, -1.85, -0.65]) {
    bgBatch.add(new RoundedBoxGeometry(ROOM_W + 0.1, 0.28, 0.26, 2, 0.02), mats.rawConcrete, [0, ROOM_H - 0.14, bz]);
    solidBatch.add(new THREE.BoxGeometry(ROOM_W, 0.04, 0.30), mats.gunmetalHero, [0, ROOM_H - 0.29, bz]);
  }

  // Brutalist angled concrete blast piers flanking the central fan bay & lining the side walls.
  const backPier = new RoundedBoxGeometry(0.42, ROOM_H, 0.36, 2, 0.025);
  bgBatch.add(backPier, mats.rawConcrete, [-1.72, ROOM_H * 0.5, BACK_Z + 0.14]);
  bgBatch.add(backPier, mats.rawConcrete, [1.72, ROOM_H * 0.5, BACK_Z + 0.14]);
  bgBatch.add(new RoundedBoxGeometry(3.88, 0.58, 0.34, 2, 0.025), mats.rawConcrete, [0, 3.68, BACK_Z + 0.14]);

  // Heavy concrete plinth directly under the giant fan with weathered warning stripes.
  bgBatch.add(new RoundedBoxGeometry(3.16, 0.24, 0.44, 2, 0.018), mats.rawConcrete, [0, 0.12, BACK_Z + 0.18]);
  bgBatch.add(new THREE.BoxGeometry(3.18, 0.15, 0.025), mats.hazardStripe, [0, 0.12, BACK_Z + 0.405]);

  // Warning-striped blast-column plates flanking the central fan piers.
  const warnCol = new THREE.BoxGeometry(0.22, 1.45, 0.025);
  bgBatch.add(warnCol, mats.hazardStripe, [-1.72, 0.92, BACK_Z + 0.33]);
  bgBatch.add(warnCol, mats.hazardStripe, [1.72, 0.92, BACK_Z + 0.33]);

  // Riveted gunmetal steel armor wall plates bolted across back upper/lower panels and side walls.
  const steelPanelBack = new RoundedBoxGeometry(2.15, 2.15, 0.08, 2, 0.012);
  solidBatch.add(steelPanelBack, mats.gunmetalHero, [-3.02, 1.25, BACK_Z + 0.05]);
  solidBatch.add(steelPanelBack, mats.gunmetalHero, [3.02, 1.25, BACK_Z + 0.05]);
  solidBatch.add(new RoundedBoxGeometry(2.15, 1.55, 0.08, 2, 0.012), mats.gunmetalHero, [-3.02, 3.35, BACK_Z + 0.05]);
  solidBatch.add(new RoundedBoxGeometry(2.15, 1.55, 0.08, 2, 0.012), mats.gunmetalHero, [3.02, 3.35, BACK_Z + 0.05]);

  // Side wall riveted steel armor plates, vertical H-beam columns, and concrete blast pilasters.
  const sidePlate = new RoundedBoxGeometry(0.08, 1.95, 1.65, 2, 0.012);
  const sidePilaster = new RoundedBoxGeometry(0.32, ROOM_H, 0.34, 2, 0.02);
  const hFlange = new THREE.BoxGeometry(0.22, ROOM_H - 0.1, 0.035);
  const hWeb = new THREE.BoxGeometry(0.04, ROOM_H - 0.1, 0.22);

  for (const side of [-1, 1]) {
    for (const pz of [-4.45, -2.95, -1.45, 0.15]) {
      bgBatch.add(sidePilaster, mats.rawConcrete, [side * (ROOM_HALF_W - 0.12), ROOM_H * 0.5, pz]);
      // Steel H-beam bolted to each pilaster face.
      const hx = side * (ROOM_HALF_W - 0.29);
      solidBatch.add(hWeb, mats.gunmetalHero, [hx, ROOM_H * 0.5, pz]);
      solidBatch.add(hFlange, mats.gunmetalHero, [hx, ROOM_H * 0.5, pz - 0.10]);
      solidBatch.add(hFlange, mats.gunmetalHero, [hx, ROOM_H * 0.5, pz + 0.10]);
    }
    for (const az of [-3.70, -2.20, -0.65]) {
      solidBatch.add(sidePlate, mats.gunmetalHero, [side * (ROOM_HALF_W - 0.04), 1.05, az]);
      solidBatch.add(sidePlate, mats.gunmetalHero, [side * (ROOM_HALF_W - 0.04), 3.15, az]);
    }
    // Floor-level steel hazard kerb along each side wall.
    bgBatch.add(new THREE.BoxGeometry(0.04, 0.16, 5.4), mats.hazardStripe, [side * (ROOM_HALF_W - 0.22), 0.08, -2.05]);

    // Heavy overhead industrial air-duct pipes and electrical conduits running along side walls.
    solidBatch.add(new THREE.CylinderGeometry(0.11, 0.11, 6.2, 12), mats.gunmetalHero, [side * (ROOM_HALF_W - 0.34), 3.92, -1.85], [Math.PI / 2, 0, 0]);
    solidBatch.add(new THREE.CylinderGeometry(0.045, 0.045, 6.2, 8), mats.trussSteel, [side * (ROOM_HALF_W - 0.24), 3.55, -1.85], [Math.PI / 2, 0, 0]);
    solidBatch.add(new THREE.CylinderGeometry(0.032, 0.032, 6.2, 8), mats.trussSteel, [side * (ROOM_HALF_W - 0.24), 3.40, -1.85], [Math.PI / 2, 0, 0]);
  }
}

/** Builds the static shroud, blast duct, bolts & guard cage + the rotating 7-blade turbine rotor. */
function buildColossalFan(solidBatch, mats) {
  // Hollow circular riveted blast duct & thick front shroud flange (ExtrudeGeometry with circular bore).
  const ductShape = new THREE.Shape();
  ductShape.absarc(0, 0, FAN_OUTER_R, 0, Math.PI * 2, false);
  const ductHole = new THREE.Path();
  ductHole.absarc(0, 0, FAN_INNER_R, 0, Math.PI * 2, true);
  ductShape.holes.push(ductHole);

  const ductGeo = new THREE.ExtrudeGeometry(ductShape, {
    depth: 1.04,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 40,
  });
  // Scale world UVs so riveted steel plates read naturally around the colossal shroud.
  const duv = ductGeo.attributes.uv;
  for (let i = 0; i < duv.count; i++) duv.setXY(i, duv.getX(i) * 0.45, duv.getY(i) * 0.45);
  solidBatch.add(ductGeo, mats.gunmetalHero, [0, FAN_Y, BACK_Z - 0.92]);

  // Stepped inner gunmetal throat ring right in front of the blades.
  const collarShape = new THREE.Shape();
  collarShape.absarc(0, 0, FAN_OUTER_R + 0.08, 0, Math.PI * 2, false);
  const collarHole = new THREE.Path();
  collarHole.absarc(0, 0, FAN_INNER_R + 0.04, 0, Math.PI * 2, true);
  collarShape.holes.push(collarHole);
  const collarGeo = new THREE.ExtrudeGeometry(collarShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 40,
  });
  solidBatch.add(collarGeo, mats.darkIron, [0, FAN_Y, BACK_Z + 0.11]);

  // 24 oversized industrial hex bolts encircling the fan shroud collar.
  const hexBolt = new THREE.CylinderGeometry(0.030, 0.030, 0.055, 6);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const bx = Math.cos(a) * (FAN_INNER_R + 0.14);
    const by = FAN_Y + Math.sin(a) * (FAN_INNER_R + 0.14);
    solidBatch.add(hexBolt, mats.trussSteel, [bx, by, BACK_Z + 0.20], [Math.PI / 2, 0, a]);
  }

  // Four heavy diagonal steel mounting brackets tying the circular shroud to the concrete piers.
  const gusset = new RoundedBoxGeometry(0.32, 0.12, 0.22, 2, 0.012);
  for (const ang of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
    const gx = Math.cos(ang) * (FAN_OUTER_R + 0.05);
    const gy = FAN_Y + Math.sin(ang) * (FAN_OUTER_R + 0.05);
    solidBatch.add(gusset, mats.gunmetalHero, [gx, gy, BACK_Z + 0.14], [0, 0, ang]);
  }

  // Crisp silhouette industrial safety wire/rod guard cage across the fan mouth.
  const cageZ = BACK_Z + 0.19;
  for (const r of [0.46, 0.86, 1.23]) {
    solidBatch.add(new THREE.TorusGeometry(r, 0.010, 6, 36), mats.darkIron, [0, FAN_Y, cageZ]);
  }
  const spoke = new THREE.CylinderGeometry(0.008, 0.008, FAN_INNER_R * 2.02, 6);
  for (let i = 0; i < 4; i++) {
    solidBatch.add(spoke, mats.darkIron, [0, FAN_Y, cageZ], [0, 0, (i / 4) * Math.PI]);
  }

  // Rotating 7-blade industrial turbine rotor (single merged BufferGeometry for 1 draw call).
  const rotorParts = [];
  // Heavy machined hub drum & conical bolted spinner cap.
  rotorParts.push(prepGeo(new THREE.CylinderGeometry(0.28, 0.30, 0.34, 24), makeTransform([0, 0, 0], [Math.PI / 2, 0, 0])));
  const nosePts = [
    new THREE.Vector2(0.005, 0.22),
    new THREE.Vector2(0.11, 0.19),
    new THREE.Vector2(0.22, 0.11),
    new THREE.Vector2(0.28, 0.0),
  ];
  rotorParts.push(prepGeo(new THREE.LatheGeometry(nosePts, 24), makeTransform([0, 0, 0.16], [Math.PI / 2, 0, 0])));

  // 10 hub bolts on the spinner face.
  const hubBolt = new THREE.CylinderGeometry(0.016, 0.016, 0.035, 6);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    rotorParts.push(prepGeo(hubBolt, makeTransform([Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.24], [Math.PI / 2, 0, a])));
  }

  // Sculpted wide swept steel turbine blade profile (extends radially along +Y from r=0.22 to r=1.24).
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.075, 0.22);
  bladeShape.lineTo(0.085, 0.22);
  bladeShape.bezierCurveTo(0.16, 0.52, 0.24, 0.88, 0.21, 1.21);
  bladeShape.quadraticCurveTo(0.14, 1.25, -0.02, 1.24);
  bladeShape.quadraticCurveTo(-0.19, 1.22, -0.22, 1.12);
  bladeShape.bezierCurveTo(-0.23, 0.82, -0.14, 0.48, -0.075, 0.22);

  const bladeTemplate = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.020,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 14,
  });
  bladeTemplate.translate(0, 0, -0.010);
  // Central reinforcement spine rib along each blade.
  const ribTemplate = new RoundedBoxGeometry(0.048, 0.86, 0.042, 2, 0.008);
  ribTemplate.translate(0, 0.66, -0.016);

  for (let i = 0; i < FAN_BLADES; i++) {
    const ang = (i / FAN_BLADES) * Math.PI * 2;
    const bm = makeTransform([0, 0, 0], [0, 0, ang])
      .multiply(makeTransform([0, 0, 0], [0, 0.54, 0])); // 31-deg pitch angle catches crimson backlight & icy rim
    rotorParts.push(prepGeo(bladeTemplate, bm));
    rotorParts.push(prepGeo(ribTemplate, bm));
  }

  const rotorMesh = new THREE.Mesh(mergeGeometries(rotorParts), mats.gunmetalHero);
  rotorMesh.position.set(0, FAN_Y, BACK_Z - 0.16);
  rotorMesh.castShadow = false;
  rotorMesh.receiveShadow = true;
  return rotorMesh;
}

/** Builds a single 4x12 black metal guitar cabinet (straight or slanted top) with steel grille & corners. */
function addGuitarCab(solidBatch, mats, pos, rotY, slanted = false) {
  const root = makeTransform(pos, [0, rotY, 0]);
  const add = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
    solidBatch.add(geo, mat, root.clone().multiply(makeTransform(p, r, s)));
  };

  const w = 0.74;
  const h = 0.74;
  const d = 0.36;

  // Main black pebbled tolex enclosure.
  add(new RoundedBoxGeometry(w, h, d, 2, 0.016), mats.darkTolex, [0, h * 0.5, 0]);

  // Slanted upper baffle lip on top cabs for authentic full-stack metal silhouette.
  if (slanted) {
    add(new RoundedBoxGeometry(w - 0.03, h * 0.48, 0.05, 2, 0.008), mats.darkIron, [0, h * 0.72, d * 0.47], [-0.14, 0, 0]);
    add(new THREE.PlaneGeometry(w - 0.075, h * 0.44), mats.cabGrille, [0, h * 0.72, d * 0.502], [-0.14, 0, 0]);
    add(new THREE.PlaneGeometry(w - 0.075, h * 0.46), mats.cabGrille, [0, h * 0.27, d * 0.506]);
  } else {
    add(new THREE.PlaneGeometry(w - 0.072, h - 0.072), mats.cabGrille, [0, h * 0.5, d * 0.505]);
  }

  // Gunmetal perimeter steel bezel piping framing the front grille.
  const hTrim = new THREE.BoxGeometry(w - 0.04, 0.022, 0.024);
  const vTrim = new THREE.BoxGeometry(0.022, h - 0.04, 0.024);
  add(hTrim, mats.gunmetalHero, [0, h - 0.026, d * 0.50]);
  add(hTrim, mats.gunmetalHero, [0, 0.026, d * 0.50]);
  add(vTrim, mats.gunmetalHero, [-w * 0.5 + 0.026, h * 0.5, d * 0.50]);
  add(vTrim, mats.gunmetalHero, [w * 0.5 - 0.026, h * 0.5, d * 0.50]);

  // 8 riveted steel corner protectors.
  const corner = new RoundedBoxGeometry(0.068, 0.068, 0.068, 2, 0.010);
  for (const sx of [-1, 1]) {
    for (const sy of [0.025, h - 0.025]) {
      for (const sz of [-1, 1]) {
        add(corner, mats.gunmetalHero, [sx * (w * 0.5 - 0.016), sy, sz * (d * 0.5 - 0.016)]);
      }
    }
  }

  // Recessed side steel carry handles.
  const handlePlate = new THREE.BoxGeometry(0.018, 0.13, 0.12);
  const handleBar = new THREE.CylinderGeometry(0.008, 0.008, 0.10, 6);
  for (const sx of [-1, 1]) {
    add(handlePlate, mats.darkIron, [sx * (w * 0.5 + 0.004), h * 0.5, 0]);
    add(handleBar, mats.trussSteel, [sx * (w * 0.5 + 0.016), h * 0.5, 0], [Math.PI / 2, 0, 0]);
  }

  // Abstract angular metal crest badge (no real logos or text).
  const crest = new THREE.BoxGeometry(0.16, 0.026, 0.010);
  add(crest, mats.trussSteel, [0, h - 0.11, d * 0.514], [slanted ? -0.14 : 0, 0, 0]);
}

/** Builds a brutalist high-gain tube amp head perched atop a 3-high 4x12 cab stack. */
function addAmpHead(solidBatch, glowBatch, mats, pos, rotY) {
  const root = makeTransform(pos, [0, rotY, 0]);
  const add = (batch, geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
    batch.add(geo, mat, root.clone().multiply(makeTransform(p, r)));
  };

  const w = 0.72;
  const h = 0.28;
  const d = 0.30;
  add(solidBatch, new RoundedBoxGeometry(w, h, d, 2, 0.016), mats.darkTolex, [0, h * 0.5, 0]);
  // Lower brushed gunmetal control strip + upper perforated tube-vent window.
  add(solidBatch, new THREE.BoxGeometry(w - 0.06, 0.075, 0.018), mats.trussSteel, [0, 0.062, d * 0.502]);
  add(solidBatch, new THREE.BoxGeometry(w - 0.06, 0.125, 0.012), mats.cabGrille, [0, 0.185, d * 0.504]);
  // Glowing hot red/crimson power vacuum-tube glow tucked behind the upper vent grille.
  add(glowBatch, new THREE.BoxGeometry(w - 0.12, 0.085, 0.010), mats.ampTubeGlow, [0, 0.185, d * 0.494]);

  // Row of 8 knurled metal gain/EQ knobs + bright red jewel pilot lamp.
  const knob = new THREE.CylinderGeometry(0.012, 0.013, 0.018, 8);
  for (let i = 0; i < 8; i++) {
    const kx = -0.24 + i * 0.062;
    add(solidBatch, knob, mats.darkIron, [kx, 0.062, d * 0.518], [Math.PI / 2, 0, 0]);
  }
  add(glowBatch, new THREE.SphereGeometry(0.011, 8, 8), mats.ledTubeRed, [0.27, 0.062, d * 0.515]);
}

/** Builds towering 3-high walls of 4x12 black guitar cabinets flanking left and right of the bunker. */
function buildCabinetWalls(solidBatch, glowBatch, mats) {
  const towers = [
    // Left monolithic amp wall (3 towers × 3 cabs = 9 cabinets).
    { x: -2.08, z: -4.22, rotY: 0.24, hasHead: true },
    { x: -2.84, z: -3.70, rotY: 0.56, hasHead: true },
    { x: -3.40, z: -2.84, rotY: 0.94, hasHead: false },
    // Right monolithic amp wall (3 towers × 3 cabs = 9 cabinets, subtle roadie asymmetry).
    { x: 2.08, z: -4.22, rotY: -0.24, hasHead: true },
    { x: 2.84, z: -3.70, rotY: -0.58, hasHead: true },
    { x: 3.40, z: -2.82, rotY: -0.92, hasHead: false },
  ];

  const cabH = 0.74;
  for (const t of towers) {
    // Low heavy steel caster plinth under each tower.
    solidBatch.add(new THREE.BoxGeometry(0.76, 0.036, 0.38), mats.darkIron, [t.x, 0.018, t.z], [0, t.rotY, 0]);
    for (let tier = 0; tier < 3; tier++) {
      const jitterRot = tier === 1 ? 0.014 : tier === 2 ? -0.012 : 0;
      addGuitarCab(solidBatch, mats, [t.x, 0.036 + tier * cabH, t.z], t.rotY + jitterRot, tier === 2);
    }
    if (t.hasHead) {
      addAmpHead(solidBatch, glowBatch, mats, [t.x, 0.036 + 3 * cabH, t.z], t.rotY);
    }
  }
}

/** Builds steel box-trusses, hanging heavy chains, vertical red LED tubes & icy work tubes. */
function buildTrussesChainsAndTubes(solidBatch, glowBatch, mats) {
  // Four tall vertical steel box-truss towers + overhead gantries & side tie beams.
  addBoxTruss(solidBatch, mats.trussSteel, [-3.68, 0.0, -4.35], [-3.68, 4.48, -4.35], 0.28, 12);
  addBoxTruss(solidBatch, mats.trussSteel, [3.68, 0.0, -4.35], [3.68, 4.48, -4.35], 0.28, 12);
  addBoxTruss(solidBatch, mats.trussSteel, [-3.74, 0.0, -1.78], [-3.74, 4.48, -1.78], 0.28, 12);
  addBoxTruss(solidBatch, mats.trussSteel, [3.74, 0.0, -1.78], [3.74, 4.48, -1.78], 0.28, 12);

  // Horizontal overhead lighting truss bridges spanning the bunker width.
  addBoxTruss(solidBatch, mats.trussSteel, [-3.68, 3.68, -3.55], [3.68, 3.68, -3.55], 0.28, 18);
  addBoxTruss(solidBatch, mats.trussSteel, [-3.74, 3.92, -1.78], [3.74, 3.92, -1.78], 0.26, 18);

  // Longitudinal side trusses & lower outrigger booms supporting the crimson moving heads.
  addBoxTruss(solidBatch, mats.trussSteel, [-3.70, 3.68, -4.35], [-3.70, 3.68, -1.78], 0.24, 7);
  addBoxTruss(solidBatch, mats.trussSteel, [3.70, 3.68, -4.35], [3.70, 3.68, -1.78], 0.24, 7);
  addBoxTruss(solidBatch, mats.trussSteel, [-3.72, 2.86, -2.72], [-3.16, 2.86, -2.72], 0.16, 2);
  addBoxTruss(solidBatch, mats.trussSteel, [3.72, 2.86, -2.72], [3.16, 2.86, -2.72], 0.16, 2);

  // Heavy forged steel chains hanging from overhead trusses & rafters at layered depths.
  const chains = [
    { top: [-1.52, 4.35, -4.18], len: 2.35, r: 0.025, t: 0.0075, sway: [0.03, 0.02] },
    { top: [1.56, 4.35, -4.22], len: 2.55, r: 0.025, t: 0.0075, sway: [-0.02, 0.03] },
    { top: [-2.42, 3.62, -3.48], len: 1.48, r: 0.022, t: 0.0068, sway: [0.02, -0.02] },
    { top: [2.46, 3.62, -3.46], len: 1.62, r: 0.022, t: 0.0068, sway: [-0.03, 0.02] },
    { top: [-2.78, 3.88, -1.86], len: 2.65, r: 0.026, t: 0.0078, sway: [0.04, 0.02] },
    { top: [2.82, 3.88, -1.84], len: 2.48, r: 0.026, t: 0.0078, sway: [-0.03, -0.02] },
    { top: [-3.48, 3.65, -2.18], len: 1.95, r: 0.023, t: 0.0070, sway: [0.02, 0.03] },
    { top: [3.46, 3.65, -2.22], len: 2.10, r: 0.023, t: 0.0070, sway: [-0.02, 0.02] },
  ];
  for (const ch of chains) {
    addHangingChain(solidBatch, mats.gunmetalHero, ch.top, ch.len, ch.r, ch.t, ch.sway);
  }

  // Vertical blood-red industrial LED tubes framing the fan bay, cab walls, and truss columns.
  const addLedTube = (pos, height, mat, rot = [0, 0, 0]) => {
    const m = makeTransform(pos, rot);
    glowBatch.add(new THREE.CylinderGeometry(0.020, 0.020, height, 10), mat, m);
    // Steel mounting end caps and collar clamps.
    const cap = new THREE.CylinderGeometry(0.030, 0.030, 0.055, 10);
    solidBatch.add(cap, mats.darkIron, m.clone().multiply(makeTransform([0, height * 0.5 + 0.025, 0])));
    solidBatch.add(cap, mats.darkIron, m.clone().multiply(makeTransform([0, -height * 0.5 - 0.025, 0])));
    const clamp = new THREE.TorusGeometry(0.029, 0.006, 6, 12);
    solidBatch.add(clamp, mats.gunmetalHero, m.clone().multiply(makeTransform([0, height * 0.25, 0], [Math.PI / 2, 0, 0])));
    solidBatch.add(clamp, mats.gunmetalHero, m.clone().multiply(makeTransform([0, -height * 0.25, 0], [Math.PI / 2, 0, 0])));
  };

  // Hero flanking vertical red LED tubes beside the giant fan piers.
  addLedTube([-1.56, 1.56, BACK_Z + 0.36], 2.45, mats.ledTubeRed);
  addLedTube([1.56, 1.56, BACK_Z + 0.36], 2.45, mats.ledTubeRed);
  // Secondary vertical red LED tubes tucked between & framing the 4x12 cab walls.
  addLedTube([-2.46, 1.38, -3.96], 2.10, mats.ledTubeRed);
  addLedTube([2.46, 1.38, -3.96], 2.10, mats.ledTubeRed);
  addLedTube([-3.16, 1.32, -3.28], 2.05, mats.ledTubeRed);
  addLedTube([3.16, 1.32, -3.28], 2.05, mats.ledTubeRed);
  // Foreground-side vertical red LED tubes reflecting sharply down the wet concrete floor.
  addLedTube([-3.54, 1.38, -1.78], 2.15, mats.ledTubeRed);
  addLedTube([3.54, 1.38, -1.78], 2.15, mats.ledTubeRed);

  // Overhead icy-white industrial LED linear light bars beneath the main truss for cold contrast.
  addLedTube([-1.95, 3.51, -3.55], 1.65, mats.ledTubeCold, [0, 0, Math.PI / 2]);
  addLedTube([1.95, 3.51, -3.55], 1.65, mats.ledTubeCold, [0, 0, Math.PI / 2]);
  addLedTube([-3.86, 2.55, -2.25], 1.35, mats.ledTubeCold);
  addLedTube([3.86, 2.55, -2.25], 1.35, mats.ledTubeCold);
}

/** Builds midground studio props: angled floor wedge monitors, touring amp rack (with VU), road case, room mic & floor cables. */
function buildPropsAndCables(solidBatch, bgBatch, glowBatch, mats) {
  // 1. Two angled industrial stage floor-wedge monitors flanking the front-midground (outside kit volume).
  const wedgeShape = new THREE.Shape();
  wedgeShape.moveTo(0, 0);
  wedgeShape.lineTo(0.42, 0);
  wedgeShape.lineTo(0.42, 0.14);
  wedgeShape.lineTo(0.14, 0.34);
  wedgeShape.lineTo(0, 0.34);
  wedgeShape.closePath();
  const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
    depth: 0.56,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  wedgeGeo.translate(-0.21, 0, -0.28);

  const wedges = [
    { pos: [-1.72, 0.01, -1.76], rotY: -0.92 },
    { pos: [1.76, 0.01, -1.78], rotY: -2.22 },
  ];
  for (const w of wedges) {
    const wm = makeTransform(w.pos, [0, w.rotY, 0]);
    solidBatch.add(wedgeGeo, mats.darkTolex, wm);
    // Perforated metal grille on the sloped monitor face.
    solidBatch.add(
      new THREE.PlaneGeometry(0.50, 0.31),
      mats.cabGrille,
      wm.clone().multiply(makeTransform([0.075, 0.245, 0], [0, Math.PI / 2, 0]))
        .multiply(makeTransform([0, 0, 0], [-0.62, 0, 0])),
    );
  }

  // 2. Right midground armored steel touring amp/power-distro rack hosting the reactive LED peak meter.
  const rackX = 2.18;
  const rackZ = -2.38;
  const rackRot = -0.84;
  const rm = makeTransform([rackX, 0, rackZ], [0, rackRot, 0]);
  const addRack = (batch, geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
    batch.add(geo, mat, rm.clone().multiply(makeTransform(p, r)));
  };
  addRack(solidBatch, new RoundedBoxGeometry(0.58, 0.94, 0.48, 2, 0.018), mats.darkTolex, [0, 0.48, 0]);
  // Aluminum/steel flight-case edge extrusions & corner ball bumpers.
  const edgeV = new THREE.BoxGeometry(0.032, 0.95, 0.032);
  for (const sx of [-0.285, 0.285]) {
    for (const sz of [-0.235, 0.235]) {
      addRack(solidBatch, edgeV, mats.trussSteel, [sx, 0.48, sz]);
    }
  }
  // Recessed rack faceplates, handles, and power switches.
  addRack(solidBatch, new THREE.BoxGeometry(0.49, 0.82, 0.02), mats.darkIron, [0, 0.48, 0.236]);
  for (const ry of [0.20, 0.38, 0.56, 0.78]) {
    addRack(solidBatch, new THREE.BoxGeometry(0.47, 0.008, 0.026), mats.trussSteel, [0, ry, 0.244]);
  }
  const rKnob = new THREE.CylinderGeometry(0.011, 0.012, 0.018, 8);
  for (let i = 0; i < 6; i++) {
    addRack(solidBatch, rKnob, mats.trussSteel, [-0.17 + i * 0.068, 0.47, 0.252], [Math.PI / 2, 0, 0]);
  }
  addRack(glowBatch, new THREE.BoxGeometry(0.035, 0.018, 0.012), mats.ledTubeRed, [0.18, 0.29, 0.250]);
  const rackMeterMatrix = rm.clone().multiply(makeTransform([0, 0.675, 0.252], [0, 0, 0]));

  // 3. Left midground heavy steel road case + matte-black overhead/room condenser mic stand aimed at kit.
  const caseM = makeTransform([-2.26, 0, -2.32], [0, 0.76, 0]);
  solidBatch.add(new RoundedBoxGeometry(0.76, 0.44, 0.46, 2, 0.018), mats.darkTolex, caseM.clone().multiply(makeTransform([0, 0.23, 0])));
  solidBatch.add(new THREE.BoxGeometry(0.78, 0.032, 0.48), mats.trussSteel, caseM.clone().multiply(makeTransform([0, 0.45, 0])));
  solidBatch.add(new THREE.BoxGeometry(0.78, 0.032, 0.48), mats.trussSteel, caseM.clone().multiply(makeTransform([0, 0.03, 0])));
  bgBatch.add(new THREE.BoxGeometry(0.42, 0.09, 0.015), mats.hazardStripe, caseM.clone().multiply(makeTransform([0, 0.23, 0.236])));

  // Industrial matte-black boom room mic standing left-midground (outside kit forbidden volume).
  const mx = -1.58;
  const mz = -2.42;
  const aimYaw = Math.atan2(LAYOUT.snare.pos[0] - mx, LAYOUT.snare.pos[2] - mz);
  const micM = makeTransform([mx, 0, mz], [0, aimYaw, 0]);
  const addMic = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
    solidBatch.add(geo, mat, micM.clone().multiply(makeTransform(p, r)));
  };
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    addMic(new THREE.CylinderGeometry(0.011, 0.011, 0.34, 6), mats.darkIron, [Math.cos(a) * 0.14, 0.07, Math.sin(a) * 0.14], [0, -a, -1.16]);
  }
  addMic(new THREE.CylinderGeometry(0.013, 0.015, 1.38, 8), mats.darkIron, [0, 0.78, 0]);
  addMic(new THREE.CylinderGeometry(0.009, 0.009, 0.68, 8), mats.trussSteel, [0, 1.48, 0.18], [1.26, 0, 0]);
  addMic(new THREE.CylinderGeometry(0.026, 0.024, 0.14, 12), mats.gunmetalHero, [0, 1.56, 0.46], [0.42, 0, 0]);
  addMic(new THREE.SphereGeometry(0.027, 10, 8), mats.cabGrille, [0, 1.63, 0.49]);

  // 4. Armored hazard-striped steel cable ramp crossing the back-midground floor.
  const rampM = makeTransform([0.05, 0.016, -2.52], [0, 0.08, 0]);
  solidBatch.add(new RoundedBoxGeometry(2.15, 0.032, 0.24, 2, 0.012), mats.darkIron, rampM);
  bgBatch.add(new THREE.BoxGeometry(2.10, 0.008, 0.11), mats.hazardStripe, rampM.clone().multiply(makeTransform([0, 0.015, 0])));

  // 5. Heavy studio power conduits & audio snake cables snaking across the wet concrete floor (outside kit box).
  const addCable = (pts, radius = 0.011, segs = 36) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    solidBatch.add(new THREE.TubeGeometry(curve, segs, radius, 6, false), mats.darkIron);
  };
  // Thick main multicore snake from left cab wall across cable ramp into right amp rack.
  addCable([
    [-2.55, 0.015, -3.50],
    [-1.75, 0.014, -3.10],
    [-0.95, 0.014, -2.65],
    [0.12, 0.018, -2.52],
    [1.15, 0.014, -2.42],
    [1.92, 0.016, -2.38],
    [2.12, 0.34, -2.42],
  ], 0.015, 42);

  // Secondary speaker/power cables hugging the left & right amp stacks and floor monitors.
  addCable([
    [-1.98, 0.010, -4.05],
    [-1.45, 0.010, -3.45],
    [-1.62, 0.010, -2.32],
    [-1.72, 0.012, -1.78],
  ], 0.0095, 32);

  addCable([
    [1.98, 0.010, -4.05],
    [1.52, 0.010, -3.35],
    [1.68, 0.010, -2.28],
    [1.76, 0.012, -1.80],
  ], 0.0095, 32);

  // Coiled thick spare power cable beside the left road case.
  const coilPts = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * Math.PI * 4.2;
    const r = 0.14 + (i / 28) * 0.032;
    coilPts.push([-1.85 + Math.cos(a) * r, 0.011 + Math.floor(i / 14) * 0.010, -2.85 + Math.sin(a) * r]);
  }
  addCable(coilPts, 0.0085, 36);

  return { rackMeterMatrix };
}

/** Five large emissive studio softboxes behind camera (z = 2.2..3.4) for crisp icy-white & blood-red PMREM reflections. */
function buildSoftboxes(glowBatch, mats) {
  // Overhead wide icy-white hero softbox: long razor-sharp metallic arcs across cymbals & chrome hoops.
  glowBatch.add(new THREE.PlaneGeometry(3.8, 1.15), mats.softboxCold, [0.0, 3.05, 2.50], [0.56, Math.PI, 0]);
  // Low icy-white fill bar: vertical kick & snare chrome lug highlights.
  glowBatch.add(new THREE.PlaneGeometry(3.4, 0.56), mats.softboxCold, [0.10, 0.80, 3.25], [0, Math.PI, 0]);
  // Left vertical blood-red accent strip: menacing crimson edge glints on hi-hat & left crash.
  glowBatch.add(new THREE.PlaneGeometry(1.15, 2.55), mats.softboxRed, [-2.55, 1.80, 2.75], [0, Math.PI - 0.48, 0]);
  // Right vertical blood-red accent strip: crimson metallic sheen on ride, floor tom & right crash.
  glowBatch.add(new THREE.PlaneGeometry(1.15, 2.55), mats.softboxRed, [2.55, 1.80, 2.75], [0, Math.PI + 0.48, 0]);
  // High cold steel-white overhead accent panel for upward cymbal luster.
  glowBatch.add(new THREE.PlaneGeometry(2.8, 0.80), mats.softboxCold, [-0.15, 3.70, 2.20], [0.85, Math.PI, 0]);
}

/** Custom ShaderMaterial for the blazing blood-red recessed furnace/vent wall behind the colossal fan. */
function createFanBackGlow() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uKick: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uEnergy;
      uniform float uKick;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        // Swirling heated industrial haze inside the crimson light chamber.
        float haze = noise(p * 3.2 + vec2(uTime * 0.25, -uTime * 0.45)) * 0.65
                   + noise(p * 6.5 - vec2(uTime * 0.35, uTime * 0.65)) * 0.35;
        // Silhouetted horizontal industrial louvre vents in the deep shaft.
        float louvre = 0.74 + 0.26 * smoothstep(0.15, 0.55, abs(sin(vUv.y * 38.0)));
        float core = exp(-r * r * 1.45);
        float pump = 1.0 + uEnergy * 0.25 + uKick * 0.8;

        vec3 deepRed = vec3(0.55, 0.004, 0.012);
        vec3 hotCore = vec3(2.0, 0.05, 0.04);
        vec3 col = mix(deepRed, hotCore, clamp(core * (0.72 + haze * 0.45), 0.0, 1.0));
        col *= louvre * (0.65 + 0.55 * core) * pump;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.CircleGeometry(FAN_INNER_R + 0.04, 36), mat);
  mesh.position.set(0, FAN_Y, BACK_Z - 0.90);
  return { mesh, mat };
}

/** Soft Fresnel volumetric light beam ShaderMaterial (supports both standard Mesh and InstancedMesh). */
function createBeamMaterial(hexColor, opacity, isHazy = false) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(hexColor) },
      uOpacity: { value: opacity },
      uBoost: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vDepth;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING
          vec4 localPos = instanceMatrix * vec4(position, 1.0);
          vec3 localNormal = mat3(instanceMatrix) * normal;
        #else
          vec4 localPos = vec4(position, 1.0);
          vec3 localNormal = normal;
        #endif
        vec4 mvPos = modelViewMatrix * localPos;
        vDepth = -mvPos.z;
        vNormalView = normalize(normalMatrix * localNormal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uBoost;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying vec2 vUv;
      varying float vDepth;
      void main() {
        float ndv = max(dot(normalize(vNormalView), normalize(vViewDir)), 0.0);
        float fresnel = pow(ndv, ${isHazy ? '1.85' : '2.25'});
        // Smooth tip fade at emitter (uv.y=1) and progressive attenuation down beam length (uv.y->0).
        float along = smoothstep(0.0, 0.14, 1.0 - vUv.y) * pow(clamp(vUv.y, 0.0, 1.0), ${isHazy ? '1.25' : '1.55'});
        float camFade = smoothstep(0.55, 1.85, vDepth);
        float haze = ${isHazy
          ? '0.78 + 0.22 * sin(vUv.y * 12.0 + uTime * 1.1 + vUv.x * 6.2831) * cos(vUv.y * 5.0 - uTime * 0.6)'
          : '0.92 + 0.08 * sin(vUv.y * 9.0 - uTime * 0.7 + vUv.x * 6.2831)'};
        float alpha = fresnel * along * camFade * haze * uOpacity * uBoost;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

/** Creates an oriented open-ended volumetric cone geometry from `origin` to `target`. */
function makeBeamGeo(origin, target, rTop, rBot, segs = 24) {
  _v1.set(...origin);
  _v2.set(...target);
  const len = _v1.distanceTo(_v2);
  const mid = _v1.clone().add(_v2).multiplyScalar(0.5);
  const dir = _v2.clone().sub(_v1).normalize();
  _q1.setFromUnitVectors(_down, dir);
  _m1.compose(mid, _q1, _one);
  return prepGeo(new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, true), _m1);
}

/** Builds 7 rotating volumetric crimson light shafts aligned to the gaps between the 7 turbine blades. */
function createFanBeams() {
  const parts = [];
  for (let i = 0; i < FAN_BLADES; i++) {
    // Place each beam right in the open gap halfway between adjacent steel blades.
    const ang = ((i + 0.5) / FAN_BLADES) * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const start = [ca * 0.64, sa * 0.64, -0.10];
    const end = [ca * 1.62, sa * 1.48 - 0.22, 3.25];
    parts.push(makeBeamGeo(start, end, 0.24, 0.74, 18));
  }
  const mat = createBeamMaterial(0xff1422, 0.145, true);
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
  mesh.position.set(0, FAN_Y, BACK_Z + 0.04);
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** Soft rotating blade-shadowed volumetric red haze disc pouring directly through the fan opening. */
function createFanHazeDisc() {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uFanAngle: { value: 0 },
      uEnergy: { value: 0 },
      uKick: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFanAngle;
      uniform float uEnergy;
      uniform float uKick;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x);
        // 7 rotating dark blade cutouts slicing sharply through the pouring crimson haze.
        float bladeGap = smoothstep(-0.35, 0.45, -cos((ang - uFanAngle) * 7.0));
        float hubCut = smoothstep(0.14, 0.28, r);
        float outerFade = smoothstep(1.0, 0.22, r);

        // Swirling radial mist blown forward through the fan blades.
        float mist = noise(vec2(ang * 2.5, r * 4.5 - uTime * 0.55)) * 0.65
                   + noise(p * 4.2 + vec2(0.0, -uTime * 0.35)) * 0.35;
        float boost = 0.85 + uEnergy * 0.35 + uKick * 0.85;
        float alpha = outerFade * (0.28 + 0.72 * bladeGap * hubCut) * (0.65 + 0.45 * mist) * 0.09 * boost;

        vec3 col = mix(vec3(0.9, 0.02, 0.04), vec3(1.0, 0.03, 0.03), (1.0 - r) * 0.55 + uKick * 0.25);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), mat);
  mesh.position.set(0, FAN_Y, BACK_Z + 0.26);
  return { mesh, mat };
}

/** Builds 4 animated truss-mounted moving-head lights (2 cold white, 2 crimson) using InstancedMeshes. */
function createMovingHeads(solidBatch, mats) {
  const specs = [
    // Two cold-white moving heads hung from the overhead back-mid truss.
    { origin: [-1.85, 3.44, -3.55], color: 'white', baseTarget: [-0.65, 0.45, -2.65], phase: 0.0, ampX: 1.35, ampZ: 0.85, speed: 0.42 },
    { origin: [1.85, 3.44, -3.55], color: 'white', baseTarget: [0.65, 0.45, -2.65], phase: 2.6, ampX: 1.35, ampZ: 0.85, speed: 0.39 },
    // Two crimson moving heads mounted on the left/right truss outriggers.
    { origin: [-3.16, 2.74, -2.72], color: 'red', baseTarget: [-0.35, 0.85, -3.55], phase: 1.1, ampX: 1.45, ampZ: 0.75, speed: 0.51 },
    { origin: [3.16, 2.74, -2.72], color: 'red', baseTarget: [0.35, 0.85, -3.55], phase: 4.1, ampX: 1.45, ampZ: 0.75, speed: 0.47 },
  ];

  // Static base clamps & U-yokes baked into solidBatch.
  const baseBox = new RoundedBoxGeometry(0.20, 0.09, 0.18, 2, 0.012);
  const yokeArm = new THREE.BoxGeometry(0.032, 0.20, 0.045);
  for (const s of specs) {
    solidBatch.add(baseBox, mats.darkIron, [s.origin[0], s.origin[1] + 0.12, s.origin[2]]);
    solidBatch.add(yokeArm, mats.gunmetalHero, [s.origin[0] - 0.095, s.origin[1] + 0.02, s.origin[2]]);
    solidBatch.add(yokeArm, mats.gunmetalHero, [s.origin[0] + 0.095, s.origin[1] + 0.02, s.origin[2]]);
  }

  // Pivoting lamp head barrel pointing along -Y from local origin.
  const headGeo = mergeGeometries([
    prepGeo(new THREE.CylinderGeometry(0.072, 0.084, 0.22, 14), makeTransform([0, -0.02, 0])),
    prepGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.04, 14), makeTransform([0, 0.10, 0])),
  ]);
  const bodies = new THREE.InstancedMesh(headGeo, mats.gunmetalHero, 4);
  bodies.frustumCulled = false;

  // Bright emissive projector lenses pointing along -Y.
  const lensGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.016, 14);
  lensGeo.translate(0, -0.132, 0);
  const lensWhite = new THREE.InstancedMesh(lensGeo, mats.ledTubeCold, 2);
  const lensRed = new THREE.InstancedMesh(lensGeo, mats.ledTubeRed, 2);
  lensWhite.frustumCulled = false;
  lensRed.frustumCulled = false;

  // Volumetric beams pointing along -Y from apex (0, -0.14, 0) out to length 4.7m.
  const beamLen = 4.7;
  const beamGeo = new THREE.CylinderGeometry(0.075, 0.62, beamLen, 20, 1, true);
  beamGeo.translate(0, -0.14 - beamLen * 0.5, 0);

  const whiteBeamMat = createBeamMaterial(0xc8e6ff, 0.115, false);
  const redBeamMat = createBeamMaterial(0xff1424, 0.135, false);
  const beamsWhite = new THREE.InstancedMesh(beamGeo, whiteBeamMat, 2);
  const beamsRed = new THREE.InstancedMesh(beamGeo, redBeamMat, 2);
  beamsWhite.frustumCulled = false;
  beamsRed.frustumCulled = false;

  const updateHeads = (t, e, k) => {
    let wi = 0;
    let ri = 0;
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const tx = s.baseTarget[0] + Math.sin(t * s.speed + s.phase) * s.ampX;
      const ty = s.baseTarget[1] + Math.sin(t * s.speed * 1.45 + s.phase * 1.3) * 0.35;
      const tz = s.baseTarget[2] + Math.cos(t * s.speed * 0.8 + s.phase) * s.ampZ;

      _v1.set(s.origin[0], s.origin[1], s.origin[2]);
      _v2.set(tx, ty, tz);
      _v3.copy(_v2).sub(_v1).normalize();
      _q1.setFromUnitVectors(_down, _v3);
      _m1.compose(_v1, _q1, _one);

      bodies.setMatrixAt(i, _m1);
      if (s.color === 'white') {
        lensWhite.setMatrixAt(wi, _m1);
        beamsWhite.setMatrixAt(wi, _m1);
        wi++;
      } else {
        lensRed.setMatrixAt(ri, _m1);
        beamsRed.setMatrixAt(ri, _m1);
        ri++;
      }
    }
    bodies.instanceMatrix.needsUpdate = true;
    lensWhite.instanceMatrix.needsUpdate = true;
    lensRed.instanceMatrix.needsUpdate = true;
    beamsWhite.instanceMatrix.needsUpdate = true;
    beamsRed.instanceMatrix.needsUpdate = true;

    whiteBeamMat.uniforms.uTime.value = t;
    whiteBeamMat.uniforms.uBoost.value = 0.86 + e * 0.45 + k * 0.18;
    redBeamMat.uniforms.uTime.value = t;
    redBeamMat.uniforms.uBoost.value = 0.82 + e * 0.38 + k * 0.78;
  };

  // Initialize deterministic pose at t=0.
  updateHeads(0, 0, 0);

  return { bodies, lensWhite, lensRed, beamsWhite, beamsRed, updateHeads };
}

/** Reactive industrial LED peak/VU meter bar embedded in the right midground steel touring rack. */
function createRackMeter(faceMatrix) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uLevelL: { value: 0.2 },
      uLevelR: { value: 0.18 },
      uKick: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uLevelL;
      uniform float uLevelR;
      uniform float uKick;
      varying vec2 vUv;

      void main() {
        // Dark brushed bezel around twin horizontal 16-segment LED peak bars.
        float bx = abs(vUv.x - 0.5);
        float by = abs(vUv.y - 0.5);
        if (bx > 0.46 || by > 0.40) {
          gl_FragColor = vec4(0.03, 0.032, 0.038, 1.0);
          return;
        }
        float row = step(0.5, vUv.y);
        float rowFrac = fract(vUv.y * 2.0);
        float inBar = step(0.22, rowFrac) * step(rowFrac, 0.78);

        float u = (vUv.x - 0.04) / 0.92;
        float segIdx = floor(u * 16.0);
        float segFrac = fract(u * 16.0);
        float inCell = step(0.16, segFrac) * step(segFrac, 0.86) * inBar;

        float level = mix(uLevelL, uLevelR, row);
        float lit = step((segIdx + 0.5) / 16.0, level);
        // Icy white lower/mid segments transitioning into blazing blood-red overload peak segments.
        vec3 offCol = vec3(0.05, 0.05, 0.06);
        vec3 onCol = segIdx >= 11.0
          ? vec3(2.8, 0.12, 0.16) * (1.0 + uKick * 0.6)
          : vec3(1.5, 1.85, 2.2);
        vec3 col = mix(offCol, onCol, lit) * inCell + vec3(0.02, 0.022, 0.026) * (1.0 - inCell);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.11), mat);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(faceMatrix);
  return { mesh, mat };
}

/** Four soft layered animated low-lying floor fog planes drifting forward from the colossal fan. */
function createFloorFog() {
  const layers = [
    { y: 0.06, w: 6.4, d: 3.15, z: -3.12, phase: 0.0 },
    { y: 0.15, w: 6.8, d: 3.20, z: -3.10, phase: 1.9 },
    { y: 0.26, w: 7.0, d: 3.10, z: -3.18, phase: 3.8 },
    { y: 0.39, w: 6.2, d: 2.90, z: -3.28, phase: 5.4 },
  ];
  const geos = [];
  for (const l of layers) {
    const g = prepGeo(new THREE.PlaneGeometry(l.w, l.d, 1, 1), makeTransform([0, l.y, l.z], [-Math.PI / 2, 0, 0]));
    const ph = new Float32Array(g.attributes.position.count).fill(l.phase);
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    geos.push(g);
  }

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uKick: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;
      varying float vHeight;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uEnergy;
      uniform float uKick;
      varying vec2 vUv;
      varying float vPhase;
      varying float vHeight;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec2(7.3, 11.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // Plane rotated -PI/2 around X: vUv.y=1 is back (near fan), vUv.y=0 is front (toward kit).
        vec2 drift = vec2(vUv.x * 3.4 + sin(uTime * 0.14 + vPhase) * 0.35, vUv.y * 2.8 + uTime * 0.16);
        float n1 = fbm(drift + vec2(vPhase, vPhase * 0.7));
        float n2 = fbm(drift * 1.7 - vec2(uTime * 0.12, -uTime * 0.22) + vec2(n1 * 0.8));
        float cloud = smoothstep(0.28, 0.80, n1 * 0.55 + n2 * 0.45);

        // Soft invisible edges around every fog plane.
        float edgeX = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float edgeZ = smoothstep(0.0, 0.26, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
        float hAtten = 1.0 - smoothstep(0.05, 0.44, vHeight) * 0.48;

        // Center-back fog catches violent crimson fan spill; side/front wisps pick up icy cold truss light.
        float centerFactor = exp(-pow((vUv.x - 0.5) * 2.35, 2.0)) * smoothstep(0.05, 0.88, vUv.y);
        vec3 coldMist = vec3(0.42, 0.56, 0.74);
        vec3 redMist = vec3(1.15, 0.08, 0.13) * (1.0 + uKick * 0.65);
        vec3 col = mix(coldMist, redMist, clamp(centerFactor * 1.15, 0.0, 1.0));

        float alpha = cloud * edgeX * edgeZ * hAtten * (0.072 + uEnergy * 0.028 + uKick * centerFactor * 0.032);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** 260 slow industrial airborne dust motes computed purely in the vertex shader from `uTime`. */
function createDustPoints(rand) {
  const count = 260;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand() - 0.5) * 7.2;
    positions[i * 3 + 1] = 0.20 + rand() * 3.55;
    positions[i * 3 + 2] = -4.60 + rand() * 4.30;
    seeds[i * 3] = rand() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.25 + rand() * 0.60;
    seeds[i * 3 + 2] = rand();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uKick: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vTwinkle;
      varying float vCrimson;
      void main() {
        vec3 p = position;
        float ph = aSeed.x;
        float sp = aSeed.y;
        // Slow draft carried gently forward from the fan and drifting upward.
        p.z = -4.60 + mod((p.z + 4.60) + uTime * 0.08 * sp, 4.30);
        p.y = 0.20 + mod((p.y - 0.20) + uTime * 0.032 * sp, 3.55);
        p.x += sin(uTime * 0.34 * sp + ph) * 0.18;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((9.5 + aSeed.z * 13.0) / max(-mvPos.z, 0.7), 1.4, 8.5);

        float boundsFade = smoothstep(0.20, 0.65, p.y) * smoothstep(3.75, 3.15, p.y)
                         * smoothstep(-4.60, -4.15, p.z) * smoothstep(-0.30, -0.85, p.z);
        vTwinkle = (0.52 + 0.48 * sin(uTime * 1.4 * sp + ph * 3.0)) * boundsFade;
        // Motes in the back-center catch crimson fan light; front/side motes catch icy white.
        vCrimson = clamp(smoothstep(-1.4, -4.2, p.z) * (1.0 - smoothstep(0.9, 3.2, abs(p.x)) * 0.65), 0.1, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnergy;
      uniform float uKick;
      varying float vTwinkle;
      varying float vCrimson;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 18.0);
        vec3 col = mix(vec3(0.75, 0.90, 1.0), vec3(1.0, 0.14, 0.18) * (1.0 + uKick * 0.45), vCrimson);
        gl_FragColor = vec4(col, soft * vTwinkle * (0.26 + uEnergy * 0.14));
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat };
}

/** 110 falling emissive background sparks computed purely in the vertex shader, stronger with energy. */
function createSparkPoints(rand) {
  const count = 110;
  const emitters = [
    [-2.45, 3.65, -3.62],
    [2.38, 3.62, -3.65],
    [-0.78, 3.42, -4.35],
    [0.82, 3.48, -4.32],
  ];
  const positions = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const params = new Float32Array(count * 3); // [phase, life, energyThreshold]

  for (let i = 0; i < count; i++) {
    const em = emitters[i % emitters.length];
    positions[i * 3] = em[0] + (rand() - 0.5) * 0.42;
    positions[i * 3 + 1] = em[1] + (rand() - 0.5) * 0.22;
    positions[i * 3 + 2] = em[2] + (rand() - 0.5) * 0.30;

    vel[i * 3] = (rand() - 0.5) * 1.15;
    vel[i * 3 + 1] = -0.35 + rand() * 0.65;
    vel[i * 3 + 2] = 0.15 + rand() * 0.75;

    params[i * 3] = rand() * 6.0; // staggered cycle start
    params[i * 3 + 1] = 1.45 + rand() * 1.25; // life duration
    // Keep ~25% of sparks active even at idle energy=0; remaining 75% unleash progressively with energy.
    params[i * 3 + 2] = i < 28 ? 0.0 : rand() * 0.92;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
  geo.setAttribute('aParam', new THREE.BufferAttribute(params, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uKick: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aVel;
      attribute vec3 aParam;
      uniform float uTime;
      uniform float uEnergy;
      uniform float uKick;
      varying float vHeat;
      varying float vAlpha;
      void main() {
        float life = aParam.y;
        float age = mod(uTime + aParam.x, life);
        float normAge = age / life;
        float g = 3.85;

        // Deterministic ballistic gravity arc with crisp floor bounce at y = 0.02.
        vec3 p = position + aVel * age;
        p.y -= 0.5 * g * age * age;
        if (p.y < 0.02) {
          float over = 0.02 - p.y;
          p.y = 0.02 + over * 0.34;
          p.x += sin(aParam.x * 19.0) * over * 0.25;
        }

        // Energy gate: sparse atmospheric sparks at idle, cascading showers when drumming hard.
        float awake = smoothstep(aParam.z - 0.08, aParam.z + 0.14, uEnergy + 0.06);
        float lifeFade = smoothstep(0.0, 0.07, normAge) * smoothstep(1.0, 0.38, normAge);
        vHeat = clamp(1.0 - normAge * 0.85 + uKick * 0.25, 0.0, 1.2);
        vAlpha = awake * lifeFade * (0.58 + uEnergy * 0.65 + uKick * 0.25);

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((13.0 + uEnergy * 7.0) * (1.0 - normAge * 0.45) / max(-mvPos.z, 0.8), 1.8, 10.5);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vHeat;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        vec2 c = gl_PointCoord - 0.5;
        // Vertically elongated falling spark streak.
        float d2 = c.x * c.x * 5.2 + c.y * c.y * 1.3;
        if (d2 > 0.28) discard;
        float core = exp(-d2 * 18.0);
        // White-hot spark core cooling into glowing ember crimson-orange (luminance > 1 triggers bloom).
        vec3 ember = vec3(2.4, 0.28, 0.12);
        vec3 hot = vec3(3.2, 2.2, 1.5);
        vec3 col = mix(ember, hot, clamp(core * vHeat, 0.0, 1.0));
        gl_FragColor = vec4(col, core * vAlpha);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat };
}

export function createEnv() {
  const group = new THREE.Group();
  const rand = prng(6661986);
  const tex = createTextures();

  // Palette: black, gunmetal, blood red, icy white.
  // MeshPhysicalMaterial used strictly for 2 hero materials (no transmission): wetConcrete & gunmetalHero.
  const mats = {
    wetConcrete: new THREE.MeshPhysicalMaterial({
      map: tex.floorColor,
      normalMap: tex.floorNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.floorRough,
      roughness: 1.0,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughnessMap: tex.floorRough,
      clearcoatRoughness: 0.88,
      reflectivity: 1.0,
    }),
    gunmetalHero: new THREE.MeshPhysicalMaterial({
      color: 0x3b4049,
      normalMap: tex.steelNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.steelRough,
      roughness: 0.56,
      metalness: 0.88,
      clearcoat: 0.30,
      clearcoatRoughness: 0.32,
    }),
    rawConcrete: new THREE.MeshStandardMaterial({
      map: tex.concreteColor,
      normalMap: tex.concreteNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.92,
      metalness: 0.04,
    }),
    trussSteel: new THREE.MeshStandardMaterial({
      color: 0x76808e,
      roughnessMap: tex.steelRough,
      roughness: 0.44,
      metalness: 0.90,
    }),
    darkTolex: new THREE.MeshStandardMaterial({
      color: 0x111216,
      normalMap: tex.tolexNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.78,
      metalness: 0.08,
    }),
    drumMat: new THREE.MeshStandardMaterial({
      color: 0x0c0d10,
      normalMap: tex.tolexNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.92,
      metalness: 0.04,
    }),
    cabGrille: new THREE.MeshStandardMaterial({
      map: tex.cabGrilleColor,
      normalMap: tex.cabGrilleNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.46,
      metalness: 0.65,
    }),
    darkIron: new THREE.MeshStandardMaterial({
      color: 0x17191f,
      roughnessMap: tex.steelRough,
      roughness: 0.66,
      metalness: 0.58,
    }),
    hazardStripe: new THREE.MeshStandardMaterial({
      map: tex.hazardColor,
      normalMap: tex.steelNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.62,
      metalness: 0.22,
    }),
    ledTubeRed: new THREE.MeshStandardMaterial({
      color: 0xff2030,
      emissive: new THREE.Color(0xff0008),
      emissiveIntensity: 2.6,
      roughness: 0.22,
    }),
    ledTubeCold: new THREE.MeshStandardMaterial({
      color: 0xe6f4ff,
      emissive: new THREE.Color(0xcce8ff),
      emissiveIntensity: 3.1,
      roughness: 0.22,
    }),
    ampTubeGlow: new THREE.MeshStandardMaterial({
      color: 0x450808,
      emissive: new THREE.Color(0xff1e10),
      emissiveIntensity: 2.2,
      roughness: 0.5,
    }),
    // Softbox panels behind camera (z = 2.2..3.4, never directly visible, drive PMREM chrome & cymbal highlights).
    softboxCold: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0xdcf0ff),
      emissiveIntensity: 3.0,
      roughness: 1.0,
    }),
    softboxRed: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0xff1222),
      emissiveIntensity: 2.8,
      roughness: 1.0,
    }),
  };

  const bgBatch = new Batch();
  const solidBatch = new Batch();
  const glowBatch = new Batch();

  buildArchitecture(bgBatch, solidBatch, mats);
  const fanRotor = buildColossalFan(solidBatch, mats);
  buildCabinetWalls(solidBatch, glowBatch, mats);
  buildTrussesChainsAndTubes(solidBatch, glowBatch, mats);
  const { rackMeterMatrix } = buildPropsAndCables(solidBatch, bgBatch, glowBatch, mats);
  buildSoftboxes(glowBatch, mats);

  const movingHeads = createMovingHeads(solidBatch, mats);

  bgBatch.flush(group, { cast: false, receive: true });
  solidBatch.flush(group, { cast: true, receive: true });
  glowBatch.flush(group, { cast: false, receive: false });

  // Dynamic hero meshes & volumetric atmospheric shader layers.
  group.add(fanRotor);

  const fanBackGlow = createFanBackGlow();
  group.add(fanBackGlow.mesh);

  const fanBeams = createFanBeams();
  group.add(fanBeams.mesh);

  const fanHaze = createFanHazeDisc();
  group.add(fanHaze.mesh);

  group.add(
    movingHeads.bodies,
    movingHeads.lensWhite,
    movingHeads.lensRed,
    movingHeads.beamsWhite,
    movingHeads.beamsRed,
  );

  // Subtle static volumetric shafts for the icy-white overhead key and crimson back rim.
  const keyBeamMat = createBeamMaterial(0xd0ebff, 0.068, false);
  const keyBeamMesh = new THREE.Mesh(
    makeBeamGeo([0.12, 3.32, 0.36], [0.0, 0.42, -0.32], 0.16, 1.08),
    keyBeamMat,
  );
  group.add(keyBeamMesh);

  const rimBeamMat = createBeamMaterial(0xff1222, 0.088, true);
  const rimBeamMesh = new THREE.Mesh(
    makeBeamGeo([0.0, 3.16, -3.05], [0.0, 0.52, -0.35], 0.22, 1.62),
    rimBeamMat,
  );
  group.add(rimBeamMesh);

  const rackMeter = createRackMeter(rackMeterMatrix);
  group.add(rackMeter.mesh);

  const floorFog = createFloorFog();
  group.add(floorFog.mesh);

  const dust = createDustPoints(rand);
  group.add(dust.points);

  const sparks = createSparkPoints(rand);
  group.add(sparks.points);

  // Lights: strictly 6 total, exactly 1 casts shadows (keyLight), 2 RectAreaLights.
  // 1. Icy-White Hard Key SpotLight (ONLY shadow caster, calibrated intensity 22 at 3.32m height).
  const keyLight = new THREE.SpotLight(0xe4f3ff, 22, 11, 0.46, 0.38, 2);
  keyLight.position.set(0.12, 3.32, 0.36);
  keyLight.target.position.set(0.0, 0.60, -0.30);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.camera.near = 0.8;
  keyLight.shadow.camera.far = 9.0;
  keyLight.shadow.focus = 1.0;
  group.add(keyLight, keyLight.target);

  // 2. Strong Crimson RIM SpotLight high behind the kit to separate drums & cymbals from the bunker.
  const rimLight = new THREE.SpotLight(0xff1224, 42, 12, 0.66, 0.58, 2);
  rimLight.position.set(0.0, 3.16, -3.05);
  rimLight.target.position.set(0.0, 0.72, -0.26);
  group.add(rimLight, rimLight.target);

  // 3. Violent Blood-Red Backlight SpotLight pouring out through the colossal industrial fan onto wet floor.
  const fanSpot = new THREE.SpotLight(0xff0a16, 36, 12, 0.72, 0.64, 2);
  fanSpot.position.set(0.0, FAN_Y + 0.12, BACK_Z - 0.55);
  fanSpot.target.position.set(0.0, 0.32, -1.55);
  group.add(fanSpot, fanSpot.target);

  // 4. Blood-Red Core PointLight tucked inside the fan tunnel to bathe blades, shroud & concrete arch in red.
  const fanCorePoint = new THREE.PointLight(0xff0e18, 14, 10.5, 2);
  fanCorePoint.position.set(0.0, FAN_Y, BACK_Z - 0.36);
  group.add(fanCorePoint);

  // Cold ambient fill: the bunker is dark, not invisible.
  group.add(new THREE.HemisphereLight(0xa9c8ee, 0x2a1014, 0.5));

  // 5. RectAreaLight #1: icy-white cold steel truss linear light raking left cab stacks & wet concrete puddles.
  const leftColdRect = new THREE.RectAreaLight(0xc2e4ff, 8, 2.25, 0.34);
  leftColdRect.position.set(-1.95, 3.45, -3.40);
  leftColdRect.lookAt(-2.55, 1.05, -3.25);
  group.add(leftColdRect);

  // 6. RectAreaLight #2: icy-white cold steel truss linear light raking right cab stacks & wet concrete puddles.
  const rightColdRect = new THREE.RectAreaLight(0xc2e4ff, 8, 2.25, 0.34);
  rightColdRect.position.set(1.95, 3.45, -3.40);
  rightColdRect.lookAt(2.55, 1.05, -3.25);
  group.add(rightColdRect);

  return {
    group,
    background: new THREE.Color(0x030306),
    fog: new THREE.FogExp2(0x080406, 0.052),
    exposure: 0.95,
    purity: 1,
    update(t, energy = 0, kick = 0) {
      const e = Math.max(0, Math.min(1, energy));
      const k = Math.max(0, Math.min(1, kick));
      const fanAngle = t * FAN_SPEED;

      // Colossal industrial turbine and synced crimson light shafts rotate deterministically.
      fanRotor.rotation.z = fanAngle;
      fanBeams.mesh.rotation.z = fanAngle;

      // Violent red fan light, haze veil, and moving shafts pump forcefully with every kick hit.
      fanBackGlow.mat.uniforms.uTime.value = t;
      fanBackGlow.mat.uniforms.uEnergy.value = e;
      fanBackGlow.mat.uniforms.uKick.value = k;

      fanBeams.mat.uniforms.uTime.value = t;
      fanBeams.mat.uniforms.uBoost.value = 0.35 + e * 0.15 + k * 0.45;

      fanHaze.mat.uniforms.uTime.value = t;
      fanHaze.mat.uniforms.uFanAngle.value = fanAngle;
      fanHaze.mat.uniforms.uEnergy.value = e;
      fanHaze.mat.uniforms.uKick.value = k;

      // Sweeping crimson & cold-white truss moving-head beams.
      movingHeads.updateHeads(t, e, k);

      keyBeamMat.uniforms.uTime.value = t;
      keyBeamMat.uniforms.uBoost.value = 0.92 + e * 0.18;

      rimBeamMat.uniforms.uTime.value = t;
      rimBeamMat.uniforms.uBoost.value = 0.2 + e * 0.1 + k * 0.3;

      // Low floor fog, dust motes, and falling background sparks (stronger with energy).
      floorFog.mat.uniforms.uTime.value = t;
      floorFog.mat.uniforms.uEnergy.value = e;
      floorFog.mat.uniforms.uKick.value = k;

      dust.mat.uniforms.uTime.value = t;
      dust.mat.uniforms.uEnergy.value = e;
      dust.mat.uniforms.uKick.value = k;

      sparks.mat.uniforms.uTime.value = t;
      sparks.mat.uniforms.uEnergy.value = e;
      sparks.mat.uniforms.uKick.value = k;

      // Rack peak meter bars react cleanly to drumming energy and kick hits.
      const microL = 0.06 * Math.sin(t * 9.1) + 0.03 * Math.cos(t * 17.3);
      const microR = 0.06 * Math.cos(t * 8.4 + 0.7) + 0.03 * Math.sin(t * 15.7);
      rackMeter.mat.uniforms.uLevelL.value = Math.max(0.06, Math.min(1.0, 0.12 + e * 0.56 + k * 0.36 + microL * (0.25 + e)));
      rackMeter.mat.uniforms.uLevelR.value = Math.max(0.06, Math.min(1.0, 0.11 + e * 0.54 + k * 0.38 + microR * (0.25 + e)));
      rackMeter.mat.uniforms.uKick.value = k;

      // Emissive tubes & crimson lighting pump with kick; icy key stays rock-steady so drum heads never burn out.
      mats.ledTubeRed.emissiveIntensity = 2.6 + e * 0.6 + k * 1.4;
      mats.ledTubeCold.emissiveIntensity = 2.9 + e * 0.7;
      mats.ampTubeGlow.emissiveIntensity = 2.0 + e * 0.7 + k * 1.3;

      rimLight.intensity = 17 + e * 4 + k * 12;
      fanSpot.intensity = 24 + e * 6 + k * 20;
      fanCorePoint.intensity = 9 + e * 3 + k * 9;
      leftColdRect.intensity = 8 + e * 2;
      rightColdRect.intensity = 8 + e * 2;
    },
  };
}
