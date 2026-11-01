import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import zlib from 'node:zlib';

const DEV_PORT = 5173;
const DEBUG_PORT = 9398;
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

  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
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
    return buf;
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false
  });

  return { send, evalJs, screenshot, close: () => ws.close() };
}

function decodePNG(filePath) {
  const buffer = fs.readFileSync(filePath);
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const idatChunks = [];

  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'IHDR') {
      width = buffer.readUInt32BE(offset + 8);
      height = buffer.readUInt32BE(offset + 12);
      colorType = buffer[offset + 17];
    } else if (type === 'IDAT') idatChunks.push(buffer.subarray(offset + 8, offset + 8 + length));
    else if (type === 'IEND') break;
    offset += 12 + length;
  }

  const decompressed = zlib.inflateSync(Buffer.concat(idatChunks));
  const bytesPerPixel = colorType === 6 ? 4 : 3;
  const scanlineLength = 1 + width * bytesPerPixel;
  const pixels = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(width * bytesPerPixel);
  const currRow = new Uint8Array(width * bytesPerPixel);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * scanlineLength;
    const filter = decompressed[rowOffset];
    for (let i = 0; i < width * bytesPerPixel; i++) {
      const byte = decompressed[rowOffset + 1 + i];
      const a = i >= bytesPerPixel ? currRow[i - bytesPerPixel] : 0;
      const b = prevRow[i];
      const c = i >= bytesPerPixel ? prevRow[i - bytesPerPixel] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + Math.floor((a + b) / 2)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (byte + pr) & 0xff;
      }
      currRow[i] = val;
    }
    for (let x = 0; x < width; x++) {
      const pIdx = (y * width + x) * 4;
      const cIdx = x * bytesPerPixel;
      pixels[pIdx] = currRow[cIdx];
      pixels[pIdx + 1] = currRow[cIdx + 1];
      pixels[pIdx + 2] = currRow[cIdx + 2];
      pixels[pIdx + 3] = bytesPerPixel === 4 ? currRow[cIdx + 3] : 255;
    }
    prevRow.set(currRow);
  }

  return function getPixel(x, y) {
    const idx = (y * width + x) * 4;
    return {
      r: pixels[idx],
      g: pixels[idx + 1],
      b: pixels[idx + 2],
      hex: '#' + ((1 << 24) + (pixels[idx] << 16) + (pixels[idx + 1] << 8) + pixels[idx + 2]).toString(16).slice(1)
    };
  };
}

