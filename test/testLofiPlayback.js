// test/testLofiPlayback.js
// Automated verification script to test whether /sfx/lofi.mp3 is actively playing in the real browser.

import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9348;
const PORT = 5195;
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
  console.log('=== TESTING WHETHER /sfx/lofi.mp3 AUDIO IS ACTIVELY PLAYING ===');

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

    // Wait for scene to mount
    console.log('Waiting for 3D scene to mount...');
    for (let w = 0; w < 30; w++) {
      const mounted = await client.eval(`!!window.__sceneCtx && !!window.__sceneCtx.vinyl`);
      if (mounted) break;
      await sleep(250);
    }

    // 1. Initial State Check (before play)
    const initialStatus = await client.eval(`
      (() => {
        const v = window.__sceneCtx?.vinyl;
        const audio = v?.getAudioElement?.();
        return {
          hasVinyl: !!v,
          isPlaying: v?.isPlaying?.(),
          hasAudioEl: !!audio,
          audioSrc: audio?.src || null,
          audioPaused: audio ? audio.paused : null
        };
      })()
    `);
    console.log('\n[1. Initial Vinyl Player State]:', initialStatus);

    // 2. Perform user gesture (pointerdown/click) so browser media context is active
    console.log('\nPerforming user gesture...');
    await client.eval(`
      (() => {
        window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        window.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      })()
    `);
    await sleep(300);

    // 3. Trigger Play on Vinyl Player
    console.log('\nTriggering Vinyl Player: play()...');
    await client.eval(`
      (() => {
        window.__sceneCtx.vinyl.play();
      })()
    `);

    // Let it play for 3.0 seconds to accumulate playback time
    console.log('Listening for audio frames (waiting 3.0 seconds)...');
    await sleep(3000);

    // 4. Inspect Audio Element & Playback Progress
    const playbackReport = await client.eval(`
      (() => {
        const v = window.__sceneCtx?.vinyl;
        const audio = v?.getAudioElement?.();
        if (!audio) {
          return { error: 'Audio element was not instantiated' };
        }
        return {
          isVinylPlayingApi: v.isPlaying(),
          audioSrc: audio.src,
          paused: audio.paused,
          currentTime: audio.currentTime,
          duration: audio.duration,
          volume: audio.volume,
          muted: audio.muted,
          readyState: audio.readyState,
          networkState: audio.networkState,
          loop: audio.loop,
          error: audio.error ? { code: audio.error.code, message: audio.error.message } : null,
          isActuallyPlaying: !audio.paused && audio.currentTime > 0
        };
      })()
    `);

    console.log('\n[2. Real-Time Audio Playback Report]:');
    console.log(JSON.stringify(playbackReport, null, 2));

    // Wait another 1.5 seconds to measure advancing currentTime
    const timeT1 = playbackReport.currentTime;
    await sleep(1500);
    const timeT2 = await client.eval(`window.__sceneCtx?.vinyl?.getAudioElement?.()?.currentTime`);
    console.log(`\nTime Progression: t1 = ${timeT1?.toFixed(3)}s -> t2 = ${timeT2?.toFixed(3)}s`);

    const hasTimeAdvanced = typeof timeT2 === 'number' && timeT2 > (timeT1 || 0);
    console.log(`Playback time is actively advancing: ${hasTimeAdvanced}`);

    // Capture screenshot of vinyl player playing
    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(shot.data, 'base64');
    const localShot = path.resolve(process.cwd(), 'test/lofi-audio-live-test.png');
    fs.writeFileSync(localShot, buf);
    const artDir = '/Users/avinav/.gemini/antigravity/brain/87e4aec4-18d7-48b0-b774-87174ed879c9';
    fs.writeFileSync(path.join(artDir, 'lofi-audio-live-test.png'), buf);
    console.log('\nScreenshot saved to test/lofi-audio-live-test.png');

    // 5. Assertions
    if (playbackReport.paused) {
      throw new Error(`TEST FAILED: audio.paused is true! Expected false.`);
    }
    if (playbackReport.currentTime <= 0) {
      throw new Error(`TEST FAILED: audio.currentTime is ${playbackReport.currentTime}! Expected > 0.`);
    }
    if (!hasTimeAdvanced) {
      throw new Error(`TEST FAILED: audio.currentTime did not advance from ${timeT1} to ${timeT2}!`);
    }

    console.log('\n======================================================');
    console.log('>>> TEST PASSED: /sfx/lofi.mp3 IS ACTIVELY PLAYING! <<<');
    console.log('======================================================\n');
  } finally {
    if (chromeProcess) {
      chromeProcess.kill();
    }
    if (viteProc) {
      viteProc.kill();
    }
  }
}

run().catch((err) => {
  console.error('\n[TEST FAILED]:', err);
  process.exit(1);
});
