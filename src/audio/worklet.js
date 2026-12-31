// Audio thread. Each command is a pair (op, value):
// op >= 0 plays that piece with velocity = value, KIT selects a kit, VOLUME sets the master volume.
const KIT = -1;
const VOLUME = -2;

class TapDrums extends AudioWorkletProcessor {
  constructor({ processorOptions: { wasm, ring } }) {
    super();
    this.engine = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
    this.engine.td_init(sampleRate);
    this.ops = ring && new Int32Array(ring);
    this.values = ring && new Float32Array(ring);
    this.read = 0;
    this.port.onmessage = ({ data }) => (data.pcm ? this.addSample(data) : this.run(data.op, data.value));
  }

  addSample({ kit, piece, pcm }) {
    const ptr = this.engine.td_alloc(pcm.length);
    new Float32Array(this.engine.memory.buffer, ptr, pcm.length).set(pcm);
    this.engine.td_add_sample(kit, piece, ptr, pcm.length);
  }

  run(op, value) {
    if (op >= 0) this.engine.td_trigger(op, value);
    else if (op === KIT) this.engine.td_set_kit(value);
    else if (op === VOLUME) this.engine.td_set_volume(value);
  }

  process(_, [[left, right]]) {
    if (this.ops) {
      // Lock-free single producer, single consumer ring: slot 0 is the write index, then 64 pairs.
      const write = Atomics.load(this.ops, 0);
      while (this.read !== write) {
        this.run(this.ops[2 + this.read * 2], this.values[3 + this.read * 2]);
        this.read = (this.read + 1) & 63;
      }
    }
    const { engine } = this;
    const n = left.length;
    engine.td_render(n);
    if (!this.outL?.length || this.outL.length !== n) { // first block, or the memory has grown
      this.outL = new Float32Array(engine.memory.buffer, engine.td_left(), n);
      this.outR = new Float32Array(engine.memory.buffer, engine.td_right(), n);
    }
    left.set(this.outL);
    right.set(this.outR);
    return true;
  }
}

registerProcessor('tapdrums', TapDrums);
