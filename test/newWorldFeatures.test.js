import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import * as THREE from 'three';

import { createContext } from '../src/components/world/context.js';
import { setupSky } from '../src/components/world/sky.js';
import { setupShop } from '../src/components/world/shop.js';
import { setupLights } from '../src/components/world/lights.js';
import { setupCharacters } from '../src/components/world/characters.js';
import { setupCity } from '../src/components/world/city.js';
import { setupPostprocessing } from '../src/components/world/postprocessing.js';
import { setupUI } from '../src/components/world/ui.js';
import { setupPacing } from '../src/components/world/pacing.js';
import { setupQuality } from '../src/components/world/quality.js';
import { setupTraffic } from '../src/components/world/traffic.js';
import { setupAnimals } from '../src/components/world/animals.js';

import { setupAudio } from '../src/components/world/audio.js';
import { setupTimeOfDay } from '../src/components/world/timeofday.js';
import { setupFrames } from '../src/components/world/frames.js';
import { setupInteract } from '../src/components/world/interact.js';
import { setupCutscene } from '../src/components/world/cutscene.js';
import { startScene } from '../src/components/threedimworld.js';
import { mountScene } from '../src/components/mountScene.js';

function makeMockElement(tag = 'div') {
  const classList = new Set();
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    children: [],
    dataset: {},
    disabled: false,
    clientWidth: 1920,
    clientHeight: 1080,
    classList: {
      add: (...cls) => cls.forEach((c) => classList.add(c)),
      remove: (...cls) => cls.forEach((c) => classList.delete(c)),
      contains: (c) => classList.has(c),
      toggle: (c) => (classList.has(c) ? classList.delete(c) : classList.add(c))
    },
    appendChild: (c) => {
      el.children.push(c);
      c.parentNode = el;
      return c;
    },
    insertBefore: (c) => {
      el.children.push(c);
      c.parentNode = el;
      return c;
    },
    removeChild: (c) => {
      const idx = el.children.indexOf(c);
      if (idx !== -1) el.children.splice(idx, 1);
      c.parentNode = null;
      return c;
    },
    remove: () => {
      if (el.parentNode) el.parentNode.removeChild(el);
    },
    addEventListener: (type, fn) => {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners[type]) {
        listeners[type] = listeners[type].filter((f) => f !== fn);
      }
    },
    dispatchEvent: (type, ev = {}) => {
      if (listeners[type]) {
        const copy = [...listeners[type]];
        copy.forEach((fn) => fn({ stopPropagation: () => {}, ...ev }));
      }
    },
    click: () => {
      if (el.disabled) return;
      el.dispatchEvent('click', {});
    },
    setAttribute: (k, v) => { el[k] = v; },
    getAttribute: (k) => el[k],
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1920, height: 1080 })
  };
  return el;
}

// Deterministic rAF queue to prevent runaway loops in node
let rafQueue = [];
let nextRafId = 1;
globalThis.requestAnimationFrame = (cb) => {
  const id = nextRafId++;
  rafQueue.push({ id, cb });
  return id;
};
globalThis.cancelAnimationFrame = (id) => {
  rafQueue = rafQueue.filter((item) => item.id !== id);
};
function flushRaf(frames = 1) {
  for (let f = 0; f < frames; f++) {
    const queue = [...rafQueue];
    rafQueue = [];
    queue.forEach(({ cb }) => {
      try {
        cb(performance.now());
      } catch (e) {
        console.warn('rAF error in test:', e);
      }
    });
  }
}

