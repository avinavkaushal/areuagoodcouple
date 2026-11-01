import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9341;
const PREVIEW_PORT = 4195;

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
    } catch (e) { void e; }
    await sleep(300);
  }
  throw new Error('Failed to connect to CDP');
}

async function main() {
  const previewProcess = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });

  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PREVIEW_PORT}`);
      if (res.ok) break;
    } catch (e) { void e; }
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

    const info = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.scene) return null;
      
      const objects = [];
      ctx.scene.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          obj.geometry.computeBoundingBox?.();
          const bb = obj.geometry.boundingBox;
          if (bb) {
            const worldPos = new THREE.Vector3();
            obj.getWorldPosition(worldPos);
            objects.push({
              name: obj.name || obj.type,
              pos: [worldPos.x, worldPos.y, worldPos.z],
              geo: obj.geometry.type,
              matColor: obj.material?.color ? obj.material.color.getHexString() : undefined
            });
          }
        }
      });
      return objects.filter(o => Math.abs(o.pos[0]) < 20);
    })()`);

    console.log('Found scene objects count:', info?.length);

    // Take top-down view centered on the near sidewalk and road (X = 0, Y = 35, Z = 5)
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(0.0, 25.0, 5.0);
        ctx.controls.target.set(0.0, 0.0, 5.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);

    await sleep(800);
    await client.screenshot(path.resolve(process.cwd(), 'test/debug-topdown-near-sidewalk.png'));
    console.log('Saved test/debug-topdown-near-sidewalk.png');

    // Also take a view looking directly across the near curb from the road looking towards the cafe
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(0.0, 2.0, 8.0);
        ctx.controls.target.set(0.0, 1.0, 1.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);

    await sleep(800);
    await client.screenshot(path.resolve(process.cwd(), 'test/debug-road-to-cafe.png'));
    console.log('Saved test/debug-road-to-cafe.png');

  } finally {
    chromeProcess.kill('SIGKILL');
    previewProcess.kill('SIGKILL');
  }
}

main().catch(console.error);
