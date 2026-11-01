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
    '--window-size=1280,800',
    'about:blank',
  ]);

  try {
    await sleep(1500);
    const client = await connectCDP();

    await client.send('Page.navigate', { url: 'http://localhost:5173/?debug' });
    await sleep(3000);

    // Skip intro
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.finishIntro === 'function') ctx.finishIntro();
    })()`);

    // Check fountain instance count and stats
    const fountainStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      let dropletMesh = null;
      ctx.scene.traverse((o) => {
        if (o.isInstancedMesh && o.material && o.material.color && o.material.color.getHexString() === 'e0f2fe' && o.count === 560) {
          dropletMesh = o;
        }
      });
      return {
        foundDropletMesh: !!dropletMesh,
        count: dropletMesh?.count,
        emissiveHex: dropletMesh?.material?.emissive?.getHexString(),
        emissiveIntensity: dropletMesh?.material?.emissiveIntensity,
        opacity: dropletMesh?.material?.opacity,
        transparent: dropletMesh?.material?.transparent,
      };
    })()`);
    console.log('Fountain Stats:', fountainStats);

    // Helper in eval to set time of day
    const setTimeEval = (h) => `(() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      if (ctx.timeOfDay && typeof ctx.timeOfDay.setHour === 'function') {
        ctx.timeOfDay.setHour(${h});
      } else if (typeof ctx.setTimeOfDay === 'function') {
        ctx.setTimeOfDay(${h});
      }
    })()`;

    // 1. Dusk close-up view (~1m from upper bowl: target 28.9, 1.15, 38.8, cam 28.2, 1.45, 38.1)
    await client.eval(setTimeEval(17.8));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(28.2, 1.45, 38.1);
        ctx.controls.target.set(28.9, 1.15, 38.8);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1500);
    await client.screenshot('fountain-closeup-dusk.png');

    // 2. Noon close-up view (~1m from upper bowl)
    await client.eval(setTimeEval(12.0));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(28.2, 1.45, 38.1);
        ctx.controls.target.set(28.9, 1.15, 38.8);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1500);
    await client.screenshot('fountain-closeup-noon.png');

    // 3. User Original Perspective shifted to new fountain
    await client.eval(setTimeEval(17.8));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(27.15, 1.4, 34.70);
        ctx.controls.target.set(28.35, -0.1, 37.10);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('fountain-user-view1.png');

    // 4. Entry Planter Close-Up at Noon (after 2.5s wait to verify no culling bug)
    await client.eval(setTimeEval(12.0));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(20.5, 1.45, 31.8);
        ctx.controls.target.set(20.5, 1.1, 34.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    console.log('Waiting 2.5s to test culling at entry planter noon...');
    await sleep(2500);
    await client.screenshot('planter-closeup-noon.png');

    // 5. Entry Planter Close-Up at Dusk (after 2.5s wait)
    await client.eval(setTimeEval(17.8));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(20.5, 1.45, 31.8);
        ctx.controls.target.set(20.5, 1.1, 34.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    console.log('Waiting 2.5s to test culling at entry planter dusk...');
    await sleep(2500);
    await client.screenshot('planter-closeup-dusk.png');

    // 6. Hedge Close-Up on the Back Wall (at 26.6, 44.85) at Noon
    await client.eval(setTimeEval(12.0));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(26.6, 1.4, 43.0);
        ctx.controls.target.set(26.6, 0.6, 44.85);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('back-hedge-noon.png');

    // 7. Hedge Close-Up on the Back Wall at Dusk
    await client.eval(setTimeEval(17.8));
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(26.6, 1.4, 43.0);
        ctx.controls.target.set(26.6, 0.6, 44.85);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('back-hedge-dusk.png');

  } finally {
    try { client?.ws?.close(); } catch (e) { void e; }
    chromeProcess.kill('SIGKILL');
    process.exit(0);
  }
}

main().catch(console.error);
