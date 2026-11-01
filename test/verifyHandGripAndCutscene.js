import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9382;
const DEV_PORT = 5199;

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
      throw new Error(`Eval failed: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result ? res.result.value : null;
  }

  async screenshot(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(outPath, buf);
    console.log(`Saved screenshot: ${outPath}`);
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 30; i++) {
    try {
      const listRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const listData = await listRes.json();
      let target = listData.find((t) => t.type === 'page');
      if (!target) {
        const newRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
        target = await newRes.json();
      }

      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });

      const client = new CDPClient(ws);
      await client.send('Page.enable');
      await client.send('Runtime.enable');
      return client;
    } catch {
      await sleep(300);
    }
  }
  throw new Error(`Failed to connect to CDP on port ${DEBUG_PORT}`);
}

async function main() {
  console.log('Starting dev server on port', DEV_PORT);
  const devServer = spawn('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], {
    stdio: 'ignore'
  });

  await sleep(1500);

  const userDataDir = path.join('/tmp', `chrome-test-${Date.now()}`);
  const chromeProcess = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--window-size=1600,1000',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=metal',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ]);

  try {
    const targetUrl = `http://127.0.0.1:${DEV_PORT}/?3d=1&debug=1`;
    const client = await connectCDP(targetUrl);

    console.log(`Navigating to ${targetUrl}...`);
    await client.send('Page.navigate', { url: targetUrl });

    console.log('Waiting for 3D world scene context...');
    for (let i = 0; i < 40; i++) {
      const ready = await client.eval(`(() => typeof window !== 'undefined' && !!window.__sceneCtx && !!window.__sceneCtx.camera && !!window.__sceneCtx.characters)();`);
      if (ready) break;
      await sleep(400);
    }

    await sleep(800);

    // Skip intro
    await client.eval(`
      (() => {
        const skip = Array.from(document.querySelectorAll('button, div')).find(el => el.textContent && el.textContent.includes('skip intro'));
        if (skip) skip.click();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space' }));
      })();
    `);
    await sleep(600);

    // Position camera for closeup from front-side of couple:
    // Focus clearly on Girl's hand gripping Cookie and Boy's hand gripping Jenga block
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(1.95, 1.28, -0.95);
        ctx.controls.target.set(2.70, 0.98, -1.48);
        ctx.controls.update();
      })();
    `);
    await sleep(1200);

    // Screenshot: Couple hands closeup (cookie & jenga block gripping)
    await client.screenshot(path.join(process.cwd(), 'test/verified-hands-closeup.png'));

    // Trigger cutscene and capture exact placement moment
    console.log('Triggering cutscene...');
    await client.eval(`
      (() => {
        if (window.__sceneCtx && window.__sceneCtx.cutscene) {
          window.__sceneCtx.cutscene.trigger();
        }
      })();
    `);

    // Capture right at placement moment (0.72s)
    await sleep(720);
    await client.screenshot(path.join(process.cwd(), 'test/verified-placement-closeup.png'));

    console.log('Done!');
  } finally {
    chromeProcess.kill();
    devServer.kill();
  }
}

main().catch((err) => {
  console.error('Test script error:', err);
  process.exit(1);
});
