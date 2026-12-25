import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { makeContactShadowTexture } from './textures.js';

export function setupPedestrians(ctx) {
  const { scene } = ctx;
  const pedestrianGroup = new THREE.Group();
  pedestrianGroup.name = 'pedestrianGroup';
  scene.add(pedestrianGroup);
  ctx.pedestriansGroup = pedestrianGroup;

  const disposables = [];
  const colliders = [];

  // Helper to get ground elevation: Road is at Y=-0.24, Sidewalks are at Y=-0.12
  function getGroundY(z) {
    return z >= 4.45 && z <= 27.0 ? -0.24 : -0.12;
  }

  // Contact shadow texture & material with anti-glitch polygon offset
  const shadowTex = makeContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  disposables.push(shadowMat);

  const shadowGeo = new THREE.PlaneGeometry(0.75, 0.75);
  disposables.push(shadowGeo);

  function makeBlobShadow(x, z) {
    return { position: new THREE.Vector3(x, getGroundY(z) + 0.003, z), visible: true };
  }

  // Helper to normalize & merge temp geometries into a single InstancedMesh geometry
  function mergePedParts(parts) {
    const normalized = parts.map((raw) => {
      const g = raw.index ? raw.toNonIndexed() : raw.clone();
      for (const k of Object.keys(g.attributes)) {
        if (k !== 'position' && k !== 'normal' && k !== 'uv') {
          g.deleteAttribute(k);
        }
      }
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv && g.attributes.position) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      return g;
    });
    const merged = BufferGeometryUtils.mergeGeometries(normalized, false);
    normalized.forEach((g) => g.dispose());
    parts.forEach((g) => g.dispose());
    merged.computeVertexNormals();
    return merged;
  }

  // Sculpted, merged instanced body geometries (same 10 InstancedMeshes, zero extra draw calls)
  const headGeo = new THREE.SphereGeometry(0.106, 14, 10);

  // Hair: slightly fuller organic cap with subtle back volume
  const hairCap = new THREE.SphereGeometry(0.118, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
  hairCap.scale(1.02, 1.0, 1.06);
  const hairBackVol = new THREE.SphereGeometry(0.072, 10, 8);
  hairBackVol.scale(1.16, 0.90, 0.82);
  hairBackVol.translate(0, -0.015, -0.068);
  const hairGeo = mergePedParts([hairCap, hairBackVol]);

  // Torso: tapered hip-to-waist-to-shoulders lathe silhouette + subtle collar/neck stub
  const torsoProfile = [
    new THREE.Vector2(0.001, -0.23),
    new THREE.Vector2(0.118, -0.22),
    new THREE.Vector2(0.126, -0.15), // hip flare
    new THREE.Vector2(0.108, -0.04), // tapered waist
    new THREE.Vector2(0.132, 0.09),  // chest
    new THREE.Vector2(0.138, 0.165), // rounded shoulders
    new THREE.Vector2(0.110, 0.205), // shoulder slope
    new THREE.Vector2(0.056, 0.222), // collar base
    new THREE.Vector2(0.050, 0.250), // neck stub
    new THREE.Vector2(0.001, 0.255)
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 12);
  torsoGeo.scale(1.0, 1.0, 0.68);
  torsoGeo.computeVertexNormals();

  // Legs: tapered trouser lathe + rounded shoe cuff at bottom (min y = -0.26 matches ground)
  const legLathe = new THREE.LatheGeometry([
    new THREE.Vector2(0.001, -0.215),
    new THREE.Vector2(0.040, -0.21), // ankle cuff
    new THREE.Vector2(0.047, -0.06), // calf
    new THREE.Vector2(0.056, 0.12),  // thigh
    new THREE.Vector2(0.054, 0.23),  // hip taper
    new THREE.Vector2(0.001, 0.26)   // rounded hip cap
  ], 10);
  legLathe.scale(0.95, 1.0, 1.02);
  const shoeCuff = new RoundedBoxGeometry(0.088, 0.068, 0.142, 2, 0.018);
  shoeCuff.translate(0, -0.226, 0.022);
  const legGeo = mergePedParts([legLathe, shoeCuff]);

  // Arms: rounded shoulder cap + tapered sleeve/forearm + rounded hand sphere
  const armLathe = new THREE.LatheGeometry([
    new THREE.Vector2(0.001, -0.175),
    new THREE.Vector2(0.029, -0.168), // wrist cuff
    new THREE.Vector2(0.036, -0.03),  // forearm/elbow
    new THREE.Vector2(0.043, 0.14),   // upper arm
    new THREE.Vector2(0.038, 0.195),  // shoulder cap
    new THREE.Vector2(0.001, 0.215)
  ], 10);
  const handSphere = new THREE.SphereGeometry(0.029, 8, 6);
  handSphere.scale(0.92, 1.15, 0.92);
  handSphere.translate(0, -0.188, 0.004);
  const armGeo = mergePedParts([armLathe, handSphere]);

  // Bag: rounded backpack with top flap & subtle side-pocket bevel
  const bagBody = new RoundedBoxGeometry(0.11, 0.22, 0.19, 2, 0.022);
  const bagFlap = new RoundedBoxGeometry(0.116, 0.055, 0.196, 2, 0.016);
  bagFlap.translate(0.004, 0.095, 0);
  const bagPocket = new RoundedBoxGeometry(0.042, 0.115, 0.135, 2, 0.014);
  bagPocket.translate(0.052, -0.032, 0);
  const bagGeo = mergePedParts([bagBody, bagFlap, bagPocket]);

  const cupGeo = new THREE.CylinderGeometry(0.032, 0.024, 0.085, 8);
  disposables.push(headGeo, hairGeo, torsoGeo, legGeo, armGeo, bagGeo, cupGeo);

  // 6 distinct authentic Indian palette variants
  const palettes = [
    {
      name: 'Ochre & Dark Denim',
      shirt: new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 }),
      pant: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.6 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
    },
    {
      name: 'Sage Kurta & Beige',
      shirt: new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.7 }),
      pant: new THREE.MeshStandardMaterial({ color: 0xa8a29e, roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.6 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 })
    },
    {
      name: 'Crimson & Slate',
      shirt: new THREE.MeshStandardMaterial({ color: 0xbe185d, roughness: 0.7 }),
      pant: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.6 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
    },
    {
      name: 'Sky Blue & Khaki',
      shirt: new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.7 }),
      pant: new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.6 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 })
    },
    {
      name: 'White Linen & Charcoal',
      shirt: new THREE.MeshStandardMaterial({ color: 0xf4f4f5, roughness: 0.65 }),
      pant: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.6 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.9 })
    },
    {
      name: 'Indigo & Dark Blue',
      shirt: new THREE.MeshStandardMaterial({ color: 0x4f46e5, roughness: 0.7 }),
      pant: new THREE.MeshStandardMaterial({ color: 0x172554, roughness: 0.8 }),
      skin: new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.6 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 })
    }
  ];

  palettes.forEach((pal) => {
    disposables.push(pal.shirt, pal.pant, pal.skin, pal.hair);
  });

  const bagMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.7 });
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xffedd5, roughness: 0.5 });
  disposables.push(bagMat, cupMat);

  // Instanced Meshes for high-performance rendering (Under 25 calls total: 10 draw calls for 14 people)
  const sharedShirtMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const sharedPantMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  const sharedSkinMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const sharedHairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  disposables.push(sharedShirtMat, sharedPantMat, sharedSkinMat, sharedHairMat);

  const PED_COUNT = 13;
  const instancedTorsos = new THREE.InstancedMesh(torsoGeo, sharedShirtMat, PED_COUNT);
  const instancedHeads = new THREE.InstancedMesh(headGeo, sharedSkinMat, PED_COUNT);
  const instancedHairs = new THREE.InstancedMesh(hairGeo, sharedHairMat, PED_COUNT);
  const instancedLeftLegs = new THREE.InstancedMesh(legGeo, sharedPantMat, PED_COUNT);
  const instancedRightLegs = new THREE.InstancedMesh(legGeo, sharedPantMat, PED_COUNT);
  const instancedLeftArms = new THREE.InstancedMesh(armGeo, sharedShirtMat, PED_COUNT);
  const instancedRightArms = new THREE.InstancedMesh(armGeo, sharedShirtMat, PED_COUNT);
  const instancedBags = new THREE.InstancedMesh(bagGeo, bagMat, PED_COUNT);
  const instancedCups = new THREE.InstancedMesh(cupGeo, cupMat, PED_COUNT);
  const instancedShadows = new THREE.InstancedMesh(shadowGeo, shadowMat, PED_COUNT);

  [
    instancedTorsos, instancedHeads, instancedHairs, instancedLeftLegs,
    instancedRightLegs, instancedLeftArms, instancedRightArms,
    instancedBags, instancedCups, instancedShadows
  ].forEach((im) => {
    im.castShadow = false;
    im.frustumCulled = false;
    disposables.push(im);
    pedestrianGroup.add(im);
  });

  // Reusable math objects to eliminate all per-frame allocations
  const _invPedWorld = new THREE.Matrix4();
  const _pPos = new THREE.Vector3();
  const _pQuat = new THREE.Quaternion();
  const _pScale = new THREE.Vector3(1, 1, 1);
  const _pMat = new THREE.Matrix4();
  const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const _axisZ = new THREE.Vector3(0, 0, 1);
  const _axisX = new THREE.Vector3(1, 0, 0);
  const _bagQuat = new THREE.Quaternion().setFromAxisAngle(_axisZ, -0.12);
  const _shadowQuat = new THREE.Quaternion().setFromAxisAngle(_axisX, -Math.PI / 2);

  // Helper builder for a person transformation hierarchy
  function createPedestrian(options = {}) {
    const {
      scale = 1.0,
      hasBag = false,
      hasCup = false
    } = options;

    const pGroup = new THREE.Group();
    pGroup.scale.set(scale, scale, scale);

    const torso = new THREE.Group();
    torso.position.set(0, 0.74, 0);
    pGroup.add(torso);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 1.08, 0);
    pGroup.add(headPivot);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.065, 0.52, 0);
    pGroup.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.065, 0.52, 0);
    pGroup.add(rightLegPivot);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.16, 0.92, 0);
    pGroup.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.16, 0.92, 0);
    pGroup.add(rightArmPivot);

    let cupMesh = null;
    if (hasCup) {
      cupMesh = new THREE.Group();
      cupMesh.position.set(0, -0.38, 0.08);
      rightArmPivot.add(cupMesh);
      rightArmPivot.rotation.x = -0.45;
    }

    return {
      group: pGroup,
      torso,
      headPivot,
      leftLeg: leftLegPivot,
      rightLeg: rightLegPivot,
      leftArm: leftArmPivot,
      rightArm: rightArmPivot,
      hasBag,
      cupMesh
    };
  }

  // -------------------------------------------------------------
  // 13 STREET PEDESTRIANS ACROSS ROADS, SIDEWALKS & SHOPS
  // (Zero people inside cafe; all outdoor street population)
  // -------------------------------------------------------------
  const pedConfigs = [
    // 0. Dedicated Crossing Pedestrian (Crosses along X = 15.0 zebra stripes at randomized intervals)
    {
      type: 'crossing',
      x: 15.0,
      z: 2.4,
      minQ: 0,
      speed: 1.18,
      variant: 0,
      scale: 1.0,
      dir: 1
    },
    // 1. Near Sidewalk Walker Eastbound (X from -22 to +22, middle of footpath)
    {
      type: 'sidewalk_near',
      x: -5.0,
      z: 2.65,
      minQ: 0,
      speed: 1.25,
      variant: 1,
      scale: 0.98,
      dir: 1
    },
    // 2. Far Sidewalk Walker Eastbound (X from -28 to +35, Z = 28.8)
    {
      type: 'sidewalk_far',
      x: 12.0,
      z: 28.8,
      minQ: 1,
      speed: 1.22,
      variant: 2,
      scale: 1.05,
      dir: 1
    },
    // 3. Tea Stall Patron (at Chai Tapri, X = -8.3, Z = 2.80)
    {
      type: 'tea_patron',
      x: -8.3,
      z: 2.80,
      minQ: 2,
      speed: 0.0,
      variant: 4,
      scale: 1.0,
      hasCup: true
    },
    // 5. Far Sidewalk Walker Westbound (X from +32 to -22, Z = 28.8)
    {
      type: 'sidewalk_far_2',
      x: -4.0,
      z: 28.8,
      minQ: 3,
      speed: 1.12,
      variant: 5,
      scale: 0.94,
      dir: -1
    },
    // 6. Evening Jogger on Far Sidewalk (Brisk walker along X from -20 to +30, Z = 29.2)
    {
      type: 'jogger',
      x: 2.0,
      z: 29.2,
      minQ: 0,
      speed: 1.45,
      variant: 1,
      scale: 1.02,
      dir: -1
    },
    // 7. Shopper with Bag on Near Sidewalk (Strolling along X from -18 to +18, middle of footpath)
    {
      type: 'shopper',
      x: 5.5,
      z: 2.45,
      minQ: 0,
      speed: 1.08,
      variant: 2,
      scale: 0.98,
      dir: 1,
      hasBag: true
    },
    // 8. Friend 1 standing & chatting outside shop on cafe apron (X = -1.9, Z = 1.75)
    {
      type: 'chatting',
      x: -1.9,
      z: 1.75,
      minQ: 1,
      speed: 0.0,
      variant: 3,
      scale: 1.02,
      rotY: 0.4
    },
    // 9. Friend 2 standing & chatting outside shop on cafe apron (X = -1.1, Z = 1.65)
    {
      type: 'chatting',
      x: -1.1,
      z: 1.65,
      minQ: 1,
      speed: 0.0,
      variant: 4,
      scale: 0.96,
      rotY: Math.PI + 0.35,
      hasBag: true
    },
    // 10. Near Sidewalk Walker Eastbound (Strolling along X from -16 to +18, middle of footpath)
    {
      type: 'sidewalk_near',
      x: -2.0,
      z: 2.60,
      minQ: 2,
      speed: 1.12,
      variant: 2,
      scale: 1.0,
      dir: 1,
      hasBag: true
    },
    // 11. Near Sidewalk Walker Westbound (X from +22 to -22, middle of footpath)
    {
      type: 'sidewalk_near_west',
      x: 8.0,
      z: 2.30,
      minQ: 2,
      speed: 1.15,
      variant: 5,
      scale: 1.02,
      dir: -1
    },
    // 12. Park Stroll Walker (along far sidewalk & park entrance promenade)
    {
      type: 'park_stroller',
      x: 21.0,
      z: 28.8,
      minQ: 3,
      speed: 0.95,
      variant: 0,
      scale: 0.97,
      dir: 1
    },
    // 12. Far Sidewalk Commuter Westbound (Walking along far sidewalk from +28 to -22, Z = 28.6)
    {
      type: 'sidewalk_far_west',
      x: 16.0,
      z: 28.6,
      minQ: 3,
      speed: 1.12,
      variant: 3,
      scale: 1.04,
      dir: -1
    }
  ];

  const pedestrians = pedConfigs.map((cfg, idx) => {
    const built = createPedestrian({
      variant: cfg.variant,
      scale: cfg.scale,
      hasBag: cfg.hasBag,
      hasPhone: cfg.hasPhone,
      hasCup: cfg.hasCup
    });

    const groundY = getGroundY(cfg.z);
    built.group.position.set(cfg.x, groundY, cfg.z);
    if (cfg.rotY !== undefined) {
      built.group.rotation.y = cfg.rotY;
    }
    pedestrianGroup.add(built.group);

    const shadow = makeBlobShadow(cfg.x, cfg.z);

    // Collider so player walks around pedestrian
    const col = ctx.addCircleCollider
      ? ctx.addCircleCollider(cfg.x, cfg.z, 0.28)
      : { type: 'circle', x: cfg.x, z: cfg.z, r: 0.28 };
    col.minQ = cfg.minQ;
    colliders.push(col);

    const isCrossing = cfg.type === 'crossing';
    return {
      index: idx,
      type: cfg.type,
      built,
      shadow,
      collider: col,
      x: cfg.x,
      z: cfg.z,
      baseY: groundY,
      targetX: cfg.x,
      targetZ: cfg.z,
      speed: cfg.speed,
      direction: cfg.dir || 1,
      minQ: cfg.minQ,
      active: true,
      walkTimer: idx * 2.1,
      pauseTimer: isCrossing ? (6.0 + Math.random() * 8.0) : 0,
      orderTimer: 0,
      customerStep: 0, // 0: approach counter -> 1: order -> 2: back to sidewalk -> 3: walk away
      state: isCrossing ? 'pausing' : (cfg.speed > 0 ? 'walking' : 'idle'),
      avoidOffset: 0
    };
  });

  // Initialize per-pedestrian palette colors on shared instanced meshes
  pedConfigs.forEach((cfg, idx) => {
    const pal = palettes[cfg.variant % palettes.length];
    instancedTorsos.setColorAt(idx, pal.shirt.color);
    instancedHeads.setColorAt(idx, pal.skin.color);
    instancedHairs.setColorAt(idx, pal.hair.color);
    instancedLeftLegs.setColorAt(idx, pal.pant.color);
    instancedRightLegs.setColorAt(idx, pal.pant.color);
    instancedLeftArms.setColorAt(idx, pal.shirt.color);
    instancedRightArms.setColorAt(idx, pal.shirt.color);
  });
  if (instancedTorsos.instanceColor) instancedTorsos.instanceColor.needsUpdate = true;
  if (instancedHeads.instanceColor) instancedHeads.instanceColor.needsUpdate = true;
  if (instancedHairs.instanceColor) instancedHairs.instanceColor.needsUpdate = true;
  if (instancedLeftLegs.instanceColor) instancedLeftLegs.instanceColor.needsUpdate = true;
  if (instancedRightLegs.instanceColor) instancedRightLegs.instanceColor.needsUpdate = true;
  if (instancedLeftArms.instanceColor) instancedLeftArms.instanceColor.needsUpdate = true;
  if (instancedRightArms.instanceColor) instancedRightArms.instanceColor.needsUpdate = true;

  // -------------------------------------------------------------
  // 5 Hz AI STATE UPDATE & 30 Hz PER-INSTANCE MATRIX ANIMATION
  // -------------------------------------------------------------
  let aiAccumulator = 0;
  let matrixAccumulator = 0;
  let pedSimAccumulator = 0;
  ctx.isPedestrianOnCrossing = false;

  const pedestriansUpdater = function pedestriansUpdater(dt, t) {
    if (ctx.pacing) {
      if (ctx.pacing.getProfile() === 'hidden') return;
      pedSimAccumulator += dt;
      const simInterval = (ctx.isEcoMode || ctx.pacing.getProfile() === 'idle') ? (1 / 15) : (1 / 30);
      if (pedSimAccumulator < simInterval) return;
      dt = pedSimAccumulator;
      pedSimAccumulator = 0;
    }

    aiAccumulator += dt;
    const runAI = aiAccumulator >= 0.2; // 5 Hz AI decisions
    if (runAI) {
      aiAccumulator = 0;
    }

    let isAnyCrossingRoad = false;
    const playerPos = ctx.player?.position;
    const camPos = ctx.camera?.position;
    const numPeds = pedestrians.length;

    // 1. Pedestrian-to-Pedestrian Separation & Steering
    for (let i = 0; i < numPeds; i++) {
      const p = pedestrians[i];
      if (!p.active) continue;

      // In Eco mode: hide odd non-crossing pedestrians and disable their colliders instead of freezing mid-stride
      const ecoHidden = !!(ctx.isEcoMode && i % 2 !== 0 && p.type !== 'crossing');
      if (p.ecoHidden !== ecoHidden) {
        p.ecoHidden = ecoHidden;
        p.built.group.visible = p.active && !ecoHidden;
        p.shadow.visible = p.active && !ecoHidden;
        p.collider.disabled = !p.active || ecoHidden;
      }
      if (ecoHidden) continue;

      // Distance culling & rate throttling for far pedestrians (> 60m at 10 Hz)
      if (runAI) {
        p.aiPending = true;
      }
      p.aiElapsed = (p.aiElapsed || 0) + dt;
      let stepDt = dt;
      if (camPos) {
        const distToCam = Math.hypot(p.x - camPos.x, p.z - camPos.z);
        if (distToCam > 60) {
          p.farAccumulator = (p.farAccumulator || 0) + dt;
          if (p.farAccumulator < 0.1) continue; // 10 Hz
          stepDt = p.farAccumulator;
          p.farAccumulator = 0;
        } else {
          p.farAccumulator = 0;
        }
      }
      const pedRunAI = !!p.aiPending;
      let pedAiDt = 0;
      if (pedRunAI) {
        pedAiDt = p.aiElapsed;
        p.aiPending = false;
        p.aiElapsed = 0;
      }

      // Player avoidance & footpath detection: if player is within 1.2m, step aside laterally; if directly ahead on footpath, yield/stop
      const isCrossingPed = p.type === 'crossing';
      let targetAvoidOffset = 0;
      let playerInPath = false;
      if (playerPos) {
        const dx = p.x - playerPos.x;
        const dz = p.z - playerPos.z;
        const distToPlayer = Math.hypot(dx, dz);

        if (distToPlayer < 1.2 && distToPlayer > 0.05) {
          const sep = isCrossingPed ? dx : dz;
          targetAvoidOffset += (sep >= 0 ? 0.35 : -0.35) * (1.2 - distToPlayer);
        }

        // Footpath player detection: if player is directly ahead within stopping distance, pedestrian stops / yields
        if (!isCrossingPed) {
          const isAhead = (p.direction > 0 && playerPos.x > p.x && (playerPos.x - p.x) < 1.4) ||
                          (p.direction < 0 && playerPos.x < p.x && (p.x - playerPos.x) < 1.4);
          if (isAhead && Math.abs(dz) < 0.65) {
            playerInPath = true;
          }
        } else {
          const isAhead = (p.direction > 0 && playerPos.z > p.z && (playerPos.z - p.z) < 1.4) ||
                          (p.direction < 0 && playerPos.z < p.z && (p.z - playerPos.z) < 1.4);
          if (isAhead && Math.abs(dx) < 0.65) {
            playerInPath = true;
          }
        }

        // Head glance toward player within 3.0m (wrap angle to [-PI, PI] before clamping)
        if (distToPlayer < 3.0 && p.built.headPivot) {
          let targetAngle = Math.atan2(playerPos.x - p.x, playerPos.z - p.z) - p.built.group.rotation.y;
          while (targetAngle > Math.PI) targetAngle -= Math.PI * 2;
          while (targetAngle < -Math.PI) targetAngle += Math.PI * 2;
          const clamped = Math.max(-0.65, Math.min(0.65, targetAngle));
          p.built.headPivot.rotation.y = THREE.MathUtils.lerp(p.built.headPivot.rotation.y, clamped, stepDt * 6.0);
        } else if (p.built.headPivot) {
          p.built.headPivot.rotation.y = THREE.MathUtils.lerp(p.built.headPivot.rotation.y, 0, stepDt * 4.0);
        }
      }

      // Animal avoidance: pedestrians avoid stepping on animals (within 1.1m)
      if (ctx.animals?.getAnimals) {
        const animalList = ctx.animals.getAnimals();
        for (let a = 0; a < animalList.length; a++) {
          const an = animalList[a];
          if (an.active === false) continue;
          const adx = p.x - an.x;
          const adz = p.z - an.z;
          const distToAnimal = Math.hypot(adx, adz);
          if (distToAnimal < 1.1 && distToAnimal > 0.05) {
            const sep = isCrossingPed ? adx : adz;
            targetAvoidOffset += (sep >= 0 ? 0.32 : -0.32) * (1.1 - distToAnimal);
          }
        }
      }

      // Pedestrian-to-Pedestrian avoidance (walk between empty spaces naturally)
      for (let j = 0; j < numPeds; j++) {
        if (i === j) continue;
        const other = pedestrians[j];
        if (!other.active || other.ecoHidden) continue;
        const pdx = p.x - other.x;
        const pdz = p.z - other.z;
        const pDist = Math.hypot(pdx, pdz);
        if (pDist < 1.1 && pDist > 0.02) {
          const overlap = 1.1 - pDist;
          const sep = isCrossingPed ? pdx : pdz;
          targetAvoidOffset += (sep >= 0 ? 0.32 : -0.32) * overlap;
        }
      }

      // Static Obstacle Avoidance (dustbins, trees, carts, poles from ctx.colliders)
      if (ctx.colliders && p.speed > 0) {
        for (let cIdx = 0; cIdx < ctx.colliders.length; cIdx++) {
          const col = ctx.colliders[cIdx];
          if (col === p.collider || col.disabled) continue;
          if (col.minQuality !== undefined && ctx.quality?.level !== undefined && col.minQuality > ctx.quality.level) continue;

          if (col.type === 'circle') {
            const cdx = col.x - p.x;
            const cdz = col.z - p.z;
            const lateralCheck = isCrossingPed ? Math.abs(cdz) < 1.4 : Math.abs(cdx) < 1.4;
            if (lateralCheck) {
              const cDist = Math.hypot(cdx, cdz);
              const clearRadius = (col.r || 0.22) + 0.36;
              if (cDist < clearRadius && cDist > 0.01) {
                const sep = isCrossingPed ? cdx : cdz;
                const pushSign = sep > 0 ? -0.42 : 0.42;
                targetAvoidOffset += pushSign * (clearRadius - cDist);
              }
            }
          } else if (col.type === 'box') {
            const pad = 0.36;
            if (p.x >= col.minX - pad && p.x <= col.maxX + pad) {
              if (p.z >= col.minZ - pad && p.z <= col.maxZ + pad) {
                if (isCrossingPed) {
                  const boxMidX = (col.minX + col.maxX) * 0.5;
                  const halfW = (col.maxX - col.minX) * 0.5;
                  const push = (halfW + pad) - Math.abs(p.x - boxMidX);
                  targetAvoidOffset += (p.x < boxMidX ? -1 : 1) * push;
                } else {
                  const boxMidZ = (col.minZ + col.maxZ) * 0.5;
                  const halfD = (col.maxZ - col.minZ) * 0.5;
                  const push = (halfD + pad) - Math.abs(p.z - boxMidZ);
                  targetAvoidOffset += (p.z < boxMidZ ? -1 : 1) * push;
                }
              }
            }
          }
        }
      }

      p.avoidOffset = THREE.MathUtils.lerp(p.avoidOffset || 0, targetAvoidOffset, 1 - Math.exp(-stepDt * 6.0));

      // AI decisions at 5 Hz
      if (pedRunAI) {
        // Dedicated Crossing Pedestrian (Occasional, natural, randomized crossing)
        if (isCrossingPed) {
          if (p.state === 'walking') {
            if (p.direction > 0 && p.z >= 28.2) {
              p.state = 'pausing';
              p.direction = -1;
              // Randomized wait interval on far sidewalk: 12 to 24 seconds
              p.pauseTimer = 12.0 + Math.random() * 12.0;
            } else if (p.direction < 0 && p.z <= 2.45) {
              p.state = 'pausing';
              p.direction = 1;
              // Randomized wait interval on near sidewalk: 12 to 24 seconds
              p.pauseTimer = 12.0 + Math.random() * 12.0;
            }
          } else if (p.state === 'pausing') {
            p.pauseTimer -= pedAiDt;
            if (p.pauseTimer <= 0) {
              p.state = 'walking';
              // Natural random variation in walking speed
              p.speed = 1.12 + Math.random() * 0.16;
            }
          }
          if (p.z >= 4.45 && p.z <= 27.0) {
            isAnyCrossingRoad = true;
          }
        } else if (p.type === 'sidewalk_near' || p.type === 'shopper') {
          if (p.direction > 0 && p.x >= 22.0) p.direction = -1;
          else if (p.direction < 0 && p.x <= -22.0) p.direction = 1;
        } else if (p.type === 'sidewalk_near_west') {
          if (p.direction < 0 && p.x <= -20.0) p.direction = 1;
          else if (p.direction > 0 && p.x >= 20.0) p.direction = -1;
        } else if (p.type === 'sidewalk_far' || p.type === 'sidewalk_far_2' || p.type === 'sidewalk_far_west' || p.type === 'jogger') {
          if (p.direction > 0 && p.x >= 32.0) p.direction = -1;
          else if (p.direction < 0 && p.x <= -28.0) p.direction = 1;
        } else if (p.type === 'park_stroller') {
          if (p.direction > 0 && p.x >= 32.0) p.direction = -1;
          else if (p.direction < 0 && p.x <= 18.0) p.direction = 1;
        }
      }

      // Footpath & road zebra crossing occupancy check on every frame (tightened to near curb z = 4.45)
      if (isCrossingPed) {
        if (p.z >= 4.45 && p.z <= 27.0) {
          isAnyCrossingRoad = true;
        }
      }

      // 2. Movement & Walk Animation
      if (p.speed > 0 && p.state === 'walking' && !playerInPath) {
        p.walkTimer += stepDt * (p.speed * 4.4);

        if (isCrossingPed) {
          p.z += p.direction * p.speed * stepDt;
          p.built.group.rotation.y = p.direction > 0 ? 0 : Math.PI;
        } else {
          p.x += p.direction * p.speed * stepDt;
          p.built.group.rotation.y = p.direction > 0 ? Math.PI / 2 : -Math.PI / 2;
        }

        // Leg swings with phase offset
        const legAngle = Math.sin(p.walkTimer) * 0.45;
        p.built.leftLeg.rotation.x = legAngle;
        p.built.rightLeg.rotation.x = -legAngle;

        // Arm swings counter-phase (unless holding beverage cup)
        if (!p.built.cupMesh?.visible) {
          p.built.leftArm.rotation.x = -legAngle * 0.65;
          p.built.rightArm.rotation.x = legAngle * 0.65;
        } else {
          p.built.leftArm.rotation.x = -legAngle * 0.65;
        }

        // Subtle torso sway & vertical bounce
        p.built.torso.rotation.y = Math.sin(p.walkTimer) * 0.04;
        const currentGroundY = getGroundY(p.z);
        p.baseY = currentGroundY;
        p.built.group.position.y = p.baseY + Math.abs(Math.sin(p.walkTimer * 2)) * 0.022;
      } else {
        // Idle pose (standing / chatting)
        p.built.leftLeg.rotation.x = 0;
        p.built.rightLeg.rotation.x = 0;
        if (!p.built.cupMesh?.visible) {
          p.built.leftArm.rotation.x = 0;
          p.built.rightArm.rotation.x = 0;
        } else {
          p.built.leftArm.rotation.x = 0;
        }
        const currentGroundY = getGroundY(p.z);
        p.baseY = currentGroundY;
        p.built.group.position.y = p.baseY + Math.sin(t * 2.2 + p.index) * 0.004;

        // Crossing pedestrian looking left/right while waiting on sidewalk
        if (p.type === 'crossing' && p.state === 'pausing' && p.built.headPivot) {
          if (p.pauseTimer < 3.0) {
            p.built.headPivot.rotation.y = Math.sin(t * 3.5) * 0.55;
          } else {
            p.built.headPivot.rotation.y = Math.sin(t * 1.2) * 0.18;
          }
        }

        // Chatting friends small gestures
        if (p.type === 'chatting') {
          p.built.headPivot.rotation.y = Math.sin(t * 2.0 + p.index) * 0.22;
          p.built.leftArm.rotation.x = Math.sin(t * 1.8 + p.index) * 0.12;
        }
      }

      // Compute actual position clamped to the open corridor (apply avoidance along X for crossing pedestrians)
      let actualX = p.x;
      let actualZ = p.z;
      if (isCrossingPed) {
        actualX = Math.max(13.8, Math.min(16.2, p.x + p.avoidOffset));
      } else {
        actualZ = p.z + p.avoidOffset;
        if (p.type !== 'tea_patron' && p.z < 10.0) {
          // Near sidewalk middle-of-footpath corridor: clear of shop steps (<= 1.2) and trees/dustbins (>= 3.4)
          actualZ = Math.max(1.3, Math.min(3.25, actualZ));
        } else if (p.z > 20.0) {
          // Far sidewalk corridor: clear of curb (27.0) and far dustbins (29.8)
          actualZ = Math.max(28.0, Math.min(29.8, actualZ));
        }
      }

      const groundY = getGroundY(actualZ);
      p.baseY = groundY;

      // Update positions with avoidance offset
      p.built.group.position.x = actualX;
      p.built.group.position.z = actualZ;

      // Update shadow position directly on ground plane
      p.shadow.position.x = actualX;
      p.shadow.position.y = groundY + 0.003;
      p.shadow.position.z = actualZ;

      // Update collider position
      p.collider.x = actualX;
      p.collider.z = actualZ;
    }

    // 30 Hz Instanced Matrices Update
    matrixAccumulator += dt;
    if (matrixAccumulator >= 1 / 30) {
      matrixAccumulator = 0;
      pedestrianGroup.updateMatrixWorld(true);
      _invPedWorld.copy(pedestrianGroup.matrixWorld).invert();

      pedestrians.forEach((p, i) => {
        if (!p.active || p.ecoHidden) {
          instancedTorsos.setMatrixAt(i, _zeroMat);
          instancedHeads.setMatrixAt(i, _zeroMat);
          instancedHairs.setMatrixAt(i, _zeroMat);
          instancedLeftLegs.setMatrixAt(i, _zeroMat);
          instancedRightLegs.setMatrixAt(i, _zeroMat);
          instancedLeftArms.setMatrixAt(i, _zeroMat);
          instancedRightArms.setMatrixAt(i, _zeroMat);
          instancedBags.setMatrixAt(i, _zeroMat);
          instancedCups.setMatrixAt(i, _zeroMat);
          instancedShadows.setMatrixAt(i, _zeroMat);
          return;
        }

        // Torso: built.torso
        _pMat.multiplyMatrices(_invPedWorld, p.built.torso.matrixWorld);
        instancedTorsos.setMatrixAt(i, _pMat);

        // Head: built.headPivot
        _pMat.multiplyMatrices(_invPedWorld, p.built.headPivot.matrixWorld);
        instancedHeads.setMatrixAt(i, _pMat);

        // Hair: local (0, 0.02, -0.01) on headPivot
        _pPos.set(0, 0.02, -0.01);
        _pQuat.identity();
        _pScale.set(1, 1, 1);
        _pMat.compose(_pPos, _pQuat, _pScale);
        _pMat.premultiply(p.built.headPivot.matrixWorld);
        _pMat.premultiply(_invPedWorld);
        instancedHairs.setMatrixAt(i, _pMat);

        // Left Leg: local (0, -0.26, 0) on leftLeg
        _pPos.set(0, -0.26, 0);
        _pMat.compose(_pPos, _pQuat, _pScale);
        _pMat.premultiply(p.built.leftLeg.matrixWorld);
        _pMat.premultiply(_invPedWorld);
        instancedLeftLegs.setMatrixAt(i, _pMat);

        // Right Leg: local (0, -0.26, 0) on rightLeg
        _pPos.set(0, -0.26, 0);
        _pMat.compose(_pPos, _pQuat, _pScale);
        _pMat.premultiply(p.built.rightLeg.matrixWorld);
        _pMat.premultiply(_invPedWorld);
        instancedRightLegs.setMatrixAt(i, _pMat);

        // Left Arm: local (0, -0.20, 0) on leftArm
        _pPos.set(0, -0.20, 0);
        _pMat.compose(_pPos, _pQuat, _pScale);
        _pMat.premultiply(p.built.leftArm.matrixWorld);
        _pMat.premultiply(_invPedWorld);
        instancedLeftArms.setMatrixAt(i, _pMat);

        // Right Arm: local (0, -0.20, 0) on rightArm
        _pPos.set(0, -0.20, 0);
        _pMat.compose(_pPos, _pQuat, _pScale);
        _pMat.premultiply(p.built.rightArm.matrixWorld);
        _pMat.premultiply(_invPedWorld);
        instancedRightArms.setMatrixAt(i, _pMat);

        // Bag
        if (p.built.hasBag) {
          _pPos.set(0.16, 0.56, 0.08);
          _pMat.compose(_pPos, _bagQuat, _pScale);
          _pMat.premultiply(p.built.group.matrixWorld);
          _pMat.premultiply(_invPedWorld);
          instancedBags.setMatrixAt(i, _pMat);
        } else {
          instancedBags.setMatrixAt(i, _zeroMat);
        }

        // Cup
        if (p.built.cupMesh) {
          _pPos.set(0, -0.38, 0.08);
          _pQuat.identity();
          _pMat.compose(_pPos, _pQuat, _pScale);
          _pMat.premultiply(p.built.rightArm.matrixWorld);
          _pMat.premultiply(_invPedWorld);
          instancedCups.setMatrixAt(i, _pMat);
        } else {
          instancedCups.setMatrixAt(i, _zeroMat);
        }

        // Shadow
        const shadowX = p.built.group.position.x;
        const shadowZ = p.built.group.position.z;
        _pPos.set(shadowX, getGroundY(shadowZ) + 0.003, shadowZ);
        _pMat.compose(_pPos, _shadowQuat, _pScale);
        instancedShadows.setMatrixAt(i, _pMat);
      });

      instancedTorsos.instanceMatrix.needsUpdate = true;
      instancedHeads.instanceMatrix.needsUpdate = true;
      instancedHairs.instanceMatrix.needsUpdate = true;
      instancedLeftLegs.instanceMatrix.needsUpdate = true;
      instancedRightLegs.instanceMatrix.needsUpdate = true;
      instancedLeftArms.instanceMatrix.needsUpdate = true;
      instancedRightArms.instanceMatrix.needsUpdate = true;
      instancedBags.instanceMatrix.needsUpdate = true;
      instancedCups.instanceMatrix.needsUpdate = true;
      instancedShadows.instanceMatrix.needsUpdate = true;
    }

    ctx.isPedestrianOnCrossing = isAnyCrossingRoad;
  };
  ctx.addUpdater(pedestriansUpdater);

  // -------------------------------------------------------------
  // QUALITY SCALING (Level 0: ~25%, Level 1: ~40%, Level 2: ~70%, Level 3: 100%)
  // -------------------------------------------------------------
  function applyQuality(level) {
    pedestrians.forEach((p) => {
      const active = p.minQ <= level;
      p.active = active;
      const visible = active && !p.ecoHidden;
      p.built.group.visible = visible;
      p.shadow.visible = visible;
      p.collider.disabled = !visible;
    });
  }

  if (ctx.qualityListeners) {
    ctx.qualityListeners.push(applyQuality);
  }
  applyQuality(ctx.qualityLevel ?? 3);

  // Expose API for external queries & debug HUD
  ctx.pedestrians = {
    getCount: () => pedestrians.filter((p) => p.active && !p.ecoHidden).length,
    getPedestrians: () => pedestrians
  };

  // -------------------------------------------------------------
  // FULL DISPOSER
  // -------------------------------------------------------------
  ctx.addDisposer?.(() => {
    if (ctx.updaters) {
      const uIdx = ctx.updaters.indexOf(pedestriansUpdater);
      if (uIdx >= 0) ctx.updaters.splice(uIdx, 1);
    }

    if (ctx.qualityListeners) {
      const qIdx = ctx.qualityListeners.indexOf(applyQuality);
      if (qIdx >= 0) ctx.qualityListeners.splice(qIdx, 1);
    }

    colliders.forEach((c) => {
      if (ctx.colliders) {
        const cIdx = ctx.colliders.indexOf(c);
        if (cIdx >= 0) ctx.colliders.splice(cIdx, 1);
      }
    });

    disposables.forEach((d) => d?.dispose?.());
    pedestrianGroup.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m?.dispose?.());
      }
    });
    scene.remove(pedestrianGroup);
    ctx.isPedestrianOnCrossing = false;
    delete ctx.pedestrians;
  });

  return { pedestrianGroup, pedestrians, applyQuality };
}
