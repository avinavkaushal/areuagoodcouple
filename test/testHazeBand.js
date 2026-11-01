import { spawn } from 'node:child_process';
import process from 'node:process';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9406;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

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
    } catch {}
    await sleep(250);
  }
  if (!wsUrl) throw new Error('Could not find Chrome page');
  const ws = new WebSocket(wsUrl);
  let idCounter = 1;
  const pending = new Map();
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  const consoleLogs = [];
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Console.messageAdded') {
      consoleLogs.push(msg.params.message.text);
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
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
    return res.result?.value;
  }
  async function screenshot() {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    return Buffer.from(res.data, 'base64');
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Console.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { send, evalJs, screenshot, getLogs: () => consoleLogs, close: () => ws.close() };
}

function decodePNG(buf) {
  let offset = 8, width = 0, height = 0, colorType = 0;
  const idatChunks = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (type === 'IHDR') {
      width = buf.readUInt32BE(offset + 8);
      height = buf.readUInt32BE(offset + 12);
      colorType = buf[offset + 17];
    } else if (type === 'IDAT') idatChunks.push(buf.subarray(offset + 8, offset + 8 + length));
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const decompressed = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = colorType === 6 ? 4 : 3;
  const scanLen = 1 + width * bpp;
  const pixels = new Uint8Array(width * height * 3);
  const prev = new Uint8Array(width * bpp);
  const curr = new Uint8Array(width * bpp);
  for (let y = 0; y < height; y++) {
    const ro = y * scanLen;
    const filter = decompressed[ro];
    for (let i = 0; i < width * bpp; i++) {
      const byte = decompressed[ro + 1 + i];
      const a = i >= bpp ? curr[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + Math.floor((a + b) / 2)) & 0xff;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (byte + pr) & 0xff;
      }
      curr[i] = val;
    }
    for (let x = 0; x < width; x++) {
      const pIdx = (y * width + x) * 3;
      const cIdx = x * bpp;
      pixels[pIdx] = curr[cIdx];
      pixels[pIdx + 1] = curr[cIdx + 1];
      pixels[pIdx + 2] = curr[cIdx + 2];
    }
    prev.set(curr);
  }
  return {
    width, height,
    getPixel: (x, y) => {
      const idx = (y * width + x) * 3;
      return { r: pixels[idx], g: pixels[idx + 1], b: pixels[idx + 2] };
    }
  };
}

async function main() {
  const userDataDir = `/tmp/chrome-test-haze-${Date.now()}`;
  const chrome = spawn(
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

  try {
    const client = await connectCDP();
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro`
    });

    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.timeOfDay && window.__sceneCtx.hazeMesh)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }

    await client.evalJs(`window.__sceneCtx.requestMode('fly');`);
    await sleep(200);

    console.log('Testing Dusk West at y=38 pitch=-0.2...');
    await client.evalJs(`window.__sceneCtx.timeOfDay.setHour(18.2);`);
    await sleep(200);
    await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 38, 15, Math.PI / 2, -0.2, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
    await sleep(200);

    const debugInfo = await client.evalJs(`
      (() => {
        const ctx = window.__sceneCtx;
        return {
          camPos: ctx.camera.position,
          meshPos: ctx.hazeMesh.position,
          hasRed: ctx.hazeMat.fragmentShader.includes('vec4(1.0, 0.0, 0.0, 1.0)'),
          side: ctx.hazeMat.side,
          depthTest: ctx.hazeMat.depthTest,
          renderOrder: ctx.hazeMesh.renderOrder,
          visible: ctx.hazeMesh.visible
        };
      })()
    `);
    console.log('Debug info:', JSON.stringify(debugInfo, null, 2));
    console.log('Console logs:', client.getLogs());

    const bufDCW = await client.screenshot();
    const decDCW = decodePNG(bufDCW);

    console.log('Vertical scanline at x=500 for Dusk West y=38 pitch=-0.2:');
    for (let y = 200; y <= 260; y += 5) {
      const p = decDCW.getPixel(500, y);
      console.log(`  y=${y}: RGB(${p.r},${p.g},${p.b})`);
    }

    const skyDCW = decDCW.getPixel(500, 215);
    const gndDCW = decDCW.getPixel(500, 235);
    const dR = gndDCW.r - skyDCW.r;
    const dG = gndDCW.g - skyDCW.g;
    const dB = gndDCW.b - skyDCW.b;
    const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
    console.log(`Dusk West Ceiling: Sky=RGB(${skyDCW.r},${skyDCW.g},${skyDCW.b}) Gnd=RGB(${gndDCW.r},${gndDCW.g},${gndDCW.b}) => dR=${dR}, dG=${dG}, dB=${dB}, Max |Δ| = ${maxDelta}`);

  } finally {
    chrome.kill('SIGTERM');
  }
}

main().catch(e => { console.error(e); process.exit(1); });
