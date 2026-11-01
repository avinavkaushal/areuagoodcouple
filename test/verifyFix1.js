import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9412;
const DEV_PORT = 5173;

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/407ea629-76a9-425b-9687-904495404a39';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
if (!fs.existsSync(SCREENSHOT_DIR)) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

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
      throw new Error(`Eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  async screenshot(filename) {
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const testPath = path.join(process.cwd(), 'test', filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    fs.writeFileSync(artPath, buffer);
    fs.writeFileSync(testPath, buffer);
    console.log(`[Screenshot Saved] -> ${filename} (${(buffer.length / 1024).toFixed(1)} KB)`);
  }
}

async function connectCDP(port) {
  const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
  const list = await listRes.json();
  const pageTarget = list.find((t) => t.type === 'page');
  if (!pageTarget) throw new Error('No page target found');
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  return new CDPClient(ws);
}

async function run() {
  console.log('--- VERIFY FIX 1: MATRIX FREEZE ALLOWLIST & ANIMATIONS ---');
  const userDataDir = `/tmp/chrome-verify1-${Date.now()}`;
  const chromeProc = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-background-timer-throttling',
      '--window-size=1280,720',
      '--headless=new'
    ],
    { stdio: 'ignore' }
  );

  try {
    let cdp;
    for (let i = 0; i < 30; i++) {
      try {
        await sleep(400);
        cdp = await connectCDP(DEBUG_PORT);
        break;
      } catch {}
    }

    if (!cdp) throw new Error('Failed to connect to Chrome CDP endpoint');

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const watchdogWarnings = [];
    cdp.ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.method === 'Runtime.consoleAPICalled') {
          const text = msg.params.args.map((a) => (a.value !== undefined ? String(a.value) : JSON.stringify(a))).join(' ');
          if (text.includes('[StaticFreeze Watchdog]')) {
            watchdogWarnings.push(text);
          }
        }
      } catch {}
    });

    const sceneUrl = `http://localhost:${DEV_PORT}/?3d=1&debug=1&perf=1&nointro=1`;
    console.log(`Navigating to ${sceneUrl}...`);
    await cdp.send('Page.navigate', { url: sceneUrl });

    // Wait for scene readiness
    let ready = false;
    for (let i = 0; i < 40; i++) {
      ready = await cdp.eval(`(() => {
        const ctx = window.__sceneCtx;
        return !!(ctx && ctx.shop && ctx.scene && ctx.camera && ctx.pacing);
      })()`);
      if (ready) break;
      await sleep(500);
    }
    if (!ready) throw new Error('Scene context not ready after 20s');

    console.log('Scene loaded. Waiting 3s to accumulate watchdog checks and animations...');
    await sleep(3000);

    // Check watchdog output
    console.log(`Watchdog warnings detected: ${watchdogWarnings.length}`);
    if (watchdogWarnings.length > 0) {
      console.warn('Watchdog warnings:', watchdogWarnings);
    } else {
      console.log('PASS: Zero watchdog warnings! All frozen objects remained static.');
    }

    // Inspect static vs dynamic count
    const freezeStats = await cdp.eval(`(() => {
      let staticCount = 0;
      let dynamicCount = 0;
      window.__sceneCtx.scene.traverse((o) => {
        if (o.matrixAutoUpdate === false) staticCount++;
        else dynamicCount++;
      });
      return { staticCount, dynamicCount };
    })()`);
    console.log(`MatrixAutoUpdate breakdown: ${freezeStats.staticCount} static, ${freezeStats.dynamicCount} dynamic`);

    // Verify park swings motion:
    // Position camera to look directly at park swings (X: 34.3, Z: 40.0)
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx.camera) {
        ctx.camera.position.set(34.3, 2.0, 45.0);
        ctx.camera.lookAt(34.3, 1.5, 40.0);
      }
    })()`);
    await sleep(500);

    await cdp.screenshot('park-swings-frame1.png');

    // Record swing rotation at t1
    const rot1 = await cdp.eval(`(() => {
      let swingMesh = null;
      window.__sceneCtx.scene.traverse((o) => {
        if (o.name === 'bbmpCommunityPark') {
          o.traverse((c) => {
            if (c.type === 'Group' && c.children && c.children.some(ch => ch.geometry?.type === 'BoxGeometry' && ch.position.y < -1.5)) {
              swingMesh = c;
            }
          });
        }
      });
      return swingMesh ? swingMesh.rotation.x : null;
    })()`);

    await sleep(1000); // 1s apart

    await cdp.screenshot('park-swings-frame2.png');

    const rot2 = await cdp.eval(`(() => {
      let swingMesh = null;
      window.__sceneCtx.scene.traverse((o) => {
        if (o.name === 'bbmpCommunityPark') {
          o.traverse((c) => {
            if (c.type === 'Group' && c.children && c.children.some(ch => ch.geometry?.type === 'BoxGeometry' && ch.position.y < -1.5)) {
              swingMesh = c;
            }
          });
        }
      });
      return swingMesh ? swingMesh.rotation.x : null;
    })()`);
    console.log(`Swing rotation delta over 1s: rot1=${rot1?.toFixed(4)}, rot2=${rot2?.toFixed(4)}, diff=${Math.abs((rot2||0) - (rot1||0)).toFixed(4)}`);

    // Verify traffic motion:
    // Move camera to street level looking down the road
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx.camera) {
        ctx.camera.position.set(-8.0, 3.5, 25.0);
        ctx.camera.lookAt(15.0, 1.0, 15.0);
      }
    })()`);
    await sleep(500);

    await cdp.screenshot('traffic-motion.png');

    const trafficMotion = await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      const tg = ctx.trafficGroup;
      if (!tg) return null;
      const positions = [];
      tg.traverse((c) => {
        if (c.isMesh && c.geometry?.type === 'BoxGeometry') {
          positions.push({ x: c.position.x, z: c.position.z });
        }
      });
      return { count: positions.length, sample: positions.slice(0, 3) };
    })()`);
    console.log('Traffic check:', trafficMotion);

    cdp.ws.close();
  } finally {
    chromeProc.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
