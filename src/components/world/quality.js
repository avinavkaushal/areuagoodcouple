export function setupQuality(ctx) {
  const { renderer, scene } = ctx;

  // Determine starting quality level & Auto mode state
  let forcedLevel = null;
  if (typeof window !== 'undefined' && window.location && window.location.search) {
    const match = window.location.search.match(/[?&]q=([0-3])/);
    if (match) {
      forcedLevel = parseInt(match[1], 10);
    }
  }

  // Auto mode: default OFF (Manual mode)
  let isAuto = false;
  let savedLevel = null;
  if (typeof localStorage !== 'undefined') {
    try {
      // Note: Persisted 'tb_quality_auto' must not force a level on load
      const savedLevelStr = localStorage.getItem('tb_quality_level');
      if (savedLevelStr !== null) {
        const parsed = parseInt(savedLevelStr, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 3) {
          savedLevel = parsed;
        }
      }
    } catch {
      /* localStorage unavailable */
    }
  }

  // URL overrides: ?q= disables Auto mode, ?auto=1 or ?auto=true enables Auto mode
  const isForced = forcedLevel !== null;
  if (!isForced && typeof window !== 'undefined' && window.location?.search) {
    if (window.location.search.includes('auto=1') || window.location.search.includes('auto=true')) {
      isAuto = true;
    }
  }

  let startLevel = 3;
  if (forcedLevel !== null) {
    startLevel = forcedLevel;
  } else if (savedLevel !== null) {
    startLevel = savedLevel;
  }

  let currentLevel = startLevel;

  // Eco mode initialization (memory only, URL ?eco overrides)
  const isEcoUrl = typeof window !== 'undefined' && window.location && window.location.search && window.location.search.includes('eco');
  ctx.isEcoMode = Boolean(isEcoUrl);
  ctx.hasUserToggledEco = false;

  ctx.setEcoMode = (val) => {
    ctx.isEcoMode = Boolean(val);
    ctx.hasUserToggledEco = true;
    if (ctx.pacing?.markActive) ctx.pacing.markActive();
    applyLevel(currentLevel);
    if (ctx.updateUiEco) ctx.updateUiEco();
  };

  // Auto-enable Eco mode after 8 minutes of continuous run
  let autoEcoTimer = null;
  if (typeof window !== 'undefined') {
    autoEcoTimer = setTimeout(() => {
      if (!ctx.isEcoMode && !ctx.hasUserToggledEco) {
        ctx.isEcoMode = true;
        applyLevel(currentLevel);
        if (ctx.updateUiEco) ctx.updateUiEco();
        if (ctx.showToast) {
          ctx.showToast('Eco mode on to keep your laptop cool');
        }
      }
    }, 8 * 60 * 1000);
  }

  ctx.addDisposer?.(() => {
    if (autoEcoTimer) clearTimeout(autoEcoTimer);
  });

  function resizeComposer(w, h, computedDpr) {
    const composer = ctx.composer;
    if (!composer) return;
    const hasSize = typeof composer._width === 'number' && typeof composer._height === 'number';
    if (!hasSize) {
      composer.setPixelRatio?.(computedDpr);
      return;
    }
    if (composer._width === w && composer._height === h) {
      if (composer._pixelRatio !== computedDpr) {
        composer.setPixelRatio(computedDpr);
      }
      return;
    }
    composer._pixelRatio = computedDpr;
    composer.setSize(w, h);
  }

  function resizeBloom(w, h, bloomScale) {
    if (!ctx.bloomPass) return;
    const bloomW = Math.max(1, Math.round(w * bloomScale));
    const bloomH = Math.max(1, Math.round(h * bloomScale));
    if (ctx.bloomPass.resolution) {
      ctx.bloomPass.resolution.set(bloomW, bloomH);
    }
    if (typeof ctx.bloomPass.setSize === 'function') {
      ctx.bloomPass.setSize(bloomW, bloomH);
    }
  }

  function applyLevel(level) {
    currentLevel = Math.max(0, Math.min(3, level));
    ctx.qualityLevel = currentLevel;
    ctx.requestShadowUpdate?.();

    if (ctx.qualityListeners) {
      ctx.qualityListeners.forEach((fn) => {
        try {
          fn(currentLevel);
        } catch (e) {
          console.error('Quality listener error:', e);
        }
      });
    }

    const w = (ctx.root && ctx.root.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 1920);
    const h = (ctx.root && ctx.root.clientHeight) || (typeof window !== 'undefined' ? window.innerHeight : 1080);

    // 1. Effective Pixel Budget:
    // Cap rendered pixels: w * h * dpr^2 <= budget
    // q3: 2.4M, q2: 1.6M, q1: 1.0M, q0: 1.0M. In Eco mode: 1.0M always.
    // In idle profile: set pixel budget to about 1.5M (from 2.4M). Back to full on any input.
    const isProfileIdle = ctx.pacing && ctx.pacing.getProfile() === 'idle';
    let pixelBudget;
    if (ctx.isEcoMode) {
      pixelBudget = 1.0e6;
    } else if (isProfileIdle) {
      pixelBudget = 1.5e6;
    } else {
      pixelBudget = currentLevel === 3 ? 2.4e6 : (currentLevel === 2 ? 1.6e6 : 1.0e6);
    }
    const devicePr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    // On Retina (devicePr > 1.0), default cap 1.5 at Q3, 1.25 at Q2, 1.0 at Q1/Q0/Eco
    let dprCap;
    if (ctx.isEcoMode) {
      dprCap = 1.0;
    } else if (devicePr > 1.0) {
      dprCap = currentLevel >= 3 ? 1.5 : (currentLevel === 2 ? 1.25 : 1.0);
    } else {
      dprCap = 1.0;
    }

    const computedDpr = Math.max(1.0, Math.min(devicePr, dprCap, Math.sqrt(pixelBudget / Math.max(1, w * h))));
    renderer.setPixelRatio(computedDpr);
    console.log(`[renderer.getPixelRatio()] Level ${currentLevel}${ctx.isEcoMode ? ' (Eco)' : ''}: ${renderer.getPixelRatio().toFixed(3)} (devicePr: ${devicePr}, cap: ${dprCap})`);

    const totalPixels = Math.round(w * h * computedDpr * computedDpr);
    ctx.currentPixels = totalPixels;
    ctx.currentDpr = computedDpr;
    console.log(
      `[Pixel Budget] Level ${currentLevel}${ctx.isEcoMode ? ' (Eco)' : ''}: ${w}x${h}, DPR ${computedDpr.toFixed(3)}, Pixels: ${(totalPixels / 1e6).toFixed(2)}M / ${(pixelBudget / 1e6).toFixed(1)}M`
    );

    // 2. Composer toggling & sizing (avoid double reallocation since setPixelRatio calls setSize)
    if (currentLevel === 0) {
      ctx.useComposer = false;
    } else {
      ctx.useComposer = true;
      resizeComposer(w, h, computedDpr);
    }

    // 3. Bloom Pass resolution: half resolution at Level 2/3, quarter resolution at Level 1
    if (ctx.bloomPass) {
      const bloomScale = currentLevel >= 2 ? 0.5 : 0.25;
      resizeBloom(w, h, bloomScale);
      // In Eco mode, bloom is turned off
      ctx.bloomPass.enabled = !ctx.isEcoMode;
    }

    // Color grade pass: preserved whenever not in Eco mode
    if (ctx.colorGradePass) {
      ctx.colorGradePass.enabled = !ctx.isEcoMode;
    }

    // 4. Point light shadows: keep off at all levels unless q3, active profile, and not in Eco mode
    const isProfileActive = ctx.pacing ? ctx.pacing.getProfile() === 'active' : true;
    const desiredShadowLights = (!ctx.isEcoMode && currentLevel === 3 && isProfileActive) ? 2 : 0;
    if (ctx.shadowPointLights && ctx.shadowPointLights.length > 0) {
      let materialsNeedUpdate = false;
      ctx.shadowPointLights.forEach((light, idx) => {
        const shouldCast = idx < desiredShadowLights;
        if (light.castShadow !== shouldCast) {
          light.castShadow = shouldCast;
          if (light.shadow && light.shadow.map) {
            light.shadow.map.dispose();
            light.shadow.map = null;
          }
          materialsNeedUpdate = true;
        }
      });

      if (materialsNeedUpdate) {
        scene.traverse((o) => {
          if (o.isMesh && o.material) {
            if (Array.isArray(o.material)) {
              o.material.forEach((m) => { m.needsUpdate = true; });
            } else {
              o.material.needsUpdate = true;
            }
          }
        });
      }
    }

    // 5. Sun shadow mapSize (2048 at level 2 & 3 when not eco, 1024 at level 0 & 1 or eco)
    const sunMapSize = (!ctx.isEcoMode && currentLevel >= 2) ? 2048 : 1024;
    if (ctx.sunLight && ctx.sunLight.shadow) {
      if (ctx.sunLight.shadow.mapSize.x !== sunMapSize) {
        ctx.sunLight.shadow.mapSize.set(sunMapSize, sunMapSize);
        if (ctx.sunLight.shadow.map) {
          ctx.sunLight.shadow.map.dispose();
          ctx.sunLight.shadow.map = null;
        }
        ctx.sunLight.shadow.needsUpdate = true;
      }
    }
  }

  // Apply initial quality configuration
  applyLevel(startLevel);
  ctx.setQualityLevel = applyLevel;

  // =========================================================================
  // THERMAL GOVERNOR
  // Auto mode (default OFF, Manual mode default, user's chosen level preserved)
  // Restrict the governor so it MAY ONLY CHANGE:
  // 1. Pixel ratio (never below 1.0)
  // 2. Bloom resolution
  // 3. FPS cap
  // It MUST NEVER touch shadows, lights, exposure, or colour grade.
  // =========================================================================
  let governorReason = isAuto ? 'Normal' : 'Manual override';
  let currentPressureState = 'nominal';
  let hasPressureObserver = false;
  let pressureObserver = null;
  let governorTier = 0; // 0: full, 1: mild throttle, 2: medium throttle

  let overBudgetTimer = 0;
  let stableHeadroomTimer = 0;
  let rollingCpuMs = 3.0;
  let rollingFps = 60.0;
  let cooldownUntil = 0;

  function applyGovernorThrottle(tier) {
    governorTier = Math.max(0, Math.min(2, tier));
    const w = (ctx.root && ctx.root.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 1920);
    const h = (ctx.root && ctx.root.clientHeight) || (typeof window !== 'undefined' ? window.innerHeight : 1080);
    const devicePr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    // 1. Pixel ratio: capped at 1.5 (tier 0), 1.25 (tier 1), 1.0 (tier 2), NEVER below 1.0
    const dprCap = governorTier === 0 ? 1.5 : (governorTier === 1 ? 1.25 : 1.0);
    const computedDpr = Math.max(1.0, Math.min(devicePr, dprCap));
    renderer.setPixelRatio(computedDpr);
    resizeComposer(w, h, computedDpr);

    // 2. Bloom resolution:
    const bloomScale = governorTier === 0 ? 0.5 : (governorTier === 1 ? 0.35 : 0.25);
    resizeBloom(w, h, bloomScale);

    // 3. FPS cap (null clears override so Eco / idle 30 fps caps remain active):
    if (ctx.pacing?.setTargetFps) {
      const targetFps = governorTier === 0 ? null : (governorTier === 1 ? 45 : 30);
      ctx.pacing.setTargetFps(targetFps);
    }

    // Note: shadows, lights, exposure, and colour grade remain strictly untouched.
  }

  function updateGovernorState() {
    const effectiveAuto = isAuto && !isForced;
    ctx.isAutoQuality = effectiveAuto;
    ctx.thermalGovernorState = {
      level: currentLevel,
      throttleTier: governorTier,
      mode: effectiveAuto ? 'Auto' : (governorReason.includes('Safe mode') ? 'Safe Mode' : 'Manual'),
      isAuto: effectiveAuto,
      inSafeMode: governorReason.includes('Safe mode'),
      reason: governorReason,
      pressure: currentPressureState,
      hasPressureObserver,
      overBudgetSec: Math.round(overBudgetTimer),
      headroomSec: Math.round(stableHeadroomTimer)
    };
  }

  function applySafeMode(tier) {
    if (tier === 0) {
      applyLevel(currentLevel);
      if (ctx.pacing?.setTargetFps) ctx.pacing.setTargetFps(null);
      return;
    }
    const w = (ctx.root && ctx.root.clientWidth) || (typeof window !== 'undefined' ? window.innerWidth : 1920);
    const h = (ctx.root && ctx.root.clientHeight) || (typeof window !== 'undefined' ? window.innerHeight : 1080);
    const devicePr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    // 1. Pixel ratio: capped at 1.25 for tier 1 (serious), 1.0 for tier 2 (critical), never below 1.0
    const dprCap = tier === 1 ? 1.25 : 1.0;
    const computedDpr = Math.max(1.0, Math.min(devicePr, dprCap));
    renderer.setPixelRatio(computedDpr);
    resizeComposer(w, h, computedDpr);
    // Restore reduced bloomPass resolution after composer resize (setSize resets passes to full HiDPI)
    resizeBloom(w, h, currentLevel >= 2 ? 0.5 : 0.25);

    // 2. FPS cap: 45 for serious, 30 for critical
    if (ctx.pacing?.setTargetFps) {
      const targetFps = tier === 1 ? 45 : 30;
      ctx.pacing.setTargetFps(targetFps);
    }
    // Never touch shadows, lights, or exposure.
  }

  function handlePressureChange(state) {
    currentPressureState = state;
    if (!isAuto) {
      if (state === 'critical') {
        governorReason = 'Safe mode: Compute Pressure (critical)';
        applySafeMode(2);
      } else if (state === 'serious') {
        governorReason = 'Safe mode: Compute Pressure (serious)';
        applySafeMode(1);
      } else if (state === 'nominal' || state === 'fair') {
        if (governorReason.includes('Safe mode')) {
          governorReason = 'Manual override';
          applySafeMode(0);
        }
      }
      updateGovernorState();
      return;
    }

    if (state === 'critical') {
      governorReason = 'Throttled: Compute Pressure (critical)';
      applyGovernorThrottle(2);
    } else if (state === 'serious') {
      governorReason = 'Throttled: Compute Pressure (serious)';
      applyGovernorThrottle(1);
    } else if (state === 'nominal' || state === 'fair') {
      if (governorReason.includes('Compute Pressure')) {
        governorReason = 'Recovered (Pressure normal)';
        applyGovernorThrottle(0);
      }
    }
    updateGovernorState();
  }

  // Feature detect Compute Pressure API
  if (typeof window !== 'undefined' && 'PressureObserver' in window) {
    try {
      pressureObserver = new window.PressureObserver((records) => {
        const last = records[records.length - 1];
        if (last && last.state) {
          handlePressureChange(last.state);
        }
      });
      const observePromise = pressureObserver.observe('cpu');
      if (observePromise && typeof observePromise.then === 'function') {
        observePromise
          .then(() => {
            if (!pressureObserver) return;
            hasPressureObserver = true;
            updateGovernorState();
          })
          .catch(() => {
            hasPressureObserver = false;
            pressureObserver = null;
            updateGovernorState();
          });
      } else {
        hasPressureObserver = true;
      }
    } catch {
      hasPressureObserver = false;
      pressureObserver = null;
    }
  }

  ctx.addDisposer?.(() => {
    if (pressureObserver) {
      try {
        pressureObserver.disconnect();
      } catch {
        /* observer disconnect failed */
      }
      pressureObserver = null;
    }
  });

  // Frame-time monitoring & hysteresis updater (10s throttle, 60s recovery)
  let monitorClock = 0;

  ctx.addUpdater((dt) => {
    // Skip measuring if document is hidden or canvas covered by overlay
    if (typeof document !== 'undefined' && document.hidden) {
      overBudgetTimer = 0;
      stableHeadroomTimer = 0;
      return;
    }

    const now = performance.now();
    if (now < cooldownUntil) {
      overBudgetTimer = 0;
      return;
    }

    // Rolling averages for smooth signals
    const frameCpu = ctx.pacing?.getFrameCpuMs?.() ?? 0;
    const liveFps = ctx.pacing?.getFps?.() ?? 60;
    rollingCpuMs = rollingCpuMs * 0.92 + frameCpu * 0.08;
    rollingFps = rollingFps * 0.92 + liveFps * 0.08;

    monitorClock += dt;
    if (monitorClock < 0.25) return; // run governor evaluation at 4 Hz
    const elapsed = monitorClock;
    monitorClock = 0;

    if (!isAuto || isForced) {
      updateGovernorState();
      return;
    }

    const targetFps = ctx.pacing?.getTargetFps?.() || 60;
    if (targetFps === 0) return; // paused

    const budgetMs = 1000 / targetFps;
    const thresholdCpu = 0.70 * budgetMs;
    const thresholdFps = 0.90 * targetFps;

    const isOverBudget = (rollingCpuMs > thresholdCpu || rollingFps < thresholdFps);
    const isPressureThrottled = currentPressureState === 'serious' || currentPressureState === 'critical';

    if (isOverBudget || isPressureThrottled) {
      overBudgetTimer += elapsed;
      stableHeadroomTimer = 0;

      if (overBudgetTimer >= 10.0 && governorTier < 2) {
        const newTier = governorTier + 1;
        governorReason = rollingCpuMs > thresholdCpu
          ? `Throttled: Frame CPU ${rollingCpuMs.toFixed(1)}ms > 70% budget (${thresholdCpu.toFixed(1)}ms)`
          : `Throttled: FPS ${Math.round(rollingFps)} < 90% target (${Math.round(thresholdFps)})`;
        console.log(`[Thermal Governor] Stepping down throttle tier to ${newTier}: ${governorReason}`);
        applyGovernorThrottle(newTier);
        cooldownUntil = now + 1000;
        overBudgetTimer = 0;
      }
    } else {
      overBudgetTimer = Math.max(0, overBudgetTimer - elapsed * 0.5);

      // Stable headroom: frame CPU <= 50% budget & fps >= 98% target, and no pressure alerts
      const isStableHeadroom = (rollingCpuMs <= 0.50 * budgetMs && rollingFps >= 0.98 * targetFps);
      if (isStableHeadroom) {
        stableHeadroomTimer += elapsed;

        if (stableHeadroomTimer >= 60.0 && governorTier > 0) {
          const newTier = governorTier - 1;
          governorReason = `Recovered: Stable headroom for 60s (${rollingCpuMs.toFixed(1)}ms / ${budgetMs.toFixed(1)}ms)`;
          console.log(`[Thermal Governor] Stepping up throttle tier to ${newTier}: ${governorReason}`);
          applyGovernorThrottle(newTier);
          cooldownUntil = now + 1000;
          stableHeadroomTimer = 0;
        } else if (governorTier === 0) {
          governorReason = `Normal (Headroom: ${(budgetMs - rollingCpuMs).toFixed(1)}ms)`;
        }
      } else {
        stableHeadroomTimer = Math.max(0, stableHeadroomTimer - elapsed * 0.25);
      }
    }

    updateGovernorState();
  }, 'thermalGovernor');

  // Manual & Auto Controls API
  ctx.setAutoQuality = (enable) => {
    isAuto = Boolean(enable) && !isForced;
    ctx.isAutoQuality = isAuto;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('tb_quality_auto', String(isAuto));
      } catch {
        /* localStorage unavailable */
      }
    }
    governorReason = isAuto ? 'Normal' : 'Manual override';
    if (!isAuto) {
      applyGovernorThrottle(0);
      applyLevel(currentLevel);
    } else {
      applyGovernorThrottle(governorTier);
    }
    updateGovernorState();
  };

  ctx.setManualQualityLevel = (level) => {
    isAuto = false;
    ctx.isAutoQuality = false;
    applyGovernorThrottle(0);
    applyLevel(level);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('tb_quality_auto', 'false');
        localStorage.setItem('tb_quality_level', String(level));
      } catch {
        /* localStorage unavailable */
      }
    }
    governorReason = 'Manual override';
    updateGovernorState();
  };

  ctx.__simulatePressure = handlePressureChange;
  ctx.isAutoQuality = isAuto && !isForced;
  updateGovernorState();

  return {
    applyLevel,
    getCurrentLevel: () => currentLevel,
    setAutoQuality: ctx.setAutoQuality,
    setManualQualityLevel: ctx.setManualQualityLevel,
    isAuto: () => isAuto && !isForced
  };
}
