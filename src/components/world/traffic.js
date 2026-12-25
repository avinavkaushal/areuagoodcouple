import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { makeContactShadowTexture, makeSoftRectGlowTexture, makeTightCircleGlowTexture, createBangalorePlateTexture, createPlateGeometry } from './textures.js';

export function setupTraffic(ctx) {
  const { scene } = ctx;
  const trafficGroup = new THREE.Group();
  trafficGroup.name = 'trafficGroup';
  scene.add(trafficGroup);
  ctx.trafficGroup = trafficGroup;

  const disposables = [];

  function computeLightK(k) {
    const t = Math.max(0, Math.min(1, (k - 0.55) / 0.30));
    return t * t * (3 - 2 * t);
  }

  const initialK = typeof ctx.nightFactor === 'number' ? ctx.nightFactor : 0.8;
  const initialLightK = computeLightK(initialK);

  // Temporary math objects for per-frame updates
  const _pos = new THREE.Vector3();
  const _offset = new THREE.Vector3();
  const _scale = new THREE.Vector3(1, 1, 1);
  const _quat = new THREE.Quaternion();
  const _rollQuat = new THREE.Quaternion();
  const _combinedQuat = new THREE.Quaternion();
  const _mat = new THREE.Matrix4();
  const _AXIS_X = new THREE.Vector3(1, 0, 0);
  const _AXIS_Y = new THREE.Vector3(0, 1, 0);
  const _AXIS_Z = new THREE.Vector3(0, 0, 1);
  const _shQuat = new THREE.Quaternion().setFromAxisAngle(_AXIS_X, -Math.PI / 2);

  // Contact shadow texture & material
  const shadowTex = makeContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  disposables.push(shadowMat);

  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(shadowGeo);

  // Glow plane textures, geometry & materials
  const softRectGlowTex = makeSoftRectGlowTexture();
  const tightCircleGlowTex = makeTightCircleGlowTexture();

  const glowPlaneGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(glowPlaneGeo);

  const headRectGlowMat = new THREE.MeshBasicMaterial({
    map: softRectGlowTex,
    color: 0xffedd5,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    opacity: 0.7
  });
  const headCircleGlowMat = new THREE.MeshBasicMaterial({
    map: tightCircleGlowTex,
    color: 0xffedd5,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    opacity: 0.7
  });
  const headRectHonkMat = new THREE.MeshBasicMaterial({
    map: softRectGlowTex,
    color: 0xffedd5,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    opacity: 0.7
  });
  const headCircleHonkMat = new THREE.MeshBasicMaterial({
    map: tightCircleGlowTex,
    color: 0xffedd5,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    opacity: 0.7
  });
  const tailRectGlowMat = new THREE.MeshBasicMaterial({
    map: softRectGlowTex,
    color: 0xef4444,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    opacity: 0.7
  });
  disposables.push(
    softRectGlowTex,
    tightCircleGlowTex,
    headRectGlowMat,
    headCircleGlowMat,
    headRectHonkMat,
    headCircleHonkMat,
    tailRectGlowMat
  );

  // Common materials
  const blackRubberMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5, metalness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.45, roughness: 0.08 });
  const headLightBulbMat = new THREE.MeshStandardMaterial({ color: 0xfffbeb, emissive: 0xfff0c2, emissiveIntensity: 2.4 });
  const tailLightBulbMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.0 });
  const amberLedMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 2.2 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.85 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.24, metalness: 0.28 });
  const busGreenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.34, metalness: 0.16 });
  const busWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.30, metalness: 0.08 });
  const whitePlateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const riderJacketMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65 });
  const khakiMat = new THREE.MeshStandardMaterial({ color: 0xc29b62, roughness: 0.8 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0x9c6142, roughness: 0.7 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.25, metalness: 0.15 });
  const tukSeatMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.8 });
  const busSeatMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.8 });

  // Shared BMTC side livery texture & material (<=256px, reused on both sides)
  function createBmtcSignTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const c = canvas.getContext('2d');
    c.fillStyle = '#0f3f22';
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#14532d';
    c.fillRect(0, 0, 256, 48);
    c.strokeStyle = '#facc15';
    c.lineWidth = 4;
    c.strokeRect(3, 3, 250, 58);
    c.fillStyle = '#f8fafc';
    c.font = '900 26px sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('BMTC', 14, 27);
    c.fillStyle = '#fde047';
    c.font = 'bold 10px sans-serif';
    c.fillText('BENGALURU', 15, 49);
    c.fillStyle = '#0f172a';
    c.fillRect(102, 8, 144, 48);
    c.fillStyle = '#facc15';
    c.fillRect(105, 11, 138, 42);
    c.fillStyle = '#0f172a';
    c.font = '900 29px monospace';
    c.textAlign = 'center';
    c.fillText('500D', 174, 33);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.isCanvasTexture = false;
    return tex;
  }

  const bmtcSignTex = createBmtcSignTexture();
  const bmtcSignMat = new THREE.MeshStandardMaterial({
    map: bmtcSignTex,
    roughness: 0.30,
    metalness: 0.12
  });

  // Shared BMTC front fascia livery texture & material (<=256px, disposed)
  function createBmtcFasciaTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const c = canvas.getContext('2d');
    c.fillStyle = '#0f3f22';
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = '#14532d';
    c.fillRect(0, 0, 256, 44);
    c.fillStyle = '#facc15';
    c.fillRect(0, 44, 256, 12);
    c.fillStyle = '#0f172a';
    c.fillRect(0, 42, 256, 2);
    c.strokeStyle = '#facc15';
    c.lineWidth = 3;
    c.strokeRect(2, 2, 252, 60);
    c.fillStyle = '#f8fafc';
    c.font = '900 28px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('BMTC', 128, 24);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.isCanvasTexture = false;
    return tex;
  }

  const bmtcFasciaTex = createBmtcFasciaTexture();
  const bmtcFasciaMat = new THREE.MeshStandardMaterial({
    map: bmtcFasciaTex,
    roughness: 0.30,
    metalness: 0.12
  });

  disposables.push(
    blackRubberMat,
    darkMetalMat,
    glassMat,
    headLightBulbMat,
    tailLightBulbMat,
    amberLedMat,
    chromeMat,
    yellowMat,
    busGreenMat,
    busWhiteMat,
    whitePlateMat,
    riderJacketMat,
    khakiMat,
    skinMat,
    helmetMat,
    tukSeatMat,
    busSeatMat,
    bmtcSignTex,
    bmtcSignMat,
    bmtcFasciaTex,
    bmtcFasciaMat
  );

  if (ctx.emissiveMaterials) {
    ctx.emissiveMaterials.push(
      { material: headLightBulbMat, baseIntensity: 2.4, customSync: true },
      { material: tailLightBulbMat, baseIntensity: 2.0, customSync: true },
      { material: amberLedMat, baseIntensity: 2.2, customSync: true }
    );
  }

  // -------------------------------------------------------------
  // PROCEDURAL MODELING HELPERS (Rounded / Extruded / Arch Shapes)
  // -------------------------------------------------------------

  // Extrudes a 2D THREE.Shape along Z and centers it on Z = 0
  function extrudeCentered(shape, depth, bevelSize = 0.02, bevelSegments = 1, curveSegments = 3) {
    const hasBevel = bevelSize > 0 && bevelSegments > 0;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.004, depth - (hasBevel ? bevelSize * 2 : 0)),
      bevelEnabled: hasBevel,
      bevelThickness: bevelSize,
      bevelSize,
      bevelSegments: Math.max(1, bevelSegments),
      curveSegments: Math.max(2, curveSegments)
    });
    geo.translate(0, 0, -depth / 2 + (hasBevel ? bevelSize : 0));
    geo.computeVertexNormals();
    return geo;
  }

  // Builds a smooth 2D polygon with optional per-vertex corner rounding
  function makeRoundedPolygonShape(pts) {
    const shape = new THREE.Shape();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const r = curr[2] || 0;

      if (r > 0.001) {
        const v1x = prev[0] - curr[0];
        const v1y = prev[1] - curr[1];
        const v2x = next[0] - curr[0];
        const v2y = next[1] - curr[1];
        const len1 = Math.hypot(v1x, v1y) || 1;
        const len2 = Math.hypot(v2x, v2y) || 1;
        const d1 = Math.min(r, len1 * 0.45);
        const d2 = Math.min(r, len2 * 0.45);
        const p1x = curr[0] + (v1x / len1) * d1;
        const p1y = curr[1] + (v1y / len1) * d1;
        const p2x = curr[0] + (v2x / len2) * d2;
        const p2y = curr[1] + (v2y / len2) * d2;

        if (i === 0) {
          shape.moveTo(p1x, p1y);
        } else {
          shape.lineTo(p1x, p1y);
        }
        shape.quadraticCurveTo(curr[0], curr[1], p2x, p2y);
      } else if (i === 0) {
        shape.moveTo(curr[0], curr[1]);
      } else {
        shape.lineTo(curr[0], curr[1]);
      }
    }
    shape.closePath();
    return shape;
  }

  // Rounded box via 2D rounded rect + slight bevel
  function makeRoundedBox(w, h, d, radius = 0.04, bevel = 0.015, segs = 2) {
    const r = Math.min(radius, w * 0.45, h * 0.45);
    const hw = Math.max(0.01, w / 2 - bevel);
    const hh = Math.max(0.01, h / 2 - bevel);
    const shape = makeRoundedPolygonShape([
      [-hw, -hh, r],
      [hw, -hh, r],
      [hw, hh, r],
      [-hw, hh, r]
    ]);
    return extrudeCentered(shape, d, bevel, 1, segs);
  }

  // Half-cylinder wheel-arch liner (open toward ground, aligned with Z wheel axis)
  function makeArchLinerGeo(radius, width, segs = 8) {
    const g = new THREE.CylinderGeometry(radius, radius, width, segs, 1, false, -Math.PI / 2, Math.PI);
    g.rotateX(-Math.PI / 2);
    return g;
  }

  // Arched shell geometry (extruded arc band in XY plane along Z)
  function makeArcShellGeo(rx, ry, thickness, widthZ, startAngle, endAngle, segs = 10, bevel = 0.012) {
    const shape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const a = startAngle + (i / segs) * (endAngle - startAngle);
      const x = Math.cos(a) * rx;
      const y = Math.sin(a) * ry;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    for (let i = segs; i >= 0; i--) {
      const a = startAngle + (i / segs) * (endAngle - startAngle);
      const x = Math.cos(a) * (rx - thickness);
      const y = Math.sin(a) * (ry - thickness);
      shape.lineTo(x, y);
    }
    shape.closePath();
    return extrudeCentered(shape, widthZ, bevel, 1, 3);
  }

  // Geometry merger helper (disposes intermediate clones and source geometries)
  function mergeGeometriesTransformed(specs) {
    const transformed = [];
    const sourceGeos = new Set();
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);
    const e = new THREE.Euler();

    for (const spec of specs) {
      if (!spec.keepSource && spec.geometry) {
        sourceGeos.add(spec.geometry);
      }
      let g = spec.geometry.index ? spec.geometry.toNonIndexed() : spec.geometry.clone();
      p.set(spec.position?.[0] || 0, spec.position?.[1] || 0, spec.position?.[2] || 0);
      if (spec.rotation) {
        e.set(spec.rotation[0] || 0, spec.rotation[1] || 0, spec.rotation[2] || 0);
        q.setFromEuler(e);
      } else {
        q.identity();
      }
      s.set(spec.scale?.[0] || 1, spec.scale?.[1] || 1, spec.scale?.[2] || 1);
      m.compose(p, q, s);
      g.applyMatrix4(m);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv && g.attributes.position) {
        const uvs = new Float32Array(g.attributes.position.count * 2);
        g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      }
      transformed.push(g);
    }

    const merged = BufferGeometryUtils.mergeGeometries(transformed, false);
    transformed.forEach((g) => g.dispose());
    sourceGeos.forEach((g) => g.dispose());
    disposables.push(merged);
    return merged;
  }

  // Aligns a cylinder geometry between two 3D endpoints
  function alignCylinder(pStart, pEnd, rStart, rEnd, segs = 6) {
    const dir = new THREE.Vector3().subVectors(pEnd, pStart);
    const len = dir.length();
    const center = new THREE.Vector3().addVectors(pStart, pEnd).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const e = new THREE.Euler().setFromQuaternion(q);
    const geo = new THREE.CylinderGeometry(rEnd, rStart, len, segs);
    return { geometry: geo, position: [center.x, center.y, center.z], rotation: [e.x, e.y, e.z] };
  }

  // Helper to attach baseScale metadata to glow planes
  function createGlowSprite(shape, scaleX, scaleY, x, y, z, yaw = 0) {
    if (typeof shape === 'number') {
      yaw = z;
      z = y;
      y = x;
      x = scaleY;
      scaleY = scaleX;
      scaleX = shape;
      shape = 'rect';
    }
    const mat = shape === 'circle' ? headCircleGlowMat : headRectGlowMat;
    const mesh = new THREE.Mesh(glowPlaneGeo, mat);
    mesh.rotation.y = Math.PI / 2 + (yaw || 0);
    mesh.scale.set(scaleX, scaleY, 1);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 2;
    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = initialLightK > 0.05;
    mesh.userData.baseScaleX = scaleX;
    mesh.userData.baseScaleY = scaleY;
    mesh.userData.shape = shape;
    mesh.userData.isGlow = true;
    return mesh;
  }

  function createTailGlowSprite(shape, scaleX, scaleY, x, y, z, yaw = 0) {
    if (typeof shape === 'number') {
      yaw = z;
      z = y;
      y = x;
      x = scaleY;
      scaleY = scaleX;
      scaleX = shape;
      shape = 'rect';
    }
    const mesh = new THREE.Mesh(glowPlaneGeo, tailRectGlowMat);
    mesh.rotation.y = -Math.PI / 2 + (yaw || 0);
    mesh.scale.set(scaleX, scaleY, 1);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 2;
    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = initialLightK > 0.05;
    mesh.userData.baseScaleX = scaleX;
    mesh.userData.baseScaleY = scaleY;
    mesh.userData.shape = shape;
    mesh.userData.isGlow = true;
    return mesh;
  }

  // -------------------------------------------------------------
  // FLEET CONFIGURATION (4 to 6 vehicles looping with left-hand traffic)
  // -------------------------------------------------------------
  const vehicleConfigs = [
    { type: 'tuktuk', x: -55, z: 6.4, direction: 1, baseSpeed: 7.5, minQ: 0, shadowW: 2.8, shadowD: 1.5, plateNumber: 'KA 05 AA 3412' },
    { type: 'car', color: 0xf8fafc, x: -15, z: 12.1, direction: 1, baseSpeed: 10.5, minQ: 0, shadowW: 4.1, shadowD: 2.0, plateNumber: 'KA 01 AB 1411' },
    { type: 'bus', x: 65, z: 22.8, direction: -1, baseSpeed: 7.0, minQ: 1, shadowW: 8.2, shadowD: 2.8, plateNumber: 'KA 57 F 2841' },
    { type: 'bike', x: 25, z: 17.9, direction: -1, baseSpeed: 11.5, minQ: 2, shadowW: 2.2, shadowD: 0.9, plateNumber: 'KA 03 HM 8820' },
    { type: 'tuktuk', x: -35, z: 17.9, direction: -1, baseSpeed: 8.0, minQ: 2, shadowW: 2.8, shadowD: 1.5, plateNumber: 'KA 04 N 6245' },
    { type: 'car', color: 0xd97706, x: -85, z: 12.1, direction: 1, baseSpeed: 11.0, minQ: 3, shadowW: 4.1, shadowD: 2.0, plateNumber: 'KA 51 ME 7719' }
  ];

  // -------------------------------------------------------------
  // VEHICLE BUILDERS (Merged meshes by material: body, glass, trim, lights)
  // -------------------------------------------------------------

  // 1. SMALL CAR (Maruti/Hyundai-style Compact Indian Hatchback)
  function buildSmallCar(bodyColor, plateNumber = 'KA 01 AB 1411') {
    const car = new THREE.Group();
    const glows = [];
    const tailGlows = [];

    const paintMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.24, metalness: 0.42 });
    disposables.push(paintMat);

    // Continuous lower body profile with sculpted hood slope, beltline & wheel-arch cutouts
    const lowerProfile = makeRoundedPolygonShape([
      [1.80, 0.25, 0.05],
      [1.84, 0.46, 0.08],
      [1.72, 0.68, 0.10],
      [0.82, 0.82, 0.08],
      [-1.40, 0.85, 0.06],
      [-1.74, 0.80, 0.08],
      [-1.80, 0.44, 0.06],
      [-1.74, 0.24, 0.04],
      [-1.43, 0.24, 0.02],
      [-1.33, 0.72, 0.12],
      [-0.77, 0.72, 0.12],
      [-0.67, 0.23, 0.02],
      [0.67, 0.23, 0.02],
      [0.77, 0.72, 0.12],
      [1.33, 0.72, 0.12],
      [1.43, 0.25, 0.02]
    ]);
    const lowerBodyGeo = extrudeCentered(lowerProfile, 1.54, 0.04, 1, 2);

    // Continuous upper greenhouse + roof + rear hatch spoiler lip (narrower for tumblehome taper)
    const cabinProfile = makeRoundedPolygonShape([
      [0.80, 0.80, 0.02],
      [0.32, 1.27, 0.12],
      [-0.96, 1.28, 0.10],
      [-1.24, 1.31, 0.03], // Rear roof spoiler lip
      [-1.28, 1.24, 0.03],
      [-1.58, 0.82, 0.04]
    ]);
    const cabinCoreGeo = extrudeCentered(cabinProfile, 1.22, 0.03, 1, 2);

    // Sculpted wheel arch flares, mirror heads, door handles & hood power bulge
    const archFlareGeo = makeArchLinerGeo(0.39, 0.08, 8);
    const hoodBulgeGeo = makeRoundedBox(0.78, 0.05, 0.96, 0.02, 0.015, 2);
    const mirrorCapGeo = makeRoundedBox(0.14, 0.10, 0.18, 0.03, 0.01, 2);
    const doorHandleGeo = new THREE.BoxGeometry(0.15, 0.035, 0.04);
    const aPillarGeo = new THREE.BoxGeometry(0.07, 0.48, 0.06);
    const bPillarGeo = new THREE.BoxGeometry(0.08, 0.42, 0.05);
    const cPillarGeo = new THREE.BoxGeometry(0.14, 0.48, 0.06);

    const bodyMergedGeo = mergeGeometriesTransformed([
      { geometry: lowerBodyGeo, position: [0, 0, 0] },
      { geometry: cabinCoreGeo, position: [0, 0, 0] },
      { geometry: hoodBulgeGeo, position: [1.24, 0.77, 0], rotation: [0, 0, -0.14] },
      { geometry: archFlareGeo, position: [1.05, 0.32, -0.76], keepSource: true },
      { geometry: archFlareGeo, position: [1.05, 0.32, 0.76], keepSource: true },
      { geometry: archFlareGeo, position: [-1.05, 0.32, -0.76], keepSource: true },
      { geometry: archFlareGeo, position: [-1.05, 0.32, 0.76] },
      { geometry: mirrorCapGeo, position: [0.50, 0.90, -0.84], rotation: [0, 0.15, 0], keepSource: true },
      { geometry: mirrorCapGeo, position: [0.50, 0.90, 0.84], rotation: [0, -0.15, 0] },
      { geometry: doorHandleGeo, position: [0.05, 0.76, -0.78], keepSource: true },
      { geometry: doorHandleGeo, position: [0.05, 0.76, 0.78], keepSource: true },
      { geometry: doorHandleGeo, position: [-0.62, 0.78, -0.78], keepSource: true },
      { geometry: doorHandleGeo, position: [-0.62, 0.78, 0.78] },
      { geometry: aPillarGeo, position: [0.56, 1.03, -0.62], rotation: [0, 0, 0.58], keepSource: true },
      { geometry: aPillarGeo, position: [0.56, 1.03, 0.62], rotation: [0, 0, 0.58] },
      { geometry: bPillarGeo, position: [-0.12, 1.04, -0.64], keepSource: true },
      { geometry: bPillarGeo, position: [-0.12, 1.04, 0.64] },
      { geometry: cPillarGeo, position: [-1.43, 1.03, -0.62], rotation: [0, 0, -0.56], keepSource: true },
      { geometry: cPillarGeo, position: [-1.43, 1.03, 0.62], rotation: [0, 0, -0.56] }
    ]);
    const bodyMesh = new THREE.Mesh(bodyMergedGeo, paintMat);
    car.add(bodyMesh);

    // All-Around Glass: Raked windshield, raked hatch glass, and flush side windows
    const fGlassGeo = makeRoundedBox(0.05, 0.54, 1.16, 0.02, 0.008, 2);
    const rGlassGeo = makeRoundedBox(0.05, 0.48, 1.12, 0.02, 0.008, 2);
    const fsGlassGeo = new THREE.BoxGeometry(0.62, 0.36, 0.04);
    const rsGlassGeo = new THREE.BoxGeometry(0.56, 0.35, 0.04);

    const glassMergedGeo = mergeGeometriesTransformed([
      { geometry: fGlassGeo, position: [0.56, 1.04, 0], rotation: [0, 0, 0.62] },
      { geometry: rGlassGeo, position: [-1.43, 1.03, 0], rotation: [0, 0, -0.58] },
      { geometry: fsGlassGeo, position: [0.22, 1.04, -0.63], keepSource: true },
      { geometry: fsGlassGeo, position: [0.22, 1.04, 0.63] },
      { geometry: rsGlassGeo, position: [-0.48, 1.04, -0.63], keepSource: true },
      { geometry: rsGlassGeo, position: [-0.48, 1.04, 0.63] }
    ]);
    const glassMesh = new THREE.Mesh(glassMergedGeo, glassMat);
    car.add(glassMesh);

    // Dark Metal Trim: Underbody tray, wheel-arch liners, slatted grille, lower cladding, door cut lines, mirror stalks, antenna & wiper
    const underbodyGeo = new THREE.BoxGeometry(3.30, 0.06, 1.38);
    const archLinerGeo = makeArchLinerGeo(0.36, 0.28, 8);
    const sideSkirtGeo = new THREE.BoxGeometry(1.36, 0.08, 0.06);
    const fCladGeo = makeRoundedBox(0.22, 0.16, 1.48, 0.03, 0.01, 2);
    const rCladGeo = makeRoundedBox(0.24, 0.18, 1.48, 0.03, 0.01, 2);
    const grilleBoxGeo = makeRoundedBox(0.08, 0.18, 0.94, 0.03, 0.01, 2);
    const airdamGeo = new THREE.BoxGeometry(0.06, 0.10, 0.88);
    const hlHousingGeo = new THREE.BoxGeometry(0.18, 0.15, 0.28);
    const doorCutVGeo = new THREE.BoxGeometry(0.015, 0.52, 0.02);
    const mirrorStalkGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.12, 6);
    const antennaBaseGeo = new THREE.BoxGeometry(0.14, 0.06, 0.05);
    const antennaMastGeo = new THREE.CylinderGeometry(0.006, 0.012, 0.22, 6);
    const fBracketGeo = new THREE.BoxGeometry(0.02, 0.14, 0.42);
    const rBracketGeo = new THREE.BoxGeometry(0.02, 0.14, 0.42);
    const rWiperGeo = new THREE.BoxGeometry(0.02, 0.28, 0.02);

    const darkTrimMergedGeo = mergeGeometriesTransformed([
      { geometry: underbodyGeo, position: [0, 0.22, 0] },
      { geometry: archLinerGeo, position: [1.05, 0.32, -0.68], keepSource: true },
      { geometry: archLinerGeo, position: [1.05, 0.32, 0.68], keepSource: true },
      { geometry: archLinerGeo, position: [-1.05, 0.32, -0.68], keepSource: true },
      { geometry: archLinerGeo, position: [-1.05, 0.32, 0.68] },
      { geometry: sideSkirtGeo, position: [0, 0.24, -0.76], keepSource: true },
      { geometry: sideSkirtGeo, position: [0, 0.24, 0.76] },
      { geometry: fCladGeo, position: [1.74, 0.28, 0] },
      { geometry: rCladGeo, position: [-1.72, 0.29, 0] },
      { geometry: grilleBoxGeo, position: [1.80, 0.54, 0] },
      { geometry: airdamGeo, position: [1.83, 0.30, 0] },
      { geometry: hlHousingGeo, position: [1.71, 0.60, -0.58], rotation: [0, 0.22, -0.08], keepSource: true },
      { geometry: hlHousingGeo, position: [1.71, 0.60, 0.58], rotation: [0, -0.22, -0.08] },
      { geometry: doorCutVGeo, position: [0.35, 0.54, -0.77], keepSource: true },
      { geometry: doorCutVGeo, position: [0.35, 0.54, 0.77], keepSource: true },
      { geometry: doorCutVGeo, position: [-0.12, 0.54, -0.77], keepSource: true },
      { geometry: doorCutVGeo, position: [-0.12, 0.54, 0.77], keepSource: true },
      { geometry: doorCutVGeo, position: [-0.30, 0.54, -0.77], keepSource: true },
      { geometry: doorCutVGeo, position: [-0.30, 0.54, 0.77] },
      { geometry: mirrorStalkGeo, position: [0.52, 0.86, -0.75], rotation: [0.65, 0, 0], keepSource: true },
      { geometry: mirrorStalkGeo, position: [0.52, 0.86, 0.75], rotation: [-0.65, 0, 0] },
      { geometry: antennaBaseGeo, position: [-0.82, 1.30, 0] },
      { geometry: antennaMastGeo, position: [-0.88, 1.40, 0], rotation: [0, 0, 0.55] },
      { geometry: rWiperGeo, position: [-1.43, 0.94, 0.12], rotation: [0.5, 0, -0.58] },
      { geometry: fBracketGeo, position: [1.85, 0.36, 0] },
      { geometry: rBracketGeo, position: [-1.85, 0.38, 0] }
    ]);
    const darkTrimMesh = new THREE.Mesh(darkTrimMergedGeo, darkMetalMat);
    car.add(darkTrimMesh);

    // Chrome Details: Slatted grille bars, front & rear badges, exhaust tip
    const slatGeo = new THREE.BoxGeometry(0.03, 0.022, 0.88);
    const badgeGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.03, 6);
    const exhaustGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.18, 6);
    const chromeMergedGeo = mergeGeometriesTransformed([
      { geometry: slatGeo, position: [1.84, 0.58, 0], keepSource: true },
      { geometry: slatGeo, position: [1.84, 0.52, 0] },
      { geometry: badgeGeo, position: [1.85, 0.55, 0], rotation: [0, 0, Math.PI / 2], keepSource: true },
      { geometry: badgeGeo, position: [-1.77, 0.76, 0], rotation: [0, 0, Math.PI / 2] },
      { geometry: exhaustGeo, position: [-1.78, 0.24, -0.46], rotation: [0, 0, Math.PI / 2] }
    ]);
    const chromeMesh = new THREE.Mesh(chromeMergedGeo, chromeMat);
    car.add(chromeMesh);

    // License Plates: Front & rear Bangalore plates mounted cleanly on bumpers
    const plateTex = createBangalorePlateTexture(plateNumber, false);
    disposables.push(plateTex);
    const plateMat = new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.35,
      metalness: 0.1
    });
    disposables.push(plateMat);

    const fPlateGeo = createPlateGeometry(0.03, 0.12, 0.38, true);
    const rPlateGeo = createPlateGeometry(0.03, 0.12, 0.38, false);
    const platesMergedGeo = mergeGeometriesTransformed([
      { geometry: fPlateGeo, position: [1.87, 0.36, 0] },
      { geometry: rPlateGeo, position: [-1.87, 0.38, 0] }
    ]);
    const plateMesh = new THREE.Mesh(platesMergedGeo, plateMat);
    car.add(plateMesh);

    // Lights: Wraparound projector lenses + slim DRL strip + slim horizontal LED tail bars + high-mount stop lamp
    const hlMainGeo = new THREE.SphereGeometry(0.065, 7, 5);
    const drlStripGeo = new THREE.BoxGeometry(0.14, 0.025, 0.24);
    const hlMergedGeo = mergeGeometriesTransformed([
      { geometry: hlMainGeo, position: [1.77, 0.61, -0.56], scale: [0.8, 0.9, 1.3], keepSource: true },
      { geometry: hlMainGeo, position: [1.77, 0.61, 0.56], scale: [0.8, 0.9, 1.3] },
      { geometry: drlStripGeo, position: [1.75, 0.55, -0.58], rotation: [0, 0.22, -0.08], keepSource: true },
      { geometry: drlStripGeo, position: [1.75, 0.55, 0.58], rotation: [0, -0.22, -0.08] }
    ]);
    const hlMesh = new THREE.Mesh(hlMergedGeo, headLightBulbMat);
    car.add(hlMesh);

    const tlBarGeo = makeRoundedBox(0.12, 0.08, 0.32, 0.02, 0.008, 2);
    const tlCornerGeo = new THREE.BoxGeometry(0.16, 0.07, 0.06);
    const chmslGeo = new THREE.BoxGeometry(0.03, 0.025, 0.36);
    const tlMergedGeo = mergeGeometriesTransformed([
      { geometry: tlBarGeo, position: [-1.74, 0.72, -0.56], rotation: [0, -0.18, 0], keepSource: true },
      { geometry: tlBarGeo, position: [-1.74, 0.72, 0.56], rotation: [0, 0.18, 0] },
      { geometry: tlCornerGeo, position: [-1.66, 0.74, -0.73], keepSource: true },
      { geometry: tlCornerGeo, position: [-1.66, 0.74, 0.73] },
      { geometry: chmslGeo, position: [-1.27, 1.27, 0] }
    ]);
    const tlMesh = new THREE.Mesh(tlMergedGeo, tailLightBulbMat);
    car.add(tlMesh);

    // Headlight glows
    for (const side of [-0.56, 0.56]) {
      const yaw = side < 0 ? 0.22 : -0.22;
      const gl = createGlowSprite('rect', 0.36, 0.20, 1.86, 0.60, side, yaw);
      car.add(gl);
      glows.push(gl);
    }

    // Dynamic brake taillight glows
    for (const side of [-0.56, 0.56]) {
      const tgl = createTailGlowSprite('rect', 0.44, 0.14, -1.84, 0.72, side);
      car.add(tgl);
      tailGlows.push(tgl);
    }

    const wheelSpecs = [
      { x: 1.05, y: 0.32, z: -0.80, radius: 0.34, width: 0.22, rimType: 'alloy', rim: 'alloy' },
      { x: 1.05, y: 0.32, z: 0.80, radius: 0.34, width: 0.22, rimType: 'alloy', rim: 'alloy' },
      { x: -1.05, y: 0.32, z: -0.80, radius: 0.34, width: 0.22, rimType: 'alloy', rim: 'alloy' },
      { x: -1.05, y: 0.32, z: 0.80, radius: 0.34, width: 0.22, rimType: 'alloy', rim: 'alloy' }
    ];

    return {
      group: car,
      glows,
      tailGlows,
      wheelSpecs,
      radius: 1.9,
      halfLength: 1.85,
      halfWidth: 0.82,
      wheelRadius: 0.34
    };
  }

  // 2. BMTC CITY BUS (Bengaluru Green/White Livery with Rounded Crown, Arch Cutouts & 500D Board)
  function buildCityBus(plateNumber = 'KA 57 F 2841') {
    const bus = new THREE.Group();
    const glows = [];
    const tailGlows = [];

    // 1. Lower Green Body: Continuous side-profile extrusion with rounded corners & sculpted wheel arch cutouts
    const busLowerProfile = makeRoundedPolygonShape([
      [3.80, 0.34, 0.08],
      [3.86, 0.75, 0.10],
      [3.84, 1.36, 0.05],
      [-3.84, 1.36, 0.05],
      [-3.86, 0.75, 0.10],
      [-3.76, 0.36, 0.08],
      [-2.98, 0.36, 0.03],
      [-2.82, 1.00, 0.18],
      [-1.98, 1.00, 0.18],
      [-1.82, 0.34, 0.03],
      [1.62, 0.34, 0.03],
      [1.78, 1.00, 0.18],
      [2.62, 1.00, 0.18],
      [2.78, 0.34, 0.03]
    ]);
    const lowerHullGeo = extrudeCentered(busLowerProfile, 2.44, 0.05, 1, 3);
    const archLipGeo = makeArchLinerGeo(0.56, 0.08, 10);

    const greenMergedGeo = mergeGeometriesTransformed([
      { geometry: lowerHullGeo, position: [0, 0, 0] },
      { geometry: archLipGeo, position: [2.20, 0.48, -1.22], keepSource: true },
      { geometry: archLipGeo, position: [2.20, 0.48, 1.22], keepSource: true },
      { geometry: archLipGeo, position: [-2.40, 0.48, -1.22], keepSource: true },
      { geometry: archLipGeo, position: [-2.40, 0.48, 1.22] }
    ]);
    const lowerBodyMesh = new THREE.Mesh(greenMergedGeo, busGreenMat);
    bus.add(lowerBodyMesh);

    // 2. Upper White Body: Curved roof crown + AC pod + 2 roof hatches + raked front/rear headers + window pillars
    const roofProfile = makeRoundedPolygonShape([
      [3.70, 2.30, 0.05],
      [3.52, 2.68, 0.16],
      [-3.56, 2.68, 0.16],
      [-3.78, 2.30, 0.05]
    ]);
    const roofCrownGeo = extrudeCentered(roofProfile, 2.40, 0.06, 1, 3);
    const roofAcGeo = makeRoundedBox(2.50, 0.20, 1.48, 0.06, 0.02, 2);
    const roofHatchGeo = makeRoundedBox(0.68, 0.08, 0.68, 0.03, 0.01, 2);
    const roofVentGeo = new THREE.BoxGeometry(0.36, 0.06, 0.28);
    const sillBandGeo = new THREE.BoxGeometry(7.64, 0.16, 0.07);
    const fCornerPillarGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.96, 6);
    const rCornerPillarGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.96, 6);
    const pillarGeo = new THREE.BoxGeometry(0.13, 0.88, 0.06);

    const whiteSpecs = [
      { geometry: roofCrownGeo, position: [0, 0, 0] },
      { geometry: roofAcGeo, position: [-0.20, 2.75, 0] },
      { geometry: roofHatchGeo, position: [2.15, 2.71, 0], keepSource: true },
      { geometry: roofHatchGeo, position: [-2.45, 2.71, 0] },
      { geometry: roofVentGeo, position: [1.45, 2.72, -0.58], keepSource: true },
      { geometry: roofVentGeo, position: [1.45, 2.72, 0.58], keepSource: true },
      { geometry: roofVentGeo, position: [-1.75, 2.72, -0.58], keepSource: true },
      { geometry: roofVentGeo, position: [-1.75, 2.72, 0.58] },
      { geometry: sillBandGeo, position: [0, 1.44, 1.20], keepSource: true },
      { geometry: sillBandGeo, position: [0, 1.44, -1.20] },
      { geometry: fCornerPillarGeo, position: [3.76, 1.90, -1.16], rotation: [0, 0, 0.08], keepSource: true },
      { geometry: fCornerPillarGeo, position: [3.76, 1.90, 1.16], rotation: [0, 0, 0.08] },
      { geometry: rCornerPillarGeo, position: [-3.78, 1.90, -1.16], keepSource: true },
      { geometry: rCornerPillarGeo, position: [-3.78, 1.90, 1.16] }
    ];
    [-3.15, -2.10, -1.05, 0, 1.05, 2.10, 3.15].forEach((x) => {
      whiteSpecs.push({ geometry: pillarGeo, position: [x, 1.92, 1.20], keepSource: true });
    });
    [-3.15, -2.10, -1.75, -0.65, 0.25, 1.15, 2.70, 3.75].forEach((x) => {
      whiteSpecs.push({ geometry: pillarGeo, position: [x, 1.92, -1.20], keepSource: true });
    });
    pillarGeo.dispose();

    const whiteMergedGeo = mergeGeometriesTransformed(whiteSpecs);
    const upperBodyMesh = new THREE.Mesh(whiteMergedGeo, busWhiteMat);
    bus.add(upperBodyMesh);

    // 3. BMTC Waist Stripe & Interior Grab Poles / Handles (yellowMat)
    const waistStripeGeo = new THREE.BoxGeometry(7.72, 0.08, 2.47);
    const lowerPinStripeGeo = new THREE.BoxGeometry(7.70, 0.035, 2.46);
    const grabPoleGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.55, 8);
    const overheadRailGeo = new THREE.CylinderGeometry(0.016, 0.016, 5.8, 6);
    const grabLoopGeo = new THREE.BoxGeometry(0.04, 0.16, 0.04);

    const yellowSpecs = [
      { geometry: waistStripeGeo, position: [0, 1.34, 0] },
      { geometry: lowerPinStripeGeo, position: [0, 0.96, 0] },
      { geometry: grabPoleGeo, position: [3.25, 1.32, -1.02], keepSource: true },
      { geometry: grabPoleGeo, position: [-1.20, 1.32, -1.02], keepSource: true },
      { geometry: grabPoleGeo, position: [0.80, 1.50, 0.20] },
      { geometry: overheadRailGeo, position: [0, 2.22, 0.55], rotation: [0, 0, Math.PI / 2] }
    ];
    [-2.0, -0.8, 0.4, 1.6].forEach((gx) => {
      yellowSpecs.push({ geometry: grabLoopGeo, position: [gx, 2.12, 0.55], keepSource: true });
    });
    grabLoopGeo.dispose();

    const yellowMergedGeo = mergeGeometriesTransformed(yellowSpecs);
    const yellowMesh = new THREE.Mesh(yellowMergedGeo, yellowMat);
    bus.add(yellowMesh);

    // 4. Shared BMTC "500D" Side Livery Panels & Front Fascia Panel with Yellow Stripe
    const sideSignGeo = new THREE.PlaneGeometry(1.15, 0.28);
    const bmtcSignMergedGeo = mergeGeometriesTransformed([
      { geometry: sideSignGeo, position: [0.55, 1.15, -1.235], rotation: [0, Math.PI, 0], keepSource: true },
      { geometry: sideSignGeo, position: [0.55, 1.15, 1.235] }
    ]);
    const bmtcSignMesh = new THREE.Mesh(bmtcSignMergedGeo, bmtcSignMat);
    bus.add(bmtcSignMesh);

    const fFasciaGeo = createPlateGeometry(0.02, 0.20, 0.80);
    disposables.push(fFasciaGeo);
    const bmtcFasciaMesh = new THREE.Mesh(fFasciaGeo, bmtcFasciaMat);
    bmtcFasciaMesh.position.set(3.87, 1.10, 0);
    bus.add(bmtcFasciaMesh);

    // 5. Bus Interior Passenger Benches (busSeatMat: dark blue 0x1e3a8a, roughness 0.8)
    const cushionGeo = new THREE.BoxGeometry(0.45, 0.07, 0.85);
    const backrestGeo = new THREE.BoxGeometry(0.07, 0.40, 0.85);

    const seatSpecs = [];
    const rightSideX = [2.0, 1.4, 0.8, 0.2, -0.4, -1.0, -1.6, -2.2, -2.8, -3.3];
    const leftSideX = [2.0, 1.4, 0.8, 0.2, -2.0, -2.6, -3.2];

    for (const x of rightSideX) {
      seatSpecs.push(
        { geometry: cushionGeo, position: [x, 1.585, 0.72], keepSource: true },
        { geometry: backrestGeo, position: [x - 0.19, 1.82, 0.72], keepSource: true }
      );
    }
    for (let i = 0; i < leftSideX.length; i++) {
      const x = leftSideX[i];
      const isLast = i === leftSideX.length - 1;
      seatSpecs.push(
        { geometry: cushionGeo, position: [x, 1.585, -0.72], keepSource: !isLast },
        { geometry: backrestGeo, position: [x - 0.19, 1.82, -0.72], keepSource: !isLast }
      );
    }
    const busSeatMergedGeo = mergeGeometriesTransformed(seatSpecs);
    const busSeatMesh = new THREE.Mesh(busSeatMergedGeo, busSeatMat);
    bus.add(busSeatMesh);

    // 5. Dark Metal Trim: Wheel arch liners, mudflaps, folding doors, cab partition, driver silhouette, wipers & bumpers
    const archLinerGeo = makeArchLinerGeo(0.53, 0.38, 10);
    const mudflapGeo = new THREE.BoxGeometry(0.03, 0.28, 0.36);
    const stepWellGeo = new THREE.BoxGeometry(0.98, 0.48, 0.38);
    const doorFoldLeafGeo = new THREE.BoxGeometry(0.22, 1.58, 0.04);
    const doorMullionGeo = new THREE.BoxGeometry(0.035, 1.62, 0.06);
    const winMidBarGeo = new THREE.BoxGeometry(6.50, 0.028, 0.05);
    const winCenterDivGeo = new THREE.BoxGeometry(0.05, 0.88, 0.06);
    const bumperGeo = makeRoundedBox(0.26, 0.28, 2.46, 0.06, 0.02, 2);
    const grilleGeo = new THREE.BoxGeometry(0.06, 0.34, 1.52);
    const rearLouverGeo = new THREE.BoxGeometry(0.05, 0.035, 1.56);
    const mirrorArmGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6);
    const mirrorHeadGeo = makeRoundedBox(0.12, 0.30, 0.18, 0.03, 0.01, 2);
    const wiperGeo = new THREE.BoxGeometry(0.02, 0.48, 0.025);
    const fPlateHolderGeo = new THREE.BoxGeometry(0.02, 0.18, 0.54);
    const rPlateHolderGeo = new THREE.BoxGeometry(0.02, 0.18, 0.54);
    const ledHousingFGeo = new THREE.BoxGeometry(0.10, 0.26, 1.58);
    // Dark cab partition and driver silhouette behind front windscreen
    const cabPartitionGeo = new THREE.BoxGeometry(0.05, 0.96, 1.08);
    const busDriverSeatGeo = makeRoundedBox(0.36, 0.38, 0.40, 0.04, 0.01, 2);
    const busDriverTorsoGeo = makeRoundedBox(0.24, 0.44, 0.32, 0.05, 0.02, 2);
    const busDriverHeadGeo = new THREE.SphereGeometry(0.11, 7, 6);
    const busDriverCapGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.03, 6);
    const busDriverArmGeo = new THREE.CylinderGeometry(0.038, 0.032, 0.32, 6);
    const busSteerColGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.48, 6);
    const busSteerWheelGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.03, 8);

    const metalSpecs = [
      { geometry: archLinerGeo, position: [2.20, 0.48, -1.08], keepSource: true },
      { geometry: archLinerGeo, position: [2.20, 0.48, 1.08], keepSource: true },
      { geometry: archLinerGeo, position: [-2.40, 0.48, -1.08], keepSource: true },
      { geometry: archLinerGeo, position: [-2.40, 0.48, 1.08] },
      { geometry: mudflapGeo, position: [1.66, 0.26, -1.14], keepSource: true },
      { geometry: mudflapGeo, position: [1.66, 0.26, 1.14], keepSource: true },
      { geometry: mudflapGeo, position: [-2.94, 0.26, -1.14], keepSource: true },
      { geometry: mudflapGeo, position: [-2.94, 0.26, 1.14] },
      { geometry: stepWellGeo, position: [3.25, 0.58, -1.05], keepSource: true },
      { geometry: stepWellGeo, position: [-1.20, 0.58, -1.05] },
      // Folding passenger door panels & center seams
      { geometry: doorFoldLeafGeo, position: [2.91, 1.34, -1.18], rotation: [0, 0.25, 0], keepSource: true },
      { geometry: doorFoldLeafGeo, position: [3.59, 1.34, -1.18], rotation: [0, -0.25, 0], keepSource: true },
      { geometry: doorFoldLeafGeo, position: [-1.54, 1.34, -1.18], rotation: [0, 0.25, 0], keepSource: true },
      { geometry: doorFoldLeafGeo, position: [-0.86, 1.34, -1.18], rotation: [0, -0.25, 0] },
      { geometry: doorMullionGeo, position: [3.25, 1.34, -1.21], keepSource: true },
      { geometry: doorMullionGeo, position: [-1.20, 1.34, -1.21] },
      // Sliding-window horizontal mid-bars
      { geometry: winMidBarGeo, position: [0, 1.88, 1.21], keepSource: true },
      { geometry: winMidBarGeo, position: [0, 1.88, -1.21] },
      { geometry: winCenterDivGeo, position: [3.80, 1.92, 0] },
      { geometry: bumperGeo, position: [3.86, 0.38, 0], keepSource: true },
      { geometry: bumperGeo, position: [-3.86, 0.40, 0] },
      { geometry: fPlateHolderGeo, position: [3.99, 0.42, 0] },
      { geometry: rPlateHolderGeo, position: [-3.99, 0.44, 0] },
      { geometry: grilleGeo, position: [3.86, 0.62, 0] },
      { geometry: ledHousingFGeo, position: [3.77, 2.44, 0] },
      // Dark cab partition & driver seat/cap/steering behind front windscreen
      { geometry: cabPartitionGeo, position: [3.10, 1.85, 0.60] },
      { geometry: busDriverSeatGeo, position: [3.30, 1.48, 0.60] },
      { geometry: busDriverCapGeo, position: [3.38, 2.19, 0.60], rotation: [0, 0, -0.12] },
      { geometry: busSteerColGeo, position: [3.58, 1.62, 0.60], rotation: [0, 0, -0.55] },
      { geometry: busSteerWheelGeo, position: [3.50, 1.80, 0.60], rotation: [0, 0, -0.55] },
      // Tall curved side mirror arms + heads
      { geometry: mirrorArmGeo, position: [3.82, 2.02, -1.32], rotation: [0.22, 0, -0.28], keepSource: true },
      { geometry: mirrorArmGeo, position: [3.82, 2.02, 1.32], rotation: [-0.22, 0, -0.28] },
      { geometry: mirrorHeadGeo, position: [3.92, 1.84, -1.40], keepSource: true },
      { geometry: mirrorHeadGeo, position: [3.92, 1.84, 1.40] },
      // Front twin wipers + pivot caps + rear window wiper
      { geometry: wiperGeo, position: [3.84, 1.62, -0.52], rotation: [0, 0, -0.35], keepSource: true },
      { geometry: wiperGeo, position: [3.84, 1.62, 0.52], rotation: [0, 0, -0.35], keepSource: true },
      { geometry: wiperGeo, position: [-3.84, 1.70, 0.15], rotation: [0, 0, 0.42] }
    ];
    const wiperPivotGeo = new THREE.BoxGeometry(0.04, 0.04, 0.05);
    metalSpecs.push(
      { geometry: wiperPivotGeo, position: [3.84, 1.44, -0.58], keepSource: true },
      { geometry: wiperPivotGeo, position: [3.84, 1.44, 0.46] }
    );
    // Rear engine bay louvers
    [0.62, 0.72, 0.82, 0.92, 1.02].forEach((ly) => {
      metalSpecs.push({ geometry: rearLouverGeo, position: [-3.86, ly, 0], keepSource: true });
    });
    rearLouverGeo.dispose();

    const metalMergedGeo = mergeGeometriesTransformed(metalSpecs);
    const metalMesh = new THREE.Mesh(metalMergedGeo, darkMetalMat);
    bus.add(metalMesh);

    // Bus Driver: Khaki uniform shirt (torso + arms to steering wheel) & skin-tone head (cap stays dark metal)
    const busKhakiMergedGeo = mergeGeometriesTransformed([
      { geometry: busDriverTorsoGeo, position: [3.34, 1.82, 0.60], rotation: [0, 0, -0.10] },
      { geometry: busDriverArmGeo, position: [3.43, 1.80, 0.46], rotation: [0.25, 0, -1.30], keepSource: true },
      { geometry: busDriverArmGeo, position: [3.43, 1.80, 0.74], rotation: [-0.25, 0, -1.30] }
    ]);
    const busKhakiMesh = new THREE.Mesh(busKhakiMergedGeo, khakiMat);
    bus.add(busKhakiMesh);

    const busSkinMergedGeo = mergeGeometriesTransformed([
      { geometry: busDriverHeadGeo, position: [3.36, 2.12, 0.60] }
    ]);
    const busSkinMesh = new THREE.Mesh(busSkinMergedGeo, skinMat);
    bus.add(busSkinMesh);

    // 6. Window Panes (glassMat): Two-piece raked front windscreen, rear window & individual side windows
    const winPaneGeo = new THREE.BoxGeometry(0.88, 0.76, 0.04);
    const winFrontHalfGeo = new THREE.BoxGeometry(0.05, 0.86, 1.06);
    const winRearGeo = new THREE.BoxGeometry(0.05, 0.74, 2.12);

    const glassSpecs = [
      { geometry: winFrontHalfGeo, position: [3.79, 1.92, -0.56], rotation: [0, -0.05, 0.06], keepSource: true },
      { geometry: winFrontHalfGeo, position: [3.79, 1.92, 0.56], rotation: [0, 0.05, 0.06] },
      { geometry: winRearGeo, position: [-3.81, 1.92, 0] }
    ];
    [-2.62, -1.58, -0.52, 0.52, 1.58, 2.62].forEach((x) => {
      glassSpecs.push({ geometry: winPaneGeo, position: [x, 1.92, 1.20], keepSource: true });
    });
    [-2.65, -0.20, 0.70, 1.65].forEach((x) => {
      glassSpecs.push({ geometry: winPaneGeo, position: [x, 1.92, -1.20], keepSource: true });
    });
    winPaneGeo.dispose();

    const glassMergedGeo = mergeGeometriesTransformed(glassSpecs);
    const glassMesh = new THREE.Mesh(glassMergedGeo, glassMat);
    bus.add(glassMesh);

    // 7. Glowing Amber LED Destination Boards: Front main board + side route board + rear route number
    const ledFrontGeo = new THREE.BoxGeometry(0.06, 0.20, 1.48);
    const ledSideGeo = new THREE.BoxGeometry(0.68, 0.16, 0.04);
    const ledRearGeo = new THREE.BoxGeometry(0.05, 0.18, 0.72);
    const ledMergedGeo = mergeGeometriesTransformed([
      { geometry: ledFrontGeo, position: [3.81, 2.44, 0] },
      { geometry: ledSideGeo, position: [1.65, 2.22, -1.21] },
      { geometry: ledRearGeo, position: [-3.82, 2.42, 0] }
    ]);
    const ledMesh = new THREE.Mesh(ledMergedGeo, amberLedMat);
    bus.add(ledMesh);

    // License Plates: Front & rear yellow commercial Bangalore plates
    const busPlateTex = createBangalorePlateTexture(plateNumber, true);
    disposables.push(busPlateTex);
    const busPlateMat = new THREE.MeshStandardMaterial({
      map: busPlateTex,
      roughness: 0.35,
      metalness: 0.1
    });
    disposables.push(busPlateMat);

    const fBusPlateGeo = createPlateGeometry(0.03, 0.16, 0.50, true);
    const rBusPlateGeo = createPlateGeometry(0.03, 0.16, 0.50, false);

    const busPlatesMergedGeo = mergeGeometriesTransformed([
      { geometry: fBusPlateGeo, position: [4.01, 0.42, 0] },
      { geometry: rBusPlateGeo, position: [-4.01, 0.44, 0] }
    ]);
    const busPlateMesh = new THREE.Mesh(busPlatesMergedGeo, busPlateMat);
    bus.add(busPlateMesh);

    // 8. Headlights & Taillights
    const hlGeo = makeRoundedBox(0.08, 0.18, 0.30, 0.03, 0.01, 2);
    const hlMergedGeo = mergeGeometriesTransformed([
      { geometry: hlGeo, position: [3.85, 0.65, -0.92], keepSource: true },
      { geometry: hlGeo, position: [3.85, 0.65, 0.92] }
    ]);
    const hlMesh = new THREE.Mesh(hlMergedGeo, headLightBulbMat);
    bus.add(hlMesh);

    const tlGeo = makeRoundedBox(0.08, 0.26, 0.22, 0.03, 0.01, 2);
    const tlMergedGeo = mergeGeometriesTransformed([
      { geometry: tlGeo, position: [-3.85, 0.72, -0.95], keepSource: true },
      { geometry: tlGeo, position: [-3.85, 0.72, 0.95] }
    ]);
    const tlMesh = new THREE.Mesh(tlMergedGeo, tailLightBulbMat);
    bus.add(tlMesh);

    for (const side of [-0.92, 0.92]) {
      const gl = createGlowSprite('rect', 0.40, 0.24, 3.94, 0.65, side);
      bus.add(gl);
      glows.push(gl);
    }

    for (const side of [-0.95, 0.95]) {
      const tgl = createTailGlowSprite('rect', 0.30, 0.34, -3.94, 0.72, side);
      bus.add(tgl);
      tailGlows.push(tgl);
    }

    const wheelSpecs = [
      { x: 2.2, y: 0.48, z: -1.18, radius: 0.48, width: 0.32, rimType: 'heavy', rim: 'heavy' },
      { x: 2.2, y: 0.48, z: 1.18, radius: 0.48, width: 0.32, rimType: 'heavy', rim: 'heavy' },
      { x: -2.4, y: 0.48, z: -1.18, radius: 0.48, width: 0.32, rimType: 'heavy', rim: 'heavy' },
      { x: -2.4, y: 0.48, z: 1.18, radius: 0.48, width: 0.32, rimType: 'heavy', rim: 'heavy' }
    ];

    return {
      group: bus,
      glows,
      tailGlows,
      wheelSpecs,
      radius: 3.9,
      halfLength: 3.9,
      halfWidth: 1.28,
      wheelRadius: 0.48
    };
  }

  // 3. MOTORCYCLE WITH RIDER (150cc Indian Commuter Bike with Sculpted Tank, Twin Shocks & Articulated Rider)
  function buildMotorcycle(plateNumber = 'KA 03 HM 8820') {
    const bike = new THREE.Group();
    const glows = [];
    const tailGlows = [];

    const bikePaintMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.32, metalness: 0.35 });
    disposables.push(bikePaintMat);

    // 1. Chrome Mechanical Details: Telescopic forks, twin rear shocks, exhaust header, heat shield, grab rail & mirror stalks
    const forkGeo = new THREE.CylinderGeometry(0.022, 0.020, 0.70, 6);
    const shockGeo = new THREE.CylinderGeometry(0.026, 0.024, 0.34, 6);
    const exHeaderGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.56, 6);
    const exShieldGeo = new THREE.CylinderGeometry(0.052, 0.048, 0.38, 6, 1, false, 0, Math.PI);
    const grabRailGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.28, 6);
    const stalkGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6);
    const hlRimGeo = new THREE.CylinderGeometry(0.088, 0.088, 0.03, 8);

    const chromeMergedGeo = mergeGeometriesTransformed([
      { geometry: forkGeo, position: [0.54, 0.58, -0.07], rotation: [0, 0, -0.40], keepSource: true },
      { geometry: forkGeo, position: [0.54, 0.58, 0.07], rotation: [0, 0, -0.40] },
      { geometry: shockGeo, position: [-0.48, 0.45, -0.11], rotation: [0, 0, 0.32], keepSource: true },
      { geometry: shockGeo, position: [-0.48, 0.45, 0.11], rotation: [0, 0, 0.32] },
      { geometry: exHeaderGeo, position: [0.06, 0.28, -0.14], rotation: [0, 0, Math.PI / 2] },
      { geometry: exShieldGeo, position: [-0.40, 0.38, -0.19], rotation: [0, 0, Math.PI / 2 - 0.25] },
      { geometry: grabRailGeo, position: [-0.68, 0.72, 0], rotation: [Math.PI / 2, 0, 0] },
      { geometry: stalkGeo, position: [0.40, 0.96, -0.26], rotation: [-0.25, 0, 0], keepSource: true },
      { geometry: stalkGeo, position: [0.40, 0.96, 0.26], rotation: [0.25, 0, 0] },
      { geometry: hlRimGeo, position: [0.71, 0.76, 0], rotation: [0, 0, Math.PI / 2] }
    ]);
    const chromeMesh = new THREE.Mesh(chromeMergedGeo, chromeMat);
    bike.add(chromeMesh);

    // 2. Dark Metal: Tubular cradle frame, swingarm, chain guard, fork gaiters, stepped seat, engine block, nacelle, mirrors & helmet
    const downtubeGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.52, 6);
    const backboneGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.75, 6);
    const swingarmGeo = new THREE.BoxGeometry(0.52, 0.05, 0.035);
    const chainGuardGeo = new THREE.BoxGeometry(0.46, 0.07, 0.03);
    const gaiterGeo = new THREE.CylinderGeometry(0.030, 0.030, 0.18, 6);
    const seatProfile = makeRoundedPolygonShape([
      [0.05, 0.58, 0.03],
      [-0.28, 0.58, 0.04],
      [-0.36, 0.64, 0.04],
      [-0.68, 0.66, 0.04],
      [-0.68, 0.73, 0.03],
      [-0.32, 0.72, 0.04],
      [-0.22, 0.65, 0.04],
      [0.04, 0.66, 0.03]
    ]);
    const seatGeo = extrudeCentered(seatProfile, 0.24, 0.02, 1, 2);
    const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.60, 6);
    const mirrorHeadGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.025, 6);
    const gaugePodGeo = new THREE.CylinderGeometry(0.045, 0.040, 0.06, 6);
    const engineCoreGeo = new THREE.BoxGeometry(0.32, 0.26, 0.22);
    const engineFinGeo = new THREE.BoxGeometry(0.28, 0.018, 0.25);
    const exBodyGeo = new THREE.CylinderGeometry(0.045, 0.036, 0.56, 6);
    const rMudguardGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.13, 8, 1, false, Math.PI * 0.675, Math.PI * 0.65);
    const nacelleGeo = new THREE.SphereGeometry(0.092, 7, 6);
    const footpegBarGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6);
    const helmetBaseGeo = new THREE.SphereGeometry(0.15, 7, 5);
    const helmetChinGeo = new THREE.BoxGeometry(0.14, 0.09, 0.17);
    const tailBracketGeo = new THREE.BoxGeometry(0.24, 0.04, 0.08);
    const plateHolderGeo = new THREE.BoxGeometry(0.02, 0.16, 0.28);

    const metalMergedGeo = mergeGeometriesTransformed([
      { geometry: downtubeGeo, position: [0.30, 0.48, 0], rotation: [0, 0, 0.52] },
      { geometry: backboneGeo, position: [0.02, 0.58, 0], rotation: [0, 0, -1.35] },
      { geometry: swingarmGeo, position: [-0.40, 0.31, -0.09], keepSource: true },
      { geometry: swingarmGeo, position: [-0.40, 0.31, 0.09] },
      { geometry: chainGuardGeo, position: [-0.42, 0.35, 0.10] },
      { geometry: gaiterGeo, position: [0.56, 0.52, -0.07], rotation: [0, 0, -0.40], keepSource: true },
      { geometry: gaiterGeo, position: [0.56, 0.52, 0.07], rotation: [0, 0, -0.40] },
      { geometry: seatGeo, position: [0, 0, 0] },
      { geometry: handleGeo, position: [0.40, 0.88, 0], rotation: [Math.PI / 2, 0, 0] },
      { geometry: mirrorHeadGeo, position: [0.39, 1.03, -0.29], rotation: [0, 0, Math.PI / 2], keepSource: true },
      { geometry: mirrorHeadGeo, position: [0.39, 1.03, 0.29], rotation: [0, 0, Math.PI / 2] },
      { geometry: gaugePodGeo, position: [0.50, 0.86, -0.05], rotation: [0, 0, -0.45], keepSource: true },
      { geometry: gaugePodGeo, position: [0.50, 0.86, 0.05], rotation: [0, 0, -0.45] },
      { geometry: engineCoreGeo, position: [0.08, 0.38, 0] },
      { geometry: engineFinGeo, position: [0.10, 0.34, 0], keepSource: true },
      { geometry: engineFinGeo, position: [0.10, 0.40, 0], keepSource: true },
      { geometry: engineFinGeo, position: [0.10, 0.46, 0] },
      { geometry: exBodyGeo, position: [-0.40, 0.37, -0.17], rotation: [0, 0, Math.PI / 2 - 0.25] },
      { geometry: rMudguardGeo, position: [-0.65, 0.30, 0], rotation: [Math.PI / 2, 0, -0.25] },
      { geometry: nacelleGeo, position: [0.64, 0.76, 0], scale: [1.1, 0.95, 0.95] },
      { geometry: footpegBarGeo, position: [-0.04, 0.28, 0], rotation: [Math.PI / 2, 0, 0] },
      { geometry: tailBracketGeo, position: [-0.90, 0.52, 0], rotation: [0, 0, -0.32] },
      { geometry: plateHolderGeo, position: [-1.02, 0.46, 0] }
    ]);
    const metalMesh = new THREE.Mesh(metalMergedGeo, darkMetalMat);
    bike.add(metalMesh);

    // Coloured Helmet (replaces dark-metal helmet; keep visor)
    const helmetMergedGeo = mergeGeometriesTransformed([
      { geometry: helmetBaseGeo, position: [-0.08, 1.35, 0], scale: [1.08, 1.0, 0.96] },
      { geometry: helmetChinGeo, position: [0.02, 1.28, 0] }
    ]);
    const helmetMesh = new THREE.Mesh(helmetMergedGeo, helmetMat);
    bike.add(helmetMesh);

    // 3. Articulated Rider: Rounded torso, commuter backpack, articulated arms meeting shoulder & grips, thighs + shins
    const torsoGeo = makeRoundedBox(0.28, 0.48, 0.32, 0.08, 0.02, 2);
    const backpackGeo = new THREE.BoxGeometry(0.15, 0.36, 0.26);
    const thighGeo = new THREE.CylinderGeometry(0.062, 0.052, 0.32, 6);
    const shinGeo = new THREE.CylinderGeometry(0.048, 0.038, 0.32, 6);

    // Shoulders at torso top edge, handlebar grips at (0.40, 0.88, +/-0.30)
    const S_left = new THREE.Vector3(-0.08, 1.15, -0.16);
    const S_right = new THREE.Vector3(-0.08, 1.15, 0.16);
    const E_left = new THREE.Vector3(0.12, 0.96, -0.24);
    const E_right = new THREE.Vector3(0.12, 0.96, 0.24);
    const G_left = new THREE.Vector3(0.40, 0.88, -0.30);
    const G_right = new THREE.Vector3(0.40, 0.88, 0.30);

    const ua_l = alignCylinder(S_left, E_left, 0.048, 0.042);
    const ua_r = alignCylinder(S_right, E_right, 0.048, 0.042);
    const fa_l = alignCylinder(E_left, G_left, 0.040, 0.034);
    const fa_r = alignCylinder(E_right, G_right, 0.040, 0.034);

    const riderMergedGeo = mergeGeometriesTransformed([
      { geometry: torsoGeo, position: [-0.14, 0.96, 0], rotation: [0, 0, -0.22] },
      { geometry: backpackGeo, position: [-0.30, 0.99, 0], rotation: [0, 0, -0.22] },
      ua_l,
      ua_r,
      fa_l,
      fa_r,
      { geometry: thighGeo, position: [-0.04, 0.62, -0.15], rotation: [0, -0.12, -1.15], keepSource: true },
      { geometry: thighGeo, position: [-0.04, 0.62, 0.15], rotation: [0, 0.12, -1.15] },
      { geometry: shinGeo, position: [0.04, 0.42, -0.16], rotation: [0, 0, 0.32], keepSource: true },
      { geometry: shinGeo, position: [0.04, 0.42, 0.16], rotation: [0, 0, 0.32] }
    ]);
    const riderMesh = new THREE.Mesh(riderMergedGeo, riderJacketMat);
    bike.add(riderMesh);
    bike.userData.riderForearmEndLeft = G_left.clone();
    bike.userData.riderForearmEndRight = G_right.clone();

    // 4. Painted Bodywork: Sculpted teardrop fuel tank, side covers, upswept tail cowl & front fender
    const tankSphereGeo = new THREE.SphereGeometry(0.24, 8, 7);
    const sideCoverGeo = new THREE.BoxGeometry(0.28, 0.14, 0.22);
    const tailCowlGeo = new THREE.BoxGeometry(0.30, 0.10, 0.20);
    const fMudguardGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.12, 8, 1, false, Math.PI * 0.675, Math.PI * 0.65);

    const paintMergedGeo = mergeGeometriesTransformed([
      { geometry: tankSphereGeo, position: [0.18, 0.69, 0], rotation: [0, 0, -0.15], scale: [1.22, 0.56, 0.68] },
      { geometry: sideCoverGeo, position: [-0.12, 0.54, 0], rotation: [0, 0, 0.20] },
      { geometry: tailCowlGeo, position: [-0.66, 0.64, 0], rotation: [0, 0, 0.22] },
      { geometry: fMudguardGeo, position: [0.65, 0.30, 0], rotation: [Math.PI / 2, 0, 0.15] }
    ]);
    const paintMesh = new THREE.Mesh(paintMergedGeo, bikePaintMat);
    bike.add(paintMesh);

    // 5. Tinted Glass: Flyscreen & curved helmet visor
    const visorGeo = new THREE.CylinderGeometry(0.155, 0.155, 0.09, 8, 1, false, -Math.PI * 0.35, Math.PI * 0.7);
    const bikeWindscreenGeo = new THREE.BoxGeometry(0.03, 0.18, 0.20);
    const bikeGlassMergedGeo = mergeGeometriesTransformed([
      { geometry: visorGeo, position: [-0.07, 1.35, 0], rotation: [0, Math.PI / 2, 0] },
      { geometry: bikeWindscreenGeo, position: [0.58, 0.90, 0], rotation: [0, 0, -0.38] }
    ]);
    const bikeGlassMesh = new THREE.Mesh(bikeGlassMergedGeo, glassMat);
    bike.add(bikeGlassMesh);

    // 6. Rear License Plate mounted cleanly on tail bracket behind rear tire
    const bikePlateTex = createBangalorePlateTexture(plateNumber, false);
    disposables.push(bikePlateTex);
    const bikePlateMat = new THREE.MeshStandardMaterial({
      map: bikePlateTex,
      roughness: 0.35,
      metalness: 0.1
    });
    disposables.push(bikePlateMat);

    const plateGeo = createPlateGeometry(0.03, 0.14, 0.26, false);
    disposables.push(plateGeo);
    const plateMesh = new THREE.Mesh(plateGeo, bikePlateMat);
    plateMesh.position.set(-1.04, 0.46, 0);
    bike.add(plateMesh);

    // 7. Headlight & Taillight
    const hlSphereGeo = new THREE.SphereGeometry(0.078, 6, 5);
    const hlIndicatorGeo = new THREE.SphereGeometry(0.025, 5, 5);
    const hlMergedGeo = mergeGeometriesTransformed([
      { geometry: hlSphereGeo, position: [0.72, 0.76, 0], scale: [0.6, 1, 1] },
      { geometry: hlIndicatorGeo, position: [0.65, 0.74, -0.16], keepSource: true },
      { geometry: hlIndicatorGeo, position: [0.65, 0.74, 0.16] }
    ]);
    const hlMesh = new THREE.Mesh(hlMergedGeo, headLightBulbMat);
    bike.add(hlMesh);

    const tlGeo = new THREE.BoxGeometry(0.06, 0.09, 0.18);
    disposables.push(tlGeo);
    const tlMesh = new THREE.Mesh(tlGeo, tailLightBulbMat);
    tlMesh.position.set(-0.82, 0.62, 0);
    bike.add(tlMesh);

    const gl = createGlowSprite('circle', 0.24, 0.24, 0.88, 0.76, 0);
    bike.add(gl);
    glows.push(gl);

    const tgl = createTailGlowSprite('rect', 0.22, 0.14, -0.88, 0.62, 0);
    bike.add(tgl);
    tailGlows.push(tgl);

    const wheelSpecs = [
      { x: 0.65, y: 0.30, z: 0, radius: 0.30, width: 0.10, rimType: 'alloy', rim: 'alloy' },
      { x: -0.65, y: 0.30, z: 0, radius: 0.30, width: 0.10, rimType: 'alloy', rim: 'alloy' }
    ];

    return {
      group: bike,
      glows,
      tailGlows,
      wheelSpecs,
      radius: 1.1,
      halfLength: 1.05,
      halfWidth: 0.35,
      wheelRadius: 0.30
    };
  }

  // 4. AUTO TUK-TUK (Bengaluru Yellow/Green Auto Rickshaw with Arched Canvas Hood & Curved Apron)
  function buildTukTuk(plateNumber = 'KA 05 AA 3412') {
    const tuk = new THREE.Group();
    const glows = [];
    const tailGlows = [];

    // 1. Yellow Body: Curved front apron/cowl extrusion + flared front mudguard + rear tub & A-pillars
    const apronProfile = makeRoundedPolygonShape([
      [0.88, 0.34, 0.04],
      [0.96, 0.60, 0.08],
      [0.78, 0.88, 0.08],
      [0.44, 0.90, 0.04],
      [0.44, 0.34, 0.02]
    ]);
    const apronGeo = extrudeCentered(apronProfile, 0.84, 0.03, 1, 2);
    const mudguardGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.20, 8, 1, false, Math.PI * 0.45, Math.PI * 1.1);
    const sideWallGeo = new THREE.BoxGeometry(1.30, 0.26, 0.06);
    const rearWallGeo = new THREE.BoxGeometry(0.06, 0.26, 1.04);
    const hlPodGeo = new THREE.CylinderGeometry(0.095, 0.105, 0.14, 8);
    const aPillarGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.64, 6);
    const roofHeaderGeo = new THREE.BoxGeometry(0.06, 0.08, 0.94);

    const yellowMergedGeo = mergeGeometriesTransformed([
      { geometry: apronGeo, position: [0, 0, 0] },
      { geometry: mudguardGeo, position: [0.95, 0.26, 0], rotation: [Math.PI / 2, 0, 0] },
      { geometry: sideWallGeo, position: [-0.38, 0.52, -0.52], keepSource: true },
      { geometry: sideWallGeo, position: [-0.38, 0.52, 0.52] },
      { geometry: rearWallGeo, position: [-1.00, 0.52, 0] },
      { geometry: hlPodGeo, position: [0.94, 0.62, 0], rotation: [0, 0, Math.PI / 2] },
      { geometry: aPillarGeo, position: [0.42, 1.16, -0.44], rotation: [0, 0, 0.14], keepSource: true },
      { geometry: aPillarGeo, position: [0.42, 1.16, 0.44], rotation: [0, 0, 0.14] },
      { geometry: roofHeaderGeo, position: [0.36, 1.46, 0] }
    ]);
    const yellowMesh = new THREE.Mesh(yellowMergedGeo, yellowMat);
    tuk.add(yellowMesh);

    // Yellow commercial Bangalore registration plates (front apron + rear engine cover)
    const tukPlateTex = createBangalorePlateTexture(plateNumber, true);
    disposables.push(tukPlateTex);
    const tukPlateMat = new THREE.MeshStandardMaterial({
      map: tukPlateTex,
      roughness: 0.35,
      metalness: 0.1
    });
    disposables.push(tukPlateMat);

    const fTukPlateGeo = createPlateGeometry(0.04, 0.12, 0.32, true);
    const rTukPlateGeo = createPlateGeometry(0.04, 0.12, 0.32, false);
    const tukPlatesMergedGeo = mergeGeometriesTransformed([
      { geometry: fTukPlateGeo, position: [0.85, 0.81, 0], rotation: [0, 0, 0.57] },
      { geometry: rTukPlateGeo, position: [-1.07, 0.48, 0] }
    ]);
    const plateMesh = new THREE.Mesh(tukPlatesMergedGeo, tukPlateMat);
    tuk.add(plateMesh);

    // 2. Green Canvas Canopy: Smooth arched roof shell + rear canvas drop flap + rolled side curtains
    const canopyArchGeo = makeArcShellGeo(0.96, 0.38, 0.06, 1.16, 0.18, Math.PI - 0.12, 10, 0.012);
    const rearFlapGeo = makeRoundedBox(0.06, 0.56, 1.08, 0.03, 0.01, 2);
    const rolledCurtainGeo = new THREE.CylinderGeometry(0.038, 0.038, 1.32, 6);

    const greenMergedGeo = mergeGeometriesTransformed([
      { geometry: canopyArchGeo, position: [-0.14, 1.32, 0] },
      { geometry: rearFlapGeo, position: [-0.96, 1.14, 0], rotation: [0, 0, 0.22] },
      { geometry: rolledCurtainGeo, position: [-0.14, 1.40, -0.57], rotation: [0, 0, Math.PI / 2], keepSource: true },
      { geometry: rolledCurtainGeo, position: [-0.14, 1.40, 0.57], rotation: [0, 0, Math.PI / 2] }
    ]);
    const greenMesh = new THREE.Mesh(greenMergedGeo, busGreenMat);
    tuk.add(greenMesh);

    // 3. Tuk-tuk Seating: Passenger bench & driver bucket seat (tukSeatMat: black vinyl 0x1c1917, roughness 0.8)
    const passCushionGeo = makeRoundedBox(0.46, 0.10, 0.95, 0.03, 0.01, 1);
    const passBackrestGeo = makeRoundedBox(0.10, 0.40, 0.95, 0.03, 0.01, 1);
    const dSeatCushionGeo = makeRoundedBox(0.34, 0.09, 0.42, 0.03, 0.01, 1);
    const dSeatBackrestGeo = makeRoundedBox(0.08, 0.28, 0.42, 0.03, 0.01, 1);

    const tukSeatMergedGeo = mergeGeometriesTransformed([
      { geometry: passCushionGeo, position: [-0.55, 0.47, 0] },
      { geometry: passBackrestGeo, position: [-0.80, 0.74, 0], rotation: [0, 0, 0.12] },
      { geometry: dSeatCushionGeo, position: [0.02, 0.48, 0] },
      { geometry: dSeatBackrestGeo, position: [-0.14, 0.64, 0], rotation: [0, 0, 0.10] }
    ]);
    const tukSeatMesh = new THREE.Mesh(tukSeatMergedGeo, tukSeatMat);
    tuk.add(tukSeatMesh);

    // 4. Dark Metal: Black lower body tub, rear wheel arches, engine louvers, handlebars, fare meter, wiper & capped driver
    const lowerBlackTubGeo = makeRoundedBox(1.42, 0.22, 1.12, 0.03, 0.01, 1);
    const floorGeo = new THREE.BoxGeometry(1.75, 0.07, 1.04);
    const rearArchGeo = makeArchLinerGeo(0.28, 0.18, 8);
    const strutGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.85, 6);
    const steerColGeo = new THREE.CylinderGeometry(0.020, 0.020, 0.56, 6);
    const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.54, 6);
    const meterBoxGeo = new THREE.BoxGeometry(0.11, 0.10, 0.13);
    const mirrorArmGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.18, 6);
    const mirrorHeadGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.02, 6);
    const wiperGeo = new THREE.BoxGeometry(0.02, 0.34, 0.02);
    const engineLouverGeo = new THREE.BoxGeometry(0.04, 0.025, 0.58);
    const bumperGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.12, 6);
    const driverCapBrimGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.02, 6);
    const driverCapCrownGeo = new THREE.CylinderGeometry(0.10, 0.11, 0.05, 6);
    // Roof luggage rail perimeter & subtle windshield bezel trim (clear of center raycast)
    const railSideGeo = new THREE.BoxGeometry(0.76, 0.025, 0.025);
    const railCrossGeo = new THREE.BoxGeometry(0.025, 0.025, 0.86);
    const railPostGeo = new THREE.BoxGeometry(0.022, 0.075, 0.022);
    const wsTrimTopGeo = new THREE.BoxGeometry(0.05, 0.03, 0.90);
    const wsTrimSideGeo = new THREE.BoxGeometry(0.045, 0.56, 0.03);

    const metalSpecs = [
      { geometry: lowerBlackTubGeo, position: [-0.35, 0.36, 0] },
      { geometry: floorGeo, position: [-0.05, 0.25, 0] },
      { geometry: rearArchGeo, position: [-0.68, 0.24, -0.56], keepSource: true },
      { geometry: rearArchGeo, position: [-0.68, 0.24, 0.56] },
      { geometry: strutGeo, position: [-0.52, 1.08, -0.50], keepSource: true },
      { geometry: strutGeo, position: [-0.52, 1.08, 0.50] },
      { geometry: steerColGeo, position: [0.46, 0.58, 0], rotation: [0, 0, -0.24] },
      { geometry: handleGeo, position: [0.38, 0.84, 0], rotation: [Math.PI / 2, 0, 0] },
      { geometry: meterBoxGeo, position: [0.36, 0.89, -0.26] },
      { geometry: mirrorArmGeo, position: [0.46, 1.08, -0.52], rotation: [-0.5, 0, 0], keepSource: true },
      { geometry: mirrorArmGeo, position: [0.46, 1.08, 0.52], rotation: [0.5, 0, 0] },
      { geometry: mirrorHeadGeo, position: [0.46, 1.12, -0.60], rotation: [0, 0, Math.PI / 2], keepSource: true },
      { geometry: mirrorHeadGeo, position: [0.46, 1.12, 0.60], rotation: [0, 0, Math.PI / 2] },
      { geometry: wiperGeo, position: [0.45, 1.18, 0.08], rotation: [0, 0, 0.14] },
      { geometry: bumperGeo, position: [-1.07, 0.32, 0], rotation: [Math.PI / 2, 0, 0] },
      { geometry: driverCapBrimGeo, position: [0.09, 1.16, 0], rotation: [0, 0, -0.15] },
      { geometry: driverCapCrownGeo, position: [0.06, 1.18, 0], rotation: [0, 0, -0.12] },
      { geometry: railSideGeo, position: [-0.48, 1.72, -0.43], keepSource: true },
      { geometry: railSideGeo, position: [-0.48, 1.72, 0.43] },
      { geometry: railCrossGeo, position: [-0.86, 1.72, 0], keepSource: true },
      { geometry: railCrossGeo, position: [-0.10, 1.72, 0] },
      { geometry: railPostGeo, position: [-0.85, 1.66, -0.43], keepSource: true },
      { geometry: railPostGeo, position: [-0.85, 1.66, 0.43], keepSource: true },
      { geometry: railPostGeo, position: [-0.11, 1.66, -0.43], keepSource: true },
      { geometry: railPostGeo, position: [-0.11, 1.66, 0.43] },
      { geometry: wsTrimTopGeo, position: [0.38, 1.43, 0], rotation: [0, 0, 0.14], keepSource: true },
      { geometry: wsTrimTopGeo, position: [0.45, 0.90, 0], rotation: [0, 0, 0.14] },
      { geometry: wsTrimSideGeo, position: [0.42, 1.16, -0.435], rotation: [0, 0, 0.14], keepSource: true },
      { geometry: wsTrimSideGeo, position: [0.42, 1.16, 0.435], rotation: [0, 0, 0.14] }
    ];
    [0.54, 0.61, 0.68].forEach((ly) => {
      metalSpecs.push({ geometry: engineLouverGeo, position: [-1.04, ly, 0], keepSource: true });
    });
    engineLouverGeo.dispose();

    const metalMergedGeo = mergeGeometriesTransformed(metalSpecs);
    const metalMesh = new THREE.Mesh(metalMergedGeo, darkMetalMat);
    tuk.add(metalMesh);

    // 5. Re-posed Auto Driver: Khaki uniform (torso, thighs, shins, arms) & skin-tone head
    const driverTorsoGeo = makeRoundedBox(0.26, 0.42, 0.30, 0.06, 0.02, 1);
    const driverThighGeo = makeRoundedBox(0.30, 0.12, 0.12, 0.03, 0.01, 1);
    const driverHeadGeo = new THREE.SphereGeometry(0.115, 7, 6);

    const shin_l = alignCylinder(new THREE.Vector3(0.32, 0.56, -0.11), new THREE.Vector3(0.36, 0.31, -0.11), 0.040, 0.034, 6);
    const shin_r = alignCylinder(new THREE.Vector3(0.32, 0.56, 0.11), new THREE.Vector3(0.36, 0.31, 0.11), 0.040, 0.034, 6);
    const arm_l = alignCylinder(new THREE.Vector3(0.10, 0.92, -0.18), new THREE.Vector3(0.38, 0.84, -0.22), 0.038, 0.032, 6);
    const arm_r = alignCylinder(new THREE.Vector3(0.10, 0.92, 0.18), new THREE.Vector3(0.38, 0.84, 0.22), 0.038, 0.032, 6);

    const khakiMergedGeo = mergeGeometriesTransformed([
      { geometry: driverTorsoGeo, position: [0.03, 0.78, 0], rotation: [0, 0, -0.10] },
      { geometry: driverThighGeo, position: [0.18, 0.56, -0.11], keepSource: true },
      { geometry: driverThighGeo, position: [0.18, 0.56, 0.11] },
      shin_l,
      shin_r,
      arm_l,
      arm_r
    ]);
    const khakiMesh = new THREE.Mesh(khakiMergedGeo, khakiMat);
    tuk.add(khakiMesh);

    const skinMergedGeo = mergeGeometriesTransformed([
      { geometry: driverHeadGeo, position: [0.05, 1.10, 0] }
    ]);
    const skinMesh = new THREE.Mesh(skinMergedGeo, skinMat);
    tuk.add(skinMesh);

    // 4. Raked Narrow Windshield (glassMat)
    const windshieldGeo = new THREE.BoxGeometry(0.04, 0.54, 0.86);
    disposables.push(windshieldGeo);
    const windshield = new THREE.Mesh(windshieldGeo, glassMat);
    windshield.position.set(0.42, 1.16, 0);
    windshield.rotation.z = 0.14;
    tuk.add(windshield);

    // 5. Headlight & Taillights
    const hlSphereGeo = new THREE.SphereGeometry(0.082, 7, 6);
    const hlIndGeo = new THREE.SphereGeometry(0.032, 5, 5);
    const hlMergedGeo = mergeGeometriesTransformed([
      { geometry: hlSphereGeo, position: [1.02, 0.62, 0], scale: [0.65, 1, 1] },
      { geometry: hlIndGeo, position: [0.78, 0.68, -0.38], keepSource: true },
      { geometry: hlIndGeo, position: [0.78, 0.68, 0.38] }
    ]);
    const hl = new THREE.Mesh(hlMergedGeo, headLightBulbMat);
    tuk.add(hl);

    const tlGeo = new THREE.BoxGeometry(0.06, 0.12, 0.16);
    const tlMergedGeo = mergeGeometriesTransformed([
      { geometry: tlGeo, position: [-1.05, 0.68, -0.42], keepSource: true },
      { geometry: tlGeo, position: [-1.05, 0.68, 0.42] }
    ]);
    const tlMesh = new THREE.Mesh(tlMergedGeo, tailLightBulbMat);
    tuk.add(tlMesh);

    const gl = createGlowSprite('circle', 0.26, 0.26, 1.10, 0.62, 0);
    tuk.add(gl);
    glows.push(gl);

    for (const side of [-0.42, 0.42]) {
      const tgl = createTailGlowSprite('rect', 0.22, 0.18, -1.11, 0.68, side);
      tuk.add(tgl);
      tailGlows.push(tgl);
    }

    const wheelSpecs = [
      { x: 0.95, y: 0.24, z: 0, radius: 0.24, width: 0.13, rimType: 'stamped', rim: 'stamped' },
      { x: -0.68, y: 0.24, z: -0.56, radius: 0.24, width: 0.13, rimType: 'stamped', rim: 'stamped' },
      { x: -0.68, y: 0.24, z: 0.56, radius: 0.24, width: 0.13, rimType: 'stamped', rim: 'stamped' }
    ];

    return {
      group: tuk,
      glows,
      tailGlows,
      wheelSpecs,
      radius: 1.5,
      halfLength: 1.4,
      halfWidth: 0.65,
      wheelRadius: 0.24
    };
  }

  // Build each vehicle
  const vehicles = vehicleConfigs.map((cfg, idx) => {
    let built;
    if (cfg.type === 'tuktuk') {
      built = buildTukTuk(cfg.plateNumber);
    } else if (cfg.type === 'car') {
      built = buildSmallCar(cfg.color, cfg.plateNumber);
    } else if (cfg.type === 'bus') {
      built = buildCityBus(cfg.plateNumber);
    } else {
      built = buildMotorcycle(cfg.plateNumber);
    }

    const rotY = cfg.direction > 0 ? 0 : Math.PI;
    built.group.position.set(cfg.x, -0.22, cfg.z);
    built.group.rotation.y = rotY;
    trafficGroup.add(built.group);

    // Proxy wheel objects for compatibility with updater and tests
    const wheels = built.wheelSpecs.map(() => ({ rotation: { z: 0 } }));

    // Proxy shadow object
    const shadow = {
      position: { x: cfg.x, y: -0.235, z: cfg.z },
      visible: true
    };

    return {
      index: idx,
      type: cfg.type,
      plateNumber: cfg.plateNumber,
      group: built.group,
      wheels,
      wheelSpecs: built.wheelSpecs,
      glows: built.glows,
      tailGlows: built.tailGlows || [],
      shadow,
      shadowW: cfg.shadowW,
      shadowD: cfg.shadowD,
      x: cfg.x,
      z: cfg.z,
      baseY: -0.22,
      direction: cfg.direction,
      baseSpeed: cfg.baseSpeed,
      currentSpeed: cfg.baseSpeed,
      targetSpeed: cfg.baseSpeed,
      isBraking: false,
      radius: built.radius,
      halfLength: built.halfLength,
      halfWidth: built.halfWidth,
      wheelRadius: built.wheelRadius,
      minQ: cfg.minQ,
      bobPhase: idx * 1.618,
      honkTimer: 0,
      farAccumulator: 0,
      canCastShadow: false,
      active: true
    };
  });

  // -------------------------------------------------------------
  // INSTANCED WHEEL SYSTEM (Outer rubber tire + 3 Specialized Rim Styles)
  // -------------------------------------------------------------
  const unitTireGeo = new THREE.CylinderGeometry(1, 1, 1, 16);
  unitTireGeo.rotateX(Math.PI / 2);
  disposables.push(unitTireGeo);

  // 1. Car & Bike Alloy Rim (6-spoke star alloy wheel with center hub)
  const rimDiscGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.92, 12);
  const rimHubGeo = new THREE.CylinderGeometry(0.22, 0.22, 1.08, 10);
  const rimSpokeGeo = new THREE.BoxGeometry(1.12, 0.14, 1.04);
  const rimCenterCapGeo = new THREE.CylinderGeometry(0.12, 0.12, 1.12, 6);
  const alloyRimGeo = mergeGeometriesTransformed([
    { geometry: rimDiscGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: rimHubGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: rimSpokeGeo, rotation: [0, 0, 0], keepSource: true },
    { geometry: rimSpokeGeo, rotation: [0, 0, Math.PI / 3], keepSource: true },
    { geometry: rimSpokeGeo, rotation: [0, 0, (2 * Math.PI) / 3] },
    { geometry: rimCenterCapGeo, rotation: [Math.PI / 2, 0, 0] }
  ]);

  // 2. Bus Heavy-Duty Rim (Deep-dish commercial steel wheel with recessed hub, ventilation slots & 6 lug bolts)
  const heavyOuterGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.92, 16);
  const heavyDishGeo = new THREE.CylinderGeometry(0.48, 0.58, 0.88, 14);
  const heavyHubGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.08, 12);
  const heavySpokeRibGeo = new THREE.BoxGeometry(0.96, 0.15, 0.82);
  const heavyBoltGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.12, 6);

  const heavySpecs = [
    { geometry: heavyOuterGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: heavyDishGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: heavyHubGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: heavySpokeRibGeo, rotation: [0, 0, 0], keepSource: true },
    { geometry: heavySpokeRibGeo, rotation: [0, 0, Math.PI / 3], keepSource: true },
    { geometry: heavySpokeRibGeo, rotation: [0, 0, (2 * Math.PI) / 3] }
  ];
  for (let b = 0; b < 6; b++) {
    const angle = (b * Math.PI) / 3;
    heavySpecs.push({
      geometry: heavyBoltGeo,
      position: [0.32 * Math.cos(angle), 0.32 * Math.sin(angle), 0],
      rotation: [Math.PI / 2, 0, 0],
      keepSource: true
    });
  }
  heavyBoltGeo.dispose();
  const heavyRimGeo = mergeGeometriesTransformed(heavySpecs);

  // 3. Auto Rickshaw Stamped Steel Rim (Small stamped dish with raised center bolt cap & lug studs)
  const stampedDishGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.92, 14);
  const stampedLipGeo = new THREE.CylinderGeometry(0.66, 0.66, 0.80, 14);
  const stampedDepGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.98, 12);
  const stampedCapGeo = new THREE.CylinderGeometry(0.18, 0.20, 1.12, 6);
  const stampedStudGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.08, 6);

  const stampedSpecs = [
    { geometry: stampedDishGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: stampedLipGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: stampedDepGeo, rotation: [Math.PI / 2, 0, 0] },
    { geometry: stampedCapGeo, rotation: [Math.PI / 2, 0, 0] }
  ];
  for (let s = 0; s < 4; s++) {
    const angle = (s * Math.PI) / 2;
    stampedSpecs.push({
      geometry: stampedStudGeo,
      position: [0.26 * Math.cos(angle), 0.26 * Math.sin(angle), 0],
      rotation: [Math.PI / 2, 0, 0],
      keepSource: true
    });
  }
  stampedStudGeo.dispose();
  const stampedRimGeo = mergeGeometriesTransformed(stampedSpecs);

  // Dynamically compute total wheels across fleet by rim type
  const totalAlloyWheels = vehicles.reduce((sum, v) => sum + v.wheelSpecs.filter((w) => (w.rimType || w.rim) === 'alloy').length, 0);
  const totalHeavyWheels = vehicles.reduce((sum, v) => sum + v.wheelSpecs.filter((w) => (w.rimType || w.rim) === 'heavy').length, 0);
  const totalStampedWheels = vehicles.reduce((sum, v) => sum + v.wheelSpecs.filter((w) => (w.rimType || w.rim) === 'stamped').length, 0);
  const totalWheels = totalAlloyWheels + totalHeavyWheels + totalStampedWheels;

  const instTires = new THREE.InstancedMesh(unitTireGeo, blackRubberMat, totalWheels);
  const instRimsAlloy = totalAlloyWheels > 0 ? new THREE.InstancedMesh(alloyRimGeo, chromeMat, totalAlloyWheels) : null;
  const instRimsHeavy = totalHeavyWheels > 0 ? new THREE.InstancedMesh(heavyRimGeo, darkMetalMat, totalHeavyWheels) : null;
  const instRimsStamped = totalStampedWheels > 0 ? new THREE.InstancedMesh(stampedRimGeo, yellowMat, totalStampedWheels) : null;

  instTires.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instTires.frustumCulled = false;
  trafficGroup.add(instTires);
  disposables.push(instTires);

  if (instRimsAlloy) {
    instRimsAlloy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instRimsAlloy.frustumCulled = false;
    trafficGroup.add(instRimsAlloy);
    disposables.push(instRimsAlloy);
  }
  if (instRimsHeavy) {
    instRimsHeavy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instRimsHeavy.frustumCulled = false;
    trafficGroup.add(instRimsHeavy);
    disposables.push(instRimsHeavy);
  }
  if (instRimsStamped) {
    instRimsStamped.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instRimsStamped.frustumCulled = false;
    trafficGroup.add(instRimsStamped);
    disposables.push(instRimsStamped);
  }

  // -------------------------------------------------------------
  // INSTANCED VEHICLE SHADOW SYSTEM
  // -------------------------------------------------------------
  const instShadows = new THREE.InstancedMesh(shadowGeo, shadowMat, vehicles.length);
  instShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instShadows.frustumCulled = false;
  trafficGroup.add(instShadows);
  disposables.push(instShadows);

  // -------------------------------------------------------------
  // HONK FEATURE (Timer-driven, drift-free)
  // -------------------------------------------------------------
  function honk(vehicleIndex) {
    const vIdx = vehicleIndex !== undefined ? vehicleIndex : 0;
    const v = vehicles[vIdx] || vehicles[0];
    if (!v || !v.active) return;

    v.honkTimer = 0.24;
    v.glows.forEach((gl) => {
      const bx = gl.userData.baseScaleX || 0.4;
      const by = gl.userData.baseScaleY || 0.24;
      gl.scale.set(bx * 1.25, by * 1.25, 1);
      gl.material = gl.userData.shape === 'circle' ? headCircleHonkMat : headRectHonkMat;
      gl.visible = true;
    });
  }

  ctx.traffic = {
    honk,
    getCount: () => vehicles.filter((v) => v.active).length,
    getVehicles: () => vehicles
  };

  // -------------------------------------------------------------
  // TIME OF DAY LIGHTING SYNC & THROTTLING
  // -------------------------------------------------------------
  let lastAppliedLightK = -1;

  function syncLighting(lightK) {
    headLightBulbMat.emissiveIntensity = 2.4 * (0.05 + 0.95 * lightK);
    tailLightBulbMat.emissiveIntensity = 2.0 * (0.25 + 0.75 * lightK);
    amberLedMat.emissiveIntensity = 2.2 * (0.6 + 0.4 * lightK);

    const headOpacity = lightK * 0.7;
    headRectGlowMat.opacity = headOpacity;
    headCircleGlowMat.opacity = headOpacity;
    tailRectGlowMat.opacity = 0.7;
  }

  syncLighting(initialLightK);
  lastAppliedLightK = initialLightK;

  // -------------------------------------------------------------
  // 5 Hz AI DECISION LOOP & PER-FRAME MOVEMENT
  // -------------------------------------------------------------
  let aiAccumulator = 0;
  let trafficSimAccumulator = 0;
  const ZEBRA_X = 15.0;

  const trafficUpdater = function trafficUpdater(dt, t) {
    if (ctx.pacing) {
      if (ctx.pacing.getProfile() === 'hidden') return;
      trafficSimAccumulator += dt;
      const simInterval = (ctx.isEcoMode || ctx.pacing.getProfile() === 'idle') ? (1 / 15) : (1 / 30);
      if (trafficSimAccumulator < simInterval) return;
      dt = trafficSimAccumulator;
      trafficSimAccumulator = 0;
    }

    aiAccumulator += dt;
    const shouldRunAI = aiAccumulator >= 0.2; // 5 Hz
    if (shouldRunAI) {
      aiAccumulator = 0;
    }

    const playerPos = ctx.player?.position;
    const camPos = ctx.camera?.position;
    const isPlayerCrossing =
      playerPos &&
      playerPos.z >= 2.89 &&
      playerPos.z <= 27.11 &&
      playerPos.x >= 13.5 &&
      playerPos.x <= 16.5;

    let isPedCrossing = !!ctx.isPedestrianOnCrossing;
    if (!isPedCrossing && ctx.pedestrians?.getPedestrians) {
      const peds = ctx.pedestrians.getPedestrians();
      for (let pIdx = 0; pIdx < peds.length; pIdx++) {
        const ped = peds[pIdx];
        if (!ped.active) continue;
        const px = ped.collider ? ped.collider.x : ped.x;
        const pz = ped.collider ? ped.collider.z : ped.z;
        if (
          px >= 13.5 &&
          px <= 16.5 &&
          pz >= 2.89 &&
          pz <= 27.11
        ) {
          isPedCrossing = true;
          break;
        }
      }
    }

    const isCrossingOccupied = isPedCrossing || isPlayerCrossing;

    const numVehicles = vehicles.length;

    const k = typeof ctx.nightFactor === 'number' ? ctx.nightFactor : 0.8;
    const lightK = computeLightK(k);
    if (Math.abs(lightK - lastAppliedLightK) > 0.01) {
      lastAppliedLightK = lightK;
      syncLighting(lightK);
    }

    for (let i = 0; i < numVehicles; i++) {
      const v = vehicles[i];
      if (!v.active) continue;

      // Update honk glow timer without setTimeout drift or mutating shared headlight materials
      if (v.honkTimer > 0) {
        v.honkTimer -= dt;
        if (v.honkTimer <= 0) {
          v.honkTimer = 0;
          v.glows.forEach((gl) => {
            gl.scale.set(gl.userData.baseScaleX, gl.userData.baseScaleY, 1);
            gl.material = gl.userData.shape === 'circle' ? headCircleGlowMat : headRectGlowMat;
          });
        }
      }

      // Headlight glow sprite visibility (visible when lightK > 0.05 OR honking)
      const headVisible = (lightK > 0.05) || (v.honkTimer > 0);
      for (let g = 0; g < v.glows.length; g++) {
        v.glows[g].visible = headVisible;
      }

      // Tail glow sprite visibility (visible when lightK > 0.05 OR braking)
      const tailVisible = (lightK > 0.05) || v.isBraking;
      for (let g = 0; g < v.tailGlows.length; g++) {
        v.tailGlows[g].visible = tailVisible;
      }

      // Distance culling & rate throttling for far vehicles (> 60m at 10 Hz)
      if (shouldRunAI) {
        v.aiPending = true;
      }
      let stepDt = dt;
      if (camPos) {
        const distToCam = Math.hypot(v.x - camPos.x, v.z - camPos.z);
        if (distToCam > 60) {
          v.farAccumulator = (v.farAccumulator || 0) + dt;
          if (v.farAccumulator < 0.1) continue; // 10 Hz
          stepDt = v.farAccumulator;
          v.farAccumulator = 0;
        } else {
          v.farAccumulator = 0;
        }
      }
      const vRunAI = !!v.aiPending;
      if (vRunAI) {
        v.aiPending = false;
      }

      // 1. AI Decision at 5 Hz: Headway check & Zebra Crossing Slowdown
      if (vRunAI) {
        let desiredSpeed = v.baseSpeed;

        // A. Headway check (smoothly match leader speed to prevent oscillation & brake flicker)
        for (let j = 0; j < numVehicles; j++) {
          if (i === j) continue;
          const other = vehicles[j];
          if (!other.active) continue;
          if (Math.abs(v.z - other.z) < 1.6 && v.direction === other.direction) {
            let distAhead;
            if (v.direction > 0) {
              distAhead = other.x - v.x;
              if (distAhead < 0) distAhead += 220;
            } else {
              distAhead = v.x - other.x;
              if (distAhead < 0) distAhead += 220;
            }

            const stopGap = v.halfLength + other.halfLength + 2.5;
            const safeGap = v.halfLength + other.halfLength + 6.5;
            if (distAhead < safeGap) {
              const approachFactor = Math.max(0, Math.min(1, (distAhead - stopGap) / 2.0));
              desiredSpeed = Math.min(desiredSpeed, other.currentSpeed * approachFactor);
            }
          }
        }

        // B. Zebra Crossing check (account for 5 Hz AI lag + braking distance so fast vehicles stop before stripes)
        if (isCrossingOccupied) {
          const distToZebra = v.direction > 0 ? (ZEBRA_X - v.x) : (v.x - ZEBRA_X);
          const aiLagDist = v.currentSpeed * 0.2;
          const brakeDist = v.currentSpeed / 4.5;
          const minStopDist = v.halfLength + 2.3 + aiLagDist + brakeDist;
          const maxStopDist = v.halfLength + 22.0;
          if (distToZebra >= minStopDist && distToZebra <= maxStopDist) {
            desiredSpeed = 0;
          }
        }

        v.targetSpeed = desiredSpeed;

        // Dynamic shadow casting: vehicles within 30m of shop cast shadow
        const distSq = v.x * v.x + v.z * v.z;
        const shouldCast = distSq <= 900;
        if (v.canCastShadow !== shouldCast) {
          v.canCastShadow = shouldCast;
          v.group.traverse((o) => {
            if (o.isMesh && !o.isSprite && !o.userData?.isGlow) {
              o.castShadow = shouldCast;
            }
          });
        }
      }

      // 2. Smooth acceleration / braking
      const accelRate = v.targetSpeed < v.currentSpeed ? 4.5 : 2.5;
      v.currentSpeed += (v.targetSpeed - v.currentSpeed) * Math.min(1.0, stepDt * accelRate);

      // Dynamic brake lights check: v.targetSpeed < v.currentSpeed - 0.5
      const isBraking = v.targetSpeed < v.currentSpeed - 0.5;
      v.isBraking = isBraking;
      if (v.tailGlows && v.tailGlows.length > 0) {
        const tailVisible = (lightK > 0.05) || isBraking;
        const brakeBoost = isBraking ? 1.3 : 1.0;
        for (let g = 0; g < v.tailGlows.length; g++) {
          const tgl = v.tailGlows[g];
          tgl.visible = tailVisible;
          const bx = tgl.userData.baseScaleX || 0.3;
          const by = tgl.userData.baseScaleY || 0.2;
          tgl.scale.set(bx * brakeBoost, by * brakeBoost, 1);
        }
      }

      // 3. Movement along lane
      v.x += v.currentSpeed * v.direction * stepDt;

      // 4. Wrap at +-110 m
      if (v.direction > 0 && v.x > 110) {
        v.x = -110;
      } else if (v.direction < 0 && v.x < -110) {
        v.x = 110;
      }

      // 5. Position & Subtle Engine Bob
      v.group.position.x = v.x;
      v.group.position.y = v.baseY + Math.sin(t * 18 + v.bobPhase) * 0.006;
      v.shadow.position.x = v.x;

      // 6. Wheel roll delta
      const rollDelta = (v.currentSpeed * stepDt) / v.wheelRadius;
      const numWheels = v.wheels.length;
      for (let w = 0; w < numWheels; w++) {
        v.wheels[w].rotation.z -= rollDelta;
      }

      // 7. Player Collision (Oriented Bounding Box check: halfLength x halfWidth)
      if (playerPos && playerPos.z >= 2.89 && playerPos.z <= 27.11) {
        const pRadius = ctx.player.radius || 0.3;
        const dx = playerPos.x - v.x;
        const dz = playerPos.z - v.z;
        const rx = v.halfLength + pRadius;
        const rz = v.halfWidth + pRadius;

        if (Math.abs(dx) < rx && Math.abs(dz) < rz) {
          const overlapX = rx - Math.abs(dx);
          const overlapZ = rz - Math.abs(dz);
          const pushStep = Math.min(1.0, stepDt * 6.0);

          if (overlapZ < overlapX) {
            const signZ = dz >= 0 ? 1 : -1;
            playerPos.z += signZ * Math.min(1.2, overlapZ + 0.25) * pushStep;
          } else {
            const signX = dx >= 0 ? 1 : -1;
            playerPos.x += signX * Math.min(1.2, overlapX + 0.25) * pushStep;
          }
        }
      }
    }

    // -----------------------------------------------------------
    // UPDATE INSTANCED WHEELS & SHADOWS
    // -----------------------------------------------------------
    let wheelGlobalIdx = 0;
    let alloyIdx = 0;
    let heavyIdx = 0;
    let stampedIdx = 0;

    for (let i = 0; i < numVehicles; i++) {
      const v = vehicles[i];
      const isVis = v.active;
      const rotY = v.direction > 0 ? 0 : Math.PI;
      _quat.setFromAxisAngle(_AXIS_Y, rotY);

      // Shadow instance
      if (!isVis) {
        _scale.set(0, 0, 0);
        _mat.compose(_pos, _quat, _scale);
        instShadows.setMatrixAt(i, _mat);
      } else {
        _pos.set(v.x, -0.235, v.z);
        _scale.set(v.shadowW, v.shadowD, 1);
        _mat.compose(_pos, _shQuat, _scale);
        instShadows.setMatrixAt(i, _mat);
      }

      // Wheel instances
      const nSpecs = v.wheelSpecs.length;
      for (let w = 0; w < nSpecs; w++) {
        const spec = v.wheelSpecs[w];
        const rimType = spec.rimType || spec.rim || 'alloy';

        if (!isVis) {
          _scale.set(0, 0, 0);
          _mat.compose(_pos, _quat, _scale);
          instTires.setMatrixAt(wheelGlobalIdx, _mat);
          if (rimType === 'alloy' && instRimsAlloy) {
            instRimsAlloy.setMatrixAt(alloyIdx, _mat);
            alloyIdx++;
          } else if (rimType === 'heavy' && instRimsHeavy) {
            instRimsHeavy.setMatrixAt(heavyIdx, _mat);
            heavyIdx++;
          } else if (rimType === 'stamped' && instRimsStamped) {
            instRimsStamped.setMatrixAt(stampedIdx, _mat);
            stampedIdx++;
          }
        } else {
          _offset.set(spec.x, spec.y, spec.z).applyQuaternion(_quat);
          _pos.set(v.x + _offset.x, v.group.position.y + _offset.y, v.z + _offset.z);
          _scale.set(spec.radius, spec.radius, spec.width);

          _rollQuat.setFromAxisAngle(_AXIS_Z, v.wheels[w].rotation.z);
          _combinedQuat.multiplyQuaternions(_quat, _rollQuat);
          _mat.compose(_pos, _combinedQuat, _scale);

          instTires.setMatrixAt(wheelGlobalIdx, _mat);
          if (rimType === 'alloy' && instRimsAlloy) {
            instRimsAlloy.setMatrixAt(alloyIdx, _mat);
            alloyIdx++;
          } else if (rimType === 'heavy' && instRimsHeavy) {
            instRimsHeavy.setMatrixAt(heavyIdx, _mat);
            heavyIdx++;
          } else if (rimType === 'stamped' && instRimsStamped) {
            instRimsStamped.setMatrixAt(stampedIdx, _mat);
            stampedIdx++;
          }
        }
        wheelGlobalIdx++;
      }
    }

    instShadows.instanceMatrix.needsUpdate = true;
    instTires.instanceMatrix.needsUpdate = true;
    if (instRimsAlloy) instRimsAlloy.instanceMatrix.needsUpdate = true;
    if (instRimsHeavy) instRimsHeavy.instanceMatrix.needsUpdate = true;
    if (instRimsStamped) instRimsStamped.instanceMatrix.needsUpdate = true;
  };
  ctx.addUpdater(trafficUpdater);

  // -------------------------------------------------------------
  // QUALITY SCALING (Level 0: ~25%, Level 1: ~40%, Level 2: ~70%, Level 3: 100%)
  // -------------------------------------------------------------
  function applyQuality(level) {
    vehicles.forEach((v) => {
      const active = v.minQ <= level;
      v.active = active;
      v.group.visible = active;
      v.shadow.visible = active;
    });
  }

  if (ctx.qualityListeners) {
    ctx.qualityListeners.push(applyQuality);
  }
  applyQuality(ctx.qualityLevel ?? 3);

  // -------------------------------------------------------------
  // FULL DISPOSER
  // -------------------------------------------------------------
  ctx.addDisposer?.(() => {
    if (ctx.updaters) {
      const uIdx = ctx.updaters.indexOf(trafficUpdater);
      if (uIdx >= 0) ctx.updaters.splice(uIdx, 1);
    }

    if (ctx.qualityListeners) {
      const qIdx = ctx.qualityListeners.indexOf(applyQuality);
      if (qIdx >= 0) ctx.qualityListeners.splice(qIdx, 1);
    }

    if (ctx.emissiveMaterials) {
      const idxH = ctx.emissiveMaterials.findIndex((item) => item.material === headLightBulbMat);
      if (idxH >= 0) ctx.emissiveMaterials.splice(idxH, 1);
      const idxT = ctx.emissiveMaterials.findIndex((item) => item.material === tailLightBulbMat);
      if (idxT >= 0) ctx.emissiveMaterials.splice(idxT, 1);
      const idxL = ctx.emissiveMaterials.findIndex((item) => item.material === amberLedMat);
      if (idxL >= 0) ctx.emissiveMaterials.splice(idxL, 1);
    }

    const toDispose = new Set(disposables);
    trafficGroup.traverse((o) => {
      if (o.geometry) toDispose.add(o.geometry);
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => toDispose.add(m));
      }
    });
    toDispose.forEach((d) => d?.dispose?.());
    scene.remove(trafficGroup);
    delete ctx.traffic;
  });

  return { trafficGroup, honk, applyQuality };
}