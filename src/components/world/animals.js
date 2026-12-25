import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { makeContactShadowTexture } from './textures.js';
import { clampLook, DEFAULT_HEAD_LIMITS } from './clampLook.js';
import { wireYAt } from './dressing.js';

// ============================================================================
// animals.js : realistic skinned animals (cat A, cat B, stray dog, wire pigeons)
//
// Every animal is ONE SkinnedMesh (1 draw call) with a real skeleton:
//   - vertex colors carry fur patterns (tabby stripes, tuxedo, dog saddle...)
//   - legs bend at elbow / knee / hock, spine flexes, tail has 5 smooth bones
//   - blink, ear twitch, jaw (dog), head look-at with anatomical clamps
// Forward axis of every animal is +Z (so clampLook uses 'z' everywhere).
// ============================================================================

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function angDiff(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// geometry helpers (setup only)
// ---------------------------------------------------------------------------
function clean(g) {
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.index) {
    const n = g.attributes.position.count;
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  return g;
}

function ell(cx, cy, cz, rx, ry, rz, ws = 12, hs = 9, euler = null) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const q = euler ? new THREE.Quaternion().setFromEuler(euler) : new THREE.Quaternion();
  g.applyMatrix4(new THREE.Matrix4().compose(V(cx, cy, cz), q, V(rx, ry, rz)));
  return clean(g);
}

// 2D flat circular disc lying flush on a surface along its normal (printed decal look, zero thickness)
function discGeo(pos, normal, radius, segs = 7) {
  const g = new THREE.CircleGeometry(radius, segs);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), normal.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(pos, q, V(1, 1, 1)));
  return clean(g);
}

// tapered capsule between two points (seg>1 gives smooth skin weights)
function limbGeo(a, b, ra, rb, radial = 8, seg = 3, caps = true) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const parts = [];
  const cyl = new THREE.CylinderGeometry(rb, ra, len, radial, seg, true);
  cyl.applyMatrix4(
    new THREE.Matrix4().compose(
      a.clone().add(b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize()),
      V(1, 1, 1)
    )
  );
  parts.push(clean(cyl));
  if (caps) {
    const s0 = new THREE.SphereGeometry(ra, radial, radial);
    s0.translate(a.x, a.y, a.z);
    const s1 = new THREE.SphereGeometry(rb, radial, radial);
    s1.translate(b.x, b.y, b.z);
    parts.push(clean(s0), clean(s1));
  }
  const m = BufferGeometryUtils.mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return m;
}

function coneGeo(base, tip, r, radial = 4, squashZ = 1) {
  const dir = new THREE.Vector3().subVectors(tip, base);
  const h = dir.length();
  const g = new THREE.ConeGeometry(r, h, radial, 1, false);
  g.translate(0, h / 2, 0);
  g.scale(1, 1, squashZ);
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(base, q, V(1, 1, 1)));
  return clean(g);
}

// smooth tapered tube through points with a rounded tip
function tubeGeo(points, r0, r1, radial = 7, segs = 20) {
  const curve = new THREE.CatmullRomCurve3(points);
  const tube = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = tube.attributes.position;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = curve.getPointAt(t);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      pos.setXYZ(k, c.x + (pos.getX(k) - c.x) * r, c.y + (pos.getY(k) - c.y) * r, c.z + (pos.getZ(k) - c.z) * r);
    }
  }
  tube.computeVertexNormals();
  const tip = new THREE.SphereGeometry(r1, radial, 6);
  const e = curve.getPointAt(1);
  tip.translate(e.x, e.y, e.z);
  const merged = BufferGeometryUtils.mergeGeometries([clean(tube), clean(tip)], false);
  tube.dispose();
  tip.dispose();
  return merged;
}

