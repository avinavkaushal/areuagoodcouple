// shopProps.js — builders for the small, reusable pieces of the Tribal Brew shop.
// Materials come from the shared kit cache so the static merge collapses them
// into a handful of draw calls.
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeCupTexture } from './shopTextures.js';
import { LOOK } from './shopKit.js';
import { makeBrushedMetalMaps, makePressureGaugeTexture } from './pbrTextures.js';

// ------------------------------------------------------------------ cookies (public API, unchanged)

let cookieDoughMat = null;
let cookieChipMat = null;
const cookieGeoCache = new Map();

function getCookieMats() {
  if (!cookieDoughMat) {
    cookieDoughMat = new THREE.MeshStandardMaterial({ color: 0xc68642, roughness: 0.85 });
  }
  if (!cookieChipMat) {
    cookieChipMat = new THREE.MeshStandardMaterial({ color: 0x3b1e08, roughness: 0.5 });
  }
  return { doughMat: cookieDoughMat, chipMat: cookieChipMat };
}

export function createCookieBiscuit(radius = 0.045, thickness = 0.014) {
  const key = radius + '|' + thickness;
  let cached = cookieGeoCache.get(key);
  if (!cached) {
    const dough = new THREE.CylinderGeometry(radius, radius * 1.04, thickness, 16);
    dough.translate(0, thickness / 2, 0);
    const offs = [
      [0, 0],
      [radius * 0.45, radius * 0.25],
      [-radius * 0.42, radius * 0.3],
      [radius * 0.3, -radius * 0.48],
      [-radius * 0.35, -radius * 0.38],
      [radius * 0.6, -radius * 0.1]
    ];
    const chipGeos = offs.map(([cx, cz]) => {
      const cg = new THREE.SphereGeometry(radius * 0.14, 8, 8);
      cg.translate(cx, thickness * 0.92, cz);
      return cg;
    });
    const chips = BufferGeometryUtils.mergeGeometries(chipGeos, false);
    chipGeos.forEach((g) => g.dispose());
    cached = { dough, chips };
    cookieGeoCache.set(key, cached);
  }
  const { doughMat, chipMat } = getCookieMats();
  const grp = new THREE.Group();
  const doughMesh = new THREE.Mesh(cached.dough, doughMat);
  doughMesh.userData.sharedGeo = true;
  const chipMesh = new THREE.Mesh(cached.chips, chipMat);
  chipMesh.userData.sharedGeo = true;
  grp.add(doughMesh);
  grp.add(chipMesh);
  return grp;
}

// ------------------------------------------------------------------ paper cups (public API, unchanged signature)

let cupAssets = null;
function getCupAssets() {
  if (!cupAssets) {
    const map = makeCupTexture();
    cupAssets = {
      map,
      body: new THREE.CylinderGeometry(0.045, 0.034, 0.11, 16, 1, true),
      rim: new THREE.CylinderGeometry(0.048, 0.048, 0.012, 16),
      liquid: new THREE.CircleGeometry(0.043, 16),
      bodyMat: new THREE.MeshStandardMaterial({ map, roughness: 0.5, side: THREE.DoubleSide }),
      rimMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
      liquidMat: new THREE.MeshStandardMaterial({ color: 0xc89a6a, roughness: 0.35 })
    };
    cupAssets.liquid.rotateX(-Math.PI / 2);
  }
  return cupAssets;
}

export function resetShopPropsCache() {
  cookieGeoCache.forEach((entry) => {
    entry.dough?.dispose?.();
    entry.chips?.dispose?.();
  });
  cookieGeoCache.clear();
  if (cookieDoughMat) {
    cookieDoughMat.dispose();
    cookieDoughMat = null;
  }
  if (cookieChipMat) {
    cookieChipMat.dispose();
    cookieChipMat = null;
  }
  if (cupAssets) {
    cupAssets.body?.dispose?.();
    cupAssets.rim?.dispose?.();
    cupAssets.liquid?.dispose?.();
    cupAssets.bodyMat?.dispose?.();
    cupAssets.rimMat?.dispose?.();
    cupAssets.liquidMat?.dispose?.();
    cupAssets.map?.dispose?.();
    cupAssets = null;
  }
}

export function createTribalPaperCup(x, y, z) {
  const a = getCupAssets();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const body = new THREE.Mesh(a.body, a.bodyMat);
  body.position.y = 0.055;
  body.userData.sharedGeo = true;
  g.add(body);
  const rim = new THREE.Mesh(a.rim, a.rimMat);
  rim.position.y = 0.11;
  rim.userData.sharedGeo = true;
  g.add(rim);
  const liquid = new THREE.Mesh(a.liquid, a.liquidMat);
  liquid.position.y = 0.096;
  liquid.userData.sharedGeo = true;
  g.add(liquid);
  return g;
}

