import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeContactShadowTexture, makeGlowSpriteTexture, makeBollardTexture, createBangalorePlateTexture, createPlateGeometry } from './textures.js';
import { makeFabricWeaveMaps } from './pbrTextures.js';
import { mergeStaticByMaterial } from './merge.js';

// Module-level reusable matrix/vector objects (Zero per-frame allocations)
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);

export const UTILITY_POLE_XS = [-28.0, -6.5, 24.0, 50.0];

export function wireYAt(x, poleXs = UTILITY_POLE_XS) {
  let i = 0;
  for (let s = 0; s < poleXs.length - 1; s++) {
    if (x >= poleXs[s] && x <= poleXs[s + 1]) {
      i = s;
      break;
    }
    if (x < poleXs[s]) {
      i = Math.max(0, s - 1);
      break;
    }
    if (s === poleXs.length - 2) {
      i = s;
    }
  }
  const x0 = poleXs[i];
  const x1 = poleXs[i + 1];
  const t = THREE.MathUtils.clamp((x - x0) / (x1 - x0), 0, 1);
  const steps = 6;
  const s = Math.min(steps - 1, Math.floor(t * steps));
  const t1 = s / steps;
  const t2 = (s + 1) / steps;
  const wy1 = 6.7 - Math.sin(t1 * Math.PI) * 0.35;
  const wy2 = 6.7 - Math.sin(t2 * Math.PI) * 0.35;
  const segFraction = (t - t1) / (t2 - t1);
  return wy1 + (wy2 - wy1) * segFraction;
}

