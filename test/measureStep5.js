import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9396;
const DEV_PORT = 5173;

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/407ea629-76a9-425b-9687-904495404a39';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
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
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const testPath = path.join(process.cwd(), 'test', filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    fs.writeFileSync(artPath, buffer);
    fs.writeFileSync(testPath, buffer);
    console.log(`[Screenshot Saved] -> ${filename} (${(buffer.length / 1024).toFixed(1)} KB)`);
  }
}

async function connectCDP(port) {
  const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
  const list = await listRes.json();
  const pageTarget = list.find((t) => t.type === 'page');
  if (!pageTarget) throw new Error('No page target found');
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  return new CDPClient(ws);
}

async function sampleStats(cdp, durationMs = 3000) {
  const samples = [];
  const start = Date.now();
  while (Date.now() - start < durationMs) {
    const rep = await cdp.eval(`(() => {
      if (window.__getPerfReport) return window.__getPerfReport();
      const ctx = window.__sceneCtx;
      if (!ctx) return null;
      return {
        fps: ctx.pacing?.getFps?.() ?? 60,
        frameCpuMs: ctx.pacing?.getFrameCpuMs?.() ?? 0,
        calls: ctx.sceneInfo?.calls ?? ctx.renderer.info.render.calls,
        sceneCalls: ctx.sceneInfo?.calls ?? ctx.renderer.info.render.calls,
        shadowCalls: ctx.sceneInfo?.shadowCalls ?? (ctx.lastShadowCalls || 0),
        triangles: ctx.sceneInfo?.triangles ?? ctx.renderer.info.render.triangles,
        geometries: ctx.renderer.info.memory.geometries,
        textures: ctx.renderer.info.memory.textures,
        programs: ctx.renderer.info.programs?.length ?? 0,
        pixelRatio: ctx.renderer.getPixelRatio(),
        lightCount: ctx.lights?.length ?? 6,
        shadowRefreshesPerSec: ctx.shadowRefreshesPerSec ?? 0,
        updaterCount: ctx.updaters?.length ?? 0,
        thermalGovernor: ctx.thermalGovernorState || null
      };
    })()`);
    if (rep) samples.push(rep);
    await sleep(250);
  }

  if (samples.length === 0) return null;

  const avg = (fn) => +(samples.reduce((acc, s) => acc + (fn(s) || 0), 0) / samples.length).toFixed(2);
  const last = samples[samples.length - 1];

  return {
    fps: Math.round(avg((s) => s.fps)),
    frameCpuMs: avg((s) => s.frameCpuMs),
    calls: Math.round(avg((s) => s.calls)),
    sceneCalls: Math.round(avg((s) => s.sceneCalls)),
    shadowCalls: Math.round(avg((s) => s.shadowCalls)),
    triangles: Math.round(avg((s) => s.triangles)),
    geometries: last.geometries,
    textures: last.textures,
    programs: last.programs,
    pixelRatio: last.pixelRatio,
    lightCount: last.lightCount,
    shadowRefreshesPerSec: Math.round(avg((s) => s.shadowRefreshesPerSec)),
    updaterCount: last.updaterCount,
    slowestUpdaters: last.slowestUpdaters || [],
    thermalGovernor: last.thermalGovernor
  };
}

