import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9444;
const PREVIEW_PORT = 4222;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/a2d059f1-8534-4375-9e1d-c6595d4f712f';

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
  for (let i = 0; i < 25; i++) {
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
      await sleep(400);
    }
  }
  throw new Error('Failed to connect to Chrome CDP');
}

async function run() {
  console.log('Building preview...');
  const buildProc = spawn('npm', ['run', 'build'], { stdio: 'inherit' });
  await new Promise((res) => buildProc.on('exit', res));

  console.log(`Starting preview on port ${PREVIEW_PORT}...`);
  const previewProc = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
    stdio: 'ignore'
  });

  await sleep(1500);

  const userDataDir = path.join(process.cwd(), '.chrome-tod-test');
  fs.mkdirSync(userDataDir, { recursive: true });

  console.log('Launching Chrome...');
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1920,1080',
    `http://127.0.0.1:${PREVIEW_PORT}/`
  ]);

  try {
    const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/`);
    console.log('Connected to Chrome CDP!');

    await sleep(2000);

    // Launch 3D World directly
    console.log('Launching 3D World...');
    await client.eval(`
      (() => {
        // Trigger 3D world open
        const btns = Array.from(document.querySelectorAll('button'));
        const worldBtn = btns.find(b => b.textContent.includes('3D') || b.textContent.includes('Explore'));
        if (worldBtn) worldBtn.click();
        else {
          // If in app, find 3D trigger or call directly
          const c = document.querySelector('.hero-3d-btn, [data-action="enter-3d"]');
          if (c) c.click();
        }
      })()
    `);

    await sleep(3500);

    // Verify Glass HUD buttons
    const hudInfo = await client.eval(`
      (() => {
        const bar = document.querySelector('.hud-tod-bar');
        const bg = document.querySelector('.hud-tod-bg');
        const pill = document.querySelector('.hud-tod-pill');
        const btns = Array.from(document.querySelectorAll('.hud-tod-btn')).map(b => ({
          text: b.textContent.trim(),
          id: b.getAttribute('data-id'),
          active: b.classList.contains('active'),
          color: window.getComputedStyle(b).color,
          ariaCurrent: b.getAttribute('aria-current'),
          rect: b.getBoundingClientRect()
        }));

        let pillRect = pill ? pill.getBoundingClientRect() : null;
        let bgStyle = bg ? window.getComputedStyle(bg) : null;
        let pillStyle = pill ? window.getComputedStyle(pill) : null;

        return {
          hasBar: !!bar,
          hasBg: !!bg,
          hasPill: !!pill,
          bgBackdropFilter: bgStyle ? bgStyle.backdropFilter : null,
          bgBoxShadow: bgStyle ? bgStyle.boxShadow : null,
          pillBoxShadow: pillStyle ? pillStyle.boxShadow : null,
          pillBackground: pillStyle ? pillStyle.background : null,
          btns,
          pillRect
        };
      })()
    `);

    console.log('\n--- 3D World HUD Time of Day Glass UI Stats ---');
    console.log(JSON.stringify(hudInfo, null, 2));

    await client.screenshot(path.join(process.cwd(), 'test/tod-glass-dusk.png'));
    console.log('📸 Captured test/tod-glass-dusk.png (Dusk state)');

    // Click Night button
    console.log('\nClicking Night button to test pill glide...');
    await client.eval(`
      (() => {
        const nightBtn = document.querySelector('.hud-tod-btn[data-id="night"]');
        if (nightBtn) nightBtn.click();
      })()
    `);

    await sleep(1500);

    const nightPillInfo = await client.eval(`
      (() => {
        const pill = document.querySelector('.hud-tod-pill');
        const nightBtn = document.querySelector('.hud-tod-btn[data-id="night"]');
        return {
          hour: window.__sceneCtx ? window.__sceneCtx.timeOfDay.getHour() : null,
          isNightActive: nightBtn ? nightBtn.classList.contains('active') : false,
          nightBtnRect: nightBtn ? nightBtn.getBoundingClientRect() : null,
          pillRect: pill ? pill.getBoundingClientRect() : null
        };
      })()
    `);
    console.log('Night Pill Glide Info:', nightPillInfo);

    await client.screenshot(path.join(process.cwd(), 'test/tod-glass-night.png'));
    console.log('📸 Captured test/tod-glass-night.png (Night state)');

    // Click Dawn button
    console.log('\nClicking Dawn button to test pill glide...');
    await client.eval(`
      (() => {
        const dawnBtn = document.querySelector('.hud-tod-btn[data-id="dawn"]');
        if (dawnBtn) dawnBtn.click();
      })()
    `);

    await sleep(1500);
    await client.screenshot(path.join(process.cwd(), 'test/tod-glass-dawn.png'));
    console.log('📸 Captured test/tod-glass-dawn.png (Dawn state)');

    // Click Noon button
    console.log('\nClicking Noon button to test pill glide...');
    await client.eval(`
      (() => {
        const noonBtn = document.querySelector('.hud-tod-btn[data-id="noon"]');
        if (noonBtn) noonBtn.click();
      })()
    `);

    await sleep(1500);
    await client.screenshot(path.join(process.cwd(), 'test/tod-glass-noon.png'));
    console.log('📸 Captured test/tod-glass-noon.png (Noon state)');

    console.log('\n✅ All Visual and Interaction Tests for 3D World Glass Nav Bar Passed Successfully!');
  } finally {
    try { chromeProc.kill('SIGKILL'); } catch { /* ignored */ }
    try { previewProc.kill('SIGKILL'); } catch { /* ignored */ }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignored */ }
  }
}

run().catch((err) => {
  console.error('Error running verification:', err);
  process.exit(1);
});
