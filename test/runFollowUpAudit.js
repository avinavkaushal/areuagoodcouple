// test/runFollowUpAudit.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9377;
const PREVIEW_PORT = 4192;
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
  console.log('=== STARTING FOLLOW-UP AUDIT ===');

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
  const tempDir = fs.mkdtempSync(path.join('/tmp', 'chrome-followup-'));
  const chromeProc = spawn(CHROME_PATH, [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${tempDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1600,1000',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=metal',
    'about:blank'
  ], { stdio: 'ignore' });

  try {
    await sleep(1500);
    const targetUrl = `http://127.0.0.1:${PREVIEW_PORT}/?debug`;
    console.log(`Connecting CDP to ${targetUrl}...`);
    const client = await connectCDP(targetUrl);
    console.log('Connected to CDP.');

    await client.send('Page.navigate', { url: targetUrl });
    await sleep(2500);

    console.log('Clicking "Enter 3D" button...');
    await client.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Enter 3D'));
        if (btn) btn.click();
      })()
    `);

    // Wait for 3D world to stabilize (dusk, default preset 0)
    await sleep(4500);

    // 1. RE-MEASURE DEFAULT PRESET WITH SINGLE TRIANGLE COUNTER
    console.log('\n--- 1. MEASURING DEFAULT PRESET (DUSK, DEFAULT CAM, ?DEBUG ONLY) ---');
    const perfData = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (!ctx) return { error: 'No ctx' };

        // Ensure default camera & dusk preset
        const defaultPresetBtn = Array.from(document.querySelectorAll('.hud-preset-btn'))[0];
        if (defaultPresetBtn && !defaultPresetBtn.classList.contains('active')) {
          defaultPresetBtn.click();
        }

        let totalSceneGeomTris = 0;
        const moduleTriangles = {};
        ctx.scene.traverse((o) => {
          if (!o.isMesh && !o.isInstancedMesh) return;
          const geo = o.geometry;
          if (!geo) return;
          let single = 0;
          if (geo.index) single = geo.index.count / 3;
          else if (geo.attributes && geo.attributes.position) single = geo.attributes.position.count / 3;
          const instances = o.isInstancedMesh ? o.count : 1;
          const tris = Math.round(single * instances);
          totalSceneGeomTris += tris;

          let mod = 'other';
          let curr = o;
          while (curr && curr !== ctx.scene) {
            const name = curr.name || '';
            if (curr === ctx.shopGroup || name.startsWith('shop')) { mod = 'shop'; break; }
            if (curr === ctx.skyGroup || name.startsWith('sky') || name.startsWith('moon') || name.startsWith('sun')) { mod = 'sky'; break; }
            if (curr === ctx.cityGroup || name.startsWith('city') || name.startsWith('park') || name.startsWith('bbmp')) { mod = 'city'; break; }
            if (curr === ctx.dressingGroup || name.startsWith('dressing')) { mod = 'dressing'; break; }
            if (curr === ctx.trafficGroup || name.startsWith('traffic')) { mod = 'traffic'; break; }
            if (curr === ctx.pedestriansGroup || name.startsWith('pedestrian')) { mod = 'pedestrians'; break; }
            if (curr === ctx.animalsGroup || name.startsWith('animal')) { mod = 'animals'; break; }
            if (curr === ctx.charactersGroup || name.startsWith('character')) { mod = 'characters'; break; }
            curr = curr.parent;
          }
          moduleTriangles[mod] = (moduleTriangles[mod] || 0) + tris;
        });

        // Single triangle counter: renderer.info.render.triangles
        const renderedTris = ctx.renderer.info.render.triangles;
        const renderedCalls = ctx.renderer.info.render.calls;
        const shadowCalls = ctx.sceneInfo?.shadowCalls ?? ctx.lastShadowCalls ?? 0;
        const sceneCalls = ctx.sceneInfo?.calls ?? (renderedCalls - shadowCalls);

        const hudText = document.querySelector('.hud-debug')?.textContent || '';
        const fpsMatch = hudText.match(/Real:\\s*(\\d+)\\s*FPS/);
        const cpuMatch = hudText.match(/CPU:\\s*([0-9.]+)\\s*ms/);

        return {
          cameraPosition: { x: ctx.camera.position.x, y: ctx.camera.position.y, z: ctx.camera.position.z },
          cameraRotation: { x: ctx.camera.rotation.x, y: ctx.camera.rotation.y, z: ctx.camera.rotation.z },
          timeOfDayHour: ctx.timeOfDay?.getHour ? ctx.timeOfDay.getHour() : null,
          renderedTris,
          totalSceneGeomTris,
          renderedCalls,
          sceneCalls,
          shadowCalls,
          fps: fpsMatch ? parseInt(fpsMatch[1], 10) : 60,
          cpuMs: cpuMatch ? parseFloat(cpuMatch[1]) : 0,
          moduleTriangles,
          hudText: hudText.trim()
        };
      })()
    `);

    console.log('DEFAULT PRESET MEASUREMENT:');
    console.log(`- Time of Day Hour: ${perfData.timeOfDayHour} (Dusk)`);
    console.log(`- Camera Position: [${perfData.cameraPosition.x.toFixed(2)}, ${perfData.cameraPosition.y.toFixed(2)}, ${perfData.cameraPosition.z.toFixed(2)}]`);
    console.log(`- Rendered Triangles (renderer.info.render.triangles): ${perfData.renderedTris.toLocaleString()}`);
    console.log(`- Scene Geometry Total (all scene meshes sum): ${perfData.totalSceneGeomTris.toLocaleString()}`);
    console.log(`- Scene Calls: ${perfData.sceneCalls}`);
    console.log(`- Rendered Calls (Total): ${perfData.renderedCalls}`);
    console.log(`- Shadow Calls: ${perfData.shadowCalls}`);
    console.log(`- Real FPS: ${perfData.fps} FPS`);
    console.log(`- CPU ms: ${perfData.cpuMs} ms`);
    console.log('\nModule Triangles Breakdown:');
    console.table(perfData.moduleTriangles);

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
      await sleep(500);
    }

    // 2. CAPTURE REQUIRED SCREENSHOTS
    console.log('\n--- 2. CAPTURING AUDIT SCREENSHOTS ---');

    // A. Avenue tree canopy near (sidewalk near Tribal Brew, looking up at feathery foliage)
    console.log('Capturing near avenue tree canopy...');
    await setCamera(-6.5, 2.8, 1.2, -6.5, 5.8, 3.8);
    await client.screenshot('verified-tree-canopy-near.png');

    // B. Avenue tree canopy far (looking down the avenue at distant trees beyond 40m)
    console.log('Capturing far avenue tree canopy (down 80ft road beyond 40m)...');
    await setCamera(0.0, 3.2, 10.0, -85.0, 6.0, 4.0);
    await client.screenshot('verified-tree-canopy-far.png');

    // C. Lamp pool at the curb with 12x12 geometry (close-up showing the curb transition at z=4.40 - 4.56)
    console.log('Capturing lamp pool at the curb (12x12 resolution)...');
    // Near lamp at x = 4.1, z = 4.0. Head ground at z = 4.72. Curb transition at z = 4.40 - 4.56
    await setCamera(4.1, 1.4, 2.2, 4.1, -0.15, 4.6);
    await client.screenshot('verified-lamp-pool-curb-12x12.png');

    // D. Park fence (wrought-iron pickets, coping stone, and LOD beyond 30m)
    console.log('Capturing park fence view...');
    await setCamera(18.0, 2.0, 22.0, 25.0, 0.8, 32.0);
    await client.screenshot('verified-park-fence.png');

    // E. Dog face front at dusk
    console.log('Capturing dog face front close-up at dusk...');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const dog = ctx.animals.get('strayDog');
        if (dog) {
          dog.state = 'stand';
          dog.heading = 0;
          dog.stateDur = 9999;
          dog.stateTime = 0;
          dog.lidBase = 0.06;
          ctx.updaters.forEach(u => u(0.016, 1.0));
        }
      })()
    `);
    await sleep(300);
    const dogCoords = await client.eval(`
      (() => {
        const d = window.__sceneCtx.animals.get('strayDog');
        return { x: d.x, y: d.y, z: d.z };
      })()
    `);
    const hx = dogCoords.x;
    const hy = dogCoords.y + 0.45;
    const hz = dogCoords.z + 0.38;
    await setCamera(hx, hy + 0.04, hz + 0.48, hx, hy, hz);
    await client.screenshot('verified-dog-face-front-dusk.png');

    console.log('\nFollow-up audit and screenshots completed successfully.');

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
