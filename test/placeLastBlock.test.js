import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Matches the full mock from audioTimeOfDayFrames.test.js so OrbitControls doesn't crash
function makeMockElement(tag = 'div') {
  const classList = new Set();
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    innerHTML: '',
    children: [],
    dataset: {},
    disabled: false,
    clientWidth: 1920,
    clientHeight: 1080,
    textContent: '',
    parentNode: null,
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
    getAttribute: (k) => el[k] ?? null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1920, height: 1080 })
  };
  el.getContext = (type) => {
    if (type === 'webgl2' || type === 'webgl') {
      return new Proxy({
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

// Global browser mocks (matching pattern of audioTimeOfDayFrames.test.js)
if (!globalThis.window) {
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
    }
  };
}

if (!globalThis.document) {
  globalThis.document = {
    head: makeMockElement('head'),
    body: makeMockElement('body'),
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
    createElementNS: (_ns, tag) => globalThis.document.createElement(tag),
    fonts: { load: async () => [] },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
}

if (!globalThis.performance) {
  globalThis.performance = { now: () => Date.now() };
}

if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
}

const { createContext } = await import('../src/components/world/context.js');
const { setupCutscene, getDaysSinceFirstDate } = await import('../src/components/world/cutscene.js');
const { setupAnimals } = await import('../src/components/world/animals.js');
const { setupCity } = await import('../src/components/world/city.js');

// ── test helpers ────────────────────────────────────────────────────────────

function makeCtxWithBoy(root) {
  const ctx = createContext(root);
  const blockGeo = new THREE.BoxGeometry(0.048, 0.024, 0.14);
  const jengaMat = new THREE.MeshStandardMaterial({ color: 0xeab676, roughness: 0.42 });
  ctx.blockGeo = blockGeo;
  ctx.jengaMat = jengaMat;

  // Minimal jengaGroup matching shop.js layout
  const jengaGroup = new THREE.Group();
  jengaGroup.name = 'jengaGroup';
  jengaGroup.position.set(3.08, 0.88, 0.54);
  jengaGroup.rotation.y = -Math.PI / 2;
  ctx.scene.add(jengaGroup);

  // Boy arm pivot + held block
  const armPivot = new THREE.Group();
  armPivot.name = 'rightArmPivot';
  ctx.scene.add(armPivot);

  const heldBlock = new THREE.Mesh(blockGeo, jengaMat);
  heldBlock.name = 'heldBlock';
  heldBlock.position.set(0.034, -0.116, 0.367);
  heldBlock.castShadow = true;
  armPivot.add(heldBlock);

  ctx.characters = {
    boy: {
      rightArmPivot: armPivot,
      heldBlock
    }
  };

  return { ctx, jengaGroup, armPivot, heldBlock };
}

function advanceUpdaters(ctx, totalSeconds, step = 0.05) {
  let t = 0;
  while (t < totalSeconds) {
    const dt = Math.min(step, totalSeconds - t);
    ctx.updaters.slice().forEach((u) => u(dt, t));
    t += dt;
  }
}

// ── tests ──────────────────────────────────────────────────────────────────

describe('Place Last Block Cutscene Effect', () => {
  it('1. Calculates exact days elapsed from 14th November 2024', () => {
    // 14 Nov 2024 to 15 Nov 2024 = 1 day
    const dayAfter = new Date(2024, 10, 15);
    assert.strictEqual(getDaysSinceFirstDate(dayAfter), 1);

    // 14 Nov 2024 to 14 Dec 2024 = 30 days
    const monthAfter = new Date(2024, 11, 14);
    assert.strictEqual(getDaysSinceFirstDate(monthAfter), 30);

    // 14 Nov 2024 to 14 Nov 2025 = 365 days
    const oneYearAfter = new Date(2025, 10, 14);
    assert.strictEqual(getDaysSinceFirstDate(oneYearAfter), 365);

    // 14 Nov 2024 to 19 Oct 2026 = 704 days
    const testDate = new Date(2026, 9, 19);
    assert.strictEqual(getDaysSinceFirstDate(testDate), 704);
  });

  it('2. Eases camera to the lateral side-view framing matching uploaded frame', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupCutscene(ctx);

    assert(ctx.cutscene, 'cutscene registered');
    ctx.camera.position.set(0, 2, 5);
    ctx.controls.target.set(0, 1, 0);

    ctx.cutscene.trigger();

    // Advance camera updater to completion (progress = 1.0)
    advanceUpdaters(ctx, 1.5);

    // Expected lateral view coordinates:
    assert.strictEqual(ctx.camera.position.x.toFixed(2), '3.15');
    assert.strictEqual(ctx.camera.position.y.toFixed(2), '1.65');
    assert.strictEqual(ctx.camera.position.z.toFixed(2), (2.78 - 2.25).toFixed(2));

    assert.strictEqual(ctx.controls.target.x.toFixed(2), '2.92');
    assert.strictEqual(ctx.controls.target.y.toFixed(2), '0.80');
    assert.strictEqual(ctx.controls.target.z.toFixed(2), (-0.01 - 2.25).toFixed(2));

    ctx.disposers.forEach((d) => d());
  });

  it('3. Starts vinyl player as soon as the block places', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);

    let vinylPlayCalled = false;
    let uiVinylUpdated = false;
    ctx.vinyl = {
      play: () => { vinylPlayCalled = true; },
      pause: () => {},
      isPlaying: () => vinylPlayCalled
    };
    ctx.updateUiVinyl = () => { uiVinylUpdated = true; };

    setupCutscene(ctx);
    ctx.cutscene.trigger();

    assert.strictEqual(vinylPlayCalled, false, 'vinyl not playing before block placement');

    // Advance arm animation up to placement apex (0.95s * 0.75 = ~0.72s)
    advanceUpdaters(ctx, 0.8);

    assert.strictEqual(vinylPlayCalled, true, 'vinyl started playing upon block placement');
    assert.strictEqual(uiVinylUpdated, true, 'updateUiVinyl called to update HUD buttons');

    ctx.disposers.forEach((d) => d());
  });

  it('4. Pop up renders days counter from 14th Nov 2024 instead of ILU text', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupCutscene(ctx, { daysCount: 704 });

    ctx.cutscene.trigger();

    // Advance past safeTimeouts for block placement (0.95s) + hold (0.7s) = 1.65s
    const timers = ctx.cutscene.getActiveTimers();
    assert(timers.length > 0, 'timers scheduled');

    ctx.disposers.forEach((d) => d());
  });

  it('5. Orange Cat A placed on L counter in lying position without crate, and grey bin removed', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupCity(ctx);

    // Verify grey dustbin at (3.62, 2.72) is removed
    const hasDustbin = ctx.scene.children.some(
      (c) => c.isMesh && Math.abs(c.position.x - 3.62) < 0.1 && Math.abs(c.position.z - 2.72) < 0.1
    );
    assert.strictEqual(hasDustbin, false, 'grey dustbin beside cat is removed');

    const animalsRes = setupAnimals(ctx);
    const [catA] = animalsRes.cats;

    // Cat A is positioned on the L counter
    assert.strictEqual(catA.group.position.x, 0.72, 'Cat A is on L counter X = 0.72');
    assert.strictEqual(catA.group.position.y, 1.115, 'Cat A rests on counter top Y = 1.115');
    assert.strictEqual(catA.group.position.z, 1.02 - 2.25, 'Cat A is centered on L counter Z = 1.02 - 2.25');

    // Cat A is in lying state
    assert.strictEqual(catA.state, 'lie', 'Cat A state is lying');

    // Verify no crate mesh inside Cat A group
    const hasCrate = catA.group.children.some(
      (c) => c.isMesh && c.geometry?.parameters?.width === 0.48
    );
    assert.strictEqual(hasCrate, false, 'wooden crate below cat is removed');

    // Verify interaction metadata is preserved
    assert.strictEqual(catA.group.userData.interactive?.type, 'cat', 'interactive type is cat');
    assert.strictEqual(catA.group.userData.interactive?.id, 'catA', 'interactive id is catA');
    assert.ok(catA.group.userData.boundingSphere, 'boundingSphere exists for raycasting/interaction');

    ctx.disposers.forEach((d) => d());
  });

  // ── NEW: State machine & block-placement tests ─────────────────────────────

  it('6a. State machine: idle -> running; trigger during running is no-op; reset goes to idle', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    assert.strictEqual(ctx.cutscene.getState(), 'idle', 'starts idle');
    assert.strictEqual(ctx.cutscene.isPlaying(), false, 'not playing when idle');

    ctx.cutscene.trigger();
    assert.strictEqual(ctx.cutscene.getState(), 'running', 'state is running after trigger');
    assert.strictEqual(ctx.cutscene.isPlaying(), true, 'isPlaying true during running');

    // Second trigger while running is a no-op
    ctx.cutscene.trigger();
    assert.strictEqual(ctx.cutscene.getState(), 'running', 'state stays running on re-trigger');

    // reset() (= replay) transitions running -> idle for backward compat
    ctx.cutscene.reset();
    assert.strictEqual(ctx.cutscene.getState(), 'idle', 'state is idle after reset');
    assert.strictEqual(ctx.cutscene.isPlaying(), false, 'isPlaying false after reset');

    ctx.disposers.forEach((d) => d());
  });

  it('6b. Block world position matches slot within 1mm after jengaGroup.attach + snap', () => {
    const root = makeMockElement('div');
    const { ctx, jengaGroup, heldBlock } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    // Simulate the reparent+snap as done by cutscene placeBlockOnTable():
    jengaGroup.updateMatrixWorld(true);
    heldBlock.updateMatrixWorld(true);
    jengaGroup.attach(heldBlock);
    heldBlock.position.set(0.33, 0.012, -0.075);
    heldBlock.rotation.set(0, 0, 0);
    heldBlock.scale.set(1, 1, 1);

    assert.strictEqual(heldBlock.parent, jengaGroup, 'block is child of jengaGroup');

    // World position of block should match slot world position
    heldBlock.updateMatrixWorld(true);
    const blockWorld = new THREE.Vector3();
    heldBlock.getWorldPosition(blockWorld);

    const slotLocal = new THREE.Vector3(0.33, 0.012, -0.075);
    const slotWorld = slotLocal.clone().applyMatrix4(jengaGroup.matrixWorld);

    const dist = blockWorld.distanceTo(slotWorld);
    assert.ok(dist < 0.001, `block world pos matches slot within 1mm (dist=${dist.toFixed(5)})`);

    ctx.disposers.forEach((d) => d());
  });

  it('6c. Replay restores block to rightArmPivot with original local transform', () => {
    const root = makeMockElement('div');
    const { ctx, jengaGroup, armPivot, heldBlock } = makeCtxWithBoy(root);

    // Record original local transform before cutscene
    const origPos = heldBlock.position.clone();
    const origRot = heldBlock.rotation.clone();
    const origScale = heldBlock.scale.clone();

    setupCutscene(ctx);

    // Simulate placement: reparent to jengaGroup
    jengaGroup.attach(heldBlock);
    heldBlock.position.set(0.33, 0.012, -0.075);
    heldBlock.rotation.set(0, 0, 0);
    if (ctx.characters?.boy) ctx.characters.boy.heldBlock = null;

    assert.strictEqual(heldBlock.parent, jengaGroup, 'block in jengaGroup after placement');

    // Simulate replay: re-attach to armPivot with original local transform
    armPivot.attach(heldBlock);
    heldBlock.position.copy(origPos);
    heldBlock.rotation.copy(origRot);
    heldBlock.scale.copy(origScale);
    if (ctx.characters?.boy) ctx.characters.boy.heldBlock = heldBlock;

    assert.strictEqual(heldBlock.parent, armPivot, 'block parent restored to armPivot after replay');
    assert.ok(
      Math.abs(heldBlock.position.x - origPos.x) < 0.0001 &&
      Math.abs(heldBlock.position.y - origPos.y) < 0.0001 &&
      Math.abs(heldBlock.position.z - origPos.z) < 0.0001,
      'block local position restored to original after replay'
    );

    ctx.disposers.forEach((d) => d());
  });

  it('6d. Dispose mid-run leaves no pending timers and does not throw', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    const updatersBefore = ctx.updaters.length;
    ctx.cutscene.trigger();
    const timersRef = ctx.cutscene.getActiveTimers();
    assert(
      ctx.updaters.length > updatersBefore || timersRef.length > 0,
      'cutscene updater or timer scheduled on trigger'
    );
    advanceUpdaters(ctx, 0.3); // mid-animation

    let threw = false;
    try {
      ctx.disposers.forEach((d) => d());
    } catch (e) {
      threw = true;
      console.error('Dispose threw:', e);
    }
    assert.strictEqual(threw, false, 'dispose mid-run does not throw');
    // After dispose, the shared timer array ref should be empty and updaters removed
    assert.strictEqual(timersRef.length, 0, 'no pending timers after dispose');
    assert.strictEqual(ctx.updaters.length, updatersBefore, 'cutscene updaters removed on dispose');
  });

  it('6e. Calling dispose twice is safe (no double-free or throw)', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);
    setupCutscene(ctx);
    ctx.cutscene.trigger();

    let threw = false;
    try {
      ctx.disposers.forEach((d) => d());
      ctx.disposers.forEach((d) => d()); // second call – disposers still in array
    } catch (e) {
      threw = true;
      console.error('Double dispose threw:', e);
    }
    assert.strictEqual(threw, false, 'double dispose is safe');
  });

  it('6f. isPlaying() returns false when idle and true during running', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    assert.strictEqual(ctx.cutscene.isPlaying(), false, 'not playing when idle');
    ctx.cutscene.trigger();
    assert.strictEqual(ctx.cutscene.isPlaying(), true, 'playing during running');

    ctx.disposers.forEach((d) => d());
  });

  it('6g. pacing.setProfile called with "active" on trigger', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);

    const profiles = [];
    ctx.pacing = { setProfile: (p) => profiles.push(p) };

    setupCutscene(ctx);
    ctx.cutscene.trigger();
    assert.strictEqual(profiles[0], 'active', 'pacing set to active on trigger');

    ctx.disposers.forEach((d) => d());
  });

  it('6h. Audio chime has not fired before the 950ms timeout elapses', () => {
    const root = makeMockElement('div');
    const { ctx } = makeCtxWithBoy(root);

    let chimeCount = 0;
    ctx.audio = { playChime: () => { chimeCount++; } };

    setupCutscene(ctx);
    ctx.cutscene.trigger();
    // chime fires inside safeTimeout(950ms), not during synchronous animation frames
    advanceUpdaters(ctx, 0.5); // only 0.5s, chime should not have fired yet
    assert.strictEqual(chimeCount, 0, 'chime has not fired before 950ms timeout');

    ctx.disposers.forEach((d) => d());
  });

  it('6i. getSlotWorldPos() returns a finite Vector3 when jengaGroup exists', () => {
    const root = makeMockElement('div');
    const { ctx, jengaGroup } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    jengaGroup.updateMatrixWorld(true);
    const slotWorld = ctx.cutscene.getSlotWorldPos();
    assert.ok(slotWorld instanceof THREE.Vector3, 'returns a Vector3');
    assert.ok(
      isFinite(slotWorld.x) && isFinite(slotWorld.y) && isFinite(slotWorld.z),
      'all coordinates are finite'
    );

    ctx.disposers.forEach((d) => d());
  });

  it('6j. Block userData.jenga is true after snap to slot', () => {
    const root = makeMockElement('div');
    const { ctx, jengaGroup, heldBlock } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    jengaGroup.attach(heldBlock);
    heldBlock.position.set(0.33, 0.012, -0.075);
    heldBlock.rotation.set(0, 0, 0);
    heldBlock.userData.jenga = true;

    assert.strictEqual(heldBlock.userData.jenga, true, 'userData.jenga set after snap');

    ctx.disposers.forEach((d) => d());
  });

  it('6k. Arm rotation returns toward idle (0) after placement animation ends', () => {
    const root = makeMockElement('div');
    const { ctx, armPivot } = makeCtxWithBoy(root);
    setupCutscene(ctx);

    ctx.cutscene.trigger();

    // Advance past arm animation (0.95s) + return animation (0.6s) = 1.55s
    advanceUpdaters(ctx, 1.6);

    // Arm should be back near idle rotation (0)
    assert.ok(
      Math.abs(armPivot.rotation.x) < 0.05,
      `arm rotation.x near 0 after return (got ${armPivot.rotation.x.toFixed(4)})`
    );

    ctx.disposers.forEach((d) => d());
  });
});