/** A stack of nested cups (for the warmer on top of the espresso machine). */
export function createCupStack(count = 8, x = 0, y = 0, z = 0) {
  const a = getCupAssets();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  for (let i = 0; i < count; i++) {
    const c = new THREE.Mesh(a.body, a.bodyMat);
    c.position.y = 0.055 + i * 0.022;
    c.userData.sharedGeo = true;
    g.add(c);
  }
  const rim = new THREE.Mesh(a.rim, a.rimMat);
  rim.position.y = 0.11 + (count - 1) * 0.022;
  rim.userData.sharedGeo = true;
  g.add(rim);
  return g;
}

// ------------------------------------------------------------------ helpers

/** Cylinder between two points. */
export function rod(a, b, r = 0.01, seg = 8) {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const mid = A.add(B).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function put(parent, geometry, material, x = 0, y = 0, z = 0, rot) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  parent.add(m);
  return m;
}

// ------------------------------------------------------------------ espresso machine

/** Red/white two-group machine with a cup warmer. Faces +X, origin on the counter. */
export function buildEspressoMachine(kit) {
  const { mat, metal, emissive } = kit;
  const g = new THREE.Group();
  const brushed = makeBrushedMetalMaps({ size: 256, repeat: [2, 1], strength: 0.7 });
  const gaugeTex = makePressureGaugeTexture(128);
  const white = mat(0xf4f4f0, { roughness: 0.24 });
  const red = mat(0xc8262b, { roughness: 0.20, metalness: 0.28 });
  const black = mat(0x16181c, { roughness: 0.36 });
  const chrome = metal(0xe2e8f0, 0.22);
  const brushedSteel = mat(0xd8dfe8, {
    roughness: 0.32,
    metalness: 0.85,
    normalMap: brushed.normalMap || null,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: brushed.roughnessMap || null
  });
  const grate = metal(0x2b3340, 0.35);

  put(g, new RoundedBoxGeometry(0.54, 0.07, 0.86, 2, 0.014), white, 0, 0.035, 0);
  put(g, new RoundedBoxGeometry(0.48, 0.34, 0.82, 3, 0.022), red, -0.02, 0.24, 0);
  put(g, new RoundedBoxGeometry(0.56, 0.06, 0.88, 2, 0.014), white, 0, 0.44, 0);
  // warmer rails
  put(g, new THREE.BoxGeometry(0.02, 0.03, 0.88), chrome, 0.27, 0.49, 0);
  put(g, new THREE.BoxGeometry(0.02, 0.03, 0.88), chrome, -0.27, 0.49, 0);
  // drip tray + slotted stainless grate
  put(g, new RoundedBoxGeometry(0.2, 0.04, 0.8, 2, 0.008), brushedSteel, 0.22, 0.075, 0);
  for (let s = -4; s <= 4; s++) {
    put(g, new THREE.BoxGeometry(0.16, 0.01, 0.042), grate, 0.22, 0.098, s * 0.076);
  }
  // brushed front panel + brew pressure gauge dial + illuminated buttons
  put(g, new RoundedBoxGeometry(0.04, 0.1, 0.78, 2, 0.008), brushedSteel, 0.21, 0.37, 0);
  put(g, new THREE.CylinderGeometry(0.038, 0.038, 0.014, 20), chrome, 0.233, 0.37, -0.31, [0, 0, Math.PI / 2]);
  const gaugeMat = gaugeTex
    ? mat(0xffffff, { map: gaugeTex, roughness: 0.18, metalness: 0.05 })
    : white;
  put(g, new THREE.CircleGeometry(0.032, 20), gaugeMat, 0.241, 0.37, -0.31, [0, Math.PI / 2, 0]);
  const btnBlue = emissive(0x38bdf8, 0x38bdf8, 0.6);
  const btnRed = emissive(0xef4444, 0xef4444, 0.6);
  const btnGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.02, 8);
  for (let b = -2; b <= 3; b++) put(g, btnGeo, b === 0 ? btnRed : btnBlue, 0.235, 0.37, b * 0.085 + 0.03, [0, 0, Math.PI / 2]);

  for (const gz of [-0.2, 0.2]) {
    put(g, new THREE.CylinderGeometry(0.062, 0.054, 0.08, 16), chrome, 0.2, 0.31, gz);
    const pivot = new THREE.Group();
    pivot.position.set(0.2, 0.27, gz);
    pivot.rotation.y = gz < 0 ? -0.25 : 0.25;
    put(pivot, new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12), chrome, 0.0, 0, 0);
    put(pivot, new THREE.CylinderGeometry(0.014, 0.012, 0.22, 10), black, 0.15, 0.0, 0, [0, 0, Math.PI / 2]);
    g.add(pivot);
    put(g, new THREE.CylinderGeometry(0.03, 0.024, 0.06, 12), white, 0.22, 0.14, gz);
  }
  for (const sz of [-0.34, 0.34]) {
    put(g, new THREE.CylinderGeometry(0.008, 0.006, 0.22, 8), chrome, 0.22, 0.24, sz, [sz < 0 ? 0.18 : -0.18, 0, -0.2]);
  }
  put(g, new THREE.CylinderGeometry(0.045, 0.052, 0.11, 14), chrome, 0.23, 0.15, 0.33);

  // cup stacks on the warmer
  g.add(createCupStack(8, -0.02, 0.47, -0.27));
  g.add(createCupStack(6, -0.02, 0.47, -0.1));
  g.add(createCupStack(9, -0.02, 0.47, 0.28));
  return g;
}

