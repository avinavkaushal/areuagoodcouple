import * as THREE from 'three';

export function setupLights(ctx) {
  const { scene } = ctx;

  const hemiLight = new THREE.HemisphereLight(0xf59a58, 0x423630, 0.86);
  scene.add(hemiLight);
  ctx.hemiLight = hemiLight;

  const sunLight = new THREE.DirectionalLight(0xff8c42, 0.81);
  sunLight.position.set(-16, 8.5, 16);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  // Comprehensive shadow frustum covering all shops along cafe-side road (-40m to +36m)
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 110;
  sunLight.shadow.camera.left = -48;
  sunLight.shadow.camera.right = 48;
  sunLight.shadow.camera.top = 40;
  sunLight.shadow.camera.bottom = -30;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.02;
  sunLight.shadow.radius = 2.5;
  sunLight.shadow.autoUpdate = false;
  sunLight.shadow.needsUpdate = true;
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight);
  scene.add(sunLight.target);
  ctx.sunLight = sunLight;

  // Restore 5 warm amber PointLights at hanging planter locations
  const SHOP_Z = -2.25;
  const planterSpecs = [
    { pos: [-2.55, 2.62, 0.95 + SHOP_Z], intensity: 3.4 },
    { pos: [-1.35, 2.62, -0.55 + SHOP_Z], intensity: 3.0 },
    { pos: [-0.35, 2.62, 1.10 + SHOP_Z], intensity: 3.6 },
    { pos: [1.95, 2.62, -1.00 + SHOP_Z], intensity: 2.8 },
    { pos: [2.35, 2.62, 1.25 + SHOP_Z], intensity: 3.8 }
  ];

  ctx.shopLights = [];
  const pointLights = [];

  planterSpecs.forEach(({ pos, intensity }) => {
    const pl = new THREE.PointLight(0xffa94d, intensity, 8.5, 1.45);
    pl.position.set(...pos);
    pl.castShadow = false;
    scene.add(pl);
    pointLights.push(pl);
    ctx.shopLights.push({ light: pl, baseIntensity: intensity });
  });

  // Immediately calibrate with current time of day if sky module was initialized
  if (typeof ctx.setTimeOfDay === 'function') {
    ctx.setTimeOfDay(18.2);
  }

  // Preserve arrays so existing callers/disposers in other modules don't break
  ctx.glowSprites = ctx.glowSprites || [];
  ctx.shadowPointLights = [];

  ctx.addDisposer?.(() => {
    pointLights.forEach((pl) => {
      scene.remove(pl);
      pl.dispose?.();
    });
    ctx.shopLights = [];
  });

  return { hemiLight, sunLight, pointLights };
}
