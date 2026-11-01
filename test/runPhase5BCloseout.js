import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const DEV_PORT = 5173;
const DEBUG_PORT = 9435;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CAPTURES_DIR = path.resolve(process.cwd(), 'test/phase5b-captures');
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/0c9a4bcb-100a-4568-87b8-ba8dd60dcca5';
const ARTIFACT_CAPTURES_DIR = path.join(ARTIFACT_DIR, 'phase5b-captures');

fs.mkdirSync(CAPTURES_DIR, { recursive: true });
fs.mkdirSync(ARTIFACT_CAPTURES_DIR, { recursive: true });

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
    const filePath = path.join(CAPTURES_DIR, filename);
    const artPath = path.join(ARTIFACT_CAPTURES_DIR, filename);
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(filePath, buf);
    fs.writeFileSync(artPath, buf);
    console.log(`    [Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return buf;
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { send, evalJs, screenshot, close: () => ws.close() };
}

async function collectStateMetrics(client, suffix) {
  console.log(`\n--- Collecting Metrics for [${suffix.toUpperCase()}] ---`);

  // 1. Static Scene Geometry Total & Shadow-Pass-Off Render Triangles
  const triData = await client.evalJs(`
    (() => {
      const ctx = window.__sceneCtx;
      const scene = ctx.scene;
      const renderer = ctx.renderer;
      const camera = ctx.camera;

      let totalGeomTriangles = 0;
      let totalMeshes = 0;
      let foliageMesh = null;
      let horizonTreesMesh = null;

      scene.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          totalMeshes++;
          const geo = obj.geometry;
          const tris = geo.index
            ? (geo.index.count / 3)
            : (geo.attributes.position ? geo.attributes.position.count / 3 : 0);
          const instances = obj.isInstancedMesh ? obj.count : 1;
          totalGeomTriangles += tris * instances;

          if (obj.isInstancedMesh && obj.material && obj.material.alphaTest === 0.38) {
            foliageMesh = obj;
          }
          if (obj.isInstancedMesh && obj.geometry && obj.geometry.type === 'DodecahedronGeometry') {
            horizonTreesMesh = obj;
          }
        }
      });

      // Render with shadow pass OFF
      const prevShadow = renderer.shadowMap.enabled;
      renderer.shadowMap.enabled = false;
      renderer.info.autoReset = false;
      renderer.info.reset();
      renderer.render(scene, camera);
      const singlePassRenderTriangles = renderer.info.render.triangles;
      renderer.shadowMap.enabled = prevShadow;

      return {
        totalGeomTriangles,
        singlePassRenderTriangles,
        totalMeshes,
        foliageCount: foliageMesh ? foliageMesh.count : 0,
        foliageCardsPerSprig: foliageMesh && foliageMesh.geometry ? (foliageMesh.geometry.attributes.position.count / 4) : 0,
        horizonTreesPresent: Boolean(horizonTreesMesh)
      };
    })()
  `);
  console.log('Geometry & Triangle metrics:', JSON.stringify(triData, null, 2));

  // 2. Warm-up and measure Frame CPU ms in Orbit Idle (5 s warm-up)
  console.log('  Running 5 s warm-up for Orbit Idle...');
  const orbitPerf = await client.evalJs(`
    (async () => {
      const ctx = window.__sceneCtx;
      ctx.requestMode('orbit');
      const start = performance.now();
      while (performance.now() - start < 5000) {
        await new Promise(r => requestAnimationFrame(r));
      }
      const samples = [];
      for (let i = 0; i < 60; i++) {
        await new Promise(r => requestAnimationFrame(r));
        if (ctx.pacing?.getFrameCpuMs) samples.push(ctx.pacing.getFrameCpuMs());
      }
      const avg = samples.slice(10).reduce((a, b) => a + b, 0) / (samples.length - 10);
      return {
        orbitIdleCpuMs: Number(avg.toFixed(2)),
        sampleCount: samples.length
      };
    })()
  `);
  console.log('Orbit Idle CPU ms (after 5s warm-up):', orbitPerf.orbitIdleCpuMs);

  // 3. Warm-up and measure Frame CPU ms in Fly Moving (5 s warm-up)
  console.log('  Running 5 s warm-up for Fly Moving...');
  const flyPerf = await client.evalJs(`
    (async () => {
      const ctx = window.__sceneCtx;
      ctx.requestMode('fly');
      const start = performance.now();
      let step = 0;
      while (performance.now() - start < 5000) {
        step++;
        ctx.freecam.setPose(Math.sin(step * 0.05) * 15, 12, Math.cos(step * 0.05) * 15, step * 0.02, 0, 0);
        await new Promise(r => requestAnimationFrame(r));
      }
      const samples = [];
      for (let i = 0; i < 60; i++) {
        step++;
        ctx.freecam.setPose(Math.sin(step * 0.05) * 15, 12, Math.cos(step * 0.05) * 15, step * 0.02, 0, 0);
        await new Promise(r => requestAnimationFrame(r));
        if (ctx.pacing?.getFrameCpuMs) samples.push(ctx.pacing.getFrameCpuMs());
      }
      const avg = samples.slice(10).reduce((a, b) => a + b, 0) / (samples.length - 10);
      return {
        flyMovingCpuMs: Number(avg.toFixed(2)),
        sampleCount: samples.length
      };
    })()
  `);
  console.log('Fly Moving CPU ms (after 5s warm-up):', flyPerf.flyMovingCpuMs);

  // 4. Oblique Crown Luminance Measurement (from 25m at 45 deg)
  console.log('  Measuring crown top vs side card luminance...');
  const lumData = await client.evalJs(`
    (async () => {
      const ctx = window.__sceneCtx;
      const THREE = ctx.THREE;
      const renderer = ctx.renderer;
      const scene = ctx.scene;
      const camera = ctx.camera;

      ctx.requestMode('fly');
      ctx.timeOfDay.setHour(12);
      if (typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12);
      ctx.freecam.setPose(8.2, 4.5 + 17.68, 3.8 + 17.68, 0, -0.7854, 0);

      // Allow 10 frames to settle
      for (let i = 0; i < 10; i++) {
        await new Promise(r => requestAnimationFrame(r));
      }

      let foliageMesh = null;
      scene.traverse((o) => {
        if (o.isInstancedMesh && o.material && o.material.alphaTest === 0.38) {
          foliageMesh = o;
        }
      });

      if (!foliageMesh) return { error: 'foliageMesh not found' };

      const geo = foliageMesh.geometry;
      const vertexCount = geo.attributes.position.count;
      const hasTopCard = vertexCount >= 16; // 4 cards

      const cardType = new Float32Array(vertexCount);
      for (let i = 0; i < vertexCount; i++) {
        if (hasTopCard) {
          cardType[i] = (i >= 12) ? 1.0 : 0.0;
        } else {
          cardType[i] = (i >= 8) ? 1.0 : 0.0;
        }
      }
      geo.setAttribute('cardType', new THREE.BufferAttribute(cardType, 1));

      const width = renderer.domElement.width;
      const height = renderer.domElement.height;
      const rtBeauty = new THREE.WebGLRenderTarget(width, height, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        colorSpace: THREE.SRGBColorSpace
      });
      const rtMask = new THREE.WebGLRenderTarget(width, height, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType
      });

      renderer.setRenderTarget(rtBeauty);
      renderer.render(scene, camera);

      const maskMat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: foliageMesh.material.map }
        },
        vertexShader: \`
          attribute float cardType;
          varying vec2 vUv;
          varying float vCardType;
          void main() {
            vUv = uv;
            vCardType = cardType;
            #ifdef USE_INSTANCING
            vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
            #else
            vec4 worldPos = modelMatrix * vec4(position, 1.0);
            #endif
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        \`,
        fragmentShader: \`
          uniform sampler2D uMap;
          varying vec2 vUv;
          varying float vCardType;
          void main() {
            vec4 tex = texture2D(uMap, vUv);
            if (tex.a < 0.38) discard;
            if (vCardType > 0.5) {
              gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); // Top -> Red
            } else {
              gl_FragColor = vec4(0.0, 0.0, 1.0, 1.0); // Side -> Blue
            }
          }
        \`,
        side: THREE.DoubleSide
      });

      const origMat = foliageMesh.material;
      foliageMesh.material = maskMat;
      renderer.setRenderTarget(rtMask);
      renderer.setClearColor(0x000000, 0.0);
      renderer.clear();
      renderer.render(scene, camera);

      foliageMesh.material = origMat;
      renderer.setRenderTarget(null);

      const beautyBuf = new Uint8Array(width * height * 4);
      const maskBuf = new Uint8Array(width * height * 4);
      renderer.readRenderTargetPixels(rtBeauty, 0, 0, width, height, beautyBuf);
      renderer.readRenderTargetPixels(rtMask, 0, 0, width, height, maskBuf);

      rtBeauty.dispose();
      rtMask.dispose();
      maskMat.dispose();

      const crownCenter = new THREE.Vector3(8.2, 4.5, 3.8).project(camera);
      const pxCenter = Math.round((crownCenter.x * 0.5 + 0.5) * width);
      const pyCenter = Math.round((crownCenter.y * 0.5 + 0.5) * height);

      const rPx = 180;
      let topCount = 0;
      let sideCount = 0;
      let topLumSum = 0;
      let sideLumSum = 0;

      for (let py = Math.max(0, pyCenter - rPx); py < Math.min(height, pyCenter + rPx); py++) {
        for (let px = Math.max(0, pxCenter - rPx); px < Math.min(width, pxCenter + rPx); px++) {
          const idx = (py * width + px) * 4;
          const mr = maskBuf[idx];
          const mb = maskBuf[idx + 2];

          const isTop = mr > 128 && mb < 64;
          const isSide = mb > 128 && mr < 64;

          if (isTop || isSide) {
            const br = beautyBuf[idx] / 255.0;
            const bg = beautyBuf[idx + 1] / 255.0;
            const bb = beautyBuf[idx + 2] / 255.0;
            const lum = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;

            if (isTop) {
              topCount++;
              topLumSum += lum;
            } else if (isSide) {
              sideCount++;
              sideLumSum += lum;
            }
          }
        }
      }

      const meanTopLum = topCount > 0 ? topLumSum / topCount : 0;
      const meanSideLum = sideCount > 0 ? sideLumSum / sideCount : 0;
      const diffPercent = meanSideLum > 0 ? ((meanTopLum - meanSideLum) / meanSideLum) * 100 : 0;

      return {
        hasTopCard,
        topPixelCount: topCount,
        sidePixelCount: sideCount,
        meanTopLum: Number(meanTopLum.toFixed(4)),
        meanSideLum: Number(meanSideLum.toFixed(4)),
        diffPercent: Number(diffPercent.toFixed(2)),
        ratio: Number((meanSideLum > 0 ? meanTopLum / meanSideLum : 1.0).toFixed(4))
      };
    })()
  `);
  console.log('Crown Luminance Metrics:', lumData);

  // 5. Capture the 7 Required Screenshots
  console.log(`\n  Capturing the 7 [${suffix.toUpperCase()}] screenshots...`);

  // a. Park trees from gate looking in (noon)
  await client.evalJs(`
    window.__sceneCtx.requestMode('fly');
    window.__sceneCtx.timeOfDay.setHour(12);
    if (typeof window.__sceneCtx.setTimeOfDay === 'function') window.__sceneCtx.setTimeOfDay(12);
    window.__sceneCtx.freecam.setPose(20.5, 1.8, 29.5, -2.736, 0.061, 0);
  `);
  await sleep(600);
  await client.screenshot(`park-gate-noon-${suffix}.png`);

  // b. From fountain plaza looking at gazebo and the two back trees (noon)
  await client.evalJs(`
    window.__sceneCtx.freecam.setPose(30.0, 1.8, 38.0, 2.356, 0.098, 0);
  `);
  await sleep(600);
  await client.screenshot(`fountain-plaza-noon-${suffix}.png`);

  // c. Over playground looking at swing/slide with the east tree (noon)
  await client.evalJs(`
    window.__sceneCtx.freecam.setPose(31.0, 3.0, 41.5, -1.00, -0.06, 0);
  `);
  await sleep(600);
  await client.screenshot(`playground-east-tree-noon-${suffix}.png`);

  // d1. Dusk street preset
  await client.evalJs(`
    window.__sceneCtx.requestMode('orbit');
    window.__sceneCtx.timeOfDay.setHour(18.2);
    if (typeof window.__sceneCtx.setTimeOfDay === 'function') window.__sceneCtx.setTimeOfDay(18.2);
    if (window.__sceneCtx.goToPreset && window.__sceneCtx.camPresets) {
      window.__sceneCtx.goToPreset(window.__sceneCtx.camPresets[3]);
    }
  `);
  await sleep(1200);
  await client.screenshot(`street-preset-dusk-${suffix}.png`);

  // d2. Dusk far avenue in fly mode at y = 12 looking east
  await client.evalJs(`
    window.__sceneCtx.requestMode('fly');
    window.__sceneCtx.timeOfDay.setHour(18.2);
    if (typeof window.__sceneCtx.setTimeOfDay === 'function') window.__sceneCtx.setTimeOfDay(18.2);
    window.__sceneCtx.freecam.setPose(0, 12, 16.0, -Math.PI / 2, -0.08, 0);
  `);
  await sleep(600);
  await client.screenshot(`far-avenue-y12-dusk-${suffix}.png`);

  // d3. Dusk park from gate looking in
  await client.evalJs(`
    window.__sceneCtx.freecam.setPose(20.5, 1.8, 29.5, -2.736, 0.061, 0);
  `);
  await sleep(600);
  await client.screenshot(`park-gate-dusk-${suffix}.png`);

  // Oblique crown check image (noon)
  await client.evalJs(`
    window.__sceneCtx.timeOfDay.setHour(12);
    if (typeof window.__sceneCtx.setTimeOfDay === 'function') window.__sceneCtx.setTimeOfDay(12);
    window.__sceneCtx.freecam.setPose(8.2, 4.5 + 17.68, 3.8 + 17.68, 0, -0.7854, 0);
  `);
  await sleep(600);
  await client.screenshot(`oblique-crown-25m-45deg-${suffix}.png`);

  return {
    triangles: triData,
    orbitIdleCpuMs: orbitPerf.orbitIdleCpuMs,
    flyMovingCpuMs: flyPerf.flyMovingCpuMs,
    luminance: lumData
  };
}

