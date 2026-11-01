import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import zlib from 'node:zlib';

const DEV_PORT = 5173;
const DEBUG_PORT = 9408;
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
  console.log('=== PHASE 5A.3 HORIZON HAZE BAND VERIFICATION ===');
  console.log('================================================================\n');

  const userDataDir = `/tmp/chrome-phase5a3-${Date.now()}`;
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
    seamMeasurements: [],
    levelHorizons: [],
    nearFieldPresetRegressions: [],
    performance: {}
  };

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

    // -------------------------------------------------------------
    // PART 1: DUSK & DAWN SUN-FACING AND ANTI-SUN SEAM MEASUREMENTS
    // y = 0.4, 3, 12, 38 (pitch 0 and pitch -0.2 rad at 38)
    // -------------------------------------------------------------
    console.log('\n--- PART 1: DUSK & DAWN SEAM STEP MEASUREMENTS ---');

    // Camera focal length for FOV 45 at 720p: f = 360 / tan(22.5 deg) = 869.05 px
    function getSeamY(camY, pitchRad) {
      const seamElev = -Math.atan((camY + 0.25) / 850.0);
      const deltaTheta = seamElev - pitchRad;
      return Math.round(360 - 869.05 * Math.tan(deltaTheta));
    }

    const TEST_CONDITIONS = [
      // Dusk (18.2h): Sun is West/SW (yaw = PI/2), Anti-Sun is East/NE (yaw = -PI/2)
      { tod: 'dusk', hour: 18.2, dirName: 'Sun (West)', yaw: Math.PI / 2, sampleX: 500, heights: [
        { y: 0.4, pitch: 0 },
        { y: 3.0, pitch: 0 },
        { y: 12.0, pitch: 0 },
        { y: 38.0, pitch: 0 },
        { y: 38.0, pitch: -0.2 }
      ]},
      { tod: 'dusk', hour: 18.2, dirName: 'Anti-Sun (East)', yaw: -Math.PI / 2, sampleX: 640, heights: [
        { y: 0.4, pitch: 0 },
        { y: 3.0, pitch: 0 },
        { y: 12.0, pitch: 0 },
        { y: 38.0, pitch: 0 },
        { y: 38.0, pitch: -0.2 }
      ]},
      // Dawn (6.5h): Sun is East/SE (yaw = -PI/2), Anti-Sun is West/NW (yaw = PI/2)
      { tod: 'dawn', hour: 6.5, dirName: 'Sun (East)', yaw: -Math.PI / 2, sampleX: 500, heights: [
        { y: 0.4, pitch: 0 },
        { y: 3.0, pitch: 0 },
        { y: 12.0, pitch: 0 },
        { y: 38.0, pitch: 0 },
        { y: 38.0, pitch: -0.2 }
      ]},
      { tod: 'dawn', hour: 6.5, dirName: 'Anti-Sun (West)', yaw: Math.PI / 2, sampleX: 640, heights: [
        { y: 0.4, pitch: 0 },
        { y: 3.0, pitch: 0 },
        { y: 12.0, pitch: 0 },
        { y: 38.0, pitch: 0 },
        { y: 38.0, pitch: -0.2 }
      ]}
    ];

    for (const cond of TEST_CONDITIONS) {
      await client.evalJs(`window.__sceneCtx.timeOfDay.setHour(${cond.hour});`);
      await sleep(150);

      for (const h of cond.heights) {
        const poseLabel = `y=${h.y}${h.pitch !== 0 ? ` p=${h.pitch}` : ' p=0'}`;
        const shotSlug = `${cond.tod}-${cond.dirName.toLowerCase().replace(/[^a-z]/g, '')}-${h.y}${h.pitch !== 0 ? '-p02' : ''}-5a3.png`;

        await client.evalJs(`
          window.__sceneCtx.freecam.setPose(0, ${h.y}, 15, ${cond.yaw}, ${h.pitch}, 0);
          window.__sceneCtx.camera.updateMatrixWorld(true);
        `);
        await sleep(150);
        const buf = await client.screenshot(shotSlug);
        const dec = decodePNG(buf);

        const seamY = getSeamY(h.y, h.pitch);
        const ySky = seamY - 10;
        const yGnd = seamY + 10;

        const sky = dec.getPixel(cond.sampleX, ySky);
        const gnd = dec.getPixel(cond.sampleX, yGnd);
        const dR = gnd.r - sky.r;
        const dG = gnd.g - sky.g;
        const dB = gnd.b - sky.b;
        const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));

        // Measure vertical transition height where gradient changes
        let transitionHeight = 0;
        for (let y = Math.max(0, seamY - 80); y <= Math.min(719, seamY + 80); y++) {
          const p1 = dec.getPixel(cond.sampleX, y);
          const p2 = dec.getPixel(cond.sampleX, y + 1);
          if (Math.abs(p1.r - p2.r) > 0 || Math.abs(p1.g - p2.g) > 0 || Math.abs(p1.b - p2.b) > 0) {
            transitionHeight++;
          }
        }

        report.seamMeasurements.push({
          tod: cond.tod,
          dir: cond.dirName,
          camY: h.y,
          pitch: h.pitch,
          seamY,
          sampleCoords: { sampleX: cond.sampleX, ySky, yGnd },
          sky,
          gnd,
          delta: { dR, dG, dB, maxDelta },
          transitionHeight,
          filename: shotSlug
        });

        console.log(`  [${cond.tod.toUpperCase()} ${cond.dirName} ${poseLabel}]: SeamY=${seamY} (SkyY=${ySky}, GndY=${yGnd}) | Sky=RGB(${sky.r},${sky.g},${sky.b}) Gnd=RGB(${gnd.r},${gnd.g},${gnd.b}) | Max |Δ| = ${maxDelta} (Target < 15) | TransHeight = ${transitionHeight}px (Target >= 40px)`);
      }
    }

    // -------------------------------------------------------------
    // PART 2: LEVEL HORIZONS SWEEP (Dusk, Noon, Night at y=12 N/E/S/W) + Low Night West (y=3)
    // -------------------------------------------------------------
    console.log('\n--- PART 2: LEVEL HORIZONS (y=12 N/E/S/W & Night y=3) ---');
    const LEVEL_TIMES = [
      { name: 'dusk', hour: 18.2 },
      { name: 'noon', hour: 12.0 },
      { name: 'night', hour: 22.0 }
    ];

    const DIRECTIONS = [
      { name: 'north', yaw: 0, sampleX: 450 },
      { name: 'east', yaw: -Math.PI / 2, sampleX: 640 },
      { name: 'south', yaw: Math.PI, sampleX: 450 },
      { name: 'west', yaw: Math.PI / 2, sampleX: 500 }
    ];

    for (const lt of LEVEL_TIMES) {
      await client.evalJs(`window.__sceneCtx.timeOfDay.setHour(${lt.hour});`);
      await sleep(150);

      for (const dir of DIRECTIONS) {
        const shotSlug = `${lt.name}-horizon-${dir.name}-5a3.png`;
        await client.evalJs(`
          window.__sceneCtx.freecam.setPose(0, 12, 15, ${dir.yaw}, 0, 0);
          window.__sceneCtx.camera.updateMatrixWorld(true);
        `);
        await sleep(150);
        const buf = await client.screenshot(shotSlug);
        const dec = decodePNG(buf);

        const seamY = getSeamY(12, 0);
        const ySky = seamY - 10;
        const yGnd = seamY + 10;
        const sky = dec.getPixel(dir.sampleX, ySky);
        const gnd = dec.getPixel(dir.sampleX, yGnd);
        const dR = gnd.r - sky.r, dG = gnd.g - sky.g, dB = gnd.b - sky.b;
        const maxDelta = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));

        report.levelHorizons.push({
          tod: lt.name,
          dir: dir.name,
          seamY,
          sampleCoords: { sampleX: dir.sampleX, ySky, yGnd },
          sky, gnd,
          delta: { dR, dG, dB, maxDelta },
          filename: shotSlug
        });
        console.log(`  [Level ${lt.name.toUpperCase()} ${dir.name.padEnd(5)}]: Sky=RGB(${sky.r},${sky.g},${sky.b}) Gnd=RGB(${gnd.r},${gnd.g},${gnd.b}) | Max |Δ| = ${maxDelta}`);
      }
    }

    // Low Night West shot at y=3
    const nightLowSlug = `low-y3-west-night-5a3.png`;
    await client.evalJs(`
      window.__sceneCtx.timeOfDay.setHour(22.0);
      window.__sceneCtx.freecam.setPose(0, 3, 15, Math.PI / 2, 0, 0);
      window.__sceneCtx.camera.updateMatrixWorld(true);
    `);
    await sleep(150);
    const bufNightLow = await client.screenshot(nightLowSlug);
    const decNightLow = decodePNG(bufNightLow);
    const seamYNL = getSeamY(3, 0);
    const skyNL = decNightLow.getPixel(500, seamYNL - 10);
    const gndNL = decNightLow.getPixel(500, seamYNL + 10);
    const dRNL = gndNL.r - skyNL.r, dGNL = gndNL.g - skyNL.g, dBNL = gndNL.b - skyNL.b;
    const maxDeltaNL = Math.max(Math.abs(dRNL), Math.abs(dGNL), Math.abs(dBNL));
    report.levelHorizons.push({
      tod: 'night',
      dir: 'west-low-y3',
      seamY: seamYNL,
      sampleCoords: { sampleX: 500, ySky: seamYNL - 10, yGnd: seamYNL + 10 },
      sky: skyNL, gnd: gndNL,
      delta: { dR: dRNL, dG: dGNL, dB: dBNL, maxDelta: maxDeltaNL },
      filename: nightLowSlug
    });
    console.log(`  [Low Night West y=3]: Sky=RGB(${skyNL.r},${skyNL.g},${skyNL.b}) Gnd=RGB(${gndNL.r},${gndNL.g},${gndNL.b}) | Max |Δ| = ${maxDeltaNL}`);

    // -------------------------------------------------------------
    // PART 3: 6 PRESETS x 4 TIMES OF DAY (NEAR FIELD DELTA OVER LOWER 70% OF FRAME)
    // -------------------------------------------------------------
    console.log('\n--- PART 3: 6 PRESETS x 4 TIMES OF DAY REGRESSION TESTS ---');
    const ALL_TOD = [
      { name: 'dawn', hour: 6.5 },
      { name: 'noon', hour: 12.0 },
      { name: 'dusk', hour: 18.2 },
      { name: 'night', hour: 22.0 }
    ];

    for (const t of ALL_TOD) {
      await client.send('Page.navigate', {
        url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=${t.name}`
      });
      for (let i = 0; i < 60; i++) {
        const ready = await client.evalJs(
          'Boolean(window.__sceneCtx && window.__sceneCtx.btnOrbit && window.__sceneCtx.timeOfDay)'
        ).catch(() => false);
        if (ready) break;
        await sleep(250);
      }
      await client.evalJs(`window.__sceneCtx.timeOfDay.setHour(${t.hour});`);
      await sleep(200);

      for (const p of PRESETS) {
        const shotSlug = `preset-${p.slug}-${t.name}-5a3.png`;
        if (p.index > 0) {
          await client.evalJs(`window.__sceneCtx.goToPreset(window.__sceneCtx.camPresets[${p.index}]);`);
          await sleep(1200);
        } else {
          await sleep(500);
        }

        const curBuf = await client.screenshot(shotSlug);
        const curPx = decodePNG(curBuf);

        // Compare against baseline
        const baseFilename = `test/baseline-${p.slug}-${t.name}.png`;
        if (fs.existsSync(baseFilename)) {
          const basePx = decodePNG(fs.readFileSync(baseFilename));
          // Near field: lower 70% of the frame (y >= 0.30 * 720 = 216)
          let nearMaxDiff = 0;
          let nearDiffCount = 0;
          let totalNearPixels = 0;

          for (let y = 216; y < 720; y++) {
            for (let x = 0; x < 1280; x++) {
              totalNearPixels++;
              const c = curPx.getPixel(x, y);
              const b = basePx.getPixel(x, y);
              const diffR = Math.abs(c.r - b.r);
              const diffG = Math.abs(c.g - b.g);
              const diffB = Math.abs(c.b - b.b);
              const m = Math.max(diffR, diffG, diffB);
              if (m > nearMaxDiff) nearMaxDiff = m;
              if (m > 5) nearDiffCount++;
            }
          }
          const nearDiffPct = ((nearDiffCount / totalNearPixels) * 100).toFixed(2);
          report.nearFieldPresetRegressions.push({
            preset: p.slug,
            tod: t.name,
            nearMaxDiff,
            nearDiffPct,
            filename: shotSlug
          });
          console.log(`  Preset [${p.slug} ${t.name}]: Near-field (lower 70%) Max |Δ| = ${nearMaxDiff}, pixels with Δ>5 = ${nearDiffPct}%`);
        }
      }
    }

    // -------------------------------------------------------------
    // PART 4: PERFORMANCE METRICS (Draw calls, Triangles, Frame CPU ms)
    // -------------------------------------------------------------
    console.log('\n--- PART 4: PERFORMANCE BENCHMARK ---');
    const perf = await client.evalJs(`
      (async () => {
        const ctx = window.__sceneCtx;
        const renderer = ctx.renderer;

        // Count calls & triangles
        const baseCalls = ctx.sceneInfo ? ctx.sceneInfo.calls : renderer.info.render.calls;
        const triangles = renderer.info.render.triangles;

        // Measure frame CPU times in Orbit mode (idle)
        const orbitSamples = [];
        for (let i = 0; i < 30; i++) {
          const t0 = performance.now();
          await new Promise(r => requestAnimationFrame(r));
          orbitSamples.push(performance.now() - t0);
        }
        const orbitCpuAvg = orbitSamples.slice(5).reduce((a, b) => a + b, 0) / (orbitSamples.length - 5);

        // Measure frame CPU times in Fly mode (moving)
        ctx.requestMode('fly');
        const flySamples = [];
        for (let i = 0; i < 30; i++) {
          const t0 = performance.now();
          ctx.freecam.setPose(Math.sin(i * 0.1) * 10, 15, Math.cos(i * 0.1) * 10, i * 0.05, 0, 0);
          await new Promise(r => requestAnimationFrame(r));
          flySamples.push(performance.now() - t0);
        }
        const flyCpuAvg = flySamples.slice(5).reduce((a, b) => a + b, 0) / (flySamples.length - 5);

        return {
          drawCalls: baseCalls,
          triangles,
          orbitCpuAvgMs: Number(orbitCpuAvg.toFixed(2)),
          flyCpuAvgMs: Number(flyCpuAvg.toFixed(2))
        };
      })()
    `);
    report.performance = perf;
    console.log('Performance Benchmark Results:', JSON.stringify(perf, null, 2));

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5a3_verification_report.json'),
      JSON.stringify(report, null, 2)
    );
    console.log('\nAll Phase 5A.3 verifications and measurements completed successfully.');

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