// ------------------------------------------------------------------ grinder

export function buildGrinder(kit, { body = 0xf2f2ee, accent = 0x15171a } = {}) {
  const { mat, metal, glass } = kit;
  const g = new THREE.Group();
  const bodyMat = mat(body, { roughness: 0.3, metalness: 0.2 });
  const dark = mat(accent, { roughness: 0.35 });
  const chrome = metal(0xdfe5ec, 0.22);
  put(g, new RoundedBoxGeometry(0.24, 0.1, 0.26, 2, 0.02), bodyMat, 0, 0.05, 0);
  put(g, new RoundedBoxGeometry(0.2, 0.34, 0.22, 3, 0.03), bodyMat, -0.01, 0.25, 0);
  put(g, new THREE.BoxGeometry(0.12, 0.1, 0.1), dark, 0.11, 0.2, 0);
  put(g, new THREE.CylinderGeometry(0.02, 0.026, 0.1, 10), chrome, 0.15, 0.17, 0);
  put(g, new THREE.CylinderGeometry(0.15, 0.075, 0.26, 20), glass(0xfef3c7, 0.35), -0.01, 0.55, 0);
  put(g, new THREE.CylinderGeometry(0.135, 0.07, 0.2, 18), mat(0x3a2010, { roughness: 0.9 }), -0.01, 0.52, 0);
  put(g, new THREE.CylinderGeometry(0.158, 0.158, 0.025, 20), dark, -0.01, 0.69, 0);
  return g;
}

// ------------------------------------------------------------------ cake stand with glass dome