async function main() {
  console.log('================================================================');
  console.log('=== PHASE 5A.2 STEP 1: HORIZON SEAM MEASUREMENT (BASELINE) ===');
  console.log('================================================================\n');

  const userDataDir = `/tmp/chrome-measure-5a2-${Date.now()}`;
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,720',
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  const measurements = [];

  try {
    const client = await connectCDP();

    const TIMES = [
      { name: 'dawn', hour: 6.5, label: 'Dawn (6.5h)' },
      { name: 'noon', hour: 12.0, label: 'Noon (12h)' },
      { name: 'dusk', hour: 18.2, label: 'Dusk (18.2h)' },
      { name: 'night', hour: 22.0, label: 'Night (22h)' }
    ];

    const DIRECTIONS = [
      { name: 'north', yaw: 0, label: 'North (-Z)' },
      { name: 'east', yaw: -Math.PI / 2, label: 'East (+X)' },
      { name: 'south', yaw: Math.PI, label: 'South (+Z)' },
      { name: 'west', yaw: Math.PI / 2, label: 'West (-X)' }
    ];

    for (const time of TIMES) {
      console.log(`\nNavigating to ${time.label}...`);
      await client.send('Page.navigate', {
        url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=${time.name}`
      });

      for (let i = 0; i < 60; i++) {
        const ready = await client.evalJs(
          'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.setTimeOfDay && window.__sceneCtx.scene?.fog)'
        ).catch(() => false);
        if (ready) break;
        await sleep(250);
      }

      await client.evalJs(`
        (() => {
          const btns = Array.from(document.querySelectorAll('.hud-tod-btn'));
          const targetBtn = btns.find(b => b.textContent.toLowerCase().includes('${time.name}'));
          if (targetBtn && !targetBtn.classList.contains('active')) targetBtn.click();
          window.__sceneCtx.setTimeOfDay(${time.hour});
        })()
      `);
      await sleep(400);

      await client.evalJs(`window.__sceneCtx.requestMode('fly');`);
      await sleep(200);

      // Level horizon shots at y=12 (pitch = 0)
      for (const dir of DIRECTIONS) {
        const filename = `measure-horizon-${time.name}-${dir.name}.png`;
        await client.evalJs(`
          (() => {
            const ctx = window.__sceneCtx;
            ctx.freecam.setPose(0, 12, 15, ${dir.yaw}, 0, 0);
            ctx.camera.updateMatrixWorld(true);
          })()
        `);
        await sleep(150);
        await client.screenshot(filename);

        // Decode and sample at clean x column (e.g. x=640 for E/W down avenue, x=450 for N/S between buildings)
        const sampler = decodePNG(path.resolve(process.cwd(), 'test', filename));
        const sampleX = (dir.name === 'east' || dir.name === 'west') ? 640 : 450;
        const sky = sampler(sampleX, 350); // 10px above horizon
        const ground = sampler(sampleX, 370); // 10px below horizon

        const dR = ground.r - sky.r;
        const dG = ground.g - sky.g;
        const dB = ground.b - sky.b;
        const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
        const deltaE = Math.hypot(dR, dG, dB);

        measurements.push({
          time: time.name,
          hour: time.hour,
          direction: dir.name,
          pose: 'y=12 level',
          sampleX,
          sky,
          ground,
          dR, dG, dB,
          maxDelta,
          deltaE: Number(deltaE.toFixed(1)),
          filename
        });
      }

      // Ceiling shot for Dusk West & Dawn East
      if (time.name === 'dusk') {
        const filename = `measure-ceiling-dusk-west.png`;
        await client.evalJs(`
          (() => {
            const ctx = window.__sceneCtx;
            ctx.freecam.setPose(0, 38, 15, Math.PI / 2, -0.2, 0);
            ctx.camera.updateMatrixWorld(true);
          })()
        `);
        await sleep(150);
        await client.screenshot(filename);

        const sampler = decodePNG(path.resolve(process.cwd(), 'test', filename));
        // Horizon at pitch -0.2 rad is at y = 184
        const sampleX = 640;
        const sky = sampler(sampleX, 174); // 10px above horizon
        const ground = sampler(sampleX, 194); // 10px below horizon

        const dR = ground.r - sky.r;
        const dG = ground.g - sky.g;
        const dB = ground.b - sky.b;
        const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
        const deltaE = Math.hypot(dR, dG, dB);

        measurements.push({
          time: 'dusk',
          hour: 18.2,
          direction: 'west',
          pose: 'y=38 pitch=-0.2',
          sampleX,
          sky,
          ground,
          dR, dG, dB,
          maxDelta,
          deltaE: Number(deltaE.toFixed(1)),
          filename
        });
      } else if (time.name === 'dawn') {
        const filename = `measure-ceiling-dawn-east.png`;
        await client.evalJs(`
          (() => {
            const ctx = window.__sceneCtx;
            ctx.freecam.setPose(0, 38, 15, -Math.PI / 2, -0.2, 0);
            ctx.camera.updateMatrixWorld(true);
          })()
        `);
        await sleep(150);
        await client.screenshot(filename);

        const sampler = decodePNG(path.resolve(process.cwd(), 'test', filename));
        const sampleX = 640;
        const sky = sampler(sampleX, 174);
        const ground = sampler(sampleX, 194);

        const dR = ground.r - sky.r;
        const dG = ground.g - sky.g;
        const dB = ground.b - sky.b;
        const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
        const deltaE = Math.hypot(dR, dG, dB);

        measurements.push({
          time: 'dawn',
          hour: 6.5,
          direction: 'east',
          pose: 'y=38 pitch=-0.2',
          sampleX,
          sky,
          ground,
          dR, dG, dB,
          maxDelta,
          deltaE: Number(deltaE.toFixed(1)),
          filename
        });
      }
    }

    console.log('\n================================================================');
    console.log('=== HORIZON RGB DELTA MEASUREMENT RESULTS ===');
    console.log('================================================================\n');

    console.table(
      measurements.map((m) => ({
        Time: m.time.toUpperCase(),
        Heading: m.direction.toUpperCase(),
        Pose: m.pose,
        'Sky RGB (y-10)': `RGB(${m.sky.r},${m.sky.g},${m.sky.b})`,
        'Ground RGB (y+10)': `RGB(${m.ground.r},${m.ground.g},${m.ground.b})`,
        'Δ(G-S)': `(${m.dR >= 0 ? '+' : ''}${m.dR}, ${m.dG >= 0 ? '+' : ''}${m.dG}, ${m.dB >= 0 ? '+' : ''}${m.dB})`,
        'Max |Δ|': m.maxDelta,
        'ΔE': m.deltaE
      }))
    );

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5a2_baseline_measurements.json'),
      JSON.stringify(measurements, null, 2)
    );

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error in measurement script:', err);
  process.exit(1);
});
