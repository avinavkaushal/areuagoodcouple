// test/runPassAudit.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9388;
const PREVIEW_PORT = 4195;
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
  console.log('=== STARTING PASS AUDIT & VERIFICATION ===');

  console.log(`Starting vite preview on port ${PREVIEW_PORT}...`);
  const previewProc = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1', '--strictPort'], {
    stdio: 'pipe'
  });

  const tempDir = fs.mkdtempSync(path.join(process.cwd(), '.chrome-user-data-'));
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${tempDir}`,
    '--headless=new',
    '--disable-gpu-shader-disk-cache',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,800',
    `http://127.0.0.1:${PREVIEW_PORT}/?debug`
  ], { stdio: 'ignore' });

  await sleep(3500);

  try {
    const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/?debug`);
    console.log('Connected to Chrome CDP!');

    // Wait for 3D scene to mount
    console.log('Waiting for window.__sceneCtx...');
    for (let i = 0; i < 30; i++) {
      const ready = await client.eval(`Boolean(window.__sceneCtx && window.__sceneCtx.renderer)`);
      if (ready) break;
      await sleep(500);
    }

    // Helper for camera positioning
    async function setCamera(px, py, pz, tx, ty, tz) {
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          ctx.camera.position.set(${px}, ${py}, ${pz});
          ctx.camera.lookAt(${tx}, ${ty}, ${tz});
          if (ctx.controls) {
            ctx.controls.target.set(${tx}, ${ty}, ${tz});
            ctx.controls.update();
          }
        })()
      `);
      await sleep(600);
    }

    async function getStats() {
      return await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          const renderedTris = ctx.renderer.info.render.triangles;
          const renderedCalls = ctx.renderer.info.render.calls;
          const shadowCalls = ctx.sceneInfo?.shadowCalls ?? ctx.lastShadowCalls ?? 0;
          const sceneCalls = ctx.sceneInfo?.calls ?? (renderedCalls - shadowCalls);
          const hudText = document.querySelector('.hud-debug')?.textContent || '';
          const fpsMatch = hudText.match(/Real:\\s*(\\d+)\\s*FPS/);
          const cpuMatch = hudText.match(/CPU:\\s*([0-9.]+)\\s*ms/);
          const qMatch = hudText.match(/Q:(\\d+)/);
          return {
            renderedTris,
            renderedCalls,
            sceneCalls,
            shadowCalls,
            fps: fpsMatch ? parseInt(fpsMatch[1], 10) : 60,
            cpuMs: cpuMatch ? parseFloat(cpuMatch[1]) : 0,
            qualityLevel: qMatch ? parseInt(qMatch[1], 10) : ctx.qualityLevel
          };
        })()
      `);
    }

    // Warm up render
    await sleep(2000);

    // 1. MEASURE DEFAULT AVENUE VIEWPOINT
    console.log('\n--- 1. AVENUE VIEWPOINT MEASUREMENT ---');
    const avenueStats = await getStats();
    console.log('Avenue viewpoint stats:');
    console.log(`- Scene Calls: ${avenueStats.sceneCalls}`);
    console.log(`- Shadow Calls: ${avenueStats.shadowCalls}`);
    console.log(`- Rendered Calls: ${avenueStats.renderedCalls}`);
    console.log(`- Rendered Tris: ${avenueStats.renderedTris.toLocaleString()}`);
    console.log(`- FPS: ${avenueStats.fps}`);
    console.log(`- CPU ms: ${avenueStats.cpuMs}`);
    console.log(`- Quality Level: Q:${avenueStats.qualityLevel}`);

    // 2. MEASURE PARK VIEWPOINT (Target < 400 scene calls)
    console.log('\n--- 2. PARK VIEWPOINT MEASUREMENT ---');
    await setCamera(18.0, 2.0, 22.0, 25.0, 0.8, 32.0);
    await sleep(800);
    const parkStats = await getStats();
    console.log('Park viewpoint stats:');
    console.log(`- Scene Calls: ${parkStats.sceneCalls} (Target: < 400)`);
    console.log(`- Shadow Calls: ${parkStats.shadowCalls}`);
    console.log(`- Rendered Calls: ${parkStats.renderedCalls}`);
    console.log(`- Rendered Tris: ${parkStats.renderedTris.toLocaleString()}`);
    console.log(`- FPS: ${parkStats.fps}`);
    console.log(`- CPU ms: ${parkStats.cpuMs}`);
    console.log(`- Quality Level: Q:${parkStats.qualityLevel}`);

    // 3. MEASURE CAT VIEWPOINT
    console.log('\n--- 3. CAT VIEWPOINT MEASUREMENT ---');
    await setCamera(2.2, 0.6, -1.8, 2.8, 0.8, -2.1);
    await sleep(600);
    const catStats = await getStats();
    console.log('Cat viewpoint stats:');
    console.log(`- Scene Calls: ${catStats.sceneCalls}`);
    console.log(`- Rendered Tris: ${catStats.renderedTris.toLocaleString()}`);
    console.log(`- FPS: ${catStats.fps}`);
    console.log(`- Quality Level: Q:${catStats.qualityLevel}`);

    // Helper: position dog in stand pose
    async function prepDog(heading = 0) {
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          const dog = ctx.animals.get('strayDog');
          if (dog) {
            dog.state = 'stand';
            dog.heading = ${heading};
            dog.stateDur = 99999;
            dog.stateTime = 0;
            dog.lidBase = 0.04;
            ctx.updaters.forEach(u => u(0.016, 1.0));
          }
        })()
      `);
      await sleep(400);
      return await client.eval(`
        (() => {
          const d = window.__sceneCtx.animals.get('strayDog');
          return { x: d.x, y: d.y, z: d.z };
        })()
      `);
    }

    // 4. CAPTURE DOG VERIFICATION SCREENSHOTS AT DUSK & NOON
    console.log('\n--- 4. DOG CLOSE-UP SCREENSHOTS ---');

    // A. Dog Face Front at Dusk
    console.log('Capturing Dog Face Front at Dusk...');
    let dpos = await prepDog(0);
    let hx = dpos.x, hy = dpos.y + 0.45, hz = dpos.z + 0.38;
    await setCamera(hx, hy + 0.03, hz + 0.44, hx, hy, hz);
    await client.screenshot('verified-dog-face-front-dusk.png');

    // B. Dog Face Front at Noon
    console.log('Switching to Noon...');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.timeOfDay?.setPreset) ctx.timeOfDay.setPreset('noon');
        else if (ctx.timeOfDay?.setHour) ctx.timeOfDay.setHour(12);
      })()
    `);
    await sleep(600);
    dpos = await prepDog(0);
    hx = dpos.x; hy = dpos.y + 0.45; hz = dpos.z + 0.38;
    await setCamera(hx, hy + 0.03, hz + 0.44, hx, hy, hz);
    await client.screenshot('verified-dog-face-front-noon.png');

    // C. Dog Neck/Chest in 3/4 view at Noon (No steps in loft rings)
    console.log('Capturing Dog Neck/Chest 3/4 view at Noon...');
    await setCamera(hx + 0.35, hy + 0.05, hz + 0.40, hx, hy - 0.05, hz - 0.15);
    await client.screenshot('verified-dog-neck-chest-threequarter-noon.png');

    // D. Dog Ears Front & Side Close-Up at Noon (Rose ear shape outward & down)
    console.log('Capturing Dog Ears Front & Side at Noon...');
    await setCamera(hx - 0.28, hy + 0.12, hz + 0.25, hx, hy + 0.05, hz);
    await client.screenshot('verified-dog-ears-rose-noon.png');

    // E. Dog Hock, Elbow, and Paws at Noon (Smoothstep fur edges, no ragged rims)
    console.log('Capturing Dog Hock, Elbow & Paws at Noon...');
    await setCamera(dpos.x + 0.32, dpos.y + 0.16, dpos.z + 0.05, dpos.x, dpos.y + 0.10, dpos.z);
    await client.screenshot('verified-dog-limbs-paws-noon.png');

    // F. Switch back to Dusk
    console.log('Switching to Dusk...');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.timeOfDay?.setPreset) ctx.timeOfDay.setPreset('dusk');
        else if (ctx.timeOfDay?.setHour) ctx.timeOfDay.setHour(18.2);
      })()
    `);
    await sleep(600);

    // G. Dog Hock, Elbow, and Paws at Dusk
    console.log('Capturing Dog Hock, Elbow & Paws at Dusk...');
    await setCamera(dpos.x + 0.32, dpos.y + 0.16, dpos.z + 0.05, dpos.x, dpos.y + 0.10, dpos.z);
    await client.screenshot('verified-dog-limbs-paws-dusk.png');

    // H. Dog Neck/Chest 3/4 view at Dusk
    console.log('Capturing Dog Neck/Chest 3/4 view at Dusk...');
    await setCamera(hx + 0.35, hy + 0.05, hz + 0.40, hx, hy - 0.05, hz - 0.15);
    await client.screenshot('verified-dog-neck-chest-threequarter-dusk.png');

    console.log('\n=== ALL AUDIT MEASUREMENTS AND SCREENSHOTS COMPLETE ===');

  } finally {
    if (previewProc) previewProc.kill();
    chromeProc.kill();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

run().catch(console.error);
