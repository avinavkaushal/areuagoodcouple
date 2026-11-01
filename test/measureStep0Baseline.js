import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9399;
const DEV_PORT = 5173;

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

  async setViewport(width = 1280, height = 720) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false
    });
    await sleep(200);
  }

  async load(url) {
    await this.setViewport(1280, 720);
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

  if (samples.length === 0) return null;

  // Average the numeric fields
  const avg = (fn) => samples.reduce((acc, s) => acc + fn(s), 0) / samples.length;
  const last = samples[samples.length - 1];

  return {
    name,
    fps: Math.round(avg((s) => s.fps)),
    frameCpuMs: +(avg((s) => s.frameCpuMs).toFixed(2)),
    calls: Math.round(avg((s) => s.calls)),
    sceneCalls: Math.round(avg((s) => s.sceneCalls)),
    shadowCalls: Math.round(avg((s) => s.shadowCalls)),
    triangles: Math.round(avg((s) => s.triangles)),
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
  console.log('=== STEP 0: BASELINE MEASUREMENT BENCHMARK ===');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-step0-measure-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  try {
    const client = await connectCDP();
    await client.load(`http://localhost:${DEV_PORT}/?3d&perf=1&nointro&q=3`);

    const baselineResults = {};

    // 1. Three Camera Presets (at Day/Noon and Night, Q3)
    console.log('\n--- Measuring Camera Presets ---');
    const presets = [
      { id: 'couple', label: 'Preset 1: Couple & Cookies', pos: [1.45, 1.45, -1.14], target: [2.85, 1.08, -1.71] },
      { id: 'espresso', label: 'Preset 2: L-Counter Gate & Espresso', pos: [1.55, 1.60, 0.10], target: [-0.85, 1.15, -2.45] },
      { id: 'menu', label: 'Preset 3: Inside Café & Menu Screens', pos: [0.10, 1.65, 0.80], target: [-0.98, 1.95, -2.20] }
    ];

    for (const p of presets) {
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          ctx.setTimeOfDay(12.0); // Day/Noon
          ctx.camera.position.set(${p.pos.join(',')});
          ctx.camera.lookAt(${p.target.join(',')});
          ctx.camera.updateMatrixWorld(true);
          if (ctx.controls) ctx.controls.target.set(${p.target.join(',')});
          ctx.pacing?.markActive();
        })()
      `);
      await sleep(1000);
      baselineResults[`${p.id}_day_q3`] = await sampleCondition(client, `${p.label} (Day, Q3)`, 4);

      // Night
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          ctx.setTimeOfDay(21.5); // Night
          ctx.pacing?.markActive();
        })()
      `);
      await sleep(1000);
      baselineResults[`${p.id}_night_q3`] = await sampleCondition(client, `${p.label} (Night, Q3)`, 4);
    }

    // 2. Free-Walk Mode (Day & Night, Q3)
    console.log('\n--- Measuring Free-Walk Mode ---');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.setTimeOfDay(12.0);
        if (ctx.walk?.enter) ctx.walk.enter();
        else if (ctx.btnWalk) ctx.btnWalk.click();
        ctx.pacing?.markActive();
      })()
    `);
    await sleep(1000);
    baselineResults['walk_mode_day_q3'] = await sampleCondition(client, 'Free-Walk Mode (Day, Q3)', 4);

    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.setTimeOfDay(21.5);
        ctx.pacing?.markActive();
      })()
    `);
    await sleep(1000);
    baselineResults['walk_mode_night_q3'] = await sampleCondition(client, 'Free-Walk Mode (Night, Q3)', 4);

    // Exit walk mode
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.walk?.exit) ctx.walk.exit();
        ctx.camera.position.set(0.5, 2.5, 7.25);
        ctx.camera.lookAt(0.3, 1.35, -1.95);
      })()
    `);
    await sleep(500);

    // 3. Quality Levels (Q0, Q1, Q2, Q3 at Dusk / main view)
    console.log('\n--- Measuring Quality Levels ---');
    for (const q of [3, 2, 1, 0]) {
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          ctx.setTimeOfDay(18.2); // Dusk
          ctx.setQualityLevel(${q});
          ctx.pacing?.markActive();
        })()
      `);
      await sleep(1000);
      baselineResults[`quality_level_${q}`] = await sampleCondition(client, `Quality Level ${q}`, 4);
    }

    // 4. Decide CPU-bound vs GPU-bound by rendering at half pixel ratio
    console.log('\n--- Measuring Half Pixel Ratio (CPU vs GPU bound test) ---');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.setQualityLevel(3);
        ctx.setTimeOfDay(18.2);
        ctx.pacing?.markActive();
      })()
    `);
    await sleep(1000);
    const fullResSample = await sampleCondition(client, 'Full Resolution (DPR 2.0)', 4);

    // Drop pixel ratio to 0.5x
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const currentPr = ctx.renderer.getPixelRatio();
        ctx.renderer.setPixelRatio(currentPr * 0.5);
        if (ctx.composer) ctx.composer.setPixelRatio(currentPr * 0.5);
        ctx.pacing?.markActive();
      })()
    `);
    await sleep(1000);
    const halfResSample = await sampleCondition(client, 'Half Resolution (0.5x DPR)', 4);

    baselineResults['full_res_dpr'] = fullResSample;
    baselineResults['half_res_dpr'] = halfResSample;

    const frameTimeFull = 1000 / Math.max(1, fullResSample.fps);
    const frameTimeHalf = 1000 / Math.max(1, halfResSample.fps);
    const boundDecision = (frameTimeHalf < frameTimeFull * 0.75)
      ? 'GPU-BOUND (frame time dropped significantly with resolution reduction)'
      : 'CPU-BOUND / Mixed (frame time bottlenecked primarily by CPU draw calls / updater work)';

    console.log('\n======================================================');
    console.log(`BOTTLE NECK DIAGNOSIS: ${boundDecision}`);
    console.log(`Full Res: ${fullResSample.fps} FPS, CPU: ${fullResSample.frameCpuMs} ms | Half Res: ${halfResSample.fps} FPS, CPU: ${halfResSample.frameCpuMs} ms`);
    console.log('======================================================\n');

    const outPath = path.resolve(process.cwd(), 'test', 'step0_baseline_report.json');
    fs.writeFileSync(outPath, JSON.stringify({ boundDecision, baselineResults }, null, 2));
    console.log(`[Baseline Data Saved] -> ${outPath}`);

  } finally {
    chromeProcess.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
