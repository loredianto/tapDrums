import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { KITS, LAYOUT, PIECES, VIEW } from '../layout.js';
import { createKit } from './kit.js';
import { createDrummer } from './drummer.js';
import { createLabels } from './labels.js';
import { createEnv as rock } from './env-rock.js';
import { createEnv as metal } from './env-metal.js';
import { createEnv as jazz } from './env-jazz.js';

const ENVS = { rock, metal, jazz };

// The number of lights is part of a shader. Unlit ones fill every room up to the same count, so that the rooms share
// their shaders instead of having one version each.
// A light that does not reach a pixel is skipped there, so the extra ones cost nothing while playing.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin
  .replaceAll('RE_Direct( directLight,', 'if ( directLight.color != vec3( 0. ) ) RE_Direct( directLight,')
  .replace('RE_Direct_RectArea( rectAreaLight,', 'if ( rectAreaLight.color != vec3( 0. ) ) RE_Direct_RectArea( rectAreaLight,');
const LIGHTS = { SpotLight: 3, PointLight: 2, RectAreaLight: 2, HemisphereLight: 1 };
function levelLights(group) {
  for (const [type, count] of Object.entries(LIGHTS)) {
    const missing = count - group.getObjectsByProperty('type', type).length;
    for (let i = 0; i < missing; i++) group.add(new THREE[type](0x000000, 0));
  }
}

