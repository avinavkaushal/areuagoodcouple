import { spawn } from 'node:child_process';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9395;
const DEV_PORT = 5173;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  const userDataDir = `/tmp/chrome-park-meas-${Date.now()}`;
  const chrome = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--headless=new'
  ], { stdio: 'ignore' });

  await sleep(2500);

  let list;
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      list = await res.json();
      break;
    } catch {
      await sleep(500);
    }
  }

  const page = list?.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });

  let id = 1;
  const send = (method, params = {}) => new Promise((resolve) => {
    const curId = id++;
    const handler = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id === curId) {
        ws.removeEventListener('message', handler);
        resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id: curId, method, params }));
  });

  await send('Page.navigate', { url: `http://localhost:${DEV_PORT}/?3d=1&perf=1&debug=1&nointro=1` });
  await sleep(6000);

  // Set Park camera pose
  await send('Runtime.evaluate', {
    expression: `(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.scene) return;
      ctx.camera.position.set(18.0, 2.0, 22.0);
      ctx.camera.lookAt(25.0, 0.8, 32.0);
      if (ctx.controls) {
        ctx.controls.target.set(25.0, 0.8, 32.0);
        ctx.controls.update();
      }
    })()`
  });

  await sleep(2500); // let frame render and stats accumulate

  const res = await send('Runtime.evaluate', {
    expression: `(() => {
      const ctx = window.__sceneCtx;
      const info = ctx.renderer.info;

      const groupCounts = {};
      ctx.scene.traverse((obj) => {
        if (!obj.isMesh && !obj.isInstancedMesh) return;
        let root = 'other';
        let curr = obj;
        while (curr) {
          if (curr.name === 'bbmpCommunityPark' || curr.name === 'parkGroup') { root = 'park'; break; }
          if (curr.name === 'cityGroup') { root = 'city'; break; }
          if (curr.name === 'shopGroup') { root = 'shop'; break; }
          if (curr.name === 'traffic') { root = 'traffic'; break; }
          if (curr.name === 'pedestrians') { root = 'pedestrians'; break; }
          if (curr.name === 'dressingGroup') { root = 'dressing'; break; }
          curr = curr.parent;
        }
        groupCounts[root] = (groupCounts[root] || 0) + 1;
      });

      return {
        calls: info.render.calls,
        triangles: info.render.triangles,
        lastShadowCalls: ctx.lastShadowCalls || 0,
        sceneCalls: info.render.calls - (ctx.lastShadowCalls || 0),
        shadowRefreshesPerSec: ctx.shadowRefreshesPerSec,
        groupCounts
      };
    })()`,
    returnByValue: true
  });

  console.log('Park View Metrics:', JSON.stringify(res.result.value, null, 2));

  chrome.kill();
  process.exit(0);
}

run().catch(console.error);
