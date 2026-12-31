import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { Batch, canvasTexture, normalTexture, prng } from './util.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _m1 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _e1 = new THREE.Euler();
const _s1 = new THREE.Vector3();

// Acoustically splayed 1970s analogue live room dimensions.
const ROOM_H = 4.25;
const BACK_Z = -4.55;
const FRONT_Z = 1.95;

// Side walls splay inward toward the exposed brick back wall to prevent flutter echo and frame the arch.
function wallHalfX(z) {
  const t = (z - BACK_Z) / (FRONT_Z - BACK_Z);
  return 3.32 + 0.54 * t;
}

const WALL_SLOPE = 0.54 / (FRONT_Z - BACK_Z);

function makeTransform(pos, rot = [0, 0, 0], scale = [1, 1, 1]) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
    new THREE.Vector3(...scale),
  );
}

/** Ensures non-indexed position/normal/uv (+ optional extra) attributes before manual mergeGeometries calls. */
function prepGeo(geo, matrix, keepAttrs = ['position', 'normal', 'uv']) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (matrix) g.applyMatrix4(matrix);
  for (const name of Object.keys(g.attributes)) {
    if (!keepAttrs.includes(name)) g.deleteAttribute(name);
  }
  return g;
}

function hash2i(a, b) {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Generates all 12 procedural textures (all <= 1024 px, strictly deterministic). */
function createTextures() {
  // 1-3. Exposed 1970s warm London/terracotta/tobacco running-bond brick wall (color, normal, roughness).
  const drawBrick = (ctx, w, h, mode) => {
    const rows = 16;
    const cols = 8;
    const rh = h / rows;
    const bw = w / cols;
    const mortar = Math.max(2, Math.round(w * 0.0055));

    // Recessed dusty umber mortar bed.
    ctx.fillStyle = mode === 'color' ? '#2c1e16' : mode === 'height' ? '#242424' : '#ececec';
    ctx.fillRect(0, 0, w, h);

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (bw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const bx = c * bw + offset;
        const by = r * rh;
        const ic = ((c % cols) + cols) % cols;
        const h1 = hash2i(ic * 13 + 7, r * 19 + 3);
        const h2 = hash2i(ic * 29 + 11, r * 31 + 5);
        const h3 = hash2i(ic * 41 + 17, r * 43 + 9);

        const rx = bx + mortar;
        const ry = by + mortar;
        const rw = bw - mortar * 2;
        const rh2 = rh - mortar * 2;

        if (mode === 'color') {
          // Warm terracotta, aged tobacco-sienna, amber-ochre & occasional dark clinker brick.
          const clinker = h3 > 0.86 ? 0.52 : 1.0;
          const cr = Math.round((112 + h1 * 56 + (h2 - 0.5) * 18) * clinker);
          const cg = Math.round((48 + h1 * 32 + (h2 - 0.5) * 10) * clinker);
          const cb = Math.round((28 + h1 * 16 + (h2 - 0.5) * 8) * clinker);
          ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
          ctx.fillRect(rx, ry, rw, rh2);

          // Kiln-fired horizontal gradient & edge darkening across each brick.
          const g = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh2);
          g.addColorStop(0, `rgba(215,132,68,${0.08 + h2 * 0.14})`);
          g.addColorStop(0.55, 'rgba(0,0,0,0)');
          g.addColorStop(1, `rgba(22,10,6,${0.18 + h1 * 0.20})`);
          ctx.fillStyle = g;
          ctx.fillRect(rx, ry, rw, rh2);

          // Fired-clay mineral speckles & faint lime dust.
          for (let k = 0; k < 18; k++) {
            const sx = rx + hash2i(ic * 53 + k, r * 17 + k) * rw;
            const sy = ry + hash2i(ic * 11 + k * 3, r * 37 + k) * rh2;
            const sw = 2 + hash2i(k, ic + r * 7) * 8;
            ctx.fillStyle = k % 4 === 0 ? 'rgba(190,152,112,0.12)' : 'rgba(20,9,5,0.22)';
            ctx.fillRect(sx, sy, sw, 2.2);
          }
          ctx.strokeStyle = 'rgba(18,9,5,0.55)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh2 - 1);
        } else if (mode === 'height') {
          const base = Math.round(176 + h1 * 48);
          ctx.fillStyle = `rgb(${base},${base},${base})`;
          ctx.fillRect(rx, ry, rw, rh2);
          ctx.strokeStyle = 'rgb(96,96,96)';
          ctx.lineWidth = Math.max(2, mortar * 0.7);
          ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh2 - 2);
          for (let k = 0; k < 14; k++) {
            const sx = rx + hash2i(ic * 23 + k, r * 13 + k) * (rw - 6);
            const sy = ry + hash2i(ic * 19 + k, r * 29 + k) * (rh2 - 4);
            ctx.fillStyle = k % 2 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.20)';
            ctx.fillRect(sx, sy, 4 + (k % 6), 3);
          }
        } else {
          // Roughness: chalky mortar (0.92), matte fired clay bricks (0.64..0.82).
          const rv = Math.round(162 + h2 * 48);
          ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
          ctx.fillRect(rx, ry, rw, rh2);
        }
      }
    }

    // Subtle overall dusty age patina across the masonry.
    if (mode === 'color') {
      const rand = prng(197301);
      for (let i = 0; i < 2400; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(25,12,7,0.10)' : 'rgba(185,125,75,0.06)';
        ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 5, 2 + rand() * 3);
      }
    }
  };

  const brickColor = canvasTexture(1024, 1024, (ctx, w, h) => drawBrick(ctx, w, h, 'color'), { repeat: [1, 1], srgb: true });
  const brickNormal = normalTexture(1024, 1024, (ctx, w, h) => drawBrick(ctx, w, h, 'height'), 2.8, { repeat: [1, 1] });
  const brickRough = canvasTexture(512, 512, (ctx, w, h) => drawBrick(ctx, w, h, 'rough'), { repeat: [1, 1], srgb: false });

  // 4-6. Worn wide-plank tobacco/amber studio wooden floorboards (color, normal, roughness).
  const drawFloorboards = (ctx, w, h, mode) => {
    const planksX = 10;
    const pw = w / planksX;
    const gap = Math.max(1.5, w * 0.0028);

    ctx.fillStyle = mode === 'color' ? '#120a05' : mode === 'height' ? '#181818' : '#e0e0e0';
    ctx.fillRect(0, 0, w, h);

    for (let col = 0; col < planksX; col++) {
      const px = col * pw;
      const jointY = Math.floor((0.18 + 0.64 * hash2i(col * 17, 1973)) * h);
      const segments = [
        { y0: 0, y1: jointY, id: col * 2 },
        { y0: jointY, y1: h, id: col * 2 + 1 },
      ];

      for (const seg of segments) {
        const h1 = hash2i(seg.id * 11 + 3, 23);
        const h2 = hash2i(seg.id * 29 + 7, 41);
        const rx = px + gap;
        const ry = seg.y0 + gap * 0.7;
        const rw = pw - gap * 2;
        const rh = seg.y1 - seg.y0 - gap * 1.4;
        if (rh <= 2) continue;

        if (mode === 'color') {
          const r = Math.round(74 + h1 * 48 + (h2 - 0.5) * 14);
          const g = Math.round(42 + h1 * 28 + (h2 - 0.5) * 8);
          const b = Math.round(20 + h1 * 13 + (h2 - 0.5) * 5);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(rx, ry, rw, rh);

          // Flowing vintage pine/oak grain fibers.
          const lines = 16;
          for (let k = 0; k < lines; k++) {
            const xOff = rx + ((k + 0.5) / lines) * rw;
            const dark = hash2i(seg.id * 31 + k, 71) > 0.42;
            ctx.strokeStyle = dark ? 'rgba(22,10,4,0.25)' : 'rgba(182,116,52,0.14)';
            ctx.lineWidth = 1.0 + hash2i(k, seg.id) * 2.4;
            ctx.beginPath();
            for (let y = ry; y <= ry + rh; y += 24) {
              const wave = Math.sin(y * 0.014 + seg.id * 2.3 + k * 0.7) * 2.8;
              if (y === ry) ctx.moveTo(xOff + wave, y);
              else ctx.lineTo(xOff + wave, y);
            }
            ctx.stroke();
          }

          // Occasional organic wood knot.
          if (h2 > 0.55 && rh > 160) {
            const kx = rx + rw * (0.28 + h1 * 0.44);
            const ky = ry + rh * (0.30 + h2 * 0.40);
            ctx.fillStyle = 'rgba(24,11,5,0.45)';
            ctx.beginPath();
            ctx.ellipse(kx, ky, 5, 13, 0.08, 0, Math.PI * 2);
            ctx.fill();
          }

          // Dual iron nail heads near butt ends + scuff marks.
          ctx.fillStyle = 'rgba(18,12,10,0.65)';
          for (const nx of [rx + rw * 0.22, rx + rw * 0.78]) {
            ctx.beginPath();
            ctx.arc(nx, ry + 9, 2.2, 0, Math.PI * 2);
            ctx.arc(nx, ry + rh - 9, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }

          // Subtle worn sheen darkening along plank edges.
          ctx.strokeStyle = 'rgba(16,8,4,0.42)';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
        } else if (mode === 'height') {
          const base = Math.round(182 + h1 * 40);
          ctx.fillStyle = `rgb(${base},${base},${base})`;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = 'rgb(98,98,98)';
          ctx.lineWidth = Math.max(1.5, gap);
          ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
          for (let k = 0; k < 10; k++) {
            const f = (k + 0.5) / 10;
            ctx.fillStyle = k % 2 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
            ctx.fillRect(rx + f * rw, ry, Math.max(1, rw * 0.04), rh);
          }
        } else {
          // Satin-worn amber boards (0.30..0.52), rougher scuffs and seams.
          const rv = Math.round(84 + h2 * 52);
          ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
          ctx.fillRect(rx, ry, rw, rh);
          for (let k = 0; k < 6; k++) {
            const sx = rx + hash2i(seg.id + k, 97) * rw;
            const sy = ry + hash2i(k * 7, seg.id) * rh;
            ctx.fillStyle = 'rgba(235,235,235,0.16)';
            ctx.fillRect(sx, sy, rw * 0.25, 18);
          }
        }
      }
    }
  };

  const floorColor = canvasTexture(1024, 1024, (ctx, w, h) => drawFloorboards(ctx, w, h, 'color'), { repeat: [4.2, 4.2], srgb: true });
  const floorNormal = normalTexture(1024, 1024, (ctx, w, h) => drawFloorboards(ctx, w, h, 'height'), 2.3, { repeat: [4.2, 4.2] });
  const floorRough = canvasTexture(512, 512, (ctx, w, h) => drawFloorboards(ctx, w, h, 'rough'), { repeat: [4.2, 4.2], srgb: false });

  // 7. Intricate vintage Persian rug (deep burgundy, amber-gold, tobacco, cream, subtle teal accents).
  const rugColor = canvasTexture(1024, 1024, (ctx, w, h) => {
    const rand = prng(197302);
    const cx = w * 0.5;
    const cy = h * 0.5;

    // Deep oxblood/burgundy base field.
    ctx.fillStyle = '#4c1015';
    ctx.fillRect(0, 0, w, h);

    // Subtle hand-dyed abrash horizontal wool bands across the field.
    for (let y = 0; y < h; y += 6) {
      const a = 0.04 + rand() * 0.06;
      ctx.fillStyle = rand() > 0.5 ? `rgba(118,28,24,${a})` : `rgba(32,7,10,${a})`;
      ctx.fillRect(0, y, w, 6);
    }

    // Helper for 4-way quadrant symmetry so every Persian ornament aligns cleanly.
    const drawSym = (fn) => {
      for (const sx of [1, -1]) {
        for (const sy of [1, -1]) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(sx, sy);
          fn();
          ctx.restore();
        }
      }
    };

    // Outer dark tobacco-indigo frame + multi-band floral borders.
    const borderRect = (inset, stroke, lw) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    };
    borderRect(14, '#1b110d', 28);
    borderRect(44, '#c79346', 18);
    borderRect(62, '#18242b', 16); // Subtle dark teal-slate guard
    borderRect(108, '#231312', 78); // Main wide tobacco-burgundy floral border
    borderRect(154, '#d3a252', 14);
    borderRect(168, '#1b110d', 8);
    borderRect(184, '#6e1b1d', 12);

    // Repeating geometric rosettes & gold diamonds around the main wide border (inset 108).
    const drawBorderRosette = (x, y) => {
      ctx.fillStyle = '#8b2121';
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d8a656';
      ctx.lineWidth = 3;
      ctx.stroke();

      // 8-petal gold & subtle teal blossom.
      for (let p = 0; p < 8; p++) {
        const a = (p / 8) * Math.PI * 2;
        ctx.fillStyle = p % 2 === 0 ? '#e3bc78' : '#2a6b6c';
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 6, 3.2, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#21100e';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    };

    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = 108 + (i / steps) * (w - 216);
      drawBorderRosette(t, 108);
      drawBorderRosette(t, h - 108);
      if (i > 0 && i < steps) {
        drawBorderRosette(108, t);
        drawBorderRosette(w - 108, t);
      }
      // Small brass-gold diamond fillers between rosettes.
      if (i < steps) {
        const m = 108 + ((i + 0.5) / steps) * (w - 216);
        const drawDia = (dx, dy) => {
          ctx.fillStyle = '#c89242';
          ctx.beginPath();
          ctx.moveTo(dx, dy - 10);
          ctx.lineTo(dx + 8, dy);
          ctx.lineTo(dx, dy + 10);
          ctx.lineTo(dx - 8, dy);
          ctx.closePath();
          ctx.fill();
        };
        drawDia(m, 108);
        drawDia(m, h - 108);
        drawDia(108, m);
        drawDia(w - 108, m);
      }
    }

    // Inner amber guard beadwork along inset 44 and 154.
    ctx.fillStyle = '#251410';
    for (let i = 0; i < 42; i++) {
      const p = 44 + (i / 41) * (w - 88);
      ctx.fillRect(p - 3, 41, 6, 6);
      ctx.fillRect(p - 3, h - 47, 6, 6);
      ctx.fillRect(41, p - 3, 6, 6);
      ctx.fillRect(w - 47, p - 3, 6, 6);
    }

    // Four ornate corner spandrels in aged gold, tobacco & muted teal.
    drawSym(() => {
      ctx.fillStyle = '#1d2d33';
      ctx.beginPath();
      ctx.moveTo(322, 322);
      ctx.lineTo(192, 322);
      ctx.quadraticCurveTo(232, 240, 322, 192);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#d4a04e';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.fillStyle = '#c79040';
      ctx.beginPath();
      ctx.arc(285, 285, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5e1418';
      ctx.beginPath();
      ctx.arc(285, 285, 8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Delicate vine-and-blossom arabesque lattice filling the crimson interior.
    drawSym(() => {
      ctx.strokeStyle = 'rgba(218,166,86,0.42)';
      ctx.lineWidth = 2.5;
      for (let gx = 45; gx <= 275; gx += 68) {
        for (let gy = 45; gy <= 275; gy += 68) {
          if (gx + gy < 170) continue;
          ctx.beginPath();
          ctx.moveTo(gx - 22, gy);
          ctx.quadraticCurveTo(gx, gy - 18, gx + 22, gy);
          ctx.quadraticCurveTo(gx, gy + 18, gx - 22, gy);
          ctx.stroke();
          ctx.fillStyle = (gx + gy) % 136 === 0 ? '#2b6b6c' : '#d6a456';
          ctx.beginPath();
          ctx.arc(gx, gy, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#edd29c';
          ctx.beginPath();
          ctx.arc(gx, gy, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });

    // Central stepped & scalloped Persian medallion + axial pendants.
    drawSym(() => {
      // Outer ivory/gold scalloped outline.
      ctx.fillStyle = '#d7a656';
      ctx.beginPath();
      ctx.moveTo(0, 232);
      ctx.quadraticCurveTo(68, 212, 92, 146);
      ctx.quadraticCurveTo(156, 134, 186, 72);
      ctx.quadraticCurveTo(212, 34, 218, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();

      // Deep tobacco-teal intermediate medallion field.
      ctx.fillStyle = '#182b31';
      ctx.beginPath();
      ctx.moveTo(0, 204);
      ctx.quadraticCurveTo(56, 186, 78, 128);
      ctx.quadraticCurveTo(132, 114, 158, 60);
      ctx.quadraticCurveTo(182, 26, 188, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();

      // Inner burgundy star & golden core.
      ctx.fillStyle = '#6c181d';
      ctx.beginPath();
      ctx.moveTo(0, 132);
      ctx.lineTo(42, 86);
      ctx.lineTo(96, 62);
      ctx.lineTo(122, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#e7c37c';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Axial pendant finial at top/bottom of medallion.
      ctx.fillStyle = '#c89444';
      ctx.beginPath();
      ctx.moveTo(0, 294);
      ctx.lineTo(24, 262);
      ctx.lineTo(10, 232);
      ctx.lineTo(0, 232);
      ctx.closePath();
      ctx.fill();
    });

    // Center golden 12-petal starburst rosette.
    ctx.fillStyle = '#dfb05e';
    ctx.beginPath();
    ctx.arc(cx, cy, 52, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.fillStyle = i % 2 === 0 ? '#5c1217' : '#256062';
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32, 14, 6, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f0d6a2';
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fill();

    // Knotted wool pile weave & subtle vintage studio wear patina.
    for (let y = 0; y < h; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255,234,195,0.045)' : 'rgba(12,5,4,0.08)';
      ctx.fillRect(0, y, w, 1.5);
    }
    for (let i = 0; i < 12000; i++) {
      ctx.fillStyle = rand() > 0.48 ? 'rgba(248,225,180,0.055)' : 'rgba(14,6,5,0.10)';
      ctx.fillRect(rand() * w, rand() * h, 2.2, 2.2);
    }
    const wear = ctx.createRadialGradient(cx, cy, 60, cx, cy, 460);
    wear.addColorStop(0, 'rgba(230,196,142,0.08)');
    wear.addColorStop(0.65, 'rgba(0,0,0,0)');
    wear.addColorStop(1, 'rgba(10,4,4,0.28)');
    ctx.fillStyle = wear;
    ctx.fillRect(0, 0, w, h);
  }, { repeat: [1, 1], srgb: true });

  // 8. Woven wool / pebble-grain normal map (shared by Persian rug, burgundy acoustic panels & amp tolex).
  const fabricNormal = normalTexture(512, 512, (ctx, w, h) => {
    const rand = prng(197303);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      const v = Math.round(114 + rand() * 28);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, w, 1.6);
    }
    for (let x = 0; x < w; x += 3) {
      const v = Math.round(112 + rand() * 30);
      ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
      ctx.fillRect(x, 0, 1.6, h);
    }
    for (let i = 0; i < 7500; i++) {
      const v = Math.round(88 + rand() * 80);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(rand() * w, rand() * h, 2.5, 2.5);
    }
  }, 1.5, { repeat: [7, 7] });

  // 9-10. Vintage cream basketweave amplifier grille cloth (with subtle recessed 2x2 speaker cone shadows).
  const drawGrille = (ctx, w, h, heightMode) => {
    ctx.fillStyle = heightMode ? '#747474' : '#cbb48b';
    ctx.fillRect(0, 0, w, h);

    // Classic 1970s cane/cream basketweave pattern.
    const step = 8;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const alt = ((x / step + y / step) & 1) === 0;
        if (heightMode) {
          ctx.fillStyle = alt ? '#d2d2d2' : '#969696';
          ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
          ctx.fillStyle = '#383838';
          ctx.fillRect(x, y, step, 1);
          ctx.fillRect(x, y, 1, step);
        } else {
          ctx.fillStyle = alt ? '#e2cfa8' : '#b79b6f';
          ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
          ctx.fillStyle = alt ? 'rgba(255,244,218,0.28)' : 'rgba(66,44,20,0.34)';
          ctx.fillRect(x + 2, y + 2, step - 4, 2);
          ctx.fillStyle = 'rgba(52,32,14,0.45)';
          ctx.fillRect(x, y, step, 1.2);
          ctx.fillRect(x, y, 1.2, step);
        }
      }
    }

    if (!heightMode) {
      // Subtle ambered dark shadows of 4 recessed 12-inch speaker cones behind the woven cloth.
      for (const sx of [0.27, 0.73]) {
        for (const sy of [0.27, 0.73]) {
          const g = ctx.createRadialGradient(w * sx, h * sy, w * 0.03, w * sx, h * sy, w * 0.21);
          g.addColorStop(0.0, 'rgba(38,22,10,0.28)');
          g.addColorStop(0.28, 'rgba(22,12,6,0.36)');
          g.addColorStop(0.82, 'rgba(28,16,8,0.24)');
          g.addColorStop(1.0, 'rgba(28,16,8,0.0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        }
      }
      // Subtle edge frame vignette where grille meets tolex piping.
      const edge = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.68);
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, 'rgba(28,14,6,0.42)');
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
    }
  };

  const grilleColor = canvasTexture(512, 512, (ctx, w, h) => drawGrille(ctx, w, h, false), { repeat: [1, 1], srgb: true });
  const grilleNormal = normalTexture(512, 512, (ctx, w, h) => drawGrille(ctx, w, h, true), 2.1, { repeat: [1, 1] });

  // 11-12. Warm tobacco/teak timber grain (shared by QRD wooden diffusers, arch casing, beams, console cheeks).
  const drawTimber = (ctx, w, h, heightMode) => {
    const rand = prng(197304);
    ctx.fillStyle = heightMode ? '#8c8c8c' : '#522c16';
    ctx.fillRect(0, 0, w, h);

    const strips = 8;
    const sw = w / strips;
    for (let s = 0; s < strips; s++) {
      const shade = (rand() - 0.5) * 28;
      if (heightMode) {
        const g = Math.round(142 + shade * 0.5);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
      } else {
        ctx.fillStyle = `rgb(${Math.round(92 + shade)},${Math.round(50 + shade * 0.6)},${Math.round(24 + shade * 0.35)})`;
      }
      ctx.fillRect(s * sw, 0, sw, h);
    }

    for (let i = 0; i < 400; i++) {
      const x0 = rand() * w;
      const amp = 4 + rand() * 14;
      const freq = 0.005 + rand() * 0.011;
      const phase = rand() * Math.PI * 2;
      const dark = rand() > 0.38;
      ctx.strokeStyle = heightMode
        ? (dark ? 'rgba(38,38,38,0.18)' : 'rgba(232,232,232,0.14)')
        : (dark ? `rgba(24,10,4,${0.14 + rand() * 0.24})` : `rgba(176,104,44,${0.10 + rand() * 0.16})`);
      ctx.lineWidth = 0.9 + rand() * 3.0;
      ctx.beginPath();
      for (let y = 0; y <= h; y += 32) {
        const x = x0 + Math.sin(y * freq + phase) * amp;
        if (y === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = heightMode ? 'rgba(22,22,22,0.22)' : 'rgba(18,8,3,0.26)';
      ctx.fillRect(rand() * w, rand() * h, 1.3, 12 + rand() * 38);
    }
  };

  const timberColor = canvasTexture(1024, 1024, (ctx, w, h) => drawTimber(ctx, w, h, false), { repeat: [1, 1], srgb: true });
  const timberNormal = normalTexture(512, 512, (ctx, w, h) => drawTimber(ctx, w, h, true), 1.7, { repeat: [1, 1] });

  return {
    brickColor,
    brickNormal,
    brickRough,
    floorColor,
    floorNormal,
    floorRough,
    rugColor,
    fabricNormal,
    grilleColor,
    grilleNormal,
    timberColor,
    timberNormal,
  };
}

/** Scales world-metre UVs on extruded brick geometry so running-bond bricks have realistic ~22.5x8.4 cm scale. */
function scaleBrickUV(geo, uPerMetre = 0.56, vPerMetre = 0.74) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uPerMetre, uv.getY(i) * vPerMetre);
  }
  return geo;
}

/** Builds a splayed side wall plane along the room's trapezoidal acoustic profile. */
function buildSplayedWallPlane(side, z0, z1, y0, y1) {
  const x0 = side * wallHalfX(z0);
  const x1 = side * wallHalfX(z1);
  const len = Math.hypot(x1 - x0, z1 - z0);
  const h = y1 - y0;
  const cx = (x0 + x1) * 0.5;
  const cz = (z0 + z1) * 0.5;
  const rotY = Math.atan2(-side, WALL_SLOPE * side);
  const geo = new THREE.PlaneGeometry(len, h);
  scaleBrickUV(geo, len * 0.56, h * 0.74);
  return { geo, matrix: makeTransform([cx, (y0 + y1) * 0.5, cz], [0, rotY, 0]) };
}

/** Adds a stepped Quadratic Residue (QRD) wooden acoustic diffuser bay with shadow-box frame. */
function addQrdDiffuser(solidBatch, mats, pos, rotY, width, height, depth, seed) {
  const m = makeTransform(pos, [0, rotY, 0]);
  const add = (geo, mat, p, r = [0, 0, 0]) => {
    solidBatch.add(geo, mat, m.clone().multiply(makeTransform(p, r)));
  };

  // Outer beveled dark-timber surround frame.
  const ft = 0.042;
  const fd = depth + 0.04;
  add(new RoundedBoxGeometry(width + ft * 2, ft, fd, 2, 0.008), mats.darkTimber, [0, height / 2 + ft / 2, fd * 0.5]);
  add(new RoundedBoxGeometry(width + ft * 2, ft, fd, 2, 0.008), mats.darkTimber, [0, -height / 2 - ft / 2, fd * 0.5]);
  add(new RoundedBoxGeometry(ft, height, fd, 2, 0.008), mats.darkTimber, [-width / 2 - ft / 2, 0, fd * 0.5]);
  add(new RoundedBoxGeometry(ft, height, fd, 2, 0.008), mats.darkTimber, [width / 2 + ft / 2, 0, fd * 0.5]);
  add(new THREE.BoxGeometry(width, height, 0.014), mats.darkTimber, [0, 0, 0.007]);

  // Real quadratic residue depth wells (n^2 mod 7) split vertically across 2 tiers for rich light-catching relief.
  const qrd7 = [0, 1, 4, 2, 2, 4, 1];
  const cols = 7;
  const tiers = 3;
  const cellW = width / cols;
  const cellH = height / tiers;
  const divider = new THREE.BoxGeometry(0.009, height, depth * 0.85);

  for (let c = 0; c < cols; c++) {
    const cx = -width / 2 + (c + 0.5) * cellW;
    if (c > 0) add(divider, mats.darkTimber, [cx - cellW / 2, 0, depth * 0.42]);
    for (let t = 0; t < tiers; t++) {
      const cy = -height / 2 + (t + 0.5) * cellH;
      const idx = (c + t * 2 + seed) % qrd7.length;
      const stepD = 0.024 + (qrd7[idx] / 4) * (depth - 0.028);
      const block = new RoundedBoxGeometry(cellW - 0.014, cellH - 0.014, stepD, 2, 0.004);
      add(block, (c + t) % 3 === 0 ? mats.darkTimber : mats.timber, [cx, cy, 0.012 + stepD * 0.5]);
    }
  }
  // Subtle brass acoustic badge plate centered on bottom frame lip.
  add(new THREE.BoxGeometry(0.09, 0.018, 0.008), mats.brass, [0, -height / 2 - ft * 0.5, fd + 0.002]);
}

/** Builds the live room shell, Persian rug, exposed brick wall with real 3D arched opening, trusses & QRD diffusers. */
function buildArchitecture(bgBatch, solidBatch, glowBatch, mats, rand) {
  // 1. Worn wooden plank studio floor.
  bgBatch.add(new THREE.PlaneGeometry(10.8, 10.6), mats.floor, [0, 0, -1.5], [-Math.PI / 2, 0, 0]);

  // 2. Intricate rectangular Persian rug under the drum kit (referencing LAYOUT so the kit sits centered on it).
  const kitCx = (LAYOUT.kick.pos[0] + LAYOUT.snare.pos[0]) * 0.5 + 0.08;
  const kitCz = (LAYOUT.kick.pos[2] + LAYOUT.snare.pos[2]) * 0.5 + 0.02;
  const rugW = 2.92;
  const rugD = 2.42;
  const rugRot = 0.032;
  const rugM = makeTransform([kitCx, 0.006, kitCz], [0, rugRot, 0]);
  bgBatch.add(new RoundedBoxGeometry(rugW, 0.012, rugD, 2, 0.004), mats.rug, rugM);

  // Delicate cream knotted fringe tassels along left and right short ends of the Persian rug.
  const tasselGeo = new THREE.BoxGeometry(0.055, 0.004, 0.014);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 38; i++) {
      const fz = -rugD * 0.48 + (i / 37) * (rugD * 0.96);
      const jitter = (rand() - 0.5) * 0.012;
      solidBatch.add(tasselGeo, mats.cream, rugM.clone().multiply(makeTransform([side * (rugW * 0.5 + 0.028), -0.002, fz + jitter], [0, jitter * 4, 0])));
    }
  }

  // 3. Exposed warm brick back wall with a real 3D arched opening into the control room.
  // Arch geometry: sill y = 0.78, springing line y = 1.48, graceful elliptical crown y = 2.18, half-width = 1.50.
  const archHalfW = 1.50;
  const sillY = 0.78;
  const springY = 1.48;
  const archRy = 0.70; // Crown at y = 2.18 (fully visible arch sweep in both landscape and portrait!)
  const wallHalfW = wallHalfX(BACK_Z) + 0.28;
  const wallThick = 0.36;

  const backShape = new THREE.Shape();
  backShape.moveTo(-wallHalfW, 0);
  backShape.lineTo(wallHalfW, 0);
  backShape.lineTo(wallHalfW, ROOM_H);
  backShape.lineTo(-wallHalfW, ROOM_H);
  backShape.closePath();

  const archHole = new THREE.Path();
  archHole.moveTo(-archHalfW, sillY);
  archHole.lineTo(archHalfW, sillY);
  archHole.lineTo(archHalfW, springY);
  const archSegs = 28;
  for (let i = 1; i <= archSegs; i++) {
    const a = (i / archSegs) * Math.PI;
    archHole.lineTo(Math.cos(a) * archHalfW, springY + Math.sin(a) * archRy);
  }
  archHole.closePath();
  backShape.holes.push(archHole);

  const brickBackGeo = new THREE.ExtrudeGeometry(backShape, {
    depth: wallThick,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 24,
  });
  scaleBrickUV(brickBackGeo, 0.56, 0.74);
  bgBatch.add(brickBackGeo, mats.brick, [0, 0, BACK_Z - wallThick]);

  // 3D beveled brick voussoir header stones radiating cleanly around the arch curve (hero architectural relief!).
  const voussoirs = 23;
  const vGeo = new RoundedBoxGeometry(0.115, 0.21, 0.055, 2, 0.010);
  for (let i = 0; i < voussoirs; i++) {
    const a = ((i + 0.5) / voussoirs) * Math.PI;
    const vx = Math.cos(a) * (archHalfW + 0.095);
    const vy = springY + Math.sin(a) * (archRy + 0.095);
    // Tangent along ellipse (dx, dy) = (-a*sin, b*cos), radial outward normal angle:
    const nx = Math.cos(a) * archRy;
    const ny = Math.sin(a) * archHalfW;
    const rotZ = Math.atan2(ny, nx) - Math.PI / 2;
    const isKeystone = i === Math.floor(voussoirs / 2);
    bgBatch.add(vGeo, mats.brick, [vx, vy, BACK_Z + (isKeystone ? 0.032 : 0.018)], [0, 0, rotZ], isKeystone ? [1.22, 1.24, 1.25] : [1, 1, 1]);
  }

  // Deep timber sill ledge, vertical window jamb trim, arched timber inner liner & brass reveal strip.
  solidBatch.add(new RoundedBoxGeometry(archHalfW * 2 + 0.34, 0.075, wallThick + 0.14, 3, 0.014), mats.timber, [0, sillY - 0.032, BACK_Z - wallThick * 0.5 + 0.03]);
  solidBatch.add(new THREE.BoxGeometry(archHalfW * 2 + 0.28, 0.014, 0.025), mats.brass, [0, sillY + 0.008, BACK_Z + 0.068]);

  const jambGeo = new RoundedBoxGeometry(0.075, springY - sillY + 0.06, wallThick + 0.06, 2, 0.010);
  solidBatch.add(jambGeo, mats.darkTimber, [-archHalfW + 0.02, (sillY + springY) * 0.5, BACK_Z - wallThick * 0.5]);
  solidBatch.add(jambGeo, mats.darkTimber, [archHalfW - 0.02, (sillY + springY) * 0.5, BACK_Z - wallThick * 0.5]);

  // Curved timber arch casing lining the window perimeter.
  const casingSegGeo = new RoundedBoxGeometry(0.16, 0.062, wallThick + 0.04, 2, 0.008);
  const brassSpacerGeo = new THREE.BoxGeometry(0.155, 0.016, 0.022);
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI;
    const cx = Math.cos(a) * (archHalfW - 0.018);
    const cy = springY + Math.sin(a) * (archRy - 0.018);
    const tx = -Math.sin(a) * archHalfW;
    const ty = Math.cos(a) * archRy;
    const rotZ = Math.atan2(ty, tx);
    solidBatch.add(casingSegGeo, mats.darkTimber, [cx, cy, BACK_Z - wallThick * 0.5], [0, 0, rotZ]);
    solidBatch.add(brassSpacerGeo, mats.brass, [cx, cy, BACK_Z - wallThick * 0.5], [0, 0, rotZ]);
  }

  // Two slender dark-timber vertical mullions dividing the arched glass into 3 acoustic bays.
  for (const mx of [-0.90, 0.90]) {
    const archTopAtX = springY + archRy * Math.sqrt(Math.max(0, 1 - (mx / archHalfW) ** 2));
    const mh = archTopAtX - sillY;
    solidBatch.add(new RoundedBoxGeometry(0.036, mh, 0.065, 2, 0.005), mats.darkTimber, [mx, sillY + mh * 0.5, BACK_Z - 0.10]);
    solidBatch.add(new THREE.BoxGeometry(0.010, mh, 0.072), mats.brass, [mx, sillY + mh * 0.5, BACK_Z - 0.10]);
  }

  // Double-glazed acoustic glass panes inside the arch (outer tilted +6 deg, inner tilted -5 deg to break reflections).
  const glassShape = new THREE.Shape();
  glassShape.moveTo(-archHalfW + 0.02, sillY + 0.01);
  glassShape.lineTo(archHalfW - 0.02, sillY + 0.01);
  glassShape.lineTo(archHalfW - 0.02, springY);
  for (let i = 1; i <= 24; i++) {
    const a = (i / 24) * Math.PI;
    glassShape.lineTo(Math.cos(a) * (archHalfW - 0.02), springY + Math.sin(a) * (archRy - 0.02));
  }
  glassShape.closePath();
  const glassGeo = new THREE.ShapeGeometry(glassShape, 24);
  glassGeo.translate(0, -1.48, 0); // Pivot around window mid-height for clean acoustic tilt.
  glowBatch.add(glassGeo, mats.controlGlass, [0, 1.48, BACK_Z - 0.09], [0.095, 0, 0]);
  glowBatch.add(glassGeo, mats.controlGlass, [0, 1.48, BACK_Z - 0.27], [-0.080, 0, 0]);

  // 4. Splayed side brick walls + vertical structural timber pilasters + burgundy acoustic bays + QRD wooden diffusers.
  for (const side of [-1, 1]) {
    const wall = buildSplayedWallPlane(side, BACK_Z, FRONT_Z, 0, ROOM_H);
    bgBatch.add(wall.geo, mats.brick, wall.matrix);

    const rotY = Math.atan2(-side, WALL_SLOPE * side);

    // Baseboard skirting along splayed side walls.
    const zLen = Math.hypot(wallHalfX(FRONT_Z) - wallHalfX(BACK_Z), FRONT_Z - BACK_Z);
    const xm = side * wallHalfX((BACK_Z + FRONT_Z) * 0.5);
    solidBatch.add(new RoundedBoxGeometry(zLen, 0.18, 0.07, 2, 0.01), mats.darkTimber, [xm - side * 0.03, 0.09, (BACK_Z + FRONT_Z) * 0.5], [0, rotY, 0]);

    // Exposed structural timber wall columns + brass tie brackets.
    for (const pz of [-4.45, -3.15, -1.85, -0.55, 0.85]) {
      const px = side * (wallHalfX(pz) - 0.08);
      solidBatch.add(new RoundedBoxGeometry(0.16, ROOM_H - 0.16, 0.18, 2, 0.016), mats.darkTimber, [px, ROOM_H * 0.5, pz], [0, rotY, 0]);
      solidBatch.add(new RoundedBoxGeometry(0.19, 0.12, 0.20, 2, 0.008), mats.brass, [px, ROOM_H - 0.36, pz], [0, rotY, 0]);
    }

    // Three deep QRD wooden acoustic diffuser bays along each splayed side wall!
    const diffZs = [-3.78, -2.48, -1.22];
    diffZs.forEach((dz, idx) => {
      const dx = side * (wallHalfX(dz) - 0.01);
      addQrdDiffuser(solidBatch, mats, [dx, 1.82, dz], rotY, 0.94, 1.82, 0.11, idx * 3 + (side > 0 ? 2 : 0));

      // Burgundy woven fabric acoustic panel above each diffuser bay.
      const mUpper = makeTransform([dx, 3.35, dz], [0, rotY, 0]);
      solidBatch.add(new RoundedBoxGeometry(0.98, 0.72, 0.055, 2, 0.01), mats.darkTimber, mUpper.clone().multiply(makeTransform([0, 0, 0.028])));
      bgBatch.add(new THREE.PlaneGeometry(0.88, 0.62), mats.burgundyFabric, mUpper.clone().multiply(makeTransform([0, 0, 0.058])));
    });

    // Corner burgundy fabric bass-trap wedge framing back brick corners.
    const cx = side * (wallHalfX(BACK_Z) - 0.24);
    const trapM = makeTransform([cx, ROOM_H * 0.5, BACK_Z + 0.18], [0, -side * Math.PI * 0.25, 0]);
    solidBatch.add(new RoundedBoxGeometry(0.46, ROOM_H - 0.18, 0.12, 2, 0.014), mats.darkTimber, trapM);
    bgBatch.add(new THREE.PlaneGeometry(0.38, ROOM_H - 0.32), mats.burgundyFabric, trapM.clone().multiply(makeTransform([0, 0, 0.065])));
  }

  // Two vertical QRD wooden diffusers flanking the outer exposed brick back wall beside the amp stacks.
  addQrdDiffuser(solidBatch, mats, [-2.55, 2.38, BACK_Z + 0.01], 0, 0.82, 1.48, 0.10, 5);
  addQrdDiffuser(solidBatch, mats, [2.55, 2.38, BACK_Z + 0.01], 0, 0.82, 1.48, 0.10, 1);

  // Heavy baseboard on back wall beneath the brick & window.
  solidBatch.add(new RoundedBoxGeometry(wallHalfW * 2, 0.18, 0.08, 2, 0.012), mats.darkTimber, [0, 0.09, BACK_Z + 0.04]);

  // 5. Timber-trussed studio ceiling with dark acoustic cloud baffles & industrial lighting conduit.
  bgBatch.add(new THREE.PlaneGeometry(8.6, 7.6), mats.darkAcoustic, [0, ROOM_H, -1.35], [Math.PI / 2, 0, 0]);
  for (const bz of [-4.25, -3.15, -1.85, -0.55, 0.75]) {
    const span = wallHalfX(bz) * 2 + 0.12;
    solidBatch.add(new RoundedBoxGeometry(span, 0.22, 0.16, 2, 0.018), mats.timber, [0, ROOM_H - 0.11, bz]);
    solidBatch.add(new THREE.BoxGeometry(span, 0.018, 0.175), mats.brass, [0, ROOM_H - 0.22, bz]);
    // Diagonal timber knee-braces tying ceiling beams into side posts.
    for (const side of [-1, 1]) {
      const kx = side * (wallHalfX(bz) - 0.44);
      solidBatch.add(new RoundedBoxGeometry(0.11, 0.78, 0.11, 2, 0.01), mats.darkTimber, [kx, ROOM_H - 0.44, bz], [0, 0, side * 0.78]);
    }
  }

  // Suspended angled acoustic ceiling clouds + dark-iron lighting pipe & studio Fresnel cans.
  for (const cz of [-2.50, -1.20]) {
    solidBatch.add(new RoundedBoxGeometry(3.4, 0.075, 0.88, 2, 0.012), mats.darkTimber, [0, ROOM_H - 0.42, cz], [0.06, 0, 0]);
    bgBatch.add(new THREE.PlaneGeometry(3.2, 0.76), mats.burgundyFabric, [0, ROOM_H - 0.462, cz], [Math.PI / 2 + 0.06, 0, 0]);
  }
  const pipe = new THREE.CylinderGeometry(0.022, 0.022, 5.6, 10);
  solidBatch.add(pipe, mats.matteBlack, [0, 3.45, -3.05], [0, 0, Math.PI / 2]);
  solidBatch.add(pipe, mats.matteBlack, [0, 3.45, 0.36], [0, 0, Math.PI / 2]);

  // Physical Fresnel spotlight housings grounded on the overhead iron pipes (matching our key, rim & wash lights!).
  const addFresnelCan = (pos, target) => {
    _v1.set(...pos);
    _v2.set(...target);
    const dir = _v2.clone().sub(_v1).normalize();
    _q1.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const fm = new THREE.Matrix4().compose(_v1, _q1, _s1.set(1, 1, 1));
    solidBatch.add(new THREE.CylinderGeometry(0.095, 0.105, 0.24, 16), mats.matteBlack, fm.clone().multiply(makeTransform([0, 0, 0], [Math.PI / 2, 0, 0])));
    solidBatch.add(new THREE.TorusGeometry(0.096, 0.010, 8, 18), mats.brass, fm.clone().multiply(makeTransform([0, 0, 0.12])));
    glowBatch.add(new THREE.CircleGeometry(0.082, 16), mats.edisonFilament, fm.clone().multiply(makeTransform([0, 0, 0.118])));
  };
  addFresnelCan([0.25, 3.30, -3.05], [0.0, 0.72, -0.25]);
  addFresnelCan([-1.85, 3.36, -3.05], [-2.25, 0.65, -3.15]);
  addFresnelCan([1.85, 3.36, -3.05], [2.25, 0.65, -3.15]);
}

/** Builds the control room interior behind the arched window: mixing desk, warm lamps, outboard rack & 2" tape machine. */
function buildControlRoom(bgBatch, solidBatch, glowBatch, mats) {
  const crFrontZ = BACK_Z - 0.36; // -4.91
  const crBackZ = -6.48;
  const crHalfW = 2.35;
  const crH = 3.05;

  // 1. Booth enclosure (warm wood side walls, burgundy acoustic back panel, dark soffit + subtle teal cove lights).
  bgBatch.add(new THREE.PlaneGeometry(crHalfW * 2, 2.2), mats.floor, [0, 0.02, -5.65], [-Math.PI / 2, 0, 0]);
  bgBatch.add(new THREE.PlaneGeometry(crHalfW * 2, crH), mats.burgundyFabric, [0, crH * 0.5, crBackZ]);
  bgBatch.add(new THREE.PlaneGeometry(crHalfW * 2, 2.2), mats.darkAcoustic, [0, crH, -5.65], [Math.PI / 2, 0, 0]);

  for (const side of [-1, 1]) {
    solidBatch.add(new THREE.PlaneGeometry(2.0, crH), mats.timber, [side * crHalfW, crH * 0.5, -5.65], [0, -side * Math.PI / 2, 0]);
    // Vertical acoustic timber ribs on booth rear wall.
    for (let i = 0; i < 6; i++) {
      const rx = side * (0.35 + i * 0.32);
      solidBatch.add(new RoundedBoxGeometry(0.055, crH - 0.3, 0.05, 2, 0.008), mats.darkTimber, [rx, crH * 0.5, crBackZ + 0.03]);
    }
  }
  // Subtle teal cove light strips tucked along the control room upper valence & rear acoustic frieze (explains teal spill!).
  glowBatch.add(new THREE.BoxGeometry(3.4, 0.042, 0.04), mats.tealCove, [0, 2.04, crBackZ + 0.06]);
  glowBatch.add(new THREE.BoxGeometry(2.8, 0.035, 0.03), mats.tealCove, [0, 2.48, crFrontZ - 0.14]);

  // 2. Hero 1970s 24-Channel Analog Mixing Console positioned right inside the arched window.
  const deskZ = -5.26;
  const deskW = 2.26;
  // Console plinth & heavy beveled walnut side cheeks.
  solidBatch.add(new RoundedBoxGeometry(deskW - 0.12, 0.78, 0.72, 2, 0.015), mats.matteBlack, [0, 0.40, deskZ]);
  const cheekGeo = new RoundedBoxGeometry(0.085, 0.62, 0.86, 3, 0.016);
  solidBatch.add(cheekGeo, mats.timber, [-deskW * 0.5, 1.02, deskZ], [0.22, 0, 0]);
  solidBatch.add(cheekGeo, mats.timber, [deskW * 0.5, 1.02, deskZ], [0.22, 0, 0]);

  // Burgundy padded leather front armrest bolster facing the window sill.
  solidBatch.add(new RoundedBoxGeometry(deskW - 0.06, 0.085, 0.11, 3, 0.032), mats.burgundyFabric, [0, 0.83, deskZ + 0.36]);

  // Sloped charcoal console chassis + raised meter bridge casing.
  solidBatch.add(new RoundedBoxGeometry(deskW - 0.08, 0.12, 0.68, 2, 0.012), mats.matteBlack, [0, 0.96, deskZ + 0.04], [0.48, 0, 0]);
  solidBatch.add(new RoundedBoxGeometry(deskW + 0.02, 0.34, 0.24, 3, 0.016), mats.timber, [0, 1.30, deskZ - 0.28], [0.06, 0, 0]);
  solidBatch.add(new RoundedBoxGeometry(deskW - 0.06, 0.28, 0.22, 2, 0.010), mats.matteBlack, [0, 1.30, deskZ - 0.26], [0.06, 0, 0]);

  // Physical 3D channel fader caps & brass rotary EQ knobs across the console deck for authentic silhouette!
  const faderCap = new RoundedBoxGeometry(0.016, 0.014, 0.028, 2, 0.003);
  const eqKnob = new THREE.CylinderGeometry(0.009, 0.010, 0.016, 8);
  const randDesk = prng(197305);
  for (let ch = 0; ch < 24; ch++) {
    const cx = -deskW * 0.45 + (ch / 23) * (deskW * 0.90);
    const faderSlide = (randDesk() - 0.5) * 0.12;
    const fz = deskZ + 0.22 + faderSlide * 0.88;
    const fy = 0.91 - faderSlide * 0.46;
    solidBatch.add(faderCap, ch >= 10 && ch <= 13 ? mats.tolexBurgundy : mats.cream, [cx, fy, fz], [0.48, 0, 0]);
    for (let row = 0; row < 3; row++) {
      const rz = deskZ + 0.04 - row * 0.085;
      const ry = 1.00 + row * 0.044;
      solidBatch.add(eqKnob, row === 0 ? mats.brass : mats.matteBlack, [cx, ry, rz], [0.48, 0, 0]);
    }
  }

  // Pair of vintage wooden studio monitor speakers perched atop the meter bridge.
  for (const side of [-1, 1]) {
    const sm = makeTransform([side * 0.86, 1.61, deskZ - 0.29], [0, -side * 0.18, 0]);
    solidBatch.add(new RoundedBoxGeometry(0.28, 0.30, 0.22, 2, 0.012), mats.darkTimber, sm);
    solidBatch.add(new THREE.CylinderGeometry(0.072, 0.056, 0.018, 18), mats.cream, sm.clone().multiply(makeTransform([0, -0.045, 0.106], [Math.PI / 2, 0, 0])));
    solidBatch.add(new THREE.CylinderGeometry(0.026, 0.026, 0.016, 14), mats.matteBlack, sm.clone().multiply(makeTransform([0, -0.045, 0.112], [Math.PI / 2, 0, 0])));
    solidBatch.add(new THREE.CylinderGeometry(0.028, 0.030, 0.015, 14), mats.brass, sm.clone().multiply(makeTransform([0, 0.075, 0.106], [Math.PI / 2, 0, 0])));
  }

  // Two warm articulated brass control-room banker/gooseneck desk lamps glowing warmly inside the booth.
  for (const side of [-1, 1]) {
    const lx = side * 1.18;
    const lz = deskZ - 0.14;
    const ly = 1.38;
    solidBatch.add(new THREE.CylinderGeometry(0.045, 0.058, 0.024, 14), mats.brass, [lx, ly, lz]);
    solidBatch.add(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 10), mats.brass, [lx, ly + 0.17, lz], [0, 0, -side * 0.14]);
    const shadeM = makeTransform([lx - side * 0.07, ly + 0.34, lz + 0.05], [0.22, -side * 0.25, side * 0.18]);
    solidBatch.add(new THREE.CylinderGeometry(0.038, 0.095, 0.10, 18, 1, true), mats.brass, shadeM);
    glowBatch.add(new THREE.SphereGeometry(0.036, 12, 10), mats.edisonFilament, shadeM.clone().multiply(makeTransform([0, -0.025, 0])));
  }

  // 3. Classic 2-Inch Analog Reel-to-Reel Tape Machine on the back-right of the control room.
  const tmRoot = makeTransform([0.96, 0, -5.94], [0, -0.34, 0]);
  const addTm = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
    solidBatch.add(geo, mat, tmRoot.clone().multiply(makeTransform(p, r)));
  };
  // Console pedestal + walnut side cheeks + tilted brushed-steel transport plate.
  addTm(new RoundedBoxGeometry(0.74, 1.06, 0.50, 2, 0.018), mats.matteBlack, [0, 0.53, 0]);
  addTm(new RoundedBoxGeometry(0.055, 1.06, 0.52, 2, 0.014), mats.timber, [-0.38, 0.53, 0]);
  addTm(new RoundedBoxGeometry(0.055, 1.06, 0.52, 2, 0.014), mats.timber, [0.38, 0.53, 0]);

  // Tilted upper transport deck (y = 1.06..1.84, facing slightly upward & right through the window!).
  const deckM = tmRoot.clone().multiply(makeTransform([0, 1.46, 0.03], [-0.22, 0, 0]));
  solidBatch.add(new RoundedBoxGeometry(0.78, 0.72, 0.24, 2, 0.016), mats.timber, deckM);
  solidBatch.add(new RoundedBoxGeometry(0.70, 0.64, 0.04, 2, 0.008), mats.brushedSteel, deckM.clone().multiply(makeTransform([0, 0, 0.115])));

  // Headblock shield, pinch roller, brass tension guides & dark magnetic tape pancakes behind the spinning reels!
  solidBatch.add(new RoundedBoxGeometry(0.24, 0.12, 0.06, 2, 0.010), mats.chrome, deckM.clone().multiply(makeTransform([0, -0.18, 0.155])));
  for (const sx of [-0.22, -0.11, 0.11, 0.22]) {
    solidBatch.add(new THREE.CylinderGeometry(0.022, 0.022, 0.045, 14), mats.chrome, deckM.clone().multiply(makeTransform([sx, -0.17, 0.15], [Math.PI / 2, 0, 0])));
  }
  // Static dark magnetic tape spools sitting right behind the rotating aluminum flanges.
  const tapePancake = new THREE.CylinderGeometry(0.115, 0.115, 0.024, 28);
  solidBatch.add(tapePancake, mats.darkTimber, deckM.clone().multiply(makeTransform([-0.18, 0.13, 0.148], [Math.PI / 2, 0, 0])));
  solidBatch.add(tapePancake, mats.darkTimber, deckM.clone().multiply(makeTransform([0.18, 0.13, 0.148], [Math.PI / 2, 0, 0])));

  // Glowing ruby REC + amber PLAY transport buttons on the tape deck.
  glowBatch.add(new THREE.BoxGeometry(0.036, 0.026, 0.016), mats.rubyJewel, deckM.clone().multiply(makeTransform([0.22, -0.26, 0.14])));
  glowBatch.add(new THREE.BoxGeometry(0.036, 0.026, 0.016), mats.edisonFilament, deckM.clone().multiply(makeTransform([0.16, -0.26, 0.14])));

  // Overhead tape-machine VU meter bridge housing (y = 1.84..2.04).
  const tmMeterM = tmRoot.clone().multiply(makeTransform([0, 1.94, -0.02], [0.06, 0, 0]));
  solidBatch.add(new RoundedBoxGeometry(0.74, 0.22, 0.20, 2, 0.014), mats.timber, tmMeterM);
  solidBatch.add(new RoundedBoxGeometry(0.68, 0.17, 0.19, 2, 0.008), mats.matteBlack, tmMeterM.clone().multiply(makeTransform([0, 0, 0.015])));

  // Rotating 10.5-inch brushed aluminum NAB reel geometry (3 classic trapezoidal cutout windows!).
  const makeNabReelGeo = () => {
    const outer = new THREE.Shape();
    outer.absarc(0, 0, 0.148, 0, Math.PI * 2, false);
    // Center NAB hub hole.
    const hub = new THREE.Path();
    hub.absarc(0, 0, 0.036, 0, Math.PI * 2, true);
    outer.holes.push(hub);
    // Three signature studio reel cutout slots.
    for (let i = 0; i < 3; i++) {
      const a0 = (i / 3) * Math.PI * 2 + 0.24;
      const a1 = a0 + 1.15;
      const rIn = 0.056;
      const rOut = 0.128;
      const slot = new THREE.Path();
      slot.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
      slot.lineTo(Math.cos(a0) * rOut, Math.sin(a0) * rOut);
      for (let s = 1; s <= 6; s++) {
        const a = a0 + (a1 - a0) * (s / 6);
        slot.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
      }
      slot.lineTo(Math.cos(a1) * rIn, Math.sin(a1) * rIn);
      for (let s = 5; s >= 0; s--) {
        const a = a0 + (a1 - a0) * (s / 6);
        slot.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      }
      slot.closePath();
      outer.holes.push(slot);
    }
    const flange = prepGeo(new THREE.ExtrudeGeometry(outer, { depth: 0.008, bevelEnabled: false, curveSegments: 24 }));
    const hubCap = prepGeo(new THREE.CylinderGeometry(0.038, 0.042, 0.028, 16), makeTransform([0, 0, 0.012], [Math.PI / 2, 0, 0]));
    return mergeGeometries([flange, hubCap]);
  };
  const reelGeo = makeNabReelGeo();
  const reelLeftPivot = new THREE.Group();
  const reelRightPivot = new THREE.Group();
  reelLeftPivot.applyMatrix4(deckM.clone().multiply(makeTransform([-0.18, 0.13, 0.162])));
  reelRightPivot.applyMatrix4(deckM.clone().multiply(makeTransform([0.18, 0.13, 0.162])));
  const reelLeftMesh = new THREE.Mesh(reelGeo, mats.brushedSteel);
  const reelRightMesh = new THREE.Mesh(reelGeo, mats.brushedSteel);
  reelLeftPivot.add(reelLeftMesh);
  reelRightPivot.add(reelRightMesh);

  // 4. Vintage Walnut Outboard Tube Compressor / EQ Rack on the back-left of the control room.
  const rackM = makeTransform([-0.98, 0, -5.94], [0, 0.34, 0]);
  solidBatch.add(new RoundedBoxGeometry(0.62, 1.88, 0.44, 2, 0.018), mats.timber, rackM.clone().multiply(makeTransform([0, 0.94, 0])));
  solidBatch.add(new RoundedBoxGeometry(0.54, 1.72, 0.03, 2, 0.008), mats.matteBlack, rackM.clone().multiply(makeTransform([0, 0.96, 0.212])));
  const rackKnob = new THREE.CylinderGeometry(0.018, 0.020, 0.022, 10);
  for (let row = 0; row < 4; row++) {
    const ry = 1.06 + row * 0.21;
    for (const kx of [-0.18, -0.09, 0.16]) {
      solidBatch.add(rackKnob, mats.brass, rackM.clone().multiply(makeTransform([kx, ry, 0.236], [Math.PI / 2, 0, 0])));
    }
  }

  // Matrices for all 4 glowing control-room display panels merged into ONE single shader draw call!
  const consolePanels = {
    faderBed: makeTransform([0, 1.028, deskZ + 0.055], [-Math.PI / 2 + 0.48, 0, 0]),
    meterBridge: makeTransform([0, 1.305, deskZ - 0.145], [0.06, 0, 0]),
    tapeMeters: tmMeterM.clone().multiply(makeTransform([0, 0, 0.114])),
    rackFace: rackM.clone().multiply(makeTransform([0, 1.38, 0.232])),
  };

  return { reelLeftMesh, reelRightMesh, reelLeftPivot, reelRightPivot, consolePanels };
}