// Tone mapping, grade, vignette and grain in one pass.
const FINISH = {
  uniforms: { tDiffuse: { value: null }, exposure: { value: 1 }, purity: { value: 0 }, time: { value: 0 }, aspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float exposure, purity, time, aspect; varying vec2 vUv;
    vec3 aces(vec3 c) {
      c = mat3(.59719,.07600,.02840, .35458,.90834,.13383, .04823,.01566,.83777) * c;
      c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081);
      return clamp(mat3(1.60475,-.10208,-.00327, -.53108,1.10813,-.07276, -.07367,-.00605,1.07602) * c, 0., 1.);
    }
    float hash(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    void main() {
      vec2 q = vUv - .5;
      float r2 = dot(q, q);
      vec2 ca = q * r2 * .006; // lens fringing towards the corners only
      vec3 c = vec3(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b);
      c *= exposure / .6;
      // ACES turns bright reds orange; purity brings back the original hue.
      float peak = max(c.r, max(c.g, max(c.b, 1e-4)));
      c = mix(aces(c), c / peak * aces(vec3(peak)), purity);
      c *= 1. - .85 * smoothstep(.12, .75, r2 * 1.25);
      c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
      c += (hash(vec3(gl_FragCoord.xy, floor(time * 60.))) - .5) * .02;
      gl_FragColor = vec4(c, 1.);
    }`,
};

/**
 * The whole 3D world. `render(t)` depends only on t and on the hits received,
 * so the same code serves the live app (in a worker) and the offline promo video.
 * `onProgress` receives the part already loaded, from 0 to 1.
 */
export async function createStage(canvas, handUrl, onProgress = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false, stencil: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; // done in the last pass
  RectAreaLightUniformsLib.init();

  const camera = new THREE.PerspectiveCamera(68, 1, 0.03, 40);
  const hands = createDrummer(handUrl); // downloads while the drums are being built
  const kit = createKit();
  const drummer = await hands;
  const labels = createLabels();
  const actors = new THREE.Group();
  actors.add(kit.group, drummer.group);
  const overlay = new THREE.Scene();
  overlay.add(labels.group);

  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(null, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.5, 1.25);
  // Only what exceeds the threshold glows, measured on the strongest channel: the stock filter lets whole
  // bright surfaces through (a grey veil over the picture) and ignores saturated red and blue lights.
  bloom.materialHighPassFilter.fragmentShader = /* glsl */`
    uniform sampler2D tDiffuse; uniform float luminosityThreshold; varying vec2 vUv;
    void main() {
      vec3 c = clamp(texture2D(tDiffuse, vUv).rgb, 0., 2.6);
      float peak = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(c * max(peak - luminosityThreshold, 0.) / max(peak, 1e-4), 1.);
    }`;
  const finish = new ShaderPass(FINISH);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(finish);

  const worlds = {};
  let style;
  let cut = -10; // time of the last change of environment
  let kick = -10;
  const recent = []; // [time, velocity] of the last hits, drives the energy of the room

  const stage = {
    renderer, camera, composer, kit, drummer, labels, finish, bloom,

    setStyle(name, t = -10) {
      style = name;
      cut = t;
      const { scene } = worlds[name];
      scene.add(actors);
      renderPass.scene = scene;
      finish.uniforms.purity.value = worlds[name].env.purity ?? 0;
      kit.setStyle(name);
      drummer.setStyle(name);
      labels.setStyle(name);
    },

    resize(width, height, ratio) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      const aspect = width / height;
      // Never narrower than the kit: portrait screens get a taller field of view and a step back.
      const portrait = THREE.MathUtils.clamp((1.35 - aspect) / 0.8, 0, 1);
      camera.aspect = aspect;
      camera.userData.portrait = portrait;
      drummer.setSpread(portrait * 0.16);
      camera.fov = Math.max(70, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(35)) / aspect)) * (1 - portrait * 0.13));
      camera.updateProjectionMatrix();
      finish.uniforms.aspect.value = aspect;
    },

    /** Registers a hit for everything that reacts to it except the hands. */
    hit(piece, velocity, t, hand) {
      kit.hit(piece, velocity, t, hand);
      if (piece === 'hhOpen') kit.setHatOpen(true, t);
      if (piece === 'hhClosed') kit.setHatOpen(false, t);
      if (piece === 'kick') kick = t;
      recent.push(t, velocity);
      if (recent.length > 48) recent.splice(0, 2);
    },

    update(t) {
      let energy = 0;
      for (let i = 0; i < recent.length; i += 2) {
        const age = t - recent[i];
        if (age >= 0) energy += recent[i + 1] * Math.exp(-age / 0.7) * 0.16;
      }
      energy = Math.min(1, energy);
      const pulse = t >= kick ? Math.exp(-(t - kick) / 0.12) : 0;

      const { env } = worlds[style];
      env.update(t, energy, pulse);
      kit.update(t);
      drummer.update(t);

      // The camera is strapped to a chest: breathing, sway, and a thump on every kick.
      const p = camera.userData.portrait ?? 0;
      camera.position.set(
        VIEW.pos[0] + Math.sin(t * 0.9) * 0.006,
        VIEW.pos[1] + p * 0.10 + Math.sin(t * 1.55) * 0.004 - pulse * 0.0035,
        VIEW.pos[2] + p * 0.20 - energy * 0.012,
      );
      camera.rotation.set(
        VIEW.pitch - p * 0.06 + Math.sin(t * 1.55 + 0.6) * 0.004 + pulse * 0.0045,
        Math.sin(t * 0.7) * 0.012 - 0.01,
        Math.sin(t * 1.1) * 0.006,
        'YXZ',
      );
      finish.uniforms.time.value = t;
      // A flash bulb pop hides the cut between two rooms.
      finish.uniforms.exposure.value = env.exposure * (1 + (t >= cut ? 2.2 * Math.exp(-(t - cut) / 0.07) : 0));
    },

    render(t) {
      stage.update(t);
      composer.render();
      // Labels go on top of the finished picture: bloom and grading never touch them.
      renderer.autoClear = false;
      renderer.setRenderTarget(null);
      renderer.render(overlay, camera);
      renderer.autoClear = true;
    },

    /** Low resolution map of what is under each point of the screen, so that clicks need no round trip. */
    hitMap(w = 160, h = 90) {
      const map = new Uint8Array(w * h);
      camera.updateMatrixWorld();
      const ray = new THREE.Raycaster();
      const discs = Object.entries(LAYOUT).map(([name, { pos, r, tilt }]) => {
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt[0], 0, -tilt[1])).setPosition(...pos);
        const normal = new THREE.Vector3(0, 1, 0).transformDirection(m);
        return { name, r, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(...pos)), centre: new THREE.Vector3(...pos) };
      });
      const p = new THREE.Vector3(), ndc = new THREE.Vector2();
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          ndc.set(((x + 0.5) / w) * 2 - 1, 1 - ((y + 0.5) / h) * 2);
          ray.setFromCamera(ndc, camera);
          let best = Infinity;
          for (const { name, r, plane, centre } of discs) {
            if (!ray.ray.intersectPlane(plane, p)) continue;
            const d = p.distanceTo(centre) / r, depth = p.distanceTo(ray.ray.origin);
            if (d > 1.04 || depth > best) continue;
            best = depth;
            const piece = name === 'snare' && d > 0.86 ? 'rim'
              : name === 'ride' && d < 0.3 ? 'rideBell'
                : name === 'hihat' ? (d > 0.72 ? 'hhOpen' : 'hhClosed') : name;
            map[y * w + x] = PIECES.indexOf(piece) + 1;
          }
        }
      }
      return map;
    },

    /** Draws every environment once: no shader compilation or upload can stall the first hit. */
    warmUp() {
      for (const name of KITS) {
        stage.setStyle(name);
        stage.render(0);
      }
    },
  };

  // Shaders are most of the loading time. Each room gets a black reflection first, which makes its shaders the
  // final ones, and the browser compiles them all in parallel while the next rooms are being built.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const black = pmrem.fromScene(new THREE.Scene()).texture;
  onProgress(0.05);
  for (const [i, name] of KITS.entries()) {
    const env = ENVS[name]();
    const scene = new THREE.Scene();
    scene.background = env.background;
    scene.fog = env.fog;
    scene.environment = black;
    scene.add(env.group);
    levelLights(scene);
    worlds[name] = { env, scene };
    stage.setStyle(name);
    renderer.setRenderTarget(target); // the output format is part of a shader
    renderer.compile(scene, camera);
    onProgress(0.05 + 0.2 * (i + 1) / KITS.length);
  }
  const { programs } = renderer.info;
  for (let ready = 0; ready < programs.length;) {
    if (programs[ready].isReady()) onProgress(0.25 + 0.15 * ++ready / programs.length);
    else await new Promise((resolve) => setTimeout(resolve, 4));
  }

  // The driver completes a shader when it first draws with it, once for the reflections (one sample per pixel)
  // and once for the picture (four). One object at a time, so that the wait is many short ones.
  const single = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const everything = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  everything.position.set(0, 1, 20);
  for (const [i, name] of KITS.entries()) {
    stage.setStyle(name);
    const { scene } = worlds[name];
    const objects = [];
    scene.traverse((o) => { if (o.material) objects.push(o); });
    for (const o of objects) o.layers.set(1); // hidden
    for (const [n, o] of objects.entries()) {
      o.layers.set(0);
      for (const output of [single, target]) {
        renderer.setRenderTarget(output);
        renderer.render(scene, everything);
      }
      o.layers.set(1);
      onProgress(0.4 + 0.5 * (i + (n + 1) / objects.length) / KITS.length);
    }
    for (const o of objects) o.layers.set(0);
  }
  renderer.setRenderTarget(null);
  single.dispose();

  // Chrome and cymbals reflect the actual room around them, without its fog.
  actors.removeFromParent();
  for (const [i, { env, scene }] of Object.values(worlds).entries()) {
    const { density } = env.fog;
    env.fog.density = 0;
    env.update(0, 0.3, 0);
    scene.environment = pmrem.fromScene(scene, 0.015, 0.05, 30, { position: new THREE.Vector3(0, 0.95, -0.3) }).texture;
    env.fog.density = density;
    onProgress(0.9 + 0.1 * (i + 1) / KITS.length);
  }
  return stage;
}
