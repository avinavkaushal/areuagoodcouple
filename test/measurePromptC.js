import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9399;
const DEV_PORT = 5173;

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/407ea629-76a9-425b-9687-904495404a39';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runBenchmark() {
  console.log('=== PROMPT C BENCHMARK (Shadows, Park & Presets) ===\n');

  const userDataDir = `/tmp/chrome-prompt-c-${Date.now()}`;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,720',
      '--headless=new'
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
            pacingProfile: ctx.pacing?.getProfile?.() || 'active'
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
      pacingProfile: last.pacingProfile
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
        if (!ctx) return;
        if (ctx.setTimeOfDay) ctx.setTimeOfDay(12.0);
        else if (ctx.timeOfDay?.setHour) ctx.timeOfDay.setHour(12.0);
      })()`
    });
    await sleep(1500);

    // 1. Street View (Preset 0 / Broad view)
    console.log('Testing Street View (Broad view)...');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return;
        ctx.camera.position.set(0.0, 1.8, 5.2);
        ctx.camera.lookAt(0.0, 1.4, -2.25);
        if (ctx.controls) {
          ctx.controls.target.set(0.0, 1.4, -2.25);
          ctx.controls.update();
        }
        ctx.pacing?.markActive();
      })()`
    });
    await sleep(2500);
    await screenshot('promptc-street-view.png');
    results.street_view = await sampleStats(3000);
    console.log('Street View stats:', results.street_view);

    // 2. Preset 1: Couple, specs & cookies
    console.log('Testing Preset 1: Couple & Cookies...');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return;
        ctx.camera.position.set(1.45, 1.45, -1.14);
        ctx.camera.lookAt(3.08, 0.88, -1.71);
        if (ctx.controls) {
          ctx.controls.target.set(3.08, 0.88, -1.71);
          ctx.controls.update();
        }
        ctx.pacing?.markActive();
      })()`
    });
    await sleep(2500);
    await screenshot('promptc-preset1-couple.png');
    results.preset1_couple = await sampleStats(3000);
    console.log('Preset 1 stats:', results.preset1_couple);

    // 3. Preset 2: Right Counter / ILU & Biscuits
    console.log('Testing Preset 2: Right Counter & Espresso...');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return;
        ctx.camera.position.set(-0.15, 1.35, -2.25);
        ctx.camera.lookAt(0.72, 1.08, -1.235);
        if (ctx.controls) {
          ctx.controls.target.set(0.72, 1.08, -1.235);
          ctx.controls.update();
        }
        ctx.pacing?.markActive();
      })()`
    });
    await sleep(2500);
    await screenshot('promptc-preset2-espresso.png');
    results.preset2_espresso = await sampleStats(3000);
    console.log('Preset 2 stats:', results.preset2_espresso);

    // 4. Preset 3: Menu & Kiosk view
    console.log('Testing Preset 3: Menu Screens & Kiosk...');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return;
        ctx.camera.position.set(1.2, 1.45, -3.2);
        ctx.camera.lookAt(-0.98, 2.22, -4.64);
        if (ctx.controls) {
          ctx.controls.target.set(-0.98, 2.22, -4.64);
          ctx.controls.update();
        }
        ctx.pacing?.markActive();
      })()`
    });
    await sleep(2500);
    await screenshot('promptc-preset3-menu.png');
    results.preset3_menu = await sampleStats(3000);
    console.log('Preset 3 stats:', results.preset3_menu);

    // 5. Park View
    console.log('Testing Park View...');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return;
        ctx.camera.position.set(18.0, 2.0, 22.0);
        ctx.camera.lookAt(25.0, 0.8, 32.0);
        if (ctx.controls) {
          ctx.controls.target.set(25.0, 0.8, 32.0);
          ctx.controls.update();
        }
        ctx.pacing?.markActive();
      })()`
    });
    await sleep(2500);
    await screenshot('promptc-park-view.png');
    results.park_view = await sampleStats(3000);
    console.log('Park View stats:', results.park_view);

    // 6. Idle Throttle Verification
    console.log('Testing Idle Governor Pacing (waiting 8s for idle profile)...');
    await sleep(8000);
    results.idle_stats = await sampleStats(3000);
    console.log('Idle Pacing stats:', results.idle_stats);

    // 7. Active Wakeup Verification
    console.log('Waking up to Active profile...');
    await send('Runtime.evaluate', {
      expression: `(() => {
        const ctx = window.__sceneCtx;
        ctx.pacing?.markActive();
      })()`
    });
    await sleep(1500);
    results.active_stats = await sampleStats(3000);
    console.log('Active Pacing stats:', results.active_stats);

    const outPath = path.join(process.cwd(), 'test', 'prompt_c_measurements.json');
    fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
    console.log(`\nBenchmark completed successfully! Results written to ${outPath}`);
  } catch (err) {
    console.error('Benchmark error:', err);
  } finally {
    try { chromeProcess.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

runBenchmark();