/** Single custom ShaderMaterial rendering 240+ console LEDs, 16 dancing VUs, teal CRT oscilloscope, tape & rack meters. */
function createConsoleDisplayMesh(panels) {
  const specs = [
    { w: 2.12, h: 0.52, m: panels.faderBed, id: 0 },    // 24-channel console light bed (hundreds of tiny lights!)
    { w: 2.14, h: 0.23, m: panels.meterBridge, id: 1 }, // Raised meter bridge: 16 amber VUs + teal oscilloscope!
    { w: 0.60, h: 0.125, m: panels.tapeMeters, id: 2 }, // Tape machine twin VU meters + transport indicators
    { w: 0.48, h: 0.78, m: panels.rackFace, id: 3 },    // Outboard tube rack backlit dials & pilot LEDs
  ];

  const geos = specs.map((s) => {
    const g = prepGeo(new THREE.PlaneGeometry(s.w, s.h), s.m);
    const ids = new Float32Array(g.attributes.position.count).fill(s.id);
    g.setAttribute('aPanel', new THREE.BufferAttribute(ids, 1));
    return g;
  });

  const merged = mergeGeometries(geos);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uKick: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPanel;
      varying vec2 vUv;
      varying float vPanel;
      void main() {
        vUv = uv;
        vPanel = aPanel;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uEnergy;
      uniform float uKick;
      varying vec2 vUv;
      varying float vPanel;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      // Vintage top-lit warm amber analog VU dial with swinging black needle.
      vec3 vuDial(vec2 uv, float val) {
        float border = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
        if (border > 0.44) return vec3(0.03, 0.025, 0.02);
        vec2 p = uv - vec2(0.5, 0.10);
        float lamp = exp(-length(uv - vec2(0.5, 0.94)) * 2.0);
        vec3 face = mix(vec3(0.95, 0.56, 0.16), vec3(1.85, 1.24, 0.52), lamp) * (0.95 + uEnergy * 0.25);

        float r = length(p);
        float ang = atan(p.x, p.y);
        float inArc = step(abs(ang), 0.74);
        float arc = smoothstep(0.028, 0.010, abs(r - 0.54)) * inArc;
        vec3 ink = ang > 0.22 ? vec3(0.85, 0.10, 0.05) : vec3(0.07, 0.05, 0.03);
        face = mix(face, ink, arc * 0.92);

        float nAng = mix(-0.66, 0.65, clamp(val, 0.0, 1.0));
        vec2 nDir = vec2(sin(nAng), cos(nAng));
        float proj = dot(p, nDir);
        float perp = abs(p.x * nDir.y - p.y * nDir.x);
        float needle = smoothstep(0.022, 0.006, perp) * step(0.06, proj) * step(proj, 0.62);
        face = mix(face, vec3(0.04, 0.03, 0.02), needle);
        face = mix(face, vec3(0.03, 0.02, 0.02), smoothstep(0.12, 0.08, r));
        return face;
      }

      // Panel 0: 24-channel mixing console bed with ~240+ glowing miniature routing/mute/solo/peak lamps.
      vec3 drawConsoleBed(vec2 uv) {
        vec3 col = vec3(0.022, 0.020, 0.022);
        float chF = uv.x * 24.0;
        float ch = floor(chF);
        float lx = fract(chF);

        // Subtle brushed dark channel divider hairlines.
        col += vec3(0.018, 0.016, 0.015) * smoothstep(0.06, 0.01, abs(lx - 0.5) * 2.0 - 0.88);

        // 11 horizontal rows of miniature illuminated pushbuttons & LED indicators per channel!
        float rowF = uv.y * 11.0;
        float row = floor(rowF);
        float ly = fract(rowF);

        // Illuminated square pushbuttons (dual columns per strip in upper rows, peak LEDs in mid rows).
        vec2 cell = vec2(fract(lx * 2.0) - 0.5, ly - 0.5);
        float subCol = floor(lx * 2.0);
        float rnd = hash21(vec2(ch * 3.1 + subCol, row * 7.3 + 1.0));
        float lit = step(0.32, rnd);

        // Rhythmic musical pulse tied to channel hash, energy & kick.
        float chWave = 0.5 + 0.5 * sin(uTime * (3.2 + rnd * 5.5) + ch * 1.37 + row * 0.9);
        float pulse = 0.72 + 0.35 * chWave * (0.35 + uEnergy * 0.9) + uKick * 0.38 * step(0.55, rnd);

        // Boxy backlit 1970s button lens shape.
        float btn = smoothstep(0.29, 0.16, max(abs(cell.x), abs(cell.y)));
        float halo = exp(-dot(cell, cell) * 18.0) * 0.32;

        // Assign classic studio palette: warm amber, ruby red, vintage emerald, and cool teal bus/solo lamps!
        vec3 lampCol = vec3(1.55, 0.88, 0.24); // Warm amber
        if (row >= 8.0) {
          lampCol = subCol > 0.5 ? vec3(0.20, 1.55, 1.48) : vec3(1.75, 0.24, 0.14); // Teal & ruby routing
        } else if (row >= 5.0 && row < 8.0) {
          lampCol = rnd > 0.72 ? vec3(0.22, 1.35, 1.28) : (rnd > 0.52 ? vec3(1.60, 0.96, 0.28) : vec3(0.32, 1.35, 0.45));
        } else if (row < 3.0) {
          // Glowing fader calibration scale ticks + solo/cut lamps.
          lampCol = subCol > 0.5 ? vec3(1.65, 0.32, 0.14) : vec3(1.40, 0.86, 0.30);
        }

        col += lampCol * (btn * 1.25 + halo) * lit * pulse;
        return col;
      }

      // Panel 1: Raised meter bridge — 16 dancing amber VUs + peak bars + center cool-teal CRT oscilloscope!
      vec3 drawMeterBridge(vec2 uv) {
        vec3 col = vec3(0.025, 0.022, 0.022);
        // Center teal CRT vector oscilloscope (uv.x in 0.42..0.58).
        if (uv.x > 0.425 && uv.x < 0.575) {
          vec2 suv = vec2((uv.x - 0.425) / 0.15, (uv.y - 0.10) / 0.80);
          if (suv.y < 0.0 || suv.y > 1.0) return col;
          float bezel = max(abs(suv.x - 0.5), abs(suv.y - 0.5));
          if (bezel > 0.46) return vec3(0.04, 0.04, 0.04);

          // Phosphor teal CRT screen background + graticule grid.
          vec3 crt = vec3(0.03, 0.18, 0.20) * (1.0 - length(suv - 0.5) * 0.85);
          vec2 grid = abs(fract(suv * 6.0) - 0.5);
          float gLine = smoothstep(0.05, 0.01, min(grid.x, grid.y)) * 0.28;
          crt += vec3(0.08, 0.58, 0.58) * gLine;

          // Live glowing teal waveform reacting to energy & kick!
          float amp = 0.14 + uEnergy * 0.24 + uKick * 0.16;
          float waveY = 0.5 + amp * sin(suv.x * 18.0 - uTime * 9.5) * cos(suv.x * 6.0 + uTime * 3.1)
                            + 0.05 * sin(suv.x * 42.0 + uTime * 15.0) * (0.4 + uEnergy);
          float dist = abs(suv.y - waveY);
          float trace = exp(-dist * 34.0) * 2.2 + exp(-dist * 10.0) * 0.65;
          crt += vec3(0.24, 1.85, 1.72) * trace;
          return crt;
        }

        // Left 8 & right 8 illuminated analog VU meters + upper LED peak dot.
        float sideIdx = uv.x < 0.425 ? (uv.x / 0.425) * 8.0 : 8.0 + ((uv.x - 0.575) / 0.425) * 8.0;
        float ch = floor(sideIdx);
        vec2 duv = vec2(fract(sideIdx), (uv.y - 0.08) / 0.72);
        if (duv.y >= 0.0 && duv.y <= 1.0) {
          float phase = sin(uTime * (5.2 + mod(ch, 5.0) * 1.1) + ch * 1.9);
          float val = 0.14 + uEnergy * 0.48 + uKick * 0.34 + 0.14 * phase * (0.35 + uEnergy);
          col = vuDial(duv, val);
        } else if (uv.y > 0.84 && uv.y < 0.94) {
          // Tiny peak-clip ruby & teal status dots above each VU dial.
          float lx = fract(sideIdx) - 0.5;
          float dotLed = smoothstep(0.16, 0.06, abs(lx));
          float hot = step(0.55, uEnergy + uKick * 0.5 + 0.25 * sin(uTime * 6.0 + ch * 2.1));
          vec3 ledC = mod(ch, 3.0) < 0.5 ? vec3(0.25, 1.65, 1.55) : vec3(1.85, 0.25, 0.12);
          col += ledC * dotLed * (0.28 + 0.95 * hot);
        }
        return col;
      }

      // Panel 2: 2-inch tape machine overhead twin VU meters.
      vec3 drawTapeMeters(vec2 uv) {
        float idx = floor(uv.x * 4.0);
        vec2 duv = vec2(fract(uv.x * 4.0), uv.y);
        float w = 0.5 + 0.5 * sin(uTime * 6.4 + idx * 1.7);
        float val = 0.18 + uEnergy * 0.46 + uKick * 0.30 + 0.12 * w;
        return vuDial(duv, val);
      }

      // Panel 3: Outboard walnut tube compressor/EQ rack with 4 stacked glowing rack faces.
      vec3 drawRackFace(vec2 uv) {
        float unit = floor(uv.y * 4.0);
        vec2 uuv = vec2(uv.x, fract(uv.y * 4.0));
        vec3 col = vec3(0.03, 0.025, 0.022);
        // Backlit VU dial on the right half of each rack unit.
        if (uuv.x > 0.48 && uuv.x < 0.92 && uuv.y > 0.18 && uuv.y < 0.84) {
          vec2 duv = vec2((uuv.x - 0.48) / 0.44, (uuv.y - 0.18) / 0.66);
          float val = 0.16 + uEnergy * 0.52 + uKick * 0.28 + 0.10 * sin(uTime * 4.8 + unit * 2.3);
          return vuDial(duv, val);
        }
        // Small glowing teal & amber pilot LEDs on the left of each rack unit.
        vec2 lp = uuv - vec2(0.18, 0.50);
        float d = length(lp);
        vec3 lc = mod(unit, 2.0) < 0.5 ? vec3(0.22, 1.55, 1.48) : vec3(1.75, 0.88, 0.22);
        col += lc * exp(-d * 18.0) * (0.85 + uEnergy * 0.35);
        return col;
      }

      void main() {
        vec3 col = vec3(0.0);
        if (vPanel < 0.5) col = drawConsoleBed(vUv);
        else if (vPanel < 1.5) col = drawMeterBridge(vUv);
        else if (vPanel < 2.5) col = drawTapeMeters(vUv);
        else col = drawRackFace(vUv);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(merged, mat);
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** Builds a detailed vintage 4x12 guitar speaker cabinet (straight or angled slant) with cream grille cloth. */
function addSpeakerCab(solidBatch, mats, rootM, tolexMat, { slant = false, yOffset = 0, w = 0.76, h = 0.74, d = 0.36 } = {}) {
  const m = rootM.clone().multiply(makeTransform([0, yOffset, 0]));
  const add = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
    solidBatch.add(geo, mat, m.clone().multiply(makeTransform(p, r, s)));
  };

  if (!slant) {
    // Classic straight 4x12 cabinet shell.
    add(new RoundedBoxGeometry(w, h, d, 3, 0.022), tolexMat, [0, h * 0.5, 0]);
    // Recessed cream basketweave grille cloth front panel.
    add(new THREE.PlaneGeometry(w - 0.085, h - 0.085), mats.grilleCream, [0, h * 0.5, d * 0.5 + 0.003]);
    // Thin gold/brass piping frame bordering the cream grille cloth.
    const pt = 0.010;
    add(new THREE.BoxGeometry(w - 0.068, pt, 0.012), mats.brass, [0, h - 0.038, d * 0.5 + 0.003]);
    add(new THREE.BoxGeometry(w - 0.068, pt, 0.012), mats.brass, [0, 0.038, d * 0.5 + 0.003]);
    add(new THREE.BoxGeometry(pt, h - 0.068, 0.012), mats.brass, [-(w * 0.5 - 0.038), h * 0.5, d * 0.5 + 0.003]);
    add(new THREE.BoxGeometry(pt, h - 0.068, 0.012), mats.brass, [w * 0.5 - 0.038, h * 0.5, d * 0.5 + 0.003]);
    // Decorative generic brass diamond emblem (zero real brand names!).
    add(new RoundedBoxGeometry(0.095, 0.026, 0.010, 2, 0.004), mats.brass, [0, h - 0.12, d * 0.5 + 0.008]);
  } else {
    // Iconic 1970s slant-front 4x12 upper cabinet: lower vertical half + angled upper speaker baffle!
    const lowH = h * 0.50;
    const upH = h * 0.50;
    add(new RoundedBoxGeometry(w, lowH, d, 3, 0.020), tolexMat, [0, lowH * 0.5, 0]);
    add(new RoundedBoxGeometry(w, upH + 0.03, d * 0.86, 3, 0.020), tolexMat, [0, lowH + upH * 0.5 - 0.01, -d * 0.065]);
    // Lower vertical grille half + angled upper grille half (catching overhead warm amber light!).
    const gLow = new THREE.PlaneGeometry(w - 0.085, lowH - 0.035);
    const uvL = gLow.attributes.uv;
    for (let i = 0; i < uvL.count; i++) uvL.setY(i, uvL.getY(i) * 0.5);
    add(gLow, mats.grilleCream, [0, lowH * 0.5 + 0.012, d * 0.5 + 0.003]);

    const slantLen = Math.hypot(upH - 0.03, d * 0.16);
    const slantAng = -Math.atan2(d * 0.16, upH - 0.03);
    const gUp = new THREE.PlaneGeometry(w - 0.085, slantLen);
    const uvU = gUp.attributes.uv;
    for (let i = 0; i < uvU.count; i++) uvU.setY(i, 0.5 + uvU.getY(i) * 0.5);
    add(gUp, mats.grilleCream, [0, lowH + upH * 0.5 - 0.012, d * 0.5 - d * 0.075], [slantAng, 0, 0]);

    // Brass piping & clean generic brass bar emblem centered on the slanted upper face.
    add(new THREE.BoxGeometry(w - 0.068, 0.010, 0.012), mats.brass, [0, lowH + 0.004, d * 0.5 + 0.005]);
    add(new RoundedBoxGeometry(0.11, 0.026, 0.010, 2, 0.004), mats.brass, [0, lowH + upH * 0.62, d * 0.5 - 0.032], [slantAng, 0, 0]);
  }

  // 8 protective brass corner bumpers + recessed side bar carry handles + rubber feet.
  const corner = new RoundedBoxGeometry(0.044, 0.044, 0.044, 2, 0.012);
  for (const sx of [-1, 1]) {
    for (const sy of [0.022, h - 0.022]) {
      for (const sz of [-1, 1]) {
        const dz = (slant && sy > h * 0.5 && sz > 0) ? d * 0.36 : sz * (d * 0.5 - 0.018);
        add(corner, mats.brass, [sx * (w * 0.5 - 0.018), sy, dz]);
      }
    }
    // Recessed side handles.
    add(new RoundedBoxGeometry(0.018, 0.12, 0.14, 2, 0.005), mats.matteBlack, [sx * (w * 0.5 + 0.004), h * 0.54, 0]);
  }
}

/** Builds a vintage 100W valve guitar amp head with brass faceplate, knobs, ruby jewel & glowing orange valves! */
function addValveHead(solidBatch, glowBatch, mats, rootM, tolexMat, { yOffset = 1.48, w = 0.72, h = 0.29, d = 0.28, tubeCount = 4 } = {}) {
  const m = rootM.clone().multiply(makeTransform([0, yOffset, 0]));
  const add = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
    solidBatch.add(geo, mat, m.clone().multiply(makeTransform(p, r, s)));
  };

  // Outer tolex shell split into top, bottom, left, right & back so the front valve bay is genuinely recessed!
  const thick = 0.032;
  add(new RoundedBoxGeometry(w, thick, d, 2, 0.010), tolexMat, [0, h - thick * 0.5, 0]);
  add(new RoundedBoxGeometry(w, thick, d, 2, 0.010), tolexMat, [0, thick * 0.5, 0]);
  add(new RoundedBoxGeometry(thick, h, d, 2, 0.010), tolexMat, [-w * 0.5 + thick * 0.5, h * 0.5, 0]);
  add(new RoundedBoxGeometry(thick, h, d, 2, 0.010), tolexMat, [w * 0.5 - thick * 0.5, h * 0.5, 0]);
  add(new THREE.BoxGeometry(w - thick * 2, h - thick * 2, 0.025), mats.darkAcoustic, [0, h * 0.5, -d * 0.5 + 0.02]);

  // Lower brushed-brass control faceplate with 8 vintage knobs, chrome toggle switches & ruby power jewel!
  const panelH = 0.082;
  add(new RoundedBoxGeometry(w - thick * 2, panelH, 0.016, 2, 0.003), mats.brass, [0, thick + panelH * 0.5, d * 0.5 - 0.014]);
  const knobGeo = new THREE.CylinderGeometry(0.011, 0.014, 0.018, 12);
  const knobCap = new THREE.CylinderGeometry(0.008, 0.008, 0.005, 10);
  for (let i = 0; i < 8; i++) {
    const kx = -w * 0.34 + (i / 7) * (w * 0.56);
    add(knobGeo, mats.matteBlack, [kx, thick + panelH * 0.5, d * 0.5 + 0.002], [Math.PI / 2, 0, 0]);
    add(knobCap, mats.brass, [kx, thick + panelH * 0.5, d * 0.5 + 0.012], [Math.PI / 2, 0, 0]);
  }
  // Chrome power/standby toggles + glowing ruby pilot jewel lamp.
  for (const tx of [w * 0.31, w * 0.35]) {
    add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.022, 8), mats.chrome, [tx, thick + panelH * 0.52, d * 0.5 + 0.004], [Math.PI / 2 - 0.3, 0, 0]);
  }
  glowBatch.add(new THREE.SphereGeometry(0.010, 10, 8), mats.rubyJewel, m.clone().multiply(makeTransform([w * 0.40, thick + panelH * 0.52, d * 0.5 + 0.002])));

  // Internal brushed-steel valve deck + glowing orange EL34/KT88 power valves & smaller preamp tubes!
  const deckY = thick + panelH + 0.008;
  add(new THREE.BoxGeometry(w - thick * 2, 0.014, d * 0.78), mats.brushedSteel, [0, deckY, -0.01]);

  const baseGeo = new THREE.CylinderGeometry(0.017, 0.018, 0.022, 12);
  const glassGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.095, 14);
  const domeGeo = new THREE.SphereGeometry(0.016, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const coreGeo = new THREE.CylinderGeometry(0.0085, 0.0095, 0.068, 10);

  for (let i = 0; i < tubeCount; i++) {
    const f = tubeCount > 1 ? (i / (tubeCount - 1) - 0.5) : 0;
    const vx = f * (w * 0.54) - 0.04;
    const vz = 0.015 + (i % 2) * 0.022;
    add(baseGeo, mats.matteBlack, [vx, deckY + 0.016, vz]);
    glowBatch.add(coreGeo, mats.valveGlow, m.clone().multiply(makeTransform([vx, deckY + 0.062, vz])));
    glowBatch.add(glassGeo, mats.bulbGlass, m.clone().multiply(makeTransform([vx, deckY + 0.072, vz])));
    glowBatch.add(domeGeo, mats.bulbGlass, m.clone().multiply(makeTransform([vx, deckY + 0.119, vz])));
  }
  // Two smaller glowing 12AX7 preamp tubes tucked to the right side of the valve bay.
  const preCore = new THREE.CylinderGeometry(0.0055, 0.006, 0.042, 8);
  const preGlass = new THREE.CylinderGeometry(0.010, 0.010, 0.056, 10);
  for (let p = 0; p < 2; p++) {
    const px = w * 0.25 + p * 0.048;
    glowBatch.add(preCore, mats.valveGlow, m.clone().multiply(makeTransform([px, deckY + 0.036, 0.02])));
    glowBatch.add(preGlass, mats.bulbGlass, m.clone().multiply(makeTransform([px, deckY + 0.042, 0.02])));
  }

  // Slender horizontal brass protective bars across the recessed glowing valve window.
  const barGeo = new THREE.CylinderGeometry(0.003, 0.003, w - thick * 2, 8);
  for (const by of [deckY + 0.045, deckY + 0.095]) {
    add(barGeo, mats.brass, [0, by, d * 0.5 - 0.016], [0, 0, Math.PI / 2]);
  }

  // Top leather carry strap & brass end caps + brass corner bumpers.
  add(new RoundedBoxGeometry(0.22, 0.018, 0.032, 2, 0.006), mats.matteBlack, [0, h + 0.014, 0]);
  add(new RoundedBoxGeometry(0.035, 0.024, 0.040, 2, 0.005), mats.brass, [-0.115, h + 0.008, 0]);
  add(new RoundedBoxGeometry(0.035, 0.024, 0.040, 2, 0.005), mats.brass, [0.115, h + 0.008, 0]);
}

