import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { makeGlowSpriteTexture } from './textures.js';

export function setupLights(ctx) {
  const { scene, LOW } = ctx;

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

  const glowSpriteMat = new THREE.SpriteMaterial({
    map: makeGlowSpriteTexture(),
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.85,
    depthWrite: false
  });
  ctx.glowSpriteMat = glowSpriteMat;
  ctx.glowSprites = ctx.glowSprites || [];

  const createdGlowMats = [];

  // Vine Lamp leaf clusters, rings, and tags instancing
  const ringGeo = new THREE.TorusGeometry(0.24, 0.025, 8, 24);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.8 });

  const leafGeo = new THREE.ConeGeometry(0.065, 0.18, 5);
  const leafMat1 = new THREE.MeshStandardMaterial({ color: 0x3f7d20, roughness: 0.55 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.55 });
  const g1List = [];
  const g2List = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const g = leafGeo.clone();
    g.rotateZ(0.2);
    g.rotateY(a);
    g.rotateX(0.45);
    g.translate(Math.cos(a) * 0.24, -0.04 - (i % 3) * 0.02, Math.sin(a) * 0.24);
    if (i % 2 === 0) {
      g1List.push(g);
    } else {
      g2List.push(g);
    }
  }
  const mergedG1 = BufferGeometryUtils.mergeGeometries(g1List, false);
  const mergedG2 = BufferGeometryUtils.mergeGeometries(g2List, false);
  g1List.forEach((g) => g.dispose());
  g2List.forEach((g) => g.dispose());
  leafGeo.dispose();

  const tagGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.01, 20);
  tagGeo.rotateZ(Math.PI / 2);
  tagGeo.rotateY(0.4);
  tagGeo.translate(0.28, -0.14, 0.1);
  const tagMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.5 });

  const CAFE_DZ = -2.25;
  const vineLampConfigs = [
    { x: -1.8, y: 2.92, z: 0.8 + CAFE_DZ, intensity: 3.4, shadow: false, hasTag: true },
    { x: -1.5, y: 2.92, z: -0.8 + CAFE_DZ, intensity: 3.0, shadow: false, hasTag: true },
    { x: 0.1, y: 2.92, z: 0.4 + CAFE_DZ, intensity: 3.6, shadow: false, hasTag: true },
    { x: 2.15, y: 2.92, z: 0.55 + CAFE_DZ, intensity: 3.8, shadow: false, hasTag: false },
    { x: 1.95, y: 2.92, z: -0.9 + CAFE_DZ, intensity: 2.8, shadow: false, hasTag: false }
  ];

  const instancedLeaves1 = new THREE.InstancedMesh(mergedG1, leafMat1, 5);
  const instancedLeaves2 = new THREE.InstancedMesh(mergedG2, leafMat2, 5);
  const instancedRings = new THREE.InstancedMesh(ringGeo, ringMat, 5);
  const instancedTags = new THREE.InstancedMesh(tagGeo, tagMat, 3);
  instancedLeaves1.name = 'instancedLeaves1';
  instancedLeaves2.name = 'instancedLeaves2';
  instancedRings.name = 'instancedRings';
  instancedTags.name = 'instancedTags';

  const lampM = new THREE.Matrix4();
  let tagIdx = 0;
  const shadowPointLights = [];

  vineLampConfigs.forEach((cfg, idx) => {
    lampM.setPosition(cfg.x, cfg.y, cfg.z);
    instancedLeaves1.setMatrixAt(idx, lampM);
    instancedLeaves2.setMatrixAt(idx, lampM);
    instancedRings.setMatrixAt(idx, lampM);

    if (cfg.hasTag) {
      instancedTags.setMatrixAt(tagIdx++, lampM);
    }

    const light = new THREE.PointLight(0xffa94d, cfg.intensity, 8.5, 1.45);
    light.position.set(cfg.x, cfg.y - 0.1, cfg.z);
    light.castShadow = cfg.shadow;
    if (cfg.shadow) {
      light.shadow.bias = -0.002;
      shadowPointLights.push(light);
    }
    scene.add(light);

    const fixture = new THREE.Group();
    fixture.name = 'vineLamp';
    fixture.position.set(cfg.x, cfg.y, cfg.z);

    // Bulb with emissive intensity > 1 for bloom
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 12, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfff0b3,
        emissive: 0xffdf88,
        emissiveIntensity: 2.2
      })
    );
    fixture.add(bulb);
    ctx.emissiveMaterials?.push({ material: bulb.material, baseIntensity: 2.2 });

    // Uniform scale glow sprite (cloned material for independent proximity fade)
    const perSpriteMat = glowSpriteMat.clone();
    createdGlowMats.push(perSpriteMat);
    const glow = new THREE.Sprite(perSpriteMat);
    glow.scale.set(1.4, 1.4, 1);
    glow.userData.baseOpacity = 0.85;
    fixture.add(glow);
    ctx.glowSprites.push(glow);

    scene.add(fixture);
  });

  instancedLeaves1.instanceMatrix.needsUpdate = true;
  instancedLeaves2.instanceMatrix.needsUpdate = true;
  instancedRings.instanceMatrix.needsUpdate = true;
  instancedTags.instanceMatrix.needsUpdate = true;

  const vineGroup = new THREE.Group();
  vineGroup.name = 'vineLampsGroup';
  vineGroup.add(instancedLeaves1);
  vineGroup.add(instancedLeaves2);
  vineGroup.add(instancedRings);
  vineGroup.add(instancedTags);
  scene.add(vineGroup);

  ctx.shadowPointLights = shadowPointLights;

  ctx.addDisposer?.(() => {
    mergedG1.dispose();
    mergedG2.dispose();
    ringGeo.dispose();
    tagGeo.dispose();
    leafMat1.dispose();
    leafMat2.dispose();
    ringMat.dispose();
    tagMat.dispose();
    instancedLeaves1.dispose();
    instancedLeaves2.dispose();
    instancedRings.dispose();
    instancedTags.dispose();
  });

  const targetGroup = ctx.shopGroup || scene;
  if (!LOW) {
    for (let s = 0; s < 2; s++) {
      const sy = 1.65 + s * 0.48;
      const shelfGlow = new THREE.PointLight(0xff9f1c, 1.1, 2.2);
      shelfGlow.position.set(2.15, sy + 0.12, -2.2);
      targetGroup.add(shelfGlow);
    }
  }

  // 10 Hz glow sprite proximity fade (fade to 0 when camera closer than 2 m)
  let lastGlowFade = 0;
  const spWorldPos = new THREE.Vector3();
  ctx.addUpdater((dt, t) => {
    if (t - lastGlowFade >= 0.1) {
      lastGlowFade = t;
      if (ctx.glowSprites && ctx.glowSprites.length > 0) {
        ctx.glowSprites.forEach((sp) => {
          if (!sp.material || !sp.visible) return;
          sp.getWorldPosition(spWorldPos);
          const d = ctx.camera.position.distanceTo(spWorldPos);
          // Fade opacity to 0 when closer than 2 m
          const factor = d <= 0.8 ? 0 : (d >= 2.0 ? 1.0 : (d - 0.8) / 1.2);
          const baseOp = sp.userData.baseOpacity ?? 0.85;
          sp.material.opacity = baseOp * factor;
        });
      }
    }
  });

  ctx.addDisposer(() => {
    glowSpriteMat.dispose();
    createdGlowMats.forEach((m) => m.dispose());
  });

  return { hemiLight, sunLight };
}
