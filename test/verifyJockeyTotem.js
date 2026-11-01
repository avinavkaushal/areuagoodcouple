import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9342;
const PREVIEW_PORT = 4192;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/2e1a2be3-6cec-4287-ae4d-7b5001c156f9';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.consoleLogs = [];
    this.consoleErrors = [];

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        const type = msg.params.type;
        this.consoleLogs.push({ type, text });
        if (type === 'error') {
          this.consoleErrors.push(text);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const text = msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || '');
        this.consoleErrors.push(text);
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
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text} - ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  async screenshot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buffer);
    console.log(`Saved screenshot to ${filePath} (${buffer.length} bytes)`);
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
    } catch {
      // Retry
    }
    await sleep(300);
  }
  throw new Error('Failed to connect to CDP target');
}

async function main() {
  console.log('--- Starting Jockey Totem Visual Verification ---');

  console.log(`Starting Vite preview on port ${PREVIEW_PORT}...`);
  const previewProcess = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });

  previewProcess.stdout.on('data', (d) => console.log(`[Preview] ${d.toString().trim()}`));
  previewProcess.stderr.on('data', (d) => console.error(`[Preview Err] ${d.toString().trim()}`));

  let previewReady = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PREVIEW_PORT}`);
      if (res.ok) {
        previewReady = true;
        break;
      }
    } catch {
      // Wait
    }
    await sleep(200);
  }
  if (!previewReady) throw new Error('Preview server failed to start');

  console.log(`Launching Headless Chrome on port ${DEBUG_PORT}...`);
  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1440,900',
    '--enable-features=Vulkan,DefaultANGLEMetal',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    'about:blank',
  ]);

  chromeProcess.stderr.on('data', (d) => {
    const s = d.toString();
    if (s.includes('DevTools listening')) console.log('[chrome]', s.trim());
  });

  await sleep(1500);

  const client = await connectCDP();
  console.log('CDP connected.');

  try {
    const url = `http://127.0.0.1:${PREVIEW_PORT}/?debug`;
    console.log(`Navigating to ${url}...`);
    await client.send('Page.navigate', { url });

    console.log('Waiting for 3D canvas and world init...');
    let ready = false;
    for (let i = 0; i < 40; i++) {
      const hasCanvas = await client.eval(`(() => {
        const c = document.querySelector('canvas');
        return Boolean(c && c.width > 100);
      })()`);
      if (hasCanvas) {
        ready = true;
        break;
      }
      await sleep(300);
    }
    if (!ready) throw new Error('Canvas did not initialize');

    console.log('Canvas loaded. Skipping intro swoop immediately...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.finishIntro === 'function') {
        ctx.finishIntro();
      } else {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      }
    })()`);
    await sleep(1000);

    // Position camera looking directly at the Jockey Totem (from user screenshot viewpoint)
    console.log('Positioning camera looking directly at the Jockey Totem Sign on the footpath...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        // Totem is at x: 16.5, y: 1.225, z: 1.40
        // Camera slightly in front at z: 3.5, eye height 1.35
        ctx.camera.position.set(16.45, 1.30, 3.45);
        ctx.controls.target.set(16.50, 1.25, 1.40);
        ctx.camera.fov = 55;
        ctx.camera.updateProjectionMatrix();
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(800);

    const artifactPath = path.join(ARTIFACT_DIR, 'verified-jockey-totem.png');
    await client.screenshot(artifactPath);

    // Also close-up shot
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(16.48, 1.25, 2.75);
        ctx.controls.target.set(16.50, 1.22, 1.40);
        ctx.camera.fov = 45;
        ctx.camera.updateProjectionMatrix();
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(600);
    const closeupPath = path.join(ARTIFACT_DIR, 'verified-jockey-totem-closeup.png');
    await client.screenshot(closeupPath);

    console.log('Visual verification complete!');
  } finally {
    try {
      chromeProcess.kill();
      previewProcess.kill();
    } catch {
      // Ignore
    }
  }
}

main().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