/** Builds stacks of valve guitar amplifiers with cream grille cloth & glowing orange valves on BOTH sides of the room. */
function buildAmpStacks(solidBatch, glowBatch, mats) {
  // 1. Left Hero Full Rock Stack (dark tobacco-black tolex, cream woven grilles, 4 glowing power valves + 2 preamps).
  const leftStackM = makeTransform([-2.32, 0, -3.12], [0, 0.52, 0]);
  addSpeakerCab(solidBatch, mats, leftStackM, mats.tolexDark, { slant: false, yOffset: 0 });
  addSpeakerCab(solidBatch, mats, leftStackM, mats.tolexDark, { slant: true, yOffset: 0.74 });
  addValveHead(solidBatch, glowBatch, mats, leftStackM, mats.tolexDark, { yOffset: 1.48, tubeCount: 4 });

  // 2. Left-Foreground Vintage 2x12 Valve Combo Amp (warm tobacco-timber cabinet, cream grille, top-back glowing valves).
  const leftComboM = makeTransform([-2.72, 0, -2.02], [0, 0.88, 0]);
  addSpeakerCab(solidBatch, mats, leftComboM, mats.timber, { slant: false, yOffset: 0, w: 0.66, h: 0.52, d: 0.28 });
  addValveHead(solidBatch, glowBatch, mats, leftComboM, mats.timber, { yOffset: 0.52, w: 0.56, h: 0.22, d: 0.24, tubeCount: 2 });

  // 3. Right Hero Full Rock Stack (rich oxblood-burgundy tolex, cream woven grilles, 6 glowing valves!).
  const rightStackM = makeTransform([2.35, 0, -3.08], [0, -0.54, 0]);
  addSpeakerCab(solidBatch, mats, rightStackM, mats.tolexBurgundy, { slant: false, yOffset: 0 });
  addSpeakerCab(solidBatch, mats, rightStackM, mats.tolexBurgundy, { slant: true, yOffset: 0.74 });
  addValveHead(solidBatch, glowBatch, mats, rightStackM, mats.tolexBurgundy, { yOffset: 1.48, tubeCount: 5 });

  // 4. Right-Foreground Boutique 2x12 Cab + Glowing Valve Head.
  const rightBoutiqueM = makeTransform([2.68, 0, -1.96], [0, -0.90, 0]);
  addSpeakerCab(solidBatch, mats, rightBoutiqueM, mats.tolexDark, { slant: false, yOffset: 0, w: 0.64, h: 0.56, d: 0.30 });
  addValveHead(solidBatch, glowBatch, mats, rightBoutiqueM, mats.tolexBurgundy, { yOffset: 0.56, w: 0.58, h: 0.24, d: 0.25, tubeCount: 3 });

  // Small dynamic close-mics on stubby stands aimed right at the left and right lower 4x12 speaker cones!
  const addAmpMic = (pos, rotY) => {
    const mm = makeTransform(pos, [0, rotY, 0]);
    solidBatch.add(new THREE.CylinderGeometry(0.085, 0.095, 0.022, 16), mats.matteBlack, mm.clone().multiply(makeTransform([0, 0.011, 0])));
    solidBatch.add(new THREE.CylinderGeometry(0.008, 0.008, 0.40, 8), mats.chrome, mm.clone().multiply(makeTransform([0, 0.21, 0])));
    solidBatch.add(new THREE.CylinderGeometry(0.015, 0.012, 0.14, 12), mats.matteBlack, mm.clone().multiply(makeTransform([0, 0.42, 0.04], [Math.PI / 2 - 0.18, 0, 0])));
    solidBatch.add(new THREE.CylinderGeometry(0.0155, 0.0155, 0.028, 12), mats.chrome, mm.clone().multiply(makeTransform([0, 0.43, 0.115], [Math.PI / 2 - 0.18, 0, 0])));
  };
  addAmpMic([-1.98, 0, -2.72], 0.52 + Math.PI);
  addAmpMic([2.02, 0, -2.68], -0.54 + Math.PI);
}

