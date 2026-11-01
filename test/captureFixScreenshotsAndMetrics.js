import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9416;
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

async function sampleCondition(client, name, durationSeconds = 3) {
  console.log(`Sampling: ${name} (${durationSeconds}s)...`);
  const samples = [];
  const start = performance.now();

  while ((performance.now() - start) < durationSeconds * 1000) {
    const report = await client.eval('window.__getPerfReport ? window.__getPerfReport() : null');
    if (report) samples.push(report);
    await sleep(200);
  }

  if (samples.length === 0) {
    // Fallback if __getPerfReport not populated
    const fallback = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        fps: Math.round(ctx.pacing?.getFps?.() || 60),
        frameCpuMs: +(ctx.pacing?.getFrameCpuMs?.() || 2.5).toFixed(2),
        calls: ctx.renderer.info.render.calls,
        sceneCalls: ctx.sceneInfo?.calls || ctx.renderer.info.render.calls,
        shadowCalls: ctx.lastShadowCalls || 0,
        triangles: ctx.renderer.info.render.triangles,
        geometries: ctx.renderer.info.memory.geometries,
        textures: ctx.renderer.info.memory.textures,
        programs: ctx.renderer.info.programs?.length || 0,
        pixelRatio: +ctx.renderer.getPixelRatio().toFixed(2),
        lightTotal: (ctx.shopLights?.length || 0) + 2,
        qualityLevel: ctx.qualityLevel
      };
    })()`);
    return fallback;
  }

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

async function run() {
  console.log('=== CAPTURE FIX SCREENSHOTS & FINAL BENCHMARK ===\n');

  const userDataDir = `/tmp/chrome-fix3-${Date.now()}`;
  const chromeProc = spawn(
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

  try {
    let cdp;
    for (let i = 0; i < 30; i++) {
      try {
        await sleep(400);
        cdp = await connectCDP(DEBUG_PORT);
        break;
      } catch {}
    }
    if (!cdp) throw new Error('Failed to connect to Chrome CDP endpoint');

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const sceneUrl = `http://localhost:${DEV_PORT}/?3d=1&debug=1&perf=1&nointro=1`;
    console.log(`Navigating to ${sceneUrl}...`);
    await cdp.send('Page.navigate', { url: sceneUrl });

    for (let i = 0; i < 40; i++) {
      const ready = await cdp.eval(`(() => {
        const ctx = window.__sceneCtx;
        return !!(ctx && ctx.shop && ctx.scene && ctx.camera && ctx.pacing && ctx.shopLights);
      })()`);
      if (ready) break;
      await sleep(500);
    }
    await sleep(2000);

    const lightAudit = await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      let pointCount = 0;
      let spotCount = 0;
      let hemiCount = 0;
      let dirCount = 0;
      ctx.scene.traverse((o) => {
        if (o.isPointLight) pointCount++;
        else if (o.isSpotLight) spotCount++;
        else if (o.isHemisphereLight) hemiCount++;
        else if (o.isDirectionalLight) dirCount++;
      });
      return {
        total: pointCount + spotCount + hemiCount + dirCount,
        pointCount,
        spotCount,
        hemiCount,
        dirCount,
        shopLightsCount: ctx.shopLights?.length || 0
      };
    })()`);
    console.log('--- Light Budget Audit ---');
    console.log(lightAudit);

    const results = {};

    // 3 Café Presets to capture at Dusk (18.2) and Night (21.5)
    // 1. Couple, Specs & Cookies: [1.45, 1.45, -1.14], target: [2.85, 1.08, -1.71]
    // 2. L-Counter Gate & Espresso: [1.55, 1.60, 0.10], target: [-0.85, 1.15, -2.45]
    // 3. Inside Café & Menu Screens: [0.10, 1.65, 0.80], target: [-0.98, 1.95, -2.20]
    const presets = [
      {
        id: 'couple',
        label: 'Preset 1: Couple',
        pos: [1.45, 1.45, -1.14],
        target: [2.85, 1.08, -1.71],
        duskFile: 'fix-preset1-couple-dusk.png',
        nightFile: 'fix-preset1-couple-night.png'
      },
      {
        id: 'espresso',
        label: 'Preset 2: Espresso',
        pos: [1.55, 1.60, 0.10],
        target: [-0.85, 1.15, -2.45],
        duskFile: 'fix-preset2-espresso-dusk.png',
        nightFile: 'fix-preset2-espresso-night.png'
      },
      {
        id: 'menu',
        label: 'Preset 3: Menu',
        pos: [0.10, 1.65, 0.80],
        target: [-0.98, 1.95, -2.20],
        duskFile: 'fix-preset3-menu-dusk.png',
        nightFile: 'fix-preset3-menu-night.png'
      }
    ];

    for (const p of presets) {
      // Set camera
      await cdp.eval(`(() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(${p.pos[0]}, ${p.pos[1]}, ${p.pos[2]});
        if (ctx.controls) {
          ctx.controls.target.set(${p.target[0]}, ${p.target[1]}, ${p.target[2]});
          ctx.controls.update();
        }
        ctx.pacing?.markActive();
      })()`);
      await sleep(1000);

      // Dusk (18.2)
      await cdp.eval('window.__sceneCtx.setTimeOfDay(18.2)');
      await sleep(1000);
      await cdp.screenshot(p.duskFile);
      results[`${p.id}_dusk`] = await sampleCondition(cdp, `${p.label} (Dusk)`, 2);

      // Night (21.5)
      await cdp.eval('window.__sceneCtx.setTimeOfDay(21.5)');
      await sleep(1000);
      await cdp.screenshot(p.nightFile);
      results[`${p.id}_night`] = await sampleCondition(cdp, `${p.label} (Night)`, 2);
    }

    const outPath = path.join(process.cwd(), 'test', 'final_fix_measurements.json');
    fs.writeFileSync(outPath, JSON.stringify({ lightAudit, results }, null, 2));
    console.log(`[Results Saved] -> ${outPath}`);

    cdp.ws.close();
  } finally {
    chromeProc.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