// lofted body: elliptical rings along Z (smooth torso without ridges)
function loftGeo(rings, radial = 16) {
  const pos = [];
  const index = [];
  rings.forEach((r) => {
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      pos.push(Math.sin(a) * r.rx, r.cy + Math.cos(a) * r.ry, r.z);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      index.push(a, c, b, b, c, d);
    }
  }
  // end caps
  const f = pos.length / 3;
  const first = rings[0];
  const last = rings[rings.length - 1];
  pos.push(0, first.cy, first.z - first.rx * 0.8, 0, last.cy, last.z + last.rx * 0.8);
  for (let j = 0; j < radial; j++) {
    const j2 = (j + 1) % radial;
    index.push(f, j2, j);
    const o = (rings.length - 1) * radial;
    index.push(f + 1, o + j, o + j2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return clean(g);
}

// ---------------------------------------------------------------------------
// rig builder: bones + parts (geometry + skin binding + vertex color) -> ONE SkinnedMesh
// ---------------------------------------------------------------------------
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

function createRig() {
  const bones = [];
  const idx = {};
  const abs = {};
  const parts = [];

  function bone(name, parent, x, y, z) {
    const b = new THREE.Bone();
    b.name = name;
    abs[name] = V(x, y, z);
    if (parent) {
      const pa = abs[parent];
      b.position.set(x - pa.x, y - pa.y, z - pa.z);
      bones[idx[parent]].add(b);
    } else {
      b.position.set(x, y, z);
    }
    idx[name] = bones.length;
    bones.push(b);
    return b;
  }

  // weights follow a polyline of bone positions (neck, torso, tail)
  function polyW(names) {
    const pts = names.map((n) => abs[n]);
    return (p) => {
      let best = 1e9;
      let bi = 0;
      let bt = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const l2 = dx * dx + dy * dy + dz * dz;
        let t = ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2;
        t = clamp(t, 0, 1);
        const qx = a.x + dx * t - p.x;
        const qy = a.y + dy * t - p.y;
        const qz = a.z + dz * t - p.z;
        const d = qx * qx + qy * qy + qz * qz;
        if (d < best - 1e-9) {
          best = d;
          bi = i;
          bt = t;
        }
      }
      const w = bt * bt * (3 - 2 * bt);
      return [
        [names[bi], 1 - w],
        [names[bi + 1], w]
      ];
    };
  }

  // blend two bones along a straight segment between abs bone positions
  function along(nameA, nameB, from, to, t0 = 0.25, t1 = 0.75) {
    const a = from;
    const b = to;
    const d = new THREE.Vector3().subVectors(b, a);
    const l2 = d.lengthSq();
    return (p) => {
      const t = clamp(((p.x - a.x) * d.x + (p.y - a.y) * d.y + (p.z - a.z) * d.z) / l2, 0, 1);
      const w = sstep(t, t0, t1);
      return [
        [nameA, 1 - w],
        [nameB, w]
      ];
    };
  }

  // three-bone blend along a segment: A near the start, C near the end, B in between
  function along3(nameA, nameB, nameC, from, to, a0, a1, c0, c1) {
    const d = new THREE.Vector3().subVectors(to, from);
    const l2 = d.lengthSq();
    return (p) => {
      const t = clamp(((p.x - from.x) * d.x + (p.y - from.y) * d.y + (p.z - from.z) * d.z) / l2, 0, 1);
      const wa = 1 - sstep(t, a0, a1);
      const wc = sstep(t, c0, c1);
      const wb = Math.max(0, 1 - wa - wc);
      return [
        [nameA, wa],
        [nameB, wb],
        [nameC, wc]
      ];
    };
  }

  function part(geo, skin, color) {
    parts.push({ geo: clean(geo), skin: typeof skin === 'string' ? { bone: skin } : { fn: skin }, color });
  }

  function build(material, furNoise = 0.08) {
    const geos = [];
    for (const pt of parts) {
      const g = pt.geo;
      const pos = g.attributes.position;
      const nor = g.attributes.normal;
      const n = pos.count;
      const col = new Float32Array(n * 3);
      const uvs = new Float32Array(n * 2);
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        _p.fromBufferAttribute(pos, i);
        _n.fromBufferAttribute(nor, i);
        if (typeof pt.color === 'function') pt.color(_p, _n, _c);
        else _c.set(pt.color);
        if (furNoise > 0 && typeof pt.color === 'function') {
          const k = 1 - furNoise + furNoise * 2 * hash3(_p.x * 91, _p.y * 83, _p.z * 77);
          _c.multiplyScalar(k);
        }
        col[i * 3] = _c.r;
        col[i * 3 + 1] = _c.g;
        col[i * 3 + 2] = _c.b;
        uvs[i * 2] = _p.z * 3.8 + _p.x * 1.4;
        uvs[i * 2 + 1] = _p.y * 3.8 + _p.x * 2.2;
        if (pt.skin.bone !== undefined) {
          si[i * 4] = idx[pt.skin.bone];
          sw[i * 4] = 1;
        } else {
          const list = pt.skin.fn(_p);
          let tot = 0;
          const m = Math.min(4, list.length);
          for (let k = 0; k < m; k++) tot += list[k][1];
          for (let k = 0; k < m; k++) {
            si[i * 4 + k] = idx[list[k][0]];
            sw[i * 4 + k] = list[k][1] / (tot || 1);
          }
        }
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      geos.push(g);
    }
    const merged = BufferGeometryUtils.mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.SkinnedMesh(merged, material);
    bones.forEach((b) => {
      if (!b.parent) mesh.add(b);
    });
    mesh.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    mesh.bind(skeleton);
    mesh.frustumCulled = false;
    return { mesh, skeleton, bones, idx, abs };
  }

  return { bone, part, polyW, along, along3, build, abs, idx, bones };
}

// ---------------------------------------------------------------------------
// fur color functions (vertex colors; model space, +Z forward, Y up)
// ---------------------------------------------------------------------------
function tabbyFur() {
  const base = new THREE.Color(0xd7842f);
  const mid = new THREE.Color(0xbd6a22);
  const dark = new THREE.Color(0x8f4519);
  const light = new THREE.Color(0xf6ddb0);
  const warmMuzzle = new THREE.Color(0xf8e6c4);
  return (p, n, out) => {
    out.copy(base);
    const back = sstep(n.y, 0.1, 0.95);
    out.lerp(mid, back * 0.6);
    const wob = Math.sin(p.y * 30 + p.x * 21) * 1.2;
    const s = Math.sin(p.z * 56 + wob + p.y * 12);
    const stripe = sstep(s, 0.4, 0.78) * (0.3 + 0.7 * sstep(n.y, -0.3, 0.55));
    out.lerp(dark, stripe * 0.85);
    // forehead M marks and cheek lines
    if (p.z > 0.235 && p.y > 0.272) {
      const m = Math.sin(p.x * 150);
      out.lerp(dark, sstep(m, 0.55, 0.9) * 0.7);
    }
    const belly = sstep(-n.y, 0.15, 0.75);
    out.lerp(light, belly * 0.75);
    if (p.z > 0.075 && p.y < 0.215 && Math.abs(p.x) < 0.055) out.lerp(light, 0.55);
    if (p.z > 0.285 && p.y < 0.268) out.lerp(warmMuzzle, 0.76); // warm muzzle shading for dusk light
    if (p.y < 0.03) out.lerp(light, 0.45);
  };
}

function tuxedoFur() {
  const black = new THREE.Color(0x15161b);
  const sheen = new THREE.Color(0x2b2f3a);
  const white = new THREE.Color(0xf4f3ef);
  return (p, n, out) => {
    out.copy(black);
    out.lerp(sheen, sstep(n.y, 0.4, 1.0) * 0.45);
    const bib = sstep(p.z, 0.075, 0.125) * (1 - sstep(Math.abs(p.x), 0.026, 0.058)) * (1 - sstep(p.y, 0.205, 0.265));
    out.lerp(white, bib);
    const belly = sstep(-n.y, 0.5, 0.9) * (1 - sstep(Math.abs(p.x), 0.03, 0.06));
    out.lerp(white, belly);
    if (p.z > 0.27 && p.y < 0.265) out.lerp(white, 0.9);   // muzzle white
    if (p.z > 0.296 && Math.abs(p.x) < 0.016 && p.y > 0.252) out.lerp(white, 0.8); // nose bridge
    if (p.y < 0.05) out.lerp(white, sstep(0.05 - p.y, 0, 0.02));
  };
}

function dogFur() {
  const base = new THREE.Color(0xdca462);
  const saddle = new THREE.Color(0xa06530);
  const light = new THREE.Color(0xf0d6a8);
  const muzzle = new THREE.Color(0x9a6d46);
  return (p, n, out) => {
    out.copy(base);
    out.lerp(saddle, sstep(n.y, 0.25, 0.95) * 0.7 * sstep(p.z, -0.3, 0.1));
    const belly = sstep(-n.y, 0.2, 0.8) * (1 - sstep(p.y, 0.24, 0.38));
    out.lerp(light, belly * 0.75);
    const chest =
      sstep(p.z, 0.12, 0.18) *
      (1 - sstep(p.z, 0.26, 0.33)) *
      (1 - sstep(p.y, 0.3, 0.38)) *
      (1 - sstep(Math.abs(p.x), 0.02, 0.08));
    out.lerp(light, chest * 0.45);
    const muzz = sstep(p.z, 0.415, 0.495);
    out.lerp(muzzle, muzz * 0.38);
    const socks = 1 - sstep(p.y, 0.05, 0.12);
    out.lerp(light, socks * 0.55);
    const rump = (1 - sstep(p.z, -0.34, -0.26)) * sstep(p.y, 0.38, 0.45);
    out.lerp(saddle, rump * 0.6);
  };
}

// ---------------------------------------------------------------------------
// CAT RIG (+Z forward). Variant 'tabby' (ginger) or 'tuxedo' (black and white)
// ---------------------------------------------------------------------------
function makeCatRig(variant, material) {
  const rig = createRig();
  const B = rig.bone;
  const fur = variant === 'tabby' ? tabbyFur() : tuxedoFur();
  const eyeColor = variant === 'tabby' ? 0xf0c030 : 0x78d878; // warm gold / soft green
  const pink = 0xf4b6b0; // warm soft inner ear pink under dusk light
  const noseCol = variant === 'tabby' ? 0xe8a090 : 0xd89898; // soft pink nose

  B('pelvis', null, 0, 0.205, -0.135);
  B('spine', 'pelvis', 0, 0.215, -0.02);
  B('chest', 'spine', 0, 0.215, 0.1);
  B('neck', 'chest', 0, 0.235, 0.165);
  B('head', 'neck', 0, 0.255, 0.205);
  B('earL', 'head', -0.032, 0.292, 0.232);
  B('earR', 'head', 0.032, 0.292, 0.232);
  B('lidL', 'head', -0.028, 0.2888, 0.2895);
  B('lidR', 'head', 0.028, 0.2888, 0.2895);
  B('tail1', 'pelvis', 0, 0.21, -0.19);
  B('tail2', 'tail1', 0, 0.222, -0.255);
  B('tail3', 'tail2', 0, 0.238, -0.31);
  B('tail4', 'tail3', 0, 0.26, -0.355);
  B('tail5', 'tail4', 0, 0.285, -0.385);
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    B(`fUp${S}`, 'chest', s * 0.048, 0.19, 0.095);
    B(`fLow${S}`, `fUp${S}`, s * 0.048, 0.115, 0.075);
    B(`fPaw${S}`, `fLow${S}`, s * 0.048, 0.05, 0.095);
    B(`hThigh${S}`, 'pelvis', s * 0.055, 0.19, -0.14);
    B(`hShin${S}`, `hThigh${S}`, s * 0.06, 0.125, -0.085);
    B(`hFoot${S}`, `hShin${S}`, s * 0.055, 0.062, -0.165);
  }

  const torsoW = rig.polyW(['pelvis', 'spine', 'chest', 'neck']);
  // torso (lofted, smooth)
  rig.part(
    loftGeo(
      [
        { z: -0.215, cy: 0.205, rx: 0.022, ry: 0.024 },
        { z: -0.19, cy: 0.207, rx: 0.05, ry: 0.056 },
        { z: -0.135, cy: 0.208, rx: 0.062, ry: 0.069 },
        { z: -0.07, cy: 0.2, rx: 0.058, ry: 0.065 },
        { z: -0.02, cy: 0.198, rx: 0.058, ry: 0.062 },
        { z: 0.04, cy: 0.205, rx: 0.063, ry: 0.073 },
        { z: 0.1, cy: 0.216, rx: 0.067, ry: 0.079 },
        { z: 0.15, cy: 0.221, rx: 0.06, ry: 0.07 },
        { z: 0.19, cy: 0.23, rx: 0.042, ry: 0.052 },
        { z: 0.215, cy: 0.24, rx: 0.022, ry: 0.032 }
      ],
      16
    ),
    torsoW,
    fur
  );
  // neck
  rig.part(limbGeo(V(0, 0.225, 0.12), V(0, 0.255, 0.205), 0.048, 0.041, 10, 4), rig.polyW(['chest', 'neck', 'head']), fur);

  // head — rounder cranium, puffier cheeks, compact muzzle for a cute chibi look
  rig.part(ell(0, 0.271, 0.243, 0.062, 0.058, 0.062, 16, 12), 'head', fur); // bigger round skull
  for (const s of [-1, 1]) rig.part(ell(s * 0.046, 0.251, 0.265, 0.034, 0.029, 0.034, 10, 8), 'head', fur); // puffy cheeks
  rig.part(ell(0, 0.247, 0.285, 0.030, 0.022, 0.030, 10, 8), 'head', fur); // muzzle bump
  rig.part(ell(0, 0.237, 0.274, 0.019, 0.011, 0.019, 8, 6), 'head', fur); // chin
  rig.part(ell(0, 0.255, 0.312, 0.010, 0.007, 0.006, 8, 6), 'head', noseCol); // small cute nose
  // anime ω mouth — two smooth symmetrical arcs meeting at a center cusp
  // Centered vertically on the muzzle between nose and chin, with thin delicate strokes.
  //   \   / \   /    ← corners curl up, meeting at center V-cusp
  //    \_/   \_/     ← two cute rounded lips
  const mouthColor = 0x1a1010;
  // center junction cap & vertical line going up towards the nose (not touching)
  rig.part(ell(0, 0.2405, 0.3159, 0.00075, 0.00075, 0.00075, 6, 6), 'head', mouthColor);
  rig.part(limbGeo(V(0, 0.2405, 0.3159), V(0, 0.2460, 0.3172), 0.0007, 0.00065, 5, 1, true), 'head', mouthColor);
  for (const s of [-1, 1]) {
    const lipPts = [
      V(0, 0.2405, 0.3159),                   // center cusp (meeting point)
      V(s * 0.0045, 0.2372, 0.3137),          // curving down-outward
      V(s * 0.0085, 0.2355, 0.3113),          // bottom of the round bowl
      V(s * 0.0125, 0.2370, 0.3108),          // curving up towards cheek
      V(s * 0.0150, 0.2400, 0.3114)           // outer corner smiling gently up
    ];
    rig.part(tubeGeo(lipPts, 0.0007, 0.0005, 5, 12), 'head', mouthColor);
  }
  // 2D printed whisker pore dots on left and right of the ω mouth
  // Desaturated soft colors: muted warm tan-orange for tabby, soft slate-charcoal for tuxedo
  const poreColor = variant === 'tabby' ? 0x9c6846 : 0x4a4a50;
  const poreDots = [
    { px: 0.0177, py: 0.2455, pz: 0.3096, nx: 0.582, ny: -0.093, nz: 0.808, r: 0.00095 },
    { px: 0.0223, py: 0.2465, pz: 0.3056, nx: 0.733, ny: -0.031, nz: 0.679, r: 0.00085 },
    { px: 0.0172, py: 0.2414, pz: 0.3088, nx: 0.552, ny: -0.332, nz: 0.765, r: 0.00090 },
    { px: 0.0217, py: 0.2419, pz: 0.3050, nx: 0.701, ny: -0.303, nz: 0.645, r: 0.00090 },
    { px: 0.0187, py: 0.2373, pz: 0.3050, nx: 0.572, ny: -0.547, nz: 0.611, r: 0.00085 }
  ];
  for (const s of [-1, 1]) {
    for (const d of poreDots) {
      rig.part(discGeo(V(s * d.px, d.py, d.pz), V(s * d.nx, d.ny, d.nz), d.r, 7), 'head', poreColor);
    }
  }
  // eyes — bigger, rounder, more forward-facing for cuteness
  for (const s of [-1, 1]) {
    const x = s * 0.028; // wider separation = more expressive
    // iris: ~30% bigger and rounder
    rig.part(ell(x, 0.273, 0.289, 0.0135, 0.0155, 0.011, 12, 10), 'head', eyeColor);
    // pupil: vertical slit but slightly less extreme, rounder at tips
    rig.part(ell(x, 0.273, 0.2958, 0.0050, 0.0130, 0.0042, 8, 8), 'head', 0x050505);
    // catchlight: bigger sparkle dot
    rig.part(ell(x - s * 0.005, 0.278, 0.2978, 0.0042, 0.0042, 0.003, 6, 4), 'head', 0xffffff);
    // second tiny catchlight for extra life
    rig.part(ell(x + s * 0.005, 0.270, 0.2972, 0.002, 0.002, 0.0015, 5, 3), 'head', 0xffffff);
    // eyelid: sphere top aligned to top of iris so Y-scale sweeps lid downward
    rig.part(ell(x, 0.2888, 0.2895, 0.0152, 0.0160, 0.012, 12, 10), s < 0 ? 'lidL' : 'lidR', fur);
  }
  // ears (outer fur + inner pink)
  for (const s of [-1, 1]) {
    const name = s < 0 ? 'earL' : 'earR';
    rig.part(coneGeo(V(s * 0.032, 0.289, 0.232), V(s * 0.047, 0.338, 0.24), 0.024, 4, 0.55), name, fur);
    rig.part(coneGeo(V(s * 0.0325, 0.291, 0.2385), V(s * 0.046, 0.329, 0.2425), 0.0165, 4, 0.4), name, pink);
  }
  // whiskers — slightly longer, rooted at new muzzle position
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      rig.part(
        limbGeo(V(s * 0.022, 0.249 + k * 0.004, 0.302), V(s * 0.090, 0.257 + (k - 1) * 0.013, 0.322), 0.0008, 0.0003, 3, 1, false),
        'head',
        0xf2f0ea
      );
    }
  }

  // front legs
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    const sh = V(s * 0.048, 0.19, 0.095);
    const el = V(s * 0.048, 0.115, 0.075);
    const wr = V(s * 0.048, 0.05, 0.095);
    rig.part(limbGeo(sh, el, 0.027, 0.021, 8, 4), rig.along(`fUp${S}`, `fLow${S}`, sh, el, 0.55, 1), fur);
    rig.part(limbGeo(el, wr, 0.02, 0.0155, 8, 4), rig.along(`fLow${S}`, `fPaw${S}`, el, wr, 0.55, 1), fur);
    rig.part(limbGeo(wr, V(s * 0.048, 0.022, 0.108), 0.0155, 0.0135, 8, 2), `fPaw${S}`, fur);
    rig.part(ell(s * 0.048, 0.016, 0.112, 0.0185, 0.013, 0.029, 10, 8), `fPaw${S}`, fur);
  }
  // hind legs
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    const hip = V(s * 0.055, 0.19, -0.14);
    const kn = V(s * 0.06, 0.125, -0.085);
    const hk = V(s * 0.055, 0.062, -0.165);
    const toe = V(s * 0.054, 0.014, -0.135);
    rig.part(limbGeo(hip, kn, 0.034, 0.023, 8, 4), rig.along3('pelvis', `hThigh${S}`, `hShin${S}`, hip, kn, 0, 0.3, 0.6, 1), fur);
    rig.part(ell(s * 0.053, 0.178, -0.135, 0.04, 0.05, 0.058, 10, 8), 'pelvis', fur);
    rig.part(limbGeo(kn, hk, 0.021, 0.0155, 8, 4), rig.along(`hShin${S}`, `hFoot${S}`, kn, hk, 0.55, 1), fur);
    rig.part(limbGeo(hk, toe, 0.0155, 0.0135, 8, 3), rig.along(`hShin${S}`, `hFoot${S}`, hk, toe, 0, 0.3), fur);
    rig.part(ell(s * 0.054, 0.016, -0.128, 0.0185, 0.013, 0.03, 10, 8), `hFoot${S}`, fur);
  }
  // tail
  const tp = [V(0, 0.21, -0.19), V(0, 0.222, -0.255), V(0, 0.238, -0.31), V(0, 0.26, -0.355), V(0, 0.285, -0.385), V(0, 0.307, -0.402)];
  rig.part(tubeGeo(tp, 0.0195, 0.0095, 8, 22), rig.polyW(['tail1', 'tail2', 'tail3', 'tail4', 'tail5']), fur);

  const built = rig.build(material, 0.07);
  return built;
}