/** Builds three distinct generic original electric guitars on padded floor stands (hero clearcoat vertex-colored bodies!). */
function buildGuitars(solidBatch, mats) {
  const bodyGeos = [];

  // Generic Original Silhouette #1: Carved Asymmetric Single-Cutaway ("Solstice").
  const makeSingleCutShape = () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(0.14, 0.0, 0.185, 0.08, 0.175, 0.165);
    s.bezierCurveTo(0.165, 0.22, 0.115, 0.25, 0.118, 0.295);
    s.bezierCurveTo(0.122, 0.34, 0.162, 0.38, 0.128, 0.415); // Treble cutaway horn
    s.bezierCurveTo(0.095, 0.435, 0.062, 0.39, 0.036, 0.405);
    s.lineTo(0.028, 0.445);
    s.lineTo(-0.028, 0.445);
    s.bezierCurveTo(-0.065, 0.445, -0.135, 0.41, -0.142, 0.335); // Smooth bass upper bout
    s.bezierCurveTo(-0.148, 0.275, -0.115, 0.245, -0.125, 0.20);
    s.bezierCurveTo(-0.142, 0.145, -0.185, 0.09, -0.155, 0.035);
    s.bezierCurveTo(-0.125, -0.005, -0.05, 0.0, 0, 0);
    return s;
  };

  // Generic Original Silhouette #2: Contoured Offset Double-Cutaway ("Vesper").
  const makeOffsetDoubleShape = () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(0.12, -0.005, 0.175, 0.055, 0.165, 0.145);
    s.bezierCurveTo(0.155, 0.205, 0.105, 0.225, 0.112, 0.275);
    s.bezierCurveTo(0.118, 0.325, 0.158, 0.355, 0.132, 0.398); // Short right horn
    s.bezierCurveTo(0.105, 0.422, 0.065, 0.378, 0.034, 0.405);
    s.lineTo(0.026, 0.442);
    s.lineTo(-0.026, 0.442);
    s.bezierCurveTo(-0.048, 0.418, -0.088, 0.478, -0.135, 0.448); // Sweeping longer left offset horn
    s.bezierCurveTo(-0.168, 0.422, -0.132, 0.335, -0.115, 0.275);
    s.bezierCurveTo(-0.102, 0.225, -0.178, 0.185, -0.176, 0.105);
    s.bezierCurveTo(-0.172, 0.025, -0.105, 0.005, 0, 0);
    return s;
  };

  // Generic Original Silhouette #3: Wide Symmetrical Twin-Horn Semi-Hollow ("Cinder").
  const makeTwinHornShape = () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(0.15, 0.0, 0.205, 0.075, 0.195, 0.165);
    s.bezierCurveTo(0.185, 0.225, 0.125, 0.245, 0.132, 0.305);
    s.bezierCurveTo(0.140, 0.365, 0.172, 0.405, 0.132, 0.432);
    s.bezierCurveTo(0.095, 0.452, 0.058, 0.395, 0.030, 0.418);
    s.lineTo(0.026, 0.448);
    s.lineTo(-0.026, 0.448);
    s.lineTo(-0.030, 0.418);
    s.bezierCurveTo(-0.058, 0.395, -0.095, 0.452, -0.132, 0.432);
    s.bezierCurveTo(-0.172, 0.405, -0.140, 0.365, -0.132, 0.305);
    s.bezierCurveTo(-0.125, 0.245, -0.185, 0.225, -0.195, 0.165);
    s.bezierCurveTo(-0.205, 0.075, -0.15, 0.0, 0, 0);
    return s;
  };

  // Paints rich vertex colors onto each extruded body (radial sunburst, metallic oxblood, aged butterscotch).
  const colorizeBody = (geo, style) => {
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cCenter = new THREE.Color();
    const cMid = new THREE.Color();
    const cEdge = new THREE.Color();
    const cOut = new THREE.Color();

    if (style === 'sunburst') {
      cCenter.setHex(0xe28f2e);
      cMid.setHex(0x8e2e0b);
      cEdge.setHex(0x1a0804);
    } else if (style === 'burgundy') {
      cCenter.setHex(0x6e101c);
      cMid.setHex(0x4c0912);
      cEdge.setHex(0x240409);
    } else {
      cCenter.setHex(0xe5cfa0);
      cMid.setHex(0xcfad74);
      cEdge.setHex(0x8e6b38);
    }

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const rx = vx / 0.185;
      const ry = (vy - 0.21) / 0.235;
      const r = Math.min(1, Math.hypot(rx, ry));
      if (vz < 0.008) {
        cOut.copy(cEdge).lerp(cMid, 0.35);
      } else if (r < 0.55) {
        cOut.copy(cCenter).lerp(cMid, r / 0.55);
      } else {
        cOut.copy(cMid).lerp(cEdge, (r - 0.55) / 0.45);
      }
      colors[i * 3] = cOut.r;
      colors[i * 3 + 1] = cOut.g;
      colors[i * 3 + 2] = cOut.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  };

  const guitarSpecs = [
    { pos: [-1.66, 0, -2.68], rotY: 0.40, shape: makeSingleCutShape(), style: 'sunburst', semiHollow: false, pickMat: mats.cream, hwMat: mats.chrome },
    { pos: [1.64, 0, -2.60], rotY: -0.46, shape: makeOffsetDoubleShape(), style: 'burgundy', semiHollow: false, pickMat: mats.cream, hwMat: mats.chrome },
    { pos: [2.04, 0, -1.82], rotY: -0.82, shape: makeTwinHornShape(), style: 'cream', semiHollow: true, pickMat: mats.darkTimber, hwMat: mats.brass },
  ];

  const standLeg = new THREE.CylinderGeometry(0.009, 0.009, 0.46, 8);
  const cradleArm = new RoundedBoxGeometry(0.026, 0.026, 0.18, 2, 0.008);
  const stringGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 0.72, 5);
  const fretGeo = new THREE.BoxGeometry(0.044, 0.0025, 0.003);
  const knobGeo = new THREE.CylinderGeometry(0.011, 0.013, 0.014, 10);
  const tunerGeo = new RoundedBoxGeometry(0.016, 0.018, 0.006, 2, 0.002);

  for (const g of guitarSpecs) {
    const standM = makeTransform(g.pos, [0, g.rotY, 0]);
    const addS = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
      solidBatch.add(geo, mat, standM.clone().multiply(makeTransform(p, r)));
    };

    // Padded tubular matte-black A-frame guitar floor stand.
    addS(standLeg, mats.matteBlack, [-0.11, 0.21, -0.04], [0.18, 0, -0.18]);
    addS(standLeg, mats.matteBlack, [0.11, 0.21, -0.04], [0.18, 0, 0.18]);
    addS(new THREE.CylinderGeometry(0.009, 0.009, 0.36, 8), mats.matteBlack, [0, 0.16, -0.17], [-0.46, 0, 0]);
    addS(new THREE.CylinderGeometry(0.008, 0.008, 0.25, 8), mats.matteBlack, [0, 0.18, -0.04], [0, 0, Math.PI / 2]);
    addS(cradleArm, mats.matteBlack, [-0.11, 0.15, 0.04]);
    addS(cradleArm, mats.matteBlack, [0.11, 0.15, 0.04]);

    // Guitar leaning gently back at -11 deg resting securely on the cradle.
    const gM = standM.clone().multiply(makeTransform([0, 0.16, 0.01], [-0.19, 0, 0]));
    const addG = (geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
      solidBatch.add(geo, mat, gM.clone().multiply(makeTransform(p, r, s)));
    };

    // Extruded & beveled contoured body pushed into merged hero lacquer mesh!
    const rawBody = new THREE.ExtrudeGeometry(g.shape, {
      depth: 0.038,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.008,
      bevelSegments: 3,
      curveSegments: 20,
    });
    const coloredBody = colorizeBody(rawBody, g.style);
    bodyGeos.push(prepGeo(coloredBody, gM.clone().multiply(makeTransform([0, 0, -0.019])), ['position', 'normal', 'uv', 'color']));

    // Sculpted pickguard + twin subtle f-hole recesses on the semi-hollow guitar.
    if (g.semiHollow) {
      for (const sx of [-1, 1]) {
        addG(new RoundedBoxGeometry(0.016, 0.12, 0.004, 2, 0.002), mats.darkAcoustic, [sx * 0.105, 0.19, 0.029], [0, 0, -sx * 0.22]);
      }
    }
    addG(new RoundedBoxGeometry(0.082, 0.17, 0.005, 2, 0.002), g.pickMat, [0.068, 0.24, 0.028], [0, 0, -0.14]);

    // Twin humbucker pickups, bridge, tailpiece & 4 brass/amber control knobs.
    const pu = new RoundedBoxGeometry(0.072, 0.038, 0.014, 2, 0.003);
    addG(pu, g.hwMat, [0, 0.21, 0.032]);
    addG(pu, g.hwMat, [0, 0.32, 0.032]);
    addG(new RoundedBoxGeometry(0.082, 0.016, 0.012, 2, 0.003), g.hwMat, [0, 0.145, 0.032]);
    addG(new RoundedBoxGeometry(0.086, 0.018, 0.010, 2, 0.003), g.hwMat, [0, 0.095, 0.030]);
    for (const [kx, ky] of [[0.062, 0.13], [0.105, 0.11], [0.072, 0.075], [0.112, 0.06]]) {
      addG(knobGeo, mats.brass, [kx, ky, 0.033], [Math.PI / 2, 0, 0]);
    }

    // Neck, dark rosewood fingerboard, 16 crisp fret wires & angled original sculpted headstock.
    addG(new RoundedBoxGeometry(0.048, 0.50, 0.022, 2, 0.007), mats.timber, [0, 0.65, 0.012]);
    addG(new RoundedBoxGeometry(0.046, 0.48, 0.008, 2, 0.002), mats.darkTimber, [0, 0.64, 0.026]);
    for (let f = 0; f < 16; f++) {
      const fy = 0.42 + f * 0.0285;
      addG(fretGeo, mats.chrome, [0, fy, 0.031]);
    }

    // Angled original sculpted headstock (tilted back -10 deg) with 6 tuning pegs.
    const headM = gM.clone().multiply(makeTransform([0, 0.96, 0.006], [-0.17, 0, 0]));
    solidBatch.add(new RoundedBoxGeometry(0.072, 0.155, 0.016, 2, 0.006), mats.darkTimber, headM);
    for (let t = 0; t < 3; t++) {
      const ty = -0.042 + t * 0.042;
      solidBatch.add(tunerGeo, g.hwMat, headM.clone().multiply(makeTransform([-0.048, ty, 0], [0, 0.2, 0])));
      solidBatch.add(tunerGeo, g.hwMat, headM.clone().multiply(makeTransform([0.048, ty, 0], [0, -0.2, 0])));
    }

    // 6 gleaming metallic guitar strings running from tailpiece to nut.
    for (let si = 0; si < 6; si++) {
      const sx = -0.018 + (si / 5) * 0.036;
      addG(stringGeo, mats.chrome, [sx, 0.495, 0.036]);
    }
  }

  const guitarBodiesMesh = new THREE.Mesh(mergeGeometries(bodyGeos), mats.guitarLacquer);
  guitarBodiesMesh.castShadow = true;
  guitarBodiesMesh.receiveShadow = true;
  return guitarBodiesMesh;
}

