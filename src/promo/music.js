// Ten second promo soundtrack: backing band (no drums) rendered with plain DSP, plus the drum score
// played on screen. No imports, no Web Audio, deterministic, identical in Node and in the browser.

export const DURATION = 10;

export const SECTIONS = [
  { style: 'rock', start: 0.0, end: 3.2 },
  { style: 'metal', start: 3.2, end: 5.6 },
  { style: 'jazz', start: 5.6, end: 8.8 },
  { style: 'rock', start: 8.8, end: 10.0 },
];

const TAU = Math.PI * 2;
const SWING = 0.4 * 2 / 3; // jazz: long triplet eighth at 150 bpm
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** Seeded PRNG (mulberry32). */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Drum score
// ---------------------------------------------------------------------------------------------

function buildScore() {
  const r = prng(1977);
  const ev = [];
  const hit = (t, piece, hand, v) => {
    const vel = Math.min(1, Math.max(0.25, v + (r() - 0.5) * 0.04));
    ev.push({ t: Math.round(t * 1e4) / 1e4, piece, hand, velocity: Math.round(vel * 100) / 100 });
  };
  const list = (rows, t0 = 0) => rows.forEach(([t, piece, hand, v]) => hit(t0 + t, piece, hand, v));

  // ROCK 0.0 - 3.2: double crash, open-hat quarters, backbeat with ghosts, tom fill from 2.4.
  list([[0, 'crashLeft', 'L', 1], [0, 'crashRight', 'R', 1], [0, 'kick', 'R', 1]]);
  for (let e = 1; e < 12; e++) {
    const t = e * 0.2;
    if (e === 8) hit(t, 'crashRight', 'R', 0.95);
    else if (e % 2 === 0) hit(t, 'hhOpen', 'R', e % 4 === 0 ? 0.85 : 0.78);
    else hit(t, 'hhClosed', 'R', 0.5);
  }
  for (const [t, v] of [[0.4, 0.95], [0.9, 0.3], [1.2, 1], [1.5, 0.28], [1.9, 0.3], [2.0, 0.95], [2.3, 0.33]]) {
    hit(t, 'snare', 'L', v);
  }
  for (const [t, v] of [[0.6, 0.8], [0.8, 0.9], [1.4, 0.75], [1.6, 1], [2.2, 0.8], [2.4, 0.9], [2.8, 0.85], [3.0, 0.95]]) {
    hit(t, 'kick', 'R', v);
  }
  list([
    [2.4, 'snare', 'R', 0.85], [2.5, 'snare', 'L', 0.6], [2.6, 'tomHigh', 'R', 0.8], [2.7, 'tomHigh', 'L', 0.72],
    [2.8, 'tomMid', 'R', 0.88], [2.9, 'tomMid', 'L', 0.8], [3.0, 'tomFloor', 'R', 0.95], [3.1, 'tomFloor', 'L', 1],
  ]);

  // METAL 3.2 - 5.6: continuous double kick, china quarters (R), snare on beats (L), tom run from 5.0.
  for (let i = 0; i < 32; i++) hit(3.2 + i * 0.075, 'kick', i % 2 ? 'L' : 'R', i % 4 === 0 ? 0.95 : i % 2 ? 0.74 : 0.82);
  for (let k = 0; k < 6; k++) hit(3.2 + k * 0.3, 'crashRight', 'R', k % 4 === 0 ? 1 : 0.85);
  list([[3.5, 'snare', 'L', 1], [3.8, 'snare', 'L', 0.85], [4.1, 'snare', 'L', 1], [4.4, 'crashLeft', 'L', 0.95], [4.7, 'snare', 'L', 1]]);
  list([
    [5.0, 'snare', 'R', 0.8], [5.075, 'snare', 'L', 0.72], [5.15, 'tomHigh', 'R', 0.85], [5.225, 'tomHigh', 'L', 0.8],
    [5.3, 'tomMid', 'R', 0.9], [5.375, 'tomMid', 'L', 0.86], [5.45, 'tomFloor', 'R', 0.95], [5.525, 'tomFloor', 'L', 1],
  ]);

  // JAZZ 5.6 - 8.8: spang-a-lang ride, foot chick on 2 and 4 when the left hand is free, comping, crescendo fill.
  const j = 5.6, s = SWING;
  list([[0, 'crashRight', 'R', 0.9], [0, 'kick', 'R', 0.85]], j);
  list([
    [0.4, 'ride', 'R', 0.7], [0.4 + s, 'ride', 'R', 0.45], [0.8, 'ride', 'R', 0.66], [1.2, 'ride', 'R', 0.72],
    [1.2 + s, 'ride', 'R', 0.45], [1.6, 'rideBell', 'R', 0.62], [2.0, 'ride', 'R', 0.7], [2.0 + s, 'ride', 'R', 0.47],
    [2.4, 'ride', 'R', 0.6],
  ], j);
  list([
    [s / 2, 'snare', 'L', 0.27], [0.4, 'hhClosed', 'L', 0.45], [0.4 + s, 'snare', 'L', 0.3], [0.8 + s, 'snare', 'L', 0.6],
    [1.2, 'hhClosed', 'L', 0.45], [1.2 + s, 'rim', 'L', 0.55], [1.6 + s, 'snare', 'L', 0.28], [2.0, 'hhClosed', 'L', 0.45],
    [2.0 + s, 'snare', 'L', 0.5],
  ], j);
  // Fill: triplets climbing the kit, crescendo into the stab (the 4th-beat chick is dropped: left hand busy).
  list([
    [2.4 + s / 2, 'snare', 'L', 0.45], [2.4 + s, 'tomHigh', 'R', 0.55], [2.8, 'snare', 'L', 0.62],
    [2.8 + s / 2, 'tomMid', 'R', 0.72], [3.0, 'tomHigh', 'L', 0.78], [2.8 + s, 'tomFloor', 'R', 0.88],
  ], j);
  for (const t of [0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.8]) hit(j + t, 'kick', 'R', 0.3);
  list([[1.2 + s, 'kick', 'R', 0.6], [2.8 + s, 'kick', 'R', 0.8]], j);

  // FINAL 8.8: everything rings.
  list([[8.8, 'crashLeft', 'L', 1], [8.8, 'crashRight', 'R', 1], [8.8, 'kick', 'R', 1]]);

  return ev.map((e, i) => [e, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([e]) => e);
}

export const SCORE = buildScore();

// ---------------------------------------------------------------------------------------------
// DSP building blocks
// ---------------------------------------------------------------------------------------------

/** RBJ biquad, transposed direct form II, in place on x[s0..s1). */
function biquad(x, fs, type, f, q = 0.7071, db = 0, s0 = 0, s1 = x.length) {
  const w = TAU * Math.min(f, fs * 0.49) / fs, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
  const A = Math.pow(10, db / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b1 = 1 - cs; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'hp') { b1 = -(1 + cs); b0 = b2 = (1 + cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let z1 = 0, z2 = 0;
  for (let i = s0; i < s1; i++) {
    const v = x[i], y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2;
    z2 = b2 * v - a2 * y;
    x[i] = y;
  }
}

/** 6th-order Butterworth low-pass (three cascaded sections). */
function lowpass6(x, fs, f, s0 = 0, s1 = x.length) {
  for (const q of [0.5176, 0.7071, 1.9319]) biquad(x, fs, 'lp', f, q, 0, s0, s1);
}

/**
 * Karplus-Strong string with a one-pole loop filter and fractional delay. `hits` re-excites the same
 * string (tremolo picking). Adds into `out`.
 */
function pluck(out, fs, t, freq, dur, o) {
  const rng = o.rng, amp = o.amp ?? 0.3, bright = o.bright ?? 0.5, rel = o.release ?? 0.015;
  const a = 0.08 + 0.9 * bright;
  const N = Math.max(2, fs / freq - (1 - a) / a); // compensate the loop filter's delay to stay in tune
  const Ni = Math.floor(N), fr = N - Ni, size = Ni + 2;
  const buf = new Float32Array(size);
  const g = Math.pow(10, -3 / (freq * (o.decay ?? 2)));

  // Excitation: shaped noise (pick) or a soft triangle (finger), then a pick-position comb.
  const ex = new Float32Array(Ni);
  const P = Math.max(1, Math.round((o.pick ?? 0.15) * Ni));
  let lp = 0, mean = 0;
  if (o.soft) {
    for (let i = 0; i < Ni; i++) {
      const tri = i < P ? i / P : (Ni - i) / (Ni - P);
      lp += 0.15 * (tri + 0.15 * (rng() * 2 - 1) - lp);
      ex[i] = lp;
    }
  } else {
    const ea = 0.2 + 0.8 * bright;
    for (let i = 0; i < Ni; i++) { lp += ea * (rng() * 2 - 1 - lp); ex[i] = lp; }
    for (let i = Ni - 1; i >= P; i--) ex[i] -= ex[i - P];
  }
  for (let i = 0; i < Ni; i++) mean += ex[i] / Ni;
  let pk = 1e-9;
  for (let i = 0; i < Ni; i++) { ex[i] -= mean; pk = Math.max(pk, Math.abs(ex[i])); }
  for (let i = 0; i < Ni; i++) ex[i] /= pk;

  const hits = (o.hits ?? [[0, 1]]).map(([dt, h]) => [Math.round(dt * fs), h]);
  const start = Math.round(t * fs), relStart = Math.round(dur * fs), relLen = Math.max(1, Math.round(rel * fs));
  const len = relStart + relLen;
  let w = 0, f1 = 0, exPos = -1, exAmp = 0, hi = 0;
  for (let n = 0; n < len; n++) {
    if (hi < hits.length && n === hits[hi][0]) { exPos = 0; exAmp = hits[hi][1]; hi++; }
    let r0 = w - Ni; if (r0 < 0) r0 += size;
    let r1 = r0 - 1; if (r1 < 0) r1 += size;
    f1 += a * (buf[r0] * (1 - fr) + buf[r1] * fr - f1);
    let y = g * f1;
    if (exPos >= 0) { y += ex[exPos] * exAmp; if (++exPos >= Ni) exPos = -1; }
    buf[w] = y; if (++w >= size) w = 0;
    const idx = start + n;
    if (idx >= out.length) break;
    if (idx >= 0) out[idx] += y * amp * (n < relStart ? 1 : 1 - (n - relStart) / relLen);
  }
}

/**
 * Guitar amp on di[s0..s1): pre-filter, 4x oversampled asymmetric tanh, cabinet (HP 80, 110 Hz
 * resonance, presence peak, steep 5 kHz low-pass), optional mid scoop and noise gate.
 */
function amp(di, fs, s0, s1, o) {
  s0 = Math.max(0, s0); s1 = Math.min(di.length, s1);
  const n = s1 - s0, x = di.subarray(s0, s1);
  let gate = null;
  if (o.gate) {
    // Gate keyed on the clean DI so that the high gain never amplifies the string tails.
    gate = new Float32Array(n);
    const rel = Math.exp(-1 / (0.003 * fs)), kO = 1 - Math.exp(-1 / (0.0005 * fs)), kC = 1 - Math.exp(-1 / (0.006 * fs));
    let env = 0, gg = 0;
    for (let i = 0; i < n; i++) {
      const v = Math.abs(x[i]);
      env = v > env ? v : env * rel;
      const target = env > o.gate ? 1 : 0;
      gg += (target - gg) * (target > gg ? kO : kC);
      gate[i] = gg;
    }
  }
  biquad(x, fs, 'hp', o.tight, 0.7);
  biquad(x, fs, 'peak', 850, 0.7, o.mid ?? 4);
  biquad(x, fs, 'lp', o.preLp ?? 6000, 0.7);

  const fs4 = fs * 4, up = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) up[i * 4] = x[i] * 4;
  lowpass6(up, fs4, fs * 0.45);
  const d = o.drive, b = o.bias ?? 0.25, tb = Math.tanh(b);
  for (let i = 0; i < up.length; i++) up[i] = Math.tanh(d * up[i] + b) - tb;
  lowpass6(up, fs4, fs * 0.45);
  for (let i = 0; i < n; i++) x[i] = up[i * 4];

  biquad(x, fs, 'hp', 80, 0.7);
  biquad(x, fs, 'hp', 80, 0.7);
  biquad(x, fs, 'peak', 110, 1.3, 4);
  if (o.scoop) biquad(x, fs, 'peak', 600, 0.7, -o.scoop);
  biquad(x, fs, 'peak', o.presF ?? 2750, 1.1, o.pres ?? 5);
  lowpass6(x, fs, 5000);
  biquad(x, fs, 'lp', 5000, 0.6);
  if (gate) for (let i = 0; i < n; i++) x[i] *= gate[i];
}

/** Equal-power pan of a mono buffer into a stereo bus. */
function mixIn(bus, x, gain, pan, s0 = 0, s1 = x.length) {
  const ang = (pan + 1) * Math.PI / 4, gl = Math.cos(ang) * gain, gr = Math.sin(ang) * gain;
  s1 = Math.min(s1, x.length, bus.L.length);
  for (let i = Math.max(0, s0); i < s1; i++) { bus.L[i] += x[i] * gl; bus.R[i] += x[i] * gr; }
}

const span = (fs, t0, t1, len) => [Math.max(0, Math.floor(t0 * fs)), Math.min(len, Math.ceil(t1 * fs))];

/** One power chord: every note doubled by a slightly detuned string, strummed low to high. */
function strum(di, fs, t, notes, dur, o, r, strumGap = 0.004) {
  notes.forEach((m, k) => {
    for (const c of [-5, 4]) {
      const cents = c + (r() - 0.5) * 3;
      pluck(di, fs, t + k * strumGap + (r() - 0.5) * 0.003 + (c > 0 ? 0.0015 : 0), mtof(m) * Math.pow(2, cents / 1200), dur,
        { ...o, rng: r, pick: 0.12 + r() * 0.06 });
    }
  });
}

/** Electric bass: picked KS string, low-passed, lightly driven. */
function electricBass(bus, fs, notes, s0, s1, o) {
  const len = bus.L.length, r = prng(o.seed), di = new Float32Array(len);
  for (const [t, m, dur, mute] of notes) {
    pluck(di, fs, t, mtof(m), dur, { rng: r, amp: 0.8, decay: mute ? 0.25 : 1.6, bright: o.bright, pick: 0.2, release: 0.02 });
  }
  biquad(di, fs, 'hp', 32, 0.7, 0, s0, s1);
  if (o.grit) {
    // Parallel grit path: distorted copy, band-limited to the upper mids.
    const gr = di.slice();
    for (let i = s0; i < s1; i++) gr[i] = Math.tanh(gr[i] * 7);
    biquad(gr, fs, 'hp', 500, 0.7, 0, s0, s1);
    biquad(gr, fs, 'lp', 3200, 0.7, 0, s0, s1);
    biquad(di, fs, 'lp', 300, 0.7, 0, s0, s1);
    for (let i = s0; i < s1; i++) di[i] = Math.tanh(di[i] * 1.5) + gr[i] * o.grit;
  } else {
    biquad(di, fs, 'peak', 900, 1, 3, s0, s1);
    biquad(di, fs, 'lp', 2600, 0.7, 0, s0, s1);
    for (let i = s0; i < s1; i++) di[i] = Math.tanh(di[i] * 2);
  }
  mixIn(bus, di, o.gain, 0, s0, s1);
}

// ---------------------------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------------------------

// Original E minor pentatonic riff: [time, power chord root (MIDI), duration, palm mute].
const ROCK_RIFF = [
  [0, 40, 0.4, 0], [0.4, 40, 0.2, 1], [0.6, 43, 0.2, 0], [0.8, 45, 0.4, 0], [1.2, 43, 0.2, 0], [1.4, 50, 0.2, 0],
  [1.6, 40, 0.4, 0], [2.0, 40, 0.1, 1], [2.1, 40, 0.1, 1], [2.2, 43, 0.2, 0],
  [2.4, 45, 0.2, 0], [2.6, 45, 0.2, 1], [2.8, 47, 0.4, 0],
];

function rock(bus, fs, t0) {
  const len = bus.L.length, [s0, s1] = span(fs, t0, t0 + 3.25, len);
  for (const [side, seed] of [[-1, 11], [1, 23]]) {
    const r = prng(seed), di = new Float32Array(len);
    for (const [t, root, dur, mute] of ROCK_RIFF) {
      const notes = mute ? [root, root + 7] : [root, root + 7, root + 12];
      strum(di, fs, t0 + t, notes, dur - 0.005, mute
        ? { amp: 0.28, decay: 0.12, bright: 0.3, release: 0.01 }
        : { amp: 0.3, decay: 3, bright: 0.62, release: 0.02 }, r);
    }
    amp(di, fs, s0, s1, { tight: 110, drive: 16, bias: 0.3, mid: 3, pres: 4.5 });
    mixIn(bus, di, 0.42, side, s0, s1);
  }
  electricBass(bus, fs, ROCK_RIFF.map(([t, m, d, mute]) => [t0 + t, m - 12, d - 0.01, mute]), s0, s1,
    { seed: 31, bright: 0.45, gain: 0.55 });
}

// Drop C, Phrygian. Accented open chord root per beat; muted chugs on every sixteenth.
const METAL_ROOTS = [36, 36, 37, 36, 36, 39, 37, 36];
const METAL_LEAD = [67, 68, 67, 65, 63, 65, 61, 60];
const METAL_HARM = [63, 65, 63, 61, 60, 61, 58, 56];

function metal(bus, fs, t0) {
  const len = bus.L.length, [s0, s1] = span(fs, t0, t0 + 2.42, len), st = 0.075;
  // Quad-tracked rhythm guitars.
  [-1, -0.7, 0.7, 1].forEach((pan, q) => {
    const r = prng(101 + q), di = new Float32Array(len);
    for (let i = 0; i < 32; i++) {
      const root = METAL_ROOTS[i >> 2], t = t0 + i * st + (i ? (r() - 0.5) * 0.003 : 0);
      if (i % 4 === 0) strum(di, fs, t, [root, root + 7, root + 12], st - 0.006, { amp: 0.3, decay: 0.8, bright: 0.55, release: 0.006 }, r, 0.002);
      else strum(di, fs, t, [root, root + 7], st - 0.012, { amp: 0.26 * (0.85 + 0.15 * r()), decay: 0.09, bright: 0.25, release: 0.006 }, r, 0.0015);
    }
    amp(di, fs, s0, s1, { tight: 150, drive: 34, bias: 0.2, mid: 2, scoop: 6, pres: 4, gate: 0.03, preLp: 3200 });
    mixIn(bus, di, 0.28, pan, s0, s1);
  });
  // Tremolo-picked harmony (32nd notes), each voice double-tracked.
  [[METAL_LEAD, -0.35, 201], [METAL_LEAD, 0.35, 202], [METAL_HARM, -0.6, 203], [METAL_HARM, 0.6, 204]].forEach(([line, pan, seed]) => {
    const r = prng(seed), di = new Float32Array(len);
    const hits = Array.from({ length: 8 }, (_, h) => [h * st / 2 + (h ? (r() - 0.5) * 0.002 : 0), h % 2 ? 0.75 : 1]);
    line.forEach((m, k) => {
      pluck(di, fs, t0 + k * 0.3, mtof(m) * Math.pow(2, (r() - 0.5) * 4 / 1200), 0.295, { rng: r, amp: 0.3, decay: 1.2, bright: 0.6, pick: 0.13, hits, release: 0.006 });
    });
    amp(di, fs, s0, s1, { tight: 250, drive: 26, bias: 0.2, mid: 3, scoop: 4, pres: 2.5, gate: 0.02, preLp: 3500 });
    mixIn(bus, di, 0.14, pan, s0, s1);
  });
  const bass = [];
  for (let i = 0; i < 32; i++) bass.push([t0 + i * st, METAL_ROOTS[i >> 2] - 12, st - 0.01, i % 4 !== 0]);
  electricBass(bus, fs, bass, s0, s1, { seed: 131, bright: 0.55, gain: 0.5, grit: 0.5 });
}

/** Rhodes-style electric piano: 1:1 FM with decaying index, tine "bark", stereo auto-pan. */
function rhodes(bus, fs, t, midi, dur, vel, pan) {
  const f = mtof(midi), s0 = Math.round(t * fs), n = Math.round((dur + 0.25) * fs), w = TAU * f / fs;
  for (let i = 0; i < n && s0 + i < bus.L.length; i++) {
    const tt = i / fs, ph = w * i;
    const idx = (0.5 + 1.6 * vel) * Math.exp(-tt * 5) + 0.3;
    const env = (1 - Math.exp(-tt * 500)) * Math.exp(-tt * 1.1) * (tt > dur ? Math.exp(-(tt - dur) * 22) : 1);
    const v = (Math.sin(ph + idx * Math.sin(ph)) + 0.25 * vel * Math.sin(ph * 7) * Math.exp(-tt * 30)) * env * vel * 0.22;
    const p = (pan + 0.3 * Math.sin(TAU * 4.2 * (t + tt)) + 1) * Math.PI / 4;
    bus.L[s0 + i] += v * Math.cos(p);
    bus.R[s0 + i] += v * Math.sin(p);
  }
}

/** Vibraphone: bar modes 1 : 4 : 10, soft mallet, motor tremolo, damper at note off. */
function vibe(bus, fs, t, midi, dur, vel, pan) {
  const f = mtof(midi), s0 = Math.round(t * fs), n = Math.round((dur + 0.2) * fs), w = TAU * f / fs;
  const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n && s0 + i < bus.L.length; i++) {
    const tt = i / fs, ph = w * i;
    const body = Math.sin(ph) * Math.exp(-tt / 1.6) + 0.22 * Math.sin(ph * 4) * Math.exp(-tt / 0.3) + 0.06 * Math.sin(ph * 10.1) * Math.exp(-tt / 0.06);
    const env = (1 - Math.exp(-tt * 900)) * (1 - 0.28 * (0.5 + 0.5 * Math.sin(TAU * 5.8 * (t + tt)))) * (tt > dur ? Math.exp(-(tt - dur) * 18) : 1);
    const v = body * env * vel * 0.2;
    bus.L[s0 + i] += v * gl;
    bus.R[s0 + i] += v * gr;
  }
}

// ii-V-i in D minor sliding to F13 (tritone substitute of B7) so the stab on E resolves it.
const CHORDS = {
  Em7b5: [55, 58, 62, 67], A13b9: [55, 61, 66, 70], Dm9: [53, 60, 64, 69], F13: [51, 57, 62, 67],
};
const COMPS = [ // [time from section start, chord, duration, velocity]
  [0, 'Em7b5', 0.25, 0.6], [0.4 + SWING, 'A13b9', 0.45, 0.6], [1.2 + SWING, 'Dm9', 0.5, 0.68],
  [2.0, 'Dm9', 0.14, 0.45], [2.0 + SWING, 'F13', 0.93, 0.7],
];
const WALK = [40, 43, 33, 37, 38, 33, 41, 29]; // E G A C# | D A F F(approach to E)
const VIBES = [ // [time, midi, duration]
  [0.4, 74, 0.25], [0.4 + SWING, 77, 0.12], [0.8, 76, 0.25], [0.8 + SWING, 73, 0.12], [1.2, 70, 0.25],
  [1.2 + SWING, 69, 0.5], [2.0, 72, 0.2], [2.0 + SWING, 74, 0.12], [2.4, 79, 0.75],
];

function jazz(bus, fs, t0) {
  const len = bus.L.length, [s0, s1] = span(fs, t0, t0 + 3.4, len), r = prng(301);
  // Upright bass: finger-plucked KS, body resonances, finger noise.
  const di = new Float32Array(len), fn = new Float32Array(len);
  WALK.forEach((m, k) => {
    const t = t0 + k * 0.4;
    pluck(di, fs, t, mtof(m), 0.37, { rng: r, soft: true, amp: 0.9, decay: 1.3, bright: 0.2, pick: 0.22, release: 0.05 });
    const a = Math.round(t * fs);
    for (let i = 0; i < 0.03 * fs && a + i < len; i++) fn[a + i] += (r() * 2 - 1) * Math.exp(-i / (0.006 * fs));
  });
  biquad(di, fs, 'hp', 35, 0.7, 0, s0, s1);
  biquad(di, fs, 'peak', 98, 1.8, 5, s0, s1);
  biquad(di, fs, 'peak', 220, 2.2, 3, s0, s1);
  biquad(di, fs, 'lp', 2200, 0.7, 0, s0, s1);
  biquad(fn, fs, 'bp', 1900, 0.9, 0, s0, s1);
  mixIn(bus, di, 0.75, 0.05, s0, s1);
  mixIn(bus, fn, 0.05, 0.05, s0, s1);

  for (const [t, name, dur, vel] of COMPS) {
    CHORDS[name].forEach((m, k) => rhodes(bus, fs, t0 + t + k * 0.006, m, dur, vel * (0.9 + 0.2 * r()), -0.3));
  }
  for (const [t, m, dur] of VIBES) vibe(bus, fs, t0 + t, m, dur, 0.55 + 0.15 * r(), 0.4);
}

function finale(bus, fs, t0) {
  const len = bus.L.length, [s0, s1] = span(fs, t0 - 0.01, DURATION, len), ring = 9.9 - t0;
  const fade = (i) => {
    const t = i / fs;
    if (t < 9.1) return 1;
    if (t >= 9.9) return 0;
    const p = (t - 9.1) / 0.8;
    return (1 - p) * (1 - p);
  };
  // E5 over B with octaves, two hard-panned guitars plus a centred octave-up layer.
  [[-1, 401, [35, 40, 47, 52, 59, 64]], [1, 402, [35, 40, 47, 52, 59, 64]], [0, 403, [52, 59, 64, 71]]].forEach(([pan, seed, notes]) => {
    const r = prng(seed), di = new Float32Array(len);
    strum(di, fs, t0, notes, ring, { amp: 0.26, decay: 4.5, bright: 0.62, release: 0.05 }, r, 0.007);
    amp(di, fs, s0, s1, { tight: 100, drive: 14, bias: 0.3, mid: 3, pres: 4.5 });
    for (let i = s0; i < s1; i++) di[i] *= fade(i);
    mixIn(bus, di, pan ? 0.45 : 0.22, pan, s0, s1);
  });
  // Bass E1 and a sub drop.
  const b = { L: new Float32Array(len), R: new Float32Array(len) };
  electricBass(b, fs, [[t0, 28, ring, 0]], s0, s1, { seed: 431, bright: 0.45, gain: 0.6 });
  let ph = 0;
  for (let i = s0; i < s1; i++) {
    const tt = i / fs - t0;
    if (tt < 0) continue;
    ph += TAU * 58 * Math.pow(2, -tt * 0.85) / fs;
    const v = Math.sin(ph) * Math.exp(-tt * 1.4) * (1 - Math.exp(-tt * 300)) * 0.45;
    b.L[i] += v; b.R[i] += v;
  }
  for (let i = s0; i < s1; i++) { const f = fade(i); bus.L[i] += b.L[i] * f; bus.R[i] += b.R[i] * f; }
}

/** 0.15 s whoosh: band-pass noise sweeping up with a swelling envelope, ending on the downbeat. */
function whoosh(bus, fs, tEnd, gain, seed) {
  const r = prng(seed), n = Math.round(0.15 * fs), s0 = Math.round(tEnd * fs) - n;
  for (const [ch, k] of [[bus.L, 0], [bus.R, 1]]) {
    let ic1 = 0, ic2 = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n, fc = (300 + 40 * k) * Math.pow(25, p);
      const g = Math.tan(Math.PI * Math.min(fc, fs * 0.45) / fs), kq = 1 / 1.8;
      const a1 = 1 / (1 + g * (g + kq)), a2 = g * a1, a3 = g * a2;
      const v0 = r() * 2 - 1, v3 = v0 - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
      const env = p * p * p * Math.min(1, (n - i) / (0.003 * fs));
      ch[s0 + i] += v1 * env * gain;
    }
  }
}