export function buildCloche(kit, { dark = true } = {}) {
  const { mat, metal, glass } = kit;
  const g = new THREE.Group();
  const chrome = metal(0xe8edf3, 0.2);
  put(g, new THREE.CylinderGeometry(0.075, 0.085, 0.014, 18), chrome, 0, 0.007, 0);
  put(g, new THREE.CylinderGeometry(0.012, 0.016, 0.075, 8), chrome, 0, 0.05, 0);
  put(g, new THREE.CylinderGeometry(0.18, 0.18, 0.014, 22), glass(0xfff4d8, 0.55), 0, 0.095, 0);
  const treat = mat(dark ? 0x3b1d0c : 0xd9892b, { roughness: 0.62 });
  const treat2 = mat(dark ? 0x5b2d12 : 0xefb15a, { roughness: 0.58 });
  const glaze = mat(dark ? 0x241008 : 0xfff7ed, { roughness: 0.18, metalness: 0.05 });
  const berry = mat(dark ? 0xb91c1c : 0x92400e, { roughness: 0.28 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const tx = Math.cos(a) * 0.085;
    const tz = Math.sin(a) * 0.085;
    put(g, new RoundedBoxGeometry(0.072, 0.036, 0.072, 2, 0.008), i % 2 ? treat : treat2, tx, 0.12, tz, [0, a, 0]);
    put(g, new RoundedBoxGeometry(0.074, 0.01, 0.074, 2, 0.004), glaze, tx, 0.141, tz, [0, a, 0]);
    put(g, new THREE.SphereGeometry(0.01, 8, 6), berry, tx, 0.153, tz);
  }
  put(g, new THREE.SphereGeometry(0.175, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), glass(0xffffff, 0.22, { roughness: 0.04 }), 0, 0.102, 0);
  put(g, new THREE.SphereGeometry(0.024, 10, 10), chrome, 0, 0.285, 0);
  return g;
}

// ------------------------------------------------------------------ hanging wicker planter with a warm bulb

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Wicker basket + trailing leaves + bulb, hanging from the ceiling by one rod.
 * Origin = basket centre. `drop` = distance up to the ceiling.
 */
export function buildPlanter(kit, rng, drop = 0.45) {
  const { mat, emissive } = kit;
  const g = new THREE.Group();
  const wicker = mat(0x95612f, { roughness: 0.95, side: THREE.DoubleSide });
  const wickerDark = mat(0x6d4220, { roughness: 0.95 });
  const prof = [
    new THREE.Vector2(0.001, -0.095),
    new THREE.Vector2(0.09, -0.088),
    new THREE.Vector2(0.15, -0.05),
    new THREE.Vector2(0.185, 0.02),
    new THREE.Vector2(0.19, 0.055)
  ];
  put(g, kit.geo('planterBowl', () => new THREE.LatheGeometry(prof, 18)), wicker);
  put(g, kit.geo('planterRim', () => new THREE.TorusGeometry(0.19, 0.012, 6, 20)), wickerDark, 0, 0.055, 0, [Math.PI / 2, 0, 0]);
  put(g, kit.geo('planterRod', () => new THREE.CylinderGeometry(0.004, 0.004, 1, 5)), mat(0x1a1a1a), 0, drop / 2 + 0.05, 0).scale.y = drop;
  put(g, kit.geo('planterBulb', () => new THREE.SphereGeometry(0.04, 10, 8)), emissive(0xfff0cf, 0xffd9a0, LOOK.emissive.bulb), 0, -0.1, 0);

  const leafGeo = kit.geo('leaf', () => new THREE.CircleGeometry(1, 6).scale(0.04, 0.095, 1));
  const leafA = mat(0x3f9a4a, { roughness: 0.7, side: THREE.DoubleSide });
  const leafB = mat(0x93c95f, { roughness: 0.7, side: THREE.DoubleSide });
  const leafC = mat(0x1f5f2d, { roughness: 0.7, side: THREE.DoubleSide });
  const dir = new THREE.Vector3();
  const leaves = 46;
  for (let i = 0; i < leaves; i++) {
    const trail = i < 12;
    const th = rng() * Math.PI * 2;
    const phi = trail ? 1.0 + rng() * 0.5 : 0.1 + rng() * 0.7;
    const len = trail ? 0.2 + rng() * 0.25 : 0.1 + rng() * 0.12;
    const baseR = 0.17 + rng() * 0.02;
    dir.set(Math.cos(th) * Math.cos(phi), -Math.sin(phi), Math.sin(th) * Math.cos(phi)).normalize();
    const leaf = new THREE.Mesh(leafGeo, rng() < 0.4 ? leafB : rng() < 0.5 ? leafA : leafC);
    const s = len / 0.19;
    leaf.scale.set(s * (0.9 + rng() * 0.3), s, 1);
    _q.setFromUnitVectors(_up, dir);
    _q2.setFromAxisAngle(dir, rng() * Math.PI * 2);
    leaf.quaternion.copy(_q2.multiply(_q));
    leaf.position.set(Math.cos(th) * baseR, 0.04, Math.sin(th) * baseR).addScaledVector(dir, len * 0.5);
    g.add(leaf);
  }
  return g;
}

// ------------------------------------------------------------------ stools (instanced by the caller)

/** Wooden rounded seat (top at y = 0.55) and a thin black wire frame with a foot ring. */
export function buildStoolGeometries() {
  const seat = new RoundedBoxGeometry(0.4, 0.05, 0.34, 3, 0.022);
  seat.translate(0, 0.525, 0);
  const parts = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(rod([sx * 0.145, 0.5, sz * 0.12], [sx * 0.19, 0, sz * 0.15], 0.0125, 8));
    }
  }
  const ring = new THREE.TorusGeometry(0.16, 0.009, 6, 20);
  ring.rotateX(Math.PI / 2);
  ring.scale(1.12, 1, 0.98);
  ring.translate(0, 0.2, 0);
  parts.push(ring);
  const rail = new THREE.TorusGeometry(0.16, 0.008, 6, 20);
  rail.rotateX(Math.PI / 2);
  rail.scale(1.12, 1, 0.98);
  rail.translate(0, 0.492, 0);
  parts.push(rail);
  const frame = BufferGeometryUtils.mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return { seat, frame };
}