/** Builds 12 large blown-glass Edison bulbs hanging at staggered heights as warm bokeh points. */
function buildEdisonBulbs(solidBatch, glowBatch, mats) {
  // Sculpted oversized ST64 vintage teardrop bulb envelope via LatheGeometry.
  const bulbPts = [
    new THREE.Vector2(0.016, 0.085),
    new THREE.Vector2(0.022, 0.068),
    new THREE.Vector2(0.044, 0.028),
    new THREE.Vector2(0.056, -0.025),
    new THREE.Vector2(0.050, -0.072),
    new THREE.Vector2(0.028, -0.102),
    new THREE.Vector2(0.001, -0.112),
  ];
  const glassGeo = new THREE.LatheGeometry(bulbPts, 20);
  const socketGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.058, 14);
  const canopyGeo = new THREE.CylinderGeometry(0.045, 0.052, 0.025, 14);
  const switchGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.032, 6);
  // Glowing squirrel-cage filament core + tiny halo rod inside each glass teardrop.
  const filCore = new THREE.CylinderGeometry(0.012, 0.015, 0.074, 10);
  const filTip = new THREE.SphereGeometry(0.014, 10, 8);

  // Carefully staggered heights (1.56..2.72 m) & depths (z <= -2.15) so 7+ bokeh points shine in 70 deg landscape
  // and the full cascading constellation fills 95 deg portrait — never obstructing the arched window or kit!
  const bulbCoords = [
    [-1.88, 1.62, -3.55],
    [-2.38, 1.98, -2.68],
    [-1.44, 2.34, -3.98],
    [-2.74, 1.72, -3.22],
    [-1.92, 1.56, -2.22],
    [-0.88, 2.32, -3.32],
    [0.82, 2.18, -3.22],
    [0.08, 2.66, -3.62],
    [1.82, 1.60, -3.58],
    [2.34, 1.96, -2.60],
    [2.72, 1.70, -3.18],
    [1.46, 2.42, -3.96],
  ];

  for (const [bx, by, bz] of bulbCoords) {
    const cordH = ROOM_H - (by + 0.11);
    solidBatch.add(new THREE.CylinderGeometry(0.0042, 0.0042, cordH, 6), mats.matteBlack, [bx, by + 0.11 + cordH * 0.5, bz]);
    solidBatch.add(canopyGeo, mats.brass, [bx, ROOM_H - 0.015, bz]);
    solidBatch.add(socketGeo, mats.brass, [bx, by + 0.095, bz]);
    solidBatch.add(switchGeo, mats.brass, [bx + 0.024, by + 0.098, bz], [0, 0, Math.PI / 2]);

    glowBatch.add(filCore, mats.edisonFilament, [bx, by - 0.018, bz]);
    glowBatch.add(filTip, mats.edisonFilament, [bx, by - 0.056, bz]);
    glowBatch.add(glassGeo, mats.bulbGlass, [bx, by, bz]);
  }
}

