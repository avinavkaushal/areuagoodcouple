import { spawn } from 'node:child_process';
import fs from 'node:fs';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5192;
const DEBUG_PORT = 9342;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectCDP(portStr) {
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      const list = await res.json();
      const page = list.find((p) => p.type === 'page' && (p.url.includes(portStr) || p.url === 'about:blank'));
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // retry
    }
    await sleep(250);
  }

  if (!wsUrl) throw new Error(`Could not find Chrome page on port ${portStr}`);
  const ws = new WebSocket(wsUrl);

  let idCounter = 1;
  const pending = new Map();
  const consoleErrors = [];

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  await new Promise((resolve) => {
    ws.send(JSON.stringify({ id: idCounter++, method: 'Page.enable', params: {} }));
    ws.send(JSON.stringify({ id: idCounter++, method: 'Runtime.enable', params: {} }));
    setTimeout(resolve, 300);
  });

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.consoleAPICalled') {
      if (msg.params.type === 'error') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        consoleErrors.push(text);
      }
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
    return res.result?.value;
  }

  async function screenshot(filename) {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filename, Buffer.from(res.data, 'base64'));
  }

  return { send, eval: evalJs, screenshot, consoleErrors, close: () => ws.close() };
}

async function startServer(cmd, args, port) {
  const proc = spawn(cmd, args, { stdio: 'pipe' });
  let errOutput = '';
  proc.stderr.on('data', (d) => { errOutput += d.toString(); });

  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}`);
      if (r.ok || r.status === 200 || r.status === 304) return proc;
    } catch {
      // retry
    }
    await sleep(200);
  }
  proc.kill();
  throw new Error(`Server failed to start on port ${port}: ${errOutput}`);
}

async function run() {
  console.log('--- STARTING VERIFICATION: E KEY, NO TITLE BOX, SOFT HEART GLOW ---');
  const devServer = await startServer('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], DEV_PORT);
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-dev-shm-usage',
    '--window-size=1280,720',
    `http://127.0.0.1:${DEV_PORT}/?3d`
  ], { stdio: 'pipe' });

  await sleep(1500);
  const cdp = await connectCDP(String(DEV_PORT));
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${DEV_PORT}/?3d` });

  // Wait for canvas
  console.log('Waiting for 3D scene canvas...');
  for (let i = 0; i < 30; i++) {
    const hasCanvas = await cdp.eval(`!!document.querySelector('.env3d-root canvas')`);
    if (hasCanvas) break;
    await sleep(300);
  }
  await sleep(2000);

  // 1. Check hud-top is completely removed
  const hudTopExists = await cdp.eval(`!!document.querySelector('.hud-top')`);
  console.log(`[Check 1] Floating title box (.hud-top) exists: ${hudTopExists} (Expected: false)`);
  if (hudTopExists) throw new Error('.hud-top still exists in DOM!');

  // 2. Position near Counter Gate and test E key
  console.log('\nTesting Gate contextual button with E key...');
  await cdp.eval(`
    (() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      ctx.camera.position.set(0.72, 1.45, 0.2);
      ctx.controls.target.set(0.72, 0.9, -0.125);
      ctx.controls.update();
    })()
  `);
  await sleep(600);

  const gateBtnVisible = await cdp.eval(`
    (() => {
      const btn = document.querySelector('.hud-btn.gate-action');
      return btn && btn.classList.contains('visible');
    })()
  `);
  console.log(`[Check 2] Gate button visible: ${gateBtnVisible} (Expected: true)`);
  const gateBtnText = await cdp.eval(`document.querySelector('.hud-btn.gate-action')?.innerText`);
  console.log(`[Check 2] Gate button text: "${gateBtnText}"`);

  // Press E to toggle gate
  const initialGateOpen = await cdp.eval(`window.__sceneCtx.isGateOpen`);
  console.log(`Initial gate open state: ${initialGateOpen}`);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'KeyE', code: 'KeyE', windowsVirtualKeyCode: 69 });
  await sleep(300);
  const afterEGateOpen = await cdp.eval(`window.__sceneCtx.isGateOpen`);
  console.log(`After pressing 'E', gate open state: ${afterEGateOpen} (Expected: ${!initialGateOpen})`);

  // Capture screenshot of open gate button
  await cdp.screenshot('test/gate-e-key.png');

  // 3. Position near Couple Table and test Spark Love with E key
  console.log('\nTesting Spark Love button with E key and soft heart glow...');
  await cdp.eval(`
    (() => {
      const ctx = window.__sceneCtx;
      if (!ctx) return;
      ctx.camera.position.set(2.4, 1.45, 0.54);
      ctx.controls.target.set(3.08, 1.25, 0.54);
      ctx.controls.update();
    })()
  `);
  await sleep(600);

  const loveBtnVisible = await cdp.eval(`
    (() => {
      const btn = document.querySelector('.hud-btn.love');
      return btn && btn.classList.contains('visible');
    })()
  `);
  console.log(`[Check 3] Spark Love button visible: ${loveBtnVisible} (Expected: true)`);
  const loveBtnText = await cdp.eval(`document.querySelector('.hud-btn.love')?.innerText`);
  console.log(`[Check 3] Spark Love button text: "${loveBtnText}"`);

  // Press E to trigger Spark Love
  console.log("Pressing 'E' to trigger Spark Love...");
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'KeyE', code: 'KeyE', windowsVirtualKeyCode: 69 });
  await sleep(500);

  // Check hearts count
  const heartsCount = await cdp.eval(`
    (() => {
      let count = 0;
      window.__sceneCtx.scene.traverse((obj) => {
        if (obj.geometry && obj.geometry.type === 'ExtrudeGeometry' && obj.parent === window.__sceneCtx.scene) {
          count++;
        }
      });
      return count;
    })()
  `);
  console.log(`[Check 3] Active spawned hearts: ${heartsCount} (Expected: 12)`);

  // Capture screenshot of Spark Love hearts near table and wall
  await cdp.screenshot('test/spark-love-soft-glow.png');
  console.log('Saved test/spark-love-soft-glow.png');

  chromeProc.kill();
  devServer.kill();
  console.log('\n--- Verification Script Completed Successfully ---');
}

run().catch((err) => {
  console.error('Error during verification:', err);
  process.exit(1);
});
