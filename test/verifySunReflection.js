import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9338;
const PREVIEW_PORT = 4208;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/53feec3d-679b-42db-9fb4-e3acd6055055';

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
  console.log('--- Starting Sun Reflection & Time of Day Verification ---');

  // 1. Launch vite preview
  console.log(`Starting Vite preview on port ${PREVIEW_PORT}...`);
  const previewProcess = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });

  previewProcess.stdout.on('data', (d) => console.log(`[Preview] ${d.toString().trim()}`));
  previewProcess.stderr.on('data', (d) => console.error(`[Preview Err] ${d.toString().trim()}`));

  // Wait for preview server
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

  // 2. Launch headless Chrome with WebGL enabled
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

  await sleep(1500);

  const client = await connectCDP();
  console.log('CDP connected.');

  try {
    const url = `http://127.0.0.1:${PREVIEW_PORT}/?debug&nointro`;
    console.log(`Navigating to ${url}...`);
    await client.send('Page.navigate', { url });

    // Wait for canvas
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
    console.log('Canvas loaded. Waiting 2.5s for scene to settle...');
    await sleep(2500);

    // Position camera overlooking the road (exact same view as user screenshot)
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera) {
        ctx.camera.position.set(-6.0, 2.0, 3.5);
        if (ctx.controls) {
          ctx.controls.target.set(10.0, 1.2, 16.0);
          ctx.controls.update();
        }
        ctx.camera.lookAt(10.0, 1.2, 16.0);
      }
    })()`);
    await sleep(600);

    // 1. Verify Dusk (Sunset)
    const duskStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        sunReflection: ctx.sunReflection,
        uSunReflection: ctx.roadUniforms ? ctx.roadUniforms.uSunReflection.value : -1,
        sunLightIntensity: ctx.sunLight ? ctx.sunLight.intensity : -1
      };
    })()`);
    console.log('[Dusk / Sunset Stats]:', duskStats);

    const duskLocal = path.resolve(process.cwd(), 'test/sunset-road-reflection.png');
    await client.screenshot(duskLocal);
    fs.copyFileSync(duskLocal, path.join(ARTIFACT_DIR, 'sunset-road-reflection.png'));

    // 2. Switch to Noon (Day time)
    console.log('Switching to Noon (12.0h)...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') {
        ctx.setTimeOfDay(12.0);
      }
    })()`);
    await sleep(800);

    const noonStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        sunReflection: ctx.sunReflection,
        uSunReflection: ctx.roadUniforms ? ctx.roadUniforms.uSunReflection.value : -1,
        sunLightIntensity: ctx.sunLight ? ctx.sunLight.intensity : -1
      };
    })()`);
    console.log('[Noon / Daytime Stats]:', noonStats);

    const noonLocal = path.resolve(process.cwd(), 'test/noon-road-reflection.png');
    await client.screenshot(noonLocal);
    fs.copyFileSync(noonLocal, path.join(ARTIFACT_DIR, 'noon-road-reflection.png'));

    // 3. Switch to Dawn (6.2h)
    console.log('Switching to Dawn (6.2h)...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') {
        ctx.setTimeOfDay(6.2);
      }
    })()`);
    await sleep(800);

    const dawnStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        sunReflection: ctx.sunReflection,
        uSunReflection: ctx.roadUniforms ? ctx.roadUniforms.uSunReflection.value : -1
      };
    })()`);
    console.log('[Dawn Stats]:', dawnStats);

    // 4. Switch to Night (21.5h)
    console.log('Switching to Night (21.5h)...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') {
        ctx.setTimeOfDay(21.5);
      }
    })()`);
    await sleep(800);

    const nightStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        sunReflection: ctx.sunReflection,
        uSunReflection: ctx.roadUniforms ? ctx.roadUniforms.uSunReflection.value : -1
      };
    })()`);
    console.log('[Night Stats]:', nightStats);

    console.log('\n--- Console Errors Encountered ---');
    console.log(`Total: ${client.consoleErrors.length}`);
    if (client.consoleErrors.length > 0) {
      console.error(client.consoleErrors.join('\n'));
    }

    console.log('\nVerification completed successfully!');
  } finally {
    try {
      chromeProcess.kill();
    } catch (e) {
      console.warn('Chrome kill warning:', e.message);
    }
    try {
      previewProcess.kill();
    } catch (e) {
      console.warn('Preview kill warning:', e.message);
    }
  }
}

main().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
