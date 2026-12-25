// shop.js — Tribal Brew Coffee, New BEL Road. Rebuilt from reference photos.
//
// Layout (shop-local, group sits at z = SHOP_Z in the world; x → right, z → street):
//   LEFT  : barista bay  — orange Warli walls, white grinder + red espresso machine on the
//           left work counter, stainless prep counter at the back, menu light-boxes.
//   FRONT : navy kiosk counter with leaf end-panel, bakery display (orange glass top), cloches.
//   GATE  : L-return counter with the hinged flap + swing door (x = 0.72).
//   RIGHT : customer bay — blue tribal walls, glass-top BEAN counter along the right wall,
//           wooden wire stools, patterned shelves, wall fan.
//   ABOVE : stepped fascia (Kannada | jaguar crest | English), scalloped awning, wire-mesh
//           ceiling with wooden beams, track lights and hanging wicker planters.
//
// Every anchor other modules rely on (stools, couple table, gate, menu screens, jenga,
// ctx.* fields, return value) is kept exactly where it was.
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeStaticByMaterial } from './merge.js';
import { derivePbrMapsFromTexture, makeFabricWeaveMaps } from './pbrTextures.js';
import {
  makeWoodNoiseTexture,
  makeContactShadowTexture,
  makeFiveMenuScreensTexture,
  makeMiniChalkboardTexture,
  makeQRStandTexture
} from './textures.js';
import * as TX from './shopTextures.js';
import { createKit, createSpring, makeRng, scaleUV, SHOP_Z, FRONT_TOP_Y, WORK_TOP_Y, BEAN_TOP_Y, LOOK } from './shopKit.js';
import {
  createCookieBiscuit,
  createTribalPaperCup,
  buildEspressoMachine,
  buildGrinder,
  buildCloche,
  buildPlanter,
  buildStoolGeometries,
  resetShopPropsCache
} from './shopProps.js';

export { createCookieBiscuit, createTribalPaperCup };
export const GIRL_STOOL_Z = 0.15;
export const BOY_STOOL_Z = 0.92;

/** Set false if lights.js already lights the interior. */
const ENABLE_SHOP_SPOTS = false;
/** Festive clay diyas along the front counter (Diwali is 8 Nov 2026). */
const SEASONAL_DIYAS = true;

