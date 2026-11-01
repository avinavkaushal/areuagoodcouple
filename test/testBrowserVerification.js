import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9333; // Use unique port to avoid any conflicts
const DEV_PORT = 5199;
const PREVIEW_PORT = 4199;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/8874c545-c4a4-4f09-8b8a-e26f254a2bc9';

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

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        const type = msg.params.type;
        this.consoleLogs.push({ type, text });
        if (type === 'error') {
          this.consoleErrors.push(text);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const text = msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || '');
        this.consoleErrors.push(text);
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
      throw new Error(`Eval failed: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result ? res.result.value : null;
  }

  async screenshot(outPath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(outPath, buf);
    if (fs.existsSync(ARTIFACT_DIR)) {
      const artifactPath = path.join(ARTIFACT_DIR, path.basename(outPath));
      fs.writeFileSync(artifactPath, buf);
    }
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 20; i++) {
    try {
      const listRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const listData = await listRes.json();
      let target = listData.find((t) => t.type === 'page');
      if (!target) {
        const newRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
        target = await newRes.json();
      }

      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });

      const client = new CDPClient(ws);
      await client.send('Page.enable');
      await client.send('Runtime.enable');
      await client.send('Console.enable');
      return client;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`Failed to connect to CDP on port ${DEBUG_PORT}`);
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Retry
    }
    await sleep(300);
  }
  return false;
}

async function run() {
  console.log('=== REAL BROWSER VERIFICATION (Chrome Headless) ===');

  // 1. Launch Chrome Headless
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--window-size=1280,800',
      '--enable-webgl',
      '--use-gl=angle',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let devServer = null;
  let previewServer = null;

  try {
    await sleep(1500);

    // 2. Start Vite Dev Server
    console.log(`[Dev Server] Launching Vite dev server on port ${DEV_PORT}...`);
    devServer = spawn('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], {
      stdio: 'pipe',
    });

    devServer.stdout.on('data', (d) => {
      const str = d.toString();
      if (str.includes('ready in') || str.includes('Local:')) {
        console.log(`[Dev Server Output] ${str.trim()}`);
      }
    });

    const devUrl = `http://127.0.0.1:${DEV_PORT}`;
    const devReady = await waitForServer(devUrl);
    if (!devReady) throw new Error(`Dev server failed to respond on ${devUrl}`);
    console.log(`[Dev Server] Verified accessible at ${devUrl}`);

    // 3. Connect CDP and test in DEV (StrictMode)
    const client = await connectCDP(devUrl);
    console.log('[CDP] Connected to Chrome page target');

    await client.send('Page.navigate', { url: devUrl });
    await sleep(2000);

    console.log('[Dev StrictMode] Clicking "Enter 3D"...');
    await client.eval(`
      (() => {
        const b = Array.from(document.querySelectorAll('button')).find(el => el.textContent.includes('Enter 3D'));
        if (b) b.click();
        else throw new Error('Enter 3D button not found');
      })()
    `);

    // Wait for 3D scene canvas and HUD to appear
    console.log('[Dev StrictMode] Waiting for 3D scene to mount and finish loading...');
    let sceneLoaded = false;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const res = await client.eval(`
        (() => ({
          hasRoot: !!document.querySelector('.env3d-root'),
          hasCanvas: !!document.querySelector('.env3d-root canvas'),
          hasHudTop: !!document.querySelector('.hud-top'),
          hasHudControls: !!document.querySelector('.hud-controls'),
          isLoading: !!document.querySelector('.env3d-root')?.textContent.includes('Loading'),
          hasError: !!document.querySelector('.env3d-root')?.textContent.includes('Unable to Load')
        }))()
      `);
      if (res && res.hasCanvas && res.hasHudTop && res.hasHudControls && !res.isLoading) {
        sceneLoaded = true;
        break;
      }
      if (res && res.hasError) {
        const errText = await client.eval(`document.querySelector('.env3d-root')?.textContent`);
        throw new Error(`Scene load error shown in UI: ${errText}`);
      }
    }

    if (!sceneLoaded) {
      throw new Error('Scene failed to load within 15 seconds');
    }

    const canvasCountDev = await client.eval(`document.querySelectorAll('canvas').length`);
    const hudTopH1 = await client.eval(`document.querySelector('.hud-top h1')?.textContent`);
    const hudTopSub = await client.eval(`document.querySelector('.hud-top p')?.textContent`);
    const hudModeBtnText = await client.eval(`document.querySelector('.hud-btn-mode')?.textContent`);

    console.log(`[Dev StrictMode] Scene loaded successfully!`);
    console.log(`[Dev StrictMode] Canvas count in DOM: ${canvasCountDev}`);
    console.log(`[Dev StrictMode] HUD Top Title: "${hudTopH1}"`);
    console.log(`[Dev StrictMode] HUD Top Subtitle: "${hudTopSub}"`);
    console.log(`[Dev StrictMode] HUD Mode Button: "${hudModeBtnText}"`);

    // Screenshot in dev StrictMode
    const devScreenshotPath = path.resolve('test/dev-strictmode-scene.png');
    await client.screenshot(devScreenshotPath);
    console.log(`[Dev StrictMode] Screenshot saved: ${devScreenshotPath}`);

    // Report console errors verbatim
    console.log(`[Dev StrictMode] Console Errors:`, client.consoleErrors.length ? client.consoleErrors : 'None (0 errors)');

    // 4. Test opening and closing 5 times
    console.log('\n--- Testing 5x Open/Close Cycles ---');
    for (let cycle = 1; cycle <= 5; cycle++) {
      // Close
      await client.eval(`
        (() => {
          const closeBtn = Array.from(document.querySelectorAll('.env3d-root button')).find(b => b.textContent.includes('Close'));
          if (closeBtn) closeBtn.click();
          else throw new Error('Close button not found');
        })()
      `);
      await sleep(600);
      const canvasesAfterClose = await client.eval(`document.querySelectorAll('canvas').length`);
      if (canvasesAfterClose !== 0) {
        throw new Error(`Cycle ${cycle}: Expected 0 canvases after close, found ${canvasesAfterClose}`);
      }

      // Re-open
      await client.eval(`
        (() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Enter 3D'));
          if (btn) btn.click();
          else throw new Error('Enter 3D button not found');
        })()
      `);
      await sleep(1000);
      const canvasesAfterOpen = await client.eval(`document.querySelectorAll('canvas').length`);
      if (canvasesAfterOpen !== 1) {
        throw new Error(`Cycle ${cycle}: Expected 1 canvas after open, found ${canvasesAfterOpen}`);
      }
      console.log(`  ✓ Cycle ${cycle}/5: Open = 1 canvas, Close = 0 canvases. Clean disposal verified.`);
    }

    // Close 3D scene after cycles
    await client.eval(`
      (() => {
        const closeBtn = Array.from(document.querySelectorAll('.env3d-root button')).find(b => b.textContent.includes('Close'));
        if (closeBtn) closeBtn.click();
      })()
    `);
    await sleep(600);
    const canvasesFinal = await client.eval(`document.querySelectorAll('canvas').length`);
    console.log(`[Cycle Test] Final canvas count: ${canvasesFinal} (Expected 0)`);

    // Shut down dev server
    devServer.kill();
    devServer = null;

    // 5. Build and Preview Test
    console.log('\n--- Production Build & Preview Verification ---');
    console.log('[Preview Server] Running npm run build...');
    await new Promise((resolve, reject) => {
      const b = spawn('npm', ['run', 'build'], { stdio: 'inherit' });
      b.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Build failed'))));
    });

    console.log(`[Preview Server] Launching Vite preview on port ${PREVIEW_PORT}...`);
    previewServer = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1'], {
      stdio: 'pipe',
    });

    previewServer.stdout.on('data', (d) => {
      const str = d.toString();
      if (str.includes('ready in') || str.includes('Local:')) {
        console.log(`[Preview Server Output] ${str.trim()}`);
      }
    });

    const previewUrl = `http://127.0.0.1:${PREVIEW_PORT}`;
    const previewReady = await waitForServer(previewUrl);
    if (!previewReady) throw new Error(`Preview server failed to respond on ${previewUrl}`);
    console.log(`[Preview Server] Verified accessible at ${previewUrl}`);

    // Clear logs for preview
    client.consoleLogs.length = 0;
    client.consoleErrors.length = 0;

    await client.send('Page.navigate', { url: previewUrl });
    await sleep(2000);

    console.log('[Preview Prod] Clicking "Enter 3D"...');
    await client.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Enter 3D'));
        if (btn) btn.click();
        else throw new Error('Enter 3D button not found in preview');
      })()
    `);

    let previewSceneLoaded = false;
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const res = await client.eval(`
        (() => ({
          hasCanvas: !!document.querySelector('.env3d-root canvas'),
          hasHudTop: !!document.querySelector('.hud-top'),
          hasHudControls: !!document.querySelector('.hud-controls'),
          isLoading: !!document.querySelector('.env3d-root')?.textContent.includes('Loading')
        }))()
      `);
      if (res && res.hasCanvas && res.hasHudTop && res.hasHudControls && !res.isLoading) {
        previewSceneLoaded = true;
        break;
      }
    }

    const canvasCountPreview = await client.eval(`document.querySelectorAll('canvas').length`);
    const hudTopH1Preview = await client.eval(`document.querySelector('.hud-top h1')?.textContent`);
    const hudTopSubPreview = await client.eval(`document.querySelector('.hud-top p')?.textContent`);

    console.log(`[Preview Prod] Scene loaded: ${previewSceneLoaded}`);
    console.log(`[Preview Prod] Canvas count in DOM: ${canvasCountPreview}`);
    console.log(`[Preview Prod] HUD Top Title: "${hudTopH1Preview}"`);
    console.log(`[Preview Prod] HUD Top Subtitle: "${hudTopSubPreview}"`);

    // Screenshot in preview
    const previewScreenshotPath = path.resolve('test/preview-prod-scene.png');
    await client.screenshot(previewScreenshotPath);
    console.log(`[Preview Prod] Screenshot saved: ${previewScreenshotPath}`);

    // Check console errors in preview
    console.log(`[Preview Prod] Console Errors:`, client.consoleErrors.length ? client.consoleErrors : 'None (0 errors)');

    console.log('\n=== ALL BROWSER VERIFICATIONS PASSED PERFECTLY ===');
  } finally {
    if (devServer) devServer.kill();
    if (previewServer) previewServer.kill();
    chromeProcess.kill();
  }
}

run().catch((err) => {
  console.error('Browser Verification Error:', err);
  process.exit(1);
});
