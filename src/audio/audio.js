import { KITS } from '../layout.js';
import { sampleList, trimAttack } from './samples.js';
import workletUrl from './worklet.js?url';
import wasmUrl from './engine.wasm?url';

const KIT = -1;
const VOLUME = -2;

/** Main-thread handle of the C engine that runs on the audio thread. */
export async function createAudio() {
  // 0 asks for the smallest buffer the hardware can sustain ("interactive" is larger).
  const ctx = new AudioContext({ latencyHint: 0 });
  const [wasm] = await Promise.all([
    fetch(wasmUrl).then((r) => r.arrayBuffer()),
    ctx.audioWorklet.addModule(workletUrl),
  ]);

  // Shared memory needs cross-origin isolation headers; without them commands go through the message port.
  const ring = globalThis.crossOriginIsolated ? new SharedArrayBuffer(4 * (2 + 64 * 2)) : null;
  const ops = ring && new Int32Array(ring);
  const values = ring && new Float32Array(ring);
  const node = new AudioWorkletNode(ctx, 'tapdrums', {
    numberOfInputs: 0, outputChannelCount: [2], processorOptions: { wasm, ring },
  });
  node.connect(ctx.destination);

  let write = 0;
  const send = (op, value) => {
    if (!ring) return node.port.postMessage({ op, value });
    ops[2 + write * 2] = op;
    values[3 + write * 2] = value;
    write = (write + 1) & 63;
    Atomics.store(ops, 0, write);
  };

  return {
    ctx,
    shared: !!ring,
    trigger: (piece, velocity) => send(piece, velocity),
    setKit: (name) => send(KIT, KITS.indexOf(name)),
    setVolume: (v) => send(VOLUME, v),
    async loadKit(name, onProgress = () => {}) {
      const kit = KITS.indexOf(name);
      const list = sampleList(name);
      let done = 0;
      await Promise.all(list.map(async ({ piece, file }) => {
        const response = await fetch(import.meta.env.BASE_URL + file);
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        const pcm = trimAttack(buffer.getChannelData(0), ctx.sampleRate).slice();
        node.port.postMessage({ kit, piece, pcm }, [pcm.buffer]);
        onProgress(++done / list.length);
      }));
    },
    /** Milliseconds between the audio thread and the speakers, as reported by the browser. */
    outputMs: () => (ctx.baseLatency + (ctx.outputLatency || 0)) * 1000,
  };
}
