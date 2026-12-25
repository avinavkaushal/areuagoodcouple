// shopKit.js — shared helpers for the Tribal Brew shop build.
// Material/geometry cache, resource tracking (so dispose() is complete),
// a tiny spring solver and a seeded RNG (scene is identical on every load).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** The shop group sits at this world Z. Every collider/anchor that is given in
 *  world space is derived from it — change it here, nowhere else. */
export const SHOP_Z = -2.25;

// Reference heights (shop-local, floor top = 0)
export const FRONT_TOP_Y = 1.115; // front counter / L-return top surface
export const WORK_TOP_Y = 1.02; // barista work counters top surface
export const BEAN_TOP_Y = 0.88; // glass top of the bean counter

/**
 * LOOK — the only place to tune the mood of the shop.
 * Emissive values are deliberately kept low (<1) so the bloom pass does not
 * smear them into halos. Light is a handful of narrow, shadowless warm spots.
 */
export const LOOK = {
  emissive: {
    sign: 0.3, // lettering glow on the fascia (uses the texture as its own emissive map)
    board: 0.5, // menu light-boxes
    tv: 0.4,
    bulb: 0.8, // planter bulbs
    lens: 0.6, // track-light lenses
    flame: 0.85, // diya flames
    display: 0.32 // orange glass top of the bakery display
  },
  spot: {
    color: 0xffd9a6,
    intensity: 15, // candela (physical lights) tuned to match interior brightness
    angle: 0.52, // radians. smaller = more concentrated
    penumbra: 0.95, // 1 = very soft edge
    distance: 6.5,
    decay: 2
  }
};

/** mulberry32 */
export function makeRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Scale a geometry's UVs so a tiling texture keeps a real-world size. */
export function scaleUV(geo, su, sv = su) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return geo;
}

/** Critically-damped-ish spring with hard stops. step() returns true while moving. */
export function createSpring({ k = 14, zeta = 0.86, min = -Infinity, max = Infinity, bounce = 0 } = {}) {
  let x = 0;
  let v = 0;
  return {
    get value() {
      return x;
    },
    step(target, dt) {
      if (Math.abs(target - x) < 1e-4 && Math.abs(v) < 1e-3) {
        x = target;
        v = 0;
        return false;
      }
      const a = (target - x) * k * k - 2 * zeta * k * v;
      v += a * dt;
      x += v * dt;
      if (x < min) {
        x = min;
        v = bounce ? -v * bounce : 0;
        if (Math.abs(v) < 0.04) v = 0;
      } else if (x > max) {
        x = max;
        v = 0;
      }
      return true;
    }
  };
}

const valKey = (v) => {
  if (v && typeof v === 'object') return v.uuid ?? (v.getHex ? v.getHex() : String(v));
  return String(v);
};

export function createKit(ctx) {
  const mats = new Map();
  const geos = new Map();
  const owned = new Set();
  const emissiveSeen = new Set();
  const emissiveEntries = [];

  // Interior reflections for chrome / steel / granite. A private env map is used
  // (not scene.environment) so night-sky reflections can't turn the metal black.
  let env = null;
  if (ctx.renderer) {
    try {
      const pm = new THREE.PMREMGenerator(ctx.renderer);
      const room = new RoomEnvironment();
      env = pm.fromScene(room, 0.04).texture;
      pm.dispose();
      room.traverse?.((o) => {
        o.geometry?.dispose?.();
        o.material?.dispose?.();
      });
    } catch (e) {
      console.warn('[shop] private env map failed, metals will be flat:', e);
      env = null;
    }
  }

  const own = (r) => {
    if (r) owned.add(r);
    return r;
  };

  function mat(color, opts = {}) {
    const key =
      'S|' +
      color +
      '|' +
      Object.keys(opts)
        .sort()
        .map((k) => k + ':' + valKey(opts[k]))
        .join(',');
    let m = mats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...opts });
      mats.set(key, m);
    }
    return m;
  }

  /** Glossy reflective material (uses the private env map). */
  function metal(color, roughness = 0.3, metalness = 0.85, envMapIntensity = 0.55) {
    // without an env map, full metals render near-black — soften them instead
    return mat(color, { roughness, metalness: env ? metalness : Math.min(metalness, 0.3), envMap: env, envMapIntensity });
  }

  function glass(color = 0xffffff, opacity = 0.28, opts = {}) {
    return mat(color, { transparent: true, opacity, roughness: 0.08, depthWrite: false, ...opts });
  }

  function basic(color, opts = {}) {
    const key = 'B|' + color + '|' + Object.keys(opts).sort().map((k) => k + ':' + valKey(opts[k])).join(',');
    let m = mats.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, ...opts });
      mats.set(key, m);
    }
    return m;
  }

  /** Emissive material, registered once with ctx.emissiveMaterials so time-of-day can scale it. */
  function emissive(color, emissiveColor, intensity, opts = {}) {
    const m = mat(color, { emissive: emissiveColor, emissiveIntensity: intensity, ...opts });
    if (!emissiveSeen.has(m)) {
      emissiveSeen.add(m);
      const entry = { material: m, baseIntensity: intensity };
      emissiveEntries.push(entry);
      ctx.emissiveMaterials?.push(entry);
    }
    return m;
  }

  function geo(key, factory) {
    let g = geos.get(key);
    if (!g) {
      g = factory();
      geos.set(key, g);
    }
    return g;
  }

  function dispose() {
    if (Array.isArray(ctx.emissiveMaterials) && emissiveEntries.length > 0) {
      for (let i = 0; i < emissiveEntries.length; i++) {
        const idx = ctx.emissiveMaterials.indexOf(emissiveEntries[i]);
        if (idx !== -1) ctx.emissiveMaterials.splice(idx, 1);
      }
      emissiveEntries.length = 0;
    }
    emissiveSeen.clear();
    mats.forEach((m) => m.dispose());
    geos.forEach((g) => g.dispose());
    owned.forEach((r) => r.dispose?.());
    env?.dispose?.();
    mats.clear();
    geos.clear();
    owned.clear();
  }

  return { mat, metal, glass, basic, emissive, geo, own, dispose, env };
}
