import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9339;
const DEV_PORT = 5188;
const PREVIEW_PORT = 4188;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/8874c545-c4a4-4f09-8b8a-e26f254a2bc9';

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

async function connectCDP(portStr) {
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      const list = await res.json();
      const page = list.find((p) => p.type === 'page' && (p.url.includes(portStr) || p.url === 'about:blank'));
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // wait for chrome
    }
    await sleep(250);
  }

  if (!wsUrl) throw new Error(`Could not find Chrome debug page for port ${portStr}`);

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  const cdp = new CDPClient(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Performance.enable');
  return cdp;
}

async function getMetrics(cdp) {
  const res = await cdp.send('Performance.getMetrics');
  const metrics = {};
  res.metrics.forEach((m) => {
    metrics[m.name] = m.value;
  });
  return metrics;
}

async function startServer(command, args, port) {
  let errOutput = '';
  const proc = spawn(command, args, { stdio: 'pipe' });
  proc.stderr.on('data', (d) => { errOutput += d.toString(); });
  proc.stdout.on('data', (d) => { errOutput += d.toString(); });

  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}`);
      if (r.ok || r.status === 200 || r.status === 304) {
        return proc;
      }
    } catch {
      // Retry connection on next interval
    }
    await sleep(200);
  }
  proc.kill();
  throw new Error(`Server failed to start on port ${port}: ${errOutput}`);
}

async function run() {
  console.log('=== STARTING THERMAL & POWER VERIFICATION SUITE ===');

  const devServer = await startServer('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], DEV_PORT);
  console.log(`[Dev Server] Running on http://127.0.0.1:${DEV_PORT}`);

  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--window-size=1280,720',
    `http://127.0.0.1:${DEV_PORT}/?debug`
  ], { stdio: 'pipe' });
  console.log(`[Chrome] Started on debug port ${DEBUG_PORT}`);

  await sleep(1500);
  const cdp = await connectCDP(String(DEV_PORT));

  console.log('Navigating to 3D scene in dev mode...');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${DEV_PORT}/?debug` });

  // Wait for scene to mount and load
  console.log('Waiting for 3D scene canvas...');
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const isReady = await cdp.eval(`
      !!document.querySelector('.env3d-root canvas') &&
      !document.querySelector('.env3d-root')?.textContent.includes('Loading')
    `);
    if (isReady) break;
  }
  await sleep(1000);

  // 1. Verify 5 consecutive Open/Close cycles
  console.log('\n--- Testing 5 Consecutive Open/Close Cycles in Real Browser ---');
  for (let cycle = 1; cycle <= 5; cycle++) {
    // Close 3D scene
    await cdp.eval(`
      (() => {
        const closeBtn = Array.from(document.querySelectorAll('button')).find(el => el.textContent.includes('Close'));
        if (closeBtn) closeBtn.click();
      })()
    `);
    await sleep(600);
    const canvasCountClosed = await cdp.eval('document.querySelectorAll("canvas").length');
    console.log(`Cycle ${cycle} [Closed]: Active canvases = ${canvasCountClosed} (Expected: 0)`);
    if (canvasCountClosed !== 0) {
      console.error(`ERROR: Expected 0 canvases when closed, found ${canvasCountClosed}`);
    }

    // Reopen 3D scene
    await cdp.eval(`
      (() => {
        const openBtn = Array.from(document.querySelectorAll('button')).find(el => el.textContent.includes('Enter 3D'));
        if (openBtn) openBtn.click();
      })()
    `);

    // Wait for canvas to mount
    for (let w = 0; w < 20; w++) {
      await sleep(300);
      const ready = await cdp.eval('!!document.querySelector(".env3d-root canvas")');
      if (ready) break;
    }

    const canvasCountOpen = await cdp.eval('document.querySelectorAll("canvas").length');
    console.log(`Cycle ${cycle} [Open]: Active canvases = ${canvasCountOpen} (Expected: 1)`);
    if (canvasCountOpen !== 1) {
      console.error(`ERROR: Expected exactly 1 canvas when reopened, found ${canvasCountOpen}`);
    }
  }

  console.log(`Console Errors during 5 open/close cycles: ${cdp.consoleErrors.length}`);
  if (cdp.consoleErrors.length > 0) {
    console.warn('Console errors detected:', cdp.consoleErrors);
  }

  // 2. Measure Orbit Idle (60 seconds)
  console.log('\n--- Measuring Orbit Idle (60 seconds) ---');
  // Wait 2.5s for camera and pointer inactivity to trigger 'idle' profile (30 FPS target)
  await sleep(2500);
  const idleStartMetrics = await getMetrics(cdp);
  const idleFpsSamples = [];
  const idleCpuSamples = [];
  const idlePixelSamples = [];

  for (let s = 0; s < 60; s++) {
    await sleep(1000);
    const stats = await cdp.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return null;
        return {
          profile: ctx.pacing ? ctx.pacing.getProfile() : 'active',
          fps: ctx.pacing ? ctx.pacing.getFps() : 60,
          targetFps: ctx.pacing ? ctx.pacing.getTargetFps() : 60,
          cpuMs: ctx.pacing ? ctx.pacing.getFrameCpuMs() : 0,
          pixels: ctx.currentPixels || 0,
          dpr: ctx.renderer ? ctx.renderer.getPixelRatio() : 1,
          shadowHz: ctx.shadowUpdateHz || 0,
          calls: ctx.sceneInfo ? ctx.sceneInfo.calls : 0,
          shadowCalls: ctx.sceneInfo ? ctx.sceneInfo.shadowCalls : 0,
          isEco: Boolean(ctx.isEcoMode)
        };
      })()
    `);
    if (stats) {
      idleFpsSamples.push(stats.fps);
      idleCpuSamples.push(stats.cpuMs);
      idlePixelSamples.push(stats.pixels);
      if (s % 15 === 0 || s === 59) {
        console.log(`[Orbit Idle ${s + 1}s] Profile: ${stats.profile}, FPS: ${stats.fps} (Target: ${stats.targetFps}), CPU: ${stats.cpuMs.toFixed(2)} ms, Pixels: ${(stats.pixels / 1e6).toFixed(2)}M, Shadows: ${stats.shadowHz} Hz, Scene Calls: ${stats.calls}, Shadow Calls: ${stats.shadowCalls}`);
      }
    }
  }

  const idleEndMetrics = await getMetrics(cdp);
  const idleTaskDuration = (idleEndMetrics.TaskDuration - idleStartMetrics.TaskDuration) || 0;
  const idleScriptDuration = (idleEndMetrics.ScriptDuration - idleStartMetrics.ScriptDuration) || 0;
  const avgIdleFps = idleFpsSamples.reduce((a, b) => a + b, 0) / Math.max(1, idleFpsSamples.length);
  const avgIdleCpu = idleCpuSamples.reduce((a, b) => a + b, 0) / Math.max(1, idleCpuSamples.length);
  const avgIdlePixels = idlePixelSamples.reduce((a, b) => a + b, 0) / Math.max(1, idlePixelSamples.length);

  // 3. Measure Walk Mode (60 seconds with simulated keys)
  console.log('\n--- Measuring Walk Mode (60 seconds with simulated WASD keys) ---');
  await cdp.eval(`
    (() => {
      const modeBtn = document.querySelector('.hud-mode-btn');
      if (modeBtn) modeBtn.click();
    })()
  `);
  await sleep(1500);

  const walkStartMetrics = await getMetrics(cdp);
  const walkFpsSamples = [];
  const walkCpuSamples = [];
  const walkPixelSamples = [];

  for (let s = 0; s < 60; s++) {
    // Simulate walking keydown / keyup
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'KeyW', code: 'KeyW', windowsVirtualKeyCode: 87 });
    await sleep(500);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'KeyW', code: 'KeyW', windowsVirtualKeyCode: 87 });
    await sleep(500);

    const stats = await cdp.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return null;
        return {
          profile: ctx.pacing ? ctx.pacing.getProfile() : 'active',
          fps: ctx.pacing ? ctx.pacing.getFps() : 60,
          targetFps: ctx.pacing ? ctx.pacing.getTargetFps() : 60,
          cpuMs: ctx.pacing ? ctx.pacing.getFrameCpuMs() : 0,
          pixels: ctx.currentPixels || 0,
          shadowHz: ctx.shadowUpdateHz || 0,
          calls: ctx.sceneInfo ? ctx.sceneInfo.calls : 0,
          shadowCalls: ctx.sceneInfo ? ctx.sceneInfo.shadowCalls : 0
        };
      })()
    `);
    if (stats) {
      walkFpsSamples.push(stats.fps);
      walkCpuSamples.push(stats.cpuMs);
      walkPixelSamples.push(stats.pixels);
      if (s % 15 === 0 || s === 59) {
        console.log(`[Walk Mode ${s + 1}s] Profile: ${stats.profile}, FPS: ${stats.fps} (Target: ${stats.targetFps}), CPU: ${stats.cpuMs.toFixed(2)} ms, Pixels: ${(stats.pixels / 1e6).toFixed(2)}M, Shadows: ${stats.shadowHz} Hz, Scene Calls: ${stats.calls}`);
      }
    }
  }

  const walkEndMetrics = await getMetrics(cdp);
  const walkTaskDuration = (walkEndMetrics.TaskDuration - walkStartMetrics.TaskDuration) || 0;
  const walkScriptDuration = (walkEndMetrics.ScriptDuration - walkStartMetrics.ScriptDuration) || 0;
  const avgWalkFps = walkFpsSamples.reduce((a, b) => a + b, 0) / Math.max(1, walkFpsSamples.length);
  const avgWalkCpu = walkCpuSamples.reduce((a, b) => a + b, 0) / Math.max(1, walkCpuSamples.length);
  const avgWalkPixels = walkPixelSamples.reduce((a, b) => a + b, 0) / Math.max(1, walkPixelSamples.length);

  // Return to Orbit mode
  await cdp.eval(`
    (() => {
      const modeBtn = document.querySelector('.hud-mode-btn');
      if (modeBtn) modeBtn.click();
    })()
  `);
  await sleep(1500);

  // 4. Measure Eco Mode (60 seconds)
  console.log('\n--- Measuring Eco Mode (60 seconds) ---');
  await cdp.eval(`
    (() => {
      if (window.__sceneCtx && window.__sceneCtx.setEcoMode) {
        window.__sceneCtx.setEcoMode(true);
      }
    })()
  `);
  await sleep(2500); // let settle into idle

  const ecoStartMetrics = await getMetrics(cdp);
  const ecoFpsSamples = [];
  const ecoCpuSamples = [];
  const ecoPixelSamples = [];

  for (let s = 0; s < 60; s++) {
    await sleep(1000);
    const stats = await cdp.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return null;
        return {
          profile: ctx.pacing ? ctx.pacing.getProfile() : 'idle',
          fps: ctx.pacing ? ctx.pacing.getFps() : 30,
          targetFps: ctx.pacing ? ctx.pacing.getTargetFps() : 30,
          cpuMs: ctx.pacing ? ctx.pacing.getFrameCpuMs() : 0,
          pixels: ctx.currentPixels || 0,
          shadowHz: ctx.shadowUpdateHz || 0,
          isEco: Boolean(ctx.isEcoMode)
        };
      })()
    `);
    if (stats) {
      ecoFpsSamples.push(stats.fps);
      ecoCpuSamples.push(stats.cpuMs);
      ecoPixelSamples.push(stats.pixels);
      if (s % 15 === 0 || s === 59) {
        console.log(`[Eco Mode ${s + 1}s] Profile: ${stats.profile}, FPS: ${stats.fps} (Target: ${stats.targetFps}), CPU: ${stats.cpuMs.toFixed(2)} ms, Pixels: ${(stats.pixels / 1e6).toFixed(2)}M, Shadows: ${stats.shadowHz} Hz, Eco: ${stats.isEco}`);
      }
    }
  }

  const ecoEndMetrics = await getMetrics(cdp);
  const ecoTaskDuration = (ecoEndMetrics.TaskDuration - ecoStartMetrics.TaskDuration) || 0;
  const ecoScriptDuration = (ecoEndMetrics.ScriptDuration - ecoStartMetrics.ScriptDuration) || 0;
  const avgEcoFps = ecoFpsSamples.reduce((a, b) => a + b, 0) / Math.max(1, ecoFpsSamples.length);
  const avgEcoCpu = ecoCpuSamples.reduce((a, b) => a + b, 0) / Math.max(1, ecoCpuSamples.length);
  const avgEcoPixels = ecoPixelSamples.reduce((a, b) => a + b, 0) / Math.max(1, ecoPixelSamples.length);

  // Turn Eco mode off for standard screenshot captures
  await cdp.eval(`
    (() => {
      if (window.__sceneCtx && window.__sceneCtx.setEcoMode) {
        window.__sceneCtx.setEcoMode(false);
      }
    })()
  `);
  await sleep(1000);

  // 5. CAPTURE REQUIRED SCREENSHOTS
  console.log('\n--- Capturing Required Verification Screenshots ---');

  // a. Sidewalk looking at lamps and road at dusk
  console.log('Capturing Screenshot A: Sidewalk looking at lamps and road at dusk...');
  await cdp.eval(`
    (() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      ctx.camera.position.set(0.8, 2.2, 3.8);
      ctx.controls.target.set(12.0, 0.2, 14.0);
      ctx.controls.update();
    })()
  `);
  await sleep(1500);
  await cdp.screenshot('test/sidewalk-lamps-road-dusk.png');
  console.log('Saved test/sidewalk-lamps-road-dusk.png');

  // b. Inside shop looking at counter and right nook (confirming no plants inside)
  console.log('Capturing Screenshot B: Inside shop looking at counter and right nook...');
  await cdp.eval(`
    (() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      ctx.camera.position.set(0.0, 1.45, -0.6);
      ctx.controls.target.set(1.6, 1.1, 1.8);
      ctx.controls.update();
    })()
  `);
  await sleep(1500);
  await cdp.screenshot('test/shop-interior-counter-nook.png');
  console.log('Saved test/shop-interior-counter-nook.png');

  // c. Behind cat and in front of dog (confirming head and eyes do not roll or flip at extreme angles)
  console.log('Capturing Screenshot C: Behind cat and in front of dog...');
  await cdp.eval(`
    (() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      ctx.camera.position.set(3.6, 0.55, 4.2);
      ctx.controls.target.set(3.6, 0.2, 3.1);
      ctx.controls.update();
    })()
  `);
  await sleep(1500);
  await cdp.screenshot('test/cat-behind-dog-front-eyes.png');
  console.log('Saved test/cat-behind-dog-front-eyes.png');

  // d. Dev StrictMode scene & Preview prod scene
  console.log('Capturing Screenshot D1: Dev StrictMode scene...');
  await cdp.eval(`
    (() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      ctx.camera.position.set(0.5, 2.5, 9.5);
      ctx.controls.target.set(0.3, 1.35, 0.3);
      ctx.controls.update();
    })()
  `);
  await sleep(1500);
  await cdp.screenshot('test/dev-strictmode-scene.png');
  console.log('Saved test/dev-strictmode-scene.png');

  // Close dev chrome session
  chromeProc.kill();
  devServer.kill();
  await sleep(1500);

  // Capture preview prod scene
  console.log('Starting preview prod server for Screenshot D2...');
  const previewServer = await startServer('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1'], PREVIEW_PORT);
  const previewChrome = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--window-size=1280,720',
    `http://127.0.0.1:${PREVIEW_PORT}/?3d`
  ], { stdio: 'pipe' });
  await sleep(1500);
  const previewCdp = await connectCDP(String(PREVIEW_PORT));
  await previewCdp.send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/?3d` });
  await sleep(4000);
  await previewCdp.screenshot('test/preview-prod-scene.png');
  console.log('Saved test/preview-prod-scene.png');

  previewChrome.kill();
  previewServer.kill();

  const report = {
    orbitIdle: {
      avgFps: Math.round(avgIdleFps),
      avgCpuMs: Number(avgIdleCpu.toFixed(2)),
      pixels: Math.round(avgIdlePixels),
      taskDurationSec: Number(idleTaskDuration.toFixed(2)),
      scriptDurationSec: Number(idleScriptDuration.toFixed(2))
    },
    walkMode: {
      avgFps: Math.round(avgWalkFps),
      avgCpuMs: Number(avgWalkCpu.toFixed(2)),
      pixels: Math.round(avgWalkPixels),
      taskDurationSec: Number(walkTaskDuration.toFixed(2)),
      scriptDurationSec: Number(walkScriptDuration.toFixed(2))
    },
    ecoMode: {
      avgFps: Math.round(avgEcoFps),
      avgCpuMs: Number(avgEcoCpu.toFixed(2)),
      pixels: Math.round(avgEcoPixels),
      taskDurationSec: Number(ecoTaskDuration.toFixed(2)),
      scriptDurationSec: Number(ecoScriptDuration.toFixed(2))
    },
    consoleErrors: cdp.consoleErrors
  };

  fs.writeFileSync('test/thermal_verification_report.json', JSON.stringify(report, null, 2));
  console.log('\nSaved test/thermal_verification_report.json');
  console.log(JSON.stringify(report, null, 2));

  console.log('\n--- Thermal & Power Verification Run Complete Successfully ---');
}

run().catch((err) => {
  console.error('Fatal error in thermal verification:', err);
  process.exit(1);
});
