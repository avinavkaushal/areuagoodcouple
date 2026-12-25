import * as THREE from 'three';

function isOverlayCoveringCanvas() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
  // 1. Photo frame overlay
  if (document.querySelector('.interactive-photo-overlay')) return true;
  // 2. Centered romantic cutscene counter overlay
  if (document.querySelector('.ilu-centered-overlay')) return true;
  return false;
}

export function setupPacing(ctx) {
  let profile = 'active'; // 'active' | 'idle' | 'hidden'
  let forcedProfile = null;
  let targetFps = 60;
  let customTargetFps = null;
  let frameInterval = 1000 / 60; // ms
  let lastRenderTime = 0;
  let lastFpsSampleTime = 0;
  let realFps = 60;
  let frameCpuMs = 0;

  let lastActivityTime = performance.now();
  let blurTimeout = null;

  const lastCamPos = new THREE.Vector3();
  const lastCamTarget = new THREE.Vector3();
  let hasInitCam = false;

  function updateTargetInterval() {
    if (profile === 'hidden') {
      targetFps = 0;
      frameInterval = 500; // 2 Hz check while hidden
    } else if (customTargetFps) {
      targetFps = customTargetFps;
      frameInterval = 1000 / targetFps;
    } else if (ctx.isEcoMode || profile === 'idle') {
      targetFps = 30;
      frameInterval = 1000 / 30;
    } else {
      targetFps = 60;
      frameInterval = 1000 / 60;
    }
  }

  function setTargetFps(fps) {
    customTargetFps = fps;
    updateTargetInterval();
  }

  function setProfile(newProfile) {
    if (forcedProfile && newProfile !== forcedProfile) return;
    if (profile !== newProfile) {
      profile = newProfile;
      if (
        newProfile === 'active' &&
        !(ctx.thermalGovernorState?.throttleTier > 0) &&
        !ctx.thermalGovernorState?.inSafeMode
      ) {
        customTargetFps = null;
      }
      if (newProfile === 'active') {
        lastFpsSampleTime = performance.now();
      }
      updateTargetInterval();
    }
  }

  function markActive() {
    lastActivityTime = performance.now();
    if (profile === 'idle' && !forcedProfile) {
      setProfile('active');
    }
  }

  // Activity listeners
  let lastPointerX = -1;
  let lastPointerY = -1;

  const onUserActivity = (e) => {
    if (e && e.type === 'pointermove') {
      if (lastPointerX >= 0 && lastPointerY >= 0) {
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        if (Math.hypot(dx, dy) < 4) return; // Ignore micro trackpad jitter
      }
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    }
    markActive();
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.hidden) {
      setProfile('hidden');
    } else {
      markActive();
      setProfile('active');
    }
  };

  const onWindowBlur = () => {
    // If pointer lock is active, ignore blur
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      return;
    }
    if (blurTimeout) clearTimeout(blurTimeout);
    blurTimeout = setTimeout(() => {
      if (typeof document !== 'undefined' && (!document.hasFocus() || document.hidden)) {
        if (!document.pointerLockElement) {
          setProfile('hidden');
        }
      }
    }, 1500);
  };

  const onWindowFocus = () => {
    if (blurTimeout) {
      clearTimeout(blurTimeout);
      blurTimeout = null;
    }
    if (typeof document !== 'undefined' && !document.hidden) {
      markActive();
      setProfile('active');
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onUserActivity, { passive: true });
    window.addEventListener('pointermove', onUserActivity, { passive: true });
    window.addEventListener('keydown', onUserActivity, { passive: true });
    window.addEventListener('wheel', onUserActivity, { passive: true });
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  // Update pacing state based on camera & inputs
  function checkPacing() {
    const now = performance.now();

    // Check if document is hidden or opaque UI overlay covers canvas
    const isHidden = typeof document !== 'undefined' && document.hidden;
    const isOverlayOpen = isOverlayCoveringCanvas();

    if (isHidden || isOverlayOpen) {
      setProfile('hidden');
      return;
    }

    // Restore from hidden once document is visible and overlay is closed
    if (profile === 'hidden') {
      markActive();
      setProfile('active');
    }

    // If walk mode is active or moving, force active
    if (ctx.walkMode || ctx.isPlayerMoving || ctx.transitioning) {
      markActive();
      setProfile('active');
      return;
    }

    // Check camera motion
    if (ctx.camera) {
      if (!hasInitCam) {
        lastCamPos.copy(ctx.camera.position);
        if (ctx.controls && ctx.controls.target) {
          lastCamTarget.copy(ctx.controls.target);
        }
        hasInitCam = true;
      } else {
        const camDelta = lastCamPos.distanceTo(ctx.camera.position);
        const targetDelta = ctx.controls && ctx.controls.target ? lastCamTarget.distanceTo(ctx.controls.target) : 0;
        // Ignore damping micro-jitter < 0.012m
        if (camDelta > 0.012 || targetDelta > 0.012) {
          markActive();
          lastCamPos.copy(ctx.camera.position);
          if (ctx.controls && ctx.controls.target) {
            lastCamTarget.copy(ctx.controls.target);
          }
        }
      }
    }

    // Inactivity check for idle profile (2.0 seconds)
    if (!forcedProfile && profile === 'active') {
      if (now - lastActivityTime >= 2000) {
        setProfile('idle');
      }
    }
  }

  // Check if frame should render based on pacing accumulator
  function shouldRender() {
    updateTargetInterval();

    if (profile === 'hidden') {
      return false;
    }

    const now = performance.now();
    if (lastRenderTime === 0) {
      lastRenderTime = now;
      lastFpsSampleTime = now;
      return true;
    }

    const elapsed = now - lastRenderTime;
    // Strict interval check with 1.5ms tolerance for display sync jitter
    if (elapsed >= frameInterval - 1.5) {
      // Prevent time drift while avoiding double-renders
      lastRenderTime = now - Math.min(Math.max(0, elapsed - frameInterval), frameInterval * 0.5);
      const fpsDelta = now - lastFpsSampleTime;
      if (fpsDelta > 0 && fpsDelta < 2000) {
        const instantFps = Math.min(240, 1000 / fpsDelta);
        realFps = realFps * 0.85 + instantFps * 0.15;
      }
      lastFpsSampleTime = now;
      return true;
    }
    return false;
  }

  // Expose pacing controls on ctx
  ctx.pacing = {
    setProfile: (p) => {
      forcedProfile = p;
      if (p) setProfile(p);
      else forcedProfile = null;
    },
    getProfile: () => profile,
    getTargetFps: () => targetFps,
    setTargetFps,
    getFps: () => realFps,
    setRealFps: (fps) => { realFps = fps; },
    getFrameCpuMs: () => frameCpuMs,
    recordCpuTime: (ms) => { frameCpuMs = ms; },
    markActive,
    checkPacing,
    shouldRender
  };

  ctx.addDisposer?.(() => {
    if (blurTimeout) clearTimeout(blurTimeout);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onUserActivity);
      window.removeEventListener('pointermove', onUserActivity);
      window.removeEventListener('keydown', onUserActivity);
      window.removeEventListener('wheel', onUserActivity);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    delete ctx.pacing;
  });

  return ctx.pacing;
}
