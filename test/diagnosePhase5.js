import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9363;
const DEV_PORT = 5173;

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.consoleLogs = [];

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        this.consoleLogs.push({ type: msg.params.type, text });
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
      throw new Error(`Eval error (${expression}): ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const filePath = path.resolve(process.cwd(), 'test', filename);
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    fs.writeFileSync(artPath, buf);
    console.log(`[Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
  }

  async setViewport(width = 1280, height = 720) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false
    });
    await sleep(200);
  }

  async freshPageLoad(timeOfDay = 'noon') {
    await this.setViewport(1280, 720);
    const url = `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=${timeOfDay}`;
    await this.send('Page.navigate', { url });

    for (let i = 0; i < 50; i++) {
      const isReady = await this.eval(
        'Boolean(window.__sceneCtx && window.__sceneCtx.btnOrbit && (window.__sceneCtx.player || window.__sceneCtx.freecam))'
      ).catch(() => false);
      if (isReady) break;
      await sleep(200);
    }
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
      // retry
    }
    await sleep(250);
  }
  throw new Error('Failed to connect to CDP');
}

async function main() {
  console.log('=== PHASE 5 DIAGNOSTIC: FOG, GROUND, ROAD & TREE MECHANISMS ===\n');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-diag5-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  try {
    const client = await connectCDP();

    // ==========================================
    // 1. FOG & TIME OF DAY DIAGNOSIS
    // ==========================================
    console.log('--- 1. FOG & TIME OF DAY INVESTIGATION ---');
    await client.freshPageLoad('noon');

    const fogAnalysis = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const scene = ctx.scene;
        const fog = scene.fog;
        const bg = scene.background;
        
        const times = [
          { name: 'dawn', hour: 6.5 },
          { name: 'noon', hour: 12.0 },
          { name: 'dusk', hour: 18.2 },
          { name: 'night', hour: 22.0 }
        ];

        const results = {};
        for (const t of times) {
          if (ctx.timeOfDay?.setHour) {
            ctx.timeOfDay.setHour(t.hour);
          } else if (ctx.setTimeOfDay) {
            ctx.setTimeOfDay(t.hour);
          }
          results[t.name] = {
            hour: t.hour,
            fogColorHex: '#' + fog.color.getHexString(),
            fogColorRgb: [Math.round(fog.color.r * 255), Math.round(fog.color.g * 255), Math.round(fog.color.b * 255)],
            fogDensity: fog.density,
            fogType: fog.isFogExp2 ? 'FogExp2' : 'Fog',
            halfFogDistance: (Math.sqrt(Math.LN2) / fog.density).toFixed(1) + 'm',
            tenPercentFogDistance: (Math.sqrt(Math.LN10) / fog.density).toFixed(1) + 'm',
            sceneBackgroundHex: '#' + bg.getHexString(),
            cameraFar: ctx.camera.far,
            fogAtCameraFar: (1 - Math.exp(-Math.pow(ctx.camera.far * fog.density, 2))).toFixed(3)
          };
        }
        return results;
      })()
    `);
    console.log('Fog Analysis across Time of Day:');
    console.log(JSON.stringify(fogAnalysis, null, 2));

    // Reset to noon for ground & tree inspection
    await client.eval('window.__sceneCtx.timeOfDay.setHour(12.0)');

    // ==========================================
    // 2. GROUND & ROAD MESH DIAGNOSIS
    // ==========================================
    console.log('\n--- 2. GROUND & ROAD MESH INVESTIGATION ---');
    const groundRoadAnalysis = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const scene = ctx.scene;
        let groundMesh = null;
        let roadMesh = null;
        let nearShoulder = null;
        let farShoulder = null;

        scene.traverse((obj) => {
          if (obj.isMesh) {
            if (obj.geometry && obj.geometry.parameters) {
              const p = obj.geometry.parameters;
              if (p.width === 800 && p.height === 800) groundMesh = obj;
              if (p.width === 320 && p.height === 24) roadMesh = obj;
            }
          }
        });

        const groundInfo = groundMesh ? {
          position: groundMesh.position,
          rotation: [groundMesh.rotation.x, groundMesh.rotation.y, groundMesh.rotation.z],
          geoWidth: groundMesh.geometry.parameters.width,
          geoHeight: groundMesh.geometry.parameters.height,
          xBounds: [groundMesh.position.x - 400, groundMesh.position.x + 400],
          zBounds: [groundMesh.position.z - 400, groundMesh.position.z + 400],
          material: {
            type: groundMesh.material.type,
            color: '#' + groundMesh.material.color.getHexString(),
            roughness: groundMesh.material.roughness,
            metalness: groundMesh.material.metalness,
            envMapIntensity: groundMesh.material.envMapIntensity,
            hasMap: Boolean(groundMesh.material.map),
            mapRepeat: groundMesh.material.map?.repeat ? [groundMesh.material.map.repeat.x, groundMesh.material.map.repeat.y] : null
          }
        } : null;

        const roadInfo = roadMesh ? {
          position: roadMesh.position,
          rotation: [roadMesh.rotation.x, roadMesh.rotation.y, roadMesh.rotation.z],
          geoWidth: roadMesh.geometry.parameters.width,
          geoHeight: roadMesh.geometry.parameters.height,
          xBounds: [roadMesh.position.x - 160, roadMesh.position.x + 160],
          zBounds: [roadMesh.position.z - 12, roadMesh.position.z + 12],
          material: {
            type: roadMesh.material.type,
            color: '#' + roadMesh.material.color.getHexString(),
            roughness: roadMesh.material.roughness
          }
        } : null;

        return { groundInfo, roadInfo };
      })()
    `);
    console.log('Ground and Road Mesh Specifications:');
    console.log(JSON.stringify(groundRoadAnalysis, null, 2));

    // ==========================================
    // 3. TREE INVESTIGATION
    // ==========================================
    console.log('\n--- 3. BOTANICAL AVENUE TREE INVESTIGATION ---');
    const treeAnalysis = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const scene = ctx.scene;

        let instCanopyMesh = null;
        const treeMeshes = [];

        scene.traverse((obj) => {
          if (obj.isInstancedMesh && obj.material === ctx.foliageMat) {
            instCanopyMesh = obj;
          }
          if (obj.isMesh && obj.material && obj.material.vertexColors && !obj.geometry.parameters?.width) {
            if (obj.geometry.attributes.position && obj.geometry.attributes.color) {
              treeMeshes.push(obj);
            }
          }
        });

        // Check foliage material
        const folMat = instCanopyMesh?.material;
        const foliageMatInfo = folMat ? {
          type: folMat.type,
          side: folMat.side === 2 ? 'DoubleSide' : folMat.side === 1 ? 'BackSide' : 'FrontSide',
          alphaTest: folMat.alphaTest,
          transparent: folMat.transparent,
          roughness: folMat.roughness,
          metalness: folMat.metalness,
          depthWrite: folMat.depthWrite,
          depthTest: folMat.depthTest
        } : null;

        // Check sprig geometry planes
        const sprigGeo = instCanopyMesh?.geometry;
        const sprigNormalAttr = sprigGeo?.attributes.normal;
        const sprigNormals = [];
        if (sprigNormalAttr) {
          for (let i = 0; i < sprigNormalAttr.count; i += 4) {
            sprigNormals.push([
              Number(sprigNormalAttr.getX(i).toFixed(3)),
              Number(sprigNormalAttr.getY(i).toFixed(3)),
              Number(sprigNormalAttr.getZ(i).toFixed(3))
            ]);
          }
        }

        // Check instances on near tree (x ~ 8.2) vs distant tree (x = 132 or 145)
        const nearTreeFoliage = [];
        const distantTreeFoliage = [];
        const treeXCounts = {};
        if (instCanopyMesh) {
          const Matrix4 = ctx.camera.matrixWorld.constructor;
          const Vector3 = ctx.camera.position.constructor;
          const m = new Matrix4();
          const p = new Vector3();
          for (let i = 0; i < instCanopyMesh.count; i++) {
            instCanopyMesh.getMatrixAt(i, m);
            p.setFromMatrixPosition(m);
            const xGroup = Math.round(p.x);
            treeXCounts[xGroup] = (treeXCounts[xGroup] || 0) + 1;
            if (Math.hypot(p.x - 8.2, p.z - 3.8) < 3.5) {
              nearTreeFoliage.push({ idx: i, x: p.x.toFixed(2), y: p.y.toFixed(2), z: p.z.toFixed(2) });
            }
            if (Math.hypot(p.x - 132, p.z - 3.8) < 3.5) {
              distantTreeFoliage.push({ idx: i, x: p.x.toFixed(2), y: p.y.toFixed(2), z: p.z.toFixed(2) });
            }
          }
        }

        return {
          totalCanopyInstances: instCanopyMesh?.count,
          foliageMatInfo,
          sprigNormalsSample: sprigNormals.slice(0, 6),
          nearTreeInstanceCount: nearTreeFoliage.length,
          distantTreeInstanceCount: distantTreeFoliage.length,
          treeMeshesCount: treeMeshes.length,
          sampleTreeXCounts: Object.entries(treeXCounts).slice(0, 15)
        };
      })()
    `);
    console.log('Tree Canopy & Sprig Analysis:');
    console.log(JSON.stringify(treeAnalysis, null, 2));

    // ==========================================
    // 4. CAPTURE DIAGNOSTIC SCREENSHOTS
    // ==========================================
    console.log('\n--- 4. CAPTURING DIAGNOSTIC SCREENSHOTS ---');

    // 4.1 Fog at Dawn, Noon, Dusk, Night from 15m altitude
    const times = ['dawn', 'noon', 'dusk', 'night'];
    for (const t of times) {
      await client.freshPageLoad(t);
      await client.eval(`
        (() => {
          const fc = window.__sceneCtx.freecam;
          if (fc && fc.isActive()) fc.exit({ settle: false });
          // Camera at 15m looking towards the horizon across city street
          window.__sceneCtx.camera.position.set(0.5, 15.0, 30.0);
          window.__sceneCtx.camera.lookAt(0.5, 12.0, -50.0);
          window.__sceneCtx.camera.updateMatrixWorld();
          if (fc) fc.enter();
        })()
      `);
      await sleep(400);
      await client.screenshot(`diag-fog-${t}.png`);
    }

    // 4.2 Road edge termination and ground plane contrast at 38m
    await client.freshPageLoad('noon');
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        // At 38m looking at the road edge at x = 160
        window.__sceneCtx.camera.position.set(120.0, 38.0, 15.0);
        window.__sceneCtx.camera.lookAt(160.0, 0.0, 15.0);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-ground-edge-noon.png');

    // 4.3 Tree from ground level (looking at near tree at x=8.2)
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(8.2, 1.65, 0.5);
        window.__sceneCtx.camera.lookAt(8.2, 3.5, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-tree-ground-view.png');

    // 4.4 Tree from 15m looking down at 45 deg
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(8.2, 15.0, -6.0);
        window.__sceneCtx.camera.lookAt(8.2, 3.0, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-tree-above-view-15m.png');

    // 4.5 Tree from 38m looking down at tree at x=8.2
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(8.2, 38.0, 3.8);
        window.__sceneCtx.camera.lookAt(8.2, 0.0, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-tree-topdown.png');

    // 4.6 Distant tree at x=132 from ground vs above
    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(132.0, 1.65, 0.5);
        window.__sceneCtx.camera.lookAt(132.0, 3.5, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-distant-tree-ground.png');

    await client.eval(`
      (() => {
        const fc = window.__sceneCtx.freecam;
        if (fc && fc.isActive()) fc.exit({ settle: false });
        window.__sceneCtx.camera.position.set(132.0, 15.0, -6.0);
        window.__sceneCtx.camera.lookAt(132.0, 3.0, 3.8);
        window.__sceneCtx.camera.updateMatrixWorld();
        if (fc) fc.enter();
      })()
    `);
    await sleep(400);
    await client.screenshot('diag-distant-tree-above.png');

    console.log('\n=== DIAGNOSIS COMPLETE ===');
  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error('[Diagnosis FAILED]:', err);
  process.exit(1);
});
