import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import zlib from 'node:zlib';

const DEV_PORT = 5173;
const DEBUG_PORT = 9410;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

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
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
    return res.result?.value;
  }
  async function screenshot(filename) {
    const filePath = path.resolve(process.cwd(), 'test', filename);
    const artPath = path.join(SCREENSHOT_DIR, filename);
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    fs.writeFileSync(artPath, buf);
    console.log(`  [Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return buf;
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { send, evalJs, screenshot, close: () => ws.close() };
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
    },
    pixels
  };
}

async function main() {
  console.log('================================================================');
  console.log('=== EXACT BEFORE / AFTER SAMPLING (Same Pixel Coordinates) ===');
  console.log('================================================================\n');

  const userDataDir = `/tmp/chrome-compare-${Date.now()}`;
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

  const testCases = [
    // 1. Dusk Sun West altitude sweep (y = 0.4, 3, 12, 38 pitch 0, and 38 pitch -0.2)
    { tod: 'dusk', hour: 18.2, label: 'Dusk West y=0.4', pose: [0, 0.4, 15, Math.PI / 2, 0], sampleX: 500, ySky: 355, yGnd: 365 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk West y=3',   pose: [0, 3, 15, Math.PI / 2, 0],   sampleX: 500, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk West y=12',  pose: [0, 12, 15, Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk West y=38',  pose: [0, 38, 15, Math.PI / 2, 0],  sampleX: 500, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk West y=38 pitch=-0.2', pose: [0, 38, 15, Math.PI / 2, -0.2], sampleX: 500, ySky: 220, yGnd: 230 },

    // 2. Dusk Anti-Sun East sweep
    { tod: 'dusk', hour: 18.2, label: 'Dusk East y=0.4', pose: [0, 0.4, 15, -Math.PI / 2, 0], sampleX: 640, ySky: 355, yGnd: 365 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk East y=3',   pose: [0, 3, 15, -Math.PI / 2, 0],   sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk East y=12',  pose: [0, 12, 15, -Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk East y=38',  pose: [0, 38, 15, -Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk East y=38 pitch=-0.2', pose: [0, 38, 15, -Math.PI / 2, -0.2], sampleX: 640, ySky: 220, yGnd: 230 },

    // 3. Dawn Sun East sweep
    { tod: 'dawn', hour: 6.5, label: 'Dawn East y=0.4', pose: [0, 0.4, 15, -Math.PI / 2, 0], sampleX: 640, ySky: 355, yGnd: 365 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn East y=3',   pose: [0, 3, 15, -Math.PI / 2, 0],   sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn East y=12',  pose: [0, 12, 15, -Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn East y=38',  pose: [0, 38, 15, -Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn East y=38 pitch=-0.2', pose: [0, 38, 15, -Math.PI / 2, -0.2], sampleX: 500, ySky: 220, yGnd: 230 },

    // 4. Dawn Anti-Sun West sweep
    { tod: 'dawn', hour: 6.5, label: 'Dawn West y=0.4', pose: [0, 0.4, 15, Math.PI / 2, 0], sampleX: 640, ySky: 355, yGnd: 365 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn West y=3',   pose: [0, 3, 15, Math.PI / 2, 0],   sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn West y=12',  pose: [0, 12, 15, Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn West y=38',  pose: [0, 38, 15, Math.PI / 2, 0],  sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dawn', hour: 6.5, label: 'Dawn West y=38 pitch=-0.2', pose: [0, 38, 15, Math.PI / 2, -0.2], sampleX: 640, ySky: 220, yGnd: 230 },

    // 5. Dusk level N/E/S/W at y=12
    { tod: 'dusk', hour: 18.2, label: 'Dusk Level North', pose: [0, 12, 15, 0, 0], sampleX: 450, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk Level East',  pose: [0, 12, 15, -Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk Level South', pose: [0, 12, 15, Math.PI, 0], sampleX: 450, ySky: 350, yGnd: 370 },
    { tod: 'dusk', hour: 18.2, label: 'Dusk Level West',  pose: [0, 12, 15, Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 },

    // 6. Night West at y=3
    { tod: 'night', hour: 22.0, label: 'Night West y=3', pose: [0, 3, 15, Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 },

    // 7. Noon & Night Level horizons at y=12
    { tod: 'noon', hour: 12.0, label: 'Noon Level North', pose: [0, 12, 15, 0, 0], sampleX: 450, ySky: 350, yGnd: 370 },
    { tod: 'noon', hour: 12.0, label: 'Noon Level East',  pose: [0, 12, 15, -Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'noon', hour: 12.0, label: 'Noon Level South', pose: [0, 12, 15, Math.PI, 0], sampleX: 450, ySky: 350, yGnd: 370 },
    { tod: 'noon', hour: 12.0, label: 'Noon Level West',  pose: [0, 12, 15, Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 },

    { tod: 'night', hour: 22.0, label: 'Night Level North', pose: [0, 12, 15, 0, 0], sampleX: 450, ySky: 350, yGnd: 370 },
    { tod: 'night', hour: 22.0, label: 'Night Level East',  pose: [0, 12, 15, -Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 },
    { tod: 'night', hour: 22.0, label: 'Night Level South', pose: [0, 12, 15, Math.PI, 0], sampleX: 450, ySky: 350, yGnd: 370 },
    { tod: 'night', hour: 22.0, label: 'Night Level West',  pose: [0, 12, 15, Math.PI / 2, 0], sampleX: 640, ySky: 350, yGnd: 370 }
  ];

  const results = [];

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

    for (const tc of testCases) {
      await client.evalJs(`window.__sceneCtx.timeOfDay.setHour(${tc.hour});`);
      const [x, y, z, yaw, pitch] = tc.pose;
      await client.evalJs(`
        window.__sceneCtx.freecam.setPose(${x}, ${y}, ${z}, ${yaw}, ${pitch}, 0);
        window.__sceneCtx.camera.updateMatrixWorld(true);
      `);
      await sleep(150);

      // 1. Measure BEFORE (Haze Mesh hidden)
      await client.evalJs(`window.__sceneCtx.hazeMesh.visible = false;`);
      await sleep(100);
      const bufBefore = await client.screenshot(`compare-before-${tc.label.toLowerCase().replace(/[^a-z0-9]/g, '-')}.png`);
      const decBefore = decodePNG(bufBefore);
      const skyBefore = decBefore.getPixel(tc.sampleX, tc.ySky);
      const gndBefore = decBefore.getPixel(tc.sampleX, tc.yGnd);
      const dR_b = gndBefore.r - skyBefore.r, dG_b = gndBefore.g - skyBefore.g, dB_b = gndBefore.b - skyBefore.b;
      const maxDeltaBefore = Math.max(Math.abs(dR_b), Math.abs(dG_b), Math.abs(dB_b));

      // 2. Measure AFTER (Haze Mesh visible)
      await client.evalJs(`window.__sceneCtx.hazeMesh.visible = true;`);
      await sleep(100);
      const bufAfter = await client.screenshot(`compare-after-${tc.label.toLowerCase().replace(/[^a-z0-9]/g, '-')}.png`);
      const decAfter = decodePNG(bufAfter);
      const skyAfter = decAfter.getPixel(tc.sampleX, tc.ySky);
      const gndAfter = decAfter.getPixel(tc.sampleX, tc.yGnd);
      const dR_a = gndAfter.r - skyAfter.r, dG_a = gndAfter.g - skyAfter.g, dB_a = gndAfter.b - skyAfter.b;
      const maxDeltaAfter = Math.max(Math.abs(dR_a), Math.abs(dG_a), Math.abs(dB_a));

      results.push({
        label: tc.label,
        tod: tc.tod,
        hour: tc.hour,
        sampleCoords: { sampleX: tc.sampleX, ySky: tc.ySky, yGnd: tc.yGnd },
        before: { sky: skyBefore, gnd: gndBefore, maxDelta: maxDeltaBefore, dR: dR_b, dG: dG_b, dB: dB_b },
        after: { sky: skyAfter, gnd: gndAfter, maxDelta: maxDeltaAfter, dR: dR_a, dG: dG_a, dB: dB_a }
      });

      console.log(`[${tc.label.padEnd(28)}]: (coords: X=${tc.sampleX}, SkyY=${tc.ySky}, GndY=${tc.yGnd}) | BEFORE Max|Δ| = ${String(maxDeltaBefore).padStart(3)} -> AFTER Max|Δ| = ${String(maxDeltaAfter).padStart(2)} (Target < 15)`);
    }

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5a3_exact_comparison.json'),
      JSON.stringify(results, null, 2)
    );

    console.log('\nExact before/after comparison saved to phase5a3_exact_comparison.json');

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
