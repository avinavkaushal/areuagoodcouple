import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9446;
const PREVIEW_PORT = 4224;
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

  const userDataDir = path.join(process.cwd(), '.chrome-hud-test');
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

    // Wait for 3D scene to mount and populate
    await sleep(4000);

    const hudButtonsInfo = await client.eval(`
      (() => {
        const modeBtn = document.querySelector('.hud-btn-mode');
        const menuTrigger = document.querySelector('.hud-menu-trigger');
        const closeBtn = document.querySelector('.hud-btn-close');
        const todBar = document.querySelector('.hud-tod-bar');

        const getStyles = (el) => {
          if (!el) return null;
          const s = window.getComputedStyle(el);
          return {
            background: s.backgroundImage || s.background,
            backdropFilter: s.backdropFilter || s.webkitBackdropFilter,
            borderColor: s.borderColor,
            borderRadius: s.borderRadius,
            boxShadow: s.boxShadow,
            color: s.color,
            fontSize: s.fontSize,
            fontWeight: s.fontWeight
          };
        };

        return {
          hasModeBtn: !!modeBtn,
          modeBtnText: modeBtn?.textContent?.trim(),
          modeBtnStyles: getStyles(modeBtn),
          hasMenuTrigger: !!menuTrigger,
          menuTriggerStyles: getStyles(menuTrigger),
          hasCloseBtn: !!closeBtn,
          closeBtnStyles: getStyles(closeBtn),
          hasTodBar: !!todBar
        };
      })()
    `);

    console.log('HUD Buttons Info:', JSON.stringify(hudButtonsInfo, null, 2));

    const shot1Path = path.join(ARTIFACT_DIR, 'hud-buttons-liquid-glass-overview.png');
    await client.screenshot(shot1Path);
    console.log('📸 Captured:', shot1Path);

    // Open menu to inspect menu buttons
    await client.eval(`document.querySelector('.hud-menu-trigger')?.click()`);
    await sleep(500);

    const menuItemsInfo = await client.eval(`
      (() => {
        const menuCard = document.querySelector('.hud-menu-card');
        const btns = Array.from(document.querySelectorAll('.hud-menu-card .hud-btn')).map(b => ({
          text: b.textContent.trim(),
          background: window.getComputedStyle(b).backgroundImage || window.getComputedStyle(b).background,
          borderRadius: window.getComputedStyle(b).borderRadius,
          boxShadow: window.getComputedStyle(b).boxShadow,
          color: window.getComputedStyle(b).color
        }));
        return {
          cardStyles: {
            backdropFilter: window.getComputedStyle(menuCard).backdropFilter,
            borderRadius: window.getComputedStyle(menuCard).borderRadius,
            boxShadow: window.getComputedStyle(menuCard).boxShadow
          },
          buttonCount: btns.length,
          sampleButtons: btns.slice(0, 3)
        };
      })()
    `);

    console.log('Menu items info:', JSON.stringify(menuItemsInfo, null, 2));

    const shot2Path = path.join(ARTIFACT_DIR, 'hud-buttons-menu-open.png');
    await client.screenshot(shot2Path);
    console.log('📸 Captured:', shot2Path);

    console.log('✅ Visual verification complete!');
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
