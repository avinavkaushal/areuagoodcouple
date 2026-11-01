import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9390;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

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
    } catch {
      // retry
    }
    await sleep(250);
  }

  if (!wsUrl) throw new Error('Could not find Chrome page');
  const ws = new WebSocket(wsUrl);

  let idCounter = 1;
  const pending = new Map();

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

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
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  async function screenshot(filename) {
    const filePath = path.resolve(process.cwd(), 'test', filename);
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    fs.writeFileSync(artPath, buf);
    console.log(`  [Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false
  });

  return { send, evalJs, screenshot, close: () => ws.close() };
}

const PRESETS = [
  { slug: 'kiosk', index: 0, label: 'Dusk Kiosk & Broad Road' },
  { slug: 'couple', index: 1, label: 'Couple, Specs & Cookies' },
  { slug: 'counter', index: 2, label: 'Right Counter "ILU" & Biscuits' },
  { slug: 'street', index: 3, label: 'City Street & Avenue' },
  { slug: 'gate', index: 4, label: 'L-Counter Gate & Espresso' },
  { slug: 'cafe', index: 5, label: 'Inside Café & Menu Screens' },
  { slug: 'walk', isWalk: true, label: 'Walk Mode Spawn' }
];

const TIMES = ['dawn', 'noon', 'dusk', 'night'];

async function main() {
  console.log('================================================================');
  console.log('=== PHASE 5A STEP 0: CAPTURING 28 BASELINE SCREENSHOTS ===');
  console.log('================================================================\n');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-phase5a-baseline-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  const baselineReport = {
    captures: [],
    metrics: {}
  };

  try {
    const client = await connectCDP();

    let count = 0;
    for (const time of TIMES) {
      for (const preset of PRESETS) {
        count++;
        const filename = `baseline-${preset.slug}-${time}.png`;
        console.log(`[${count}/28] Loading fresh page: ${preset.label} @ ${time.toUpperCase()}...`);

        // 1. Fresh page load with targeted time of day
        await client.send('Page.navigate', {
          url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=${time}`
        });

        // 2. Wait for scene ready
        for (let i = 0; i < 50; i++) {
          const ready = await client.evalJs(
            'Boolean(window.__sceneCtx && window.__sceneCtx.btnOrbit && (window.__sceneCtx.player || window.__sceneCtx.freecam))'
          ).catch(() => false);
          if (ready) break;
          await sleep(200);
        }

        // Ensure time of day matches and settled
        await client.evalJs(`
          (() => {
            const btns = Array.from(document.querySelectorAll('.hud-tod-btn'));
            const targetBtn = btns.find(b => b.textContent.toLowerCase().includes('${time}'));
            if (targetBtn && !targetBtn.classList.contains('active')) targetBtn.click();
          })()
        `);
        await sleep(300);

        // 3. Navigate to preset / walk mode
        if (preset.isWalk) {
          await client.evalJs(`
            (() => {
              const ctx = window.__sceneCtx;
              if (ctx.requestMode) ctx.requestMode('walk');
              else if (ctx.player?.startWalkMode) ctx.player.startWalkMode();
            })()
          `);
          await sleep(1000); // Allow walk spawn and camera tween to settle
        } else if (preset.index > 0) {
          await client.evalJs(`
            (() => {
              const ctx = window.__sceneCtx;
              if (ctx.goToPreset && ctx.camPresets && ctx.camPresets[${preset.index}]) {
                ctx.goToPreset(ctx.camPresets[${preset.index}]);
              }
            })()
          `);
          await sleep(1200); // Allow camera tween (0.85s) to arrive and settle
        } else {
          // Preset 0 is default starting orbit position
          await sleep(500);
        }

        // 4. Capture screenshot
        await client.screenshot(filename);

        // 5. If noon at kiosk or walk, record metrics
        if (time === 'noon' && (preset.slug === 'kiosk' || preset.slug === 'walk')) {
          const info = await client.evalJs(`
            (() => {
              const ctx = window.__sceneCtx;
              const tris = ctx.sceneInfo?.triangles || ctx.renderer?.info?.render?.triangles || 0;
              const calls = ctx.sceneInfo?.calls || ctx.renderer?.info?.render?.calls || 0;
              const cpuMs = ctx.pacing?.getFrameCpuMs ? ctx.pacing.getFrameCpuMs() : 0;
              const fps = ctx.pacing?.getFps ? ctx.pacing.getFps() : 60;
              return { tris, calls, cpuMs, fps };
            })()
          `);
          baselineReport.metrics[`${preset.slug}_noon`] = info;
          console.log(`    Metrics (${preset.slug} @ noon): Tris = ${info.tris.toLocaleString()}, Calls = ${info.calls}, CPU = ${info.cpuMs.toFixed(2)} ms, FPS = ${info.fps}`);
        }

        baselineReport.captures.push({ filename, preset: preset.slug, time });
      }
    }

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5a_baseline_metrics.json'),
      JSON.stringify(baselineReport, null, 2)
    );
    console.log('\n================================================================');
    console.log(`=== BASELINE CAPTURES COMPLETE: 28/28 CAPTURED SUCCESSFULLY ===`);
    console.log('================================================================');

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error capturing baselines:', err);
  process.exit(1);
});
