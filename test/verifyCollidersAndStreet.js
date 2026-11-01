// test/verifyCollidersAndStreet.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9360;
const PREVIEW_PORT = 4197;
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
  console.log('=== VERIFYING STREET PROPS, COLLIDERS, ANIMALS & PIGEONS ===');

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

  const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/?debug&colliders`);
  console.log('CDP connected.');

  try {
    const url = `http://127.0.0.1:${PREVIEW_PORT}/?debug&colliders`;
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
    await sleep(600);

    // Collect spatial verification data
    const spatialInfo = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const animals = ctx.animals?.getAnimals?.() || [];
        const pigeons = ctx.animals?.pigeons || [];
        const catA = animals.find(a => a.id === 'catA');
        const catB = animals.find(a => a.id === 'catB');
        const dog = animals.find(a => a.id === 'strayDog' || a.species === 'dog');

        return {
          catA: catA ? { x: catA.x, y: catA.y, z: catA.z, heading: catA.heading } : null,
          catB: catB ? { x: catB.x, y: catB.y, z: catB.z, heading: catB.heading, col: catB.collider } : null,
          dog: dog ? { x: dog.x, y: dog.y, z: dog.z, heading: dog.heading, startX: dog.startX, startZ: dog.startZ, leash: dog.leash, col: dog.collider } : null,
          pigeons: pigeons.map(p => ({ x: p.x, y: p.y, z: p.z })),
          collidersCount: ctx.colliders ? ctx.colliders.length : 0
        };
      })()
    `);
    console.log('Spatial Info:', JSON.stringify(spatialInfo, null, 2));

    // 1. Overview screenshot of the entire street front, cafe, and debug wireframe colliders
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(0.5, 3.8, 10.5);
        ctx.controls.target.set(0.5, 1.2, 0);
        ctx.camera.lookAt(0.5, 1.2, 0);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-street-colliders-overview.png');

    // 2. Close-up of Cat B walking on sidewalk with wire cylinder collider
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const catB = ctx.animals?.getAnimals?.()?.find(a => a.id === 'catB');
        const cx = catB ? catB.x : 0.8;
        const cz = catB ? catB.z : 3.35;
        ctx.camera.position.set(cx + 1.5, 1.2, cz + 1.8);
        ctx.controls.target.set(cx, 0.4, cz);
        ctx.camera.lookAt(cx, 0.4, cz);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-catB-sidewalk-collider.png');

    // 3. Close-up of Dog at (-2.8, 3.3) with wire cylinder collider
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const dog = ctx.animals?.getAnimals?.()?.find(a => a.species === 'dog');
        const dx = dog ? dog.x : -2.8;
        const dz = dog ? dog.z : 3.3;
        ctx.camera.position.set(dx + 1.8, 1.2, dz + 1.8);
        ctx.controls.target.set(dx, 0.4, dz);
        ctx.camera.lookAt(dx, 0.4, dz);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-dog-sidewalk-collider.png');

    // 4. Close-up of Wire Pigeon perched on the utility wire at (x=-1.5, y=6.42, z=2.95)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(-1.5, 6.55, 4.4);
        ctx.controls.target.set(-1.5, 6.42, 2.95);
        ctx.camera.lookAt(-1.5, 6.42, 2.95);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-wire-pigeons-perched.png');

    console.log('✔ All colliders and street screenshots captured!');
  } finally {
    try { chromeProc.kill(); } catch { /* ignore */ }
    try { previewProc.kill(); } catch { /* ignore */ }
  }
}

run().catch((err) => {
  console.error('[FAILED]:', err);
  process.exit(1);
});
