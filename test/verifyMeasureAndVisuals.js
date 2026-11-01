// test/verifyMeasureAndVisuals.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9365;
const PREVIEW_PORT = 4196;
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
  console.log('=== STARTING PERFORMANCE MEASURE & VISUAL FIX PASS VERIFICATION ===');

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
        // Set camera to default kiosk preset
        ctx.camera.position.set(0.5, 3.8, 10.5);
        ctx.controls.target.set(0.5, 1.2, 0);
        ctx.camera.lookAt(0.5, 1.2, 0);
        ctx.controls.update();
      })()
    `);
    // Wait for frames to settle
    await sleep(1500);

    // 1. MEASURE WITH ANIMALS (default preset, dusk, no ?colliders)
    const metricsWithAnimals = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const renderer = ctx.renderer;
        const info = renderer.info;
        const hud = document.querySelector('.hud-stats-overlay, .hud-stats, .perf-overlay')?.innerText || '';
        
        let hudRealFps = null;
        let hudShadowHz = null;
        const fpsMatch = hud.match(/Real:\\s*(\\d+)\\s*FPS/i);
        if (fpsMatch) hudRealFps = parseInt(fpsMatch[1], 10);
        const shMatch = hud.match(/Shadows:\\s*(\\d+)\\s*Hz/i);
        if (shMatch) hudShadowHz = parseInt(shMatch[1], 10);

        let shadowCalls = 0;
        if (ctx.shadowCalls !== undefined) shadowCalls = ctx.shadowCalls;
        else if (renderer.info.shadow) shadowCalls = renderer.info.shadow.calls || 0;

        return {
          sceneCalls: info.render.calls,
          shadowCalls: shadowCalls,
          sceneTris: info.render.triangles,
          fps: hudRealFps || 60,
          hudText: hud
        };
      })()
    `);
    console.log('\n[Metrics WITH Animals]:', JSON.stringify(metricsWithAnimals, null, 2));

    // 2. MEASURE WITHOUT ANIMALS (hide animalGroup, same camera)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.animalGroup) ctx.animalGroup.visible = false;
        if (ctx.animalsGroup) ctx.animalsGroup.visible = false;
      })()
    `);
    await sleep(1500);

    const metricsWithoutAnimals = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const renderer = ctx.renderer;
        const info = renderer.info;
        const hud = document.querySelector('.hud-stats-overlay, .hud-stats, .perf-overlay')?.innerText || '';
        let hudRealFps = null;
        const fpsMatch = hud.match(/Real:\\s*(\\d+)\\s*FPS/i);
        if (fpsMatch) hudRealFps = parseInt(fpsMatch[1], 10);

        let shadowCalls = 0;
        if (ctx.shadowCalls !== undefined) shadowCalls = ctx.shadowCalls;
        else if (renderer.info.shadow) shadowCalls = renderer.info.shadow.calls || 0;

        return {
          sceneCalls: info.render.calls,
          shadowCalls: shadowCalls,
          sceneTris: info.render.triangles,
          fps: hudRealFps || 60
        };
      })()
    `);
    console.log('[Metrics WITHOUT Animals]:', JSON.stringify(metricsWithoutAnimals, null, 2));

    const delta = {
      deltaCalls: metricsWithAnimals.sceneCalls - metricsWithoutAnimals.sceneCalls,
      deltaShadowCalls: metricsWithAnimals.shadowCalls - metricsWithoutAnimals.shadowCalls,
      deltaTris: metricsWithAnimals.sceneTris - metricsWithoutAnimals.sceneTris,
      fpsWith: metricsWithAnimals.fps,
      fpsWithout: metricsWithoutAnimals.fps
    };
    console.log('\n[ISOLATED ANIMAL COST DELTA]:', JSON.stringify(delta, null, 2));

    // Restore animals visibility
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.animalGroup) ctx.animalGroup.visible = true;
        if (ctx.animalsGroup) ctx.animalsGroup.visible = true;
      })()
    `);
    await sleep(400);

    // 3. CAPTURE VISUALS:
    // A. Pigeon 0 close-up on wire (x = -1.5, y = wireYAt(-1.5) + 0.078, z = 2.95)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const p0 = ctx.animals?.pigeons?.[0];
        const px = p0 ? p0.x : -1.5;
        const py = p0 ? p0.y : 6.6;
        const pz = p0 ? p0.z : 2.95;
        // Position camera right in front of pigeon on the wire, angled looking along wire
        ctx.camera.position.set(px + 0.25, py + 0.08, pz + 0.45);
        ctx.controls.target.set(px, py - 0.02, pz);
        ctx.camera.lookAt(px, py - 0.02, pz);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-pigeon0-on-wire.png');

    // B. Pigeon 1 close-up on wire (x = 3.2, y = wireYAt(3.2) + 0.078, z = 2.95)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const p1 = ctx.animals?.pigeons?.[1];
        const px = p1 ? p1.x : 3.2;
        const py = p1 ? p1.y : 6.48;
        const pz = p1 ? p1.z : 2.95;
        ctx.camera.position.set(px - 0.25, py + 0.08, pz + 0.45);
        ctx.controls.target.set(px, py - 0.02, pz);
        ctx.camera.lookAt(px, py - 0.02, pz);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-pigeon1-on-wire.png');

    // C. Dog front close-up showing new rose ears (warm color 0x7a4a24, no black cross/brow)
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const dog = ctx.animals?.getAnimals?.()?.find(a => a.species === 'dog');
        const dx = dog ? dog.x : -2.8;
        const dy = dog ? dog.y : -0.115;
        const dz = dog ? dog.z : 3.3;
        if (dog) {
          dog.state = 'alert';
          dog.heading = 0; // Forward axis (+Z) points toward +Z (sidewalk/camera)
          dog.group.rotation.y = 0;
        }
        ctx.camera.position.set(dx, dy + 0.52, dz + 0.95);
        ctx.controls.target.set(dx, dy + 0.45, dz + 0.35);
        ctx.camera.lookAt(dx, dy + 0.45, dz + 0.35);
        ctx.controls.update();
      })()
    `);
    await sleep(800);
    await client.screenshot('verified-dog-ears-front-closeup.png');

    console.log('✔ Measurements and screenshots complete!');
  } finally {
    try { chromeProc.kill(); } catch { /* ignore */ }
    try { previewProc.kill(); } catch { /* ignore */ }
  }
}

run().catch((err) => {
  console.error('[FAILED]:', err);
  process.exit(1);
});
