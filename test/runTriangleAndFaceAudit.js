// test/runTriangleAndFaceAudit.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9368;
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
  console.log('=== STARTING TRIANGLE AUDIT & DOG FACE VERIFICATION ===');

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
  const tempDir = fs.mkdtempSync(path.join('/tmp', 'chrome-audit-'));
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

    // Wait for 3D world to mount and stabilize
    await sleep(4000);

    // 1. GATHER TRIANGLE AUDIT DATA
    console.log('\n--- 1. RUNNING DETAILED SCENE TRIANGLE AUDIT ---');
    const audit = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (!ctx || !ctx.scene) return { error: 'No scene found' };

        const scene = ctx.scene;
        scene.updateMatrixWorld(true);

        const meshes = [];
        const moduleTriangles = {
          shop: 0,
          city: 0,
          dressing: 0,
          traffic: 0,
          pedestrians: 0,
          characters: 0,
          animals: 0,
          sky: 0,
          horizon: 0,
          other: 0
        };

        function getModule(o) {
          let curr = o;
          while (curr && curr !== scene) {
            const name = curr.name || '';
            if (curr === ctx.shopGroup || name === 'shopGroup' || name.startsWith('shop')) return 'shop';
            if (curr === ctx.skyGroup || name === 'skyGroup' || name.startsWith('sky') || name.startsWith('sun') || name.startsWith('moon') || name.startsWith('star') || name.startsWith('cloud')) return 'sky';
            if (name.startsWith('horizon') || name.startsWith('mountain') || name.startsWith('backdrop')) return 'horizon';
            if (curr === ctx.cityGroup || name === 'cityGroup' || name.startsWith('city') || name.startsWith('park') || name.startsWith('ground') || name.startsWith('road') || name.startsWith('curb') || name.startsWith('sidewalk')) return 'city';
            if (curr === ctx.dressingGroup || name === 'dressingGroup' || name.startsWith('scooter') || name.startsWith('car') || name.startsWith('bin') || name.startsWith('bollard') || name.startsWith('busStop') || name.startsWith('teaCart') || name.startsWith('fruitCart') || name.startsWith('pot') || name.startsWith('pole') || name.startsWith('wire')) return 'dressing';
            if (curr === ctx.trafficGroup || name === 'trafficGroup' || name.includes('vehicle') || name.includes('Wheel') || name.includes('Bus') || name.includes('Bike') || name.includes('Tuk')) return 'traffic';
            if (curr === ctx.pedestriansGroup || curr === ctx.pedestrianGroup || name === 'pedestrianGroup' || name.includes('pedestrian')) return 'pedestrians';
            if (curr === ctx.animalsGroup || curr === ctx.animalGroup || name === 'animalGroup' || name.includes('cat') || name.includes('dog') || name.includes('pigeon')) return 'animals';
            if (curr === ctx.charactersGroup || name === 'charactersGroup' || name.includes('couple') || name.includes('barista')) return 'characters';
            curr = curr.parent;
          }
          return 'other';
        }

        scene.traverse((o) => {
          if (!o.isMesh && !o.isInstancedMesh) return;
          const geo = o.geometry;
          if (!geo) return;

          let singleTris = 0;
          if (geo.index) {
            singleTris = geo.index.count / 3;
          } else if (geo.attributes && geo.attributes.position) {
            singleTris = geo.attributes.position.count / 3;
          }

          const instances = o.isInstancedMesh ? o.count : 1;
          const totalTris = Math.round(singleTris * instances);
          const mod = getModule(o);
          moduleTriangles[mod] = (moduleTriangles[mod] || 0) + totalTris;

          let matDesc = 'unknown';
          if (Array.isArray(o.material)) {
            matDesc = o.material.map(m => m.name || m.type).join(', ');
          } else if (o.material) {
            matDesc = o.material.name || (o.material.type + (o.material.color ? ' (#' + o.material.color.getHexString() + ')' : ''));
          }

          let parentChain = [];
          let p = o.parent;
          while (p && p !== scene) {
            if (p.name) parentChain.push(p.name);
            p = p.parent;
          }

          meshes.push({
            name: o.name || '(unnamed mesh)',
            type: o.type,
            parent: parentChain.slice(0, 3).join(' < ') || '(scene)',
            module: mod,
            mat: matDesc,
            singleTris: Math.round(singleTris),
            instances,
            totalTris,
            visible: o.visible
          });
        });

        meshes.sort((a, b) => b.totalTris - a.totalTris);

        const renderedTris = ctx.renderer.info.render.triangles;
        const renderedCalls = ctx.renderer.info.render.calls;
        const shadowCalls = ctx.sceneInfo?.shadowCalls ?? ctx.lastShadowCalls ?? 0;
        const fpsText = document.querySelector('.hud-debug')?.textContent || '';

        return {
          totalSceneTrisCalculated: meshes.reduce((acc, m) => acc + m.totalTris, 0),
          renderedTris,
          renderedCalls,
          shadowCalls,
          hudDebug: fpsText,
          moduleTriangles,
          top25Meshes: meshes.slice(0, 25)
        };
      })()
    `);

    console.log('AUDIT RESULTS:');
    console.log(`Total Scene Triangles (All Geometries): ${audit.totalSceneTrisCalculated.toLocaleString()}`);
    console.log(`Rendered Triangles (Frame): ${audit.renderedTris.toLocaleString()}`);
    console.log(`Rendered Calls (Frame): ${audit.renderedCalls}`);
    console.log(`Shadow Calls: ${audit.shadowCalls}`);
    console.log(`HUD Debug: ${audit.hudDebug}`);
    console.log('\n--- MODULE TRIANGLES ---');
    console.table(audit.moduleTriangles);
    console.log('\n--- TOP 25 MESHES / INSTANCED MESHES BY TRIANGLE COUNT ---');
    console.table(audit.top25Meshes);

    // Helper to get stats from HUD and ctx
    async function getStats(label) {
      await sleep(1000);
      return await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          if (!ctx) return null;
          const calls = ctx.renderer.info.render.calls;
          const shadowCalls = ctx.sceneInfo?.shadowCalls ?? ctx.lastShadowCalls ?? 0;
          const triangles = ctx.renderer.info.render.triangles;
          const hudText = document.querySelector('.hud-debug')?.textContent || '';
          const fpsMatch = hudText.match(/Real:\\s*(\\d+)\\s*FPS/);
          const cpuMatch = hudText.match(/CPU:\\s*([0-9.]+)\\s*ms/);
          const sceneTrisMatch = hudText.match(/Scene Tris:\\s*([0-9,]+)/);
          const sceneCallsMatch = hudText.match(/Scene Calls:\\s*(\\d+)/);
          return {
            label: "${label}",
            renderedCalls: calls,
            sceneCalls: sceneCallsMatch ? parseInt(sceneCallsMatch[1], 10) : calls,
            shadowCalls,
            renderedTris: triangles,
            sceneTris: sceneTrisMatch ? sceneTrisMatch[1] : triangles,
            fps: fpsMatch ? parseInt(fpsMatch[1], 10) : 60,
            cpuMs: cpuMatch ? parseFloat(cpuMatch[1]) : 0,
            hud: hudText.trim()
          };
        })()
      `);
    }

    const defaultStats = await getStats('Default Preset (Dusk)');
    console.log('\n--- DEFAULT PRESET STATS (AFTER OPTIMIZATION) ---', defaultStats);

    // Toggle Walk Mode
    console.log('\nSwitching to Walk Mode...');
    await client.eval(`
      (() => {
        const btn = document.querySelector('.hud-btn-mode');
        if (btn) btn.click();
      })()
    `);
    await sleep(1500);

    const walkStats = await getStats('Walk Mode (Sidewalk)');
    console.log('\n--- WALK MODE STATS (AFTER OPTIMIZATION) ---', walkStats);

    // Toggle back to Orbit
    await client.eval(`
      (() => {
        const btn = document.querySelector('.hud-btn-mode');
        if (btn) btn.click();
      })()
    `);
    await sleep(1000);

    // 2. DOG FACE CLOSE-UP SCREENSHOTS (DUSK & NOON)
    console.log('\n--- 2. CAPTURING DOG FACE CLOSE-UP SCREENSHOTS ---');

    // Helper to position camera looking at dog's face
    // Dog home is around (-2.8, -0.115, 3.3). Head center in world space is around (-2.8, 0.35, 3.7) when awake standing heading 0.
    async function setupDogPose() {
      await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          const dog = ctx.animals.get('strayDog');
          if (!dog) return;
          dog.state = 'stand';
          dog.heading = 0; // facing +Z towards sidewalk
          dog.stateDur = 9999;
          dog.stateTime = 0;
          dog.lidBase = 0.06;
          // Run one update so bone matrices update
          ctx.updaters.forEach(u => u(0.016, 1.0));
        })()
      `);
      await sleep(300);
    }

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
      await sleep(400);
    }

    // Set dog to standing facing +Z
    await setupDogPose();

    const dogCoords = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const dog = ctx.animals.get('strayDog');
        return { x: dog.x, y: dog.y, z: dog.z };
      })()
    `);
    console.log('Dog coords:', dogCoords);
    const dx = dogCoords.x;
    const dy = dogCoords.y;
    const dz = dogCoords.z;

    // Head center is dx, dy + 0.45, dz + 0.38
    const headX = dx;
    const headY = dy + 0.45;
    const headZ = dz + 0.38;

    // A. DUSK (Current preset)
    console.log('\nCapturing Dusk shots...');
    // Front close-up
    await setCamera(headX, headY + 0.04, headZ + 0.48, headX, headY, headZ);
    await client.screenshot('verified-dog-face-front-dusk.png');

    // 3/4 close-up
    await setCamera(headX - 0.38, headY + 0.08, headZ + 0.38, headX, headY, headZ);
    await client.screenshot('verified-dog-face-threequarter-dusk.png');

    // Side close-up
    await setCamera(headX - 0.48, headY + 0.02, headZ, headX, headY, headZ);
    await client.screenshot('verified-dog-face-side-dusk.png');

    // B. NOON
    console.log('\nSwitching to Noon...');
    await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.timeOfDay?.setPreset) {
          ctx.timeOfDay.setPreset('noon');
        } else {
          const noonBtn = Array.from(document.querySelectorAll('.hud-tod-btn')).find(b => b.textContent.includes('Noon') || b.dataset.preset === 'noon');
          if (noonBtn) noonBtn.click();
        }
      })()
    `);
    await sleep(2000); // let sun move and shadows recompute

    // Re-verify dog pose
    await setupDogPose();

    console.log('Capturing Noon shots...');
    // Front close-up
    await setCamera(headX, headY + 0.04, headZ + 0.48, headX, headY, headZ);
    await client.screenshot('verified-dog-face-front-noon.png');

    // 3/4 close-up
    await setCamera(headX - 0.38, headY + 0.08, headZ + 0.38, headX, headY, headZ);
    await client.screenshot('verified-dog-face-threequarter-noon.png');

    // Side close-up
    await setCamera(headX - 0.48, headY + 0.02, headZ, headX, headY, headZ);
    await client.screenshot('verified-dog-face-side-noon.png');

    console.log('\nAll audit data and screenshots captured successfully.');

  } finally {
    if (previewProc) previewProc.kill();
    chromeProc.kill();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

run().catch(console.error);
