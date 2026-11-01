import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setupPlayer } from '../src/components/world/player.js';
import { setupUI } from '../src/components/world/ui.js';

describe('First-Person Walk Mode & Collisions', () => {
  let origDocument, origWindow;
  let mockRoot, mockRendererDom;
  let ctx;

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    const listeners = new Map();
    const elementsCreated = [];

    function makeElement(tag) {
      const classSet = new Set();
      const el = {
        tagName: tag ? tag.toUpperCase() : 'DIV',
        className: '',
        style: {},
        children: [],
        firstChild: null,
        dataset: {},
        get ownerDocument() {
          return globalThis.document;
        },
        classList: {
          add: (...classes) => {
            classes.forEach((c) => classSet.add(c));
            el.className = Array.from(classSet).join(' ');
          },
          remove: (...classes) => {
            classes.forEach((c) => classSet.delete(c));
            el.className = Array.from(classSet).join(' ');
          },
          contains: (c) => classSet.has(c),
          toggle: (c) => {
            if (classSet.has(c)) classSet.delete(c);
            else classSet.add(c);
            el.className = Array.from(classSet).join(' ');
          }
        },
        appendChild(child) {
          el.children.push(child);
          el.firstChild = el.children[0];
          return child;
        },
        insertBefore(child, ref) {
          const idx = el.children.indexOf(ref);
          if (idx >= 0) {
            el.children.splice(idx, 0, child);
          } else {
            el.children.push(child);
          }
          el.firstChild = el.children[0];
          return child;
        },
        remove() {
          el._removed = true;
        },
        click() {
          el._dispatch('click', { stopPropagation() {} });
        },
        contains(other) {
          if (other === el) return true;
          return el.children.some((c) => c === other || (c.contains && c.contains(other)));
        },
        replaceChildren(...newChildren) {
          el.children = [...newChildren];
          el.firstChild = el.children[0] || null;
        },
        setAttribute(k, v) {
          el[k] = v;
        },
        getAttribute(k) {
          return el[k];
        },
        addEventListener(event, fn) {
          if (!listeners.has(el)) listeners.set(el, new Map());
          const elListeners = listeners.get(el);
          if (!elListeners.has(event)) elListeners.set(event, []);
          elListeners.get(event).push(fn);
        },
        removeEventListener(event, fn) {
          if (listeners.has(el) && listeners.get(el).has(event)) {
            const arr = listeners.get(el).get(event);
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
          }
        },
        _dispatch(event, e = {}) {
          if (listeners.has(el) && listeners.get(el).has(event)) {
            listeners.get(el).get(event).forEach((fn) => fn(e));
          }
        },
        querySelector(selector) {
          if (selector.startsWith('.')) {
            const classes = selector.split('.').filter(Boolean);
            function matches(node) {
              return classes.every((cls) => (node.classList && node.classList.contains(cls)) || (node.className && node.className.includes(cls)));
            }
            function search(node) {
              if (node !== el && matches(node)) {
                return node;
              }
              for (const child of node.children || []) {
                const found = search(child);
                if (found) return found;
              }
              return null;
            }
            return search(el);
          }
          return null;
        },
        querySelectorAll(selector) {
          const results = [];
          if (selector.startsWith('.')) {
            const classes = selector.split('.').filter(Boolean);
            function matches(node) {
              return classes.every((cls) => (node.classList && node.classList.contains(cls)) || (node.className && node.className.includes(cls)));
            }
            function searchAll(node) {
              if (node !== el && matches(node)) {
                results.push(node);
              }
              for (const child of node.children || []) {
                searchAll(child);
              }
            }
            searchAll(el);
          }
          return results;
        }
      };
      elementsCreated.push(el);
      return el;
    }

    mockRoot = makeElement('div');
    mockRoot.className = 'env3d-root';

    mockRendererDom = makeElement('canvas');

    const winListeners = new Map();
    globalThis.window = {
      innerWidth: 1920,
      innerHeight: 1080,
      devicePixelRatio: 1,
      location: { search: '' },
      addEventListener(event, fn) {
        if (!winListeners.has(event)) winListeners.set(event, []);
        winListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (winListeners.has(event)) {
          const arr = winListeners.get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      _dispatch(event, e = {}) {
        if (winListeners.has(event)) {
          winListeners.get(event).forEach((fn) => fn(e));
        }
      }
    };

    const docListeners = new Map();
    globalThis.document = {
      createElement: makeElement,
      head: makeElement('head'),
      body: makeElement('body'),
      pointerLockElement: null,
      addEventListener(event, fn) {
        if (!docListeners.has(event)) docListeners.set(event, []);
        docListeners.get(event).push(fn);
      },
      removeEventListener(event, fn) {
        if (docListeners.has(event)) {
          const arr = docListeners.get(event);
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        }
      },
      exitPointerLock() {
        globalThis.document.pointerLockElement = null;
        if (docListeners.has('pointerlockchange')) {
          docListeners.get('pointerlockchange').forEach((fn) => fn());
        }
      }
    };

    mockRendererDom.requestPointerLock = () => {
      globalThis.document.pointerLockElement = mockRendererDom;
      if (docListeners.has('pointerlockchange')) {
        docListeners.get('pointerlockchange').forEach((fn) => fn());
      }
    };

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 850);
    camera.position.set(0.5, 2.5, 9.5);
    const scene = new THREE.Scene();

    const controls = {
      enabled: true,
      target: new THREE.Vector3(0.3, 1.35, 0.3),
      update() {},
      dispose() {}
    };

    const updaters = [];
    const disposers = [];
    const colliders = [];

    const hudControls = makeElement('div');
    hudControls.className = 'hud-controls';
    mockRoot.appendChild(hudControls);

    ctx = {
      THREE,
      camera,
      scene,
      controls,
      root: mockRoot,
      renderer: {
        domElement: mockRendererDom
      },
      updaters,
      disposers,
      colliders,
      hudControls,
      isGateOpen: false,
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      addBoxCollider(boundsOrObject, extra = {}) {
        let minX, maxX, minZ, maxZ;
        if (boundsOrObject && boundsOrObject.isObject3D) {
          boundsOrObject.updateWorldMatrix(true, true);
          const box = new THREE.Box3().setFromObject(boundsOrObject);
          minX = box.min.x;
          maxX = box.max.x;
          minZ = box.min.z;
          maxZ = box.max.z;
        } else if (boundsOrObject && boundsOrObject.min && boundsOrObject.max) {
          minX = boundsOrObject.min.x;
          maxX = boundsOrObject.max.x;
          minZ = boundsOrObject.min.z;
          maxZ = boundsOrObject.max.z;
        } else if (boundsOrObject) {
          minX = boundsOrObject.minX;
          maxX = boundsOrObject.maxX;
          minZ = boundsOrObject.minZ;
          maxZ = boundsOrObject.maxZ;
        }
        const entry = { type: 'box', minX, maxX, minZ, maxZ, ...extra };
        colliders.push(entry);
        return entry;
      },
      addCircleCollider(x, z, r, extra = {}) {
        const entry = { type: 'circle', x, z, r, ...extra };
        colliders.push(entry);
        return entry;
      }
    };
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  test('setupPlayer initializes HUD toggle button, hint overlay, and registers updater/disposer', () => {
    const player = setupPlayer(ctx);
    assert.ok(player, 'setupPlayer returns player handle');
    assert.strictEqual(player.getMode(), 'orbit', 'initial mode is orbit');
    assert.strictEqual(ctx.updaters.length, 1, 'registers an updater');
    assert.ok(ctx.disposers.length >= 1, 'registers a disposer');

    // HUD button
    assert.ok(player.toggleBtn, 'creates toggleBtn');
    assert.ok(player.toggleBtn.textContent.includes('Walk'), 'toggle button text is Walk');

    // Hint overlay
    assert.ok(player.hintOverlay, 'creates hintOverlay');
    assert.ok(
      player.hintOverlay.innerHTML.includes('Click to look around, WASD to move, Shift to run, ESC for menu'),
      'hint overlay contains required text'
    );
  });

  test('PointerLockControls pitch clamping prevents flipping and roll is clamped to zero', () => {
    const player = setupPlayer(ctx);
    assert.ok(player.pointerControls, 'creates pointerControls');
    assert.ok(player.pointerControls.minPolarAngle > 0, 'minPolarAngle clamped away from 0');
    assert.ok(player.pointerControls.maxPolarAngle < Math.PI, 'maxPolarAngle clamped away from Math.PI');

    // Mode switch to walk
    player.startWalkMode();
    // Simulate tween completion (0.85s)
    ctx.updaters[0](0.85, 0.85);

    assert.strictEqual(ctx.camera.rotation.z, 0, 'roll is zero');
    assert.strictEqual(ctx.camera.fov, 70, 'FOV is 70 in walk mode');
  });

  test('Mode toggling: Orbit -> Walk -> Orbit with 0.8s eased tween and state restoration', () => {
    const player = setupPlayer(ctx);
    const initialPos = ctx.camera.position.clone();
    const initialTarget = ctx.controls.target.clone();

    // 1. Enter Walk
    player.toggleMode();
    assert.strictEqual(player.getMode(), 'tween_to_walk');
    assert.strictEqual(ctx.controls.enabled, false, 'OrbitControls disabled during walk');
    assert.ok(ctx.hudControls.classList.contains('is-walking'), 'hudControls gets is-walking class to hide presets');

    // Advance tween halfway
    ctx.updaters[0](0.4, 0.4);
    assert.ok(ctx.camera.fov > 45 && ctx.camera.fov < 70, 'FOV is transitioning');

    // Finish tween
    ctx.updaters[0](0.5, 0.9);
    assert.strictEqual(player.getMode(), 'walk', 'mode is now walk');
    assert.strictEqual(player.toggleBtn.textContent.trim(), '🚶 Walk', 'Active walk segment label displays 🚶 Walk');
    assert.ok(!player.toggleBtn.textContent.includes('Exit'), 'Active walk button does not contain "Exit"');
    assert.ok(!player.toggleBtn.textContent.includes('🌐'), 'Active walk button does not contain globe icon');
    assert.strictEqual(ctx.camera.fov, 70, 'FOV reached 70');
    assert.strictEqual(ctx.camera.position.x, 1.5, 'Spawn position x is 1.5');
    assert.strictEqual(ctx.camera.position.y, 1.65, 'Spawn eye height is 1.65');
    assert.strictEqual(ctx.camera.position.z, 1.75, 'Spawn position z is 1.75');

    // 2. Return to Orbit
    player.toggleMode();
    assert.strictEqual(player.getMode(), 'tween_to_orbit');

    // Finish return tween
    ctx.updaters[0](0.9, 1.8);
    assert.strictEqual(player.getMode(), 'orbit', 'mode restored to orbit');
    assert.strictEqual(ctx.controls.enabled, true, 'OrbitControls re-enabled');
    assert.strictEqual(ctx.camera.fov, 45, 'FOV restored to 45');
    assert.ok(!ctx.hudControls.classList.contains('is-walking'), 'is-walking removed to show presets');

    assert.ok(
      Math.abs(ctx.controls.target.x - initialTarget.x) < 0.01 &&
      Math.abs(ctx.controls.target.z - initialTarget.z) < 0.01,
      'Restored orbit target'
    );
    assert.ok(
      Math.abs(ctx.camera.position.x - initialPos.x) < 0.01 &&
      Math.abs(ctx.camera.position.z - initialPos.z) < 0.01,
      'Restored orbit camera position'
    );
  });

  test('Toggle Walk/Orbit 5 times consecutively with no leaks or errors', () => {
    const player = setupPlayer(ctx);
    for (let i = 0; i < 5; i++) {
      player.startWalkMode();
      ctx.updaters[0](0.85, (i * 2 + 1) * 0.85);
      assert.strictEqual(player.getMode(), 'walk');

      player.startOrbitMode();
      ctx.updaters[0](0.85, (i * 2 + 2) * 0.85);
      assert.strictEqual(player.getMode(), 'orbit');
    }
    assert.strictEqual(ctx.controls.enabled, true);
    assert.strictEqual(ctx.camera.fov, 45);
  });

  test('Keyboard movement: WASD, arrows, Shift run (4.5 m/s vs 2.2 m/s) and smooth acceleration', () => {
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85); // Finish tween

    const startZ = ctx.camera.position.z;

    // Press W (forward along -Z)
    window._dispatch('keydown', { code: 'KeyW' });
    // Advance 0.1s
    ctx.updaters[0](0.1, 0.95);

    // Player should move forward (z should decrease)
    assert.ok(ctx.camera.position.z < startZ, 'Player moves forward along -Z');

    const walkedDelta = startZ - ctx.camera.position.z;

    // Reset position
    ctx.camera.position.z = startZ;
    // Press Shift for Run
    window._dispatch('keydown', { code: 'ShiftLeft' });
    ctx.updaters[0](0.1, 1.05);

    const runDelta = startZ - ctx.camera.position.z;
    assert.ok(runDelta > walkedDelta, 'Running with Shift covers more distance than walking');

    // Test Left and Right keys: must translate camera horizontally without rotating
    const rotBeforeLeft = ctx.camera.rotation.y;
    const posXBeforeLeft = ctx.camera.position.x;
    window._dispatch('keydown', { code: 'ArrowLeft' });
    ctx.updaters[0](0.1, 1.35);

    assert.ok(ctx.camera.position.x < posXBeforeLeft, 'ArrowLeft moves camera horizontally to the left (-X)');
    assert.strictEqual(ctx.camera.rotation.y, rotBeforeLeft, 'ArrowLeft does NOT rotate or pan camera yaw');

    window._dispatch('keyup', { code: 'ArrowLeft' });
    const posXBeforeRight = ctx.camera.position.x;
    window._dispatch('keydown', { code: 'ArrowRight' });
    ctx.updaters[0](0.15, 1.50);

    assert.ok(ctx.camera.position.x > posXBeforeRight, 'ArrowRight moves camera horizontally to the right (+X)');
    assert.strictEqual(ctx.camera.rotation.y, rotBeforeLeft, 'ArrowRight does NOT rotate or pan camera yaw');
    window._dispatch('keyup', { code: 'ArrowRight' });

    // Blur clears keys
    window._dispatch('blur');
    const posAfterBlur = ctx.camera.position.z;
    ctx.updaters[0](0.2, 1.70);
    // Velocity damped to zero
    const posDamped = ctx.camera.position.z;
    assert.ok(Math.abs(posDamped - posAfterBlur) < 0.05, 'Blur event cleared keys and stopped velocity');
  });

  test('Per-axis collision resolution: sliding along box walls with no corner sticking', () => {
    // Add a wall box collider at z = 2.0: x from -3 to 3, z from 1.9 to 2.1
    ctx.colliders.length = 0;
    ctx.addBoxCollider({ minX: -3.0, maxX: 3.0, minZ: 1.9, maxZ: 2.1 });

    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // Position player just in front of the wall at z = 2.45 (player radius = 0.3, so wall surface is at 2.1 + 0.3 = 2.40)
    ctx.camera.position.set(0, 1.65, 2.45);

    // Attempt to move diagonally: forward (-Z) and right (+X)
    window._dispatch('keydown', { code: 'KeyW' });
    window._dispatch('keydown', { code: 'KeyD' });

    // Step simulation
    for (let s = 0; s < 10; s++) {
      ctx.updaters[0](0.02, 1.0 + s * 0.02);
    }

    // Player should slide along X while clamped at Z = 2.40
    assert.ok(ctx.camera.position.x > 0.1, 'Player slid along X');
    assert.ok(ctx.camera.position.z >= 2.399, 'Player did not penetrate wall in Z');
  });

  test('Circle collider resolution pushes player out by player radius', () => {
    ctx.colliders.length = 0;
    // Circle obstacle at (1.0, 3.0) with r = 0.35 (total collision radius = 0.35 + 0.3 = 0.65)
    ctx.addCircleCollider(1.0, 3.0, 0.35);

    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // Position player heading straight towards the circle
    ctx.camera.position.set(1.0, 1.65, 4.0);
    window._dispatch('keydown', { code: 'KeyW' }); // Move towards -Z

    for (let s = 0; s < 20; s++) {
      ctx.updaters[0](0.03, 1.0 + s * 0.03);
    }

    const dist = Math.hypot(ctx.camera.position.x - 1.0, ctx.camera.position.z - 3.0);
    assert.ok(dist >= 0.649, `Player kept outside circle radius: ${dist} >= 0.65`);
  });

  test('Shop gate collision: impassable when closed, passable when open', () => {
    ctx.colliders.length = 0;
    // Gate at x = 0.72, z from -0.58 to 0.33
    ctx.addBoxCollider({ minX: 0.67, maxX: 0.77, minZ: -0.58, maxZ: 0.33 }, { isGate: true });

    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // 1. Gate closed: Player at x = 1.2, z = 0 tries to walk left through gate to x = 0.5
    ctx.isGateOpen = false;
    ctx.camera.position.set(1.15, 1.65, 0.0);
    window._dispatch('keydown', { code: 'KeyA' }); // move -X

    for (let s = 0; s < 15; s++) {
      ctx.updaters[0](0.03, 1.0 + s * 0.03);
    }
    // Blocked by gate at maxX + 0.3 = 0.77 + 0.3 = 1.07
    assert.ok(ctx.camera.position.x >= 1.06, 'Blocked by closed gate');

    // 2. Open Gate: Player can pass through
    ctx.isGateOpen = true;
    for (let s = 0; s < 25; s++) {
      ctx.updaters[0](0.03, 2.0 + s * 0.03);
    }
    assert.ok(ctx.camera.position.x < 0.75, 'Passed through open gate into barista area');
  });

  test('Soft world boundary clamps position at radius 140', () => {
    ctx.colliders.length = 0;
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // Move player far out
    ctx.camera.position.set(150, 1.65, 0);
    ctx.updaters[0](0.05, 1.0);

    const dist = Math.hypot(ctx.camera.position.x, ctx.camera.position.z);
    assert.ok(dist <= 140.001, `World boundary clamped to <= 140: ${dist}`);
  });

  test('Head bob operates only while moving and eye height stays 1.65 at rest', () => {
    ctx.colliders.length = 0;
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // At rest: camera.position.y is 1.65
    assert.strictEqual(ctx.camera.position.y, 1.65, 'Eye height is 1.65 at rest');

    // Move
    window._dispatch('keydown', { code: 'KeyW' });
    let minBob = 1.65;
    let maxBob = 1.65;

    for (let s = 0; s < 30; s++) {
      ctx.updaters[0](0.03, 1.0 + s * 0.03);
      minBob = Math.min(minBob, ctx.camera.position.y);
      maxBob = Math.max(maxBob, ctx.camera.position.y);
    }

    assert.ok(maxBob > 1.65, 'Camera bobs up during movement');
    assert.ok(minBob < 1.65, 'Camera bobs down during movement');
    assert.ok(maxBob - 1.65 <= 0.025, 'Bob amplitude stays ~0.02');

    // Stop moving
    window._dispatch('keyup', { code: 'KeyW' });
    for (let s = 0; s < 40; s++) {
      ctx.updaters[0](0.03, 2.0 + s * 0.03);
    }

    assert.ok(Math.abs(ctx.camera.position.y - 1.65) < 0.005, 'Camera returns to 1.65 when stopped');
  });

  test('Disposal cleans up all event listeners, elements, and restores controls', () => {
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // Call disposers
    ctx.disposers.forEach((d) => d());

    assert.strictEqual(ctx.controls.enabled, true, 'controls re-enabled on disposal');
    assert.strictEqual(ctx.camera.fov, 45, 'camera FOV restored on disposal');
    assert.ok(player.toggleBtn._removed, 'toggleBtn removed from DOM');
    assert.ok(player.hintOverlay._removed, 'hintOverlay removed from DOM');
  });

  test('Mouse hold and drag smoothly rotates yaw and pitch with zero roll and YXZ order', () => {
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85); // Finish tween

    const initYaw = ctx.camera.rotation.y;
    const initPitch = ctx.camera.rotation.x;

    // Simulate mouse down on canvas at (100, 100)
    mockRendererDom._dispatch('pointerdown', { button: 0, clientX: 100, clientY: 100 });
    assert.ok(mockRoot.classList.contains('is-dragging'), 'root has is-dragging class');

    // Drag mouse to the right (dx = +100) and slightly up (dy = -50)
    window._dispatch('pointermove', { clientX: 200, clientY: 50 });

    // Step updater frame
    ctx.updaters[0](0.016, 1.0);

    // Camera yaw should decrease (turning right)
    assert.ok(ctx.camera.rotation.y < initYaw, 'Dragging mouse right turns camera yaw right');
    // Camera pitch should increase (looking up)
    assert.ok(ctx.camera.rotation.x > initPitch, 'Dragging mouse up tilts camera pitch up');
    // Roll must strictly remain 0 and rotation order must be YXZ
    assert.strictEqual(ctx.camera.rotation.z, 0, 'Camera roll is strictly zero');
    assert.strictEqual(ctx.camera.rotation.order, 'YXZ', 'Rotation order is YXZ to prevent skew/roll');

    // Release mouse after drag
    window._dispatch('pointerup', {});
    assert.ok(!mockRoot.classList.contains('is-dragging'), 'is-dragging removed on pointerup');
    assert.strictEqual(player.pointerControls.isLocked, false, 'Drag does not trigger pointer lock');
  });

  test('Extreme vertical mouse drag clamps pitch and prevents camera flipping', () => {
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    mockRendererDom._dispatch('pointerdown', { button: 0, clientX: 100, clientY: 100 });
    // Drag way down (+2000px)
    window._dispatch('pointermove', { clientX: 100, clientY: 2100 });
    ctx.updaters[0](0.016, 1.0);

    const maxPitch = Math.PI * 0.5 - 0.05;
    assert.ok(
      ctx.camera.rotation.x >= -maxPitch - 0.001,
      `Down pitch clamped: ${ctx.camera.rotation.x} >= ${-maxPitch}`
    );

    // Drag way up (-4000px)
    window._dispatch('pointermove', { clientX: 100, clientY: -1900 });
    ctx.updaters[0](0.016, 1.02);

    assert.ok(
      ctx.camera.rotation.x <= maxPitch + 0.001,
      `Up pitch clamped: ${ctx.camera.rotation.x} <= ${maxPitch}`
    );
    assert.strictEqual(ctx.camera.rotation.z, 0, 'Zero roll preserved at pitch limit');

    window._dispatch('pointerup', {});
  });

  test('Click without drag requests pointer lock, blur cancels drag', () => {
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // Click without drag (< 5px)
    mockRendererDom._dispatch('pointerdown', { button: 0, clientX: 100, clientY: 100 });
    window._dispatch('pointermove', { clientX: 101, clientY: 101 });
    window._dispatch('pointerup', {});

    assert.strictEqual(player.pointerControls.isLocked, true, 'Clean click activates pointer lock');

    // Unlock
    player.pointerControls.unlock();
    assert.strictEqual(player.pointerControls.isLocked, false);

    // Start drag then blur window
    mockRendererDom._dispatch('pointerdown', { button: 0, clientX: 100, clientY: 100 });
    assert.ok(mockRoot.classList.contains('is-dragging'));
    window._dispatch('blur');
    assert.ok(!mockRoot.classList.contains('is-dragging'), 'Blur cancels is-dragging');
  });

  test('Space bar triggers jump action: player ascends and lands smoothly', () => {
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    const initialY = ctx.camera.position.y;
    assert.ok(Math.abs(initialY - 1.65) < 0.05, `Initial y is eye height: ${initialY}`);

    // Press Space bar to jump
    window._dispatch('keydown', { code: 'Space' });
    // Step physics forward 0.1s
    ctx.updaters[0](0.1, 0.95);
    assert.ok(ctx.camera.position.y > initialY + 0.2, `Camera ascends during jump: ${ctx.camera.position.y}`);

    // Release Space key
    window._dispatch('keyup', { code: 'Space' });

    // Step physics forward through apex and fall back to ground
    for (let step = 0; step < 20; step++) {
      ctx.updaters[0](0.05, 1.0 + step * 0.05);
    }

    assert.ok(Math.abs(ctx.camera.position.y - 1.65) < 0.05, `Camera lands back on ground: ${ctx.camera.position.y}`);
  });

  test('HUD Menu System, Preset Switching, and Contextual Spark Love Button (Proximity to Couple Table)', () => {
    mockRoot.replaceChildren();

    setupUI(ctx);
    assert.strictEqual(mockRoot.querySelector('.hud-top'), null, 'hud-top title box is removed');
    assert.ok(mockRoot.querySelector('.hud-mode-container'), 'creates separate hud-mode-container on bottom-left');
    assert.ok(mockRoot.querySelector('.hud-love-container'), 'creates separate hud-love-container on bottom-center');
    assert.ok(mockRoot.querySelector('.hud-menu-container'), 'creates sleek hud-menu-container on bottom-right');

    const loveBtn = mockRoot.querySelector('.hud-btn.love');
    assert.ok(loveBtn, 'love button created');
    assert.strictEqual(loveBtn.classList.contains('visible'), false, 'Spark Love button initially hidden');

    const player = setupPlayer(ctx);
    assert.ok(player.toggleBtn, 'Walk/Orbit toggle created');
    assert.ok(ctx.hudModeContainer.children.includes(player.toggleBtn), 'toggleBtn appended into dedicated hudModeContainer');

    const menuTrigger = mockRoot.querySelector('.hud-menu-trigger');
    const menuContainer = mockRoot.querySelector('.hud-menu-container');
    assert.ok(menuTrigger && menuContainer);

    menuTrigger._dispatch('click', { stopPropagation() {} });
    assert.strictEqual(menuContainer.classList.contains('open'), true, 'clicking trigger opens dropdown');

    const presetBtns = mockRoot.querySelectorAll('.hud-preset-btn');
    assert.ok(presetBtns.length >= 6, 'has 6 camera presets');

    presetBtns[1]._dispatch('click', { stopPropagation() {} });
    assert.strictEqual(menuContainer.classList.contains('open'), false, 'selecting preset collapses dropdown');

    // Cancel transition so manual camera repositioning is not overwritten
    ctx.cancelPresetTransition();

    // Proximity check for Spark Love button:
    // Couple table is at (3.08, 0.88, -1.71)
    // Place camera/player at far sidewalk (X = 1.5, Z = 6.0) -> distance > 3.5m
    ctx.camera.position.set(1.5, 1.65, 6.0);
    ctx.updaters.forEach((u) => u(0.016, 0.1));
    assert.strictEqual(loveBtn.classList.contains('visible'), false, 'loveBtn remains hidden when > 3.5m away');

    // Move camera/player close to couple table (X = 3.0, Z = -1.45) -> distance is ~0.27m <= 1.65m
    ctx.camera.position.set(3.0, 1.65, -1.45);
    ctx.updaters.forEach((u) => u(0.016, 0.2));
    assert.strictEqual(loveBtn.classList.contains('visible'), true, 'loveBtn becomes visible when near couple table');

    // Proximity check for Counter Gate button:
    // Gate is at (0.72, -2.365)
    const gateBtn = mockRoot.querySelector('.hud-btn.gate-action');
    assert.ok(gateBtn, 'contextual gate button created');
    assert.strictEqual(gateBtn.classList.contains('visible'), false, 'gateBtn initially hidden');

    // Move player close to counter gate (X = 0.72, Z = -2.05) -> distance is ~0.32m <= 1.45m
    ctx.camera.position.set(0.72, 1.65, -2.05);
    ctx.updaters.forEach((u) => u(0.016, 0.4));
    assert.strictEqual(gateBtn.classList.contains('visible'), true, 'gateBtn becomes visible when near counter gate');
    assert.strictEqual(loveBtn.classList.contains('visible'), false, 'loveBtn is hidden while near counter gate');

    // Clicking gateBtn opens gate
    gateBtn._dispatch('click', { stopPropagation() {} });
    assert.strictEqual(ctx.isGateOpen, true, 'clicking gateBtn opens counter gate');

    // Test Pressing 'E' key to trigger gate when near gate
    window._dispatch('keydown', { code: 'KeyE' });
    assert.strictEqual(ctx.isGateOpen, false, 'Pressing E key closes counter gate when in proximity');
    window._dispatch('keydown', { code: 'KeyE' });
    assert.strictEqual(ctx.isGateOpen, true, 'Pressing E key opens counter gate when in proximity');

    // Move player back to couple table and test E key for Spark Love
    ctx.camera.position.set(3.0, 1.65, -1.45);
    ctx.updaters.forEach((u) => u(0.016, 0.5));
    assert.strictEqual(loveBtn.classList.contains('visible'), true, 'loveBtn becomes visible at couple table');
    assert.strictEqual(gateBtn.classList.contains('visible'), false, 'gateBtn hidden at couple table');
    let loveTriggered = false;
    loveBtn.addEventListener('click', () => {
      loveTriggered = true;
    });
    window._dispatch('keydown', { code: 'KeyE' });
    assert.strictEqual(loveTriggered, true, 'Pressing E key triggers Spark Love when near couple table');

    // Move out of range and test E key does nothing
    ctx.camera.position.set(1.5, 1.65, 6.0);
    ctx.updaters.forEach((u) => u(0.016, 0.6));
    assert.strictEqual(loveBtn.classList.contains('visible'), false);
    assert.strictEqual(gateBtn.classList.contains('visible'), false);
    loveTriggered = false;
    const gateWasOpen = ctx.isGateOpen;
    window._dispatch('keydown', { code: 'KeyE' });
    assert.strictEqual(loveTriggered, false, 'Pressing E does nothing when out of range');
    assert.strictEqual(ctx.isGateOpen, gateWasOpen, 'Gate state unchanged when out of range');

    // Disposal cleans up UI and player
    ctx.disposers.forEach((d) => d());
  });

  test('Jump over small obstacles: player clears low obstacle when airborne', () => {
    mockRoot.replaceChildren();
    ctx.colliders.push({
      type: 'box',
      minX: -50,
      maxX: 50,
      minZ: 14.075,
      maxZ: 14.925,
      isJumpable: true,
      jumpClearance: 0.2
    });
    const player = setupPlayer(ctx);
    player.startWalkMode();
    ctx.updaters[0](0.85, 0.85);

    // Position player right before the median (Z = 13.6, facing north into median Z in [14.075, 14.925])
    ctx.camera.position.set(5.0, 1.65, 13.6);
    ctx.camera.rotation.set(0, 0, 0); // facing north (+Z)

    // Try to walk forward without jumping: blocked by median
    window._dispatch('keydown', { code: 'KeyS' }); // +Z in PointerLockControls
    for (let s = 0; s < 5; s++) {
      ctx.updaters[0](0.05, 1.0 + s * 0.05);
    }
    // Player should be stopped before median (Z <= 14.075 - 0.3 = 13.775)
    assert.ok(ctx.camera.position.z <= 13.80, `Blocked by median on ground: ${ctx.camera.position.z}`);

    // Now press Space bar to jump over the median while continuing forward
    window._dispatch('keydown', { code: 'Space' });
    for (let step = 0; step < 15; step++) {
      ctx.updaters[0](0.04, 1.25 + step * 0.04);
    }

    // Player should now have jumped over the median to the other side (Z > 14.925)
    assert.ok(ctx.camera.position.z > 14.925, `Player jumped over median: ${ctx.camera.position.z}`);

    window._dispatch('keyup', { code: 'KeyS' });
    window._dispatch('keyup', { code: 'Space' });
    ctx.disposers.forEach((d) => d());
  });
});