export function setupDressing(ctx) {
  const { scene } = ctx;
  const dressingGroup = new THREE.Group();
  dressingGroup.name = 'dressingGroup';
  scene.add(dressingGroup);
  ctx.dressingGroup = dressingGroup;

  const disposables = [];
  const registeredColliders = [];

  function addCollider(type, data, minQuality = 0) {
    // Shop floor exclusion guard: x in [-3.6, 3.6], z in [-2.6, 2.6]
    if (type === 'circle' && data.x >= -3.6 && data.x <= 3.6 && data.z >= -2.6 && data.z <= 2.6) {
      console.warn(`[Shop Exclusion] Dressing circle collider inside shop floor rejected: (${data.x}, ${data.z})`);
      return null;
    }
    if (type === 'box') {
      const centerX = (data.minX + data.maxX) / 2;
      const centerZ = (data.minZ + data.maxZ) / 2;
      if (centerX >= -3.6 && centerX <= 3.6 && centerZ >= -2.6 && centerZ <= 2.6) {
        console.warn(`[Shop Exclusion] Dressing box collider inside shop floor rejected: [${data.minX}, ${data.maxX}]`);
        return null;
      }
    }
    let col;
    if (type === 'box') {
      col = ctx.addBoxCollider ? ctx.addBoxCollider(data) : { type: 'box', ...data };
    } else {
      col = ctx.addCircleCollider ? ctx.addCircleCollider(data.x, data.z, data.r) : { type: 'circle', ...data };
    }
    col.minQuality = minQuality;
    registeredColliders.push(col);
    return col;
  }

  // 1. SHARED MATERIALS & INSTANCED CONTACT BLOB SHADOWS
  const shadowTex = makeContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  disposables.push(shadowMat);

  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(shadowGeo);

  // Instanced Blob Shadows across entire dressing module (1 single draw call for all props)
  const MAX_DRESSING_SHADOWS = 70;
  const dressingShadowsMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, MAX_DRESSING_SHADOWS);
  dressingShadowsMesh.name = 'dressingBlobShadows';
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MAX_DRESSING_SHADOWS; i++) {
    dressingShadowsMesh.setMatrixAt(i, _zeroMat);
  }
  dressingShadowsMesh.instanceMatrix.needsUpdate = true;
  dressingGroup.add(dressingShadowsMesh);
  disposables.push(dressingShadowsMesh);

  const shadowEntries = [];
  const _sPos = new THREE.Vector3();
  const _sQuat = new THREE.Quaternion();
  const _sScale = new THREE.Vector3();
  const _sMat = new THREE.Matrix4();

  function getDressingGroundY(z) {
    return (z >= 4.45 && z <= 27.0) ? -0.237 : -0.117;
  }

  function makeBlobShadow(w, d, x, z, yRot = 0) {
    const idx = shadowEntries.length;
    _sPos.set(x, getDressingGroundY(z), z);
    _sQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yRot);
    _sQuat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
    _sScale.set(w, d, 1);
    _sMat.compose(_sPos, _sQuat, _sScale);
    dressingShadowsMesh.setMatrixAt(idx, _sMat);
    dressingShadowsMesh.instanceMatrix.needsUpdate = true;

    const proxy = {
      _visible: true,
      _w: w,
      _d: d,
      _x: x,
      _z: z,
      _rot: yRot,
      get visible() { return this._visible; },
      set visible(val) {
        if (this._visible === val) return;
        this._visible = val;
        _sPos.set(this._x, getDressingGroundY(this._z), this._z);
        _sQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this._rot);
        _sQuat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
        _sScale.set(val ? this._w : 0, val ? this._d : 0, val ? 1 : 0);
        _sMat.compose(_sPos, _sQuat, _sScale);
        dressingShadowsMesh.setMatrixAt(idx, _sMat);
        dressingShadowsMesh.instanceMatrix.needsUpdate = true;
      }
    };
    shadowEntries.push(proxy);
    return proxy;
  }

  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.85 });
  const blackRubberMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.5, metalness: 0.7 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.45, roughness: 0.1 });
  const tailLightMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.8 });
  const headLightMat = new THREE.MeshStandardMaterial({ color: 0xffedd5, emissive: 0xffedd5, emissiveIntensity: 2.0 });

  disposables.push(chromeMat, blackRubberMat, darkMetalMat, woodMat, glassMat, tailLightMat, headLightMat);

  if (ctx.emissiveMaterials) {
    ctx.emissiveMaterials.push(
      { material: tailLightMat, baseIntensity: 1.8 },
      { material: headLightMat, baseIntensity: 2.0 }
    );
  }

  // -------------------------------------------------------------
  // 2. PARKED MOTORCYCLES (Along far sidewalk opposite road at Z = 29.8)
  // -------------------------------------------------------------
  const scooterConfigs = [
    { x: -5.5, z: 29.8, rotY: 2.74, color: 0x0284c7, minQ: 0, plateNumber: 'KA 03 ER 4921' }, // Sea blue (q0) - opposite side near Bengaluru Books
    { x: -7.0, z: 29.8, rotY: 2.78, color: 0x991b1b, minQ: 1, plateNumber: 'KA 05 KL 1823' }, // Maroon (q1) - opposite side near Bengaluru Books
    { x: -8.4, z: 29.8, rotY: 2.70, color: 0xf4f4f5, minQ: 2, plateNumber: 'KA 01 Q 5019' }, // Pearl white (q2) - opposite side near Bengaluru Books
    { x: -18.5, z: 29.8, rotY: 2.74, color: 0x047857, minQ: 2, plateNumber: 'KA 02 J 9140' }, // Emerald green (q2) - opposite side near Nandini Milk Parlour
    { x: -20.0, z: 29.8, rotY: 2.78, color: 0xd97706, minQ: 3, plateNumber: 'KA 04 H 3317' }, // Ochre yellow (q3) - opposite side near Nandini Milk Parlour
    { x: -21.5, z: 29.8, rotY: 2.70, color: 0x3f3f46, minQ: 3, plateNumber: 'KA 53 B 8092' }  // Slate black (q3) - opposite side near Nandini Milk Parlour
  ];

  const scooterGroups = [];

  function makeParkedMotorcycle(cfg) {
    const moto = new THREE.Group();
    moto.name = 'parkedMotorcycle';
    moto.position.set(cfg.x, -0.12, cfg.z);
    moto.rotation.y = cfg.rotY;

    const motoPaintMat = new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.4, metalness: 0.3 });
    disposables.push(motoPaintMat);

    // 1. Chrome mechanical parts: twin front fork tubes, upswept exhaust header & muffler, mirror stalks
    const forkGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.68, 8);
    const exHeaderGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8);
    const exMufflerGeo = new THREE.CylinderGeometry(0.045, 0.038, 0.55, 8);
    const stalkGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6);

    const fForkL = new THREE.Mesh(forkGeo, chromeMat);
    fForkL.position.set(0.54, 0.58, -0.06);
    fForkL.rotation.z = -0.40;
    moto.add(fForkL);

    const fForkR = new THREE.Mesh(forkGeo, chromeMat);
    fForkR.position.set(0.54, 0.58, 0.06);
    fForkR.rotation.z = -0.40;
    moto.add(fForkR);

    const exH = new THREE.Mesh(exHeaderGeo, chromeMat);
    exH.position.set(0.05, 0.28, -0.16);
    exH.rotation.x = Math.PI / 2;
    moto.add(exH);

    const exM = new THREE.Mesh(exMufflerGeo, chromeMat);
    exM.position.set(-0.40, 0.38, -0.18);
    exM.rotation.z = -0.25;
    moto.add(exM);

    const mStalkL = new THREE.Mesh(stalkGeo, chromeMat);
    mStalkL.position.set(0.40, 0.96, -0.28);
    moto.add(mStalkL);

    const mStalkR = new THREE.Mesh(stalkGeo, chromeMat);
    mStalkR.position.set(0.40, 0.96, 0.28);
    moto.add(mStalkR);

    // 2. Dark metal parts: frame, seat, handlebars, mirror heads, engine block, fins, mudguards, side kickstand
    const frameGeo = new THREE.BoxGeometry(1.2, 0.35, 0.24);
    const frame = new THREE.Mesh(frameGeo, darkMetalMat);
    frame.position.set(0, 0.45, 0);
    moto.add(frame);

    const seatGeo = new RoundedBoxGeometry(0.58, 0.11, 0.24, 3, 0.032);
    const seat = new THREE.Mesh(seatGeo, darkMetalMat);
    seat.position.set(-0.25, 0.62, 0);
    moto.add(seat);

    const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.58, 8);
    const handle = new THREE.Mesh(handleGeo, darkMetalMat);
    handle.position.set(0.42, 0.88, 0);
    handle.rotation.x = Math.PI / 2;
    moto.add(handle);

    const mHeadGeo = new RoundedBoxGeometry(0.06, 0.055, 0.105, 2, 0.015);
    const mHeadL = new THREE.Mesh(mHeadGeo, darkMetalMat);
    mHeadL.position.set(0.40, 1.02, -0.28);
    moto.add(mHeadL);

    const mHeadR = new THREE.Mesh(mHeadGeo, darkMetalMat);
    mHeadR.position.set(0.40, 1.02, 0.28);
    moto.add(mHeadR);

    // Tiny metallic mirror glass faces on rear side of handlebar mirrors
    const mFaceGeo = new THREE.PlaneGeometry(0.08, 0.04);
    const mFaceL = new THREE.Mesh(mFaceGeo, chromeMat);
    mFaceL.position.set(0.369, 1.02, -0.28);
    mFaceL.rotation.y = -Math.PI / 2;
    moto.add(mFaceL);

    const mFaceR = new THREE.Mesh(mFaceGeo, chromeMat);
    mFaceR.position.set(0.369, 1.02, 0.28);
    mFaceR.rotation.y = -Math.PI / 2;
    moto.add(mFaceR);

    const engCore = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.26, 0.24), darkMetalMat);
    engCore.position.set(0.08, 0.40, 0);
    moto.add(engCore);

    [0.34, 0.40, 0.46].forEach((y) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.26), darkMetalMat);
      fin.position.set(0.08, y, 0);
      moto.add(fin);
    });

    const fMud = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 10, 1, false, 0, Math.PI * 0.6), darkMetalMat);
    fMud.position.set(0.65, 0.30, 0);
    fMud.rotation.x = Math.PI / 2;
    fMud.rotation.z = 0.2;
    moto.add(fMud);

    const rMud = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 10, 1, false, 0, Math.PI * 0.6), darkMetalMat);
    rMud.position.set(-0.65, 0.30, 0);
    rMud.rotation.x = Math.PI / 2;
    rMud.rotation.z = -0.2;
    moto.add(rMud);

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 6), darkMetalMat);
    stand.position.set(-0.05, 0.16, -0.16);
    stand.rotation.z = -0.32;
    stand.rotation.x = -0.15;
    moto.add(stand);

    const tailBracket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.08), darkMetalMat);
    tailBracket.position.set(-0.90, 0.52, 0);
    tailBracket.rotation.z = -0.32;
    moto.add(tailBracket);

    const plateHolder = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.28), darkMetalMat);
    plateHolder.position.set(-1.02, 0.46, 0);
    moto.add(plateHolder);

    // 3. Sculpted painted fuel tank & rounded front apron/fairing
    const tank = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.22, 0.30, 3, 0.05), motoPaintMat);
    tank.position.set(0.18, 0.68, 0);
    moto.add(tank);

    const frontApron = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.32, 0.28, 3, 0.042), motoPaintMat);
    frontApron.position.set(0.58, 0.67, 0);
    frontApron.rotation.z = -0.28;
    moto.add(frontApron);

    // 4. Tinted windscreen
    const windscreen = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.22), glassMat);
    windscreen.position.set(0.56, 0.92, 0);
    windscreen.rotation.z = -0.35;
    moto.add(windscreen);

    // 5. White rear license plate with Bangalore registration mounted behind rear tire
    const motoPlateTex = createBangalorePlateTexture(cfg.plateNumber || 'KA 03 ER 4921', false);
    disposables.push(motoPlateTex);
    const motoPlateMat = new THREE.MeshStandardMaterial({
      map: motoPlateTex,
      roughness: 0.35,
      metalness: 0.1
    });
    disposables.push(motoPlateMat);

    const plate = new THREE.Mesh(createPlateGeometry(0.03, 0.14, 0.26, false), motoPlateMat);
    plate.position.set(-1.04, 0.46, 0);
    moto.add(plate);

    // 6. Lights (headlight + front indicators)
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), headLightMat);
    hl.position.set(0.72, 0.76, 0);
    moto.add(hl);

    [-0.15, 0.15].forEach((iz) => {
      const ind = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.06), headLightMat);
      ind.position.set(0.65, 0.74, iz);
      moto.add(ind);
    });

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.10, 0.20), tailLightMat);
    tl.position.set(-0.80, 0.58, 0);
    moto.add(tl);

    // 7. Wheels with black rubber tire + chrome alloy star rim
    const tireGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.10, 16);
    const rimDiscGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.105, 12);
    const rimHubGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.11, 8);
    const spokeBarGeo = new THREE.BoxGeometry(0.32, 0.035, 0.108);

    [0.65, -0.65].forEach((wx) => {
      const tire = new THREE.Mesh(tireGeo, blackRubberMat);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(wx, 0.30, 0);
      moto.add(tire);

      const rDisc = new THREE.Mesh(rimDiscGeo, chromeMat);
      rDisc.rotation.x = Math.PI / 2;
      rDisc.position.set(wx, 0.30, 0);
      moto.add(rDisc);

      const rHub = new THREE.Mesh(rimHubGeo, chromeMat);
      rHub.rotation.x = Math.PI / 2;
      rHub.position.set(wx, 0.30, 0);
      moto.add(rHub);

      [0, Math.PI / 3, (2 * Math.PI) / 3].forEach((ang) => {
        const spoke = new THREE.Mesh(spokeBarGeo, chromeMat);
        spoke.position.set(wx, 0.30, 0);
        spoke.rotation.z = ang;
        moto.add(spoke);
      });
    });

    const sh = makeBlobShadow(2.1, 0.85, cfg.x, cfg.z, cfg.rotY, 0.55);
    moto.userData.shadow = sh;
    moto.userData.minQ = cfg.minQ;
    scooterGroups.push(moto);
    dressingGroup.add(moto);

    addCollider('box', {
      minX: cfg.x - 0.75,
      maxX: cfg.x + 0.75,
      minZ: cfg.z - 0.45,
      maxZ: cfg.z + 0.45
    }, cfg.minQ);

    return moto;
  }

  scooterConfigs.forEach((cfg) => {
    makeParkedMotorcycle(cfg);
  });

  function updateScooterInstances() {}

  // -------------------------------------------------------------
  // 3. PARKED CARS (2 sculpted cars along road edge near curb)
  // -------------------------------------------------------------
  function makeParkedCar(x, z, rotY, bodyColor, minQ, plateNumber = 'KA 01 MA 2024') {
    const car = new THREE.Group();
    car.name = 'parkedCar';
    car.position.set(x, -0.22, z);
    car.rotation.y = rotY;

    const carPaintMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.35, metalness: 0.25 });
    disposables.push(carPaintMat);

    // 1. Sculpted Body (carPaintMat)
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.46, 1.52), carPaintMat);
    chassis.position.set(0, 0.52, 0);
    car.add(chassis);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.44), carPaintMat);
    hood.position.set(1.25, 0.73, 0);
    hood.rotation.z = -0.05;
    car.add(hood);

    const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.24, 1.40), carPaintMat);
    trunk.position.set(-1.38, 0.75, 0);
    trunk.rotation.z = 0.05;
    car.add(trunk);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 1.28), carPaintMat);
    roof.position.set(-0.15, 1.25, 0);
    car.add(roof);

    [
      [1.05, -0.78], [1.05, 0.78],
      [-1.05, -0.78], [-1.05, 0.78]
    ].forEach(([ax, az]) => {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 0.08), carPaintMat);
      arch.position.set(ax, 0.42, az);
      car.add(arch);
    });

    [-0.78, 0.78].forEach((mz) => {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.18), carPaintMat);
      mirror.position.set(0.45, 0.92, mz);
      car.add(mirror);
    });

    [-0.62, 0.62].forEach((pz) => {
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), carPaintMat);
      aPillar.position.set(0.55, 1.02, pz);
      aPillar.rotation.z = -0.42;
      car.add(aPillar);

      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), carPaintMat);
      cPillar.position.set(-0.85, 1.02, pz);
      cPillar.rotation.z = 0.38;
      car.add(cPillar);
    });

    [-0.63, 0.63].forEach((pz) => {
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.06), carPaintMat);
      bPillar.position.set(-0.15, 1.03, pz);
      car.add(bPillar);
    });

    // 2. All-Around Glass (glassMat)
    const fGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.45, 1.22), glassMat);
    fGlass.position.set(0.58, 1.04, 0);
    fGlass.rotation.z = -0.42;
    car.add(fGlass);

    const rGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 1.22), glassMat);
    rGlass.position.set(-0.88, 1.04, 0);
    rGlass.rotation.z = 0.38;
    car.add(rGlass);

    [-0.63, 0.63].forEach((wz) => {
      const fsGlass = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.34, 0.04), glassMat);
      fsGlass.position.set(0.20, 1.04, wz);
      car.add(fsGlass);

      const rsGlass = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.34, 0.04), glassMat);
      rsGlass.position.set(-0.50, 1.04, wz);
      car.add(rsGlass);
    });

    // 3. Dark Metal Trim
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 1.0), darkMetalMat);
    grille.position.set(1.76, 0.52, 0);
    car.add(grille);

    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.18, 1.48), darkMetalMat);
    fBumper.position.set(1.74, 0.36, 0);
    car.add(fBumper);

    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.18, 1.48), darkMetalMat);
    rBumper.position.set(-1.74, 0.36, 0);
    car.add(rBumper);

    const antenna = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.10, 0.04), darkMetalMat);
    antenna.position.set(-0.75, 1.32, 0);
    car.add(antenna);

    const fBracket = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.42), darkMetalMat);
    fBracket.position.set(1.85, 0.36, 0);
    car.add(fBracket);

    const rBracket = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.42), darkMetalMat);
    rBracket.position.set(-1.85, 0.38, 0);
    car.add(rBracket);

    // 4. Chrome Details
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.14), chromeMat);
    badge.position.set(1.79, 0.54, 0);
    car.add(badge);

    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.16, 8), chromeMat);
    exhaust.position.set(-1.78, 0.32, -0.45);
    exhaust.rotation.x = Math.PI / 2;
    car.add(exhaust);

    // 5. White License Plates with Bangalore registration mounted proudly on bumper face
    const carPlateTex = createBangalorePlateTexture(plateNumber, false);
    disposables.push(carPlateTex);
    const carPlateMat = new THREE.MeshStandardMaterial({
      map: carPlateTex,
      roughness: 0.35,
      metalness: 0.1
    });
    disposables.push(carPlateMat);

    const fPlate = new THREE.Mesh(createPlateGeometry(0.03, 0.12, 0.38, true), carPlateMat);
    fPlate.position.set(1.87, 0.36, 0);
    car.add(fPlate);

    const rPlate = new THREE.Mesh(createPlateGeometry(0.03, 0.12, 0.38, false), carPlateMat);
    rPlate.position.set(-1.87, 0.38, 0);
    car.add(rPlate);

    // 6. Lights
    for (const side of [-0.55, 0.55]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.26), headLightMat);
      hl.position.set(1.78, 0.56, side);
      car.add(hl);
    }
    for (const side of [-0.58, 0.58]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.26), tailLightMat);
      tl.position.set(-1.78, 0.58, side);
      car.add(tl);
    }

    // 7. Wheels with black rubber tire + chrome alloy star rim
    const tireGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 16);
    const rimDiscGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.23, 12);
    const rimHubGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.24, 8);
    const spokeBarGeo = new THREE.BoxGeometry(0.38, 0.045, 0.235);

    [
      [1.05, -0.80], [1.05, 0.80],
      [-1.05, -0.80], [-1.05, 0.80]
    ].forEach(([wx, wz]) => {
      const tire = new THREE.Mesh(tireGeo, blackRubberMat);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(wx, 0.32, wz);
      car.add(tire);

      const rDisc = new THREE.Mesh(rimDiscGeo, chromeMat);
      rDisc.rotation.x = Math.PI / 2;
      rDisc.position.set(wx, 0.32, wz);
      car.add(rDisc);

      const rHub = new THREE.Mesh(rimHubGeo, chromeMat);
      rHub.rotation.x = Math.PI / 2;
      rHub.position.set(wx, 0.32, wz);
      car.add(rHub);

      [0, Math.PI / 3, (2 * Math.PI) / 3].forEach((ang) => {
        const spoke = new THREE.Mesh(spokeBarGeo, chromeMat);
        spoke.position.set(wx, 0.32, wz);
        spoke.rotation.z = ang;
        car.add(spoke);
      });
    });

    // Contact shadow
    const sh = makeBlobShadow(4.2, 2.1, x, z, rotY, 0.65);
    car.userData.shadow = sh;
    car.userData.minQ = minQ;

    dressingGroup.add(car);

    addCollider('box', {
      minX: x - 1.95,
      maxX: x + 1.95,
      minZ: z - 0.95,
      maxZ: z + 0.95
    }, minQ);

    return car;
  }

  // Parked cars along the far road edge (clear of eastbound tuktuk #0 lane [5.75, 7.05],
  // westbound bus #2 shifted to z = 22.8, far curb z = 26.89, bollards, zebra crossing, and park gate at x = 20.5).
  // Car 1 (White Maruti 800 / Swift style, active from Q0)
  const car1 = makeParkedCar(-14.5, 25.88, Math.PI, 0xf1f5f9, 0, 'KA 01 MA 2024');
  // Car 2 (Crimson Indian sedan, active from Q2)
  const car2 = makeParkedCar(25.0, 25.88, Math.PI, 0x991b1b, 2, 'KA 03 NB 5678');

  // -------------------------------------------------------------
  // 4. BOLLARDS WITH REFLECTIVE HAZARD STRIPES (Along near curb & far curb)
  // -------------------------------------------------------------
  // Positioned right against the curb edge separating the footpath from the road.
  // Clearances preserved: shop entrance X in [-1.5, 2.5] & zebra crossing corridor X in [13.0, 17.0]
  const bollardSpots = [
    // Near side curb (Z = 4.38) along outer edge of near sidewalk
    { x: -14.5, z: 4.38, minQ: 1 }, // outside Kalyan Jewellers
    { x: -10.8, z: 4.38, minQ: 1 }, // between SLV and Kalyan
    { x: -7.2, z: 4.38, minQ: 0 },  // outside SLV Darshini
    { x: -3.8, z: 4.38, minQ: 0 },  // outside cafe left
    { x: 3.8, z: 4.38, minQ: 0 },   // outside cafe right
    { x: 6.8, z: 4.38, minQ: 1 },   // outside MedPlus
    { x: 10.5, z: 4.38, minQ: 2 },  // outside bus shelter
    { x: 18.0, z: 4.38, minQ: 1 },  // east of zebra crossing
    { x: 21.5, z: 4.38, minQ: 2 },  // outside Hot Chips
    { x: 25.5, z: 4.38, minQ: 3 },  // outside Fast Track Opticals

    // Far side curb (Z = 27.02) across the road along the far sidewalk edge
    { x: -22.0, z: 27.02, minQ: 2 }, // far curb west
    { x: -16.0, z: 27.02, minQ: 2 }, // far curb west
    { x: -10.5, z: 27.02, minQ: 1 }, // outside Bengaluru Books
    { x: -5.5, z: 27.02, minQ: 0 },  // outside Bengaluru Books
    { x: 0.0, z: 27.02, minQ: 0 },   // outside Ramaiah Arcade
    { x: 5.5, z: 27.02, minQ: 1 },   // outside Ramaiah Arcade
    { x: 9.5, z: 27.02, minQ: 1 },   // outside Corner Juice & Chats
    { x: 12.5, z: 27.02, minQ: 1 },  // west of zebra crossing landing
    { x: 17.5, z: 27.02, minQ: 1 },  // east of zebra crossing landing
    { x: 23.0, z: 27.02, minQ: 2 },  // outside park promenade
    { x: 28.0, z: 27.02, minQ: 3 }   // outside park promenade
  ].sort((a, b) => a.minQ - b.minQ);

  const bollardTex = makeBollardTexture();
  const bollardGeo = new THREE.CylinderGeometry(0.09, 0.10, 0.74, 16);
  const bollardMat = new THREE.MeshStandardMaterial({
    map: bollardTex,
    roughness: 0.35,
    metalness: 0.35
  });
  disposables.push(bollardGeo, bollardMat);

  const bollardsMesh = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardSpots.length);
  const bollardShadows = [];

  bollardSpots.forEach((spot, idx) => {
    _pos.set(spot.x, 0.18, spot.z);
    _quat.identity();
    _mat.compose(_pos, _quat, _scale);
    bollardsMesh.setMatrixAt(idx, _mat);
    const sh = makeBlobShadow(0.35, 0.35, spot.x, spot.z, 0, 0.35);
    bollardShadows.push({ mesh: sh, minQ: spot.minQ });

    addCollider('circle', { x: spot.x, z: spot.z, r: 0.16 }, spot.minQ);
  });
  bollardsMesh.instanceMatrix.needsUpdate = true;
  dressingGroup.add(bollardsMesh);

  // -------------------------------------------------------------
  // 5. MUNICIPAL DUSTBINS (Green & Blue dry/wet waste bins across the street & park)
  // -------------------------------------------------------------
  const binGeo = new THREE.CylinderGeometry(0.20, 0.18, 0.70, 14);
  // Recessed lid collar profile (outer lip + recessed inner well) in 1 geometry
  const binRimGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.135, 0.015),
    new THREE.Vector2(0.165, 0.015),
    new THREE.Vector2(0.178, 0.040),
    new THREE.Vector2(0.220, 0.040),
    new THREE.Vector2(0.222, 0.005),
    new THREE.Vector2(0.212, -0.040),
    new THREE.Vector2(0.192, -0.040),
    new THREE.Vector2(0.192, 0.020),
    new THREE.Vector2(0.135, 0.015)
  ], 14);
  const binGreenMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.6 });
  const binBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 });
  const binRimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 });
  disposables.push(binGeo, binRimGeo, binGreenMat, binBlueMat, binRimMat);

  // Distributed "here and there" along near and far sidewalks, shop fronts, and park entrance
  const greenBinSpots = [
    { x: -3.8, z: 3.7, minQ: 0 },  // near Tribal Brew Cafe left
    { x: 22.8, z: 29.95, minQ: 0 }, // park entrance right side (clear of wall/pillar)
    { x: 6.2, z: 3.6, minQ: 1 },   // near MedPlus Pharmacy
    { x: 18.0, z: 3.6, minQ: 1 },  // near sidewalk east of crossing
    { x: -8.5, z: 29.8, minQ: 1 }, // far sidewalk near Bengaluru Books
    { x: -13.5, z: 3.6, minQ: 2 }, // near Kalyan Jewellers
    { x: 12.5, z: 29.8, minQ: 2 }  // far sidewalk near Corner Juice
  ];

  const blueBinSpots = [
    { x: 3.8, z: 3.7, minQ: 0 },   // near Tribal Brew Cafe right
    { x: 18.2, z: 29.95, minQ: 0 }, // park entrance left side (clear of wall/pillar)
    { x: -10.5, z: 2.65, minQ: 1 }, // alley west of cafe
    { x: 10.9, z: 3.6, minQ: 1 },   // near curbside east of cafe
    { x: 3.5, z: 29.8, minQ: 1 },  // far sidewalk near Ramaiah Arcade
    { x: 24.5, z: 3.6, minQ: 2 },  // near Hot Chips & Condiments
    { x: 22.5, z: 37.0, minQ: 2 }  // inside park promenade
  ];

  const greenBinsMesh = new THREE.InstancedMesh(binGeo, binGreenMat, greenBinSpots.length);
  const greenBinRimsMesh = new THREE.InstancedMesh(binRimGeo, binRimMat, greenBinSpots.length);
  const greenBinShadows = [];

  greenBinSpots.forEach((spot, idx) => {
    // Body from y=-0.19 to y=0.51
    _pos.set(spot.x, 0.16, spot.z);
    _quat.identity();
    _mat.compose(_pos, _quat, _scale);
    greenBinsMesh.setMatrixAt(idx, _mat);

    // Rim collar from y=0.49 to y=0.57 (cleanly steps over body top with no coplanar faces)
    _pos.set(spot.x, 0.53, spot.z);
    _mat.compose(_pos, _quat, _scale);
    greenBinRimsMesh.setMatrixAt(idx, _mat);

    const sh = makeBlobShadow(0.52, 0.52, spot.x, spot.z, 0, 0.4);
    greenBinShadows.push({ mesh: sh, minQ: spot.minQ });

    addCollider('circle', { x: spot.x, z: spot.z, r: 0.22 }, spot.minQ);
  });
  greenBinsMesh.instanceMatrix.needsUpdate = true;
  greenBinRimsMesh.instanceMatrix.needsUpdate = true;
  dressingGroup.add(greenBinsMesh);
  dressingGroup.add(greenBinRimsMesh);

  const blueBinsMesh = new THREE.InstancedMesh(binGeo, binBlueMat, blueBinSpots.length);
  const blueBinRimsMesh = new THREE.InstancedMesh(binRimGeo, binRimMat, blueBinSpots.length);
  const blueBinShadows = [];

  blueBinSpots.forEach((spot, idx) => {
    // Body from y=-0.19 to y=0.51
    _pos.set(spot.x, 0.16, spot.z);
    _quat.identity();
    _mat.compose(_pos, _quat, _scale);
    blueBinsMesh.setMatrixAt(idx, _mat);

    // Rim collar from y=0.49 to y=0.57 (cleanly steps over body top with no coplanar faces)
    _pos.set(spot.x, 0.53, spot.z);
    _mat.compose(_pos, _quat, _scale);
    blueBinRimsMesh.setMatrixAt(idx, _mat);

    const sh = makeBlobShadow(0.52, 0.52, spot.x, spot.z, 0, 0.4);
    blueBinShadows.push({ mesh: sh, minQ: spot.minQ });

    addCollider('circle', { x: spot.x, z: spot.z, r: 0.22 }, spot.minQ);
  });
  blueBinsMesh.instanceMatrix.needsUpdate = true;
  blueBinRimsMesh.instanceMatrix.needsUpdate = true;
  dressingGroup.add(blueBinsMesh);
  dressingGroup.add(blueBinRimsMesh);


  // -------------------------------------------------------------
  // 6. TEA STALL CART / CHAI TAPRI (at X = -9.2, Z = 2.80 - curbside sidewalk)
  // -------------------------------------------------------------
  const teaCartGroup = new THREE.Group();
  teaCartGroup.position.set(-9.2, -0.12, 2.80);

  // Wooden cart counter
  const teaCounter = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.78, 0.85), woodMat);
  teaCounter.position.set(0, 0.48, 0);
  teaCartGroup.add(teaCounter);

  // Tarp canopy poles & blue tarp
  for (const [cx, cz] of [[-0.65, -0.38], [-0.65, 0.38], [0.65, -0.38], [0.65, 0.38]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 8), darkMetalMat);
    p.position.set(cx, 1.25, cz);
    teaCartGroup.add(p);
  }

  // Arched/draped tarp canopy using subdivided PlaneGeometry + fabric weave PBR maps
  const fabricMaps = makeFabricWeaveMaps({ size: 256, repeat: [4, 2], strength: 1.25 });
  const tarpMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    roughness: 0.88,
    normalMap: fabricMaps.normalMap || null,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: fabricMaps.roughnessMap || null,
    side: THREE.DoubleSide
  });
  disposables.push(tarpMat);
  const tarpGeo = new THREE.PlaneGeometry(1.74, 1.14, 12, 6);
  tarpGeo.rotateX(-Math.PI / 2);
  const tPos = tarpGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const px = tPos.getX(i);
    const pz = tPos.getZ(i);
    // Gentle arch along Z with subtle side drape and slight sag between poles
    const zNorm = pz / 0.57;
    const arch = (1 - zNorm * zNorm) * 0.14;
    const xNorm = px / 0.87;
    const sag = -0.025 * Math.cos(xNorm * Math.PI * 0.5) * Math.abs(zNorm);
    const eaveDip = Math.abs(zNorm) > 0.85 ? -0.04 : 0;
    tPos.setY(i, arch + sag + eaveDip);
  }
  tarpGeo.computeVertexNormals();
  disposables.push(tarpGeo);
  const teaTarp = new THREE.Mesh(tarpGeo, tarpMat);
  teaTarp.position.set(0, 2.02, 0);
  teaCartGroup.add(teaTarp);

  // Spoked wheels on carts (outer dark rim + chrome hub & 6 thin spokes)
  const cartWheelGeo = new THREE.TorusGeometry(0.295, 0.025, 8, 18);
  const cartHubGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.072, 10);
  const cartSpokeGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.57, 6);
  disposables.push(cartWheelGeo, cartHubGeo, cartSpokeGeo);

  function addSpokedCartWheel(parent, wx, wy, wz) {
    const rim = new THREE.Mesh(cartWheelGeo, darkMetalMat);
    rim.position.set(wx, wy, wz);
    parent.add(rim);

    const hub = new THREE.Mesh(cartHubGeo, chromeMat);
    hub.rotation.x = Math.PI / 2;
    hub.position.set(wx, wy, wz);
    parent.add(hub);

    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(cartSpokeGeo, chromeMat);
      spoke.position.set(wx, wy, wz);
      spoke.rotation.z = (s * Math.PI) / 3;
      parent.add(spoke);
    }
  }

  for (const wz of [-0.44, 0.44]) {
    addSpokedCartWheel(teaCartGroup, 0, 0.32, wz);
  }

  // Sculpted brass chai kettle (Lathe body + lid + spout + handle) & stainless thermos
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.28, metalness: 0.82 });
  disposables.push(brassMat);
  const kettleLatheGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.145, 0.0),
    new THREE.Vector2(0.165, 0.06),
    new THREE.Vector2(0.155, 0.16),
    new THREE.Vector2(0.105, 0.23),
    new THREE.Vector2(0.088, 0.245),
    new THREE.Vector2(0.095, 0.262),
    new THREE.Vector2(0.022, 0.295),
    new THREE.Vector2(0.001, 0.305)
  ], 14);
  disposables.push(kettleLatheGeo);
  const kettle = new THREE.Mesh(kettleLatheGeo, brassMat);
  kettle.position.set(-0.35, 0.90, 0.1);
  teaCartGroup.add(kettle);

  const kettleSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 0.14, 8), brassMat);
  kettleSpout.position.set(-0.20, 1.07, 0.1);
  kettleSpout.rotation.z = -0.78;
  teaCartGroup.add(kettleSpout);

  const kettleHandle = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 6, 12, Math.PI), darkMetalMat);
  kettleHandle.position.set(-0.35, 1.15, 0.1);
  teaCartGroup.add(kettleHandle);

  // Metallic thermos flask next to the kettle
  const thermosBody = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.065, 0.28, 12), chromeMat);
  thermosBody.position.set(0.06, 1.01, -0.14);
  teaCartGroup.add(thermosBody);
  const thermosCap = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.055, 12), darkMetalMat);
  thermosCap.position.set(0.06, 1.175, -0.14);
  teaCartGroup.add(thermosCap);

  // Stacked paper chai cups on counter
  const paperCupMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75 });
  disposables.push(paperCupMat);
  const stackCupGeo = new THREE.CylinderGeometry(0.036, 0.026, 0.075, 10);
  disposables.push(stackCupGeo);
  for (const [sx, sz, count] of [[0.38, 0.18, 4], [0.49, 0.18, 3], [0.43, 0.07, 2]]) {
    for (let c = 0; c < count; c++) {
      const cup = new THREE.Mesh(stackCupGeo, paperCupMat);
      cup.position.set(sx, 0.908 + c * 0.024, sz);
      teaCartGroup.add(cup);
    }
  }

  // Warm glowing stove element
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  disposables.push(glowMat);
  const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12), glowMat);
  burner.position.set(-0.35, 0.88, 0.1);
  teaCartGroup.add(burner);

  // Soft glow sprite
  const glowTex = makeGlowSpriteTexture();
  const teaGlowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xfb923c,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.75
  });
  disposables.push(teaGlowMat);
  const teaGlow = new THREE.Sprite(teaGlowMat);
  teaGlow.scale.set(0.95, 0.95, 1);
  teaGlow.position.set(-0.35, 1.05, 0.1);
  teaCartGroup.add(teaGlow);

  const teaShadow = makeBlobShadow(2.0, 1.4, -9.2, 2.80, 0, 0.6);
  teaCartGroup.userData.shadow = teaShadow;
  teaCartGroup.userData.minQ = 0;
  dressingGroup.add(teaCartGroup);

  addCollider('box', { minX: -9.2 - 0.85, maxX: -9.2 + 0.85, minZ: 2.80 - 0.55, maxZ: 2.80 + 0.55 }, 0);

  // -------------------------------------------------------------
  // 8. FRUIT CART / THELA (at X = -12.5, Z = 2.80 - curbside sidewalk)
  // -------------------------------------------------------------
  const fruitCartGroup = new THREE.Group();
  fruitCartGroup.position.set(-12.5, -0.12, 2.80);

  const fruitCartBed = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.95), woodMat);
  fruitCartBed.position.set(0, 0.62, 0);
  fruitCartGroup.add(fruitCartBed);

  // 4 Spoked Wheels
  for (const [wx, wz] of [[-0.65, -0.48], [-0.65, 0.48], [0.65, -0.48], [0.65, 0.48]]) {
    addSpokedCartWheel(fruitCartGroup, wx, 0.32, wz);
  }

  // Slatted wood cart rails & corner posts
  for (const [px, pz] of [[-0.76, -0.44], [-0.76, 0.44], [0.76, -0.44], [0.76, 0.44]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.28, 0.055), woodMat);
    post.position.set(px, 0.78, pz);
    fruitCartGroup.add(post);
  }
  for (const ry of [0.75, 0.87]) {
    for (const sz of [-0.44, 0.44]) {
      const slatX = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 0.03), woodMat);
      slatX.position.set(0, ry, sz);
      fruitCartGroup.add(slatX);
    }
    for (const sx of [-0.76, 0.76]) {
      const slatZ = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.90), woodMat);
      slatZ.position.set(sx, ry, 0);
      fruitCartGroup.add(slatZ);
    }
  }

  // Subtle push-handle bar on one end
  const handleArmGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.36, 8);
  for (const hz of [-0.34, 0.34]) {
    const arm = new THREE.Mesh(handleArmGeo, darkMetalMat);
    arm.position.set(0.92, 0.82, hz);
    arm.rotation.z = -1.18;
    fruitCartGroup.add(arm);
  }
  const pushBar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.74, 8), darkMetalMat);
  pushBar.position.set(1.08, 0.89, 0);
  pushBar.rotation.x = Math.PI / 2;
  fruitCartGroup.add(pushBar);

  // Fruit pyramids: multi-color instanceColor (yellow bananas, orange mangoes, red/green apples)
  // vertexColors stays false so MeshStandardMaterial multiplies cleanly by instanceColor
  const fruitMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.54 });
  disposables.push(fruitMat);

  const fruitGeo = new THREE.DodecahedronGeometry(0.082, 1);
  disposables.push(fruitGeo);

  const fruitCount = 36;
  const fruitMesh = new THREE.InstancedMesh(fruitGeo, fruitMat, fruitCount);
  const _fruitColor = new THREE.Color();
  const _fruitEuler = new THREE.Euler();
  const bananaColors = [0xfacc15, 0xeab308, 0xfde047];
  const mangoColors = [0xf97316, 0xfb923c, 0xf59e0b];
  const appleColors = [0xdc2626, 0xef4444, 0x65a30d, 0x84cc16];
  let fIdx = 0;

  // 3 mounds along X: bananas (left), mangoes (center), red/green apples (right)
  const mounds = [
    { cx: -0.46, type: 'banana' },
    { cx: 0.0, type: 'mango' },
    { cx: 0.46, type: 'apple' }
  ];
  mounds.forEach((m) => {
    // Bottom layer (3x3 = 9), upper crown (3 fruits in triangle) = 12 per mound * 3 = 36
    for (let lx = -1; lx <= 1; lx++) {
      for (let lz = -1; lz <= 1; lz++) {
        if (fIdx >= fruitCount) break;
        const fx = m.cx + lx * 0.145;
        const fz = lz * 0.20 + (lx === 0 ? 0.02 : -0.01);
        const fy = 0.725 + (lx === 0 && lz === 0 ? 0.025 : 0);
        _pos.set(fx, fy, fz);
        if (m.type === 'banana') {
          _fruitEuler.set(0.15, (fIdx % 3) * 0.4, 0.25);
          _quat.setFromEuler(_fruitEuler);
          _scale.set(1.45, 0.55, 0.62);
          _fruitColor.setHex(bananaColors[fIdx % bananaColors.length]);
        } else if (m.type === 'mango') {
          _fruitEuler.set(0.1, fIdx * 0.6, 0.18);
          _quat.setFromEuler(_fruitEuler);
          _scale.set(1.18, 0.86, 0.92);
          _fruitColor.setHex(mangoColors[fIdx % mangoColors.length]);
        } else {
          _quat.identity();
          _scale.set(0.95, 0.92, 0.95);
          _fruitColor.setHex(appleColors[fIdx % appleColors.length]);
        }
        _mat.compose(_pos, _quat, _scale);
        fruitMesh.setMatrixAt(fIdx, _mat);
        fruitMesh.setColorAt(fIdx, _fruitColor);
        fIdx++;
      }
    }
    const crownOffsets = [[-0.075, -0.06], [0.075, -0.06], [0.0, 0.09]];
    crownOffsets.forEach(([ox, oz]) => {
      if (fIdx >= fruitCount) return;
      _pos.set(m.cx + ox, 0.835, oz);
      if (m.type === 'banana') {
        _fruitEuler.set(0.1, fIdx * 0.5, -0.2);
        _quat.setFromEuler(_fruitEuler);
        _scale.set(1.45, 0.55, 0.62);
        _fruitColor.setHex(bananaColors[fIdx % bananaColors.length]);
      } else if (m.type === 'mango') {
        _fruitEuler.set(0.15, fIdx * 0.4, 0.1);
        _quat.setFromEuler(_fruitEuler);
        _scale.set(1.18, 0.86, 0.92);
        _fruitColor.setHex(mangoColors[fIdx % mangoColors.length]);
      } else {
        _quat.identity();
        _scale.set(0.95, 0.92, 0.95);
        _fruitColor.setHex(appleColors[fIdx % appleColors.length]);
      }
      _mat.compose(_pos, _quat, _scale);
      fruitMesh.setMatrixAt(fIdx, _mat);
      fruitMesh.setColorAt(fIdx, _fruitColor);
      fIdx++;
    });
  });
  _scale.set(1, 1, 1);
  fruitMesh.instanceMatrix.needsUpdate = true;
  if (fruitMesh.instanceColor) fruitMesh.instanceColor.needsUpdate = true;
  fruitCartGroup.add(fruitMesh);

  const fruitShadow = makeBlobShadow(2.1, 1.4, -12.5, 2.80, 0, 0.55);
  fruitCartGroup.userData.shadow = fruitShadow;
  fruitCartGroup.userData.minQ = 2;
  dressingGroup.add(fruitCartGroup);

  addCollider('box', { minX: -12.5 - 0.95, maxX: -12.5 + 0.95, minZ: 2.80 - 0.60, maxZ: 2.80 + 0.60 }, 2);

