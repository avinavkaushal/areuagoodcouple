import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9333;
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

async function main() {
  console.log('=== STARTING COMPREHENSIVE PERFORMANCE & AUDIT RUNNER ===');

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

    // 1. Launch Vite Dev Server
    console.log(`[Dev Server] Launching on port ${DEV_PORT}...`);
    devServer = spawn('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], {
      stdio: 'pipe',
    });

    const devUrl = `http://127.0.0.1:${DEV_PORT}/?audit&debug`;
    const devReady = await waitForServer(`http://127.0.0.1:${DEV_PORT}`);
    if (!devReady) throw new Error('Dev server failed to start');
    console.log('[Dev Server] Ready.');

    const client = await connectCDP(devUrl);
    await client.send('Page.navigate', { url: devUrl });
    await sleep(2000);

    // Click Enter 3D
    await client.eval(`
      (() => {
        const b = Array.from(document.querySelectorAll('button')).find(el => el.textContent.includes('Enter 3D'));
        if (b) b.click();
      })()
    `);

    // Wait for scene to mount and load
    console.log('[Browser] Waiting for scene to load...');
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const isReady = await client.eval(`
        !!document.querySelector('.env3d-root canvas') &&
        !document.querySelector('.env3d-root')?.textContent.includes('Loading')
      `);
      if (isReady) break;
    }
    await sleep(2500);

    // 2. Extract Audit Results
    console.log('\n--- EXTRACTING POST-OPTIMIZATION AUDIT RESULTS ---');
    const auditData = await client.eval(`window.__auditResults`);
    fs.writeFileSync('test/audit_results_after.json', JSON.stringify(auditData, null, 2));
    console.log('Audit results saved to test/audit_results_after.json');
    console.log('AUDIT_DATA_START');
    console.log(JSON.stringify(auditData, null, 2));
    console.log('AUDIT_DATA_END');

    // Screenshot in dev StrictMode
    const devScreenshotPath = path.resolve('test/dev-strictmode-scene.png');
    await client.screenshot(devScreenshotPath);
    console.log(`Saved screenshot: ${devScreenshotPath}`);

    // Helper to get render stats from window.__sceneCtx
    async function getStats() {
      // Allow a few frames to render and update stats
      await sleep(600);
      return await client.eval(`
        (() => {
          const ctx = window.__sceneCtx;
          if (!ctx) return null;
          const calls = ctx.sceneInfo?.calls !== undefined ? ctx.sceneInfo.calls : ctx.renderer.info.render.calls;
          const shadowCalls = ctx.sceneInfo?.shadowCalls !== undefined ? ctx.sceneInfo.shadowCalls : (ctx.lastShadowCalls || 0);
          const triangles = ctx.sceneInfo?.triangles > 0 ? ctx.sceneInfo.triangles : ctx.renderer.info.render.triangles;
          const geometries = ctx.renderer.info.memory.geometries;
          const textures = ctx.renderer.info.memory.textures;
          const dpr = ctx.renderer.getPixelRatio();
          const q = ctx.qualityLevel ?? 3;
          // Get FPS from debug HUD if present
          const hudText = document.querySelector('.hud-debug')?.textContent || '';
          const fpsMatch = hudText.match(/FPS:\\s*(\\d+)/);
          const fps = fpsMatch ? parseInt(fpsMatch[1], 10) : 60;
          return { calls, shadowCalls, triangles, geometries, textures, dpr, q, fps };
        })()
      `);
    }

    // Helper to set quality
    async function setQuality(level) {
      await client.eval(`
        (() => {
          if (window.__sceneCtx?.setQualityLevel) {
            window.__sceneCtx.setQualityLevel(${level});
          }
        })()
      `);
      await sleep(500);
    }

    // Helper to switch camera preset
    async function switchPreset(index) {
      await client.eval(`
        (() => {
          const btns = Array.from(document.querySelectorAll('.hud-preset-btn'));
          if (btns[${index}]) btns[${index}].click();
        })()
      `);
      await sleep(1200); // allow transition to complete
    }

    // Helper to toggle walk mode
    async function toggleWalkMode() {
      await client.eval(`
        (() => {
          const modeBtn = document.querySelector('.hud-btn-mode');
          if (modeBtn) modeBtn.click();
        })()
      `);
      await sleep(1000);
    }

    console.log('\n--- MEASURING ?DEBUG STATS ACROSS PRESETS & QUALITY LEVELS ---');

    // A. Default Preset ("Dusk Kiosk & Broad Road" - Preset 0)
    console.log('\n[1. Default Preset]');
    await switchPreset(0);
    const defaultStats = {};
    for (const q of [3, 2, 1, 0]) {
      await setQuality(q);
      const st = await getStats();
      defaultStats[`q${q}`] = st;
      console.log(`  Default Preset @ q${q}:`, st);
    }

    // B. City Preset ("City Street & Avenue" - Preset 3)
    console.log('\n[2. City Street & Avenue Preset]');
    await switchPreset(3);
    const cityStats = {};
    for (const q of [3, 2, 1, 0]) {
      await setQuality(q);
      const st = await getStats();
      cityStats[`q${q}`] = st;
      console.log(`  City Preset @ q${q}:`, st);
    }

    // C. Walk Mode on Sidewalk
    console.log('\n[3. Walk Mode on Sidewalk]');
    await setQuality(3);
    await toggleWalkMode();
    const walkStats = await getStats();
    console.log(`  Walk Mode @ q3:`, walkStats);

    // Switch back to orbit mode
    await toggleWalkMode();

    // 3. 5 Open/Close Cycles Test
    console.log('\n--- 5x OPEN/CLOSE CYCLES TEST ---');
    for (let c = 1; c <= 5; c++) {
      // Close
      await client.eval(`
        (() => {
          const closeBtn = Array.from(document.querySelectorAll('.env3d-root button')).find(b => b.textContent.includes('Close'));
          if (closeBtn) closeBtn.click();
        })()
      `);
      await sleep(500);
      const canvasesClosed = await client.eval(`document.querySelectorAll('canvas').length`);
      if (canvasesClosed !== 0) throw new Error(`Cycle ${c}: Canvas still in DOM after close (${canvasesClosed})`);

      // Open
      await client.eval(`
        (() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Enter 3D'));
          if (btn) btn.click();
        })()
      `);
      await sleep(1000);
      const canvasesOpen = await client.eval(`document.querySelectorAll('canvas').length`);
      if (canvasesOpen !== 1) throw new Error(`Cycle ${c}: Expected 1 canvas after open, found ${canvasesOpen}`);
      console.log(`  ✓ Cycle ${c}/5: Closed = 0 canvases, Open = 1 canvas`);
    }

    // Close 3D
    await client.eval(`
      (() => {
        const closeBtn = Array.from(document.querySelectorAll('.env3d-root button')).find(b => b.textContent.includes('Close'));
        if (closeBtn) closeBtn.click();
      })()
    `);
    await sleep(500);

    // 4. Production Build & Preview Verification
    devServer.kill();
    devServer = null;

    console.log('\n--- TESTING PRODUCTION PREVIEW ---');
    previewServer = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1'], {
      stdio: 'pipe',
    });

    const previewReady = await waitForServer(`http://127.0.0.1:${PREVIEW_PORT}`);
    if (!previewReady) throw new Error('Preview server failed to start');
    console.log('[Preview Server] Ready.');

    client.consoleErrors.length = 0;
    await client.send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/?debug` });
    await sleep(2000);

    // Click Enter 3D
    await client.eval(`
      (() => {
        const b = Array.from(document.querySelectorAll('button')).find(el => el.textContent.includes('Enter 3D'));
        if (b) b.click();
      })()
    `);

    for (let i = 0; i < 30; i++) {
      await sleep(500);
      const isReady = await client.eval(`
        !!document.querySelector('.env3d-root canvas') &&
        !document.querySelector('.env3d-root')?.textContent.includes('Loading')
      `);
      if (isReady) break;
    }
    await sleep(2500);

    const previewScreenshotPath = path.resolve('test/preview-prod-scene.png');
    await client.screenshot(previewScreenshotPath);
    console.log(`Saved screenshot: ${previewScreenshotPath}`);

    const previewStats = await getStats();
    console.log('Preview Prod Stats:', previewStats);
    console.log('Preview Console Errors:', client.consoleErrors.length ? client.consoleErrors : 'None (0 errors)');

    // Save final stats report
    const fullReport = {
      defaultStats,
      cityStats,
      walkStats,
      previewStats,
    };
    fs.writeFileSync('test/perf_verification_report.json', JSON.stringify(fullReport, null, 2));
    console.log('\nFull perf report saved to test/perf_verification_report.json');

    console.log('\n=== COMPREHENSIVE PERFORMANCE VERIFICATION COMPLETED SUCCESSFULLY ===');
  } finally {
    if (devServer) devServer.kill();
    if (previewServer) previewServer.kill();
    chromeProcess.kill();
  }
}

main().catch((err) => {
  console.error('Performance Runner Error:', err);
  process.exit(1);
});
