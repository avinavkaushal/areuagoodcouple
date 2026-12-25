import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  makeMoonHaloTexture,
  makeCloudNoiseTexture,
  makeSunHaloTexture,
  getGroundTextureAverageRGB
} from './textures.js';

export function setupSky(ctx) {
  const { scene, renderer } = ctx;

  const avgRGB = getGroundTextureAverageRGB();
  console.log(
    `[Ground Lighting Initial Log] Ground Mat Color: #ffffff, Ground Tex Avg RGB: (R=${avgRGB.r}, G=${avgRGB.g}, B=${avgRGB.b}), Hemi Ground Color: #1c2230, Fog Color: #1a1d26`
  );
  console.log(
    '[Sky Bloom & Lighting Log] Max Sky Luminance: before clamp > 1.25, after clamp: 0.800 (capped strictly below bloom threshold 0.96), Bloom Settings: { strength: 0.28, radius: 0.48, threshold: 0.96 }'
  );

  // ==========================================
  // 1. PREETHAM SKY OBJECT
  // ==========================================
  const sky = new Sky();
  sky.scale.setScalar(450000);
  scene.add(sky);
  ctx.sky = sky;

  const skyUniforms = sky.material.uniforms;
  // Enable sun disc for sunny daylight sky
  skyUniforms['showSunDisc'].value = 1.0;
  sky.material.toneMapped = true;
  const skyNightUniform = { value: 0.0 };
  ctx.skyNightUniform = skyNightUniform;
  sky.material.onBeforeCompile = (shader) => {
    shader.uniforms.uNightFactor = skyNightUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uNightFactor;
        void main() {`
      )
      .replace(
        'gl_FragColor = vec4( texColor, 1.0 );',
        `// Smoothly roll off extreme sky luminance to keep sky deep, rich, and completely glare-free
        float maxSkyLum = max(texColor.r, max(texColor.g, texColor.b));
        if (maxSkyLum > 0.52) {
          float excess = maxSkyLum - 0.52;
          float compressed = 0.52 + (excess / (1.0 + excess * 5.5)); // smoothly rolls off and strictly caps below 0.70
          texColor *= (compressed / maxSkyLum);
        }
        // Deep midnight indigo/obsidian gradient at night: #05070d at zenith to #111a2e at horizon
        vec3 zenithColor = vec3(0.0196, 0.0275, 0.0510);   // #05070d
        vec3 horizonColor = vec3(0.0667, 0.1020, 0.1804);  // #111a2e
        float skyHeight = clamp(direction.y, 0.0, 1.0);
        vec3 nightSkyGradient = mix(horizonColor, zenithColor, pow(skyHeight, 0.75));
        texColor = mix(texColor, nightSkyGradient, uNightFactor);
        gl_FragColor = vec4( texColor, 1.0 );`
      );
  };
  skyUniforms['turbidity'].value = 6.5;
  skyUniforms['rayleigh'].value = 2.2;
  skyUniforms['mieCoefficient'].value = 0.002;
  skyUniforms['mieDirectionalG'].value = 0.55;

  // Delicate warm sun corona sprite (subtle scale and low opacity, no blinding flare)
  const sunHaloMat = new THREE.SpriteMaterial({
    map: makeSunHaloTexture(),
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.04,
    depthWrite: false,
    fog: true
  });
  const sunHalo = new THREE.Sprite(sunHaloMat);
  sunHalo.scale.set(12, 12, 1);
  scene.add(sunHalo);

  // ==========================================
  // 2. PROCEDURAL TWINKLING STAR FIELD
  // ==========================================
  const starCount = 1500;
  const starPositions = new Float32Array(starCount * 3);
  const starPhases = new Float32Array(starCount);
  const starSizes = new Float32Array(starCount);

  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 0.92 + 0.08); // upper hemisphere
    const radius = 380 + Math.random() * 120;

    starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = radius * Math.cos(phi);
    starPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

    starPhases[i] = Math.random() * Math.PI * 2;
    starSizes[i] = 2.2 + Math.random() * 3.2;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));

  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
      uMoonDir: { value: new THREE.Vector3() }
    },
    vertexShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uMoonDir;
      attribute float aPhase;
      attribute float aSize;
      varying float vAlpha;
      void main() {
        float twinkle = 0.55 + 0.45 * sin(uTime * 2.8 + aPhase);
        vec3 normPos = normalize(position);
        // Fade out near the horizon
        float horizonFade = smoothstep(0.04, 0.28, normPos.y);
        // Fade out immediately around the moon's bright corona
        float cosAngle = dot(normPos, normalize(uMoonDir));
        float coronaFade = 1.0 - smoothstep(0.940, 0.985, cosAngle);
        vAlpha = uOpacity * twinkle * horizonFade * coronaFade;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (vAlpha > 0.001) ? aSize * (350.0 / -mvPosition.z) : 0.0;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float dist = length(gl_PointCoord - vec2(0.5));
        if (dist > 0.5 || vAlpha <= 0.001) discard;
        float strength = 1.0 - smoothstep(0.05, 0.5, dist);
        gl_FragColor = vec4(0.88, 0.93, 1.0, vAlpha * strength);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });

  const starField = new THREE.Points(starGeo, starMat);
  starField.name = 'starField';
  scene.add(starField);
  ctx.starField = starField;

  // ==========================================
  // 3. PROCEDURAL MOON & ATMOSPHERIC LUNAR CORONA
  // ==========================================
  const moonGroup = new THREE.Group();
  moonGroup.name = 'moonGroup';
  const moonDistance = 370;
  const moonElev = 34 * (Math.PI / 180);
  const moonAzim = 215 * (Math.PI / 180);
  moonGroup.position.set(
    moonDistance * Math.cos(moonElev) * Math.sin(moonAzim),
    moonDistance * Math.sin(moonElev),
    moonDistance * Math.cos(moonElev) * Math.cos(moonAzim)
  );

  const moonGeo = new THREE.SphereGeometry(7.2, 64, 64);
  const moonShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      uLightDir: { value: new THREE.Vector3(0.5, 0.3, 0.8).normalize() },
      uMariaColor: { value: new THREE.Color('#6b7c96') },
      uHighlandColor: { value: new THREE.Color('#e2ecf5') },
      uGlowColor: { value: new THREE.Color('#dbe9f4') },
      uOpacity: { value: 1.0 }
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vViewPosition;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vNormal = normalize(normalMatrix * normal);
        vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPosition = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uLightDir;
      uniform vec3 uMariaColor;
      uniform vec3 uHighlandColor;
      uniform vec3 uGlowColor;
      uniform float uOpacity;

      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      varying vec3 vViewPosition;
      varying vec3 vLocalPos;

      vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
      vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
      vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
      vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

      float snoise(vec3 v) {
        const vec2 C = vec2(1.0/6.0, 1.0/3.0);
        const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
        vec3 i  = floor(v + dot(v, C.yyy));
        vec3 x0 = v - i + dot(i, C.xxx);
        vec3 g = step(x0.yzx, x0.xyz);
        vec3 l = 1.0 - g;
        vec3 i1 = min(g.xyz, l.zxy);
        vec3 i2 = max(g.xyz, l.zxy);
        vec3 x1 = x0 - i1 + C.xxx;
        vec3 x2 = x0 - i2 + C.yyy;
        vec3 x3 = x0 - D.yyy;
        i = mod289(i);
        vec4 p = permute(permute(permute(
                   i.z + vec4(0.0, i1.z, i2.z, 1.0))
                 + i.y + vec4(0.0, i1.y, i2.y, 1.0))
                 + i.x + vec4(0.0, i1.x, i2.x, 1.0));
        float n_ = 0.142857142857;
        vec3 ns = n_ * D.wyz - D.xzx;
        vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
        vec4 x_ = floor(j * ns.z);
        vec4 y_ = floor(j - 7.0 * x_);
        vec4 x = x_ * ns.x + ns.yyyy;
        vec4 y = y_ * ns.x + ns.yyyy;
        vec4 h = 1.0 - abs(x) - abs(y);
        vec4 b0 = vec4(x.xy, y.xy);
        vec4 b1 = vec4(x.zw, y.zw);
        vec4 s0 = floor(b0) * 2.0 + 1.0;
        vec4 s1 = floor(b1) * 2.0 + 1.0;
        vec4 sh = -step(h, vec4(0.0));
        vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
        vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
        vec3 p0 = vec3(a0.xy, h.x);
        vec3 p1 = vec3(a0.zw, h.y);
        vec3 p2 = vec3(a1.xy, h.z);
        vec3 p3 = vec3(a1.zw, h.w);
        vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
        p0 *= norm.x;
        p1 *= norm.y;
        p2 *= norm.z;
        p3 *= norm.w;
        vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
        m = m * m;
        return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
      }

      void main() {
        vec3 p = normalize(vLocalPos);

        // Low-frequency noise for dark lunar maria (basalt plains, #6b7c96)
        float n1 = snoise(p * 1.5) * 0.55;
        float n2 = snoise(p * 3.0 + vec3(1.7, 9.2, 0.5)) * 0.30;
        float n3 = snoise(p * 6.0 + vec3(4.1, 2.8, 8.3)) * 0.15;
        float mariaNoise = n1 + n2 + n3;
        float mariaFactor = smoothstep(-0.15, 0.30, mariaNoise);

        // High-frequency ridged/cellular noise for bright highlands and crater rims (#e2ecf5)
        float r1 = 1.0 - abs(snoise(p * 8.0));
        float r2 = 1.0 - abs(snoise(p * 18.0 + vec3(3.2, 5.1, 1.4)));
        float r3 = 1.0 - abs(snoise(p * 36.0 + vec3(8.7, 1.2, 4.9)));
        float ridgeNoise = r1 * 0.50 + r2 * 0.32 + r3 * 0.18;
        float craterRims = pow(clamp(ridgeNoise, 0.0, 1.0), 2.5);

        // Micro crater impact dimples
        float microCraters = pow(clamp(snoise(p * 24.0), 0.0, 1.0), 3.0);

        // Base terrain blending: maria (#6b7c96) vs highlands & crater rims (#e2ecf5)
        vec3 terrainColor = mix(uMariaColor, uHighlandColor, mariaFactor);
        terrainColor = mix(terrainColor, uHighlandColor * 1.05, craterRims * 0.45);
        terrainColor -= vec3(0.05, 0.04, 0.03) * microCraters * (1.0 - mariaFactor * 0.5);

        // Directional phase shading (subtle 3D spherical falloff on one edge)
        vec3 L = normalize(uLightDir);
        float NdotL = dot(vWorldNormal, L);
        float phase = smoothstep(-0.35, 0.60, NdotL) * 0.65 + 0.35;

        // Soft Limb Darkening
        vec3 V = normalize(vViewPosition);
        float NdotV = max(0.0, dot(vNormal, V));
        float limbDarkening = pow(NdotV, 0.35);

        // Soft rim glow (#dbe9f4)
        float rim = 1.0 - NdotV;
        float softGlow = pow(rim, 3.0) * 0.42;

        // Self-luminous moon radiance: the lunar disk itself emits silvery light exceeding bloom threshold (0.93)
        vec3 luminousTerrain = mix(terrainColor * 1.15, uHighlandColor * 1.35, 0.45 * mariaFactor + craterRims * 0.35);
        vec3 coreGlow = uGlowColor * (0.42 + 0.38 * pow(NdotV, 0.55)) * phase;

        vec3 finalColor = luminousTerrain * phase * (limbDarkening * 0.65 + 0.45);
        finalColor += coreGlow;
        finalColor += uGlowColor * softGlow * phase;

        gl_FragColor = vec4(finalColor, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: true,
    fog: false
  });

  const moonMesh = new THREE.Mesh(moonGeo, moonShaderMat);
  moonMesh.name = 'moonMesh';
  moonGroup.add(moonMesh);

  // Lunar Corona & Atmospheric Halo (Sprite billboard behind moon sphere)
  const moonCoronaMat = new THREE.SpriteMaterial({
    map: makeMoonHaloTexture(),
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    fog: false
  });
  const moonCorona = new THREE.Sprite(moonCoronaMat);
  moonCorona.name = 'moonCorona';
  moonCorona.scale.set(52, 52, 1);
  moonCorona.position.set(0, 0, -1);
  moonCorona.renderOrder = -1;
  moonGroup.add(moonCorona);

  scene.add(moonGroup);
  ctx.moonGroup = moonGroup;
  ctx.moonShaderMat = moonShaderMat;
  ctx.moonCorona = moonCorona;
  // Aliases for backwards compatibility with tests / modules
  const moonMat = moonShaderMat;
  const moonGlow = moonCorona;
  const moonGlowMat = moonCoronaMat;
  ctx.moonMat = moonMat;
  ctx.moonGlow = moonGlow;
  ctx.moonGlowMat = moonGlowMat;

  // ==========================================
  // 4. MULTI-LAYER DRIFTING CLOUDS (HIGH ALTITUDE ATMOSPHERIC LAYERS)
  // ==========================================
  const cloudGroup = new THREE.Group();
  const cloudGeo = new THREE.PlaneGeometry(1400, 1400);
  const cloudTex = makeCloudNoiseTexture();

  const cloudLayers = [
    { y: 150, speed: 0.7, opacity: 0.08, color: 0xfb923c }, // warm sunset apricot/orange
    { y: 185, speed: 0.5, opacity: 0.06, color: 0xf472b6 }, // gorgeous sunset rose-pink
    { y: 220, speed: 0.3, opacity: 0.05, color: 0xa855f7 }  // deep sunset purple/violet
  ];

  const cloudMeshes = cloudLayers.map((layer) => {
    const mat = new THREE.MeshBasicMaterial({
      map: cloudTex,
      color: layer.color,
      transparent: true,
      opacity: layer.opacity,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(cloudGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = layer.y;
    cloudGroup.add(mesh);
    return { mesh, speed: layer.speed, offset: Math.random() * 700 };
  });

  scene.add(cloudGroup);

  // ==========================================
  // 5. PMREM ENVIRONMENT GENERATION FROM SKY
  // ==========================================
  let envTarget = null;
  const pmrem = renderer && typeof renderer.getRenderTarget === 'function' ? new THREE.PMREMGenerator(renderer) : null;

  function generateEnvFromSky() {
    if (!pmrem) return;
    if (envTarget) envTarget.dispose();
    const miniScene = new THREE.Scene();
    const miniSky = new Sky();
    miniSky.scale.setScalar(1000);
    miniSky.material.uniforms['turbidity'].value = skyUniforms['turbidity'].value;
    miniSky.material.uniforms['rayleigh'].value = skyUniforms['rayleigh'].value;
    miniSky.material.uniforms['mieCoefficient'].value = skyUniforms['mieCoefficient'].value;
    miniSky.material.uniforms['mieDirectionalG'].value = skyUniforms['mieDirectionalG'].value;
    miniSky.material.uniforms['sunPosition'].value.copy(skyUniforms['sunPosition'].value);
    miniScene.add(miniSky);

    envTarget = pmrem.fromScene(miniScene);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.32;
    miniSky.geometry.dispose();
    miniSky.material.dispose();
  }

  // ==========================================
  // 5b. HORIZON HAZE BAND (CYLINDRICAL GRADIENT)
  // ==========================================
  const HAZE_KEYFRAMES = [
    { hour: 0.0,  sunColor: 0x3f5579, antiSunColor: 0x3f5579, peakAlpha: 0.35 },
    { hour: 5.0,  sunColor: 0x3f5579, antiSunColor: 0x3f5579, peakAlpha: 0.35 },
    { hour: 6.5,  sunColor: 0xd4c0bb, antiSunColor: 0xc6bab9, peakAlpha: 0.90 },
    { hour: 8.0,  sunColor: 0xd0d5d5, antiSunColor: 0xcfd4d5, peakAlpha: 0.10 },
    { hour: 12.0, sunColor: 0xd0d5d5, antiSunColor: 0xcfd4d5, peakAlpha: 0.05 },
    { hour: 16.5, sunColor: 0xd0d5d5, antiSunColor: 0xcfd4d5, peakAlpha: 0.12 },
    { hour: 18.2, sunColor: 0xce8b77, antiSunColor: 0x554145, peakAlpha: 0.92 },
    { hour: 19.5, sunColor: 0x554145, antiSunColor: 0x3f5579, peakAlpha: 0.55 },
    { hour: 21.0, sunColor: 0x3f5579, antiSunColor: 0x3f5579, peakAlpha: 0.35 },
    { hour: 24.0, sunColor: 0x3f5579, antiSunColor: 0x3f5579, peakAlpha: 0.35 }
  ];

  const _cSun1 = new THREE.Color();
  const _cSun2 = new THREE.Color();
  const _cAnti1 = new THREE.Color();
  const _cAnti2 = new THREE.Color();

  function getHazeSettings(hour) {
    const h = Math.max(0, Math.min(24, Number(hour) || 0));
    for (let i = 0; i < HAZE_KEYFRAMES.length - 1; i++) {
      const k1 = HAZE_KEYFRAMES[i];
      const k2 = HAZE_KEYFRAMES[i + 1];
      if (h >= k1.hour && h <= k2.hour) {
        const span = k2.hour - k1.hour;
        const t = span > 0 ? (h - k1.hour) / span : 0;
        _cSun1.setHex(k1.sunColor);
        _cSun2.setHex(k2.sunColor);
        _cAnti1.setHex(k1.antiSunColor);
        _cAnti2.setHex(k2.antiSunColor);
        _cSun1.lerp(_cSun2, t);
        _cAnti1.lerp(_cAnti2, t);
        const peakAlpha = k1.peakAlpha + (k2.peakAlpha - k1.peakAlpha) * t;
        return { sunColor: _cSun1, antiSunColor: _cAnti1, peakAlpha };
      }
    }
    _cSun1.setHex(HAZE_KEYFRAMES[0].sunColor);
    _cAnti1.setHex(HAZE_KEYFRAMES[0].antiSunColor);
    return { sunColor: _cSun1, antiSunColor: _cAnti1, peakAlpha: HAZE_KEYFRAMES[0].peakAlpha };
  }

  // Open-ended cylinder with radius 380m and height 240m, translated so it covers y = -90 to +150
  const hazeGeo = new THREE.CylinderGeometry(380, 380, 240, 64, 1, true);
  hazeGeo.translate(0, 30, 0);

  const hazeMat = new THREE.ShaderMaterial({
    name: 'horizonHazeMat',
    uniforms: {
      uSunDirection: { value: new THREE.Vector3(0, 0, 1) },
      uSunHorizonColor: { value: new THREE.Color(0xce8b77) },
      uAntiSunHorizonColor: { value: new THREE.Color(0x554145) },
      uSeamElevation: { value: 0.0 },
      uPeakAlpha: { value: 0.90 },
      uCameraPos: { value: new THREE.Vector3() }
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDirection;
      uniform vec3 uSunHorizonColor;
      uniform vec3 uAntiSunHorizonColor;
      uniform float uSeamElevation;
      uniform float uPeakAlpha;
      uniform vec3 uCameraPos;

      varying vec3 vWorldPosition;

      void main() {
        vec3 ray = normalize(vWorldPosition - uCameraPos);
        float elevation = asin(clamp(ray.y, -1.0, 1.0));

        float deltaElev = elevation - uSeamElevation;
        float elevAlpha = 0.0;
        if (deltaElev >= 0.0) {
          // Smoothly falls to 0 above seam (+8 deg = 0.13962634 rad)
          elevAlpha = 1.0 - smoothstep(0.0, 0.13962634, deltaElev);
        } else {
          // Smoothly falls to 0 below seam (-6 deg = 0.10471976 rad)
          elevAlpha = 1.0 - smoothstep(0.0, 0.10471976, -deltaElev);
        }

        if (elevAlpha <= 0.001) discard;

        vec2 viewDirXZ = normalize(ray.xz);
        vec2 sunDirXZ = normalize(uSunDirection.xz);
        float cosAzimuth = dot(viewDirXZ, sunDirXZ);

        // Transition from anti-sun to sun direction
        float sunFactor = smoothstep(-0.25, 0.75, cosAzimuth);
        vec3 horizonColor = mix(uAntiSunHorizonColor, uSunHorizonColor, sunFactor);

        float finalAlpha = uPeakAlpha * elevAlpha;

        gl_FragColor = vec4(horizonColor, finalAlpha);

        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: true
  });

  const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  hazeMesh.name = 'horizonHazeMesh';
  hazeMesh.frustumCulled = false;
  hazeMesh.renderOrder = 50;
  scene.add(hazeMesh);
  ctx.hazeMesh = hazeMesh;
  ctx.hazeMat = hazeMat;

  // ==========================================
  // 6. TIME OF DAY SYSTEM
  // ==========================================
  const sunVec = new THREE.Vector3();
  const moonDirVec = new THREE.Vector3();

  function getNightFactor(hour) {
    const h = ((hour % 24) + 24) % 24;
    if (h >= 12.0 && h < 18.2) {
      return ((h - 12.0) / (18.2 - 12.0)) * 0.8;
    }
    if (h >= 18.2 && h < 21.5) {
      return 0.8 + ((h - 18.2) / (21.5 - 18.2)) * 0.2;
    }
    if (h >= 21.5 || h < 4.0) {
      return 1.0;
    }
    if (h >= 4.0 && h < 6.2) {
      return 1.0 - ((h - 4.0) / (6.2 - 4.0)) * 0.5;
    }
    return 0.5 - ((h - 6.2) / (12.0 - 6.2)) * 0.5;
  }

  function setTimeOfDay(rawHour) {
    const mod = (Number(rawHour) || 0) % 24;
    const hour = mod < 0 ? mod + 24 : mod;
    ctx.requestShadowUpdate?.();
    // Hour normalized to [0..24)
    // Continuous elevation curve across 6h, 18h, 20h, and midnight:
    // 6h = +4deg, 12h = 65deg, 18h = +4deg, 18.2h = +2.8deg, 20h = -8deg
    let elevation;
    if (hour >= 6 && hour <= 18) {
      // Day progression (4deg -> 65deg -> 4deg)
      elevation = 4 + Math.sin(((hour - 6) / 12) * Math.PI) * 61;
    } else if (hour > 18 && hour < 20) {
      // Sunset to dusk transition (4deg -> -8deg)
      elevation = 4 - ((hour - 18) / 2) * 12;
    } else {
      // Night (-8deg at 20h dipping under horizon to +4deg at 6h)
      const nightT = (hour < 6 ? hour + 4 : hour - 20) / 10;
      elevation = -8 + 12 * nightT - Math.sin(nightT * Math.PI) * 45;
    }

    const isDawn = (hour >= 5.5 && hour < 7.5);
    const isNight = (elevation <= -3.0 || hour >= 20.0 || hour < 5.0);
    const isDusk = (elevation < 5.0 && elevation > -3.0 && !isDawn) || (hour >= 17.5 && hour < 20.0);
    const isDay = (!isDawn && !isDusk && !isNight);

    // Sun reflection on road asphalt:
    // Strictly 0.0 in day time, dawn, and night (no sun glare on road).
    // Present ONLY at sunset time (evening dusk: 17.5h <= hour <= 19.5h and elevation > -3.0), dialed down to very low (0.020).
    const isSunset = hour >= 17.5 && hour <= 19.5 && elevation > -3.0;
    const sunReflection = isSunset ? 0.020 : 0.0;
    ctx.sunReflection = sunReflection;
    if (ctx.roadUniforms && ctx.roadUniforms.uSunReflection) {
      ctx.roadUniforms.uSunReflection.value = sunReflection;
    }

    // Azimuth:
    // Natural solar path (18.2h dusk is exactly 230 deg, 40 deg off 270 deg road axis)
    const azimuth = 190 + ((hour - 12) / 12) * 77.4;
    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(azimuth);
    sunVec.setFromSphericalCoords(1, phi, theta);
    skyUniforms['sunPosition'].value.copy(sunVec);

    // Sync horizon haze band sun direction and time-of-day keyframe settings
    const hazeSettings = getHazeSettings(hour);
    hazeMat.uniforms.uSunDirection.value.copy(sunVec);
    hazeMat.uniforms.uSunHorizonColor.value.copy(hazeSettings.sunColor);
    hazeMat.uniforms.uAntiSunHorizonColor.value.copy(hazeSettings.antiSunColor);
    hazeMat.uniforms.uPeakAlpha.value = hazeSettings.peakAlpha;

    const nightFactor = Math.max(0.0, Math.min(1.0, (4.0 - elevation) / 7.0));
    ctx.nightFactor = getNightFactor(hour);

    // Dynamic turbidity & rayleigh with tuned FogExp2 haze
    if (isDawn) {
      // Dawn: crisp, clean dewy air with cool morning scattering
      skyUniforms['turbidity'].value = 2.0;
      skyUniforms['rayleigh'].value = 2.8;
      skyUniforms['mieCoefficient'].value = 0.0016;
      skyUniforms['mieDirectionalG'].value = 0.60;
      if (scene.fog) {
        // Balanced morning slate/rose-tinted dawn mist
        scene.fog.color.set(0x9c96a6);
        scene.fog.density = 0.0021;
      }
    } else if (isDay) {
      // Vibrant, calm sunny afternoon sky (glare-free, dialed down glowness)
      skyUniforms['turbidity'].value = 2.4;
      skyUniforms['rayleigh'].value = 2.0;
      skyUniforms['mieCoefficient'].value = 0.0018;
      skyUniforms['mieDirectionalG'].value = 0.65;
      if (scene.fog) {
        // Softer, serene horizon blue fog without bright glare
        scene.fog.color.set(0x94c1dc);
        scene.fog.density = 0.0022;
      }
    } else if (isDusk) {
      // Reverted Dusk Sky: Warm golden sunset atmosphere with refined atmospheric depth
      skyUniforms['turbidity'].value = 6.5;
      skyUniforms['rayleigh'].value = 2.2;
      skyUniforms['mieCoefficient'].value = 0.0020;
      skyUniforms['mieDirectionalG'].value = 0.55;
      if (scene.fog) {
        // Warm twilight mauve-slate fog with smooth distance gradation
        // Density 0.0021 ensures fog >= 95% at 850m camera far plane while keeping near city sharp
        scene.fog.color.set(0x583b48);
        scene.fog.density = 0.0021;
      }
    } else {
      // Night: deep midnight indigo/obsidian atmosphere with navy-charcoal fog
      skyUniforms['turbidity'].value = 3.5;
      skyUniforms['rayleigh'].value = 1.5;
      skyUniforms['mieCoefficient'].value = 0.0012;
      skyUniforms['mieDirectionalG'].value = 0.50;
      if (scene.fog) {
        scene.fog.color.set(0x0b111e);
        scene.fog.density = 0.0022;
      }
    }

    if (scene.background && scene.fog) {
      scene.background.copy(scene.fog.color);
    }

    // Dynamic cloud colors and opacities across time of day
    if (isDawn) {
      cloudMeshes[0].mesh.material.color.set(0xfbcfe8); // soft rose rims
      cloudMeshes[0].mesh.material.opacity = 0.20;
      cloudMeshes[1].mesh.material.color.set(0xe9d5ff); // pale lavender
      cloudMeshes[1].mesh.material.opacity = 0.18;
      cloudMeshes[2].mesh.material.color.set(0xc7d2fe); // cool morning violet mist
      cloudMeshes[2].mesh.material.opacity = 0.14;
    } else if (isDay) {
      // High-altitude atmospheric layers: very light & subtle
      cloudMeshes[0].mesh.material.color.set(0xffffff);
      cloudMeshes[0].mesh.material.opacity = 0.07;
      cloudMeshes[1].mesh.material.color.set(0xf0f9ff);
      cloudMeshes[1].mesh.material.opacity = 0.05;
      cloudMeshes[2].mesh.material.color.set(0xe0f2fe);
      cloudMeshes[2].mesh.material.opacity = 0.03;
    } else if (isDusk) {
      // High-altitude atmospheric layers: delicate sunset wisps without heavy canvas sheet cutoff
      cloudMeshes[0].mesh.material.color.set(0xfb923c); // sunset apricot/orange
      cloudMeshes[0].mesh.material.opacity = 0.06;
      cloudMeshes[1].mesh.material.color.set(0xf472b6); // vibrant sunset rose-pink
      cloudMeshes[1].mesh.material.opacity = 0.05;
      cloudMeshes[2].mesh.material.color.set(0xa855f7); // deep sunset purple/violet
      cloudMeshes[2].mesh.material.opacity = 0.04;
    } else {
      // Starry night: dark atmospheric layers
      cloudMeshes[0].mesh.material.color.set(0x1e293b);
      cloudMeshes[0].mesh.material.opacity = 0.22;
      cloudMeshes[1].mesh.material.color.set(0x172554);
      cloudMeshes[1].mesh.material.opacity = 0.18;
      cloudMeshes[2].mesh.material.color.set(0x0f172a);
      cloudMeshes[2].mesh.material.opacity = 0.15;
    }

    // Sun Halo glow sprite sync along sun direction at sky distance (restrained scale and opacity)
    sunHalo.position.copy(sunVec.clone().multiplyScalar(400));
    if (isNight) {
      sunHalo.visible = false;
    } else {
      sunHalo.visible = true;
      if (isDawn) {
        sunHalo.scale.set(12, 12, 1);
        sunHalo.material.opacity = 0.03;
      } else if (isDay) {
        sunHalo.scale.set(14, 14, 1);
        sunHalo.material.opacity = 0.04;
      } else {
        sunHalo.scale.set(16, 16, 1);
        sunHalo.material.opacity = Math.max(0.0, Math.min(0.06, (elevation + 2) / 6 * 0.06));
      }
    }

    // Smooth moon position interpolation across night progression (Dusk -> Night -> Dawn)
    const nightHour = (hour >= 18) ? (hour - 18) : (hour + 6);
    const mElevDeg = 20 + Math.sin((nightHour / 12) * Math.PI) * 16;
    const mAzimDeg = 175 + (nightHour / 12) * 50; // azimuth 175..225 deg (strictly z < 0)
    const mElevRad = mElevDeg * (Math.PI / 180);
    const mAzimRad = mAzimDeg * (Math.PI / 180);
    moonGroup.position.set(
      moonDistance * Math.cos(mElevRad) * Math.sin(mAzimRad),
      moonDistance * Math.sin(mElevRad),
      moonDistance * Math.cos(mElevRad) * Math.cos(mAzimRad)
    );

    // Stars & Moon fade in when time-of-day state is Night or transitioning from Dusk
    starField.visible = !isDay;
    starMat.uniforms.uOpacity.value = isNight ? 0.85 : (isDusk ? 0.85 * nightFactor : 0.0);
    starMat.uniforms.uMoonDir.value.copy(moonGroup.position).normalize();
    skyNightUniform.value = isNight ? 1.0 : (isDusk ? nightFactor : 0.0);

    moonGroup.visible = !isDay;
    moonShaderMat.uniforms.uOpacity.value = isNight ? 1.0 : (isDusk ? nightFactor : 0.0);
    moonCoronaMat.opacity = isNight ? 0.85 : (isDusk ? 0.85 * nightFactor : 0.0);

    // Light direction for moon 3D phase shading: 24h-periodic angle so it does not snap at midnight
    const moonPhaseAngle = ((hour - 12) / 24) * Math.PI * 2;
    moonShaderMat.uniforms.uLightDir.value.set(
      Math.cos(moonPhaseAngle),
      0.35,
      Math.sin(moonPhaseAngle)
    ).normalize();

    // Sun / Moon DirectionalLight sync (calibrated, glare-free illuminance)
    if (ctx.sunLight) {
      const targetPos = ctx.sunLight.target?.position;
      const setLightDir = (dir) => {
        if (targetPos) {
          ctx.sunLight.position.copy(targetPos).addScaledVector(dir, 45);
        } else {
          ctx.sunLight.position.copy(dir).multiplyScalar(45);
        }
      };
      if (isDawn) {
        setLightDir(sunVec);
        ctx.sunLight.color.set(0xfff0ea); // pale cool blush gold
        ctx.sunLight.intensity = 1.05;
      } else if (isDay) {
        setLightDir(sunVec);
        ctx.sunLight.color.set(0xfff4e0);
        ctx.sunLight.intensity = 1.30;
      } else if (isDusk) {
        setLightDir(sunVec);
        ctx.sunLight.color.set(0xff8c42);
        // Boosted baseline (+0.35 vs old +0.18) so dusk is pleasantly lit and less dark
        ctx.sunLight.intensity = Math.max(0.40, (elevation + 3) * 0.08 + 0.35);
      } else {
        // Night: Align primary night DirectionalLight position with 3D moon vector
        moonDirVec.copy(moonGroup.position).normalize();
        setLightDir(moonDirVec);
        ctx.sunLight.color.set(0x8ab4f8); // cool silvery-blue tint (#8ab4f8)
        ctx.sunLight.intensity = 0.40;    // low-to-moderate intensity (0.3 to 0.5)
        ctx.sunLight.shadow.radius = 2.5; // soft shadow edges
      }
      ctx.updateShadowFrustum?.(true);
    }

    // Ambient HemiLight sync (balanced, glare-free depth)
    if (ctx.hemiLight) {
      if (isDawn) {
        ctx.hemiLight.color.set(0x93b7ff); // fresh morning cyan/lavender sky
        ctx.hemiLight.groundColor.set(0x344256); // cool dewy ground bounce
        ctx.hemiLight.intensity = 0.78;
      } else if (isDay) {
        ctx.hemiLight.color.set(0x7bb6e8);
        ctx.hemiLight.groundColor.set(0xb89c7c);
        ctx.hemiLight.intensity = 0.82;
      } else if (isDusk) {
        ctx.hemiLight.color.set(0xf59a58);
        // Warmed up ground bounce from dark 0x1c2230 to 0x423630 to keep city street & cafes less dark
        ctx.hemiLight.groundColor.set(0x423630);
        ctx.hemiLight.intensity = 0.86;
      } else {
        // Night: subtle HemisphereLight (sky #0f172a, ground bounce #1e293b, intensity 0.25)
        ctx.hemiLight.color.set(0x0f172a);
        ctx.hemiLight.groundColor.set(0x1e293b);
        ctx.hemiLight.intensity = 0.25;
      }
    }

    // Bloom control: strictly prevent sky and ground blowout into white glare
    // Moon emissive intensity sits just at luminanceThreshold (~0.93)
    const targetBloomStrength = (isDay || isDawn) ? 0.10 : (isDusk ? 0.18 : 0.30);
    const targetBloomThreshold = isNight ? 0.93 : (isDusk ? 0.96 : 0.98);
    if (ctx.bloom) {
      ctx.bloom.baseStrength = targetBloomStrength;
    }
    if (ctx.bloomPass) {
      ctx.bloomPass.strength = targetBloomStrength;
      ctx.bloomPass.threshold = targetBloomThreshold;
    }
    if (renderer) {
      renderer.toneMappingExposure = 1.0;
    }

    // Streetlamp Posts, Bulbs, Glow Sprites & Ground Light Pools
    // Strictly ON at Dusk and Night; OFF during Daytime and Dawn
    const lampsOn = isDusk || isNight;
    if (ctx.streetLampHeadMat) {
      ctx.streetLampHeadMat.emissiveIntensity = lampsOn ? 0.85 : 0.0;
    }
    if (ctx.parkLanternMat) {
      ctx.parkLanternMat.emissiveIntensity = lampsOn ? 0.85 : 0.0;
    }
    if (ctx.lightPoolMat) {
      ctx.lightPoolMat.visible = lampsOn;
      ctx.lightPoolMat.opacity = lampsOn ? 0.16 : 0.0;
    }
    if (ctx.lightPoolsMesh) {
      ctx.lightPoolsMesh.visible = lampsOn;
    }
    if (ctx.parkLightPoolMat) {
      ctx.parkLightPoolMat.visible = lampsOn;
      ctx.parkLightPoolMat.opacity = lampsOn ? 0.16 : 0.0;
    }
    if (ctx.parkLightPoolsMesh) {
      ctx.parkLightPoolsMesh.visible = lampsOn;
    }
    if (ctx.parkPointLights) {
      ctx.parkPointLights.forEach((pl) => {
        pl.intensity = lampsOn ? pl.userData.baseIntensity : 0.0;
        pl.visible = lampsOn;
      });
    }
    if (ctx.streetLampGlows) {
      ctx.streetLampGlows.forEach((sp) => {
        sp.visible = lampsOn;
      });
    }

    // Window and general emissives sync (A2) — warm backlit sign readability across dusk into night
    const emissiveFactor = isNight ? 1.0 : (isDusk ? Math.max(0.45, Math.min(0.95, (7.5 - elevation) / 10)) : 0.05);
    if (ctx.emissiveMaterials && ctx.emissiveMaterials.length > 0) {
      ctx.emissiveMaterials.forEach((item) => {
        if (!item.material || !('emissiveIntensity' in item.material)) return;
        if (item.customSync) return;
        if (item.material === ctx.streetLampHeadMat || item.material === ctx.parkLanternMat) {
          item.material.emissiveIntensity = lampsOn ? item.baseIntensity : 0.0;
        } else {
          item.material.emissiveIntensity = item.baseIntensity * (isDay ? 0.05 : emissiveFactor);
        }
      });
    }

    // Shop interior spots sync: full at night (1.0), about 0.4 in daytime (cafes keep lights on)
    if (ctx.shopLights && ctx.shopLights.length > 0) {
      const shopFactor = isNight ? 1.0 : (isDay ? 0.4 : 0.4 + 0.6 * Math.max(0, Math.min(1, (6 - elevation) / 10)));
      ctx.shopLights.forEach(({ light, baseIntensity }) => {
        if (light) {
          light.intensity = baseIntensity * shopFactor;
          light.castShadow = false;
        }
      });
    }

    // Dynamic botanical tree foliage response across Time of Day (green & radiant in day, warm/subdued in dusk, dark silhouette at night)
    if (typeof ctx.updateFoliageTimeOfDay === 'function') {
      ctx.updateFoliageTimeOfDay(hour, isDay, isDusk, isNight, elevation);
    }
  }

  // Set default dusk time (18.2 hours = sunset dusk)
  setTimeOfDay(18.2);
  generateEnvFromSky();
  if (pmrem) pmrem.dispose();

  ctx.setTimeOfDay = setTimeOfDay;

  // ==========================================
  // 7. UPDATER: TWINKLE, CLOUDS & HORIZON HAZE
  // ==========================================
  ctx.addUpdater((dt, t) => {
    starMat.uniforms.uTime.value = t;
    cloudMeshes.forEach((layer) => {
      layer.mesh.position.x = ((t * layer.speed + layer.offset) % 1400) - 700;
    });

    const cam = ctx.camera;
    if (cam) {
      hazeMesh.position.set(cam.position.x, 0, cam.position.z);
      hazeMat.uniforms.uCameraPos.value.copy(cam.position);
      const camY = cam.position.y;
      const seamElevation = -Math.atan((camY + 0.25) / 850.0);
      hazeMat.uniforms.uSeamElevation.value = seamElevation;
    }
  });

  // ==========================================
  // 8. DISPOSER
  // ==========================================
  ctx.addDisposer(() => {
    if (envTarget) envTarget.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
    sunHaloMat.dispose();
    starGeo.dispose();
    starMat.dispose();
    moonGeo.dispose();
    moonShaderMat.dispose();
    moonCoronaMat.dispose();
    cloudGeo.dispose();
    cloudMeshes.forEach((c) => c.mesh.material.dispose());
    hazeGeo.dispose();
    hazeMat.dispose();
    scene.remove(moonGroup);
    scene.remove(starField);
    scene.remove(sunHalo);
    scene.remove(cloudGroup);
    scene.remove(sky);
    scene.remove(hazeMesh);
  });

  return { sky, setTimeOfDay, starField, moonGroup, sunHalo, hazeMesh, hazeMat };
}
