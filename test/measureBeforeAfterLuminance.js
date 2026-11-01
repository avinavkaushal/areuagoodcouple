import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const DEV_PORT = 5173;
const DEBUG_PORT = 9428;
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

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
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return { send, evalJs, close: () => ws.close() };
}

async function measureCurrentState() {
  const userDataDir = `/tmp/chrome-test-lum-state-${Date.now()}`;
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

    const measurement = await client.evalJs(`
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

        // Card 1: 0..3 (side)
        // Card 2: 4..7 (side)
        // Card 3: 8..11 (slanted 60 deg)
        // Card 4: 12..15 (top-facing horizontal if present)
        const cardType = new Float32Array(vertexCount);
        for (let i = 0; i < vertexCount; i++) {
          if (hasTopCard) {
            // Card 4 is top-facing
            cardType[i] = (i >= 12) ? 1.0 : 0.0;
          } else {
            // In baseline 3 cards: card 3 is the top-most card (tilted 60 deg)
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
          ratio: Number((meanSideLum > 0 ? meanTopLum / meanSideLum : 1.0).toFixed(4)),
          pxCenter, pyCenter
        };
      })()
    `);

    await client.close();
    return measurement;
  } finally {
    try {
      chromeProcess.kill('SIGKILL');
    } catch {}
  }
}

async function main() {
  console.log('Testing AFTER luminance...');
  const afterRes = await measureCurrentState();
  console.log('AFTER result:', afterRes);

  console.log('\nSwapping to BEFORE and measuring...');
  // Read before code from city.js or reconstruct
  let currentCity = fs.readFileSync('src/components/world/city.js', 'utf8');
  // Temporarily remove p4
  let beforeCity = currentCity.replace(
    /const p4 = new THREE\.PlaneGeometry\(0\.52, 0\.52\);\s*p4\.rotateX\(Math\.PI \/ 2\);\s*const sprig = BufferGeometryUtils\.mergeGeometries\(\[p1, p2, p3, p4\], false\);\s*p1\.dispose\(\);\s*p2\.dispose\(\);\s*p3\.dispose\(\);\s*p4\.dispose\(\);/s,
    `const sprig = BufferGeometryUtils.mergeGeometries([p1, p2, p3], false);
    p1.dispose();
    p2.dispose();
    p3.dispose();`
  );
  fs.writeFileSync('src/components/world/city.js', beforeCity);

  try {
    const beforeRes = await measureCurrentState();
    console.log('BEFORE result:', beforeRes);
  } finally {
    fs.writeFileSync('src/components/world/city.js', currentCity);
    console.log('Restored city.js');
  }
}

main();
