// Render thread. All WebGL work happens here, so that the main thread is always free to answer the keyboard.
import { createStage } from './stage.js';

const now = () => performance.now() / 1000;
let stage, size;
let quality = 1; // multiplies the pixel ratio
let frames = 0, slow = 0, last = 0, since = 0;

const applySize = () => stage.resize(size.width, size.height, Math.min(size.ratio, 2) * quality);
const sendHitMap = () => {
  const map = stage.hitMap();
  postMessage({ type: 'hitmap', map }, [map.buffer]);
};

function loop() {
  const t = now();
  stage.render(t);

  // Adaptive resolution: a smooth picture matters more than a sharp one.
  frames++;
  if (t - last > 1 / 50) slow++;
  last = t;
  if (t - since >= 1) {
    postMessage({ type: 'fps', fps: Math.round(frames / (t - since)) });
    if (slow > frames * 0.3 && quality > 0.45) { quality *= 0.85; applySize(); }
    frames = slow = 0;
    since = t;
  }
  requestAnimationFrame(loop);
}

const handlers = {
  async init({ canvas, handUrl, ...rest }) {
    const progress = (part) => postMessage({ type: 'progress', part });
    progress(0.05); // this script has arrived
    size = rest;
    stage = await createStage(canvas, handUrl, (part) => progress(0.05 + part * 0.85));
    applySize();
    stage.labels.setKeys(rest.keys);
    stage.warmUp();
    stage.setStyle(rest.style);
    stage.render(now());
    sendHitMap();
    postMessage({ type: 'ready' });
    loop();
  },
  hit({ piece, hand, velocity }) {
    const landing = stage.drummer.strike(piece, hand, velocity, now());
    stage.hit(piece, velocity, landing, hand);
  },
  resize(msg) { size = msg; applySize(); sendHitMap(); },
  style({ style }) { stage.setStyle(style, now()); },
  keys({ keys }) { stage.labels.setKeys(keys); },
  labels({ visible }) { stage.labels.group.visible = visible; },
};

// Messages that arrive while the scene is loading wait for it.
let queue = Promise.resolve();
onmessage = ({ data }) => {
  if (stage && data.type !== 'init') handlers[data.type](data);
  else queue = queue.then(() => handlers[data.type](data));
};
