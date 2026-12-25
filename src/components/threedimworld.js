// threedimworld.js — Tribal Brew Coffee (New BEL Rd / 80ft Rd Dusk & Detailed Edition)
import * as THREE from 'three';
import { createContext } from './world/context.js';
import { initTextures, loadFonts, resetTextureCache } from './world/textures.js';
import { setupSky } from './world/sky.js';
import { setupShop } from './world/shop.js';
import { setupLights } from './world/lights.js';
import { setupCharacters } from './world/characters.js';
import { setupCity } from './world/city.js';
import { setupPostprocessing } from './world/postprocessing.js';
import { setupUI } from './world/ui.js';
import { setupQuality } from './world/quality.js';
import { setupPlayer } from './world/player.js';
import { setupFreeCam } from './world/freecam.js';
import { setupDressing } from './world/dressing.js';
import { setupTraffic } from './world/traffic.js';
import { setupPedestrians } from './world/pedestrians.js';
import { setupAnimals } from './world/animals.js';
import { setupPacing } from './world/pacing.js';
import { runSceneAudit } from './world/audit.js';
import { setupAudio } from './world/audio.js';
import { setupTimeOfDay } from './world/timeofday.js';
import { setupFrames } from './world/frames.js';
import { setupVinyl } from './world/vinyl.js';
import { setupInteract } from './world/interact.js';
import { setupCutscene } from './world/cutscene.js';
import { setupShadowFrustum } from './world/shadowFrustum.js';

function optimizeStaticSceneGraph(ctx) {
  if (!ctx || !ctx.scene || typeof ctx.scene.traverse !== 'function') return;

  // 1. Guarantee all matrices in the scene are up to date
  if (typeof ctx.scene.updateMatrixWorld === 'function') {
    ctx.scene.updateMatrixWorld(true);
  }

  const isDebug = typeof window !== 'undefined' && window.location && (window.location.search.includes('debug') || window.location.search.includes('perf'));
  const frozenWatchList = [];

  let staticCount = 0;
  let dynamicCount = 0;

  function getObjectPath(obj) {
    const parts = [];
    for (let cur = obj; cur; cur = cur.parent) {
      parts.unshift(cur.name || cur.type || 'Object3D');
    }
    return parts.join(' > ');
  }

  // 2. Allowlist freeze: ONLY freeze subtrees/objects explicitly marked userData.staticFreeze = true
  ctx.scene.traverse((obj) => {
    if (obj.userData?.staticFreeze === true) {
      obj.matrixAutoUpdate = false;
      staticCount++;
      if (isDebug) {
        frozenWatchList.push({
          obj,
          path: getObjectPath(obj),
          pos: obj.position.clone(),
          quat: obj.quaternion.clone(),
          scale: obj.scale.clone()
        });
      }
    } else {
      obj.matrixAutoUpdate = true;
      dynamicCount++;
    }
  });

  // 3. Debug-only watchdog (?debug=1): once per second, compare pos/quat/scale with freeze time
  if (isDebug && frozenWatchList.length > 0) {
    let lastWatchdogSec = 0;
    ctx.addUpdater?.((dt, t) => {
      if (t - lastWatchdogSec < 1.0) return;
      lastWatchdogSec = t;

      for (let i = 0; i < frozenWatchList.length; i++) {
        const item = frozenWatchList[i];
        const { obj, path, pos, quat, scale } = item;
        const posDiff = obj.position.distanceToSquared(pos);
        const quatDiff = Math.abs(obj.quaternion.dot(quat) - 1.0);
        const scaleDiff = obj.scale.distanceToSquared(scale);

        if (posDiff > 1e-5 || quatDiff > 1e-4 || scaleDiff > 1e-5) {
          console.warn(`[StaticFreeze Watchdog] Object marked staticFreeze changed transform! "${path}" (posDiff: ${posDiff.toFixed(6)}, quatDiff: ${quatDiff.toFixed(6)}, scaleDiff: ${scaleDiff.toFixed(6)})`);
        }
      }
    }, 'staticFreezeWatchdog');
  }

  if (isDebug) {
    console.log(`[StaticSceneGraph] Frozen matrixAutoUpdate on ${staticCount} allowlisted static objects; kept ${dynamicCount} dynamic objects.`);
  }

  return { staticCount, dynamicCount };
}

