// Offline renderer of the social video: same scene as the app, not in real time.
// Every frame is the average of many sub-frames (true motion blur, antialiasing and depth of field).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import { createStage } from '../scene/stage.js';
import wasmUrl from '../audio/engine.wasm?url';
import { DURATION, SCORE, SECTIONS } from './music.js';
import { RATE, mixPromo } from './mix.js';
import { titles } from './titles.js';

export const FPS = 60;
const SHUTTER = 0.5; // fraction of the frame the shutter stays open
const APERTURE = 0.0035; // lens radius in metres
const FOCUS = 0.95; // focus distance in metres

const halton = (i, base) => {
  let f = 1, r = 0;
  while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); }
  return r;
};

export async function createPromo(width = 1080, height = 1920) {
  const gl = new OffscreenCanvas(width, height);
  const stage = await createStage(gl, new URL('/models/right.glb', location.href).href);
  stage.resize(width, height, 1);
  stage.labels.group.visible = false;
  stage.warmUp();
  stage.drummer.setScore(SCORE);

  const { renderer, camera, composer, finish } = stage;
  finish.enabled = false;
  composer.renderToScreen = false;
  const sum = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false });
  const add = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, weight: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D map; uniform float weight; varying vec2 vUv; void main(){ gl_FragColor = vec4(min(texture2D(map, vUv).rgb, vec3(24.)) * weight, 1.); }',
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    depthTest: false, depthWrite: false, transparent: true,
  }));
  const develop = new FullScreenQuad(finish.material);

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const right = new THREE.Vector3(), up = new THREE.Vector3(), focus = new THREE.Vector3();
  let section = null, played = 0, previous = -1;

  /** Draws frame number `f`. Going forward is the normal use; a jump back replays the hits. */
  function frame(f, samples = 32) {
    const time = f / FPS;
    if (time < previous) { played = 0; section = null; }
    previous = time;
    renderer.setRenderTarget(sum);
    renderer.setClearColor(0, 0);
    renderer.clear();

    // Sub-frames never cross a cut, otherwise two rooms would blend.
    const now = SECTIONS.findLast((x) => time >= x.start - 1e-6);
    if (now !== section) { section = now; stage.setStyle(now.style, now.start); }

    for (let s = 0; s < samples; s++) {
      const t = Math.max(now.start, time + ((s + 0.5) / samples - 0.5) * (SHUTTER / FPS));
      while (played < SCORE.length && SCORE[played].t <= t) {
        const e = SCORE[played++];
        stage.hit(e.piece, e.velocity, e.t, e.hand);
      }
      stage.update(t);

      // Move over the lens while looking at the focus plane, and jitter inside the pixel.
      const a = halton(s + 1, 2) * Math.PI * 2, r = Math.sqrt(halton(s + 1, 3)) * APERTURE;
      camera.updateMatrixWorld();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      focus.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-FOCUS).add(camera.position);
      camera.position.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
      camera.up.copy(up);
      camera.lookAt(focus);
      camera.setViewOffset(width, height, halton(s + 1, 5) - 0.5, halton(s + 1, 7) - 0.5, width, height);

      composer.render();
      add.material.uniforms.map.value = composer.readBuffer.texture;
      add.material.uniforms.weight.value = 1 / samples;
      renderer.autoClear = false;
      renderer.setRenderTarget(sum);
      add.render(renderer);
      renderer.autoClear = true;
    }
    finish.material.uniforms.tDiffuse.value = sum.texture;
    finish.material.uniforms.time.value = time;
    renderer.setRenderTarget(null);
    develop.render(renderer);

    ctx.drawImage(gl, 0, 0);
    titles(ctx, time, width, height);
    return canvas;
  }

  /** Renders everything and returns the bytes of an MP4 file. */
  async function encode(samples, onProgress = () => {}) {
    const wasm = await (await fetch(wasmUrl)).arrayBuffer();
    const decoder = new OfflineAudioContext(1, 1, RATE);
    const mix = await mixPromo(wasm, async (path) => {
      const file = await (await fetch(`/${path}`)).arrayBuffer();
      return (await decoder.decodeAudioData(file)).getChannelData(0);
    });
    const sound = new AudioBuffer({ length: mix.left.length, numberOfChannels: 2, sampleRate: RATE });
    sound.copyToChannel(mix.left, 0);
    sound.copyToChannel(mix.right, 1);

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const video = new CanvasSource(canvas, { codec: 'avc', bitrate: 22e6, keyFrameInterval: 1 });
    const audio = new AudioBufferSource({ codec: 'aac', bitrate: 256e3 });
    output.addVideoTrack(video, { frameRate: FPS });
    output.addAudioTrack(audio);
    await output.start();
    await audio.add(sound);
    audio.close();
    const total = DURATION * FPS;
    for (let f = 0; f < total; f++) {
      frame(f, samples);
      await video.add(f / FPS, 1 / FPS);
      onProgress((f + 1) / total);
    }
    await output.finalize();
    return output.target.buffer;
  }

  return { frame, encode, stage, canvas };
}
