import * as THREE from 'three';

// Module-level reusable vectors and eulers (Zero per-frame allocations)
const _vForward = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vMove = new THREE.Vector3();
const _posBefore = new THREE.Vector3();

// Movement & Camera Constants
const DEFAULT_SPEED = 4.5;
const SHIFT_MULTIPLIER = 2.5;
const MIN_SPEED = 1.0;
const MAX_SPEED = 18.0;
const MOUSE_SENSITIVITY = 0.0022; // rad/px
const MAX_PITCH = (87 * Math.PI) / 180; // ~1.518436 rad (+/-87 deg)
const ROLL_SPEED = 0.9; // rad/s
const MAX_ROLL = 0.7; // rad
const LEVEL_DURATION = 0.3; // seconds
const SETTLE_DURATION = 0.4; // seconds (cubic ease-out to orbit)
const VELOCITY_SMOOTH_FACTOR = 10; // exponential damping: 1 - exp(-10 * dt)
const DRAG_THRESHOLD = 7; // px (matches interact.js click threshold exactly)

// World boundaries
const BOUND_MIN_X = -150;
const BOUND_MAX_X = 150;
const BOUND_MIN_Y = 0.4;
const BOUND_MAX_Y = 38;
const BOUND_MIN_Z = -70;
const BOUND_MAX_Z = 90;

function isOverlayOrModalOpen() {
  if (typeof document === 'undefined') return false;
  // 1. Photo frame overlay
  if (document.querySelector('.interactive-photo-overlay')) return true;
  // 2. Secret gateway PIN modal
  if (document.querySelector('.pin-digit')) return true;
  // 3. Settings modal or generic modal dialog
  if (document.querySelector('[role="dialog"]') || document.querySelector('[aria-modal="true"]')) return true;
  return false;
}

