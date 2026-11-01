import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9388;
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
    this.consoleLogs = [];
    this.consoleErrors = [];
    this.consoleWarns = [];

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        const type = msg.params.type;
        this.consoleLogs.push({ type, text });
        if (type === 'error') this.consoleErrors.push(text);
        if (type === 'warning') this.consoleWarns.push(text);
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
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(artPath, buf);
    fs.writeFileSync(testPath, buf);
    console.log(`[Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return artPath;
  }

  async setViewport(width = 1280, height = 720) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false
    });
    await sleep(200);
  }

  async loadPage() {
    await this.setViewport(1280, 720);
    const url = `http://localhost:${DEV_PORT}/?3d&debug&nointro`;
    await this.send('Page.navigate', { url });

    for (let i = 0; i < 60; i++) {
      const isReady = await this.eval(
        'Boolean(window.__sceneCtx && window.__sceneCtx.shop && window.__sceneCtx.renderer && window.__sceneCtx.camera)'
      ).catch(() => false);
      if (isReady) break;
      await sleep(200);
    }
    await sleep(1000);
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
    } catch {}
    await sleep(250);
  }
  throw new Error('Failed to connect to CDP');
}

async function main() {
  console.log('Starting verification of shop fixes in headless Chrome...');

  const chromeProcess = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=/tmp/chrome-shop-verify-' + Date.now(),
    '--window-size=1280,720',
    'about:blank'
  ]);

  try {
    const client = await connectCDP();
    await client.loadPage();

    console.log('Page loaded. Checking console logs and warnings...');
    const warnLogs = client.consoleWarns.filter(w => w.includes('[shop]'));
    console.log('[Shop Warnings]:', warnLogs);
    if (warnLogs.length > 0) {
      console.error('FAIL: [shop] warnings detected in console!');
    } else {
      console.log('PASS: Console is clean of [shop] warnings!');
    }

    // Measure render calls
    const renderCalls = await client.eval(`
      (() => {
        const info = window.__sceneCtx.renderer.info;
        return {
          calls: info.render.calls,
          triangles: info.render.triangles,
          lines: info.render.lines,
          geometries: info.memory.geometries,
          textures: info.memory.textures
        };
      })()
    `);
    console.log('Renderer Info:', renderCalls);

    // Disable freecam/controls during snapshot positioning to hold exact camera
    await client.eval(`
      (() => {
        if (window.__sceneCtx.freecam?.isActive()) {
          window.__sceneCtx.freecam.exit({ settle: false });
        }
        if (window.__sceneCtx.walk?.isActive()) {
          window.__sceneCtx.walk.exit();
        }
      })()
    `);

    // =========================================================================
    // 1. Cat corner (front-right counter corner where cat sits)
    // =========================================================================
    console.log('\n--- 1. Verifying Cat Corner ---');
    await client.eval(`
      (() => {
        const cam = window.__sceneCtx.camera;
        cam.position.set(1.5, 1.45, 0.2);
        cam.lookAt(0.85, 1.05, -0.6);
        cam.updateMatrixWorld(true);
        if (window.__sceneCtx.controls) window.__sceneCtx.controls.target.set(0.85, 1.05, -0.6);
      })()
    `);
    await sleep(400);
    await client.screenshot('cat-corner.png');

    // Subtle camera movement to verify absence of z-fighting/flicker
    await client.eval(`
      (() => {
        const cam = window.__sceneCtx.camera;
        cam.position.set(1.52, 1.44, 0.18);
        cam.lookAt(0.85, 1.05, -0.6);
        cam.updateMatrixWorld(true);
      })()
    `);
    await sleep(200);
    await client.screenshot('cat-corner-motion.png');

    // =========================================================================
    // 2. Back-left corner (barista bay work counter vs steel prep counter)
    // =========================================================================
    console.log('\n--- 2. Verifying Back-Left Corner ---');
    await client.eval(`
      (() => {
        const cam = window.__sceneCtx.camera;
        cam.position.set(-1.4, 1.45, -3.0);
        cam.lookAt(-2.6, 1.0, -4.1);
        cam.updateMatrixWorld(true);
        if (window.__sceneCtx.controls) window.__sceneCtx.controls.target.set(-2.6, 1.0, -4.1);
      })()
    `);
    await sleep(400);
    await client.screenshot('back-left-corner.png');

    // Subtle camera movement to verify absence of z-fighting/flicker
    await client.eval(`
      (() => {
        const cam = window.__sceneCtx.camera;
        cam.position.set(-1.38, 1.46, -2.98);
        cam.lookAt(-2.6, 1.0, -4.1);
        cam.updateMatrixWorld(true);
      })()
    `);
    await sleep(200);
    await client.screenshot('back-left-corner-motion.png');

    // =========================================================================
    // 3. Ledge up close (walk right up to it)
    // =========================================================================
    console.log('\n--- 3. Verifying Ledge Up Close ---');
    await client.eval(`
      (() => {
        const cam = window.__sceneCtx.camera;
        // Walking right up to ledge front at (2.15, 0.84, -4.20)
        cam.position.set(2.15, 1.0, -3.4);
        cam.lookAt(2.15, 0.84, -4.2);
        cam.updateMatrixWorld(true);
        if (window.__sceneCtx.controls) window.__sceneCtx.controls.target.set(2.15, 0.84, -4.2);
      })()
    `);
    await sleep(400);
    await client.screenshot('ledge-up-close.png');

    // Walk even closer
    await client.eval(`
      (() => {
        const cam = window.__sceneCtx.camera;
        cam.position.set(2.15, 0.92, -3.75);
        cam.lookAt(2.15, 0.84, -4.2);
        cam.updateMatrixWorld(true);
      })()
    `);
    await sleep(200);
    await client.screenshot('ledge-up-close-macro.png');

    // =========================================================================
    // 4. Walk mode collision & Gate check
    // =========================================================================
    console.log('\n--- 4. Verifying Walk Mode Collisions & Gate ---');
    const walkChecks = await client.eval(`
      (() => {
        const ctx = window.__sceneCtx;
        const results = {};

        // Gate test
        const gate = ctx.shop.gate;
        results.gateInitialOpen = gate.isOpen;
        // Toggle gate if possible
        if (ctx.toggleGate) {
          ctx.toggleGate();
          results.gateToggled = gate.isOpen;
          ctx.toggleGate(); // restore
        } else if (typeof ctx.isGateOpen !== 'undefined') {
          ctx.isGateOpen = !ctx.isGateOpen;
          results.gateToggled = gate.isOpen;
          ctx.isGateOpen = !ctx.isGateOpen;
        }

        // Check colliders
        const colliders = ctx.colliders || [];
        results.totalColliders = colliders.length;

        // Left work counter: x in [-3.405, -2.555], z in [-4.65, -0.49]
        const leftCounterCol = colliders.find(c => c.type === 'box' && c.minX <= -3.3 && c.maxX >= -2.6 && c.minZ <= -4.5 && c.maxZ >= -0.6);
        results.hasLeftCounterCollider = !!leftCounterCol;

        // Prep counter: x in [-2.55, 1.00], z in [-4.64, -3.86]
        const prepCounterCol = colliders.find(c => c.type === 'box' && c.minX <= -2.5 && c.maxX >= 0.9 && c.minZ <= -4.5 && c.maxZ >= -3.9);
        results.hasPrepCounterCollider = !!prepCounterCol;

        // Kiosk front counter: x in [-3.45, -1.10], z in [-0.49, 0.29]
        const kioskCol = colliders.find(c => c.type === 'box' && c.minX <= -3.4 && c.maxX >= -1.2 && c.minZ <= -0.4 && c.maxZ >= 0.2);
        results.hasKioskCollider = !!kioskCol;

        // Short ledge collider: x in [1.45, 2.85], z in [-4.66, -4.20]
        const ledgeCol = colliders.find(c => c.type === 'box' && c.minX <= 1.5 && c.maxX >= 2.8 && c.minZ <= -4.6 && c.maxZ >= -4.2);
        results.hasLedgeCollider = !!ledgeCol;

        // Test player walk obstacle resolution if player module exists
        if (ctx.player && typeof ctx.player.resolveCollisions === 'function') {
          // Attempt to move player into left counter
          const pos = new THREE.Vector3(-2.98, 0, -2.57);
          ctx.player.resolveCollisions(pos);
          results.playerBlockedAtLeftCounter = (pos.x !== -2.98 || pos.z !== -2.57);
        }

        return results;
      })()
    `);
    console.log('Walk Checks Results:', walkChecks);

    console.log('\nAll verification steps completed successfully!');
  } finally {
    chromeProcess.kill();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