/** Builds the big studio condenser mic on a counterweighted boom, vintage flight case, wall XLR box & floor cables. */
function buildStudioPropsAndCables(solidBatch, glowBatch, mats) {
  // 1. Big Large-Diaphragm Studio Condenser Microphone on a Counterweighted Boom (left midground, clear of kit!).
  const bx = -1.46;
  const bz = -2.18;
  const standM = makeTransform([bx, 0, bz], [0, 0.62, 0]);
  const addSt = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
    solidBatch.add(geo, mat, standM.clone().multiply(makeTransform(p, r)));
  };

  // Heavy studio tripod/cast base with 3 angled legs + rubber feet.
  addSt(new THREE.CylinderGeometry(0.042, 0.058, 0.075, 16), mats.matteBlack, [0, 0.08, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    addSt(new THREE.CylinderGeometry(0.011, 0.011, 0.34, 8), mats.matteBlack, [Math.cos(a) * 0.14, 0.055, Math.sin(a) * 0.14], [0, -a, -1.28]);
  }
  // Telescoping vertical mast + knurled brass height clutch + heavy swivel knuckle.
  addSt(new THREE.CylinderGeometry(0.014, 0.014, 0.88, 12), mats.matteBlack, [0, 0.52, 0]);
  addSt(new THREE.CylinderGeometry(0.022, 0.022, 0.048, 14), mats.brass, [0, 0.96, 0]);
  addSt(new THREE.CylinderGeometry(0.010, 0.010, 0.54, 12), mats.chrome, [0, 1.24, 0]);
  addSt(new RoundedBoxGeometry(0.055, 0.055, 0.048, 2, 0.010), mats.brass, [0, 1.52, 0]);

  // Long counterweighted chrome boom arm sweeping toward the kit (tip stops at (-0.98, 1.46, -1.84), well outside kit box!).
  const pRear = new THREE.Vector3(-1.82, 1.57, -2.44);
  const pTip = new THREE.Vector3(-0.98, 1.46, -1.84);
  const boomLen = pRear.distanceTo(pTip);
  const boomMid = pRear.clone().add(pTip).multiplyScalar(0.5);
  const boomDir = pTip.clone().sub(pRear).normalize();
  const boomQ = new THREE.Quaternion().setFromUnitVectors(_up, boomDir);
  const boomM = new THREE.Matrix4().compose(boomMid, boomQ, new THREE.Vector3(1, 1, 1));
  solidBatch.add(new THREE.CylinderGeometry(0.0085, 0.0085, boomLen, 10), mats.chrome, boomM);
  // Heavy knurled teardrop counterweight at rear of boom.
  solidBatch.add(new THREE.CylinderGeometry(0.032, 0.026, 0.095, 16), mats.matteBlack, new THREE.Matrix4().compose(pRear, boomQ, new THREE.Vector3(1, 1, 1)));
  solidBatch.add(new THREE.CylinderGeometry(0.033, 0.033, 0.018, 16), mats.brass, new THREE.Matrix4().compose(pRear.clone().addScaledVector(boomDir, 0.032), boomQ, new THREE.Vector3(1, 1, 1)));

  // Hanging big studio tube condenser microphone in a brass/black elastic spider shockmount!
  const aimYaw = Math.atan2(LAYOUT.snare.pos[0] - pTip.x, LAYOUT.snare.pos[2] - pTip.z);
  const micM = makeTransform([pTip.x, pTip.y - 0.08, pTip.z], [0.22, aimYaw, 0]);
  const addMic = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => {
    solidBatch.add(geo, mat, micM.clone().multiply(makeTransform(p, r)));
  };
  // Dual-ring spider shockmount + brass yoke stem.
  addMic(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 8), mats.brass, [0, 0.075, -0.02]);
  addMic(new THREE.TorusGeometry(0.056, 0.0045, 8, 24), mats.matteBlack, [0, 0.028, 0], [Math.PI / 2, 0, 0]);
  addMic(new THREE.TorusGeometry(0.056, 0.0045, 8, 24), mats.matteBlack, [0, -0.032, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    addMic(new THREE.CylinderGeometry(0.0025, 0.0025, 0.068, 6), mats.brass, [Math.cos(a) * 0.054, -0.002, Math.sin(a) * 0.054]);
  }
  // Iconic large cylindrical pewter-steel tube condenser body + brass collar + large woven-brass mesh headbasket!
  addMic(new THREE.CylinderGeometry(0.031, 0.031, 0.145, 20), mats.brushedSteel, [0, -0.005, 0]);
  addMic(new THREE.CylinderGeometry(0.033, 0.033, 0.016, 20), mats.brass, [0, -0.078, 0]);
  addMic(new THREE.CylinderGeometry(0.033, 0.033, 0.016, 20), mats.brass, [0, 0.068, 0]);
  // Large golden-brass condenser capsule basket hanging downward (classic studio overhead orientation!).
  addMic(new THREE.CylinderGeometry(0.032, 0.032, 0.076, 18), mats.brass, [0, -0.118, 0]);
  addMic(new THREE.SphereGeometry(0.032, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mats.brass, [0, -0.154, 0]);
  // Dark acoustic shadow ring & gold-ring detail around headbasket.
  addMic(new THREE.TorusGeometry(0.033, 0.0035, 8, 22), mats.chrome, [0, -0.118, 0], [Math.PI / 2, 0, 0]);
  addMic(new THREE.CylinderGeometry(0.012, 0.016, 0.028, 12), mats.chrome, [0, 0.088, 0]); // Top XLR connector

  // Tube condenser microphone vintage PSU brick sitting on the wooden floorboards beside the stand.
  const psuM = makeTransform([-1.60, 0, -2.02], [0, 0.45, 0]);
  solidBatch.add(new RoundedBoxGeometry(0.18, 0.10, 0.24, 2, 0.010), mats.brushedSteel, psuM.clone().multiply(makeTransform([0, 0.05, 0])));
  solidBatch.add(new RoundedBoxGeometry(0.16, 0.08, 0.012, 2, 0.004), mats.brass, psuM.clone().multiply(makeTransform([0, 0.05, 0.118])));
  glowBatch.add(new THREE.SphereGeometry(0.008, 8, 8), mats.rubyJewel, psuM.clone().multiply(makeTransform([0.045, 0.055, 0.126])));

  // 2. Vintage Rock Touring Flight Case tucked in the back-left corner.
  const fcM = makeTransform([-2.72, 0, -3.96], [0, 0.34, 0]);
  solidBatch.add(new RoundedBoxGeometry(0.68, 0.44, 0.42, 2, 0.016), mats.tolexDark, fcM.clone().multiply(makeTransform([0, 0.22, 0])));
  solidBatch.add(new THREE.BoxGeometry(0.69, 0.022, 0.43), mats.brass, fcM.clone().multiply(makeTransform([0, 0.33, 0])));
  const ballCorner = new THREE.SphereGeometry(0.026, 10, 8);
  for (const sx of [-0.33, 0.33]) {
    for (const sy of [0.02, 0.42]) {
      for (const sz of [-0.20, 0.20]) {
        solidBatch.add(ballCorner, mats.brass, fcM.clone().multiply(makeTransform([sx, sy, sz])));
      }
    }
  }

  // 3. Recessed brass XLR studio wall stagebox on the left splayed wall.
  const sbZ = -2.92;
  const sbRot = Math.atan2(1, -WALL_SLOPE);
  const sbM = makeTransform([-(wallHalfX(sbZ) - 0.05), 0.32, sbZ], [0, sbRot, 0]);
  solidBatch.add(new RoundedBoxGeometry(0.28, 0.18, 0.030, 2, 0.005), mats.brass, sbM);
  const jackGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.018, 10);
  for (const jx of [-0.08, -0.025, 0.03, 0.085]) {
    solidBatch.add(jackGeo, mats.chrome, sbM.clone().multiply(makeTransform([jx, 0.02, 0.018], [Math.PI / 2, 0, 0])));
  }

  // 4. Floor Studio Audio & Instrument Cables (strictly outside forbidden kit volume z < -1.45 or |x| > 1.38!).
  const addCable = (pts, radius = 0.0075, segs = 40) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    solidBatch.add(new THREE.TubeGeometry(curve, segs, radius, 7, false), mats.matteBlack);
  };

  // Condenser mic cable draping gracefully along boom arm, down mast, into the PSU box, then to left wall stagebox!
  addCable([
    [pTip.x, pTip.y + 0.02, pTip.z],
    [bx + 0.05, 1.46, bz + 0.02],
    [bx - 0.04, 0.92, bz - 0.02],
    [bx - 0.06, 0.32, bz + 0.04],
    [-1.55, 0.04, -2.06],
    [-1.78, 0.009, -2.18],
    [-2.42, 0.009, -2.52],
    [-3.15, 0.009, -2.85],
    [-(wallHalfX(sbZ) - 0.08), 0.32, sbZ],
  ], 0.0072, 54);

  // Heavy studio multi-channel floor snake sweeping along the base of the back brick wall beneath the arched window!
  addCable([
    [-2.40, 0.012, -3.55],
    [-1.65, 0.012, -4.18],
    [-0.55, 0.012, -4.34],
    [0.65, 0.012, -4.32],
    [1.72, 0.012, -4.12],
    [2.38, 0.012, -3.52],
  ], 0.0125, 44);

  // Guitar 1 instrument cable snaking from left guitar stand toward the left valve stack!
  addCable([
    [-1.68, 0.008, -2.86],
    [-1.85, 0.008, -3.22],
    [-2.08, 0.008, -3.02],
    [-2.14, 0.55, -2.92],
    [-2.14, 1.54, -2.96],
  ], 0.0065, 36);

  // Guitar 2 & 3 instrument cables snaking across the right floorboards toward the right amp rig!
  addCable([
    [1.62, 0.008, -2.76],
    [1.82, 0.008, -3.28],
    [2.16, 0.008, -2.98],
    [2.16, 1.54, -2.94],
  ], 0.0065, 34);

  addCable([
    [1.92, 0.008, -1.78],
    [1.74, 0.008, -1.56],
    [2.26, 0.008, -1.62],
    [2.52, 0.008, -1.86],
  ], 0.0065, 32);

  // Neatly coiled spare XLR cable resting on the worn floorboards near the right foreground.
  const coilPts = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 4.5;
    const r = 0.115 + (i / 32) * 0.025;
    coilPts.push([1.48 + Math.cos(a) * r, 0.009 + Math.floor(i / 16) * 0.007, -1.96 + Math.sin(a) * r]);
  }
  addCable(coilPts, 0.0065, 42);
}