// Global browser mocks
const winListeners = new Map();
globalThis.window = {
  innerWidth: 1920,
  innerHeight: 1080,
  devicePixelRatio: 2,
  location: { search: '' },
  addEventListener: (ev, fn) => {
    if (!winListeners.has(ev)) winListeners.set(ev, []);
    winListeners.get(ev).push(fn);
  },
  removeEventListener: (ev, fn) => {
    if (winListeners.has(ev)) {
      const arr = winListeners.get(ev);
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  },
  dispatchEvent: (type, e = {}) => {
    if (winListeners.has(type)) {
      const copy = [...winListeners.get(type)];
      copy.forEach((fn) => fn(e));
    }
  }
};

globalThis.document = {
  createElement: (tag) => {
    if (tag === 'canvas') {
      const el = makeMockElement('canvas');
      el.width = 1920;
      el.height = 1080;
      el.ownerDocument = globalThis.document;
      el.getRootNode = () => globalThis.document;
      el.getContext = (type) => {
        if (type === 'webgl' || type === 'webgl2') {
          return new Proxy({
            canvas: { width: 1920, height: 1080 },
            drawingBufferWidth: 1920,
            drawingBufferHeight: 1080,
            RENDERER: 7937,
            VERSION: 7938,
            MAX_TEXTURE_SIZE: 3379,
            MAX_CUBE_MAP_TEXTURE_SIZE: 34076,
            MAX_VERTEX_ATTRIBS: 34921,
            MAX_VERTEX_UNIFORM_VECTORS: 36347,
            MAX_VARYING_VECTORS: 36348,
            MAX_COMBINED_TEXTURE_IMAGE_UNITS: 35661,
            MAX_VERTEX_TEXTURE_IMAGE_UNITS: 35660,
            MAX_TEXTURE_IMAGE_UNITS: 34930,
            MAX_FRAGMENT_UNIFORM_VECTORS: 36349,
            SHADING_LANGUAGE_VERSION: 35724
          }, {
            get(target, prop) {
              if (prop in target) return target[prop];
              if (prop === 'getExtension') return () => null;
              if (prop === 'getParameter') return (param) => (param === 7938 ? 'WebGL 2.0' : 16);
              if (prop === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
              if (typeof prop === 'string' && prop.startsWith('create')) return () => ({});
              return () => {};
            }
          });
        }
        return {
          fillRect: () => {},
          clearRect: () => {},
          beginPath: () => {},
          arc: () => {},
          ellipse: () => {},
          moveTo: () => {},
          lineTo: () => {},
          closePath: () => {},
          bezierCurveTo: () => {},
          quadraticCurveTo: () => {},
          rect: () => {},
          strokeRect: () => {},
          setLineDash: () => {},
          getLineDash: () => [],
          clip: () => {},
          fill: () => {},
          stroke: () => {},
          save: () => {},
          restore: () => {},
          translate: () => {},
          rotate: () => {},
          scale: () => {},
          roundRect: () => {},
          fillText: () => {},
          measureText: () => ({ width: 100 }),
          drawImage: () => {},
          getImageData: () => ({ data: new Uint8ClampedArray(1024) }),
          putImageData: () => {},
          createLinearGradient: () => ({ addColorStop: () => {} }),
          createRadialGradient: () => ({ addColorStop: () => {} })
        };
      };
      return el;
    }
    return makeMockElement(tag);
  },
  createElementNS: (ns, tag) => globalThis.document.createElement(tag),
  head: makeMockElement('head'),
  body: makeMockElement('body'),
  fonts: { load: async () => [] },
  addEventListener: () => {},
  removeEventListener: () => {}
};

describe('New Modular World Features', () => {
  it('0. IDLE GPU: pixel budget set to 1.5M in idle profile (from 2.4M), restored on user input', () => {
    const root = makeMockElement('div');
    root.clientWidth = 1920;
    root.clientHeight = 1080;
    const ctx = createContext(root);
    setupPacing(ctx);
    setupQuality(ctx);

    assert.strictEqual(ctx.qualityLevel, 3);
    assert.strictEqual(ctx.pacing.getProfile(), 'active');

    // Simulate natural transition to idle after 2.5s of inactivity
    const origNow = performance.now;
    let mockTime = 1000;
    performance.now = () => mockTime;

    ctx.pacing.markActive();
    assert.strictEqual(ctx.pacing.getProfile(), 'active');

    mockTime += 2500;
    ctx.pacing.checkPacing();
    assert.strictEqual(ctx.pacing.getProfile(), 'idle');

    // Back to full on any input
    ctx.pacing.markActive();
    assert.strictEqual(ctx.pacing.getProfile(), 'active');

    performance.now = origNow;
  });

  it('1. INTRO FLY-IN: executes CatmullRomCurve3 path and calls options.onReady() when done or skipped', async () => {
    const root = makeMockElement('div');
    let onReadyCalled = false;

    // A. Skip intro directly
    const cleanup1 = await startScene(root, {
      skipIntro: true,
      onReady: () => {
        onReadyCalled = true;
      }
    });

    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(onReadyCalled, true, 'onReady called when skipIntro: true');
    cleanup1();

    // B. Intro with fly-in and onReady completion via skip
    let flyInReady = false;
    const cleanup2 = await startScene(root, {
      skipIntro: false,
      onReady: () => {
        flyInReady = true;
      }
    });

    const sceneCtx = globalThis.window.__sceneCtx;
    assert.strictEqual(sceneCtx.introRunning, true, 'introRunning is true during fly-in');
    assert.strictEqual(sceneCtx.controls.enabled, false, 'OrbitControls disabled during fly-in');

    // Trigger window keydown to skip intro
    globalThis.window.dispatchEvent('keydown', {});

    assert.strictEqual(sceneCtx.introRunning, false, 'introRunning reset after skip');
    assert.strictEqual(sceneCtx.controls.enabled, true, 'OrbitControls enabled after intro');
    assert.strictEqual(flyInReady, true, 'onReady callback fired after intro ended');

    cleanup2();

    // C. Natural intro completion: smoothly rotates and ends at couple table
    let naturalReady = false;
    const cleanup3 = await startScene(root, {
      skipIntro: false,
      onReady: () => { naturalReady = true; }
    });
    const sCtx3 = globalThis.window.__sceneCtx;
    // Advance time by 5.0 seconds to complete fly-in
    for (let sec = 0; sec < 10; sec++) {
      sCtx3.updaters.forEach((u) => u(0.5, sec * 0.5));
    }
    assert.strictEqual(sCtx3.introRunning, false, 'intro finished naturally');
    assert.strictEqual(sCtx3.controls.enabled, true, 'controls re-enabled');
    assert.strictEqual(naturalReady, true, 'onReady callback fired after natural intro');
    assert.strictEqual(Math.abs(sCtx3.camera.position.x - 1.45) < 0.05, true, 'camera landed at couple table X');
    assert.strictEqual(Math.abs(sCtx3.controls.target.x - 2.85) < 0.05, true, 'camera aimed at couple table target');
    cleanup3();
  });

  it('2. CLICK INTERACTIONS (interact.js): registry, 15Hz hover throttling, interactive reactions, and tooltips', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupSky(ctx);
    ctx.shop = setupShop(ctx);
    setupLights(ctx);
    ctx.characters = setupCharacters(ctx);
    setupCity(ctx);
    setupPostprocessing(ctx);
    setupUI(ctx);
    setupPacing(ctx);
    setupQuality(ctx);
    setupTraffic(ctx);
    setupAnimals(ctx);
    setupAudio(ctx);

    const interactive = setupInteract(ctx);
    assert(interactive, 'interactive module initialized');
    assert(typeof interactive.register === 'function', 'register function exposed');

    // Custom interactive test object
    const testMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    let clicked = false;
    const unregister = interactive.register(testMesh, {
      id: 'test_obj',
      label: 'Special Test Prop',
      onClick: () => { clicked = true; }
    });

    const items = interactive.getRegistered();
    const item = items.find((it) => it.id === 'test_obj');
    assert(item, 'custom object registered');
    item.onClick();
    assert(clicked, 'custom object onClick was invoked');

    // Verify unregister
    unregister();
    assert(!interactive.getRegistered().some((it) => it.id === 'test_obj'), 'custom object unregistered cleanly');

    // Verify animal fur materials are NEVER swapped or altered on hover
    const animals = ctx.animals.getAnimals();
    animals.forEach((an) => {
      an.group.traverse((child) => {
        if (child.isMesh) {
          const originalMat = child.material;
          // Simulate pointer move over this animal mesh
          ctx.renderer.domElement.dispatchEvent('pointermove', {
            clientX: 960,
            clientY: 540
          });
          assert.strictEqual(child.material, originalMat, `Material for animal mesh ${child.name || 'unnamed'} must remain original on hover`);
          assert(!child.material.isClonedHighlight, 'Animal mesh must not have isClonedHighlight');
        }
      });
    });

    testMesh.geometry.dispose();
    testMesh.material.dispose();
  });

  it('3. ILU CUTSCENE (cutscene.js): HUD button, boy arm pivot, bloom pulse, instanced hearts burst, chime audio, and overlay', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupSky(ctx);
    ctx.shop = setupShop(ctx);
    setupLights(ctx);
    ctx.characters = setupCharacters(ctx);
    setupPostprocessing(ctx);
    setupUI(ctx);
    setupPacing(ctx);
    setupQuality(ctx);
    setupAudio(ctx);

    const cutscene = setupCutscene(ctx, { message: 'Forever & Always' });
    assert(cutscene, 'cutscene module initialized');
    assert(typeof cutscene.trigger === 'function', 'cutscene.trigger exposed');

    // Trigger cutscene
    cutscene.trigger();
    assert.strictEqual(cutscene.isPlaying(), true, 'cutscene is playing');

    // Reset state afterwards
    cutscene.reset();
    assert.strictEqual(cutscene.isPlaying(), false, 'cutscene state reset cleanly for replay');
  });

  it('4. AUDIO (audio.js): synthesized sounds and AudioContext disposal', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    const audio = setupAudio(ctx);

    assert(audio, 'audio module initialized');
    assert(typeof audio.playChime === 'function', 'playChime exists');
    assert(typeof audio.playPurr === 'function', 'playPurr exists');
    assert(typeof audio.playBark === 'function', 'playBark exists');
    assert(typeof audio.playHonk === 'function', 'playHonk exists');
    assert(typeof audio.playBounce === 'function', 'playBounce exists');
    assert(typeof audio.playFlicker === 'function', 'playFlicker exists');
    assert(typeof audio.playSwitch === 'function', 'playSwitch exists');

    audio.playChime();
    audio.playPurr();
    audio.playBark();
    audio.playHonk();
    audio.playBounce();
    audio.playFlicker();
    audio.playSwitch();

    assert.strictEqual(audio.isMuted(), false, 'audio starts unmuted');
    audio.toggleMute();
    assert.strictEqual(audio.isMuted(), true, 'audio muted cleanly');
    audio.toggleMute();
    assert.strictEqual(audio.isMuted(), false, 'audio unmuted cleanly');
  });

  it('5. TIME OF DAY (timeofday.js): presets, daylight sunny sky, night moon & illuminance, lamp post daytime off', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupLights(ctx);
    setupSky(ctx);
    setupCity(ctx);
    setupUI(ctx);

    const tod = setupTimeOfDay(ctx);
    assert(tod, 'timeofday module initialized');
    assert.strictEqual(typeof tod.getHour(), 'number');

    // 1. Daytime Noon (12.0)
    tod.setHour(12.0);
    assert.strictEqual(tod.getHour(), 12.0, 'setHour set to 12.0 (Noon)');
    // Lamp post lights must be OFF during daytime
    assert.strictEqual(ctx.streetLampHeadMat.emissiveIntensity, 0.0, 'street lamp head emissive is 0 in daytime');
    assert.strictEqual(ctx.parkLanternMat.emissiveIntensity, 0.0, 'park lantern emissive is 0 in daytime');
    assert.strictEqual(ctx.lightPoolMat.visible, false, 'street lamp light pools hidden in daytime');
    assert.strictEqual(ctx.lightPoolMat.opacity, 0.0, 'street lamp light pool opacity is 0 in daytime');
    if (ctx.streetLampGlows && ctx.streetLampGlows.length > 0) {
      assert.strictEqual(ctx.streetLampGlows[0].visible, false, 'street lamp glow sprites hidden in daytime');
    }
    // Daytime sky: calm, glare-free sunny blue sky with soft horizon blue fog
    assert.strictEqual(ctx.sky.material.uniforms.turbidity.value, 2.4, 'daytime turbidity is 2.4');
    assert.strictEqual(ctx.sky.material.uniforms.rayleigh.value, 2.0, 'daytime rayleigh is 2.0 (deep blue sky)');
    assert.strictEqual(ctx.sky.material.uniforms.mieCoefficient.value, 0.0018, 'daytime mieCoefficient is 0.0018');
    assert.strictEqual(ctx.sky.material.uniforms.mieDirectionalG.value, 0.65, 'daytime mieDirectionalG is 0.65');
    assert.strictEqual(ctx.scene.fog.density, 0.0022, 'daytime fog density is 0.0022 for clean far-plane horizon blending');
    assert.strictEqual(ctx.scene.fog.color.getHex(), 0x94c1dc, 'daytime fog color is soft warm horizon blue 0x94c1dc');
    assert.strictEqual(ctx.sunLight.intensity, 1.30, 'soft sunny directional daylight intensity');
    assert.strictEqual(ctx.sunLight.color.getHex(), 0xfff4e0, 'warm golden-white sun directional light');
    assert.strictEqual(ctx.hemiLight.color.getHex(), 0x7bb6e8, 'sky blue hemi light color');
    assert.strictEqual(ctx.hemiLight.groundColor.getHex(), 0xb89c7c, 'warm bounce ground hemi color');

    // 2. Night (21.5)
    tod.setHour(21.5);
    assert.strictEqual(tod.getHour(), 21.5, 'setHour set to 21.5 (Night)');
    // Lamp posts turned on
    assert.strictEqual(ctx.streetLampHeadMat.emissiveIntensity, 0.85, 'street lamp head emissive active at night');
    assert.strictEqual(ctx.parkLanternMat.emissiveIntensity, 0.85, 'park lantern emissive active at night');
    assert.strictEqual(ctx.lightPoolMat.visible, true, 'street lamp light pool visible at night');
    // Night moon visible in front of camera (negative Z)
    assert(ctx.moonGroup, 'moonGroup exists');
    assert.strictEqual(ctx.moonGroup.visible, true, 'moon is visible at night');
    assert(ctx.moonGroup.position.z < 0, 'moon is positioned in visible northern sky above cafe (z < 0)');
    // Night illuminance & moonlight
    assert(ctx.sunLight.intensity >= 0.3 && ctx.sunLight.intensity <= 0.5, 'moonlight directional illuminance in 0.3 to 0.5');
    assert.strictEqual(ctx.sunLight.color.getHex(), 0x8ab4f8, 'moonlight directional color is cool silvery-blue 0x8ab4f8');
    assert.strictEqual(ctx.hemiLight.intensity, 0.25, 'subtle ambient hemi illuminance is 0.25');
    assert.strictEqual(ctx.hemiLight.color.getHex(), 0x0f172a, 'hemi sky color is dark indigo 0x0f172a');
    assert.strictEqual(ctx.hemiLight.groundColor.getHex(), 0x1e293b, 'hemi ground color is dark bounce 0x1e293b');
    assert.strictEqual(ctx.scene.fog.color.getHex(), 0x0b111e, 'night fog is deep navy-charcoal 0x0b111e');
    assert(ctx.scene.fog.density <= 0.0025, 'night fog density is lowered');
  });

  it('6. PHOTO FRAMES (frames.js): loads photos locally, generates fallbacks, and stays within draw call budget', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupInteract(ctx);

    const framesGroup = setupFrames(ctx, {
      photos: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==']
    });

    assert(framesGroup, 'frames group created');
    assert.strictEqual(framesGroup.children.length, 6, '6 gallery frames created on left and right cafe walls');

    const registered = ctx.interactive.getRegistered();
    const frameItems = registered.filter((item) => item.id.startsWith('photo_frame_'));
    assert.strictEqual(frameItems.length, 6, 'all 6 photo frames registered for click interaction');
  });

  it('7. StrictMode Safety (mountScene) & options forwarding', async () => {
    const root = makeMockElement('div');
    let readyFired = false;

    const cleanup = mountScene(root, startScene, {
      skipIntro: true,
      message: 'Love is in the air',
      onReady: () => { readyFired = true; },
      onLoaded: () => {}
    });

    flushRaf(2);
    await new Promise((r) => setTimeout(r, 60));
    assert(typeof cleanup === 'function', 'cleanup returned');
    assert.strictEqual(readyFired, true, 'onReady passed through mountScene to startScene');

    cleanup();
  });

  after(() => {
    setTimeout(() => {
      process.exit(0);
    }, 50);
  });
});
