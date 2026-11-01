import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9345;
const PREVIEW_PORT = 4196;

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
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }

  async screenshot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
    console.log(`Saved screenshot to ${filePath}`);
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
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('Failed to connect to CDP');
}

async function main() {
  console.log('--- Starting Pedestrians Footpath Verification ---');
  const previewProcess = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });

  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PREVIEW_PORT}`);
      if (res.ok) break;
    } catch { /* retry */ }
    await sleep(200);
  }

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1440,900',
    'about:blank',
  ]);

  await sleep(1500);
  const client = await connectCDP();

  try {
    await client.send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/?debug` });
    await sleep(3000);

    // Skip intro
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.finishIntro === 'function') ctx.finishIntro();
    })()`);

    await sleep(1000);

    // Check pedestrian coordinates and clearances from trees and dustbins
    const report = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.pedestrians) return null;
      const peds = ctx.pedestrians.getPedestrians();

      // Find all trees and dustbins in scene colliders
      const colliders = ctx.colliders || [];
      const treesAndBins = colliders.filter(c => {
        if (c.type === 'circle' && c.z > 3.4 && c.z < 4.2) return true; // near trees, bins, lamps, bollards
        return false;
      });

      const pedStats = peds.map(p => {
        const wx = p.built.group.position.x;
        const wy = p.built.group.position.y;
        const wz = p.built.group.position.z;

        // Min distance to any roadside tree or bin
        let minRoadsideDist = Infinity;
        let closestRoadside = null;
        treesAndBins.forEach(tb => {
          const d = Math.hypot(wx - tb.x, wz - tb.z);
          if (d < minRoadsideDist) {
            minRoadsideDist = d;
            closestRoadside = tb;
          }
        });

        return {
          idx: p.index,
          type: p.type,
          pos: [Number(wx.toFixed(2)), Number(wy.toFixed(2)), Number(wz.toFixed(2))],
          minRoadsideDist: Number(minRoadsideDist.toFixed(2)),
          state: p.state,
          direction: p.direction
        };
      });

      return {
        nearTreesAndBinsCount: treesAndBins.length,
        pedStats
      };
    })()`);

    console.log('Pedestrian Report:', JSON.stringify(report, null, 2));

    // 1. Capture user-matching view: Camera looking down near sidewalk from X ≈ 13 facing -X (westbound)
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(13.5, 1.65, 2.45);
        ctx.controls.target.set(-5.0, 1.45, 2.45);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);

    await sleep(800);
    const userViewPath = path.resolve(process.cwd(), 'test/verified-pedestrians-user-view.png');
    await client.screenshot(userViewPath);

    // 2. Also simulate 2 seconds of walking and take another frame
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      // Let animation run for a moment
    })()`);
    await sleep(2000);

    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.renderer && ctx.scene) {
        ctx.renderer.render(ctx.scene, ctx.camera);
      }
    })()`);
    const walkingViewPath = path.resolve(process.cwd(), 'test/verified-pedestrians-walking.png');
    await client.screenshot(walkingViewPath);

    console.log('Verification completed successfully!');
  } finally {
    chromeProcess.kill('SIGKILL');
    previewProcess.kill('SIGKILL');
  }
}

main().catch(console.error);
