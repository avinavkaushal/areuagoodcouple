import { spawn } from 'node:child_process';
import process from 'node:process';

const DEV_PORT = 5173;
const DEBUG_PORT = 9410;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectCDP() {
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      const list = await res.json();
      const page = list.find((p) => p.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(250);
  }
  if (!wsUrl) throw new Error('Could not find Chrome page');
  const ws = new WebSocket(wsUrl);
  let idCounter = 1;
  const pending = new Map();
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  function send(method, params = {}) {
    const id = idCounter++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evalJs(expr) {
    const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
    return res.result?.value;
  }
  await send('Page.enable');
  await send('Runtime.enable');
  return { send, evalJs, close: () => ws.close() };
}

async function main() {
  const userDataDir = `/tmp/chrome-phase5b-base-${Date.now()}`;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,720',
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  try {
    const client = await connectCDP();
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro`
    });

    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.cityGroup && window.__sceneCtx.renderer)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }

    const baselineData = await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        const renderer = ctx.renderer;
        const scene = ctx.scene;
        
        // Find foliage mesh
        let foliageMesh = null;
        let horizonTreesMesh = null;
        let totalTriangles = 0;
        let totalGeometries = 0;
        let totalMeshes = 0;

        scene.traverse((obj) => {
          if (obj.isMesh) {
            totalMeshes++;
            if (obj.geometry) {
              totalGeometries++;
              const geo = obj.geometry;
              let tris = 0;
              if (geo.index) {
                tris = geo.index.count / 3;
              } else if (geo.attributes.position) {
                tris = geo.attributes.position.count / 3;
              }
              const instances = obj.isInstancedMesh ? obj.count : 1;
              totalTriangles += tris * instances;
            }
            if (obj.material && obj.material.alphaTest === 0.38 && obj.isInstancedMesh) {
              foliageMesh = obj;
            }
            if (obj.isInstancedMesh && obj.geometry && obj.geometry.type === 'DodecahedronGeometry') {
              horizonTreesMesh = obj;
            }
          }
        });

        const foliageInstances = foliageMesh ? foliageMesh.count : 0;
        const sprigTrisPerInstance = foliageMesh && foliageMesh.geometry && foliageMesh.geometry.index 
          ? foliageMesh.geometry.index.count / 3 
          : (foliageMesh && foliageMesh.geometry ? foliageMesh.geometry.attributes.position.count / 3 : 0);

        const horizonTreeCount = horizonTreesMesh ? horizonTreesMesh.count : 0;
        const horizonTreeTris = horizonTreesMesh && horizonTreesMesh.geometry
          ? (horizonTreesMesh.geometry.index ? horizonTreesMesh.geometry.index.count / 3 : horizonTreesMesh.geometry.attributes.position.count / 3) * horizonTreeCount
          : 0;

        // Render info
        renderer.render(scene, ctx.camera);
        const renderInfo = {
          triangles: renderer.info.render.triangles,
          calls: renderer.info.render.calls,
          lines: renderer.info.render.lines,
          points: renderer.info.render.points
        };

        return {
          foliageInstances,
          sprigTrisPerInstance,
          foliageTotalTris: foliageInstances * sprigTrisPerInstance,
          horizonTreeCount,
          horizonTreeTris,
          renderInfo,
          totalTriangles
        };
      })()
    `);

    console.log('Baseline scene data:', JSON.stringify(baselineData, null, 2));

    await client.close();
  } catch (err) {
    console.error('Error:', err);
  } finally {
    try {
      chromeProcess.kill('SIGKILL');
    } catch {}
  }
}

main();
