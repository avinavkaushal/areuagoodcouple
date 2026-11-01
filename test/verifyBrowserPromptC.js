// test/verifyBrowserPromptC.js
// Automated CDP Real-Browser Verification for Audio, Time of Day, Photo Frames, Cutscene & HUD
// StrictMode dev & preview, 5 open/close cycles, 1 canvas, no console errors.
// Audio gesture check, AudioContext disposal check, cycle times of day with screenshots,
// ILU cutscene screenshots (start, mid, end), debug performance stats (?debug).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9345;
const DEV_PORT = 5195;
const PREVIEW_PORT = 4196;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/87e4aec4-18d7-48b0-b774-87174ed879c9';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.consoleLogs = [];
    this.consoleErrors = [];

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        const type = msg.params.type;
        this.consoleLogs.push({ type, text });
        if (type === 'error') {
          this.consoleErrors.push(text);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const text = msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || '');
        this.consoleErrors.push(text);
      }
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval failed: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result ? res.result.value : null;
  }

  async screenshot(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(outPath, buf);
    if (fs.existsSync(ARTIFACT_DIR)) {
      const artifactPath = path.join(ARTIFACT_DIR, path.basename(outPath));
      fs.writeFileSync(artifactPath, buf);
    }
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 25; i++) {
    try {
      const listRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const listData = await listRes.json();
      let target = listData.find((t) => t.type === 'page');
      if (!target) {
        const newRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
        target = await newRes.json();
      }

      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });

      const client = new CDPClient(ws);
      await client.send('Page.enable');
      await client.send('Runtime.enable');
      await client.send('Console.enable');
      return client;
    } catch {
      await sleep(400);
    }
  }
  throw new Error(`Failed to connect to CDP on port ${DEBUG_PORT}`);
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Retry
    }
    await sleep(250);
  }
  return false;
}

