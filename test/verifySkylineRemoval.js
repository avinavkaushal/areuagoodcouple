import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9488;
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
  const userDataDir = `/tmp/chrome-test-skyline-${Date.now()}`;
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

    // Inspect cityGroup children for skyline
    const info = await client.evalJs(`
      (() => {
        const meshes = [];
        window.__sceneCtx.cityGroup.traverse((child) => {
          if (child.isMesh && child.geometry?.type === 'CylinderGeometry') {
            const p = child.geometry.parameters;
            if (p && p.radiusTop >= 200) {
              meshes.push({
                radiusTop: p.radiusTop,
                radiusBottom: p.radiusBottom,
                height: p.height,
                pos: [child.position.x, child.position.y, child.position.z],
                visible: child.visible,
                matType: child.material?.type,
                opacity: child.material?.opacity,
                transparent: child.material?.transparent
              });
            }
          }
        });
        return meshes;
      })()
    `);

    console.log('Found skyline meshes:', JSON.stringify(info, null, 2));

    // Replicate user view: Night time (22h)
    await client.evalJs(`
      window.__sceneCtx.requestMode('fly');
      window.__sceneCtx.timeOfDay.setHour(22);
      if (typeof window.__sceneCtx.setTimeOfDay === 'function') {
        window.__sceneCtx.setTimeOfDay(22);
      }
      // Set pose similar to user screenshot:
      // In the screenshot: Road and median trees on left, looking west towards -X or +X
      // Let's place camera near kiosk / road and look down avenue
      window.__sceneCtx.freecam.setPose(-10, 4.5, 12, 1.45, -0.05);
    `);

    await sleep(500);
    await client.screenshot('skyline-user-view-with-cylinders.png');

    // Now toggle skyline meshes visibility off
    await client.evalJs(`
      window.__sceneCtx.cityGroup.traverse((child) => {
        if (child.isMesh && child.geometry?.type === 'CylinderGeometry') {
          const p = child.geometry.parameters;
          if (p && p.radiusTop >= 200) {
            child.visible = false;
          }
        }
      });
    `);

    await sleep(300);
    await client.screenshot('skyline-user-view-without-cylinders.png');

    client.close();
  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
