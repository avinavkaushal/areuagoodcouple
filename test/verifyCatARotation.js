// test/verifyCatARotation.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9355;
const PREVIEW_PORT = 4198;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/112888c6-cedf-4f96-a1c9-bd234f2c5143';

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
      throw new Error(`Eval failed: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result ? res.result.value : null;
  }

  async screenshot(filename) {
    const outPath = path.join(process.cwd(), 'test', filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(outPath, buf);
    console.log(`Saved screenshot: ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
    if (fs.existsSync(ARTIFACT_DIR)) {
      const artifactPath = path.join(ARTIFACT_DIR, filename);
      fs.writeFileSync(artifactPath, buf);
      console.log(`Copied to artifact dir: ${artifactPath}`);
    }
    return outPath;
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 20; i++) {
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
      await sleep(500);
    }
  }
  throw new Error('Failed to connect to Chrome CDP endpoint');
}

async function run() {
  console.log('=== STARTING CAT A ROTATION VISUAL VERIFICATION ===');

  console.log(`Starting vite preview on port ${PREVIEW_PORT}...`);
  const previewProc = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1', '--strictPort'], {
    stdio: 'pipe'
  });

  let previewReady = false;
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PREVIEW_PORT}`);
      if (r.ok) {
        previewReady = true;
        break;
      }
    } catch {
      await sleep(300);
    }
  }
  if (!previewReady) throw new Error('Vite preview server failed to start');
  console.log('Preview server ready.');

  console.log(`Launching headless Chrome on debug port ${DEBUG_PORT}...`);
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1440,900',
    '--enable-features=Vulkan,DefaultANGLEMetal',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    'about:blank'
  ]);

  await sleep(1500);

  const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/?debug`);
  console.log('CDP connected.');

  try {
    const url = `http://127.0.0.1:${PREVIEW_PORT}/?debug`;
    console.log(`Navigating to ${url}...`);
    await client.send('Page.navigate', { url });

    console.log('Waiting for 3D canvas and world init...');
    let ready = false;
    for (let i = 0; i < 50; i++) {
      const hasCtx = await client.eval(`Boolean(window.__sceneCtx && window.__sceneCtx.animals)`);
      if (hasCtx) {
        ready = true;
        break;
      }
      await sleep(300);
    }
    if (!ready) throw new Error('Scene context or animals did not initialize in time');

    console.log('3D scene & animals mounted.');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.finishIntro) ctx.finishIntro();
        if (ctx.cancelPresetTransition) ctx.cancelPresetTransition();
      })()
    `);
    await sleep(500);

    const catAInfo = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const catA = ctx.animals?.getAnimals?.()?.find(a => a.group?.name === 'catA');
        if (!catA) return null;
        return {
          pos: { x: catA.group.position.x, y: catA.group.position.y, z: catA.group.position.z },
          rotY: catA.group.rotation.y,
          heading: catA.heading,
          shadowRotZ: catA.shadow?.rotation?.z,
          state: catA.state
        };
      })()
    `);
    console.log('Cat A state:', JSON.stringify(catAInfo));

    // Camera perspective 1: Facing from customer entrance walkway looking at Cat A on the counter
    // Cat A is at (0.72, 1.115, -1.23)
    // Stand in front of the counter facing Cat A (x = 1.45, y = 1.35, z = -0.55)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(1.45, 1.35, -0.55);
        ctx.controls.target.set(0.72, 1.115, -1.23);
        ctx.camera.lookAt(0.72, 1.115, -1.23);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-catA-facing-entryway.png');

    // Camera perspective 2: Facing from couple table looking toward Cat A
    // Couple table is at (3.08, 0.88, -1.71)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(2.4, 1.3, -1.5);
        ctx.controls.target.set(0.72, 1.115, -1.23);
        ctx.camera.lookAt(0.72, 1.115, -1.23);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-catA-facing-couple.png');

    console.log('✔ All screenshots captured successfully!');
  } finally {
    try { chromeProc.kill(); } catch { /* ignore */ }
    try { previewProc.kill(); } catch { /* ignore */ }
  }
}

run().catch((err) => {
  console.error('[FAILED]:', err);
  process.exit(1);
});
