export function setupQuality(ctx) {
  const { renderer, scene } = ctx;

  // Determine starting quality level
  // Level 3: Desktop High tier (DPR min(dpr, 2), full-res bloom, 2 shadow point lights, 2048 sun shadow)
  // Level 2: DPR 1.5, half-res bloom, 1 shadow point light, 2048 sun shadow
  // Level 1: DPR 1.25, half-res bloom, 0 shadow point lights, 1024 sun shadow
  // Level 0: DPR 1.0, no composer (plain render), 0 shadow point lights, 1024 sun shadow
  let forcedLevel = null;
  if (typeof window !== 'undefined' && window.location && window.location.search) {
    const match = window.location.search.match(/[?&]q=([0-3])/);
    if (match) {
      forcedLevel = parseInt(match[1], 10);
    }
  }

  const startLevel = forcedLevel !== null ? forcedLevel : 3;
  let currentLevel = startLevel;
  const isForced = forcedLevel !== null;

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

  function applyLevel(level) {
    currentLevel = Math.max(0, Math.min(3, level));
    ctx.qualityLevel = currentLevel;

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
    // On Retina (devicePr > 1.0), default cap 1.5, eco 1.0
    let dprCap;
    if (ctx.isEcoMode) {
      dprCap = 1.0;
    } else if (devicePr > 1.0) {
      dprCap = currentLevel >= 2 ? 1.5 : 1.0;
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

    // 2. Composer toggling & sizing
    if (currentLevel === 0) {
      ctx.useComposer = false;
    } else {
      ctx.useComposer = true;
      if (ctx.composer) {
        ctx.composer.setPixelRatio(computedDpr);
        ctx.composer.setSize(w, h);
      }
    }

    // 3. Bloom Pass resolution: half resolution at all quality levels for thermal efficiency
    if (ctx.bloomPass) {
      const halfW = Math.max(1, Math.round(w / 2));
      const halfH = Math.max(1, Math.round(h / 2));
      if (ctx.bloomPass.resolution) {
        ctx.bloomPass.resolution.set(halfW, halfH);
      }
      if (typeof ctx.bloomPass.setSize === 'function') {
        ctx.bloomPass.setSize(halfW, halfH);
      }
      // In Eco mode, bloom is turned off
      ctx.bloomPass.enabled = !ctx.isEcoMode;
    }

    // Drop any full-resolution extra pass below the top quality level
    if (ctx.colorGradePass) {
      ctx.colorGradePass.enabled = (!ctx.isEcoMode && currentLevel >= 3);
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

  // Adaptive framerate monitoring
  // - Measure average frame time over 2 s windows.
  // - If average fps < 50 for two windows in a row, step down one level.
  // - If fps > 58 for 8 s, step up one level at most once every 10 s, never above start level.
  // - No more than 3 changes per minute.
  // - Skip measuring when tab is hidden and for 1 s after any change.
  let windowFrames = 0;
  let windowElapsed = 0;
  let consecutiveLowWindows = 0;
  let continuousHighTime = 0;
  let lastChangeTime = -99999;
  let cooldownUntil = 0;
  const changeTimestamps = [];

  ctx.addUpdater((dt) => {
    // If forced via URL ?q=, skip auto-adaptation
    if (isForced) return;

    // Skip measuring if document is hidden
    if (typeof document !== 'undefined' && document.hidden) {
      windowFrames = 0;
      windowElapsed = 0;
      continuousHighTime = 0;
      return;
    }

    const now = performance.now();

    // Skip measuring for 1 s after any change
    if (now < cooldownUntil) {
      windowFrames = 0;
      windowElapsed = 0;
      return;
    }

    windowFrames++;
    windowElapsed += dt;

    if (windowElapsed >= 2.0) {
      const avgFps = windowFrames / windowElapsed;
      windowFrames = 0;
      windowElapsed = 0;

      // Rate limit check: no more than 3 changes per minute
      const recentChanges = changeTimestamps.filter((t) => now - t < 60000);
      const canChangeRateLimit = recentChanges.length < 3;

      if (avgFps < 48) {
        consecutiveLowWindows++;
        continuousHighTime = 0;

        if (consecutiveLowWindows >= 2 && currentLevel > 0 && canChangeRateLimit) {
          const newLevel = currentLevel - 1;
          console.log(`[Quality Level Change] Quality level stepped down to ${newLevel} (fps: ${avgFps.toFixed(1)})`);
          applyLevel(newLevel);
          lastChangeTime = now;
          cooldownUntil = now + 1000;
          changeTimestamps.push(now);
          consecutiveLowWindows = 0;
          continuousHighTime = 0;
        }
      } else {
        consecutiveLowWindows = 0;

        if (avgFps >= 56) {
          continuousHighTime += 2.0;

          if (
            continuousHighTime >= 6.0 &&
            currentLevel < startLevel &&
            now - lastChangeTime >= 10000 &&
            canChangeRateLimit
          ) {
            const newLevel = currentLevel + 1;
            console.log(`[Quality Level Change] Quality level stepped up to ${newLevel} (fps: ${avgFps.toFixed(1)})`);
            applyLevel(newLevel);
            lastChangeTime = now;
            cooldownUntil = now + 1000;
            changeTimestamps.push(now);
            continuousHighTime = 0;
            consecutiveLowWindows = 0;
          }
        } else if (avgFps < 52) {
          continuousHighTime = 0;
        }
      }
    }
  });

  return { applyLevel, getCurrentLevel: () => currentLevel };
}
