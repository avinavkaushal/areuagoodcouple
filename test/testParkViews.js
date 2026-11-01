import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9431;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CAPTURES_DIR = path.resolve(process.cwd(), 'test/phase5b-captures');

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
    const filePath = path.join(CAPTURES_DIR, filename);
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    console.log(`  [Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return buf;
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { send, evalJs, screenshot, close: () => ws.close() };
}

async function main() {
  const userDataDir = `/tmp/chrome-test-views-${Date.now()}`;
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

    // Set noon
    await client.evalJs(`
      window.__sceneCtx.requestMode('fly');
      window.__sceneCtx.timeOfDay.setHour(12);
      if (typeof window.__sceneCtx.setTimeOfDay === 'function') {
        window.__sceneCtx.setTimeOfDay(12);
      }
    `);

    // View b: From fountain plaza looking at gazebo and two back trees
    console.log('Testing View B (fountain plaza looking at gazebo & back trees)...');
    await client.evalJs(`
      window.__sceneCtx.freecam.setPose(30.0, 1.8, 38.0, 2.356, 0.098, 0);
    `);
    await sleep(600);
    await client.screenshot('test-view-b-fountain-gazebo.png');

    // View c: Over playground looking at swing/slide with east tree
    console.log('Testing View C (over playground looking at swing/slide & east tree)...');
    await client.evalJs(`
      window.__sceneCtx.freecam.setPose(31.0, 3.0, 41.5, -1.00, -0.06, 0);
    `);
    await sleep(600);
    await client.screenshot('test-view-c-playground.png');

    await client.close();
  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main();
