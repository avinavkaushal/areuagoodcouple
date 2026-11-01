import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import zlib from 'node:zlib';

const DEV_PORT = 5173;
const DEBUG_PORT = 9402;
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

const PRESETS = [
  { slug: 'kiosk', index: 0, label: 'Dusk Kiosk & Broad Road' },
  { slug: 'couple', index: 1, label: 'Couple, Specs & Cookies' },
  { slug: 'counter', index: 2, label: 'Right Counter "ILU" & Biscuits' },
  { slug: 'street', index: 3, label: 'City Street & Avenue' },
  { slug: 'gate', index: 4, label: 'L-Counter Gate & Espresso' },
  { slug: 'cafe', index: 5, label: 'Inside Café & Menu Screens' }
];

async function main() {
  console.log('================================================================');
  console.log('=== PHASE 5A.2 CAPTURES & MEASUREMENTS ===');
  console.log('================================================================\n');

  const userDataDir = `/tmp/chrome-phase5a2-${Date.now()}`;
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

  const report = {
    horizonMeasurementsAfter: [],
    presetComparisons: []
  };

  try {
    const client = await connectCDP();

    // -------------------------------------------------------------
    // PART 1: DUSK CAPTURES (y=12 N/E/S/W, Ceiling West, Low y=3 West)
    // -------------------------------------------------------------
    console.log('\n--- PART 1: DUSK HORIZON CAPTURES ---');
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=dusk`
    });
    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.setTimeOfDay && window.__sceneCtx.scene?.fog)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }
    await client.evalJs(`window.__sceneCtx.setTimeOfDay(18.2); window.__sceneCtx.requestMode('fly');`);
    await sleep(300);

    const DIRECTIONS = [
      { name: 'north', yaw: 0, label: 'North (-Z)' },
      { name: 'east', yaw: -Math.PI / 2, label: 'East (+X)' },
      { name: 'south', yaw: Math.PI, label: 'South (+Z)' },
      { name: 'west', yaw: Math.PI / 2, label: 'West (-X)' }
    ];

    for (const dir of DIRECTIONS) {
      const filename = `dusk-horizon-${dir.name}-5a2.png`;
      await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 12, 15, ${dir.yaw}, 0, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
      await sleep(150);
      const buf = await client.screenshot(filename);
      const decoded = decodePNG(buf);
      const sampleX = (dir.name === 'east' || dir.name === 'west') ? 640 : 450;
      const sky = decoded.getPixel(sampleX, 350);
      const gnd = decoded.getPixel(sampleX, 370);
      const dR = gnd.r - sky.r, dG = gnd.g - sky.g, dB = gnd.b - sky.b;
      const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
      report.horizonMeasurementsAfter.push({
        time: 'dusk', dir: dir.name, pose: 'y=12 level', sampleX, sky, gnd, dR, dG, dB, maxDelta, filename
      });
      console.log(`  Dusk Level ${dir.name.toUpperCase().padEnd(5)}: Sky=RGB(${sky.r},${sky.g},${sky.b}) Gnd=RGB(${gnd.r},${gnd.g},${gnd.b}) | Max |Δ| = ${maxDelta}`);
    }

    // Ceiling West at Dusk
    const duskCeilFilename = `dusk-ceiling-west-5a2.png`;
    await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 38, 15, Math.PI / 2, -0.2, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
    await sleep(150);
    const bufDuskCeil = await client.screenshot(duskCeilFilename);
    const decDuskCeil = decodePNG(bufDuskCeil);
    const skyDC = decDuskCeil.getPixel(500, 220);
    const gndDC = decDuskCeil.getPixel(500, 230);
    const dRDC = gndDC.r - skyDC.r, dGDC = gndDC.g - skyDC.g, dBDC = gndDC.b - skyDC.b;
    const maxDeltaDC = Math.max(Math.abs(dRDC), Math.abs(dGDC), Math.abs(dBDC));
    report.horizonMeasurementsAfter.push({
      time: 'dusk', dir: 'west', pose: 'y=38 pitch=-0.2', sampleX: 500, sky: skyDC, gnd: gndDC, dR: dRDC, dG: dGDC, dB: dBDC, maxDelta: maxDeltaDC, filename: duskCeilFilename
    });
    console.log(`  Dusk Ceiling WEST : Sky=RGB(${skyDC.r},${skyDC.g},${skyDC.b}) Gnd=RGB(${gndDC.r},${gndDC.g},${gndDC.b}) | Max |Δ| = ${maxDeltaDC}`);

    // Low y=3 West at Dusk
    const duskLowFilename = `low-y3-west-dusk-5a2.png`;
    await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 3, 15, Math.PI / 2, 0, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
    await sleep(150);
    await client.screenshot(duskLowFilename);

    // -------------------------------------------------------------
    // PART 2: DAWN CAPTURES (y=12 N/E/S/W, Ceiling East)
    // -------------------------------------------------------------
    console.log('\n--- PART 2: DAWN HORIZON CAPTURES ---');
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=dawn`
    });
    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.setTimeOfDay && window.__sceneCtx.scene?.fog)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }
    await client.evalJs(`window.__sceneCtx.setTimeOfDay(6.5); window.__sceneCtx.requestMode('fly');`);
    await sleep(300);

    for (const dir of DIRECTIONS) {
      const filename = `dawn-horizon-${dir.name}-5a2.png`;
      await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 12, 15, ${dir.yaw}, 0, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
      await sleep(150);
      const buf = await client.screenshot(filename);
      const decoded = decodePNG(buf);
      const sampleX = (dir.name === 'east' || dir.name === 'west') ? 640 : 450;
      const sky = decoded.getPixel(sampleX, 350);
      const gnd = decoded.getPixel(sampleX, 370);
      const dR = gnd.r - sky.r, dG = gnd.g - sky.g, dB = gnd.b - sky.b;
      const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
      report.horizonMeasurementsAfter.push({
        time: 'dawn', dir: dir.name, pose: 'y=12 level', sampleX, sky, gnd, dR, dG, dB, maxDelta, filename
      });
      console.log(`  Dawn Level ${dir.name.toUpperCase().padEnd(5)}: Sky=RGB(${sky.r},${sky.g},${sky.b}) Gnd=RGB(${gnd.r},${gnd.g},${gnd.b}) | Max |Δ| = ${maxDelta}`);
    }

    // Ceiling East at Dawn
    const dawnCeilFilename = `dawn-ceiling-east-5a2.png`;
    await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 38, 15, -Math.PI / 2, -0.2, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
    await sleep(150);
    const bufDawnCeil = await client.screenshot(dawnCeilFilename);
    const decDawnCeil = decodePNG(bufDawnCeil);
    const skyDawnC = decDawnCeil.getPixel(500, 220);
    const gndDawnC = decDawnCeil.getPixel(500, 230);
    const dRDawnC = gndDawnC.r - skyDawnC.r, dGDawnC = gndDawnC.g - skyDawnC.g, dBDawnC = gndDawnC.b - skyDawnC.b;
    const maxDeltaDawnC = Math.max(Math.abs(dRDawnC), Math.abs(dGDawnC), Math.abs(dBDawnC));
    report.horizonMeasurementsAfter.push({
      time: 'dawn', dir: 'east', pose: 'y=38 pitch=-0.2', sampleX: 500, sky: skyDawnC, gnd: gndDawnC, dR: dRDawnC, dG: dGDawnC, dB: dBDawnC, maxDelta: maxDeltaDawnC, filename: dawnCeilFilename
    });
    console.log(`  Dawn Ceiling EAST : Sky=RGB(${skyDawnC.r},${skyDawnC.g},${skyDawnC.b}) Gnd=RGB(${gndDawnC.r},${gndDawnC.g},${gndDawnC.b}) | Max |Δ| = ${maxDeltaDawnC}`);

    // -------------------------------------------------------------
    // PART 3: NIGHT LOW SHOT (y=3 West)
    // -------------------------------------------------------------
    console.log('\n--- PART 3: NIGHT LOW SHOT ---');
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=night`
    });
    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.setTimeOfDay && window.__sceneCtx.scene?.fog)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }
    await client.evalJs(`window.__sceneCtx.setTimeOfDay(22); window.__sceneCtx.requestMode('fly');`);
    await sleep(300);
    const nightLowFilename = `low-y3-west-night-5a2.png`;
    await client.evalJs(`window.__sceneCtx.freecam.setPose(0, 3, 15, Math.PI / 2, 0, 0); window.__sceneCtx.camera.updateMatrixWorld(true);`);
    await sleep(150);
    await client.screenshot(nightLowFilename);

    // -------------------------------------------------------------
    // PART 4: 6 PRESETS AT DAWN AND DUSK
    // -------------------------------------------------------------
    console.log('\n--- PART 4: PRESETS AT DUSK & DAWN ---');
    for (const tod of ['dusk', 'dawn']) {
      await client.send('Page.navigate', {
        url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=${tod}`
      });
      for (let i = 0; i < 60; i++) {
        const ready = await client.evalJs(
          'Boolean(window.__sceneCtx && window.__sceneCtx.btnOrbit && window.__sceneCtx.setTimeOfDay)'
        ).catch(() => false);
        if (ready) break;
        await sleep(250);
      }
      await client.evalJs(`window.__sceneCtx.setTimeOfDay(${tod === 'dusk' ? 18.2 : 6.5});`);
      await sleep(300);

      for (const p of PRESETS) {
        const shotName = `preset-${p.slug}-${tod}-5a2.png`;
        if (p.index > 0) {
          await client.evalJs(`window.__sceneCtx.goToPreset(window.__sceneCtx.camPresets[${p.index}]);`);
          await sleep(1200);
        } else {
          await sleep(500);
        }
        const curBuf = await client.screenshot(shotName);
        const baseBuf = fs.readFileSync(`test/baseline-${p.slug}-${tod}.png`);
        const curPx = decodePNG(curBuf).pixels;
        const basePx = decodePNG(baseBuf).pixels;

        let maxDiff = 0;
        let diffCount = 0;
        for (let i = 0; i < curPx.length; i++) {
          const d = Math.abs(curPx[i] - basePx[i]);
          if (d > maxDiff) maxDiff = d;
          if (d > 5) diffCount++;
        }
        const pctDiff = ((diffCount / curPx.length) * 100).toFixed(2);
        report.presetComparisons.push({ tod, preset: p.slug, maxDiff, pctDiff, filename: shotName });
        console.log(`  Preset [${p.slug} ${tod}]: Max |Δ| = ${maxDiff}, pixels with Δ>5 = ${pctDiff}%`);
      }
    }

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5a2_captures_report.json'),
      JSON.stringify(report, null, 2)
    );
    console.log('\nAll captures & measurements completed successfully.');

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch(err => { console.error(err); process.exit(1); });