/** Stereo Schroeder/Freeverb room: 8 damped combs + 4 allpasses per channel. */
function room(inL, inR, fs, size, fb, damp) {
  const len = inL.length, mono = new Float32Array(len), pre = Math.round(0.008 * fs);
  for (let i = pre; i < len; i++) mono[i] = (inL[i - pre] + inR[i - pre]) * 0.015;
  const sc = fs / 44100;
  const out = [];
  for (const spread of [0, 23]) {
    const o = new Float32Array(len);
    for (const c of [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]) {
      const L = Math.round((c + spread) * sc * size), buf = new Float32Array(L);
      let j = 0, st = 0;
      for (let i = 0; i < len; i++) {
        const y = buf[j];
        st = y * (1 - damp) + st * damp;
        buf[j] = mono[i] + st * fb;
        o[i] += y;
        if (++j >= L) j = 0;
      }
    }
    for (const c of [556, 441, 341, 225]) {
      const L = Math.round((c + spread) * sc), buf = new Float32Array(L);
      let j = 0;
      for (let i = 0; i < len; i++) {
        const b = buf[j], x = o[i];
        o[i] = b - x;
        buf[j] = x + b * 0.5;
        if (++j >= L) j = 0;
      }
    }
    out.push(o);
  }
  return out;
}

