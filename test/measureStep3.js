import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9394;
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
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(artPath, buf);
    fs.writeFileSync(testPath, buf);
    console.log(`[Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return artPath;
  }

  async setViewport(width = 1280, height = 720, deviceScaleFactor = 2) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile: false
    });
    await sleep(200);
  }

  async load(url) {
    await this.send('Page.navigate', { url });
    for (let i = 0; i < 60; i++) {
      const ready = await this.eval(
        'Boolean(window.__sceneCtx && window.__sceneCtx.renderer && window.__getPerfReport)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }
    await sleep(1500);
  }
}

async function connectCDP() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((p) => p.type === 'page');
        if (page && page.webSocketDebuggerUrl) {
          const ws = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise((resolve, reject) => {
            ws.onopen = resolve;
            ws.onerror = reject;
          });
          const client = new CDPClient(ws);
          await client.send('Runtime.enable');
          await client.send('Page.enable');
          return client;
        }
      }
    } catch {}
    await sleep(250);
  }
  throw new Error('Failed to connect to CDP');
}

async function sampleCondition(client, name, durationSeconds = 3) {
  console.log(`Sampling: ${name} (${durationSeconds}s)...`);
  const samples = [];
  const start = performance.now();

  while ((performance.now() - start) < durationSeconds * 1000) {
    const report = await client.eval('window.__getPerfReport()');
    if (report) samples.push(report);
    await sleep(200);
  }

  if (samples.length === 0) throw new Error('No samples captured');

  const avgFps = Math.round(samples.reduce((s, x) => s + x.fps, 0) / samples.length);
  const avgFrameCpu = +(samples.reduce((s, x) => s + x.frameCpuMs, 0) / samples.length).toFixed(2);
  const avgCalls = Math.round(samples.reduce((s, x) => s + x.calls, 0) / samples.length);
  const avgSceneCalls = Math.round(samples.reduce((s, x) => s + x.sceneCalls, 0) / samples.length);
  const avgShadowCalls = Math.round(samples.reduce((s, x) => s + x.shadowCalls, 0) / samples.length);
  const avgTriangles = Math.round(samples.reduce((s, x) => s + x.triangles, 0) / samples.length);
  const last = samples[samples.length - 1];

  return {
    name,
    fps: avgFps,
    frameCpuMs: avgFrameCpu,
    calls: avgCalls,
    sceneCalls: avgSceneCalls,
    shadowCalls: avgShadowCalls,
    triangles: avgTriangles,
    geometries: last.geometries,
    textures: last.textures,
    programs: last.programs,
    pixelRatio: last.pixelRatio,
    lightCount: last.lightTotal,
    lightsByType: last.lightsByType,
    shadowRefreshesPerSec: last.shadowRefreshesPerSec,
    updaterCount: last.updaterCount,
    slowestUpdaters: last.slowestUpdaters,
    composerPasses: last.composerPasses,
    qualityLevel: last.qualityLevel
  };
}

async function main() {
  console.log('=== STEP 3: RESOLUTION & POST BENCHMARK ===');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-step3-measure-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  try {
    const client = await connectCDP();
    // Simulate Retina display (DPR = 2.0)
    await client.setViewport(1280, 720, 2);
    await client.load(`http://localhost:${DEV_PORT}/?3d&perf=1&nointro&q=3`);

    const results = {};

    // 1. Verify and print pixel ratios per quality level on Retina
    console.log('\n--- Retina (DPR 2.0) Pixel Ratio Check per Quality Level ---');
    for (let q = 3; q >= 0; q--) {
      await client.eval(`window.__sceneCtx.setQualityLevel(${q})`);
      await sleep(500);
      const prInfo = await client.eval(`({
        level: window.__sceneCtx.qualityLevel,
        rendererDpr: window.__sceneCtx.renderer.getPixelRatio(),
        composerDpr: window.__sceneCtx.composer ? window.__sceneCtx.composer.pixelRatio : 1.0,
        passes: window.__getPerfReport().composerPasses
      })`);
      console.log(`Quality Q${prInfo.level}: Renderer DPR = ${prInfo.rendererDpr}, Composer DPR = ${prInfo.composerDpr}`);
      console.log(`  Passes: ${prInfo.passes}`);
      results[`retina_q${q}`] = prInfo;
    }

    // Check Eco mode pixel ratio
    await client.eval(`window.__sceneCtx.setEcoMode(true)`);
    await sleep(500);
    const ecoPrInfo = await client.eval(`({
      isEco: window.__sceneCtx.isEcoMode,
      rendererDpr: window.__sceneCtx.renderer.getPixelRatio(),
      composerDpr: window.__sceneCtx.composer ? window.__sceneCtx.composer.pixelRatio : 1.0
    })`);
    console.log(`Eco Mode: Renderer DPR = ${ecoPrInfo.rendererDpr}, Composer DPR = ${ecoPrInfo.composerDpr}`);
    results.eco_mode = ecoPrInfo;
    await client.eval(`window.__sceneCtx.setEcoMode(false)`);

    // Reset to Q3 and take screenshots at presets
    await client.eval(`window.__sceneCtx.setQualityLevel(3)`);
    await sleep(500);

    const presets = [
      { id: 'couple', label: 'Preset 1: Couple & Cookies', pos: [1.45, 1.45, -1.14], target: [2.85, 1.08, -1.71], file: 'step3-preset1-couple.png' },
      { id: 'espresso', label: 'Preset 2: L-Counter Gate & Espresso', pos: [1.55, 1.60, 0.10], target: [-0.85, 1.15, -2.45], file: 'step3-preset2-espresso.png' },
      { id: 'menu', label: 'Preset 3: Inside Café & Menu Screens', pos: [0.10, 1.65, 0.80], target: [-0.98, 1.95, -2.20], file: 'step3-preset3-menu.png' }
    ];

    for (const p of presets) {
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          ctx.camera.position.set(${p.pos[0]}, ${p.pos[1]}, ${p.pos[2]});
          if (ctx.controls) {
            ctx.controls.target.set(${p.target[0]}, ${p.target[1]}, ${p.target[2]});
            ctx.controls.update();
          }
        })()
      `);
      await sleep(1000);

      // Daytime (14:00)
      await client.eval('window.__sceneCtx.setTimeOfDay(14.0)');
      await sleep(1000);
      await client.screenshot(p.file);
      results[`${p.id}_day_q3`] = await sampleCondition(client, `${p.label} (Day, Q3)`, 3);

      // Nighttime (22:00)
      await client.eval('window.__sceneCtx.setTimeOfDay(22.0)');
      await sleep(1000);
      results[`${p.id}_night_q3`] = await sampleCondition(client, `${p.label} (Night, Q3)`, 3);
    }

    // Main View at Dusk (18.2)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(0, 1.8, 6.5);
        if (ctx.controls) {
          ctx.controls.target.set(0, 1.2, -2.25);
          ctx.controls.update();
        }
        ctx.setTimeOfDay(18.2);
      })()
    `);
    await sleep(1500);
    results.main_view_dusk_q3 = await sampleCondition(client, 'Main View (Dusk, Q3)', 4);

    const outPath = path.join(process.cwd(), 'test', 'step3_measurements_report.json');
    fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
    console.log(`[Step 3 Data Saved] -> ${outPath}`);
  } finally {
    chromeProcess.kill();
  }
}

main().catch((err) => {
  console.error('Step 3 benchmark failed:', err);
  process.exit(1);
});
