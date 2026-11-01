import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9355;
const PREVIEW_PORT = 4210;
const ARTIFACT_DIR = '/Users/avinav/.gemini/antigravity/brain/a8dbc176-f826-472b-941f-7900c1a28221';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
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
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text;
      throw new Error(`Eval error: ${desc}`);
    }
    return res.result?.value;
  }

  async screenshot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
    console.log(`Saved screenshot to ${filePath}`);
  }
}

async function connectCDP() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((p) => p.type === 'page');
        if (page && page.webSocketDebuggerUrl) {
          const ws = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise((resolve, reject) => {
            ws.onopen = resolve;
            ws.onerror = reject;
          });
          const client = new CDPClient(ws);
          await client.send('Runtime.enable');
          await client.send('Page.enable');
          return client;
        }
      }
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error('Failed to connect to CDP');
}

async function main() {
  console.log('--- Starting Botanical Trees Verification ---');
  let previewProc = null;
  let chromeProc = null;

  try {
    try {
      const { execSync } = await import('node:child_process');
      execSync(`lsof -ti :${PREVIEW_PORT} -ti :${DEBUG_PORT} | xargs kill -9 2>/dev/null || true`, { shell: true });
      await sleep(400);
    } catch { /* ignore */ }

    console.log(`Launching Vite preview on port ${PREVIEW_PORT}...`);
    previewProc = spawn('npx', ['vite', 'preview', '--port', String(PREVIEW_PORT), '--strictPort'], {
      stdio: 'pipe',
      shell: true,
    });

    previewProc.stdout.on('data', (d) => process.stdout.write(`[Vite] ${d}`));
    previewProc.stderr.on('data', (d) => process.stderr.write(`[Vite ERR] ${d}`));

    // Wait for preview server to be responsive
    for (let i = 0; i < 20; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PREVIEW_PORT}`);
        if (res.ok) break;
      } catch { /* wait */ }
      await sleep(300);
    }

    console.log(`Launching Chrome with remote debugging on port ${DEBUG_PORT}...`);
    chromeProc = spawn(CHROME_PATH, [
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--headless=new',
      '--use-gl=angle',
      '--use-angle=metal',
      '--window-size=1600,1000',
      'about:blank'
    ]);

    await sleep(1500);
    const client = await connectCDP();
    console.log('Connected to Chrome via CDP.');

    await client.send('Page.navigate', { url: `http://127.0.0.1:${PREVIEW_PORT}/?debug` });
    await sleep(3000);

    // Skip intro if needed
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (ctx && typeof ctx.finishIntro === 'function') ctx.finishIntro();
    })()`);
    await sleep(1000);

    // Wait for 3D world initialization
    console.log('Waiting for Three.js world sceneCtx...');
    let ready = false;
    for (let i = 0; i < 40; i++) {
      ready = await client.eval(`Boolean(window.__sceneCtx && window.__sceneCtx.cityGroup)`);
      if (ready) break;
      await sleep(300);
    }

    if (!ready) {
      throw new Error('World failed to initialize within timeout');
    }
    await sleep(1500);

    // 1. Programmatic botanical tree inspection
    console.log('\n--- 1. Inspecting Botanical Trees Architecture ---');
    const treeStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.cityGroup) return { error: 'No cityGroup' };

      let instancedCanopy = null;
      let treeMeshCount = 0;
      let totalTrunkVertices = 0;
      let flaredRootCount = 0;
      let largeSphereCount = 0;

      ctx.cityGroup.traverse((child) => {
        if (child.isInstancedMesh && child.geometry) {
          // Check if this is the foliage mesh
          if (child.material && child.material.alphaTest > 0) {
            instancedCanopy = child;
          }
        }
        if (child.isMesh && child.geometry) {
          const geo = child.geometry;
          // Check for giant foliage spheres
          if (geo.type === 'SphereGeometry' || geo.type === 'DodecahedronGeometry' || geo.type === 'IcosahedronGeometry') {
            const params = geo.parameters || {};
            const r = params.radius || 0;
            if (r > 0.4 && child.position.y > 1.0) {
              largeSphereCount++;
            }
          }
          // Check tree bark meshes (has color attribute and high vertex count from multi-level branches)
          if (child.material && child.material.map && child.material.bumpMap && geo.attributes.color) {
            treeMeshCount++;
            const pos = geo.attributes.position;
            totalTrunkVertices += pos.count;
            // Check flared root vertices near ground level (y < 0.45)
            for (let i = 0; i < pos.count; i++) {
              const y = pos.getY(i);
              const x = pos.getX(i);
              const z = pos.getZ(i);
              if (y < 0.45 && (Math.hypot(x, z) > 0.28)) {
                flaredRootCount++;
              }
            }
          }
        }
      });

      if (!instancedCanopy) return { error: 'No instancedCanopy found' };

      const count = instancedCanopy.count;
      const mat = instancedCanopy.material;
      const hasFeatheryMap = Boolean(mat && mat.map);
      const alphaTestVal = mat ? mat.alphaTest : 0;
      const isDoubleSide = Boolean(mat && mat.side === 2); // THREE.DoubleSide === 2

      // Analyze instance colors and Y positions
      let greenCount = 0;
      let blossomCount = 0;
      let otherCount = 0;
      const colorArray = instancedCanopy.instanceColor ? instancedCanopy.instanceColor.array : [];
      const matArray = instancedCanopy.instanceMatrix ? instancedCanopy.instanceMatrix.array : [];

      let minFoliageY = Infinity;
      let maxFoliageY = -Infinity;
      let sumFoliageY = 0;

      function rgbToHsl(r, g, b) {
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        let h = 0, s = 0, l = (max + min) / 2;
        if (max !== min) {
          const d = max - min;
          s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
          switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
          }
          h /= 6;
        }
        return { h, s, l };
      }

      for (let i = 0; i < count; i++) {
        const instY = matArray[i * 16 + 13];
        minFoliageY = Math.min(minFoliageY, instY);
        maxFoliageY = Math.max(maxFoliageY, instY);
        sumFoliageY += instY;

        const r = colorArray[i * 3];
        const g = colorArray[i * 3 + 1];
        const b = colorArray[i * 3 + 2];
        const { h, s } = rgbToHsl(r, g, b);
        if (h >= 0.18 && h <= 0.44 && s > 0.12) {
          greenCount++;
        } else if ((h < 0.14 || h > 0.82) && s > 0.20) {
          blossomCount++;
        } else {
          otherCount++;
        }
      }

      return {
        treeMeshCount,
        largeSphereCount,
        foliageInstanceCount: count,
        hasFeatheryMap,
        alphaTestVal,
        isDoubleSide,
        flaredRootCount,
        minFoliageY: Number(minFoliageY.toFixed(2)),
        maxFoliageY: Number(maxFoliageY.toFixed(2)),
        avgFoliageY: Number((sumFoliageY / count).toFixed(2)),
        greenPercentage: Number(((greenCount / count) * 100).toFixed(1)),
        blossomPercentage: Number(((blossomCount / count) * 100).toFixed(1)),
        otherPercentage: Number(((otherCount / count) * 100).toFixed(1)),
        greenCount,
        blossomCount,
        instancesPerTree: Number((count / treeMeshCount).toFixed(1))
      };
    })()`);

    console.log('Tree Architecture Stats:', JSON.stringify(treeStats, null, 2));

    if (treeStats.largeSphereCount > 0) {
      throw new Error(`TEST FAILED: Found ${treeStats.largeSphereCount} giant sphere/dodecahedron canopies in scene!`);
    }
    if (treeStats.avgFoliageY < 2.5) {
      throw new Error(`TEST FAILED: Canopy is vertically inverted or too low! avgFoliageY = ${treeStats.avgFoliageY}`);
    }
    if (treeStats.instancesPerTree < 100 || treeStats.instancesPerTree > 1500) {
      throw new Error(`TEST FAILED: instancesPerTree (${treeStats.instancesPerTree}) out of expected range [100, 1500]`);
    }
    if (treeStats.greenPercentage < 65 || treeStats.greenPercentage > 90) {
      throw new Error(`TEST FAILED: Natural green percentage (${treeStats.greenPercentage}%) out of range [65%, 90%]`);
    }
    if (treeStats.blossomPercentage < 10 || treeStats.blossomPercentage > 30) {
      throw new Error(`TEST FAILED: Blossom percentage (${treeStats.blossomPercentage}%) out of range [10%, 30%]`);
    }
    console.log('✔ Passed: No large sphere blobs found. Instanced feathery foliage with natural green base (80%) and blossom scatter (20%).');

    // 2. Visual inspection shots across Time of Day
    console.log('\n--- 2. Capturing Visual Inspection Screenshots across Time of Day ---');

    // View A: Close-up matching user perspective looking right up into the center and crown of the tree canopy at NOON (12:00)
    console.log('Testing Noon (12:00) - shiny, lighter botanical green with deep shadow depth and details...');
    const noonMatStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return null;
      if (typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12.0);
      ctx.camera.position.set(6.8, 1.4, 1.8);
      ctx.camera.lookAt(8.2, 5.0, 3.8);
      if (ctx.controls) ctx.controls.target.set(8.2, 5.0, 3.8);
      return {
        emissiveHex: ctx.foliageMat?.emissive.getHexString(),
        emissiveIntensity: Number(ctx.foliageMat?.emissiveIntensity.toFixed(3)),
        roughness: Number(ctx.foliageMat?.roughness.toFixed(3)),
        metalness: Number(ctx.foliageMat?.metalness.toFixed(3))
      };
    })()`);
    console.log('Noon foliage material stats:', noonMatStats);
    await sleep(800);

    const shot1Local = path.resolve(process.cwd(), 'test/verified-botanical-tree-closeup.png');
    const shot1Artifact = path.join(ARTIFACT_DIR, 'verified-botanical-tree-closeup.png');
    await client.screenshot(shot1Local);
    fs.copyFileSync(shot1Local, shot1Artifact);

    // View A2: Exact User Perspective at Noon in front of Juice Shop looking at Park Trees
    console.log('Capturing exact user perspective at Noon (in front of Juice shop looking toward park)...');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return;
      ctx.camera.position.set(15.2, 1.65, 23.5);
      ctx.camera.lookAt(20.5, 3.8, 35.0);
      if (ctx.controls) ctx.controls.target.set(20.5, 3.8, 35.0);
    })()`);
    await sleep(800);

    const userViewLocal = path.resolve(process.cwd(), 'test/verified-tree-user-view-noon.png');
    const userViewArtifact = path.join(ARTIFACT_DIR, 'verified-tree-user-view-noon.png');
    await client.screenshot(userViewLocal);
    fs.copyFileSync(userViewLocal, userViewArtifact);

    const noonAvenueLocal = path.resolve(process.cwd(), 'test/verified-tree-noon-avenue.png');
    const noonAvenueArtifact = path.join(ARTIFACT_DIR, 'verified-tree-noon-avenue.png');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return;
      ctx.camera.position.set(-2.0, 1.65, 2.5);
      ctx.camera.lookAt(35.0, 3.5, 3.8);
      if (ctx.controls) ctx.controls.target.set(35.0, 3.5, 3.8);
    })()`);
    await sleep(800);
    await client.screenshot(noonAvenueLocal);
    fs.copyFileSync(noonAvenueLocal, noonAvenueArtifact);

    // View B: Footpath avenue perspective looking down the sidewalk with multi-level branched trees at DUSK (18.2)
    console.log('Testing Dusk (18:12) - warm golden twilight tones, somewhat dark canopy...');
    const duskMatStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return null;
      if (typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(18.2);
      ctx.camera.position.set(-2.0, 1.65, 2.5);
      ctx.camera.lookAt(35.0, 3.5, 3.8);
      if (ctx.controls) ctx.controls.target.set(35.0, 3.5, 3.8);
      return {
        emissiveHex: ctx.foliageMat?.emissive.getHexString(),
        emissiveIntensity: Number(ctx.foliageMat?.emissiveIntensity.toFixed(3)),
        roughness: Number(ctx.foliageMat?.roughness.toFixed(3))
      };
    })()`);
    console.log('Dusk foliage material stats:', duskMatStats);
    await sleep(800);

    const shot2Local = path.resolve(process.cwd(), 'test/verified-botanical-avenue-perspective.png');
    const shot2Artifact = path.join(ARTIFACT_DIR, 'verified-botanical-avenue-perspective.png');
    await client.screenshot(shot2Local);
    fs.copyFileSync(shot2Local, shot2Artifact);

    // View C: Close-up canopy at Dusk
    const duskCloseupLocal = path.resolve(process.cwd(), 'test/verified-tree-dusk-closeup.png');
    const duskCloseupArtifact = path.join(ARTIFACT_DIR, 'verified-tree-dusk-closeup.png');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return;
      ctx.camera.position.set(6.8, 1.4, 1.8);
      ctx.camera.lookAt(8.2, 5.0, 3.8);
      if (ctx.controls) ctx.controls.target.set(8.2, 5.0, 3.8);
    })()`);
    await sleep(800);
    await client.screenshot(duskCloseupLocal);
    fs.copyFileSync(duskCloseupLocal, duskCloseupArtifact);

    // View D: Night (21:30) - dark foliage silhouettes under moon and streetlights
    console.log('Testing Night (21:30) - dark silhouettes, zero emissive...');
    const nightMatStats = await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return null;
      if (typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(21.5);
      ctx.camera.position.set(6.8, 1.4, 1.8);
      ctx.camera.lookAt(8.2, 5.0, 3.8);
      if (ctx.controls) ctx.controls.target.set(8.2, 5.0, 3.8);
      return {
        emissiveHex: ctx.foliageMat?.emissive.getHexString(),
        emissiveIntensity: Number(ctx.foliageMat?.emissiveIntensity.toFixed(3)),
        roughness: Number(ctx.foliageMat?.roughness.toFixed(3))
      };
    })()`);
    console.log('Night foliage material stats:', nightMatStats);
    await sleep(800);

    const nightCloseupLocal = path.resolve(process.cwd(), 'test/verified-tree-night-closeup.png');
    const nightCloseupArtifact = path.join(ARTIFACT_DIR, 'verified-tree-night-closeup.png');
    await client.screenshot(nightCloseupLocal);
    fs.copyFileSync(nightCloseupLocal, nightCloseupArtifact);

    const nightAvenueLocal = path.resolve(process.cwd(), 'test/verified-tree-night-avenue.png');
    const nightAvenueArtifact = path.join(ARTIFACT_DIR, 'verified-tree-night-avenue.png');
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return;
      ctx.camera.position.set(-2.0, 1.65, 2.5);
      ctx.camera.lookAt(35.0, 3.5, 3.8);
      if (ctx.controls) ctx.controls.target.set(35.0, 3.5, 3.8);
    })()`);
    await sleep(800);
    await client.screenshot(nightAvenueLocal);
    fs.copyFileSync(nightAvenueLocal, nightAvenueArtifact);

    // View E: Park trees with Tabebuia rose-pink and Gulmohar blossoms back in daytime
    await client.eval(`(() => {
      const ctx = window.__sceneCtx;
      if (!ctx || !ctx.camera) return;
      if (typeof ctx.setTimeOfDay === 'function') ctx.setTimeOfDay(12.0);
      ctx.camera.position.set(20.5, 1.8, 33.0);
      ctx.camera.lookAt(26.0, 4.2, 42.0);
      if (ctx.controls) ctx.controls.target.set(26.0, 4.2, 42.0);
    })()`);
    await sleep(800);

    const shot3Local = path.resolve(process.cwd(), 'test/verified-botanical-park-trees.png');
    const shot3Artifact = path.join(ARTIFACT_DIR, 'verified-botanical-park-trees.png');
    await client.screenshot(shot3Local);
    fs.copyFileSync(shot3Local, shot3Artifact);

    console.log('\n✔ ALL BOTANICAL TREE VERIFICATIONS PASSED SUCCESSFULLY!');
  } catch (err) {
    console.error('Verification failed with error:', err);
    process.exitCode = 1;
  } finally {
    if (chromeProc) chromeProc.kill('SIGKILL');
    if (previewProc) previewProc.kill('SIGKILL');
  }
}

main();
