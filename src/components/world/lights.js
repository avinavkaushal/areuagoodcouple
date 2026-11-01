import * as THREE from 'three';

export function setupLights(ctx) {
  const { scene } = ctx;

  const hemiLight = new THREE.HemisphereLight(0xf59a58, 0x1c2230, 0.76);
  scene.add(hemiLight);
  ctx.hemiLight = hemiLight;

  const sunLight = new THREE.DirectionalLight(0xff8c42, 0.65);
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
  sunLight.shadow.camera.updateProjectionMatrix();
  scene.add(sunLight);
  scene.add(sunLight.target);
  ctx.sunLight = sunLight;

  // Immediately calibrate with current time of day if sky module was initialized
  if (typeof ctx.setTimeOfDay === 'function') {
    ctx.setTimeOfDay(18.2);
  }

  // Preserve arrays so existing callers/disposers in other modules don't break
  ctx.glowSprites = ctx.glowSprites || [];
  ctx.shadowPointLights = [];

  return { hemiLight, sunLight };
}