function rms(bus, s0, s1) {
  let s = 0;
  for (let i = s0; i < s1; i++) s += bus.L[i] * bus.L[i] + bus.R[i] * bus.R[i];
  return Math.sqrt(s / (2 * Math.max(1, s1 - s0))) || 1e-9;
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

export function renderBand(sampleRate = 48000) {
  const fs = sampleRate, len = Math.round(DURATION * fs);
  const newBus = () => ({ L: new Float32Array(len), R: new Float32Array(len) });
  const dry = newBus(), send = newBus();
  const parts = [
    { render: rock, send: 0.16, db: 0 },
    { render: metal, send: 0.12, db: 0 },
    { render: jazz, send: 0.32, db: -1 },
    { render: finale, send: 0.3, db: 0.5 },
  ];
  const TARGET = 0.1;
  parts.forEach((p, k) => {
    const sec = SECTIONS[k], bus = newBus();
    p.render(bus, fs, sec.start);
    const [s0, s1] = span(fs, sec.start, sec.end, len);
    // Level-match the sections so the record feels evenly mastered.
    const g = TARGET * Math.pow(10, p.db / 20) / rms(bus, s0, s1);
    for (let i = 0; i < len; i++) {
      const l = bus.L[i] * g, r = bus.R[i] * g;
      dry.L[i] += l; dry.R[i] += r;
      send.L[i] += l * p.send; send.R[i] += r * p.send;
    }
  });
  [3.2, 5.6, 8.8].forEach((t, k) => whoosh(dry, fs, t, TARGET * 1.6, 501 + k));

  const [wl, wr] = room(send.L, send.R, fs, 0.55, 0.8, 0.35);
  const left = new Float32Array(len), right = new Float32Array(len);
  for (let i = 0; i < len; i++) { left[i] = dry.L[i] + wl[i] * 3; right[i] = dry.R[i] + wr[i] * 3; }
  biquad(left, fs, 'hp', 25, 0.7);
  biquad(right, fs, 'hp', 25, 0.7);

  // Gentle bus saturation, then normalise to a 0.7 peak; the last 0.1 s closes to silence.
  let pk = 1e-9;
  for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(left[i]), Math.abs(right[i]));
  const drive = 1.4, norm = 1 / Math.tanh(drive);
  for (let i = 0; i < len; i++) {
    left[i] = Math.tanh(drive * left[i] / pk) * norm;
    right[i] = Math.tanh(drive * right[i] / pk) * norm;
  }
  const f0 = Math.round(9.9 * fs);
  for (let i = f0; i < len; i++) { const f = 1 - (i - f0) / (len - f0); left[i] *= f * f; right[i] *= f * f; }
  pk = 1e-9;
  for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(left[i]), Math.abs(right[i]));
  for (let i = 0; i < len; i++) { left[i] *= 0.7 / pk; right[i] *= 0.7 / pk; }
  return { left, right };
}
