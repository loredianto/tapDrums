import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAYOUT } from '../layout.js';
import { Batch, canvasTexture, normalTexture, prng } from './util.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _e1 = new THREE.Euler();
const _s1 = new THREE.Vector3();

// Curved scoring-stage footprint: widest in the midground, curving gracefully toward the back wall.
const ROOM_H = 4.35;
const BACK_Z = -4.55;
const FRONT_Z = 1.85;

function wallHalfX(z) {
  const u = (z + 1.2) / 3.35;
  return 3.70 - 0.62 * u * u;
}

function wallSlope(z) {
  return (-1.24 * (z + 1.2)) / (3.35 * 3.35);
}

function makeTransform(pos, rot, scale = [1, 1, 1]) {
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

/** Exact periodic 4:1 herringbone plank lookup on an 8x8 cell period (tileable without seams). */
function herringbonePlank(gx, gy, cells) {
  const d = (((gx - gy) % 8) + 8) % 8;
  if (d < 4) {
    return { vert: false, x0: ((gx - d) % cells + cells) % cells, y0: gy, u: d };
  }
  const v = 7 - d;
  return { vert: true, x0: gx, y0: ((gy - v) % cells + cells) % cells, u: v };
}

function hash2i(a, b) {
  let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function createTextures() {
  const cells = 32;
  const cellPx = 32; // 32 * 32 = 1024

  const drawParquetPlanks = (ctx, w, h, mode) => {
    const scale = w / (cells * cellPx);
    const step = cellPx * scale;
    const seen = new Set();

    ctx.fillStyle = mode === 'color' ? '#140b06' : mode === 'height' ? '#181818' : '#d8d8d8';
    ctx.fillRect(0, 0, w, h);

    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++) {
        const p = herringbonePlank(gx, gy, cells);
        const key = `${p.vert ? 1 : 0}_${p.x0}_${p.y0}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const h1 = hash2i(p.x0 * 7 + (p.vert ? 13 : 0), p.y0 * 11 + 5);
        const h2 = hash2i(p.x0 * 19 + 3, p.y0 * 23 + (p.vert ? 29 : 7));

        // Draw plank wrapped across tile borders for exact seamless repeat.
        for (let ox = -1; ox <= 0; ox++) {
          for (let oy = -1; oy <= 0; oy++) {
            const px = (p.x0 + ox * cells) * step;
            const py = (p.y0 + oy * cells) * step;
            const pw = (p.vert ? 1 : 4) * step;
            const ph = (p.vert ? 4 : 1) * step;
            if (px + pw <= 0 || py + ph <= 0 || px >= w || py >= h) continue;

            const pad = Math.max(1, 1.4 * scale);
            const rx = px + pad;
            const ry = py + pad;
            const rw = pw - pad * 2;
            const rh = ph - pad * 2;

            if (mode === 'color') {
              const r = Math.round(74 + h1 * 48 + (h2 - 0.5) * 14);
              const g = Math.round(42 + h1 * 28 + (h2 - 0.5) * 8);
              const b = Math.round(20 + h1 * 14 + (h2 - 0.5) * 5);
              ctx.fillStyle = `rgb(${r},${g},${b})`;
              ctx.fillRect(rx, ry, rw, rh);

              // Directional wood grain fibers along plank length.
              const lines = 7;
              for (let k = 0; k < lines; k++) {
                const f = (k + 0.5) / lines;
                const dark = hash2i(p.x0 * 31 + k, p.y0 * 17 + k) > 0.45;
                ctx.fillStyle = dark ? 'rgba(22,10,4,0.22)' : 'rgba(178,118,58,0.14)';
                if (p.vert) ctx.fillRect(rx + f * rw, ry, Math.max(1, scale * 1.4), rh);
                else ctx.fillRect(rx, ry + f * rh, rw, Math.max(1, scale * 1.4));
              }
              // Subtle end darkening so planks read distinctly.
              ctx.strokeStyle = 'rgba(18,9,4,0.45)';
              ctx.lineWidth = Math.max(1, scale);
              ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
            } else if (mode === 'height') {
              const base = Math.round(188 + h1 * 38);
              ctx.fillStyle = `rgb(${base},${base},${base})`;
              ctx.fillRect(rx, ry, rw, rh);
              ctx.strokeStyle = 'rgb(110,110,110)';
              ctx.lineWidth = Math.max(1, 1.5 * scale);
              ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
              for (let k = 0; k < 5; k++) {
                const f = (k + 0.5) / 5;
                ctx.fillStyle = k % 2 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
                if (p.vert) ctx.fillRect(rx + f * rw, ry, Math.max(1, scale), rh);
                else ctx.fillRect(rx, ry + f * rh, rw, Math.max(1, scale));
              }
            } else {
              // Roughness: lacquered satin parquet (0.26..0.40) with rougher dark bevel seams.
              const rv = Math.round(68 + h2 * 36);
              ctx.fillStyle = `rgb(${rv},${rv},${rv})`;
              ctx.fillRect(rx, ry, rw, rh);
              for (let k = 0; k < 4; k++) {
                const f = (k + 0.3) / 4;
                ctx.fillStyle = 'rgba(255,255,255,0.08)';
                if (p.vert) ctx.fillRect(rx + f * rw, ry, Math.max(1, scale), rh);
                else ctx.fillRect(rx, ry + f * rh, rw, Math.max(1, scale));
              }
            }
          }
        }
      }
    }
  };

  const parquetColor = canvasTexture(1024, 1024, (ctx, w, h) => drawParquetPlanks(ctx, w, h, 'color'), { repeat: [5.5, 5.5], srgb: true });
  const parquetNormal = normalTexture(1024, 1024, (ctx, w, h) => drawParquetPlanks(ctx, w, h, 'height'), 2.4, { repeat: [5.5, 5.5] });
  const parquetRough = canvasTexture(512, 512, (ctx, w, h) => drawParquetPlanks(ctx, w, h, 'rough'), { repeat: [5.5, 5.5], srgb: false });

  // Honey walnut wood grain (shared by slats, diffusers, beams, tables, window casing).
  const drawWalnut = (ctx, w, h, heightMode) => {
    const rand = prng(195901);
    ctx.fillStyle = heightMode ? '#909090' : '#4a2b17';
    ctx.fillRect(0, 0, w, h);

    // Subtle veneer plank strips across U.
    const strips = 8;
    const sw = w / strips;
    for (let s = 0; s < strips; s++) {
      const shade = (rand() - 0.5) * 26;
      if (heightMode) {
        const g = Math.round(145 + shade * 0.5);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
      } else {
        ctx.fillStyle = `rgb(${Math.round(82 + shade)},${Math.round(48 + shade * 0.65)},${Math.round(25 + shade * 0.35)})`;
      }
      ctx.fillRect(s * sw, 0, sw, h);
    }

    // Flowing organic walnut cathedrals and honey streaks.
    for (let i = 0; i < 420; i++) {
      const x0 = rand() * w;
      const amp = 3 + rand() * 14;
      const freq = 0.004 + rand() * 0.012;
      const phase = rand() * Math.PI * 2;
      const dark = rand() > 0.38;
      ctx.strokeStyle = heightMode
        ? (dark ? 'rgba(40,40,40,0.18)' : 'rgba(235,235,235,0.14)')
        : (dark ? `rgba(26,12,5,${0.12 + rand() * 0.24})` : `rgba(154,96,46,${0.10 + rand() * 0.18})`);
      ctx.lineWidth = 0.8 + rand() * 3.2;
      ctx.beginPath();
      for (let y = 0; y <= h; y += 32) {
        const x = x0 + Math.sin(y * freq + phase) * amp;
        if (y === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Fine vertical wood pores.
    for (let i = 0; i < 1400; i++) {
      const px = rand() * w;
      const py = rand() * h;
      const len = 12 + rand() * 42;
      ctx.fillStyle = heightMode ? 'rgba(20,20,20,0.22)' : 'rgba(18,8,3,0.25)';
      ctx.fillRect(px, py, 1.2, len);
    }
  };

  const walnutColor = canvasTexture(1024, 1024, (ctx, w, h) => drawWalnut(ctx, w, h, false), { repeat: [1, 1], srgb: true });
  const walnutNormal = normalTexture(512, 512, (ctx, w, h) => drawWalnut(ctx, w, h, true), 1.6, { repeat: [1, 1] });

  // Round midnight blue wool rug with crisp cream border.
  const rugColor = canvasTexture(1024, 1024, (ctx, w, h) => {
    const rand = prng(195902);
    const cx = w / 2;
    const cy = h / 2;

    ctx.fillStyle = '#0c1b3b';
    ctx.fillRect(0, 0, w, h);

    // Subtle radial depth gradient inside the midnight-blue field.
    const grad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 500);
    grad.addColorStop(0, '#132856');
    grad.addColorStop(0.65, '#0d1d42');
    grad.addColorStop(1, '#08122b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Woven textile threads across the rug.
    for (let y = 0; y < h; y += 3) {
      const a = 0.04 + rand() * 0.06;
      ctx.fillStyle = rand() > 0.5 ? `rgba(120,160,230,${a})` : `rgba(3,8,20,${a * 1.4})`;
      ctx.fillRect(0, y, w, 1.5);
    }
    for (let x = 0; x < w; x += 3) {
      const a = 0.03 + rand() * 0.05;
      ctx.fillStyle = rand() > 0.5 ? `rgba(90,130,210,${a})` : `rgba(3,8,20,${a * 1.3})`;
      ctx.fillRect(x, 0, 1.5, h);
    }

    // Subtle vintage geometric medallion ring in muted slate-blue.
    ctx.strokeStyle = 'rgba(56,92,158,0.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 240, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp outer and inner cream borders.
    ctx.strokeStyle = '#dfd0b4';
    ctx.lineWidth = 44;
    ctx.beginPath();
    ctx.arc(cx, cy, 444, 0, Math.PI * 2);
    ctx.stroke();

    // Midnight pinstripe dividing the cream border.
    ctx.strokeStyle = '#0f2148';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 444, 0, Math.PI * 2);
    ctx.stroke();

    // Delicate inner cream hairline and Art Deco dot accents.
    ctx.strokeStyle = '#d3c2a2';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, 398, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#c9b48f';
    const dots = 48;
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * 412, cy + Math.sin(a) * 412, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tactile wool speckle over the entire rug so the cream border feels genuinely woven.
    for (let i = 0; i < 9000; i++) {
      const x = rand() * w;
      const y = rand() * h;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,225,0.06)' : 'rgba(6,10,22,0.11)';
      ctx.fillRect(x, y, 2.5, 2.5);
    }

    // Whipped outer binding edge shadow.
    ctx.strokeStyle = 'rgba(5,10,24,0.65)';
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.arc(cx, cy, 496, 0, Math.PI * 2);
    ctx.stroke();
  }, { repeat: [1, 1], srgb: true });

  // Velvet micro-nap normal map (also reused as subtle woven bump on the rug).
  const velvetNormal = normalTexture(512, 512, (ctx, w, h) => {
    const rand = prng(195903);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) {
      const v = Math.round(115 + rand() * 26);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 1.5, h);
    }
    for (let i = 0; i < 8000; i++) {
      const v = Math.round(90 + rand() * 75);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 4);
    }
  }, 1.4, { repeat: [6, 6] });

  // Double bass aged amber-chestnut Cremona sunburst spruce varnish.
  const bassColor = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = prng(195904);
    const g = ctx.createRadialGradient(w * 0.5, h * 0.48, 30, w * 0.5, h * 0.5, w * 0.56);
    g.addColorStop(0.0, '#c8762c');
    g.addColorStop(0.42, '#9a4918');
    g.addColorStop(0.76, '#5c210b');
    g.addColorStop(1.0, '#2e0d04');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Fine vertical spruce grain lines.
    for (let x = 0; x < w; x += 2) {
      const a = 0.06 + rand() * 0.14;
      ctx.fillStyle = rand() > 0.45 ? `rgba(30,10,3,${a})` : `rgba(235,165,80,${a * 0.6})`;
      ctx.fillRect(x, 0, 1.2, h);
    }
    // Delicate rosin dust haze near bridge & bow zone.
    const rosin = ctx.createRadialGradient(w * 0.5, h * 0.54, 4, w * 0.5, h * 0.54, 72);
    rosin.addColorStop(0, 'rgba(240,226,204,0.16)');
    rosin.addColorStop(1, 'rgba(240,226,204,0)');
    ctx.fillStyle = rosin;
    ctx.fillRect(0, 0, w, h);
  }, { repeat: [1, 1], srgb: true });

  // Brushed metal roughness map (shared by brass and satin chrome).
  const brassRough = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = prng(195905);
    ctx.fillStyle = '#505050';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      const v = Math.round(58 + rand() * 44);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, w, 1.5);
    }
    for (let i = 0; i < 900; i++) {
      const v = Math.round(70 + rand() * 55);
      ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
      ctx.fillRect(rand() * w, rand() * h, 18 + rand() * 45, 2);
    }
  }, { repeat: [2, 2], srgb: false });

  // Aged cream jazz lead-sheet texture for piano desk and bass music stand.
  const sheetMusicColor = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = prng(195906);
    ctx.fillStyle = '#e7d9bc';
    ctx.fillRect(0, 0, w, h);

    // Subtle page fold crease down the center.
    const fold = ctx.createLinearGradient(w * 0.46, 0, w * 0.54, 0);
    fold.addColorStop(0, 'rgba(40,28,14,0)');
    fold.addColorStop(0.5, 'rgba(40,28,14,0.22)');
    fold.addColorStop(1, 'rgba(40,28,14,0)');
    ctx.fillStyle = fold;
    ctx.fillRect(w * 0.46, 0, w * 0.08, h);

    // Two facing lead-sheet pages with title bars, staves, barlines, and handwritten jazz notes.
    for (let page = 0; page < 2; page++) {
      const x0 = page === 0 ? 28 : 278;
      const pw = 206;
      ctx.fillStyle = '#251e16';
      ctx.fillRect(x0 + 48, 34, 110, 8);
      ctx.fillRect(x0 + 70, 48, 66, 4);

      for (let staff = 0; staff < 7; staff++) {
        const y0 = 84 + staff * 56;
        ctx.strokeStyle = 'rgba(38,30,22,0.72)';
        ctx.lineWidth = 1.2;
        for (let line = 0; line < 5; line++) {
          ctx.beginPath();
          ctx.moveTo(x0, y0 + line * 6);
          ctx.lineTo(x0 + pw, y0 + line * 6);
          ctx.stroke();
        }
        // Barlines & notes.
        for (let bar = 0; bar <= 4; bar++) {
          const bx = x0 + (bar / 4) * pw;
          ctx.beginPath();
          ctx.moveTo(bx, y0);
          ctx.lineTo(bx, y0 + 24);
          ctx.stroke();
        }
        ctx.fillStyle = '#1f1811';
        for (let n = 0; n < 12; n++) {
          const nx = x0 + 12 + (n / 12) * (pw - 18);
          const ny = y0 + Math.floor(rand() * 7) * 3.5;
          ctx.beginPath();
          ctx.ellipse(nx, ny, 4.2, 2.8, -0.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(nx + 3, ny - 15, 1.3, 15);
        }
      }
    }
  }, { repeat: [1, 1], srgb: true });

  return {
    parquetColor,
    parquetNormal,
    parquetRough,
    walnutColor,
    walnutNormal,
    rugColor,
    velvetNormal,
    bassColor,
    brassRough,
    sheetMusicColor,
  };
}

/** Builds a curved dark acoustic backing wall along the room's curved side profile. */
function buildCurvedWallSection(side, zStart, zEnd, yBottom, yTop, segs = 16) {
  const geo = new THREE.BufferGeometry();
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = zStart + (zEnd - zStart) * t;
    const x = side * wallHalfX(z);
    const slope = wallSlope(z);
    const nx = -side;
    const nz = slope;
    const inv = 1 / Math.hypot(nx, nz);

    positions.push(x, yBottom, z, x, yTop, z);
    normals.push(nx * inv, 0, nz * inv, nx * inv, 0, nz * inv);
    uvs.push(t * 2, yBottom / ROOM_H, t * 2, yTop / ROOM_H);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (side > 0) indices.push(a, c, b, b, c, d);
    else indices.push(a, b, c, b, d, c);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/** Builds the back-wall deep midnight velvet curtain with real multi-harmonic 3D folds. */
function buildVelvetCurtainGeo(width, height, segX = 96, segY = 26) {
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = x / width + 0.5;
    const v = y / height + 0.5;
    const relax = 1.0 - 0.16 * v;
    const primary = Math.sin(u * Math.PI * 24.0) * 0.088 * relax;
    const secondary = Math.sin(u * Math.PI * 11.0 + 0.7) * 0.032 * (1.0 - 0.32 * v);
    const sweep = Math.sin(u * Math.PI * 3.0 + 0.4) * 0.025 * (1.0 - v);
    const drape = Math.sin(v * Math.PI * 2.0 + u * 8.5) * 0.011 * (1.0 - v);
    pos.setZ(i, primary + secondary + sweep + drape);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds a polycylindrical acoustic wood diffuser barrel with horizontal dark walnut & brass bands. */
function addDiffuser(batch, mats, pos, rotY, radius, height) {
  const m = makeTransform(pos, [0, rotY, 0]);
  const barrel = new THREE.CylinderGeometry(radius, radius, height, 18, 1, false, -Math.PI / 2, Math.PI);
  batch.add(barrel, mats.walnut, m);

  const ringGeo = new THREE.CylinderGeometry(radius + 0.008, radius + 0.008, 0.036, 18, 1, false, -Math.PI / 2, Math.PI);
  const brassBand = new THREE.CylinderGeometry(radius + 0.011, radius + 0.011, 0.011, 18, 1, false, -Math.PI / 2, Math.PI);
  for (const frac of [0.06, 0.34, 0.66, 0.94]) {
    const ry = -height / 2 + height * frac;
    const rm = m.clone().multiply(makeTransform([0, ry, 0], [0, 0, 0]));
    batch.add(ringGeo, mats.darkWalnut, rm);
    if (frac > 0.1 && frac < 0.9) batch.add(brassBand, mats.brass, rm);
  }
}

/** Builds the tall curved 1959 studio walls, walnut slats, diffusers, ceiling beams, and rainy window frame. */
function buildArchitecture(bgBatch, solidBatch, mats, rand) {
  // Herringbone parquet floor rotated 45 deg so chevrons march toward the back curtain.
  const floorGeo = new THREE.PlaneGeometry(11.5, 11.5);
  bgBatch.add(floorGeo, mats.parquet, [0, 0, -1.5], [-Math.PI / 2, 0, Math.PI / 4]);

  // Round midnight-blue wool rug with cream border centered under the drum kit.
  const kitCx = (LAYOUT.kick.pos[0] + LAYOUT.snare.pos[0]) * 0.5 + 0.06;
  const kitCz = (LAYOUT.kick.pos[2] + LAYOUT.snare.pos[2]) * 0.5 + 0.06;
  const rugGeo = new THREE.CylinderGeometry(1.48, 1.50, 0.010, 64, 1);
  bgBatch.add(rugGeo, mats.rug, [kitCx, 0.005, kitCz]);

  // Curved dark acoustic felt backing behind the walnut slats.
  const backW = wallHalfX(BACK_Z) * 2 + 0.3;
  bgBatch.add(new THREE.PlaneGeometry(backW, ROOM_H), mats.darkAcoustic, [0, ROOM_H / 2, BACK_Z]);
  bgBatch.add(buildCurvedWallSection(-1, BACK_Z, FRONT_Z, 0, ROOM_H, 24), mats.darkAcoustic);

  // Right curved wall leaves a clean tall window opening for z in [-3.95, -2.50], y in [0.58, 3.55].
  const winZ0 = -3.95;
  const winZ1 = -2.50;
  const winY0 = 0.58;
  const winY1 = 3.55;
  bgBatch.add(buildCurvedWallSection(1, BACK_Z, winZ0, 0, ROOM_H, 8), mats.darkAcoustic);
  bgBatch.add(buildCurvedWallSection(1, winZ1, FRONT_Z, 0, ROOM_H, 16), mats.darkAcoustic);
  bgBatch.add(buildCurvedWallSection(1, winZ0, winZ1, 0, winY0, 8), mats.darkAcoustic);
  bgBatch.add(buildCurvedWallSection(1, winZ0, winZ1, winY1, ROOM_H, 8), mats.darkAcoustic);

  // Dark acoustic ceiling + curved architectural honey-walnut beams overhead.
  bgBatch.add(new THREE.PlaneGeometry(8.4, 7.6), mats.darkAcoustic, [0, ROOM_H, -1.35], [Math.PI / 2, 0, 0]);
  for (const bz of [-4.15, -3.15, -2.15, -1.15, -0.15]) {
    const span = wallHalfX(bz) * 2 + 0.1;
    const beam = new RoundedBoxGeometry(span, 0.18, 0.14, 2, 0.018);
    solidBatch.add(beam, mats.walnut, [0, ROOM_H - 0.09, bz]);
    const trim = new THREE.BoxGeometry(span, 0.016, 0.155);
    solidBatch.add(trim, mats.brass, [0, ROOM_H - 0.18, bz]);
  }
  // Longitudinal ceiling ribs tying the beams together.
  for (const bx of [-1.85, 1.85]) {
    const rib = new RoundedBoxGeometry(0.11, 0.12, 6.2, 2, 0.014);
    solidBatch.add(rib, mats.darkWalnut, [bx, ROOM_H - 0.06, -1.45]);
  }

  // Stepped dark walnut baseboard skirting along back and curved side walls.
  solidBatch.add(new RoundedBoxGeometry(backW, 0.16, 0.08, 2, 0.012), mats.darkWalnut, [0, 0.08, BACK_Z + 0.04]);
  for (const side of [-1, 1]) {
    const segs = 14;
    for (let i = 0; i < segs; i++) {
      const z0 = BACK_Z + ((FRONT_Z - BACK_Z) * i) / segs;
      const z1 = BACK_Z + ((FRONT_Z - BACK_Z) * (i + 1)) / segs;
      const zm = (z0 + z1) * 0.5;
      const xm = side * (wallHalfX(zm) - 0.035);
      const slope = wallSlope(zm);
      const segLen = Math.hypot(wallHalfX(z1) - wallHalfX(z0), z1 - z0) + 0.02;
      const rotY = Math.atan2(-side, slope);
      solidBatch.add(new RoundedBoxGeometry(segLen, 0.16, 0.07, 2, 0.01), mats.darkWalnut, [xm, 0.08, zm], [0, rotY, 0]);
    }
  }

  // Vertical beveled walnut acoustic slats along curved left and right walls.
  const slatGeo = new RoundedBoxGeometry(0.052, ROOM_H - 0.24, 0.056, 2, 0.008);
  const leftDiffZ = [-3.98, -2.55, -1.08];
  const rightDiffZ = [-4.22, -1.88];

  const nearAny = (val, arr, pad) => arr.some((c) => Math.abs(val - c) < pad);

  for (const side of [-1, 1]) {
    const diffList = side < 0 ? leftDiffZ : rightDiffZ;
    for (let z = BACK_Z + 0.14; z <= FRONT_Z - 0.25; z += 0.125) {
      if (nearAny(z, diffList, 0.28)) continue;
      if (side > 0 && z >= winZ0 - 0.14 && z <= winZ1 + 0.14) continue;
      const slope = wallSlope(z);
      const rotY = Math.atan2(-side, slope);
      const depthJitter = (rand() - 0.5) * 0.014;
      const x = side * (wallHalfX(z) - 0.035 - depthJitter);
      solidBatch.add(slatGeo, mats.walnut, [x, ROOM_H / 2 + 0.06, z], [0, rotY, 0]);
    }
  }

  // Back wall walnut slats behind and beside the diffusers.
  for (let x = -3.02; x <= 3.02; x += 0.115) {
    if (Math.abs(x) < 1.94) continue;
    const zOff = (rand() - 0.5) * 0.012;
    solidBatch.add(slatGeo, mats.walnut, [x, ROOM_H / 2 + 0.06, BACK_Z + 0.038 + zOff]);
  }

  // Polycylindrical wooden diffusers flanking back curtain and curving along side walls.
  for (const bx of [-2.80, -2.32, 2.32, 2.80]) {
    addDiffuser(solidBatch, mats, [bx, ROOM_H / 2 + 0.04, BACK_Z + 0.02], 0, Math.abs(bx) > 2.5 ? 0.21 : 0.23, ROOM_H - 0.24);
  }
  for (const z of leftDiffZ) {
    const rotY = Math.atan2(1, wallSlope(z));
    addDiffuser(solidBatch, mats, [-(wallHalfX(z) - 0.01), ROOM_H / 2 + 0.04, z], rotY, 0.23, ROOM_H - 0.24);
  }
  for (const z of rightDiffZ) {
    const rotY = Math.atan2(-1, wallSlope(z));
    addDiffuser(solidBatch, mats, [wallHalfX(z) - 0.01, ROOM_H / 2 + 0.04, z], rotY, 0.22, ROOM_H - 0.24);
  }

  // Back curtain proscenium pilasters, valance pelmet, brass curtain rod & rings.
  const pilaster = new RoundedBoxGeometry(0.16, ROOM_H - 0.16, 0.18, 2, 0.018);
  solidBatch.add(pilaster, mats.darkWalnut, [-1.86, ROOM_H / 2, BACK_Z + 0.11]);
  solidBatch.add(pilaster, mats.darkWalnut, [1.86, ROOM_H / 2, BACK_Z + 0.11]);

  const pelmet = new RoundedBoxGeometry(3.88, 0.26, 0.28, 2, 0.018);
  solidBatch.add(pelmet, mats.darkWalnut, [0, 4.22, BACK_Z + 0.16]);
  solidBatch.add(new THREE.BoxGeometry(3.82, 0.018, 0.295), mats.brass, [0, 4.10, BACK_Z + 0.16]);

  const curtainRod = new THREE.CylinderGeometry(0.016, 0.016, 3.68, 12);
  solidBatch.add(curtainRod, mats.brass, [0, 4.08, BACK_Z + 0.20], [0, 0, Math.PI / 2]);
  const ringGeo = new THREE.TorusGeometry(0.028, 0.0045, 8, 16);
  for (let i = 0; i < 22; i++) {
    const rx = -1.68 + (i / 21) * 3.36;
    solidBatch.add(ringGeo, mats.brass, [rx, 4.07, BACK_Z + 0.20], [0, Math.PI / 2, 0]);
  }

  // Deep midnight-blue velvet curtain with real 3D folds (center focal point of back wall).
  const curtainGeo = buildVelvetCurtainGeo(3.54, 4.06, 96, 26);
  bgBatch.add(curtainGeo, mats.velvet, [0, 2.04, BACK_Z + 0.20]);

  // Tall side-wall studio window frame, deep reveal jambs, sill, and slim 1959 mullions.
  const winZc = (winZ0 + winZ1) * 0.5;
  const winXc = wallHalfX(winZc);
  const winRotY = Math.atan2(-1, wallSlope(winZc));
  const winW = Math.hypot(wallHalfX(winZ1) - wallHalfX(winZ0), winZ1 - winZ0);
  const winH = winY1 - winY0;
  const winYc = (winY0 + winY1) * 0.5;
  const winM = makeTransform([winXc, winYc, winZc], [0, winRotY, 0]);

  const frameD = 0.26;
  const jamb = new RoundedBoxGeometry(0.09, winH + 0.14, frameD, 2, 0.012);
  solidBatch.add(jamb, mats.walnut, winM.clone().multiply(makeTransform([-winW / 2 - 0.02, 0, -0.06], [0, 0, 0])));
  solidBatch.add(jamb, mats.walnut, winM.clone().multiply(makeTransform([winW / 2 + 0.02, 0, -0.06], [0, 0, 0])));

  const sill = new RoundedBoxGeometry(winW + 0.22, 0.08, frameD + 0.08, 2, 0.014);
  solidBatch.add(sill, mats.walnut, winM.clone().multiply(makeTransform([0, -winH / 2 - 0.03, -0.04], [0, 0, 0])));
  const header = new RoundedBoxGeometry(winW + 0.20, 0.10, frameD + 0.03, 2, 0.014);
  solidBatch.add(header, mats.walnut, winM.clone().multiply(makeTransform([0, winH / 2 + 0.04, -0.06], [0, 0, 0])));

  // Slender studio mullions dividing the tall window into a classic 3x4 pane grid.
  const vBar = new THREE.BoxGeometry(0.028, winH, 0.045);
  for (const fx of [-1 / 6, 1 / 6]) {
    solidBatch.add(vBar, mats.darkWalnut, winM.clone().multiply(makeTransform([winW * fx, 0, -0.14], [0, 0, 0])));
  }
  const hBar = new THREE.BoxGeometry(winW, 0.028, 0.045);
  for (const fy of [-0.25, 0.0, 0.25]) {
    solidBatch.add(hBar, mats.darkWalnut, winM.clone().multiply(makeTransform([0, winH * fy, -0.14], [0, 0, 0])));
  }

  return { winM, winW, winH, winPos: [winXc, winYc, winZc], winRotY };
}

/** Builds the glossy black grand piano with S-curve rim, open beveled lid, harp, strings, 88 keys & bench. */
function buildGrandPiano(solidBatch, mats) {
  const rootM = makeTransform([-2.18, 0, -3.02], [0, -0.46, 0]);
  const add = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    solidBatch.add(geo, mat, rootM.clone().multiply(makeTransform(pos, rot, scale)));
  };

  // Counter-clockwise grand piano silhouette in XY (rotated -PI/2 around X -> sy becomes -Z).
  const makeBodyShape = (frontY = -0.58, pad = 0) => {
    const s = new THREE.Shape();
    s.moveTo(-0.70 - pad, frontY);
    s.lineTo(0.70 + pad, frontY);
    s.lineTo(0.70 + pad, -0.30);
    s.bezierCurveTo(0.70 + pad, 0.02, 0.16 + pad, 0.04, 0.18 + pad, 0.42);
    s.bezierCurveTo(0.20 + pad, 0.80, -0.05, 1.00 + pad, -0.34, 0.98 + pad);
    s.bezierCurveTo(-0.62 - pad, 0.96 + pad, -0.70 - pad, 0.74, -0.70 - pad, 0.42);
    s.closePath();
    return s;
  };

  // Curved lacquer rim case (bottom y = 0.68, top y = 0.98).
  const rimGeo = new THREE.ExtrudeGeometry(makeBodyShape(-0.58, 0), {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 3,
    curveSegments: 24,
  });
  add(rimGeo, mats.pianoLacquer, [0, 0.69, 0], [-Math.PI / 2, 0, 0]);

  // Cast-iron gilded bronze harp plate inset atop the soundboard, visible under the open lid.
  const harpGeo = new THREE.ExtrudeGeometry(makeBodyShape(-0.46, -0.065), {
    depth: 0.018,
    bevelEnabled: false,
    curveSegments: 18,
  });
  add(harpGeo, mats.brass, [0, 0.968, 0], [-Math.PI / 2, 0, 0]);

  // Diagonal harp struts + fanned shimmering piano strings.
  const strut = new RoundedBoxGeometry(0.032, 0.022, 1.15, 2, 0.004);
  add(strut, mats.brass, [-0.36, 0.99, -0.14], [0, 0.16, 0]);
  add(strut, mats.brass, [0.04, 0.99, -0.02], [0, -0.32, 0]);
  const stringGeo = new THREE.CylinderGeometry(0.0018, 0.0018, 1.0, 5);
  for (let i = 0; i < 20; i++) {
    const f = i / 19;
    const x1 = -0.56 + f * 1.04;
    const z1 = 0.42;
    const x2 = -0.56 + f * 0.68;
    const z2 = -0.84 + f * 0.66;
    const len = Math.hypot(x2 - x1, z2 - z1);
    const angle = Math.atan2(x2 - x1, z2 - z1);
    add(stringGeo, mats.chrome, [(x1 + x2) * 0.5, 0.996, (z1 + z2) * 0.5], [Math.PI / 2, 0, -angle], [1, len, 1]);
  }

  // Open glossy black lid hinged on straight bass spine (x = -0.70), raised +34 deg toward the camera.
  const lidGeo = new THREE.ExtrudeGeometry(makeBodyShape(-0.54, 0.015), {
    depth: 0.020,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 24,
  });
  lidGeo.rotateX(-Math.PI / 2);
  // Shift lid so hinge sits at local origin x = 0 before tilting open.
  lidGeo.translate(0.70, 0, 0);
  const lidAngle = 0.59;
  const lidM = rootM.clone()
    .multiply(makeTransform([-0.70, 0.995, 0], [0, 0, lidAngle]));
  solidBatch.add(lidGeo, mats.pianoLacquer, lidM);

  // Brass hinges along bass spine and angled glossy lid prop stick.
  const hinge = new RoundedBoxGeometry(0.022, 0.016, 0.07, 2, 0.003);
  for (const hz of [-0.42, 0.02, 0.36]) add(hinge, mats.brass, [-0.705, 0.995, hz]);

  const propLen = 0.72;
  const propGeo = new THREE.CylinderGeometry(0.009, 0.012, propLen, 10);
  add(propGeo, mats.pianoLacquer, [0.49, 1.32, 0.24], [0, 0, 0.26]);

  // Keybed projection, cheek blocks, fallboard, and 88-key ivory & ebony keyboard.
  add(new RoundedBoxGeometry(1.42, 0.085, 0.32, 2, 0.012), mats.pianoLacquer, [0, 0.71, 0.71]);
  const cheek = new RoundedBoxGeometry(0.075, 0.16, 0.31, 2, 0.012);
  add(cheek, mats.pianoLacquer, [-0.675, 0.80, 0.71]);
  add(cheek, mats.pianoLacquer, [0.675, 0.80, 0.71]);
  add(new RoundedBoxGeometry(1.30, 0.13, 0.055, 2, 0.01), mats.pianoLacquer, [0, 0.85, 0.58], [-0.14, 0, 0]);

  const whiteKey = new THREE.BoxGeometry(0.0215, 0.018, 0.145);
  const blackKey = new THREE.BoxGeometry(0.0125, 0.020, 0.092);
  const sharpPattern = new Set([0, 2, 3, 5, 6]); // A# C# D# F# G# starting from A0
  for (let i = 0; i < 52; i++) {
    const kx = -0.605 + (i / 51) * 1.21;
    add(whiteKey, mats.cream, [kx, 0.762, 0.755]);
    if (i < 51 && sharpPattern.has(i % 7)) {
      add(blackKey, mats.darkWalnut, [kx + 0.012, 0.774, 0.722]);
    }
  }

  // Music desk & open cream jazz sheet music.
  add(new RoundedBoxGeometry(0.76, 0.018, 0.24, 2, 0.004), mats.pianoLacquer, [0, 1.07, 0.51], [1.26, 0, 0]);
  add(new THREE.PlaneGeometry(0.46, 0.31), mats.sheetMusic, [0, 1.12, 0.525], [-0.30, 0, 0]);

  // Three tapered beveled legs with brass caster wheels.
  const legGeo = new THREE.CylinderGeometry(0.048, 0.032, 0.61, 8);
  const casterWheel = new THREE.CylinderGeometry(0.024, 0.024, 0.016, 12);
  for (const [lx, lz] of [[-0.56, 0.58], [0.56, 0.58], [-0.26, -0.78]]) {
    add(legGeo, mats.pianoLacquer, [lx, 0.37, lz]);
    add(new THREE.CylinderGeometry(0.034, 0.030, 0.035, 10), mats.brass, [lx, 0.06, lz]);
    add(casterWheel, mats.brass, [lx, 0.024, lz], [0, 0, Math.PI / 2]);
  }

  // Pedal lyre & 3 brass pedals.
  add(new RoundedBoxGeometry(0.24, 0.055, 0.065, 2, 0.008), mats.pianoLacquer, [0, 0.12, 0.34]);
  const lyrePost = new THREE.CylinderGeometry(0.012, 0.012, 0.55, 8);
  add(lyrePost, mats.pianoLacquer, [-0.085, 0.40, 0.34]);
  add(lyrePost, mats.pianoLacquer, [0.085, 0.40, 0.34]);
  const pedalRod = new THREE.CylinderGeometry(0.005, 0.005, 0.54, 6);
  const pedalPad = new RoundedBoxGeometry(0.024, 0.012, 0.095, 2, 0.003);
  for (const px of [-0.062, 0, 0.062]) {
    add(pedalRod, mats.brass, [px, 0.40, 0.34]);
    add(pedalPad, mats.brass, [px, 0.115, 0.40], [0.18, 0, 0]);
  }

  // Matching piano bench tucked neatly in front of the keyboard.
  const benchY = 0.47;
  add(new RoundedBoxGeometry(0.76, 0.075, 0.34, 2, 0.012), mats.pianoLacquer, [0, benchY - 0.02, 1.24]);
  add(new RoundedBoxGeometry(0.74, 0.048, 0.32, 3, 0.018), mats.matteBlack, [0, benchY + 0.032, 1.24]);
  const benchLeg = new THREE.CylinderGeometry(0.022, 0.016, benchY - 0.02, 8);
  for (const bx of [-0.33, 0.33]) {
    for (const bz of [1.11, 1.37]) {
      add(benchLeg, mats.pianoLacquer, [bx, (benchY - 0.02) * 0.5, bz]);
    }
  }
}

/** Builds a sculpted 3/4 jazz double bass with carved arched belly, cut f-holes, scroll & stand. */
function buildDoubleBass(solidBatch, mats) {
  const standRoot = makeTransform([1.96, 0, -3.18], [0, -0.58, 0]);
  const addStand = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    solidBatch.add(geo, mat, standRoot.clone().multiply(makeTransform(pos, rot, scale)));
  };

  // Black padded tubular A-frame floor stand.
  const tube = new THREE.CylinderGeometry(0.011, 0.011, 0.72, 8);
  addStand(tube, mats.matteBlack, [-0.18, 0.33, -0.06], [0.22, 0, -0.18]);
  addStand(tube, mats.matteBlack, [0.18, 0.33, -0.06], [0.22, 0, 0.18]);
  addStand(new THREE.CylinderGeometry(0.011, 0.011, 0.50, 8), mats.matteBlack, [0, 0.24, -0.22], [-0.48, 0, 0]);
  addStand(new THREE.CylinderGeometry(0.010, 0.010, 0.38, 8), mats.matteBlack, [0, 0.28, -0.05], [0, 0, Math.PI / 2]);
  // Padded lower cradle arms.
  const arm = new RoundedBoxGeometry(0.036, 0.036, 0.26, 2, 0.012);
  addStand(arm, mats.matteBlack, [-0.18, 0.24, 0.06]);
  addStand(arm, mats.matteBlack, [0.18, 0.24, 0.06]);

  // Bass leans gently back against the A-frame stand; body bottom sits at y = 0.24.
  const bassRoot = standRoot.clone().multiply(makeTransform([0, 0.24, 0.02], [-0.13, 0, 0]));
  const add = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    solidBatch.add(geo, mat, bassRoot.clone().multiply(makeTransform(pos, rot, scale)));
  };

  // Classic gamba-shouldered 3/4 double bass hourglass silhouette (height 1.12m).
  const makeBassContour = (scale = 1.0) => {
    const s = new THREE.Shape();
    const x = (v) => v * scale;
    const y = (v) => 0.56 + (v - 0.56) * scale;
    s.moveTo(x(0), y(0.0));
    s.bezierCurveTo(x(0.24), y(0.0), x(0.34), y(0.11), x(0.33), y(0.26));
    s.bezierCurveTo(x(0.32), y(0.38), x(0.25), y(0.45), x(0.21), y(0.49));
    s.bezierCurveTo(x(0.165), y(0.53), x(0.165), y(0.65), x(0.21), y(0.71));
    s.bezierCurveTo(x(0.265), y(0.77), x(0.275), y(0.90), x(0.22), y(0.99));
    s.bezierCurveTo(x(0.16), y(1.07), x(0.07), y(1.11), x(0.0), y(1.12));
    s.bezierCurveTo(x(-0.07), y(1.11), x(-0.16), y(1.07), x(-0.22), y(0.99));
    s.bezierCurveTo(x(-0.275), y(0.90), x(-0.265), y(0.77), x(-0.21), y(0.71));
    s.bezierCurveTo(x(-0.165), y(0.65), x(-0.165), y(0.53), x(-0.21), y(0.49));
    s.bezierCurveTo(x(-0.25), y(0.45), x(-0.32), y(0.38), x(-0.33), y(0.26));
    s.bezierCurveTo(x(-0.34), y(0.11), x(-0.24), y(0.0), x(0), y(0.0));
    return s;
  };

  // Carved S-shaped f-hole cutout paths for the arched spruce soundboard.
  const makeFHole = (sign) => {
    const pts = [
      [0.014, 0.095], [0.024, 0.088], [0.020, 0.072], [0.012, 0.042],
      [0.012, -0.028], [0.022, -0.068], [0.016, -0.092], [0.000, -0.096],
      [-0.014, -0.084], [-0.008, -0.066], [0.000, -0.030], [0.000, 0.040],
      [-0.008, 0.076], [0.000, 0.094],
    ];
    const p = new THREE.Path();
    const cx = sign * 0.112;
    const cy = 0.565;
    const tilt = -sign * 0.18;
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    const list = sign > 0 ? pts : [...pts].reverse();
    list.forEach(([lx, ly], idx) => {
      const sx = lx * sign;
      const rx = cx + sx * c - ly * s;
      const ry = cy + sx * s + ly * c;
      if (idx === 0) p.moveTo(rx, ry);
      else p.lineTo(rx, ry);
    });
    p.closePath();
    return p;
  };

  // Normalize UVs onto [0,1] across the bass silhouette so the sunburst varnish aligns cleanly.
  const normalizeBassUV = (geo) => {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / 0.68 + 0.5, pos.getY(i) / 1.12);
    }
  };

  // Ribs & arched back shell (depth 0.19m).
  const bodyGeo = new THREE.ExtrudeGeometry(makeBassContour(1.0), {
    depth: 0.185,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.010,
    bevelSegments: 3,
    curveSegments: 22,
  });
  normalizeBassUV(bodyGeo);
  add(bodyGeo, mats.bassSpruce, [0, 0, -0.095]);

  // Dark acoustic interior cavity plate right behind the f-holes so f-holes read as hollow depth.
  const cavityGeo = new THREE.ShapeGeometry(makeBassContour(0.84), 14);
  add(cavityGeo, mats.darkAcoustic, [0, 0, 0.092]);

  // Carved arched spruce top plate with real cut f-holes!
  const topShape = makeBassContour(1.015);
  topShape.holes.push(makeFHole(1), makeFHole(-1));
  const topGeo = new THREE.ExtrudeGeometry(topShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 22,
  });
  const topPos = topGeo.attributes.position;
  for (let i = 0; i < topPos.count; i++) {
    const vx = topPos.getX(i);
    const vy = topPos.getY(i);
    const vz = topPos.getZ(i);
    const ny = Math.max(0, Math.min(1, vy / 1.12));
    const nx = Math.min(1, Math.abs(vx) / 0.34);
    const arch = 0.030 * Math.pow(1 - nx * nx, 0.85) * Math.sin(ny * Math.PI);
    topPos.setZ(i, vz + arch);
  }
  normalizeBassUV(topGeo);
  topGeo.computeVertexNormals();
  add(topGeo, mats.bassSpruce, [0, 0, 0.095]);

  // Carved maple bridge, ebony tailpiece, cantilevered fingerboard, maple neck & heel.
  add(new RoundedBoxGeometry(0.145, 0.105, 0.018, 2, 0.004), mats.cream, [0, 0.545, 0.155]);
  add(new RoundedBoxGeometry(0.056, 0.28, 0.018, 2, 0.005), mats.darkWalnut, [0, 0.23, 0.132], [0.06, 0, 0]);
  add(new THREE.CylinderGeometry(0.022, 0.028, 0.58, 12), mats.bassSpruce, [0, 1.38, 0.072], [-0.04, 0, 0]);
  add(new RoundedBoxGeometry(0.068, 0.84, 0.022, 2, 0.006), mats.darkWalnut, [0, 1.24, 0.128], [-0.052, 0, 0]);

  // Pegbox with 4 brass tuning machines.
  add(new RoundedBoxGeometry(0.050, 0.20, 0.048, 2, 0.007), mats.bassSpruce, [0, 1.74, 0.052], [-0.14, 0, 0]);
  const tunerStem = new THREE.CylinderGeometry(0.005, 0.005, 0.055, 8);
  const tunerKey = new RoundedBoxGeometry(0.026, 0.032, 0.007, 2, 0.002);
  for (const side of [-1, 1]) {
    for (const ty of [1.69, 1.78]) {
      add(tunerStem, mats.brass, [side * 0.042, ty, 0.048], [0, 0, Math.PI / 2]);
      add(tunerKey, mats.brass, [side * 0.068, ty, 0.048], [0, side * 0.3, 0]);
    }
  }

  // Carved logarithmic volute scroll spiraling smoothly atop the pegbox!
  const scrollPts = [];
  for (let i = 0; i <= 26; i++) {
    const u = i / 26;
    const ang = u * Math.PI * 2.55 - 0.5;
    const r = 0.046 * (1 - u * 0.78);
    scrollPts.push(new THREE.Vector3(0, 1.885 + Math.cos(ang) * r, 0.032 - Math.sin(ang) * r));
  }
  const scrollCurve = new THREE.CatmullRomCurve3(scrollPts);
  const scrollGeo = new THREE.TubeGeometry(scrollCurve, 32, 0.017, 10, false);
  // Taper scroll width smoothly into the volute eye.
  const sp = scrollGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const u = Math.min(1, Math.floor(i / 11) / 32);
    sp.setX(i, sp.getX(i) * (1.28 - u * 0.45));
  }
  scrollGeo.computeVertexNormals();
  add(scrollGeo, mats.bassSpruce);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.056, 10), mats.bassSpruce, [0, 1.885, 0.032], [0, 0, Math.PI / 2]);

  // 4 gleaming taut metallic double-bass strings from tailpiece over bridge to nut.
  const sGeo = new THREE.CylinderGeometry(0.0020, 0.0020, 1.0, 6);
  const addString = (p1, p2) => {
    _v1.set(...p1);
    _v2.set(...p2);
    const len = _v1.distanceTo(_v2);
    const mid = _v1.clone().add(_v2).multiplyScalar(0.5);
    const dir = _v2.clone().sub(_v1).normalize();
    _q1.setFromUnitVectors(_up, dir);
    _m1.compose(mid, _q1, _s1.set(1, len, 1));
    solidBatch.add(sGeo, mats.chrome, bassRoot.clone().multiply(_m1));
  };
  for (let i = 0; i < 4; i++) {
    const f = (i - 1.5) / 1.5;
    addString([f * 0.016, 0.34, 0.144], [f * 0.036, 0.598, 0.166]);
    addString([f * 0.036, 0.598, 0.166], [f * 0.018, 1.655, 0.114]);
  }

  // Chrome endpin descending to the parquet floor.
  add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.27, 8), mats.chrome, [0, -0.13, 0.0]);
  add(new THREE.CylinderGeometry(0.012, 0.014, 0.028, 10), mats.matteBlack, [0, -0.25, 0.0]);
}

/** Builds the big low brass pendant lamp and four fluted-brass wall sconces. */
function buildFixtures(solidBatch, glowBatch, mats) {
  // Big low 1959 brushed-brass saucer-dome pendant lamp centered in front of the velvet curtain.
  const px = 0.0;
  const py = 1.94;
  const pz = -3.32;
  const rodH = ROOM_H - (py + 0.18);
  solidBatch.add(new THREE.CylinderGeometry(0.009, 0.009, rodH, 10), mats.brass, [px, py + 0.18 + rodH * 0.5, pz]);
  solidBatch.add(new THREE.CylinderGeometry(0.075, 0.095, 0.04, 18), mats.brass, [px, ROOM_H - 0.02, pz]);

  // Smooth spun-brass outer dome profile (LatheGeometry).
  const domePts = [
    new THREE.Vector2(0.016, 0.22),
    new THREE.Vector2(0.068, 0.21),
    new THREE.Vector2(0.088, 0.165),
    new THREE.Vector2(0.185, 0.135),
    new THREE.Vector2(0.295, 0.072),
    new THREE.Vector2(0.335, 0.008),
    new THREE.Vector2(0.328, -0.004),
  ];
  const domeGeo = new THREE.LatheGeometry(domePts, 36);
  solidBatch.add(domeGeo, mats.brass, [px, py, pz]);

  // Glowing cream reflector underside inside the pendant dome.
  const innerPts = [
    new THREE.Vector2(0.322, -0.002),
    new THREE.Vector2(0.282, 0.062),
    new THREE.Vector2(0.165, 0.122),
    new THREE.Vector2(0.022, 0.148),
  ];
  glowBatch.add(new THREE.LatheGeometry(innerPts, 32), mats.pendantInner, [px, py, pz]);

  // Upper louver collar ring and warm glowing Edison globe bulb.
  solidBatch.add(new THREE.CylinderGeometry(0.078, 0.096, 0.055, 20), mats.brass, [px, py + 0.19, pz]);
  glowBatch.add(new THREE.SphereGeometry(0.058, 18, 14), mats.bulbWarm, [px, py + 0.045, pz]);

  // Four mid-century fluted brass & frosted-cream wall sconces.
  const backplate = new RoundedBoxGeometry(0.082, 0.28, 0.024, 2, 0.008);
  const arm = new THREE.CylinderGeometry(0.009, 0.009, 0.11, 8);
  const cap = new THREE.CylinderGeometry(0.048, 0.048, 0.018, 16);
  const shade = new THREE.CylinderGeometry(0.044, 0.036, 0.21, 18);

  const sconcePlacements = [
    { pos: [-1.86, 2.08, BACK_Z + 0.21], rotY: 0 },
    { pos: [1.86, 2.08, BACK_Z + 0.21], rotY: 0 },
    { pos: [-(wallHalfX(-2.02) - 0.08), 2.12, -2.02], rotY: Math.atan2(1, wallSlope(-2.02)) },
    { pos: [wallHalfX(-2.08) - 0.08, 2.12, -2.08], rotY: Math.atan2(-1, wallSlope(-2.08)) },
  ];

  for (const s of sconcePlacements) {
    const m = makeTransform(s.pos, [0, s.rotY, 0]);
    solidBatch.add(backplate, mats.brass, m);
    solidBatch.add(arm, mats.brass, m.clone().multiply(makeTransform([0, -0.02, 0.06], [Math.PI / 2, 0, 0])));
    solidBatch.add(cap, mats.brass, m.clone().multiply(makeTransform([0, -0.075, 0.105], [0, 0, 0])));
    solidBatch.add(cap, mats.brass, m.clone().multiply(makeTransform([0, 0.145, 0.105], [0, 0, 0])));
    glowBatch.add(shade, mats.sconceGlass, m.clone().multiply(makeTransform([0, 0.035, 0.105], [0, 0, 0])));
  }
}

/** Builds cocktail table + tiny lamp + bourbon glass, vintage ribbon mic + cables, music stand & tube preamp. */
function buildPropsAndCables(solidBatch, glowBatch, mats) {
  // 1. Small round cocktail table with tiny glowing lamp & amber rocks glass (clear sightline right-midground).
  const tx = 1.28;
  const tz = -2.55;
  const th = 0.66;
  solidBatch.add(new THREE.CylinderGeometry(0.18, 0.20, 0.024, 24), mats.darkWalnut, [tx, 0.012, tz]);
  solidBatch.add(new THREE.CylinderGeometry(0.14, 0.17, 0.018, 24), mats.brass, [tx, 0.032, tz]);
  solidBatch.add(new THREE.CylinderGeometry(0.026, 0.038, th - 0.06, 16), mats.walnut, [tx, th * 0.5, tz]);
  solidBatch.add(new THREE.CylinderGeometry(0.265, 0.255, 0.028, 32), mats.walnut, [tx, th, tz]);
  solidBatch.add(new THREE.TorusGeometry(0.264, 0.006, 8, 36), mats.brass, [tx, th + 0.014, tz], [Math.PI / 2, 0, 0]);

  // Tiny 1959 brass cocktail table lamp.
  const lx = tx + 0.075;
  const lz = tz - 0.055;
  solidBatch.add(new THREE.CylinderGeometry(0.044, 0.056, 0.016, 18), mats.brass, [lx, th + 0.022, lz]);
  solidBatch.add(new THREE.CylinderGeometry(0.009, 0.012, 0.16, 12), mats.brass, [lx, th + 0.105, lz]);
  glowBatch.add(new THREE.CylinderGeometry(0.046, 0.088, 0.105, 22, 1, true), mats.sconceGlass, [lx, th + 0.215, lz]);
  solidBatch.add(new THREE.TorusGeometry(0.046, 0.004, 8, 20), mats.brass, [lx, th + 0.268, lz], [Math.PI / 2, 0, 0]);
  glowBatch.add(new THREE.SphereGeometry(0.022, 12, 10), mats.bulbWarm, [lx, th + 0.195, lz]);

  // Cream coaster + lowball rocks glass with amber bourbon & tilted ice cube.
  const gx = tx - 0.095;
  const gz = tz + 0.065;
  solidBatch.add(new THREE.CylinderGeometry(0.046, 0.046, 0.004, 18), mats.cream, [gx, th + 0.016, gz]);
  glowBatch.add(new THREE.CylinderGeometry(0.036, 0.031, 0.086, 14, 1, true), mats.cocktailGlass, [gx, th + 0.061, gz]);
  glowBatch.add(new THREE.CylinderGeometry(0.031, 0.031, 0.014, 14), mats.cocktailGlass, [gx, th + 0.025, gz]);
  glowBatch.add(new THREE.CylinderGeometry(0.031, 0.029, 0.038, 14), mats.bourbon, [gx, th + 0.048, gz]);
  glowBatch.add(new RoundedBoxGeometry(0.022, 0.022, 0.022, 2, 0.004), mats.cocktailGlass, [gx + 0.004, th + 0.056, gz - 0.003], [0.35, 0.5, 0.2]);

  // 2. Vintage RCA-44-style ribbon microphone on a heavy cast-iron stand aimed at the kit.
  const mx = -0.96;
  const mz = -2.26;
  const aimYaw = Math.atan2(LAYOUT.snare.pos[0] - mx, LAYOUT.snare.pos[2] - mz);
  const micM = makeTransform([mx, 0, mz], [0, aimYaw, 0]);
  const addMic = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    solidBatch.add(geo, mat, micM.clone().multiply(makeTransform(pos, rot, scale)));
  };

  addMic(new THREE.CylinderGeometry(0.135, 0.165, 0.036, 24), mats.matteBlack, [0, 0.018, 0]);
  addMic(new THREE.CylinderGeometry(0.015, 0.015, 0.78, 12), mats.chrome, [0, 0.42, 0]);
  addMic(new THREE.CylinderGeometry(0.024, 0.024, 0.048, 14), mats.brass, [0, 0.81, 0]); // Knurled clutch
  addMic(new THREE.CylinderGeometry(0.010, 0.010, 0.54, 12), mats.chrome, [0, 1.09, 0]);

  // Tilted brass horseshoe yoke & iconic ribbed lozenge ribbon capsule.
  const headM = micM.clone().multiply(makeTransform([0, 1.46, 0], [0.22, 0, 0]));
  const addHead = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) => {
    solidBatch.add(geo, mat, headM.clone().multiply(makeTransform(pos, rot, scale)));
  };
  addHead(new THREE.TorusGeometry(0.056, 0.006, 8, 20, Math.PI), mats.brass, [0, 0, 0], [0, 0, Math.PI]);
  addHead(new THREE.CylinderGeometry(0.009, 0.009, 0.045, 10), mats.brass, [0, -0.075, 0]);
  addHead(new THREE.CylinderGeometry(0.010, 0.010, 0.016, 10), mats.brass, [-0.062, 0, 0], [0, 0, Math.PI / 2]);
  addHead(new THREE.CylinderGeometry(0.010, 0.010, 0.016, 10), mats.brass, [0.062, 0, 0], [0, 0, Math.PI / 2]);

  // Lozenge capsule dark cloth interior + 7 horizontal satin-chrome acoustic ribs.
  addHead(new THREE.SphereGeometry(0.042, 18, 14), mats.matteBlack, [0, 0.008, 0], [0, 0, 0], [1.0, 1.65, 0.72]);
  const ribRing = new THREE.TorusGeometry(0.042, 0.0032, 8, 22);
  for (let i = -3; i <= 3; i++) {
    const f = i / 3.4;
    const rx = Math.sqrt(Math.max(0.18, 1 - f * f));
    addHead(ribRing, mats.chrome, [0, 0.008 + f * 0.060, 0], [Math.PI / 2, 0, 0], [rx * 1.04, rx * 0.76, 1]);
  }
  addHead(new THREE.CylinderGeometry(0.018, 0.026, 0.022, 14), mats.chrome, [0, 0.074, 0]);
  addHead(new THREE.CylinderGeometry(0.024, 0.015, 0.026, 14), mats.chrome, [0, -0.056, 0]);

  // 3. Walnut & brass orchestra music stand beside the double bass.
  const sx = 2.48;
  const sz = -2.42;
  const sm = makeTransform([sx, 0, sz], [0, -0.95, 0]);
  const addStand = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    solidBatch.add(geo, mat, sm.clone().multiply(makeTransform(pos, rot)));
  };
  addStand(new THREE.CylinderGeometry(0.012, 0.012, 1.05, 10), mats.brass, [0, 0.56, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    addStand(new THREE.CylinderGeometry(0.009, 0.009, 0.28, 8), mats.matteBlack, [Math.cos(a) * 0.11, 0.08, Math.sin(a) * 0.11], [0, -a, -1.08]);
  }
  addStand(new RoundedBoxGeometry(0.46, 0.31, 0.014, 2, 0.004), mats.walnut, [0, 1.12, 0.02], [-0.46, 0, 0]);
  addStand(new RoundedBoxGeometry(0.46, 0.014, 0.048, 2, 0.003), mats.walnut, [0, 0.99, 0.11], [-0.46, 0, 0]);
  addStand(new THREE.PlaneGeometry(0.41, 0.27), mats.sheetMusic, [0, 1.126, 0.032], [-0.46, 0, 0]);

  // 4. Classy 1959 walnut-cased tube preamp console (back-right) hosting the twin reactive VU meters.
  const vx = 2.52;
  const vz = -3.86;
  const vRotY = -0.64;
  const vm = makeTransform([vx, 0, vz], [0, vRotY, 0]);
  const addVu = (geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) => {
    solidBatch.add(geo, mat, vm.clone().multiply(makeTransform(pos, rot)));
  };
  // Angled mid-century walnut console on tapered brass-tipped legs.
  addVu(new RoundedBoxGeometry(0.56, 0.34, 0.32, 3, 0.018), mats.walnut, [0, 0.68, 0]);
  addVu(new RoundedBoxGeometry(0.51, 0.29, 0.024, 2, 0.006), mats.matteBlack, [0, 0.68, 0.152]);
  const knob = new THREE.CylinderGeometry(0.016, 0.018, 0.022, 12);
  for (const kx of [-0.16, -0.06, 0.06, 0.16]) {
    addVu(knob, mats.brass, [kx, 0.595, 0.172], [Math.PI / 2, 0, 0]);
  }
  const cLeg = new THREE.CylinderGeometry(0.018, 0.011, 0.52, 8);
  for (const lx2 of [-0.22, 0.22]) {
    for (const lz2 of [-0.11, 0.11]) {
      addVu(cLeg, mats.darkWalnut, [lx2, 0.26, lz2]);
      addVu(new THREE.CylinderGeometry(0.012, 0.011, 0.05, 8), mats.brass, [lx2, 0.025, lz2]);
    }
  }
  const vuFaceMatrix = vm.clone().multiply(makeTransform([0, 0.72, 0.166], [0, 0, 0]));

  // 5. Recessed brass XLR wall stagebox on the left wall.
  const pxZ = -2.85;
  const pxRot = Math.atan2(1, wallSlope(pxZ));
  const patchM = makeTransform([-(wallHalfX(pxZ) - 0.06), 0.34, pxZ], [0, pxRot, 0]);
  solidBatch.add(new RoundedBoxGeometry(0.24, 0.16, 0.025, 2, 0.004), mats.brass, patchM);
  const jack = new THREE.CylinderGeometry(0.011, 0.011, 0.018, 10);
  for (const jx of [-0.06, 0, 0.06]) {
    solidBatch.add(jack, mats.chrome, patchM.clone().multiply(makeTransform([jx, 0, 0.016], [Math.PI / 2, 0, 0])));
  }

  // 6. Floor studio audio cables (strictly outside the kit forbidden volume z < -1.35 or |x| > 1.3).
  const addCable = (pts, radius = 0.0075, segs = 36) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    solidBatch.add(new THREE.TubeGeometry(curve, segs, radius, 7, false), mats.matteBlack);
  };
  // Mic drop cable down the pole and across the parquet floor to the left wall patchbox.
  addCable([
    [mx, 1.36, mz - 0.02],
    [mx - 0.04, 0.85, mz + 0.03],
    [mx - 0.02, 0.25, mz - 0.03],
    [mx - 0.14, 0.012, mz - 0.16],
    [-1.45, 0.008, -2.55],
    [-2.05, 0.008, -2.35],
    [-2.85, 0.008, -2.62],
    [-(wallHalfX(pxZ) - 0.09), 0.34, pxZ],
  ], 0.0068, 48);

  // Backline patch cable curving smoothly along the back floor to the tube preamp console.
  addCable([
    [-1.78, 0.008, -3.72],
    [-0.95, 0.008, -3.95],
    [0.25, 0.008, -3.98],
    [1.35, 0.008, -3.88],
    [2.32, 0.012, -3.86],
    [2.48, 0.56, -3.92],
  ], 0.0075, 40);

  // Neatly coiled spare XLR cable resting on the floor left of the mic stand.
  const coilPts = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 4.4;
    const r = 0.115 + (i / 32) * 0.026;
    coilPts.push([-1.42 + Math.cos(a) * r, 0.009 + Math.floor(i / 16) * 0.007, -2.42 + Math.sin(a) * r]);
  }
  addCable(coilPts, 0.0065, 44);

  return { vuFaceMatrix };
}

/** Custom ShaderMaterial for the tall side-wall rainy midnight city window (bokeh + animated rain streaks). */
function createCityWindowMesh(winInfo) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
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
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      // Soft cinema-lens circular bokeh disc layer.
      vec3 bokehLayer(vec2 uv, float scale, float seed, float speed) {
        vec2 gv = uv * scale;
        vec2 id = floor(gv);
        vec2 f = fract(gv) - 0.5;
        vec3 col = vec3(0.0);
        for (int y = -1; y <= 1; y++) {
          for (int x = -1; x <= 1; x++) {
            vec2 offs = vec2(float(x), float(y));
            vec2 cid = id + offs;
            float n = hash21(cid + seed);
            if (n < 0.56) continue;
            vec2 p = offs + vec2(hash21(cid * 1.3 + seed) - 0.5, hash21(cid * 2.1 + seed) - 0.5) * 0.65;
            float d = length(f - p);
            float rad = 0.14 + 0.22 * hash21(cid * 3.7 + seed);
            // Soft outer halo + crisp cinema-aperture ring.
            float disc = smoothstep(rad, rad * 0.25, d) * 0.65 + smoothstep(rad * 1.05, rad * 0.72, d) * smoothstep(rad * 0.45, rad * 0.85, d) * 0.55;
            float twinkle = 0.82 + 0.18 * sin(uTime * speed + n * 40.0);
            float warm = step(0.84, hash21(cid * 4.9 + seed));
            vec3 cCool = mix(vec3(0.14, 0.42, 0.98), vec3(0.45, 0.76, 1.0), hash21(cid * 5.3 + seed));
            vec3 cWarm = vec3(1.0, 0.74, 0.36);
            col += mix(cCool, cWarm, warm) * disc * twinkle;
          }
        }
        return col;
      }

      // Vertical glistening rain trails sliding down the glass.
      float rainLayer(vec2 uv, float cols, float speed, float seed) {
        vec2 gv = vec2(uv.x * cols, uv.y * cols * 0.24);
        float colId = floor(gv.x);
        float h = hash21(vec2(colId, seed));
        gv.y += uTime * speed * (0.65 + 0.7 * h) + h * 17.0;
        vec2 id = floor(gv);
        vec2 f = fract(gv);
        float n = hash21(id + seed * 3.1);
        float dropX = 0.5 + (n - 0.5) * 0.55 + sin(gv.y * 4.0 + h * 6.0) * 0.04;
        float dx = abs(f.x - dropX);
        // Leading bead + fading streak tail above it.
        float bead = smoothstep(0.16, 0.02, length(vec2((f.x - dropX) * 1.4, (f.y - 0.18) * 3.8)));
        float trail = smoothstep(0.08, 0.01, dx) * smoothstep(0.16, 0.24, f.y) * smoothstep(0.95, 0.24, f.y);
        return (bead * 1.1 + trail * 0.45) * step(0.32, n);
      }

      void main() {
        vec2 uv = vUv;
        float rain1 = rainLayer(uv, 24.0, 0.28, 1.0);
        float rain2 = rainLayer(uv, 46.0, 0.42, 7.0);
        float rain = clamp(rain1 + rain2 * 0.7, 0.0, 1.5);

        // Subtle refractive wobble of city bokeh behind wet droplets.
        vec2 ruv = uv + vec2(0.0, -rain * 0.012);

        // Midnight skyline gradient.
        vec3 sky = mix(vec3(0.035, 0.10, 0.26), vec3(0.008, 0.020, 0.065), smoothstep(0.08, 0.92, ruv.y));

        // Distant Manhattan building silhouettes.
        float bCol = floor(ruv.x * 9.0);
        float bHeight = 0.28 + 0.34 * hash21(vec2(bCol, 19.59));
        float inBuilding = step(ruv.y, bHeight);
        sky *= mix(1.0, 0.38, inBuilding);

        // Out-of-focus city bokeh lights concentrated in the lower two-thirds.
        float cityMask = smoothstep(0.84, 0.14, ruv.y);
        vec3 bokeh = vec3(0.0);
        bokeh += bokehLayer(vec2(ruv.x, ruv.y * 1.6), 4.2, 11.0, 0.9) * 0.85;
        bokeh += bokehLayer(vec2(ruv.x, ruv.y * 1.8), 7.5, 29.0, 1.4) * 0.55;
        bokeh *= cityMask;

        // Raindrops catch and brighten the cobalt & cream moonlight.
        vec3 rainSpec = vec3(0.46, 0.74, 1.0) * rain * (0.28 + 0.35 * length(bokeh));

        // Soft edge shadow near window mullions and jambs.
        float vig = smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x)
                  * smoothstep(0.0, 0.06, uv.y) * smoothstep(1.0, 0.94, uv.y);

        vec3 col = (sky + bokeh * (0.92 + uEnergy * 0.18) + rainSpec) * (0.65 + 0.35 * vig);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const geo = new THREE.PlaneGeometry(winInfo.winW + 0.04, winInfo.winH + 0.04);
  const mesh = new THREE.Mesh(geo, mat);
  const m = winInfo.winM.clone().multiply(makeTransform([0, 0, -0.18], [0, 0, 0]));
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(m);
  return { mesh, mat };
}

/** Custom ShaderMaterial for the twin backlit 1959 analog VU meters on the tube preamp console. */
function createVuMeterMesh(faceMatrix) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uNeedleL: { value: 0.18 },
      uNeedleR: { value: 0.15 },
      uGlow: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNeedleL;
      uniform float uNeedleR;
      uniform float uGlow;
      varying vec2 vUv;

      vec3 drawDial(vec2 uv, float needleVal) {
        // Dark brass bezel outside the meter glass.
        float border = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
        if (border > 0.455) return vec3(0.05, 0.04, 0.03);

        // Warm incandescent top-lit cream meter face.
        vec2 p = uv - vec2(0.5, 0.12);
        float lamp = exp(-length(uv - vec2(0.5, 0.92)) * 2.1);
        vec3 face = mix(vec3(0.86, 0.62, 0.30), vec3(1.55, 1.15, 0.62), lamp) * uGlow;

        // Scale arc and red +0..+3 dB overload zone.
        float r = length(p);
        float ang = atan(p.x, p.y); // -0.78 (left) .. +0.78 (right)
        float inArc = step(abs(ang), 0.72);
        float arcLine = smoothstep(0.022, 0.008, abs(r - 0.56)) * inArc;
        vec3 ink = ang > 0.24 ? vec3(0.75, 0.10, 0.06) : vec3(0.09, 0.07, 0.05);
        face = mix(face, ink, arcLine * 0.9);

        // Tick marks along the dB arc.
        float ticks = smoothstep(0.86, 0.96, cos(ang * 19.0)) * step(0.51, r) * step(r, 0.62) * inArc;
        face = mix(face, ink, ticks * 0.85);

        // Swinging black VU needle pivoting from bottom center.
        float nAng = mix(-0.66, 0.64, clamp(needleVal, 0.0, 1.0));
        vec2 nDir = vec2(sin(nAng), cos(nAng));
        float proj = dot(p, nDir);
        float perp = abs(p.x * nDir.y - p.y * nDir.x);
        float needle = smoothstep(0.014, 0.004, perp) * step(0.05, proj) * step(proj, 0.64);
        face = mix(face, vec3(0.05, 0.04, 0.03), needle);

        // Bottom pivot cap.
        face = mix(face, vec3(0.04, 0.03, 0.02), smoothstep(0.11, 0.08, r));
        return face;
      }

      void main() {
        float isRight = step(0.5, vUv.x);
        vec2 localUv = vec2(fract(vUv.x * 2.0), vUv.y);
        vec3 col = drawDial(localUv, mix(uNeedleL, uNeedleR, isRight));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.135), mat);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(faceMatrix);
  return { mesh, mat };
}

/** Creates an oriented open-ended volumetric light cone geometry from `origin` to `target`. */
function makeBeamGeo(origin, target, rTop, rBot) {
  _v1.set(...origin);
  _v2.set(...target);
  const len = _v1.distanceTo(_v2);
  const mid = _v1.clone().add(_v2).multiplyScalar(0.5);
  const dir = _v2.clone().sub(_v1).normalize();
  // CylinderGeometry axis is +Y (top = +len/2 with uv.y=1, bottom = -len/2 with uv.y=0),
  // so orient -Y along light travel direction `dir`.
  _q1.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  _m1.compose(mid, _q1, _s1.set(1, 1, 1));
  return prepGeo(new THREE.CylinderGeometry(rTop, rBot, len, 28, 1, true), _m1);
}

/** Volumetric light cones shader (soft Fresnel edge, length fade, subtle dusty shimmer). */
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
        float fresnel = pow(max(dot(normalize(vNormalView), normalize(vViewDir)), 0.0), 2.15);
        float along = smoothstep(0.0, 0.18, 1.0 - vUv.y) * pow(clamp(vUv.y, 0.0, 1.0), 1.45);
        float camFade = smoothstep(0.65, 1.9, vDepth);
        float shimmer = 0.90 + 0.10 * sin(vUv.y * 8.0 - uTime * 0.45 + vUv.x * 6.2831);
        float alpha = fresnel * along * camFade * shimmer * uOpacity * uBoost;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

/** Three merged animated shader ribbons for thin curls of smoke drifting up through the spotlight. */
function createSmokeCurls() {
  const specs = [
    { pos: [0.16, 1.45, -3.22], rotY: 0.12, w: 0.44, h: 2.15, phase: 0.0 },
    { pos: [-0.32, 1.52, -3.02], rotY: -0.22, w: 0.40, h: 2.05, phase: 2.2 },
    { pos: [1.14, 1.48, -2.52], rotY: -0.35, w: 0.34, h: 1.55, phase: 4.5 },
  ];
  const geos = [];
  for (const s of specs) {
    const g = new THREE.PlaneGeometry(s.w, s.h, 8, 44);
    const pos = g.attributes.position;
    // Slight static helical twist so ribbons feel volumetric from the drummer's viewpoint.
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const twist = (y / s.h) * 1.1;
      pos.setX(i, x * Math.cos(twist));
      pos.setZ(i, x * Math.sin(twist));
    }
    const gNon = prepGeo(g, makeTransform(s.pos, [0, s.rotY, 0]));
    const phases = new Float32Array(gNon.attributes.position.count).fill(s.phase);
    gNon.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geos.push(gNon);
  }

  const merged = mergeGeometries(geos);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uEnergy: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec3 p = position;
        float rise = uv.y;
        // Slow graceful upward thermal drift & lazy sinusoidal curls.
        float swayX = sin(rise * 5.2 - uTime * 0.42 + aPhase) * 0.11 * rise
                    + sin(rise * 9.5 - uTime * 0.68 + aPhase * 1.7) * 0.035 * rise;
        float swayZ = cos(rise * 4.4 - uTime * 0.36 + aPhase * 1.3) * 0.08 * rise;
        p.x += swayX;
        p.z += swayZ;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uEnergy;
      varying vec2 vUv;
      varying float vPhase;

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
          p = p * 2.05 + vec2(13.1, 7.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        float t = uTime * 0.18;
        // Wandering gossamer curl centerline so the ribbon reads as a thin smoky filament.
        float center = 0.5 + 0.18 * sin(vUv.y * 6.5 - uTime * 0.45 + vPhase)
                     + 0.07 * sin(vUv.y * 12.0 - uTime * 0.72 + vPhase * 2.1);
        float width = mix(0.07, 0.24, vUv.y);
        float dist = (vUv.x - center) / width;
        float filament = exp(-dist * dist * 2.4);

        vec2 nUv = vec2(vUv.x * 2.8 + vPhase, vUv.y * 3.6 - t);
        float wisp = fbm(nUv + vec2(fbm(nUv * 1.4 - t * 0.6) * 0.8, 0.0));
        float verticalFade = smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float edgeMask = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);

        float alpha = filament * smoothstep(0.24, 0.78, wisp) * verticalFade * edgeMask * (0.14 + uEnergy * 0.05);
        // Warm golden spotlight core blending to misty midnight-blue edges.
        vec3 col = mix(vec3(0.42, 0.58, 0.90), vec3(1.0, 0.86, 0.68), filament * 0.75 + 0.15);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(merged, mat);
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** 320 floating dust motes computed purely in the vertex shader from `uTime`. */
function createDustPoints(rand) {
  const count = 320;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand() - 0.5) * 6.2;
    positions[i * 3 + 1] = 0.25 + rand() * 3.15;
    positions[i * 3 + 2] = -4.25 + rand() * 4.05;
    seeds[i * 3] = rand() * Math.PI * 2;
    seeds[i * 3 + 1] = 0.22 + rand() * 0.55;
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
      varying float vWarmth;
      void main() {
        vec3 p = position;
        float ph = aSeed.x;
        float sp = aSeed.y;
        // Deterministic upward thermal float wrapped smoothly inside stage height [0.25, 3.45].
        p.y = 0.25 + mod((p.y - 0.25) + uTime * 0.042 * sp, 3.20);
        p.x += sin(uTime * 0.28 * sp + ph) * 0.16;
        p.z += cos(uTime * 0.22 * sp + ph * 1.4) * 0.14;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp((10.0 + aSeed.z * 14.0) / max(-mvPos.z, 0.7), 1.5, 9.0);

        float edgeFade = smoothstep(0.25, 0.7, p.y) * smoothstep(3.45, 2.85, p.y);
        vTwinkle = (0.55 + 0.45 * sin(uTime * 1.3 * sp + ph * 3.0)) * edgeFade;
        // Dust near the warm spotlight reads golden; dust toward the right window & back rim reads cool blue.
        vWarmth = clamp(1.0 - smoothstep(0.6, 2.8, p.x) * 0.85, 0.15, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnergy;
      varying float vTwinkle;
      varying float vWarmth;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;
        float soft = exp(-r2 * 18.0);
        vec3 col = mix(vec3(0.45, 0.72, 1.0), vec3(1.0, 0.88, 0.68), vWarmth);
        gl_FragColor = vec4(col, soft * vTwinkle * (0.28 + uEnergy * 0.12));
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat };
}

/** Five large emissive studio softboxes behind the camera (z = 2.2..3.4) for rich PMREM cymbal & chrome reflections. */
function buildSoftboxes(glowBatch, mats) {
  // Overhead warm cream hero softbox: long liquid highlight across cymbal tops and hoops.
  glowBatch.add(new THREE.PlaneGeometry(3.6, 1.15), mats.softboxWarm, [0.0, 3.05, 2.55], [0.58, Math.PI, 0]);
  // Low warm cream fill strip: reflects cleanly on vertical kick hoops and chrome snare lugs.
  glowBatch.add(new THREE.PlaneGeometry(3.2, 0.58), mats.softboxWarm, [-0.25, 0.78, 3.25], [0, Math.PI, 0]);
  // Left honey-amber vertical strip softbox: warm walnut/brass sheen on hi-hat & left crash.
  glowBatch.add(new THREE.PlaneGeometry(1.1, 2.45), mats.softboxAmber, [-2.55, 1.85, 2.80], [0, Math.PI - 0.48, 0]);
  // Right cobalt-blue vertical strip softbox: midnight city reflection on ride & right crash.
  glowBatch.add(new THREE.PlaneGeometry(1.25, 2.55), mats.softboxBlue, [2.60, 1.95, 2.75], [0, Math.PI + 0.48, 0]);
  // High midnight-blue sky softbox for upward chrome depth.
  glowBatch.add(new THREE.PlaneGeometry(2.7, 0.85), mats.softboxBlue, [0.45, 3.65, 2.25], [0.85, Math.PI, 0]);
}

export function createEnv() {
  const group = new THREE.Group();
  const rand = prng(19591127);
  const tex = createTextures();

  // Palette: midnight blue, honey walnut, brushed brass, warm cream.
  // MeshPhysicalMaterial used strictly for 2 hero materials (no transmission): velvet curtain & piano lacquer.
  const mats = {
    parquet: new THREE.MeshStandardMaterial({
      map: tex.parquetColor,
      normalMap: tex.parquetNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: tex.parquetRough,
      roughness: 0.92,
      metalness: 0.04,
    }),
    rug: new THREE.MeshStandardMaterial({
      map: tex.rugColor,
      normalMap: tex.velvetNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.94,
      metalness: 0.0,
    }),
    velvet: new THREE.MeshPhysicalMaterial({
      color: 0x0b1c45,
      normalMap: tex.velvetNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.92,
      metalness: 0.0,
      sheen: 1.0,
      sheenRoughness: 0.52,
      sheenColor: new THREE.Color(0x305cb0),
    }),
    darkAcoustic: new THREE.MeshStandardMaterial({
      color: 0x0b0f1b,
      roughness: 0.96,
      metalness: 0.0,
    }),
    walnut: new THREE.MeshStandardMaterial({
      map: tex.walnutColor,
      normalMap: tex.walnutNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.48,
      metalness: 0.04,
    }),
    darkWalnut: new THREE.MeshStandardMaterial({
      color: 0x26160d,
      normalMap: tex.walnutNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.44,
      metalness: 0.06,
    }),
    pianoLacquer: new THREE.MeshPhysicalMaterial({
      color: 0x050608,
      roughness: 0.09,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xd8ad62,
      roughnessMap: tex.brassRough,
      roughness: 0.52,
      metalness: 0.88,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0xdce2ea,
      roughnessMap: tex.brassRough,
      roughness: 0.38,
      metalness: 0.93,
    }),
    bassSpruce: new THREE.MeshStandardMaterial({
      map: tex.bassColor,
      normalMap: tex.walnutNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.30,
      metalness: 0.04,
    }),
    matteBlack: new THREE.MeshStandardMaterial({
      color: 0x13151a,
      roughness: 0.78,
      metalness: 0.12,
    }),
    cream: new THREE.MeshStandardMaterial({
      color: 0xe6dac4,
      roughness: 0.58,
      metalness: 0.02,
    }),
    sheetMusic: new THREE.MeshStandardMaterial({
      map: tex.sheetMusicColor,
      roughness: 0.86,
      metalness: 0.0,
    }),
    pendantInner: new THREE.MeshStandardMaterial({
      color: 0xf4e3c6,
      emissive: new THREE.Color(0xffc97a),
      emissiveIntensity: 0.75,
      roughness: 0.65,
      side: THREE.DoubleSide,
    }),
    bulbWarm: new THREE.MeshStandardMaterial({
      color: 0xfff2d8,
      emissive: new THREE.Color(0xffd896),
      emissiveIntensity: 4.6,
      roughness: 0.2,
    }),
    sconceGlass: new THREE.MeshStandardMaterial({
      color: 0xf6e6c8,
      emissive: new THREE.Color(0xffc878),
      emissiveIntensity: 2.4,
      roughness: 0.42,
      side: THREE.DoubleSide,
    }),
    cocktailGlass: new THREE.MeshStandardMaterial({
      color: 0xdce8f8,
      roughness: 0.08,
      metalness: 0.15,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    bourbon: new THREE.MeshStandardMaterial({
      color: 0x8f3a08,
      emissive: new THREE.Color(0x6e2804),
      emissiveIntensity: 0.45,
      roughness: 0.12,
      metalness: 0.05,
    }),
    // Softbox panels behind camera (z = 2.2..3.4, never directly visible, drive PMREM highlights).
    softboxWarm: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0xfff0d4),
      emissiveIntensity: 2.8,
      roughness: 1.0,
    }),
    softboxAmber: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0xffb862),
      emissiveIntensity: 2.2,
      roughness: 1.0,
    }),
    softboxBlue: new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: new THREE.Color(0x3a7cff),
      emissiveIntensity: 2.4,
      roughness: 1.0,
    }),
  };

  const bgBatch = new Batch();
  const solidBatch = new Batch();
  const glowBatch = new Batch();

  const winInfo = buildArchitecture(bgBatch, solidBatch, mats, rand);
  buildGrandPiano(solidBatch, mats);
  buildDoubleBass(solidBatch, mats);
  buildFixtures(solidBatch, glowBatch, mats);
  const { vuFaceMatrix } = buildPropsAndCables(solidBatch, glowBatch, mats);
  buildSoftboxes(glowBatch, mats);

  bgBatch.flush(group, { cast: false, receive: true });
  solidBatch.flush(group, { cast: true, receive: true });
  glowBatch.flush(group, { cast: false, receive: false });

  // Custom shader hero elements: rainy city window, twin reactive VU meters, volumetric cones, smoke & dust.
  const cityWindow = createCityWindowMesh(winInfo);
  group.add(cityWindow.mesh);

  const vuMeter = createVuMeterMesh(vuFaceMatrix);
  group.add(vuMeter.mesh);

  const warmBeamsGeo = mergeGeometries([
    makeBeamGeo([0.0, 2.75, -2.95], [0.0, 0.70, -4.35], 0.16, 1.38), // Soft round curtain spotlight shaft
    makeBeamGeo([0.0, 1.94, -3.32], [0.0, 0.05, -3.32], 0.30, 1.25), // Low pendant downward warm cone
    makeBeamGeo([0.14, 3.25, 0.34], [0.0, 0.45, -0.35], 0.18, 1.15), // Subtle overhead key shaft
  ]);
  const warmBeamMat = createBeamMaterial(0xffd08c, 0.085);
  group.add(new THREE.Mesh(warmBeamsGeo, warmBeamMat));

  const coolBeamsGeo = mergeGeometries([
    makeBeamGeo([-0.35, 3.15, -3.15], [0.0, 0.55, -0.45], 0.18, 1.55), // Strong cobalt rim shaft from behind kit
    makeBeamGeo([3.26, 2.35, -3.22], [1.15, 0.25, -2.65], 0.52, 1.35), // Cool blue city window spill shaft
  ]);
  const coolBeamMat = createBeamMaterial(0x2f74ff, 0.080);
  group.add(new THREE.Mesh(coolBeamsGeo, coolBeamMat));

  const smoke = createSmokeCurls();
  group.add(smoke.mesh);

  const dust = createDustPoints(rand);
  group.add(dust.points);

  // Lights: strictly 6 total, exactly 1 casts shadows (keyLight), 2 RectAreaLights.
  // 1. Warm Key SpotLight (ONLY shadow caster, tight cone centered on kit & hands).
  const keyLight = new THREE.SpotLight(0xffe1b8, 20, 11, 0.48, 0.58, 2);
  keyLight.position.set(0.14, 3.25, 0.34);
  keyLight.target.position.set(0.0, 0.60, -0.30);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.025;
  keyLight.shadow.camera.near = 0.8;
  keyLight.shadow.camera.far = 9.0;
  keyLight.shadow.focus = 1.0;
  group.add(keyLight, keyLight.target);

  // 2. Strong Cobalt Blue RIM SpotLight high behind the kit to separate drums & drummer from background.
  const rimLight = new THREE.SpotLight(0x286aff, 42, 12, 0.66, 0.64, 2);
  rimLight.position.set(-0.35, 3.15, -3.15);
  rimLight.target.position.set(0.0, 0.72, -0.25);
  group.add(rimLight, rimLight.target);

  // 3. Soft warm round spotlight washing the midnight-blue velvet curtain folds.
  const curtainSpot = new THREE.SpotLight(0xffcb88, 30, 9.5, 0.54, 0.74, 2);
  curtainSpot.position.set(0.0, 2.75, -2.95);
  curtainSpot.target.position.set(0.0, 1.55, -4.38);
  group.add(curtainSpot, curtainSpot.target);

  // 4. RectAreaLight #1: long warm specular ribbon sweeping across the glossy grand piano lid & curve.
  const pianoRect = new THREE.RectAreaLight(0xffe4be, 4.6, 1.75, 0.36);
  pianoRect.position.set(-2.02, 2.55, -2.18);
  pianoRect.lookAt(-2.18, 1.02, -3.02);
  group.add(pianoRect);

  // 5. RectAreaLight #2: cool cobalt city-night spill through the tall right window onto bass & floor.
  const windowRect = new THREE.RectAreaLight(0x2f68e0, 3.4, 1.35, 2.55);
  windowRect.position.set(3.26, 2.02, -3.22);
  windowRect.lookAt(0.85, 1.05, -2.65);
  group.add(windowRect);

  // 6. Warm tungsten PointLight tucked just beneath the big low pendant shade.
  const pendantPoint = new THREE.PointLight(0xffb864, 14, 9.5, 2);
  pendantPoint.position.set(0.0, 1.76, -3.32);
  group.add(pendantPoint);

  return {
    group,
    background: new THREE.Color(0x040814),
    fog: new THREE.FogExp2(0x060b1c, 0.056),
    exposure: 1.0,
    update(t, energy = 0, kick = 0) {
      const e = Math.max(0, Math.min(1, energy));
      const k = Math.max(0, Math.min(1, kick));
      const breathe = 0.5 + 0.5 * Math.sin(t * 1.15);

      // Shader time & reactivity (strictly deterministic from t, energy, kick; zero allocations).
      cityWindow.mat.uniforms.uTime.value = t;
      cityWindow.mat.uniforms.uEnergy.value = e;

      warmBeamMat.uniforms.uTime.value = t;
      warmBeamMat.uniforms.uBoost.value = 0.94 + e * 0.24 + k * 0.16 + breathe * 0.04;

      coolBeamMat.uniforms.uTime.value = t;
      coolBeamMat.uniforms.uBoost.value = 0.92 + e * 0.28 + k * 0.24;

      smoke.mat.uniforms.uTime.value = t;
      smoke.mat.uniforms.uEnergy.value = e;

      dust.mat.uniforms.uTime.value = t;
      dust.mat.uniforms.uEnergy.value = e;

      // Twin analog VU needles respond organically to playing energy and kick hits.
      const microL = 0.05 * Math.sin(t * 7.3) + 0.03 * Math.sin(t * 13.7);
      const microR = 0.05 * Math.cos(t * 6.9 + 0.6) + 0.03 * Math.sin(t * 11.9);
      vuMeter.mat.uniforms.uNeedleL.value = 0.10 + e * 0.56 + k * 0.34 + microL * (0.3 + e);
      vuMeter.mat.uniforms.uNeedleR.value = 0.09 + e * 0.52 + k * 0.38 + microR * (0.3 + e);
      vuMeter.mat.uniforms.uGlow.value = 0.96 + e * 0.18 + k * 0.10;

      // Tasteful warm filament & cobalt rim musical dynamics.
      mats.bulbWarm.emissiveIntensity = 4.4 + e * 0.9 + k * 0.7;
      mats.sconceGlass.emissiveIntensity = 2.3 + e * 0.55 + k * 0.35;
      mats.pendantInner.emissiveIntensity = 0.72 + e * 0.22 + k * 0.16;

      rimLight.intensity = 40 + e * 14 + k * 14;
      curtainSpot.intensity = 28 + e * 7 + k * 5 + breathe * 2;
      pendantPoint.intensity = 13 + e * 3 + k * 3;
    },
  };
}
