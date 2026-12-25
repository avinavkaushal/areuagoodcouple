import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeStaticByMaterial } from './merge.js';
import { derivePbrMapsFromTexture, makeFabricWeaveMaps } from './pbrTextures.js';
import {
  canvasTex,
  makeGroundTexture,
  makeSidewalkTexture,
  makeSidewalkBumpMap,
  makeFarSidewalkTexture,
  makeFarSidewalkBumpMap,
  makeShopApronTexture,
  makeShopApronBumpMap,
  makeAsphaltTexture,
  makeAsphaltMacroTexture,
  makeWornStripeTexture,
  makeAsphaltRoughnessMap,
  makeAsphaltBumpMap,
  makeSoftLightPoolTexture,
  makeContactShadowTexture,
  makeGlowSpriteTexture,
  makeBuildingWindowTexture,
  makeBuildingWindowEmissiveTexture,
  makeFarBuildingTexture,
  makeFarBuildingEmissiveTexture,
  makeFeatheryLeafTexture,
  makeBarkTexture,
  makeBarkBumpMap
} from './textures.js';
import { setupPark, PARK_TREES } from './park.js';

export function setupCity(ctx) {
  const { scene } = ctx;

  const cityGroup = new THREE.Group();
  scene.add(cityGroup);
  ctx.cityGroup = cityGroup;

  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.88, roughness: 0.18 });

  // ==========================================
  // A1 & 2. GROUND PLANE (2000x2000 ENLARGED HORIZON + VERTEX COLOR MACRO-VARIATION)
  // ==========================================
  const groundGeo = new THREE.PlaneGeometry(2000, 2000, 80, 80);
  const posAttr = groundGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const gColor = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    // Smooth macro-variation waves at 60m to 180m scale to break tiling
    const n = Math.sin(vx * 0.015) * Math.cos(vy * 0.018) * 0.5 +
              Math.sin(vx * 0.035 + vy * 0.025) * 0.3 +
              Math.cos(vx * 0.008 - vy * 0.012) * 0.2;
    const tint = 0.94 + n * 0.1;
    gColor.setRGB(tint, tint, tint);
    colors[i * 3] = gColor.r;
    colors[i * 3 + 1] = gColor.g;
    colors[i * 3 + 2] = gColor.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  // Desaturate environment reflection by 60% (mix reflected radiance with its luminance)
  const desaturateEnvReflection = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      // Desaturate environment reflection by 60%
      float envLum = dot(reflectedLight.indirectSpecular, vec3(0.2126, 0.7152, 0.0722));
      reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(envLum), 0.6);
      `
    );
  };

  const groundTex = makeGroundTexture().clone();
  groundTex.repeat.set(50, 50);

  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: groundTex,
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.05
  });
  groundMat.onBeforeCompile = desaturateEnvReflection;

  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.25, 15.0);
  ground.receiveShadow = true;
  cityGroup.add(ground);

  const macroAsphaltTex = makeAsphaltMacroTexture();

  // Uniforms for dynamic walk mode and time-of-day sun reflection filtering
  const roadUniforms = {
    tMacroNoise: { value: macroAsphaltTex },
    uWalkMode: { value: 0.0 },
    uSunReflection: { value: ctx.sunReflection ?? 0.020 }
  };
  ctx.roadUniforms = roadUniforms;

  // Shared chunk: Capture direct specular accumulated before directional sunlight runs
  // (point + spot lights; NUM_SUN_LIGHTS is 0 in this scene). Note: keep the GLSL variable name
  // `pointLightsOnlySpecular` intact for downstream road shader replacements and tests.
  const lightsFragBegin = THREE.ShaderChunk.lights_fragment_begin.replace(
    '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )',
    `vec3 pointLightsOnlySpecular = reflectedLight.directSpecular;
    #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )`
  );

  // Desaturate road environment reflection & IN WALK MODE ONLY remove sky/sunlight reflection
  const desaturateRoadReflection = (shader) => {
    shader.uniforms.tMacroNoise = roadUniforms.tMacroNoise;
    shader.uniforms.uWalkMode = roadUniforms.uWalkMode;
    shader.uniforms.uSunReflection = roadUniforms.uSunReflection;

    shader.vertexShader = `
      varying vec2 vRoadUv;
      ${shader.vertexShader}
    `.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      vRoadUv = uv;`
    );

    shader.fragmentShader = `
      uniform sampler2D tMacroNoise;
      uniform float uWalkMode;
      uniform float uSunReflection;
      varying vec2 vRoadUv;
      ${shader.fragmentShader}
    `.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      // Macro variation texture (repeat ~1 per 30m) multiplied in to break tiling across 1800m
      vec2 macroUv = vRoadUv * vec2(60.0, 0.8);
      vec4 macroTexCol = texture2D(tMacroNoise, macroUv);
      diffuseColor.rgb *= (0.76 + macroTexCol.r * 0.46);`
    ).replace(
      '#include <lights_fragment_begin>',
      lightsFragBegin
    ).replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      // IN WALK MODE ONLY: Remove any sunlight and sky reflection from the road.
      if (uWalkMode > 0.0) {
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(0.0), uWalkMode);
        reflectedLight.directSpecular = mix(reflectedLight.directSpecular, pointLightsOnlySpecular, uWalkMode);
      } else {
        // SUN REFLECTION CONTROL ON ROAD:
        // uSunReflection: 0.0 in day time (NO sun reflection), very low (~0.028) at sunset time, 0.0 at night
        vec3 sunSpec = reflectedLight.directSpecular - pointLightsOnlySpecular;
        float sunSpecLum = dot(sunSpec, vec3(0.2126, 0.7152, 0.0722));
        if (uSunReflection <= 0.001) {
          // Zero sun specular in day time and night
          sunSpec = vec3(0.0);
        } else if (sunSpecLum > 0.0) {
          // Sunset: dial down sun specular illuminance to very low (max 0.028)
          sunSpec *= min(1.0, uSunReflection / max(sunSpecLum, 0.0001));
        }

        // Also attenuate indirect sky specular from PMREM at sunset to prevent wide orange glare band
        float skyReflFactor = (uSunReflection > 0.001) ? min(1.0, uSunReflection * 3.5) : 0.0;
        reflectedLight.indirectSpecular *= skyReflFactor;

        reflectedLight.directSpecular = pointLightsOnlySpecular + sunSpec;
      }`
    );
  };

  // ==========================================
  // EXTENDED ROAD, SHOULDERS & PAVED SIDEWALKS (+-900m = 1800m)
  // ==========================================
  const roadGeo = new THREE.PlaneGeometry(1800, 24);
  const roadTex = makeAsphaltTexture().clone();
  roadTex.repeat.set(450, 6);
  const roadRoughness = makeAsphaltRoughnessMap().clone();
  roadRoughness.repeat.set(450, 6);
  const roadBump = makeAsphaltBumpMap().clone();
  roadBump.repeat.set(450, 6);

  const roadNormal = derivePbrMapsFromTexture('road', roadBump, {
    normalStrength: 1.4,
    roughMin: 0.55,
    roughMax: 0.90,
    maxSize: 512,
    renderer: ctx.renderer
  }).normalMap;
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: roadTex,
    roughnessMap: roadRoughness,
    normalMap: roadNormal || null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    bumpMap: roadNormal ? null : roadBump,
    bumpScale: 0.06,
    roughness: 0.65,
    metalness: 0.04,
    envMapIntensity: 0.06
  });
  roadMat.onBeforeCompile = desaturateRoadReflection;
  ctx.roadMat = roadMat;

  const road = new THREE.Mesh(roadGeo, roadMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.24, 15.0);
  road.receiveShadow = true;
  cityGroup.add(road);

  // Curb stone face (concrete stone grey #4a4d53, roughness 0.82, envMapIntensity 0.15)
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x4a4d53,
    roughness: 0.82,
    envMapIntensity: 0.15
  });

  // 5 m dirt/gravel shoulder strip along both sides beyond sidewalk
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: makeGroundTexture(),
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.05
  });
  shoulderMat.onBeforeCompile = desaturateEnvReflection;
  const shoulderGeo = new THREE.BoxGeometry(1800, 0.12, 5.0);

  const nearShoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
  nearShoulder.position.set(0, -0.20, -0.5);
  nearShoulder.receiveShadow = true;
  cityGroup.add(nearShoulder);

  const farShoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
  farShoulder.position.set(0, -0.20, 33.0);
  farShoulder.receiveShadow = true;
  cityGroup.add(farShoulder);

  // Curbs along near and far road edges
  const nearCurb = new THREE.Mesh(new THREE.BoxGeometry(1800, 0.14, 0.22), curbMat);
  nearCurb.position.set(0, -0.16, 4.45);
  nearCurb.receiveShadow = true;
  cityGroup.add(nearCurb);

  const farCurb = new THREE.Mesh(new THREE.BoxGeometry(1800, 0.14, 0.22), curbMat);
  farCurb.position.set(0, -0.16, 27.0);
  farCurb.receiveShadow = true;
  cityGroup.add(farCurb);

  // Sidewalks: 0.25m square pavers; 3 terracotta red columns on road edge, concrete grey with random dark grey blocks
  const nearSidewalkTex = makeSidewalkTexture().clone();
  nearSidewalkTex.repeat.set(1800 / 2.5, 1.0);
  const nearSidewalkBump = makeSidewalkBumpMap().clone();
  nearSidewalkBump.repeat.set(1800 / 2.5, 1.0);
  const nearSwPbr = derivePbrMapsFromTexture('nearSidewalk', nearSidewalkBump, {
    normalStrength: 1.8,
    roughMin: 0.72,
    roughMax: 0.96,
    maxSize: 512,
    renderer: ctx.renderer
  });
  const nearSidewalkMat = new THREE.MeshStandardMaterial({
    map: nearSidewalkTex,
    normalMap: nearSwPbr.normalMap || null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: nearSwPbr.roughnessMap || null,
    bumpMap: nearSwPbr.normalMap ? null : nearSidewalkBump,
    bumpScale: 0.025,
    roughness: 0.85,
    metalness: 0.02,
    envMapIntensity: 0.16
  });

  const nearSidewalk = new THREE.Mesh(new THREE.BoxGeometry(1800, 0.14, 2.5), nearSidewalkMat);
  nearSidewalk.position.set(0, -0.19, 3.25);
  nearSidewalk.receiveShadow = true;
  cityGroup.add(nearSidewalk);

  // Paved Sidewalk Base for shop aprons: pure concrete grey with random dark grey blocks (0.25m grid)
  const shopSidewalkW = 78.0;
  const shopSidewalkD = 7.0;
  const shopSidewalkX = 1.0;
  const shopSidewalkZ = -1.5;

  const shopSidewalkTex = makeShopApronTexture().clone();
  shopSidewalkTex.repeat.set(shopSidewalkW / 2.5, shopSidewalkD / 2.5);
  const uOffset = ((((shopSidewalkX - shopSidewalkW / 2) - (-900)) / 2.5) % 1 + 1) % 1;
  const vOffset = (((4.5 - 2.0) / 2.5) % 1 + 1) % 1;
  shopSidewalkTex.offset.set(uOffset, vOffset);

  const shopSidewalkBump = makeShopApronBumpMap().clone();
  shopSidewalkBump.repeat.copy(shopSidewalkTex.repeat);
  shopSidewalkBump.offset.copy(shopSidewalkTex.offset);

  const shopSwPbr = derivePbrMapsFromTexture('shopApron', shopSidewalkBump, {
    normalStrength: 1.8,
    roughMin: 0.72,
    roughMax: 0.96,
    maxSize: 512,
    renderer: ctx.renderer
  });
  if (shopSwPbr.normalMap) {
    shopSwPbr.normalMap.repeat.copy(shopSidewalkTex.repeat);
    shopSwPbr.normalMap.offset.copy(shopSidewalkTex.offset);
  }
  if (shopSwPbr.roughnessMap) {
    shopSwPbr.roughnessMap.repeat.copy(shopSidewalkTex.repeat);
    shopSwPbr.roughnessMap.offset.copy(shopSidewalkTex.offset);
  }
  const shopSidewalkMat = new THREE.MeshStandardMaterial({
    map: shopSidewalkTex,
    normalMap: shopSwPbr.normalMap || null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: shopSwPbr.roughnessMap || null,
    bumpMap: shopSwPbr.normalMap ? null : shopSidewalkBump,
    bumpScale: 0.025,
    roughness: 0.85,
    metalness: 0.02,
    envMapIntensity: 0.16
  });

  const shopSidewalkBase = new THREE.Mesh(new THREE.BoxGeometry(shopSidewalkW, 0.14, shopSidewalkD), shopSidewalkMat);
  shopSidewalkBase.name = 'shopSidewalkBase';
  shopSidewalkBase.position.set(shopSidewalkX, -0.19, shopSidewalkZ);
  shopSidewalkBase.receiveShadow = true;
  cityGroup.add(shopSidewalkBase);

  // Far Sidewalk across broad avenue (Z in [27.0, 30.5], width 3.5m, 14 cols, 3 red cols at road edge)
  const farSidewalkTex = makeFarSidewalkTexture().clone();
  farSidewalkTex.repeat.set(1800 / 2.5, 1.0);
  const farSidewalkBump = makeFarSidewalkBumpMap().clone();
  farSidewalkBump.repeat.set(1800 / 2.5, 1.0);
  const farSwPbr = derivePbrMapsFromTexture('farSidewalk', farSidewalkBump, {
    normalStrength: 1.8,
    roughMin: 0.72,
    roughMax: 0.96,
    maxSize: 512,
    renderer: ctx.renderer
  });
  const farSidewalkMat = new THREE.MeshStandardMaterial({
    map: farSidewalkTex,
    normalMap: farSwPbr.normalMap || null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: farSwPbr.roughnessMap || null,
    bumpMap: farSwPbr.normalMap ? null : farSidewalkBump,
    bumpScale: 0.025,
    roughness: 0.85,
    metalness: 0.02,
    envMapIntensity: 0.16
  });

  const farSidewalk = new THREE.Mesh(new THREE.BoxGeometry(1800, 0.14, 3.5), farSidewalkMat);
  farSidewalk.position.set(0, -0.19, 28.75);
  farSidewalk.receiveShadow = true;
  cityGroup.add(farSidewalk);

  const desaturateStripeLighting = (shader) => {
    shader.uniforms.uWalkMode = roadUniforms.uWalkMode;
    shader.uniforms.uSunReflection = roadUniforms.uSunReflection;

    shader.fragmentShader = `
      uniform float uWalkMode;
      uniform float uSunReflection;
      ${shader.fragmentShader}
    `.replace(
      '#include <lights_fragment_begin>',
      lightsFragBegin
    ).replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      if (uWalkMode > 0.0) {
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(0.0), uWalkMode);
        reflectedLight.directSpecular = mix(reflectedLight.directSpecular, pointLightsOnlySpecular, uWalkMode);
      } else {
        vec3 sunSpec = reflectedLight.directSpecular - pointLightsOnlySpecular;
        float sunSpecLum = dot(sunSpec, vec3(0.2126, 0.7152, 0.0722));
        if (uSunReflection <= 0.001) {
          sunSpec = vec3(0.0);
        } else if (sunSpecLum > 0.0) {
          sunSpec *= min(1.0, uSunReflection / max(sunSpecLum, 0.0001));
        }
        float skyReflFactor = (uSunReflection > 0.001) ? min(1.0, uSunReflection * 3.5) : 0.0;
        reflectedLight.indirectSpecular *= skyReflFactor;
        reflectedLight.directSpecular = pointLightsOnlySpecular + sunSpec;
      }`
    ).replace(
      '#include <opaque_fragment>',
      `// Keep zebra paint crisp white (#e8e8ea) under warm dusk lighting (no salmon tint)
      float sLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
      outgoingLight = mix(outgoingLight, vec3(sLum * 0.98, sLum * 1.0, sLum * 1.03), 0.95);
      #include <opaque_fragment>
      `
    );
  };

  // Road Markings: Worn stripe texture with alpha noise (#e8e8ea neutral white, not salmon)
  const stripeMatRoad = new THREE.MeshStandardMaterial({
    map: makeWornStripeTexture(),
    color: 0xe8e8ea,
    transparent: true,
    opacity: 0.92,
    roughness: 0.75,
    metalness: 0.02
  });
  stripeMatRoad.onBeforeCompile = desaturateStripeLighting;

  // Regular line stripe (without cuts) in orange-yellowish color like boundary for vehicles and pedestrians
  const edgeBoundaryMat = new THREE.MeshStandardMaterial({
    map: makeWornStripeTexture(),
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.22,
    transparent: true,
    opacity: 0.95,
    roughness: 0.65,
    metalness: 0.02
  });
  edgeBoundaryMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWalkMode = roadUniforms.uWalkMode;
    shader.uniforms.uSunReflection = roadUniforms.uSunReflection;
    shader.fragmentShader = `
      uniform float uWalkMode;
      uniform float uSunReflection;
      ${shader.fragmentShader}
    `.replace(
      '#include <lights_fragment_begin>',
      lightsFragBegin
    ).replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      if (uWalkMode > 0.0) {
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(0.0), uWalkMode);
        reflectedLight.directSpecular = mix(reflectedLight.directSpecular, pointLightsOnlySpecular, uWalkMode);
      } else {
        vec3 sunSpec = reflectedLight.directSpecular - pointLightsOnlySpecular;
        float sunSpecLum = dot(sunSpec, vec3(0.2126, 0.7152, 0.0722));
        if (uSunReflection <= 0.001) {
          sunSpec = vec3(0.0);
        } else if (sunSpecLum > 0.0) {
          sunSpec *= min(1.0, uSunReflection / max(sunSpecLum, 0.0001));
        }
        float skyReflFactor = (uSunReflection > 0.001) ? min(1.0, uSunReflection * 3.5) : 0.0;
        reflectedLight.indirectSpecular *= skyReflFactor;
        reflectedLight.directSpecular = pointLightsOnlySpecular + sunSpec;
      }`
    );
  };

  // Helper to merge road marking planes into 1 draw call per material
  function mergeRoadPlanes(specs) {
    const geos = specs.map(({ w, h, x, y, z }) => {
      const g = new THREE.PlaneGeometry(w, h);
      g.rotateX(-Math.PI / 2);
      g.translate(x, y, z);
      return g;
    });
    const merged = BufferGeometryUtils.mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    return merged;
  }

  // 1. Solid Edge Boundary Lines (Near Z = 4.80 along cafe side curb, Far Z = 26.65, extended +-900m)
  const edgeStripsMergedGeo = mergeRoadPlanes([
    { w: 913.2, h: 0.20, x: -443.4, y: -0.22, z: 4.80 },
    { w: 883.2, h: 0.20, x: 458.4, y: -0.22, z: 4.80 },
    { w: 913.2, h: 0.20, x: -443.4, y: -0.22, z: 26.65 },
    { w: 883.2, h: 0.20, x: 458.4, y: -0.22, z: 26.65 }
  ]);
  const edgeStripsMesh = new THREE.Mesh(edgeStripsMergedGeo, edgeBoundaryMat);
  cityGroup.add(edgeStripsMesh);

  // 2. Center Dividing Lines at Z = 15.0 (extended +-900m)
  const centerStripsMergedGeo = mergeRoadPlanes([
    { w: 913.2, h: 0.14, x: -443.4, y: -0.22, z: 14.88 },
    { w: 913.2, h: 0.14, x: -443.4, y: -0.22, z: 15.12 },
    { w: 883.2, h: 0.14, x: 458.4, y: -0.22, z: 14.88 },
    { w: 883.2, h: 0.14, x: 458.4, y: -0.22, z: 15.12 }
  ]);
  const centerStripsMesh = new THREE.Mesh(centerStripsMergedGeo, stripeMatRoad);
  cityGroup.add(centerStripsMesh);

  // 3. Dashed White Lane Markings for 4 Lanes (extended +-900m, phase aligned to preserve near-field)
  const dashGeo = new THREE.PlaneGeometry(1.8, 0.15);
  const dashSpots = [];
  for (let rx = -896.8; rx <= 896.8; rx += 3.6) {
    if (rx >= 12.8 && rx <= 17.2) continue;
    for (const laneZ of [9.22, 20.78]) {
      dashSpots.push([rx, laneZ]);
    }
  }
  const dashesMesh = new THREE.InstancedMesh(dashGeo, stripeMatRoad, dashSpots.length);
  const roadM = new THREE.Matrix4();
  const roadQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  const roadScale = new THREE.Vector3(1, 1, 1);
  dashSpots.forEach(([rx, laneZ], i) => {
    roadM.compose(new THREE.Vector3(rx, -0.22, laneZ), roadQ, roadScale);
    dashesMesh.setMatrixAt(i, roadM);
  });
  cityGroup.add(dashesMesh);

  // 4. Zebra Crossing Stripes at X = 15.0 (start past near curb z=4.56)
  const zebraGeo = new THREE.PlaneGeometry(2.6, 0.45);
  const zebraSpots = [];
  for (let zr = 5.0; zr <= 26.55; zr += 0.85) {
    zebraSpots.push(zr);
  }
  const zebraMesh = new THREE.InstancedMesh(zebraGeo, stripeMatRoad, zebraSpots.length);
  zebraSpots.forEach((zr, i) => {
    roadM.compose(new THREE.Vector3(15.0, -0.22, zr), roadQ, roadScale);
    zebraMesh.setMatrixAt(i, roadM);
  });
  cityGroup.add(zebraMesh);

  // ==========================================
  // 1. HORIZON RING: 110-280m, WINDOWS 1.4x2.2m, SKY WEDGES & TWO SKYLINE LAYERS
  // ==========================================
  // Helper to build solid-UV rooftop silhouette parts (parapets, setbacks, overhead water tanks)
  // merged right into the same building class geometry for 0 extra draw calls.
  function makeRoofSilhouettePart(geo, tx, ty, tz) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    const uvAttr = g.attributes.uv;
    if (uvAttr) {
      for (let i = 0; i < uvAttr.count; i++) {
        uvAttr.setXY(i, 0.01, 0.01);
      }
      uvAttr.needsUpdate = true;
    } else {
      const uvArr = new Float32Array(g.attributes.position.count * 2);
      uvArr.fill(0.01);
      g.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    }
    g.translate(tx, ty, tz);
    return g;
  }

  function createBuildingBoxGeometry(w, h, d, cellW = 3.5, cellH = 4.4, roofVariant = -1) {
    const baseGeo = new THREE.BoxGeometry(w, h, d);
    const uvs = baseGeo.attributes.uv;
    const u = w / cellW;
    const v = h / cellH;
    const du = d / cellW;
    for (let i = 0; i < uvs.count; i++) {
      const faceIndex = Math.floor(i / 4);
      if (faceIndex === 2 || faceIndex === 3) {
        uvs.setXY(i, 0.01, 0.01);
      } else if (faceIndex === 0 || faceIndex === 1) {
        uvs.setXY(i, uvs.getX(i) * du, uvs.getY(i) * v);
      } else {
        uvs.setXY(i, uvs.getX(i) * u, uvs.getY(i) * v);
      }
    }
    uvs.needsUpdate = true;

    if (roofVariant < 0) return baseGeo;

    const topY = h / 2;
    const parts = [baseGeo.toNonIndexed()];
    baseGeo.dispose();

    // Subtle parapet crown collar
    const parapetH = roofVariant >= 4 ? 1.4 : 0.9;
    parts.push(
      makeRoofSilhouettePart(new THREE.BoxGeometry(w + 0.35, parapetH, 0.45), 0, topY + parapetH / 2 - 0.05, d / 2 - 0.12),
      makeRoofSilhouettePart(new THREE.BoxGeometry(w + 0.35, parapetH, 0.45), 0, topY + parapetH / 2 - 0.05, -d / 2 + 0.12),
      makeRoofSilhouettePart(new THREE.BoxGeometry(0.45, parapetH, d), w / 2 - 0.12, topY + parapetH / 2 - 0.05, 0),
      makeRoofSilhouettePart(new THREE.BoxGeometry(0.45, parapetH, d), -w / 2 + 0.12, topY + parapetH / 2 - 0.05, 0)
    );

    if (roofVariant === 0) {
      // Squat stairwell room + classic cylindrical overhead water tank
      parts.push(
        makeRoofSilhouettePart(new THREE.BoxGeometry(3.2, 2.6, 2.8), -w * 0.2, topY + 1.25, -d * 0.12),
        makeRoofSilhouettePart(new THREE.CylinderGeometry(0.85, 0.85, 1.8, 8), w * 0.24, topY + 0.9, d * 0.18)
      );
    } else if (roofVariant === 1) {
      // Stepped setback terrace block + water tank silhouette
      parts.push(
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.54, 3.2, d * 0.52), -w * 0.12, topY + 1.55, 0),
        makeRoofSilhouettePart(new THREE.CylinderGeometry(0.95, 0.95, 2.0, 8), w * 0.30, topY + 1.0, -d * 0.22)
      );
    } else if (roofVariant === 2) {
      // Tall narrow offset setback crown + mechanical box
      parts.push(
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.56, 4.4, d * 0.58), w * 0.08, topY + 2.15, -d * 0.08),
        makeRoofSilhouettePart(new THREE.BoxGeometry(2.6, 2.1, 2.6), -w * 0.26, topY + 1.0, d * 0.22)
      );
    } else if (roofVariant === 3) {
      // Wide stepped penthouse + twin overhead water tanks
      parts.push(
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.60, 3.8, d * 0.48), 0, topY + 1.85, -d * 0.1),
        makeRoofSilhouettePart(new THREE.CylinderGeometry(0.95, 0.95, 2.1, 8), -w * 0.28, topY + 1.05, d * 0.24),
        makeRoofSilhouettePart(new THREE.CylinderGeometry(0.8, 0.8, 1.8, 8), -w * 0.14, topY + 0.9, d * 0.24)
      );
    } else if (roofVariant === 4) {
      // Double-tier setback crown + slim lift core tower
      parts.push(
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.68, 4.2, d * 0.68), 0, topY + 2.05, 0),
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.34, 4.0, d * 0.38), -w * 0.1, topY + 6.0, -d * 0.06)
      );
    } else {
      // Monumental stepped tower crown + mechanical penthouse + slim mast
      parts.push(
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.72, 5.4, d * 0.72), 0, topY + 2.65, 0),
        makeRoofSilhouettePart(new THREE.BoxGeometry(w * 0.42, 4.6, d * 0.44), 0, topY + 7.55, 0),
        makeRoofSilhouettePart(new THREE.CylinderGeometry(0.22, 0.38, 7.5, 6), w * 0.08, topY + 13.4, -d * 0.05)
      );
    }

    const merged = BufferGeometryUtils.mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    return merged || createBuildingBoxGeometry(w, h, d, cellW, cellH, -1);
  }

  const buildingClasses = [
    { w: 10, h: 16, d: 10, geo: createBuildingBoxGeometry(10, 16, 10, 3.5, 4.4, 0), instances: [] },
    { w: 14, h: 26, d: 12, geo: createBuildingBoxGeometry(14, 26, 12, 3.5, 4.4, 1), instances: [] },
    { w: 12, h: 38, d: 12, geo: createBuildingBoxGeometry(12, 38, 12, 3.5, 4.4, 2), instances: [] },
    { w: 18, h: 32, d: 16, geo: createBuildingBoxGeometry(18, 32, 16, 3.5, 4.4, 3), instances: [] },
    { w: 16, h: 54, d: 14, geo: createBuildingBoxGeometry(16, 54, 14, 3.5, 4.4, 4), instances: [] },
    { w: 22, h: 78, d: 18, geo: createBuildingBoxGeometry(22, 78, 18, 3.5, 4.4, 5), instances: [] }
  ];
  buildingClasses.forEach((bc) => ctx.addDisposer?.(() => bc.geo.dispose()));

  const totalSlots = 72;
  for (let slot = 0; slot < totalSlots; slot++) {
    const angle = (slot / totalSlots) * Math.PI * 2;
    if (slot <= 4 || slot >= 68 || (slot >= 32 && slot <= 40)) {
      continue;
    }

    const dist = 115 + ((slot * 37) % 160);
    const hbx = Math.cos(angle) * dist;
    const hbz = Math.sin(angle) * dist;

    if (hbz >= -12.0 && hbz <= 45.0) {
      continue;
    }

    if ((slot * 7) % 5 === 0 || (slot * 13) % 9 === 0) {
      continue;
    }

    let cIdx;
    if ((slot * 17) % 31 === 0) {
      cIdx = 5;
    } else if ((slot * 11) % 7 === 0) {
      cIdx = 4;
    } else {
      cIdx = slot % 4;
    }

    const bClass = buildingClasses[cIdx];
    const pos = new THREE.Vector3(hbx, bClass.h / 2 - 0.25, hbz);
    const quat = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      angle + Math.PI / 2 + ((slot % 5) - 2) * 0.08
    );
    bClass.instances.push({ pos, quat, slot, dist, angle });
  }

  const horizonBuildingMatNear = new THREE.MeshStandardMaterial({
    map: makeBuildingWindowTexture('#1c2230'),
    emissive: 0xffffff,
    emissiveMap: makeBuildingWindowEmissiveTexture(),
    emissiveIntensity: 0.6,
    roughness: 0.82
  });
  const horizonBuildingMatFar = new THREE.MeshStandardMaterial({
    map: makeFarBuildingTexture('#171b26'),
    emissive: 0xffdfaa,
    emissiveMap: makeFarBuildingEmissiveTexture(),
    emissiveIntensity: 0.25,
    roughness: 0.82
  });
  ctx.emissiveMaterials?.push({ material: horizonBuildingMatNear, baseIntensity: 0.6 });
  ctx.emissiveMaterials?.push({ material: horizonBuildingMatFar, baseIntensity: 0.25 });

  const hbm = new THREE.Matrix4();
  const hbs = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();

  buildingClasses.forEach((bc) => {
    if (bc.instances.length === 0) return;
    const nearList = bc.instances.filter((inst) => inst.dist <= 150);
    if (nearList.length === 0) return;

    const instMesh = new THREE.InstancedMesh(bc.geo, horizonBuildingMatNear, nearList.length);
    nearList.forEach((inst, i) => {
      hbm.compose(inst.pos, inst.quat, hbs);
      instMesh.setMatrixAt(i, hbm);
      const r = 0.08 + ((inst.slot * 7) % 6) * 0.01;
      const g = 0.10 + ((inst.slot * 5) % 6) * 0.01;
      const b = 0.15 + ((inst.slot * 9) % 7) * 0.012;
      color.setRGB(r, g, b);
      instMesh.setColorAt(i, color);
    });
    if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
    instMesh.instanceMatrix.needsUpdate = true;
    cityGroup.add(instMesh);
  });

  const farBlocks = [[], [], [], []];
  buildingClasses.forEach((bc) => {
    bc.instances.forEach((inst) => {
      if (inst.dist > 150) {
        const quadrant = Math.floor((((inst.slot / totalSlots) * Math.PI * 2) / (Math.PI * 2)) * 4) % 4;
        let g = bc.geo.clone();
        if (g.index) g = g.toNonIndexed();
        hbm.compose(inst.pos, inst.quat, hbs);
        g.applyMatrix4(hbm);
        farBlocks[quadrant].push(g);
      }
    });
  });

  farBlocks.forEach((geoms, bIdx) => {
    if (geoms.length === 0) return;
    try {
      const mergedGeo = BufferGeometryUtils.mergeGeometries(geoms, false);
      if (mergedGeo) {
        const farBlockMesh = new THREE.Mesh(mergedGeo, horizonBuildingMatFar);
        farBlockMesh.name = `farBlock_${bIdx}`;
        cityGroup.add(farBlockMesh);
        ctx.addDisposer?.(() => mergedGeo.dispose());
      }
    } catch (err) {
      console.warn('Failed to merge far building block:', err);
    }
    geoms.forEach((g) => g.dispose());
  });

  // ==========================================
  // HIGH-DETAIL BENGALURU AUTO-RICKSHAW (TUK-TUK)
  // ==========================================
  const shadowGeo = new THREE.PlaneGeometry(0.65, 0.65);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: makeContactShadowTexture(),
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });

  const glowSpriteMat = new THREE.SpriteMaterial({
    map: makeGlowSpriteTexture(),
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.85
  });

  function createDetailedTukTuk(x, z, rotY) {
    const tuk = new THREE.Group();
    tuk.position.set(x, -0.22, z);
    tuk.rotation.y = rotY;

    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32, metalness: 0.15 });
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.42 });
    const blackRubberMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
    const seatLeatherMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });
    const windshieldMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.45,
      roughness: 0.08
    });

    function makeWheel(wx, wz) {
      const wGrp = new THREE.Group();
      wGrp.name = 'tukWheel';
      wGrp.position.set(wx, 0.24, wz);
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.13, 18), blackRubberMat);
      tire.rotation.x = Math.PI / 2;
      wGrp.add(tire);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 14), chromeMat);
      rim.rotation.x = Math.PI / 2;
      wGrp.add(rim);

      const spoke1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.15), blackRubberMat);
      wGrp.add(spoke1);
      const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.15), blackRubberMat);
      spoke2.rotation.z = Math.PI / 2;
      wGrp.add(spoke2);

      return wGrp;
    }
    tuk.add(makeWheel(0.95, 0));
    tuk.add(makeWheel(-0.68, -0.56));
    tuk.add(makeWheel(-0.68, 0.56));

    function makeWheelShadow(wx, wz) {
      const sh = new THREE.Mesh(shadowGeo, shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(wx, 0.005, wz);
      tuk.add(sh);
    }
    makeWheelShadow(0.95, 0);
    makeWheelShadow(-0.68, -0.56);
    makeWheelShadow(-0.68, 0.56);

    const mudguard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.27, 0.18, 14, 1, false, 0, Math.PI),
      yellowMat
    );
    mudguard.rotation.x = Math.PI / 2;
    mudguard.position.set(0.95, 0.28, 0);
    tuk.add(mudguard);

    const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 1.08), blackRubberMat);
    floorPan.position.set(-0.05, 0.26, 0);
    tuk.add(floorPan);

    const frontCowl = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.68, 0.88, 2, 0.04), yellowMat);
    frontCowl.position.set(0.68, 0.62, 0);
    frontCowl.rotation.z = 0.12;
    frontCowl.castShadow = true;
    tuk.add(frontCowl);

    const rearTub = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.58, 1.14, 2, 0.05), yellowMat);
    rearTub.position.set(-0.48, 0.56, 0);
    rearTub.castShadow = true;
    tuk.add(rearTub);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 1.18), blackRubberMat);
    bumper.position.set(-1.07, 0.34, 0);
    tuk.add(bumper);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.54, 0.86), windshieldMat);
    windshield.position.set(0.62, 1.18, 0);
    windshield.rotation.z = 0.18;
    tuk.add(windshield);

    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.02), blackRubberMat);
    wiper.position.set(0.64, 1.2, 0.05);
    wiper.rotation.z = 0.18;
    wiper.rotation.x = -0.35;
    tuk.add(wiper);

    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.58, 8), blackRubberMat);
      strut.position.set(0.62, 1.18, side * 0.43);
      strut.rotation.z = 0.18;
      tuk.add(strut);

      const mirrorArm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 6), chromeMat);
      mirrorArm.position.set(0.66, 1.05, side * 0.5);
      mirrorArm.rotation.x = (side * Math.PI) / 3;
      tuk.add(mirrorArm);

      const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.07), blackRubberMat);
      mirrorHead.position.set(0.66, 1.08, side * 0.56);
      tuk.add(mirrorHead);
    }

    const canopyMain = new THREE.Mesh(new RoundedBoxGeometry(1.62, 0.14, 1.12, 2, 0.04), greenMat);
    canopyMain.position.set(-0.18, 1.5, 0);
    canopyMain.castShadow = true;
    tuk.add(canopyMain);

    const canopyBack = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.68, 1.12, 2, 0.04), greenMat);
    canopyBack.position.set(-0.84, 1.14, 0);
    canopyBack.castShadow = true;
    tuk.add(canopyBack);

    const driverSeat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.38), seatLeatherMat);
    driverSeat.position.set(0.28, 0.58, 0);
    tuk.add(driverSeat);

    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.55, 8), chromeMat);
    handlebar.rotation.x = Math.PI / 2;
    handlebar.position.set(0.55, 0.84, 0);
    tuk.add(handlebar);

    const fareMeter = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.12), blackRubberMat);
    fareMeter.position.set(0.58, 0.88, 0.18);
    tuk.add(fareMeter);

    const passengerBench = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.98), seatLeatherMat);
    passengerBench.position.set(-0.55, 0.62, 0);
    tuk.add(passengerBench);

    const passengerBackrest = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.38, 0.98), seatLeatherMat);
    passengerBackrest.position.set(-0.74, 0.84, 0);
    tuk.add(passengerBackrest);

    const driverTorso = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.42, 0.32),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 })
    );
    driverTorso.position.set(0.26, 0.85, 0);
    tuk.add(driverTorso);
    const driverHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 14, 14),
      new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.5 })
    );
    driverHead.position.set(0.28, 1.16, 0);
    tuk.add(driverHead);

    const headlightRim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16), chromeMat);
    headlightRim.rotation.z = Math.PI / 2;
    headlightRim.position.set(0.92, 0.66, 0);
    tuk.add(headlightRim);

    const headlightBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 12, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfffbeb,
        emissive: 0xfff0c2,
        emissiveIntensity: 2.4
      })
    );
    headlightBulb.position.set(0.95, 0.66, 0);
    tuk.add(headlightBulb);
    ctx.emissiveMaterials?.push({ material: headlightBulb.material, baseIntensity: 2.4 });

    const perHeadGlowMat = glowSpriteMat.clone();
    const headGlow = new THREE.Sprite(perHeadGlowMat);
    headGlow.scale.set(1.4, 1.4, 1);
    headGlow.position.set(1.02, 0.66, 0);
    headGlow.userData.baseOpacity = 0.85;
    tuk.add(headGlow);
    ctx.glowSprites?.push(headGlow);
    ctx.addDisposer?.(() => perHeadGlowMat.dispose());

    for (const side of [-1, 1]) {
      const indicator = new THREE.Mesh(
        new THREE.SphereGeometry(0.04, 8, 8),
        new THREE.MeshStandardMaterial({
          color: 0xf97316,
          emissive: 0xf97316,
          emissiveIntensity: 1.6
        })
      );
      indicator.position.set(0.86, 0.72, side * 0.36);
      tuk.add(indicator);
      ctx.emissiveMaterials?.push({ material: indicator.material, baseIntensity: 1.6 });

      const taillight = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.08, 0.14),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 1.8
        })
      );
      taillight.position.set(-1.06, 0.52, side * 0.42);
      tuk.add(taillight);
      ctx.emissiveMaterials?.push({ material: taillight.material, baseIntensity: 1.8 });
    }

    return tuk;
  }

  // ==========================================
  // CUSTOM PROCEDURAL TEXTURE HELPERS FOR 80FT ROAD MATHIKERE BUILDINGS
  // ==========================================
  const localDisposables = [];

  // Dark grey metallic material for signboard sides, top, bottom, and back (casing/enclosure)
  const signCasingMat = new THREE.MeshStandardMaterial({
    color: 0x1f242d,
    roughness: 0.35,
    metalness: 0.85
  });
  localDisposables.push(signCasingMat);

  function makeSignBoxMaterials(frontMat) {
    // Three.js BoxGeometry face mapping:
    // 0: +X (Right), 1: -X (Left), 2: +Y (Top), 3: -Y (Bottom), 4: +Z (Front), 5: -Z (Back)
    return [signCasingMat, signCasingMat, signCasingMat, signCasingMat, frontMat, signCasingMat];
  }

  function fitText(g, text, fontPrefix, maxFontSize, minFontSize, maxWidth, fontSuffix = 'sans-serif') {
    if (!text) return maxFontSize;
    let size = maxFontSize;
    const isKannada = fontSuffix.includes('Kannada');
    const charRatio = isKannada ? 0.64 : 0.56;
    const estimatedWidth = text.length * charRatio * size;
    if (estimatedWidth > maxWidth && maxWidth > 0) {
      size = Math.min(size, Math.floor(maxWidth / (text.length * charRatio)));
      size = Math.max(size, minFontSize);
    }
    g.font = `${fontPrefix} ${size}px ${fontSuffix}`;
    let m = g.measureText ? g.measureText(text) : null;
    let safetyCounter = 40;
    while (m && m.width > maxWidth && size > minFontSize && safetyCounter > 0) {
      size -= 1;
      g.font = `${fontPrefix} ${size}px ${fontSuffix}`;
      m = g.measureText ? g.measureText(text) : null;
      safetyCounter--;
    }
    return size;
  }

  function makeRichSignTex({ w = 512, h = 160, bg = '#18181b', fg = '#ffffff', accent = '#facc15', border = null, kannada = '', title = '', sub = '', badge = '' }) {
    // Supersample to >=1024px wide for crisp Kannada & English lettering close up
    const ss = w < 1024 ? 2 : 1;
    const c = document.createElement('canvas');
    c.width = w * ss;
    c.height = h * ss;
    const g = c.getContext('2d');
    if (ss !== 1) g.scale(ss, ss);

    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    const borderPad = border ? 12 : 6;
    if (border) {
      g.strokeStyle = border;
      g.lineWidth = Math.max(3, Math.min(6, Math.floor(h * 0.04)));
      g.strokeRect(borderPad / 2, borderPad / 2, w - borderPad, h - borderPad);
    }

    if (kannada && title) {
      const isWide = (w / h) >= 2.4 && w >= 320;
      if (isWide) {
        // Horizontal bilingual fascia: Left Kannada | Right Title + Subtitle
        const dividerX = Math.round(w * 0.50);
        const innerMargin = 12;
        const leftColWidth = dividerX - borderPad - innerMargin * 2;
        const leftCenterX = Math.round((borderPad + innerMargin + (dividerX - innerMargin)) / 2);

        const rightColWidth = (w - borderPad - innerMargin) - (dividerX + innerMargin);
        const rightCenterX = Math.round(((dividerX + innerMargin) + (w - borderPad - innerMargin)) / 2);

        // Left Column: Kannada Name
        const maxKFont = Math.min(36, Math.floor(h * 0.38));
        fitText(g, kannada, 'bold', maxKFont, 14, leftColWidth, "'Noto Sans Kannada', 'Nirmala UI', sans-serif");
        g.fillStyle = accent;
        g.textAlign = 'center';
        g.fillText(kannada, leftCenterX, Math.round(h * 0.56));

        // Center Divider Bar
        g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(dividerX, Math.round(h * 0.16));
        g.lineTo(dividerX, Math.round(h * 0.84));
        g.stroke();

        // Right Column: Title and Subtitle
        const maxTFont = Math.min(38, Math.floor(h * (sub ? 0.32 : 0.40)));
        fitText(g, title, 'bold', maxTFont, 14, rightColWidth, 'sans-serif');
        g.fillStyle = fg;
        g.textAlign = 'center';
        g.fillText(title, rightCenterX, sub ? Math.round(h * 0.45) : Math.round(h * 0.56));

        if (sub) {
          const maxSFont = Math.min(18, Math.floor(h * 0.18));
          fitText(g, sub, 'bold', maxSFont, 10, rightColWidth, 'sans-serif');
          g.fillStyle = accent;
          g.textAlign = 'center';
          g.fillText(sub, rightCenterX, Math.round(h * 0.76));
        }
      } else {
        // Compact / Square / Vertical boards (e.g. entry doors, totems): Stacked Layout
        const maxFullW = w - borderPad * 2 - 16;
        const maxKFont = Math.min(30, Math.floor(h * 0.26));
        fitText(g, kannada, 'bold', maxKFont, 12, maxFullW, "'Noto Sans Kannada', 'Nirmala UI', sans-serif");
        g.fillStyle = accent;
        g.textAlign = 'center';
        g.fillText(kannada, w / 2, sub ? Math.round(h * 0.32) : Math.round(h * 0.38));

        const maxTFont = Math.min(34, Math.floor(h * 0.30));
        fitText(g, title, 'bold', maxTFont, 14, maxFullW, 'sans-serif');
        g.fillStyle = fg;
        g.textAlign = 'center';
        g.fillText(title, w / 2, sub ? Math.round(h * 0.62) : Math.round(h * 0.72));

        if (sub) {
          const maxSFont = Math.min(18, Math.floor(h * 0.18));
          fitText(g, sub, 'bold', maxSFont, 10, maxFullW, 'sans-serif');
          g.fillStyle = accent;
          g.textAlign = 'center';
          g.fillText(sub, w / 2, Math.round(h * 0.86));
        }
      }
    } else {
      // Single language or Title + Subtitle
      const maxFullW = w - borderPad * 2 - 14;
      g.textAlign = 'center';

      if (kannada && !title) {
        const maxKFont = Math.min(36, Math.floor(h * 0.36));
        fitText(g, kannada, 'bold', maxKFont, 14, maxFullW, "'Noto Sans Kannada', 'Nirmala UI', sans-serif");
        g.fillStyle = accent;
        g.fillText(kannada, w / 2, sub ? Math.round(h * 0.44) : Math.round(h * 0.56));
      } else if (title) {
        const titleIsKannada = /[\u0C80-\u0CFF]/.test(title);
        const titleFontFamily = titleIsKannada ? "'Noto Sans Kannada', 'Nirmala UI', sans-serif" : 'sans-serif';
        const maxTFont = Math.min(42, Math.floor(h * (sub ? 0.34 : 0.44)));
        fitText(g, title, 'bold', maxTFont, 13, maxFullW, titleFontFamily);
        g.fillStyle = fg;
        g.fillText(title, w / 2, sub ? Math.round(h * 0.45) : Math.round(h * 0.56));
      }

      if (sub) {
        const subIsKannada = /[\u0C80-\u0CFF]/.test(sub);
        const subFontFamily = subIsKannada ? "'Noto Sans Kannada', 'Nirmala UI', sans-serif" : 'sans-serif';
        const maxSFont = Math.min(20, Math.floor(h * 0.22));
        fitText(g, sub, 'bold', maxSFont, 10, maxFullW, subFontFamily);
        g.fillStyle = accent;
        g.fillText(sub, w / 2, Math.round(h * 0.80));
      }
    }

    if (badge) {
      fitText(g, badge, 'bold', Math.min(16, Math.floor(h * 0.16)), 9, Math.round(w * 0.35), 'sans-serif');
      g.fillStyle = accent;
      g.textAlign = 'right';
      g.fillText(badge, w - borderPad - 6, h - borderPad - 4);
    }

    const tex = canvasTex(c, 8);
    localDisposables.push(tex);
    return tex;
  }

  function makeCaramelCircularSignTex() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const g = c.getContext('2d');
    if (!g) {
      const tex = canvasTex(c, 8);
      localDisposables.push(tex);
      return tex;
    }

    const cx = 256, cy = 256, r = 246;

    // Outer clipping circle
    g.save();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.clip();

    // Deep rich teal/emerald radial gradient background
    const grad = g.createRadialGradient(cx, cy - 25, 20, cx, cy, r);
    grad.addColorStop(0, '#0f766e');
    grad.addColorStop(0.65, '#0d5c56');
    grad.addColorStop(1, '#042f2e');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);

    // Subtle decorative circular accent grooves
    g.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    g.lineWidth = 1;
    for (let rad = 60; rad <= 210; rad += 25) {
      g.beginPath();
      g.arc(cx, cy, rad, 0, Math.PI * 2);
      g.stroke();
    }

    // Outer concentric gold rim
    g.strokeStyle = '#fde047';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(cx, cy, r - 6, 0, Math.PI * 2);
    g.stroke();

    // Secondary cyan inner ring
    g.strokeStyle = '#5eead4';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(cx, cy, r - 16, 0, Math.PI * 2);
    g.stroke();

    // Accent inner beaded/dashed border ring
    g.strokeStyle = 'rgba(254, 240, 138, 0.45)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, cy, r - 26, 0, Math.PI * 2);
    g.stroke();

    g.restore();

    // Text rendering: Centered alignments
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    // Top: Kannada "ಕ್ಯಾರಮೆಲ್"
    fitText(g, 'ಕ್ಯಾರಮೆಲ್', 'bold', 38, 18, 320, "'Noto Sans Kannada', 'Nirmala UI', sans-serif");
    g.fillStyle = '#fde047';
    g.fillText('ಕ್ಯಾರಮೆಲ್', cx, 150);

    // Decorative thin gold divider bar under Kannada title
    g.strokeStyle = 'rgba(253, 224, 71, 0.65)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(cx - 85, 185);
    g.lineTo(cx + 85, 185);
    g.stroke();

    // Center Main Title: "Caramel"
    fitText(g, 'Caramel', 'bold', 68, 36, 400, "'Playfair Display', Georgia, serif");
    g.fillStyle = '#ffffff';
    g.fillText('Caramel', cx, 245);

    // Decorative star trio
    fitText(g, '★   ★   ★', 'normal', 16, 12, 160, 'sans-serif');
    g.fillStyle = '#fde047';
    g.fillText('★   ★   ★', cx, 295);

    // Subtitle: "HOTELS"
    fitText(g, 'H O T E L S', 'bold', 28, 16, 300, 'sans-serif');
    g.fillStyle = '#ccfbf1';
    g.fillText('H O T E L S', cx, 340);

    // Bottom Kannada subtitle: "ಹೋಟೆಲ್ಸ್ • BENGALURU"
    fitText(g, 'ಹೋಟೆಲ್ಸ್ • BENGALURU', 'bold', 15, 10, 260, "'Noto Sans Kannada', 'Nirmala UI', sans-serif");
    g.fillStyle = '#99f6e4';
    g.fillText('ಹೋಟೆಲ್ಸ್ • BENGALURU', cx, 385);

    const tex = canvasTex(c, 8);
    localDisposables.push(tex);
    return tex;
  }

  function makeJockeyTotemSignTex() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 1024;
    const g = c.getContext('2d');
    if (!g) {
      const tex = canvasTex(c, 8);
      localDisposables.push(tex);
      return tex;
    }

    const w = 512, h = 1024;

    // Deep matte obsidian background (Jockey retail kiosk styling)
    g.fillStyle = '#101114';
    g.fillRect(0, 0, w, h);

    // Sleek outer metallic border frame
    const padX = 20, padY = 24;
    g.strokeStyle = '#e2e8f0';
    g.lineWidth = 3;
    g.strokeRect(padX, padY, w - padX * 2, h - padY * 2);

    g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    g.lineWidth = 1;
    g.strokeRect(padX + 5, padY + 5, w - (padX + 5) * 2, h - (padY + 5) * 2);

    // Text & graphic alignment
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    // 1. Top Section: Kannada Title "ಜಾಕಿ"
    fitText(g, 'ಜಾಕಿ', 'bold', 64, 32, 420, "'Noto Sans Kannada', 'Nirmala UI', sans-serif");
    g.fillStyle = '#ffffff';
    g.fillText('ಜಾಕಿ', w / 2, 175);

    // Fine horizontal separator rule under Kannada
    g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(96, 255);
    g.lineTo(416, 255);
    g.stroke();

    // 2. Middle Section: Bold uncompressed "JOCKEY" Brand Wordmark
    fitText(g, 'JOCKEY', 'bold', 88, 48, 440, "'Helvetica Neue', 'Arial Black', Arial, sans-serif");
    g.fillStyle = '#ffffff';
    g.fillText('JOCKEY', w / 2, 395);

    // 3. Subtitle Pill: "PREFERRED STORE"
    const pillW = 384, pillH = 64;
    const pillX = (w - pillW) / 2;
    const pillY = 480;
    const pillRadius = 8;

    // Rounded rectangle path for pill
    if (typeof g.roundRect === 'function') {
      g.beginPath();
      g.roundRect(pillX, pillY, pillW, pillH, pillRadius);
    } else {
      g.beginPath();
      g.moveTo(pillX + pillRadius, pillY);
      g.lineTo(pillX + pillW - pillRadius, pillY);
      g.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + pillRadius);
      g.lineTo(pillX + pillW, pillY + pillH - pillRadius);
      g.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - pillRadius, pillY + pillH);
      g.lineTo(pillX + pillRadius, pillY + pillH);
      g.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - pillRadius);
      g.lineTo(pillX, pillY + pillRadius);
      g.quadraticCurveTo(pillX, pillY, pillX + pillRadius, pillY);
      g.closePath();
    }
    g.fillStyle = 'rgba(255, 255, 255, 0.08)';
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.50)';
    g.lineWidth = 2;
    g.stroke();

    fitText(g, 'PREFERRED STORE', 'bold', 27, 16, pillW - 24, "'Helvetica Neue', Arial, sans-serif");
    g.fillStyle = '#f8fafc';
    g.fillText('PREFERRED STORE', w / 2, pillY + pillH / 2);

    // Fine separator rule below badge
    g.strokeStyle = 'rgba(255, 255, 255, 0.20)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(140, 595);
    g.lineTo(372, 595);
    g.stroke();

    // 4. Heritage & Department Details for balanced vertical proportion
    fitText(g, 'EST. 1876', 'bold', 20, 14, 260, "'Helvetica Neue', Arial, sans-serif");
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillText('EST. 1876', w / 2, 650);

    fitText(g, 'MEN  •  WOMEN  •  JUNIORS', 'bold', 22, 14, 420, "'Helvetica Neue', Arial, sans-serif");
    g.fillStyle = 'rgba(255, 255, 255, 0.85)';
    g.fillText('MEN  •  WOMEN  •  JUNIORS', w / 2, 730);

    fitText(g, 'INNERWEAR  •  ATHLEISURE', '600', 18, 12, 400, "'Helvetica Neue', Arial, sans-serif");
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillText('INNERWEAR  •  ATHLEISURE', w / 2, 790);

    g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(160, 850);
    g.lineTo(352, 850);
    g.stroke();

    fitText(g, '80 FT ROAD  •  RMV 2ND STAGE', '500', 16, 11, 380, "'Helvetica Neue', Arial, sans-serif");
    g.fillStyle = 'rgba(255, 255, 255, 0.40)';
    g.fillText('80 FT ROAD  •  RMV 2ND STAGE', w / 2, 905);

    const tex = canvasTex(c, 8);
    localDisposables.push(tex);
    return tex;
  }

  function makeAwningStripesTex(c1 = '#eab308', c2 = '#18181b') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d');
    const stripeW = 16;
    for (let x = 0; x < 256; x += stripeW) {
      g.fillStyle = (x / stripeW) % 2 === 0 ? c1 : c2;
      g.fillRect(x, 0, stripeW, 64);
    }
    const tex = canvasTex(c, 4);
    localDisposables.push(tex);
    return tex;
  }

  function makeShutterTex(baseHex = '#64748b') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = baseHex;
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 8) {
      g.fillStyle = 'rgba(0, 0, 0, 0.28)';
      g.fillRect(0, y, 256, 3);
      g.fillStyle = 'rgba(255, 255, 255, 0.12)';
      g.fillRect(0, y + 3, 256, 2);
    }
    g.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, 250, 250);
    const tex = canvasTex(c, 4);
    localDisposables.push(tex);
    return tex;
  }

  function makeCladdingTileTex(baseHex = '#b88c5a', groutHex = '#78552b') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = baseHex;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = groutHex;
    g.lineWidth = 2;
    for (let x = 0; x <= 256; x += 64) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke();
    }
    for (let y = 0; y <= 256; y += 32) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
    }
    const tex = canvasTex(c, 4);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    localDisposables.push(tex);
    return tex;
  }

  // Shared Architectural Materials for Near-Side 80ft Road Buildings
  const darkFrameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.3 });
  const darkGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.12, metalness: 0.65 });
  const aquaHotelGlassMat = new THREE.MeshStandardMaterial({ color: 0xa7f3d0, roughness: 0.18, metalness: 0.25 });
  const warmLitInteriorMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xf59e0b, emissiveIntensity: 0.45, roughness: 0.4 });
  const whiteAcpMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.15 });
  const greyConcreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.8 });
  const stairStoneMat = new THREE.MeshStandardMaterial({ color: 0x78716c, roughness: 0.85 });
  const shutterGreyMat = new THREE.MeshStandardMaterial({ map: makeShutterTex('#64748b'), roughness: 0.6, metalness: 0.4 });
  const shutterDarkMat = new THREE.MeshStandardMaterial({ map: makeShutterTex('#27272a'), roughness: 0.65, metalness: 0.35 });
  ctx.emissiveMaterials?.push({ material: warmLitInteriorMat, baseIntensity: 0.45 });

  localDisposables.push(
    darkFrameMat, darkGlassMat, aquaHotelGlassMat, warmLitInteriorMat,
    whiteAcpMat, greyConcreteMat, stairStoneMat, shutterGreyMat, shutterDarkMat
  );

  // Helper to create staircases with steps in front of raised shops
  function addFrontSteps(group, { x = 0, z = 0, w = 3.0, h = 0.65, d = 1.0, steps = 4 }) {
    const stepH = h / steps;
    const stepD = d / steps;
    for (let i = 0; i < steps; i++) {
      const curH = stepH * (i + 1);
      const curD = d - i * stepD;
      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(w, curH, curD), stairStoneMat);
      stepMesh.position.set(x, -0.20 + curH / 2, z - (i * stepD) / 2);
      stepMesh.receiveShadow = true;
      group.add(stepMesh);
    }
  }

  // ============================================================================
  // CAFE SIDE OF 80FT ROAD MATHIKERE (Z < 2.0, FACING +Z TOWARD ROAD)
  // Left of Cafe = +X | Right of Cafe = -X
  // ============================================================================

  // ----------------------------------------------------------------------------
  // 1. SMOKY DOCKY SHAWARMA & GRILL (1-Storey Kiosk, Image 1)
  // ----------------------------------------------------------------------------
  {
    const sdGroup = new THREE.Group();
    const bx = -6.3, bz = -2.00, bw = 4.6, bh = 3.4, bd = 4.5;
    sdGroup.position.set(bx, 0, bz);

    const sdBlackMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.6 });
    const sdYellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    const sdAwningMat = new THREE.MeshStandardMaterial({ map: makeAwningStripesTex('#eab308', '#18181b'), roughness: 0.7 });
    localDisposables.push(sdBlackMat, sdYellowMat, sdAwningMat);

    // Main 1-storey kiosk shell
    const body = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), sdBlackMat);
    body.position.set(0, bh / 2 - 0.2, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    sdGroup.add(body);

    // Bright yellow front counter apron (lower half)
    const counterFront = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.92, 1.05, 0.18), sdYellowMat);
    counterFront.position.set(0, 0.35, bd / 2 + 0.04);
    counterFront.castShadow = false;
    counterFront.receiveShadow = true;
    sdGroup.add(counterFront);

    // Warm lit interior counter recess
    const interiorBack = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.85, 1.35, 0.08), warmLitInteriorMat);
    interiorBack.position.set(0, 1.55, bd / 2 - 0.02);
    interiorBack.receiveShadow = true;
    sdGroup.add(interiorBack);

    // Striped yellow & black front awning
    const awning = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.98, 0.10, 0.85), sdAwningMat);
    awning.position.set(0, 2.32, bd / 2 + 0.38);
    awning.rotation.x = 0.22;
    awning.castShadow = true;
    awning.receiveShadow = true;
    sdGroup.add(awning);

    // Main Signboard: ಸ್ರ್ಮೋಕಿ ಡೋಕಿ | SMOKY DOCKY
    const sdSignTex = makeRichSignTex({
      w: 512, h: 128, bg: '#18181b', fg: '#facc15', accent: '#facc15', border: '#eab308',
      kannada: 'ಸ್ಮೋಕಿ ಡೋಕಿ', title: 'SMOKY DOCKY', sub: 'SHAWARMA • GRILL • ROLLS'
    });
    const sdSignMat = new THREE.MeshStandardMaterial({
      map: sdSignTex,
      emissive: 0xffffff,
      emissiveMap: sdSignTex,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.05
    });
    ctx.emissiveMaterials?.push({ material: sdSignMat, baseIntensity: 0.45 });
    localDisposables.push(sdSignMat);
    const sdSign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.80, 0.82, 0.08), makeSignBoxMaterials(sdSignMat));
    sdSign.position.set(0, 2.85, bd / 2 + 0.04);
    sdSign.castShadow = false;
    sdSign.receiveShadow = true;
    sdGroup.add(sdSign);

    // Round projecting yellow logo badge between Tribal Brew & Smoky Docky (at +X edge, sitting toward cafe)
    const roundBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.10, 18), sdYellowMat);
    roundBadge.rotation.z = Math.PI / 2;
    roundBadge.position.set(bw / 2 - 0.05, 3.35, bd / 2 + 0.25);
    roundBadge.castShadow = false;
    roundBadge.receiveShadow = true;
    sdGroup.add(roundBadge);

    cityGroup.add(sdGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ----------------------------------------------------------------------------
  // 2. SMALL STALL & TRANSFORMER POLE (Image 1 & 2)
  // ----------------------------------------------------------------------------
  {
    const stallGroup = new THREE.Group();
    const bx = -10.2, bz = -1.85, bw = 3.0, bh = 3.1, bd = 4.2;
    stallGroup.position.set(bx, 0, bz);

    const stallBody = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), greyConcreteMat);
    stallBody.position.set(0, bh / 2 - 0.2, 0);
    stallBody.castShadow = true;
    stallBody.receiveShadow = true;
    stallGroup.add(stallBody);

    // White sheet canopy
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.95, 0.08, 0.9), whiteAcpMat);
    canopy.position.set(0, 2.1, bd / 2 + 0.38);
    canopy.rotation.x = 0.18;
    canopy.castShadow = true;
    canopy.receiveShadow = true;
    stallGroup.add(canopy);

    // White & green local clinic/store board above
    const clinicSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#f8fafc', fg: '#15803d', accent: '#1e293b', border: '#16a34a',
        kannada: 'ಆಯುರ್ವೇದ ಕೇಂದ್ರ', title: 'HERBAL CARE', sub: 'CLINIC & PHARMACY'
      })
    });
    localDisposables.push(clinicSignMat);
    const clinicSign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.82, 0.72, 0.08), makeSignBoxMaterials(clinicSignMat));
    clinicSign.position.set(0, 2.65, bd / 2 + 0.04);
    clinicSign.castShadow = false;
    clinicSign.receiveShadow = true;
    stallGroup.add(clinicSign);

    // Double-pole BESCOM utility transformer structure in front
    [-0.45, 0.45].forEach((px) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.2, 8), greyConcreteMat);
      pole.position.set(-bw / 2 + 0.2 + px, 2.9, bd / 2 + 0.65);
      pole.castShadow = true;
      pole.receiveShadow = true;
      stallGroup.add(pole);
    });
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.10, 0.10), darkFrameMat);
    crossBar.position.set(-bw / 2 + 0.2, 4.8, bd / 2 + 0.65);
    crossBar.castShadow = false;
    crossBar.receiveShadow = true;
    stallGroup.add(crossBar);

    cityGroup.add(stallGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ----------------------------------------------------------------------------
  // 3. CHUNG WAH & NATURALS ICE CREAM (4-Storey Purple-Slate Building, Image 2)
  // ----------------------------------------------------------------------------
  {
    const cwGroup = new THREE.Group();
    const bx = -16.2, bz = -2.85, bw = 8.6, bh = 14.2, bd = 6.2;
    cwGroup.position.set(bx, 0, bz);

    const purpleSlateMat = new THREE.MeshStandardMaterial({ color: 0x525266, roughness: 0.78 });
    localDisposables.push(purpleSlateMat);

    // Main 4-storey purple-slate block
    const mainTower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), purpleSlateMat);
    mainTower.position.set(0, bh / 2 - 0.2, 0);
    mainTower.castShadow = true;
    mainTower.receiveShadow = true;
    cwGroup.add(mainTower);

    // Ground floor Naturals dark grey fascia band
    const natFascia = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.68, 1.35, 0.28), darkFrameMat);
    natFascia.position.set(-bw * 0.14, 3.35, bd / 2 + 0.08);
    natFascia.castShadow = false;
    natFascia.receiveShadow = true;
    cwGroup.add(natFascia);

    // NATURALS green illuminated sign
    const natSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#27272a', fg: '#4ade80', accent: '#22c55e',
        kannada: 'ನ್ಯಾಚುರಲ್ಸ್', title: 'NATURALS', sub: 'ICE CREAM'
      })
    });
    localDisposables.push(natSignMat);
    const natSign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.54, 0.95, 0.08), makeSignBoxMaterials(natSignMat));
    natSign.position.set(-bw * 0.14, 3.35, bd / 2 + 0.26);
    natSign.castShadow = false;
    natSign.receiveShadow = true;
    cwGroup.add(natSign);

    // Ground floor recessed parlor glass & brown stairway
    const natGlass = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.42, 2.4, 0.10), warmLitInteriorMat);
    natGlass.position.set(-bw * 0.22, 1.2, bd / 2 + 0.02);
    natGlass.receiveShadow = true;
    cwGroup.add(natGlass);

    addFrontSteps(cwGroup, { x: bw * 0.12, z: bd / 2 + 0.4, w: 2.2, h: 0.85, d: 1.1, steps: 5 });

    // Ground-level red CHUNG WAH entry sign
    const cwEntrySignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 256, bg: '#dc2626', fg: '#ffffff', accent: '#fef08a', border: '#f8fafc',
        kannada: 'ಚಂಗ್ ವಾ', title: 'CHUNG WAH', sub: 'CHINESE & THAI'
      })
    });
    localDisposables.push(cwEntrySignMat);
    const cwEntrySign = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.95, 0.08), makeSignBoxMaterials(cwEntrySignMat));
    cwEntrySign.position.set(bw * 0.34, 2.25, bd / 2 + 0.04);
    cwEntrySign.castShadow = false;
    cwEntrySign.receiveShadow = true;
    cwGroup.add(cwEntrySign);

    // 2nd Floor Large Window & Iconic Yellow CHUNG WAH Signboard
    const win2F = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.2, 0.12), darkGlassMat);
    win2F.position.set(-0.3, 6.2, bd / 2 + 0.04);
    win2F.receiveShadow = true;
    cwGroup.add(win2F);

    const cwUpperSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#facc15', fg: '#991b1b', accent: '#7f1d1d', border: '#b91c1c',
        kannada: 'ಚಂಗ್ ವಾ', title: 'CHUNG WAH'
      })
    });
    localDisposables.push(cwUpperSignMat);
    const cwUpperSign = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.92, 0.08), makeSignBoxMaterials(cwUpperSignMat));
    cwUpperSign.position.set(-0.3, 7.65, bd / 2 + 0.04);
    cwUpperSign.castShadow = false;
    cwUpperSign.receiveShadow = true;
    cwGroup.add(cwUpperSign);

    // 3rd Floor Window with white frame & slot windows
    const win3Frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.1, 0.14), whiteAcpMat);
    win3Frame.position.set(-0.3, 10.6, bd / 2 + 0.03);
    win3Frame.castShadow = false;
    win3Frame.receiveShadow = true;
    cwGroup.add(win3Frame);
    const win3Glass = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.85, 0.16), darkGlassMat);
    win3Glass.position.set(-0.3, 10.6, bd / 2 + 0.04);
    win3Glass.receiveShadow = true;
    cwGroup.add(win3Glass);

    [5.2, 8.6, 12.0].forEach((wy) => {
      const slotFrame = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.55, 0.14), whiteAcpMat);
      slotFrame.position.set(bw / 2 - 0.72, wy, bd / 2 + 0.03);
      slotFrame.castShadow = false;
      slotFrame.receiveShadow = true;
      cwGroup.add(slotFrame);
      const slotGlass = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.40, 0.16), darkGlassMat);
      slotGlass.position.set(bw / 2 - 0.72, wy, bd / 2 + 0.04);
      slotGlass.receiveShadow = true;
      cwGroup.add(slotGlass);
    });

    cityGroup.add(cwGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ----------------------------------------------------------------------------
  // 4. CARAMEL HOTELS (4-Storey Tan/Ochre Cladding Building, Image 2 & 3)
  // ----------------------------------------------------------------------------
  {
    const chGroup = new THREE.Group();
    const bx = -25.4, bz = -3.00, bw = 9.0, bh = 15.0, bd = 6.5;
    chGroup.position.set(bx, 0, bz);

    const tanTileTex = makeCladdingTileTex('#c2935b', '#8c6232');
    tanTileTex.repeat.set(3, 5);
    const tanCladMat = new THREE.MeshStandardMaterial({ map: tanTileTex, roughness: 0.55 });
    const lightGreyShaftMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.7 });
    localDisposables.push(tanCladMat, lightGreyShaftMat);

    // Main tan tiled hotel block (left/center 70% width)
    const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, bh, bd), tanCladMat);
    mainBlock.position.set(-bw * 0.14, bh / 2 - 0.2, 0);
    mainBlock.castShadow = true;
    mainBlock.receiveShadow = true;
    chGroup.add(mainBlock);

    // Recessed grey vertical shaft on right (+X side, bordering Chung Wah)
    const sideShaft = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.30, bh * 0.96, bd * 0.92), lightGreyShaftMat);
    sideShaft.position.set(bw * 0.35, (bh * 0.96) / 2 - 0.2, -0.15);
    sideShaft.castShadow = true;
    sideShaft.receiveShadow = true;
    chGroup.add(sideShaft);

    // Upper floor windows and matching architectural tan window sills/ledges (Floors 2 & 3)
    // Note: Lowest ledge (at fy = 4.4) was removed as it occluded the ground floor signboards,
    // and upper sills are sized strictly to fit window width within facade boundaries.
    const winW = 4.2, winH = 2.15;
    [8.2, 12.0].forEach((fy) => {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.28, 0.28, 0.18), tanCladMat);
      sill.position.set(-bw * 0.14, fy - winH / 2 - 0.14, bd / 2 + 0.08);
      sill.castShadow = false;
      sill.receiveShadow = true;
      chGroup.add(sill);

      const winGlass = new THREE.Mesh(
        new THREE.BoxGeometry(winW, winH, 0.12),
        aquaHotelGlassMat
      );
      winGlass.position.set(-bw * 0.14, fy, bd / 2 + 0.04);
      winGlass.receiveShadow = true;
      chGroup.add(winGlass);
    });

    // Ground floor maroon/purple Kannada signboard: ಕ್ಯಾರಮೆಲ್ ಹೋಟೆಲ್ಸ್
    const caramelKanSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#3b0764', fg: '#f8fafc', accent: '#e2e8f0', border: '#c084fc',
        title: 'ಕ್ಯಾರಮೆಲ್', sub: 'ಹೋಟೆಲ್ಸ್ • CARAMEL HOTELS'
      })
    });
    localDisposables.push(caramelKanSignMat);
    const caramelKanSign = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 0.08), makeSignBoxMaterials(caramelKanSignMat));
    caramelKanSign.position.set(-bw * 0.18, 2.75, bd / 2 + 0.04);
    caramelKanSign.castShadow = false;
    caramelKanSign.receiveShadow = true;
    chGroup.add(caramelKanSign);

    // Iconic Teal Circular Feature Signboard on right side of facade: Caramel HOTELS
    const circleRadius = 1.28;
    const circleDepth = 0.08;
    const circleX = bw * 0.15;
    const circleY = 3.85;

    // Dark grey metallic cylindrical casing/rim
    const circleCasing = new THREE.Mesh(new THREE.CylinderGeometry(circleRadius, circleRadius, circleDepth, 36), signCasingMat);
    circleCasing.rotation.x = Math.PI / 2;
    circleCasing.position.set(circleX, circleY, bd / 2 + circleDepth / 2);
    circleCasing.castShadow = false;
    circleCasing.receiveShadow = true;
    chGroup.add(circleCasing);

    // Circular face with vibrant Caramel Hotels branding (Kannada, English, Stars, Subtitles)
    const circleFaceMat = new THREE.MeshBasicMaterial({ map: makeCaramelCircularSignTex() });
    localDisposables.push(circleFaceMat);
    const circleFace = new THREE.Mesh(new THREE.CircleGeometry(circleRadius - 0.01, 36), circleFaceMat);
    circleFace.position.set(circleX, circleY, bd / 2 + circleDepth + 0.002);
    circleFace.receiveShadow = true;
    chGroup.add(circleFace);

    // Ground floor hotel lobby glass entrance
    const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 0.10), darkGlassMat);
    lobbyGlass.position.set(-bw * 0.18, 1.1, bd / 2 + 0.02);
    lobbyGlass.receiveShadow = true;
    chGroup.add(lobbyGlass);

    cityGroup.add(chGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ----------------------------------------------------------------------------
  // 5. CORNER HOUSE & LABELS CLOTHING CO (4-Storey Terracotta Building, Image 3)
  // ----------------------------------------------------------------------------
  {
    const chouseGroup = new THREE.Group();
    const bx = -35.0, bz = -3.00, bw = 9.4, bh = 14.8, bd = 6.5;
    chouseGroup.position.set(bx, 0, bz);

    const terraTileTex = makeCladdingTileTex('#c86d44', '#8f4726');
    terraTileTex.repeat.set(3, 5);
    const terraCladMat = new THREE.MeshStandardMaterial({ map: terraTileTex, roughness: 0.55 });
    const creamPanelMat = new THREE.MeshStandardMaterial({ color: 0xe5e0d8, roughness: 0.6 });
    localDisposables.push(terraCladMat, creamPanelMat);

    // Main terracotta building mass
    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), terraCladMat);
    mainBody.position.set(0, bh / 2 - 0.2, 0);
    mainBody.castShadow = true;
    mainBody.receiveShadow = true;
    chouseGroup.add(mainBody);

    // Upper floor cream center inset panel & twin dark windows
    const creamInset = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, 4.2, 0.12), creamPanelMat);
    creamInset.position.set(0, 10.6, bd / 2 + 0.02);
    creamInset.castShadow = false;
    creamInset.receiveShadow = true;
    chouseGroup.add(creamInset);

    [-2.0, 2.0].forEach((wx) => {
      const upperWin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.6, 0.16), darkGlassMat);
      upperWin.position.set(wx, 10.5, bd / 2 + 0.04);
      upperWin.receiveShadow = true;
      chouseGroup.add(upperWin);
    });

    // 1st Floor: LABELS CLOTHING CO black storefront & gold/white signage
    const labelsFasciaMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 160, bg: '#111827', fg: '#f8fafc', accent: '#e2e8f0', border: '#374151',
        kannada: 'ಲೇಬಲ್ಸ್', title: 'LABELS', sub: 'CLOTHING CO.'
      })
    });
    localDisposables.push(labelsFasciaMat);
    const labelsBoard = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.65, 2.3, 0.08), makeSignBoxMaterials(labelsFasciaMat));
    labelsBoard.position.set(0, 6.2, bd / 2 + 0.04);
    labelsBoard.castShadow = false;
    labelsBoard.receiveShadow = true;
    chouseGroup.add(labelsBoard);

    // Ground Floor: CORNER HOUSE purple signboard + white sub-sign + raised steps with white pillars
    const cornerHouseSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#4c1d95', fg: '#ffffff', accent: '#ede9fe', border: '#7c3aed',
        kannada: 'ಕಾರ್ನರ್ ಹೌಸ್', title: 'CORNER HOUSE', sub: 'ICE CREAMS & DESSERTS'
      })
    });
    const cornerSubSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 384, h: 96, bg: '#f8fafc', fg: '#1e1b4b', accent: '#4c1d95', border: '#cbd5e1',
        title: 'ಕಾರ್ನರ್ ಹೌಸ್ ಐಸ್ ಕ್ರೀಮ್ಸ್', sub: 'CORNER HOUSE ICE CREAMS'
      })
    });
    localDisposables.push(cornerHouseSignMat, cornerSubSignMat);

    const chMainSign = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.05, 0.08), makeSignBoxMaterials(cornerHouseSignMat));
    chMainSign.position.set(-0.4, 3.85, bd / 2 + 0.04);
    chMainSign.castShadow = false;
    chMainSign.receiveShadow = true;
    chouseGroup.add(chMainSign);

    const chSubSign = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.62, 0.06), makeSignBoxMaterials(cornerSubSignMat));
    chSubSign.position.set(-0.4, 2.85, bd / 2 + 0.03);
    chSubSign.castShadow = false;
    chSubSign.receiveShadow = true;
    chouseGroup.add(chSubSign);

    // Warm lit Corner House parlor interior & entrance steps with white gate pillars
    const chInterior = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, 2.4, 0.10), warmLitInteriorMat);
    chInterior.position.set(0, 1.4, bd / 2 + 0.02);
    chInterior.receiveShadow = true;
    chouseGroup.add(chInterior);

    addFrontSteps(chouseGroup, { x: -0.8, z: bd / 2 + 0.55, w: 3.2, h: 0.9, d: 1.2, steps: 5 });

    [-2.5, 0.9].forEach((px) => {
      const wPillar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.35, 0.36), whiteAcpMat);
      wPillar.position.set(px, 0.45, bd / 2 + 1.1);
      wPillar.castShadow = false;
      wPillar.receiveShadow = true;
      chouseGroup.add(wPillar);
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), warmLitInteriorMat);
      globe.position.set(px, 1.22, bd / 2 + 1.1);
      globe.castShadow = false;
      chouseGroup.add(globe);
    });

    cityGroup.add(chouseGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ----------------------------------------------------------------------------
  // 6. CLOSED 1-STOREY TERRACOTTA & DARK FAST-FOOD STALLS (Image 1 & 4)
  // ----------------------------------------------------------------------------
  {
    const stallsGroup = new THREE.Group();
    const bx = 9.8, bz = -1.95;
    stallsGroup.position.set(bx, 0, bz);

    const terraWallMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.82 });
    const darkFriezeMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.65 });
    localDisposables.push(terraWallMat, darkFriezeMat);

    // Section A (Closer to Cafe, local x = -2.8): Terracotta wall with 2 grey closed metal shutters
    const terraBlock = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.9, 4.2), terraWallMat);
    terraBlock.position.set(-2.8, 1.25, 0);
    terraBlock.castShadow = true;
    terraBlock.receiveShadow = true;
    stallsGroup.add(terraBlock);

    [-4.0, -1.4].forEach((sx) => {
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.15, 0.12), shutterGreyMat);
      shutter.position.set(sx, 0.95, 2.12);
      shutter.receiveShadow = true;
      stallsGroup.add(shutter);
    });

    const tinRoof = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.08, 4.6), greyConcreteMat);
    tinRoof.position.set(-2.8, 2.74, 0.15);
    tinRoof.rotation.x = 0.05;
    tinRoof.castShadow = true;
    tinRoof.receiveShadow = true;
    stallsGroup.add(tinRoof);

    // Blue Two-Wheeler Parking 'P' Sign Post placed near the footpath edge (curbside at X = 5.2, Z = 4.15)
    // Post stands behind the sign plate (Z = 4.11) so it never intersects or obstructs the front logo
    const pPost = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 2.25, 12), darkFrameMat);
    pPost.position.set(5.2, -0.19 + 2.25 / 2, 4.11);
    pPost.castShadow = false;
    cityGroup.add(pPost);

    // Mounting clamp bracket connecting post to back of sign plate
    const pBracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.05), darkFrameMat);
    pBracket.position.set(5.2, 2.02, 4.14);
    pBracket.castShadow = false;
    cityGroup.add(pBracket);

    const pBoardMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 128, h: 160, bg: '#1d4ed8', fg: '#ffffff', accent: '#f8fafc', border: '#ffffff',
        title: 'P', sub: '2-WHEELER'
      })
    });
    localDisposables.push(pBoardMat);
    const pBoard = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.58, 0.04), makeSignBoxMaterials(pBoardMat));
    pBoard.position.set(5.2, 2.15, 4.17);
    pBoard.castShadow = false;
    cityGroup.add(pBoard);
    ctx.addCircleCollider?.(5.2, 4.12, 0.15);

    // Section B (Closer to S.V. Complex, local x = +2.8): Dark grey fast-food stall with 6 top frieze menu boxes
    const darkStall = new THREE.Mesh(new THREE.BoxGeometry(6.0, 3.2, 4.4), darkFrameMat);
    darkStall.position.set(2.8, 1.4, 0);
    darkStall.castShadow = true;
    darkStall.receiveShadow = true;
    stallsGroup.add(darkStall);

    const topFrieze = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.72, 0.25), darkFriezeMat);
    topFrieze.position.set(2.8, 2.65, 2.22);
    topFrieze.castShadow = false;
    topFrieze.receiveShadow = true;
    stallsGroup.add(topFrieze);

    const menuItems = ['BURGERS', 'SANDWICH', 'BBQ CHICKEN', 'THICK SHAKES', 'HOT DOGS', 'FRENCH FRIES'];
    menuItems.forEach((item, idx) => {
      const itemSignMat = new THREE.MeshBasicMaterial({
        map: makeRichSignTex({
          w: 160, h: 96, bg: '#111827', fg: '#f8fafc', accent: '#facc15', border: '#475569',
          title: item
        })
      });
      localDisposables.push(itemSignMat);
      const itemBox = new THREE.Mesh(new THREE.BoxGeometry(0.80, 0.42, 0.04), makeSignBoxMaterials(itemSignMat));
      itemBox.position.set(0.3 + idx * 0.98, 2.65, 2.36);
      itemBox.castShadow = false;
      itemBox.receiveShadow = true;
      stallsGroup.add(itemBox);
    });

    // Closed dark roller shutters under menu frieze
    [1.4, 4.2].forEach((sx) => {
      const dShutter = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.1, 0.12), shutterDarkMat);
      dShutter.position.set(sx, 0.95, 2.22);
      dShutter.receiveShadow = true;
      stallsGroup.add(dShutter);
    });

    cityGroup.add(stallsGroup);
    ctx.addBoxCollider?.({ minX: bx - 5.4, maxX: bx + 5.8, minZ: bz - 2.2, maxZ: bz + 2.2 });
  }

  // ----------------------------------------------------------------------------
  // 7. S.V. COMPLEX — JOCKEY / BODYCRAFT / APOLLO DENTAL (Image 4 & 5)
  // ----------------------------------------------------------------------------
  {
    const svGroup = new THREE.Group();
    const bx = 20.8, bz = -3.05, bw = 9.6, bh = 15.8, bd = 6.6;
    svGroup.position.set(bx, 0, bz);

    const redAccentMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
    localDisposables.push(redAccentMat);

    // Main white ACP clad 4-storey commercial tower
    const svTower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), whiteAcpMat);
    svTower.position.set(0, bh / 2 - 0.2, 0);
    svTower.castShadow = true;
    svTower.receiveShadow = true;
    svTower.userData.excludeFromMerge = true;
    svGroup.add(svTower);

    // Red vertical accent fin on left side edge (-X corner facing closed stalls, seen in Image 4)
    const redFin = new THREE.Mesh(new THREE.BoxGeometry(0.45, bh * 0.72, 1.2), redAccentMat);
    redFin.position.set(-bw / 2 + 0.15, bh * 0.52, bd / 2 - 0.35);
    redFin.castShadow = false;
    redFin.receiveShadow = true;
    svGroup.add(redFin);

    // Upper 2nd & 3rd floor dark grey structural portal frame
    const upperFrame = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.68, 6.2, 0.24), darkFrameMat);
    upperFrame.position.set(0, 11.8, bd / 2 + 0.06);
    upperFrame.castShadow = false;
    upperFrame.receiveShadow = true;
    svGroup.add(upperFrame);

    // Upper glass windows inside frame
    const apolloGlass2F = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.56, 2.4, 0.28), aquaHotelGlassMat);
    apolloGlass2F.position.set(0, 10.1, bd / 2 + 0.08);
    apolloGlass2F.receiveShadow = true;
    svGroup.add(apolloGlass2F);

    const apolloGlass3F = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.56, 2.1, 0.28), warmLitInteriorMat);
    apolloGlass3F.position.set(0, 13.5, bd / 2 + 0.08);
    apolloGlass3F.receiveShadow = true;
    svGroup.add(apolloGlass3F);

    // 3rd Floor Teal-Blue Signboard: APOLLO DENTAL
    const apolloSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#0284c7', fg: '#ffffff', accent: '#e0f2fe', border: '#38bdf8',
        kannada: 'ಅಪೋಲೋ ಡೆಂಟಲ್', title: 'APOLLO DENTAL'
      })
    });
    localDisposables.push(apolloSignMat);
    const apolloSign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.80, 0.92, 0.08), makeSignBoxMaterials(apolloSignMat));
    apolloSign.position.set(0, 11.85, bd / 2 + 0.22);
    apolloSign.castShadow = false;
    apolloSign.receiveShadow = true;
    svGroup.add(apolloSign);

    // White horizontal band with gold S.V. COMPLEX text
    const svBandMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 96, bg: '#f1f5f9', fg: '#ca8a04', accent: '#854d0e', border: '#cbd5e1',
        kannada: 'ಎಸ್. ವಿ. ಕಾಂಪ್ಲೆಕ್ಸ್', title: 'S.V. COMPLEX'
      })
    });
    localDisposables.push(svBandMat);
    const svBand = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.82, 0.78, 0.06), makeSignBoxMaterials(svBandMat));
    svBand.position.set(0, 8.25, bd / 2 + 0.03);
    svBand.castShadow = false;
    svBand.receiveShadow = true;
    svGroup.add(svBand);

    // 1st Floor Illuminated Fascia: ಬಾಡಿಕ್ರಾಫ್ಟ್ | bodycraft CLINIC (SKIN • HAIR • AESTHETICS)
    const bodycraftSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 160, bg: '#e2e8f0', fg: '#334155', accent: '#ea580c', border: '#94a3b8',
        kannada: 'ಬಾಡಿಕ್ರಾಫ್ಟ್ ಕ್ಲಿನಿಕ್', title: 'bodycraft CLINIC', sub: 'SKIN • HAIR • AESTHETICS'
      })
    });
    localDisposables.push(bodycraftSignMat);
    const bodycraftSign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.80, 2.25, 0.08), makeSignBoxMaterials(bodycraftSignMat));
    bodycraftSign.position.set(0, 6.45, bd / 2 + 0.04);
    bodycraftSign.castShadow = false;
    bodycraftSign.receiveShadow = true;
    svGroup.add(bodycraftSign);

    // Ground Floor Signboard: ಜಾಕಿ | JOCKEY PREFERRED STORE
    const jockeySignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#18181b', fg: '#ffffff', accent: '#f8fafc', border: '#e2e8f0',
        kannada: 'ಜಾಕಿ', title: 'JOCKEY', sub: 'PREFERRED STORE'
      })
    });
    localDisposables.push(jockeySignMat);
    const jockeySign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.80, 1.05, 0.08), makeSignBoxMaterials(jockeySignMat));
    jockeySign.position.set(0, 4.45, bd / 2 + 0.04);
    jockeySign.castShadow = false;
    jockeySign.receiveShadow = true;
    svGroup.add(jockeySign);

    // Ground Floor Jockey Glass Showroom + Raised Steps + Roadside Totem Sign
    const jockeyShowroom = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.76, 2.8, 0.12), warmLitInteriorMat);
    jockeyShowroom.position.set(0, 2.1, bd / 2 + 0.02);
    jockeyShowroom.receiveShadow = true;
    svGroup.add(jockeyShowroom);

    addFrontSteps(svGroup, { x: 0, z: bd / 2 + 0.55, w: bw * 0.82, h: 0.95, d: 1.25, steps: 5 });

    // Roadside vertical Jockey totem at -X corner of steps (grounded on sidewalk plinth base)
    const totemBase = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.59, 0.30), darkFrameMat);
    totemBase.position.set(-bw / 2 + 0.5, -0.19 + 0.59 / 2, bd / 2 + 1.15);
    totemBase.castShadow = false;
    totemBase.receiveShadow = true;
    svGroup.add(totemBase);

    const jockeyTotemTex = makeJockeyTotemSignTex();
    const jockeyTotemMat = new THREE.MeshBasicMaterial({ map: jockeyTotemTex });
    localDisposables.push(jockeyTotemMat);

    const jockeyTotem = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.65, 0.10), makeSignBoxMaterials(jockeyTotemMat));
    jockeyTotem.position.set(-bw / 2 + 0.5, 0.40 + 1.65 / 2, bd / 2 + 1.15);
    jockeyTotem.castShadow = false;
    jockeyTotem.receiveShadow = true;
    svGroup.add(jockeyTotem);

    const totemCap = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.06, 0.26), darkFrameMat);
    totemCap.position.set(-bw / 2 + 0.5, 2.05 + 0.03, bd / 2 + 1.15);
    totemCap.castShadow = false;
    totemCap.receiveShadow = true;
    svGroup.add(totemCap);

    ctx.addBoxCollider?.({
      minX: bx - bw / 2 + 0.5 - 0.55,
      maxX: bx - bw / 2 + 0.5 + 0.55,
      minZ: bz + bd / 2 + 1.15 - 0.18,
      maxZ: bz + bd / 2 + 1.15 + 0.18
    });

    cityGroup.add(svGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ----------------------------------------------------------------------------
  // 8. HEALTH & GLOW BUILDING (Image 5 Right Side)
  // ----------------------------------------------------------------------------
  {
    const hgGroup = new THREE.Group();
    const bx = 30.8, bz = -3.05, bw = 9.4, bh = 15.2, bd = 6.6;
    hgGroup.position.set(bx, 0, bz);

    const blueTopMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.45 });
    const orangeBrandMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.35 });
    localDisposables.push(blueTopMat, orangeBrandMat);

    const crownH = 3.2;
    const bodyH = bh - crownH; // 12.0m

    // Concrete/grey lower body (stops at Y = 11.8, zero overlap with blue crown or roof)
    const hgBody = new THREE.Mesh(new THREE.BoxGeometry(bw, bodyH, bd), greyConcreteMat);
    hgBody.position.set(0, bodyH / 2 - 0.2, 0);
    hgBody.castShadow = true;
    hgBody.receiveShadow = true;
    hgBody.userData.excludeFromMerge = true;
    hgGroup.add(hgBody);

    // Blue top floor fascia / crown (sits on top from Y = 11.8 to 15.0, single non-overlapping roof surface)
    const blueCrown = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.08, crownH, bd + 0.08), blueTopMat);
    blueCrown.position.set(0, bodyH - 0.2 + crownH / 2, 0);
    blueCrown.castShadow = false;
    blueCrown.receiveShadow = true;
    hgGroup.add(blueCrown);

    // Ground Floor Bright Orange Storefront: ಹೆಲ್ತ್ & ಗ್ಲೋ | health & glow
    const hgSignMat = new THREE.MeshBasicMaterial({
      map: makeRichSignTex({
        w: 512, h: 128, bg: '#ea580c', fg: '#ffffff', accent: '#fef08a', border: '#fb923c',
        kannada: 'ಹೆಲ್ತ್ & ಗ್ಲೋ', title: 'health & glow', sub: 'BEAUTY & COSMETICS'
      })
    });
    localDisposables.push(hgSignMat);
    const hgSign = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.80, 1.15, 0.08), makeSignBoxMaterials(hgSignMat));
    hgSign.position.set(0, 3.75, bd / 2 + 0.04);
    hgSign.castShadow = false;
    hgSign.receiveShadow = true;
    hgGroup.add(hgSign);

    const hgInterior = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.82, 2.6, 0.10), warmLitInteriorMat);
    hgInterior.position.set(0, 1.6, bd / 2 + 0.02);
    hgInterior.receiveShadow = true;
    hgGroup.add(hgInterior);

    [-bw * 0.42, 0, bw * 0.42].forEach((px) => {
      const oPillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.2, 0.28), orangeBrandMat);
      oPillar.position.set(px, 1.5, bd / 2 + 0.08);
      oPillar.castShadow = false;
      oPillar.receiveShadow = true;
      hgGroup.add(oPillar);
    });

    cityGroup.add(hgGroup);
    ctx.addBoxCollider?.({ minX: bx - bw / 2, maxX: bx + bw / 2, minZ: bz - bd / 2, maxZ: bz + bd / 2 });
  }

  // ============================================================================
  // FAR SIDE OF ROAD (Z = 33.5, FACING -Z — Mathikere / 80ft Road Storefronts)
  // ============================================================================
  const farPilasterCreamMat = new THREE.MeshStandardMaterial({ color: 0xd6d1c4, roughness: 0.82, metalness: 0.04 });
  const farPilasterDarkMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.12 });
  const farChajjaMat = new THREE.MeshStandardMaterial({ color: 0x949ba6, roughness: 0.88, metalness: 0.04 });
  const farParapetMat = new THREE.MeshStandardMaterial({ color: 0x647080, roughness: 0.86, metalness: 0.05 });
  const farIronMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.68 });
  const farAcBodyMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.48, metalness: 0.2 });
  const sintexBlackMat = new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.48, metalness: 0.08 });
  const sintexBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d68b8, roughness: 0.44, metalness: 0.08 });
  const farAwningPbr = makeFabricWeaveMaps({ size: 256, repeat: [6, 2], strength: 1.5 });
  const farTankBodyGeo = new THREE.CylinderGeometry(0.56, 0.56, 1.24, 14);
  const farTankLidGeo = new THREE.CylinderGeometry(0.26, 0.30, 0.14, 12);
  localDisposables.push(
    farPilasterCreamMat,
    farPilasterDarkMat,
    farChajjaMat,
    farParapetMat,
    farIronMat,
    farAcBodyMat,
    sintexBlackMat,
    sintexBlueMat,
    farTankBodyGeo,
    farTankLidGeo
  );

  function addFarPart(group, geo, mat, x, y, z, rx = 0) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rx) mesh.rotation.x = rx;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function addFarBalcony(group, { x = 0, y, zFront, w, d = 0.72 }) {
    // Concrete balcony slab
    addFarPart(group, new THREE.BoxGeometry(w, 0.14, d), farChajjaMat, x, y, zFront + d / 2);
    // Dark iron railing frame + balusters
    const railH = 0.86;
    const railZ = zFront + d - 0.05;
    addFarPart(group, new THREE.BoxGeometry(w, 0.05, 0.05), farIronMat, x, y + railH, railZ);
    addFarPart(group, new THREE.BoxGeometry(w, 0.04, 0.04), farIronMat, x, y + 0.14, railZ);
    addFarPart(group, new THREE.BoxGeometry(0.05, 0.05, d - 0.04), farIronMat, x - w / 2 + 0.03, y + railH, zFront + d / 2);
    addFarPart(group, new THREE.BoxGeometry(0.05, 0.05, d - 0.04), farIronMat, x + w / 2 - 0.03, y + railH, zFront + d / 2);
    const balusterCount = Math.max(4, Math.floor(w / 0.85));
    for (let i = 0; i <= balusterCount; i++) {
      const bx = x - w / 2 + 0.04 + ((w - 0.08) * i) / balusterCount;
      addFarPart(group, new THREE.BoxGeometry(0.04, railH - 0.07, 0.04), farIronMat, bx, y + 0.07 + (railH - 0.07) / 2, railZ);
    }
  }

  function addFarAcUnit(group, { x, y, zFront }) {
    addFarPart(group, new THREE.BoxGeometry(0.72, 0.48, 0.28), farAcBodyMat, x, y, zFront + 0.14);
    addFarPart(group, new THREE.BoxGeometry(0.36, 0.36, 0.03), farIronMat, x - 0.12, y, zFront + 0.285);
  }

  function addFarWaterTank(group, { x, roofY, z, color = 'black' }) {
    const tankMat = color === 'blue' ? sintexBlueMat : sintexBlackMat;
    addFarPart(group, new THREE.BoxGeometry(1.16, 0.20, 1.16), farChajjaMat, x, roofY + 0.10, z);
    addFarPart(group, farTankBodyGeo, tankMat, x, roofY + 0.20 + 0.62, z);
    addFarPart(group, farTankLidGeo, tankMat, x, roofY + 0.20 + 1.24 + 0.07, z);
  }

  function createNeighborShop({
    x, z, w, h, d, bodyColor,
    kannada = '', signTitle, signSub, signBg, signFg = '#ffffff', signAccent, signBorder,
    awningColors = ['#1e293b', '#f1f5f9'], awningSpan = 0.88, awningOffsetX = 0,
    pilasterStyle = 'cream', bayLayout = 'split-shutter-right',
    balconies = [], acUnits = [], waterTanks = [],
    rotY = 0
  }) {
    const bGroup = new THREE.Group();
    bGroup.position.set(x, 0, z);
    bGroup.rotation.y = rotY;

    const zFront = d / 2;
    const roofY = h - 0.2;
    const pilasterMat = pilasterStyle === 'dark' ? farPilasterDarkMat : farPilasterCreamMat;

    // 1. Main multi-storey shell (scaled UVs ~1.75m bay x ~3.0m floor height)
    const buildingGeo = createBuildingBoxGeometry(w, h, d, 14, 24);
    const buildingMat = new THREE.MeshStandardMaterial({
      map: makeBuildingWindowTexture(bodyColor),
      roughness: 0.78
    });
    localDisposables.push(buildingGeo, buildingMat);
    const building = new THREE.Mesh(buildingGeo, buildingMat);
    building.position.y = h / 2 - 0.2;
    building.castShadow = true;
    building.receiveShadow = true;
    bGroup.add(building);

    // 2. Ground-floor plinth & compact threshold step (stays tight along z = 30.5)
    addFarPart(bGroup, new THREE.BoxGeometry(w, 0.26, 0.16), stairStoneMat, 0, -0.07, zFront + 0.08);
    const stepW = Math.min(w * 0.44, 3.6);
    const stepOffsetX = bayLayout === 'split-shutter-left' ? w * 0.14 : bayLayout === 'split-shutter-right' ? -w * 0.14 : 0;
    addFarPart(bGroup, new THREE.BoxGeometry(stepW, 0.13, 0.24), stairStoneMat, stepOffsetX, -0.135, zFront + 0.12);

    // 3. Dark storefront recess backing
    const openingW = w * 0.88;
    addFarPart(bGroup, new THREE.BoxGeometry(openingW, 2.48, 0.06), darkFrameMat, 0, 1.30, zFront + 0.03);

    // 4. Ground-floor bay glazing & rolling shutters (varied per shop)
    const addGlassBay = (bx, bw, mat = warmLitInteriorMat, mullions = 1) => {
      addFarPart(bGroup, new THREE.BoxGeometry(bw, 2.34, 0.04), mat, bx, 1.24, zFront + 0.08);
      // Horizontal transom bar
      addFarPart(bGroup, new THREE.BoxGeometry(bw, 0.06, 0.05), darkFrameMat, bx, 1.98, zFront + 0.115);
      for (let i = 1; i <= mullions; i++) {
        const mx = bx - bw / 2 + (bw * i) / (mullions + 1);
        addFarPart(bGroup, new THREE.BoxGeometry(0.06, 2.36, 0.05), darkFrameMat, mx, 1.24, zFront + 0.115);
      }
    };
    const addShutterBay = (bx, bw, mat = shutterGreyMat) => {
      addFarPart(bGroup, new THREE.BoxGeometry(bw, 2.34, 0.04), mat, bx, 1.24, zFront + 0.085);
      // Compact shutter box hood
      addFarPart(bGroup, new THREE.BoxGeometry(bw + 0.06, 0.18, 0.12), darkFrameMat, bx, 2.38, zFront + 0.11);
    };

    if (bayLayout === 'split-shutter-right') {
      const glassW = openingW * 0.64;
      const shutW = openingW * 0.30;
      addGlassBay(-openingW / 2 + glassW / 2 + 0.04, glassW, warmLitInteriorMat, 2);
      addShutterBay(openingW / 2 - shutW / 2 - 0.04, shutW, shutterGreyMat);
      addFarPart(bGroup, new THREE.BoxGeometry(0.28, 2.52, 0.14), pilasterMat, openingW / 2 - shutW - 0.22, 1.32, zFront + 0.07);
    } else if (bayLayout === 'split-shutter-left') {
      const shutW = openingW * 0.30;
      const glassW = openingW * 0.64;
      addShutterBay(-openingW / 2 + shutW / 2 + 0.04, shutW, shutterDarkMat);
      addGlassBay(openingW / 2 - glassW / 2 - 0.04, glassW, warmLitInteriorMat, 2);
      addFarPart(bGroup, new THREE.BoxGeometry(0.28, 2.52, 0.14), pilasterMat, -openingW / 2 + shutW + 0.22, 1.32, zFront + 0.07);
    } else if (bayLayout === 'twin-glass') {
      const bayW = (openingW - 0.44) / 2;
      addGlassBay(-bayW / 2 - 0.18, bayW, warmLitInteriorMat, 1);
      addGlassBay(bayW / 2 + 0.18, bayW, warmLitInteriorMat, 1);
      addFarPart(bGroup, new THREE.BoxGeometry(0.32, 2.52, 0.16), pilasterMat, 0, 1.32, zFront + 0.08);
    } else if (bayLayout === 'triple-glass') {
      const bayW = (openingW - 0.36) / 3;
      addGlassBay(-bayW - 0.14, bayW, warmLitInteriorMat, 1);
      addGlassBay(0, bayW, darkGlassMat, 1);
      addGlassBay(bayW + 0.14, bayW, warmLitInteriorMat, 1);
    } else if (bayLayout === 'bank-atm') {
      const atmW = openingW * 0.32;
      const bankW = openingW * 0.62;
      addGlassBay(-openingW / 2 + atmW / 2 + 0.04, atmW, warmLitInteriorMat, 1);
      addGlassBay(openingW / 2 - bankW / 2 - 0.04, bankW, darkGlassMat, 2);
      addFarPart(bGroup, new THREE.BoxGeometry(0.32, 2.52, 0.16), pilasterMat, -openingW / 2 + atmW + 0.22, 1.32, zFront + 0.08);
    } else {
      // open-counter (Juice & Chats)
      addGlassBay(0, openingW - 0.08, warmLitInteriorMat, 2);
      addFarPart(bGroup, new THREE.BoxGeometry(openingW - 0.08, 0.88, 0.14), darkFrameMat, 0, 0.48, zFront + 0.11);
    }

    // 5. Outer side pilasters framing the ground-floor opening
    const pilW = Math.max(0.38, (w - openingW) / 2);
    addFarPart(bGroup, new THREE.BoxGeometry(pilW, 3.74, 0.16), pilasterMat, -w / 2 + pilW / 2, 1.67, zFront + 0.08);
    addFarPart(bGroup, new THREE.BoxGeometry(pilW, 3.74, 0.16), pilasterMat, w / 2 - pilW / 2, 1.67, zFront + 0.08);

    // 6. Sloped striped fabric awning
    const awningTex = makeAwningStripesTex(awningColors[0], awningColors[1]);
    const awningMat = new THREE.MeshStandardMaterial({
      map: awningTex,
      normalMap: farAwningPbr.normalMap || null,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: farAwningPbr.roughnessMap || null,
      roughness: 0.92,
      metalness: 0.02
    });
    localDisposables.push(awningMat);
    const awningW = w * awningSpan;
    const awningMesh = new THREE.Mesh(new THREE.BoxGeometry(awningW, 0.07, 0.84), awningMat);
    awningMesh.position.set(awningOffsetX, 2.48, zFront + 0.40);
    awningMesh.rotation.x = 0.28;
    awningMesh.castShadow = true;
    awningMesh.receiveShadow = true;
    bGroup.add(awningMesh);
    // Front valance bar along lower awning lip
    addFarPart(bGroup, new THREE.BoxGeometry(awningW, 0.04, 0.04), farIronMat, awningOffsetX, 2.34, zFront + 0.81);

    // 7. Rich 1024px supersampled bilingual backlit signage in metallic casing
    const signTex = makeRichSignTex({
      w: 512,
      h: 128,
      bg: signBg,
      fg: signFg,
      accent: signAccent || signFg,
      border: signBorder || null,
      kannada,
      title: signTitle,
      sub: signSub
    });
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.05
    });
    ctx.emissiveMaterials?.push({ material: signMat, baseIntensity: 0.42 });
    localDisposables.push(signMat);
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.84, 0.94, 0.10),
      makeSignBoxMaterials(signMat)
    );
    sign.position.set(0, 3.12, zFront + 0.08);
    sign.castShadow = false;
    sign.receiveShadow = true;
    bGroup.add(sign);

    // 8. Ground-floor cornice band & upper-floor concrete chajjas
    addFarPart(bGroup, new THREE.BoxGeometry(w, 0.16, 0.34), farChajjaMat, 0, 3.68, zFront + 0.17);
    for (let fy = 6.72; fy < roofY - 1.3; fy += 3.05) {
      addFarPart(bGroup, new THREE.BoxGeometry(w * 0.92, 0.12, 0.46), farChajjaMat, 0, fy, zFront + 0.23);
    }

    // 9. Select balconies with dark iron railings
    balconies.forEach((b) => {
      addFarBalcony(bGroup, { x: b.x ?? 0, y: b.y, zFront, w: b.w ?? w * 0.56, d: b.d ?? 0.70 });
    });

    // 10. Select wall-mounted AC outdoor units
    acUnits.forEach((ac) => {
      addFarAcUnit(bGroup, { x: ac.x, y: ac.y, zFront });
    });

    // 11. Roof parapet coping (flush inside footprint to prevent clipping neighbors)
    const pH = 0.62;
    const pT = 0.22;
    addFarPart(bGroup, new THREE.BoxGeometry(w, pH, pT), farParapetMat, 0, roofY + pH / 2, zFront - pT / 2);
    addFarPart(bGroup, new THREE.BoxGeometry(w, pH, pT), farParapetMat, 0, roofY + pH / 2, -zFront + pT / 2);
    addFarPart(bGroup, new THREE.BoxGeometry(pT, pH, d - pT * 2), farParapetMat, -w / 2 + pT / 2, roofY + pH / 2, 0);
    addFarPart(bGroup, new THREE.BoxGeometry(pT, pH, d - pT * 2), farParapetMat, w / 2 - pT / 2, roofY + pH / 2, 0);
    // Subtle front coping cap lip
    addFarPart(bGroup, new THREE.BoxGeometry(w + 0.06, 0.10, 0.30), farChajjaMat, 0, roofY + pH + 0.05, zFront - 0.10);

    // 12. Rooftop Sintex-style overhead water tanks
    waterTanks.forEach((tk) => {
      addFarWaterTank(bGroup, { x: tk.x, roofY, z: tk.z, color: tk.color });
    });

    cityGroup.add(bGroup);
    ctx.addBoxCollider?.({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  createNeighborShop({
    x: -10.5,
    z: 33.5,
    w: 8.5,
    h: 12.5,
    d: 6.0,
    bodyColor: '#2d2338',
    kannada: 'ಬೆಂಗಳೂರು ಬುಕ್ಸ್',
    signTitle: 'BENGALURU BOOKS',
    signSub: 'STATIONERY & XEROX',
    signBg: '#1e3a8a',
    signFg: '#ffffff',
    signAccent: '#bae6fd',
    signBorder: '#60a5fa',
    awningColors: ['#1d4ed8', '#f1f5f9'],
    pilasterStyle: 'cream',
    bayLayout: 'split-shutter-right',
    balconies: [{ x: -0.4, y: 6.72, w: 4.8 }],
    acUnits: [{ x: 2.6, y: 4.55 }, { x: -2.9, y: 7.65 }],
    waterTanks: [{ x: -1.6, z: 0.9, color: 'black' }, { x: 1.4, z: -0.8, color: 'blue' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: 0.2,
    z: 33.6,
    w: 9.2,
    h: 14.5,
    d: 6.2,
    bodyColor: '#362436',
    kannada: 'ರಾಮಯ್ಯ ಆರ್ಕೇಡ್',
    signTitle: 'RAMAIAH ARCADE',
    signSub: 'TECH PARK & CO-WORKING',
    signBg: '#31102f',
    signFg: '#fef3c7',
    signAccent: '#fdba74',
    signBorder: '#a855f7',
    awningColors: ['#4a1d4f', '#f59e0b'],
    pilasterStyle: 'dark',
    bayLayout: 'triple-glass',
    balconies: [{ x: 0, y: 6.72, w: 5.8 }, { x: 0, y: 9.77, w: 4.6 }],
    acUnits: [{ x: -3.4, y: 4.55 }, { x: 3.4, y: 7.65 }, { x: -3.1, y: 10.7 }],
    waterTanks: [{ x: -2.1, z: 1.0, color: 'blue' }, { x: -0.4, z: 1.0, color: 'blue' }, { x: 2.0, z: -0.7, color: 'black' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: 9.5,
    z: 33.5,
    w: 7.2,
    h: 11.2,
    d: 6.0,
    bodyColor: '#282c3e',
    kannada: 'ಕಾರ್ನರ್ ಜ್ಯೂಸ್ & ಚಾಟ್ಸ್',
    signTitle: 'CORNER JUICE & CHATS',
    signSub: 'FRESH FRUIT BOWLS & ROLLS',
    signBg: '#c2410c',
    signFg: '#ffffff',
    signAccent: '#fef08a',
    signBorder: '#fb923c',
    awningColors: ['#ea580c', '#fef3c7'],
    pilasterStyle: 'cream',
    bayLayout: 'open-counter',
    balconies: [{ x: 0.4, y: 3.68, w: 4.2 }],
    acUnits: [{ x: -2.4, y: 7.65 }],
    waterTanks: [{ x: 1.3, z: 0.8, color: 'black' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: -19.5,
    z: 33.5,
    w: 7.5,
    h: 10.5,
    d: 6.0,
    bodyColor: '#1e3a8a',
    kannada: 'ನಂದಿನಿ ಹಾಲಿನ ಕೇಂದ್ರ',
    signTitle: 'NANDINI MILK PARLOUR',
    signSub: 'KMF DAIRY • MILK & PEDA',
    signBg: '#1d4ed8',
    signFg: '#ffffff',
    signAccent: '#bfdbfe',
    signBorder: '#f8fafc',
    awningColors: ['#0284c7', '#f8fafc'],
    pilasterStyle: 'cream',
    bayLayout: 'split-shutter-left',
    balconies: [],
    acUnits: [{ x: 2.3, y: 4.55 }],
    waterTanks: [{ x: -1.4, z: 0.7, color: 'blue' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: -27.5,
    z: 33.5,
    w: 8.0,
    h: 11.5,
    d: 6.0,
    bodyColor: '#451a03',
    kannada: 'ಶ್ರೀ ಕೃಷ್ಣ ಸ್ವೀಟ್ಸ್',
    signTitle: 'SRI KRISHNA SWEETS',
    signSub: 'PURE GHEE MYSURPA & SAVOURIES',
    signBg: '#991b1b',
    signFg: '#ffffff',
    signAccent: '#fef08a',
    signBorder: '#facc15',
    awningColors: ['#7f1d1d', '#facc15'],
    pilasterStyle: 'cream',
    bayLayout: 'twin-glass',
    balconies: [{ x: 0, y: 6.72, w: 4.8 }],
    acUnits: [{ x: -2.6, y: 4.55 }, { x: 2.6, y: 4.55 }],
    waterTanks: [{ x: -1.5, z: 0.8, color: 'black' }, { x: 1.5, z: -0.6, color: 'blue' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: -35.5,
    z: 33.5,
    w: 7.5,
    h: 10.0,
    d: 6.0,
    bodyColor: '#172554',
    kannada: 'ಕೆನರಾ ಬ್ಯಾಂಕ್ & ಎಟಿಎಂ',
    signTitle: 'CANARA BANK & ATM',
    signSub: '24 HR BANKING & FOREX',
    signBg: '#0284c7',
    signFg: '#ffffff',
    signAccent: '#fde047',
    signBorder: '#facc15',
    awningColors: ['#0369a1', '#facc15'],
    awningSpan: 0.56,
    awningOffsetX: 1.12,
    pilasterStyle: 'dark',
    bayLayout: 'bank-atm',
    balconies: [],
    acUnits: [{ x: -2.3, y: 4.55 }, { x: 2.3, y: 7.65 }],
    waterTanks: [{ x: 1.2, z: 0.9, color: 'blue' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: 46.5,
    z: 33.5,
    w: 8.0,
    h: 11.0,
    d: 6.0,
    bodyColor: '#3b0764',
    kannada: 'ಕೆಫೆ ಕಾಫಿ ಡೇ',
    signTitle: 'CAFE COFFEE DAY',
    signSub: 'A LOT CAN HAPPEN OVER COFFEE',
    signBg: '#7f1d1d',
    signFg: '#ffffff',
    signAccent: '#fecaca',
    signBorder: '#f87171',
    awningColors: ['#991b1b', '#18181b'],
    pilasterStyle: 'dark',
    bayLayout: 'triple-glass',
    balconies: [{ x: 0, y: 6.72, w: 4.6 }],
    acUnits: [{ x: -2.6, y: 4.55 }],
    waterTanks: [{ x: 1.4, z: 0.8, color: 'black' }],
    rotY: Math.PI
  });

  createNeighborShop({
    x: 54.5,
    z: 33.5,
    w: 7.5,
    h: 12.0,
    d: 6.0,
    bodyColor: '#134e4a',
    kannada: 'ಮಣಿಪಾಲ್ ಹೆಲ್ತ್ ಕ್ಲಿನಿಕ್',
    signTitle: 'MANIPAL HEALTH CLINIC',
    signSub: 'DIAGNOSTICS, PHARMACY & OPD',
    signBg: '#047857',
    signFg: '#ffffff',
    signAccent: '#a7f3d0',
    signBorder: '#6ee7b7',
    awningColors: ['#059669', '#f1f5f9'],
    pilasterStyle: 'dark',
    bayLayout: 'split-shutter-right',
    balconies: [{ x: 0, y: 6.72, w: 4.4 }],
    acUnits: [{ x: 2.3, y: 4.55 }, { x: -2.3, y: 7.65 }],
    waterTanks: [{ x: -1.4, z: 0.8, color: 'blue' }, { x: 1.4, z: -0.7, color: 'black' }],
    rotY: Math.PI
  });

  // ==========================================
  // BBMP COMMUNITY PARK & JOGGING TRACK (Modular setup via park.js)
  // ==========================================
  const parkGroup = setupPark(ctx, cityGroup);
  ctx.parkGroup = parkGroup;

  // ==========================================
  // 4. STREETLAMPS & ILLUMINATION
  // ==========================================
  const streetPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 });
  const streetArmMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });
  const streetLampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xffedd5,
    emissive: 0xffdfaa,
    emissiveIntensity: 0.85
  });
  ctx.streetLampHeadMat = streetLampHeadMat;
  ctx.emissiveMaterials?.push({ material: streetLampHeadMat, baseIntensity: 0.85 });

  const streetLampSpecs = [
    // Near sidewalk (z = 4.0, rotY: 0) - aligned with new building boundaries
    { x: -76.0, z: 4.0, rotY: 0 },
    { x: -60.0, z: 4.0, rotY: 0 },
    { x: -44.0, z: 4.0, rotY: 0 },
    { x: -25.8, z: 4.0, rotY: 0 },
    { x: -15.8, z: 4.0, rotY: 0 },
    { x: -4.2, z: 4.0, rotY: 0 },
    { x: 4.1, z: 4.0, rotY: 0 },
    { x: 11.8, z: 4.0, rotY: 0 },
    { x: 20.8, z: 4.0, rotY: 0 },
    { x: 30.2, z: 4.0, rotY: 0 },
    { x: 40.2, z: 4.0, rotY: 0 },
    { x: 64.0, z: 4.0, rotY: 0 },
    { x: 80.0, z: 4.0, rotY: 0 },

    // Far sidewalk (z = 27.8, rotY: Math.PI)
    { x: -79.0, z: 27.8, rotY: Math.PI },
    { x: -63.0, z: 27.8, rotY: Math.PI },
    { x: -47.0, z: 27.8, rotY: Math.PI },
    { x: -31.5, z: 27.8, rotY: Math.PI },
    { x: -23.4, z: 27.8, rotY: Math.PI },
    { x: -15.2, z: 27.8, rotY: Math.PI },
    { x: -5.3, z: 27.8, rotY: Math.PI },
    { x: 5.4, z: 27.8, rotY: Math.PI },
    { x: 17.5, z: 27.8, rotY: Math.PI },
    { x: 42.2, z: 27.8, rotY: Math.PI },
    { x: 50.6, z: 27.8, rotY: Math.PI },
    { x: 66.0, z: 27.8, rotY: Math.PI },
    { x: 82.0, z: 27.8, rotY: Math.PI }
  ];

  const lampPoleGeo = new THREE.CylinderGeometry(0.05, 0.07, 4.8, 10);
  lampPoleGeo.translate(0, 2.4, 0);

  const lampArmGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8);
  lampArmGeo.rotateX(Math.PI / 3);
  lampArmGeo.translate(0, 4.65, 0.38);

  const lampHeadGeo = new THREE.SphereGeometry(0.15, 10, 10);
  lampHeadGeo.translate(0, 4.8, 0.72);

  const lampPolesMesh = new THREE.InstancedMesh(lampPoleGeo, streetPoleMat, streetLampSpecs.length);
  const lampArmsMesh = new THREE.InstancedMesh(lampArmGeo, streetArmMat, streetLampSpecs.length);
  const lampHeadsMesh = new THREE.InstancedMesh(lampHeadGeo, streetLampHeadMat, streetLampSpecs.length);

  const lM = new THREE.Matrix4();
  const lQ = new THREE.Quaternion();
  const lP = new THREE.Vector3();
  const lS = new THREE.Vector3(1, 1, 1);
  const upVec = new THREE.Vector3(0, 1, 0);

  const lightPoolGeo = new THREE.PlaneGeometry(1, 1, 12, 12);
  lightPoolGeo.rotateX(-Math.PI / 2);
  const lightPoolMat = new THREE.MeshBasicMaterial({
    map: makeSoftLightPoolTexture(),
    color: 0xffe4c4,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: true,
    toneMapped: false
  });
  ctx.lightPoolMat = lightPoolMat;

  lightPoolMat.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      varying float vCamDist;
      ${shader.vertexShader}
    `.replace(
      '#include <project_vertex>',
      `vec4 worldPos = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        worldPos = batchingMatrix * worldPos;
      #endif
      #ifdef USE_INSTANCING
        worldPos = instanceMatrix * worldPos;
      #endif
      worldPos = modelMatrix * worldPos;

      float wz = worldPos.z;
      float surfY = -0.218;
      if (wz < 4.38) {
        surfY = -0.112;
      } else if (wz <= 4.56) {
        surfY = mix(-0.082, -0.218, smoothstep(4.40, 4.56, wz));
      } else if (wz >= 26.89 && wz <= 27.08) {
        surfY = mix(-0.218, -0.082, smoothstep(26.89, 27.05, wz));
      } else if (wz > 27.08) {
        surfY = -0.112;
      }
      worldPos.y = surfY;

      vec4 mvPosition = viewMatrix * worldPos;
      gl_Position = projectionMatrix * mvPosition;
      vCamDist = length(mvPosition.xyz);`
    );

    shader.fragmentShader = `
      varying float vCamDist;
      ${shader.fragmentShader}
    `.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
      float distFade = clamp((70.0 - vCamDist) / 45.0, 0.0, 1.0);
      gl_FragColor.a *= distFade;`
    );
  };

  const lightPoolsMesh = new THREE.InstancedMesh(lightPoolGeo, lightPoolMat, streetLampSpecs.length);
  lightPoolsMesh.renderOrder = 3;
  const poolM = new THREE.Matrix4();
  const poolP = new THREE.Vector3();
  const poolQ = new THREE.Quaternion();
  const poolS = new THREE.Vector3(5.0, 1.0, 5.0);

  const isLampsDebug = typeof window !== 'undefined' && window.location && window.location.search.includes('lamps');

  const streetLampGlowMat = new THREE.SpriteMaterial({
    map: makeGlowSpriteTexture(),
    blending: THREE.NormalBlending,
    transparent: true,
    opacity: 0.25,
    depthWrite: false
  });
  streetLampGlowMat.onBeforeCompile = (shader) => {
    shader.vertexShader = `
      varying float vCamDist;
      ${shader.vertexShader}
    `.replace(
      'gl_Position = projectionMatrix * mvPosition;',
      `gl_Position = projectionMatrix * mvPosition;
       vCamDist = length(mvPosition.xyz);`
    );
    shader.fragmentShader = `
      varying float vCamDist;
      ${shader.fragmentShader}
    `.replace(
      '#include <fog_fragment>',
      `float nearFade = smoothstep(0.8, 2.5, vCamDist);
       gl_FragColor.a *= nearFade;
       #include <fog_fragment>`
    );
  };
  ctx.addDisposer?.(() => streetLampGlowMat.dispose());

  streetLampSpecs.forEach((spec, i) => {
    lP.set(spec.x, -0.2, spec.z);
    lQ.setFromAxisAngle(upVec, spec.rotY);
    lM.compose(lP, lQ, lS);

    lampPolesMesh.setMatrixAt(i, lM);
    lampArmsMesh.setMatrixAt(i, lM);
    lampHeadsMesh.setMatrixAt(i, lM);
    ctx.addCircleCollider?.(spec.x, spec.z, 0.22);

    const headGround = new THREE.Vector3(0, 0, 0.72).applyMatrix4(lM);
    poolP.set(headGround.x, -0.15, headGround.z);
    poolQ.setFromAxisAngle(upVec, spec.rotY);
    poolM.compose(poolP, poolQ, poolS);
    lightPoolsMesh.setMatrixAt(i, poolM);

    if (isLampsDebug) {
      const dbgRingGeo = new THREE.RingGeometry(3.6, 3.75, 32);
      dbgRingGeo.rotateX(-Math.PI / 2);
      const dbgRingMat = new THREE.MeshBasicMaterial({ color: 0xff4400, wireframe: true });
      const dbgRing = new THREE.Mesh(dbgRingGeo, dbgRingMat);
      dbgRing.position.copy(poolP);
      cityGroup.add(dbgRing);
      ctx.addDisposer?.(() => {
        dbgRingGeo.dispose();
        dbgRingMat.dispose();
      });
    }

    const glowPos = new THREE.Vector3(0, 4.8, 0.72).applyMatrix4(lM);
    const lampGlow = new THREE.Sprite(streetLampGlowMat);
    lampGlow.position.copy(glowPos);
    lampGlow.scale.set(0.96, 0.96, 1);
    lampGlow.userData.baseOpacity = 0.25;
    lampGlow.userData.isStreetLamp = true;
    cityGroup.add(lampGlow);
    ctx.glowSprites?.push(lampGlow);
    ctx.streetLampGlows = ctx.streetLampGlows || [];
    ctx.streetLampGlows.push(lampGlow);
  });

  lampPolesMesh.instanceMatrix.needsUpdate = true;
  lampArmsMesh.instanceMatrix.needsUpdate = true;
  lampHeadsMesh.instanceMatrix.needsUpdate = true;
  lightPoolsMesh.instanceMatrix.needsUpdate = true;
  ctx.lightPoolsMesh = lightPoolsMesh;
  cityGroup.add(lampPolesMesh);
  cityGroup.add(lampArmsMesh);
  cityGroup.add(lampHeadsMesh);
  cityGroup.add(lightPoolsMesh);

  ctx.addDisposer?.(() => {
    localDisposables.forEach((d) => d?.dispose?.());
    lightPoolGeo.dispose();
    lightPoolMat.dispose();
    lampPoleGeo.dispose();
    lampArmGeo.dispose();
    lampHeadGeo.dispose();
    streetPoleMat.dispose();
    streetArmMat.dispose();
    streetLampHeadMat.dispose();
  });

