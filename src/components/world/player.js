import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

// Module-level reusable vectors (Zero per-frame allocations)
const _vForward = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vMove = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vLookTarget = new THREE.Vector3();
const _vStartLook = new THREE.Vector3();
const _vEndLook = new THREE.Vector3();
const _vStartPos = new THREE.Vector3();
const _vEndPos = new THREE.Vector3();

// Config constants
const EYE_HEIGHT = 1.65;
const WALK_SPEED = 2.2;
const RUN_SPEED = 4.5;
const PLAYER_RADIUS = 0.3;
const WORLD_RADIUS = 140;
const TWEEN_DURATION = 0.8;
const FOV_WALK = 70;
const BOB_AMP = 0.02;
const MOUSE_SENSITIVITY = 0.0022;
const MAX_PITCH = Math.PI * 0.5 - 0.05;

// Sidewalk spawn position in front of shop facing the entrance
const SPAWN_POS = new THREE.Vector3(1.5, EYE_HEIGHT, 1.75);
const SPAWN_TARGET = new THREE.Vector3(1.5, EYE_HEIGHT, -2.25);

export function setupPlayer(ctx) {
  const { camera, scene, controls, root, renderer } = ctx;

  // State
  let mode = 'orbit'; // 'orbit' | 'tween_to_walk' | 'walk' | 'tween_to_orbit'

  // Expose player position and mode
  ctx.player = {
    position: camera.position,
    getMode: () => mode,
    radius: PLAYER_RADIUS,
    startWalkMode: () => startWalkMode(),
    startOrbitMode: () => startOrbitMode(),
    toggleMode: () => toggleMode()
  };

  // Fallback collider helpers if not on ctx
  if (!ctx.addBoxCollider) {
    ctx.addBoxCollider = function (boundsOrMesh, extra = {}) {
      let minX, maxX, minZ, maxZ;
      if (boundsOrMesh && boundsOrMesh.isObject3D) {
        boundsOrMesh.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(boundsOrMesh);
        minX = box.min.x;
        maxX = box.max.x;
        minZ = box.min.z;
        maxZ = box.max.z;
      } else if (boundsOrMesh && boundsOrMesh.min && boundsOrMesh.max) {
        minX = boundsOrMesh.min.x;
        maxX = boundsOrMesh.max.x;
        minZ = boundsOrMesh.min.z;
        maxZ = boundsOrMesh.max.z;
      } else if (boundsOrMesh) {
        minX = boundsOrMesh.minX;
        maxX = boundsOrMesh.maxX;
        minZ = boundsOrMesh.minZ;
        maxZ = boundsOrMesh.maxZ;
      }
      const collider = { type: 'box', minX, maxX, minZ, maxZ, ...extra };
      ctx.colliders.push(collider);
      return collider;
    };
  }

  if (!ctx.addCircleCollider) {
    ctx.addCircleCollider = function (x, z, r, extra = {}) {
      const collider = { type: 'circle', x, z, r, ...extra };
      ctx.colliders.push(collider);
      return collider;
    };
  }

  // Fallback defaults if colliders array is empty (e.g. standalone test)
  if (!ctx.colliders || ctx.colliders.length === 0) {
    ctx.colliders = ctx.colliders || [];
    // Shop walls
    ctx.addBoxCollider({ minX: -3.59, maxX: -3.41, minZ: -2.42 - 2.25, maxZ: 2.60 - 2.25 }); // Left wall
    ctx.addBoxCollider({ minX: -3.59, maxX: 3.59, minZ: -2.59 - 2.25, maxZ: -2.41 - 2.25 }); // Back wall
    ctx.addBoxCollider({ minX: 3.41, maxX: 3.59, minZ: -2.42 - 2.25, maxZ: 2.60 - 2.25 }); // Right wall
    // Pillars
    [-3.5, 0.95, 3.5].forEach((px) => {
      ctx.addBoxCollider({ minX: px - 0.11, maxX: px + 0.11, minZ: 2.39 - 2.25, maxZ: 2.61 - 2.25 });
    });
    // Counters
    ctx.addBoxCollider({ minX: -3.4, maxX: -1.1, minZ: 1.76 - 2.25, maxZ: 2.54 - 2.25 }); // Front kiosk
    ctx.addBoxCollider({ minX: -1.1, maxX: 0.86, minZ: 1.76 - 2.25, maxZ: 2.54 - 2.25 }); // Pastry display
    ctx.addBoxCollider({ minX: 0.44, maxX: 1.00, minZ: 0.33 - 2.25, maxZ: 1.75 - 2.25 }); // L-return
    ctx.addBoxCollider({ minX: 0.67, maxX: 0.77, minZ: -0.58 - 2.25, maxZ: 0.33 - 2.25 }, { isGate: true }); // Gate
    ctx.addBoxCollider({ minX: 0.44, maxX: 1.00, minZ: -1.64 - 2.25, maxZ: -0.58 - 2.25 }); // Rear connector
    ctx.addBoxCollider({ minX: -3.41, maxX: -2.55, minZ: -2.10 - 2.25, maxZ: 1.70 - 2.25 }); // Left work counter
    ctx.addBoxCollider({ minX: -2.60, maxX: 1.00, minZ: -2.39 - 2.25, maxZ: -1.61 - 2.25 }); // Back prep counter
    ctx.addBoxCollider({ minX: 2.84, maxX: 3.40, minZ: -1.55 - 2.25, maxZ: 1.85 - 2.25 }); // Right nook shelf
    ctx.addBoxCollider({ minX: 1.45, maxX: 2.85, minZ: -2.41 - 2.25, maxZ: -1.95 - 2.25 }); // Back nook shelf
    // Stools & Characters
    ctx.addCircleCollider(2.68, -1.25 - 2.25, 0.22);
    ctx.addCircleCollider(2.68, -0.55 - 2.25, 0.22);
    ctx.addCircleCollider(2.68, 0.15 - 2.25, 0.35); // Girl
    ctx.addCircleCollider(2.68, 0.92 - 2.25, 0.35); // Boy
    // Median
    ctx.addBoxCollider({ minX: -160, maxX: 160, minZ: 14.075, maxZ: 14.925 }, { isJumpable: true, jumpClearance: 0.2 });
  }

  // State
  let isLocked = false;
  let isDragging = false;
  let dragDist = 0;
  let lastMouseX = 0;
  let lastMouseY = 0;
  let isPointerLockRequested = false;
  let tweenTime = 0;
  let bobTimer = 0;
  let stepTimer = 0;
  let currentBob = 0;
  let savedOrbitFov = camera.fov || 45;
  let savedOrbitRotationOrder = camera.rotation.order;

  const savedOrbitPos = new THREE.Vector3();
  const savedOrbitTarget = new THREE.Vector3();
  const velocity = new THREE.Vector3();

  // PointerLockControls
  const pointerControls = new PointerLockControls(camera, renderer.domElement);
  // Clamp pitch so camera cannot flip: ~87 deg up and down
  pointerControls.minPolarAngle = 0.05;
  pointerControls.maxPolarAngle = Math.PI - 0.05;

  // Active key state
  const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    run: false,
    jump: false
  };

  // Jump action physics
  const JUMP_SPEED = 4.8;
  const GRAVITY = -14.0;
  let verticalVelocity = 0;
  let jumpOffset = 0;
  let isGrounded = true;

  function clearKeys() {
    keys.forward = false;
    keys.backward = false;
    keys.left = false;
    keys.right = false;
    keys.run = false;
    keys.jump = false;
    verticalVelocity = 0;
    jumpOffset = 0;
    isGrounded = true;
    velocity.set(0, 0, 0);
  }

  function setDragging(dragging) {
    isDragging = dragging;
    if (dragging) {
      root.classList.add('is-dragging');
    } else {
      root.classList.remove('is-dragging');
    }
  }

  // 1. INJECT SCOPED CSS
  const style = document.createElement('style');
  style.textContent = `
    .env3d-root.walk-unlocked canvas {
      cursor: grab;
    }
    .env3d-root.walk-unlocked.is-dragging canvas {
      cursor: grabbing;
    }
    .env3d-root.walk-locked canvas {
      cursor: none;
    }
    .env3d-root .hud-btn-mode {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 9999px;
      padding: 10px 18px;
      color: #fed7aa;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.4px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      order: -1;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn-mode:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(249, 115, 22, 0.38) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(255, 255, 255, 0.30);
      color: #ffffff;
      transform: translateY(-2px);
      box-shadow: 0 18px 44px -8px rgba(0, 2, 14, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -9px 14px -6px rgba(249, 115, 22, 0.55);
      filter: brightness(1.12);
    }
    .env3d-root .hud-btn-mode.active,
    .env3d-root .hud-btn-mode.is-walking {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.60) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(253, 186, 116, 0.70);
      color: #ffffff;
      box-shadow: 0 16px 40px -6px rgba(234, 88, 12, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -9px 14px -6px rgba(255, 237, 213, 0.70);
      filter: brightness(1.08);
    }
    .env3d-root .hud-walk-hint {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      z-index: 15;
      pointer-events: none;
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.2s ease, visibility 0.2s ease;
    }
    .env3d-root .hud-walk-hint.visible {
      opacity: 1;
      visibility: visible;
    }
    .env3d-root .hud-walk-hint-box {
      background: rgba(2, 26, 84, 0.35);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 16px;
      padding: 14px 24px;
      color: #fed7aa;
      font-family: 'Segoe UI', system-ui, sans-serif;
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.3px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.25);
      display: flex;
      align-items: center;
      gap: 12px;
      text-align: center;
      white-space: nowrap;
      max-width: min(92vw, 760px);
    }
    @media (max-width: 720px) {
      .env3d-root .hud-walk-hint-box {
        white-space: normal;
        font-size: 12px;
        padding: 10px 16px;
        flex-direction: column;
        gap: 6px;
      }
    }
    .env3d-root .hud-walk-hint-icon {
      font-size: 20px;
    }
  `;
  document.head.appendChild(style);

  // 2. HUD TOGGLE BUTTON "Walk"
  const hudContainer = ctx.hudModeContainer || ctx.hudControls || root;
  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'hud-btn hud-btn-mode hud-segment-walk';
  toggleBtn.setAttribute('title', 'Toggle First-Person Walk Camera');
  toggleBtn.setAttribute('aria-label', 'Walk');
  toggleBtn.innerHTML = '<span class="hud-mode-icon">🚶</span> <span class="hud-mode-label">Walk</span>';
  if (!toggleBtn.firstChild) {
    toggleBtn.textContent = '🚶 Walk';
  }

  hudContainer.appendChild(toggleBtn);
  if (ctx.player) {
    ctx.player.toggleBtn = toggleBtn;
  }
  ctx.btnWalk = toggleBtn;

  // 3. HINT OVERLAY
  const hintOverlay = document.createElement('div');
  hintOverlay.className = 'hud-walk-hint';
  hintOverlay.innerHTML = `
    <div class="hud-walk-hint-box">
      <span class="hud-walk-hint-icon">🚶</span>
      <span style="white-space: nowrap;">Click to look around, WASD to move, Shift to run, ESC for menu</span>
      <span style="opacity: 0.85; margin-left: 6px; white-space: nowrap;">• Space to jump</span>
    </div>
  `;
  root.appendChild(hintOverlay);

  function updateHintVisibility() {
    if (mode === 'walk' && ctx.mode !== 'fly' && !ctx.freecam?.isActive?.()) {
      if (!isLocked) {
        hintOverlay.classList.add('visible');
        root.classList.add('walk-unlocked');
        root.classList.remove('walk-locked');
      } else {
        hintOverlay.classList.remove('visible');
        root.classList.add('walk-locked');
        root.classList.remove('walk-unlocked');
      }
    } else {
      hintOverlay.classList.remove('visible');
      root.classList.remove('walk-unlocked', 'walk-locked', 'is-dragging');
    }
  }

  // 4. TRANSITIONS & MODE SWITCHING
  function isOverlayOrModalOpen() {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
    if (document.querySelector('.interactive-photo-overlay')) return true;
    if (document.querySelector('.ilu-centered-overlay')) return true;
    if (document.querySelector('.pin-digit')) return true;
    if (document.querySelector('[role="dialog"]') || document.querySelector('[aria-modal="true"]')) return true;
    return false;
  }

  function startWalkMode() {
    if (ctx.cutscene?.getState?.() === 'running') return;
    if (isOverlayOrModalOpen()) return;
    if (ctx.introRunning && typeof ctx.finishIntro === 'function') {
      ctx.finishIntro();
    }
    if (ctx.freecam?.isActive?.() || ctx.mode === 'fly') {
      ctx.freecam.exit({
        settle: true,
        onDone: () => {
          startWalkMode();
        }
      });
      return;
    }
    if (ctx.mode === 'settling_to_orbit' || ctx.mode === 'leveling_for_preset') {
      if (typeof ctx.freecam?.setPendingMode === 'function') {
        ctx.freecam.setPendingMode('walk');
      }
      return;
    }
    if (ctx.freecam?.isActive?.()) {
      // Last-resort fallback
      ctx.freecam.exit({ settle: false });
    }
    if (mode !== 'orbit') return;
    mode = 'tween_to_walk';
    ctx.mode = 'tween_to_walk';
    clearKeys();
    setDragging(false);

    ctx.isWalkMode = true;
    if (ctx.roadUniforms) ctx.roadUniforms.uWalkMode.value = 1.0;
    if (ctx.roadMat) {
      ctx.roadMat.envMapIntensity = 0.0;
      ctx.roadMat.metalness = 0.0;
    }

    if (ctx.cancelPresetTransition) {
      ctx.cancelPresetTransition();
    }

    savedOrbitPos.copy(camera.position);
    savedOrbitTarget.copy(controls.target);
    savedOrbitFov = camera.fov;
    savedOrbitRotationOrder = camera.rotation.order;

    controls.enabled = false;
    toggleBtn.classList.add('active', 'is-walking');
    toggleBtn.innerHTML = '<span class="hud-mode-icon">🚶</span> <span class="hud-mode-label">Walk</span>';
    if (!toggleBtn.firstChild) {
      toggleBtn.textContent = '🚶 Walk';
    }

    if (ctx.hudControls) {
      ctx.hudControls.classList.add('is-walking');
    }

    _vStartPos.copy(camera.position);
    _vEndPos.copy(SPAWN_POS);
    _vStartLook.copy(controls.target);
    _vEndLook.copy(SPAWN_TARGET);
    tweenTime = 0;
  }

  function startOrbitMode() {
    if (mode !== 'walk') return;
    mode = 'tween_to_orbit';
    ctx.mode = 'tween_to_orbit';
    clearKeys();
    setDragging(false);

    ctx.isWalkMode = false;
    if (ctx.roadUniforms) ctx.roadUniforms.uWalkMode.value = 0.0;
    if (ctx.roadMat) {
      ctx.roadMat.envMapIntensity = 0.06;
      ctx.roadMat.metalness = 0.04;
    }

    if (pointerControls.isLocked) {
      pointerControls.unlock();
    }
    updateHintVisibility();

    toggleBtn.classList.remove('active', 'is-walking');
    toggleBtn.innerHTML = '<span class="hud-mode-icon">🚶</span> <span class="hud-mode-label">Walk</span>';
    if (!toggleBtn.firstChild) {
      toggleBtn.textContent = '🚶 Walk';
    }
    if (ctx.hudControls) {
      ctx.hudControls.classList.remove('is-walking');
    }

    _vStartPos.copy(camera.position);
    _vEndPos.copy(savedOrbitPos);

    camera.getWorldDirection(_vDir);
    _vStartLook.copy(camera.position).addScaledVector(_vDir, 5.0);
    _vEndLook.copy(savedOrbitTarget);
    tweenTime = 0;
  }

  function toggleMode() {
    if (typeof toggleBtn.blur === 'function') {
      toggleBtn.blur();
    }
    if (typeof ctx.requestMode === 'function') {
      const isWalk = mode === 'walk' || ctx.mode === 'walk';
      ctx.requestMode(isWalk ? 'orbit' : 'walk');
      return;
    }
    if (mode === 'orbit') {
      startWalkMode();
    } else if (mode === 'walk') {
      startOrbitMode();
    }
  }

  toggleBtn.addEventListener('click', toggleMode);

  // 5. MOUSE LOOK & POINTER LOCK
  let pointerLockTimeout = null;

  function isInteractiveHit(e) {
    if (!e || !ctx.interactive?.hitTest || !renderer?.domElement) return false;
    const rect = renderer.domElement.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    if (typeof e.clientX !== 'number' || typeof e.clientY !== 'number') return false;
    const rc = new THREE.Raycaster();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    rc.setFromCamera(ndc, camera);
    return Boolean(ctx.interactive.hitTest(rc));
  }

  function requestLock() {
    if (mode === 'walk' && !isLocked && !isPointerLockRequested) {
      isPointerLockRequested = true;
      try {
        pointerControls.lock();
      } catch (err) {
        console.warn('Pointer lock request failed:', err);
      }
      if (pointerLockTimeout !== null) clearTimeout(pointerLockTimeout);
      pointerLockTimeout = setTimeout(() => {
        pointerLockTimeout = null;
        isPointerLockRequested = false;
      }, 500);
    }
  }

  const onPointerDown = (e) => {
    if (mode !== 'walk') return;
    if (e.type === 'mousedown' && typeof window !== 'undefined' && window.PointerEvent) return;
    if (e.button !== undefined && e.button !== 0) return;
    setDragging(true);
    dragDist = 0;
    lastMouseX = e.clientX ?? 0;
    lastMouseY = e.clientY ?? 0;
    e.preventDefault?.();
  };

  const onPointerMove = (e) => {
    if (mode !== 'walk') return;
    if (e.type === 'mousemove' && typeof window !== 'undefined' && window.PointerEvent) return;

    // When locked, PointerLockControls handles mouse movement.
    // When unlocked, holding and dragging smoothly rotates the camera view.
    if (!isLocked && isDragging) {
      const clientX = e.clientX ?? 0;
      const clientY = e.clientY ?? 0;
      const dx = clientX - lastMouseX;
      const dy = clientY - lastMouseY;
      dragDist += Math.hypot(dx, dy);
      lastMouseX = clientX;
      lastMouseY = clientY;

      camera.rotation.order = 'YXZ';
      camera.rotation.y -= dx * MOUSE_SENSITIVITY;
      camera.rotation.x -= dy * MOUSE_SENSITIVITY;
      camera.rotation.x = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.rotation.x));
      camera.rotation.z = 0;
    }
  };

  const onPointerUp = (e) => {
    if (mode !== 'walk') return;
    if (e && e.type === 'mouseup' && typeof window !== 'undefined' && window.PointerEvent) return;
    if (isDragging) {
      // If it was a clean click without significant drag, activate pointer lock
      if (dragDist < 5 && !isLocked && !isOverlayOrModalOpen() && ctx.cutscene?.getState?.() !== 'running' && !isInteractiveHit(e)) {
        requestLock();
      }
      setDragging(false);
    }
  };

  const onCanvasClick = (e) => {
    if (mode === 'walk' && !isLocked && dragDist < 5) {
      if (isOverlayOrModalOpen() || ctx.cutscene?.getState?.() === 'running') return;
      if (isInteractiveHit(e)) return;
      requestLock();
    }
  };

  const onContextMenu = (e) => {
    if (mode === 'walk') {
      e.preventDefault?.();
    }
  };

  const onDragStart = (e) => {
    if (mode === 'walk') {
      e.preventDefault?.();
    }
  };

  const onLock = () => {
    isLocked = true;
    isPointerLockRequested = false;
    setDragging(false);
    clearKeys();
    updateHintVisibility();
  };

  const onUnlock = () => {
    isLocked = false;
    isPointerLockRequested = false;
    setDragging(false);
    clearKeys();
    updateHintVisibility();
  };

  pointerControls.addEventListener('lock', onLock);
  pointerControls.addEventListener('unlock', onUnlock);

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('mousedown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('mouseup', onPointerUp);
  renderer.domElement.addEventListener('click', onCanvasClick);
  renderer.domElement.addEventListener('contextmenu', onContextMenu);
  renderer.domElement.addEventListener('dragstart', onDragStart);

  // 6. KEYBOARD EVENT LISTENERS
  const onKeyDown = (e) => {
    if (mode !== 'walk') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target;
    if (target) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    }

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.forward = true;
        e.preventDefault?.();
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.backward = true;
        e.preventDefault?.();
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = true;
        e.preventDefault?.();
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = true;
        e.preventDefault?.();
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        keys.run = true;
        break;
      case 'Space':
        keys.jump = true;
        e.preventDefault?.();
        break;
    }
  };

  const onKeyUp = (e) => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        keys.run = false;
        break;
      case 'Space':
        keys.jump = false;
        break;
    }
  };

  const onBlur = () => {
    clearKeys();
    setDragging(false);
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      clearKeys();
      setDragging(false);
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  // 7. COLLISION RESOLUTION (PER AXIS SLIDING, ZERO STICKING, EARLY-OUT BY DISTANCE)
  function resolveAxisCollision(candidateCoord, fixedCoord, movingAxis, oldCoord, jumpOffset = 0) {
    let resolved = candidateCoord;
    const r = PLAYER_RADIUS;
    const colliders = ctx.colliders;
    const numColliders = colliders.length;

    for (let i = 0; i < numColliders; i++) {
      const c = colliders[i];

      // Gate flap is walkable when opened
      if (c.isGate && ctx.isGateOpen) {
        continue;
      }

      // Jump over small obstacles (road divider median, low fences/curbs)
      const isDivider = (c.minZ >= 14.0 && c.maxZ <= 15.0 && (c.maxX - c.minX) > 20);
      const isLowFence = c.isFence || (c.minZ >= 30.4 && c.maxZ <= 46.0 && c.minX >= 16.5 && c.maxX <= 42.5);
      if (c.isJumpable || isDivider || isLowFence) {
        const requiredJump = c.jumpClearance !== undefined ? c.jumpClearance : (isDivider ? 0.2 : 0.4);
        if (jumpOffset >= requiredJump) {
          continue;
        }
      }

      if (c.type === 'box') {
        const halfW = (c.maxX - c.minX) * 0.5;
        const halfD = (c.maxZ - c.minZ) * 0.5;
        const midX = c.minX + halfW;
        const midZ = c.minZ + halfD;

        if (movingAxis === 'x') {
          const candidateX = resolved;
          const fixedZ = fixedCoord;

          // Fast distance early-out
          if (Math.abs(candidateX - midX) > halfW + r + 1.0 || Math.abs(fixedZ - midZ) > halfD + r + 1.0) {
            continue;
          }

          if (fixedZ >= c.minZ && fixedZ <= c.maxZ) {
            // Inside box Z-span: simple X barrier [minX - r, maxX + r]
            if (oldCoord <= c.minX) {
              resolved = Math.min(resolved, c.minX - r);
            } else if (oldCoord >= c.maxX) {
              resolved = Math.max(resolved, c.maxX + r);
            }
          } else if (fixedZ > c.maxZ && fixedZ < c.maxZ + r) {
            // Near +Z corner: quarter circle check
            const dz = fixedZ - c.maxZ;
            const allowedDx = Math.sqrt(Math.max(0, r * r - dz * dz));
            if (oldCoord <= c.minX) {
              resolved = Math.min(resolved, c.minX - allowedDx);
            } else if (oldCoord >= c.maxX) {
              resolved = Math.max(resolved, c.maxX + allowedDx);
            }
          } else if (fixedZ < c.minZ && fixedZ > c.minZ - r) {
            // Near -Z corner: quarter circle check
            const dz = c.minZ - fixedZ;
            const allowedDx = Math.sqrt(Math.max(0, r * r - dz * dz));
            if (oldCoord <= c.minX) {
              resolved = Math.min(resolved, c.minX - allowedDx);
            } else if (oldCoord >= c.maxX) {
              resolved = Math.max(resolved, c.maxX + allowedDx);
            }
          }
        } else {
          // movingAxis === 'z'
          const candidateZ = resolved;
          const fixedX = fixedCoord;

          // Fast distance early-out
          if (Math.abs(fixedX - midX) > halfW + r + 1.0 || Math.abs(candidateZ - midZ) > halfD + r + 1.0) {
            continue;
          }

          if (fixedX >= c.minX && fixedX <= c.maxX) {
            // Inside box X-span: simple Z barrier [minZ - r, maxZ + r]
            if (oldCoord <= c.minZ) {
              resolved = Math.min(resolved, c.minZ - r);
            } else if (oldCoord >= c.maxZ) {
              resolved = Math.max(resolved, c.maxZ + r);
            }
          } else if (fixedX > c.maxX && fixedX < c.maxX + r) {
            // Near +X corner: quarter circle check
            const dx = fixedX - c.maxX;
            const allowedDz = Math.sqrt(Math.max(0, r * r - dx * dx));
            if (oldCoord <= c.minZ) {
              resolved = Math.min(resolved, c.minZ - allowedDz);
            } else if (oldCoord >= c.maxZ) {
              resolved = Math.max(resolved, c.maxZ + allowedDz);
            }
          } else if (fixedX < c.minX && fixedX > c.minX - r) {
            // Near -X corner: quarter circle check
            const dx = c.minX - fixedX;
            const allowedDz = Math.sqrt(Math.max(0, r * r - dx * dx));
            if (oldCoord <= c.minZ) {
              resolved = Math.min(resolved, c.minZ - allowedDz);
            } else if (oldCoord >= c.maxZ) {
              resolved = Math.max(resolved, c.maxZ + allowedDz);
            }
          }
        }
      } else if (c.type === 'circle') {
        const totalR = c.r + r;

        if (movingAxis === 'x') {
          const candidateX = resolved;
          const fixedZ = fixedCoord;

          // Fast distance early-out
          if (Math.abs(candidateX - c.x) > totalR + 1.0 || Math.abs(fixedZ - c.z) > totalR + 1.0) {
            continue;
          }

          const dz = Math.abs(fixedZ - c.z);
          if (dz < totalR) {
            const allowedDx = Math.sqrt(Math.max(0, totalR * totalR - dz * dz));
            if (oldCoord <= c.x) {
              resolved = Math.min(resolved, c.x - allowedDx);
            } else {
              resolved = Math.max(resolved, c.x + allowedDx);
            }
          }
        } else {
          // movingAxis === 'z'
          const candidateZ = resolved;
          const fixedX = fixedCoord;

          // Fast distance early-out
          if (Math.abs(fixedX - c.x) > totalR + 1.0 || Math.abs(candidateZ - c.z) > totalR + 1.0) {
            continue;
          }

          const dx = Math.abs(fixedX - c.x);
          if (dx < totalR) {
            const allowedDz = Math.sqrt(Math.max(0, totalR * totalR - dx * dx));
            if (oldCoord <= c.z) {
              resolved = Math.min(resolved, c.z - allowedDz);
            } else {
              resolved = Math.max(resolved, c.z + allowedDz);
            }
          }
        }
      }
    }

    return resolved;
  }

  // 8. DEBUG WIREFRAME HELPERS (URL ?colliders)
  const isDebugColliders =
    typeof window !== 'undefined' && window.location && window.location.search.includes('colliders');
  let debugCollidersGroup = null;

  if (isDebugColliders) {
    debugCollidersGroup = new THREE.Group();
    debugCollidersGroup.name = 'debugColliders';
    scene.add(debugCollidersGroup);

    const boxLineMat = new THREE.LineBasicMaterial({ color: 0x00ff88 });
    const gateLineMat = new THREE.LineBasicMaterial({ color: 0xfacc15 });
    const circleLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });

    const dynamicWires = [];
    const seenColliders = new Set();

    function addDebugWire(c) {
      if (!c || seenColliders.has(c)) return;
      seenColliders.add(c);
      if (c.type === 'box') {
        const bw = Math.max(0.01, c.maxX - c.minX);
        const bd = Math.max(0.01, c.maxZ - c.minZ);
        const bh = 1.8;
        const geo = new THREE.BoxGeometry(bw, bh, bd);
        const edges = new THREE.EdgesGeometry(geo);
        geo.dispose();
        const wire = new THREE.LineSegments(edges, c.isGate ? gateLineMat : boxLineMat);
        wire.position.set((c.minX + c.maxX) * 0.5, bh * 0.5, (c.minZ + c.maxZ) * 0.5);
        debugCollidersGroup.add(wire);
      } else if (c.type === 'circle') {
        const geo = new THREE.CylinderGeometry(c.r, c.r, 1.8, 24, 1, true);
        const edges = new THREE.EdgesGeometry(geo);
        geo.dispose();
        const wire = new THREE.LineSegments(edges, circleLineMat);
        wire.position.set(c.x, 0.9, c.z);
        wire.userData.collider = c;
        dynamicWires.push(wire);
        debugCollidersGroup.add(wire);
      }
    }

    ctx.colliders.forEach(addDebugWire);

    const debugUpdater = () => {
      if (ctx.colliders) {
        for (let i = 0; i < ctx.colliders.length; i++) {
          if (!seenColliders.has(ctx.colliders[i])) addDebugWire(ctx.colliders[i]);
        }
      }
      for (let i = 0; i < dynamicWires.length; i++) {
        const w = dynamicWires[i];
        const col = w.userData.collider;
        if (col) {
          w.position.x = col.x;
          w.position.z = col.z;
          w.visible = !col.disabled;
        }
      }
    };
    ctx.addUpdater(debugUpdater);

    ctx.addDisposer(() => {
      const uIdx = ctx.updaters.indexOf(debugUpdater);
      if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
      boxLineMat.dispose();
      gateLineMat.dispose();
      circleLineMat.dispose();
      debugCollidersGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      scene.remove(debugCollidersGroup);
    });
  }

  // 9. UPDATER (TWEEN, MOVEMENT, COLLISION, BOB, PITCH CLAMP)
  ctx.addUpdater((dt) => {
    // A. Tweening: Orbit -> Walk
    if (mode === 'tween_to_walk') {
      tweenTime += dt;
      const progress = Math.min(1.0, tweenTime / TWEEN_DURATION);
      const ease = 1 - Math.pow(1 - progress, 3);

      if (ctx.roadUniforms) ctx.roadUniforms.uWalkMode.value = ease;
      if (ctx.roadMat) {
        ctx.roadMat.envMapIntensity = (1.0 - ease) * 0.06;
        ctx.roadMat.metalness = (1.0 - ease) * 0.04;
      }

      camera.position.lerpVectors(_vStartPos, _vEndPos, ease);
      _vLookTarget.lerpVectors(_vStartLook, _vEndLook, ease);
      camera.lookAt(_vLookTarget);
      camera.fov = THREE.MathUtils.lerp(savedOrbitFov, FOV_WALK, ease);
      camera.updateProjectionMatrix();

      if (progress >= 1.0) {
        camera.position.copy(SPAWN_POS);
        camera.lookAt(SPAWN_TARGET);
        camera.rotation.order = 'YXZ';
        camera.rotation.z = 0;
        camera.fov = FOV_WALK;
        camera.updateProjectionMatrix();

        mode = 'walk';
        ctx.mode = 'walk';
        ctx.isWalkMode = true;
        if (ctx.roadUniforms) ctx.roadUniforms.uWalkMode.value = 1.0;
        if (ctx.roadMat) {
          ctx.roadMat.envMapIntensity = 0.0;
          ctx.roadMat.metalness = 0.0;
        }

        clearKeys();
        setDragging(false);
        updateHintVisibility();

        // Lighting check in walk mode: log camera position at spawn
        console.log(
          `[Walk Mode Spawn] Camera position: [${camera.position.x.toFixed(2)}, ${camera.position.y.toFixed(2)}, ${camera.position.z.toFixed(2)}], FOV: ${camera.fov}`
        );
      }
      return;
    }

    // B. Tweening: Walk -> Orbit
    if (mode === 'tween_to_orbit') {
      tweenTime += dt;
      const progress = Math.min(1.0, tweenTime / TWEEN_DURATION);
      const ease = 1 - Math.pow(1 - progress, 3);

      if (ctx.roadUniforms) ctx.roadUniforms.uWalkMode.value = 1.0 - ease;
      if (ctx.roadMat) {
        ctx.roadMat.envMapIntensity = ease * 0.06;
        ctx.roadMat.metalness = ease * 0.04;
      }

      camera.position.lerpVectors(_vStartPos, _vEndPos, ease);
      _vLookTarget.lerpVectors(_vStartLook, _vEndLook, ease);
      camera.lookAt(_vLookTarget);
      camera.fov = THREE.MathUtils.lerp(FOV_WALK, savedOrbitFov, ease);
      camera.updateProjectionMatrix();

      if (progress >= 1.0) {
        camera.position.copy(savedOrbitPos);
        controls.target.copy(savedOrbitTarget);
        camera.rotation.order = savedOrbitRotationOrder || 'XYZ';
        camera.fov = savedOrbitFov;
        camera.updateProjectionMatrix();

        controls.enabled = true;
        controls.update();

        mode = 'orbit';
        ctx.mode = 'orbit';
        ctx.isWalkMode = false;
        if (ctx.roadUniforms) ctx.roadUniforms.uWalkMode.value = 0.0;
        if (ctx.roadMat) {
          ctx.roadMat.envMapIntensity = 0.06;
          ctx.roadMat.metalness = 0.04;
        }

        clearKeys();
        setDragging(false);
        updateHintVisibility();

        if (ctx.hudControls) {
          ctx.hudControls.classList.remove('is-walking');
        }
      }
      return;
    }

    // C. Walk mode active
    if (mode === 'walk') {
      // 1. Calculate desired move vector in horizontal XZ plane
      let moveForward = 0;
      let moveRight = 0;

      if (keys.forward) moveForward += 1;
      if (keys.backward) moveForward -= 1;
      if (keys.right) moveRight += 1;
      if (keys.left) moveRight -= 1;

      camera.getWorldDirection(_vDir);
      _vForward.set(_vDir.x, 0, _vDir.z).normalize();
      _vRight.set(-_vForward.z, 0, _vForward.x).normalize();

      _vMove.set(0, 0, 0);
      if (moveForward !== 0) _vMove.addScaledVector(_vForward, moveForward);
      if (moveRight !== 0) _vMove.addScaledVector(_vRight, moveRight);

      const targetSpeed = keys.run ? RUN_SPEED : WALK_SPEED;
      if (_vMove.lengthSq() > 0) {
        _vMove.normalize().multiplyScalar(targetSpeed);
      }

      // 2. Smooth frame-rate independent acceleration & damping
      const isMovingInput = _vMove.lengthSq() > 0.001;
      const accelFactor = isMovingInput ? 1 - Math.exp(-dt * 12) : 1 - Math.exp(-dt * 10);
      velocity.lerp(_vMove, accelFactor);
      if (!isMovingInput && velocity.lengthSq() < 0.0001) {
        velocity.set(0, 0, 0);
      }

      // 3. Jump physics
      if (keys.jump && isGrounded) {
        verticalVelocity = JUMP_SPEED;
        isGrounded = false;
      }

      if (!isGrounded) {
        verticalVelocity += GRAVITY * dt;
        jumpOffset += verticalVelocity * dt;
        if (jumpOffset <= 0) {
          jumpOffset = 0;
          verticalVelocity = 0;
          isGrounded = true;
        }
      }

      // 4. Collision resolution per axis for silky sliding (and jumping over low obstacles)
      const currentX = camera.position.x;
      const currentZ = camera.position.z;
      const targetX = currentX + velocity.x * dt;
      const targetZ = currentZ + velocity.z * dt;

      // Axis 1: Resolve X
      const resolvedX = resolveAxisCollision(targetX, currentZ, 'x', currentX, jumpOffset);

      // Axis 2: Resolve Z
      const resolvedZ = resolveAxisCollision(targetZ, resolvedX, 'z', currentZ, jumpOffset);

      // 5. Soft world boundary (radius 140)
      let finalX = resolvedX;
      let finalZ = resolvedZ;
      const distFromCenter = Math.hypot(finalX, finalZ);
      if (distFromCenter > WORLD_RADIUS) {
        const scale = WORLD_RADIUS / distFromCenter;
        finalX *= scale;
        finalZ *= scale;
      }

      camera.position.x = finalX;
      camera.position.z = finalZ;

      // 6. Head bob and footsteps (amplitude ~0.02 only while moving horizontally and when grounded)
      const horizontalSpeed = Math.hypot(velocity.x, velocity.z);
      if (horizontalSpeed > 0.15 && isGrounded) {
        const bobFreq = horizontalSpeed > 3.0 ? 14.0 : 9.5;
        bobTimer += dt * bobFreq;
        const targetBob = Math.sin(bobTimer) * BOB_AMP;
        currentBob = THREE.MathUtils.lerp(currentBob, targetBob, 1 - Math.exp(-dt * 10));

        // Step cadence footstep sound
        const stepCadenceInterval = horizontalSpeed > 3.0 ? 0.30 : 0.45;
        stepTimer += dt;
        if (stepTimer >= stepCadenceInterval) {
          stepTimer = 0;
          ctx.audio?.playFootstep?.();
        }
      } else {
        currentBob = THREE.MathUtils.lerp(currentBob, 0, 1 - Math.exp(-dt * 8));
        stepTimer = 0.2;
      }

      camera.position.y = EYE_HEIGHT + jumpOffset + currentBob;

      // 6. Enforce pitch clamp and zero roll (YXZ order ensures pitch/yaw never skew roll)
      camera.rotation.order = 'YXZ';
      camera.rotation.x = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.rotation.x));
      camera.rotation.z = 0;
    }
  });

  // 10. DISPOSER
  ctx.addDisposer(() => {
    if (pointerLockTimeout !== null) {
      clearTimeout(pointerLockTimeout);
      pointerLockTimeout = null;
    }
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('mousedown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('mousemove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('mouseup', onPointerUp);
    renderer.domElement.removeEventListener('click', onCanvasClick);
    renderer.domElement.removeEventListener('contextmenu', onContextMenu);
    renderer.domElement.removeEventListener('dragstart', onDragStart);
    pointerControls.removeEventListener('lock', onLock);
    pointerControls.removeEventListener('unlock', onUnlock);

    if (pointerControls.isLocked) {
      pointerControls.unlock();
    }
    pointerControls.dispose();

    toggleBtn.remove();
    hintOverlay.remove();
    style.remove();

    root.classList.remove('walk-unlocked', 'walk-locked', 'is-dragging');

    controls.enabled = true;
    camera.rotation.order = savedOrbitRotationOrder || 'XYZ';
    camera.fov = savedOrbitFov;
    camera.updateProjectionMatrix();

    if (ctx.hudControls) {
      ctx.hudControls.classList.remove('is-walking');
    }

    delete ctx.player;
    delete ctx.isWalkMode;
  });

  return {
    pointerControls,
    toggleBtn,
    hintOverlay,
    startWalkMode,
    startOrbitMode,
    toggleMode,
    getMode: () => mode
  };
}