/** Creates an oriented open-ended volumetric light cone geometry from `origin` to `target`. */
function makeBeamGeo(origin, target, rTop, rBot) {
  _v1.set(...origin);
  _v2.set(...target);
  const len = _v1.distanceTo(_v2);
  const mid = _v1.clone().add(_v2).multiplyScalar(0.5);
  const dir = _v2.clone().sub(_v1).normalize();
  _q1.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  _m1.compose(mid, _q1, _s1.set(1, 1, 1));
  return prepGeo(new THREE.CylinderGeometry(rTop, rBot, len, 28, 1, true), _m1);
}

/** Volumetric haze cones shader (soft Fresnel edge, length attenuation, subtle swirling smoke shimmer). */
function createBeamMaterial(hexColor, opacity) {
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
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mvPos.z;
        vNormalView = normalize(normalMatrix * normal);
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
        float fresnel = pow(max(dot(normalize(vNormalView), normalize(vViewDir)), 0.0), 2.1);
        float along = smoothstep(0.0, 0.16, 1.0 - vUv.y) * pow(clamp(vUv.y, 0.0, 1.0), 1.35);
        float camFade = smoothstep(0.65, 1.85, vDepth);
        float haze = 0.88 + 0.12 * sin(vUv.y * 7.5 - uTime * 0.42 + vUv.x * 6.2831);
        float alpha = fresnel * along * camFade * haze * uOpacity * uBoost;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

/** 360 slow drifting studio dust motes computed strictly in the vertex shader from `uTime`. */
function createDustPoints(rand) {
  const count = 360;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand() - 0.5) * 6.2;
    positions[i * 3 + 1] = 0.25 + rand() * 3.10;
    positions[i * 3 + 2] = -4.35 + rand() * 4.15;
    seeds[i * 3] = rand() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.20 + rand() * 0.55;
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
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vTwinkle;
      varying float vTealMix;
      void main() {
        vec3 p = position;
        float ph = aSeed.x;
        float sp = aSeed.y;
        p.y = 0.25 + mod((p.y - 0.25) + uTime * 0.038 * sp, 3.15);
        p.x += sin(uTime * 0.26 * sp + ph) * 0.16;
        p.z += cos(uTime * 0.21 * sp + ph * 1.3) * 0.14;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((10.0 + aSeed.z * 14.0) / max(-mvPos.z, 0.7), 1.5, 9.0);

        float edgeFade = smoothstep(0.25, 0.70, p.y) * smoothstep(3.40, 2.80, p.y);
        vTwinkle = (0.55 + 0.45 * sin(uTime * 1.25 * sp + ph * 2.8)) * edgeFade;
        // Dust right near the arched control-room window picks up a delicate teal glint; main room stays warm gold!
        vTealMix = smoothstep(-2.4, -4.3, p.z) * (1.0 - smoothstep(0.8, 2.0, abs(p.x))) * 0.55;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnergy;
      varying float vTwinkle;
      varying float vTealMix;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 18.0);
        vec3 col = mix(vec3(1.0, 0.78, 0.44), vec3(0.28, 0.88, 0.86), vTealMix);
        gl_FragColor = vec4(col, soft * vTwinkle * (0.28 + uEnergy * 0.14));
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat };
}

