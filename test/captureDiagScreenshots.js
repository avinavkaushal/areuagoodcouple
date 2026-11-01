import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9364;
const DEV_PORT = 5173;

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');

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
      throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const filePath = path.resolve(process.cwd(), 'test', filename);
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    fs.writeFileSync(artPath, buf);
    console.log(`[Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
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

  async loadPage(tod = 'noon') {
    await this.setViewport(1280, 720);
    const url = `http://localhost:${DEV_PORT}/?3d&debug&nointro`;
    await this.send('Page.navigate', { url });

    for (let i = 0; i < 50; i++) {
      const isReady = await this.eval(
        'Boolean(window.__sceneCtx && window.__sceneCtx.btnOrbit && (window.__sceneCtx.player || window.__sceneCtx.freecam))'
      ).catch(() => false);
      if (isReady) break;
      await sleep(200);
    }

    // Set requested time of day via HUD button click
    await this.eval(`
      (() => {
        const btns = Array.from(document.querySelectorAll('.hud-tod-btn'));
        const targetBtn = btns.find(b => b.textContent.toLowerCase().includes('${tod.toLowerCase()}'));
        if (targetBtn) targetBtn.click();
      })()
    `);
    await sleep(500);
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

async function main() {
  console.log('Capturing verified diagnosis screenshots across Dawn, Noon, Dusk, Night...\n');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-diag-shots-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  try {
    const client = await connectCDP();

    // 1. Fog & horizon at 15m across 4 times of day
    const tods = ['dawn', 'noon', 'dusk', 'night'];
    for (const tod of tods) {
      await client.loadPage(tod);
      await client.eval(`
        (() => {
          const fc = window.__sceneCtx.freecam;
          if (fc && fc.isActive()) fc.exit({ settle: false });
          window.__sceneCtx.camera.position.set(0.5, 15.0, 30.0);
          window.__sceneCtx.camera.lookAt(0.5, 12.0, -50.0);
          window.__sceneCtx.camera.updateMatrixWorld();
          if (fc) fc.enter();
        })()
      `);
      await sleep(400);
      await client.screenshot(`diag-fog-${tod}.png`);
    }

    // 2. Road termination & black ground at 38m ceiling at noon
    await client.loadPage('noon');
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(120.0, 38.0, 15.0);
        window.__sceneCtx.camera.lookAt(160.0, 0.0, 15.0);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-ground-edge-noon.png');

    // 3. Tree skeleton vs lush foliage: Near tree from ground vs 15m vs 38m at noon
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(8.2, 1.65, 0.5);
        window.__sceneCtx.camera.lookAt(8.2, 3.5, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-tree-ground-view.png');

    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(8.2, 15.0, -6.0);
        window.__sceneCtx.camera.lookAt(8.2, 3.0, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-tree-above-view-15m.png');

    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(8.2, 38.0, 3.8);
        window.__sceneCtx.camera.lookAt(8.2, 0.0, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-tree-topdown.png');

    // 4. Distant tree at x=132 at noon from ground vs 15m
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(132.0, 1.65, 0.5);
        window.__sceneCtx.camera.lookAt(132.0, 3.5, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-distant-tree-ground.png');

    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(132.0, 15.0, -6.0);
        window.__sceneCtx.camera.lookAt(132.0, 3.0, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-distant-tree-above.png');

    console.log('All diagnosis captures complete!');
  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error('[Capture FAILED]:', err);
  process.exit(1);
});