// -------------------------------------------------------------
  // 9. FLOWER POTS (Sculpted terracotta pots with multi-stem tropical foliage & blooms)
  // -------------------------------------------------------------
  const potSpots = [
    { x: -3.85, z: 1.10, minQ: 0, bloomPalette: [0xe11d48, 0xf43f5e, 0xfb7185] }, // Crimson/Bougainvillea pink
    { x: 3.85, z: 1.10, minQ: 1, bloomPalette: [0xf97316, 0xfb923c, 0xfacc15] },  // Marigold orange & gold
    { x: -4.80, z: 1.10, minQ: 2, bloomPalette: [0xd946ef, 0xe879f9, 0xf43f5e] }, // Magenta Bougainvillea
    { x: 4.80, z: 1.10, minQ: 3, bloomPalette: [0xef4444, 0xf97316, 0xfef08a] }   // Hibiscus scarlet & yellow
  ];

  const potMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.82 }); // Terracotta clay
  const potRimMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.85 }); // Darker fired clay rim
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x291d12, roughness: 0.95 }); // Dark potting soil
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3f2e1e, roughness: 0.85 }); // Woody stems
  // White base material so per-instance colors (greens + blossoms) render at full vibrancy
  const plantMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, flatShading: true });

  const potGeo = new THREE.CylinderGeometry(0.18, 0.12, 0.34, 14);
  const potRimGeo = new THREE.CylinderGeometry(0.205, 0.19, 0.055, 14);
  const soilGeo = new THREE.CylinderGeometry(0.175, 0.175, 0.02, 12);
  const stemGeo = new THREE.CylinderGeometry(0.008, 0.014, 0.28, 6);

  // Flattened botanical leaf/petal cluster primitive instead of a giant round blob
  const plantGeo = new THREE.OctahedronGeometry(0.065, 1);
  plantGeo.scale(1.35, 0.42, 0.85); // Crisp leaf-blade / petal cluster profile

  disposables.push(potMat, potRimMat, soilMat, stemMat, plantMat, potGeo, potRimGeo, soilGeo, stemGeo, plantGeo);

  const STEMS_PER_POT = 5;
  const SPRIGS_PER_POT = 34;

  const potsMesh = new THREE.InstancedMesh(potGeo, potMat, potSpots.length);
  const potRimsMesh = new THREE.InstancedMesh(potRimGeo, potRimMat, potSpots.length);
  const potSoilMesh = new THREE.InstancedMesh(soilGeo, soilMat, potSpots.length);
  const potStemsMesh = new THREE.InstancedMesh(stemGeo, stemMat, potSpots.length * STEMS_PER_POT);
  const plantsMesh = new THREE.InstancedMesh(plantGeo, plantMat, potSpots.length * SPRIGS_PER_POT);

  potsMesh.name = 'flowerPots';
  plantsMesh.name = 'flowerPlants';
  potsMesh.userData.isPlant = true;
  potsMesh.userData.isPot = true;
  potRimsMesh.userData.isPot = true;
  plantsMesh.userData.isPlant = true;

  const _Euler = new THREE.Euler();
  const _pColor = new THREE.Color();
  const leafGreens = [0x14532d, 0x166534, 0x15803d, 0x16a34a, 0x3f6212, 0x4d7c0f];
  const potShadows = [];

  // Deterministic pseudo-random helper so pots look natural but consistent across reloads
  const seededRand = (seed) => {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  potSpots.forEach((spot, idx) => {
    // 1. Terracotta Pot Body
    _pos.set(spot.x, -0.02, spot.z);
    _quat.identity();
    _scale.set(1, 1, 1);
    _mat.compose(_pos, _quat, _scale);
    potsMesh.setMatrixAt(idx, _mat);

    // 2. Flared Terracotta Top Rim Collar
    _pos.set(spot.x, 0.135, spot.z);
    _mat.compose(_pos, _quat, _scale);
    potRimsMesh.setMatrixAt(idx, _mat);

    // 3. Dark Potting Soil Disc
    _pos.set(spot.x, 0.155, spot.z);
    _mat.compose(_pos, _quat, _scale);
    potSoilMesh.setMatrixAt(idx, _mat);

    // 4. Woody Stems radiating outward from the soil
    for (let s = 0; s < STEMS_PER_POT; s++) {
      const stemIdx = idx * STEMS_PER_POT + s;
      const angle = (s / STEMS_PER_POT) * Math.PI * 2 + seededRand(stemIdx) * 0.5;
      const tilt = (s === 0) ? 0.06 : 0.28 + seededRand(stemIdx + 10) * 0.22;

      _pos.set(
        spot.x + Math.cos(angle) * 0.045,
        0.26,
        spot.z + Math.sin(angle) * 0.045
      );
      _Euler.set(Math.sin(angle) * tilt, angle, -Math.cos(angle) * tilt);
      _quat.setFromEuler(_Euler);
      _scale.set(1, 0.85 + seededRand(stemIdx + 20) * 0.35, 1);
      _mat.compose(_pos, _quat, _scale);
      potStemsMesh.setMatrixAt(stemIdx, _mat);
    }

    // 5. Layered Leaf Blades & Upper Flower Clusters (No Solid Blobs)
    for (let p = 0; p < SPRIGS_PER_POT; p++) {
      const sprigIdx = idx * SPRIGS_PER_POT + p;
      const r1 = seededRand(sprigIdx * 3 + 1);
      const r2 = seededRand(sprigIdx * 3 + 2);
      const r3 = seededRand(sprigIdx * 3 + 3);

      // Top 24% of sprigs are vibrant flower buds perched on the outer/upper canopy
      const isFlower = p >= Math.floor(SPRIGS_PER_POT * 0.76);

      // Golden-angle spiral distribution for natural botanical layering
      const goldenAngle = p * 2.39996;
      const normalizedRank = p / SPRIGS_PER_POT;
      const radialSpread = isFlower
        ? 0.05 + r1 * 0.17
        : 0.03 + Math.sqrt(normalizedRank) * 0.19;

      const heightOffset = isFlower
        ? 0.33 + r2 * 0.16 // Flowers sit higher on the crown and cascading tips
        : 0.19 + normalizedRank * 0.22 + (r2 - 0.5) * 0.05;

      const lx = spot.x + Math.cos(goldenAngle) * radialSpread;
      const lz = spot.z + Math.sin(goldenAngle) * radialSpread;

      _pos.set(lx, heightOffset, lz);

      // Angle leaves outward like a real fern/hibiscus bush
      const pitchOut = 0.25 + (radialSpread / 0.22) * 0.65 + (r3 - 0.5) * 0.3;
      _Euler.set(
        Math.sin(goldenAngle) * pitchOut,
        goldenAngle + (r1 - 0.5) * 0.6,
        -Math.cos(goldenAngle) * pitchOut
      );
      _quat.setFromEuler(_Euler);

      if (isFlower) {
        // Dainty, slightly rounder flower blossom cluster
        const fScale = 0.55 + r3 * 0.35;
        _scale.set(fScale * 0.85, fScale * 1.35, fScale * 0.95);
        const hex = spot.bloomPalette[p % spot.bloomPalette.length];
        _pColor.setHex(hex);
      } else {
        // Broad lower leaves, finer upper leaves
        const lScale = 0.75 + (1.0 - normalizedRank * 0.35) * 0.45;
        _scale.set(lScale, lScale * (0.8 + r1 * 0.4), lScale);
        // Darker shade greens at the bottom, brighter sunlit greens on top
        const greenIdx = Math.min(
          leafGreens.length - 1,
          Math.floor(normalizedRank * leafGreens.length * 0.85 + r2 * 1.5)
        );
        _pColor.setHex(leafGreens[greenIdx]);
      }

      _mat.compose(_pos, _quat, _scale);
      plantsMesh.setMatrixAt(sprigIdx, _mat);
      plantsMesh.setColorAt(sprigIdx, _pColor);
    }

    _scale.set(1, 1, 1);
    const sh = makeBlobShadow(0.48, 0.48, spot.x, spot.z, 0);
    potShadows.push({ mesh: sh, minQ: spot.minQ });
    addCollider('circle', { x: spot.x, z: spot.z, r: 0.22 }, spot.minQ);
  });

  potsMesh.instanceMatrix.needsUpdate = true;
  potRimsMesh.instanceMatrix.needsUpdate = true;
  potSoilMesh.instanceMatrix.needsUpdate = true;
  potStemsMesh.instanceMatrix.needsUpdate = true;
  plantsMesh.instanceMatrix.needsUpdate = true;
  if (plantsMesh.instanceColor) plantsMesh.instanceColor.needsUpdate = true;

  dressingGroup.add(potsMesh, potRimsMesh, potSoilMesh, potStemsMesh, plantsMesh);

  // -------------------------------------------------------------
  // 10. UTILITY POLES WITH WIRES (along street curb edge)
  // -------------------------------------------------------------
  ctx.wireYAt = wireYAt;
  const poleXs = UTILITY_POLE_XS;
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.15, 7.2, 12);
  const armGeo = new THREE.BoxGeometry(0.10, 0.10, 1.8);
  disposables.push(poleMat, poleGeo, armGeo);

  const polesMesh = new THREE.InstancedMesh(poleGeo, poleMat, poleXs.length);
  const armsMesh = new THREE.InstancedMesh(armGeo, darkMetalMat, poleXs.length);

  poleXs.forEach((px, idx) => {
    _pos.set(px, 3.4, 2.95);
    _quat.identity();
    _mat.compose(_pos, _quat, _scale);
    polesMesh.setMatrixAt(idx, _mat);

    _pos.set(px, 6.7, 2.95);
    _mat.compose(_pos, _quat, _scale);
    armsMesh.setMatrixAt(idx, _mat);

    makeBlobShadow(0.6, 0.6, px, 2.95, 0, 0.45);
    addCollider('circle', { x: px, z: 2.95, r: 0.22 }, 0);
  });
  polesMesh.instanceMatrix.needsUpdate = true;
  armsMesh.instanceMatrix.needsUpdate = true;
  dressingGroup.add(polesMesh);
  dressingGroup.add(armsMesh);
  disposables.push(polesMesh, armsMesh);
  dressingShadowsMesh.count = shadowEntries.length;
  dressingShadowsMesh.instanceMatrix.needsUpdate = true;

  // Hanging utility wires connecting poles
  const wirePoints = [];
  for (let i = 0; i < poleXs.length - 1; i++) {
    const x0 = poleXs[i];
    const x1 = poleXs[i + 1];
    for (const zOffset of [-0.65, 0.0, 0.65]) {
      const zLine = 2.95 + zOffset;
      // 4 segment sag line
      const steps = 6;
      for (let s = 0; s < steps; s++) {
        const t1 = s / steps;
        const t2 = (s + 1) / steps;
        const wx1 = x0 + (x1 - x0) * t1;
        const wx2 = x0 + (x1 - x0) * t2;
        // Parabolic droop (0.35m sag)
        const wy1 = 6.7 - Math.sin(t1 * Math.PI) * 0.35;
        const wy2 = 6.7 - Math.sin(t2 * Math.PI) * 0.35;
        wirePoints.push(new THREE.Vector3(wx1, wy1, zLine), new THREE.Vector3(wx2, wy2, zLine));
      }
    }
  }

  const wireGeo = new THREE.BufferGeometry().setFromPoints(wirePoints);
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1c1917 });
  disposables.push(wireGeo, wireMat);
  const wires = new THREE.LineSegments(wireGeo, wireMat);
  dressingGroup.add(wires);

  // -------------------------------------------------------------
  // 11. QUALITY SCALING (Level 0: ~25%, Level 1: ~40%, Level 2: ~70%, Level 3: 100%)
  // -------------------------------------------------------------
  function applyQuality(level) {
    // Scooters
    scooterGroups.forEach((grp) => {
      const visible = grp.userData.minQ <= level;
      grp.visible = visible;
      if (grp.userData.shadow) grp.userData.shadow.visible = visible;
    });

    // Cars
    car1.visible = car1.userData.minQ <= level;
    if (car1.userData.shadow) car1.userData.shadow.visible = car1.visible;
    car2.visible = car2.userData.minQ <= level;
    if (car2.userData.shadow) car2.userData.shadow.visible = car2.visible;

    // Bollards: adjust count according to level
    const bldCount = bollardSpots.filter((s) => s.minQ <= level).length;
    bollardsMesh.count = bldCount;
    bollardShadows.forEach((bs) => {
      bs.mesh.visible = bs.minQ <= level;
    });

    // Bins: adjust count according to level
    const gCount = greenBinSpots.filter((s) => s.minQ <= level).length;
    greenBinsMesh.count = gCount;
    greenBinRimsMesh.count = gCount;
    greenBinShadows.forEach((bs) => {
      bs.mesh.visible = bs.minQ <= level;
    });

    const bCount = blueBinSpots.filter((s) => s.minQ <= level).length;
    blueBinsMesh.count = bCount;
    blueBinRimsMesh.count = bCount;
    blueBinShadows.forEach((bs) => {
      bs.mesh.visible = bs.minQ <= level;
    });

    // Carts

    teaCartGroup.visible = teaCartGroup.userData.minQ <= level;
    if (teaCartGroup.userData.shadow) teaCartGroup.userData.shadow.visible = teaCartGroup.visible;

    fruitCartGroup.visible = fruitCartGroup.userData.minQ <= level;
    if (fruitCartGroup.userData.shadow) fruitCartGroup.userData.shadow.visible = fruitCartGroup.visible;

    // Flower pots
    const potCounts = [1, 2, 3, 4];
    const pCount = Math.min(potSpots.length, potCounts[level] ?? 4);
    potsMesh.count = pCount;
    potRimsMesh.count = pCount;
    potSoilMesh.count = pCount;
    potStemsMesh.count = pCount * STEMS_PER_POT;
    plantsMesh.count = pCount * SPRIGS_PER_POT;
    potShadows.forEach((ps) => {
      ps.mesh.visible = ps.minQ <= level;
    });

    // Update instanced scooters
    updateScooterInstances(level);

    // Update colliders active state
    registeredColliders.forEach((col) => {
      col.disabled = col.minQuality > level;
    });
  }

  // Merge static props by material within each quality-scaled group, and prevent cross-merging into dressingGroup

  
  teaCartGroup.userData.excludeFromMerge = true;
  mergeStaticByMaterial(teaCartGroup, { ctx, exclude: (o) => o.isSprite || o.userData?.excludeFromMerge });

  fruitCartGroup.userData.excludeFromMerge = true;
  mergeStaticByMaterial(fruitCartGroup, { ctx, exclude: (o) => o.isInstancedMesh });

  car1.userData.excludeFromMerge = true;
  mergeStaticByMaterial(car1, { ctx });

  car2.userData.excludeFromMerge = true;
  mergeStaticByMaterial(car2, { ctx });

  scooterGroups.forEach((moto) => {
    moto.userData.excludeFromMerge = true;
    mergeStaticByMaterial(moto, { ctx });
  });

  mergeStaticByMaterial(dressingGroup, { ctx });

  // Register quality listener
  if (ctx.qualityListeners) {
    ctx.qualityListeners.push(applyQuality);
  }
  applyQuality(ctx.qualityLevel ?? 3);

  // -------------------------------------------------------------
  // 12. FULL DISPOSER
  // -------------------------------------------------------------
  ctx.addDisposer?.(() => {
    // Unregister quality listener
    if (ctx.qualityListeners) {
      const qIdx = ctx.qualityListeners.indexOf(applyQuality);
      if (qIdx >= 0) ctx.qualityListeners.splice(qIdx, 1);
    }

    // Remove colliders
    registeredColliders.forEach((c) => {
      if (ctx.colliders) {
        const cIdx = ctx.colliders.indexOf(c);
        if (cIdx >= 0) ctx.colliders.splice(cIdx, 1);
      }
    });

    if (ctx.emissiveMaterials) {
      const idxT = ctx.emissiveMaterials.findIndex((item) => item.material === tailLightMat);
      if (idxT >= 0) ctx.emissiveMaterials.splice(idxT, 1);
      const idxH = ctx.emissiveMaterials.findIndex((item) => item.material === headLightMat);
      if (idxH >= 0) ctx.emissiveMaterials.splice(idxH, 1);
    }

    // Dispose geometries & materials
    disposables.forEach((d) => d?.dispose?.());
    dressingGroup.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m?.dispose?.());
      }
    });
    scene.remove(dressingGroup);
  });

  return { dressingGroup, applyQuality };
}
