import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { KITS, PIECES } from '../src/layout.js';
import { sampleList, trimAttack } from '../src/audio/samples.js';

const wasm = new WebAssembly.Module(readFileSync(new URL('../src/audio/engine.wasm', import.meta.url)));
const [KICK, SNARE, HH_CLOSED, HH_OPEN] = ['kick', 'snare', 'hhClosed', 'hhOpen'].map((p) => PIECES.indexOf(p));

function engine() {
  const e = new WebAssembly.Instance(wasm).exports;
  e.td_init(48000);
  e.td_set_volume(0.85);
  return {
    ...e,
    add(kit, piece, pcm) {
      const ptr = e.td_alloc(pcm.length);
      new Float32Array(e.memory.buffer, ptr, pcm.length).set(pcm);
      e.td_add_sample(kit, piece, ptr, pcm.length);
    },
    left(n) { return new Float32Array(e.memory.buffer, e.td_left(), n).slice(); },
  };
}
const constant = (v, n) => new Float32Array(n).fill(v);

test('a hit is audible from the very first frame of the next block', () => {
  const e = engine();
  e.add(0, KICK, constant(0.5, 1000));
  assert.equal(e.td_render(128), 0);
  e.td_trigger(KICK, 1);
  e.td_render(128);
  assert.ok(e.left(1)[0] > 0.25);
});

test('variants alternate and kits are independent', () => {
  const e = engine();
  e.add(0, SNARE, constant(0.1, 64));
  e.add(0, SNARE, constant(0.2, 64));
  e.add(1, SNARE, constant(0.4, 64));
  const level = () => { e.td_trigger(SNARE, 1); e.td_render(64); return e.left(1)[0]; };
  const a = level(), b = level(), c = level();
  assert.ok(Math.abs(b / a - 2) < 0.01 && Math.abs(c / a - 1) < 0.01);
  e.td_set_kit(1);
  assert.ok(Math.abs(level() / a - 4) < 0.02);
});

test('closing the hi-hat silences the open one within 10 ms', () => {
  const e = engine();
  e.add(0, HH_OPEN, constant(0.5, 48000));
  e.add(0, HH_CLOSED, constant(0, 10));
  e.td_trigger(HH_OPEN, 1);
  e.td_render(128);
  e.td_trigger(HH_CLOSED, 1);
  e.td_render(481);
  assert.equal(e.td_render(128), 0);
});

test('100 simultaneous loud hits never clip', () => {
  const e = engine();
  e.add(0, KICK, constant(1, 4800));
  for (let i = 0; i < 100; i++) e.td_trigger(KICK, 1);
  const peak = e.td_render(128);
  assert.ok(peak > 0.9 && peak <= 1);
});

test('64 voices render far faster than real time', () => {
  const e = engine();
  e.add(0, KICK, constant(0.01, 480000));
  for (let i = 0; i < 64; i++) e.td_trigger(KICK, 1);
  const t = performance.now();
  for (let i = 0; i < 2000; i++) e.td_render(128);
  const perBlock = (performance.now() - t) / 2000;
  assert.ok(perBlock < 0.27, `${perBlock} ms per block of 2.67 ms`);
});

test('every listed sample exists', () => {
  for (const kit of KITS) {
    for (const { file } of sampleList(kit)) {
      const url = new URL(`../public/${file}`, import.meta.url);
      assert.ok(existsSync(url), file);
      assert.equal(readFileSync(url).toString('latin1', 0, 4), 'fLaC', file);
    }
  }
});

test('a late attack is brought to 1 ms from the start', () => {
  // 13 ms of faint noise, as on some recordings, then a decaying hit
  const pcm = Float32Array.from({ length: 9600 }, (_, i) => (i < 624 ? 0.004 * Math.sin(i) : Math.exp((624 - i) / 2000)));
  const out = trimAttack(pcm, 48000);
  assert.equal(out.length, 9600 - 624 + 48);
  assert.equal(out.findIndex((s) => s >= 0.1), 48);
  assert.equal(out[48], 1);
});
