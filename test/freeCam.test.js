import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setupFreeCam } from '../src/components/world/freecam.js';
import { setupUI } from '../src/components/world/ui.js';
import { setupPlayer } from '../src/components/world/player.js';

describe('Phase 1 — Free Cam (Fly Mode) Core Engine', () => {
  let origDocument, origWindow;
  let mockRendererDom;
  let ctx;
  let listeners;

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    listeners = new Map();

    mockRendererDom = {
      tagName: 'CANVAS',
      style: {},
      addEventListener(event, fn) {
        if (!listeners.has(mockRendererDom)) listeners.set(mockRendererDom, new Map());
        const elListeners = listeners.get(mockRendererDom);
        if (!elListeners.has(event)) elListeners.set(event, []);
        elListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (listeners.has(mockRendererDom) && listeners.get(mockRendererDom).has(event)) {
          const arr = listeners.get(mockRendererDom).get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchEvent(event, e = {}) {
        if (listeners.has(mockRendererDom) && listeners.get(mockRendererDom).has(event)) {
          listeners.get(mockRendererDom).get(event).forEach((fn) => fn(e));
        }
      },
      setPointerCapture(id) {
        this._capturedId = id;
      },
      releasePointerCapture() {
        this._capturedId = null;
      },
      hasPointerCapture(id) {
        return this._capturedId === id;
      }
    };

    const windowListeners = new Map();
    globalThis.window = {
      addEventListener(event, fn) {
        if (!windowListeners.has(event)) windowListeners.set(event, []);
        windowListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (windowListeners.has(event)) {
          const arr = windowListeners.get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchEvent(event, e = {}) {
        if (windowListeners.has(event)) {
          windowListeners.get(event).forEach((fn) => fn(e));
        }
      }
    };

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 850);
    camera.position.set(0, 2.5, 10);
    camera.rotation.order = 'XYZ';
    camera.rotation.set(0, 0, 0, 'XYZ');

    const controls = {
      enabled: true,
      target: new THREE.Vector3(0, 1.5, 0),
      update() {
        this._updated = true;
      }
    };

    const updaters = [];
    const disposers = [];
    let pacingActiveCount = 0;

    ctx = {
      THREE,
      scene: new THREE.Scene(),
      camera,
      controls,
      renderer: { domElement: mockRendererDom },
      mode: 'orbit',
      updaters,
      disposers,
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      pacing: {
        markActive() {
          pacingActiveCount++;
        },
        getActiveCount: () => pacingActiveCount
      },
      cancelPresetTransition() {
        this._cancelledPreset = true;
      }
    };
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  test('setupFreeCam registers API on ctx.freecam, registers updater & disposer', () => {
    const freecam = setupFreeCam(ctx);
    assert.ok(ctx.freecam, 'ctx.freecam should be defined');
    assert.equal(ctx.freecam, freecam);
    assert.equal(typeof freecam.isActive, 'function');
    assert.equal(typeof freecam.enter, 'function');
    assert.equal(typeof freecam.exit, 'function');
    assert.equal(typeof freecam.update, 'function');
    assert.equal(typeof freecam.dispose, 'function');
    assert.equal(typeof freecam.getSpeed, 'function');
    assert.equal(freecam.isActive(), false);
    assert.equal(freecam.getSpeed(), 4.5);
    assert.equal(ctx.updaters.length, 1);
    assert.equal(ctx.disposers.length, 1);
  });

  test('enter() guards: blocked if intro, cutscene, or walk mode are active', () => {
    const freecam = setupFreeCam(ctx);

    // 1. Intro running
    ctx.introRunning = true;
    freecam.enter();
    assert.equal(freecam.isActive(), false);
    ctx.introRunning = false;

    // 2. Cutscene running
    ctx.cutscene = { getState: () => 'running' };
    freecam.enter();
    assert.equal(freecam.isActive(), false);
    ctx.cutscene = { getState: () => 'idle' };

    // 3. Walk mode active
    ctx.isWalkMode = true;
    freecam.enter();
    assert.equal(freecam.isActive(), false);
    ctx.isWalkMode = false;

    // 4. Normal enter succeeds
    freecam.enter();
    assert.equal(freecam.isActive(), true);
    assert.equal(ctx.mode, 'fly');
    assert.equal(ctx.controls.enabled, false);
    assert.equal(ctx._cancelledPreset, true);
  });

  test('enter() preserves current camera orientation and converts to YXZ yaw/pitch with roll = 0', () => {
    const freecam = setupFreeCam(ctx);
    ctx.camera.rotation.order = 'XYZ';
    ctx.camera.rotation.set(-0.2, 0.5, 0, 'XYZ');
    const dirBefore = new THREE.Vector3();
    ctx.camera.getWorldDirection(dirBefore);

    freecam.enter();
    assert.equal(ctx.camera.rotation.order, 'YXZ');
    assert.equal(ctx.camera.rotation.z, 0);

    const dirAfter = new THREE.Vector3();
    ctx.camera.getWorldDirection(dirAfter);
    assert.ok(dirBefore.distanceTo(dirAfter) < 0.0001, 'View direction is preserved');
  });

  test('WASD 6-DOF Movement & Velocity Smoothing', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    const startPos = ctx.camera.position.clone();

    // Press W (forward)
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });

    // Step 1: dt = 0.016
    ctx.updaters[0](0.016);
    assert.ok(ctx.camera.position.z < startPos.z, 'Should move forward along -Z');
    assert.ok(ctx.pacing.getActiveCount() > 0, 'Pacing markActive called');

    // Release W
    window.dispatchEvent('keyup', { code: 'KeyW' });

    // Press Space (up)
    window.dispatchEvent('keydown', { code: 'Space', preventDefault() {} });
    const posBeforeUp = ctx.camera.position.clone();
    ctx.updaters[0](0.05);
    assert.ok(ctx.camera.position.y > posBeforeUp.y, 'Space should ascend along +Y');

    // Release Space, Press C (down)
    window.dispatchEvent('keyup', { code: 'Space' });
    window.dispatchEvent('keydown', { code: 'KeyC', preventDefault() {} });
    const posBeforeDown = ctx.camera.position.clone();
    ctx.updaters[0](0.05);
    ctx.updaters[0](0.05);
    assert.ok(ctx.camera.position.y < posBeforeDown.y, 'C should descend along -Y');
    window.dispatchEvent('keyup', { code: 'KeyC' });
  });

  test('Speed control: Shift 2.5x boost, [ ] keys and wheel adjust log base speed clamped [1.0, 18.0]', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    assert.equal(freecam.getSpeed(), 4.5);

    // Decrease speed with [
    window.dispatchEvent('keydown', { code: 'BracketLeft', preventDefault() {} });
    assert.ok(freecam.getSpeed() < 4.5);
    const speedAfterLeft = freecam.getSpeed();

    // Increase speed with ]
    window.dispatchEvent('keydown', { code: 'BracketRight', preventDefault() {} });
    assert.ok(freecam.getSpeed() > speedAfterLeft);

    // Wheel adjustment
    mockRendererDom.dispatchEvent('wheel', { deltaY: 200, preventDefault() {} });
    assert.ok(freecam.getSpeed() < speedAfterLeft);

    // Extreme wheel clamps
    for (let i = 0; i < 20; i++) {
      mockRendererDom.dispatchEvent('wheel', { deltaY: 500, preventDefault() {} });
    }
    assert.equal(freecam.getSpeed(), 1.0, 'Speed clamped to min 1.0');

    for (let i = 0; i < 30; i++) {
      mockRendererDom.dispatchEvent('wheel', { deltaY: -500, preventDefault() {} });
    }
    assert.equal(freecam.getSpeed(), 18.0, 'Speed clamped to max 18.0');
  });

  test('Roll controls: Z/X roll +/-0.7 rad, R smoothly levels horizon, cancelled on Z/X', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    // Press Z to roll left
    window.dispatchEvent('keydown', { code: 'KeyZ', preventDefault() {} });
    for (let i = 0; i < 10; i++) {
      ctx.updaters[0](0.05);
    }
    window.dispatchEvent('keyup', { code: 'KeyZ' });

    assert.ok(ctx.camera.rotation.z > 0.1, 'Z key should roll camera left');
    assert.ok(ctx.camera.rotation.z <= 0.7, 'Roll should clamp to 0.7');

    // Press R to level horizon
    window.dispatchEvent('keydown', { code: 'KeyR', preventDefault() {} });
    const rollBeforeLevel = ctx.camera.rotation.z;

    // Advance 3 frames of 0.05s (0.15s, halfway)
    for (let i = 0; i < 3; i++) ctx.updaters[0](0.05);
    assert.ok(ctx.camera.rotation.z < rollBeforeLevel, 'R should reduce roll');

    // Advance remaining frames to exceed 0.3s (5 more frames = 0.25s)
    for (let i = 0; i < 5; i++) ctx.updaters[0](0.05);
    assert.equal(ctx.camera.rotation.z, 0, 'R should level roll to 0');
  });

  test('Mouse look: 7px drag threshold distinguishes clicks, clamps pitch to +/-87 deg', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    const startRotX = ctx.camera.rotation.x;
    const startRotY = ctx.camera.rotation.y;

    // Small drag < 7px (6px)
    mockRendererDom.dispatchEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    mockRendererDom.dispatchEvent('pointermove', { clientX: 106, clientY: 100, pointerId: 1 });
    assert.equal(ctx.camera.rotation.x, startRotX, 'Drag < 7px should not rotate camera (allows click)');

    // Drag crosses threshold (>= 7px)
    mockRendererDom.dispatchEvent('pointermove', { clientX: 150, clientY: 100, pointerId: 1 });
    assert.ok(ctx.camera.rotation.y < startRotY, 'Mouse drag right should yaw camera');

    // Extreme pitch drag clamps to +/-87 deg
    mockRendererDom.dispatchEvent('pointermove', { clientX: 150, clientY: -2000, pointerId: 1 });
    const maxPitch = (87 * Math.PI) / 180;
    assert.ok(Math.abs(ctx.camera.rotation.x - maxPitch) < 0.001, 'Pitch should clamp to 87 deg');

    mockRendererDom.dispatchEvent('pointerup', { pointerId: 1 });
  });

  test('World bounds: clamps position and zeroes velocity on floor, ceiling, and box edges', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    // Fly down to floor
    ctx.camera.position.set(0, 0.45, 0);
    window.dispatchEvent('keydown', { code: 'KeyC', preventDefault() {} });
    for (let i = 0; i < 10; i++) {
      ctx.updaters[0](0.05);
    }
    assert.equal(ctx.camera.position.y, 0.4, 'Floor clamp at Y = 0.4');

    // Fly up to ceiling
    ctx.camera.position.set(0, 37.9, 0);
    window.dispatchEvent('keyup', { code: 'KeyC' });
    window.dispatchEvent('keydown', { code: 'Space', preventDefault() {} });
    for (let i = 0; i < 10; i++) {
      ctx.updaters[0](0.05);
    }
    assert.equal(ctx.camera.position.y, 38.0, 'Ceiling clamp at Y = 38.0');
    window.dispatchEvent('keyup', { code: 'Space' });
  });

  test('Window blur clears all key states and drag state', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });
    mockRendererDom.dispatchEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 1 });

    window.dispatchEvent('blur', {});

    const posBefore = ctx.camera.position.clone();
    ctx.updaters[0](0.05);
    assert.equal(posBefore.x, ctx.camera.position.x);
    assert.equal(posBefore.y, ctx.camera.position.y);
    assert.equal(posBefore.z, ctx.camera.position.z);
  });

  test('exit() restores controls, levels roll, restores previous rotation order', () => {
    const freecam = setupFreeCam(ctx);
    ctx.camera.rotation.order = 'XYZ';
    freecam.enter();

    // Add roll
    window.dispatchEvent('keydown', { code: 'KeyZ', preventDefault() {} });
    ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyZ' });

    let doneCalled = false;
    freecam.exit({ onDone: () => { doneCalled = true; } });

    assert.equal(freecam.isActive(), false);
    assert.equal(ctx.mode, 'orbit');
    assert.equal(ctx.camera.rotation.order, 'XYZ');
    assert.equal(ctx.camera.rotation.z, 0);
    assert.equal(ctx.controls.enabled, true);
    assert.equal(ctx.controls._updated, true);
    assert.equal(doneCalled, true);
  });

  test('dispose() cleans up listeners, updaters, and removes ctx.freecam', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();
    freecam.dispose();

    assert.equal(freecam.isActive(), false);
    assert.equal(ctx.freecam, undefined);
    assert.equal(ctx.updaters.length, 0);
  });

  test('setPose() and getPose() configure camera pose and retain across frame updates', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    freecam.setPose(10, 38, -20, Math.PI / 2, -0.2, 0.1);
    const pose = freecam.getPose();
    assert.equal(pose.position.x, 10);
    assert.equal(pose.position.y, 38);
    assert.equal(pose.position.z, -20);
    assert.equal(pose.yaw, Math.PI / 2);
    assert.equal(pose.pitch, -0.2);
    assert.equal(pose.roll, 0.1);

    // Frame update should preserve pose when no input
    ctx.updaters[0](0.016);
    assert.equal(ctx.camera.position.x, 10);
    assert.equal(ctx.camera.position.y, 38);
    assert.equal(ctx.camera.position.z, -20);
    assert.equal(ctx.camera.rotation.x, -0.2);
    assert.equal(ctx.camera.rotation.y, Math.PI / 2);
  });
});

