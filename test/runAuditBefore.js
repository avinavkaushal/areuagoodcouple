import * as THREE from 'three';
import { createContext } from '../src/components/world/context.js';
import { initTextures } from '../src/components/world/textures.js';
import { setupSky } from '../src/components/world/sky.js';
import { setupShop } from '../src/components/world/shop.js';
import { setupLights } from '../src/components/world/lights.js';
import { setupCharacters } from '../src/components/world/characters.js';
import { setupCity } from '../src/components/world/city.js';
import { setupPostprocessing } from '../src/components/world/postprocessing.js';
import { setupUI } from '../src/components/world/ui.js';
import { setupQuality } from '../src/components/world/quality.js';
import { setupPlayer } from '../src/components/world/player.js';
import { setupDressing } from '../src/components/world/dressing.js';
import { setupTraffic } from '../src/components/world/traffic.js';
import { setupPedestrians } from '../src/components/world/pedestrians.js';
import { setupAnimals } from '../src/components/world/animals.js';

// Setup Mock DOM
const mockRoot = {
  clientWidth: 1280,
  clientHeight: 800,
  appendChild: () => {},
  removeChild: () => {},
  classList: { add: () => {}, remove: () => {} }
};

const ctx = createContext(mockRoot);
initTextures(ctx.renderer);
setupSky(ctx);
setupShop(ctx);
setupLights(ctx);
setupCharacters(ctx);
setupCity(ctx);
setupPostprocessing(ctx);
setupUI(ctx);
setupQuality(ctx);
setupPlayer(ctx);
setupDressing(ctx);
setupTraffic(ctx);
setupPedestrians(ctx);
setupAnimals(ctx);

ctx.scene.updateMatrixWorld(true);

const { scene, camera } = ctx;

// Count materials, meshes, modules, shadows, size
const materialsMap = new Map();
const moduleCount = {
  shop: 0,
  city: 0,
  dressing: 0,
  traffic: 0,
  pedestrians: 0,
  animals: 0,
  characters: 0,
  ui: 0,
  other: 0
};
let castShadowCount = 0;
let under15cmCount = 0;
let totalMeshes = 0;

scene.traverse((o) => {
  if (!o.isMesh && !o.isInstancedMesh && !o.isPoints && !o.isSprite) return;
  totalMeshes++;

  // Module tracking
  let curr = o;
  let mod = 'other';
  while (curr && curr !== scene) {
    const name = curr.name || '';
    if (curr === ctx.shopGroup || name.includes('shop')) { mod = 'shop'; break; }
    if (curr === ctx.cityGroup || name.includes('city') || name.includes('park') || name.includes('Ground') || name.includes('road')) { mod = 'city'; break; }
    if (curr === ctx.dressingGroup || name.includes('dressing') || name.includes('scooter') || name.includes('car') || name.includes('bin') || name.includes('bollard') || name.includes('busStop') || name.includes('teaCart') || name.includes('fruitCart') || name.includes('pot') || name.includes('pole')) { mod = 'dressing'; break; }
    if (curr === ctx.trafficGroup || name.includes('traffic') || name.includes('Vehicle') || name.includes('Wheel') || name.includes('Bus') || name.includes('Bike') || name.includes('Tuk')) { mod = 'traffic'; break; }
    if (curr === ctx.pedestrianGroup || name.includes('pedestrian')) { mod = 'pedestrians'; break; }
    if (curr === ctx.animalGroup || name.includes('animal') || name.includes('cat') || name.includes('dog')) { mod = 'animals'; break; }
    if (curr === ctx.charactersGroup || name.includes('character') || name.includes('couple') || name.includes('barista')) { mod = 'characters'; break; }
    if (name.includes('ui') || name.includes('heart') || name.includes('hud')) { mod = 'ui'; break; }
    curr = curr.parent;
  }
  moduleCount[mod]++;

  if (o.castShadow) castShadowCount++;

  if (o.geometry) {
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const bb = o.geometry.boundingBox;
    if (bb) {
      const size = new THREE.Vector3();
      bb.getSize(size);
      const ws = new THREE.Vector3();
      o.getWorldScale(ws);
      const maxDim = Math.max(size.x * ws.x, size.y * ws.y, size.z * ws.z);
      if (maxDim < 0.15) under15cmCount++;
    }
  }

  const mats = Array.isArray(o.material) ? o.material : [o.material];
  mats.forEach((m) => {
    if (!m) return;
    const key = m.uuid;
    const name = m.name || (m.color ? `${m.type} (#${m.color.getHexString()})` : m.type);
    if (!materialsMap.has(key)) {
      materialsMap.set(key, {
        name,
        type: m.type,
        count: 0,
        castShadow: !!o.castShadow,
        hasMap: !!m.map
      });
    }
    materialsMap.get(key).count++;
  });
});

const sortedMaterials = Array.from(materialsMap.values())
  .sort((a, b) => b.count - a.count)
  .slice(0, 25);

function countFrustum(camPos, camTarget) {
  camera.position.set(...camPos);
  camera.lookAt(...camTarget);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const projScreenMatrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(projScreenMatrix);
  let inside = 0;
  let outside = 0;
  const box = new THREE.Box3();

  scene.traverse((o) => {
    if (!o.isMesh && !o.isInstancedMesh && !o.isPoints && !o.isSprite) return;
    if (!o.visible) return;

    if (o.geometry) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox) {
        box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
        if (frustum.intersectsBox(box)) {
          inside++;
        } else {
          outside++;
        }
      } else {
        inside++;
      }
    } else {
      inside++;
    }
  });
  return { inside, outside };
}

const defaultFrustum = countFrustum([0.5, 2.5, 9.5], [0.3, 1.35, 0.3]);
const cityFrustum = countFrustum([-0.2, 1.85, 9.4], [-4.5, 1.15, 6.8]);

console.log(JSON.stringify({
  totalMeshes,
  moduleCount,
  castShadowCount,
  under15cmCount,
  top25Materials: sortedMaterials,
  defaultFrustum,
  cityFrustum
}, null, 2));