async function runBenchmark() {
  console.log('=== STEP 5: THERMAL GOVERNOR BENCHMARK ===\n');

  const userDataDir = `/tmp/chrome-step5-${Date.now()}`;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-background-timer-throttling',
      '--window-size=1280,720',
      '--headless=new'
    ],
    { stdio: 'ignore' }
  );

  let cdp;
  for (let i = 0; i < 30; i++) {
    try {
      await sleep(400);
      cdp = await connectCDP(DEBUG_PORT);
      break;
    } catch {}
  }

  if (!cdp) {
    console.error('Failed to connect to headless Chrome');
    chromeProcess.kill();
    process.exit(1);
  }

  const results = {};

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const sceneUrl = `http://localhost:${DEV_PORT}/?3d=1&debug=1&perf=1&nointro=1`;
    console.log(`Navigating to ${sceneUrl}...`);
    await cdp.send('Page.navigate', { url: sceneUrl });

    // Wait for scene readiness
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.eval(`(() => {
        const ctx = window.__sceneCtx;
        return !!(ctx && ctx.shop && ctx.scene && ctx.camera && ctx.thermalGovernorState);
      })()`);
      if (ready) break;
      await sleep(500);
    }
    await sleep(2000);

    // 1. Initial Thermal Governor State
    const initialGovernorState = await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      return ctx.thermalGovernorState;
    })()`);
    console.log('--- Initial Thermal Governor State ---');
    console.log(JSON.stringify(initialGovernorState, null, 2));
    results.initialState = initialGovernorState;

    // 2. Sample Normal Steady State in Preset 1
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.setTimeOfDay?.(12.0);
      ctx.camera.position.set(1.45, 1.45, -1.14);
      ctx.controls?.target?.set(3.08, 0.88, -1.71);
      ctx.pacing?.markActive();
    })()`);
    await sleep(1500);
    await cdp.screenshot('step5-preset1-couple.png');
    console.log('Sampling Preset 1: Couple & Cookies (Day, Q3)...');
    results.couple_day_q3 = await sampleStats(cdp, 3000);

    // 3. Sample Preset 2 Espresso
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.camera.position.set(-0.15, 1.35, -2.25);
      ctx.controls?.target?.set(0.72, 1.08, -1.235);
      ctx.pacing?.markActive();
    })()`);
    await sleep(1500);
    await cdp.screenshot('step5-preset2-espresso.png');
    console.log('Sampling Preset 2: L-Counter Gate & Espresso (Day, Q3)...');
    results.espresso_day_q3 = await sampleStats(cdp, 3000);

    // 4. Sample Preset 3 Menu
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.camera.position.set(1.2, 1.45, -3.2);
      ctx.controls?.target?.set(-0.98, 2.22, -4.64);
      ctx.pacing?.markActive();
    })()`);
    await sleep(1500);
    await cdp.screenshot('step5-preset3-menu.png');
    console.log('Sampling Preset 3: Inside Café & Menu Screens (Day, Q3)...');
    results.menu_day_q3 = await sampleStats(cdp, 3000);

    // 5. Sample Main View (Dusk)
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.setTimeOfDay?.(18.2);
      const sc = ctx.shopCenter || { x: 0, y: 1.5, z: -2.25 };
      ctx.camera.position.set(sc.x + 0.5, sc.y + 1.2, sc.z + 8.5);
      ctx.controls?.target?.set(sc.x, sc.y, sc.z);
      ctx.pacing?.markActive();
    })()`);
    await sleep(1500);
    console.log('Sampling Main View (Dusk, Q3)...');
    results.main_view_dusk_q3 = await sampleStats(cdp, 3000);

    // 6. Test Compute Pressure API State Transitions
    console.log('\n--- Testing Compute Pressure API State Transitions ---');
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.setQualityLevel(3);
      ctx.setAutoQuality(true);
    })()`);
    await sleep(200);

    // Test 'serious'
    await cdp.eval(`window.__sceneCtx?.__simulatePressure('serious')`);
    await sleep(200);
    const seriousState = await cdp.eval(`(() => window.__sceneCtx?.thermalGovernorState)()`);
    console.log(`Compute Pressure 'serious': Level ${seriousState.level} | ${seriousState.reason}`);
    results.pressureSerious = seriousState;

    // Test 'critical'
    await cdp.eval(`window.__sceneCtx?.__simulatePressure('critical')`);
    await sleep(200);
    const criticalState = await cdp.eval(`(() => window.__sceneCtx?.thermalGovernorState)()`);
    console.log(`Compute Pressure 'critical': Level ${criticalState.level} | ${criticalState.reason}`);
    results.pressureCritical = criticalState;

    // Test 'nominal'
    await cdp.eval(`window.__sceneCtx?.__simulatePressure('nominal')`);
    await sleep(200);
    const nominalState = await cdp.eval(`(() => window.__sceneCtx?.thermalGovernorState)()`);
    console.log(`Compute Pressure 'nominal': Level ${nominalState.level} | ${nominalState.reason}`);
    results.pressureNominal = nominalState;

    // 7. Test Frame-Time Thermal Governor Fallback (10s sustained CPU load > 70% budget)
    console.log('\n--- Testing Frame-Time Thermal Governor Fallback (10s load) ---');
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.setQualityLevel(3);
      ctx.setAutoQuality(true);
      // Keep active profile (budget = 16.67ms, 70% = 11.67ms)
      ctx.pacing.setProfile('active');

      // Burn 13ms CPU time in an updater to exceed the 70% budget threshold
      ctx.__burnCpu = true;
      ctx.addUpdater((dt) => {
        if (ctx.__burnCpu) {
          const end = performance.now() + 13.0;
          while (performance.now() < end) {}
        }
      }, 'testCpuBurner');
    })()`);

    // Monitor for 11 seconds
    for (let s = 1; s <= 11; s++) {
      await sleep(1000);
      const intermediateState = await cdp.eval(`(() => window.__sceneCtx?.thermalGovernorState)()`);
      process.stdout.write(`\rSecond ${s}/11: Level ${intermediateState.level} | ${intermediateState.reason} (overBudget: ${intermediateState.overBudgetSec}s)`);
    }
    console.log('\n');

    const throttledState = await cdp.eval(`(() => window.__sceneCtx?.thermalGovernorState)()`);
    console.log('Throttled Governor State:', JSON.stringify(throttledState, null, 2));
    results.throttledState = throttledState;

    // Cleanup CPU burner
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      delete ctx.__burnCpu;
      ctx.pacing.setProfile(null);
    })()`);

    // 8. Test Manual Override
    console.log('\n--- Testing Manual Override ---');
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.setManualQualityLevel(3);
    })()`);
    await sleep(500);
    const manualState = await cdp.eval(`(() => window.__sceneCtx?.thermalGovernorState)()`);
    console.log('Manual Override State:', JSON.stringify(manualState, null, 2));
    results.manualOverrideState = manualState;

    // Save report
    const reportPath = path.join(process.cwd(), 'test', 'step5_measurements_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(results, null, 2));
    console.log(`\n[Step 5 Data Saved] -> ${reportPath}`);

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

runBenchmark();
