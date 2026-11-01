import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9412;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectCDP() {
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      const list = await res.json();
      const page = list.find((p) => p.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(250);
  }
  if (!wsUrl) throw new Error('Could not find Chrome page');
  const ws = new WebSocket(wsUrl);
  let idCounter = 1;
  const pending = new Map();
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  function send(method, params = {}) {
    const id = idCounter++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evalJs(expr) {
    const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
    return res.result?.value;
  }
  async function screenshot(filename) {
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(artPath, buf);
    console.log(`  [Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return buf;
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { send, evalJs, screenshot, close: () => ws.close() };
}

async function main() {
  const userDataDir = `/tmp/chrome-phase5b-base-shots-${Date.now()}`;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,720',
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  try {
    const client = await connectCDP();
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro`
    });

    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.cityGroup && window.__sceneCtx.freecam)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }

    // Measure Baseline Performance
    console.log('\n--- MEASURING BASELINE PERFORMANCE ---');
    const baselinePerf = await client.evalJs(`
      (async () => {
        const ctx = window.__sceneCtx;
        const renderer = ctx.renderer;

        // Measure frame CPU times in Orbit mode (idle)
        ctx.requestMode('orbit');
        const orbitSamples = [];
        for (let i = 0; i < 40; i++) {
          const t0 = performance.now();
          await new Promise(r => requestAnimationFrame(r));
          orbitSamples.push(performance.now() - t0);
        }
        const orbitCpuAvg = orbitSamples.slice(10).reduce((a, b) => a + b, 0) / (orbitSamples.length - 10);

        // Measure frame CPU times in Fly mode (moving)
        ctx.requestMode('fly');
        const flySamples = [];
        for (let i = 0; i < 40; i++) {
          const t0 = performance.now();
          ctx.freecam.setPose(Math.sin(i * 0.1) * 10, 15, Math.cos(i * 0.1) * 10, i * 0.05, 0, 0);
          await new Promise(r => requestAnimationFrame(r));
          flySamples.push(performance.now() - t0);
        }
        const flyCpuAvg = flySamples.slice(10).reduce((a, b) => a + b, 0) / (flySamples.length - 10);

        return {
          triangles: renderer.info.render.triangles,
          calls: renderer.info.render.calls,
          orbitCpuAvgMs: Number(orbitCpuAvg.toFixed(2)),
          flyCpuAvgMs: Number(flyCpuAvg.toFixed(2))
        };
      })()
    `);
    console.log('Baseline Perf:', JSON.stringify(baselinePerf, null, 2));

    // Capture Baselines
    console.log('\n--- CAPTURING BASELINE SCREENSHOTS ---');

    // 1. Street preset (noon and dusk)
    for (const { hour, name } of [{ hour: 12, name: 'noon' }, { hour: 18.2, name: 'dusk' }]) {
      await client.evalJs(`
        window.__sceneCtx.requestMode('orbit');
        window.__sceneCtx.timeOfDay.setHour(${hour});
        if (typeof window.__sceneCtx.setTimeOfDay === 'function') {
          window.__sceneCtx.setTimeOfDay(${hour});
        }
        if (window.__sceneCtx.goToPreset && window.__sceneCtx.camPresets) {
          window.__sceneCtx.goToPreset(window.__sceneCtx.camPresets[3]); // street
        }
      `);
      await sleep(1000);
      await client.screenshot(`phase5b-base-preset-street-${name}.png`);

      // Kiosk preset
      await client.evalJs(`
        if (window.__sceneCtx.goToPreset && window.__sceneCtx.camPresets) {
          window.__sceneCtx.goToPreset(window.__sceneCtx.camPresets[0]); // kiosk
        }
      `);
      await sleep(1000);
      await client.screenshot(`phase5b-base-preset-kiosk-${name}.png`);

      // Far avenue trees: fly mode looking East along avenue at z=3.8, y=2.5, looking towards x=80
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(20, 2.5, 3.8, -Math.PI / 2, 0.05, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-far-avenue-${name}.png`);

      // Near avenue tree: fly mode close-up of avenue tree at x=8.2, z=3.8
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(8.2, 1.8, 8.5, 0, 0.1, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-near-tree-${name}.png`);

      // Park trees from gate: x = 20, z = 26, looking into park (yaw 0 or slightly towards park center)
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(22, 1.7, 26, 0, 0.05, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-park-gate-${name}.png`);

      // Park trees from fountain: x = 30, z = 38, looking at trees around fountain
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(30, 1.8, 38, 0.8, 0.1, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-park-fountain-${name}.png`);

      // Top-down tree crown at y = 12m: pitch = -Math.PI / 2 (or -1.56 rad to stay within clamp)
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(8.2, 12, 3.8, 0, -1.518, 0); // pitch -87 deg clamp
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-topdown-12m-${name}.png`);

      // Top-down tree crown at y = 25m
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(8.2, 25, 3.8, 0, -1.518, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-topdown-25m-${name}.png`);

      // Top-down tree crown at y = 38m
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(8.2, 38, 3.8, 0, -1.518, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-topdown-38m-${name}.png`);

      // Distant green blobs view: fly mode at y = 28m looking at city perimeter
      await client.evalJs(`
        window.__sceneCtx.requestMode('fly');
        window.__sceneCtx.freecam.setPose(0, 28, 0, 0.7, -0.25, 0);
      `);
      await sleep(400);
      await client.screenshot(`phase5b-base-blobs-view-${name}.png`);
    }

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5b_baseline_perf.json'),
      JSON.stringify(baselinePerf, null, 2)
    );

    await client.close();
  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main();
