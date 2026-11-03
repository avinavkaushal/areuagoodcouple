import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9489;
const DEV_PORT = 5173;

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/407ea629-76a9-425b-9687-904495404a39';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runPromptDMeasurements() {
  console.log('=== RUNNING PROMPT D MEASUREMENTS (Camera-following Shadow Frustum) ===\n');

  const userDataDir = `/tmp/chrome-prompt-d-${Date.now()}`;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,720',
      '--headless=new',
      '--disable-extensions'
    ],
    { stdio: 'ignore' }
  );

  await sleep(2500);

  let list;
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      list = await res.json();
      break;
    } catch {
      await sleep(500);
    }
  }

  const page = list?.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => { ws.onopen = resolve; });

  let id = 1;
  const send = (method, params = {}) => new Promise((resolve) => {
    const curId = id++;
    const handler = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id === curId) {
        ws.removeEventListener('message', handler);
        resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id: curId, method, params }));
  });

  const screenshot = async (filename) => {
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const testPath = path.join(process.cwd(), 'test', filename);
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    fs.writeFileSync(artPath, buffer);
    fs.writeFileSync(testPath, buffer);
    console.log(`[Screenshot Saved] -> ${filename} (${(buffer.length / 1024).toFixed(1)} KB)`);
  };

  const sampleStats = async (durationMs = 3000) => {
    const samples = [];
    const start = Date.now();
    while (Date.now() - start < durationMs) {
      const evalRes = await send('Runtime.evaluate', {
        expression: `(() => {
          const ctx = window.__sceneCtx;
          if (!ctx || !ctx.renderer) return null;
          const info = ctx.renderer.info;
          const lastShadow = ctx.lastShadowCalls || 0;
          const totalCalls = info.render.calls;
          const sceneCalls = Math.max(0, totalCalls - lastShadow);

          return {
            fps: ctx.pacing?.getFps?.() ?? 60,
            frameCpuMs: ctx.pacing?.getFrameCpuMs?.() ?? 0,
            totalCalls,
            sceneCalls,
            shadowCalls: lastShadow,
            triangles: info.render.triangles,
            pixelRatio: ctx.renderer.getPixelRatio(),
            shadowRefreshesPerSec: ctx.shadowRefreshesPerSec ?? 0,
            pacingProfile: ctx.pacing?.getProfile?.() || 'active',
            shadowCallers: { ...(ctx.shadowCallerRates || {}) }
          };
        })()`,
        returnByValue: true
      });
      const rep = evalRes?.result?.value;
      if (rep) samples.push(rep);
      await sleep(250);
    }

    if (samples.length === 0) return null;

    const avg = (fn) => +(samples.reduce((acc, s) => acc + (fn(s) || 0), 0) / samples.length).toFixed(2);
    const last = samples[samples.length - 1];

    return {
      fps: Math.round(avg((s) => s.fps)),
      frameCpuMs: avg((s) => s.frameCpuMs),
      totalCalls: Math.round(avg((s) => s.totalCalls)),
      sceneCalls: Math.round(avg((s) => s.sceneCalls)),
      shadowCalls: Math.round(avg((s) => s.shadowCalls)),
      triangles: Math.round(avg((s) => s.triangles)),
      pixelRatio: last.pixelRatio,
      shadowRefreshesPerSec: Math.round(avg((s) => s.shadowRefreshesPerSec)),
      pacingProfile: last.pacingProfile,
      shadowCallers: last.shadowCallers
    };
  };

  const results = {};

  try {
    const sceneUrl = `http://localhost:${DEV_PORT}/?3d=1&debug=1&perf=1&nointro=1`;
    console.log(`Navigating to ${sceneUrl}...`);
    await send('Page.navigate', { url: sceneUrl });
    await sleep(6000);

    // Set Noon daylight
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        if (ctx && typeof ctx.setTimeOfDay === 'function') {
          ctx.setTimeOfDay(12.0); // Noon
        }
      })()`
    });
    await sleep(2000);

    // 1. Street View (Main)
    console.log('\n--- 1. STREET VIEW (Main Camera) ---');
    results.street_view = await sampleStats(3500);
    console.log('Street View Stats:', results.street_view);
    await screenshot('promptd-street-view.png');

    // 2. Preset 1: Couple Close-Up
    console.log('\n--- 2. PRESET 1: COUPLE CLOSE-UP ---');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(2.4, 1.45, 1.85);
        ctx.controls.target.set(1.35, 1.05, 0.55);
        ctx.controls.update();
        ctx.updateShadowFrustum(true);
        ctx.requestShadowUpdate('preset-click');
      })()`
    });
    await sleep(3500);
    results.preset1_couple = await sampleStats(3500);
    console.log('Preset 1 Stats:', results.preset1_couple);
    await screenshot('promptd-preset1-couple.png');

    // 3. Preset 2: Espresso Machine
    console.log('\n--- 3. PRESET 2: ESPRESSO MACHINE ---');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(-0.2, 1.5, 1.5);
        ctx.controls.target.set(-0.75, 1.15, 0.45);
        ctx.controls.update();
        ctx.updateShadowFrustum(true);
        ctx.requestShadowUpdate('preset-click');
      })()`
    });
    await sleep(3500);
    results.preset2_espresso = await sampleStats(3500);
    console.log('Preset 2 Stats:', results.preset2_espresso);
    await screenshot('promptd-preset2-espresso.png');

    // 4. Preset 3: Menu View
    console.log('\n--- 4. PRESET 3: CAFE MENU ---');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(0.1, 1.4, 0.7);
        ctx.controls.target.set(0.05, 1.35, -0.75);
        ctx.controls.update();
        ctx.updateShadowFrustum(true);
        ctx.requestShadowUpdate('preset-click');
      })()`
    });
    await sleep(3500);
    results.preset3_menu = await sampleStats(3500);
    console.log('Preset 3 Stats:', results.preset3_menu);
    await screenshot('promptd-preset3-menu.png');

    // 5. Park View
    console.log('\n--- 5. PARK VIEW ---');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(18.0, 4.5, -5.0);
        ctx.controls.target.set(12.0, 1.5, 0.0);
        ctx.controls.update();
        ctx.updateShadowFrustum(true);
        ctx.requestShadowUpdate('preset-click');
      })()`
    });
    await sleep(3500);
    results.park_view = await sampleStats(3500);
    console.log('Park View Stats:', results.park_view);
    await screenshot('promptd-park-view.png');

    // 6. Test Active vs Idle Shadow Refreshes & Callers
    console.log('\n--- 6. SHADOW REFRESHES: ACTIVE VS IDLE ---');
    // Force active profile
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        ctx.pacing.markActive();
      })()`
    });
    await sleep(1500);
    const activeStats = await sampleStats(3000);
    console.log('Active Profile Shadows:', {
      profile: activeStats.pacingProfile,
      fps: activeStats.fps,
      shadowRefreshesPerSec: activeStats.shadowRefreshesPerSec,
      shadowCallers: activeStats.shadowCallers
    });

    // Wait for idle profile (3 seconds of stillness)
    console.log('Waiting for idle transition (3.5s)...');
    await sleep(3500);
    const idleStats = await sampleStats(4000);
    console.log('Idle Profile Shadows:', {
      profile: idleStats.pacingProfile,
      fps: idleStats.fps,
      shadowRefreshesPerSec: idleStats.shadowRefreshesPerSec,
      shadowCallers: idleStats.shadowCallers
    });

    results.shadow_active = activeStats;
    results.shadow_idle = idleStats;

    const outPath = path.join(process.cwd(), 'test', 'prompt_d_measurements.json');
    fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
    console.log(`\nResults saved to ${outPath}`);

  } catch (err) {
    console.error('Benchmark error:', err);
  } finally {
    try {
      chromeProcess.kill();
    } catch {}
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

runPromptDMeasurements();
