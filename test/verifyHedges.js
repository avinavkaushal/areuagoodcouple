import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9348;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/a8dbc176-f826-472b-941f-7900c1a28221';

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
      throw new Error(`Eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const filePath = path.resolve(process.cwd(), 'test', filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    console.log(`Saved screenshot: ${filePath} (${(buf.length / 1024).toFixed(1)} KB)`);

    if (fs.existsSync(ARTIFACT_DIR)) {
      const artPath = path.join(ARTIFACT_DIR, filename);
      fs.writeFileSync(artPath, buf);
      console.log(`Saved artifact: ${artPath}`);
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
    } catch (e) { void e; }
    await sleep(300);
  }
  throw new Error('Failed to connect to CDP');
}

async function main() {
  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1280,720',
    'about:blank',
  ]);

  let client;
  try {
    await sleep(1500);
    client = await connectCDP();

    await client.send('Page.navigate', { url: 'http://localhost:5173/?debug' });
    await sleep(3500);

    // Skip intro
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.finishIntro === 'function') ctx.finishIntro();
    })()`);
    await sleep(500);

    // Check hedge stats and instance counts
    const hedgeStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      let hedgeClumpCount = 0;
      let hedgeBloomCount = 0;
      let sprigsCount = 0;
      let stemsCount = 0;

      ctx.scene.traverse((o) => {
        if (o.isInstancedMesh && o.geometry) {
          // Check for hedge clump (Icosahedron radius 0.18, ~1000 count)
          if (o.geometry.type === 'IcosahedronGeometry') {
            if (o.count > 600) hedgeClumpCount = o.count;
            else if (o.count > 200) hedgeBloomCount = o.count;
          }
          if (o.geometry.type === 'OctahedronGeometry') {
            sprigsCount = o.count;
          }
          if (o.geometry.type === 'CylinderGeometry' && o.count > 100 && o.count < 300) {
            stemsCount = o.count;
          }
        }
      });

      return {
        hedgeClumpCount,
        hedgeBloomCount,
        sprigsCount,
        stemsCount,
        totalNewInstances: hedgeClumpCount + hedgeBloomCount,
      };
    })()`);
    console.log('Hedge Stats:', hedgeStats);

    const setTimeEval = (h) => `(() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      if (ctx.timeOfDay && typeof ctx.timeOfDay.setHour === 'function') {
        ctx.timeOfDay.setHour(${h});
      } else if (typeof ctx.setTimeOfDay === 'function') {
        ctx.setTimeOfDay(${h});
      }
    })()`;

    const setCamEval = (cam, target) => `(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(${cam.x}, ${cam.y}, ${cam.z});
        ctx.controls.target.set(${target.x}, ${target.y}, ${target.z});
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`;

    // (a) Gate looking in (cam: 20.5, 1.5, 29.2, target: 20.5, 1.1, 34.0)
    console.log('Capturing View (a) Gate looking in...');
    await client.eval(setTimeEval(12.0));
    await client.eval(setCamEval({ x: 20.5, y: 1.5, z: 29.2 }, { x: 20.5, y: 1.1, z: 34.0 }));
    await sleep(1500);
    await client.screenshot('hedge-gate-noon.png');

    await client.eval(setTimeEval(17.8));
    await client.eval(setCamEval({ x: 20.5, y: 1.5, z: 29.2 }, { x: 20.5, y: 1.1, z: 34.0 }));
    await sleep(1500);
    await client.screenshot('hedge-gate-dusk.png');

    // (b) Playground looking at the east and back hedges (cam: 34.8, 1.5, 37.5, target: 39.5, 1.1, 43.0)
    console.log('Capturing View (b) Playground looking at east and back hedges...');
    await client.eval(setTimeEval(12.0));
    await client.eval(setCamEval({ x: 34.8, y: 1.5, z: 37.5 }, { x: 39.5, y: 1.1, z: 43.0 }));
    await sleep(1500);
    await client.screenshot('hedge-playground-noon.png');

    await client.eval(setTimeEval(17.8));
    await client.eval(setCamEval({ x: 34.8, y: 1.5, z: 37.5 }, { x: 39.5, y: 1.1, z: 43.0 }));
    await sleep(1500);
    await client.screenshot('hedge-playground-dusk.png');

    // (c) Close-up on the back wall near a tree gap (cam: 25.0, 1.4, 43.0, target: 23.2, 1.0, 44.85)
    console.log('Capturing View (c) Close-up on back wall near tree gap...');
    await client.eval(setTimeEval(12.0));
    await client.eval(setCamEval({ x: 25.0, y: 1.4, z: 43.0 }, { x: 23.2, y: 1.0, z: 44.85 }));
    await sleep(1500);
    await client.screenshot('hedge-treegap-noon.png');

    await client.eval(setTimeEval(17.8));
    await client.eval(setCamEval({ x: 25.0, y: 1.4, z: 43.0 }, { x: 23.2, y: 1.0, z: 44.85 }));
    await sleep(1500);
    await client.screenshot('hedge-treegap-dusk.png');

    // (d) Orbit camera outside front fence looking across into the park (cam: 32.0, 3.2, 27.0, target: 32.0, 1.0, 33.5)
    console.log('Capturing View (d) Orbit camera from outside the park...');
    await client.eval(setTimeEval(12.0));
    await client.eval(setCamEval({ x: 32.0, y: 3.2, z: 27.0 }, { x: 32.0, y: 1.0, z: 33.5 }));
    await sleep(1500);
    await client.screenshot('hedge-orbit-noon.png');

    await client.eval(setTimeEval(17.8));
    await client.eval(setCamEval({ x: 32.0, y: 3.2, z: 27.0 }, { x: 32.0, y: 1.0, z: 33.5 }));
    await sleep(1500);
    await client.screenshot('hedge-orbit-dusk.png');

    console.log('All hedge verification screenshots successfully captured!');
  } catch (err) {
    console.error('Fatal test error:', err);
  } finally {
    try { client?.ws?.close(); } catch (e) { void e; }
    chromeProcess.kill('SIGKILL');
    process.exit(0);
  }
}

main().catch(console.error);
