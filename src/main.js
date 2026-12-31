import { DEFAULT_KEYS, KITS, PIECES } from './layout.js';
import { createAudio } from './audio/audio.js';
import { sampleList } from './audio/samples.js';
import { createUI } from './ui.js';

const STORE = 'tapdrums.keys';
const canvas = document.getElementById('stage');
const worker = new Worker(new URL('./scene/worker.js', import.meta.url), { type: 'module' });

let keys = JSON.parse(localStorage.getItem(STORE)) ?? { ...DEFAULT_KEYS };
let style = 'rock';
let audio;
let started = false;
let hitMap;
let inputMs = 0;
let fps = 0;

const CAPS = { Space: 'Space', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Enter: '↵', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
const cap = (code) => CAPS[code] ?? code.replace(/^(Key|Digit|Numpad)/, '');
const keysByPiece = () => {
  const out = {};
  for (const [code, [piece]] of Object.entries(keys)) (out[piece] ??= []).push(cap(code));
  return out;
};

/** The hot path: sound first, then everything you can see. */
function play(piece, hand, velocity, timeStamp) {
  audio.trigger(PIECES.indexOf(piece), velocity);
  inputMs = performance.now() - timeStamp;
  worker.postMessage({ type: 'hit', piece, hand, velocity });
}

function setKit(name) {
  style = name;
  audio?.setKit(name);
  worker.postMessage({ type: 'style', style });
  ui.setKit(name);
}

function setKeys(next) {
  keys = next;
  localStorage.setItem(STORE, JSON.stringify(keys));
  worker.postMessage({ type: 'keys', keys: keysByPiece() });
  ui.setKeys(keys);
}

function start() {
  if (!audio || started) return;
  started = true;
  audio.ctx.resume();
}

const ui = createUI(document.getElementById('ui'), {
  onStart: start,
  onKit: setKit,
  onVolume: (v) => audio?.setVolume(v),
  onLabels: (visible) => worker.postMessage({ type: 'labels', visible }),
  onResetKeys: () => setKeys({ ...DEFAULT_KEYS }),
  onRemap(piece, code) {
    // The new key replaces the old ones and keeps the hand that used to play the piece.
    const next = Object.fromEntries(Object.entries(keys).filter(([c, [p]]) => p !== piece && c !== code));
    const hand = Object.values(DEFAULT_KEYS).find(([p]) => p === piece)[1];
    setKeys({ ...next, [code]: [piece, hand] });
  },
});

addEventListener('keydown', (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const bound = keys[event.code];
  if (started && bound && !ui.remapping) {
    play(bound[0], bound[1], 1, event.timeStamp);
    event.preventDefault();
    return;
  }
  const kit = { Digit1: 'rock', Digit2: 'metal', Digit3: 'jazz' }[event.code];
  if (kit && !ui.remapping) setKit(kit);
}, { capture: true });

canvas.addEventListener('pointerdown', (event) => {
  if (!started || !hitMap) return;
  const x = Math.floor((event.clientX / innerWidth) * 160);
  const y = Math.floor((event.clientY / innerHeight) * 90);
  const piece = PIECES[hitMap[y * 160 + x] - 1];
  if (piece) play(piece, event.clientX < innerWidth / 2 ? 'L' : 'R', 1, event.timeStamp);
});

const size = () => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio });
addEventListener('resize', () => worker.postMessage({ type: 'resize', ...size() }));

// The loading bar counts finished work: half for the samples, half for the scene (script, models, one step per room).
const steps = { samples: 0, scene: 0 };
function step(part) {
  steps[part]++;
  ui.setProgress((steps.samples / sampleList('rock').length + steps.scene / (2 + KITS.length)) / 2);
}

const sceneReady = new Promise((resolve) => {
  worker.onmessage = ({ data }) => {
    if (data.type === 'step') step('scene');
    if (data.type === 'ready') resolve();
    if (data.type === 'hitmap') hitMap = data.map;
    if (data.type === 'fps') fps = data.fps;
  };
});
const offscreen = canvas.transferControlToOffscreen();
const handUrl = new URL(`${import.meta.env.BASE_URL}models/right.glb`, location.href).href;
worker.postMessage({ type: 'init', canvas: offscreen, handUrl, keys: keysByPiece(), style, ...size() }, [offscreen]);

ui.setKit(style);
ui.setKeys(keys);
ui.setReady(false);
audio = await createAudio();
await Promise.all([sceneReady, audio.loadKit('rock', () => step('samples'))]);
ui.setReady(true);
await Promise.all(['metal', 'jazz'].map((name) => audio.loadKit(name)));

setInterval(() => ui.setStats({ inputMs, outputMs: audio.outputMs(), fps }), 250);
