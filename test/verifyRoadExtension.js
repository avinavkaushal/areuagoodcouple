import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9340;
const PREVIEW_PORT = 4194;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/8874c545-c4a4-4f09-8b8a-e26f254a2bc9';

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
  console.log('--- Starting Road & Lane 4 Extension Verification ---');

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

    // Stop traffic or position the bus right near the zebra crossing / park entrance for the screenshot
    const vehicleDebug = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.traffic) return null;
      const vehicles = ctx.traffic.getVehicles();
      const bus = vehicles.find(v => v.type === 'bus');
      if (bus) {
        // Place the bus at x = 20, lane 4 z = 23.7
        bus.x = 20.0;
        bus.z = 23.7;
        bus.group.position.set(bus.x, bus.baseY, bus.z);
        if (bus.shadow) {
          bus.shadow.position.x = bus.x;
          bus.shadow.position.z = bus.z;
        }
      }
      return {
        bus: bus ? { x: bus.x, z: bus.z, type: bus.type } : null,
        vehicleCount: vehicles.length
      };
    })()`);
    console.log('Vehicle state:', vehicleDebug);

    // 1. MATCHING ANGLE: High diagonal angle matching user's media screenshot
    // Looking from x=28, y=26, z=-2 towards x=10, y=0, z=24
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(28.0, 26.0, -2.0);
        ctx.controls.target.set(10.0, 0.0, 24.0);
        ctx.controls.update();
        if (ctx.composer && ctx.renderer) {
          ctx.composer.render();
        }
      }
    })()`);

    await sleep(600);
    const shotPath1 = path.join(ARTIFACT_DIR, 'road-extended-lane4-overview.png');
    await client.screenshot(shotPath1);
    fs.copyFileSync(shotPath1, path.join(process.cwd(), 'test', 'road-extended-lane4-overview.png'));

    // 2. CLOSE-UP: Looking at the bus driving cleanly in Lane 4 with asphalt, edge line, curb, and sidewalk visible
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(30.0, 8.0, 16.0);
        ctx.controls.target.set(20.0, 1.5, 25.5);
        ctx.controls.update();
        if (ctx.composer && ctx.renderer) {
          ctx.composer.render();
        }
      }
    })()`);

    await sleep(600);
    const shotPath2 = path.join(ARTIFACT_DIR, 'road-extended-bus-lane4-closeup.png');
    await client.screenshot(shotPath2);
    fs.copyFileSync(shotPath2, path.join(process.cwd(), 'test', 'road-extended-bus-lane4-closeup.png'));

    // 3. FULL AVENUE CROSS-SECTION: Sidewalk view looking across all 4 lanes from near sidewalk (Z=3.0) to far sidewalk (Z=28.5) and shops
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(15.0, 2.5, 2.5);
        ctx.controls.target.set(15.0, 1.5, 28.0);
        ctx.controls.update();
        if (ctx.composer && ctx.renderer) {
          ctx.composer.render();
        }
      }
    })()`);

    await sleep(600);
    const shotPath3 = path.join(ARTIFACT_DIR, 'road-extended-zebra-cross-section.png');
    await client.screenshot(shotPath3);
    fs.copyFileSync(shotPath3, path.join(process.cwd(), 'test', 'road-extended-zebra-cross-section.png'));

    console.log('All screenshots captured successfully.');
  } finally {
    try {
      chromeProcess.kill('SIGKILL');
      previewProcess.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