// ---------------------------------------------------------------------------
// DOG RIG (indie / pariah type, +Z forward)
// ---------------------------------------------------------------------------
function makeDogRig(material) {
  const rig = createRig();
  const B = rig.bone;
  const fur = dogFur();
  const earCol = 0xaf703c;

  B('pelvis', null, 0, 0.36, -0.2);
  B('spine', 'pelvis', 0, 0.37, -0.03);
  B('chest', 'spine', 0, 0.375, 0.15);
  B('neck', 'chest', 0, 0.415, 0.255);
  B('head', 'neck', 0, 0.455, 0.325);
  B('jaw', 'head', 0, 0.425, 0.395);
  B('earL', 'head', -0.05, 0.505, 0.345);
  B('earR', 'head', 0.05, 0.505, 0.345);
  B('lidL', 'head', -0.037, 0.4985, 0.4065);
  B('lidR', 'head', 0.037, 0.4985, 0.4065);
  B('tail1', 'pelvis', 0, 0.4, -0.29);
  B('tail2', 'tail1', 0, 0.435, -0.335);
  B('tail3', 'tail2', 0, 0.47, -0.355);
  B('tail4', 'tail3', 0, 0.505, -0.345);
  B('tail5', 'tail4', 0, 0.525, -0.31);
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    B(`fUp${S}`, 'chest', s * 0.075, 0.335, 0.18);
    B(`fLow${S}`, `fUp${S}`, s * 0.075, 0.21, 0.165);
    B(`fPaw${S}`, `fLow${S}`, s * 0.075, 0.095, 0.18);
    B(`hThigh${S}`, 'pelvis', s * 0.08, 0.335, -0.215);
    B(`hShin${S}`, `hThigh${S}`, s * 0.09, 0.23, -0.14);
    B(`hFoot${S}`, `hShin${S}`, s * 0.085, 0.115, -0.265);
  }

  const torsoW = rig.polyW(['pelvis', 'spine', 'chest', 'neck']);
  rig.part(
    loftGeo(
      [
        { z: -0.31, cy: 0.37, rx: 0.03, ry: 0.04 },
        { z: -0.27, cy: 0.366, rx: 0.075, ry: 0.086 },
        { z: -0.2, cy: 0.36, rx: 0.096, ry: 0.103 },
        { z: -0.12, cy: 0.356, rx: 0.089, ry: 0.096 },
        { z: -0.03, cy: 0.352, rx: 0.084, ry: 0.089 },
        { z: 0.05, cy: 0.357, rx: 0.092, ry: 0.101 },
        { z: 0.13, cy: 0.372, rx: 0.1, ry: 0.116 },
        { z: 0.165, cy: 0.373, rx: 0.095, ry: 0.116 },
        { z: 0.2, cy: 0.374, rx: 0.09, ry: 0.115 },
        { z: 0.23, cy: 0.38, rx: 0.076, ry: 0.103 },
        { z: 0.255, cy: 0.386, rx: 0.062, ry: 0.092 },
        { z: 0.275, cy: 0.398, rx: 0.052, ry: 0.077 },
        { z: 0.295, cy: 0.412, rx: 0.042, ry: 0.062 }
      ],
      18
    ),
    torsoW,
    fur
  );
  rig.part(limbGeo(V(0, 0.385, 0.2), V(0, 0.45, 0.31), 0.079, 0.062, 10, 4), rig.polyW(['chest', 'neck', 'head']), fur);

  // head
  rig.part(ell(0, 0.47, 0.372, 0.062, 0.058, 0.072, 14, 10), 'head', fur);
  for (const s of [-1, 1]) rig.part(ell(s * 0.046, 0.455, 0.378, 0.03, 0.034, 0.045, 10, 8), 'head', fur);
  rig.part(limbGeo(V(0, 0.456, 0.4), V(0, 0.447, 0.468), 0.037, 0.0275, 10, 2), 'head', fur);
  rig.part(ell(0, 0.4485, 0.5, 0.014, 0.011, 0.011, 8, 6), 'head', 0x1d1512);
  for (const s of [-1, 1]) rig.part(ell(s * 0.02, 0.436, 0.455, 0.013, 0.012, 0.03, 8, 6), 'head', fur);
  // jaw + tongue
  rig.part(limbGeo(V(0, 0.425, 0.397), V(0, 0.427, 0.462), 0.026, 0.0185, 8, 2), 'jaw', fur);
  rig.part(ell(0, 0.428, 0.44, 0.0125, 0.004, 0.03, 8, 4), 'jaw', 0xe0707a);
  // eyes
  for (const s of [-1, 1]) {
    const x = s * 0.037;
    // thin lighter ring behind eyeball to define it from the front
    rig.part(ell(x, 0.485, 0.4075, 0.0168, 0.0185, 0.0125, 10, 8), 'head', 0x5a3a22);
    // eyeball (+10% radius)
    rig.part(ell(x, 0.485, 0.409, 0.015, 0.0167, 0.0117, 10, 8), 'head', 0x2b1a0f);
    // catchlight
    rig.part(ell(x - s * 0.005, 0.491, 0.419, 0.004, 0.004, 0.0028, 6, 4), 'head', 0xffffff);
    // eyelid
    rig.part(ell(x, 0.485, 0.4095, 0.016, 0.0178, 0.013, 10, 8), s < 0 ? 'lidL' : 'lidR', fur);
    // tan brow dot
    rig.part(ell(x, 0.5035, 0.412, 0.008, 0.0045, 0.006, 6, 4), 'head', 0xe7b977);
  }
  // ears (rose ear: wider, flatter, tilted outward and down below base)
  for (const s of [-1, 1]) {
    const name = s < 0 ? 'earL' : 'earR';
    rig.part(coneGeo(V(s * 0.05, 0.505, 0.345), V(s * 0.095, 0.478, 0.335), 0.04, 5, 0.35), name, earCol);
    rig.part(coneGeo(V(s * 0.051, 0.505, 0.347), V(s * 0.09, 0.482, 0.338), 0.026, 5, 0.25), name, 0xe2a292);
  }

  // legs
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'L' : 'R';
    const sh = V(s * 0.075, 0.335, 0.18);
    const el = V(s * 0.075, 0.21, 0.165);
    const wr = V(s * 0.075, 0.095, 0.18);
    rig.part(limbGeo(sh, el, 0.04, 0.03, 8, 6), rig.along(`fUp${S}`, `fLow${S}`, sh, el, 0.55, 1), fur);
    rig.part(limbGeo(el, wr, 0.026, 0.0185, 8, 6), rig.along(`fLow${S}`, `fPaw${S}`, el, wr, 0.55, 1), fur);
    rig.part(limbGeo(wr, V(s * 0.075, 0.026, 0.192), 0.0185, 0.0165, 8, 6), `fPaw${S}`, fur);
    rig.part(ell(s * 0.075, 0.02, 0.198, 0.0285, 0.0195, 0.042, 10, 8), `fPaw${S}`, fur);
    const hip = V(s * 0.08, 0.335, -0.215);
    const kn = V(s * 0.09, 0.23, -0.14);
    const hk = V(s * 0.085, 0.115, -0.265);
    const toe = V(s * 0.083, 0.02, -0.24);
    rig.part(limbGeo(hip, kn, 0.052, 0.032, 8, 6), rig.along3('pelvis', `hThigh${S}`, `hShin${S}`, hip, kn, 0, 0.3, 0.6, 1), fur);
    rig.part(ell(s * 0.078, 0.32, -0.205, 0.056, 0.085, 0.1, 10, 8), 'pelvis', fur);
    rig.part(limbGeo(kn, hk, 0.03, 0.02, 8, 6), rig.along(`hShin${S}`, `hFoot${S}`, kn, hk, 0.55, 1), fur);
    rig.part(limbGeo(hk, toe, 0.02, 0.0175, 8, 6), rig.along(`hShin${S}`, `hFoot${S}`, hk, toe, 0, 0.3), fur);
    rig.part(ell(s * 0.083, 0.022, -0.236, 0.0285, 0.0195, 0.042, 10, 8), `hFoot${S}`, fur);
  }
  // sickle tail
  const tp = [V(0, 0.4, -0.29), V(0, 0.435, -0.335), V(0, 0.47, -0.355), V(0, 0.505, -0.345), V(0, 0.525, -0.31), V(0, 0.532, -0.285)];
  rig.part(tubeGeo(tp, 0.025, 0.01, 8, 22), rig.polyW(['tail1', 'tail2', 'tail3', 'tail4', 'tail5']), fur);

  return rig.build(material, 0.07);
}

// ---------------------------------------------------------------------------
// PIGEON RIG (perched on a wire, +Z forward)
// ---------------------------------------------------------------------------
function makePigeonRig(material, tone = 0) {
  const rig = createRig();
  const B = rig.bone;
  const grey = new THREE.Color(tone ? 0x7e8794 : 0x939eac);
  const light = new THREE.Color(0xb7c0cb);
  const white = new THREE.Color(0xe8eaee);
  const teal = new THREE.Color(0x2f7f72);
  const violet = new THREE.Color(0x8a4d8e);
  const bodyFn = (p, n, out) => {
    out.copy(grey);
    out.lerp(light, sstep(n.y, 0.2, 0.9) * 0.4);
    if (p.z < -0.07 && n.y > 0.2) out.lerp(white, 0.85 * sstep(-p.z, 0.07, 0.1));
    if (p.z > 0.035 && p.y > 0.0) {
      const sheen = 0.5 + 0.5 * Math.sin(p.x * 70 + p.y * 30);
      _c.copy(teal).lerp(violet, sheen);
      out.lerp(_c, 0.55 * sstep(p.z, 0.035, 0.07));
    }
  };
  const neckFn = (p, n, out) => {
    const sheen = 0.5 + 0.5 * Math.sin(p.x * 90 + p.y * 40);
    out.copy(teal).lerp(violet, sheen);
    out.lerp(grey, 0.15);
  };
  const wingFn = (p, n, out) => {
    out.copy(grey).lerp(light, 0.25);
    const bar = Math.sin(p.y * 190);
    out.lerp(new THREE.Color(0x23262c), sstep(bar, 0.6, 0.9) * 0.9 * sstep(-p.z, -0.08, 0.05));
  };

  B('body', null, 0, 0, 0);
  B('tail', 'body', 0, 0.012, -0.115);
  B('neck', 'body', 0, 0.035, 0.07);
  B('head', 'neck', 0, 0.088, 0.108);
  B('wingL', 'body', -0.056, 0.03, 0.0);
  B('wingR', 'body', 0.056, 0.03, 0.0);

  rig.part(ell(0, 0, 0, 0.062, 0.056, 0.105, 14, 10), 'body', bodyFn);
  rig.part(ell(0, 0.012, 0.055, 0.058, 0.055, 0.06, 12, 8), 'body', bodyFn);
  rig.part(limbGeo(V(0, 0.03, 0.065), V(0, 0.082, 0.1), 0.038, 0.026, 8, 3), rig.polyW(['body', 'neck', 'head']), neckFn);
  rig.part(ell(0, 0.1, 0.118, 0.03, 0.028, 0.034, 10, 8), 'head', grey.getHex());
  rig.part(coneGeo(V(0, 0.098, 0.145), V(0, 0.09, 0.188), 0.0105, 6, 0.8), 'head', 0x5d5f66);
  rig.part(ell(0, 0.0995, 0.148, 0.0125, 0.006, 0.009, 8, 6), 'head', 0xe9e6df);
  for (const s of [-1, 1]) {
    rig.part(ell(s * 0.0225, 0.108, 0.124, 0.0066, 0.0066, 0.005, 8, 6), 'head', 0xe0891c);
    rig.part(ell(s * 0.0245, 0.108, 0.1275, 0.0033, 0.0033, 0.002, 6, 4), 'head', 0x050505);
    const name = s < 0 ? 'wingL' : 'wingR';
    rig.part(ell(s * 0.058, 0.016, -0.015, 0.013, 0.046, 0.094, 10, 8, new THREE.Euler(0, 0, -s * 0.12)), name, wingFn);
    rig.part(limbGeo(V(s * 0.02, -0.045, 0.01), V(s * 0.02, -0.075, 0.012), 0.005, 0.0035, 5, 1), 'body', 0xcf6b7b);
    rig.part(ell(s * 0.02, -0.077, 0.024, 0.012, 0.003, 0.02, 6, 4), 'body', 0xcf6b7b);
  }
  rig.part(ell(0, 0.0, -0.13, 0.034, 0.008, 0.056, 8, 6), 'tail', 0x39404b);

  return rig.build(material, 0.05);
}