async function runPass(isBefore) {
  const suffix = isBefore ? 'before' : 'after';
  const citySrc = isBefore ? 'src/components/world/city.js.before' : 'src/components/world/city.js.after';
  fs.copyFileSync(citySrc, 'src/components/world/city.js');
  console.log(`\nSwapped src/components/world/city.js with ${citySrc}`);

  const userDataDir = `/tmp/chrome-phase5b-pass-${suffix}-${Date.now()}`;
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

  try {
    const client = await connectCDP();
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro`
    });

    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.cityGroup && window.__sceneCtx.freecam)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }

    const metrics = await collectStateMetrics(client, suffix);
    await client.close();
    return metrics;
  } finally {
    try {
      chromeProcess.kill('SIGKILL');
    } catch {}
  }
}

async function main() {
  console.log('================================================================');
  console.log('=== PHASE 5B CLOSE-OUT: AUTOMATED CAPTURE & METRICS PIPELINE ===');
  console.log('================================================================');

  try {
    // 1. Run BEFORE pass
    const beforeMetrics = await runPass(true);

    // 2. Run AFTER pass
    const afterMetrics = await runPass(false);

    // Write results JSON
    const closeoutReport = {
      timestamp: new Date().toISOString(),
      before: beforeMetrics,
      after: afterMetrics,
      delta: {
        totalGeomTrianglesChange: afterMetrics.triangles.totalGeomTriangles - beforeMetrics.triangles.totalGeomTriangles,
        singlePassRenderTrianglesChange: afterMetrics.triangles.singlePassRenderTriangles - beforeMetrics.triangles.singlePassRenderTriangles,
        foliageCountChange: afterMetrics.triangles.foliageCount - beforeMetrics.triangles.foliageCount,
        orbitIdleCpuMsChange: Number((afterMetrics.orbitIdleCpuMs - beforeMetrics.orbitIdleCpuMs).toFixed(2)),
        flyMovingCpuMsChange: Number((afterMetrics.flyMovingCpuMs - beforeMetrics.flyMovingCpuMs).toFixed(2)),
        luminanceTopDiffPercentAfter: afterMetrics.luminance.diffPercent
      }
    };

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5b_closeout_metrics.json'),
      JSON.stringify(closeoutReport, null, 2)
    );
    fs.writeFileSync(
      path.join(CAPTURES_DIR, 'phase5b_closeout_metrics.json'),
      JSON.stringify(closeoutReport, null, 2)
    );

    console.log('\n================================================================');
    console.log('=== SUMMARY OF PHASE 5B CLOSE-OUT METRICS ===');
    console.log('================================================================');
    console.log(JSON.stringify(closeoutReport, null, 2));

  } finally {
    // Ensure src/components/world/city.js is set to AFTER version
    fs.copyFileSync('src/components/world/city.js.after', 'src/components/world/city.js');
    console.log('\nRestored src/components/world/city.js to AFTER state (Count = 6, Radius = 1.15).');
    try {
      fs.unlinkSync('src/components/world/city.js.before');
      fs.unlinkSync('src/components/world/city.js.after');
    } catch {}
  }
}

main();