/** Five large emissive studio softbox panels behind the camera (z = 2.25..3.30) for rich PMREM chrome & cymbal reflections. */
function buildSoftboxes(glowBatch, mats) {
  // Overhead golden-amber hero strip: long warm specular ribbons across cymbal bows & chrome hoops.
  glowBatch.add(new THREE.PlaneGeometry(3.8, 1.15), mats.softboxWarm, [0.0, 3.05, 2.50], [0.55, Math.PI, 0]);
  // Low warm brass fill strip: long highlights on kick hoops, snare shell & chrome lugs.
  glowBatch.add(new THREE.PlaneGeometry(3.2, 0.55), mats.softboxWarm, [0.15, 0.80, 3.25], [0, Math.PI, 0]);
  // Left fiery orange-amber vertical strip: glowing valve & Edison reflection on hi-hat & left crash.
  glowBatch.add(new THREE.PlaneGeometry(1.15, 2.50), mats.softboxAmber, [-2.55, 1.85, 2.80], [0, Math.PI - 0.48, 0]);
  // Right rich golden-amber vertical strip: warm studio sheen on ride & right crash.
  glowBatch.add(new THREE.PlaneGeometry(1.15, 2.50), mats.softboxAmber, [2.55, 1.85, 2.80], [0, Math.PI + 0.48, 0]);
  // High cool teal accent strip: echoes the control-room teal contrast as a crisp highlight edge on chrome & bells.
  glowBatch.add(new THREE.PlaneGeometry(2.2, 0.65), mats.softboxTeal, [-0.35, 3.55, 2.25], [0.82, Math.PI, 0]);
}

export function createEnv() {
  const group = new THREE.Group();
  const rand = prng(19731012);
  const tex = createTextures();

  // Palette: warm amber, tobacco, burgundy, brass, with subtle cool teal contrast from the control room.
  // MeshPhysicalMaterial used strictly for 2 hero materials (no transmission): control-room glass & guitar lacquer.
  const mats = {
    floor: new THREE.MeshStandardMaterial({
      map: tex.floorColor,
      normalMap: tex.floorNormal,
      normalScale: new THREE.Vector2(0.80, 0.80),
      roughnessMap: tex.floorRough,
      roughness: 0.90,
      metalness: 0.04,
    }),
    rug: new THREE.MeshStandardMaterial({
      map: tex.rugColor,
      normalMap: tex.fabricNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.94,
      metalness: 0.0,
    }),
    brick: new THREE.MeshStandardMaterial({
      map: tex.brickColor,
      normalMap: tex.brickNormal,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.brickRough,
      roughness: 0.96,
      metalness: 0.02,
    }),
    burgundyFabric: new THREE.MeshStandardMaterial({
      color: 0x4c1318,
      normalMap: tex.fabricNormal,
      normalScale: new THREE.Vector2(0.50, 0.50),
      roughness: 0.92,
      metalness: 0.0,
    }),
    darkAcoustic: new THREE.MeshStandardMaterial({
      color: 0x100b09,
      roughness: 0.96,
      metalness: 0.0,
    }),
    timber: new THREE.MeshStandardMaterial({
      map: tex.timberColor,
      normalMap: tex.timberNormal,
      normalScale: new THREE.Vector2(0.60, 0.60),
      roughness: 0.50,
      metalness: 0.04,
    }),
    darkTimber: new THREE.MeshStandardMaterial({
      color: 0x26150c,
      normalMap: tex.timberNormal,
      normalScale: new THREE.Vector2(0.40, 0.40),
      roughness: 0.46,
      metalness: 0.06,
    }),
    tolexDark: new THREE.MeshStandardMaterial({
      color: 0x18110e,
      normalMap: tex.fabricNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.68,
      metalness: 0.08,
    }),
    tolexBurgundy: new THREE.MeshStandardMaterial({
      color: 0x441016,
      normalMap: tex.fabricNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.62,
      metalness: 0.08,
    }),
    grilleCream: new THREE.MeshStandardMaterial({
      map: tex.grilleColor,
      normalMap: tex.grilleNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.86,
      metalness: 0.02,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xd9a752,
      normalMap: tex.timberNormal,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughness: 0.34,
      metalness: 0.90,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xdce2e8,
      roughness: 0.22,
      metalness: 0.94,
    }),
    brushedSteel: new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      normalMap: tex.timberNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.42,
      metalness: 0.84,
    }),
    matteBlack: new THREE.MeshStandardMaterial({
      color: 0x141212,
      roughness: 0.78,
      metalness: 0.14,
    }),
    cream: new THREE.MeshStandardMaterial({
      color: 0xe6d6b5,
      roughness: 0.60,
      metalness: 0.02,
    }),
    // Hero MeshPhysicalMaterial #1 (no transmission): double-pane arched control-room acoustic glass.
    controlGlass: new THREE.MeshPhysicalMaterial({
      color: 0x9fd8d2,
      roughness: 0.05,
      metalness: 0.10,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    // Hero MeshPhysicalMaterial #2 (no transmission): high-gloss clearcoat nitrocellulose lacquer on all 3 guitars!
    guitarLacquer: new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 1.0,
    }),
    // Emissive hero elements (luminance > 1 drives warm post-processing bloom!).
    edisonFilament: new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: new THREE.Color(0xffaa38),
      emissiveIntensity: 5.0,
      roughness: 0.2,
    }),
    bulbGlass: new THREE.MeshStandardMaterial({
      color: 0xffd59e,
      emissive: new THREE.Color(0xff8c28),
      emissiveIntensity: 0.35,
      roughness: 0.10,
      metalness: 0.08,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    valveGlow: new THREE.MeshStandardMaterial({
      color: 0xffc880,
      emissive: new THREE.Color(0xff580a),
      emissiveIntensity: 4.8,
      roughness: 0.25,
    }),
    rubyJewel: new THREE.MeshStandardMaterial({
      color: 0xff4030,
      emissive: new THREE.Color(0xff1e10),
      emissiveIntensity: 3.8,
      roughness: 0.15,
    }),
    tealCove: new THREE.MeshStandardMaterial({
      color: 0x8ef2ec,
      emissive: new THREE.Color(0x1fd0c6),
      emissiveIntensity: 2.6,
      roughness: 0.3,
    }),
    // Softbox reflection panels behind camera (z = 2.25..3.25, never visible directly, feed PMREM cube).
    softboxWarm: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0xffdf9c),
      emissiveIntensity: 2.8,
      roughness: 1.0,
    }),
    softboxAmber: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0xff8b32),
      emissiveIntensity: 2.4,
      roughness: 1.0,
    }),
    softboxTeal: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0x28c8c0),
      emissiveIntensity: 2.0,
      roughness: 1.0,
    }),
  };

  const bgBatch = new Batch();
  const solidBatch = new Batch();
  const glowBatch = new Batch();

  buildArchitecture(bgBatch, solidBatch, glowBatch, mats, rand);
  const { reelLeftMesh, reelRightMesh, reelLeftPivot, reelRightPivot, consolePanels } = buildControlRoom(bgBatch, solidBatch, glowBatch, mats);
  buildAmpStacks(solidBatch, glowBatch, mats);
  const guitarBodiesMesh = buildGuitars(solidBatch, mats);
  buildEdisonBulbs(solidBatch, glowBatch, mats);
  buildStudioPropsAndCables(solidBatch, glowBatch, mats);
  buildSoftboxes(glowBatch, mats);

  bgBatch.flush(group, { cast: false, receive: true });
  solidBatch.flush(group, { cast: true, receive: true });
  glowBatch.flush(group, { cast: false, receive: false });

  group.add(guitarBodiesMesh);
  group.add(reelLeftPivot, reelRightPivot);

  // Custom shader hero elements: control-room glowing mixing desk + VUs + oscilloscope, volumetric haze beams & dust.
  const consoleDisplay = createConsoleDisplayMesh(consolePanels);
  group.add(consoleDisplay.mesh);

  const warmBeamsGeo = mergeGeometries([
    makeBeamGeo([0.12, 3.30, 0.36], [0.0, 0.45, -0.35], 0.18, 1.15),     // Overhead warm golden key shaft
    makeBeamGeo([0.25, 3.15, -3.05], [0.0, 0.55, -0.45], 0.18, 1.60),    // Long fiery orange-amber rim haze shaft
    makeBeamGeo([-1.85, 3.36, -3.05], [-2.25, 0.35, -3.15], 0.15, 1.18), // Left amp stack & guitar warm shaft
    makeBeamGeo([1.85, 3.36, -3.05], [2.25, 0.35, -3.15], 0.15, 1.18),   // Right amp stack & guitar warm shaft
  ]);
  const warmBeamMat = createBeamMaterial(0xffaa44, 0.088);
  group.add(new THREE.Mesh(warmBeamsGeo, warmBeamMat));

  const tealBeamGeo = makeBeamGeo([0.0, 1.80, -4.45], [0.0, 0.45, -1.75], 0.58, 1.48);
  const tealBeamMat = createBeamMaterial(0x26c4be, 0.052);
  group.add(new THREE.Mesh(tealBeamGeo, tealBeamMat));

  const dust = createDustPoints(rand);
  group.add(dust.points);

  // Lights: strictly 6 total, exactly 1 casts shadows (keyLight), 1 RectAreaLight (<= 2).
  // 1. Warm Golden Key SpotLight (ONLY shadow caster, tight cone keeping drum kit & hands best lit).
  const keyLight = new THREE.SpotLight(0xffeedd, 22, 11, 0.48, 0.58, 2);
  keyLight.position.set(0.12, 3.30, 0.36);
  keyLight.target.position.set(0.0, 0.60, -0.30);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.camera.near = 0.8;
  keyLight.shadow.camera.far = 9.0;
  keyLight.shadow.focus = 1.0;
  group.add(keyLight, keyLight.target);

  // 2. Strong Fiery Orange RIM SpotLight high behind the kit (separates kit & hands from the warm room).
  const rimLight = new THREE.SpotLight(0xff7a3a, 24, 12, 0.66, 0.62, 2);
  rimLight.position.set(0.25, 3.15, -3.05);
  rimLight.target.position.set(0.0, 0.72, -0.25);
  group.add(rimLight, rimLight.target);

  // 3. Warm Amber Architectural Back-Wall & Amp-Stack Grazing SpotLight (brings brick relief & QRD diffusers alive).
  const brickWashSpot = new THREE.SpotLight(0xffa448, 32, 10.5, 0.82, 0.74, 2);
  brickWashSpot.position.set(-0.20, 3.45, -2.05);
  brickWashSpot.target.position.set(0.0, 1.35, -4.45);
  group.add(brickWashSpot, brickWashSpot.target);

  // 4. RectAreaLight #1: Cool Teal Contrast spilling through the big arched control-room window into the warm live room.
  const controlTealRect = new THREE.RectAreaLight(0x22b8c8, 7, 2.75, 1.30);
  controlTealRect.position.set(0.0, 1.78, -4.52);
  controlTealRect.lookAt(0.0, 1.05, -1.55);
  group.add(controlTealRect);

  // 5. Warm Tungsten PointLight inside the Control Room illuminating the mixing desk, tape machine & booth woodwork.
  const controlWarmPoint = new THREE.PointLight(0xffad46, 14, 7.5, 2);
  controlWarmPoint.position.set(0.0, 2.15, -5.35);
  group.add(controlWarmPoint);

  // 6. Warm Golden Edison Cluster PointLight suspended in the live-room midground warming amps, guitars & floorboards.
  const edisonPoint = new THREE.PointLight(0xff9836, 13, 9.5, 2);
  edisonPoint.position.set(0.0, 2.28, -2.42);
  group.add(edisonPoint);

  return {
    group,
    background: new THREE.Color(0x0b0503),
    fog: new THREE.FogExp2(0x130804, 0.054),
    exposure: 0.85,
    update(t, energy = 0, kick = 0) {
      const e = Math.max(0, Math.min(1, energy));
      const k = Math.max(0, Math.min(1, kick));
      const breathe = 0.5 + 0.5 * Math.sin(t * 1.25);

      // Strictly deterministic updates from (t, energy, kick); zero allocations.
      consoleDisplay.mat.uniforms.uTime.value = t;
      consoleDisplay.mat.uniforms.uEnergy.value = e;
      consoleDisplay.mat.uniforms.uKick.value = k;

      // Smooth continuous rotation of the 2-inch analog tape reels inside the control room.
      reelLeftMesh.rotation.z = -t * 1.15;
      reelRightMesh.rotation.z = -t * 1.28;

      // Tasteful musical response in volumetric haze beams & drifting studio dust.
      warmBeamMat.uniforms.uTime.value = t;
      warmBeamMat.uniforms.uBoost.value = 0.94 + e * 0.24 + k * 0.22 + breathe * 0.04;

      tealBeamMat.uniforms.uTime.value = t;
      tealBeamMat.uniforms.uBoost.value = 0.92 + e * 0.18 + k * 0.12;

      dust.mat.uniforms.uTime.value = t;
      dust.mat.uniforms.uEnergy.value = e;

      // Glowing orange amp valves & hanging Edison filaments swell gently with playing intensity.
      mats.valveGlow.emissiveIntensity = 4.4 + e * 1.3 + k * 1.6 + 0.15 * Math.sin(t * 6.0);
      mats.edisonFilament.emissiveIntensity = 4.7 + e * 0.85 + k * 0.65 + 0.12 * Math.sin(t * 3.7);
      mats.tealCove.emissiveIntensity = 2.4 + e * 0.45 + k * 0.25;

      // Calibrated live light modulation (keyLight stays fixed at 22 so drum heads never clip).
      rimLight.intensity = 24 + e * 8 + k * 6;
      brickWashSpot.intensity = 30 + e * 5 + k * 3 + breathe * 1.5;
      edisonPoint.intensity = 9 + e * 2.5 + k * 1.5;
    },
  };
}
