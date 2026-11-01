import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';

const DEV_PORT = 5173;
const DEBUG_PORT = 9395;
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
    console.log(`  [Screenshot Saved] -> ${filename} (${(buf.length / 1024).toFixed(1)} KB)`);
    return buf.length;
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

// Direction definitions in Three.js coordinate system (forward when rot=0 is -Z):
// North = -Z (yaw = 0)
// South = +Z (yaw = Math.PI)
// East  = +X (yaw = -Math.PI / 2)
// West  = -X (yaw = Math.PI / 2)
const MAX_PITCH_87_DEG = (87 * Math.PI) / 180; // 1.518436 rad

async function main() {
  console.log('================================================================');
  console.log('=== PHASE 5A HAZARD RE-CHECK (CORRECTED HARNESS & POSES) ===');
  console.log('================================================================\n');

  const userDataDir = `/tmp/chrome-hazard-check-${Date.now()}`;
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
    step3_fogColorCheck: {},
    step4_groundTintDistance: {},
    hazardShots: []
  };

  try {
    const client = await connectCDP();

    // Navigate to 3D world
    await client.send('Page.navigate', {
      url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=noon`
    });

    // Wait for scene ready
    for (let i = 0; i < 60; i++) {
      const ready = await client.evalJs(
        'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.setTimeOfDay && window.__sceneCtx.scene?.fog)'
      ).catch(() => false);
      if (ready) break;
      await sleep(250);
    }

    // ================================================================
    // STEP 3: FOG COLOR CHECK AT HOURS 6.5, 12, 18.2, 22
    // ================================================================
    console.log('--- STEP 3: FOG COLOR CHECK ---');
    const CHECK_HOURS = [
      { name: 'dawn', hour: 6.5, expectedColor: '8ca6be' },
      { name: 'noon', hour: 12.0, expectedColor: '94c1dc' },
      { name: 'dusk', hour: 18.2, expectedColor: '382c40' },
      { name: 'night', hour: 22.0, expectedColor: '0b111e' }
    ];

    for (const h of CHECK_HOURS) {
      const fogInfo = await client.evalJs(`
        (() => {
          const ctx = window.__sceneCtx;
          ctx.setTimeOfDay(${h.hour});
          return {
            hour: ${h.hour},
            density: ctx.scene.fog.density,
            colorHex: '#' + ctx.scene.fog.color.getHexString(),
            bgHex: ctx.scene.background ? '#' + ctx.scene.background.getHexString() : null
          };
        })()
      `);
      console.log(`Hour ${h.hour} (${h.name.toUpperCase()}): Fog Color = ${fogInfo.colorHex}, Density = ${fogInfo.density}, Bg = ${fogInfo.bgHex}`);
      assert.equal(fogInfo.colorHex.replace('#', '').toLowerCase(), h.expectedColor, `Fog color at hour ${h.hour} must be ${h.expectedColor}`);
      assert.equal(fogInfo.bgHex, fogInfo.colorHex, `scene.background must copy scene.fog.color at hour ${h.hour}`);
      report.step3_fogColorCheck[h.name] = fogInfo;
    }

    // ================================================================
    // STEP 2: HAZARD SWEEPS ACROSS NOON, DUSK, NIGHT
    // ================================================================
    const TIMES_TO_TEST = ['noon', 'dusk', 'night'];

    for (const tod of TIMES_TO_TEST) {
      console.log(`\n============================================================`);
      console.log(`RUNNING HAZARD SWEEPS FOR TIME OF DAY: ${tod.toUpperCase()}`);
      console.log(`============================================================`);

      await client.send('Page.navigate', {
        url: `http://localhost:${DEV_PORT}/?3d&debug&nointro&tod=${tod}`
      });
      for (let i = 0; i < 60; i++) {
        const ready = await client.evalJs(
          'Boolean(window.__sceneCtx && window.__sceneCtx.freecam && window.__sceneCtx.setTimeOfDay && window.__sceneCtx.scene?.fog)'
        ).catch(() => false);
        if (ready) break;
        await sleep(250);
      }

      // Set time of day via UI button to ensure identical state
      await client.evalJs(`
        (() => {
          const btns = Array.from(document.querySelectorAll('.hud-tod-btn'));
          const targetBtn = btns.find(b => b.textContent.toLowerCase().includes('${tod.toLowerCase()}'));
          if (targetBtn && !targetBtn.classList.contains('active')) targetBtn.click();
        })()
      `);
      await sleep(400);

      // Enter fly mode
      await client.evalJs(`
        (() => {
          const ctx = window.__sceneCtx;
          if (ctx.requestMode) ctx.requestMode('fly');
          else ctx.freecam.enter();
        })()
      `);
      await sleep(300);

      // Helper to capture a pose
      async function capturePose(shotName, x, y, z, yaw, pitch, roll = 0, description = '') {
        const poseInfo = await client.evalJs(`
          (() => {
            const ctx = window.__sceneCtx;
            ctx.freecam.setPose(${x}, ${y}, ${z}, ${yaw}, ${pitch}, ${roll});
            // Update camera world matrix so getWorldDirection is 100% current
            ctx.camera.updateMatrixWorld(true);
            const dir = ctx.camera.position.clone();
            ctx.camera.getWorldDirection(dir);
            const pose = ctx.freecam.getPose();
            return {
              shotName: '${shotName}',
              description: '${description}',
              tod: '${tod}',
              mode: ctx.mode,
              position: { x: Number(pose.position.x.toFixed(2)), y: Number(pose.position.y.toFixed(2)), z: Number(pose.position.z.toFixed(2)) },
              viewDirection: { x: Number(dir.x.toFixed(4)), y: Number(dir.y.toFixed(4)), z: Number(dir.z.toFixed(4)) },
              yawRad: Number(pose.yaw.toFixed(4)),
              yawDeg: Number((pose.yaw * 180 / Math.PI).toFixed(1)),
              pitchRad: Number(pose.pitch.toFixed(4)),
              pitchDeg: Number((pose.pitch * 180 / Math.PI).toFixed(1)),
              fogDensity: ctx.scene.fog.density,
              fogColor: '#' + ctx.scene.fog.color.getHexString()
            };
          })()
        `);

        // Wait 100ms for browser to render
        await sleep(100);
        await client.screenshot(shotName);
        console.log(`    [Pose] pos=(${poseInfo.position.x}, ${poseInfo.position.y}, ${poseInfo.position.z}) dir=(${poseInfo.viewDirection.x}, ${poseInfo.viewDirection.y}, ${poseInfo.viewDirection.z}) pitch=${poseInfo.pitchDeg}° yaw=${poseInfo.yawDeg}°`);
        report.hazardShots.push(poseInfo);
        return poseInfo;
      }

      // -------------------------------------------------------------
      // 2a. Ceiling y = 38, looking N/S/E/W at pitch -0.2 rad (4 shots)
      // -------------------------------------------------------------
      console.log(`\n--- 2a. Ceiling Sweep (y=38, pitch=-0.2 rad / -11.5°) [${tod}] ---`);
      const ceilingShots = [];
      ceilingShots.push(await capturePose(`hazard2-ceiling-north-${tod}.png`, 0, 38, 15, 0, -0.2, 0, 'Ceiling 38m looking North (-Z)'));
      ceilingShots.push(await capturePose(`hazard2-ceiling-south-${tod}.png`, 0, 38, 15, Math.PI, -0.2, 0, 'Ceiling 38m looking South (+Z)'));
      ceilingShots.push(await capturePose(`hazard2-ceiling-east-${tod}.png`, 0, 38, 15, -Math.PI / 2, -0.2, 0, 'Ceiling 38m looking East (+X)'));
      ceilingShots.push(await capturePose(`hazard2-ceiling-west-${tod}.png`, 0, 38, 15, Math.PI / 2, -0.2, 0, 'Ceiling 38m looking West (-X)'));

      // ASSERT that the 4 ceiling shots produce completely different view vectors
      for (let i = 0; i < ceilingShots.length; i++) {
        for (let j = i + 1; j < ceilingShots.length; j++) {
          const v1 = ceilingShots[i].viewDirection;
          const v2 = ceilingShots[j].viewDirection;
          const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
          assert.ok(dot < 0.2, `Ceiling directions ${ceilingShots[i].shotName} and ${ceilingShots[j].shotName} must be distinct (dot = ${dot})`);
        }
      }

      // -------------------------------------------------------------
      // 2b. Real top-down at y = 38 (pitch clamped at -87 deg = -1.5184 rad) (1 shot)
      // -------------------------------------------------------------
      console.log(`\n--- 2b. Real Top-Down at y=38 (pitch=-87.0° clamped) [${tod}] ---`);
      const topdownShot = await capturePose(`hazard2-topdown-${tod}.png`, 0, 38, 15, 0, -MAX_PITCH_87_DEG, 0, 'Top-down at ceiling 38m clamped at -87 deg');
      assert.ok(topdownShot.viewDirection.y < -0.99, 'Top-down view direction must be nearly straight down (-Y < -0.99)');

      // -------------------------------------------------------------
      // 2c. Horizon at y = 12, level (pitch = 0 rad), N/S/E/W (4 shots)
      // -------------------------------------------------------------
      console.log(`\n--- 2c. Level Horizon Sweep (y=12, pitch=0.0°) [${tod}] ---`);
      const horizonShots = [];
      horizonShots.push(await capturePose(`hazard2-horizon-north-${tod}.png`, 0, 12, 15, 0, 0, 0, 'Level horizon 12m looking North (-Z)'));
      horizonShots.push(await capturePose(`hazard2-horizon-south-${tod}.png`, 0, 12, 15, Math.PI, 0, 0, 'Level horizon 12m looking South (+Z)'));
      horizonShots.push(await capturePose(`hazard2-horizon-east-${tod}.png`, 0, 12, 15, -Math.PI / 2, 0, 0, 'Level horizon 12m looking East (+X)'));
      horizonShots.push(await capturePose(`hazard2-horizon-west-${tod}.png`, 0, 12, 15, Math.PI / 2, 0, 0, 'Level horizon 12m looking West (-X)'));

      // ASSERT that the 4 horizon shots produce distinct view vectors
      for (let i = 0; i < horizonShots.length; i++) {
        for (let j = i + 1; j < horizonShots.length; j++) {
          const v1 = horizonShots[i].viewDirection;
          const v2 = horizonShots[j].viewDirection;
          const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
          assert.ok(dot < 0.2, `Horizon directions ${horizonShots[i].shotName} and ${horizonShots[j].shotName} must be distinct (dot = ${dot})`);
        }
      }

      // -------------------------------------------------------------
      // 2d. Low horizon at y = 0.4 and y = 3, level, looking N and E (4 shots)
      // -------------------------------------------------------------
      console.log(`\n--- 2d. Low Horizon Sweeps (y=0.4 floor & y=3 eye-level) [${tod}] ---`);
      await capturePose(`hazard2-low-y04-north-${tod}.png`, 0, 0.4, 15, 0, 0, 0, 'Floor bound 0.4m looking North (-Z)');
      await capturePose(`hazard2-low-y04-east-${tod}.png`, 0, 0.4, 15, -Math.PI / 2, 0, 0, 'Floor bound 0.4m looking East (+X)');
      await capturePose(`hazard2-low-y3-north-${tod}.png`, 0, 3, 15, 0, 0, 0, 'Low altitude 3m looking North (-Z)');
      await capturePose(`hazard2-low-y3-east-${tod}.png`, 0, 3, 15, -Math.PI / 2, 0, 0, 'Low altitude 3m looking East (+X)');

      // -------------------------------------------------------------
      // 2e. Road end: from (130, 3, 17) looking east & (-130, 3, 17) looking west (2 shots)
      // -------------------------------------------------------------
      console.log(`\n--- 2e. Road End Perspective Checks [${tod}] ---`);
      await capturePose(`hazard2-roadend-east-${tod}.png`, 130, 3, 17, -Math.PI / 2, 0, 0, 'Road perspective from x=130 looking East down avenue');
      await capturePose(`hazard2-roadend-west-${tod}.png`, -130, 3, 17, Math.PI / 2, 0, 0, 'Road perspective from x=-130 looking West down avenue');

      // -------------------------------------------------------------
      // 2f. Shot from NE corner of fly bounds (150, 38, -70) looking toward city (1 shot)
      // -------------------------------------------------------------
      console.log(`\n--- 2f. NE Corner of Fly Bounds (150, 38, -70) Looking Toward City [${tod}] ---`);
      // Target is café center at (0, 1.5, 15).
      // dx = 0 - 150 = -150, dy = 1.5 - 38 = -36.5, dz = 15 - (-70) = 85.
      // pitch = asin(dy / dist) = asin(-36.5 / 176.23) = -0.2086 rad (-11.95°)
      // yaw = atan2(-dx, -dz) = atan2(150, -85) = 2.0864 rad (119.54°)
      const nePitch = -0.2086;
      const neYaw = 2.0864;
      await capturePose(`hazard2-ne-corner-city-${tod}.png`, 150, 38, -70, neYaw, nePitch, 0, 'NE bound corner (150, 38, -70) looking toward city center (0, 1.5, 15)');

      // -------------------------------------------------------------
      // STEP 4: GROUND TINT AT DISTANCE ANALYSIS (Pixel Sampling at Horizon)
      // -------------------------------------------------------------
      if (tod === 'noon' || tod === 'dusk') {
        const tintInfo = await client.evalJs(`
          (() => {
            const ctx = window.__sceneCtx;
            // Pose level looking North at y=12
            ctx.freecam.setPose(0, 12, 15, 0, 0, 0);
            ctx.camera.updateMatrixWorld(true);
            const canvas = ctx.renderer.domElement;
            const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
            if (!gl) return { error: 'No WebGL context' };

            // In Three.js default perspective, pitch = 0 puts horizon at middle of viewport (y = height / 2 = 360)
            // Canvas height is 720. In WebGL, y=0 is bottom. So y=360 is exact horizon center.
            // Sky is y > 360 (e.g. y=365, 5px above horizon).
            // Distant ground at 300-800m is y < 360 (e.g. y=355, 5px below horizon; y=350, 10px below).
            const w = canvas.width;
            const h = canvas.height;
            const cx = Math.floor(w / 2);

            function readPixel(x, y) {
              const pixel = new Uint8Array(4);
              gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
              return { r: pixel[0], g: pixel[1], b: pixel[2], a: pixel[3] };
            }

            const skyHorizon = readPixel(cx, Math.floor(h / 2) + 10);
            const groundDistant5px = readPixel(cx, Math.floor(h / 2) - 5);
            const groundDistant15px = readPixel(cx, Math.floor(h / 2) - 15);
            const groundMid50px = readPixel(cx, Math.floor(h / 2) - 50);

            return {
              skyHorizon,
              groundDistant5px,
              groundDistant15px,
              groundMid50px
            };
          })()
        `);
        console.log(`[Ground Tint @ ${tod.toUpperCase()}]: Sky = RGB(${tintInfo.skyHorizon?.r}, ${tintInfo.skyHorizon?.g}, ${tintInfo.skyHorizon?.b}), Distant Ground (5px) = RGB(${tintInfo.groundDistant5px?.r}, ${tintInfo.groundDistant5px?.g}, ${tintInfo.groundDistant5px?.b})`);
        report.step4_groundTintDistance[tod] = tintInfo;
      }
    }

    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'phase5a_hazard2_report.json'),
      JSON.stringify(report, null, 2)
    );

    console.log('\n================================================================');
    console.log('=== HAZARD SWEEPS COMPLETED SUCCESSFULLY WITH ZERO ERRORS ===');
    console.log('================================================================');

  } finally {
    chromeProcess.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Fatal error in hazard sweep script:', err);
  process.exit(1);
});
