import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9415;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');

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
  const userDataDir = `/tmp/chrome-phase5b-c6-${Date.now()}`;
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

    // Measure Perf
    const perf = await client.evalJs(`
      (async () => {
        const ctx = window.__sceneCtx;
        const renderer = ctx.renderer;

        ctx.requestMode('orbit');
        const orbitSamples = [];
        for (let i = 0; i < 50; i++) {
          await new Promise(r => requestAnimationFrame(r));
          if (ctx.pacing?.getFrameCpuMs) orbitSamples.push(ctx.pacing.getFrameCpuMs());
        }
        const orbitCpuAvg = orbitSamples.slice(15).reduce((a, b) => a + b, 0) / (orbitSamples.length - 15);

        ctx.requestMode('fly');
        const flySamples = [];
        for (let i = 0; i < 50; i++) {
          ctx.freecam.setPose(Math.sin(i * 0.1) * 10, 15, Math.cos(i * 0.1) * 10, i * 0.05, 0, 0);
          await new Promise(r => requestAnimationFrame(r));
          if (ctx.pacing?.getFrameCpuMs) flySamples.push(ctx.pacing.getFrameCpuMs());
        }
        const flyCpuAvg = flySamples.slice(15).reduce((a, b) => a + b, 0) / (flySamples.length - 15);

        return {
          triangles: renderer.info.render.triangles,
          calls: renderer.info.render.calls,
          orbitCpuAvgMs: Number(orbitCpuAvg.toFixed(2)),
          flyCpuAvgMs: Number(flyCpuAvg.toFixed(2))
        };
      })()
    `);
    console.log('Count=6 Perf:', JSON.stringify(perf, null, 2));

    // Preset Street Noon
    await client.evalJs(`
      window.__sceneCtx.requestMode('orbit');
      window.__sceneCtx.timeOfDay.setHour(12);
      if (typeof window.__sceneCtx.setTimeOfDay === 'function') {
        window.__sceneCtx.setTimeOfDay(12);
      }
      if (window.__sceneCtx.goToPreset && window.__sceneCtx.camPresets) {
        window.__sceneCtx.goToPreset(window.__sceneCtx.camPresets[3]);
      }
    `);
    await sleep(1000);
    await client.screenshot('phase5b-c6-preset-street-noon.png');

    // Far avenue
    await client.evalJs(`
      window.__sceneCtx.requestMode('fly');
      window.__sceneCtx.freecam.setPose(20, 2.5, 3.8, -Math.PI / 2, 0.05, 0);
    `);
    await sleep(500);
    await client.screenshot('phase5b-c6-far-avenue-noon.png');

    // Top-down 12m
    await client.evalJs(`
      window.__sceneCtx.requestMode('fly');
      window.__sceneCtx.freecam.setPose(8.2, 12, 3.8, 0, -1.518, 0);
    `);
    await sleep(500);
    await client.screenshot('phase5b-c6-topdown-12m-noon.png');

    // Top-down 38m
    await client.evalJs(`
      window.__sceneCtx.requestMode('fly');
      window.__sceneCtx.freecam.setPose(8.2, 38, 3.8, 0, -1.518, 0);
    `);
    await sleep(500);
    await client.screenshot('phase5b-c6-topdown-38m-noon.png');

    await client.close();
  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main();