export function setupFreeCam(ctx) {
  const { camera, renderer, controls } = ctx;

  let active = false;
  let isDisposing = false;
  let baseSpeed = DEFAULT_SPEED;
  let savedRotationOrder = camera?.rotation?.order || 'XYZ';

  // State machine queue
  let pendingMode = null; // null | 'fly' | 'walk' | 'orbit'

  // Orientation angles
  let yaw = 0;
  let pitch = 0;
  let roll = 0;

  // Horizon leveling state (R key or preset jump)
  let isLeveling = false;
  let levelStartRoll = 0;
  let levelTimer = 0;
  let levelDuration = LEVEL_DURATION;
  let levelOnDone = null;

  // Orbit settle state (exit({ settle: true }))
  let isSettling = false;
  let settleTimer = 0;
  let settleStartRoll = 0;
  let settleStartPitch = 0;
  let settleTargetPitch = 0;
  let settleOpts = null;

  // Velocity
  const velocity = new THREE.Vector3();

  // Key states (W/A/S/D only, arrows strictly excluded)
  const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    up: false,
    down: false,
    run: false,
    rollLeft: false,
    rollRight: false
  };

  // Drag states
  let isPointerDown = false;
  let isDragging = false;
  let dragDist = 0;
  let activePointerId = null;
  let lastMouseX = 0;
  let lastMouseY = 0;

  function clearKeys() {
    keys.forward = false;
    keys.backward = false;
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
    keys.run = false;
    keys.rollLeft = false;
    keys.rollRight = false;
    velocity.set(0, 0, 0);
  }

  function clearDrag() {
    if (isPointerDown && activePointerId !== null && renderer?.domElement) {
      if (renderer.domElement.hasPointerCapture && renderer.domElement.hasPointerCapture(activePointerId)) {
        try {
          renderer.domElement.releasePointerCapture(activePointerId);
        } catch {
          // ignore release errors
        }
      }
    }
    isPointerDown = false;
    isDragging = false;
    dragDist = 0;
    activePointerId = null;
  }

  function shouldIgnoreKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return true;
    const target = e.target;
    if (!target) return false;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function processPendingMode() {
    if (isDisposing || !pendingMode) return;
    const next = pendingMode;
    pendingMode = null;

    if (next === 'fly') {
      enter();
    } else if (next === 'walk') {
      if (ctx.player && typeof ctx.player.startWalkMode === 'function') {
        ctx.player.startWalkMode();
      }
    } else if (next === 'orbit') {
      // already in orbit
    }
  }

  // Active keyboard listeners (W/A/S/D only)
  const onKeyDownActive = (e) => {
    if (!active || shouldIgnoreKey(e)) return;

    switch (e.code) {
      case 'KeyW':
        keys.forward = true;
        e.preventDefault?.();
        break;
      case 'KeyS':
        keys.backward = true;
        e.preventDefault?.();
        break;
      case 'KeyA':
        keys.left = true;
        e.preventDefault?.();
        break;
      case 'KeyD':
        keys.right = true;
        e.preventDefault?.();
        break;
      case 'Space':
        keys.up = true;
        e.preventDefault?.();
        break;
      case 'KeyC':
        keys.down = true;
        e.preventDefault?.();
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        keys.run = true;
        break;
      case 'KeyZ':
        keys.rollLeft = true;
        isLeveling = false;
        e.preventDefault?.();
        break;
      case 'KeyX':
        keys.rollRight = true;
        isLeveling = false;
        e.preventDefault?.();
        break;
      case 'KeyR':
        if (Math.abs(roll) > 0.0001) {
          isLeveling = true;
          levelStartRoll = roll;
          levelTimer = 0;
          levelDuration = LEVEL_DURATION;
          levelOnDone = null;
        }
        e.preventDefault?.();
        break;
      case 'BracketLeft': // [
        baseSpeed = Math.max(MIN_SPEED, Math.min(MAX_SPEED, baseSpeed / 1.15));
        ctx.pacing?.markActive?.();
        e.preventDefault?.();
        break;
      case 'BracketRight': // ]
        baseSpeed = Math.max(MIN_SPEED, Math.min(MAX_SPEED, baseSpeed * 1.15));
        ctx.pacing?.markActive?.();
        e.preventDefault?.();
        break;
      case 'Escape':
        if (e.defaultPrevented || isOverlayOrModalOpen()) {
          return;
        }
        exit({ settle: true });
        e.preventDefault?.();
        break;
    }
  };

  const onKeyUpActive = (e) => {
    if (!active) return;
    switch (e.code) {
      case 'KeyW':
        keys.forward = false;
        break;
      case 'KeyS':
        keys.backward = false;
        break;
      case 'KeyA':
        keys.left = false;
        break;
      case 'KeyD':
        keys.right = false;
        break;
      case 'Space':
        keys.up = false;
        break;
      case 'KeyC':
        keys.down = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        keys.run = false;
        break;
      case 'KeyZ':
        keys.rollLeft = false;
        break;
      case 'KeyX':
        keys.rollRight = false;
        break;
    }
  };

  // Drag & pointer listeners
  const onPointerDown = (e) => {
    if (!active) return;
    if (e.button !== 0 && e.button !== 2) return;

    isPointerDown = true;
    isDragging = false;
    dragDist = 0;
    activePointerId = e.pointerId;
    lastMouseX = e.clientX ?? 0;
    lastMouseY = e.clientY ?? 0;

    if (renderer?.domElement?.setPointerCapture && activePointerId !== null) {
      try {
        renderer.domElement.setPointerCapture(activePointerId);
      } catch {
        // Safe fallback in test environments
      }
    }
  };

  const onPointerMove = (e) => {
    if (!active || !isPointerDown) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;

    const clientX = e.clientX ?? 0;
    const clientY = e.clientY ?? 0;
    const dx = clientX - lastMouseX;
    const dy = clientY - lastMouseY;
    dragDist += Math.hypot(dx, dy);
    lastMouseX = clientX;
    lastMouseY = clientY;

    if (!isDragging && dragDist >= DRAG_THRESHOLD) {
      isDragging = true;
    }

    if (isDragging) {
      ctx.pacing?.markActive?.();
      // Matches player.js drag-look exactly (mouse right: rotation.y decreases; mouse down: rotation.x decreases)
      yaw -= dx * MOUSE_SENSITIVITY;
      pitch -= dy * MOUSE_SENSITIVITY;
      pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));

      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitch, yaw, roll, 'YXZ');
      camera.up.set(0, 1, 0);
    }
  };

  const onPointerUp = (e) => {
    if (!active || !isPointerDown) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;

    if (renderer?.domElement?.hasPointerCapture && activePointerId !== null) {
      try {
        if (renderer.domElement.hasPointerCapture(activePointerId)) {
          renderer.domElement.releasePointerCapture(activePointerId);
        }
      } catch {
        // Safe fallback
      }
    }

    isPointerDown = false;
    isDragging = false;
    dragDist = 0;
    activePointerId = null;
  };

  const onPointerCancel = () => {
    if (!active) return;
    clearDrag();
  };

  const onContextMenu = (e) => {
    if (active) {
      e.preventDefault?.();
    }
  };

  const onWheel = (e) => {
    if (!active) return;
    e.preventDefault?.();
    const factor = Math.exp(-e.deltaY * 0.0015);
    baseSpeed = Math.max(MIN_SPEED, Math.min(MAX_SPEED, baseSpeed * factor));
    ctx.pacing?.markActive?.();
  };

  const onBlur = () => {
    if (active) {
      clearKeys();
      clearDrag();
    }
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      clearKeys();
      clearDrag();
    }
  };

  // Persistent global keydown listener (auto-enter & Escape)
  const onGlobalKeyDown = (e) => {
    // 1. Escape key while flying (do not re-enter settle while already settling)
    if (e.code === 'Escape' && (active || ctx.mode === 'fly') && !isSettling) {
      if (e.defaultPrevented || isOverlayOrModalOpen()) return;
      exit({ settle: true });
      e.preventDefault?.();
      return;
    }

    // 2. Auto-enter on first W/A/S/D in orbit mode (Arrows excluded)
    if (e.code !== 'KeyW' && e.code !== 'KeyA' && e.code !== 'KeyS' && e.code !== 'KeyD') {
      return;
    }

    if (active || ctx.mode !== 'orbit') return;
    if (shouldIgnoreKey(e)) return;
    if (ctx.introRunning) return;

    const isCutsceneRunning =
      ctx.cutscene &&
      typeof ctx.cutscene.getState === 'function' &&
      ctx.cutscene.getState() === 'running';
    if (isCutsceneRunning) return;

    const walkMode = ctx.player?.getMode ? ctx.player.getMode() : null;
    const isWalkActive = Boolean(ctx.isWalkMode) || (Boolean(ctx.player) && walkMode !== 'orbit');
    if (isWalkActive) return;

    if (isOverlayOrModalOpen()) return;

    // Cancel preset transition if in flight
    if (typeof ctx.cancelPresetTransition === 'function') {
      ctx.cancelPresetTransition();
    }

    enter();

    // Deliver triggering key stroke directly so first stroke is not lost
    onKeyDownActive(e);
  };

  let areActiveListenersAttached = false;

  function attachActiveListeners() {
    if (areActiveListenersAttached || typeof window === 'undefined') return;
    areActiveListenersAttached = true;
    window.addEventListener('keydown', onKeyDownActive);
    window.addEventListener('keyup', onKeyUpActive);
    window.addEventListener('blur', onBlur);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    if (renderer?.domElement) {
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerCancel);
      renderer.domElement.addEventListener('contextmenu', onContextMenu);
      renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    }
  }

  function detachActiveListeners() {
    if (!areActiveListenersAttached || typeof window === 'undefined') return;
    areActiveListenersAttached = false;
    window.removeEventListener('keydown', onKeyDownActive);
    window.removeEventListener('keyup', onKeyUpActive);
    window.removeEventListener('blur', onBlur);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }

    if (renderer?.domElement) {
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('wheel', onWheel);
    }
  }

  function enter() {
    if (active) return;
    if (ctx.introRunning) return;

    const isCutsceneRunning =
      ctx.cutscene &&
      typeof ctx.cutscene.getState === 'function' &&
      ctx.cutscene.getState() === 'running';
    if (isCutsceneRunning) return;

    const walkMode = ctx.player?.getMode ? ctx.player.getMode() : null;
    const isWalkActive = Boolean(ctx.isWalkMode) || (Boolean(ctx.player) && walkMode === 'walk');
    const isWalkTweening = Boolean(ctx.player) && (walkMode === 'tween_to_walk' || walkMode === 'tween_to_orbit');

    if (isWalkTweening) {
      pendingMode = 'fly';
      return;
    }

    if (isWalkActive) {
      pendingMode = 'fly';
      if (ctx.player && typeof ctx.player.startOrbitMode === 'function') {
        ctx.player.startOrbitMode();
      }
      return;
    }

    if (ctx.mode === 'settling_to_orbit' || ctx.mode === 'leveling_for_preset') {
      pendingMode = 'fly';
      return;
    }

    if (typeof ctx.cancelPresetTransition === 'function') {
      ctx.cancelPresetTransition();
    }

    if (controls) {
      controls.enabled = false;
    }

    savedRotationOrder = camera?.rotation?.order || 'XYZ';
    camera.getWorldDirection(_vForward);
    pitch = Math.asin(Math.max(-1, Math.min(1, _vForward.y)));
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
    yaw = Math.atan2(-_vForward.x, -_vForward.z);
    roll = 0;

    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.up.set(0, 1, 0);

    active = true;
    ctx.mode = 'fly';
    isSettling = false;
    isLeveling = false;

    clearKeys();
    clearDrag();
    attachActiveListeners();
  }

  function exit(opts = {}) {
    if (!active && !isSettling && !isLeveling && ctx.mode !== 'settling_to_orbit' && ctx.mode !== 'leveling_for_preset') return;

    // Never re-enter settle while already settling or leveling for preset
    if (opts.settle && (isSettling || (isLeveling && ctx.mode === 'leveling_for_preset'))) {
      return;
    }

    // 2a. Settle into orbit at current spot over 0.4s
    if (opts.settle && active) {
      active = false;
      isLeveling = false;
      levelOnDone = null;
      detachActiveListeners();
      clearKeys();
      clearDrag();

      ctx.mode = 'settling_to_orbit';
      isSettling = true;
      settleTimer = 0;
      settleStartRoll = roll;
      settleStartPitch = pitch;
      settleTargetPitch = Math.min(pitch, -0.04);
      settleOpts = opts;
      return;
    }

    // Instant exit (settle: false)
    isSettling = false;
    isLeveling = false;
    settleOpts = null;
    levelOnDone = null;
    active = false;
    detachActiveListeners();
    clearKeys();
    clearDrag();

    roll = 0;
    camera.rotation.order = savedRotationOrder || 'XYZ';
    camera.rotation.set(pitch, yaw, 0, savedRotationOrder || 'XYZ');
    camera.up.set(0, 1, 0);

    if (controls && !isDisposing) {
      _vForward
        .set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
        .normalize();
      const minD = controls.minDistance || 0.6;
      const maxD = controls.maxDistance || 55;
      const D = Math.max(minD, Math.min(maxD, 5.0));

      controls.target.copy(camera.position).addScaledVector(_vForward, D);
      if (controls.target.y > camera.position.y) {
        controls.target.y = camera.position.y;
      }
      controls.enabled = true;
      try {
        controls.update();
      } catch {
        // teardown guard
      }
    }

    ctx.mode = 'orbit';

    if (typeof opts?.onDone === 'function') {
      opts.onDone();
    }

    processPendingMode();
  }

  function levelRoll(opts = {}) {
    if (!active && ctx.mode !== 'fly') return;
    const dur = opts.duration || LEVEL_DURATION;
    isLeveling = true;
    levelStartRoll = roll;
    levelTimer = 0;
    levelDuration = dur;
    levelOnDone = opts.onDone || null;
    ctx.mode = 'leveling_for_preset';
  }

  function setPendingMode(m) {
    pendingMode = m;
  }

  function isInputActive() {
    return (
      keys.forward ||
      keys.backward ||
      keys.left ||
      keys.right ||
      keys.up ||
      keys.down ||
      keys.run ||
      keys.rollLeft ||
      keys.rollRight ||
      isDragging ||
      isLeveling ||
      isSettling
    );
  }

  function requestMode(targetMode) {
    if (targetMode === 'fly') {
      if (active || ctx.mode === 'fly') {
        // Clicking active fly segment requests orbit
        exit({ settle: true });
        return;
      }
      const walkMode = ctx.player?.getMode ? ctx.player.getMode() : null;
      if (ctx.mode === 'walk' || walkMode === 'walk') {
        pendingMode = 'fly';
        if (ctx.player && typeof ctx.player.startOrbitMode === 'function') {
          ctx.player.startOrbitMode();
        }
        return;
      }
      if (ctx.mode === 'tween_to_orbit' || ctx.mode === 'tween_to_walk') {
        pendingMode = 'fly';
        return;
      }
      if (isSettling || isLeveling) {
        pendingMode = 'fly';
        settleOpts = null;
        levelOnDone = null;
        return;
      }
      enter();
    } else if (targetMode === 'walk') {
      const walkMode = ctx.player?.getMode ? ctx.player.getMode() : null;
      const isWalk = ctx.mode === 'walk' || walkMode === 'walk';
      if (isWalk) {
        // Clicking active walk segment requests orbit
        if (ctx.player && typeof ctx.player.startOrbitMode === 'function') {
          ctx.player.startOrbitMode();
        }
        return;
      }
      if (active || ctx.mode === 'fly') {
        exit({
          settle: true,
          onDone: () => {
            if (ctx.player && typeof ctx.player.startWalkMode === 'function') {
              ctx.player.startWalkMode();
            }
          }
        });
        return;
      }
      if (isSettling || isLeveling) {
        pendingMode = 'walk';
        settleOpts = null;
        levelOnDone = null;
        return;
      }
      if (ctx.mode === 'tween_to_orbit') {
        pendingMode = 'walk';
        return;
      }
      if (ctx.player && typeof ctx.player.startWalkMode === 'function') {
        ctx.player.startWalkMode();
      }
    } else if (targetMode === 'orbit') {
      if (active || ctx.mode === 'fly') {
        exit({ settle: true });
        return;
      }
      const walkMode = ctx.player?.getMode ? ctx.player.getMode() : null;
      if (ctx.mode === 'walk' || walkMode === 'walk') {
        if (ctx.player && typeof ctx.player.startOrbitMode === 'function') {
          ctx.player.startOrbitMode();
        }
        return;
      }
      if (isSettling || isLeveling || ctx.mode === 'tween_to_walk') {
        pendingMode = 'orbit';
        settleOpts = null;
        levelOnDone = null;
        return;
      }
    }
  }

  function requestWalk() {
    requestMode('walk');
  }

  function update(dtReal) {
    const dt = Math.min(dtReal || 0.016, 0.05);

    // Guard: cutscene running while fly active exits immediately
    if (
      ctx.cutscene &&
      typeof ctx.cutscene.getState === 'function' &&
      ctx.cutscene.getState() === 'running'
    ) {
      if (active || ctx.mode === 'fly' || isSettling || isLeveling) {
        exit({ settle: false });
        return;
      }
    }

    // Check queued mode transitions & clear stale pendingMode on arrival
    if (pendingMode) {
      const walkMode = ctx.player?.getMode ? ctx.player.getMode() : null;
      if (pendingMode === 'walk' && (ctx.mode === 'walk' || walkMode === 'walk')) {
        pendingMode = null;
      } else if (pendingMode === 'fly' && active) {
        pendingMode = null;
      } else if (
        !active &&
        !isSettling &&
        !isLeveling &&
        (ctx.mode === 'orbit' || walkMode === 'orbit') &&
        !ctx.isWalkMode &&
        walkMode !== 'tween_to_orbit' &&
        walkMode !== 'tween_to_walk'
      ) {
        if (pendingMode === 'orbit') {
          pendingMode = null;
        } else {
          processPendingMode();
        }
      }
    }

    // 1. Settle animation (exit({ settle: true }))
    if (isSettling) {
      settleTimer += dt;
      const p = Math.min(1.0, settleTimer / SETTLE_DURATION);
      const ease = 1 - Math.pow(1 - p, 3);
      roll = THREE.MathUtils.lerp(settleStartRoll, 0, ease);
      pitch = THREE.MathUtils.lerp(settleStartPitch, settleTargetPitch, ease);

      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitch, yaw, roll, 'YXZ');
      camera.up.set(0, 1, 0);
      ctx.pacing?.markActive?.();

      if (p >= 1.0 || settleTimer >= SETTLE_DURATION - 1e-4) {
        isSettling = false;
        active = false;
        roll = 0;
        pitch = settleTargetPitch;

        _vForward
          .set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
          .normalize();
        const minD = controls?.minDistance || 0.6;
        const maxD = controls?.maxDistance || 55;
        const D = Math.max(minD, Math.min(maxD, 5.0));

        if (controls) {
          controls.target.copy(camera.position).addScaledVector(_vForward, D);
          if (controls.target.y > camera.position.y) {
            controls.target.y = camera.position.y;
          }
        }

        camera.rotation.order = savedRotationOrder || 'XYZ';
        camera.rotation.set(pitch, yaw, 0, savedRotationOrder || 'XYZ');
        camera.up.set(0, 1, 0);

        if (controls && !isDisposing) {
          controls.enabled = true;
          _posBefore.copy(camera.position);
          try {
            controls.update();
          } catch {
            // guard
          }
          const diff = camera.position.distanceTo(_posBefore);
          if (diff >= 0.01) {
            console.warn(
              `[FreeCam] Settle camera position shifted by ${diff.toFixed(4)}m (exceeds 0.01m threshold)`
            );
          }
        }

        ctx.mode = 'orbit';

        const cb = settleOpts?.onDone;
        settleOpts = null;
        if (typeof cb === 'function') {
          cb();
        }

        processPendingMode();
      }
      return;
    }

    // 2. Level roll animation for preset transition
    if (isLeveling) {
      levelTimer += dt;
      const p = Math.min(1.0, levelTimer / levelDuration);
      const ease = 1 - Math.pow(1 - p, 3);
      roll = THREE.MathUtils.lerp(levelStartRoll, 0, ease);

      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitch, yaw, roll, 'YXZ');
      camera.up.set(0, 1, 0);
      ctx.pacing?.markActive?.();

      if (p >= 1.0 || levelTimer >= levelDuration - 1e-4) {
        roll = 0;
        isLeveling = false;
        const cb = levelOnDone;
        levelOnDone = null;
        if (typeof cb === 'function') {
          cb();
        } else if (ctx.mode === 'leveling_for_preset') {
          exit({ settle: false });
        }
      }
      return;
    }

    if (!active) return;

    // 3. Roll integration via keyboard
    if (keys.rollLeft) {
      roll += ROLL_SPEED * dt;
      isLeveling = false;
    } else if (keys.rollRight) {
      roll -= ROLL_SPEED * dt;
      isLeveling = false;
    }
    roll = Math.max(-MAX_ROLL, Math.min(MAX_ROLL, roll));

    // 4. Camera orientation
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, roll, 'YXZ');
    camera.up.set(0, 1, 0);

    // 5. Coordinate vectors
    // Forward: full 3D view direction ignoring roll
    _vForward
      .set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
      .normalize();

    // Right: horizontal plane (cos yaw, 0, -sin yaw)
    _vRight.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();

    // Target movement direction
    _vMove.set(0, 0, 0);
    if (keys.forward) _vMove.add(_vForward);
    if (keys.backward) _vMove.sub(_vForward);
    if (keys.right) _vMove.add(_vRight);
    if (keys.left) _vMove.sub(_vRight);
    if (keys.up) _vMove.add(_vUp);
    if (keys.down) _vMove.sub(_vUp);

    const hasInput = _vMove.lengthSq() > 0;
    const currentSpeed = baseSpeed * (keys.run ? SHIFT_MULTIPLIER : 1.0);

    if (hasInput) {
      _vMove.normalize().multiplyScalar(currentSpeed);
      ctx.pacing?.markActive?.();
    }

    if (isDragging || keys.rollLeft || keys.rollRight || isLeveling || isSettling) {
      ctx.pacing?.markActive?.();
    }

    // Velocity exponential smoothing: v += (target - v) * (1 - exp(-10 * dt))
    const blend = 1 - Math.exp(-VELOCITY_SMOOTH_FACTOR * dt);
    velocity.lerp(_vMove, blend);
    if (!hasInput && velocity.lengthSq() < 0.0001) {
      velocity.set(0, 0, 0);
    }

    // 6. Position integration
    camera.position.addScaledVector(velocity, dt);

    // 7. Bounds clamping & velocity component zeroing
    if (camera.position.x < BOUND_MIN_X) {
      camera.position.x = BOUND_MIN_X;
      if (velocity.x < 0) velocity.x = 0;
    } else if (camera.position.x > BOUND_MAX_X) {
      camera.position.x = BOUND_MAX_X;
      if (velocity.x > 0) velocity.x = 0;
    }

    if (camera.position.y < BOUND_MIN_Y) {
      camera.position.y = BOUND_MIN_Y;
      if (velocity.y < 0) velocity.y = 0;
    } else if (camera.position.y > BOUND_MAX_Y) {
      camera.position.y = BOUND_MAX_Y;
      if (velocity.y > 0) velocity.y = 0;
    }

    if (camera.position.z < BOUND_MIN_Z) {
      camera.position.z = BOUND_MIN_Z;
      if (velocity.z < 0) velocity.z = 0;
    } else if (camera.position.z > BOUND_MAX_Z) {
      camera.position.z = BOUND_MAX_Z;
      if (velocity.z > 0) velocity.z = 0;
    }
  }

  function dispose() {
    isDisposing = true;
    pendingMode = null;
    settleOpts = null;
    levelOnDone = null;
    exit({ settle: false });
    detachActiveListeners();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onGlobalKeyDown);
    }
    const uIdx = ctx.updaters.indexOf(update);
    if (uIdx !== -1) {
      ctx.updaters.splice(uIdx, 1);
    }
    if (ctx.requestMode === requestMode) {
      delete ctx.requestMode;
    }
    delete ctx.freecam;
  }

  function setPose(x, y, z, newYaw, newPitch, newRoll = 0) {
    if (typeof x === 'object' && x !== null) {
      const opts = x;
      if (opts.position) {
        camera.position.set(opts.position.x ?? camera.position.x, opts.position.y ?? camera.position.y, opts.position.z ?? camera.position.z);
      } else if (opts.x !== undefined && opts.y !== undefined && opts.z !== undefined) {
        camera.position.set(opts.x, opts.y, opts.z);
      }
      if (opts.yaw !== undefined) yaw = opts.yaw;
      if (opts.pitch !== undefined) pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, opts.pitch));
      if (opts.roll !== undefined) roll = Math.max(-MAX_ROLL, Math.min(MAX_ROLL, opts.roll));
    } else {
      if (x !== undefined && y !== undefined && z !== undefined) {
        camera.position.set(x, y, z);
      }
      if (newYaw !== undefined) yaw = newYaw;
      if (newPitch !== undefined) pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, newPitch));
      if (newRoll !== undefined) roll = Math.max(-MAX_ROLL, Math.min(MAX_ROLL, newRoll));
    }
    velocity.set(0, 0, 0);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitch, yaw, roll, 'YXZ');
    camera.up.set(0, 1, 0);
  }

  function getPose() {
    _vForward.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).normalize();
    return {
      position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      viewDirection: { x: _vForward.x, y: _vForward.y, z: _vForward.z },
      yaw,
      pitch,
      roll,
      mode: ctx.mode
    };
  }

  // Register frame updater and disposer
  ctx.addUpdater(update);
  ctx.addDisposer(dispose);

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onGlobalKeyDown);
  }

  const freecamApi = {
    isActive: () => active,
    enter,
    exit,
    update,
    dispose,
    getSpeed: () => baseSpeed,
    getRoll: () => roll,
    levelRoll,
    requestMode,
    requestWalk,
    setPendingMode,
    isInputActive,
    pressKey: (code) => {
      onKeyDownActive({ code, preventDefault() {} });
    },
    setPose,
    getPose
  };

  ctx.freecam = freecamApi;
  ctx.requestMode = requestMode;
  return freecamApi;
}