export async function startScene(root, options = {}) {
  let ctx = null;
  let disposed = false;
  let rafId = null;
  let ro = null;
  let timer = null;
  let texturesInitialized = false;
  let skipIntroTimer = null;
  let wroteAuditResults = false;

  function dispose() {
    if (disposed) return;
    disposed = true;

    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ro) {
      try {
        ro.disconnect();
      } catch (e) {
        console.warn('ResizeObserver disconnect error:', e);
      }
      ro = null;
    }
    if (skipIntroTimer !== null) {
      clearTimeout(skipIntroTimer);
      skipIntroTimer = null;
    }
    if (timer && typeof timer.dispose === 'function') {
      try {
        timer.dispose();
      } catch (e) {
        console.warn('Timer dispose error:', e);
      }
      timer = null;
    }

    if (ctx) {
      if (ctx.controls && typeof ctx.controls.dispose === 'function') {
        try {
          ctx.controls.dispose();
        } catch (e) {
          console.warn('Controls dispose error:', e);
        }
      }

      if (Array.isArray(ctx.disposers)) {
        for (let i = 0; i < ctx.disposers.length; i++) {
          try {
            ctx.disposers[i]();
          } catch (e) {
            console.warn('Disposer error:', e);
          }
        }
      }

      if (ctx.scene) {
        try {
          const disposedTextures = new Set();
          const mapKeys = [
            'map',
            'roughnessMap',
            'metalnessMap',
            'emissiveMap',
            'bumpMap',
            'normalMap',
            'alphaMap',
            'aoMap',
            'displacementMap'
          ];
          ctx.scene.traverse((o) => {
            if (o.isLight && o.shadow && o.shadow.map) {
              o.shadow.map.dispose();
            }
            if (o.isInstancedMesh && typeof o.dispose === 'function') {
              o.dispose();
            }
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
                if (!m) return;
                for (let k = 0; k < mapKeys.length; k++) {
                  const tex = m[mapKeys[k]];
                  if (tex && !disposedTextures.has(tex)) {
                    disposedTextures.add(tex);
                    tex.dispose?.();
                  }
                }
                m.dispose();
              });
            }
          });
        } catch (e) {
          console.warn('Scene traversal error:', e);
        }

        if (ctx.scene.environment && typeof ctx.scene.environment.dispose === 'function') {
          try {
            ctx.scene.environment.dispose();
          } catch (e) {
            console.warn('Environment dispose error:', e);
          }
        }
      }

      if (ctx.renderer) {
        try {
          ctx.renderer.dispose();
          if (typeof ctx.renderer.forceContextLoss === 'function') {
            ctx.renderer.forceContextLoss();
          }
        } catch (e) {
          console.warn('Renderer dispose error:', e);
        }
      }

      if (Array.isArray(ctx.qualityListeners)) {
        ctx.qualityListeners.length = 0;
      }

      if (ctx.container && typeof ctx.container.remove === 'function') {
        ctx.container.remove();
      } else if (ctx.container && ctx.container.parentNode) {
        ctx.container.parentNode.removeChild(ctx.container);
      }
    }

    if (typeof window !== 'undefined') {
      if (window.__sceneCtx === ctx) {
        delete window.__sceneCtx;
      }
      if (wroteAuditResults) {
        delete window.__auditResults;
        wroteAuditResults = false;
      }
    }

    if (texturesInitialized) {
      texturesInitialized = false;
      resetTextureCache();
    }
  }

  try {
    ctx = createContext(root);
    if (disposed) {
      dispose();
      return dispose;
    }
    initTextures(ctx.renderer);
    texturesInitialized = true;

    // Trigger font loading in background without blocking 3D scene startup
    loadFonts().catch(() => {});

    setupSky(ctx);
    if (disposed) { dispose(); return dispose; }
    ctx.shop = setupShop(ctx);
    if (disposed) { dispose(); return dispose; }
    setupLights(ctx);
    if (disposed) { dispose(); return dispose; }
    ctx.characters = setupCharacters(ctx);
    if (disposed) { dispose(); return dispose; }
    setupCity(ctx);
    if (disposed) { dispose(); return dispose; }
    setupPostprocessing(ctx);
    if (disposed) { dispose(); return dispose; }
    setupUI(ctx);
    if (disposed) { dispose(); return dispose; }
    setupPacing(ctx);
    if (disposed) { dispose(); return dispose; }
    setupQuality(ctx);
    if (disposed) { dispose(); return dispose; }
    setupPlayer(ctx);
    if (disposed) { dispose(); return dispose; }
    setupFreeCam(ctx);
    if (disposed) { dispose(); return dispose; }
    setupDressing(ctx);
    if (disposed) { dispose(); return dispose; }
    setupTraffic(ctx);
    if (disposed) { dispose(); return dispose; }
    setupPedestrians(ctx);
    if (disposed) { dispose(); return dispose; }
    setupAnimals(ctx);
    if (disposed) { dispose(); return dispose; }

    setupAudio(ctx);
    if (disposed) { dispose(); return dispose; }
    setupTimeOfDay(ctx);
    if (disposed) { dispose(); return dispose; }
    ctx.frames = setupFrames(ctx, options);
    if (disposed) { dispose(); return dispose; }
    ctx.vinyl = setupVinyl(ctx);
    if (disposed) { dispose(); return dispose; }
    setupInteract(ctx);
    if (disposed) { dispose(); return dispose; }
    setupCutscene(ctx, options);
    if (disposed) { dispose(); return dispose; }

    // Freeze matrixAutoUpdate on static objects after all setup finishes
    optimizeStaticSceneGraph(ctx);

    if (ctx.renderer?.shadowMap) {
      ctx.renderer.shadowMap.autoUpdate = false;
    }
    if (ctx.sunLight?.shadow) {
      ctx.sunLight.shadow.autoUpdate = false;
    }
    setupShadowFrustum(ctx);
    ctx.requestShadowUpdate?.('init');

    if (typeof window !== 'undefined') {
      window.__sceneCtx = ctx;
      if (window.location && window.location.search.includes('audit')) {
        window.__auditResults = runSceneAudit(ctx);
        wroteAuditResults = true;
      }
    }

    if (typeof options.onSceneReady === 'function') {
      options.onSceneReady(ctx);
    }

    const isDebug = typeof window !== 'undefined' && window.location && (window.location.search.includes('debug') || window.location.search.includes('perf'));

    // Hook shadowMap.render only in debug mode to accurately isolate shadow map draw calls
    let lastShadowCalls = 0;
    let shadowRefreshCount = 0;
    let lastShadowSecTime = performance.now();
    ctx.shadowRefreshesPerSec = 0;

    if (isDebug && ctx.renderer.shadowMap) {
      const origShadowMapRender = ctx.renderer.shadowMap.render.bind(ctx.renderer.shadowMap);
      ctx.renderer.shadowMap.render = (shadowsArray, scene, camera) => {
        // Ignore post-processing full-screen quad passes with empty shadowsArray
        if (!shadowsArray || shadowsArray.length === 0) {
          origShadowMapRender(shadowsArray, scene, camera);
          return;
        }
        const before = ctx.renderer.info.render.calls;
        origShadowMapRender(shadowsArray, scene, camera);
        const shadowCalls = ctx.renderer.info.render.calls - before;
        if (shadowCalls > 0) {
          shadowRefreshCount++;
          lastShadowCalls = shadowCalls;
          ctx.lastShadowCalls = lastShadowCalls;
        }
      };
    }

    timer = new THREE.Timer();
    if (typeof document !== 'undefined' && typeof timer.connect === 'function') {
      timer.connect(document);
    }

    let lastShadowUpdateTime = performance.now();
    let initialFrameCount = 0;

    function animate() {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);

      // Frame pacing: evaluate activity and skip rendering BEFORE updating timer
      // so delta accumulates accurately across skipped frames (preserves real-time speed).
      ctx.pacing?.checkPacing();
      if (ctx.pacing && !ctx.pacing.shouldRender()) {
        return;
      }

      timer.update();
      const dtReal = Math.min(timer.getDelta(), 0.05);
      const t = timer.getElapsed();

      // Ensure crisp shadows on first 60 frames while everything settles
      if (initialFrameCount < 60) {
        initialFrameCount++;
        ctx.requestShadowUpdate?.('first-60-frames');
      }

      // Track shadow-map refreshes per second
      if (isDebug) {
        ctx.lastShadowCalls = 0;
        const nowSec = performance.now();
        if (nowSec - lastShadowSecTime >= 1000) {
          ctx.shadowRefreshesPerSec = shadowRefreshCount;
          shadowRefreshCount = 0;
          lastShadowSecTime = nowSec;
          ctx.shadowCallerRates = { ...(ctx.shadowCallersInSec || {}) };
          ctx.shadowCallersInSec = {};
        }
      }

      const frameStart = performance.now();

      // Shadow update governor:
      // Set sun shadow needsUpdate at 15 Hz in active profile, 4 Hz in idle profile & eco mode
      const currentProfile = ctx.pacing?.getProfile() || 'active';
      const targetShadowHz = (ctx.isEcoMode || currentProfile === 'idle') ? 4 : 15;
      ctx.shadowUpdateHz = targetShadowHz;
      const now = performance.now();
      const shadowIntervalMs = 1000 / targetShadowHz;
      if (now - lastShadowUpdateTime >= shadowIntervalMs) {
        lastShadowUpdateTime = now;
        ctx.requestShadowUpdate?.(`governor-${targetShadowHz}Hz`);
      }

      // Draw calls & triangles tracking: only in debug mode
      if (isDebug) {
        ctx.renderer.info.autoReset = false;
        ctx.renderer.info.reset();
      }

      // Snapshot updater list so in-place removals inside updaters never skip neighbors
      const updaterSnapshot = ctx.updaters.slice();
      for (let i = 0; i < updaterSnapshot.length; i++) {
        const u = updaterSnapshot[i];
        if (ctx.updaters.indexOf(u) === -1) continue;
        if (isDebug) {
          const uStart = performance.now();
          try {
            u(dtReal, t);
          } catch (err) {
            console.warn('Updater error:', err);
          }
          const uDur = performance.now() - uStart;
          u.__rollingAvg = u.__rollingAvg !== undefined ? u.__rollingAvg * 0.9 + uDur * 0.1 : uDur;
        } else {
          try {
            u(dtReal, t);
          } catch {
            // ignore in prod
          }
        }
      }

      if (ctx.controls && ctx.controls.enabled) {
        try {
          ctx.controls.update();
        } catch (err) {
          if (isDebug) console.warn('Controls error:', err);
        }
      }

      if (ctx.useComposer && ctx.composer) {
        try {
          ctx.composer.render();
          if (isDebug && ctx.sceneInfo && ctx.lastShadowCalls !== undefined) {
            ctx.sceneInfo.shadowCalls = ctx.lastShadowCalls;
          }
        } catch (composerErr) {
          if (isDebug) console.error('Postprocessing composer error, falling back to direct render:', composerErr);
          ctx.useComposer = false;
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      } else {
        ctx.renderer.render(ctx.scene, ctx.camera);
        if (isDebug) {
          ctx.sceneInfo = {
            calls: Math.max(0, ctx.renderer.info.render.calls - lastShadowCalls),
            shadowCalls: lastShadowCalls,
            triangles: ctx.renderer.info.render.triangles
          };
        }
      }

      const frameCpuMs = performance.now() - frameStart;
      ctx.pacing?.recordCpuTime(frameCpuMs);
    }

    animate();

    // ------------------------------------------------------------------------
    // 1. INTRO FLY-IN
    // 4 to 5 s cinematic camera path from the road toward the main table (CatmullRomCurve3, eased),
    // forcing ctx.pacing active profile. Skip on click or any key.
    // Skip entirely if options.skipIntro or ?nointro.
    // OrbitControls and walk mode disabled during intro, restored after.
    // Call options.onReady() when the intro ends.
    // ------------------------------------------------------------------------
    const isUrlNoIntro = typeof window !== 'undefined' && window.location && window.location.search && window.location.search.includes('nointro');
    const shouldSkipIntro = Boolean(options.skipIntro) || isUrlNoIntro;

    if (shouldSkipIntro) {
      if (typeof options.onReady === 'function') {
        skipIntroTimer = setTimeout(() => {
          skipIntroTimer = null;
          if (!disposed) {
            options.onReady(ctx);
          }
        }, 0);
      }
    } else {
      const roadStartPos = new THREE.Vector3(0.5, 3.8, 22.0);
      const roadStartLook = new THREE.Vector3(0.8, 1.8, 4.0);
      const coupleTablePos = ctx.coupleTablePos || new THREE.Vector3(3.08, 0.88, 0.54 - 2.25);
      const tableArrivalPos = new THREE.Vector3(coupleTablePos.x - 1.63, coupleTablePos.y + 0.57, coupleTablePos.z + 1.11);
      const tableArrivalLook = new THREE.Vector3(coupleTablePos.x - 0.23, coupleTablePos.y + 0.20, coupleTablePos.z - 0.02);

      const camCurve = new THREE.CatmullRomCurve3([
        roadStartPos,
        new THREE.Vector3(1.2, 3.1, 15.0),
        new THREE.Vector3(1.8, 2.3, 8.5),
        new THREE.Vector3(1.6, 1.8, 3.8 - 2.25),
        tableArrivalPos
      ]);

      const lookCurve = new THREE.CatmullRomCurve3([
        roadStartLook,
        new THREE.Vector3(1.3, 1.5, 2.6 - 2.25),
        new THREE.Vector3(2.1, 1.3, 1.3 - 2.25),
        tableArrivalLook
      ]);

      ctx.camera.position.copy(roadStartPos);
      ctx.camera.lookAt(roadStartLook);
      ctx.controls.target.copy(roadStartLook);
      ctx.controls.update();

      ctx.controls.enabled = false;
      ctx.introRunning = true;
      ctx.pacing?.setProfile?.('active');

      let introTime = 0;
      const introDuration = 4.5;
      let introFinished = false;

      let skipHint = null;
      if (typeof document !== 'undefined' && (ctx.container || root)) {
        skipHint = document.createElement('div');
        skipHint.className = 'hud-intro-skip-hint';
        skipHint.textContent = 'Click or press any key to skip intro';
        skipHint.style.cssText = `
          position: absolute;
          bottom: 24px;
          left: 50%;
          transform: translateX(-50%);
          background: linear-gradient(180deg, rgba(255, 255, 255, 0.18) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
          backdrop-filter: blur(8px) saturate(140%);
          -webkit-backdrop-filter: blur(8px) saturate(140%);
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 9999px;
          padding: 8px 20px;
          color: #ffffff;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: 0.3px;
          box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
          pointer-events: none;
          z-index: 30;
          transition: opacity 0.3s ease;
        `;
        (ctx.container || root).appendChild(skipHint);
      }

      function finishIntro() {
        if (introFinished) return;
        introFinished = true;
        ctx.finishIntro = null;
        cleanupListeners();

        if (skipHint && skipHint.parentNode) {
          skipHint.parentNode.removeChild(skipHint);
          skipHint = null;
        }

        ctx.camera.position.copy(tableArrivalPos);
        ctx.camera.lookAt(tableArrivalLook);
        ctx.controls.target.copy(tableArrivalLook);
        ctx.controls.enabled = true;
        ctx.controls.update();
        ctx.introRunning = false;
        ctx.pacing?.setProfile?.(null);

        const idx = ctx.updaters.indexOf(introUpdater);
        if (idx !== -1) ctx.updaters.splice(idx, 1);

        if (!disposed && typeof options.onReady === 'function') {
          options.onReady(ctx);
        }
      }
      ctx.finishIntro = finishIntro;

      const onSkipPointer = (e) => {
        if (e?.target?.closest?.('.hud-btn-close')) return;
        finishIntro();
      };
      const onSkipKey = () => finishIntro();

      function cleanupListeners() {
        if (typeof window !== 'undefined') {
          window.removeEventListener('pointerdown', onSkipPointer);
          window.removeEventListener('keydown', onSkipKey);
        }
      }

      if (typeof window !== 'undefined') {
        window.addEventListener('pointerdown', onSkipPointer, { once: true });
        window.addEventListener('keydown', onSkipKey, { once: true });
      }

      const currentPos = new THREE.Vector3();
      const currentLook = new THREE.Vector3();

      const introUpdater = (dt) => {
        if (introFinished) return;
        introTime += dt;
        const progress = Math.min(1.0, introTime / introDuration);

        // Cubic easeInOut
        const ease = progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2;

        camCurve.getPoint(ease, currentPos);
        lookCurve.getPoint(ease, currentLook);

        ctx.camera.position.copy(currentPos);
        ctx.camera.lookAt(currentLook);
        ctx.controls.target.copy(currentLook);

        if (progress >= 1.0) {
          finishIntro();
        }
      };

      ctx.addUpdater(introUpdater);

      ctx.addDisposer?.(() => {
        introFinished = true;
        cleanupListeners();
        if (skipHint && skipHint.parentNode) {
          skipHint.parentNode.removeChild(skipHint);
          skipHint = null;
        }
      });
    }

    const onResize = () => {
      const w = root.clientWidth || window.innerWidth;
      const h = root.clientHeight || window.innerHeight;
      ctx.camera.aspect = w / h;
      ctx.camera.updateProjectionMatrix();
      ctx.renderer.setSize(w, h);
      ctx.requestShadowUpdate?.();
      if (ctx.setQualityLevel) {
        ctx.setQualityLevel(ctx.qualityLevel);
      } else if (ctx.composer) {
        ctx.composer.setSize(w, h);
        ctx.composer.setPixelRatio(ctx.renderer.getPixelRatio());
      }
    };
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(root);
    }

    if (disposed) {
      dispose();
      return dispose;
    }

    return dispose;
  } catch (err) {
    dispose();
    throw err;
  }
}