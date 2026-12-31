import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Seeded random generator (mulberry32): same seed, same scene. */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draws a texture with a 2D context. `srgb` is true for colour maps, false for roughness, bump and normal maps. */
export function canvasTexture(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const canvas = new OffscreenCanvas(w, h);
  draw(canvas.getContext('2d', { willReadFrequently: true }), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(...repeat);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tangent-space normal map from a greyscale height drawing. */
export function normalTexture(w, h, drawHeight, strength = 2, opts = {}) {
  return canvasTexture(w, h, (ctx) => {
    drawHeight(ctx, w, h);
    const src = ctx.getImageData(0, 0, w, h).data;
    const out = ctx.createImageData(w, h);
    const scale = strength / 255;
    for (let y = 0, i = 0; y < h; y++) {
      const row = y * w, above = ((y + h - 1) % h) * w, below = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++, i += 4) {
        const left = x === 0 ? w - 1 : x - 1, right = x === w - 1 ? 0 : x + 1;
        const dx = (src[(row + left) * 4] - src[(row + right) * 4]) * scale;
        const dy = (src[(below + x) * 4] - src[(above + x) * 4]) * scale;
        const k = 127.5 / Math.sqrt(dx * dx + dy * dy + 1); // Math.hypot is several times slower
        out.data[i] = 127.5 + dx * k;
        out.data[i + 1] = 127.5 + dy * k;
        out.data[i + 2] = 127.5 + k;
        out.data[i + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, { ...opts, srgb: false });
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** Collects static geometry and emits one merged mesh per material, to keep draw calls low. */
export class Batch {
  constructor() { this.byMaterial = new Map(); }

  /** Adds `geometry` at position/rotation/scale (arrays) or with an explicit Matrix4 as third argument. */
  add(geometry, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const matrix = pos.isMatrix4 ? pos : _m.compose(
      new THREE.Vector3(...pos), _q.setFromEuler(_e.set(...rot)), new THREE.Vector3(...scale));
    // Same attribute set everywhere, otherwise mergeGeometries refuses.
    const g = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    }
    if (!this.byMaterial.has(material)) this.byMaterial.set(material, []);
    this.byMaterial.get(material).push(g);
    return this;
  }

  /** Builds the merged meshes and adds them to `parent`. */
  flush(parent, { cast = true, receive = true } = {}) {
    for (const [material, list] of this.byMaterial) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      parent.add(mesh);
    }
    this.byMaterial.clear();
    return parent;
  }
}
