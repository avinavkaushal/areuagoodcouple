import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setupTraffic } from '../src/components/world/traffic.js';

describe('Traffic Visual Redesign & Modeling Validation', () => {
  let origDocument, origWindow;
  let ctx;

  function createMockCtx() {
    const scene = new THREE.Scene();
    const updaters = [];
    const disposers = [];
    const colliders = [];
    const qualityListeners = [];
    const emissiveMaterials = [];

    return {
      THREE,
      scene,
      updaters,
      disposers,
      colliders,
      qualityListeners,
      emissiveMaterials,
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      qualityLevel: 3,
      camera: { position: new THREE.Vector3(0, 5, 0) },
      player: { position: new THREE.Vector3(0, 0, 0), radius: 0.3 }
    };
  }

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    globalThis.window = {
      innerWidth: 1920,
      innerHeight: 1080,
      devicePixelRatio: 1,
      location: { search: '' }
    };

    globalThis.document = {
      createElement: (tag) => {
        if (tag === 'canvas') {
          const dummyCtx = new Proxy(
            {
              width: 256,
              height: 256,
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1
            },
            {
              get(target, prop) {
                if (prop in target) return target[prop];
                if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
                  return () => ({ addColorStop() {} });
                }
                if (prop === 'measureText') {
                  return () => ({ width: 100 });
                }
                return () => {};
              }
            }
          );
          return {
            width: 256,
            height: 256,
            getContext: () => dummyCtx
          };
        }
        return { style: {} };
      }
    };

    ctx = createMockCtx();
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  test('1. Return shapes & builder contracts for all 4 vehicle types', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    assert.strictEqual(vehicles.length, 6, 'Fleet contains 6 vehicles');

    const expectedTypes = ['tuktuk', 'car', 'bus', 'bike'];
    expectedTypes.forEach((t) => {
      const v = vehicles.find((cand) => cand.type === t);
      assert.ok(v, `Vehicle type ${t} exists in fleet`);
      assert.ok(v.group instanceof THREE.Group, `${t} has THREE.Group`);
      assert.ok(Array.isArray(v.glows), `${t} has glows array`);
      assert.ok(Array.isArray(v.tailGlows), `${t} has tailGlows array`);
      assert.ok(Array.isArray(v.wheelSpecs), `${t} has wheelSpecs array`);
      assert.ok(typeof v.radius === 'number' && v.radius > 0, `${t} has positive radius`);
      assert.ok(typeof v.halfLength === 'number' && v.halfLength > 0, `${t} has positive halfLength`);
      assert.ok(typeof v.halfWidth === 'number' && v.halfWidth > 0, `${t} has positive halfWidth`);
      assert.ok(typeof v.wheelRadius === 'number' && v.wheelRadius > 0, `${t} has positive wheelRadius`);
    });
  });

  test('2. Triangle budget constraint: Car <= 2500, Bus <= 4400, Bike <= 1800, TukTuk <= 2300', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    const budgets = {
      car: 2500,
      bus: 4400,
      bike: 1800,
      tuktuk: 2300
    };

    const typeTriCounts = {};

    vehicles.forEach((v) => {
      let triCount = 0;
      v.group.traverse((obj) => {
        if (obj.isMesh && obj.geometry && !obj.userData?.isGlow) {
          const geo = obj.geometry;
          const pos = geo.attributes.position;
          const tris = geo.index ? geo.index.count / 3 : (pos ? pos.count / 3 : 0);
          triCount += Math.round(tris);
        }
      });

      if (!typeTriCounts[v.type]) {
        typeTriCounts[v.type] = triCount;
      }
    });

    for (const [type, budget] of Object.entries(budgets)) {
      const actual = typeTriCounts[type];
      assert.ok(
        actual <= budget,
        `${type.toUpperCase()} triangle count ${actual} exceeds budget ${budget}`
      );
    }
  });

  test('3. Geometry integrity: No NaNs, finite bounding spheres, valid normals and UVs', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    vehicles.forEach((v) => {
      v.group.traverse((obj) => {
        if (obj.isMesh && obj.geometry && !obj.userData?.isGlow) {
          const geo = obj.geometry;
          geo.computeBoundingSphere();
          const bs = geo.boundingSphere;
          assert.ok(bs, `Mesh ${obj.name} has bounding sphere`);
          assert.ok(isFinite(bs.radius) && !isNaN(bs.radius) && bs.radius > 0, `Mesh ${obj.name} bounding sphere radius is finite`);

          const pos = geo.attributes.position;
          assert.ok(pos, `Mesh ${obj.name} has position attribute`);
          for (let i = 0; i < pos.array.length; i++) {
            assert.ok(!isNaN(pos.array[i]) && isFinite(pos.array[i]), `Mesh ${obj.name} has no NaN in position`);
          }

          const norm = geo.attributes.normal;
          if (norm) {
            for (let i = 0; i < norm.array.length; i++) {
              assert.ok(!isNaN(norm.array[i]) && isFinite(norm.array[i]), `Mesh ${obj.name} has no NaN in normal`);
            }
          }
        }
      });
    });
  });

  test('4. Draw call & mesh merging constraint: Max 1 mesh per material per vehicle (except plates)', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    vehicles.forEach((v) => {
      const materialUsage = new Map();
      v.group.traverse((obj) => {
        if (obj.isMesh && !obj.userData?.isGlow) {
          const mat = obj.material;
          const count = materialUsage.get(mat) || 0;
          materialUsage.set(mat, count + 1);
        }
      });

      for (const [mat, count] of materialUsage.entries()) {
        assert.strictEqual(
          count,
          1,
          `Vehicle ${v.type} has ${count} meshes for material ${mat.type} (${mat.color?.getHexString()}) - must be merged into 1 mesh`
        );
      }
    });
  });

  test('5. Wheel arch alignment and ground contact in both direction 1 and -1', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    vehicles.forEach((v) => {
      const isForward = v.direction === 1;
      const isReverse = v.direction === -1;
      assert.ok(isForward || isReverse, `Vehicle direction must be 1 or -1, got ${v.direction}`);

      v.wheelSpecs.forEach((w) => {
        // Ground contact check: bottom of tire touches ground at y = 0 relative to local origin
        const tireBottom = w.y - w.radius;
        assert.ok(
          Math.abs(tireBottom) < 0.05,
          `Wheel on ${v.type} bottom (${tireBottom}) should touch ground at local origin y=0`
        );

        // Check wheel symmetry and radius consistency
        assert.strictEqual(w.radius, v.wheelRadius, `Wheel radius matches vehicle wheelRadius`);
      });
    });
  });

  test('6. Dynamic brake-light glow, headlight glow, and honk() timer functionality', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    // Honk test
    ctx.traffic.honk(0);
    assert.ok(vehicles[0].honkTimer > 0, 'Honk timer started');
    let glowBoosted = true;
    vehicles[0].glows.forEach((gl) => {
      if (gl.scale.x <= (gl.userData.baseScaleX || 1.2)) glowBoosted = false;
    });
    assert.ok(glowBoosted, 'Glow boosted during honk');

    // Run updater to advance past honk duration (0.24s)
    ctx.updaters[0](0.3, 0.3);
    assert.strictEqual(vehicles[0].honkTimer, 0, 'Honk timer reset');
    let glowReset = true;
    vehicles[0].glows.forEach((gl) => {
      if (Math.abs(gl.scale.x - (gl.userData.baseScaleX || 1.2)) > 0.001) glowReset = false;
    });
    assert.ok(glowReset, 'Glow scale reset to base after honk timer expired');

    // Dynamic brake light test
    const car = vehicles.find((v) => v.type === 'car');
    ctx.camera.position.set(car.x, 5, car.z);
    car.targetSpeed = 0;
    car.currentSpeed = 10.0;
    ctx.updaters[0](0.016, 0.35);
    assert.ok(car.isBraking, 'Car isBraking flag is true');
    let tailGlowBoosted = true;
    car.tailGlows.forEach((tgl) => {
      if (tgl.scale.x <= (tgl.userData.baseScaleX || 0.8)) tailGlowBoosted = false;
    });
    assert.ok(tailGlowBoosted, 'Tail glows scaled up during braking');
  });

  test('7. Quality scaling across levels 0, 1, 2, 3', () => {
    setupTraffic(ctx);

    ctx.qualityListeners.forEach((fn) => fn(0));
    const activeQ0 = ctx.traffic.getCount();
    assert.strictEqual(activeQ0, 2, 'Level 0 has 2 active vehicles');

    ctx.qualityListeners.forEach((fn) => fn(1));
    const activeQ1 = ctx.traffic.getCount();
    assert.strictEqual(activeQ1, 3, 'Level 1 has 3 active vehicles');

    ctx.qualityListeners.forEach((fn) => fn(2));
    const activeQ2 = ctx.traffic.getCount();
    assert.strictEqual(activeQ2, 5, 'Level 2 has 5 active vehicles');

    ctx.qualityListeners.forEach((fn) => fn(3));
    const activeQ3 = ctx.traffic.getCount();
    assert.strictEqual(activeQ3, 6, 'Level 3 has 6 active vehicles');
  });

  test('8. StrictMode double-mount & disposer cleanliness: zero leaks', () => {
    let disposedGeo = 0;
    let disposedMat = 0;
    let disposedTex = 0;

    const origG = THREE.BufferGeometry.prototype.dispose;
    THREE.BufferGeometry.prototype.dispose = function() {
      disposedGeo++;
      origG.call(this);
    };
    const origM = THREE.Material.prototype.dispose;
    THREE.Material.prototype.dispose = function() {
      disposedMat++;
      origM.call(this);
    };
    const origT = THREE.Texture.prototype.dispose;
    THREE.Texture.prototype.dispose = function() {
      disposedTex++;
      origT.call(this);
    };

    const res = setupTraffic(ctx);
    assert.ok(ctx.scene.children.includes(res.trafficGroup), 'trafficGroup added');

    // First unmount
    ctx.disposers.forEach((d) => d());
    assert.ok(!ctx.scene.children.includes(res.trafficGroup), 'trafficGroup removed from scene');
    assert.strictEqual(ctx.traffic, undefined, 'ctx.traffic removed');
    const firstGeo = disposedGeo;
    const firstMat = disposedMat;
    const firstTex = disposedTex;
    assert.ok(firstGeo > 0 && firstMat > 0 && firstTex > 0, 'Disposables disposed');

    // Second mount & unmount
    const ctx2 = createMockCtx();
    setupTraffic(ctx2);
    ctx2.disposers.forEach((d) => d());
    const secondGeo = disposedGeo - firstGeo;
    const secondMat = disposedMat - firstMat;
    const secondTex = disposedTex - firstTex;

    assert.strictEqual(secondGeo, firstGeo, 'Identical geometry disposal count across mounts');
    assert.strictEqual(secondMat, firstMat, 'Identical material disposal count across mounts');
    assert.strictEqual(secondTex, firstTex, 'Identical texture disposal count across mounts');

    THREE.BufferGeometry.prototype.dispose = origG;
    THREE.Material.prototype.dispose = origM;
    THREE.Texture.prototype.dispose = origT;
  });

  test('9. Arch liners and mudguards sit over wheels: centroids >= wheel axle height', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    vehicles.forEach((v) => {
      let archTriCount = 0;
      v.group.traverse((mesh) => {
        if (!mesh.isMesh) return;
        // Arch liners and mudguards are in body paint, green body, or dark metal
        if (mesh.material.opacity < 1) return; // glass
        if (mesh.material.metalness > 0.8 && mesh.material.roughness < 0.3) return; // chrome
        if (mesh.material.roughness === 1) return; // bulbs
        if (mesh.material.map) return; // plates

        const geo = mesh.geometry;
        const pos = geo.attributes.position;
        const index = geo.index;
        const count = index ? index.count / 3 : pos.count / 3;

        for (let i = 0; i < count; i++) {
          let a = i * 3;
          let b = i * 3 + 1;
          let c = i * 3 + 2;
          if (index) {
            a = index.getX(a);
            b = index.getX(b);
            c = index.getX(c);
          }
          const pA = new THREE.Vector3(pos.getX(a), pos.getY(a), pos.getZ(a));
          const pB = new THREE.Vector3(pos.getX(b), pos.getY(b), pos.getZ(b));
          const pC = new THREE.Vector3(pos.getX(c), pos.getY(c), pos.getZ(c));
          const centroid = new THREE.Vector3().add(pA).add(pB).add(pC).divideScalar(3);

          for (const w of v.wheelSpecs) {
            const rA = Math.hypot(pA.x - w.x, pA.y - w.y);
            const rB = Math.hypot(pB.x - w.x, pB.y - w.y);
            const rC = Math.hypot(pC.x - w.x, pC.y - w.y);
            const rAvg = (rA + rB + rC) / 3;
            const maxRDiff = Math.max(Math.abs(rA - rB), Math.abs(rB - rC), Math.abs(rA - rC));

            // Cylindrical barrel of arch liner or mudguard:
            const isBarrel = (maxRDiff < 0.005) &&
              (rAvg >= w.radius * 0.95 && rAvg <= w.radius * 1.35) &&
              (Math.abs(centroid.z - w.z) < 0.25);
            // Semi-circle end cap of arch liner:
            const isCap = (Math.min(rA, rB, rC) < 0.01) &&
              (Math.max(rA, rB, rC) >= w.radius * 0.95 && Math.max(rA, rB, rC) <= w.radius * 1.35) &&
              (Math.abs(centroid.z - w.z) < 0.25);

            if (isBarrel || isCap) {
              archTriCount++;
              assert.ok(
                centroid.y >= w.y - 0.005,
                `Triangle centroid y (${centroid.y.toFixed(3)}) is below wheel axle (${w.y}) on ${v.type}`
              );
            }
          }
        }
      });
      assert.ok(archTriCount > 0, `Found arch liner/mudguard triangles on ${v.type}`);
    });
  });

  test('10. Glass rake directions: car front glass leans rearward, rear glass leans forward', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    const car = vehicles.find((v) => v.type === 'car');
    let carGlassMesh;
    car.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow && obj.material.opacity < 1 && obj.material.transparent) {
        carGlassMesh = obj;
      }
    });
    assert.ok(carGlassMesh, 'Found car glass mesh');

    const cPos = carGlassMesh.geometry.attributes.position;
    let fTopX = 0;
    let fBottomX = 0;
    let fMaxY = -Infinity;
    let fMinY = Infinity;
    let rTopX = 0;
    let rBottomX = 0;
    let rMaxY = -Infinity;
    let rMinY = Infinity;

    for (let i = 0; i < cPos.count; i++) {
      const x = cPos.getX(i);
      const y = cPos.getY(i);
      if (x > 0.35) {
        if (y > fMaxY) {
          fMaxY = y;
          fTopX = x;
        }
        if (y < fMinY) {
          fMinY = y;
          fBottomX = x;
        }
      } else if (x < -1.0) {
        if (y > rMaxY) {
          rMaxY = y;
          rTopX = x;
        }
        if (y < rMinY) {
          rMinY = y;
          rBottomX = x;
        }
      }
    }

    assert.ok(
      fTopX < fBottomX,
      `Car front glass top x (${fTopX.toFixed(3)}) must be < bottom x (${fBottomX.toFixed(3)}) (leaning rearward)`
    );
    assert.ok(
      rTopX > rBottomX,
      `Car rear glass top x (${rTopX.toFixed(3)}) must be > bottom x (${rBottomX.toFixed(3)}) (leaning forward)`
    );

    // Also verify tuk-tuk windshield leans rearward
    const tuk = vehicles.find((v) => v.type === 'tuktuk');
    let tukGlassMesh;
    tuk.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow && obj.material.opacity < 1 && obj.material.transparent) {
        tukGlassMesh = obj;
      }
    });
    assert.ok(tukGlassMesh, 'Found tuk-tuk glass mesh');
    assert.ok(tukGlassMesh.rotation.z > 0, 'Tuk-tuk windshield has positive rotation.z (leaning rearward)');
  });

  test('11. Wheel arch tops clear wheel tops on car and bus: arch top y >= wheel.y + wheel.radius', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    ['car', 'bus'].forEach((type) => {
      const v = vehicles.find((cand) => cand.type === type);
      v.wheelSpecs.forEach((w) => {
        let maxArchY = -Infinity;
        v.group.traverse((obj) => {
          if (!obj.isMesh) return;
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const y = pos.getY(i);
            const z = pos.getZ(i);
            if (Math.abs(x - w.x) < 0.05 && Math.abs(z - w.z) < 0.3) {
              if (y > maxArchY && y <= w.y + w.radius + 0.35) {
                maxArchY = y;
              }
            }
          }
        });
        const wheelTop = w.y + w.radius;
        assert.ok(
          maxArchY >= wheelTop - 0.005,
          `${type} arch top (${maxArchY.toFixed(3)}) is below wheel top (${wheelTop.toFixed(3)})`
        );
      });
    });
  });

  test('12. Car door-cut strips do not overlap wheel x-ranges', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    const car = vehicles.find((v) => v.type === 'car');

    let carDarkTrimMesh;
    car.group.traverse((obj) => {
      if (obj.isMesh && obj.material.roughness === 0.5 && obj.material.metalness === 0.7) {
        carDarkTrimMesh = obj;
      }
    });
    assert.ok(carDarkTrimMesh, 'Found car dark trim mesh');

    const dtPos = carDarkTrimMesh.geometry.attributes.position;
    const dtIdx = carDarkTrimMesh.geometry.index;
    const dtCount = dtIdx ? dtIdx.count / 3 : dtPos.count / 3;
    const doorCutXCoords = [];

    for (let i = 0; i < dtCount; i++) {
      let a = i * 3;
      let b = i * 3 + 1;
      let c = i * 3 + 2;
      if (dtIdx) {
        a = dtIdx.getX(a);
        b = dtIdx.getX(b);
        c = dtIdx.getX(c);
      }
      const cy = (dtPos.getY(a) + dtPos.getY(b) + dtPos.getY(c)) / 3;
      const cz = (dtPos.getZ(a) + dtPos.getZ(b) + dtPos.getZ(c)) / 3;
      const cx = (dtPos.getX(a) + dtPos.getX(b) + dtPos.getX(c)) / 3;

      // Door cuts are vertical strips placed at |z| ~ 0.77 with y in [0.28, 0.80]
      if (Math.abs(cz) >= 0.76 && Math.abs(cz) <= 0.78 && cy > 0.35 && cy < 0.75) {
        doorCutXCoords.push(cx);
      }
    }

    assert.ok(doorCutXCoords.length > 0, 'Found car door cut triangles');
    doorCutXCoords.forEach((cx) => {
      car.wheelSpecs.forEach((w) => {
        const minExcl = w.x - (w.radius + 0.1);
        const maxExcl = w.x + (w.radius + 0.1);
        assert.ok(
          cx < minExcl || cx > maxExcl,
          `Door cut x=${cx.toFixed(3)} falls inside wheel exclusion zone [${minExcl.toFixed(3)}, ${maxExcl.toFixed(3)}]`
        );
      });
    });
  });

  test('13. Bus step-wells and door leaves do not overlap any wheel x-range (wheel.x ± wheel.radius)', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    const bus = vehicles.find((v) => v.type === 'bus');
    assert.ok(bus, 'Found bus in fleet');

    let metalMesh;
    bus.group.traverse((obj) => {
      if (obj.isMesh && obj.material.roughness === 0.5 && obj.material.metalness === 0.7) {
        metalMesh = obj;
      }
    });
    assert.ok(metalMesh, 'Found bus dark metal mesh');

    const pos = metalMesh.geometry.attributes.position;
    const triCount = pos.count / 3;

    // Spatial hash map to cluster connected triangles
    const vertMap = new Map();
    function vKey(x, y, z) {
      return (Math.round(x * 1000) / 1000) + ',' + (Math.round(y * 1000) / 1000) + ',' + (Math.round(z * 1000) / 1000);
    }

    const triAdj = Array.from({ length: triCount }, () => []);
    for (let i = 0; i < triCount; i++) {
      for (let v = 0; v < 3; v++) {
        const key = vKey(pos.getX(i * 3 + v), pos.getY(i * 3 + v), pos.getZ(i * 3 + v));
        let list = vertMap.get(key);
        if (!list) {
          list = [];
          vertMap.set(key, list);
        }
        for (const other of list) {
          triAdj[i].push(other);
          triAdj[other].push(i);
        }
        list.push(i);
      }
    }

    const visited = new Uint8Array(triCount);
    const clusters = [];
    for (let i = 0; i < triCount; i++) {
      if (visited[i]) continue;
      visited[i] = 1;
      const queue = [i];
      const box = new THREE.Box3();
      while (queue.length > 0) {
        const cur = queue.pop();
        for (let v = 0; v < 3; v++) {
          box.expandByPoint(new THREE.Vector3(pos.getX(cur * 3 + v), pos.getY(cur * 3 + v), pos.getZ(cur * 3 + v)));
        }
        for (const neighbor of triAdj[cur]) {
          if (!visited[neighbor]) {
            visited[neighbor] = 1;
            queue.push(neighbor);
          }
        }
      }
      const size = new THREE.Vector3();
      box.getSize(size);
      clusters.push({ box, size });
    }

    const stepWellBoxes = [];
    const doorLeafBoxes = [];

    clusters.forEach((c) => {
      const isStepWell = Math.abs(c.size.y - 0.48) < 0.02 && Math.abs(c.size.z - 0.38) < 0.02;
      const isDoorLeaf = Math.abs(c.size.y - 1.58) < 0.02 && Math.abs(c.size.x - 0.22) < 0.02;
      if (isStepWell) stepWellBoxes.push(c.box);
      if (isDoorLeaf) doorLeafBoxes.push(c.box);
    });

    assert.strictEqual(stepWellBoxes.length, 2, 'Found exactly 2 step-wells (front & rear)');
    assert.strictEqual(doorLeafBoxes.length, 4, 'Found exactly 4 door leaves (2 front & 2 rear)');

    const doorElements = [
      ...stepWellBoxes.map((b) => ({ type: 'step-well', box: b })),
      ...doorLeafBoxes.map((b) => ({ type: 'door-leaf', box: b }))
    ];

    doorElements.forEach((elem) => {
      bus.wheelSpecs.forEach((w) => {
        const minW = w.x - w.radius;
        const maxW = w.x + w.radius;
        const overlaps = Math.max(elem.box.min.x, minW) <= Math.min(elem.box.max.x, maxW);
        assert.ok(
          !overlaps,
          `Bus ${elem.type} [${elem.box.min.x.toFixed(2)}, ${elem.box.max.x.toFixed(2)}] overlaps wheel at x=${w.x} [${minW.toFixed(2)}, ${maxW.toFixed(2)}]`
        );
      });
    });
  });

  test('14. Vehicle lights, glow sprites, nightFactor scaling & resting scale assertions', () => {
    // (a) Test visibility at k=0.4 (afternoon, lightK=0) vs k=0.5 (dawn, lightK=0) vs k=0.8 (dusk) vs k=1.0 (night, lightK=1)
    ctx.nightFactor = 0.4; // 15:00 afternoon -> lightK = 0.0
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    // In afternoon (k=0.4, lightK=0), run an update step without honk or braking
    ctx.updaters[0](0.016, 0.0);
    vehicles.forEach((v) => {
      v.glows.forEach((gl) => {
        assert.strictEqual(gl.visible, false, `${v.type} headlight sprite should be invisible at k=0.4 (afternoon) when not honking`);
      });
      v.tailGlows.forEach((tgl) => {
        assert.strictEqual(tgl.visible, false, `${v.type} tail sprite should be invisible at k=0.4 (afternoon) when not braking`);
      });
    });

    // Check bulb emissive intensities in daytime (lightK=0)
    const hlMat = ctx.emissiveMaterials.find((m) => m.material.color.getHex() === 0xfffbeb)?.material;
    const tlMat = ctx.emissiveMaterials.find((m) => m.material.color.getHex() === 0xef4444)?.material;
    const ambMat = ctx.emissiveMaterials.find((m) => m.material.color.getHex() === 0xf59e0b)?.material;
    if (hlMat) assert.ok(Math.abs(hlMat.emissiveIntensity - 2.4 * 0.05) < 0.01, 'Headlight bulb emissive is 0.05 * base at lightK=0');
    if (tlMat) assert.ok(Math.abs(tlMat.emissiveIntensity - 2.0 * 0.25) < 0.01, 'Tail bulb emissive is 0.25 * base at lightK=0');
    if (ambMat) assert.ok(Math.abs(ambMat.emissiveIntensity - 2.2 * 0.6) < 0.01, 'Amber LED emissive is 0.6 * base at lightK=0');

    // Case: k=0.5 (dawn) -> smoothstep(0.55, 0.85, 0.5) is 0, lights stay OFF
    ctx.nightFactor = 0.5;
    ctx.updaters[0](0.016, 0.02);
    vehicles.forEach((v) => {
      v.glows.forEach((gl) => {
        assert.strictEqual(gl.visible, false, `${v.type} headlight sprite should be invisible at k=0.5 (dawn) when not honking`);
      });
      v.tailGlows.forEach((tgl) => {
        assert.strictEqual(tgl.visible, false, `${v.type} tail sprite should be invisible at k=0.5 (dawn) when not braking`);
      });
    });

    // Daytime honk should show headlight glow sprites even with lightK=0
    ctx.traffic.honk(0);
    assert.strictEqual(vehicles[0].glows[0].visible, true, 'Headlight sprite becomes visible on honk during daytime');

    // Daytime braking should show tail glow sprites even with lightK=0
    const car = vehicles.find((v) => v.type === 'car');
    car.targetSpeed = 0;
    car.currentSpeed = 10.0;
    ctx.updaters[0](0.016, 0.05);
    assert.ok(car.isBraking, 'Car is braking');
    car.tailGlows.forEach((tgl) => {
      assert.strictEqual(tgl.visible, true, 'Car tail sprite becomes visible when braking during daytime');
    });

    // Case: k=0.8 (dusk) -> smoothstep(0.55, 0.85, 0.8) is ~0.926 > 0.05 (mostly on)
    ctx.nightFactor = 0.8;
    // Advance past honk duration and reset braking
    car.targetSpeed = car.baseSpeed;
    car.currentSpeed = car.baseSpeed;
    ctx.updaters[0](0.3, 0.35);
    assert.strictEqual(vehicles[0].honkTimer, 0, 'Honk timer expired');
    assert.strictEqual(car.isBraking, false, 'Car is not braking');

    vehicles.forEach((v) => {
      v.glows.forEach((gl) => {
        assert.strictEqual(gl.visible, true, `${v.type} headlight sprite should be visible at k=0.8 (dusk)`);
      });
      v.tailGlows.forEach((tgl) => {
        assert.strictEqual(tgl.visible, true, `${v.type} tail sprite should be visible at k=0.8 (dusk)`);
      });
    });

    // Night time (k=1.0) -> lightK = 1.0 (full on)
    ctx.nightFactor = 1.0;
    ctx.updaters[0](0.016, 0.4);

    vehicles.forEach((v) => {
      v.glows.forEach((gl) => {
        assert.strictEqual(gl.visible, true, `${v.type} headlight sprite should be visible at k=1.0 (night)`);
      });
      v.tailGlows.forEach((tgl) => {
        assert.strictEqual(tgl.visible, true, `${v.type} tail sprite should be visible at k=1.0 (night)`);
      });
    });

    // Check bulb emissive intensities at night (lightK=1.0)
    if (hlMat) assert.ok(Math.abs(hlMat.emissiveIntensity - 2.4) < 0.01, 'Headlight bulb emissive is full at night');
    if (tlMat) assert.ok(Math.abs(tlMat.emissiveIntensity - 2.0) < 0.01, 'Tail bulb emissive is full at night');
    if (ambMat) assert.ok(Math.abs(ambMat.emissiveIntensity - 2.2) < 0.01, 'Amber LED emissive is full at night');

    // (b) Every glow sprite retains userData.baseScaleX / baseScaleY, honk/brake boosts pass
    vehicles.forEach((v) => {
      v.glows.forEach((gl) => {
        assert.ok(typeof gl.userData.baseScaleX === 'number' && gl.userData.baseScaleX > 0, `${v.type} headlight sprite has positive baseScaleX`);
        assert.ok(typeof gl.userData.baseScaleY === 'number' && gl.userData.baseScaleY > 0, `${v.type} headlight sprite has positive baseScaleY`);
      });
      v.tailGlows.forEach((tgl) => {
        assert.ok(typeof tgl.userData.baseScaleX === 'number' && tgl.userData.baseScaleX > 0, `${v.type} tail sprite has positive baseScaleX`);
        assert.ok(typeof tgl.userData.baseScaleY === 'number' && tgl.userData.baseScaleY > 0, `${v.type} tail sprite has positive baseScaleY`);
      });
    });

    // Honk boost check: exactly 1.25x
    ctx.traffic.honk(0);
    vehicles[0].glows.forEach((gl) => {
      const expectedScaleX = gl.userData.baseScaleX * 1.25;
      const expectedScaleY = gl.userData.baseScaleY * 1.25;
      assert.ok(Math.abs(gl.scale.x - expectedScaleX) < 1e-4, 'Honk boosts scale.x by 1.25x');
      assert.ok(Math.abs(gl.scale.y - expectedScaleY) < 1e-4, 'Honk boosts scale.y by 1.25x');
    });

    // Brake boost check: exactly 1.3x
    car.targetSpeed = 0;
    car.currentSpeed = 10.0;
    ctx.updaters[0](0.016, 0.5);
    assert.ok(car.isBraking, 'Car is braking');
    car.tailGlows.forEach((tgl) => {
      const expectedScaleX = tgl.userData.baseScaleX * 1.3;
      const expectedScaleY = tgl.userData.baseScaleY * 1.3;
      assert.ok(Math.abs(tgl.scale.x - expectedScaleX) < 1e-4, 'Brake boosts tail scale.x by 1.3x');
      assert.ok(Math.abs(tgl.scale.y - expectedScaleY) < 1e-4, 'Brake boosts tail scale.y by 1.3x');
    });

    // (c) No glow sprite has resting scale > 0.6
    vehicles.forEach((v) => {
      v.glows.forEach((gl) => {
        assert.ok(gl.userData.baseScaleX <= 0.6, `${v.type} headlight baseScaleX (${gl.userData.baseScaleX}) <= 0.6`);
        assert.ok(gl.userData.baseScaleY <= 0.6, `${v.type} headlight baseScaleY (${gl.userData.baseScaleY}) <= 0.6`);
      });
      v.tailGlows.forEach((tgl) => {
        assert.ok(tgl.userData.baseScaleX <= 0.6, `${v.type} tail baseScaleX (${tgl.userData.baseScaleX}) <= 0.6`);
        assert.ok(tgl.userData.baseScaleY <= 0.6, `${v.type} tail baseScaleY (${tgl.userData.baseScaleY}) <= 0.6`);
      });
    });

    // Clean up
    ctx.disposers.forEach((d) => d());
  });

  test('15. Fixture-aligned glow planes: outward normal orientations and shadow exclusion', () => {
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    // Trigger shadow casting on vehicles by putting them in shadow range
    ctx.camera.position.set(0, 5, 0);
    vehicles.forEach((v) => {
      v.x = 0;
      v.z = 10;
    });
    ctx.updaters[0](0.25, 0.0); // run AI + shadow traverse

    vehicles.forEach((v) => {
      // Headlight glows check
      assert.ok(v.glows.length > 0, `${v.type} has headlight glows`);
      v.glows.forEach((gl) => {
        assert.ok(gl.isMesh, `${v.type} headlight glow is a THREE.Mesh`);
        assert.strictEqual(gl.userData.isGlow, true, 'Headlight glow marked with userData.isGlow');
        assert.strictEqual(gl.castShadow, false, `${v.type} headlight glow does not cast shadow`);
        assert.strictEqual(gl.receiveShadow, false, `${v.type} headlight glow does not receive shadow`);
        assert.strictEqual(gl.renderOrder, 2, 'Headlight glow renderOrder is 2');

        // Check outward normal facing +X:
        // Plane normal is rotated by rotation.y around Y. Normal vector nx = sin(rotation.y).
        // For +X facing, sin(rotation.y) must be strongly positive (> 0.85).
        const nx = Math.sin(gl.rotation.y);
        assert.ok(
          nx > 0.85,
          `${v.type} headlight glow normal nx (${nx.toFixed(3)}) faces outward along +X (rotation.y: ${gl.rotation.y.toFixed(3)})`
        );
      });

      // Tail glows check
      assert.ok(v.tailGlows.length > 0, `${v.type} has tail glows`);
      v.tailGlows.forEach((tgl) => {
        assert.ok(tgl.isMesh, `${v.type} tail glow is a THREE.Mesh`);
        assert.strictEqual(tgl.userData.isGlow, true, 'Tail glow marked with userData.isGlow');
        assert.strictEqual(tgl.castShadow, false, `${v.type} tail glow does not cast shadow`);
        assert.strictEqual(tgl.receiveShadow, false, `${v.type} tail glow does not receive shadow`);
        assert.strictEqual(tgl.renderOrder, 2, 'Tail glow renderOrder is 2');

        // Check outward normal facing -X:
        // For -X facing, sin(rotation.y) must be strongly negative (< -0.85).
        const nx = Math.sin(tgl.rotation.y);
        assert.ok(
          nx < -0.85,
          `${v.type} tail glow normal nx (${nx.toFixed(3)}) faces outward along -X (rotation.y: ${tgl.rotation.y.toFixed(3)})`
        );
      });
    });

    // Verify car headlight yaw (+/-0.22)
    const car = vehicles.find((v) => v.type === 'car');
    assert.strictEqual(car.glows.length, 2, 'Car has 2 headlight glows');
    const yaws = car.glows.map((g) => Math.round((g.rotation.y - Math.PI / 2) * 100) / 100);
    assert.ok(
      yaws.includes(0.22) && yaws.includes(-0.22),
      `Car headlight glows use +/-0.22 yaw (got ${yaws.join(', ')})`
    );

    ctx.disposers.forEach((d) => d());
  });

  test('16. Tuk-tuk front number plate is mounted above headlight and front mudguard', () => {
    ctx = createMockCtx();
    setupTraffic(ctx);

    const tuk = ctx.traffic.getVehicles().find((v) => v.type === 'tuktuk');
    assert.ok(tuk, 'Tuktuk found in fleet');

    let plateMesh = null;
    tuk.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow && obj.material?.map) {
        // Exclude 1x1 glow planes
        if (obj.geometry?.parameters?.width === 1 && obj.geometry?.parameters?.height === 1) return;
        plateMesh = obj;
      }
    });

    assert.ok(plateMesh, 'Tuk-tuk plate mesh found');
    const pos = plateMesh.geometry.attributes.position;
    let frontYMin = Infinity;
    let frontYMax = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) > 0.5) {
        // Front plate vertices
        const y = pos.getY(i);
        if (y < frontYMin) frontYMin = y;
        if (y > frontYMax) frontYMax = y;
      }
    }

    assert.ok(frontYMin < Infinity, 'Front plate vertices exist');
    // Headlight pod is at y=0.62 with radius 0.105 (top at y=0.725)
    // Mudguard is at y=0.26 with radius 0.28 (top at y=0.54)
    // Windshield bottom is at y ≈ 0.89
    assert.ok(
      frontYMin > 0.725,
      `Tuk-tuk front plate bottom Y (${frontYMin.toFixed(3)}) is strictly above headlight top (y=0.725)`
    );
    assert.ok(
      frontYMin > 0.54,
      `Tuk-tuk front plate bottom Y (${frontYMin.toFixed(3)}) is strictly above mudguard top (y=0.54)`
    );
    assert.ok(
      frontYMax < 0.89,
      `Tuk-tuk front plate top Y (${frontYMax.toFixed(3)}) is below windshield bottom (y ≈ 0.89)`
    );

    ctx.disposers.forEach((d) => d());
  });

  test('17. Polish pass: Tuk-tuk driver khaki & skin, motorcycle blue jacket & helmet, rider arms meeting grips, bus partition & BMTC fascia', () => {
    ctx = createMockCtx();
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();

    // 1. Tuk-tuk driver check
    const tuk = vehicles.find((v) => v.type === 'tuktuk');
    assert.ok(tuk, 'Tuktuk found');
    let khakiMesh = null;
    let skinMesh = null;
    let darkCapFound = false;

    tuk.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow) {
        const hex = obj.material.color?.getHexString();
        if (hex === 'c29b62') khakiMesh = obj;
        if (hex === '9c6142') skinMesh = obj;
        if (hex === '27272a') {
          // Check for cap brim in dark metal mesh
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            if (pos.getY(i) > 1.18 && pos.getX(i) > 0.05 && pos.getX(i) < 0.20) {
              darkCapFound = true;
              break;
            }
          }
        }
      }
    });
    assert.ok(khakiMesh, 'Tuk-tuk has khaki shirt mesh (torso + arms)');
    assert.ok(skinMesh, 'Tuk-tuk has skin-tone head mesh');
    assert.ok(darkCapFound, 'Tuk-tuk driver cap stays in dark metal mesh');

    // 2. Motorcycle rider & coloured helmet check
    const bike = vehicles.find((v) => v.type === 'bike');
    assert.ok(bike, 'Bike found');
    let riderMesh = null;
    let helmetMesh = null;
    let visorFound = false;

    bike.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow) {
        const hex = obj.material.color?.getHexString();
        if (hex === '2563eb') riderMesh = obj;
        if (hex === 'dc2626') helmetMesh = obj;
        if (hex === 'bae6fd') {
          // Check for visor in glass mesh
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            if (pos.getY(i) > 1.25) visorFound = true;
          }
        }
      }
    });
    assert.ok(riderMesh, 'Motorcycle rider has mid-blue jacket (riderJacketMat: #2563eb)');
    assert.ok(helmetMesh, 'Motorcycle has coloured helmet mesh (helmetMat: #dc2626)');
    assert.ok(visorFound, 'Motorcycle keeps curved glass visor');

    // 3. Rider arms meeting grips (0.40, 0.88, +/-0.30) within 0.05
    const gripLeft = new THREE.Vector3(0.40, 0.88, -0.30);
    const gripRight = new THREE.Vector3(0.40, 0.88, 0.30);

    // Verify userData endpoint vectors
    assert.ok(bike.group.userData.riderForearmEndLeft, 'Bike has left forearm endpoint');
    assert.ok(bike.group.userData.riderForearmEndRight, 'Bike has right forearm endpoint');
    const distUdLeft = bike.group.userData.riderForearmEndLeft.distanceTo(gripLeft);
    const distUdRight = bike.group.userData.riderForearmEndRight.distanceTo(gripRight);
    assert.ok(distUdLeft < 0.05, `Left forearm endpoint distance ${distUdLeft.toFixed(4)} is < 0.05`);
    assert.ok(distUdRight < 0.05, `Right forearm endpoint distance ${distUdRight.toFixed(4)} is < 0.05`);

    // Verify actual vertex proximity in rider mesh
    const rPos = riderMesh.geometry.attributes.position;
    let minDLeft = Infinity;
    let minDRight = Infinity;
    const pt = new THREE.Vector3();
    for (let i = 0; i < rPos.count; i++) {
      pt.set(rPos.getX(i), rPos.getY(i), rPos.getZ(i));
      const dl = pt.distanceTo(gripLeft);
      const dr = pt.distanceTo(gripRight);
      if (dl < minDLeft) minDLeft = dl;
      if (dr < minDRight) minDRight = dr;
    }
    assert.ok(minDLeft < 0.05, `Rider mesh left wrist vertex is within 0.05 of left grip (got ${minDLeft.toFixed(4)})`);
    assert.ok(minDRight < 0.05, `Rider mesh right wrist vertex is within 0.05 of right grip (got ${minDRight.toFixed(4)})`);

    // 4. Bus front cab partition, driver silhouette & BMTC front fascia panel
    const bus = vehicles.find((v) => v.type === 'bus');
    assert.ok(bus, 'Bus found');
    let fasciaMesh = null;
    let partitionFound = false;
    let driverCapFound = false;
    let busKhakiMesh = null;
    let busSkinMesh = null;

    bus.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow) {
        const hex = obj.material.color?.getHexString();
        if (hex === 'c29b62') busKhakiMesh = obj;
        if (hex === '9c6142') busSkinMesh = obj;
        if (obj.material?.map && obj.geometry?.parameters?.width === 0.02 && obj.geometry?.parameters?.height === 0.20) {
          fasciaMesh = obj;
        }
        if (hex === '27272a') {
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const y = pos.getY(i);
            const z = pos.getZ(i);
            // Cab partition is around x=3.10, y=1.85, z=0.60
            if (x > 3.05 && x < 3.20 && y > 1.70 && z > 0.40) partitionFound = true;
            // Driver cap is around x=3.35, y=2.15, z=0.60
            if (x > 3.25 && x < 3.50 && y > 2.15 && z > 0.40) driverCapFound = true;
          }
        }
      }
    });

    assert.ok(fasciaMesh, 'Bus has BMTC front fascia panel mesh');
    assert.ok(fasciaMesh.position.x >= 3.85, `Fascia is mounted on front hull: ${fasciaMesh.position.x}`);
    assert.ok(partitionFound, 'Bus has dark cab partition behind windscreen');
    assert.ok(driverCapFound, 'Bus has driver dark cap behind windscreen');
    assert.ok(busKhakiMesh, 'Bus driver wears khaki uniform shirt and arms (khakiMat)');
    assert.ok(busSkinMesh, 'Bus driver has skin-tone head (skinMat)');

    ctx.disposers.forEach((d) => d());
  });

  test('18. Tuk-tuk seating & driver raycast: downward ray hits driver (skin/khaki) and passenger bench (tukSeatMat) at y >= 0.50', () => {
    ctx = createMockCtx();
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    const tuk = vehicles.find((v) => v.type === 'tuktuk');
    assert.ok(tuk, 'Tuktuk found');

    tuk.group.position.set(0, 0, 0);
    tuk.group.rotation.set(0, 0, 0);
    tuk.group.updateMatrixWorld(true);

    const targetMeshes = [];
    tuk.group.traverse((obj) => {
      // Exclude green canopy and glow planes
      if (obj.isMesh && !obj.userData?.isGlow && obj.material.color?.getHexString() !== '15803d') {
        targetMeshes.push(obj);
      }
    });

    const raycaster = new THREE.Raycaster();

    // 1. Driver raycast at (0.03, y=1.5, 0)
    raycaster.set(new THREE.Vector3(0.03, 1.5, 0), new THREE.Vector3(0, -1, 0));
    const driverHits = raycaster.intersectObjects(targetMeshes);
    assert.ok(driverHits.length > 0, 'Driver raycast must have at least one hit');
    const firstDriverHit = driverHits[0];
    const driverHex = firstDriverHit.object.material.color?.getHexString();
    assert.notStrictEqual(driverHex, 'facc15', 'First driver hit must NOT be yellow body material');
    assert.ok(firstDriverHit.point.y >= 0.50, `First driver hit y (${firstDriverHit.point.y.toFixed(3)}) must be >= 0.50`);
    assert.ok(
      driverHex === 'c29b62' || driverHex === '9c6142',
      `First driver hit material must be khaki (#c29b62) or skin (#9c6142), got #${driverHex}`
    );

    // 2. Passenger raycast at (-0.55, y=1.5, 0)
    raycaster.set(new THREE.Vector3(-0.55, 1.5, 0), new THREE.Vector3(0, -1, 0));
    const passHits = raycaster.intersectObjects(targetMeshes);
    assert.ok(passHits.length > 0, 'Passenger raycast must have at least one hit');
    const firstPassHit = passHits[0];
    const passHex = firstPassHit.object.material.color?.getHexString();
    assert.notStrictEqual(passHex, 'facc15', 'First passenger hit must NOT be yellow body material');
    assert.ok(firstPassHit.point.y >= 0.50, `First passenger hit y (${firstPassHit.point.y.toFixed(3)}) must be >= 0.50`);
    assert.strictEqual(passHex, '1c1917', 'First passenger hit must be tukSeatMat (black vinyl #1c1917)');

    ctx.disposers.forEach((d) => d());
  });

  test('19. Bus passenger seats raycast: 17 benches hit busSeatMat at y >= 1.60, aisle hits floor at y ≈ 1.41', () => {
    ctx = createMockCtx();
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    const bus = vehicles.find((v) => v.type === 'bus');
    assert.ok(bus, 'Bus found');

    bus.group.position.set(0, 0, 0);
    bus.group.rotation.set(0, 0, 0);
    bus.group.updateMatrixWorld(true);

    const targetMeshes = [];
    bus.group.traverse((obj) => {
      if (obj.isMesh && !obj.userData?.isGlow) {
        targetMeshes.push(obj);
      }
    });

    const rightSideX = [2.0, 1.4, 0.8, 0.2, -0.4, -1.0, -1.6, -2.2, -2.8, -3.3];
    const leftSideX = [2.0, 1.4, 0.8, 0.2, -2.0, -2.6, -3.2];
    const raycaster = new THREE.Raycaster();

    // Verify all 10 right-side benches at z = +0.72
    for (const x of rightSideX) {
      raycaster.set(new THREE.Vector3(x, 2.2, 0.72), new THREE.Vector3(0, -1, 0));
      const hits = raycaster.intersectObjects(targetMeshes);
      assert.ok(hits.length > 0, `Right bench at x=${x} must be hit`);
      const first = hits[0];
      const hex = first.object.material.color?.getHexString();
      assert.strictEqual(hex, '1e3a8a', `Bench at (${x}, 0.72) must hit busSeatMat (#1e3a8a)`);
      assert.ok(first.point.y >= 1.60, `Bench at (${x}, 0.72) hit y (${first.point.y.toFixed(3)}) must be >= 1.60`);
    }

    // Verify all 7 left-side benches at z = -0.72
    for (const x of leftSideX) {
      raycaster.set(new THREE.Vector3(x, 2.2, -0.72), new THREE.Vector3(0, -1, 0));
      const hits = raycaster.intersectObjects(targetMeshes);
      assert.ok(hits.length > 0, `Left bench at x=${x} must be hit`);
      const first = hits[0];
      const hex = first.object.material.color?.getHexString();
      assert.strictEqual(hex, '1e3a8a', `Bench at (${x}, -0.72) must hit busSeatMat (#1e3a8a)`);
      assert.ok(first.point.y >= 1.60, `Bench at (${x}, -0.72) hit y (${first.point.y.toFixed(3)}) must be >= 1.60`);
    }

    // Verify aisle raycast at (0, 2.2, 0)
    raycaster.set(new THREE.Vector3(0, 2.2, 0), new THREE.Vector3(0, -1, 0));
    const aisleHits = raycaster.intersectObjects(targetMeshes);
    assert.ok(aisleHits.length > 0, 'Aisle raycast must hit bus floor');
    const aisleHit = aisleHits[0];
    assert.ok(
      Math.abs(aisleHit.point.y - 1.41) <= 0.05,
      `Aisle hit y (${aisleHit.point.y.toFixed(3)}) must be floor around 1.41 ± 0.05`
    );

    ctx.disposers.forEach((d) => d());
  });

  test('20. Bus seat layout bounding boxes do not overlap door zones, driver cab, and seat triangle budget <= 900', () => {
    ctx = createMockCtx();
    setupTraffic(ctx);
    const vehicles = ctx.traffic.getVehicles();
    const bus = vehicles.find((v) => v.type === 'bus');
    assert.ok(bus, 'Bus found');

    let seatMesh = null;
    bus.group.traverse((obj) => {
      if (obj.isMesh && obj.material.color?.getHexString() === '1e3a8a') {
        seatMesh = obj;
      }
    });

    assert.ok(seatMesh, 'Bus seat mesh found with busSeatMat (#1e3a8a)');
    const geo = seatMesh.geometry;
    const tris = geo.index ? geo.index.count / 3 : (geo.attributes.position ? geo.attributes.position.count / 3 : 0);
    assert.ok(tris <= 900, `Seat total triangles (${tris}) must not exceed 900 tris`);

    // Front door zone: x in [2.76, 3.74] (centered at 3.25, width 0.98)
    // Rear door zone: x in [-1.69, -0.71] (centered at -1.20, width 0.98)
    // Driver cab zone: x > 2.6
    const fDoorMin = 2.76, fDoorMax = 3.74;
    const rDoorMin = -1.69, rDoorMax = -0.71;
    const driverCabX = 2.60;

    const rightSideX = [2.0, 1.4, 0.8, 0.2, -0.4, -1.0, -1.6, -2.2, -2.8, -3.3];
    const leftSideX = [2.0, 1.4, 0.8, 0.2, -2.0, -2.6, -3.2];

    const cushionHalfLength = 0.45 / 2;
    const backrestHalfLength = 0.07 / 2;

    const checkSeatClearance = (x, sideName, isDoorSide) => {
      const minX = Math.min(x - cushionHalfLength, (x - 0.19) - backrestHalfLength);
      const maxX = Math.max(x + cushionHalfLength, (x - 0.19) + backrestHalfLength);

      if (isDoorSide) {
        assert.ok(
          maxX < fDoorMin || minX > fDoorMax,
          `${sideName} bench at x=${x} [${minX.toFixed(2)}, ${maxX.toFixed(2)}] overlaps front door zone [${fDoorMin}, ${fDoorMax}]`
        );
        assert.ok(
          maxX < rDoorMin || minX > rDoorMax,
          `${sideName} bench at x=${x} [${minX.toFixed(2)}, ${maxX.toFixed(2)}] overlaps rear door zone [${rDoorMin}, ${rDoorMax}]`
        );
      }
      assert.ok(
        maxX <= driverCabX,
        `${sideName} bench at x=${x} [${minX.toFixed(2)}, ${maxX.toFixed(2)}] enters driver cab (x > ${driverCabX})`
      );
    };

    rightSideX.forEach((x) => checkSeatClearance(x, 'Right', false));
    leftSideX.forEach((x) => checkSeatClearance(x, 'Left', true));

    ctx.disposers.forEach((d) => d());
  });
});