// ==========================================
  // 5. STREET & PARK TREES (Botanical Multi-Level Branching, Flared Buttress Roots, Crossed-Card Foliage & Blossom Instancing)
  // ==========================================
  const treeDisposables = [];

  // Procedural feathery crossed-plane geometry for micro-foliage and blossom sprigs
  function createSprigGeometry() {
    const p1 = new THREE.PlaneGeometry(0.52, 0.52);
    const p2 = new THREE.PlaneGeometry(0.52, 0.52);
    p2.rotateY(Math.PI / 2);
    const p3 = new THREE.PlaneGeometry(0.52, 0.52);
    p3.rotateX(Math.PI / 3);
    const p4 = new THREE.PlaneGeometry(0.52, 0.52);
    p4.rotateX(Math.PI / 2);
    const sprig = BufferGeometryUtils.mergeGeometries([p1, p2, p3, p4], false);
    p1.dispose();
    p2.dispose();
    p3.dispose();
    p4.dispose();
    return sprig;
  }
  const unitSprigGeo = createSprigGeometry();
  treeDisposables.push(unitSprigGeo);

  // Shared BBMP forestry bark & vertex-colored material (supports dark weathered bark + red/white bands + metal census tag)
  const treeBarkMap = makeBarkTexture();
  const treeBarkBump = makeBarkBumpMap();
  const treeBarkPbr = derivePbrMapsFromTexture('treeBark', treeBarkBump, {
    normalStrength: 2.2,
    roughMin: 0.78,
    roughMax: 0.96,
    maxSize: 512,
    renderer: ctx.renderer
  });
  const treeBarkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: treeBarkMap,
    normalMap: treeBarkPbr.normalMap || null,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: treeBarkPbr.roughnessMap || null,
    bumpMap: treeBarkPbr.normalMap ? null : treeBarkBump,
    bumpScale: 0.045,
    roughness: 0.88,
    metalness: 0.03
  });
  treeDisposables.push(treeBarkMat);

  // Shared wind-animated instanced foliage/flower material with alpha cutout & shiny waxy leaf sheen
  const treeWindUniforms = { uTime: { value: 0 } };
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: makeFeatheryLeafTexture(),
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.22,
    metalness: 0.08,
    envMapIntensity: 1.4,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0.0
  });
  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = treeWindUniforms.uTime;
    shader.vertexShader = `
      uniform float uTime;
      ${shader.vertexShader}
    `.replace(
      '#include <project_vertex>',
      `#ifdef USE_INSTANCING
      vec4 worldClusterPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
      #else
      vec4 worldClusterPos = modelMatrix * vec4(transformed, 1.0);
      #endif
      float heightMask = smoothstep(1.0, 5.0, worldClusterPos.y);
      float swayPhase = uTime * 1.85 + worldClusterPos.x * 0.42 + worldClusterPos.z * 0.42;
      transformed.x += sin(swayPhase) * 0.065 * heightMask;
      transformed.z += cos(swayPhase * 0.85) * 0.055 * heightMask;
      transformed.y += sin(swayPhase * 1.4) * 0.018 * heightMask;
      #include <project_vertex>`
    );
  };
  treeDisposables.push(foliageMat);

  // Dynamic botanical foliage lighting response across time of day
  // (Shiny waxy sunlit leaves with crisp shadows & depth in daytime; warm twilight sheen at dusk; dark silhouettes at night)
  function updateFoliageTimeOfDay(hour, isDay, isDusk, isNight, elevation) {
    if (!foliageMat) return;
    foliageMat.emissive.setHex(0x000000);
    foliageMat.emissiveIntensity = 0.0;
    if (isDay) {
      // Daytime: Shiny, waxy leaves with sharp specular sun glints and deep shadow contrast
      const dayFactor = Math.min(1.0, Math.max(0.0, (elevation - 5.0) / 45.0));
      foliageMat.roughness = 0.24 - dayFactor * 0.06; // 0.18 - 0.24: shiny glossy waxy finish
      foliageMat.metalness = 0.08;
      foliageMat.envMapIntensity = 1.4;
    } else if (isDusk) {
      // Dusk: Soft warm evening sheen on the dusk color base
      const duskFactor = Math.min(1.0, Math.max(0.0, (elevation + 3.0) / 8.0));
      foliageMat.roughness = 0.35 - duskFactor * 0.05;
      foliageMat.metalness = 0.05;
      foliageMat.envMapIntensity = 1.0;
    } else {
      // Night: Dark silhouettes under starlight and streetlamps
      foliageMat.roughness = 0.68;
      foliageMat.metalness = 0.02;
      foliageMat.envMapIntensity = 0.5;
    }
  }
  ctx.updateFoliageTimeOfDay = updateFoliageTimeOfDay;
  ctx.foliageMat = foliageMat;

  // Helper: Paint geometry vertices with color attribute
  function colorizeTreePart(geo, r, g, b) {
    const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    if (!nonIdx.attributes.normal) nonIdx.computeVertexNormals();
    if (!nonIdx.attributes.uv) {
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nonIdx.attributes.position.count * 2), 2));
    }
    const pos = nonIdx.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      cols[i * 3] = r;
      cols[i * 3 + 1] = g;
      cols[i * 3 + 2] = b;
    }
    nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return nonIdx;
  }

  // Botanical profiles for authentic Bengaluru avenue trees (dusk color base lightened and tuned for shiny sunlit depth)
  const botanicalProfiles = {
    rain_tree: {
      trunkH: 2.4, trunkRBot: 0.28, trunkRTop: 0.18, lean: 0.11,
      branchCount: 5, branchSpread: 1.45, branchRise: 1.35,
      hasFlowers: true, flowerProb: 0.18,
      flowers: ['#f472b6', '#fbcfe8', '#fb7185', '#fda4af'],
      sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
      shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
      barkRGB: [0.22, 0.17, 0.14],
      petalColor: 0xf472b6
    },
    gulmohar: {
      trunkH: 2.3, trunkRBot: 0.23, trunkRTop: 0.15, lean: 0.09,
      branchCount: 5, branchSpread: 1.40, branchRise: 1.25,
      hasFlowers: true, flowerProb: 0.22,
      flowers: ['#ff3b1f', '#ff7b29', '#e62e4d', '#ff5233', '#f97316'],
      sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
      shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
      barkRGB: [0.30, 0.23, 0.18],
      petalColor: 0xff3b1f
    },
    tabebuia_rosea: {
      trunkH: 2.7, trunkRBot: 0.21, trunkRTop: 0.14, lean: 0.06,
      branchCount: 4, branchSpread: 1.15, branchRise: 1.65,
      hasFlowers: true, flowerProb: 0.24,
      flowers: ['#e84a7f', '#ff85b3', '#f472b6', '#ec4899', '#db2777'],
      sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
      shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
      barkRGB: [0.25, 0.20, 0.17],
      petalColor: 0xe84a7f
    },
    honge_pongamia: {
      trunkH: 2.1, trunkRBot: 0.23, trunkRTop: 0.15, lean: 0.08,
      branchCount: 4, branchSpread: 1.10, branchRise: 1.15,
      hasFlowers: true, flowerProb: 0.15,
      flowers: ['#84cc16', '#a3e635', '#65a30d', '#d9f99d', '#e2e8f0'],
      sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
      shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
      barkRGB: [0.24, 0.20, 0.17],
      petalColor: 0xa3e635
    }
  };

  function createTreeRNG(seed) {
    let s = (Math.abs(seed) + 1) * 1103515245;
    return function() {
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
  }

  function createBranchCylinder(p1, p2, r1, r2, radialSegs = 5) {
    const v = new THREE.Vector3().subVectors(p2, p1);
    const l = v.length();
    if (l < 0.02) return null;
    const geo = new THREE.CylinderGeometry(r2, r1, l, radialSegs, 1);
    geo.translate(0, l / 2, 0);
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize());
    const mat = new THREE.Matrix4().compose(p1, quat, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(mat);
    return geo;
  }

  function addCurvedBranch(start, end, r1, r2, jitterAmp, barkRGB, geos, rng, radialSegs = 5) {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.03) return;

    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    let perp = new THREE.Vector3(-dir.z, dir.y * 0.3, dir.x);
    if (perp.lengthSq() < 0.001) perp.set(1, 0, 0);
    perp.normalize();
    const upPerp = new THREE.Vector3().crossVectors(dir, perp).normalize();

    mid.addScaledVector(perp, (rng() - 0.5) * jitterAmp);
    mid.addScaledVector(upPerp, (rng() - 0.5) * jitterAmp * 0.65);

    const midR = (r1 + r2) * 0.52;

    const seg1 = createBranchCylinder(start, mid, r1, midR, radialSegs);
    if (seg1) geos.push(colorizeTreePart(seg1, barkRGB[0], barkRGB[1], barkRGB[2]));

    const seg2 = createBranchCylinder(mid, end, midR, r2, radialSegs);
    if (seg2) geos.push(colorizeTreePart(seg2, barkRGB[0], barkRGB[1], barkRGB[2]));
  }

  // Procedural Botanical Bengaluru Avenue Tree Constructor
  function createBotanicalTree({
    species = 'rain_tree',
    paintedTrunk = true,
    includeBase = true,
    x = 0,
    z = 0,
    scale = 1.0,
    seed = 1,
    castShadow = false
  }) {
    const p = botanicalProfiles[species] || botanicalProfiles.rain_tree;
    const rng = createTreeRNG(seed);
    const partGeos = [];
    const distToCenter = Math.hypot(x, z);
    const isBeyond40m = distToCenter > 40;
    const isDistant = isBeyond40m || Math.abs(x) > 30 || z > 15;

    // --- 1. Trunk with Root Flare & BBMP bands ---
    const trunkH = p.trunkH;
    const trunkRBot = p.trunkRBot;
    const trunkRTop = p.trunkRTop;

    const trunkGeo = isBeyond40m
      ? new THREE.CylinderGeometry(trunkRTop, trunkRBot, trunkH, 6, 2)
      : new THREE.CylinderGeometry(trunkRTop, trunkRBot, trunkH, 8, 5);
    trunkGeo.translate(0, trunkH / 2, 0);

    const leanAngle = rng() * Math.PI * 2;
    const leanMag = (0.08 + rng() * 0.08) * p.lean;
    const leanX = Math.cos(leanAngle) * leanMag;
    const leanZ = Math.sin(leanAngle) * leanMag;

    const nonIdxTrunk = trunkGeo.toNonIndexed();
    trunkGeo.dispose();
    const tPos = nonIdxTrunk.attributes.position;
    const tCols = new Float32Array(tPos.count * 3);

    for (let i = 0; i < tPos.count; i++) {
      const px = tPos.getX(i);
      const py = tPos.getY(i);
      const pz = tPos.getZ(i);
      const frac = Math.max(0, Math.min(1, py / trunkH));

      // Trunk curvature / lean
      const curve = Math.sin(frac * Math.PI);
      const curX = px + curve * leanX * 1.5 + frac * leanX;
      const curZ = pz + curve * leanZ * 1.5 + frac * leanZ;

      // Surface root flaring at ground level (py < 0.45m) for nearby trees
      let flare = 1.0;
      if (!isBeyond40m && py < 0.45) {
        const rootFrac = 1.0 - py / 0.45;
        const ang = Math.atan2(pz, px);
        // 5 organic root buttresses flaring outward to pavement
        const rib = Math.cos(ang * 5 + seed * 2.3) * 0.4 + 0.6;
        flare += rootFrac * rootFrac * (0.85 + rib * 0.55);
      }

      tPos.setXYZ(i, curX * flare, py, curZ * flare);

      // Vertex color (BBMP bands or natural bark)
      let cr = p.barkRGB[0], cg = p.barkRGB[1], cb = p.barkRGB[2];
      if (paintedTrunk && py <= 1.22) {
        if (py < 0.42 || (py >= 0.80 && py <= 1.12)) {
          // BBMP Terracotta red
          cr = 0.74; cg = 0.16; cb = 0.14;
        } else {
          // BBMP Whitewash lime
          cr = 0.93; cg = 0.94; cb = 0.91;
        }
      }
      tCols[i * 3] = cr;
      tCols[i * 3 + 1] = cg;
      tCols[i * 3 + 2] = cb;
    }
    nonIdxTrunk.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    nonIdxTrunk.computeVertexNormals();
    partGeos.push(nonIdxTrunk);

    // BBMP Census tag at y = 1.32m
    if (paintedTrunk) {
      const tagGeo = new THREE.BoxGeometry(0.08, 0.06, 0.015);
      tagGeo.translate(leanX * 0.5, 1.32, leanZ * 0.5 + trunkRTop + 0.02);
      partGeos.push(colorizeTreePart(tagGeo, 0.82, 0.85, 0.88));
    }

    // --- 2. Multi-Level Recursive Branching (4 Levels of Depth near, 2 Levels beyond 40m) ---
    const trunkTop = new THREE.Vector3(leanX, trunkH, leanZ);
    const foliageAnchors = [];

    function branchRecursively(start, dir, length, rBase, rTip, depth, isCrown = false) {
      const end = start.clone().addScaledVector(dir, length);
      const jitter = length * (depth === 1 ? 0.15 : depth === 2 ? 0.12 : 0.08);
      const radSegs = depth === 1 ? (isBeyond40m ? 4 : 5) : depth === 2 ? (isBeyond40m ? 3 : 4) : depth === 3 ? 4 : 3;
      addCurvedBranch(start, end, rBase, rTip, jitter, p.barkRGB, partGeos, rng, radSegs);

      // Distance LOD: trees beyond 40m terminate branching at depth 2
      if (isBeyond40m && depth === 2) {
        foliageAnchors.push({
          pos: end.clone(),
          isInner: false,
          count: 6,
          radius: 1.15
        });
        return;
      }

      // Intermediate branch anchors to densely populate interior, middle and crown
      if (depth === 2) {
        foliageAnchors.push({
          pos: end.clone(),
          isInner: true,
          count: isDistant ? 1 : 2,
          radius: 0.65
        });
      } else if (depth === 3) {
        foliageAnchors.push({
          pos: end.clone(),
          isInner: !isCrown,
          count: isDistant ? 2 : 3,
          radius: 0.60
        });
      } else if (depth === 4) {
        // Outer terminal twig tips
        foliageAnchors.push({
          pos: end.clone(),
          isInner: false,
          count: isDistant ? 2 : 4,
          radius: 0.54
        });
        return;
      }

      if (depth === 1) {
        // Main outward spreading branches
        for (let c = 0; c < 2; c++) {
          const splitAngle = (c === 0 ? 1 : -1) * (0.38 + rng() * 0.18);
          const childDir = dir.clone();
          childDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), splitAngle);
          childDir.y = Math.max(0.18, childDir.y + (rng() - 0.4) * 0.20);
          childDir.normalize();

          const childLen = length * (0.68 + rng() * 0.16);
          const childRBase = rTip;
          const childRTip = rTip * 0.58;
          branchRecursively(end, childDir, childLen, childRBase, childRTip, 2, isCrown);
        }

        // Inward & upward filling branch to populate the interior middle void
        if (!isCrown) {
          const inDir = new THREE.Vector3(-dir.x * 0.45, 0.88, -dir.z * 0.45).normalize();
          const inLen = length * (0.58 + rng() * 0.15);
          branchRecursively(end, inDir, inLen, rTip * 0.75, rTip * 0.45, 2, true);
        }
      } else if (depth === 2) {
        for (let c = 0; c < 2; c++) {
          const splitAngle = (c === 0 ? 1 : -1) * (0.40 + rng() * 0.20);
          const childDir = dir.clone();
          childDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), splitAngle);
          childDir.y = Math.max(0.14, childDir.y + (rng() - 0.4) * 0.18);
          childDir.normalize();

          const childLen = length * (0.65 + rng() * 0.18);
          const childRBase = rTip;
          const childRTip = rTip * 0.54;
          branchRecursively(end, childDir, childLen, childRBase, childRTip, 3, isCrown);
        }
      } else if (depth === 3) {
        const termCount = rng() < 0.6 ? 2 : 1;
        for (let c = 0; c < termCount; c++) {
          const splitAngle = (c === 0 ? 1 : -1) * (0.32 + rng() * 0.18);
          const childDir = dir.clone();
          childDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), splitAngle);
          childDir.y = Math.max(0.10, childDir.y + (rng() - 0.4) * 0.15);
          childDir.normalize();

          const childLen = length * (0.60 + rng() * 0.18);
          const childRBase = rTip;
          const childRTip = Math.max(0.012, rTip * 0.50);
          branchRecursively(end, childDir, childLen, childRBase, childRTip, 4, isCrown);
        }
      }
    }

    // Spawn primary boughs (depth = 1) spreading outward from trunkTop
    const boughCount = p.branchCount;
    const boughBaseRadius = trunkRTop * 0.75;
    const boughTipRadius = trunkRTop * 0.46;

    for (let b = 0; b < boughCount; b++) {
      const boughAngle = (b / boughCount) * Math.PI * 2 + (seed * 0.73) + (rng() - 0.5) * 0.25;
      const spreadDist = p.branchSpread * (0.92 + rng() * 0.25);
      const riseDist = p.branchRise * (0.85 + rng() * 0.30);
      const boughDir = new THREE.Vector3(
        Math.cos(boughAngle) * spreadDist,
        riseDist,
        Math.sin(boughAngle) * spreadDist
      ).normalize();

      const boughLen = 1.35 * (0.9 + rng() * 0.25);
      branchRecursively(trunkTop, boughDir, boughLen, boughBaseRadius, boughTipRadius, 1, false);
    }

    // 3 Central rising crown boughs to densely populate the center and upper dome
    const crownCount = 3;
    for (let cb = 0; cb < crownCount; cb++) {
      const cAng = (cb / crownCount) * Math.PI * 2 + (seed * 0.85) + 0.4;
      const cSpread = p.branchSpread * (0.35 + rng() * 0.22);
      const cRise = p.branchRise * (1.15 + rng() * 0.28);
      const crownDir = new THREE.Vector3(
        Math.cos(cAng) * cSpread,
        cRise,
        Math.sin(cAng) * cSpread
      ).normalize();
      const crownLen = 1.30 * (0.9 + rng() * 0.22);
      branchRecursively(trunkTop, crownDir, crownLen, boughBaseRadius * 0.85, boughTipRadius * 0.82, 1, true);
    }

    // --- 3. Optional Sidewalk Pit & Fallen Petals ---
    if (includeBase) {
      for (let s = 0; s < 4; s++) {
        const sAng = (s * Math.PI) / 2 + 0.2;
        const slabGeo = new THREE.BoxGeometry(0.42, 0.05, 0.22);
        slabGeo.rotateZ((s % 2 === 0 ? 1 : -1) * 0.08);
        slabGeo.rotateY(sAng);
        slabGeo.translate(Math.cos(sAng) * 0.34, 0.025, Math.sin(sAng) * 0.34);
        partGeos.push(colorizeTreePart(slabGeo, 0.42, 0.44, 0.47));
      }

      const pCol = new THREE.Color(p.petalColor);
      for (let f = 0; f < 6; f++) {
        const fAng = (f / 6) * Math.PI * 2 + seed;
        const fDist = 0.28 + (f % 3) * 0.16;
        const petalGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.012, 6);
        petalGeo.translate(Math.cos(fAng) * fDist, 0.008, Math.sin(fAng) * fDist);
        partGeos.push(colorizeTreePart(petalGeo, pCol.r, pCol.g, pCol.b));
      }
    }

    // Merge static branches and trunk
    const mergedStaticGeo = BufferGeometryUtils.mergeGeometries(partGeos, false);
    partGeos.forEach((g) => g.dispose());
    mergedStaticGeo.scale(scale, scale, scale);
    treeDisposables.push(mergedStaticGeo);

    const treeMesh = new THREE.Mesh(mergedStaticGeo, treeBarkMat);
    treeMesh.position.set(x, -0.19, z);
    treeMesh.castShadow = castShadow;
    treeMesh.receiveShadow = true;
    treeMesh.userData.excludeFromMerge = false;
    treeMesh.userData.staticFreeze = true;

    // --- 4. Micro-Foliage Sprigs & Blossoms Instancing Data ---
    const foliageInstances = [];

    foliageAnchors.forEach((anchor) => {
      const sprigCount = anchor.count;
      for (let i = 0; i < sprigCount; i++) {
        const isFlower = !anchor.isInner && p.hasFlowers && (rng() < p.flowerProb);

        const baseR = anchor.radius || 0.52;
        const r = (isFlower ? baseR * 1.25 : baseR) * Math.cbrt(rng());
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(2 * rng() - 1);
        const cosPhi = Math.cos(phi);
        const sinPhi = Math.sin(phi);

        const flowerLift = isFlower ? 0.16 : 0.0;
        const localX = anchor.pos.x + r * sinPhi * Math.cos(theta);
        const localY = anchor.pos.y + r * cosPhi * 0.62 + flowerLift;
        const localZ = anchor.pos.z + r * sinPhi * Math.sin(theta);

        const wx = x + localX * scale;
        const wy = -0.19 + localY * scale;
        const wz = z + localZ * scale;

        const sprigBoost = isBeyond40m ? 1.65 : isDistant ? 1.45 : 1.25;
        const sc = (isFlower
          ? (0.42 + rng() * 0.28)
          : (anchor.isInner ? (0.85 + rng() * 0.45) : (0.75 + rng() * 0.45))) * scale * sprigBoost;

        const rx = rng() * Math.PI;
        const ry = rng() * Math.PI * 2;
        const rz = rng() * Math.PI;

        let hex;
        if (isFlower) {
          hex = p.flowers[Math.floor(rng() * p.flowers.length)];
        } else if (anchor.isInner) {
          // Inner canopy is deep forest shady greens providing dense shadows & body
          hex = p.shadyGreens[Math.floor(rng() * p.shadyGreens.length)];
        } else {
          // Outer canopy top vs lower
          const isTopSunlit = cosPhi > 0.10;
          const greenPal = isTopSunlit ? p.sunlitGreens : p.shadyGreens;
          hex = greenPal[Math.floor(rng() * greenPal.length)];
        }

        foliageInstances.push({
          x: wx, y: wy, z: wz,
          rx, ry, rz,
          scale: sc,
          color: hex
        });
      }
    });

    return {
      treeMesh,
      foliageInstances,
      trunkRadius: trunkRBot * scale
    };
  }

  // Populate Near & Far Sidewalks with Native Bengaluru Species
  const speciesCycle = ['honge_pongamia', 'tabebuia_rosea', 'gulmohar', 'rain_tree'];
  const allTreeSpecs = [];

  const nearTreeX = [
    -145, -132, -119, -106, -93, -80, -67, -55, -42, -26, -15, -6.5,
    8.2, 19.5, 32.5, 42, 55, 67, 80, 93, 106, 119, 132, 145
  ];
  nearTreeX.forEach((tx, i) => {
    const s = 0.92 + ((i * 7) % 5) * 0.04;
    const sp = speciesCycle[i % speciesCycle.length];
    allTreeSpecs.push({
      x: tx + ((i % 3) - 1) * 0.4,
      z: 3.8,
      scale: s,
      species: sp,
      paintedTrunk: i % 3 !== 2,
      seed: i + 1
    });
  });

  const farTreeX = [
    -144, -131, -118, -105, -92, -79, -66, -53, -40, -28, -15, -3,
    10, 26.5, 35, 48, 61, 74, 87, 100, 113, 126, 139
  ];
  farTreeX.forEach((tx, i) => {
    const s = 0.94 + ((i * 11) % 5) * 0.04;
    const sp = speciesCycle[(i + 2) % speciesCycle.length];
    allTreeSpecs.push({
      x: tx + ((i % 2 === 0 ? 1 : -1) * 0.6),
      z: 28.2,
      scale: s,
      species: sp,
      paintedTrunk: i % 2 === 0,
      seed: i + 50
    });
  });

  // Park Trees with botanical branching and blossom instancing (from park.js)
  const parkTrees = PARK_TREES;
  allTreeSpecs.push(...parkTrees);

  const allFoliageInstances = [];
  allTreeSpecs.forEach((spec) => {
    const isNearShop = Math.hypot(spec.x, spec.z) <= 25;
    const built = createBotanicalTree({
      species: spec.species,
      paintedTrunk: spec.paintedTrunk,
      includeBase: isNearShop && !spec.isPark,
      x: spec.x,
      z: spec.z,
      scale: spec.scale,
      seed: spec.seed,
      castShadow: isNearShop || spec.isPark
    });
    cityGroup.add(built.treeMesh);
    allFoliageInstances.push(...built.foliageInstances);

    if (spec.isPark) {
      ctx.addCircleCollider?.(spec.x, spec.z, 0.35);
    } else if (isNearShop) {
      ctx.addCircleCollider?.(spec.x, spec.z, Math.max(0.28 * spec.scale, built.trunkRadius));
    }
  });

  // Single InstancedMesh for all micro-leaf sprigs and blossoms across the entire scene
  if (allFoliageInstances.length > 0) {
    const instCanopyMesh = new THREE.InstancedMesh(unitSprigGeo, foliageMat, allFoliageInstances.length);
    instCanopyMesh.castShadow = true;
    instCanopyMesh.receiveShadow = true;
    instCanopyMesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (let i = 0; i < allFoliageInstances.length; i++) {
      const sp = allFoliageInstances[i];
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(sp.rx, sp.ry, sp.rz);
      dummy.scale.setScalar(sp.scale);
      dummy.updateMatrix();

      instCanopyMesh.setMatrixAt(i, dummy.matrix);
      col.set(sp.color);
      instCanopyMesh.setColorAt(i, col);
    }

    instCanopyMesh.instanceMatrix.needsUpdate = true;
    if (instCanopyMesh.instanceColor) instCanopyMesh.instanceColor.needsUpdate = true;
    cityGroup.add(instCanopyMesh);
    treeDisposables.push(instCanopyMesh);

    // Immediately calibrate initial foliage material with current time of day
    if (typeof ctx.setTimeOfDay === 'function' && typeof ctx.timeOfDay?.getHour === 'function') {
      ctx.setTimeOfDay(ctx.timeOfDay.getHour());
    } else {
      updateFoliageTimeOfDay(18.2, false, true, false, 2.8);
    }
  }

  ctx.addUpdater?.((dt, t) => {
    treeWindUniforms.uTime.value = t;
  });

  ctx.addDisposer?.(() => {
    treeDisposables.forEach((d) => d?.dispose?.());
  });
  ctx.cityGroup = cityGroup;
  ctx.createDetailedTukTuk = createDetailedTukTuk;

  // Distance culling at 4 Hz with hysteresis
  let cullClock = 0;
  const _cullCamPos = new THREE.Vector3();
  let cullableCityProps = null;

  function initCullableCityProps() {
    const list = [];
    const _cullSize = new THREE.Vector3();
    const groupsToCheck = [cityGroup, ctx.dressingGroup];
    groupsToCheck.forEach((grp) => {
      if (!grp) return;
      grp.traverse((child) => {
        if (!child.isMesh || child.isInstancedMesh) return;
        if (child.userData.neverCull) return;
        let isParkChild = false;
        let p = child.parent;
        while (p && p !== cityGroup) {
          if (p.name === 'bbmpCommunityPark' || p.userData.neverCull) {
            isParkChild = true;
            break;
          }
          p = p.parent;
        }
        if (isParkChild) return;
        if (!child.geometry) return;

        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        const bb = child.geometry.boundingBox;
        if (!bb) return;

        _cullSize.subVectors(bb.max, bb.min);
        const maxDim = Math.max(_cullSize.x * child.scale.x, _cullSize.y * child.scale.y, _cullSize.z * child.scale.z);
        if (maxDim > 0.02 && maxDim < 1.0) {
          const worldPos = new THREE.Vector3();
          child.getWorldPosition(worldPos);
          list.push({ mesh: child, pos: worldPos });
        }
      });
    });
    return list;
  }

  ctx.addUpdater?.((dt) => {
    cullClock += dt;
    if (cullClock < 0.25) return;
    cullClock = 0;
    if (!ctx.camera) return;

    if (!cullableCityProps) {
      cullableCityProps = initCullableCityProps();
    }

    _cullCamPos.copy(ctx.camera.position);
    for (let i = 0; i < cullableCityProps.length; i++) {
      const item = cullableCityProps[i];
      const dist = _cullCamPos.distanceTo(item.pos);
      if (dist > 90) {
        item.mesh.visible = false;
      } else if (dist < 82) {
        item.mesh.visible = true;
      }
    }
  }, 'cityDistanceCulling');

  // Dynamic Road Reflection Controller
  ctx.addUpdater?.((dt) => {
    let target = 0.0;
    if (ctx.isWalkMode || (ctx.player?.getMode && (ctx.player.getMode() === 'walk' || ctx.player.getMode() === 'tween_to_walk'))) {
      target = 1.0;
    }
    const current = roadUniforms.uWalkMode.value;
    if (Math.abs(current - target) > 0.001) {
      roadUniforms.uWalkMode.value = THREE.MathUtils.damp(current, target, 14.0, dt);
      if (roadMat) {
        roadMat.envMapIntensity = (1.0 - roadUniforms.uWalkMode.value) * 0.06;
        roadMat.metalness = (1.0 - roadUniforms.uWalkMode.value) * 0.04;
      }
    }
    if (roadUniforms.uSunReflection && ctx.sunReflection !== undefined) {
      roadUniforms.uSunReflection.value = ctx.sunReflection;
    }
  });

  ctx.addDisposer?.(() => {
    delete ctx.roadMat;
    delete ctx.roadUniforms;
  });

  mergeStaticByMaterial(cityGroup, {
    ctx,
    exclude: (o) => {
      let p = o;
      while (p && p !== cityGroup) {
        if (p.name === 'bbmpCommunityPark' || p.userData.excludeFromMerge) return true;
        p = p.parent;
      }
      return false;
    }
  });

  // Fix 1 Allowlist: Mark city buildings, roads, sidewalks, and static street props with userData.staticFreeze = true
  // Exclude parkGroup so park.js manages its own explicit static freeze allowlist
  cityGroup.traverse((o) => {
    let p = o;
    while (p && p !== cityGroup) {
      if (p.name === 'bbmpCommunityPark' || p === ctx.parkGroup) return;
      p = p.parent;
    }
    o.userData.staticFreeze = true;
  });

  return { cityGroup, auto1: null, auto2: null };
}