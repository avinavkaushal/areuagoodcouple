import * as THREE from 'three';
import { setupTraffic } from '../src/components/world/traffic.js';

// Setup Mock DOM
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

function createMockCtx() {
  const scene = new THREE.Scene();
  const updaters = [];
  const disposers = [];
  const colliders = [];
  const qualityListeners = [];
  const emissiveMaterials = [];

  const ctx = {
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
  return ctx;
}

console.log('=== TRAFFIC PASS AUDIT & VALIDATION ===\n');

const ctx = createMockCtx();
const traffic = setupTraffic(ctx);
const vehicles = ctx.traffic.getVehicles();

console.log(`Fleet Size: ${vehicles.length} vehicles`);

// 1. Per Vehicle Stats: Triangles, Meshes, Draw calls, Wheel alignment, Geometry validity
const vehicleTypeStats = {};

vehicles.forEach((v, idx) => {
  let triCount = 0;
  let meshCount = 0;
  let hasNan = false;
  let boundingFinite = true;
  const meshDetails = [];

  v.group.traverse((obj) => {
    if (obj.isMesh && !obj.userData?.isGlow) {
      meshCount++;
      const geo = obj.geometry;
      if (geo) {
        geo.computeBoundingSphere();
        const bs = geo.boundingSphere;
        if (!bs || !isFinite(bs.radius) || isNaN(bs.radius)) {
          boundingFinite = false;
        }

        const posAttr = geo.attributes.position;
        if (posAttr) {
          for (let i = 0; i < posAttr.array.length; i++) {
            if (isNaN(posAttr.array[i]) || !isFinite(posAttr.array[i])) {
              hasNan = true;
              break;
            }
          }
        }

        const tris = geo.index ? geo.index.count / 3 : (posAttr ? posAttr.count / 3 : 0);
        triCount += Math.round(tris);
        meshDetails.push({
          name: obj.name || 'unnamed',
          materialName: obj.material?.name || (obj.material?.map ? 'texturedMat' : 'stdMat'),
          color: obj.material?.color?.getHexString(),
          triangles: Math.round(tris)
        });
      }
    }
  });

  const stats = {
    idx,
    type: v.type,
    plateNumber: v.plateNumber,
    direction: v.direction,
    triCount,
    meshCount,
    hasNan,
    boundingFinite,
    glows: v.glows.length,
    tailGlows: v.tailGlows.length,
    wheelCount: v.wheelSpecs.length,
    wheelSpecs: v.wheelSpecs,
    meshDetails
  };

  if (!vehicleTypeStats[v.type]) {
    vehicleTypeStats[v.type] = [];
  }
  vehicleTypeStats[v.type].push(stats);

  console.log(`[Vehicle ${idx}] Type: ${v.type.toUpperCase()} (${v.plateNumber}) | Dir: ${v.direction}`);
  console.log(`  Triangles: ${triCount} | Meshes (draw calls): ${meshCount}`);
  meshDetails.forEach(m => {
    console.log(`    - mat: ${m.materialName} (color: ${m.color || 'none'}): ${m.triangles} tris`);
  });
  console.log(`  NaN Check: ${hasNan ? 'FAIL (has NaN)' : 'PASS (clean)'} | Bounding Sphere Finite: ${boundingFinite}`);
  console.log(`  Glows: ${v.glows.length} | TailGlows: ${v.tailGlows.length} | Wheels: ${v.wheelSpecs.length}`);
});

console.log('\n--- BUDGET COMPARISON TABLE ---');
const budgets = {
  car: 2500,
  bus: 4400,
  bike: 1800,
  tuktuk: 2300
};

for (const type of ['car', 'bus', 'bike', 'tuktuk']) {
  const sample = vehicleTypeStats[type][0];
  const budget = budgets[type];
  const passed = sample.triCount <= budget;
  console.log(`${type.padEnd(8)}: ${sample.triCount.toString().padStart(5)} tris / budget ≤ ${budget} | Status: ${passed ? 'PASS' : 'EXCEEDS'}`);
}

// 2. Draw Call Budget Analysis
console.log('\n--- DRAW CALL AUDIT ---');
let totalVehicleMeshes = 0;
let totalVehicleSprites = 0;
vehicles.forEach(v => {
  v.group.traverse(o => {
    if (o.isMesh) totalVehicleMeshes++;
    if (o.isSprite) totalVehicleSprites++;
  });
});
let instancedMeshes = 0;
ctx.scene.traverse(o => {
  if (o.isInstancedMesh) instancedMeshes++;
});
console.log(`Total Meshes across fleet (${vehicles.length} vehicles): ${totalVehicleMeshes}`);
console.log(`Total Sprites across fleet: ${totalVehicleSprites}`);
console.log(`Instanced Meshes (Wheels + Shadows): ${instancedMeshes}`);

// 3. Wheel Alignment Audit
console.log('\n--- WHEEL ALIGNMENT AUDIT ---');
vehicles.forEach((v, idx) => {
  console.log(`Vehicle ${idx} (${v.type}): radius=${v.radius}, halfLength=${v.halfLength}, halfWidth=${v.halfWidth}, wheelRadius=${v.wheelRadius}`);
  v.wheelSpecs.forEach((w, wIdx) => {
    console.log(`  Wheel ${wIdx}: x=${w.x.toFixed(2)}, y=${w.y.toFixed(2)}, z=${w.z.toFixed(2)}, r=${w.radius.toFixed(2)}, w=${w.width.toFixed(2)}, rim=${w.rimType || w.rim}`);
  });
});

// 4. Honk & Glow Test
console.log('\n--- HONK & GLOW TEST ---');
ctx.traffic.honk(0);
console.log(`Honk vehicle 0: honkTimer=${vehicles[0].honkTimer.toFixed(2)}`);
let glowScaled = true;
vehicles[0].glows.forEach(g => {
  if (g.scale.x <= (g.userData.baseScaleX || 1.2)) glowScaled = false;
});
console.log(`Glow scale boost active: ${glowScaled}`);

// Advance 0.3s to verify glow resets
ctx.updaters[0](0.3, 0.3);
console.log(`After 0.3s: honkTimer=${vehicles[0].honkTimer}`);
let glowReset = true;
vehicles[0].glows.forEach(g => {
  if (Math.abs(g.scale.x - (g.userData.baseScaleX || 1.2)) > 0.001) glowReset = false;
});
console.log(`Glow scale reset: ${glowReset}`);

// 5. Dynamic Brake Lights Test
console.log('\n--- BRAKE LIGHT GLOW TEST ---');
const bus = vehicles.find(v => v.type === 'bus');
// Place camera near bus to avoid distance culling
ctx.camera.position.set(bus.x, 5, bus.z);
bus.targetSpeed = 0;
bus.currentSpeed = 7.0;
ctx.updaters[0](0.016, 0.32);
console.log(`Bus braking flag: ${bus.isBraking}`);
let brakeGlowBoosted = true;
bus.tailGlows.forEach(tgl => {
  if (tgl.scale.x <= (tgl.userData.baseScaleX || 0.8)) brakeGlowBoosted = false;
});
console.log(`Brake glow boosted: ${brakeGlowBoosted}`);

// 6. Quality Level Test
console.log('\n--- QUALITY LEVEL FILTERING TEST ---');
[0, 1, 2, 3].forEach(q => {
  traffic.applyQuality(q);
  const activeCount = ctx.traffic.getCount();
  console.log(`Quality Level ${q}: active vehicles = ${activeCount} / ${vehicles.length}`);
});

// 7. Mount / Unmount Memory Leak Audit
console.log('\n--- MEMORY LEAK & STRICTMODE DOUBLE-MOUNT TEST ---');
let disposedGeoCount = 0;
let disposedMatCount = 0;
let disposedTexCount = 0;

const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
THREE.BufferGeometry.prototype.dispose = function() {
  disposedGeoCount++;
  origGeoDispose.call(this);
};
const origMatDispose = THREE.Material.prototype.dispose;
THREE.Material.prototype.dispose = function() {
  disposedMatCount++;
  origMatDispose.call(this);
};
const origTexDispose = THREE.Texture.prototype.dispose;
THREE.Texture.prototype.dispose = function() {
  disposedTexCount++;
  origTexDispose.call(this);
};

// First mount disposers execution
ctx.disposers.forEach(d => d());
console.log(`Unmount #1: Disposed Geometries: ${disposedGeoCount}, Materials: ${disposedMatCount}, Textures: ${disposedTexCount}`);
console.log(`Traffic group removed from scene: ${!ctx.scene.children.includes(traffic.trafficGroup)}`);
console.log(`ctx.traffic deleted: ${ctx.traffic === undefined}`);

// Second mount & unmount
const ctx2 = createMockCtx();
const traffic2 = setupTraffic(ctx2);
const startGeoCount = disposedGeoCount;
const startMatCount = disposedMatCount;
const startTexCount = disposedTexCount;
ctx2.disposers.forEach(d => d());
console.log(`Unmount #2 Delta: Disposed Geometries: ${disposedGeoCount - startGeoCount}, Materials: ${disposedMatCount - startMatCount}, Textures: ${disposedTexCount - startTexCount}`);
console.log(`Traffic group #2 removed: ${!ctx2.scene.children.includes(traffic2.trafficGroup)}`);

console.log('\n=== AUDIT COMPLETE ===');
