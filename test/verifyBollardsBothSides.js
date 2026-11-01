import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9339;
const PREVIEW_PORT = 4193;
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
  console.log('--- Starting Bollards Verification on Both Sides of Road ---');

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

    // 1. Capture Near Sidewalk Curb: Bollards along curb edge with clear footpath
    console.log('1. Positioning camera looking down near sidewalk curb with yellow striped bollards...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        // Stand on the sidewalk outside looking down along the near curb
        ctx.camera.position.set(-1.5, 1.35, 3.2);
        ctx.controls.target.set(-14.0, 0.45, 4.38);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(800);
    const nearBollardsPathLocal = path.resolve(process.cwd(), 'test/bollards-near-curb.png');
    const nearBollardsPathArtifact = path.join(ARTIFACT_DIR, 'bollards-near-curb.png');
    await client.screenshot(nearBollardsPathLocal);
    fs.copyFileSync(nearBollardsPathLocal, nearBollardsPathArtifact);

    // 2. Capture Close-up of Bollard with Yellow Hazard Stripes
    console.log('2. Positioning camera for close-up of yellow reflective hazard bollard...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        // Clear close-up of near-side bollard at x = -3.8, z = 4.38
        ctx.camera.position.set(-3.0, 0.55, 3.6);
        ctx.controls.target.set(-3.8, 0.35, 4.38);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(800);
    const closeupPathLocal = path.resolve(process.cwd(), 'test/bollard-yellow-hazard-closeup.png');
    const closeupPathArtifact = path.join(ARTIFACT_DIR, 'bollard-yellow-hazard-closeup.png');
    await client.screenshot(closeupPathLocal);
    fs.copyFileSync(closeupPathLocal, closeupPathArtifact);

    console.log('3. Positioning camera looking along far curb bollards...');
    const bollardInfo = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        // Stand in lane 4 looking along the far curb line of bollards
        ctx.camera.position.set(-8.0, 1.25, 21.8);
        ctx.controls.target.set(6.0, 0.4, 23.85);
        ctx.controls.update();

        const bInfo = [];
        ctx.scene.traverse((obj) => {
          if (obj.isInstancedMesh && obj.count > 10 && obj.count < 30) {
            const arr = obj.instanceMatrix.array;
            // index 14 pos is at 14 * 16 + 12, 13, 14
            const x = arr[14 * 16 + 12];
            const y = arr[14 * 16 + 13];
            const z = arr[14 * 16 + 14];
            bInfo.push({ name: obj.name, count: obj.count, total: arr.length / 16, idx14Pos: { x, y, z }, visible: obj.visible });
          }
        });
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
        return bInfo;
      }
    })()`);
    console.log('BOLLARD_INFO:', JSON.stringify(bollardInfo));
    await sleep(800);
    const farBollardsPathLocal = path.resolve(process.cwd(), 'test/bollards-far-curb.png');
    const farBollardsPathArtifact = path.join(ARTIFACT_DIR, 'bollards-far-curb.png');
    await client.screenshot(farBollardsPathLocal);
    fs.copyFileSync(farBollardsPathLocal, farBollardsPathArtifact);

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
