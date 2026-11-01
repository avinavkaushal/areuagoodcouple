import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9414;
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
  console.log('--- VERIFY FIX 2: SHADOWS, DAYLIGHT & QUALITY GOVERNOR ---');
  const userDataDir = `/tmp/chrome-verify2-${Date.now()}`;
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

    const sceneUrl = `http://localhost:${DEV_PORT}/?3d=1&debug=1&perf=1&nointro=1`;
    console.log(`Navigating to ${sceneUrl}...`);
    await cdp.send('Page.navigate', { url: sceneUrl });

    // Wait for scene readiness
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.eval(`(() => {
        const ctx = window.__sceneCtx;
        return !!(ctx && ctx.shop && ctx.scene && ctx.camera && ctx.pacing && ctx.sunLight);
      })()`);
      if (ready) break;
      await sleep(500);
    }

    console.log('Scene context ready. Verifying quality state and default...');
    const qState = await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      return {
        level: ctx.qualityLevel,
        isAuto: ctx.isAutoQuality,
        governorState: ctx.thermalGovernorState,
        pixelRatio: ctx.renderer.getPixelRatio(),
        shadowEnabled: ctx.renderer.shadowMap.enabled,
        shadowType: ctx.renderer.shadowMap.type,
        shadowNeedsUpdate: ctx.renderer.shadowMap.needsUpdate,
        sunCastShadow: ctx.sunLight.castShadow,
        sunMapSize: [ctx.sunLight.shadow.mapSize.x, ctx.sunLight.shadow.mapSize.y]
      };
    })()`);
    console.log('Quality & Shadow State:', qState);

    // Verify Time of Day Presets & Log Metrics
    const timePresets = [
      { name: 'Dawn', hour: 6.2 },
      { name: 'Noon', hour: 12.0 },
      { name: 'Dusk', hour: 18.2 },
      { name: 'Night', hour: 21.5 }
    ];

    const todLogs = {};
    for (const p of timePresets) {
      await cdp.eval(`window.__sceneCtx.setTimeOfDay(${p.hour})`);
      await sleep(500);

      const metrics = await cdp.eval(`(() => {
        const ctx = window.__sceneCtx;
        const passes = ctx.composer?.passes ? ctx.composer.passes.map(p => p.constructor.name) : [];
        return {
          hour: ${p.hour},
          sunIntensity: +ctx.sunLight.intensity.toFixed(2),
          hemiIntensity: +ctx.hemiLight.intensity.toFixed(2),
          exposure: +ctx.renderer.toneMappingExposure.toFixed(2),
          shadowMapEnabled: ctx.renderer.shadowMap.enabled,
          shadowAutoUpdate: ctx.renderer.shadowMap.autoUpdate,
          shadowMapType: ctx.renderer.shadowMap.type,
          sunCastShadow: ctx.sunLight.castShadow,
          composerPasses: passes,
          bloomBaseStrength: ctx.bloom?.baseStrength ?? 0,
          colorGradePassEnabled: Boolean(ctx.colorGradePass?.enabled),
          pixelRatio: +ctx.renderer.getPixelRatio().toFixed(2)
        };
      })()`);
      todLogs[p.name] = metrics;
    }
    console.log('--- Time of Day Lighting & Shadow Diagnostics ---');
    console.table(todLogs);

    // Set to Noon and position camera looking down the street across the road at building shadows
    await cdp.eval(`(() => {
      const ctx = window.__sceneCtx;
      ctx.setTimeOfDay(12.0);
      if (ctx.camera) {
        ctx.camera.position.set(-6.0, 3.8, 12.0);
        ctx.camera.lookAt(10.0, 1.2, 5.0);
      }
      ctx.pacing?.markActive();
    })()`);
    await sleep(1000);

    await cdp.screenshot('noon-street-shadows.png');

    cdp.ws.close();
  } finally {
    chromeProc.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
