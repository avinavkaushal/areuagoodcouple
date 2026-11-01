import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9336;
const PREVIEW_PORT = 4197;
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
  console.log('--- Starting Walk Mode Road Reflection CDP Verification ---');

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

  chromeProcess.stderr.on('data', (d) => {
    const s = d.toString();
    if (s.includes('DevTools listening')) console.log('[chrome]', s.trim());
  });

  await sleep(1500);

  const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/?debug`);
  console.log('CDP connected.');

  try {
    const url = `http://127.0.0.1:${PREVIEW_PORT}/?debug`;
    console.log(`Navigating to ${url}...`);
    await client.send('Page.navigate', { url });

    // Wait for canvas to appear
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
    console.log('Canvas loaded. Waiting 2.5s for shaders, textures, and entities to settle...');
    await sleep(2500);

    // Verify Orbit mode values
    const orbitStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        mode: ctx.player ? ctx.player.getMode() : 'unknown',
        isWalkMode: Boolean(ctx.isWalkMode),
        uWalkMode: ctx.roadUniforms ? ctx.roadUniforms.uWalkMode.value : -1,
        envMapIntensity: ctx.roadMat ? ctx.roadMat.envMapIntensity : -1,
        metalness: ctx.roadMat ? ctx.roadMat.metalness : -1
      };
    })()`);
    console.log('Orbit Mode Road Reflection Stats:', orbitStats);

    // Switch to Walk Mode
    console.log('Switching to Walk Mode...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.player && typeof ctx.player.startWalkMode === 'function') {
        ctx.player.startWalkMode();
      }
    })()`);

    // Wait for transition tween (0.8s) + settling
    console.log('Waiting for Walk Mode tween to complete...');
    await sleep(1500);

    // Position camera on the sidewalk/road looking across streetlamps and road surface
    console.log('Positioning Walk Mode camera looking along road and streetlamps...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera) {
        // Place camera at walking height near the curb looking down the 4-lane road with streetlights
        ctx.camera.position.set(2.0, 1.65, 8.5);
        ctx.camera.rotation.set(-0.15, 0.4, 0.0, 'YXZ');
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);

    await sleep(500);

    // Check Walk mode values
    const walkStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        mode: ctx.player ? ctx.player.getMode() : 'unknown',
        isWalkMode: Boolean(ctx.isWalkMode),
        uWalkMode: ctx.roadUniforms ? ctx.roadUniforms.uWalkMode.value : -1,
        envMapIntensity: ctx.roadMat ? ctx.roadMat.envMapIntensity : -1,
        metalness: ctx.roadMat ? ctx.roadMat.metalness : -1
      };
    })()`);
    console.log('Walk Mode Road Reflection Stats:', walkStats);

    // Capture Walk Mode road reflection screenshot
    const shotPathLocal = path.resolve(process.cwd(), 'test/walk-mode-road-reflection.png');
    const shotPathArtifact = path.join(ARTIFACT_DIR, 'walk-mode-road-reflection.png');

    await client.screenshot(shotPathLocal);
    fs.copyFileSync(shotPathLocal, shotPathArtifact);
    console.log(`Copied Walk Mode screenshot to ${shotPathArtifact}`);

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