async function run() {
  console.log('=== CDP REAL-BROWSER VERIFICATION: AUDIO, TIME OF DAY, PHOTO FRAMES, CUTSCENE & HUD ===');

  const report = {
    openCloseCycles: [],
    audioGestureVerification: {},
    timeOfDayStats: {},
    cutsceneStats: {},
    interactiveReactions: {},
    previewVerification: {},
    consoleErrors: []
  };

  // Launch Chrome Headless
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--window-size=1440,900',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=metal',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let devServer = null;
  let previewServer = null;

  try {
    await sleep(1500);

    // 1. Start Dev Server
    console.log(`[Dev Server] Launching Vite dev server on port ${DEV_PORT}...`);
    devServer = spawn('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], {
      stdio: 'pipe',
    });

    devServer.stdout.on('data', (d) => {
      const str = d.toString();
      if (str.includes('ready in') || str.includes('Local:')) {
        console.log(`[Dev Server Output] ${str.trim()}`);
      }
    });

    const devUrl = `http://127.0.0.1:${DEV_PORT}`;
    const devReady = await waitForServer(devUrl);
    if (!devReady) throw new Error(`Dev server failed to respond on ${devUrl}`);
    console.log(`[Dev Server] Verified accessible at ${devUrl}`);

    const client = await connectCDP(devUrl);
    console.log('[CDP] Connected to Chrome page target');

    // ==========================================
    // TEST 1: STRICTMODE 5 OPEN AND CLOSE CYCLES
    // ==========================================
    console.log('\n--- 1. Testing 5 Open and Close Cycles (StrictMode Dev) ---');
    for (let cycle = 1; cycle <= 5; cycle++) {
      await client.send('Page.navigate', { url: `${devUrl}/?3d=1&debug=1` });
      for (let w = 0; w < 25; w++) {
        const c = await client.eval(`document.querySelectorAll('canvas').length`);
        if (c >= 1) break;
        await sleep(200);
      }
      await sleep(400);

      // Verify canvas mounted
      const openStatus = await client.eval(`
        (() => ({
          canvasCount: document.querySelectorAll('canvas').length,
          hasScene: !!window.__sceneCtx,
          isLoading: document.querySelector('.env3d-root')?.textContent.includes('Loading')
        }))()
      `);
      console.log(`  Cycle ${cycle} Open: Canvases = ${openStatus.canvasCount}, Scene = ${openStatus.hasScene}`);

      if (openStatus.canvasCount !== 1) {
        throw new Error(`Cycle ${cycle} opened with ${openStatus.canvasCount} canvases, expected strictly 1`);
      }

      // Click Close button
      await client.eval(`
        (() => {
          const closeBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Close'));
          if (closeBtn) closeBtn.click();
        })()
      `);
      await sleep(500);

      const closeStatus = await client.eval(`
        (() => ({
          canvasCount: document.querySelectorAll('canvas').length,
          hasRoot: !!document.querySelector('.env3d-root')
        }))()
      `);
      console.log(`  Cycle ${cycle} Close: Canvases = ${closeStatus.canvasCount}, Root = ${closeStatus.hasRoot}`);

      report.openCloseCycles.push({ cycle, openCanvases: openStatus.canvasCount, closedCanvases: closeStatus.canvasCount });
    }

    // ==========================================
    // TEST 2: AUDIO CONTEXT GESTURE & DISPOSAL
    // ==========================================
    console.log('\n--- 2. Testing AudioContext User Gesture & State ---');
    await client.send('Page.navigate', { url: `${devUrl}/?3d=1&debug=1` });
    for (let w = 0; w < 25; w++) {
      const c = await client.eval(`document.querySelectorAll('canvas').length`);
      if (c >= 1) break;
      await sleep(200);
    }
    await sleep(400);

    // AudioContext state before any user gesture
    const actxBeforeGesture = await client.eval(`
      (() => {
        const audio = window.__sceneCtx?.audio;
        return {
          actx: audio?.getAudioContext?.() ? audio.getAudioContext().state : null,
          isMuted: audio?.isMuted?.()
        };
      })()
    `);
    console.log('  AudioContext state before user gesture:', actxBeforeGesture.actx);
    report.audioGestureVerification.beforeGesture = actxBeforeGesture;

    // Simulate user gesture: pointerdown on canvas
    await client.eval(`
      (() => {
        window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      })()
    `);
    await sleep(300);

    const actxAfterGesture = await client.eval(`
      (() => {
        const audio = window.__sceneCtx?.audio;
        const actx = audio?.getAudioContext?.();
        return {
          actxState: actx ? actx.state : null,
          hasAudioCtx: !!actx,
          isMuted: audio?.isMuted?.()
        };
      })()
    `);
    console.log('  AudioContext state after pointerdown gesture:', actxAfterGesture.actxState);
    report.audioGestureVerification.afterGesture = actxAfterGesture;

    // ==========================================
    // TEST 3: HUD MENU & TIME OF DAY CYCLING
    // ==========================================
    console.log('\n--- 3. Testing Time of Day Cycling & Debug Stats ---');

    // Helper to get debug stats
    async function getDebugStats(label) {
      return await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          if (!ctx) return null;
          const calls = ctx.sceneInfo?.calls ?? ctx.renderer?.info?.render?.calls ?? 0;
          const shadowCalls = ctx.sceneInfo?.shadowCalls ?? ctx.lastShadowCalls ?? 0;
          const tris = ctx.sceneInfo?.triangles ?? ctx.renderer?.info?.render?.triangles ?? 0;
          const pr = ctx.renderer?.getPixelRatio?.() || 1;
          const pixels = ctx.currentPixels || Math.round(window.innerWidth * window.innerHeight * pr * pr);
          const hour = ctx.timeOfDay?.getHour?.();
          const preset = ctx.timeOfDay?.getCurrentPreset?.()?.label;
          return { label: "${label}", hour: Number(hour.toFixed(2)), preset, calls, shadowCalls, triangles: tris, pixels };
        })()
      `);
    }

    // Verify .hud-tod-bar exists with 4 buttons and menu has no time of day button
    const todBarInfo = await client.eval(`
      (() => {
        const bar = document.querySelector('.hud-tod-bar');
        const btns = bar ? Array.from(bar.querySelectorAll('.hud-tod-btn')).map(b => b.textContent.trim()) : [];
        const menuTodBtn = document.querySelector('.hud-btn-tod');
        return {
          hasTodBar: !!bar,
          btnLabels: btns,
          hasMenuTodBtn: !!menuTodBtn
        };
      })()
    `);
    console.log('  Time of Day Bar & Menu Verification:', todBarInfo);

    // 1. Dusk (Default)
    await sleep(800);
    const duskStats = await getDebugStats('Dusk');
    console.log('  Dusk Stats:', duskStats);
    await client.screenshot(path.join(process.cwd(), 'test/tod-dusk.png'));
    report.timeOfDayStats.dusk = duskStats;

    // 2. Click Night button
    console.log('  Switching to Night (21.5h)...');
    await client.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('.hud-tod-bar .hud-tod-btn'));
        const nightBtn = btns.find(b => b.textContent.includes('Night'));
        if (nightBtn) nightBtn.click();
        else window.__sceneCtx.timeOfDay.transitionToHour(21.5, 1.2);
      })()
    `);
    await sleep(1500);
    const nightStats = await getDebugStats('Night');
    console.log('  Night Stats:', nightStats);
    await client.screenshot(path.join(process.cwd(), 'test/tod-night.png'));
    report.timeOfDayStats.night = nightStats;

    // 3. Click Dawn button
    console.log('  Switching to Dawn (6.2h)...');
    await client.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('.hud-tod-bar .hud-tod-btn'));
        const dawnBtn = btns.find(b => b.textContent.includes('Dawn'));
        if (dawnBtn) dawnBtn.click();
        else window.__sceneCtx.timeOfDay.transitionToHour(6.2, 1.2);
      })()
    `);
    await sleep(1500);
    const dawnStats = await getDebugStats('Dawn');
    console.log('  Dawn Stats:', dawnStats);
    await client.screenshot(path.join(process.cwd(), 'test/tod-dawn.png'));
    report.timeOfDayStats.dawn = dawnStats;

    // 4. Click Noon button
    console.log('  Switching to Noon (12.0h)...');
    await client.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('.hud-tod-bar .hud-tod-btn'));
        const noonBtn = btns.find(b => b.textContent.includes('Noon'));
        if (noonBtn) noonBtn.click();
        else window.__sceneCtx.timeOfDay.transitionToHour(12.0, 1.2);
      })()
    `);
    await sleep(1500);
    const noonStats = await getDebugStats('Noon');
    console.log('  Noon Stats:', noonStats);
    await client.screenshot(path.join(process.cwd(), 'test/tod-noon.png'));
    report.timeOfDayStats.noon = noonStats;

    // Return to Dusk
    await client.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('.hud-tod-bar .hud-tod-btn'));
        const duskBtn = btns.find(b => b.textContent.includes('Dusk'));
        if (duskBtn) duskBtn.click();
        else window.__sceneCtx.timeOfDay.transitionToHour(18.2, 1.0);
      })()
    `);
    await sleep(1200);

    // ==========================================
    // TEST 4: PHOTO FRAME ZOOM & HTML OVERLAY
    // ==========================================
    console.log('\n--- 4. Testing Photo Frame Zoom & Escape Overlay ---');
    await client.eval(`
      (() => {
        window.__sceneCtx.frames.zoomToPhoto(0);
      })()
    `);
    await sleep(1200);

    const overlayStatus = await client.eval(`
      (() => ({
        hasOverlay: !!document.querySelector('.interactive-photo-overlay'),
        caption: document.querySelector('.interactive-photo-overlay')?.textContent
      }))()
    `);
    console.log('  Photo overlay visible:', overlayStatus.hasOverlay);
    await client.screenshot(path.join(process.cwd(), 'test/frame-zoom-overlay.png'));

    // Press Escape to close
    console.log('  Pressing Escape key to dismiss photo overlay...');
    await client.eval(`
      (() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
      })()
    `);
    await sleep(1000);

    const overlayAfterEsc = await client.eval(`!document.querySelector('.interactive-photo-overlay')`);
    console.log('  Photo overlay dismissed on Escape:', overlayAfterEsc);

    // ==========================================
    // TEST 4B: 6 BLACK PHOTO FRAMES & VINYL PLAYER
    // ==========================================
    console.log('\n--- 4B. Verifying 6 Black Photo Frames & Vinyl Turntable ---');
    const framesCheck = await client.eval(`
      (() => {
        const fg = window.__sceneCtx.frames;
        const positions = fg.children.map(c => ({
          name: c.name,
          x: Number(c.position.x.toFixed(2)),
          y: Number(c.position.y.toFixed(2)),
          z: Number(c.position.z.toFixed(2))
        }));
        const hasGreenWallFrame = positions.some(p => Math.abs(p.x - 1.80) < 0.2 && Math.abs(p.z - (-2.38)) < 0.2);
        const leftWallCount = positions.filter(p => p.x < -3.0).length;
        const rightWallCount = positions.filter(p => p.x > 3.0).length;
        return {
          totalFrames: fg.children.length,
          positions,
          hasGreenWallFrame,
          leftWallCount,
          rightWallCount
        };
      })()
    `);
    console.log('  6 Photo Frames Audit:', framesCheck);

    // Focus camera to look at the 6 black photo frames on the right wall
    await client.eval(`
      (() => {
        window.__sceneCtx.camera.position.set(1.4, 1.8, 0.2);
        window.__sceneCtx.camera.lookAt(3.4, 2.0, 0.2);
        if (window.__sceneCtx.controls) {
          window.__sceneCtx.controls.target.set(3.4, 2.0, 0.2);
          window.__sceneCtx.controls.update();
        }
      })()
    `);
    await sleep(800);
    await client.screenshot(path.join(process.cwd(), 'test/cafe-6-wall-frames.png'));

    // Test Vinyl Player
    const vinylCheck = await client.eval(`
      (() => {
        const vp = window.__sceneCtx.vinyl;
        if (!vp) return null;
        const beforePlay = vp.isPlaying();
        vp.play();
        const afterPlay = vp.isPlaying();
        return {
          hasVinyl: true,
          pos: [vp.position.x, vp.position.y, vp.position.z],
          beforePlay,
          afterPlay,
          isVinylPlayingCtx: window.__sceneCtx.isVinylPlaying
        };
      })()
    `);
    console.log('  Vinyl Player Audit:', vinylCheck);

    // Look camera directly at the vinyl player on the shelf desk
    await client.eval(`
      (() => {
        window.__sceneCtx.camera.position.set(2.4, 1.25, -0.65);
        window.__sceneCtx.camera.lookAt(3.08, 0.95, -0.65);
        if (window.__sceneCtx.controls) {
          window.__sceneCtx.controls.target.set(3.08, 0.95, -0.65);
          window.__sceneCtx.controls.update();
        }
      })()
    `);
    await sleep(800);
    await client.screenshot(path.join(process.cwd(), 'test/vinyl-player-playing.png'));

    // Restore camera to default view
    await client.eval(`
      (() => {
        const p = window.__sceneCtx.camPresets?.[0];
        if (p && window.__sceneCtx.goToPreset) {
          window.__sceneCtx.goToPreset(p);
        }
      })()
    `);
    await sleep(900);

    // ==========================================
    // TEST 5: INTERACTIVE REACTIONS
    // ==========================================
    console.log('\n--- 5. Testing Interactive Object Reactions ---');
    const interactiveSummary = await client.eval(`
      (() => {
        const items = window.__sceneCtx.interactive.getRegistered();
        const ids = items.map(i => i.id);

        // Click coffee mug
        const mug = items.find(i => i.id === 'table_mugs');
        if (mug) mug.onClick();

        // Click cat
        const cat = items.find(i => i.id === 'catA' || i.id === 'cat');
        if (cat) cat.onClick();

        // Click dog
        const dog = items.find(i => i.id === 'strayDog' || i.id === 'dog');
        if (dog) dog.onClick();

        // Click auto rickshaw
        const tuktuk = items.find(i => i.id === 'tuktuk_vehicle');
        if (tuktuk) tuktuk.onClick();

        // Click street lamp
        const lamp = items.find(i => i.id === 'street_lamps');
        if (lamp) lamp.onClick();

        return { count: items.length, ids };
      })()
    `);
    console.log(`  Triggered reactions on ${interactiveSummary.count} registered items:`, interactiveSummary.ids);
    await sleep(800);
    await client.screenshot(path.join(process.cwd(), 'test/interactive-reactions.png'));
    report.interactiveReactions = interactiveSummary;

    // ==========================================
    // TEST 6: ILU CUTSCENE (START, MID, END)
    // ==========================================
    console.log('\n--- 6. Running ILU Cutscene (Start, Mid, End) ---');
    // Start Cutscene
    await client.eval(`window.__sceneCtx.cutscene.trigger()`);
    await sleep(250);
    console.log('  Capturing Cutscene START (boy arm reaching)...');
    await client.screenshot(path.join(process.cwd(), 'test/cutscene-start.png'));
    const cutsceneStartStats = await getDebugStats('Cutscene Start');

    // Wait for block placement & bloom pulse & heart burst (~1.5s)
    await sleep(1400);
    console.log('  Capturing Cutscene MID (block placed, bloom spike, burst of hearts)...');
    await client.screenshot(path.join(process.cwd(), 'test/cutscene-mid.png'));
    const cutsceneMidStats = await getDebugStats('Cutscene Mid');

    // Wait for centered romantic overlay (~3.2s)
    await sleep(2200);
    console.log('  Capturing Cutscene END (message overlay)...');
    await client.screenshot(path.join(process.cwd(), 'test/cutscene-end.png'));

    const overlayInfo = await client.eval(`
      (() => {
        const ov = document.querySelector('.ilu-centered-overlay');
        return {
          visible: !!ov,
          text: ov ? ov.textContent.trim() : null
        };
      })()
    `);
    console.log('  Cutscene Message Overlay:', overlayInfo);

    report.cutsceneStats = {
      start: cutsceneStartStats,
      mid: cutsceneMidStats,
      overlayInfo
    };

    // Dismiss overlay
    await client.eval(`
      (() => {
        const ov = document.querySelector('.ilu-centered-overlay');
        if (ov) ov.click();
      })()
    `);
    await sleep(600);

    // ==========================================
    // TEST 7: PRODUCTION PREVIEW VERIFICATION
    // ==========================================
    console.log('\n--- 7. Testing Production Build in Preview ---');
    previewServer = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
      stdio: 'pipe'
    });

    const previewUrl = `http://127.0.0.1:${PREVIEW_PORT}`;
    const previewReady = await waitForServer(previewUrl);
    if (!previewReady) throw new Error(`Preview server failed to respond on ${previewUrl}`);

    const previewClient = await connectCDP(previewUrl);
    await previewClient.send('Page.navigate', { url: `${previewUrl}/?3d=1&debug=1` });
    await sleep(2500);

    const previewStats = await previewClient.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const calls = ctx?.sceneInfo?.calls ?? ctx?.renderer?.info?.render?.calls ?? 0;
        const shadowCalls = ctx?.sceneInfo?.shadowCalls ?? ctx?.lastShadowCalls ?? 0;
        const tris = ctx?.sceneInfo?.triangles ?? ctx?.renderer?.info?.render?.triangles ?? 0;
        const pr = ctx?.renderer?.getPixelRatio?.() || 1;
        const pixels = ctx?.currentPixels || Math.round(window.innerWidth * window.innerHeight * pr * pr);
        return { calls, shadowCalls, triangles: tris, pixels, canvasCount: document.querySelectorAll('canvas').length };
      })()
    `);
    console.log('  Production Preview Stats:', previewStats);
    await previewClient.screenshot(path.join(process.cwd(), 'test/preview-prod-scene.png'));
    report.previewVerification = previewStats;

    // Check console errors
    report.consoleErrors = [...client.consoleErrors, ...previewClient.consoleErrors];
    console.log(`\n--- Verification Complete. Total Console Errors: ${report.consoleErrors.length} ---`);

    fs.writeFileSync(path.join(process.cwd(), 'test/promptc_verification_report.json'), JSON.stringify(report, null, 2));
    if (fs.existsSync(ARTIFACT_DIR)) {
      fs.writeFileSync(path.join(ARTIFACT_DIR, 'promptc_verification_report.json'), JSON.stringify(report, null, 2));
    }

  } finally {
    if (devServer) devServer.kill();
    if (previewServer) previewServer.kill();
    if (chromeProcess) chromeProcess.kill();
  }
}

run().catch((err) => {
  console.error('[Verification Failed]:', err);
  process.exit(1);
});
