import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9396;
const DEV_PORT = 5173;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function auditShadows() {
  const userDataDir = `/tmp/chrome-shadow-audit-${Date.now()}`;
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

  const res = await send('Runtime.evaluate', {
    expression: `(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.scene) return { error: 'No scene' };

      const casters = [];
      const groupCounts = {};

      ctx.scene.traverse((obj) => {
        if (obj.isMesh && obj.castShadow) {
          let parentName = obj.parent?.name || 'anonymous_parent';
          let rootGroup = 'other';
          let curr = obj;
          while (curr) {
            if (curr.name === 'shopGroup' || curr === ctx.shopGroup) { rootGroup = 'shop'; break; }
            if (curr.name === 'cityGroup' || curr.name?.includes('city')) { rootGroup = 'city'; break; }
            if (curr.name === 'parkGroup' || curr.name?.includes('park')) { rootGroup = 'park'; break; }
            if (curr.name === 'traffic' || curr.name?.includes('vehicle')) { rootGroup = 'traffic'; break; }
            if (curr.name === 'pedestrians') { rootGroup = 'pedestrians'; break; }
            if (curr.name === 'characters' || curr.name?.includes('character')) { rootGroup = 'characters'; break; }
            curr = curr.parent;
          }

          groupCounts[rootGroup] = (groupCounts[rootGroup] || 0) + 1;

          casters.push({
            name: obj.name || 'unnamed',
            parentName: obj.parent?.name || 'none',
            rootGroup,
            material: Array.isArray(obj.material) ? obj.material.map(m => m.name || m.type) : (obj.material?.name || obj.material?.type),
            geoTris: obj.geometry?.index ? obj.geometry.index.count / 3 : (obj.geometry?.attributes?.position?.count / 3 || 0),
            visible: obj.visible
          });
        }
      });

      return {
        totalCasters: casters.length,
        groupCounts,
        casters: casters.slice(0, 100) // sample
      };
    })()`,
    returnByValue: true
  });

  console.log('Shadow Casters Audit:');
  console.log(JSON.stringify(res.result.value, null, 2));

  chrome.kill();
  process.exit(0);
}

auditShadows().catch(console.error);
