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

function optimizeStaticSceneGraph(ctx) {
  if (!ctx || !ctx.scene || typeof ctx.scene.traverse !== 'function') return;

  const dynamicRoots = new Set();

  function markDynamic(root) {
    if (!root) return;
    dynamicRoots.add(root);
    if (typeof root.traverse === 'function') {
      root.traverse((child) => dynamicRoots.add(child));
    }
  }

  // 1. Explicit dynamic roots
  if (ctx.characters?.group) markDynamic(ctx.characters.group);
  if (ctx.characters?.boy?.group) markDynamic(ctx.characters.boy.group);
  if (ctx.characters?.girl?.group) markDynamic(ctx.characters.girl.group);
  if (ctx.characters?.barista?.group) markDynamic(ctx.characters.barista.group);
  if (ctx.animals?.group) markDynamic(ctx.animals.group);
  if (ctx.traffic?.group) markDynamic(ctx.traffic.group);
  if (ctx.pedestrians?.group) markDynamic(ctx.pedestrians.group);
  if (ctx.sky?.group) markDynamic(ctx.sky.group);
  if (ctx.jengaGroup) markDynamic(ctx.jengaGroup);
  if (ctx.vinyl?.group) markDynamic(ctx.vinyl.group);
  if (ctx.shop?.topFlapPivot) markDynamic(ctx.shop.topFlapPivot);
  if (ctx.shop?.sideFlapPivot) markDynamic(ctx.shop.sideFlapPivot);
  if (ctx.camera) markDynamic(ctx.camera);
  if (ctx.player) markDynamic(ctx.player);

  // 2. Scan scene for animated objects / keywords / userData.dynamic
  ctx.scene.traverse((obj) => {
    if (obj.userData?.dynamic || obj.userData?.isDynamic || obj.userData?.animated) {
      markDynamic(obj);
      return;
    }
    const name = (obj.name || '').toLowerCase();
    if (
      name.includes('flap') ||
      name.includes('pivot') ||
      name.includes('jenga') ||
      name.includes('vinyl') ||
      name.includes('pedestrian') ||
      name.includes('traffic') ||
      name.includes('vehicle') ||
      name.includes('car') ||
      name.includes('character') ||
      name.includes('cat') ||
      name.includes('dog') ||
      name.includes('pigeon') ||
      name.includes('swing') ||
      name.includes('seesaw') ||
      name.includes('rocker') ||
      name.includes('pendulum') ||
      name.includes('wheel') ||
      name.includes('disc') ||
      name.includes('butterfly') ||
      name.includes('petal')
    ) {
      markDynamic(obj);
    }
  });

  // 3. Call updateMatrixWorld(true) once to guarantee all static matrices are up-to-date
  if (typeof ctx.scene.updateMatrixWorld === 'function') {
    ctx.scene.updateMatrixWorld(true);
  }

  // 4. Freeze matrixAutoUpdate on all static objects
  let staticCount = 0;
  let dynamicCount = 0;

  ctx.scene.traverse((obj) => {
    if (dynamicRoots.has(obj)) {
      obj.matrixAutoUpdate = true;
      dynamicCount++;
    } else {
      obj.matrixAutoUpdate = false;
      staticCount++;
    }
  });

  if (typeof window !== 'undefined' && (window.location?.search?.includes('debug') || window.location?.search?.includes('perf'))) {
    console.log(`[StaticSceneGraph] Frozen matrixAutoUpdate on ${staticCount} static objects; preserved ${dynamicCount} dynamic objects.`);
  }

  return { staticCount, dynamicCount };
}

export async function startScene(root, options = {}) {
  let ctx = null;
  let disposed = false;
  let rafId = null;
  let ro = null;
  let timer = null;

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
          ctx.scene.traverse((o) => {
            if (o.isLight && o.shadow && o.shadow.map) {
              o.shadow.map.dispose();
            }
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
                if (m.map) m.map.dispose();
                if (m.roughnessMap) m.roughnessMap.dispose();
                if (m.metalnessMap) m.metalnessMap.dispose();
                if (m.emissiveMap) m.emissiveMap.dispose();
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

      if (ctx.container && typeof ctx.container.remove === 'function') {
        ctx.container.remove();
      } else if (ctx.container && ctx.container.parentNode) {
        ctx.container.parentNode.removeChild(ctx.container);
      }
    }

    resetTextureCache();
  }

  try {
    ctx = createContext(root);
    if (disposed) {
      dispose();
      return dispose;
    }
    initTextures(ctx.renderer);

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

    if (typeof window !== 'undefined') {
      window.__sceneCtx = ctx;
      if (window.location && window.location.search.includes('audit')) {
        window.__auditResults = runSceneAudit(ctx);
      }
    }

    if (typeof options.onReady === 'function') {
      options.onReady(ctx);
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
        shadowRefreshCount++;
        const before = ctx.renderer.info.render.calls;
        origShadowMapRender(shadowsArray, scene, camera);
        lastShadowCalls = ctx.renderer.info.render.calls - before;
        ctx.lastShadowCalls = lastShadowCalls;
      };
    }

    timer = new THREE.Timer();
    if (typeof document !== 'undefined' && typeof timer.connect === 'function') {
      timer.connect(document);
    }

    let shadowUpdateAccumulator = 0;

    function animate() {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      timer.update();
      const dtReal = Math.min(timer.getDelta(), 0.05);
      const t = timer.getElapsed();

      // Track shadow-map refreshes per second
      if (isDebug) {
        const nowSec = performance.now();
        if (nowSec - lastShadowSecTime >= 1000) {
          ctx.shadowRefreshesPerSec = shadowRefreshCount;
          shadowRefreshCount = 0;
          lastShadowSecTime = nowSec;
        }
      }

      // Frame pacing: evaluate activity and skip rendering if paced (idle 30 fps, hidden 0 fps)
      ctx.pacing?.checkPacing();
      if (ctx.pacing && !ctx.pacing.shouldRender(dtReal)) {
        return;
      }

      const frameStart = performance.now();

      // Shadow update governor:
      // Set sun shadow needsUpdate at 10 Hz in active profile, 4 Hz in idle profile & eco mode.
      // Skip refresh entirely while sun is effectively off (night: sun intensity < ~0.03)
      const sunIntensity = ctx.sunLight ? ctx.sunLight.intensity : 1.0;
      const isSunOff = sunIntensity < 0.03;

      if (!isSunOff) {
        const currentProfile = ctx.pacing?.getProfile() || 'active';
        const targetShadowHz = (ctx.isEcoMode || currentProfile === 'idle') ? 4 : 10;
        ctx.shadowUpdateHz = targetShadowHz;
        shadowUpdateAccumulator += dtReal * 1000;
        const shadowIntervalMs = 1000 / targetShadowHz;
        if (shadowUpdateAccumulator >= shadowIntervalMs) {
          shadowUpdateAccumulator = 0;
          ctx.renderer.shadowMap.needsUpdate = true;
          if (ctx.sunLight?.shadow) {
            ctx.sunLight.shadow.needsUpdate = true;
          }
        }
      } else {
        ctx.shadowUpdateHz = 0;
      }

      // Draw calls & triangles tracking: only in debug mode
      if (isDebug) {
        ctx.renderer.info.autoReset = false;
        ctx.renderer.info.reset();
      }

      for (let i = 0; i < ctx.updaters.length; i++) {
        const u = ctx.updaters[i];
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
          } catch (err) {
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
        setTimeout(options.onReady, 0);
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

        if (typeof options.onReady === 'function') {
          options.onReady();
        }
      }
      ctx.finishIntro = finishIntro;

      const onSkipPointer = () => finishIntro();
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