import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9335;
const PREVIEW_PORT = 4199;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/8874c545-c4a4-4f09-8b8a-e26f254a2bc9';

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
    if (res.exceptionDetails) {
      throw new Error(`Eval failed: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result ? res.result.value : null;
  }

  async screenshot(filename) {
    const outPath = path.join(process.cwd(), 'test', filename);
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(res.data, 'base64');
    fs.writeFileSync(outPath, buf);
    console.log(`Saved screenshot: ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
    if (fs.existsSync(ARTIFACT_DIR)) {
      const artifactPath = path.join(ARTIFACT_DIR, filename);
      fs.writeFileSync(artifactPath, buf);
      console.log(`Copied to artifact dir: ${artifactPath}`);
    }
    return outPath;
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 20; i++) {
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
      await client.send('Console.enable');
      return client;
    } catch {
      await sleep(500);
    }
  }
  throw new Error('Failed to connect to Chrome CDP endpoint');
}

async function run() {
  console.log('=== STARTING VISUAL FIX PASS CDP VERIFICATION ===');

  // 1. Start preview server
  console.log(`Starting vite preview on port ${PREVIEW_PORT}...`);
  const previewProc = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--host', '127.0.0.1', '--strictPort'], {
    stdio: 'pipe',
  });

  previewProc.stdout.on('data', (d) => process.stdout.write(`[preview] ${d}`));
  previewProc.stderr.on('data', (d) => process.stderr.write(`[preview err] ${d}`));

  let previewReady = false;
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PREVIEW_PORT}`);
      if (r.ok) {
        previewReady = true;
        break;
      }
    } catch {
      await sleep(300);
    }
  }
  if (!previewReady) throw new Error('Vite preview server failed to start');
  console.log('Preview server ready.');

  // 2. Launch headless Chrome with WebGL enabled
  console.log(`Launching headless Chrome on debug port ${DEBUG_PORT}...`);
  const chromeProc = spawn(CHROME_PATH, [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--headless=new',
    '--use-gl=angle',
    '--use-angle=metal',
    '--window-size=1440,900',
    '--enable-features=Vulkan,DefaultANGLEMetal',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    'about:blank',
  ]);

  chromeProc.stderr.on('data', (d) => {
    const s = d.toString();
    if (s.includes('DevTools listening')) console.log('[chrome]', s.trim());
  });

  await sleep(1500);

  const client = await connectCDP(`http://127.0.0.1:${PREVIEW_PORT}/?debug`);
  console.log('CDP connected.');

  try {
    const url = `http://127.0.0.1:${PREVIEW_PORT}/?debug`;
    console.log(`Navigating to ${url}...`);
    await client.send('Page.navigate', { url });

    // Wait for canvas to appear
    console.log('Waiting for 3D canvas and world init...');
    let ready = false;
    for (let i = 0; i < 40; i++) {
      const hasCanvas = await client.eval(`(() => {
        const c = document.querySelector('canvas');
        return Boolean(c && c.width > 100);
      })()`);
      if (hasCanvas) {
        ready = true;
        break;
      }
      await sleep(300);
    }
    if (!ready) throw new Error('Canvas did not initialize');
    console.log('Canvas loaded. Waiting 2.5s for shaders, textures, and entities to settle...');
    await sleep(2500);

    // Measure Road and Zebra hex colors
    console.log('Sampling Road and Zebra hex colors...');
    const colorSamples = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.renderer || !ctx.camera) return null;
      ctx.renderer.render(ctx.scene, ctx.camera);
      const gl = ctx.renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const pixel = new Uint8Array(4);

      function projectPoint(wx, wy, wz) {
        const v = ctx.camera.matrixWorldInverse.elements;
        const vx = v[0]*wx + v[4]*wy + v[8]*wz + v[12];
        const vy = v[1]*wx + v[5]*wy + v[9]*wz + v[13];
        const vz = v[2]*wx + v[6]*wy + v[10]*wz + v[14];
        const vw = v[3]*wx + v[7]*wy + v[11]*wz + v[15];

        const p = ctx.camera.projectionMatrix.elements;
        const cx = p[0]*vx + p[4]*vy + p[8]*vz + p[12]*vw;
        const cy = p[1]*vx + p[5]*vy + p[9]*vz + p[13]*vw;
        const cw = p[3]*vx + p[7]*vy + p[11]*vz + p[15]*vw;
        return { x: cx / cw, y: cy / cw };
      }

      function sampleWorldPt(wx, wy, wz) {
        const ndc = projectPoint(wx, wy, wz);
        const px = Math.min(w - 1, Math.max(0, Math.floor((ndc.x * 0.5 + 0.5) * w)));
        const py = Math.min(h - 1, Math.max(0, Math.floor((ndc.y * 0.5 + 0.5) * h)));
        gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return '#' + [pixel[0], pixel[1], pixel[2]].map(x => x.toString(16).padStart(2, '0')).join('');
      }

      function sampleScreenNorm(nx, ny) {
        const px = Math.min(w - 1, Math.max(0, Math.floor(nx * w)));
        const py = Math.min(h - 1, Math.max(0, Math.floor(ny * h)));
        gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return '#' + [pixel[0], pixel[1], pixel[2]].map(x => x.toString(16).padStart(2, '0')).join('');
      }

      return {
        defaultViewCenter: sampleScreenNorm(0.5, 0.5),
        roadDefaultView: sampleScreenNorm(0.5, 0.15)
      };
    })()`);
    console.log('Default View Measured Hex Colors:', JSON.stringify(colorSamples));

    // ==========================================
    // SCREENSHOT 1: Road at Dusk from the Sidewalk (4 Lanes, Edge Boundary, Center Divider)
    // ==========================================
    console.log('1. Setting camera for Road at dusk from the sidewalk...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.trafficGroup) ctx.trafficGroup.visible = false;
        // Sidewalk view looking across road: captures near orange boundary line, 4 lanes, center divider, and far boundary line
        ctx.camera.position.set(0.0, 2.2, 2.9);
        ctx.controls.target.set(4.0, 0.1, 15.0);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    const roadHexSample = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      const gl = ctx.renderer.getContext();
      const pixel = new Uint8Array(4);
      gl.readPixels(Math.floor(gl.drawingBufferWidth * 0.5), Math.floor(gl.drawingBufferHeight * 0.35), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return '#' + [pixel[0], pixel[1], pixel[2]].map(x => x.toString(16).padStart(2, '0')).join('');
    })()`);
    console.log('Sidewalk Dusk Road Measured Hex:', roadHexSample);
    await client.screenshot('visual-1-road-sidewalk-dusk.png');

    // ==========================================
    // SCREENSHOT 1b: Vehicle Wheels Verification (Wheels visible on road)
    // ==========================================
    console.log('1b. Setting camera for Vehicle Wheels...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.trafficGroup) ctx.trafficGroup.visible = true;
        // Park vehicle 1 (car) at X = 0, Z = 12.1 to cleanly capture its wheels
        if (ctx.traffic) {
          const vList = ctx.traffic.getVehicles?.();
          if (vList && vList[1]) {
            vList[1].baseSpeed = 0;
            vList[1].currentSpeed = 0;
            vList[1].targetSpeed = 0;
            vList[1].x = 0;
            vList[1].z = 12.1;
            vList[1].group.position.x = 0;
            vList[1].group.position.z = 12.1;
          }
        }
        ctx.camera.position.set(3.2, 1.15, 8.8);
        ctx.controls.target.set(0, 0.52, 12.1);
        ctx.controls.update();
      }
    })()`);
    await sleep(600);
    await client.screenshot('visual-1b-vehicle-wheels.png');

    // ==========================================
    // SCREENSHOT 2: Zebra Close-Up (Item 9 & No Divider)
    // Desaturated crisp white zebra stripes (#e8e8ea), NO divider cutting through zebra
    // ==========================================
    console.log('2. Setting camera for Zebra Close-Up...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.trafficGroup) ctx.trafficGroup.visible = false;
        // Zebra crossing is at X = 15.0 across avenue
        ctx.camera.position.set(15.0, 1.8, 6.5);
        ctx.controls.target.set(15.0, -0.22, 9.5);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    const zebraHexSample = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      const gl = ctx.renderer.getContext();
      const pixel = new Uint8Array(4);
      gl.readPixels(Math.floor(gl.drawingBufferWidth * 0.5), Math.floor(gl.drawingBufferHeight * 0.5), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return '#' + [pixel[0], pixel[1], pixel[2]].map(x => x.toString(16).padStart(2, '0')).join('');
    })()`);
    console.log('Zebra Stripe Measured Hex:', zebraHexSample);
    await client.screenshot('visual-2-zebra-closeup.png');

    // ==========================================
    // SCREENSHOT 3: Stray Dog Face & Eyes (Front-Quarter View)
    // Dark eyes with glints, black nose, darker muzzle, floppy ears
    // ==========================================
    console.log('3. Setting camera for Stray Dog Face & Eyes...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.pedestriansGroup) ctx.pedestriansGroup.visible = false;
        // Wake up dog so head is up and alert
        if (ctx.animals && ctx.animals.dogs && ctx.animals.dogs[0]) {
          const dog = ctx.animals.dogs[0];
          dog.state = 'wake';
          dog.headPivot.position.set(0.22, 0.12, 0);
          dog.headPivot.rotation.set(0, 0.15, 0);
        }
        // Dog is at x = -2.8, z = 3.3, rotY = 0.5. Front quarter face close-up
        ctx.camera.position.set(-2.25, 0.36, 4.05);
        ctx.controls.target.set(-2.65, 0.22, 3.35);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    await client.screenshot('visual-3-dog-face.png');

    // ==========================================
    // SCREENSHOT 3b: Stray Dog Tail (Rear-Quarter View)
    // 5-segment cylindrical curved tail (not a cone!), natural rear pelvis attachment
    // ==========================================
    console.log('3b. Setting camera for Stray Dog Tail (Rear-Quarter)...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.pedestriansGroup) ctx.pedestriansGroup.visible = false;
        if (ctx.animals && ctx.animals.dogs && ctx.animals.dogs[0]) {
          const dog = ctx.animals.dogs[0];
          dog.state = 'wake';
          dog.bodyContainer.position.y = 0.16;
          dog.tail.root.rotation.z = 0.85;
          dog.tail.root.rotation.y = 0;
          dog.tail.segments[0].rotation.y = 0;
        }
        // Dog tail is at x = -2.99, y = 0.085, z = 3.3
        ctx.camera.position.set(-3.5, 0.46, 3.8);
        ctx.controls.target.set(-2.80, 0.22, 3.3);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    await client.screenshot('visual-3-dog-tail.png');

    // ==========================================
    // SCREENSHOT 4: Orange Cat A from Side (Item 9)
    // 5-segment tapered tail resting curled around crate, same fur color throughout
    // ==========================================
    console.log('4. Setting camera for Orange Cat A from Side...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.pedestriansGroup) ctx.pedestriansGroup.visible = false;
        // Cat A is at x = 3.6, y = 0.20, z = 3.1. Looking from side/front where tail curls
        ctx.camera.position.set(3.1, 0.52, 3.65);
        ctx.controls.target.set(3.6, 0.32, 3.1);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    await client.screenshot('visual-4-orange-cat-side.png');

    // ==========================================
    // SCREENSHOT 5: Orange Cat A from Back (Item 9)
    // Removed sphere-on-stick look, smooth haunches, tail base emerging naturally from lower spine
    // ==========================================
    console.log('5. Setting camera for Orange Cat A from Back...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.pedestriansGroup) ctx.pedestriansGroup.visible = false;
        // Looking from the open sidewalk side behind Cat A on the crate
        ctx.camera.position.set(2.85, 0.58, 2.70);
        ctx.controls.target.set(3.6, 0.35, 3.1);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    await client.screenshot('visual-5-orange-cat-back.png');

    // ==========================================
    // SCREENSHOT 6: Both Faces (Boy and Girl) (Item 9)
    // Boy and girl: hairline raised so forehead is visible (~0.04m above eyebrows), eyes and glasses on face
    // ==========================================
    console.log('6. Setting camera for Both Faces (Boy and Girl)...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && ctx.camera && ctx.controls) {
        ctx.cancelPresetTransition?.();
        if (ctx.pedestriansGroup) ctx.pedestriansGroup.visible = true;
        ctx.camera.fov = 58;
        ctx.camera.updateProjectionMatrix();
        // Looking directly at both faces from the counter shelf looking west
        ctx.camera.position.set(3.28, 1.27, 0.535);
        ctx.controls.target.set(2.68, 1.25, 0.535);
        ctx.controls.update();
      }
    })()`);
    await sleep(1200);
    await client.screenshot('visual-6-both-faces.png');

    console.log('=== ALL SCREENSHOTS SUCCESSFULLY CAPTURED ===');
  } finally {
    try {
      chromeProc.kill();
    } catch {
      /* ignore */
    }
    try {
      previewProc.kill();
    } catch {
      /* ignore */
    }
  }
}

run().catch((err) => {
  console.error('Fatal verification error:', err);
  process.exit(1);
});
