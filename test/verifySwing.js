import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9352;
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
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12.0);
    })()`);

    // 1. Swing View at Noon (Target at new swing position 34.3, 40.0)
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12.0);
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(32.3, 1.5, 41.4);
        ctx.controls.target.set(34.3, 1.8, 40.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('swing-noon.png');

    // 2. Swing View at Dusk
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(17.8);
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(32.3, 1.5, 41.4);
        ctx.controls.target.set(34.3, 1.8, 40.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('swing-dusk.png');

    // 3. Slide View at Noon (Slide at 37.2, 40.0, looking at slide chute and rockers)
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12.0);
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(39.0, 1.5, 36.2);
        ctx.controls.target.set(37.2, 1.5, 39.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('slide-noon.png');

    // 4. Slide View at Dusk
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(17.8);
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(39.0, 1.5, 36.2);
        ctx.controls.target.set(37.2, 1.5, 39.0);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('slide-dusk.png');

    // 5. Gazebo View at Noon (Gazebo at 23.9, 39.8, open bays facing fountain)
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12.0);
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(27.0, 1.5, 39.2);
        ctx.controls.target.set(23.9, 1.5, 39.8);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('gazebo-noon.png');

    // 6. Gazebo View at Dusk
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(17.8);
      if (ctx && ctx.camera && ctx.controls) {
        ctx.camera.position.set(27.0, 1.5, 39.2);
        ctx.controls.target.set(23.9, 1.5, 39.8);
        ctx.controls.update();
        if (ctx.renderer && ctx.scene) {
          ctx.renderer.render(ctx.scene, ctx.camera);
        }
      }
    })()`);
    await sleep(1200);
    await client.screenshot('gazebo-dusk.png');

  } finally {
    chromeProcess.kill('SIGKILL');
  }
}

main().catch(console.error);
