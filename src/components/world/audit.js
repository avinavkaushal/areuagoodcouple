import * as THREE from 'three';

export function runSceneAudit(ctx) {
  const { scene, camera } = ctx;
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

  scene.updateMatrixWorld(true);

  scene.traverse((o) => {
    if (!o.isMesh && !o.isInstancedMesh && !o.isPoints && !o.isSprite) return;
    totalMeshes++;

    // Module tracking
    let curr = o;
    let mod = 'other';
    while (curr && curr !== scene) {
      const name = curr.name || '';
      if (curr === ctx.shopGroup || name === 'shopGroup' || name.startsWith('shop')) { mod = 'shop'; break; }
      if (curr === ctx.cityGroup || name === 'cityGroup' || name.startsWith('city') || name.startsWith('park') || name.startsWith('ground') || name.startsWith('road') || name.startsWith('curb') || name.startsWith('sidewalk')) { mod = 'city'; break; }
      if (curr === ctx.dressingGroup || name === 'dressingGroup' || name.startsWith('scooter') || name.startsWith('car') || name.startsWith('bin') || name.startsWith('bollard') || name.startsWith('busStop') || name.startsWith('teaCart') || name.startsWith('fruitCart') || name.startsWith('pot') || name.startsWith('pole')) { mod = 'dressing'; break; }
      if (curr === ctx.trafficGroup || name === 'trafficGroup' || name.includes('vehicle') || name.includes('Wheel') || name.includes('Bus') || name.includes('Bike') || name.includes('Tuk')) { mod = 'traffic'; break; }
      if (curr === ctx.pedestriansGroup || curr === ctx.pedestrianGroup || name === 'pedestrianGroup' || name.includes('pedestrian')) { mod = 'pedestrians'; break; }
      if (curr === ctx.animalsGroup || curr === ctx.animalGroup || name === 'animalGroup' || name.includes('cat') || name.includes('dog')) { mod = 'animals'; break; }
      if (curr === ctx.charactersGroup || name === 'charactersGroup' || name.includes('couple') || name.includes('barista')) { mod = 'characters'; break; }
      if (name.includes('ui') || name.includes('heart') || name.includes('hud') || name === 'heartsGroup') { mod = 'ui'; break; }
      curr = curr.parent;
    }
    moduleCount[mod]++;

    if (o.castShadow) castShadowCount++;

    // Scale under 0.15m check
    if (o.geometry) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      if (bb) {
        const size = new THREE.Vector3();
        bb.getSize(size);
        const worldScale = new THREE.Vector3();
        o.getWorldScale(worldScale);
        const maxDim = Math.max(size.x * worldScale.x, size.y * worldScale.y, size.z * worldScale.z);
        if (maxDim < 0.15) under15cmCount++;
      }
    }

    // Material tracking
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

  function countFrustum(pos, target) {
    if (!camera) return { inside: 0, outside: 0 };
    const testCam = camera.clone();
    testCam.position.set(...pos);
    testCam.lookAt(...target);
    testCam.updateMatrixWorld(true);
    testCam.updateProjectionMatrix();

    const projScreenMatrix = new THREE.Matrix4().multiplyMatrices(testCam.projectionMatrix, testCam.matrixWorldInverse);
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

  // Presets: Default preset (SHOP_Z = -2.25) and City Street & Avenue preset
  const defaultFrustum = countFrustum([0.5, 2.5, 7.25], [0.3, 1.35, -1.95]);
  const cityFrustum = countFrustum([0.8, 3.8, 11.2], [-35.0, 4.2, 14.5]);

  console.log('=== SCENE AUDIT RESULTS (?audit) ===');
  console.log('Total Meshes:', totalMeshes);
  console.log('Meshes per Module:', JSON.stringify(moduleCount, null, 2));
  console.log('Meshes with castShadow = true:', castShadowCount);
  console.log('Meshes with bounding size < 0.15 m:', under15cmCount);
  console.log('Draw calls in Frustum (Default Preset):', defaultFrustum);
  console.log('Draw calls in Frustum (City Preset):', cityFrustum);
  console.log('\nTop 25 Materials by Mesh Count:');
  console.table(sortedMaterials);

  return {
    totalMeshes,
    moduleCount,
    castShadowCount,
    under15cmCount,
    topMaterials: sortedMaterials,
    defaultFrustum,
    cityFrustum
  };
}
