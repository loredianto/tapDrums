import { PIECES } from '../layout.js';

// Round-robin variants available for each piece; the hi-hat of rock and jazz has one more.
const VARIANTS = { ride: 1 };
export const EXTRA = { rock: { hhClosed: 3 }, jazz: { hhClosed: 3 } };

const snake = (piece) => piece.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Every sample of a kit: [{ piece, file }] */
export function sampleList(kit) {
  return PIECES.flatMap((name, piece) => {
    const count = EXTRA[kit]?.[name] ?? VARIANTS[name] ?? 2;
    return Array.from({ length: count }, (_, i) => ({ piece, file: `kits/${kit}/${snake(name)}_${i}.flac` }));
  });
}

/**
 * Removes what comes before the real attack (up to 13 ms on some recordings): it would be felt as input lag.
 * Keeps 1 ms before the point where the sound reaches 10% of its peak, with a short fade-in against clicks.
 */
export function trimAttack(pcm, sampleRate) {
  let peak = 0;
  for (const s of pcm) if (Math.abs(s) > peak) peak = Math.abs(s);
  const onset = pcm.findIndex((s) => Math.abs(s) >= peak * 0.1);
  const pre = Math.round(sampleRate * 0.001);
  if (onset <= pre) return pcm;
  const out = pcm.slice(onset - pre);
  for (let i = 0; i < pre; i++) out[i] *= i / pre;
  return out;
}
