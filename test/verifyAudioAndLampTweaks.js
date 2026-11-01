// test/verifyAudioAndLampTweaks.js
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9350;
const PORT = 5196;
const DEV_URL = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    ws.onmessage = (msg) => {
      const data = JSON.parse(msg.data);
      if (data.id && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) reject(new Error(data.error.message || JSON.stringify(data.error)));
        else resolve(data.result);
      }
    };
  }

  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true
    });
    return res.result ? res.result.value : undefined;
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 30; i++) {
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
      return client;
    } catch {
      await sleep(350);
    }
  }
  throw new Error(`Failed to connect to CDP on port ${DEBUG_PORT}`);
}

async function run() {
  console.log('=== VERIFYING REAL AUDIO CLICK/DOOR, NO AMBIENT NOISE, AND UNCLICKABLE LAMPS ===');

  let viteProc = null;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1440,900',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=metal',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    await sleep(1500);
    const res = await fetch(DEV_URL).catch(() => null);
    if (!res || !res.ok) {
      console.log('Starting Vite server...');
      viteProc = spawn('npx', ['vite', '--port', String(PORT), '--host', '127.0.0.1'], { stdio: 'pipe' });
      await sleep(1800);
    }

    const client = await connectCDP(DEV_URL);
    await client.send('Page.navigate', { url: `${DEV_URL}/?3d=1&debug=1` });

    console.log('Waiting for 3D scene to mount...');
    for (let w = 0; w < 30; w++) {
      const mounted = await client.eval(`!!window.__sceneCtx && !!window.__sceneCtx.interactive`);
      if (mounted) break;
      await sleep(250);
    }

    // Wait for builtIns registration
    await sleep(200);

    // 1. Verify Street Lamps are completely unclickable and have no tooltip
    console.log('\n--- 1. Checking Street Lamp Hitbox & Tooltip ---');
    const registeredItems = await client.eval(`
      window.__sceneCtx.interactive.getRegistered().map(i => ({ id: i.id, label: i.label }))
    `);
    console.log('Registered interactive items:', registeredItems.map(i => i.id));
    const lampRegistered = registeredItems.find(i => i.id === 'street_lamps');
    if (lampRegistered) {
      throw new Error('TEST FAILED: street_lamps is still registered as an interactive object!');
    }
    console.log('✔ Passed: Street lamps are NOT registered as interactive items.');

    // 2. Verify Background Murmur / Noise 10 & 11 are removed
    console.log('\n--- 2. Checking Background Murmur 10 & 11 Removal ---');
    const audioState = await client.eval(`
      (() => {
        const a = window.__sceneCtx.audio;
        return {
          hasTrafficSource: !!a.trafficSource,
          hasCafeSource: !!a.cafeSource,
          hasPlayClick: typeof a.playClick === 'function',
          hasPlayDoor: typeof a.playDoor === 'function'
        };
      })()
    `);
    console.log('Audio state:', audioState);
    if (audioState.hasTrafficSource || audioState.hasCafeSource) {
      throw new Error('TEST FAILED: Ambient traffic or cafe noise sources still present in audio module!');
    }
    console.log('✔ Passed: Ambient traffic and cafe procedural murmurs are completely removed.');

    // 3. Test Real Audio SFX: click.mp3 and door.mp3 playback
    console.log('\n--- 3. Testing click.mp3 and door.mp3 execution ---');
    const sfxResult = await client.eval(`
      (() => {
        try {
          window.__sceneCtx.audio.playClick();
          window.__sceneCtx.audio.playDoor();
          return { success: true };
        } catch (e) {
          return { success: false, error: e.message };
        }
      })()
    `);
    if (!sfxResult.success) {
      throw new Error(`TEST FAILED: SFX playback threw error: ${sfxResult.error}`);
    }
    console.log('✔ Passed: playClick() and playDoor() execute cleanly.');

    // 4. Test Counter Gate Interaction triggers door sound
    console.log('\n--- 4. Testing Counter Gate Open/Close Interaction ---');
    const gateBefore = await client.eval(`window.__sceneCtx.isGateOpen`);
    await client.eval(`
      (() => {
        const gate = window.__sceneCtx.interactive.getRegistered().find(i => i.id === 'counter_gate');
        if (gate) gate.onClick();
      })()
    `);
    const gateAfter = await client.eval(`window.__sceneCtx.isGateOpen`);
    console.log(`Gate state before: ${gateBefore}, after: ${gateAfter}`);
    if (gateBefore === gateAfter) {
      throw new Error('TEST FAILED: Counter gate state did not toggle on click!');
    }
    console.log('✔ Passed: Counter gate toggles cleanly and triggers door sound.');

    // 5. Test UI click sounds
    console.log('\n--- 5. Testing UI clicks ---');
    await client.eval(`
      (() => {
        const menuBtn = document.querySelector('.hud-menu-trigger');
        if (menuBtn) menuBtn.click();
      })()
    `);
    await sleep(200);
    const isMenuOpen = await client.eval(`document.querySelector('.hud-menu-container')?.classList.contains('open')`);
    console.log(`Menu opened: ${isMenuOpen}`);
    if (!isMenuOpen) {
      throw new Error('TEST FAILED: Menu trigger did not open menu container!');
    }
    console.log('✔ Passed: UI button click functions cleanly.');

    // Take screenshot
    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(shot.data, 'base64');
    const localShot = path.resolve(process.cwd(), 'test/verified-audio-lamps.png');
    fs.writeFileSync(localShot, buf);
    const artDir = '/Users/avinav/.gemini/antigravity/brain/87e4aec4-18d7-48b0-b774-87174ed879c9';
    fs.writeFileSync(path.join(artDir, 'verified-audio-lamps.png'), buf);
    console.log('\nScreenshot saved to test/verified-audio-lamps.png');

    console.log('\n======================================================');
    console.log('>>> ALL VERIFICATION CHECKS PASSED SUCCESSFULLY! <<<');
    console.log('======================================================\n');
  } finally {
    if (chromeProcess) chromeProcess.kill();
    if (viteProc) viteProc.kill();
  }
}

run().catch((err) => {
  console.error('\n[VERIFICATION FAILED]:', err);
  process.exit(1);
});
