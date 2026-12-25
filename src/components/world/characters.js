import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { createCookieBiscuit, GIRL_STOOL_Z, BOY_STOOL_Z } from './shop.js';
import { makeContactShadowTexture } from './textures.js';

// ============================================================================
// characters.js : stylized "cute rounded" couple (boy, girl) + barista
// Exports kept: setupCharacters(ctx) -> { girl, boy, barista, createDetailedSeatedPerson }
// Person objects keep: pGroup, rightArmPivot, headGroup (+ upperBody, heldBlock, eyes)
// ============================================================================

const D2R = Math.PI / 180;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const HEAD_Y = 1.02; // head is a slightly tall ellipsoid
const FACE_W = 1.7; // face decal horizontal coverage (rad)
const FACE_T0 = 0.3 * Math.PI; // face decal theta start
const FACE_TL = 0.52 * Math.PI; // face decal theta length

// ---------------------------------------------------------------------------
// geometry helpers (setup-time only, allocation is fine here)
// ---------------------------------------------------------------------------
function prepGeo(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  if (ng !== g) g.dispose();
  for (const k of Object.keys(ng.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') ng.deleteAttribute(k);
  }
  if (!ng.attributes.uv) {
    ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
  }
  if (!ng.attributes.normal) ng.computeVertexNormals();
  return ng;
}

function mergeGeos(list) {
  const prepped = list.map(prepGeo);
  if (prepped.length === 1) return prepped[0];
  const out = BufferGeometryUtils.mergeGeometries(prepped, false);
  prepped.forEach((g) => g.dispose());
  return out;
}

function ellipsoid(cx, cy, cz, rx, ry, rz, ws = 14, hs = 10, euler = null) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const q = euler ? new THREE.Quaternion().setFromEuler(euler) : new THREE.Quaternion();
  g.applyMatrix4(new THREE.Matrix4().compose(V(cx, cy, cz), q, V(rx, ry, rz)));
  return g;
}

// tapered capsule between two points
function limb(a, b, ra, rb, radial = 8) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const cyl = new THREE.CylinderGeometry(rb, ra, len, radial, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir.clone().normalize());
  cyl.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
  const s0 = new THREE.SphereGeometry(ra, radial, Math.max(4, Math.min(7, radial - 1)));
  s0.translate(a.x, a.y, a.z);
  const s1 = new THREE.SphereGeometry(rb, radial, Math.max(4, Math.min(7, radial - 1)));
  s1.translate(b.x, b.y, b.z);
  return mergeGeos([cyl, s0, s1]);
}

// thin box between two points
function bar(p0, p1, tw, th) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const g = new THREE.BoxGeometry(tw, th, dir.length());
  const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, dir.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(p0.clone().add(p1).multiplyScalar(0.5), q, V(1, 1, 1)));
  return g;
}

// ring (torus) around an axis direction at a point
function ring(center, axisDir, radius, tube, ws = 8, seg = 20, squash = 1) {
  const g = new THREE.TorusGeometry(radius, tube, ws, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, axisDir.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(center, q, V(1, squash, 1)));
  return g;
}

// smooth tapered hair lock: tube along a wavy curve, rounded tip
function lock(points, r0, r1, wave = null) {
  const base = new THREE.CatmullRomCurve3(points);
  const SAMPLES = 14;
  const pts = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const p = base.getPoint(t);
    if (wave) {
      const off = wave.amp * Math.sin(t * wave.freq * Math.PI * 2 + (wave.phase || 0)) * (0.3 + 0.7 * t);
      p.addScaledVector(wave.axis, off);
    }
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const TUBE = 12;
  const RAD = 7;
  const tube = new THREE.TubeGeometry(curve, TUBE, 1, RAD, false);
  const pos = tube.attributes.position;
  for (let i = 0; i <= TUBE; i++) {
    const t = i / TUBE;
    const c = curve.getPointAt(t);
    const r = (r0 + (r1 - r0) * t) * (1 + 0.07 * Math.sin(t * 9 + (wave ? wave.phase || 0 : 0)));
    for (let j = 0; j <= RAD; j++) {
      const k = i * (RAD + 1) + j;
      pos.setXYZ(
        k,
        c.x + (pos.getX(k) - c.x) * r,
        c.y + (pos.getY(k) - c.y) * r,
        c.z + (pos.getZ(k) - c.z) * r
      );
    }
  }
  pos.needsUpdate = true;
  const endP = curve.getPointAt(1);
  const tip = new THREE.SphereGeometry(1, 8, 6);
  tip.applyMatrix4(new THREE.Matrix4().compose(endP, new THREE.Quaternion(), V(r1, r1 * 1.15, r1)));
  return mergeGeos([tube, tip]);
}

