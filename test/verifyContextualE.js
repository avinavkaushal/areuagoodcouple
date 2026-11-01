import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9388;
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
  const consoleLogs = [];

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
      consoleLogs.push({ type: msg.params.type, text });
    }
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
    console.log(`[Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
  }

  async function dispatchKey(code, key, durationMs = 150) {
    await send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      code,
      key,
      windowsVirtualKeyCode: 0
    });
    if (durationMs > 0) {
      await sleep(durationMs);
    }
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      code,
      key,
      windowsVirtualKeyCode: 0
    });
    await sleep(100);
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false
  });

  return { send, evalJs, screenshot, dispatchKey, consoleLogs, close: () => ws.close() };
}

async function main() {
  console.log('================================================================');
  console.log('=== VERIFYING CONTEXTUAL ACTION [E] BUG FIX IN LIVE BROWSER ===');
  console.log('================================================================\n');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-contextual-e-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  try {
    const client = await connectCDP();

    // 1. Navigate to 3D world
    console.log('[1/6] Loading 3D world...');
    await client.send('Page.navigate', { url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=noon` });

    for (let i = 0; i < 50; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.btnFly && window.__sceneCtx.freecam)'
      ).catch(() => false);
      if (ready) break;
      await sleep(200);
    }

    // 2. Instrument audio and contextual state tracking
    await client.evalJs(`
      (() => {
        window.__audioLog = [];
        const ctx = window.__sceneCtx;
        if (ctx && ctx.audio) {
          const origPurr = ctx.audio.playPurr;
          ctx.audio.playPurr = function(...args) {
            window.__audioLog.push({ type: 'purr', time: performance.now() });
            if (origPurr) return origPurr.apply(this, args);
          };
          const origBark = ctx.audio.playBark;
          ctx.audio.playBark = function(...args) {
            window.__audioLog.push({ type: 'bark', time: performance.now() });
            if (origBark) return origBark.apply(this, args);
          };
          const origDoor = ctx.audio.playDoor;
          ctx.audio.playDoor = function(...args) {
            window.__audioLog.push({ type: 'door', time: performance.now() });
            if (origDoor) return origDoor.apply(this, args);
          };
        }
      })()
    `);

    // 3. Enter fly mode and position camera near Cat A at the counter
    console.log('\n[2/6] Entering fly mode and approaching Cat A...');
    await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        if (ctx.btnFly) ctx.btnFly.click();
        else if (ctx.freecam) ctx.freecam.enter();
        // Position camera right in front of Cat A on counter: Cat A is at (0.72, 1.115, -1.23)
        ctx.camera.position.set(0.72, 1.25, -1.0);
      })()
    `);
    await sleep(300);

    const nearState = await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        const btn = document.querySelector('.hud-btn.animal-action');
        return {
          mode: ctx.mode,
          camPos: [ctx.camera.position.x, ctx.camera.position.y, ctx.camera.position.z],
          btnVisible: btn ? btn.classList.contains('visible') : false,
          btnText: btn ? btn.textContent.trim() : null
        };
      })()
    `);
    console.log('  Fly Mode near Cat A:', nearState);
    if (!nearState.btnVisible) throw new Error('Animal button should be visible near Cat A');

    await client.screenshot('contextual-e-near-cat.png');

    // 4. Press E key while near Cat A -> triggers Purr
    console.log('\n[3/6] Pressing [E] key near Cat A...');
    await client.dispatchKey('KeyE', 'e', 100);
    await sleep(200);

    const purrCount1 = await client.evalJs('window.__audioLog.filter(x => x.type === "purr").length');
    console.log(`  Purr audio triggers: ${purrCount1} (Expected: 1)`);
    if (purrCount1 !== 1) throw new Error(`Expected 1 purr trigger, got ${purrCount1}`);

    // 5. Fly far away horizontally and vertically
    console.log('\n[4/6] Flying far away from Cat A: (20, 15, 30)...');
    await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(20.0, 15.0, 30.0);
      })()
    `);
    await sleep(300);

    const farState = await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        const btn = document.querySelector('.hud-btn.animal-action');
        return {
          mode: ctx.mode,
          camPos: [ctx.camera.position.x, ctx.camera.position.y, ctx.camera.position.z],
          btnVisible: btn ? btn.classList.contains('visible') : false
        };
      })()
    `);
    console.log('  Fly Mode far from Cat A:', farState);
    if (farState.btnVisible) throw new Error('Animal button must NOT be visible when far away');

    await client.screenshot('contextual-e-far-cat.png');

    // 6. Press E repeatedly while far away -> MUST DO NOTHING
    console.log('\n[5/6] Pressing [E] key 3 times while far away (Verifying symptom fix)...');
    await client.dispatchKey('KeyE', 'e', 100);
    await sleep(150);
    await client.dispatchKey('KeyE', 'e', 100);
    await sleep(150);
    await client.dispatchKey('KeyE', 'e', 100);
    await sleep(200);

    const purrCount2 = await client.evalJs('window.__audioLog.filter(x => x.type === "purr").length');
    console.log(`  Purr audio triggers after 3x E key when far away: ${purrCount2} (Expected: 1)`);
    if (purrCount2 !== 1) throw new Error(`Bug reproduced! Expected purrCount to remain 1, got ${purrCount2}`);

    // Test elevation: 30m directly above Cat A
    console.log('\n[5b/6] Testing elevation: 30m directly above Cat A: (0.72, 30.0, -1.23)...');
    await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(0.72, 30.0, -1.23);
      })()
    `);
    await sleep(300);

    const highState = await client.evalJs(`
      (() => {
        const btn = document.querySelector('.hud-btn.animal-action');
        return { btnVisible: btn ? btn.classList.contains('visible') : false };
      })()
    `);
    console.log('  Fly Mode 30m above Cat A:', highState);
    if (highState.btnVisible) throw new Error('Animal button must NOT be visible at 30m elevation');

    await client.dispatchKey('KeyE', 'e', 100);
    await sleep(200);
    const purrCountHigh = await client.evalJs('window.__audioLog.filter(x => x.type === "purr").length');
    console.log(`  Purr audio triggers after E key at 30m: ${purrCountHigh} (Expected: 1)`);
    if (purrCountHigh !== 1) throw new Error(`Expected purrCount to remain 1 at 30m, got ${purrCountHigh}`);

    // 7. Fly back near Cat A -> button returns and E works again!
    console.log('\n[6/6] Flying back near Cat A: (0.72, 1.25, -1.0)...');
    await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        ctx.camera.position.set(0.72, 1.25, -1.0);
      })()
    `);
    await sleep(300);

    const returnState = await client.evalJs(`
      (() => {
        const btn = document.querySelector('.hud-btn.animal-action');
        return { btnVisible: btn ? btn.classList.contains('visible') : false };
      })()
    `);
    console.log('  Fly Mode returned near Cat A:', returnState);
    if (!returnState.btnVisible) throw new Error('Animal button should be visible again when flying back');

    await client.dispatchKey('KeyE', 'e', 100);
    await sleep(200);

    const purrCountFinal = await client.evalJs('window.__audioLog.filter(x => x.type === "purr").length');
    console.log(`  Purr audio triggers after pressing E upon return: ${purrCountFinal} (Expected: 2)`);
    if (purrCountFinal !== 2) throw new Error(`Expected purrCount to be 2, got ${purrCountFinal}`);

    await client.screenshot('contextual-e-returned-cat.png');

    console.log('\n================================================================');
    console.log('=== VERIFICATION PASSED: CONTEXTUAL ACTION [E] FULLY VERIFIED ===');
    console.log('================================================================');

    const result = {
      success: true,
      purrNearInitial: purrCount1,
      purrFarAway: purrCount2,
      purrAt30m: purrCountHigh,
      purrReturned: purrCountFinal
    };
    fs.writeFileSync(path.join(ARTIFACT_DIR, 'contextual_e_verification_report.json'), JSON.stringify(result, null, 2));

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