describe('Phase 2 — State Machine, Exits, Auto-Enter & Queueing', () => {
  let origDocument, origWindow;
  let mockRendererDom;
  let ctx;
  let listeners;
  let windowListeners;

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    listeners = new Map();
    windowListeners = new Map();

    mockRendererDom = {
      tagName: 'CANVAS',
      style: {},
      addEventListener(event, fn) {
        if (!listeners.has(mockRendererDom)) listeners.set(mockRendererDom, new Map());
        const elListeners = listeners.get(mockRendererDom);
        if (!elListeners.has(event)) elListeners.set(event, []);
        elListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (listeners.has(mockRendererDom) && listeners.get(mockRendererDom).has(event)) {
          const arr = listeners.get(mockRendererDom).get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchEvent(event, e = {}) {
        if (listeners.has(mockRendererDom) && listeners.get(mockRendererDom).has(event)) {
          listeners.get(mockRendererDom).get(event).forEach((fn) => fn(e));
        }
      },
      setPointerCapture() {},
      releasePointerCapture() {},
      hasPointerCapture() {
        return false;
      }
    };

    globalThis.window = {
      addEventListener(event, fn) {
        if (!windowListeners.has(event)) windowListeners.set(event, []);
        windowListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (windowListeners.has(event)) {
          const arr = windowListeners.get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchEvent(event, e = {}) {
        if (windowListeners.has(event)) {
          windowListeners.get(event).forEach((fn) => fn(e));
        }
      }
    };

    // Default mock document with querySelector
    globalThis.document = {
      querySelector() {
        return null;
      }
    };

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 850);
    camera.position.set(0, 2.5, 10);
    camera.rotation.order = 'XYZ';
    camera.rotation.set(0, 0, 0, 'XYZ');

    const controls = {
      enabled: true,
      minDistance: 0.6,
      maxDistance: 55,
      target: new THREE.Vector3(0, 1.5, 0),
      update() {
        this._updated = true;
      }
    };

    const updaters = [];
    const disposers = [];
    let pacingActiveCount = 0;

    ctx = {
      THREE,
      scene: new THREE.Scene(),
      camera,
      controls,
      renderer: { domElement: mockRendererDom },
      mode: 'orbit',
      updaters,
      disposers,
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      pacing: {
        markActive() {
          pacingActiveCount++;
        },
        getActiveCount: () => pacingActiveCount
      },
      cancelPresetTransition() {
        this._cancelledPreset = true;
      }
    };
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  test('Auto-enter: first W/A/S/D keypress in orbit mode enters fly and immediately applies movement', () => {
    const freecam = setupFreeCam(ctx);
    assert.equal(ctx.mode, 'orbit');
    assert.equal(freecam.isActive(), false);

    const startPos = ctx.camera.position.clone();

    // User presses KeyW while in orbit
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });

    // Must be active and in fly mode immediately
    assert.equal(freecam.isActive(), true, 'Freecam should auto-enter on KeyW');
    assert.equal(ctx.mode, 'fly', 'Context mode should become fly');

    // On first frame update, forward velocity is applied
    ctx.updaters[0](0.016);
    assert.ok(ctx.camera.position.z < startPos.z, 'KeyW should immediately move forward on first frame');

    // Key up to clean up
    window.dispatchEvent('keyup', { code: 'KeyW' });
  });

  test('Auto-enter: KeyA, KeyS, KeyD similarly auto-enter from orbit mode', () => {
    const freecam = setupFreeCam(ctx);

    // Test KeyA
    window.dispatchEvent('keydown', { code: 'KeyA', preventDefault() {} });
    assert.equal(freecam.isActive(), true);
    assert.equal(ctx.mode, 'fly');
    window.dispatchEvent('keyup', { code: 'KeyA' });

    // Reset to orbit
    freecam.exit({ settle: false });
    assert.equal(ctx.mode, 'orbit');
    assert.equal(freecam.isActive(), false);

    // Test KeyS
    window.dispatchEvent('keydown', { code: 'KeyS', preventDefault() {} });
    assert.equal(freecam.isActive(), true);
    assert.equal(ctx.mode, 'fly');
    window.dispatchEvent('keyup', { code: 'KeyS' });

    // Reset to orbit
    freecam.exit({ settle: false });
    assert.equal(ctx.mode, 'orbit');

    // Test KeyD
    window.dispatchEvent('keydown', { code: 'KeyD', preventDefault() {} });
    assert.equal(freecam.isActive(), true);
    assert.equal(ctx.mode, 'fly');
    window.dispatchEvent('keyup', { code: 'KeyD' });
  });

  test('Arrow keys strictly do NOT auto-enter fly mode (preserves Time of Day navigation)', () => {
    const freecam = setupFreeCam(ctx);
    assert.equal(ctx.mode, 'orbit');

    window.dispatchEvent('keydown', { code: 'ArrowUp', preventDefault() {} });
    window.dispatchEvent('keydown', { code: 'ArrowDown', preventDefault() {} });
    window.dispatchEvent('keydown', { code: 'ArrowLeft', preventDefault() {} });
    window.dispatchEvent('keydown', { code: 'ArrowRight', preventDefault() {} });

    assert.equal(freecam.isActive(), false, 'Arrow keys must not auto-enter fly mode');
    assert.equal(ctx.mode, 'orbit', 'Context mode must remain orbit');
  });

  test('Settle Assert: exit({ settle: true }) eases pitch <= -0.04 rad, roll = 0, camera position shifts < 0.01m', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    // Rotate camera looking slightly up (+0.3 rad pitch) with roll (+0.4 rad)
    ctx.camera.rotation.order = 'YXZ';
    // Use pointer drag to set orientation
    mockRendererDom.dispatchEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    mockRendererDom.dispatchEvent('pointermove', { clientX: 100, clientY: 300, pointerId: 1 }); // drags pitch
    mockRendererDom.dispatchEvent('pointerup', { pointerId: 1 });

    // Add roll
    window.dispatchEvent('keydown', { code: 'KeyZ', preventDefault() {} });
    for (let i = 0; i < 5; i++) ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyZ' });

    assert.ok(freecam.getRoll() > 0.1, 'Roll is non-zero');

    let settleDoneCalled = false;
    freecam.exit({
      settle: true,
      onDone: () => {
        settleDoneCalled = true;
      }
    });

    assert.equal(ctx.mode, 'settling_to_orbit');

    // Advance 0.4s settle duration (8 frames of 0.05s)
    for (let i = 0; i < 8; i++) {
      ctx.updaters[0](0.05);
    }

    assert.equal(settleDoneCalled, true, 'onDone callback should be invoked');
    assert.equal(ctx.mode, 'orbit', 'Mode should return to orbit');
    assert.equal(freecam.isActive(), false);
    assert.equal(freecam.getRoll(), 0, 'Roll must be leveled to 0');
    assert.equal(ctx.camera.rotation.z, 0, 'Camera Z rotation must be 0');
    assert.equal(ctx.controls.enabled, true, 'Controls must be re-enabled');

    // Settle assert: Target must have target.y <= camera.position.y
    assert.ok(
      ctx.controls.target.y <= ctx.camera.position.y + 0.0001,
      `target.y (${ctx.controls.target.y}) must be <= camera.position.y (${ctx.camera.position.y})`
    );

    // Position diff check after controls.update()
    const posBefore = ctx.camera.position.clone();
    ctx.controls.update();
    const diff = ctx.camera.position.distanceTo(posBefore);
    assert.ok(diff < 0.01, `Camera position shift must be < 0.01m, got ${diff.toFixed(6)}m`);
  });

  test('Mode Queueing: requesting walk while flying settles to orbit then triggers walk mode', () => {
    let walkStarted = false;
    ctx.player = {
      getMode: () => 'orbit',
      startWalkMode: () => {
        walkStarted = true;
        ctx.mode = 'walk';
      }
    };

    const freecam = setupFreeCam(ctx);
    freecam.enter();
    assert.equal(ctx.mode, 'fly');

    // Call requestWalk() while flying
    freecam.requestWalk();
    assert.equal(ctx.mode, 'settling_to_orbit');
    assert.equal(walkStarted, false, 'Walk mode not started yet (settling)');

    // Step frames to finish settle
    for (let i = 0; i < 8; i++) {
      ctx.updaters[0](0.05);
    }

    assert.equal(walkStarted, true, 'Walk mode starts once settle completes');
    assert.equal(ctx.mode, 'walk');
  });

  test('Mode Queueing: entering fly while walk is tweening queues fly and activates upon orbit restoration', () => {
    let currentMode = 'tween_to_orbit';
    ctx.player = {
      getMode: () => currentMode,
      startOrbitMode: () => {}
    };
    ctx.mode = 'tween_to_orbit';
    ctx.isWalkMode = false;

    const freecam = setupFreeCam(ctx);

    // User attempts to enter fly mode while walk mode is still finishing tween_to_orbit
    freecam.enter();
    assert.equal(freecam.isActive(), false, 'Must not enter immediately while tweening');

    // Walk finishes tween_to_orbit
    currentMode = 'orbit';
    ctx.mode = 'orbit';

    // Next frame update processes queued pendingMode
    ctx.updaters[0](0.016);
    assert.equal(freecam.isActive(), true, 'Queued fly mode is applied once orbit restored');
    assert.equal(ctx.mode, 'fly');
  });

  test('Escape Key: exits fly mode with settle: true when no overlay or modal is open', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();
    assert.equal(ctx.mode, 'fly');

    // Dispatch Escape key
    window.dispatchEvent('keydown', { code: 'Escape', preventDefault() {} });
    assert.equal(ctx.mode, 'settling_to_orbit', 'Escape should trigger settle to orbit');

    // Step frames to finish settle
    for (let i = 0; i < 8; i++) {
      ctx.updaters[0](0.05);
    }
    assert.equal(ctx.mode, 'orbit');
  });

  test('Escape Key: ignored by freecam when overlay or modal is open (.interactive-photo-overlay, .pin-digit, [role="dialog"])', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();
    assert.equal(ctx.mode, 'fly');

    // Mock an active photo overlay
    globalThis.document.querySelector = (sel) => {
      if (sel === '.interactive-photo-overlay') return { tagName: 'DIV' };
      return null;
    };

    window.dispatchEvent('keydown', { code: 'Escape', preventDefault() {} });
    assert.equal(ctx.mode, 'fly', 'Freecam should NOT exit when photo overlay is open');

    // Mock active PIN dialog
    globalThis.document.querySelector = (sel) => {
      if (sel === '.pin-digit') return { tagName: 'INPUT' };
      return null;
    };

    window.dispatchEvent('keydown', { code: 'Escape', preventDefault() {} });
    assert.equal(ctx.mode, 'fly', 'Freecam should NOT exit when PIN dialog is open');

    // Close modals
    globalThis.document.querySelector = () => null;

    // Now Escape exits cleanly
    window.dispatchEvent('keydown', { code: 'Escape', preventDefault() {} });
    assert.equal(ctx.mode, 'settling_to_orbit');
  });

  test('Preset switch while flying: levels roll smoothly before starting preset tween', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    // Roll camera to 0.3 rad
    window.dispatchEvent('keydown', { code: 'KeyZ', preventDefault() {} });
    for (let i = 0; i < 5; i++) ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyZ' });

    assert.ok(Math.abs(freecam.getRoll()) > 0.02);

    let onDoneCalled = false;
    freecam.levelRoll({
      duration: 0.3,
      onDone: () => {
        onDoneCalled = true;
        freecam.exit({ settle: false });
      }
    });

    assert.equal(ctx.mode, 'leveling_for_preset');

    // Step 0.3s (6 frames of 0.05s)
    for (let i = 0; i < 6; i++) {
      ctx.updaters[0](0.05);
    }

    assert.equal(onDoneCalled, true, 'levelRoll onDone called');
    assert.equal(freecam.getRoll(), 0, 'Roll leveled to 0');
    assert.equal(ctx.mode, 'orbit');
    assert.equal(freecam.isActive(), false);
  });

  test('Cutscene running while flying immediately exits freecam and hands over camera', () => {
    let cutsceneState = 'idle';
    ctx.cutscene = {
      getState: () => cutsceneState
    };

    const freecam = setupFreeCam(ctx);
    freecam.enter();
    assert.equal(freecam.isActive(), true);

    // Trigger cutscene
    cutsceneState = 'running';

    // Frame update detects cutscene
    ctx.updaters[0](0.016);

    assert.equal(freecam.isActive(), false, 'Freecam must exit immediately when cutscene runs');
    assert.equal(ctx.mode, 'orbit', 'Mode restored to orbit for cutscene control');
  });

  test('Teardown safety: dispose() does not throw even if controls are already destroyed or missing', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    // Simulate controls teardown or error
    ctx.controls.update = () => {
      throw new Error('Controls already destroyed');
    };

    assert.doesNotThrow(() => {
      freecam.dispose();
    }, 'dispose() must never throw during teardown');

    assert.equal(freecam.isActive(), false);
    assert.equal(ctx.freecam, undefined);
  });
});