function roundedRectPath(PathClass, w, h, r) {
  const s = new PathClass();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// point on the head surface from yaw / pitch (degrees)
function facePoint(R, yawDeg, pitchDeg, rScale = 1) {
  const yaw = yawDeg * D2R;
  const pitch = pitchDeg * D2R;
  const cp = Math.cos(pitch);
  return V(
    R * rScale * Math.sin(yaw) * cp,
    R * HEAD_Y * rScale * Math.sin(pitch),
    R * rScale * Math.cos(yaw) * cp
  );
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

// torso lathe: radii sampled every 0.05 from y=0 to y=0.50, front at u=0.5, seam at back
function torsoGeo(radii, xs, zs) {
  const pts = radii.map((r, i) => new THREE.Vector2(r, i * 0.05));
  const g = new THREE.LatheGeometry(pts, 28);
  g.rotateY(Math.PI);
  g.scale(xs, 1, zs);
  return g;
}

// hand: origin at wrist, +z along fingers, palm down; side = +1/-1 for thumb side
function handGeo(side, scale = 1, grip = 'open') {
  const parts = [];
  parts.push(ellipsoid(0, 0, 0.026, 0.031, 0.015, 0.036, 12, 8));

  if (grip === 'block') {
    // 4 fingers curled over top and front of Jenga block with fingertip pads
    for (let i = 0; i < 4; i++) {
      const fx = -0.0215 + i * 0.0143;
      const len = i === 1 || i === 2 ? 1.05 : 0.92;
      const k1 = V(fx, 0.004, 0.048);
      const k2 = V(fx, 0.006, 0.048 + 0.020 * len);
      const k3 = V(fx, -0.014, 0.048 + 0.032 * len);
      const k4 = V(fx, -0.022, 0.048 + 0.024 * len);
      parts.push(limb(k1, k2, 0.0078, 0.0070, 5));
      parts.push(limb(k2, k3, 0.0070, 0.0064, 5));
      parts.push(limb(k3, k4, 0.0064, 0.0058, 5));
      parts.push(ellipsoid(k4.x, k4.y, k4.z, 0.0060, 0.0060, 0.0060, 6, 6));
    }
    // Thumb clamping underside/side of block
    const t0 = V(side * 0.028, -0.004, 0.018);
    const t1 = V(side * 0.024, -0.020, 0.046);
    const t2 = V(side * 0.014, -0.020, 0.064);
    parts.push(limb(t0, t1, 0.0095, 0.0082, 5));
    parts.push(limb(t1, t2, 0.0082, 0.0072, 5));
    parts.push(ellipsoid(t2.x, t2.y, t2.z, 0.0072, 0.0072, 0.0072, 6, 6));
  } else if (grip === 'cookie') {
    for (let i = 0; i < 4; i++) {
      const fx = -0.0215 + i * 0.0143;
      const isPinch = (side < 0) ? (i >= 2) : (i <= 1);
      if (isPinch) {
        // Index and middle fingers gracefully curled over the top rim of cookie
        const k1 = V(fx, 0.004, 0.048);
        const k2 = V(fx, 0.008, 0.062);
        const k3 = V(fx, -0.002, 0.072);
        parts.push(limb(k1, k2, 0.0072, 0.0064, 5));
        parts.push(limb(k2, k3, 0.0064, 0.0056, 5));
        parts.push(ellipsoid(k3.x, k3.y, k3.z, 0.0056, 0.0056, 0.0056, 6, 6));
      } else {
        // Ring and pinky fingers relaxed and curled inward toward palm
        const k1 = V(fx, 0.0, 0.046);
        const k2 = V(fx, -0.014, 0.052);
        const k3 = V(fx, -0.018, 0.042);
        parts.push(limb(k1, k2, 0.0068, 0.0058, 5));
        parts.push(limb(k2, k3, 0.0058, 0.0050, 5));
        parts.push(ellipsoid(k3.x, k3.y, k3.z, 0.0050, 0.0050, 0.0050, 6, 6));
      }
    }
    // Thumb supporting bottom rim of cookie
    const t0 = V(side * 0.026, -0.004, 0.018);
    const t1 = V(side * 0.018, -0.016, 0.044);
    const t2 = V(side * 0.008, -0.018, 0.060);
    parts.push(limb(t0, t1, 0.0088, 0.0075, 5));
    parts.push(limb(t1, t2, 0.0075, 0.0065, 5));
    parts.push(ellipsoid(t2.x, t2.y, t2.z, 0.0065, 0.0065, 0.0065, 6, 6));
  } else {
    for (let i = 0; i < 4; i++) {
      const fx = -0.0215 + i * 0.0143;
      const len = i === 1 || i === 2 ? 1.08 : 0.95;
      parts.push(limb(V(fx, 0.001, 0.055), V(fx, -0.004, 0.055 + 0.04 * len), 0.0078, 0.0068, 5));
      parts.push(limb(V(fx, -0.004, 0.055 + 0.04 * len), V(fx, -0.02, 0.055 + 0.058 * len), 0.0068, 0.006, 5));
    }
    parts.push(limb(V(side * 0.028, -0.002, 0.012), V(side * 0.04, -0.01, 0.058), 0.0095, 0.0078, 5));
  }

  const g = mergeGeos(parts);
  if (scale !== 1) g.scale(scale, scale, scale);
  return g;
}

// ---------------------------------------------------------------------------
// canvas painting (every painter is wrapped, so a missing 2d feature never throws)
// ---------------------------------------------------------------------------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function paint(canvas, fn) {
  try {
    const g = canvas.getContext('2d');
    fn(g, canvas.width, canvas.height);
  } catch {
    // texture stays blank in limited environments (tests); browsers paint fine
  }
  return canvas;
}

const faceXY = (S, yawDeg, pitchDeg) => [
  (0.5 + (yawDeg * D2R) / FACE_W) * S,
  (((Math.PI / 2 - pitchDeg * D2R) - FACE_T0) / FACE_TL) * S
];

function paintFace(canvas, o) {
  const S = canvas.width;
  paint(canvas, (g) => {
    g.clearRect(0, 0, S, S);
    const P = (yaw, pitch) => faceXY(S, yaw, pitch);
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // blush
    for (const side of [-1, 1]) {
      const [bx, by] = P(side * 25, -12);
      const gr = g.createRadialGradient(bx, by, 2, bx, by, 46);
      gr.addColorStop(0, `rgba(${o.blush},${o.blushA})`);
      gr.addColorStop(1, `rgba(${o.blush},0)`);
      g.fillStyle = gr;
      g.beginPath();
      g.arc(bx, by, 46, 0, Math.PI * 2);
      g.fill();
    }

    // shaved-beard shadow + stubble
    if (o.stubble > 0) {
      const [cx, cy] = P(0, -38);
      const gr = g.createRadialGradient(cx, cy, 10, cx, cy, 170);
      gr.addColorStop(0, `rgba(36,26,22,${0.2 * o.stubble})`);
      gr.addColorStop(1, 'rgba(36,26,22,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, cy, 170, 0, Math.PI * 2);
      g.fill();
      const rnd = mulberry32(o.seed);
      for (let i = 0; i < 2600 * o.stubble; i++) {
        const yaw = (rnd() * 2 - 1) * 58;
        const pitch = -6 - rnd() * 50;
        const jaw = pitch < -22 || (pitch < -10 && Math.abs(yaw) > 28);
        const stache = pitch < -12 && pitch > -22 && Math.abs(yaw) < 20;
        const mouth = Math.abs(yaw) < 12 && pitch < -20 && pitch > -34;
        if ((!jaw && !stache) || mouth) continue;
        const [x, y] = P(yaw, pitch);
        g.fillStyle = `rgba(22,16,13,${0.28 + rnd() * 0.32})`;
        g.fillRect(x, y, 1.6, 1.6);
      }
    }

    // nose shading + nostrils
    {
      const [nx, ny] = P(0, -6);
      const gr = g.createRadialGradient(nx, ny, 2, nx, ny, 30);
      gr.addColorStop(0, 'rgba(120,66,40,0.22)');
      gr.addColorStop(1, 'rgba(120,66,40,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(nx, ny, 30, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(70,34,22,0.55)';
      for (const side of [-1, 1]) {
        const [x, y] = P(side * 3.6, -10);
        g.beginPath();
        g.ellipse(x, y, 4.5, 2.8, 0, 0, Math.PI * 2);
        g.fill();
      }
    }

    // eyebrows
    g.strokeStyle = o.browColor;
    g.lineWidth = o.browW;
    for (const side of [-1, 1]) {
      const a = P(side * 9, o.browY - 1.5);
      const c = P(side * 21, o.browY + o.browArch);
      const b = P(side * 34, o.browY - 2.5);
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.quadraticCurveTo(c[0], c[1], b[0], b[1]);
      g.stroke();
    }

    // upper lash lines
    g.strokeStyle = o.lashColor;
    g.lineWidth = o.lashW;
    for (const side of [-1, 1]) {
      const a = P(side * 10.5, 9.8);
      const c = P(side * 20, 13.6);
      const b = P(side * 30.5, 9.2);
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.quadraticCurveTo(c[0], c[1], b[0], b[1]);
      g.stroke();
      if (o.flick) {
        const f = P(side * 34, 11);
        g.lineWidth = o.lashW * 0.7;
        g.beginPath();
        g.moveTo(b[0], b[1]);
        g.lineTo(f[0], f[1]);
        g.stroke();
        g.lineWidth = o.lashW;
      }
    }

    // mouth
    if (o.lips) {
      const l = P(-10.5, -24);
      const r = P(10.5, -23.4);
      const top = P(0, -27.2);
      const bot = P(0, -33);
      g.fillStyle = o.lips;
      g.beginPath();
      g.moveTo(l[0], l[1]);
      g.quadraticCurveTo(top[0], top[1], r[0], r[1]);
      g.quadraticCurveTo(bot[0], bot[1], l[0], l[1]);
      g.fill();
      g.strokeStyle = o.mouthLine;
      g.lineWidth = 3.2;
      const m = P(0, -26.2);
      g.beginPath();
      g.moveTo(l[0], l[1]);
      g.quadraticCurveTo(m[0], m[1], r[0], r[1]);
      g.stroke();
    } else {
      g.strokeStyle = o.mouthLine;
      g.lineWidth = 6;
      const l = P(-9.5, -24.5);
      const r = P(10, -23.2);
      const c = P(0, -31);
      g.beginPath();
      g.moveTo(l[0], l[1]);
      g.quadraticCurveTo(c[0], c[1], r[0], r[1]);
      g.stroke();
    }

    // eyeshadow / lid warmth
    if (o.lid) {
      for (const side of [-1, 1]) {
        const [x, y] = P(side * 20, 12);
        const gr = g.createRadialGradient(x, y, 2, x, y, 34);
        gr.addColorStop(0, `rgba(${o.lid},0.3)`);
        gr.addColorStop(1, `rgba(${o.lid},0)`);
        g.fillStyle = gr;
        g.beginPath();
        g.arc(x, y, 34, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  return canvas;
}

function paintIris(canvas, dark, mid, light) {
  const S = canvas.width;
  const c = S / 2;
  paint(canvas, (g) => {
    g.clearRect(0, 0, S, S);
    g.fillStyle = dark;
    g.beginPath();
    g.arc(c, c, c - 1, 0, Math.PI * 2);
    g.fill();
    const gr = g.createRadialGradient(c, c * 1.1, 6, c, c, c * 0.92);
    gr.addColorStop(0, light);
    gr.addColorStop(0.55, mid);
    gr.addColorStop(1, dark);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(c, c, c * 0.9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#050403';
    g.beginPath();
    g.arc(c, c, c * 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.arc(c - S * 0.16, c - S * 0.18, S * 0.1, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath();
    g.arc(c + S * 0.14, c + S * 0.16, S * 0.045, 0, Math.PI * 2);
    g.fill();
  });
  return canvas;
}

function paintDaisyTop(canvas) {
  paint(canvas, (g, W, H) => {
    g.fillStyle = '#f2a0c0';
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let x = 0; x < W; x += 14) g.fillRect(x, 0, 6, H);
    const rnd = mulberry32(77);
    const daisy = (x, y, s, rot) => {
      g.fillStyle = '#fff7fa';
      for (let k = 0; k < 8; k++) {
        const a = rot + (k / 8) * Math.PI * 2;
        g.beginPath();
        g.ellipse(x + Math.cos(a) * s * 0.62, y + Math.sin(a) * s * 0.62, s * 0.42, s * 0.2, a, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#ffd24d';
      g.beginPath();
      g.arc(x, y, s * 0.3, 0, Math.PI * 2);
      g.fill();
    };
    for (let i = 0; i < 150; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      const s = 12 + rnd() * 9;
      const rot = rnd() * 3;
      daisy(x, y, s, rot);
      if (x < 30) daisy(x + W, y, s, rot);
      if (x > W - 30) daisy(x - W, y, s, rot);
    }
    g.fillStyle = '#d6467f';
    for (let i = 0; i < 220; i++) {
      g.beginPath();
      g.arc(rnd() * W, rnd() * H, 2.6, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#7fbf7a';
    for (let i = 0; i < 90; i++) {
      g.beginPath();
      g.ellipse(rnd() * W, rnd() * H, 7, 3, rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
  return canvas;
}

function paintDenim(canvas) {
  paint(canvas, (g, W, H) => {
    g.fillStyle = '#1c2029';
    g.fillRect(0, 0, W, H);
    const rnd = mulberry32(5);
    for (let i = 0; i < 3200; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      g.strokeStyle = `rgba(${70 + rnd() * 30},${84 + rnd() * 30},${112 + rnd() * 30},0.12)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 4, y + 4);
      g.stroke();
    }
  });
  return canvas;
}

function paintBaristaTee(canvas) {
  paint(canvas, (g, W, H) => {
    g.fillStyle = '#17181c';
    g.fillRect(0, 0, W, H);
    const rnd = mulberry32(11);
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = `rgba(255,255,255,${0.02 + rnd() * 0.03})`;
      g.fillRect(rnd() * W, rnd() * H, 2, 1);
    }
    // front logo (front = u 0.5), torso is stretched ~1.2 wide so petals are drawn narrower
    const cx = W * 0.5;
    const cy = H * 0.37;
    const cols = ['#f97316', '#84cc16', '#06b6d4', '#eab308'];
    g.lineWidth = 6;
    for (let i = 0; i < 4; i++) {
      g.strokeStyle = cols[i];
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * 20, cy + Math.sin(a) * 22, 15, 27, a + Math.PI / 2, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#f8fafc';
    g.font = 'bold 50px sans-serif';
    g.textAlign = 'center';
    g.fillText('tribal', cx, cy + 90);
  });
  return canvas;
}

// ---------------------------------------------------------------------------
// setup
// ---------------------------------------------------------------------------
export function setupCharacters(ctx) {
  const { scene } = ctx;

  const charactersGroup = new THREE.Group();
  charactersGroup.name = 'charactersGroup';
  charactersGroup.userData.excludeFromMerge = true;
  charactersGroup.position.set(0, 0, -2.25);
  scene.add(charactersGroup);
  ctx.charactersGroup = charactersGroup;

  const blockGeo = ctx.blockGeo || new THREE.BoxGeometry(0.048, 0.024, 0.14);
  const jengaMat = ctx.jengaMat || new THREE.MeshStandardMaterial({ color: 0xeab676, roughness: 0.42 });

  const track = { geometries: [], materials: [], textures: [] };
  const reg = (m) => {
    track.materials.push(m);
    return m;
  };
  const maxAniso = () => ctx.renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
  function canvasTex(canvas, repeat = null, aniso = 4) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(aniso, maxAniso());
    if (repeat) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat[0], repeat[1]);
    }
    track.textures.push(t);
    return t;
  }

  // A5: contact shadow blob under characters
  const personShadowGeo = new THREE.PlaneGeometry(0.55, 0.55);
  const personShadowMat = new THREE.MeshBasicMaterial({
    map: makeContactShadowTexture(),
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });

  // shared materials ---------------------------------------------------------
  const frameMat = reg(new THREE.MeshStandardMaterial({ color: 0x0d0f14, metalness: 0.55, roughness: 0.22 }));
  const lensMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xcfe4ff,
      transparent: true,
      opacity: 0.26,
      roughness: 0.04,
      metalness: 0.1,
      depthWrite: false
    })
  );
  const silverMat = reg(new THREE.MeshStandardMaterial({ color: 0xcdd3dc, metalness: 0.85, roughness: 0.28 }));
  const goldMat = reg(
    new THREE.MeshStandardMaterial({
      color: 0xe8b84a,
      metalness: 0.9,
      roughness: 0.26,
      emissive: 0x3d2a00,
      emissiveIntensity: 0.5
    })
  );
  const scleraMat = reg(new THREE.MeshBasicMaterial({ color: 0xf8f3ec }));

  // region helper: collect geometries by material, merge into few meshes ------
  function makeRegion(group) {
    const map = new Map();
    return {
      group,
      add(material, geo, cast = false) {
        const key = `${material.uuid}${cast ? 'c' : 'n'}`;
        if (!map.has(key)) map.set(key, { material, cast, geos: [] });
        map.get(key).geos.push(geo);
      },
      build() {
        map.forEach(({ material, cast, geos }) => {
          const merged = mergeGeos(geos);
          track.geometries.push(merged);
          const mesh = new THREE.Mesh(merged, material);
          mesh.castShadow = cast;
          group.add(mesh);
        });
        map.clear();
      }
    };
  }

  // ==========================================================================
  // generic person builder
  // ==========================================================================
  function createPerson(spec) {
    const { kind } = spec;
    const isGirl = kind === 'girl';
    const isBoy = kind === 'boy';
    const isBarista = kind === 'barista';
    const seated = !isBarista;
    const R = spec.headR;
    const s = spec.upperScale;
    const hipY = seated ? 0.58 : 0.95;

    const pGroup = new THREE.Group();
    pGroup.name = `person_${kind}`;
    pGroup.position.set(spec.x, 0, spec.z);
    pGroup.rotation.y = spec.rotY;

    const shadow = new THREE.Mesh(personShadowGeo, personShadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.005, seated ? 0.1 : 0);
    pGroup.add(shadow);

    // ---- materials ----
    const skinMat = reg(
      new THREE.MeshStandardMaterial({
        color: spec.skin,
        roughness: 0.5,
        emissive: spec.skin,
        emissiveIntensity: 0.1
      })
    );

    let topMat;
    let sleeveMat;
    let legMat;
    let hairMat;
    let hairHiMat = null;
    let shoeMat = null;
    let soleMat = null;
    let bootMat = null;
    let skirtMat = null;

    if (isBoy) {
      topMat = reg(new THREE.MeshStandardMaterial({ color: 0xf3f2ee, roughness: 0.85, side: THREE.DoubleSide }));
      sleeveMat = topMat;
      legMat = reg(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: canvasTex(paintDenim(makeCanvas(256, 256)), [3, 3]),
          roughness: 0.86
        })
      );
      hairMat = reg(new THREE.MeshStandardMaterial({ color: 0x251a14, roughness: 0.5, metalness: 0.04 }));
      shoeMat = reg(new THREE.MeshStandardMaterial({ color: 0xf6f6f3, roughness: 0.55 }));
      soleMat = reg(new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.8 }));
    } else if (isGirl) {
      topMat = reg(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: canvasTex(paintDaisyTop(makeCanvas(1024, 512)), null, 8),
          roughness: 0.72
        })
      );
      sleeveMat = reg(new THREE.MeshStandardMaterial({ color: 0xf2a0c0, roughness: 0.72, side: THREE.DoubleSide }));
      legMat = skinMat;
      hairMat = reg(new THREE.MeshStandardMaterial({ color: 0x3c2518, roughness: 0.45, metalness: 0.06 }));
      hairHiMat = reg(new THREE.MeshStandardMaterial({ color: 0x7d5232, roughness: 0.42, metalness: 0.05 }));
      skirtMat = reg(new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.84 }));
      bootMat = reg(new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.32, metalness: 0.12 }));
    } else {
      topMat = reg(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: canvasTex(paintBaristaTee(makeCanvas(1024, 512)), null, 8),
          roughness: 0.85
        })
      );
      sleeveMat = reg(new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.85, side: THREE.DoubleSide }));
      legMat = reg(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.82 }));
      hairMat = reg(new THREE.MeshStandardMaterial({ color: 0x0f0d0c, roughness: 0.5 }));
      shoeMat = reg(new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.6 }));
      soleMat = reg(new THREE.MeshStandardMaterial({ color: 0x2b2d33, roughness: 0.8 }));
    }

    // ---- hierarchy ----
    const legsGroup = new THREE.Group();
    pGroup.add(legsGroup);
    const upperBody = new THREE.Group();
    upperBody.position.y = hipY;
    upperBody.scale.setScalar(s);
    pGroup.add(upperBody);
    const chestGroup = new THREE.Group();
    upperBody.add(chestGroup);
    const leftArmGroup = new THREE.Group();
    upperBody.add(leftArmGroup);
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.56, 0.005);
    upperBody.add(headGroup);
    const headCore = new THREE.Group();
    headCore.position.set(0, 0.165, 0.012);
    headGroup.add(headCore);
    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(spec.shoulderX, 0.425, 0.01);
    upperBody.add(rightArmPivot);

    const rLegs = makeRegion(legsGroup);
    const rChest = makeRegion(chestGroup);
    const rLeft = makeRegion(leftArmGroup);
    const rRight = makeRegion(rightArmPivot);
    const rHead = makeRegion(headCore);

    // ======================= LEGS (pGroup coordinates) =======================
    const hipX = spec.hipX;
    const kneeY = spec.kneeY;
    const kneeZ = spec.kneeZ;
    const ankleY = spec.ankleY;
    const ankleZ = spec.ankleZ;
    const legX = spec.legX;

    if (seated) {
      for (const side of [-1, 1]) {
        const hip = V(side * hipX, 0.6, -0.015);
        const knee = V(side * legX, kneeY, kneeZ);
        const ankle = V(side * legX, ankleY, ankleZ);
        const shinDir = new THREE.Vector3().subVectors(ankle, knee).normalize();

        if (isBoy) {
          rLegs.add(legMat, limb(hip, knee, 0.063, 0.05), true);
          rLegs.add(legMat, limb(knee, ankle, 0.05, 0.041));
          // rolled cuff
          rLegs.add(legMat, ring(ankle.clone().addScaledVector(shinDir, 0.012), shinDir, 0.045, 0.011, 8, 18));
          // white sneaker
          const fx = side * legX;
          rLegs.add(shoeMat, ellipsoid(fx, ankleY - 0.045, ankleZ + 0.045, 0.042, 0.04, 0.105, 14, 10));
          rLegs.add(shoeMat, ellipsoid(fx, ankleY - 0.062, ankleZ + 0.125, 0.04, 0.03, 0.05, 12, 8));
          rLegs.add(shoeMat, ellipsoid(fx, ankleY - 0.04, ankleZ - 0.038, 0.038, 0.04, 0.03, 10, 8));
          rLegs.add(soleMat, new THREE.BoxGeometry(0.088, 0.026, 0.27).translate(fx, ankleY - 0.082, ankleZ + 0.06));
          // laces (3 small bars) + tongue
          for (let k = 0; k < 3; k++) {
            rLegs.add(soleMat, new THREE.BoxGeometry(0.05, 0.005, 0.009).translate(fx, ankleY - 0.0 - 0.003 * k, ankleZ + 0.045 + k * 0.026));
          }
        } else {
          // girl: bare thigh + knee-high black boot
          rLegs.add(skinMat, limb(hip, knee, 0.058, 0.047), true);
          const bootTop = knee.clone().add(V(0, 0.02, 0.012));
          rLegs.add(bootMat, limb(bootTop, ankle, 0.056, 0.042, 9));
          rLegs.add(bootMat, ring(bootTop, shinDir, 0.057, 0.008, 8, 20));
          const fx = side * legX;
          rLegs.add(bootMat, ellipsoid(fx, ankleY - 0.05, ankleZ + 0.05, 0.043, 0.04, 0.108, 14, 10));
          rLegs.add(bootMat, ellipsoid(fx, ankleY - 0.066, ankleZ + 0.128, 0.04, 0.028, 0.048, 12, 8));
          rLegs.add(bootMat, new THREE.BoxGeometry(0.086, 0.012, 0.27).translate(fx, ankleY - 0.097, ankleZ + 0.065));
          rLegs.add(bootMat, new THREE.BoxGeometry(0.045, 0.05, 0.045).translate(fx, ankleY - 0.1, ankleZ - 0.04));
          // side zip
          const outer = side * 0.049;
          rLegs.add(
            silverMat,
            bar(bootTop.clone().add(V(outer, -0.02, 0)), ankle.clone().add(V(outer * 0.85, 0.02, 0)), 0.004, 0.006)
          );
        }
      }
    } else {
      // barista: standing legs hidden mostly by the counter
      for (const side of [-1, 1]) {
        const hip = V(side * 0.085, hipY + 0.02, 0);
        const ankle = V(side * 0.095, 0.1, 0.01);
        rLegs.add(legMat, limb(hip, ankle, 0.066, 0.045), true);
        rLegs.add(shoeMat, ellipsoid(side * 0.095, 0.05, 0.06, 0.044, 0.04, 0.11, 12, 8));
        rLegs.add(soleMat, new THREE.BoxGeometry(0.09, 0.022, 0.26).translate(side * 0.095, 0.015, 0.055));
      }
    }

    // pelvis / skirt
    if (isBoy) {
      rLegs.add(legMat, ellipsoid(0, 0.6, 0.0, 0.158, 0.072, 0.135, 16, 10), true);
    } else if (isGirl) {
      // pleated skirt: lathe + lap drape
      const pts = [
        new THREE.Vector2(0.118, 0.0),
        new THREE.Vector2(0.14, -0.03),
        new THREE.Vector2(0.185, -0.075),
        new THREE.Vector2(0.222, -0.115)
      ];
      const sk = new THREE.LatheGeometry(pts, 28);
      const pos = sk.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const y = pos.getY(i);
        const w = Math.min(1, Math.max(0, -y / 0.115));
        const a = Math.atan2(x, z);
        const k = 1 + 0.05 * w * Math.sin(a * 18);
        pos.setX(i, x * k);
        pos.setZ(i, z * k);
      }
      sk.computeVertexNormals();
      sk.translate(0, 0.652, 0);
      sk.scale(1, 1, 1.02);
      rLegs.add(skirtMat, sk, true);
      rLegs.add(skirtMat, ellipsoid(0, 0.628, 0.135, 0.195, 0.062, 0.16, 18, 10), true);
      rLegs.add(skirtMat, ellipsoid(0, 0.6, 0.0, 0.16, 0.07, 0.14, 16, 10));
    } else {
      rLegs.add(legMat, ellipsoid(0, hipY, 0.0, 0.155, 0.08, 0.13, 14, 10), true);
    }

    // ============================ CHEST / TORSO ==============================
    {
      const g = torsoGeo(spec.torsoRadii, spec.torsoX, spec.torsoZ);
      rChest.add(topMat, g, true);
      // shoulders
      for (const side of [-1, 1]) {
        rChest.add(sleeveMat, ellipsoid(side * spec.shoulderX, 0.425, 0.01, 0.05, 0.048, 0.05, 12, 8));
      }
      // neck
      rChest.add(skinMat, limb(V(0, 0.43, 0), V(0, 0.58, 0.006), spec.neckR + 0.007, spec.neckR - 0.004, 12));
      // neckline ring
      const nl = new THREE.TorusGeometry(spec.neckLineR, 0.0085, 8, 26);
      nl.rotateX(Math.PI / 2);
      nl.scale(1, 1, 0.9);
      nl.translate(0, spec.neckLineY, 0.004);
      rChest.add(isBoy ? topMat : sleeveMat, nl);
      if (isGirl) {
        // soft collarbone / chest skin in the scoop
        rChest.add(skinMat, ellipsoid(0, 0.468, 0.036, 0.062, 0.042, 0.04, 12, 8));
      }
    }

    // ================================ ARMS ===================================
    function buildArm(region, sideSign, relS, E, W, opts = {}) {
      // all points are in the region's local space (shoulder = relS)
      const sleeveEnd = relS.clone().lerp(E, spec.sleeveFrac);
      const sa = spec.armR + 0.012;
      const sb = spec.armR + 0.006;
      const sdir = new THREE.Vector3().subVectors(sleeveEnd, relS);
      const sleeve = new THREE.CylinderGeometry(sb, sa, sdir.length(), 12, 1, true);
      sleeve.applyMatrix4(
        new THREE.Matrix4().compose(
          relS.clone().add(sleeveEnd).multiplyScalar(0.5),
          new THREE.Quaternion().setFromUnitVectors(Y_AXIS, sdir.clone().normalize()),
          V(1, 1, 1)
        )
      );
      region.add(sleeveMat, sleeve, true);
      region.add(skinMat, limb(relS.clone().lerp(sleeveEnd, 0.4), E, spec.armR, spec.armR - 0.001));
      region.add(skinMat, limb(E, W, spec.armR - 0.001, 0.026));
      const fore = new THREE.Vector3().subVectors(W, E);
      // hand
      const hg = handGeo(sideSign, spec.handScale, opts.grip || 'open');
      const dir = fore.clone().add(V(0, opts.palmTilt ?? -0.02, 0));
      const handBasisMatrix = new THREE.Matrix4().lookAt(dir.clone().normalize(), V(0, 0, 0), Y_AXIS);
      handBasisMatrix.setPosition(W);
      hg.applyMatrix4(handBasisMatrix);
      region.add(skinMat, hg);
      if (opts.watch) {
        const fd = fore.clone().normalize();
        const c = W.clone().addScaledVector(fd, -0.034);
        region.add(frameMat, ring(c, fd, 0.0285, 0.0055, 8, 16));
        const face = new THREE.CylinderGeometry(0.0165, 0.0165, 0.006, 16);
        face.translate(0, 0.03, 0);
        const m = new THREE.Matrix4().lookAt(fd, V(0, 0, 0), Y_AXIS);
        m.setPosition(c);
        face.applyMatrix4(m);
        region.add(silverMat, face);
      }
      return { wrist: W.clone(), fore, handBasisMatrix };
    }

    const shoulderRight = V(0, 0, 0);
    const eR = V(spec.elbowDX, spec.elbowDY, spec.elbowDZ);
    const wR = V(spec.wristDXR, spec.wristDYR, spec.wristDZR);
    const rightInfo = buildArm(rRight, -1, shoulderRight, eR, wR, { watch: isBoy, grip: spec.holdingBlock ? 'block' : 'open' });

    const sL = V(-spec.shoulderX, 0.425, 0.01);
    const eL = V(-spec.shoulderX - spec.elbowDX, 0.425 + spec.elbowDY, 0.01 + spec.elbowDZ);
    const wL = V(-spec.shoulderX - spec.wristDXR, 0.425 + spec.wristDYL, 0.01 + spec.wristDZR);
    const leftInfo = buildArm(rLeft, 1, sL, eL, wL, { grip: spec.holdingCookie ? 'cookie' : 'open' });

    // held items
    let heldBlock = null;
    let heldCookie = null;
    if (spec.holdingBlock) {
      heldBlock = new THREE.Mesh(blockGeo, jengaMat);
      heldBlock.name = 'heldBlock';
      heldBlock.userData.excludeFromMerge = true;
      // Position and orient block directly in hand grip
      const localGripPos = V(0, -0.008, 0.065);
      const armGripPos = localGripPos.clone().applyMatrix4(rightInfo.handBasisMatrix);
      heldBlock.position.copy(armGripPos);
      const quat = new THREE.Quaternion().setFromRotationMatrix(rightInfo.handBasisMatrix);
      heldBlock.quaternion.copy(quat);
      heldBlock.castShadow = true;
      rightArmPivot.add(heldBlock);
    }
    if (spec.holdingCookie) {
      heldCookie = createCookieBiscuit(0.036, 0.013);
      heldCookie.name = 'heldCookie';
      heldCookie.userData.excludeFromMerge = true;
      // Position and orient cookie directly in pinch grip between thumb and index/middle fingers
      const localCookiePos = V(0.002, -0.008, 0.060);
      const armCookiePos = localCookiePos.clone().applyMatrix4(leftInfo.handBasisMatrix);
      heldCookie.position.copy(armCookiePos);
      const quat = new THREE.Quaternion().setFromRotationMatrix(leftInfo.handBasisMatrix);
      heldCookie.quaternion.copy(quat);
      heldCookie.rotateX(0.25);
      heldCookie.rotateZ(-0.15);
      leftArmGroup.add(heldCookie);
    }

    // =============================== HEAD ====================================
    const eyeSpec = { yaw: spec.eyeYaw, pitch: 5.5 };

    // skin: head, ears, nose, cheeks
    {
      const hs = new THREE.SphereGeometry(1, 28, 20);
      hs.scale(R, R * HEAD_Y, R);
      rHead.add(skinMat, hs, true);
      for (const side of [-1, 1]) {
        rHead.add(
          skinMat,
          ellipsoid(side * (R * 0.98), -0.002, 0.004, 0.011, 0.03, 0.022, 12, 8, new THREE.Euler(0, side * 0.3, 0))
        );
      }
      // soft nose: one rounded bump
      rHead.add(skinMat, ellipsoid(0, -0.016, R * 0.985, 0.0105, 0.0165, 0.0135, 12, 8, new THREE.Euler(0.25, 0, 0)));
    }

    // face decal
    const faceCanvas = paintFace(makeCanvas(512, 512), spec.face);
    const faceMat = reg(
      new THREE.MeshStandardMaterial({
        map: canvasTex(faceCanvas, null, 8),
        transparent: true,
        roughness: 0.6,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      })
    );
    const decalGeo = new THREE.SphereGeometry(1, 26, 20, Math.PI / 2 - FACE_W / 2, FACE_W, FACE_T0, FACE_TL);
    decalGeo.scale(R * 1.003, R * HEAD_Y * 1.003, R * 1.003);
    track.geometries.push(decalGeo);
    const decal = new THREE.Mesh(decalGeo, faceMat);
    decal.renderOrder = 2;
    headCore.add(decal);

    // eyes (animated: blink + dart): two merged meshes inside one blink group
    const irisTex = canvasTex(
      paintIris(makeCanvas(128, 128), spec.iris[0], spec.iris[1], spec.iris[2]),
      null,
      4
    );
    const irisMat = reg(
      new THREE.MeshBasicMaterial({
        map: irisTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3
      })
    );
    const eyeCenters = [];
    const scleraParts = [];
    const irisParts = [];
    for (const side of [-1, 1]) {
      const p = facePoint(R, side * eyeSpec.yaw, eyeSpec.pitch);
      eyeCenters.push(p.clone());
      const q = new THREE.Quaternion().setFromUnitVectors(Z_AXIS, p.clone().normalize());
      const sg = new THREE.SphereGeometry(1, 14, 10);
      const sc = V(0.0235 * spec.eyeScale, 0.027 * spec.eyeScale, 0.007);
      const sOff = V(0, 0, -0.002).applyQuaternion(q).add(p);
      sg.applyMatrix4(new THREE.Matrix4().compose(sOff, q, sc));
      scleraParts.push(sg);
      const ig = new THREE.CircleGeometry(0.0165 * spec.eyeScale, 20);
      const iOff = V(0, 0, 0.0068).applyQuaternion(q).add(p);
      ig.applyMatrix4(new THREE.Matrix4().compose(iOff, q, V(1, 1, 1)));
      irisParts.push(ig);
    }
    const scleraGeo = mergeGeos(scleraParts);
    const irisGeo = mergeGeos(irisParts);
    track.geometries.push(scleraGeo, irisGeo);
    // blink group pivots on the eye line so both lids squash toward it
    const eyeLineY = eyeCenters[0].y;
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(0, eyeLineY, 0);
    eyeGroup.userData.excludeFromMerge = true;
    const scleraMesh = new THREE.Mesh(scleraGeo, scleraMat);
    scleraMesh.position.y = -eyeLineY;
    const irisMesh = new THREE.Mesh(irisGeo, irisMat);
    irisMesh.position.y = -eyeLineY;
    irisMesh.renderOrder = 3;
    eyeGroup.add(scleraMesh, irisMesh);
    headCore.add(eyeGroup);
    const eyeGroups = [eyeGroup];
    const irises = [irisMesh];
    const irisBaseY = -eyeLineY;

    // glasses (boy)
    if (spec.glasses) {
      const eyeC = eyeCenters[1];
      const fz = eyeC.z + 0.0185;
      const fy = eyeC.y + 0.003;
      const ex = Math.abs(eyeC.x);
      const outerW = 0.079;
      const outerH = 0.056;
      const innerW = 0.067;
      const innerH = 0.044;
      const frameParts = [];
      const lensParts = [];
      for (const side of [-1, 1]) {
        const outer = roundedRectPath(THREE.Shape, outerW, outerH, 0.019);
        outer.holes.push(roundedRectPath(THREE.Path, innerW, innerH, 0.0135));
        const fg = new THREE.ExtrudeGeometry(outer, { depth: 0.007, bevelEnabled: false, curveSegments: 6 });
        fg.translate(side * ex, fy, fz - 0.0035);
        frameParts.push(fg);
        const lg = new THREE.ShapeGeometry(roundedRectPath(THREE.Shape, innerW + 0.001, innerH + 0.001, 0.0135), 6);
        lg.translate(side * ex, fy, fz);
        lensParts.push(lg);
        // temple arm: outer corner -> over ear -> behind ear
        const p0 = V(side * (ex + outerW / 2 - 0.002), fy + 0.014, fz - 0.002);
        const p1 = facePoint(R, side * 63, 10, 1.055);
        const p2 = facePoint(R, side * 88, 7, 1.045);
        const p3 = facePoint(R, side * 98, -3, 1.02);
        frameParts.push(bar(p0, p1, 0.0052, 0.0062));
        frameParts.push(bar(p1, p2, 0.0052, 0.0062));
        frameParts.push(bar(p2, p3, 0.0052, 0.0062));
      }
      frameParts.push(bar(V(-ex + outerW / 2 - 0.001, fy + 0.012, fz), V(ex - outerW / 2 + 0.001, fy + 0.012, fz), 0.0062, 0.0062));
      const fgm = mergeGeos(frameParts);
      const lgm = mergeGeos(lensParts);
      track.geometries.push(fgm, lgm);
      const fm = new THREE.Mesh(fgm, frameMat);
      const lm = new THREE.Mesh(lgm, lensMat);
      lm.renderOrder = 4;
      headCore.add(fm, lm);
    }

    // earrings (girl)
    if (spec.earrings) {
      for (const side of [-1, 1]) {
        const ex = side * (R * 0.98 + 0.011);
        rHead.add(goldMat, ellipsoid(ex, -0.027, 0.012, 0.0062, 0.0062, 0.0062, 8, 6));
        rHead.add(goldMat, limb(V(ex, -0.03, 0.012), V(ex, -0.043, 0.012), 0.0012, 0.0012, 5));
        rHead.add(goldMat, ellipsoid(ex, -0.049, 0.012, 0.0052, 0.0072, 0.0052, 8, 6));
      }
    }

    // ----------------------------- HAIR ------------------------------------
    {
      const S = (yaw, pitch, rs = 1.06) => facePoint(R, yaw, pitch, rs);
      if (spec.hairStyle === 'boyWavy') {
        const cap = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.54);
        cap.scale(R * 1.07, R * 1.04, R * 1.09);
        cap.rotateX(-0.62);
        cap.translate(0, R * 0.01, -R * 0.02);
        rHead.add(hairMat, cap, true);
        const ax = V(1, 0, 0);
        // forelocks sweeping over the forehead, wavy
        const fl = [
          [[-28, 48, 1.045], [8, 52, 1.06], [40, 40, 1.05], [64, 30, 1.035], 0.021, 0.013],
          [[-46, 40, 1.045], [-4, 46, 1.06], [28, 41, 1.055], [52, 33, 1.04], 0.019, 0.012],
          [[-60, 29, 1.04], [-30, 40, 1.05], [2, 44, 1.06], [24, 39, 1.045], 0.017, 0.011]
        ];
        fl.forEach((f, i) => {
          rHead.add(
            hairMat,
            lock([S(...f[0]), S(...f[1]), S(...f[2]), S(...f[3])], f[4], f[5], { amp: 0.006, freq: 2, axis: V(0, 1, 0), phase: i }),
            true
          );
        });
        // side locks (medium length, tucked near the ears)
        for (const side of [-1, 1]) {
          rHead.add(
            hairMat,
            lock([S(side * 82, 28, 1.05), S(side * 92, 4, 1.065), S(side * 96, -30, 1.055), S(side * 88, -60, 1.03)], 0.026, 0.017, {
              amp: 0.011,
              freq: 1.6,
              axis: ax,
              phase: side
            })
          );
          rHead.add(
            hairMat,
            lock([S(side * 72, 30, 1.04), S(side * 80, 10, 1.04), S(side * 84, -14, 1.03)], 0.016, 0.011, null)
          );
        }
        // back locks down to the neck
        for (const [yaw, ph] of [[150, 0], [180, 1.2], [210, 2.4]]) {
          rHead.add(
            hairMat,
            lock([S(yaw, 44, 1.05), S(yaw, 6, 1.07), S(yaw, -38, 1.06), S(yaw, -66, 1.02)], 0.036, 0.024, {
              amp: 0.01,
              freq: 1.5,
              axis: ax,
              phase: ph
            })
          );
        }
        // quiff volume
        rHead.add(hairMat, ellipsoid(0.014, R * 0.8, R * 0.34, 0.078, 0.046, 0.075, 14, 10, new THREE.Euler(-0.35, 0, 0.1)), true);
      } else if (spec.hairStyle === 'girlLong') {
        const cap = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.46);
        cap.scale(R * 1.07, R * 1.04, R * 1.09);
        cap.rotateX(-0.4);
        cap.translate(0, R * 0.01, -R * 0.02);
        rHead.add(hairMat, cap, true);
        const ax = V(1, 0, 0);
        const L = [];
        for (const side of [-1, 1]) {
          // curtain locks from the part, over the temple, tucked behind the ear
          L.push(
            lock([S(5, 44, 1.09), S(side * 28, 37, 1.09), S(side * 58, 22, 1.075), S(side * 88, 4, 1.06), S(side * 100, -10, 1.04)], 0.031, 0.021, {
              amp: 0.007,
              freq: 1.5,
              axis: V(0, 1, 0),
              phase: side
            })
          );
          L.push(lock([S(6, 41, 1.06), S(side * 34, 32, 1.06), S(side * 68, 13, 1.05), S(side * 94, -6, 1.03)], 0.02, 0.015, null));
          // lock falling from behind the ear over the shoulder to the chest
          L.push(
            lock(
              [V(side * 0.155, -0.08, -0.03), V(side * 0.172, -0.2, -0.012), V(side * 0.18, -0.32, 0.03), V(side * 0.172, -0.43, 0.058)],
              0.034,
              0.02,
              { amp: 0.011, freq: 2, axis: ax, phase: side }
            )
          );
        }
        L.forEach((g) => rHead.add(hairMat, g, true));
        // back mass + wavy tips
        rHead.add(hairMat, ellipsoid(0, -0.15, -0.098, 0.155, 0.285, 0.09, 18, 12));
        for (const [x, ph] of [[-0.085, 0], [0, 1.4], [0.085, 2.6]]) {
          rHead.add(
            hairMat,
            lock([V(x, -0.28, -0.115), V(x, -0.38, -0.108), V(x * 1.1, -0.47, -0.1)], 0.052, 0.026, {
              amp: 0.012,
              freq: 1.6,
              axis: ax,
              phase: ph
            })
          );
        }
        // sun-catching highlight strands
        rHead.add(hairHiMat, lock([S(-34, 50, 1.085), S(2, 54, 1.095), S(34, 48, 1.085)], 0.011, 0.007, null));
        rHead.add(hairHiMat, lock([S(-58, 34, 1.08), S(-24, 46, 1.09), S(10, 50, 1.095)], 0.0095, 0.0065, null));
        rHead.add(hairHiMat, lock([S(150, 30, 1.09), S(165, -10, 1.1), S(172, -45, 1.09)], 0.011, 0.007, null));
        rHead.add(hairHiMat, lock([S(214, 36, 1.09), S(200, -8, 1.1), S(192, -50, 1.09)], 0.011, 0.007, null));
        for (const side of [-1, 1]) {
          rHead.add(hairHiMat, lock([S(side * 50, 34, 1.085), S(side * 78, 15, 1.085), S(side * 94, -2, 1.07)], 0.0095, 0.0065, null));
        }
      } else if (spec.hairStyle === 'cap') {
        // short hair tufts under a cap
        for (const side of [-1, 1]) {
          rHead.add(hairMat, ellipsoid(side * R * 0.95, 0.0, -0.02, 0.022, 0.05, 0.055, 10, 8));
          rHead.add(hairMat, ellipsoid(side * R * 0.5, -R * 0.35, -R * 0.9, 0.05, 0.06, 0.04, 10, 8));
        }
        rHead.add(hairMat, ellipsoid(0, -R * 0.2, -R * 1.0, R * 0.9, 0.08, 0.04, 12, 8));
      }
    }

    // cap (barista)
    if (spec.cap) {
      const capMat = reg(new THREE.MeshStandardMaterial({ color: 0x131417, roughness: 0.78 }));
      const dome = new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
      dome.scale(R * 1.1, R * 1.06, R * 1.14);
      dome.rotateX(-0.12);
      dome.translate(0, R * 0.12, -R * 0.02);
      rHead.add(capMat, dome, true);
      // brim
      const brim = ellipsoid(0, R * 0.2, R * 1.02, R * 0.74, 0.0085, R * 0.62, 18, 6, new THREE.Euler(0.16, 0, 0));
      rHead.add(capMat, brim, true);
      // button + front logo patch
      rHead.add(capMat, ellipsoid(0, R * 1.2, -R * 0.1, 0.012, 0.01, 0.012, 8, 6));
      const patch = reg(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 }));
      rHead.add(patch, ellipsoid(0, R * 0.62, R * 1.04, 0.022, 0.022, 0.004, 10, 6, new THREE.Euler(-0.55, 0, 0)));
    }

    // ============================ BUILD MESHES ===============================
    rLegs.build();
    rChest.build();
    rLeft.build();
    rRight.build();
    rHead.build();

    headGroup.userData.excludeFromMerge = true;
    rightArmPivot.userData.excludeFromMerge = true;
    chestGroup.userData.excludeFromMerge = true;
    upperBody.userData.excludeFromMerge = true;
    legsGroup.userData.excludeFromMerge = true;
    pGroup.userData.excludeFromMerge = true;

    charactersGroup.add(pGroup);
    pGroup.updateMatrixWorld(true);

    return {
      kind,
      pGroup,
      upperBody,
      chestGroup,
      headGroup,
      headCore,
      rightArmPivot,
      leftArmGroup,
      heldBlock,
      heldCookie,
      eyeGroups,
      irises,
      irisBaseY,
      hipY,
      leftInfo,
      rightInfo,
      spec,
      anim: { blinkNext: 1.5 + (spec.seed % 7) * 0.3, blinkStart: -10, dartNext: 0.5, dx: 0, dy: 0, tx: 0, ty: 0, rnd: mulberry32(spec.seed + 9) }
    };
  }

  // ==========================================================================
  // specs
  // ==========================================================================
  const BOY = {
    kind: 'boy',
    x: 2.68,
    z: BOY_STOOL_Z,
    rotY: Math.PI * 0.62,
    seed: 3,
    // ~5'11, skinny, golden natural skin
    skin: 0xefc08f,
    headR: 0.162,
    upperScale: 1.0,
    eyeYaw: 20,
    eyeScale: 1.0,
    iris: ['#0b0807', '#2a1c14', '#4a3226'],
    torsoRadii: [0.15, 0.128, 0.121, 0.125, 0.133, 0.142, 0.15, 0.155, 0.152, 0.112, 0.06],
    torsoX: 1.2,
    torsoZ: 0.66,
    shoulderX: 0.185,
    neckR: 0.05,
    neckLineR: 0.06,
    neckLineY: 0.497,
    armR: 0.035,
    sleeveFrac: 0.58,
    handScale: 1.0,
    elbowDX: 0.015,
    elbowDY: -0.13,
    elbowDZ: 0.08,
    wristDXR: 0.01,
    wristDYR: -0.02, // right arm hovers: holds the Jenga block comfortably above shelf & clear of placed blocks
    wristDYL: -0.08, // left arm rests comfortably on counter shelf without clipping
    wristDZR: 0.16,  // held back comfortably so block does not collide with placed 'L' piece
    hipX: 0.085,
    legX: 0.095,
    kneeY: 0.655,
    kneeZ: 0.34,
    ankleY: 0.262,
    ankleZ: 0.29,
    glasses: true,
    earrings: false,
    holdingBlock: true,
    holdingCookie: false,
    hairStyle: 'boyWavy',
    cap: false,
    face: {
      blush: '255,130,120',
      blushA: 0.34,
      stubble: 1,
      seed: 21,
      browColor: '#130e0c',
      browW: 10,
      browY: 17.5,
      browArch: 2,
      lashColor: 'rgba(20,14,12,0.55)',
      lashW: 3,
      flick: false,
      lips: null,
      mouthLine: '#8a3f2c',
      lid: null
    }
  };

  const GIRL = {
    kind: 'girl',
    x: 2.68,
    z: GIRL_STOOL_Z,
    rotY: Math.PI * 0.38,
    seed: 5,
    // ~5'5, cool beige / vanilla skin
    skin: 0xf4d9ca,
    headR: 0.152,
    upperScale: 0.93,
    eyeYaw: 20,
    eyeScale: 1.05,
    iris: ['#1c100a', '#5b3a22', '#a8743f'],
    torsoRadii: [0.14, 0.114, 0.104, 0.106, 0.116, 0.128, 0.134, 0.136, 0.132, 0.098, 0.056],
    torsoX: 1.2,
    torsoZ: 0.7,
    shoulderX: 0.162,
    neckR: 0.044,
    neckLineR: 0.072,
    neckLineY: 0.482,
    armR: 0.03,
    sleeveFrac: 0.45,
    handScale: 0.92,
    elbowDX: 0.02,
    elbowDY: -0.14,
    elbowDZ: 0.09,
    wristDXR: 0.036,
    wristDYR: -0.065, // right hand raised cleanly above counter shelf
    wristDYL: -0.06,  // left hand raised cleanly above shelf holding cookie
    wristDZR: 0.23,   // pulled back so cookie and hand never merge into Jenga blocks
    hipX: 0.08,
    legX: 0.088,
    kneeY: 0.65,
    kneeZ: 0.315,
    ankleY: 0.268,
    ankleZ: 0.272,
    glasses: false,
    earrings: true,
    holdingBlock: false,
    holdingCookie: true,
    hairStyle: 'girlLong',
    cap: false,
    face: {
      blush: '255,100,125',
      blushA: 0.6,
      stubble: 0,
      seed: 4,
      browColor: '#2b1a12',
      browW: 6,
      browY: 19,
      browArch: 3.4,
      lashColor: '#1a0f0b',
      lashW: 5,
      flick: true,
      lips: 'rgba(214,96,116,0.92)',
      mouthLine: 'rgba(130,40,60,0.8)',
      lid: '230,150,150'
    }
  };

  const BARISTA = {
    kind: 'barista',
    x: -1.95,
    z: 0.15,
    rotY: -Math.PI / 2,
    seed: 9,
    skin: 0x9a6238,
    headR: 0.155,
    upperScale: 1.0,
    eyeYaw: 20,
    eyeScale: 1.0,
    iris: ['#0b0807', '#2a1c14', '#4a3226'],
    torsoRadii: [0.15, 0.13, 0.124, 0.128, 0.137, 0.146, 0.154, 0.159, 0.156, 0.114, 0.062],
    torsoX: 1.2,
    torsoZ: 0.68,
    shoulderX: 0.188,
    neckR: 0.051,
    neckLineR: 0.061,
    neckLineY: 0.497,
    armR: 0.036,
    sleeveFrac: 0.6,
    handScale: 1.0,
    elbowDX: 0.015,
    elbowDY: -0.15,
    elbowDZ: 0.1,
    wristDXR: 0.03,
    wristDYR: -0.2,
    wristDYL: -0.2,
    wristDZR: 0.27,
    hipX: 0.085,
    legX: 0.095,
    kneeY: 0.5,
    kneeZ: 0.0,
    ankleY: 0.1,
    ankleZ: 0.0,
    glasses: false,
    earrings: false,
    holdingBlock: false,
    holdingCookie: false,
    hairStyle: 'cap',
    cap: true,
    face: {
      blush: '255,120,100',
      blushA: 0.22,
      stubble: 0.45,
      seed: 31,
      browColor: '#120d0b',
      browW: 9,
      browY: 17,
      browArch: 2,
      lashColor: 'rgba(20,14,12,0.5)',
      lashW: 3,
      flick: false,
      lips: null,
      mouthLine: '#6e3524',
      lid: null
    }
  };

  const girl = createPerson(GIRL);
  const boy = createPerson(BOY);

  ctx.addCircleCollider?.(2.68, GIRL_STOOL_Z - 2.25, 0.35);
  ctx.addCircleCollider?.(2.68, BOY_STOOL_Z - 2.25, 0.35);

  // barista replaces the old placeholder from shop.js (tagged name = 'barista')
  let barista = null;
  const oldBarista = scene.getObjectByName('barista');
  if (oldBarista && oldBarista.parent) {
    const parent = oldBarista.parent;
    // turned ~3/4 toward the street so the tribal logo reads from the front
    const spec = { ...BARISTA, x: oldBarista.position.x, z: oldBarista.position.z, rotY: oldBarista.rotation.y + 1.15 };
    parent.remove(oldBarista);
    oldBarista.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    barista = createPerson(spec);
    charactersGroup.remove(barista.pGroup);
    parent.add(barista.pGroup);
    barista.pGroup.position.y = 0;
  }

  // ==========================================================================
  // idle animation (no per-frame allocations)
  // ==========================================================================
  const people = [girl, boy];
  if (barista) people.push(barista);
  const laugh = { start: 6, dur: 1.6, next: 9 };
  const rndLaugh = mulberry32(99);
  const BASE_GIRL_ROT = GIRL.rotY;

  function animateEyes(p, t, dt, squint) {
    const a = p.anim;
    if (t >= a.blinkNext) {
      a.blinkStart = t;
      a.blinkNext = t + 2.2 + a.rnd() * 3.4;
    }
    const bt = t - a.blinkStart;
    let lid = 1;
    if (bt >= 0 && bt < 0.17) lid = 1 - 0.93 * Math.sin((Math.PI * bt) / 0.17);
    lid = Math.min(lid, 1 - 0.5 * squint);
    p.eyeGroups[0].scale.y = lid;
    if (t >= a.dartNext) {
      a.dartNext = t + 1.2 + a.rnd() * 2.4;
      a.tx = (a.rnd() * 2 - 1) * 0.0042;
      a.ty = (a.rnd() * 2 - 1) * 0.003;
    }
    const k = 1 - Math.exp(-dt * 12);
    a.dx += (a.tx - a.dx) * k;
    a.dy += (a.ty - a.dy) * k;
    p.irises[0].position.x = a.dx;
    p.irises[0].position.y = p.irisBaseY + a.dy;
  }

  const charactersUpdater = (dt, t) => {
    if (t > laugh.start + laugh.dur + 0.6 && t > laugh.next) {
      laugh.start = t;
      laugh.next = t + 7 + rndLaugh() * 6;
    }
    const lu = (t - laugh.start) / laugh.dur;
    const env = lu >= 0 && lu <= 1 ? Math.sin(Math.PI * lu) : 0;
    const lug = (t - laugh.start - 0.22) / laugh.dur;
    const envG = lug >= 0 && lug <= 1 ? Math.sin(Math.PI * lug) : 0;

    // boy
    {
      const br = Math.sin(t * 1.6);
      boy.chestGroup.scale.set(1 + 0.006 * br, 1 + 0.008 * br, 1 + 0.014 * br);
      if (!ctx.cutscene?.isPlaying?.()) {
        boy.rightArmPivot.rotation.x = -(0.012 + 0.015 * (0.5 + 0.5 * Math.sin(t * 2.2)));
        boy.rightArmPivot.rotation.y = 0;
        boy.headGroup.rotation.y = 0.3 * (1 + 0.5 * env) + Math.sin(t * 1.1) * 0.1;
        boy.headGroup.rotation.x = Math.sin(t * 0.9) * 0.025 - 0.11 * env;
        boy.headGroup.rotation.z = Math.sin(t * 0.7) * 0.02 + 0.05 * env;
        boy.upperBody.position.y = boy.hipY + 0.005 * Math.abs(Math.sin(t * 17)) * env;
      }
      animateEyes(boy, t, dt, env);
    }
    // girl
    {
      const br = Math.sin(t * 1.5 + 1.1);
      girl.chestGroup.scale.set(1 + 0.006 * br, 1 + 0.008 * br, 1 + 0.014 * br);
      girl.pGroup.rotation.y = BASE_GIRL_ROT + Math.sin(t * 1.5) * 0.03;
      girl.headGroup.rotation.y = -0.3 * (1 + 0.5 * envG) + Math.sin(t * 1.5 + 1) * 0.08;
      girl.headGroup.rotation.x = Math.sin(t * 1.8) * 0.03 - 0.12 * envG;
      girl.headGroup.rotation.z = Math.sin(t * 0.8 + 2) * 0.03 - 0.07 * envG;
      girl.upperBody.position.y = girl.hipY + 0.005 * Math.abs(Math.sin(t * 17 + 0.4)) * envG;
      animateEyes(girl, t, dt, envG);
    }
    // barista
    if (barista) {
      const br = Math.sin(t * 1.4 + 2);
      barista.chestGroup.scale.set(1 + 0.006 * br, 1 + 0.008 * br, 1 + 0.014 * br);
      barista.rightArmPivot.rotation.x = Math.sin(t * 1.3) * 0.05;
      barista.headGroup.rotation.y = Math.sin(t * 0.5) * 0.18;
      barista.headGroup.rotation.x = Math.sin(t * 0.8) * 0.03;
      animateEyes(barista, t, dt, 0);
    }
  };
  ctx.addUpdater(charactersUpdater, 'characters');

  ctx.characters = { girl, boy, barista };

  ctx.addDisposer(() => {
    if (ctx.updaters) {
      const uIdx = ctx.updaters.indexOf(charactersUpdater);
      if (uIdx >= 0) ctx.updaters.splice(uIdx, 1);
    }
    personShadowGeo.dispose();
    personShadowMat.dispose();
    track.geometries.forEach((g) => g.dispose());
    track.materials.forEach((m) => m.dispose());
    track.textures.forEach((t) => t.dispose());
  });

  // backward compatible factory (legacy options -> new builder)
  function createDetailedSeatedPerson(opts = {}) {
    const base = opts.isGirl ? GIRL : BOY;
    return createPerson({ ...base, x: opts.x ?? base.x, z: opts.z ?? base.z, rotY: opts.rotY ?? base.rotY });
  }

  return { girl, boy, barista, createDetailedSeatedPerson };
}
