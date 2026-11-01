import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9448;
const PREVIEW_PORT = 4226;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/531d0548-606d-4295-99de-cd820e115026';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.consoleLogs = [];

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
        this.consoleLogs.push({ type: msg.params.type, text });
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
    return res.result ? res.result.value : null;
  }

  async screenshot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buffer);
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      const tabs = await res.json();
      const tab = tabs.find((t) => t.type === 'page' && (!targetUrl || t.url.includes(targetUrl)));
      if (tab && tab.webSocketDebuggerUrl) {
        const ws = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          ws.onopen = resolve;
          ws.onerror = reject;
        });
        const client = new CDPClient(ws);
        await client.send('Page.enable');
        await client.send('Runtime.enable');
        return client;
      }
    } catch {
      /* wait */
    }
    await sleep(200);
  }
  throw new Error('Could not connect to Chrome DevTools Protocol');
}

async function run() {
  console.log('Building app for preview...');
  const buildProc = spawn('npm', ['run', 'build'], { stdio: 'inherit' });
  await new Promise((resolve, reject) => {
    buildProc.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`Build failed: ${c}`))));
  });

  console.log(`Starting vite preview on port ${PREVIEW_PORT}...`);
  const previewProc = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
    stdio: 'ignore'
  });

  await sleep(1500);

  const userDataDir = path.join(process.cwd(), '.chrome-pill-test');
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
    `http://127.0.0.1:${PREVIEW_PORT}/?3d`
  ]);

  try {
    const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/`);
    console.log('Connected to Chrome CDP!');

    // Wait for 3D scene to mount
    await sleep(4000);

    await client.eval(`
      window.__pointerEventsLog = [];
      window.addEventListener('pointerdown', (e) => {
        window.__pointerEventsLog.push({ type: 'pointerdown', target: e.target.tagName + '.' + e.target.className, x: e.clientX, y: e.clientY });
      });
      window.addEventListener('pointermove', (e) => {
        if (window.__pointerEventsLog.length < 50) {
          window.__pointerEventsLog.push({ type: 'pointermove', target: e.target.tagName + '.' + e.target.className, x: e.clientX, y: e.clientY });
        }
      });
      window.addEventListener('pointerup', (e) => {
        window.__pointerEventsLog.push({ type: 'pointerup', target: e.target.tagName + '.' + e.target.className, x: e.clientX, y: e.clientY });
      });
    `);

    const initialInfo = await client.eval(`
      (() => {
        const todBar = document.querySelector('.hud-tod-bar');
        const pill = document.querySelector('.hud-tod-pill');
        const btns = Array.from(document.querySelectorAll('.hud-tod-btn')).map(b => {
          const r = b.getBoundingClientRect();
          return { id: b.dataset.id, text: b.textContent.trim(), left: r.left, top: r.top, width: r.width, height: r.height };
        });
        const pillRect = pill ? {
          left: pill.getBoundingClientRect().left,
          top: pill.getBoundingClientRect().top,
          width: pill.getBoundingClientRect().width,
          height: pill.getBoundingClientRect().height
        } : null;
        const elAtPillCenter = pillRect ? document.elementFromPoint(pillRect.left + pillRect.width / 2, pillRect.top + pillRect.height / 2) : null;
        return {
          hasTodBar: !!todBar,
          hasPill: !!pill,
          pillRect,
          btns,
          elAtPillCenter: elAtPillCenter ? elAtPillCenter.outerHTML.slice(0, 80) : null
        };
      })()
    `);
    console.log('Initial TOD Info:', JSON.stringify(initialInfo, null, 2));

    const pillCenter = {
      x: initialInfo.pillRect.left + initialInfo.pillRect.width / 2,
      y: initialInfo.pillRect.top + initialInfo.pillRect.height / 2
    };

    const dawnBtn = initialInfo.btns.find(b => b.id === 'dawn');
    const dawnCenter = {
      x: dawnBtn.left + dawnBtn.width / 2,
      y: dawnBtn.top + dawnBtn.height / 2
    };

    console.log(`Dragging pill from Dusk (${pillCenter.x}, ${pillCenter.y}) to Dawn (${dawnCenter.x}, ${dawnCenter.y})...`);

    // 1. Mouse down on pill
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: pillCenter.x,
      y: pillCenter.y,
      button: 'left',
      buttons: 1,
      clickCount: 1
    });
    await sleep(50);

    const downCheck = await client.eval(`({
      down: window.__lastPointerDown,
      dragState: window.__dragState
    })`);
    console.log('After Mouse Down Check:', JSON.stringify(downCheck, null, 2));

    // 2. Drag incrementally
    const steps = 20;
    for (let i = 1; i <= steps; i++) {
      const curX = pillCenter.x + (dawnCenter.x - pillCenter.x) * (i / steps);
      const curY = pillCenter.y + (dawnCenter.y - pillCenter.y) * (i / steps);
      await client.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: curX,
        y: curY,
        buttons: 1
      });
      if (i === 10) {
        await sleep(50);
        const midDragInfo = await client.eval(`
          (() => {
            const pill = document.querySelector('.hud-tod-pill');
            const noonBtn = document.querySelector('.hud-tod-btn[data-id="noon"]');
            return {
              pillIsDragging: pill?.classList.contains('is-dragging'),
              noonActive: noonBtn?.classList.contains('active'),
              pillRect: pill ? {
                left: pill.getBoundingClientRect().left,
                top: pill.getBoundingClientRect().top,
                width: pill.getBoundingClientRect().width,
                height: pill.getBoundingClientRect().height
              } : null
            };
          })()
        `);
        console.log('Mid-drag Info (step 10 over Noon):', JSON.stringify(midDragInfo, null, 2));

        const midShotPath = path.join(ARTIFACT_DIR, 'hud-pill-drag-mid.png');
        await client.screenshot(midShotPath);
        console.log('📸 Captured mid-drag:', midShotPath);
      }
      await sleep(15);
    }

    // 3. Mouse release over Dawn
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: dawnCenter.x,
      y: dawnCenter.y,
      button: 'left',
      buttons: 0,
      clickCount: 1
    });
    await sleep(600);

    // After-release check
    const postReleaseInfo = await client.eval(`
      (() => {
        const pill = document.querySelector('.hud-tod-pill');
        const dawnBtn = document.querySelector('.hud-tod-btn[data-id="dawn"]');
        const duskBtn = document.querySelector('.hud-tod-btn[data-id="dusk"]');
        return {
          events: window.__pointerEventsLog,
          pillIsDragging: pill?.classList.contains('is-dragging'),
          dawnActive: dawnBtn?.classList.contains('active'),
          duskActive: duskBtn?.classList.contains('active'),
          pillRect: pill ? {
            left: pill.getBoundingClientRect().left,
            top: pill.getBoundingClientRect().top,
            width: pill.getBoundingClientRect().width,
            height: pill.getBoundingClientRect().height
          } : null
        };
      })()
    `);
    console.log('Post-release Info:', JSON.stringify(postReleaseInfo, null, 2));

    const releaseShotPath = path.join(ARTIFACT_DIR, 'hud-pill-drag-released.png');
    await client.screenshot(releaseShotPath);
    console.log('📸 Captured post-release:', releaseShotPath);

    // Now test drag to Night
    const nightBtn = initialInfo.btns.find(b => b.id === 'night');
    const nightCenter = {
      x: nightBtn.left + nightBtn.width / 2,
      y: nightBtn.top + nightBtn.height / 2
    };

    console.log(`Dragging pill from Dawn (${dawnCenter.x}, ${dawnCenter.y}) to Night (${nightCenter.x}, ${nightCenter.y})...`);
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: dawnCenter.x,
      y: dawnCenter.y,
      button: 'left',
      buttons: 1,
      clickCount: 1
    });
    await sleep(50);

    for (let i = 1; i <= steps; i++) {
      const curX = dawnCenter.x + (nightCenter.x - dawnCenter.x) * (i / steps);
      const curY = dawnCenter.y + (nightCenter.y - dawnCenter.y) * (i / steps);
      await client.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: curX,
        y: curY,
        buttons: 1
      });
      await sleep(15);
    }

    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: nightCenter.x,
      y: nightCenter.y,
      button: 'left',
      buttons: 0,
      clickCount: 1
    });
    await sleep(600);

    const nightReleaseInfo = await client.eval(`
      (() => {
        const nightBtn = document.querySelector('.hud-tod-btn[data-id="night"]');
        const dawnBtn = document.querySelector('.hud-tod-btn[data-id="dawn"]');
        return {
          nightActive: nightBtn?.classList.contains('active'),
          dawnActive: dawnBtn?.classList.contains('active')
        };
      })()
    `);
    console.log('Night Drag Info:', JSON.stringify(nightReleaseInfo, null, 2));

    const nightShotPath = path.join(ARTIFACT_DIR, 'hud-pill-drag-night.png');
    await client.screenshot(nightShotPath);
    console.log('📸 Captured night drag:', nightShotPath);

    console.log('✅ Visual verification of pill dragging complete!');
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