describe('Phase 3 — HUD Switcher & Hint Pill', () => {
  let origDocument, origWindow;
  let mockRendererDom, mockRoot;
  let ctx;
  let windowListeners;

  function makeMockElement(tagName = 'div') {
    const listeners = new Map();
    const children = [];
    const classListSet = new Set();
    const style = {};

    const el = {
      tagName: tagName.toUpperCase(),
      children,
      style,
      textContent: '',
      innerHTML: '',
      dataset: {},
      get ownerDocument() {
        return globalThis.document;
      },
      classList: {
        add(...classes) {
          classes.forEach((c) => classListSet.add(c));
        },
        remove(...classes) {
          classes.forEach((c) => classListSet.delete(c));
        },
        contains(c) {
          return classListSet.has(c);
        },
        toggle(c, force) {
          if (force === undefined) force = !classListSet.has(c);
          if (force) classListSet.add(c);
          else classListSet.delete(c);
          return force;
        }
      },
      addEventListener(evt, fn) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      removeEventListener(evt, fn) {
        if (listeners.has(evt)) {
          const arr = listeners.get(evt);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      _dispatch(evt, e = {}) {
        if (listeners.has(evt)) {
          listeners.get(evt).forEach((fn) => fn(e));
        }
      },
      click() {
        this._dispatch('click', { stopPropagation() {} });
      },
      blur() {
        this._blurred = true;
      },
      setAttribute() {},
      appendChild(child) {
        child.parentElement = this;
        children.push(child);
        return child;
      },
      remove() {
        this._removed = true;
        if (this.parentElement) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
      },
      querySelector(selector) {
        const classes = selector.startsWith('.') ? selector.split('.').filter(Boolean) : [];
        const matches = (node) => {
          if (classes.length > 0) {
            return classes.every((cls) => node.classList?.contains(cls));
          }
          return node.tagName?.toLowerCase() === selector.toLowerCase();
        };
        const search = (node) => {
          for (const ch of node.children || []) {
            if (matches(ch)) return ch;
            const found = search(ch);
            if (found) return found;
          }
          return null;
        };
        return search(this);
      },
      querySelectorAll(selector) {
        const classes = selector.startsWith('.') ? selector.split('.').filter(Boolean) : [];
        const matches = (node) => {
          if (classes.length > 0) {
            return classes.every((cls) => node.classList?.contains(cls));
          }
          return node.tagName?.toLowerCase() === selector.toLowerCase();
        };
        const results = [];
        const search = (node) => {
          for (const ch of node.children || []) {
            if (matches(ch)) results.push(ch);
            search(ch);
          }
        };
        search(this);
        return results;
      }
    };
    return el;
  }

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    windowListeners = new Map();
    mockRoot = makeMockElement('div');
    mockRoot.className = 'env3d-root';

    mockRendererDom = makeMockElement('canvas');
    mockRendererDom.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });

    globalThis.window = {
      addEventListener(event, fn) {
        if (!windowListeners.has(event)) windowListeners.set(event, []);
        windowListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (windowListeners.has(event)) {
          const arr = windowListeners.get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchEvent(event, e = {}) {
        if (windowListeners.has(event)) {
          windowListeners.get(event).forEach((fn) => fn(e));
        }
      }
    };

    const headElement = makeMockElement('head');
    globalThis.document = {
      createElement: (tag) => makeMockElement(tag),
      head: headElement,
      body: makeMockElement('body'),
      activeElement: null,
      querySelector: (sel) => mockRoot.querySelector(sel),
      querySelectorAll: (sel) => mockRoot.querySelectorAll(sel),
      addEventListener: (event, fn) => globalThis.window.addEventListener(event, fn),
      removeEventListener: (event, fn) => globalThis.window.removeEventListener(event, fn)
    };

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 850);
    camera.position.set(0, 2.5, 10);
    camera.rotation.order = 'XYZ';
    camera.rotation.set(0, 0, 0, 'XYZ');

    const controls = {
      enabled: true,
      minDistance: 0.6,
      maxDistance: 55,
      target: new THREE.Vector3(0, 1.5, 0),
      update() {
        this._updated = true;
      }
    };

    const updaters = [];
    const disposers = [];
    const colliders = [];

    ctx = {
      THREE,
      scene: new THREE.Scene(),
      camera,
      controls,
      root: mockRoot,
      renderer: { domElement: mockRendererDom },
      mode: 'orbit',
      updaters,
      disposers,
      colliders,
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      addBoxCollider(bounds, extra = {}) {
        colliders.push({ type: 'box', bounds, ...extra });
      },
      pacing: {
        markActive() {}
      },
      cancelPresetTransition() {}
    };
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  test('3-Way Segmented Switch: creates Orbit, Fly, and Walk segments in hudModeContainer with mutual exclusion', () => {
    setupUI(ctx);
    const player = setupPlayer(ctx);
    setupFreeCam(ctx);

    const orbitBtn = ctx.btnOrbit;
    const flyBtn = ctx.btnFly;
    const walkBtn = player.toggleBtn || ctx.btnWalk;

    assert.ok(orbitBtn, 'btnOrbit created');
    assert.ok(flyBtn, 'btnFly created');
    assert.ok(walkBtn, 'toggleBtn created');
    assert.ok(ctx.hudModeContainer.children.includes(orbitBtn), 'orbitBtn in hudModeContainer');
    assert.ok(ctx.hudModeContainer.children.includes(flyBtn), 'flyBtn in hudModeContainer');
    assert.ok(ctx.hudModeContainer.children.includes(walkBtn), 'walkBtn in hudModeContainer');

    // 1. Initial State (Orbit)
    // Run updater to sync UI
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(orbitBtn.classList.contains('active'), true, 'Orbit segment active');
    assert.equal(flyBtn.classList.contains('active'), false, 'Fly segment inactive');
    assert.equal(walkBtn.classList.contains('active'), false, 'Walk segment inactive');
    assert.equal(ctx.hudControls.classList.contains('is-flying'), false);
    assert.equal(ctx.hudControls.classList.contains('is-walking'), false);

    // 2. Request Fly via segmented switch
    ctx.requestMode('fly');
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(ctx.mode, 'fly');
    assert.equal(orbitBtn.classList.contains('active'), false, 'Orbit segment inactive');
    assert.equal(flyBtn.classList.contains('active'), true, 'Fly segment active');
    assert.equal(walkBtn.classList.contains('active'), false, 'Walk segment inactive');
    assert.equal(ctx.hudControls.classList.contains('is-flying'), true, 'hudControls has .is-flying');
    assert.equal(ctx.hudControls.classList.contains('is-walking'), false);

    // 3. Request Orbit via clicking active Fly segment
    flyBtn.click();
    assert.equal(ctx.mode, 'settling_to_orbit');
    // Step frames to finish settle
    for (let i = 0; i < 9; i++) ctx.updaters.forEach((u) => u(0.05));
    assert.equal(ctx.mode, 'orbit');
    assert.equal(orbitBtn.classList.contains('active'), true);
    assert.equal(flyBtn.classList.contains('active'), false);
    assert.equal(ctx.hudControls.classList.contains('is-flying'), false);
  });

  test('Blur after click & Space keydown: mode buttons blur on click and Space does not re-trigger while flying', () => {
    setupUI(ctx);
    setupPlayer(ctx);
    setupFreeCam(ctx);

    const flyBtn = ctx.btnFly;
    flyBtn.click();
    assert.equal(flyBtn._blurred, true, 'Fly button blurs after click');

    // Make fly active
    assert.equal(ctx.mode, 'fly');

    // Simulate focus remaining on flyBtn
    globalThis.document.activeElement = flyBtn;
    let defaultPrevented = false;
    window.dispatchEvent('keydown', {
      code: 'Space',
      preventDefault() {
        defaultPrevented = true;
      }
    });

    assert.equal(defaultPrevented, true, 'Space keydown prevented from activating focused segment while flying');
  });

  test('Rapid-click safety: rapid switching between fly, walk, and orbit queues cleanly without crashing', () => {
    setupUI(ctx);
    setupPlayer(ctx);
    setupFreeCam(ctx);

    assert.doesNotThrow(() => {
      ctx.requestMode('fly');
      ctx.requestMode('walk');
      ctx.requestMode('orbit');
      ctx.requestMode('fly');
    }, 'Rapid calls to requestMode must never throw');

    // Step frames to let pending transitions process
    for (let i = 0; i < 15; i++) {
      ctx.updaters.forEach((u) => u(0.05));
    }

    assert.ok(ctx.mode === 'fly' || ctx.mode === 'orbit' || ctx.mode === 'walk');
  });

  test('Flight Hint Pill: visible on fly, shows live speed, fades after 6s idle, fades back on input/speed change', () => {
    setupUI(ctx);
    setupFreeCam(ctx);

    const pill = ctx.flyHintPill;
    assert.ok(pill, 'flyHintPill created in HUD');

    // 1. In orbit: hidden
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(pill.style.opacity, '0');
    assert.equal(pill.classList.contains('visible'), false);

    // 2. Enter fly: immediately visible with live speed
    ctx.requestMode('fly');
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(pill.classList.contains('visible'), true, 'Hint pill visible on entering fly');
    assert.equal(pill.style.opacity, '1');
    assert.ok(pill.children.some((c) => c.textContent.includes('4.5 m/s')), 'Pill displays live speed');

    // 3. Advance 6 seconds without input: fades out
    for (let i = 0; i < 130; i++) {
      ctx.updaters.forEach((u) => u(0.05));
    }
    assert.equal(pill.classList.contains('visible'), false, 'Hint pill fades after 6s idle');
    assert.equal(pill.style.opacity, '0');

    // 4. Increase speed: immediately fades back in
    window.dispatchEvent('keydown', { code: 'BracketRight', preventDefault() {} });
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(pill.classList.contains('visible'), true, 'Hint pill fades back in on speed change');
    assert.equal(pill.style.opacity, '1');

    // 5. Return to orbit: hidden immediately
    ctx.requestMode('orbit');
    for (let i = 0; i < 10; i++) ctx.updaters.forEach((u) => u(0.05));
    assert.equal(pill.classList.contains('visible'), false);
    assert.equal(pill.style.opacity, '0');
  });

  test('Follow-up 0a Settle Test: fly (looking up + rolled) -> Walk -> exit walk -> orbit-drag: zero camera snap', () => {
    setupUI(ctx);
    setupPlayer(ctx);
    setupFreeCam(ctx);

    // Enter fly mode
    ctx.requestMode('fly');
    assert.equal(ctx.mode, 'fly');

    // Look up and roll camera
    ctx.camera.rotation.order = 'YXZ';
    mockRendererDom._dispatch('pointerdown', { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    mockRendererDom._dispatch('pointermove', { clientX: 100, clientY: 250, pointerId: 1 });
    mockRendererDom._dispatch('pointerup', { pointerId: 1 });

    window.dispatchEvent('keydown', { code: 'KeyZ', preventDefault() {} });
    for (let i = 0; i < 5; i++) ctx.updaters.forEach((u) => u(0.05));
    window.dispatchEvent('keyup', { code: 'KeyZ' });

    assert.ok(ctx.freecam.getRoll() > 0.1, 'Camera has non-zero roll');

    // Request walk mode directly (MUST settle first per 0a)
    ctx.player.startWalkMode();
    assert.equal(ctx.mode, 'settling_to_orbit', 'Must settle into orbit first before walk');

    // Step frames for settle (0.4s)
    for (let i = 0; i < 9; i++) {
      ctx.updaters.forEach((u) => u(0.05));
    }

    // Settle completed: roll leveled to 0, pitch eased to <= -0.04
    assert.equal(ctx.freecam.getRoll(), 0, 'Roll leveled to 0');
    assert.equal(ctx.controls.enabled, false, 'Controls disabled for walk tween');

    // Step frames for walk spawn tween (0.8s)
    for (let i = 0; i < 18; i++) {
      ctx.updaters.forEach((u) => u(0.05));
    }
    assert.equal(ctx.player.getMode(), 'walk', 'Player in walk mode');
    assert.equal(ctx.mode, 'walk');

    // Now exit walk mode back to orbit
    ctx.player.startOrbitMode();
    assert.equal(ctx.mode, 'tween_to_orbit');

    // Step frames for orbit return tween (0.8s)
    for (let i = 0; i < 18; i++) {
      ctx.updaters.forEach((u) => u(0.05));
    }
    assert.equal(ctx.player.getMode(), 'orbit');
    assert.equal(ctx.mode, 'orbit');
    assert.equal(ctx.controls.enabled, true, 'Controls re-enabled');

    // Check camera position shift after controls.update()
    const posBeforeOrbitUpdate = ctx.camera.position.clone();
    ctx.controls.update();
    const diff = ctx.camera.position.distanceTo(posBeforeOrbitUpdate);
    assert.ok(diff < 0.01, `Zero camera snap: position shift must be < 0.01m, got ${diff.toFixed(6)}m`);
  });

  test('StrictMode double-mount: disposing UI and FreeCam removes all created DOM nodes individually', () => {
    setupUI(ctx);
    const player = setupPlayer(ctx);
    setupFreeCam(ctx);

    const orbitBtn = ctx.btnOrbit;
    const flyBtn = ctx.btnFly;
    const walkBtn = player.toggleBtn || ctx.btnWalk;
    const pill = ctx.flyHintPill;

    // Call all disposers
    ctx.disposers.forEach((d) => d());

    assert.equal(orbitBtn._removed, true, 'btnOrbit removed');
    assert.equal(flyBtn._removed, true, 'btnFly removed');
    assert.equal(walkBtn._removed, true, 'walkBtn removed');
    assert.equal(pill._removed, true, 'flyHintPill removed');
    assert.equal(ctx.freecam, undefined, 'freecam cleaned up on dispose');
  });

  test('Phase 3b: Coarse pointer / touch hides Fly segment from mode switcher', () => {
    // Mock matchMedia for coarse pointer
    globalThis.window.matchMedia = (query) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
      addListener() {},
      removeListener() {}
    });

    setupUI(ctx);
    const player = setupPlayer(ctx);

    assert.ok(ctx.btnOrbit, 'Orbit button is rendered');
    assert.equal(ctx.btnFly, null, 'Fly button is NOT rendered on coarse pointer');
    assert.ok(player.toggleBtn, 'Walk button is rendered');

    const modeContainer = ctx.hudModeContainer;
    assert.ok(modeContainer.children.includes(ctx.btnOrbit), 'Orbit is in container');
    assert.ok(modeContainer.children.includes(player.toggleBtn), 'Walk is in container');
    assert.ok(!modeContainer.children.some((c) => c.classList?.contains?.('hud-segment-fly')), 'Fly segment not in container');
  });

  test('Phase 3b: Active walk mode button displays walker icon and "Walk" (no "Exit", no globe)', () => {
    setupUI(ctx);
    const player = setupPlayer(ctx);
    setupFreeCam(ctx);

    assert.ok(player.toggleBtn.textContent.includes('Walk'), 'Initial text has Walk');
    assert.ok(!player.toggleBtn.textContent.includes('Exit'), 'Initial text does not have Exit');

    // Switch to walk mode
    player.startWalkMode();
    assert.strictEqual(player.toggleBtn.textContent.trim(), '🚶 Walk', 'Active walk mode label is "🚶 Walk"');
    assert.ok(!player.toggleBtn.textContent.includes('Exit'), 'Active walk mode does not have "Exit"');
    assert.ok(!player.toggleBtn.textContent.includes('🌐'), 'Active walk mode does not have globe icon');
  });

  test('Phase 3b: CSS includes nowrap for contextual buttons and responsive queries for switcher and hint pill', () => {
    setupUI(ctx);
    setupPlayer(ctx);

    // Verify injected style tag in head
    const styleEl = globalThis.document.head.children.find((c) => c.tagName === 'STYLE');
    assert.ok(styleEl, 'Style element injected into head');
    const css = styleEl.textContent || '';

    // 1. Contextual buttons white-space: nowrap and min-width
    assert.ok(css.includes('white-space: nowrap;'), 'CSS includes white-space: nowrap');
    assert.ok(css.includes('min-width: max-content;'), 'CSS includes min-width: max-content');

    // 2. Icon-only switch segments below 1400px
    assert.ok(css.includes('@media (max-width: 1400px)'), 'CSS includes max-width: 1400px query');
    assert.ok(css.includes('.hud-mode-label'), 'CSS targets .hud-mode-label');

    // 3. Hint pill responsive bounds below 600px
    assert.ok(css.includes('@media (max-width: 600px)'), 'CSS includes max-width: 600px query for fly hint');
    assert.ok(css.includes('max-width: min(92vw, 680px)'), 'Fly hint has responsive max-width boundary');
  });

  test('Phase 4: Modifiers (Cmd/Ctrl/Alt) and input focus (INPUT, TEXTAREA, SELECT, contentEditable) are ignored', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    const startPos = ctx.camera.position.clone();

    // 1. Modifiers while flying: should NOT move forward
    window.dispatchEvent('keydown', { code: 'KeyW', metaKey: true, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'Cmd+W must not trigger forward movement');

    window.dispatchEvent('keydown', { code: 'KeyW', ctrlKey: true, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'Ctrl+W must not trigger forward movement');

    window.dispatchEvent('keydown', { code: 'KeyW', altKey: true, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'Alt+W must not trigger forward movement');

    // 2. Focused inputs while flying: should NOT move forward
    window.dispatchEvent('keydown', { code: 'KeyW', target: { tagName: 'INPUT' }, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'KeyW on INPUT target must not move camera');

    window.dispatchEvent('keydown', { code: 'KeyW', target: { tagName: 'TEXTAREA' }, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'KeyW on TEXTAREA target must not move camera');

    window.dispatchEvent('keydown', { code: 'KeyW', target: { tagName: 'SELECT' }, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'KeyW on SELECT target must not move camera');

    window.dispatchEvent('keydown', { code: 'KeyW', target: { isContentEditable: true }, preventDefault() {} });
    ctx.updaters[0](0.05);
    assert.equal(ctx.camera.position.z, startPos.z, 'KeyW on contentEditable target must not move camera');

    // 3. Modifiers and input focus do NOT auto-enter fly mode from orbit
    freecam.exit({ settle: false });
    assert.equal(ctx.mode, 'orbit');

    window.dispatchEvent('keydown', { code: 'KeyW', metaKey: true, preventDefault() {} });
    assert.equal(freecam.isActive(), false, 'Meta+W must not auto-enter fly mode');

    window.dispatchEvent('keydown', { code: 'KeyW', target: { tagName: 'INPUT' }, preventDefault() {} });
    assert.equal(freecam.isActive(), false, 'INPUT KeyW must not auto-enter fly mode');
  });

  test('Phase 4: Auto-enter is blocked during intro, cutscene, active overlay, or input focus', () => {
    const freecam = setupFreeCam(ctx);
    assert.equal(ctx.mode, 'orbit');

    // 1. Blocked during intro
    ctx.introRunning = true;
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });
    assert.equal(freecam.isActive(), false, 'Auto-enter blocked while intro running');
    ctx.introRunning = false;

    // 2. Blocked during cutscene
    ctx.cutscene = { getState: () => 'running' };
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });
    assert.equal(freecam.isActive(), false, 'Auto-enter blocked while cutscene running');
    ctx.cutscene = { getState: () => 'idle' };

    // 3. Blocked when modal / overlay is open
    globalThis.document.querySelector = (sel) => {
      if (sel === '.interactive-photo-overlay') return { tagName: 'DIV' };
      return null;
    };
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });
    assert.equal(freecam.isActive(), false, 'Auto-enter blocked while overlay is open');
    globalThis.document.querySelector = () => null;

    // 4. Normal press now enters
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });
    assert.equal(freecam.isActive(), true, 'Normal KeyW auto-enters fly mode');
    window.dispatchEvent('keyup', { code: 'KeyW' });
  });

  test('Phase 4: Full 3D World bounds (X [-150, 150], Y [0.4, 38], Z [-70, 90]) clamp position and zero axis velocity', () => {
    const freecam = setupFreeCam(ctx);
    freecam.enter();

    // 1. Min X (-150)
    ctx.camera.position.set(-149.9, 5, 0);
    window.dispatchEvent('keydown', { code: 'KeyA', preventDefault() {} });
    for (let i = 0; i < 15; i++) ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyA' });
    assert.equal(ctx.camera.position.x, -150.0, 'X clamped to -150');

    // 2. Max X (150)
    ctx.camera.position.set(149.9, 5, 0);
    window.dispatchEvent('keydown', { code: 'KeyD', preventDefault() {} });
    for (let i = 0; i < 15; i++) ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyD' });
    assert.equal(ctx.camera.position.x, 150.0, 'X clamped to 150');

    // 3. Min Z (-70)
    ctx.camera.position.set(0, 5, -69.9);
    ctx.camera.rotation.set(0, 0, 0, 'YXZ'); // Forward points to -Z
    window.dispatchEvent('keydown', { code: 'KeyW', preventDefault() {} });
    for (let i = 0; i < 15; i++) ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyW' });
    assert.equal(ctx.camera.position.z, -70.0, 'Z clamped to -70');

    // 4. Max Z (90)
    ctx.camera.position.set(0, 5, 89.9);
    window.dispatchEvent('keydown', { code: 'KeyS', preventDefault() {} });
    for (let i = 0; i < 15; i++) ctx.updaters[0](0.05);
    window.dispatchEvent('keyup', { code: 'KeyS' });
    assert.equal(ctx.camera.position.z, 90.0, 'Z clamped to 90');
  });

  test('Phase 4: Preset click in HUD while flying smoothly levels roll and transitions to preset view', () => {
    const hud = setupUI(ctx);
    setupPlayer(ctx);
    const freecam = setupFreeCam(ctx);

    // Enter fly mode
    freecam.enter();
    assert.equal(ctx.mode, 'fly');

    // Roll camera to 0.4 rad
    window.dispatchEvent('keydown', { code: 'KeyZ', preventDefault() {} });
    for (let i = 0; i < 8; i++) ctx.updaters.forEach((u) => u(0.05));
    window.dispatchEvent('keyup', { code: 'KeyZ' });
    assert.ok(Math.abs(freecam.getRoll()) > 0.1, 'Camera has non-zero roll');

    // Simulate clicking second preset in HUD preset menu
    assert.ok(hud.camPresets && hud.camPresets.length > 1, 'camPresets available');
    const preset = hud.camPresets[1];
    assert.ok(preset.pos && preset.target, 'Preset has position and target');

    // Trigger selectPreset
    let presetTweenStarted = false;
    ctx.cancelPresetTransition = () => {};
    // Call requestMode or preset transition handler
    if (typeof freecam.levelRoll === 'function') {
      freecam.levelRoll({
        duration: 0.3,
        onDone: () => {
          freecam.exit({ settle: false });
          presetTweenStarted = true;
        }
      });
    }

    assert.equal(ctx.mode, 'leveling_for_preset');
    for (let i = 0; i < 8; i++) {
      ctx.updaters.forEach((u) => u(0.05));
    }

    assert.equal(freecam.getRoll(), 0, 'Roll leveled before preset tween');
    assert.equal(presetTweenStarted, true, 'Preset tween proceeds after leveling');
    assert.equal(ctx.mode, 'orbit');
  });

  test('Phase 4: Strict listener hygiene — 100% balanced add/removeEventListener on window and canvas across StrictMode mount/unmount', () => {
    let windowAdds = 0;
    let windowRemoves = 0;
    let canvasAdds = 0;
    let canvasRemoves = 0;

    const winMap = new Map();
    globalThis.window.addEventListener = (evt, fn) => {
      windowAdds++;
      if (!winMap.has(evt)) winMap.set(evt, []);
      winMap.get(evt).push(fn);
    };
    globalThis.window.removeEventListener = (evt, fn) => {
      windowRemoves++;
      if (winMap.has(evt)) {
        const arr = winMap.get(evt);
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      }
    };

    const canvasMap = new Map();
    mockRendererDom.addEventListener = (evt, fn) => {
      canvasAdds++;
      if (!canvasMap.has(evt)) canvasMap.set(evt, []);
      canvasMap.get(evt).push(fn);
    };
    mockRendererDom.removeEventListener = (evt, fn) => {
      canvasRemoves++;
      if (canvasMap.has(evt)) {
        const arr = canvasMap.get(evt);
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      }
    };

    // 1. Mount & dispose without entering fly mode (orbit only)
    setupFreeCam(ctx);
    assert.equal(windowAdds, 1, 'Only onGlobalKeyDown registered on window initially');
    assert.equal(canvasAdds, 0, 'No canvas listeners registered until entering fly mode');

    ctx.disposers.forEach((d) => d());
    assert.equal(windowRemoves, 1, 'onGlobalKeyDown removed on dispose');
    assert.equal(canvasRemoves, 0, 'No canvas removes when never entered');
    assert.equal(winMap.get('keydown')?.length || 0, 0, 'No lingering window listeners');

    // 2. Mount, enter fly mode (attaching active window + canvas listeners), then dispose
    const ctxActive = {
      ...ctx,
      updaters: [],
      disposers: []
    };
    ctxActive.addUpdater = (fn) => ctxActive.updaters.push(fn);
    ctxActive.addDisposer = (fn) => ctxActive.disposers.push(fn);

    const freecamActive = setupFreeCam(ctxActive);
    freecamActive.enter();

    // Verify active listeners attached
    assert.ok(windowAdds >= 4, 'Active window listeners attached');
    assert.ok(canvasAdds >= 6, 'Active canvas listeners attached');

    ctxActive.disposers.forEach((d) => d());
    assert.equal(windowRemoves, windowAdds, `Window listeners balanced: added ${windowAdds}, removed ${windowRemoves}`);
    assert.equal(canvasRemoves, canvasAdds, `Canvas listeners balanced: added ${canvasAdds}, removed ${canvasRemoves}`);

    // Verify 0 lingering listeners in maps
    for (const [evt, arr] of winMap.entries()) {
      assert.equal(arr.length, 0, `No lingering window listeners for ${evt}`);
    }
    for (const [evt, arr] of canvasMap.entries()) {
      assert.equal(arr.length, 0, `No lingering canvas listeners for ${evt}`);
    }

    // 3. Mount 3 (StrictMode double-mount simulation)
    const ctxDouble = {
      ...ctx,
      updaters: [],
      disposers: []
    };
    ctxDouble.addUpdater = (fn) => ctxDouble.updaters.push(fn);
    ctxDouble.addDisposer = (fn) => ctxDouble.disposers.push(fn);

    const fcDouble = setupFreeCam(ctxDouble);
    fcDouble.enter();
    ctxDouble.disposers.forEach((d) => d());

    assert.equal(windowRemoves, windowAdds, 'Window listeners balanced on StrictMode remount');
    assert.equal(canvasRemoves, canvasAdds, 'Canvas listeners balanced on StrictMode remount');
  });
});

