import { KITS, PIECES } from '../layout.js';
import { sampleList, trimAttack } from '../audio/samples.js';
import { DURATION, SCORE, SECTIONS, renderBand } from './music.js';

export const RATE = 48000;

// Level of the drums against the band in each style: the metal kit is recorded much hotter.
const DRUMS = { rock: 0.80, metal: 0.56, jazz: 0.92 };

/** 16-bit mono PCM out of a WAV file. */
export function readWav(buffer) {
  const view = new DataView(buffer);
  let at = 12;
  while (view.getUint32(at) !== 0x64617461) at += 8 + view.getUint32(at + 4, true); // "data"
  const n = view.getUint32(at + 4, true) / 2;
  return Float32Array.from({ length: n }, (_, i) => view.getInt16(at + 8 + i * 2, true) / 32768);
}

/** Soundtrack of the promo: the score played by the real C engine, plus the band. `load(path)` returns an ArrayBuffer. */
export async function mixPromo(wasm, load, { drums = 1, band = 0.82 } = {}) {
  const engine = (await WebAssembly.instantiate(wasm)).instance.exports;
  engine.td_init(RATE);
  engine.td_set_volume(1);
  for (const [kit, name] of KITS.entries()) {
    for (const { piece, file } of sampleList(name)) {
      const pcm = trimAttack(readWav(await load(file)), RATE);
      const ptr = engine.td_alloc(pcm.length);
      new Float32Array(engine.memory.buffer, ptr, pcm.length).set(pcm);
      engine.td_add_sample(kit, piece, ptr, pcm.length);
    }
  }

  const frames = DURATION * RATE;
  const out = renderBand(RATE);
  for (const ch of [out.left, out.right]) for (let i = 0; i < frames; i++) ch[i] *= band;

  // Sample-accurate: render up to the next event, fire it, go on.
  const events = [
    ...SECTIONS.map((s) => ({ t: s.start, kit: s.style })),
    ...SCORE,
  ].sort((a, b) => a.t - b.t || ('kit' in b) - ('kit' in a));
  let pos = 0;
  const renderTo = (end) => {
    while (pos < end) {
      const n = Math.min(4096, end - pos);
      engine.td_render(n);
      const l = new Float32Array(engine.memory.buffer, engine.td_left(), n);
      const r = new Float32Array(engine.memory.buffer, engine.td_right(), n);
      for (let i = 0; i < n; i++) {
        out.left[pos + i] += l[i] * drums;
        out.right[pos + i] += r[i] * drums;
      }
      pos += n;
    }
  };
  for (const e of events) {
    renderTo(Math.round(e.t * RATE));
    if (e.kit) {
      engine.td_set_kit(KITS.indexOf(e.kit));
      engine.td_set_volume(DRUMS[e.kit]);
    } else engine.td_trigger(PIECES.indexOf(e.piece), e.velocity);
  }
  renderTo(frames);
  master(out.left, out.right);
  return out;
}

/** Drive into a look-ahead limiter with a -1 dB ceiling, then a short fade at the very end. */
function master(left, right, drive = 1.05, ceiling = 0.89) {
  const n = left.length;
  const look = Math.round(RATE * 0.003);
  const release = Math.exp(-1 / (RATE * 0.09));
  const attack = 1 - Math.exp(-3 / look);
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    left[i] *= drive;
    right[i] *= drive;
    need[i] = Math.min(1, ceiling / Math.max(1e-6, Math.abs(left[i]), Math.abs(right[i])));
  }
  // Sliding minimum over the look-ahead window, smoothed so that the gain moves without clicks.
  const queue = [];
  let gain = 1, smooth = 1;
  for (let i = 0, j = 0; i < n; i++) {
    for (; j < Math.min(n, i + look); j++) {
      while (queue.length && need[queue.at(-1)] >= need[j]) queue.pop();
      queue.push(j);
    }
    while (queue[0] < i) queue.shift();
    gain = Math.min(need[queue[0]], 1 - (1 - gain) * release);
    smooth += (gain - smooth) * attack;
    const g = Math.min(smooth, need[i]) * Math.min(1, (n - i) / (RATE * 0.12));
    left[i] *= g;
    right[i] *= g;
  }
}