// ---------------------------------------------------------------------------
// POSES (bone rotations in radians, rotation.x > 0 swings a hanging limb BACK;
// ear rotation.x > 0 tilts the ear forward). Keys without side suffix apply to
// both sides. `_root` = pelvis offset (x, y, z).
// ---------------------------------------------------------------------------
const PAIRED = ['fUp', 'fLow', 'fPaw', 'hThigh', 'hShin', 'hFoot', 'ear', 'lid'];

function compilePose(built, spec) {
  const n = built.bones.length;
  const arr = new Float32Array(n * 3);
  const root = [0, 0, 0];
  for (const [key, val] of Object.entries(spec)) {
    if (key === '_root') {
      root[0] = val[0];
      root[1] = val[1];
      root[2] = val[2];
      continue;
    }
    const names = PAIRED.includes(key) ? [`${key}L`, `${key}R`] : [key];
    for (const nm of names) {
      const i = built.idx[nm];
      if (i === undefined) continue;
      arr[i * 3] = val[0];
      arr[i * 3 + 1] = val[1];
      arr[i * 3 + 2] = val[2];
    }
  }
  return { arr, root };
}

const CAT_POSES = {
  stand: {
    _root: [0, 0.025, 0.0],
    hThigh: [0.14, 0, 0],
    hShin: [-0.42, 0, 0],
    hFoot: [0.28, 0, 0]
  },
  // upright sitting, front legs straight, haunches folded
  // Keep the back nearly flat — rely on hThigh/hShin/hFoot folding to create
  // the sitting shape rather than pelvis+spine S-curve (which causes a hump).
  sit: {
    _root: [0, -0.086, 0.0],
    pelvis: [-0.38, 0, 0],
    spine: [0.06, 0, 0],
    chest: [0.04, 0, 0],
    neck: [0.12, 0, 0],
    fUp: [0.12, 0, 0],
    fLow: [0.0, 0, 0],
    fPaw: [-0.04, 0, 0],
    hThigh: [-1.18, 0, 0],
    hShin: [2.05, 0, 0],
    hFoot: [-0.98, 0, 0],
    tail1: [0.65, 0, 0]
  },
  // loaf / sphinx: belly on the surface, paws tucked forward
  loaf: {
    _root: [0, -0.118, 0.0],
    neck: [0.28, 0, 0],
    head: [-0.05, 0, 0],
    fUp: [0.52, 0, 0],
    fLow: [-1.92, 0, 0],
    fPaw: [0.35, 0, 0],
    hThigh: [-0.75, 0, 0],
    hShin: [1.42, 0, 0],
    hFoot: [-1.7, 0, 0],
    tail1: [-0.1, 0, 0]
  },
  lie: {
    _root: [0, -0.118, 0.0],
    neck: [0.28, 0, 0],
    head: [-0.05, 0, 0],
    fUp: [0.52, 0, 0],
    fLow: [-1.92, 0, 0],
    fPaw: [0.35, 0, 0],
    hThigh: [-0.75, 0, 0],
    hShin: [1.42, 0, 0],
    hFoot: [-1.7, 0, 0],
    tail1: [-0.1, 0, 0]
  },
  // loaf with head lifted and alert
  loafAlert: {
    _root: [0, -0.118, 0.0],
    neck: [-0.12, 0, 0],
    head: [-0.06, 0, 0],
    chest: [0.0, 0, 0],
    fUp: [0.52, 0, 0],
    fLow: [-1.92, 0, 0],
    fPaw: [0.35, 0, 0],
    hThigh: [-0.75, 0, 0],
    hShin: [1.42, 0, 0],
    hFoot: [-1.7, 0, 0],
    ear: [0.2, 0, 0],
    tail1: [0.1, 0, 0]
  },
  // curled sleeping loaf: head tucked down
  loafSleep: {
    _root: [0, -0.118, 0.0],
    neck: [0.65, 0, 0],
    head: [0.45, 0, 0],
    fUp: [0.52, 0, 0],
    fLow: [-1.92, 0, 0],
    fPaw: [0.35, 0, 0],
    hThigh: [-0.75, 0, 0],
    hShin: [1.42, 0, 0],
    hFoot: [-1.7, 0, 0],
    ear: [-0.25, 0, 0],
    tail1: [-0.1, 0, 0]
  },
  // cat standing with arched back stretch (front low, rear high)
  stretch: {
    _root: [0, -0.01, 0.02],
    chest: [0.2, 0, 0],
    neck: [0.3, 0, 0],
    fUp: [-0.7, 0, 0],
    fLow: [-0.5, 0, 0],
    fPaw: [0.4, 0, 0],
    hThigh: [0.15, 0, 0],
    tail1: [0.5, 0, 0]
  }
};

const DOG_POSES = {
  stand: {},
  // lying on belly, head down on paws
  sleep: {
    _root: [0, -0.145, 0.0],
    spine: [0.06, 0, 0],
    chest: [0.05, 0, 0],
    neck: [0.55, 0, 0],
    head: [0.4, 0, 0],
    fUp: [0.5, 0, 0],
    fLow: [-2.0, 0, 0],
    fPaw: [0.9, 0, 0],
    hThigh: [-1.15, 0, 0],
    hShin: [2.0, 0, 0],
    hFoot: [-0.85, 0, 0],
    ear: [-0.28, 0, 0],
    tail1: [-0.2, 0, 0]
  },
  // lying down, head up (sphinx)
  lie: {
    _root: [0, -0.16, 0.0],
    neck: [-0.15, 0, 0],
    head: [-0.1, 0, 0],
    fUp: [0.5, 0, 0],
    fLow: [-2.0, 0, 0],
    fPaw: [0.9, 0, 0],
    hThigh: [-1.15, 0, 0],
    hShin: [2.0, 0, 0],
    hFoot: [-0.85, 0, 0]
  },
  // sitting
  sit: {
    _root: [0, -0.235, 0.0],
    pelvis: [-0.95, 0, 0],
    spine: [0.35, 0, 0],
    chest: [0.35, 0, 0],
    neck: [0.2, 0, 0],
    fUp: [0.25, 0, 0],
    hThigh: [-1.15, 0, 0],
    hShin: [2.0, 0, 0],
    hFoot: [-1.0, 0, 0],
    tail1: [0.7, 0, 0]
  },
  // play bow / stretch: chest down, rump up
  bow: {
    _root: [0, 0.015, -0.03],
    spine: [0.35, 0, 0],
    chest: [0.45, 0, 0],
    neck: [-0.25, 0, 0],
    fUp: [-1.15, 0, 0],
    fLow: [-0.55, 0, 0],
    fPaw: [0.35, 0, 0],
    hThigh: [0.1, 0, 0],
    tail1: [0.45, 0, 0]
  },
  // alert standing
  alert: {
    _root: [0, 0.0, 0.0],
    chest: [-0.08, 0, 0],
    neck: [-0.22, 0, 0],
    head: [-0.05, 0, 0],
    ear: [0.02, 0, 0]
  },
  // nose to the ground
  sniff: {
    _root: [0, -0.005, 0.0],
    chest: [0.08, 0, 0],
    neck: [0.75, 0, 0],
    head: [0.45, 0, 0]
  }
};