export function setupShop(ctx) {
  const { scene, LOW } = ctx;
  const kit = createKit(ctx);
  const { mat, metal, glass, basic, emissive, geo, own } = kit;
  TX.setTextureAnisotropy(Math.min(4, ctx.renderer?.capabilities?.getMaxAnisotropy?.() ?? 4));
  const rng = makeRng(20261031);

  const shopGroup = new THREE.Group();
  shopGroup.name = 'shopGroup';
  shopGroup.position.set(0, 0, SHOP_Z);
  ctx.shopGroup = shopGroup;
  scene.add(shopGroup);
  shopGroup.updateMatrixWorld(true);

  const smallProps = new THREE.Group();
  smallProps.name = 'smallProps';
  shopGroup.add(smallProps);
  ctx.smallProps = smallProps;

  // ------------------------------------------------------------------ builders
  const mk = (geometry, material, x = 0, y = 0, z = 0, o = {}) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    if (o.rot) m.rotation.set(o.rot[0] || 0, o.rot[1] || 0, o.rot[2] || 0);
    m.castShadow = !!o.cast;
    m.receiveShadow = !!o.recv;
    (o.parent || shopGroup).add(m);
    if (o.collider) ctx.addBoxCollider?.(m);
    return m;
  };
  const box = (w, h, d, m, x, y, z, o) => mk(new THREE.BoxGeometry(w, h, d), m, x, y, z, o);
  const rbox = (w, h, d, r, m, x, y, z, o) => mk(new RoundedBoxGeometry(w, h, d, 2, r), m, x, y, z, o);
  const cyl = (rt, rb, h, seg, m, x, y, z, o) => mk(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z, o);
  const plane = (w, h, m, x, y, z, o) => mk(new THREE.PlaneGeometry(w, h), m, x, y, z, o);
  const SOLID = { cast: true, recv: true };
  const SP = { parent: smallProps }; // small props: no shadows, distance-culled

  // ------------------------------------------------------------------ textures
  const T = {
    orange: own(TX.makeOrangeWallTexture(LOW)),
    blue: own(TX.makeBlueWallTexture(LOW)),
    tile: own(TX.makeTileFloorTexture()),
    woodFloor: own(TX.makeWoodFloorTexture()),
    meshCeil: own(TX.makeMeshCeilingTexture()),
    granite: own(TX.makeGraniteTexture()),
    beans: own(TX.makeBeansTexture()),
    bandBeans: own(TX.makeBandTexture('beans', 1024, 96)),
    bandTri: own(TX.makeBandTexture('triangles', 1024, 96)),
    edgeTri: own(TX.makeBandTexture('triangles', 2048, 108)),
    signL: own(TX.makeSignLeftTexture()),
    signR: own(TX.makeSignRightTexture()),
    crest: own(TX.makeCrestTexture()),
    round: own(TX.makeRoundSignTexture()),
    kiosk: own(TX.makeKioskFrontTexture()),
    leafSide: own(TX.makeLeafSideTexture()),
    cabinet: own(TX.makeCabinetDoorTexture()),
    fridge: own(TX.makeFridgeTexture()),
    tv: own(TX.makeTvTexture()),
    bagLight: own(TX.makeBagTexture(false)),
    bagDark: own(TX.makeBagTexture(true))
  };
  const woodTex = makeWoodNoiseTexture(); // owned by textures.js
  const shadowTex = makeContactShadowTexture(); // owned by textures.js

  // ------------------------------------------------------------------ materials
  const navy = mat(0x1b4a8f, { roughness: 0.5 });
  const navyDeep = mat(0x12336b, { roughness: 0.55 });
  const orangeLam = mat(0xf08a1d, { roughness: 0.42 });
  const black = mat(0x16181b, { roughness: 0.45 });
  const woodDark = mat(0x3a2217, { roughness: 0.8 });
  const cream = mat(0xf2ece0, { roughness: 0.45 });
  const steel = metal(0xbcc3ca, 0.38, 0.85, 0.5);
  const chrome = metal(0xe6ebf2, 0.2, 0.9, 0.6);
  const brass = metal(0xe3a92c, 0.3, 0.8, 0.5);
  const graniteMat = mat(0xffffff, { map: T.granite, roughness: 0.38, metalness: 0.1, envMap: kit.env, envMapIntensity: 0.35 });
  const decal = (map, extra = {}) =>
    mat(0xffffff, { map, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...extra });
  const graniteTop = (w, d, x, y, z, h = 0.07) =>
    mk(scaleUV(new RoundedBoxGeometry(w, h, d, 2, 0.02), w / 0.7, d / 0.7), graniteMat, x, y, z, SOLID);
  const graniteSlab = (w, d, x, y, z, h = 0.07) =>
    mk(scaleUV(new THREE.BoxGeometry(w, h, d), w / 0.7, d / 0.7), graniteMat, x, y, z, SOLID);

  // contact-shadow blobs under big furniture (cheap, fake AO)
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  own(shadowMat);
  const blob = (w, d, x, z) => {
    const m = mk(new THREE.PlaneGeometry(w, d), shadowMat, x, 0.006, z);
    m.rotation.x = -Math.PI / 2;
    return m;
  };

  // ================================================================== FLOORS
  const woodFloorMat = mat(0xffffff, { map: T.woodFloor, roughness: 0.62 });
  const tileMat = mat(0xffffff, { map: T.tile, roughness: 0.38 });
  mk(scaleUV(new THREE.BoxGeometry(4.45, 0.24, 5.2), 4.45, 5.2), woodFloorMat, -1.375, -0.12, 0, { recv: true });
  mk(scaleUV(new THREE.BoxGeometry(2.75, 0.24, 5.2), 2.75 / 1.2, 5.2 / 1.2), tileMat, 2.225, -0.12, 0, { recv: true });
  box(1.5, 0.012, 0.55, mat(0x15171a, { roughness: 0.95 }), -1.55, 0.006, -0.3, { recv: true }); // rubber mat
  box(7.3, 0.16, 0.65, mat(0x2f63b0, { roughness: 0.8 }), 0, -0.16, 2.75, { recv: true }); // blue front step

  // ================================================================== WALLS
  const orangeWall = mat(0xffffff, { map: T.orange, roughness: 0.88 });
  const blueWall = mat(0xffffff, { map: T.blue, roughness: 0.85 });
  const wall = (w, h, d, m, x, y, z, tile) =>
    mk(scaleUV(new THREE.BoxGeometry(w, h, d), Math.max(w, d) / tile, 1), m, x, y, z, { ...SOLID, collider: true });
  wall(0.18, 3.3, 5.02, orangeWall, -3.5, 1.65, 0.09, TX.ORANGE_WALL_TILE);
  wall(4.44, 3.3, 0.18, orangeWall, -1.37, 1.65, -2.5, TX.ORANGE_WALL_TILE);
  wall(2.74, 3.3, 0.18, blueWall, 2.22, 1.65, -2.5, TX.BLUE_WALL_TILE);
  wall(0.18, 3.3, 5.02, blueWall, 3.5, 1.65, 0.09, TX.BLUE_WALL_TILE);
  box(0.08, 3.32, 0.21, navy, 0.85, 1.65, -2.5, SOLID); // seam trim

  // plain navy cladding on the outside of the side/back walls (the art is for the inside)
  const outer = mat(0x14264a, { roughness: 0.85 });
  plane(5.02, 3.3, outer, -3.594, 1.65, 0.09, { rot: [0, -Math.PI / 2, 0], recv: true });
  plane(5.02, 3.3, outer, 3.594, 1.65, 0.09, { rot: [0, Math.PI / 2, 0], recv: true });
  plane(7.2, 3.3, outer, 0, 1.65, -2.594, { rot: [0, Math.PI, 0], recv: true });

  [-3.5, 0.95, 3.5].forEach((px) => {
    const w = px === 0.95 ? 0.3 : 0.22;
    box(w, 3.35, px === 0.95 ? 0.26 : 0.22, navyDeep, px, 1.65, 2.5, { ...SOLID, collider: true });
  });

  // ================================================================== CEILING (wire mesh + beams + header)
  box(7.3, 0.14, 5.3, mat(0x18181b, { roughness: 0.85 }), 0, 3.25, 0, SOLID);
  const ceilGeo = scaleUV(new THREE.PlaneGeometry(7.2, 5.1), 7.2 / 0.4, 5.1 / 0.4);
  // faint self-lit so the mesh reads like bounce light from the planters (no real light needed up here)
  mk(ceilGeo, mat(0xffffff, { map: T.meshCeil, emissiveMap: T.meshCeil, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.9 }), 0, 3.178, 0, { rot: [Math.PI / 2, 0, 0] });
  [-2.05, -1.0, 0.05, 1.1, 2.1].forEach((z) => box(7.2, 0.09, 0.1, woodDark, 0, 3.14, z));
  box(7.2, 0.26, 0.2, navyDeep, 0, 3.05, 2.5, SOLID); // blue steel header over the opening

  // ================================================================== FACADE (stepped fascia + crest + round sign)
  const signMat = (map) => emissive(0xffffff, 0xffffff, LOOK.emissive.sign, { map, emissiveMap: map, roughness: 0.4 });
  const fasciaBody = mat(0x1b4a8f, { roughness: 0.5 });
  // left panel (Kannada) — taller, with crisp steel casing trim
  box(3.2, 1.4, 0.2, fasciaBody, -2.1, 3.8, 2.58, SOLID);
  box(3.26, 1.46, 0.04, steel, -2.1, 3.8, 2.665, SOLID);
  plane(3.2, 1.4, signMat(T.signL), -2.1, 3.8, 2.689);
  // right panel (English) — shorter, with crisp steel casing trim
  box(2.8, 1.15, 0.2, fasciaBody, 2.3, 3.675, 2.58, SOLID);
  box(2.86, 1.21, 0.04, steel, 2.3, 3.675, 2.665, SOLID);
  plane(2.8, 1.15, signMat(T.signR), 2.3, 3.675, 2.689);
  // jaguar crest — notched, raised
  const crestShape = new THREE.Shape();
  TX.CREST_OUTLINE.forEach(([x, y], i) => (i ? crestShape.lineTo(x, y) : crestShape.moveTo(x, y)));
  crestShape.closePath();
  mk(new THREE.ExtrudeGeometry(crestShape, { depth: 0.12, bevelEnabled: false }), fasciaBody, 0.2, 4.0, 2.6, { cast: true });
  const crestFace = new THREE.ShapeGeometry(crestShape);
  {
    const uv = crestFace.attributes.uv;
    const p = crestFace.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + TX.CREST_W / 2) / TX.CREST_W, (p.getY(i) + TX.CREST_H / 2) / TX.CREST_H);
  }
  mk(crestFace, signMat(T.crest), 0.2, 4.0, 2.727);

  // round hanging sign (double sided disc on a short bracket)
  const roundGrp = new THREE.Group();
  roundGrp.position.set(3.98, 3.75, 2.75);
  roundGrp.rotation.y = -0.9;
  shopGroup.add(roundGrp);
  const roundMat = signMat(T.round);
  mk(new THREE.CircleGeometry(0.42, 40), roundMat, 0.034, 0, 0, { parent: roundGrp, rot: [0, Math.PI / 2, 0] });
  mk(new THREE.CircleGeometry(0.42, 40), roundMat, -0.034, 0, 0, { parent: roundGrp, rot: [0, -Math.PI / 2, 0] });
  cyl(0.425, 0.425, 0.066, 40, mat(0xf2f2ee, { roughness: 0.3 }), 0, 0, 0, { parent: roundGrp, rot: [0, 0, Math.PI / 2], cast: true });
  box(0.34, 0.04, 0.04, steel, 3.82, 3.75, 2.62);

  // awning: 30 blue/white stripes, scalloped valance (4 instanced meshes)
  const awning = new THREE.Group();
  awning.position.set(0, 3.04, 2.92);
  awning.rotation.x = 0.32;
  shopGroup.add(awning);
  const NS = 30;
  const sw = 7.4 / NS;
  const makeValance = (half) => {
    const cols = 6;
    const A = 0.085;
    const H0 = 0.06;
    const pos = [];
    const uvs = [];
    const nor = [];
    const idx = [];
    for (let c = 0; c <= cols; c++) {
      const t = c / cols;
      const s = half === 0 ? t * 0.5 : 0.5 + t * 0.5;
      const dip = H0 + A * Math.sqrt(Math.max(0, 1 - Math.pow(2 * s - 1, 2)));
      const x = -sw / 2 + sw * t;
      pos.push(x, 0, 0, x, -dip, 0);
      uvs.push(t, 1, t, 0);
      nor.push(0, 0, 1, 0, 0, 1);
    }
    for (let c = 0; c < cols; c++) {
      const a = c * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.rotateX(-0.32);
    g.translate(0, -0.02, 0.45);
    return g;
  };
  const topGeo = geo('awnTop', () => new THREE.BoxGeometry(sw * 1.004, 0.05, 0.9));
  const valL = geo('awnValL', () => makeValance(0));
  const valR = geo('awnValR', () => makeValance(1));
  const fabricMaps = makeFabricWeaveMaps({ size: 256, repeat: [10, 3], strength: 1.5 });
  const awnBlue = mat(0x23409f, {
    roughness: 0.85,
    normalMap: fabricMaps.normalMap || null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: fabricMaps.roughnessMap || null,
    side: THREE.DoubleSide
  });
  const awnWhite = mat(0xf4f4f1, {
    roughness: 0.85,
    normalMap: fabricMaps.normalMap || null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: fabricMaps.roughnessMap || null,
    side: THREE.DoubleSide
  });
  const inst = (g, m, parity, cast) => {
    const im = new THREE.InstancedMesh(g, m, NS / 2);
    const mtx = new THREE.Matrix4();
    let n = 0;
    for (let i = parity; i < NS; i += 2) {
      mtx.makeTranslation(-3.7 + sw * (i + 0.5), 0, 0);
      im.setMatrixAt(n++, mtx);
    }
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = cast;
    im.receiveShadow = true;
    awning.add(im);
  };
  inst(topGeo, awnBlue, 0, true);
  inst(topGeo, awnWhite, 1, true);
  inst(valL, awnBlue, 0, false);
  inst(valR, awnWhite, 1, false);

  // ================================================================== FRONT KIOSK COUNTER + BAKERY DISPLAY
  const kioskMat = decal(T.kiosk);
  box(2.35, 1.05, 0.78, navy, -2.275, 0.525, 2.15, { ...SOLID, collider: true });
  plane(2.35, 1.05, kioskMat, -2.275, 0.525, 2.15 + 0.39 + 0.007);
  graniteSlab(2.35, 0.88, -2.27, 1.08, 2.15);
  graniteSlab(0.175, 0.88, 0.9425, 1.08, 2.15);
  box(0.145, 1.045, 0.79, navy, 0.9275, 0.5225, 2.145, SOLID);
  blob(4.6, 0.95, -1.22, 2.15);

  // display cabinet: navy base, glowing orange interior, glass shelf + front, orange glass top
  box(1.95, 0.35, 0.78, navy, -0.12, 0.175, 2.15, { ...SOLID, collider: true });
  const dispOrange = emissive(0xff8a22, 0xff7a10, LOOK.emissive.display, { roughness: 0.4 });
  box(1.92, 0.7, 0.02, dispOrange, -0.12, 0.7, 1.8);
  box(0.02, 0.7, 0.74, dispOrange, -1.08, 0.7, 2.15);
  box(0.02, 0.7, 0.74, dispOrange, 0.84, 0.7, 2.15);
  box(1.92, 0.02, 0.74, dispOrange, -0.12, 0.36, 2.15);
  box(1.9, 0.012, 0.7, glass(0xdff5ff, 0.35), -0.12, 0.7, 2.15);
  box(1.92, 0.7, 0.012, glass(0xe8fbff, 0.14), -0.12, 0.7, 2.526);
  box(1.95, 0.07, 0.88, emissive(0xff8a1f, 0xff6a00, LOOK.emissive.display, { roughness: 0.12 }), -0.12, 1.08, 2.15, SOLID);
  // coffee bags on the bottom shelf, brownie trays on the glass shelf
  const bagL = mat(0xffffff, { map: T.bagLight, roughness: 0.6 });
  const bagD = mat(0xffffff, { map: T.bagDark, roughness: 0.6 });
  for (let i = 0; i < 6; i++) box(0.15, 0.24, 0.05, i % 2 ? bagL : bagD, -0.86 + i * 0.3, 0.49, 1.97 + (i % 2) * 0.05, { ...SP, rot: [-0.14, (i - 2.5) * 0.05, 0] });
  const brown1 = mat(0x3b1d0c, { roughness: 0.65 });
  const brown2 = mat(0x5b2d12, { roughness: 0.65 });
  [-0.55, 0.3].forEach((tx) => {
    box(0.55, 0.018, 0.32, steel, tx, 0.718, 2.1, SP);
    for (let k = 0; k < 6; k++) box(0.1, 0.045, 0.1, k % 2 ? brown1 : brown2, tx - 0.2 + (k % 3) * 0.14, 0.75, 2.04 + Math.floor(k / 3) * 0.13, SP);
  });

  // ---- counter-top dressing (front counter, y = FRONT_TOP_Y)
  const jarGlass = glass(0xffffff, 0.3, { roughness: 0.1 });
  [-2.22, -1.98].forEach((jx, i) => {
    mk(new RoundedBoxGeometry(0.2, 0.3, 0.2, 2, 0.015), jarGlass, jx, FRONT_TOP_Y + 0.15, 2.24, SP);
    box(0.21, 0.035, 0.21, steel, jx, FRONT_TOP_Y + 0.3175, 2.24, SP);
    if (i === 0) {
      for (let c = 0; c < 5; c++) {
        const cookie = createCookieBiscuit(0.072, 0.032);
        cookie.position.set(jx + (c % 2 ? -0.008 : 0.008), FRONT_TOP_Y + 0.005 + c * 0.048, 2.24);
        cookie.rotation.z = (c % 2 ? -1 : 1) * 0.08;
        smallProps.add(cookie);
      }
    } else {
      const ringMat = mat(0xe3ab45, { roughness: 0.6 });
      const ringGeo = geo('snackRing', () => new THREE.TorusGeometry(0.03, 0.013, 6, 12).rotateX(Math.PI / 2));
      for (let r = 0; r < 24; r++) mk(ringGeo, ringMat, jx + (rng() - 0.5) * 0.11, FRONT_TOP_Y + 0.03 + Math.floor(r / 4) * 0.03, 2.24 + (rng() - 0.5) * 0.11, SP);
    }
  });
  // chalkboard, QR stand, menu, card machine, board, tray + cups
  box(0.4, 0.46, 0.025, woodDark, -2.62, FRONT_TOP_Y + 0.23, 2.07, { ...SP, rot: [0, 0.18, 0] });
  box(0.36, 0.42, 0.03, mat(0xffffff, { map: own(makeMiniChalkboardTexture()) }), -2.62, FRONT_TOP_Y + 0.23, 2.087, { ...SP, rot: [0, 0.18, 0] });
  box(0.18, 0.26, 0.02, mat(0xffffff, { map: own(makeQRStandTexture()) }), -1.58, FRONT_TOP_Y + 0.13, 2.22, { ...SP, rot: [-0.15, 0, 0] });
  box(0.28, 0.005, 0.34, mat(0xe2e8f0, { roughness: 0.4 }), -1.58, FRONT_TOP_Y + 0.003, 2.26, SP);
  const posBlue = mat(0x0b8ee0, { roughness: 0.3 });
  const posG = new THREE.Group();
  posG.position.set(-1.32, FRONT_TOP_Y + 0.03, 2.15);
  posG.rotation.y = -0.25;
  box(0.09, 0.05, 0.16, posBlue, 0, 0, 0, { parent: posG });
  box(0.075, 0.01, 0.08, basic(0x38bdf8), 0, 0.028, -0.02, { parent: posG });
  smallProps.add(posG);
  box(0.38, 0.035, 0.26, mat(0xb45309, { roughness: 0.5, map: woodTex }), -1.82, FRONT_TOP_Y + 0.018, 1.92, { ...SP, rot: [0, 0.12, 0] });
  box(0.4, 0.03, 0.3, mat(0x9a5b25, { roughness: 0.5, map: woodTex }), -0.98, FRONT_TOP_Y + 0.015, 2.22, SP);
  smallProps.add(createTribalPaperCup(-1.05, FRONT_TOP_Y + 0.03, 2.24));
  smallProps.add(createTribalPaperCup(-0.91, FRONT_TOP_Y + 0.03, 2.18));
  // cloches on the orange glass top
  [-0.45, -0.01].forEach((dx, i) => {
    const cl = buildCloche(kit, { dark: i === 0 });
    cl.position.set(dx, FRONT_TOP_Y, 2.12);
    smallProps.add(cl);
  });
  // syrup bottles
  [0x92400e, 0xd97706, 0xfef08a, 0x78350f].forEach((col, s) => {
    const bx = 0.35 + (s % 2) * 0.1;
    const bz = 2.05 + Math.floor(s / 2) * 0.1;
    cyl(0.032, 0.032, 0.18, 12, mat(col, { roughness: 0.2, metalness: 0.1 }), bx, FRONT_TOP_Y + 0.09, bz, SP);
    cyl(0.012, 0.018, 0.06, 10, brass, bx, FRONT_TOP_Y + 0.21, bz, SP);
  });
  // diyas
  if (SEASONAL_DIYAS) {
    const clay = mat(0xb5532e, { roughness: 0.8 });
    const flame = emissive(0xffc15a, 0xffb347, LOOK.emissive.flame, { roughness: 0.5 });
    const dGeo = geo('diya', () => new THREE.CylinderGeometry(0.034, 0.022, 0.022, 12));
    const fGeo = geo('flame', () => new THREE.SphereGeometry(0.009, 6, 6).scale(1, 1.7, 1));
    for (let i = 0; i < 11; i++) {
      const dx = -3.2 + i * 0.4;
      mk(dGeo, clay, dx, FRONT_TOP_Y + 0.011, 2.5, SP);
      mk(fGeo, flame, dx, FRONT_TOP_Y + 0.035, 2.5, SP);
    }
  }

  // ================================================================== L-RETURN + HINGED GATE + REAR CONNECTOR
  rbox(0.56, 1.05, 1.42, 0.03, navy, 0.72, 0.525, 1.04, { ...SOLID, collider: true });
  box(0.04, 0.95, 1.34, orangeLam, 0.43, 0.5, 1.04);
  plane(1.42, 1.05, decal(T.leafSide), 1.007, 0.525, 1.04, { rot: [0, Math.PI / 2, 0] });
  graniteSlab(0.62, 1.39, 0.72, 1.08, 1.015);

  const topFlapPivot = new THREE.Group();
  topFlapPivot.name = 'topFlapPivot';
  topFlapPivot.userData.excludeFromMerge = true;
  topFlapPivot.position.set(0.72, 1.08, 0.33);
  shopGroup.add(topFlapPivot);
  mk(scaleUV(new THREE.BoxGeometry(0.6, 0.065, 0.895), 0.6 / 0.7, 0.895 / 0.7), graniteMat, 0, 0, -0.4475, { parent: topFlapPivot, cast: true });
  box(0.54, 0.02, 0.855, mat(0xea580c, { roughness: 0.5 }), 0, -0.035, -0.4475, { parent: topFlapPivot });
  cyl(0.022, 0.022, 0.48, 12, brass, 0, 0, 0, { parent: topFlapPivot, rot: [0, 0, Math.PI / 2] });

  const sideFlapPivot = new THREE.Group();
  sideFlapPivot.name = 'sideFlapPivot';
  sideFlapPivot.userData.excludeFromMerge = true;
  sideFlapPivot.position.set(0.72, 0.52, 0.33);
  shopGroup.add(sideFlapPivot);
  box(0.09, 0.9, 0.87, navy, 0, 0, -0.445, { parent: sideFlapPivot, cast: true });
  box(0.096, 0.8, 0.77, orangeLam, 0, 0, -0.445, { parent: sideFlapPivot });
  box(0.03, 0.12, 0.04, brass, -0.05, 0.22, -0.8, { parent: sideFlapPivot });
  ctx.addBoxCollider?.({ minX: 0.67, maxX: 0.77, minZ: -0.58 + SHOP_Z, maxZ: 0.33 + SHOP_Z }, { isGate: true });

  rbox(0.56, 1.05, 1.06, 0.03, navy, 0.72, 0.525, -1.11, { ...SOLID, collider: true });
  box(0.04, 0.95, 1.0, orangeLam, 0.43, 0.5, -1.11);
  graniteTop(0.62, 1.08, 0.72, 1.08, -1.11);

  // card machine + tablet stand at the till corner, snack basket on the L-return
  {
    const g = new THREE.Group();
    g.position.set(0.72, FRONT_TOP_Y, -1.05);
    box(0.2, 0.02, 0.22, steel, 0, 0.01, 0, { parent: g });
    box(0.02, 0.14, 0.02, steel, 0, 0.09, 0.05, { parent: g });
    box(0.24, 0.012, 0.18, mat(0xf4f4f0, { roughness: 0.3 }), 0, 0.17, 0.0, { parent: g, rot: [-1.1, 0, 0] });
    box(0.1, 0.03, 0.17, posBlue, 0.0, 0.015, 0.3, { parent: g });
    smallProps.add(g);
  }
  {
    const g = new THREE.Group();
    g.position.set(0.72, FRONT_TOP_Y, 1.42);
    cyl(0.17, 0.14, 0.12, 16, mat(0x9a6a33, { roughness: 0.95 }), 0, 0.06, 0, { parent: g });
    const cols = [0xd97706, 0x65a30d, 0xdc2626, 0x0284c7, 0xeab308, 0x9333ea];
    for (let p = 0; p < 9; p++) {
      const a = (p / 9) * Math.PI * 2;
      box(0.07, 0.16, 0.02, mat(cols[p % cols.length], { roughness: 0.35 }), Math.cos(a) * 0.07, 0.19, Math.sin(a) * 0.07, { parent: g, rot: [(rng() - 0.5) * 0.5, a, (rng() - 0.5) * 0.4] });
    }
    smallProps.add(g);
  }

  // ================================================================== TV + MENU LIGHT-BOXES
  box(0.95, 0.56, 0.05, black, 0.42, 1.95, 2.38);
  plane(0.89, 0.5, emissive(0xffffff, 0xffffff, LOOK.emissive.tv, { map: T.tv, emissiveMap: T.tv, roughness: 0.25 }), 0.42, 1.95, 2.408);
  box(0.02, 0.95, 0.02, black, 0.12, 2.7, 2.38);
  box(0.02, 0.95, 0.02, black, 0.72, 2.7, 2.38);

  const menuTex = own(makeFiveMenuScreensTexture());
  box(3.55, 1.0, 0.04, black, -0.98, 2.22, -2.39);
  plane(3.45, 0.92, emissive(0xffffff, 0xffffff, LOOK.emissive.board, { map: menuTex, emissiveMap: menuTex, roughness: 0.35 }), -0.98, 2.22, -2.366);

  // ================================================================== BARISTA BAY (left)
  box(0.85, 0.96, 4.16, orangeLam, -2.98, 0.48, -0.32, { ...SOLID, collider: true });
  plane(3.3, 0.96, decal(T.cabinet), -2.98 + 0.425 + 0.007, 0.48, 0.05, { rot: [0, Math.PI / 2, 0] });
  graniteSlab(0.88, 4.135, -2.99, 0.99, -0.3575, 0.06);
  blob(1.05, 3.95, -2.98, -0.2);

  const espresso = buildEspressoMachine(kit);
  espresso.position.set(-2.95, WORK_TOP_Y, 0.25);
  smallProps.add(espresso);
  const grinderWhite = buildGrinder(kit, { body: 0xf2f2ee });
  grinderWhite.position.set(-2.95, WORK_TOP_Y, 1.02);
  smallProps.add(grinderWhite);
  const grinderBlack = buildGrinder(kit, { body: 0x1b1d21, accent: 0x0b0c0e });
  grinderBlack.position.set(-2.95, WORK_TOP_Y, -0.55);
  smallProps.add(grinderBlack);
  box(0.18, 0.1, 0.2, chrome, -2.85, WORK_TOP_Y + 0.05, 0.78, SP);

  // stainless prep counter along the back wall with under-counter fridges
  box(3.55, 0.96, 0.78, steel, -0.775, 0.48, -2.0, { ...SOLID, collider: true });
  plane(3.55, 0.96, decal(T.fridge), -0.775, 0.48, -2.0 + 0.39 + 0.007);
  box(3.56, 0.06, 0.8, steel, -0.77, 0.99, -2.0, SOLID);
  blob(3.8, 0.95, -0.8, -2.0);

  // prep-counter appliances (y = WORK_TOP_Y)
  {
    const z = -1.95;
    // blender
    box(0.2, 0.16, 0.22, black, -2.15, WORK_TOP_Y + 0.08, z, SP);
    box(0.17, 0.26, 0.17, glass(0xe0f2fe, 0.4, { roughness: 0.1 }), -2.15, WORK_TOP_Y + 0.29, z, SP);
    box(0.19, 0.03, 0.19, black, -2.15, WORK_TOP_Y + 0.43, z, SP);
    // panini grill
    box(0.42, 0.07, 0.32, black, -1.65, WORK_TOP_Y + 0.035, z, SP);
    box(0.42, 0.045, 0.3, steel, -1.65, WORK_TOP_Y + 0.12, z - 0.02, { ...SP, rot: [-0.18, 0, 0] });
    // batch brewer (two steel tiers)
    box(0.34, 0.3, 0.3, steel, -1.15, WORK_TOP_Y + 0.15, z, SP);
    cyl(0.08, 0.08, 0.22, 16, steel, -1.15, WORK_TOP_Y + 0.41, z, SP);
    cyl(0.07, 0.07, 0.12, 16, chrome, -1.15, WORK_TOP_Y + 0.58, z, SP);
    // red thermos jug, microwave, wooden tray, condiment bottles
    cyl(0.05, 0.05, 0.3, 14, mat(0xc62828, { roughness: 0.3 }), -0.72, WORK_TOP_Y + 0.15, z, SP);
    box(0.58, 0.34, 0.42, black, -0.3, WORK_TOP_Y + 0.17, z, SP);
    box(0.4, 0.24, 0.01, mat(0x070a10, { roughness: 0.15 }), -0.36, WORK_TOP_Y + 0.17, z + 0.216, SP);
    box(0.4, 0.02, 0.3, mat(0x9a5b25, { roughness: 0.5, map: woodTex }), 0.4, WORK_TOP_Y + 0.01, z, SP);
    [0xd62d20, 0x5b3a1c, 0xc98a2b].forEach((col, i) => {
      cyl(0.03, 0.03, 0.17, 10, mat(col, { roughness: 0.3 }), -2.58 + i * 0.09, WORK_TOP_Y + 0.085, z, SP);
      cyl(0.006, 0.014, 0.04, 8, mat(0xf4f4f0), -2.58 + i * 0.09, WORK_TOP_Y + 0.19, z, SP);
    });
  }
  // hidden placeholder: older modules may look for this name (characters.js builds the real barista)
  const baristaStub = new THREE.Group();
  baristaStub.name = 'barista';
  baristaStub.visible = false;
  baristaStub.userData.excludeFromMerge = true;
  baristaStub.position.set(-1.95, 0, 0.15);
  shopGroup.add(baristaStub);

  // ================================================================== WALL DETAILS
  // exhaust fan (left wall), CCTV dome (back wall), pedestal fan (blue wall), pedal bin
  box(0.05, 0.5, 0.5, black, -3.385, 2.55, 1.5);
  cyl(0.2, 0.2, 0.02, 20, mat(0x24272c, { roughness: 0.5 }), -3.35, 2.55, 1.5, { rot: [0, 0, Math.PI / 2] });
  cyl(0.05, 0.06, 0.03, 12, mat(0xf4f4f0), -3.1, 2.75, -2.38, { rot: [Math.PI / 2, 0, 0] });
  mk(new THREE.SphereGeometry(0.048, 12, 8), mat(0xf4f4f0, { roughness: 0.3 }), -3.1, 2.73, -2.34);
  {
    const fan = new THREE.Group();
    fan.position.set(1.35, 2.45, -2.33);
    mk(new THREE.TorusGeometry(0.2, 0.01, 6, 24), mat(0x1a1b1e, { roughness: 0.5 }), 0, 0, 0.02, { parent: fan });
    cyl(0.185, 0.185, 0.012, 24, mat(0x2a2c31, { roughness: 0.6 }), 0, 0, 0, { parent: fan, rot: [Math.PI / 2, 0, 0] });
    mk(new THREE.SphereGeometry(0.04, 10, 8), black, 0, 0, 0.03, { parent: fan });
    box(0.06, 0.2, 0.05, black, 0, -0.2, -0.04, { parent: fan });
    shopGroup.add(fan);
  }
  cyl(0.14, 0.12, 0.42, 16, mat(0xe9ecef, { roughness: 0.4 }), 0.1, 0.21, 1.5);

  // ================================================================== RIGHT BAY — BEAN COUNTER, STOOLS, SHELVES
  const BX = 3.12;
  const BZ = 0.15;
  const BL = 3.4;
  box(0.56, 0.08, BL, cream, BX, 0.74, BZ, { ...SOLID, collider: true });
  const beanPbr = derivePbrMapsFromTexture('shopBeans', T.beans, {
    normalStrength: 2.0,
    roughMin: 0.36,
    roughMax: 0.78,
    maxSize: 512,
    renderer: ctx.renderer
  });
  const beanMat = mat(0xffffff, {
    map: T.beans,
    normalMap: beanPbr.normalMap || null,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: beanPbr.roughnessMap || null,
    bumpMap: beanPbr.normalMap ? null : T.beans,
    bumpScale: 0.04,
    roughness: 0.55
  });
  mk(scaleUV(new THREE.BoxGeometry(0.5, 0.06, BL - 0.06), 0.5 / 0.5, (BL - 0.06) / 0.5), beanMat, BX, 0.81, BZ, { recv: true });
  box(0.03, 0.105, BL, cream, BX - 0.265, 0.8325, BZ, SOLID);
  box(0.03, 0.105, BL, cream, BX + 0.265, 0.8325, BZ, SOLID);
  box(0.5, 0.105, 0.03, cream, BX, 0.8325, BZ - BL / 2 + 0.015, SOLID);
  box(0.5, 0.105, 0.03, cream, BX, 0.8325, BZ + BL / 2 - 0.015, SOLID);
  box(0.5, 0.012, BL - 0.06, glass(0xe8f4ff, 0.14, { roughness: 0.04 }), BX, BEAN_TOP_Y - 0.006, BZ);
  plane(BL, 0.18, decal(T.edgeTri), BX - 0.28 - 0.007, 0.795, BZ, { rot: [0, -Math.PI / 2, 0] });
  box(0.06, 0.7, 0.06, cream, 2.9, 0.35, -1.5, SOLID);
  box(0.06, 0.7, 0.06, cream, 2.9, 0.35, 1.8, SOLID);
  blob(0.68, 3.55, BX, BZ);

  // short ledge in the back corner
  box(1.4, 0.08, 0.46, cream, 2.15, 0.84, -2.18, { ...SOLID, collider: true });
  plane(1.4, 0.06, decal(T.bandTri), 2.15, 0.84, -1.944);

  // patterned wall shelves with products
  const shelfOrange = mat(0xe4602b, { roughness: 0.5 });
  const shelfY = [1.4, 1.82, 2.24];
  const shelfBands = [T.bandBeans, T.bandTri, T.bandBeans];
  const shelfGlowMat = emissive(0xffcaa0, 0xffa030, 0.6, { roughness: 0.4 });
  shelfY.forEach((sy, i) => {
    box(1.0, 0.09, 0.26, shelfOrange, 2.4, sy, -2.285, SOLID);
    plane(1.0, 0.09, decal(shelfBands[i]), 2.4, sy, -2.285 + 0.13 + 0.007);
    if (i < 2) {
      box(0.96, 0.008, 0.08, shelfGlowMat, 2.4, sy - 0.049, -2.285);
    }
  });
  {
    const top = shelfY[2] + 0.045;
    cyl(0.04, 0.04, 0.17, 14, mat(0x15171a, { roughness: 0.35 }), 2.12, top + 0.085, -2.28, SP);
    cyl(0.04, 0.035, 0.085, 14, mat(0xf6f1e4, { roughness: 0.4 }), 2.28, top + 0.043, -2.28, SP);
    box(0.13, 0.2, 0.04, bagL, 2.62, top + 0.1, -2.31, { ...SP, rot: [-0.1, 0.1, 0] });
    const mid = shelfY[1] + 0.045;
    [2.15, 2.25, 2.35].forEach((jx) => {
      cyl(0.03, 0.03, 0.065, 12, mat(0x3b2a1a, { roughness: 0.25 }), jx, mid + 0.033, -2.28, SP);
      cyl(0.031, 0.031, 0.015, 12, brass, jx, mid + 0.072, -2.28, SP);
    });
    box(0.13, 0.2, 0.04, bagL, 2.7, mid + 0.1, -2.31, { ...SP, rot: [-0.1, -0.08, 0] });
    const low = shelfY[0] + 0.045;
    [2.08, 2.22].forEach((lx) => {
      cyl(0.04, 0.05, 0.012, 14, brass, lx, low + 0.006, -2.28, SP);
      cyl(0.008, 0.012, 0.11, 8, brass, lx, low + 0.065, -2.28, SP);
      cyl(0.03, 0.02, 0.015, 10, brass, lx, low + 0.125, -2.28, SP);
    });
    cyl(0.04, 0.04, 0.14, 12, mat(0x1b1c1f, { roughness: 0.8 }), 2.42, low + 0.04, -2.28, { ...SP, rot: [0, 0, Math.PI / 2] });
    box(0.13, 0.2, 0.04, bagD, 2.62, low + 0.1, -2.31, { ...SP, rot: [-0.1, 0.06, 0] });
    [2.82, 2.9].forEach((fx, i) => box(0.04, 0.2, 0.035, mat(0x3a2418, { roughness: 0.7 }), fx, low + 0.1 + i * 0.01, -2.28, SP));
  }

  // stools: wooden seat (top 0.55) + black wire frame, instanced
  const stoolG = (() => {
    const s = buildStoolGeometries();
    kit.geo('stoolSeat', () => s.seat);
    kit.geo('stoolFrame', () => s.frame);
    return s;
  })();
  const stoolSeats = new THREE.InstancedMesh(stoolG.seat, mat(0xb8793a, { roughness: 0.5 }), 4);
  const stoolFrames = new THREE.InstancedMesh(stoolG.frame, mat(0x16181b, { roughness: 0.4, metalness: 0.6 }), 4);
  const stoolShadowGeo = geo('stoolShadow', () => new THREE.PlaneGeometry(0.65, 0.65));
  const stoolShadows = new THREE.InstancedMesh(stoolShadowGeo, shadowMat, 4);
  stoolSeats.receiveShadow = true;
  const stoolLocations = [
    [2.68, -1.25],
    [2.68, -0.55],
    [2.68, GIRL_STOOL_Z],
    [2.68, BOY_STOOL_Z]
  ];
  ctx.addCircleCollider?.(2.68, -1.25 + SHOP_Z, 0.22);
  ctx.addCircleCollider?.(2.68, -0.55 + SHOP_Z, 0.22);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qs = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    stoolLocations.forEach(([sx, sz], i) => {
      m.compose(p.set(sx, 0, sz), q, one);
      stoolSeats.setMatrixAt(i, m);
      stoolFrames.setMatrixAt(i, m);
      m.compose(p.set(sx, 0.005, sz), qs, one);
      stoolShadows.setMatrixAt(i, m);
    });
  }
  [stoolSeats, stoolFrames, stoolShadows].forEach((im) => {
    im.instanceMatrix.needsUpdate = true;
    shopGroup.add(im);
  });
  ctx.stoolSeats = stoolSeats;

  // ================================================================== CEILING DRESSING: planters, track lights
  const planterSpots = [
    [-2.55, 0.95],
    [-1.35, -0.55],
    [-0.35, 1.1],
    [1.95, -1.0],
    [2.35, 1.25]
  ];
  ctx.planterLightPositions = planterSpots.map(([px, pz]) => [px, 2.62, pz + SHOP_Z]);
  planterSpots.forEach(([px, pz]) => {
    const pl = buildPlanter(kit, rng, 0.4);
    pl.name = 'planter';
    pl.position.set(px, 2.72, pz);
    shopGroup.add(pl);
  });

  const trackMat = black;
  const lensMat = emissive(0xfff3dc, 0xffe6bf, LOOK.emissive.lens, { roughness: 0.3 });
  const spotBody = geo('trackSpot', () => new THREE.CylinderGeometry(0.038, 0.044, 0.14, 12));
  const spotLens = geo('trackLens', () => new THREE.CircleGeometry(0.034, 12).rotateX(Math.PI / 2));
  const mkTrack = (z, xs, aim) => {
    box(3.3, 0.03, 0.045, trackMat, -1.35, 3.12, z);
    const q = new THREE.Quaternion();
    const d = new THREE.Vector3(aim[0], -1, aim[1]).normalize();
    q.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d);
    xs.forEach((x) => {
      const g = new THREE.Group();
      g.position.set(x, 3.03, z);
      g.quaternion.copy(q);
      shopGroup.add(g);
      mk(spotBody, trackMat, 0, 0, 0, { parent: g });
      mk(spotLens, lensMat, 0, -0.071, 0, { parent: g });
      box(0.02, 0.06, 0.02, trackMat, 0, 0.1, 0, { parent: g });
    });
  };
  mkTrack(-1.55, [-2.8, -2.1, -1.4, -0.7, 0.0], [0, -0.55]);
  mkTrack(0.55, [-2.8, -2.1, -1.4, -0.7], [-0.6, 0]);

  // ================================================================== LIGHTING: four narrow, soft, shadowless warm spots
  ctx.shopLights = ctx.shopLights || [];
  if (ENABLE_SHOP_SPOTS) {
    const S = LOOK.spot;
    [
      { pos: [-1.9, 3.0, 0.45], tgt: [-2.95, 1.0, 0.25] }, // espresso
      { pos: [-1.0, 3.0, -1.1], tgt: [-1.0, 1.05, -1.95] }, // prep counter
      { pos: [-1.4, 3.0, 1.55], tgt: [-1.4, 1.12, 2.2] }, // front counter
      { pos: [2.0, 3.0, 0.3], tgt: [3.0, 0.9, 0.4] } // bean counter + couple table
    ].forEach(({ pos, tgt }) => {
      const l = new THREE.SpotLight(S.color, S.intensity, S.distance, S.angle, S.penumbra, S.decay);
      l.position.set(...pos);
      l.castShadow = false;
      l.target.position.set(...tgt);
      shopGroup.add(l);
      shopGroup.add(l.target);
      ctx.shopLights.push({ light: l, baseIntensity: S.intensity });
    });
  }

  // ================================================================== COUPLE'S TABLE: JENGA, CUPS, COOKIE PLATE (positions unchanged)
  const jengaGroup = new THREE.Group();
  jengaGroup.name = 'jengaGroup';
  jengaGroup.userData.excludeFromMerge = true;
  jengaGroup.position.set(3.08, BEAN_TOP_Y, 0.54);
  jengaGroup.rotation.y = -Math.PI / 2;
  shopGroup.add(jengaGroup);
  const jengaMat = new THREE.MeshStandardMaterial({ color: 0xeab676, roughness: 0.42 });
  own(jengaMat);
  const blockGeo = new THREE.BoxGeometry(0.048, 0.024, 0.14);
  own(blockGeo);
  ctx.blockGeo = blockGeo;
  ctx.jengaMat = jengaMat;
  const addFlatBlock = (x, z, rotY = 0) => {
    const b = new THREE.Mesh(blockGeo, jengaMat);
    b.position.set(x, 0.012, z);
    b.rotation.y = rotY;
    b.receiveShadow = true;
    b.userData.jenga = true;
    jengaGroup.add(b);
  };
  addFlatBlock(-0.24, -0.075);
  addFlatBlock(-0.24, 0.075);
  addFlatBlock(-0.04, -0.075);
  addFlatBlock(-0.04, 0.055);
  addFlatBlock(0.025, 0.125, Math.PI / 2);
  addFlatBlock(0.19, -0.075);
  addFlatBlock(0.19, 0.055);
  addFlatBlock(0.26, 0.125, Math.PI / 2);
  addFlatBlock(0.33, 0.055);

  smallProps.add(createTribalPaperCup(3.15, BEAN_TOP_Y, -0.04));
  smallProps.add(createTribalPaperCup(3.15, BEAN_TOP_Y, 1.12));
  const plateG = new THREE.Group();
  plateG.position.set(2.98, BEAN_TOP_Y + 0.005, 0.12);
  cyl(0.095, 0.075, 0.014, 20, mat(0xfffbeb, { roughness: 0.2 }), 0, 0, 0, { parent: plateG });
  const b1 = createCookieBiscuit(0.044, 0.015);
  b1.position.set(-0.02, 0.008, -0.01);
  plateG.add(b1);
  const b2 = createCookieBiscuit(0.042, 0.015);
  b2.position.set(0.024, 0.02, 0.018);
  b2.rotation.z = -0.22;
  plateG.add(b2);
  smallProps.add(plateG);

  // ================================================================== GATE CONTROLLER (reads ctx.isGateOpen)
  // Opening: counter flap lifts first, then the swing door opens. Closing: door first, then flap.
  const topSpring = createSpring({ k: 15, zeta: 0.88, min: 0, max: Math.PI * 0.55, bounce: 0.15 });
  const sideSpring = createSpring({ k: 14, zeta: 0.86, min: 0, max: Math.PI * 0.52, bounce: 0.12 });
  const shopGateFlap = function shopGateFlap(dt) {
    const d = Math.min(dt, 0.05);
    const open = !!ctx.isGateOpen;
    const targetSide = open && topSpring.value >= Math.PI * 0.35 ? Math.PI * 0.5 : 0;
    const targetTop = open ? Math.PI * 0.53 : sideSpring.value <= 0.08 ? 0 : Math.PI * 0.53;
    sideSpring.step(targetSide, d);
    topSpring.step(targetTop, d);
    topFlapPivot.rotation.x = topSpring.value;
    sideFlapPivot.rotation.y = sideSpring.value;
  };
  ctx.addUpdater?.(shopGateFlap, 'shopGateFlap');

  // ================================================================== DISTANCE CULLING (4 Hz, hysteresis)
  let lastDistCheck = 0;
  const shopCenter = new THREE.Vector3(0, 1.5, SHOP_Z);
  const shopDistanceCulling = function shopDistanceCulling(dt, t) {
    if (t - lastDistCheck < 0.25) return;
    lastDistCheck = t;
    if (!ctx.camera) return;
    const dist = ctx.camera.position.distanceTo(shopCenter);
    if (smallProps.visible && dist > 30) {
      smallProps.visible = false;
      jengaGroup.visible = false;
    } else if (!smallProps.visible && dist < 26) {
      smallProps.visible = true;
      jengaGroup.visible = true;
    }
  };
  ctx.addUpdater?.(shopDistanceCulling, 'shopDistanceCulling');

  // ================================================================== ANCHORS (unchanged contract)
  ctx.shopCenter = shopCenter;
  ctx.coupleTablePos = new THREE.Vector3(3.08, BEAN_TOP_Y, 0.54 + SHOP_Z);
  ctx.rightCounterPos = new THREE.Vector3(BX, 0.84, BZ + SHOP_Z);
  ctx.menuScreensPos = new THREE.Vector3(-0.98, 2.22, -2.39 + SHOP_Z);
  ctx.gatePos = new THREE.Vector3(0.72, 0.52, 0.33 - 0.445 + SHOP_Z);

  // ================================================================== MERGE + DISPOSE

  // Collapses all plain-coloured props (no texture / glow / glass / env map) into a few vertex-coloured
  // meshes bucketed by roughness, metalness, side and shadow flags — far fewer draw calls than one per colour.
  function mergeFlatColored(group) {
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const skip = new Set(['topFlapPivot', 'sideFlapPivot', 'jengaGroup', 'barista']);
    const buckets = new Map();
    group.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
      if (!o.visible || (o.children && o.children.length > 0)) return;
      const m = o.material;
      if (!m.isMeshStandardMaterial || m.map || m.bumpMap || m.emissiveMap || m.envMap || m.transparent || m.polygonOffset || m.vertexColors) return;
      if (m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) return;
      if (o.userData.excludeFromMerge || o.userData.jenga) return;
      for (let p = o; p && p !== group; p = p.parent) {
        if (p.userData.excludeFromMerge || skip.has(p.name) || (group === shopGroup && p.name === 'smallProps')) return;
      }
      const r = Math.round(m.roughness * 10) / 10;
      const mt = Math.round(m.metalness * 10) / 10;
      const key = [r, mt, m.side, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0].join('|');
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { r, mt, side: m.side, cast: o.castShadow, recv: o.receiveShadow, list: [] }));
      b.list.push(o);
    });
    const rel = new THREE.Matrix4();
    buckets.forEach((b) => {
      if (b.list.length < 2) return;
      const geos = b.list.map((o) => {
        let g = o.geometry.clone();
        if (g.index) g = g.toNonIndexed();
        g.applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld));
        const n = g.attributes.position.count;
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
        const c = o.material.color;
        const col = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          col[i * 3] = c.r;
          col[i * 3 + 1] = c.g;
          col[i * 3 + 2] = c.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        Object.keys(g.attributes).forEach((k) => {
          if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') g.deleteAttribute(k);
        });
        return g;
      });
      const merged = BufferGeometryUtils.mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) {
        console.warn('[shop] flat-colour merge failed for bucket', b.r, b.mt);
        return;
      }
      const mesh = new THREE.Mesh(merged, mat(0xffffff, { vertexColors: true, roughness: b.r, metalness: b.mt, side: b.side }));
      mesh.name = 'merged_flat';
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.recv;
      group.add(mesh);
      const geosToDispose = new Set();
      b.list.forEach((o) => {
        o.parent?.remove(o);
        if (!o.userData?.sharedGeo && o.geometry) {
          geosToDispose.add(o.geometry);
        }
      });
      if (geosToDispose.size > 0) {
        const searchRoot = ctx?.scene || group;
        const liveGeos = new Set();
        searchRoot.traverse((obj) => {
          if (obj.geometry) liveGeos.add(obj.geometry);
        });
        geosToDispose.forEach((g) => {
          if (!liveGeos.has(g)) g.dispose();
        });
      }
      ctx.addDisposer?.(() => merged.dispose());
    });
  }

  const isDebug = !!(ctx.debug || (typeof window !== 'undefined' && window.location?.search?.includes('debug')));
  if (isDebug) {
    shopGroup.updateMatrixWorld(true);
    const topMeshes = [];
    const skipNames = new Set(['smallProps', 'jengaGroup', 'topFlapPivot', 'sideFlapPivot', 'barista']);
    shopGroup.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.geometry) return;
      for (let p = o; p && p !== shopGroup; p = p.parent) {
        if (skipNames.has(p.name) || p.name?.startsWith('planter')) return;
      }
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      const dy = b.max.y - b.min.y;
      if (dy <= 0.15 && b.max.y >= 0.5 && b.max.y <= 2.5) {
        topMeshes.push({ mesh: o, box: b });
      }
    });
    for (let i = 0; i < topMeshes.length; i++) {
      for (let j = i + 1; j < topMeshes.length; j++) {
        const a = topMeshes[i];
        const b = topMeshes[j];
        if (Math.abs(a.box.max.y - b.box.max.y) <= 0.002) {
          const xOverlap = Math.max(0, Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x));
          const zOverlap = Math.max(0, Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z));
          const area = xOverlap * zOverlap;
          if (area > 0.0001) {
            console.warn(`[shop] coplanar top face overlap: ${(area * 10000).toFixed(1)} cm^2 at y=${a.box.max.y.toFixed(3)} between meshes:`, a.mesh, b.mesh);
          }
        }
      }
    }
  }

  mergeFlatColored(shopGroup);
  mergeFlatColored(smallProps);
  mergeStaticByMaterial(shopGroup, { ctx });
  mergeStaticByMaterial(smallProps, { ctx });

  // Fix 1 Allowlist: Mark shopGroup static meshes with userData.staticFreeze = true
  // Explicitly exclude flap pivots, jengaGroup, and barista stub
  const dynamicShopRoots = new Set([topFlapPivot, sideFlapPivot, jengaGroup, baristaStub]);
  shopGroup.traverse((o) => {
    for (let p = o; p; p = p.parent) {
      if (dynamicShopRoots.has(p)) return;
    }
    o.userData.staticFreeze = true;
  });

  ctx.addDisposer?.(() => {
    if (ctx.updaters) {
      for (const fn of [shopGateFlap, shopDistanceCulling]) {
        const uIdx = ctx.updaters.indexOf(fn);
        if (uIdx >= 0) ctx.updaters.splice(uIdx, 1);
      }
    }
    kit.dispose();
    resetShopPropsCache();
  });

  return {
    shopGroup,
    jengaGroup,
    topFlapPivot,
    sideFlapPivot,
    planterLightPositions: ctx.planterLightPositions,
    gate: {
      get isOpen() {
        return !!ctx.isGateOpen;
      },
      get topAngle() {
        return topSpring.value;
      },
      get sideAngle() {
        return sideSpring.value;
      }
    }
  };
}
