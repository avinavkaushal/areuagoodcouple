import * as THREE from 'three';

function isOverlayCoveringCanvas() {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
  // 1. Photo frame overlay
  if (document.querySelector('.interactive-photo-overlay')) return true;
  // 2. Secret gateway PIN modal
  if (document.querySelector('.pin-digit')) return true;
  // 3. Settings modal or generic modal dialog
  if (document.querySelector('[role="dialog"]') || document.querySelector('[aria-modal="true"]')) return true;
  // 4. Centered romantic cutscene counter overlay
  if (document.querySelector('.ilu-centered-overlay')) return true;
  return false;
}

export function setupPacing(ctx) {
  let profile = 'active'; // 'active' | 'idle' | 'hidden'
  let forcedProfile = null;
  let targetFps = 60;
  let frameInterval = 1000 / 60; // ms
  let timeAccumulator = 0;
  let lastFrameTime = performance.now();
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
    } else if (ctx.isEcoMode || profile === 'idle') {
      targetFps = 30;
      frameInterval = 1000 / 30;
    } else {
      targetFps = 60;
      frameInterval = 1000 / 60;
    }
  }

  function setProfile(newProfile) {
    if (forcedProfile && newProfile !== forcedProfile) return;
    if (profile !== newProfile) {
      const prevProfile = profile;
      profile = newProfile;
      updateTargetInterval();
      if ((prevProfile === 'idle' || newProfile === 'idle') && typeof ctx.setQualityLevel === 'function') {
        ctx.setQualityLevel(ctx.qualityLevel);
      }
    }
  }

  function markActive() {
    lastActivityTime = performance.now();
    if (profile === 'idle' && !forcedProfile) {
      setProfile('active');
    }
  }

  // Activity listeners
  const onUserActivity = () => {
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
        if (camDelta > 0.003 || targetDelta > 0.003) {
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
  function shouldRender(dtReal) {
    updateTargetInterval();

    if (profile === 'hidden') {
      timeAccumulator = 0;
      return false;
    }

    const now = performance.now();
    const dtMs = Math.min(now - lastFrameTime, 100); // ms wall-clock time
    lastFrameTime = now;

    timeAccumulator += dtMs;
    // Strict time-based interval (e.g. 16.67ms for 60fps) with 1.0ms jitter tolerance
    if (timeAccumulator >= frameInterval - 1.0) {
      timeAccumulator = Math.min(timeAccumulator - frameInterval, frameInterval);
      if (timeAccumulator < 0) timeAccumulator = 0;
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