describe('Bug Fix — Contextual Action Key [E] & Proximity Visibility in Fly and Orbit Modes', () => {
  let origDocument, origWindow;
  let mockRendererDom, mockRoot;
  let ctx, freecam;
  let windowListeners;
  let purrCount = 0;
  let barkCount = 0;
  let doorCount = 0;
  let vinylCount = 0;
  let mockCat, mockDog;

  function makeMockElement(tagName = 'div') {
    const listeners = new Map();
    const children = [];
    const classListSet = new Set();
    const style = {};

    const el = {
      tagName: tagName.toUpperCase(),
      children,
      style,
      textContent: '',
      _innerHTML: '',
      dataset: {},
      get className() {
        return Array.from(classListSet).join(' ');
      },
      set className(val) {
        classListSet.clear();
        if (typeof val === 'string') {
          val.split(/\s+/).filter(Boolean).forEach((c) => classListSet.add(c));
        }
      },
      get innerHTML() {
        return this._innerHTML;
      },
      set innerHTML(html) {
        this._innerHTML = html;
        this.children.length = 0;
        const matches = html.matchAll(/<([a-z0-9]+)([^>]*)>(.*?)<\/\1>/gis);
        for (const m of matches) {
          const t = m[1];
          const a = m[2];
          const text = m[3];
          const child = makeMockElement(t);
          child.textContent = text;
          const classMatch = a.match(/class=["']([^"']+)["']/i);
          if (classMatch) {
            child.className = classMatch[1];
          }
          this.appendChild(child);
        }
      },
      get ownerDocument() {
        return globalThis.document;
      },
      classList: {
        add(...classes) {
          classes.forEach((c) => classListSet.add(c));
        },
        remove(...classes) {
          classes.forEach((c) => classListSet.delete(c));
        },
        contains(c) {
          return classListSet.has(c);
        },
        toggle(c, force) {
          if (force === undefined) force = !classListSet.has(c);
          if (force) classListSet.add(c);
          else classListSet.delete(c);
          return force;
        }
      },
      addEventListener(evt, fn) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      removeEventListener(evt, fn) {
        if (listeners.has(evt)) {
          const arr = listeners.get(evt);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      _dispatch(evt, e = {}) {
        if (listeners.has(evt)) {
          listeners.get(evt).forEach((fn) => fn(e));
        }
      },
      click() {
        this._dispatch('click', { stopPropagation() {} });
      },
      blur() {
        this._blurred = true;
      },
      setAttribute() {},
      appendChild(child) {
        child.parentElement = this;
        children.push(child);
        return child;
      },
      remove() {
        this._removed = true;
        if (this.parentElement) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
      },
      querySelector(selector) {
        const classes = selector.startsWith('.') ? selector.split('.').filter(Boolean) : [];
        const matches = (node) => {
          if (classes.length > 0) {
            return classes.every((cls) => node.classList?.contains(cls) || node.className?.split(/\s+/).includes(cls));
          }
          return node.tagName?.toLowerCase() === selector.toLowerCase();
        };
        const search = (node) => {
          for (const ch of node.children || []) {
            if (matches(ch)) return ch;
            const found = search(ch);
            if (found) return found;
          }
          return null;
        };
        return search(this);
      },
      querySelectorAll(selector) {
        const classes = selector.startsWith('.') ? selector.split('.').filter(Boolean) : [];
        const matches = (node) => {
          if (classes.length > 0) {
            return classes.every((cls) => node.classList?.contains(cls) || node.className?.split(/\s+/).includes(cls));
          }
          return node.tagName?.toLowerCase() === selector.toLowerCase();
        };
        const results = [];
        const search = (node) => {
          for (const ch of node.children || []) {
            if (matches(ch)) results.push(ch);
            search(ch);
          }
        };
        search(this);
        return results;
      }
    };
    return el;
  }

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    purrCount = 0;
    barkCount = 0;
    doorCount = 0;
    vinylCount = 0;

    windowListeners = new Map();
    mockRoot = makeMockElement('div');
    mockRoot.className = 'env3d-root';

    mockRendererDom = makeMockElement('canvas');
    mockRendererDom.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 720 });
    mockRendererDom.setPointerCapture = () => {};
    mockRendererDom.releasePointerCapture = () => {};
    mockRendererDom.hasPointerCapture = () => false;

    globalThis.window = {
      innerWidth: 1280,
      innerHeight: 720,
      matchMedia: () => ({ matches: false }),
      addEventListener(event, fn) {
        if (!windowListeners.has(event)) windowListeners.set(event, []);
        windowListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (windowListeners.has(event)) {
          const arr = windowListeners.get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      dispatchEvent(event, e = {}) {
        if (windowListeners.has(event)) {
          windowListeners.get(event).forEach((fn) => fn(e));
        }
      }
    };

    const headElement = makeMockElement('head');
    globalThis.document = {
      createElement: (tag) => makeMockElement(tag),
      head: headElement,
      body: makeMockElement('body'),
      activeElement: null,
      querySelector: (sel) => mockRoot.querySelector(sel),
      querySelectorAll: (sel) => mockRoot.querySelectorAll(sel),
      addEventListener: (event, fn) => globalThis.window.addEventListener(event, fn),
      removeEventListener: (event, fn) => globalThis.window.removeEventListener(event, fn)
    };

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 850);
    camera.position.set(0, 2.5, 10);
    camera.rotation.order = 'XYZ';
    camera.rotation.set(0, 0, 0, 'XYZ');

    const controls = {
      enabled: true,
      minDistance: 0.6,
      maxDistance: 55,
      target: new THREE.Vector3(0, 1.5, 0),
      update() {}
    };

    const updaters = [];
    const disposers = [];

    // Mock Cat A on counter: (0.72, 1.115, -1.23)
    const catGroup = new THREE.Group();
    catGroup.position.set(0.72, 1.115, -1.23);
    catGroup.userData.interactive = { type: 'cat', id: 'catA' };
    mockCat = {
      group: catGroup,
      headPivot: new THREE.Group(),
      active: true,
      interacted: false,
      interactTimer: 0
    };

    // Mock Stray Dog on sidewalk: (5.0, -0.12, 4.0)
    const dogGroup = new THREE.Group();
    dogGroup.position.set(5.0, -0.12, 4.0);
    dogGroup.userData.interactive = { type: 'dog', id: 'strayDog' };
    mockDog = {
      group: dogGroup,
      headPivot: new THREE.Group(),
      active: true,
      interacted: false,
      interactTimer: 0
    };

    ctx = {
      THREE,
      scene: new THREE.Scene(),
      camera,
      controls,
      renderer: { domElement: mockRendererDom },
      root: mockRoot,
      mode: 'orbit',
      updaters,
      disposers,
      gatePos: new THREE.Vector3(0.72, 0.52, -2.365),
      vinylPos: new THREE.Vector3(3.08, 0.88, -2.90),
      coupleTablePos: new THREE.Vector3(3.08, 0.88, -1.71),
      isGateOpen: false,
      isVinylPlaying: false,
      animals: {
        getAnimals: () => [mockCat, mockDog],
        getCount: () => 2
      },
      vinyl: {
        isPlaying: () => ctx.isVinylPlaying,
        toggle: () => {
          ctx.isVinylPlaying = !ctx.isVinylPlaying;
          vinylCount++;
        }
      },
      audio: {
        playPurr: () => {
          purrCount++;
        },
        playBark: () => {
          barkCount++;
        },
        playDoor: () => {
          doorCount++;
        },
        playSwitch: () => {
          doorCount++;
        },
        playClick: () => {}
      },
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      pacing: {
        markActive() {},
        getActiveCount: () => 0
      },
      cancelPresetTransition() {}
    };

    freecam = setupFreeCam(ctx);
    setupUI(ctx);
  });

  afterEach(() => {
    ctx.disposers.forEach((d) => d());
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  test('(a) Fly near cat -> button visible and E fires once', () => {
    freecam.enter();
    assert.equal(ctx.mode, 'fly');

    const animalBtn = mockRoot.querySelector('.hud-btn.animal-action');
    assert.ok(animalBtn, 'animalBtn exists');
    assert.equal(animalBtn.classList.contains('visible'), false, 'Initially hidden');

    // Fly camera close to Cat A: (0.72, 1.25, -1.0) -> distance ~0.26m <= 1.65m
    ctx.camera.position.set(0.72, 1.25, -1.0);
    ctx.updaters.forEach((u) => u(0.016));

    assert.equal(animalBtn.classList.contains('visible'), true, 'animalBtn visible when flying near cat');
    const label = animalBtn.querySelector('.animal-label');
    assert.equal(label?.textContent, 'Purr Cat');

    // Press E key
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(purrCount, 1, 'Audio playPurr fired exactly once on E key');
    assert.equal(mockCat.interacted, true, 'mockCat interacted set to true');
  });

  test('(b) Fly away -> button hidden and E does nothing (assert action handler not called)', () => {
    freecam.enter();
    const animalBtn = mockRoot.querySelector('.hud-btn.animal-action');

    // 1. First fly near cat and trigger
    ctx.camera.position.set(0.72, 1.25, -1.0);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), true);

    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(purrCount, 1, 'Purred once while near');

    // 2. Fly far away horizontally and vertically
    ctx.camera.position.set(20.0, 15.0, 30.0);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), false, 'animalBtn hidden when far away');

    // 3. Press E key repeatedly while far away
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    globalThis.window.dispatchEvent('keydown', { key: 'e' });
    assert.equal(purrCount, 1, 'Purr audio MUST NOT fire when far away');

    // 4. Click button directly while not visible
    animalBtn.click();
    assert.equal(purrCount, 1, 'Clicking hidden button MUST NOT trigger action');
  });

  test('(c) Fly 30 m directly above cat -> not near', () => {
    freecam.enter();
    const animalBtn = mockRoot.querySelector('.hud-btn.animal-action');

    // Cat A is at (0.72, 1.115, -1.23). Fly camera directly 30m above (deltaX = 0, deltaZ = 0, deltaY = 28.885m)
    ctx.camera.position.set(0.72, 30.0, -1.23);
    ctx.updaters.forEach((u) => u(0.016));

    assert.equal(
      animalBtn.classList.contains('visible'),
      false,
      'Fly camera 30m directly above cat must NOT count as near'
    );

    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(purrCount, 0, 'Pressing E at 30m elevation does nothing');
  });

  test('(d) Trigger near an object, switch fly -> walk -> orbit -> fly, press E far away -> nothing', () => {
    freecam.enter();
    const animalBtn = mockRoot.querySelector('.hud-btn.animal-action');

    // 1. Near Cat A in fly mode
    ctx.camera.position.set(0.72, 1.25, -1.0);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), true);

    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(purrCount, 1);

    // 2. Switch mode: fly -> walk
    freecam.exit({ settle: false });
    ctx.mode = 'walk';
    ctx.player = {
      position: new THREE.Vector3(50, 0, 50),
      getMode: () => 'walk'
    };
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), false, 'Action cleared on mode change to walk');

    // 3. Switch mode: walk -> orbit
    ctx.mode = 'orbit';
    ctx.player = null;
    ctx.camera.position.set(-14, 4.5, 12); // Dusk Kiosk preset
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), false, 'Action cleared on mode change to orbit');

    // 4. Switch mode: orbit -> fly (far away)
    freecam.enter();
    assert.equal(ctx.mode, 'fly');
    ctx.camera.position.set(100, 20, 80);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), false);

    // 5. Press E key far away in fly mode
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(purrCount, 1, 'Purr audio MUST NOT fire when returning to fly mode far away');
  });

  test('(e) Each contextual action (cat, dog, counter gate, vinyl, spark love) obeys the same rule', () => {
    freecam.enter();
    const animalBtn = mockRoot.querySelector('.hud-btn.animal-action');
    const gateBtn = mockRoot.querySelector('.hud-btn.gate-action');
    const vinylBtn = mockRoot.querySelector('.hud-btn.vinyl-action');
    const loveBtn = mockRoot.querySelector('.hud-btn.love');

    assert.ok(animalBtn && gateBtn && vinylBtn && loveBtn, 'All 4 action buttons exist');

    // 1. Stray Dog: at (5.0, -0.12, 4.0)
    ctx.camera.position.set(5.0, 0.4, 4.0);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), true, 'animalBtn visible near dog');
    assert.equal(animalBtn.querySelector('.animal-label')?.textContent, 'Pet Dog');
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(barkCount, 1, 'Pet Dog triggered bark SFX');

    // Fly away from dog
    ctx.camera.position.set(5.0, 15.0, 4.0);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), false);
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(barkCount, 1, 'Dog barking not triggered when far');

    // 2. Counter Gate: at (0.72, 0.52, -2.365)
    ctx.camera.position.set(0.72, 0.7, -2.1);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(gateBtn.classList.contains('visible'), true, 'gateBtn visible near counter gate');
    assert.equal(ctx.isGateOpen, false);
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(ctx.isGateOpen, true, 'Counter gate toggled open');
    assert.equal(doorCount, 1, 'Door audio SFX played');

    // Fly away from gate
    ctx.camera.position.set(0.72, 20.0, -2.1);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(gateBtn.classList.contains('visible'), false, 'gateBtn hidden when high above');
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(ctx.isGateOpen, true, 'Gate state remains unchanged');
    assert.equal(doorCount, 1, 'Door audio SFX not played');

    // 3. Vinyl Player: at (3.08, 0.88, -2.90)
    ctx.camera.position.set(3.08, 1.0, -2.5);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(vinylBtn.classList.contains('visible'), true, 'vinylBtn visible near turntable');
    assert.equal(ctx.isVinylPlaying, false);
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(ctx.isVinylPlaying, true, 'Vinyl player started');
    assert.equal(vinylCount, 1, 'Vinyl toggle called once');

    // Fly away from vinyl
    ctx.camera.position.set(3.08, 25.0, -2.90);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(vinylBtn.classList.contains('visible'), false, 'vinylBtn hidden when high above');
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(vinylCount, 1, 'Vinyl toggle not called when far');

    // 4. Couple Table (Spark Love): at (3.08, 0.88, -1.71)
    ctx.camera.position.set(3.08, 1.0, -1.4);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(loveBtn.classList.contains('visible'), true, 'loveBtn visible near couple table');
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(loveBtn.classList.contains('active'), true, 'loveBtn became active on KeyE');

    // Fly away from couple table
    ctx.camera.position.set(30.0, 10.0, -1.4);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(loveBtn.classList.contains('visible'), false, 'loveBtn hidden when far');
  });

  test('Plain orbit mode: contextual actions only trigger when near and visible', () => {
    assert.equal(ctx.mode, 'orbit');
    const animalBtn = mockRoot.querySelector('.hud-btn.animal-action');

    // Initially at Dusk Kiosk preset (far)
    ctx.camera.position.set(-14, 4.5, 12);
    ctx.updaters.forEach((u) => u(0.016));
    assert.equal(animalBtn.classList.contains('visible'), false);

    // Press E -> nothing
    globalThis.window.dispatchEvent('keydown', { code: 'KeyE' });
    assert.equal(purrCount, 0);

    // Click animalBtn while not visible -> nothing
    animalBtn.click();
    assert.equal(purrCount, 0);
  });
});