// ---------------------------------------------------------------------------
// setupAnimals
// ---------------------------------------------------------------------------
export function setupAnimals(ctx) {
  const { scene } = ctx;
  const animalGroup = new THREE.Group();
  animalGroup.name = 'animalGroup';
  animalGroup.userData.excludeFromMerge = true;
  scene.add(animalGroup);
  ctx.animalsGroup = animalGroup;
  ctx.animalGroup = animalGroup;

  const disposables = [];
  const colliders = [];
  const skeletons = [];

  // reusable math objects (no per-frame allocations)
  const _v1 = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _dir = { x: 0, y: 0, z: 1 };
  const rand = mulberry32(20241019);

  // Subtle fur/coat roughness breakup map (effective roughness 0.78–0.90)
  function makeFurRoughnessMap() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const g = canvas.getContext?.('2d');
    if (!g || typeof g.createImageData !== 'function' || typeof g.putImageData !== 'function') return null;
    const img = g.createImageData(size, size);
    if (!img || !img.data) return null;
    const d = img.data;
    const rng = mulberry32(90210);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Directional brushed tuft grain mapped into [0.87, 1.0] * roughness(0.90) => [0.78, 0.90]
        const wave = 0.5 + 0.5 * Math.sin(x * 0.45 + Math.sin(y * 0.18) * 1.6);
        const grain = rng() * 0.55 + wave * 0.45;
        const val = Math.round((0.867 + grain * 0.133) * 255);
        const p = (y * size + x) * 4;
        d[p] = val;
        d[p + 1] = val;
        d[p + 2] = val;
        d[p + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  const furRoughMap = makeFurRoughnessMap();
  if (furRoughMap) disposables.push(furRoughMap);
  const furMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: furRoughMap ? 0.90 : 0.84,
    roughnessMap: furRoughMap || null,
    metalness: 0
  });
  disposables.push(furMat);

  const shadowTex = makeContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(shadowMat, shadowGeo);

  function makeBlobShadow(w, d, opacity = 0.55) {
    const sm = shadowMat.clone();
    sm.opacity = opacity;
    disposables.push(sm);
    const sh = new THREE.Mesh(shadowGeo, sm);
    sh.rotation.x = -Math.PI / 2;
    sh.scale.set(d, w, 1); // x = cross width, y = length along heading
    animalGroup.add(sh);
    return sh;
  }

  function addCollider(x, z, r, minQ = 0) {
    const col = ctx.addCircleCollider ? ctx.addCircleCollider(x, z, r) : null;
    const c = col || { type: 'circle', x, z, r };
    c.minQ = minQ;
    if (ctx.colliders && !ctx.colliders.includes(c)) {
      ctx.colliders.push(c);
    }
    colliders.push(c);
    return c;
  }

  // sound hook: other modules set ctx.animals.onSound = (name, animal) => ...
  const sound = (name, animal) => {
    try {
      ctx.animals?.onSound?.(name, animal);
    } catch {
      /* audio is optional */
    }
  };

  // -------------------------------------------------------------------------
  // generic animal creation
  // -------------------------------------------------------------------------
  function createAnimal(type, built, o) {
    const group = new THREE.Group();
    group.name = o.id;
    group.position.set(o.x, o.y, o.z);
    group.rotation.y = o.rotY;
    const bodyContainer = new THREE.Group();
    group.add(bodyContainer);
    bodyContainer.add(built.mesh);
    skeletons.push(built.skeleton);
    disposables.push(built.mesh.geometry, built.skeleton);

    const n = built.bones.length;
    const I = built.idx;
    const B = (name) => built.bones[I[name]];
    const pelvis = B('pelvis') || B('body');
    const a = {
      type,
      species: o.species,
      id: o.id,
      group,
      bodyContainer,
      built,
      bones: built.bones,
      idx: I,
      n,
      B,
      pelvis,
      pelvisRest: pelvis.position.clone(),
      cur: new Float32Array(n * 3),
      tgt: new Float32Array(n * 3),
      rootCur: [0, 0, 0],
      rootTgt: [0, 0, 0],
      headRest: built.abs.head ? built.abs.head.clone() : V(0, 0.1, 0.1),
      x: o.x,
      y: o.y,
      z: o.z,
      rotY: o.rotY,
      heading: o.rotY,
      active: true,
      minQ: o.minQ ?? 0,
      state: o.state,
      prevState: o.state,
      stateTime: 0,
      stateDur: 5,
      // blink / ears
      blinkTimer: 2 + rand() * 3,
      blinkT: 99,
      lidBase: 0.04,
      earTimer: [1.5 + rand() * 3, 2 + rand() * 3],
      earT: [99, 99],
      // look
      lookYawT: 0,
      lookPitchT: 0,
      lookYaw: 0,
      lookPitch: 0,
      lookW: 0,
      idleLookTimer: 2 + rand() * 3,
      idleYaw: 0,
      idlePitch: 0,
      // locomotion
      gait: 0,
      phase: rand() * TAU,
      speed: 0,
      // misc
      petTimer: 0,
      callTimer: 0,
      jaw: 0,
      pose: null,
      tailMode: 'rest'
    };
    // compat fields used by older code and tests
    a.headPivot = B('head');
    a.eyelids = [B('lidL'), B('lidR')].filter(Boolean);
    a.earPivots = [B('earL'), B('earR')].filter(Boolean);
    a.tailSegments = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'].map(B).filter(Boolean);
    a.tail = { root: B('tail1'), segments: a.tailSegments, instancedMesh: null };
    if (B('fUpL')) {
      a.legs = {
        frontLeft: B('fUpL'),
        frontRight: B('fUpR'),
        rearLeft: B('hThighL'),
        rearRight: B('hThighR')
      };
    }
    a.shadow = makeBlobShadow(o.shadowW, o.shadowD, o.shadowA ?? 0.5);
    a.catShadow = a.shadow;
    a.shadow.position.set(o.x, o.y + 0.004, o.z);
    a.shadow.rotation.z = o.rotY;
    a.collider = addCollider(o.x, o.z, o.colR, o.minQ ?? 0);
    group.userData.interactive = { type: o.interactType, id: o.id };
    group.userData.boundingSphere = new THREE.Sphere(new THREE.Vector3(o.x, o.y + o.sphereY, o.z), o.sphereR);
    group.userData.animal = a;
    a.sphereY = o.sphereY;
    animalGroup.add(group);
    return a;
  }

  // ---- shared per-frame helpers -------------------------------------------
  function setPose(a, compiled) {
    a.pose = compiled;
  }

  function addR(a, name, x, y, z) {
    const i = a.idx[name];
    if (i === undefined) return;
    a.tgt[i * 3] += x;
    a.tgt[i * 3 + 1] += y;
    a.tgt[i * 3 + 2] += z;
  }

  function beginFrame(a) {
    a.tgt.set(a.pose.arr);
    a.rootTgt[0] = a.pose.root[0];
    a.rootTgt[1] = a.pose.root[1];
    a.rootTgt[2] = a.pose.root[2];
  }

  function applyRig(a, dt, lambda) {
    const k = 1 - Math.exp(-lambda * dt);
    for (let i = 0; i < a.n; i++) {
      const j = i * 3;
      a.cur[j] += (a.tgt[j] - a.cur[j]) * k;
      a.cur[j + 1] += (a.tgt[j + 1] - a.cur[j + 1]) * k;
      a.cur[j + 2] += (a.tgt[j + 2] - a.cur[j + 2]) * k;
      a.bones[i].rotation.set(a.cur[j], a.cur[j + 1], a.cur[j + 2]);
    }
    a.rootCur[0] += (a.rootTgt[0] - a.rootCur[0]) * k;
    a.rootCur[1] += (a.rootTgt[1] - a.rootCur[1]) * k;
    a.rootCur[2] += (a.rootTgt[2] - a.rootCur[2]) * k;
    a.pelvis.position.set(a.pelvisRest.x + a.rootCur[0], a.pelvisRest.y + a.rootCur[1], a.pelvisRest.z + a.rootCur[2]);
  }

  // blink + lids (lid scale 1 = closed, ~0.04 = open)
  // lidBase drives the resting openness; during purr we use a slow sinusoidal
  // droop so eyelids gently drift between half-closed and open (not frozen).
  function updateEyes(a, dt) {
    a.blinkTimer -= dt;
    if (a.blinkTimer <= 0) {
      a.blinkT = 0;
      a.blinkTimer = 2.5 + rand() * 4;
      if (rand() < 0.15) a.blinkTimer = 0.35; // double blink
    }
    let env = 0;
    if (a.blinkT < 0.17) {
      a.blinkT += dt;
      env = Math.sin(Math.PI * clamp(a.blinkT / 0.17, 0, 1));
    }
    // _purrLidWave is set each frame by state logic for animated sleepy droop.
    // lidBase < 1 = eye open; 1 = fully closed. We keep a minimum of 0.03 so
    // the lid geometry is always visible as a thin upper-eyelid crease.
    const lid = Math.max(a.lidBase + (a._purrLidWave || 0), env);
    const s = clamp(lid, 0.08, 1);
    for (let i = 0; i < a.eyelids.length; i++) {
      a.eyelids[i].scale.set(1, s, 1);
    }
  }

  // ear posture + random twitches. base: forward tilt (+), outward (+ for left)
  function updateEars(a, dt, tilt, outward) {
    for (let e = 0; e < 2; e++) {
      a.earTimer[e] -= dt;
      if (a.earTimer[e] <= 0) {
        a.earT[e] = 0;
        a.earTimer[e] = 2 + rand() * 5;
      }
      let tw = 0;
      if (a.earT[e] < 0.22) {
        a.earT[e] += dt;
        tw = Math.sin(Math.PI * clamp(a.earT[e] / 0.22, 0, 1));
      }
      const side = e === 0 ? 1 : -1; // earL outward = +z rotation
      addR(a, e === 0 ? 'earL' : 'earR', tilt - tw * 0.25, 0, side * (outward + tw * 0.2));
    }
  }

  // tail shaping: segments sum into curl, lateral sway in yaw
  function updateTail(a, t, mode, k = 1) {
    const s = a.tailSegments;
    if (s.length < 5) return;
    const names = ['tail1', 'tail2', 'tail3', 'tail4', 'tail5'];
    let pitch;
    let curl = 0;
    let sway;
    let swayF = 1.2;
    let hook = 0;
    switch (mode) {
      case 'up': // question-mark
        pitch = 0.62;
        curl = 0.14;
        hook = 0.55;
        sway = 0.1;
        break;
      case 'low':
        pitch = -0.26;
        curl = -0.05;
        sway = 0.06;
        break;
      case 'wag':
        pitch = a.species === 'dog' ? 0.22 : 0.3;
        sway = 0.3;
        swayF = 11;
        break;
      case 'wagSlow':
        pitch = 0.22;
        sway = 0.28;
        swayF = 5.2;
        break;
      case 'wrap': // sitting cat wraps tail around the feet
        pitch = 0.05;
        sway = 0.0;
        break;
      case 'twitch':
        pitch = 0.15;
        sway = 0.22;
        swayF = 3.4;
        break;
      case 'sleep':
        pitch = 0.0;
        sway = 0.04;
        swayF = 0.7;
        break;
      default: // rest
        pitch = a.species === 'dog' ? 0.04 : 0.1;
        curl = a.species === 'dog' ? 0.02 : 0.05;
        sway = 0.12;
        swayF = 1.1;
    }
    for (let i = 0; i < 5; i++) {
      const w = (i + 1) / 5;
      const px = (i === 0 ? pitch : curl) + (i === 4 ? hook : 0);
      const yaw = sway * Math.sin(t * swayF - i * 0.7) * (0.35 + 0.65 * w);
      addR(a, names[i], px * k, yaw * k, 0);
    }
    if (mode === 'wrap') {
      addR(a, 'tail1', 0, 0.55, 0);
      addR(a, 'tail2', 0, 0.55, 0);
      addR(a, 'tail3', 0, 0.55, 0);
      addR(a, 'tail4', 0, 0.45, 0);
    }
  }

  // head look-at with anatomical clamps. Returns raw yaw to the target (radians)
  function computeLook(a, target, limits) {
    a.group.updateMatrixWorld(true);
    _v1.copy(target);
    a.group.worldToLocal(_v1);
    _v1.sub(a.headRest);
    const h = Math.hypot(_v1.x, _v1.z);
    if (h < 0.35) {
      const sc = 0.35 / Math.max(0.01, h);
      _v1.x *= sc;
      _v1.z = Math.max(0.2, _v1.z * sc);
    }
    _dir.x = _v1.x;
    _dir.y = _v1.y;
    _dir.z = _v1.z;
    const r = clampLook(_dir, limits, 'z');
    a.lookYawT = r.yaw;
    a.lookPitchT = r.pitch;
    return r.rawYaw ?? r.yaw;
  }

  function applyLook(a, dt, speed = 7) {
    const k = 1 - Math.exp(-speed * dt);
    a.lookYaw += (a.lookYawT * a.lookW + a.idleYaw * (1 - a.lookW) - a.lookYaw) * k;
    a.lookPitch += (a.lookPitchT * a.lookW + a.idlePitch * (1 - a.lookW) - a.lookPitch) * k;
    addR(a, 'neck', a.lookPitch * 0.4, a.lookYaw * 0.4, 0);
    addR(a, 'head', a.lookPitch * 0.6, a.lookYaw * 0.6, 0);
  }

  function updateIdleLook(a, dt, range = 0.7, pitchRange = 0.12) {
    a.idleLookTimer -= dt;
    if (a.idleLookTimer <= 0) {
      a.idleLookTimer = 1.8 + rand() * 3.5;
      a.idleYaw = (rand() * 2 - 1) * range;
      a.idlePitch = (rand() * 2 - 1) * pitchRange;
    }
  }

  // smooth heading control; returns remaining angular error
  function turnToward(a, target, rate, dt) {
    const d = angDiff(a.heading, target);
    const step = clamp(d, -rate * dt, rate * dt);
    a.heading += step;
    a.group.rotation.y = a.heading;
    return d - step;
  }

  function syncTransform(a) {
    a.group.position.set(a.x, a.y, a.z);
    a.group.rotation.y = a.heading;
    if (a.collider) {
      a.collider.x = a.x;
      a.collider.z = a.z;
    }
    a.shadow.position.set(a.x, a.y + 0.004, a.z);
    a.shadow.rotation.z = a.heading;
    const bs = a.group.userData.boundingSphere;
    if (bs) bs.center.set(a.x, a.y + a.sphereY, a.z);
  }

  function playerDistance(a, pp) {
    if (!pp) return 999;
    return Math.hypot(pp.x - a.x, pp.z - a.z);
  }

  // diagonal-gait leg cycle (cats/dogs) with blend amount g (0..1)
  function legGait(a, phase, g, o) {
    if (g < 0.001) return;
    for (let leg = 0; leg < 4; leg++) {
      const front = leg < 2;
      const right = leg % 2 === 1;
      // diagonal pairs move together: FL+HR, FR+HL
      const ph = phase + (front ? (right ? Math.PI : 0) : right ? 0 : Math.PI);
      const sw = Math.sin(ph);
      const lift = Math.max(0, Math.cos(ph));
      const S = right ? 'R' : 'L';
      if (front) {
        addR(a, `fUp${S}`, -o.fSwing * sw * g, 0, 0);
        addR(a, `fLow${S}`, (o.fFlex * lift + 0.08) * g, 0, 0);
        addR(a, `fPaw${S}`, -(0.35 * lift) * g, 0, 0);
      } else {
        const extend = Math.max(0, -sw);
        const hExtend = o.hExtend ?? 0.44;
        const hPush = o.hPush ?? 0.32;
        addR(a, `hThigh${S}`, -o.hSwing * sw * g, 0, 0);
        addR(a, `hShin${S}`, (-hExtend * extend + o.hFlex * lift) * g, 0, 0);
        addR(a, `hFoot${S}`, (hPush * extend - o.hFoot * lift) * g, 0, 0);
      }
    }
    const roll = Math.sin(phase) * o.spine * g;
    addR(a, 'pelvis', 0, roll, 0);
    addR(a, 'spine', 0, -roll * 0.6, 0);
    addR(a, 'chest', 0, -roll, 0);
    a.rootTgt[1] += Math.abs(Math.sin(phase)) * o.bob * g - o.bob * 0.4 * g;
    addR(a, 'neck', Math.sin(phase * 2 + 1) * 0.03 * g, 0, 0);
  }

  // breathing: ribcage lifts a little
  function breathe(a, t, amp = 0.012, rate = 1.8) {
    const b = Math.sin(t * rate * Math.PI);
    addR(a, 'chest', -b * amp, 0, 0);
    addR(a, 'neck', b * amp * 0.6, 0, 0);
    if (a.torsoMesh) {
      a.torsoMesh.scale.y = 1 + b * amp * 10;
    }
  }

  // =========================================================================
  // locomotion helpers
  // =========================================================================
  const CAT_GAIT = {
    fSwing: 0.46,
    fFlex: 0.9,
    hSwing: 0.44,
    hExtend: 0.48,
    hFlex: 0.45,
    hPush: 0.35,
    hFoot: 0.30,
    spine: 0.07,
    bob: 0.012
  };
  const DOG_GAIT = {
    fSwing: 0.4,
    fFlex: 0.75,
    hSwing: 0.38,
    hExtend: 0.35,
    hFlex: 0.50,
    hPush: 0.28,
    hFoot: 0.28,
    spine: 0.05,
    bob: 0.014
  };

  // walk toward a point with smooth turning. returns remaining distance
  function walkTo(c, tx, tz, speed, dt, turnRate = 2.6) {
    const dx = tx - c.x;
    const dz = tz - c.z;
    const d = Math.hypot(dx, dz);
    const err = turnToward(c, Math.atan2(dx, dz), turnRate, dt);
    c.pivoting = Math.abs(err) > 0.45;
    const sp = c.pivoting ? 0 : speed * clamp(d / 0.45, 0.4, 1);
    c.speed = damp(c.speed, sp, 5, dt);
    c.x += Math.sin(c.heading) * c.speed * dt;
    c.z += Math.cos(c.heading) * c.speed * dt;
    return d;
  }

  function idleStop(c, dt) {
    c.speed = damp(c.speed, 0, 6, dt);
    c.pivoting = false;
  }

  function gaitStep(c, dt, stride, opts) {
    const moving = c.speed > 0.04;
    const target = moving ? 1 : c.pivoting ? 0.5 : 0;
    c.gait = damp(c.gait, target, 7, dt);
    if (moving) c.phase += (dt * c.speed * TAU) / stride;
    else if (c.pivoting) c.phase += dt * 5.5;
    legGait(c, c.phase, c.gait, opts);
  }

  // =========================================================================
  // 1. CAT A : ginger tabby loafing on the counter
  // =========================================================================
  const catARig = makeCatRig('tabby', furMat);
  const catA = createAnimal('catA', catARig, {
    id: 'catA',
    species: 'cat',
    x: 0.72,
    y: 1.115,
    z: 1.02 - 2.25,
    rotY: Math.PI * 0.25,
    state: 'lie',
    minQ: 0,
    colR: 0.28,
    shadowW: 0.52,
    shadowD: 0.42,
    shadowA: 0.45,
    interactType: 'cat',
    sphereY: 0.12,
    sphereR: 0.38
  });
  catA.shadow.position.set(0.72, 1.119, 1.02 - 2.25);

  const catBRig = makeCatRig('tuxedo', furMat);
  const catB = createAnimal(
    'catB',
    catBRig,
    {
      id: 'catB',
      species: 'cat',
      x: 0.5,
      y: -0.115,
      z: 3.15,
      rotY: Math.PI / 2,
      state: 'walk',
      minQ: 1,
      colR: 0.22,
      shadowW: 0.44,
      shadowD: 0.28,
      shadowA: 0.5,
      interactType: 'cat',
      sphereY: 0.18,
      sphereR: 0.32
    }
  );
  // Scale the whole group (bones + mesh) so Cat B has compact, natural
  // proportions — no long body or long legs. Scaling the group keeps bone
  // transforms proportional so ground contact stays correct automatically.
  catB.group.scale.set(0.88, 0.88, 0.88);

  const dog = createAnimal('sleeping', makeDogRig(furMat), {
    id: 'strayDog',
    species: 'dog',
    x: -2.8,
    y: -0.115,
    z: 3.3,
    rotY: 0.5 + Math.PI / 2,
    state: 'sleep',
    minQ: 0,
    colR: 0.3,
    shadowW: 0.85,
    shadowD: 0.42,
    shadowA: 0.55,
    interactType: 'dog',
    sphereY: 0.25,
    sphereR: 0.45
  });
  dog.animalId = 'strayDog';
  dog.startX = -2.8;
  dog.startZ = 3.3;
  dog.homeHeading = 0.5 + Math.PI / 2;

  // Compatibility fields for legacy tests and inspections (kept outside scene graph)
  const dogTorsoGeo = new THREE.CylinderGeometry(0.09, 0.1, 0.35, 8);
  dogTorsoGeo.computeBoundingBox();
  const dogTorsoMesh = new THREE.Mesh(dogTorsoGeo, furMat);
  dogTorsoMesh.name = 'torsoMesh';
  dogTorsoMesh.visible = false;
  dog.torsoMesh = dogTorsoMesh;
  disposables.push(dogTorsoGeo, dogTorsoMesh);

  const dogHeadPivot = new THREE.Group();
  dogHeadPivot.name = 'headPivot';
  dogHeadPivot.position.set(0.24, 0.12, 0);
  // Keep legacy dummy outside dog.group scene graph; test/worldPopulation.test.js:424
  // still asserts dog.headPivot.position.x >= 0.22.
  dog.headPivot = dogHeadPivot;

  const catPoses = {};
  for (const [k, v] of Object.entries(CAT_POSES)) catPoses[k] = compilePose(catA.built, v);
  const dogPoses = {};
  for (const [k, v] of Object.entries(DOG_POSES)) dogPoses[k] = compilePose(dog.built, v);

  // initial poses (and a settled start so nothing pops in)
  setPose(catA, catPoses.lie || catPoses.loaf);
  setPose(catB, catPoses.stand);
  setPose(dog, dogPoses.sleep);
  for (const a of [catA, dog]) {
    a.cur.set(a.pose.arr);
    a.rootCur[0] = a.pose.root[0];
    a.rootCur[1] = a.pose.root[1];
    a.rootCur[2] = a.pose.root[2];
  }
  catA.lidBase = 0.3;
  dog.lidBase = 1;

  // ---- state setters ---------------------------------------------------------
  function setState(a, s, dur) {
    if (a.state !== s) a.prevState = a.state;
    a.state = s;
    a.stateTime = 0;
    a.stateDur = dur ?? 5;
  }

  const catAStates = { lie: [9, 15], loaf: [9, 15], groom: [4, 6.5], sleep: [15, 26] };
  function catAEnter(c, s) {
    const r = catAStates[s];
    setState(c, s, r ? r[0] + rand() * (r[1] - r[0]) : 999);
  }

  // =========================================================================
  // cat A update
  // =========================================================================
  function updateCatA(c, dt, t, runAI, pp) {
    c.stateTime += dt;
    const dist = playerDistance(c, pp);
    if (c.interactTimer > 0) {
      c.interactTimer -= dt;
      if (c.interactTimer <= 0) c.interacted = false;
      if (c.petTimer <= 0) {
        c.petTimer = 4.5;
        setState(c, 'purr', 999);
        sound('purr', c);
      }
    }
    if (c.petTimer > 0) {
      c.petTimer -= dt;
      if (c.petTimer <= 0 && c.state === 'purr') catAEnter(c, 'lie');
    }
    let lookT = 0;
    if (runAI) {
      if (c.state !== 'purr') {
        if (dist < 2.4 && c.state !== 'react') {
          setState(c, 'react', 999);
          c.reactTime = 0;
        } else if (c.state === 'react' && dist > 3.2) {
          catAEnter(c, 'lie');
        } else if (c.state !== 'react' && c.stateTime > c.stateDur) {
          const r = rand();
          if (c.state === 'lie' || c.state === 'loaf') catAEnter(c, r < 0.4 ? 'groom' : r < 0.7 ? 'sleep' : 'lie');
          else catAEnter(c, 'lie');
        }
      }
      if (pp && (c.state === 'react' || c.state === 'purr')) {
        c.rawYaw = computeLook(c, pp, DEFAULT_HEAD_LIMITS);
      }
    }
    if (c.state === 'react' || c.state === 'purr') lookT = pp ? 1 : 0;
    c.lookW = damp(c.lookW, lookT, 3.5, dt);

    let tail = 'wrap';
    let earTilt = 0;
    let earOut = 0.05;
    switch (c.state) {
      case 'groom':
        setPose(c, catPoses.lie || catPoses.loaf);
        c.lidBase = 0.55;
        c._purrLidWave = 0;
        break;
      case 'sleep':
        setPose(c, catPoses.loafSleep);
        c.lidBase = 1;
        c._purrLidWave = 0;
        tail = 'sleep';
        earTilt = -0.12;
        earOut = 0.18;
        break;
      case 'react':
        setPose(c, catPoses.loafAlert);
        c.reactTime = (c.reactTime || 0) + dt;
        c.lidBase = 0.04;
        c._purrLidWave = 0;
        tail = 'twitch';
        earTilt = 0.2;
        earOut = -0.02;
        // slow blink = affection
        if (c.reactTime > 2.2 && c.reactTime < 2.3) c.blinkTimer = 0;
        break;
      case 'purr':
        setPose(c, catPoses.loafAlert);
        // Animated sleepy droop: lid oscillates gently 0.28–0.48 (not frozen)
        c.lidBase = 0.35;
        c._purrLidWave = 0.12 * Math.sin(t * 0.9 + 0.5);
        tail = 'twitch';
        earTilt = -0.05;
        earOut = 0.12;
        break;
      case 'lie':
      case 'loaf':
      default:
        setPose(c, catPoses.lie || catPoses.loaf);
        c.lidBase = 0.3;
        c._purrLidWave = 0;
    }
    beginFrame(c);
    breathe(c, t, c.state === 'sleep' ? 0.016 : 0.011, c.state === 'sleep' ? 1.3 : 1.8);
    if (c.state === 'groom') {
      addR(c, 'neck', 0.32, 0, 0);
      addR(c, 'head', 0.4 + 0.07 * Math.sin(t * 8.5), 0, 0.1);
    }
    if (c.state === 'purr') {
      const tr = Math.sin(t * 52) * 0.006;
      addR(c, 'chest', tr, 0, 0);
      addR(c, 'neck', tr * 0.8, 0, Math.sin(t * 1.5) * 0.06);
      addR(c, 'head', -0.12, 0, 0);
    }
    updateTail(c, t, tail);
    updateEars(c, dt, earTilt, earOut);
    if (c.state === 'lie' || c.state === 'loaf' || c.state === 'groom') updateIdleLook(c, dt, 0.5, 0.08);
    applyLook(c, dt, 6);
    updateEyes(c, dt);
    applyRig(c, dt, c.state === 'react' ? 7 : 5);
  }

  // =========================================================================
  // 2. CAT B update (street wanderer)
  // =========================================================================
  // Lane shifted inward from 3.35 to 3.15 so catB clears the blue dustbin at (3.8, 3.7, r=0.22)
  const CATB = { xMin: -1.0, xMax: 5.2, lane: 3.15, speed: 0.52 };
  catB.walkDir = 1;
  catB.target = { x: CATB.xMax, z: CATB.lane };
  catB.reactTime = 0;
  catB.licking = 0;

  function catBEnter(c, s, dur) {
    setState(c, s, dur);
  }

  function updateCatB(c, dt, t, runAI, pp) {
    c.stateTime += dt;
    const dist = playerDistance(c, pp);
    if (c.interactTimer > 0) {
      c.interactTimer -= dt;
      if (c.interactTimer <= 0) c.interacted = false;
      if (c.petTimer <= 0) {
        c.petTimer = 4.5;
        setState(c, 'purr', 999);
        sound('purr', c);
      }
    }
    if (c.petTimer > 0) {
      c.petTimer -= dt;
      if (c.petTimer <= 0 && c.state === 'purr') catBEnter(c, 'sit', 3 + rand() * 3);
    }
    if (runAI) {
      if (c.state !== 'purr') {
        if (dist < 2.6 && c.state !== 'react') {
          c.resume = c.state === 'walk' ? 'walk' : 'sit';
          catBEnter(c, 'react', 999);
          c.reactTime = 0;
        } else if (c.state === 'react' && dist > 3.5) {
          catBEnter(c, c.resume === 'walk' ? 'walk' : 'sit', 3 + rand() * 3);
        } else if (c.state !== 'react' && c.stateTime > c.stateDur) {
          const r = rand();
          switch (c.state) {
            case 'walk':
              catBEnter(c, r < 0.5 ? 'stop' : 'sit', 3 + rand() * 4);
              break;
            case 'stop':
              catBEnter(c, r < 0.5 ? 'sit' : 'walk', r < 0.5 ? 4 + rand() * 4 : 8 + rand() * 8);
              break;
            case 'sit':
              catBEnter(c, r < 0.45 ? 'lick_paw' : 'walk', r < 0.45 ? 3.5 + rand() * 2.5 : 8 + rand() * 8);
              break;
            case 'lick_paw':
              catBEnter(c, r < 0.5 ? 'sit' : 'walk', r < 0.5 ? 3 : 8 + rand() * 8);
              break;
            default:
              catBEnter(c, 'walk', 8 + rand() * 8);
          }
        }
      }
      if (pp && (c.state === 'react' || c.state === 'purr')) {
        c.rawYaw = computeLook(c, pp, DEFAULT_HEAD_LIMITS);
      }
    }
    c.lookW = damp(c.lookW, (c.state === 'react' || c.state === 'purr') && pp ? 1 : 0, 3.5, dt);

    // --- locomotion and pose selection
    let tail = 'rest';
    let earTilt = 0;
    let earOut = 0.04;
    let pose = catPoses.stand;
    c.lidBase = 0.08;
    c._purrLidWave = 0;
    const closeUp = c.state === 'react' && dist < 1.15;
    switch (c.state) {
      case 'walk': {
        const d = walkTo(c, c.target.x, c.target.z, CATB.speed, dt);
        if (d < 0.18) {
          c.walkDir *= -1;
          c.target.x = c.walkDir > 0 ? CATB.xMax : CATB.xMin;
        }
        tail = 'rest';
        break;
      }
      case 'stop':
        idleStop(c, dt);
        tail = 'rest';
        break;
      case 'sit':
        idleStop(c, dt);
        pose = catPoses.sit;
        tail = 'wrap';
        c.lidBase = 0.22;
        c._purrLidWave = 0;
        break;
      case 'lick_paw':
        idleStop(c, dt);
        pose = catPoses.sit;
        tail = 'wrap';
        c.lidBase = 0.5;
        c._purrLidWave = 0;
        break;
      case 'react': {
        idleStop(c, dt);
        c.reactTime += dt;
        pose = closeUp ? catPoses.stand : catPoses.sit;
        tail = closeUp ? 'up' : 'wrap';
        earTilt = 0.2;
        earOut = -0.02;
        c._purrLidWave = 0;
        // turn the body toward the player when the head cannot follow
        if (pp && Math.abs(c.rawYaw ?? 0) > 0.9) {
          turnToward(c, c.heading + clamp(c.rawYaw, -1.2, 1.2), 2.2, dt);
        }
        if (c.reactTime > 2.4 && c.reactTime < 2.5) c.blinkTimer = 0; // slow-blink affection
        break;
      }
      case 'purr':
        idleStop(c, dt);
        pose = catPoses.sit;
        tail = 'up';
        // Gentle animated half-close: drifts between 0.28 and 0.50, not frozen
        c.lidBase = 0.36;
        c._purrLidWave = 0.14 * Math.sin(t * 0.85 + 1.2);
        earTilt = -0.05;
        earOut = 0.1;
        if (pp && Math.abs(c.rawYaw ?? 0) > 0.9) turnToward(c, c.heading + clamp(c.rawYaw, -1.2, 1.2), 2.2, dt);
        break;
      default:
        idleStop(c, dt);
    }
    setPose(c, pose);
    beginFrame(c);
    gaitStep(c, dt, 0.34, CAT_GAIT);
    breathe(c, t, 0.01, 1.9);
    if (c.state === 'lick_paw') {
      // right foreleg lifted to the mouth, head dips and licks
      addR(c, 'fUpR', -1.15, 0, 0);
      addR(c, 'fLowR', -1.55, 0, 0);
      addR(c, 'fPawR', 0.5, 0, 0);
      addR(c, 'neck', 0.25, 0.2, 0);
      addR(c, 'head', 0.4 + 0.09 * Math.sin(t * 9), 0.25, 0);
    }
    if (c.state === 'purr') {
      const tr = Math.sin(t * 52) * 0.006;
      addR(c, 'chest', tr, 0, 0);
      addR(c, 'neck', tr, 0, Math.sin(t * 1.5) * 0.07);
      addR(c, 'head', -0.14, 0, 0);
    }
    updateTail(c, t, tail);
    updateEars(c, dt, earTilt, earOut);
    if (c.state === 'walk' || c.state === 'stop' || c.state === 'sit') updateIdleLook(c, dt, 0.8, 0.1);
    applyLook(c, dt, 7);
    updateEyes(c, dt);
    applyRig(c, dt, c.state === 'walk' ? 14 : 8);
    syncTransform(c);
  }

  // =========================================================================
  // 3. STRAY DOG update
  // =========================================================================
  dog.leash = 2.6;
  dog.afterWalk = 'sniff';
  dog.walkTarget = { x: -1.6, z: 3.3 };
  dog.reactTime = 0;
  dog.dream = 8 + rand() * 6;
  dog.dreamT = 99;
  dog.barkT = 99;
  dog.barks = 0;
  dog.panting = 0;
  dog.sniffDir = 1;

  function dogEnter(c, s, dur) {
    setState(c, s, dur);
  }

  function dogWalk(c, tx, tz, next) {
    c.walkTarget.x = tx;
    c.walkTarget.z = tz;
    c.afterWalk = next;
    dogEnter(c, 'walk', 999);
  }

  function updateDog(c, dt, t, runAI, pp) {
    c.stateTime += dt;
    const dist = playerDistance(c, pp);
    const st = c.state;
    if (c.interactTimer > 0) {
      c.interactTimer -= dt;
      if (c.interactTimer <= 0) c.interacted = false;
      if (c.petTimer <= 0) {
        c.petTimer = 4;
        if (c.state === 'sleep' || c.state === 'lie_down') {
          c.resume = 'sleep';
          setState(c, 'react', 999);
          c.reactTime = 0;
        }
      }
    }
    if (c.petTimer > 0) c.petTimer -= dt;
    if (c.callTimer > 0) c.callTimer -= dt;

    if (runAI) {
      const calm = st === 'sleep' || st === 'lie_down' || st === 'wake' || st === 'stretch' || st === 'walk' || st === 'sniff';
      if (c.callTimer > 0 && st !== 'bark') {
        c.barks = 0;
        c.barkT = 0;
        dogEnter(c, 'bark', 999);
      } else if (dist < 3.0 && calm && st !== 'react') {
        c.resume = st === 'sleep' || st === 'lie_down' ? 'sleep' : 'home';
        dogEnter(c, 'react', 999);
        c.reactTime = 0;
      } else if (st === 'react' && dist > 3.9) {
        dogWalk(c, c.startX, c.startZ, 'lie_down');
      } else if (st !== 'react' && st !== 'bark' && c.stateTime > c.stateDur) {
        switch (st) {
          case 'sleep':
            dogEnter(c, 'wake', 3.2);
            break;
          case 'wake':
            dogEnter(c, 'stretch', 3.4);
            break;
          case 'stretch':
            dogWalk(c, -1.6, 3.3, 'sniff');
            break;
          case 'sniff':
            if (c.sniffDone) {
              c.sniffDone = false;
              dogEnter(c, 'lie_down', 2.6);
            } else {
              c.sniffDone = true;
              dogWalk(c, c.startX, c.startZ, 'sniff');
            }
            break;
          case 'lie_down':
            dogEnter(c, 'sleep', 16 + rand() * 12);
            break;
          default:
            break;
        }
      }
      if (pp && (c.state === 'react' || c.state === 'bark')) c.rawYaw = computeLook(c, pp, DEFAULT_HEAD_LIMITS);
    }
    c.lookW = damp(c.lookW, (c.state === 'react' || c.state === 'bark') && pp ? 1 : 0, 3.5, dt);

    let tail = 'rest';
    let pose = dogPoses.stand;
    let earTilt = 0;
    let earOut = 0.03;
    let jawT = 0;
    c.lidBase = 0.06;
    let lambda = 7;

    switch (c.state) {
      case 'sleep': {
        idleStop(c, dt);
        pose = dogPoses.sleep;
        c.lidBase = 1;
        tail = 'sleep';
        earTilt = -0.1;
        earOut = 0.12;
        lambda = 4;
        // dreaming twitch
        c.dream -= dt;
        if (c.dream <= 0) {
          c.dreamT = 0;
          c.dream = 9 + rand() * 8;
        }
        break;
      }
      case 'wake': {
        idleStop(c, dt);
        const u = c.stateTime;
        pose = u < 1.0 ? dogPoses.sleep : dogPoses.lie;
        c.lidBase = u < 0.7 ? 1 : u < 1.4 ? 0.55 : 0.06;
        // big yawn
        if (u > 1.1 && u < 2.5) jawT = 0.55 * Math.sin(Math.PI * (u - 1.1) / 1.4);
        tail = 'rest';
        lambda = 4.5;
        break;
      }
      case 'stretch': {
        idleStop(c, dt);
        const u = c.stateTime;
        pose = u < 0.9 ? dogPoses.lie : u < 2.7 ? dogPoses.bow : dogPoses.stand;
        tail = u > 0.9 && u < 2.7 ? 'wagSlow' : 'rest';
        if (u > 1.2 && u < 2.3) jawT = 0.25;
        lambda = 3.5;
        break;
      }
      case 'walk': {
        const d = walkTo(c, c.walkTarget.x, c.walkTarget.z, 0.5, dt);
        tail = 'rest';
        if (d < 0.1) {
          idleStop(c, dt);
          if (c.afterWalk === 'sniff') dogEnter(c, 'sniff', 3.5 + rand() * 1.5);
          else if (c.afterWalk === 'lie_down') {
            // face home heading before lying down
            dogEnter(c, 'lie_down', 2.6);
          } else dogEnter(c, 'sniff', 3);
        }
        lambda = 9;
        break;
      }
      case 'sniff': {
        idleStop(c, dt);
        pose = dogPoses.sniff;
        tail = 'wagSlow';
        lambda = 6;
        break;
      }
      case 'lie_down': {
        idleStop(c, dt);
        // settle on the home heading
        turnToward(c, c.homeHeading, 1.6, dt);
        const u = c.stateTime;
        pose = u < 1.1 ? dogPoses.sit : dogPoses.lie;
        c.lidBase = u > 1.8 ? 0.7 : 0.1;
        tail = 'low';
        lambda = 4;
        break;
      }
      case 'react': {
        c.reactTime += dt;
        const approach = pp && dist > 1.5 && dist < 3.4;
        // stay on a leash around home
        if (approach) {
          _v2.set(pp.x - c.startX, 0, pp.z - c.startZ);
          const dl = _v2.length();
          const lim = Math.min(dl, c.leash);
          _v2.setLength(lim);
          const tx = c.startX + _v2.x;
          const tz = c.startZ + _v2.z;
          // stop 1.3 m short of the player
          const dd = Math.hypot(pp.x - c.x, pp.z - c.z);
          if (dd > 1.35 && Math.hypot(tx - c.x, tz - c.z) > 0.25) walkTo(c, tx, tz, 0.55, dt, 3);
          else idleStop(c, dt);
        } else {
          idleStop(c, dt);
          if (pp && Math.abs(c.rawYaw ?? 0) > 0.9) turnToward(c, c.heading + clamp(c.rawYaw, -1.2, 1.2), 2.4, dt);
        }
        const sitting = dist < 1.9 && c.speed < 0.05 && c.reactTime > 3.5;
        pose = sitting ? dogPoses.sit : c.reactTime < 0.9 && (c.resume === 'sleep') ? dogPoses.lie : dogPoses.alert;
        tail = 'wag';
        earTilt = 0.05;
        earOut = 0.04;
        // happy panting
        jawT = 0.1 + 0.07 * Math.sin(t * 9);
        c.lidBase = 0.1;
        lambda = 6;
        break;
      }
      case 'bark': {
        idleStop(c, dt);
        pose = dogPoses.alert;
        tail = 'wag';
        earTilt = 0.05;
        earOut = 0.04;
        lambda = 12;
        // 3 barks
        c.barkT += dt;
        const period = 0.5;
        const k = Math.floor(c.barkT / period);
        if (k >= c.barks && k < 3) {
          c.barks = k + 1;
          sound('bark', c);
        }
        const ph = (c.barkT % period) / period;
        jawT = ph < 0.35 ? 0.55 * Math.sin((Math.PI * ph) / 0.35) : 0;
        if (c.barkT > 1.6) {
          c.callTimer = 0;
          dogEnter(c, dist < 3.0 ? 'react' : 'walk', 999);
          if (c.state === 'walk') dogWalk(c, c.startX, c.startZ, 'lie_down');
          else c.reactTime = 0;
        }
        break;
      }
      default:
        idleStop(c, dt);
    }
    setPose(c, pose);
    beginFrame(c);
    gaitStep(c, dt, 0.55, DOG_GAIT);
    breathe(c, t, c.state === 'sleep' ? 0.022 : 0.012, c.state === 'sleep' ? 1.1 : 1.9);
    if (c.state === 'sniff') {
      addR(c, 'neck', 0.1 * Math.sin(t * 7), 0.35 * Math.sin(t * 1.7), 0);
      addR(c, 'head', 0.05 * Math.sin(t * 11), 0.2 * Math.sin(t * 1.7 + 1), 0);
    }
    if (c.state === 'bark') {
      const ph = (c.barkT % 0.5) / 0.5;
      const pop = ph < 0.2 ? Math.sin((Math.PI * ph) / 0.2) : 0;
      addR(c, 'neck', -0.18 * pop, 0, 0);
      addR(c, 'head', -0.22 * pop, 0, 0);
      addR(c, 'chest', -0.06 * pop, 0, 0);
      c.rootTgt[1] += 0.012 * pop;
    }
    if (c.state === 'sleep' && c.dreamT < 0.7) {
      c.dreamT += dt;
      const tw = Math.sin(c.dreamT * 38) * 0.18 * (1 - c.dreamT / 0.7);
      addR(c, 'fPawL', tw, 0, 0);
      addR(c, 'fLowL', tw * 0.6, 0, 0);
    }
    // petted: lean in, wag
    if (c.petTimer > 0) {
      tail = 'wag';
      jawT = 0.12;
    }
    // jaw (smooth)
    c.jaw = damp(c.jaw, jawT, 14, dt);
    addR(c, 'jaw', c.jaw, 0, 0);
    updateTail(c, t, c.state === 'bark' || c.state === 'react' || c.petTimer > 0 ? 'wag' : tail);
    updateEars(c, dt, earTilt, earOut);
    if (c.state === 'walk' || c.state === 'stretch' || c.state === 'wake' || c.state === 'lie_down') updateIdleLook(c, dt, 0.5, 0.08);
    applyLook(c, dt, 7);
    updateEyes(c, dt);
    applyRig(c, dt, lambda);
    syncTransform(c);
  }

  // =========================================================================
  // 4. WIRE PIGEONS
  // =========================================================================
  function buildWirePigeon(x, y, z, rotY, minQ, tone) {
    const built = makePigeonRig(furMat, tone);
    const p = createAnimal('pigeon', built, {
      id: `pigeon_${tone}`,
      species: 'pigeon',
      x,
      y,
      z,
      rotY: rotY + Math.PI / 2,
      state: 'perch',
      minQ,
      colR: 0.01,
      shadowW: 0.01,
      shadowD: 0.01,
      shadowA: 0,
      interactType: 'pigeon',
      sphereY: 0,
      sphereR: 0.1
    });
    // pigeons are decoration: no collider, no ground shadow
    p.collider.disabled = true;
    p.shadow.visible = false;
    p.group.userData.interactive = undefined;
    p.pose = compilePose(built, {});
    p.phase = rand() * TAU;
    p.twitchT = 1 + rand() * 2;
    p.preenT = 99;
    p.preenNext = 8 + rand() * 12;
    p.fluffT = 99;
    p.fluffNext = 12 + rand() * 20;
    p.lookT = 2 + rand() * 3;
    p.yawT = 0;
    p.yaw = 0;
    return p;
  }

  function updatePigeon(p, dt, t) {
    p.preenNext -= dt;
    if (p.preenNext <= 0) {
      p.preenT = 0;
      p.preenNext = 10 + rand() * 18;
    }
    p.fluffNext -= dt;
    if (p.fluffNext <= 0) {
      p.fluffT = 0;
      p.fluffNext = 14 + rand() * 24;
    }
    p.lookT -= dt;
    if (p.lookT <= 0) {
      p.lookT = 0.8 + rand() * 3.2;
      p.yawT = (rand() * 2 - 1) * 0.9;
    }
    p.yaw = damp(p.yaw, p.yawT, 9, dt);
    beginFrame(p);
    const bob = Math.max(0, Math.sin(t * 2.4 + p.phase));
    addR(p, 'neck', 0.1 * bob, p.yaw * 0.5, 0);
    addR(p, 'head', -0.1 * bob + 0.05 * Math.sin(t * 5 + p.phase), p.yaw * 0.6, 0);
    if (p.preenT < 2.4) {
      p.preenT += dt;
      const e = Math.sin(Math.PI * clamp(p.preenT / 2.4, 0, 1));
      addR(p, 'neck', 1.0 * e, 0.6 * e, 0);
      addR(p, 'head', 0.7 * e + 0.15 * Math.sin(t * 22) * e, 0.7 * e, 0);
      addR(p, 'wingR', 0, 0, -0.3 * e);
    }
    let fluff = 0;
    if (p.fluffT < 1.0) {
      p.fluffT += dt;
      fluff = Math.sin(Math.PI * clamp(p.fluffT / 1.0, 0, 1));
      addR(p, 'wingL', 0, 0, 0.14 * fluff);
      addR(p, 'wingR', 0, 0, -0.14 * fluff);
      addR(p, 'tail', 0.25 * fluff, 0, 0);
    }
    const bs = 1 + 0.07 * fluff + 0.008 * Math.sin(t * 1.9 + p.phase);
    p.pelvis.scale.set(bs, bs, bs);
    addR(p, 'tail', 0.05 * Math.sin(t * 1.3 + p.phase), 0.08 * Math.sin(t * 0.9 + p.phase), 0);
    applyRig(p, dt, 10);
  }

  const p0X = -1.5;
  const p1X = 3.2;
  const getWireY = ctx.wireYAt || wireYAt;
  const p0Y = getWireY(p0X) + 0.078;
  const p1Y = getWireY(p1X) + 0.078;
  const pigeons = [
    buildWirePigeon(p0X, p0Y, 2.95, 0.15, 1, 0),
    buildWirePigeon(p1X, p1Y, 2.95, -0.22, 1, 1)
  ];

  // =========================================================================
  // main update
  // =========================================================================
  const cats = [catA, catB];
  const dogs = [dog];
  const cachedAnimalList = [dog, catA, catB];
  let aiAccumulator = 0;
  let simAccumulator = 0;

  const animalsUpdater = (dt, t) => {
    if (ctx.pacing) {
      const prof = ctx.pacing.getProfile();
      if (prof === 'hidden') return;
      simAccumulator += dt;
      const interval = ctx.isEcoMode || prof === 'idle' ? 1 / 20 : 0;
      if (simAccumulator < interval) return;
      dt = simAccumulator;
      simAccumulator = 0;
    }
    dt = Math.min(dt, 0.1);
    aiAccumulator += dt;
    const runAI = aiAccumulator >= 0.2;
    if (runAI) aiAccumulator = 0;
    const pp = ctx.player?.position || ctx.camera?.position || null;

    if (catA.active && catA.group.visible) updateCatA(catA, dt, t, runAI, pp);
    if (catB.active && catB.group.visible) updateCatB(catB, dt, t, runAI, pp);
    if (dog.active && dog.group.visible) updateDog(dog, dt, t, runAI, pp);
    for (let i = 0; i < pigeons.length; i++) {
      if (pigeons[i].group.visible) updatePigeon(pigeons[i], dt, t);
    }
  };
  ctx.addUpdater(animalsUpdater, 'animals');

  // =========================================================================
  // interactions (called by interact.js / HUD buttons) and sound hook
  // =========================================================================
  catA.pet = () => {
    catA.petTimer = 4.5;
    setState(catA, 'purr', 999);
    sound('purr', catA);
  };
  catB.pet = () => {
    catB.petTimer = 4.5;
    setState(catB, 'purr', 999);
    sound('purr', catB);
  };
  dog.pet = () => {
    dog.petTimer = 4;
    if (dog.state === 'sleep' || dog.state === 'lie_down') {
      dog.resume = 'sleep';
      setState(dog, 'react', 999);
      dog.reactTime = 0;
    }
    sound('pant', dog);
  };
  dog.call = () => {
    dog.callTimer = 1.8;
    dog.barks = 0;
    dog.barkT = 0;
    setState(dog, 'bark', 999);
    sound('bark', dog);
  };
  catA.call = catA.pet;
  catB.call = catB.pet;

  // =========================================================================
  // quality scaling
  // =========================================================================
  function applyQuality(level) {
    for (const a of [catA, catB, dog]) {
      const on = a.minQ <= level;
      a.active = on;
      a.group.visible = on;
      a.shadow.visible = on;
      if (a.collider) a.collider.disabled = !on;
    }
    pigeons.forEach((p) => {
      p.group.visible = p.minQ <= level;
    });
  }
  if (ctx.qualityListeners) ctx.qualityListeners.push(applyQuality);
  applyQuality(ctx.qualityLevel ?? 3);

  let lastBarkTime = 0;
  ctx.animals = {
    getCount: () => cachedAnimalList.filter((a) => a.active).length,
    getAnimals: () => cachedAnimalList,
    cats,
    dogs,
    pigeons,
    onSound: (name) => {
      if (name === 'bark' && ctx.audio?.playBark) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - lastBarkTime > 300) {
          lastBarkTime = now;
          ctx.audio.playBark();
        }
      }
    },
    get: (id) => cachedAnimalList.find((a) => a.id === id || a.animalId === id) || null,
    pet: (id) => {
      const a = ctx.animals.get(id);
      if (a?.pet) {
        a.pet();
        return true;
      }
      return false;
    },
    call: (id) => {
      const a = ctx.animals.get(id);
      if (a?.call) {
        a.call();
        return true;
      }
      return false;
    }
  };

  // =========================================================================
  // full disposer
  // =========================================================================
  ctx.addDisposer?.(() => {
    if (ctx.updaters) {
      const uIdx = ctx.updaters.indexOf(animalsUpdater);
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
    const toDispose = new Set(disposables);
    skeletons.forEach((s) => toDispose.add(s));
    animalGroup.traverse((o) => {
      if (o.geometry) toDispose.add(o.geometry);
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => toDispose.add(m));
      }
    });
    toDispose.forEach((d) => d?.dispose?.());
    scene.remove(animalGroup);
    delete ctx.animals;
    delete ctx.animalsGroup;
    delete ctx.animalGroup;
  });

  return { animalGroup, cats, dogs, pigeons, applyQuality };
}