// park.js — BBMP Community Park & Children's Playground (Bengaluru Urban Green Space)
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeSoftLightPoolTexture } from './textures.js';
import { mergeStaticByMaterial } from './merge.js';
import { derivePbrMapsFromTexture } from './pbrTextures.js';

export const PARK_TREES = [
  // Planned planting: shade trees sit on the perimeter, away from paths, spaced on purpose
  { x: 18.7, z: 38.8, species: 'tabebuia_rosea', scale: 1.15, paintedTrunk: false, seed: 101, isPark: true }, // west edge, beside gazebo
  { x: 33.6, z: 32.0, species: 'gulmohar', scale: 1.20, paintedTrunk: false, seed: 102, isPark: true },       // front strip, east of entry (clear of curb and hedge)
  { x: 23.2, z: 44.8, species: 'honge_pongamia', scale: 1.10, paintedTrunk: false, seed: 103, isPark: true }, // back hedge line, behind gazebo
  { x: 30.0, z: 44.8, species: 'rain_tree', scale: 1.30, paintedTrunk: false, seed: 104, isPark: true },      // back centre, shades the fountain axis
  { x: 40.95, z: 35.2, species: 'gulmohar', scale: 1.20, paintedTrunk: false, seed: 105, isPark: true }       // east edge, shades playground (clear of curb >= 0.4m)
];

// ==========================================
// MODULE-SCOPED SCRATCH MATH OBJECTS (ZERO PER-FRAME ALLOCATIONS)
// ==========================================
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

// Deterministic PRNG helper for repeatable procedural textures & botany
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ==========================================
// SECTION 2: PROCEDURAL HTML5 CANVAS TEXTURE SYNTHESIS
// ==========================================

function makeBbmpPaverTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const c = canvas.getContext('2d');
  const rng = mulberry32(4091);

  // Dark recessed mortar grout base
  c.fillStyle = '#1e293b';
  c.fillRect(0, 0, 512, 512);

  const cols = 8;
  const rows = 16;
  const bw = 512 / cols;
  const bh = 512 / rows;

  // Desaturated cement/slate greys (predominant body ~75% of pavers)
  const greyPalette = [
    '#737d8c', // medium weathered cement
    '#86909e', // neutral paver slate
    '#97a0ad', // light cement grey
    '#656f7e', // deep slate concrete
    '#a3abb7', // soft limestone grey
    '#7d8795'  // balanced paving grey
  ];

  // Earthy, muted terracotta accents (~25% of pavers)
  const terracottaPalette = [
    '#9e5e4f', // dusty earthy terracotta
    '#aa6959', // warm weathered clay
    '#8f5043', // aged terracotta
    '#b37464'  // faded terracotta
  ];

  for (let r = 0; r < rows; r++) {
    const isStaggered = r % 2 === 1;
    for (let col = -1; col <= cols; col++) {
      const xOffset = isStaggered ? bw * 0.5 : 0;
      const x = col * bw + xOffset;
      const y = r * bh;

      // Interlocking pattern: mostly grey blocks with terracotta accent rhythm (~25% terracotta)
      const isTerracotta = (r * 2 + Math.abs(col)) % 4 === 1;
      if (isTerracotta) {
        const tIdx = (r + Math.abs(col)) % terracottaPalette.length;
        c.fillStyle = terracottaPalette[tIdx];
      } else {
        const gIdx = (r * 3 + Math.abs(col)) % greyPalette.length;
        c.fillStyle = greyPalette[gIdx];
      }

      const pad = 2.5;
      // Zigzag notched interlocking profile
      c.beginPath();
      c.moveTo(x + pad, y + pad);
      c.lineTo(x + bw * 0.5, y + pad + (col % 2 === 0 ? 3 : -3));
      c.lineTo(x + bw - pad, y + pad);
      c.lineTo(x + bw - pad, y + bh - pad);
      c.lineTo(x + bw * 0.5, y + bh - pad + (col % 2 === 0 ? 3 : -3));
      c.lineTo(x + pad, y + bh - pad);
      c.closePath();
      c.fill();

      // Subtle inner highlight bevel
      c.strokeStyle = 'rgba(255, 255, 255, 0.09)';
      c.lineWidth = 1.0;
      c.stroke();

      // Weathering & granular speckle per block
      for (let s = 0; s < 18; s++) {
        const sx = x + pad + rng() * (bw - pad * 2);
        const sy = y + pad + rng() * (bh - pad * 2);
        c.fillStyle = rng() > 0.5 ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.08)';
        c.fillRect(sx, sy, 2, 2);
      }
    }
  }

  // Subtle moss tinting along outer edges & grout seams
  for (let m = 0; m < 450; m++) {
    const mx = rng() * 512;
    const my = rng() * 512;
    const distEdge = Math.min(mx, 512 - mx);
    if (distEdge < 75 || rng() < 0.18) {
      c.fillStyle = `rgba(21, 128, 61, ${0.06 + rng() * 0.10})`;
      c.beginPath();
      c.arc(mx, my, 2 + rng() * 5, 0, Math.PI * 2);
      c.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1); // tiled by per-mesh UV scaling (1.8m x 2.4m per tile)
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeParkLawnTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const c = canvas.getContext('2d');
  const rng = mulberry32(7731);

  // Rich tropical Bermuda grass base
  c.fillStyle = '#166534';
  c.fillRect(0, 0, 1024, 1024);

  // Helper to convert park world (X in [17, 42], Z in [30.5, 45.5]) -> UV pixel (0..1024)
  const toU = (wx) => ((wx - 17.0) / 25.0) * 1024;
  const toV = (wz) => ((wz - 30.5) / 15.0) * 1024;

  // Organic mottled grass & clover patches
  const grassShades = ['#14532d', '#15803d', '#166534', '#3f6212', '#1e4620'];
  for (let i = 0; i < 1600; i++) {
    const gx = rng() * 1024;
    const gy = rng() * 1024;
    const rad = 10 + rng() * 38;
    const grad = c.createRadialGradient(gx, gy, 1, gx, gy, rad);
    const col = grassShades[Math.floor(rng() * grassShades.length)];
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(22, 101, 52, 0)');
    c.fillStyle = grad;
    c.beginPath();
    c.arc(gx, gy, rad, 0, Math.PI * 2);
    c.fill();
  }

  // Bengaluru Kempu Mannu (red-earth) wear & tear zones under active equipment
  const wearZones = [
    { x: 34.3, z: 40.0, rx: 2.1, rz: 1.3 }, // Swing Set
    { x: 34.0, z: 36.4, rx: 1.9, rz: 1.0 }, // Seesaw
    { x: 37.2, z: 37.6, rx: 1.2, rz: 1.2 }, // Slide landing zone
    { x: 36.55, z: 36.4, rx: 0.9, rz: 0.9 }, // Duck Rocker
    { x: 37.65, z: 36.4, rx: 0.9, rz: 0.9 }, // Dolphin Rocker
    { x: 24.8, z: 36.1, rx: 1.8, rz: 1.0 }  // Open-Air Gym Zone
  ];

  wearZones.forEach((wz) => {
    const cx = toU(wz.x);
    const cy = toV(wz.z);
    const rad = ((wz.rx + wz.rz) * 0.5 / 20.0) * 1024;
    const grad = c.createRadialGradient(cx, cy, rad * 0.15, cx, cy, rad);
    grad.addColorStop(0, 'rgba(120, 53, 15, 0.88)');
    grad.addColorStop(0.55, 'rgba(146, 64, 14, 0.52)');
    grad.addColorStop(1, 'rgba(22, 101, 52, 0)');
    c.fillStyle = grad;
    c.beginPath();
    c.arc(cx, cy, rad, 0, Math.PI * 2);
    c.fill();
  });

  // Fine blade texture strokes across turf
  c.lineWidth = 1;
  for (let b = 0; b < 9000; b++) {
    const bx = rng() * 1024;
    const by = rng() * 1024;
    c.strokeStyle = rng() > 0.45 ? 'rgba(34, 197, 94, 0.16)' : 'rgba(20, 83, 45, 0.22)';
    c.beginPath();
    c.moveTo(bx, by);
    c.lineTo(bx + (rng() - 0.5) * 4, by - 3 - rng() * 4);
    c.stroke();
  }

  // Fallen Canopy Blossoms around the 5 PARK_TREES coordinates
  PARK_TREES.forEach((tree) => {
    const tx = toU(tree.x);
    const ty = toV(tree.z);
    let petalPalette = ['#f472b6', '#f9a8d4', '#ec4899']; // Tabebuia rosea pink
    if (tree.species === 'gulmohar') {
      petalPalette = ['#ef4444', '#f97316', '#dc2626', '#fb923c']; // Gulmohar scarlet-orange
    } else if (tree.species === 'rain_tree') {
      petalPalette = ['#fb7185', '#fda4af', '#f43f5e'];
    } else if (tree.species === 'honge_pongamia') {
      petalPalette = ['#e9d5ff', '#f3e8ff', '#d8b4fe'];
    }

    for (let p = 0; p < 520; p++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.65) * 145;
      const px = Math.min(1022, Math.max(2, tx + Math.cos(ang) * dist));
      const py = Math.min(1022, Math.max(2, ty + Math.sin(ang) * dist));
      c.fillStyle = petalPalette[Math.floor(rng() * petalPalette.length)];
      const sz = 1.2 + rng() * 2.2;
      c.fillRect(px, py, sz, sz);
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFountainWaterFlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  if (!c) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }
  const rng = mulberry32(8841);

  // Gradient background of clear cyan/aquatic translucent water
  const grad = c.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0, 'rgba(56, 189, 248, 0.45)');
  grad.addColorStop(0.5, 'rgba(186, 230, 253, 0.85)');
  grad.addColorStop(1, 'rgba(56, 189, 248, 0.45)');
  c.fillStyle = grad;
  c.fillRect(0, 0, 128, 256);

  // Vertical running water streaks & frothy ripples
  for (let s = 0; s < 56; s++) {
    const x = rng() * 128;
    const y = rng() * 256;
    const len = 35 + rng() * 70;
    const w = 1.5 + rng() * 3.5;
    const alpha = 0.4 + rng() * 0.55;
    c.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
    c.beginPath();
    c.ellipse(x, y, w, len * 0.5, 0, 0, Math.PI * 2);
    c.fill();
    // Seamless vertical tiling
    if (y + len * 0.5 > 256) {
      c.beginPath();
      c.ellipse(x, y - 256, w, len * 0.5, 0, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Subtle aquatic bubbles
  for (let b = 0; b < 100; b++) {
    const bx = rng() * 128;
    const by = rng() * 256;
    const rad = 1 + rng() * 2.2;
    c.fillStyle = rng() > 0.35 ? 'rgba(255, 255, 255, 0.75)' : 'rgba(34, 211, 238, 0.8)';
    c.beginPath();
    c.arc(bx, by, rad, 0, Math.PI * 2);
    c.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFountainPoolTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  if (!c) {
    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }
  const rng = mulberry32(9923);

  // Layered aquatic depth gradient (bright sunlit aquamarine core to deep teal rim)
  const grad = c.createRadialGradient(128, 128, 8, 128, 128, 128);
  grad.addColorStop(0, '#67e8f9');
  grad.addColorStop(0.28, '#38bdf8');
  grad.addColorStop(0.66, '#0284c7');
  grad.addColorStop(0.88, '#075985');
  grad.addColorStop(1, '#0c4a6e');
  c.fillStyle = grad;
  c.fillRect(0, 0, 256, 256);

  // Soft radial caustic pools in mid-basin depth
  for (let i = 0; i < 18; i++) {
    const ang = rng() * Math.PI * 2;
    const dist = 22 + rng() * 76;
    const cx = 128 + Math.cos(ang) * dist;
    const cy = 128 + Math.sin(ang) * dist;
    const rad = 10 + rng() * 18;
    const cg = c.createRadialGradient(cx, cy, 1, cx, cy, rad);
    cg.addColorStop(0, 'rgba(224, 242, 254, 0.24)');
    cg.addColorStop(0.55, 'rgba(125, 211, 252, 0.10)');
    cg.addColorStop(1, 'rgba(56, 189, 248, 0)');
    c.fillStyle = cg;
    c.beginPath();
    c.arc(cx, cy, rad, 0, Math.PI * 2);
    c.fill();
  }

  // Primary concentric caustic ripples with gentle organic wave modulation
  for (let r = 18; r < 124; r += 16) {
    const strength = 1 - r / 128;
    c.lineWidth = 2.0 + strength * 1.4;
    c.strokeStyle = `rgba(224, 242, 254, ${(0.11 + strength * 0.24).toFixed(3)})`;
    c.beginPath();
    const steps = 64;
    for (let s = 0; s <= steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      const wobble = Math.sin(a * 6 + r * 0.18) * 1.6 + Math.cos(a * 11 - r * 0.12) * 0.9;
      const px = 128 + Math.cos(a) * (r + wobble);
      const py = 128 + Math.sin(a) * (r + wobble);
      if (s === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.stroke();
  }

  // Secondary delicate partial caustic arcs between primary rings
  c.lineWidth = 1.25;
  for (let k = 0; k < 22; k++) {
    const r = 14 + rng() * 102;
    const startA = rng() * Math.PI * 2;
    const spanA = 0.5 + rng() * 1.1;
    c.strokeStyle = `rgba(255, 255, 255, ${(0.10 + (1 - r / 128) * 0.16).toFixed(3)})`;
    c.beginPath();
    c.arc(128, 128, r, startA, startA + spanA);
    c.stroke();
  }

  // Crisp subtle specular shimmer glints
  for (let f = 0; f < 64; f++) {
    const ang = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * 114;
    const fx = 128 + Math.cos(ang) * dist;
    const fy = 128 + Math.sin(ang) * dist;
    const rad = 0.9 + rng() * 1.8;
    c.fillStyle = rng() > 0.35 ? 'rgba(240, 249, 255, 0.58)' : 'rgba(186, 230, 253, 0.42)';
    c.beginPath();
    c.arc(fx, fy, rad, 0, Math.PI * 2);
    c.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePaintedWoodSlatTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const c = canvas.getContext('2d');
  if (!c) {
    return new THREE.CanvasTexture(canvas);
  }
  const rng = mulberry32(5519);

  // Neutral mid-tone base for clean tangent-space wood-grain PBR map derivation
  c.fillStyle = '#888888';
  c.fillRect(0, 0, 256, 128);

  // Horizontal brushed wood fibers
  for (let y = 0; y < 128; y++) {
    const wave = Math.sin(y * 0.22) * 10 + Math.sin(y * 0.61) * 5;
    const shade = Math.max(85, Math.min(185, Math.round(136 + wave + (rng() - 0.5) * 18)));
    c.fillStyle = `rgb(${shade},${shade},${shade})`;
    c.fillRect(0, y, 256, 1);
  }

  // Subtle growth-ring grain lines
  for (let g = 0; g < 34; g++) {
    const y0 = rng() * 128;
    const amp = 2 + rng() * 5;
    const freq = 0.015 + rng() * 0.03;
    const phase = rng() * Math.PI * 2;
    const bright = rng() > 0.45;
    c.strokeStyle = bright ? 'rgba(220, 220, 220, 0.28)' : 'rgba(60, 60, 60, 0.30)';
    c.lineWidth = 0.8 + rng() * 1.4;
    c.beginPath();
    for (let x = 0; x <= 256; x += 8) {
      const y = y0 + Math.sin(x * freq + phase) * amp;
      if (x === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }

  // Subtle plank edge paint wear (slightly smoother along bevel edges)
  const topEdge = c.createLinearGradient(0, 0, 0, 14);
  topEdge.addColorStop(0, 'rgba(235, 235, 235, 0.38)');
  topEdge.addColorStop(1, 'rgba(235, 235, 235, 0)');
  c.fillStyle = topEdge;
  c.fillRect(0, 0, 256, 14);

  const botEdge = c.createLinearGradient(0, 114, 0, 128);
  botEdge.addColorStop(0, 'rgba(235, 235, 235, 0)');
  botEdge.addColorStop(1, 'rgba(235, 235, 235, 0.38)');
  c.fillStyle = botEdge;
  c.fillRect(0, 114, 256, 14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  return tex;
}

function makeFountainStoneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  if (!c) {
    return new THREE.CanvasTexture(canvas);
  }
  const rng = mulberry32(6617);

  // Warm weathered Bengaluru granite/limestone base
  c.fillStyle = '#9aa3ae';
  c.fillRect(0, 0, 256, 256);

  // Subtle carved lathe striations
  for (let y = 0; y < 256; y += 2) {
    const tone = Math.round(146 + Math.sin(y * 0.14) * 10 + (rng() - 0.5) * 14);
    c.fillStyle = `rgb(${tone},${tone + 2},${tone + 4})`;
    c.fillRect(0, y, 256, 2);
  }

  // Fine mineral grain & warm lichen flecks
  for (let i = 0; i < 1100; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const sz = 1 + rng() * 2.5;
    c.fillStyle = rng() > 0.52 ? 'rgba(226, 232, 240, 0.18)' : 'rgba(51, 65, 85, 0.20)';
    c.fillRect(x, y, sz, sz);
  }

  // Subtle mossy patina bands near waterline and lower stone joints
  for (let m = 0; m < 190; m++) {
    const mx = rng() * 256;
    const my = rng() * 256;
    const inBand = (my > 140 && my < 238) || (my > 16 && my < 58);
    if (!inBand && rng() > 0.22) continue;
    const rad = 3 + rng() * 11;
    const mg = c.createRadialGradient(mx, my, 1, mx, my, rad);
    mg.addColorStop(0, `rgba(48, 86, 52, ${(0.16 + rng() * 0.16).toFixed(2)})`);
    mg.addColorStop(1, 'rgba(48, 86, 52, 0)');
    c.fillStyle = mg;
    c.beginPath();
    c.arc(mx, my, rad, 0, Math.PI * 2);
    c.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWallPlasterTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const c = canvas.getContext('2d');
  const rng = mulberry32(9912);

  // Classic BBMP pale-ochre / warm stone municipal plaster finish
  c.fillStyle = '#cbd5e1';
  c.fillRect(0, 0, 256, 256);

  // Upper painted plaster band (warm municipal cream-ochre tint)
  c.fillStyle = '#e2e8f0';
  c.fillRect(0, 0, 256, 185);

  // Horizontal coursed stone block joints
  c.strokeStyle = 'rgba(71, 85, 105, 0.35)';
  c.lineWidth = 2;
  for (let y = 32; y < 256; y += 32) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(256, y);
    c.stroke();
    const offset = (y / 32) % 2 === 0 ? 0 : 32;
    for (let x = offset; x < 256; x += 64) {
      c.beginPath();
      c.moveTo(x, y - 32);
      c.lineTo(x, y);
      c.stroke();
    }
  }

  // Bottom damp-proof course dark slate band
  c.fillStyle = '#334155';
  c.fillRect(0, 200, 256, 56);

  // Subtle vertical monsoon rain-streak weathering
  for (let i = 0; i < 90; i++) {
    const rx = rng() * 256;
    const ry = rng() * 140;
    const rh = 30 + rng() * 90;
    const grad = c.createLinearGradient(rx, ry, rx, ry + rh);
    grad.addColorStop(0, 'rgba(30, 41, 59, 0.14)');
    grad.addColorStop(1, 'rgba(30, 41, 59, 0)');
    c.fillStyle = grad;
    c.fillRect(rx, ry, 2 + rng() * 3, rh);
  }

  // Plaster grain noise
  for (let n = 0; n < 1200; n++) {
    c.fillStyle = rng() > 0.5 ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)';
    c.fillRect(rng() * 256, rng() * 256, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBilingualArchSignTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext('2d');

  // Deep municipal forest-green background
  const bgGrad = c.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, '#064e3b');
  bgGrad.addColorStop(0.5, '#065f46');
  bgGrad.addColorStop(1, '#042f2e');
  c.fillStyle = bgGrad;
  c.fillRect(0, 0, 1024, 256);

  // Double gold metallic border
  c.strokeStyle = '#fbbf24';
  c.lineWidth = 8;
  c.strokeRect(10, 10, 1004, 236);
  c.strokeStyle = '#fde68a';
  c.lineWidth = 2.5;
  c.strokeRect(22, 22, 980, 212);

  // Corner lotus/leaf ornamental motifs
  const corners = [
    [46, 46],
    [978, 46],
    [46, 210],
    [978, 210]
  ];
  corners.forEach(([cx, cy]) => {
    c.fillStyle = '#fbbf24';
    c.beginPath();
    c.arc(cx, cy, 14, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#064e3b';
    c.beginPath();
    c.arc(cx, cy, 6, 0, Math.PI * 2);
    c.fill();
  });

  // Top line in bold Kannada script
  c.fillStyle = '#fde68a';
  c.font = 'bold 34px "Noto Sans Kannada", "Nirmala UI", "Arial", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0, 0, 0, 0.65)';
  c.shadowBlur = 4;
  c.fillText('ಬೃಹತ್ ಬೆಂಗಳೂರು ಮಹಾನಗರ ಪಾಲಿಕೆ ಉದ್ಯಾನವನ', 512, 68);

  // Main English Title
  c.fillStyle = '#ffffff';
  c.font = 'bold 44px "Georgia", "Times New Roman", serif';
  c.fillText('BBMP COMMUNITY PARK & PLAYGROUND', 512, 134);

  // Bottom Gold Ribbon Banner
  c.shadowBlur = 0;
  c.fillStyle = '#fbbf24';
  c.fillRect(110, 178, 804, 42);
  c.fillStyle = '#064e3b';
  c.font = 'bold 22px "Arial", sans-serif';
  c.fillText('MATHIKERE WARD • TIMINGS: 5:00 AM – 10:00 AM & 4:00 PM – 8:30 PM', 512, 200);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNoticeBoardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const c = canvas.getContext('2d');

  // Forest green steel plate
  c.fillStyle = '#064e3b';
  c.fillRect(0, 0, 256, 256);

  c.strokeStyle = '#fbbf24';
  c.lineWidth = 6;
  c.strokeRect(8, 8, 240, 240);

  c.fillStyle = '#fbbf24';
  c.fillRect(16, 18, 224, 38);
  c.fillStyle = '#064e3b';
  c.font = 'bold 17px Arial, sans-serif';
  c.textAlign = 'center';
  c.fillText('BBMP PARK RULES', 128, 43);

  c.fillStyle = '#f8fafc';
  c.font = 'bold 13px Arial, sans-serif';
  const lines = [
    '• DO NOT PLUCK FLOWERS',
    '• KEEP BENGALURU CLEAN',
    '  & PLASTIC-FREE GREEN',
    '• SENIOR CITIZENS',
    '  WALKING TRACK PRIORITY',
    '• PETS ON LEASH ONLY',
    '• WALKERS ASSOCIATION',
    '  MATHIKERE WARD #45'
  ];
  lines.forEach((line, idx) => {
    c.fillText(line, 128, 82 + idx * 20);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLanternHaloTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const c = canvas.getContext('2d');
  const grad = c.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 243, 199, 0.95)');
  grad.addColorStop(0.35, 'rgba(251, 191, 36, 0.45)');
  grad.addColorStop(0.7, 'rgba(245, 158, 11, 0.12)');
  grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  c.fillStyle = grad;
  c.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ==========================================
// MAIN PARK SETUP FUNCTION
// ==========================================
export function setupPark(ctx, parentGroup) {
  const parkDisposables = [];
  const rng = mulberry32(202605);

  const track = (resource) => {
    if (resource) parkDisposables.push(resource);
    return resource;
  };

  // ==========================================
  // BBMP COMMUNITY PARK & JOGGING TRACK (X in [17.0, 42.0], Z in [30.5, 45.5])
  // ==========================================
  const parkGroup = new THREE.Group();
  parkGroup.name = 'bbmpCommunityPark';

  // Procedural Textures
  const lawnTex = track(makeParkLawnTexture());
  const paverTex = track(makeBbmpPaverTexture());
  const wallPlasterTex = track(makeWallPlasterTexture());
  const archSignTex = track(makeBilingualArchSignTexture());
  const noticeBoardTex = track(makeNoticeBoardTexture());
  const haloTex = track(makeLanternHaloTexture());

  // 1. Dappled Tropical Turf Floor
  const parkLawnMat = track(
    new THREE.MeshStandardMaterial({
      map: lawnTex,
      roughness: 0.92,
      metalness: 0.02
    })
  );
  const parkLawnGeo = track(new THREE.BoxGeometry(25.0, 0.14, 15.0));
  const parkLawn = new THREE.Mesh(parkLawnGeo, parkLawnMat);
  parkLawn.position.set(29.5, -0.19, 38.0);
  parkLawn.receiveShadow = true;
  parkLawn.userData.staticFreeze = true;
  parkGroup.add(parkLawn);

  // 2. Interlocking Paver Walkways & Plaza Aprons
  const paverPbr = derivePbrMapsFromTexture('parkPaver', paverTex, {
    normalStrength: 2.0,
    roughMin: 0.68,
    roughMax: 0.95,
    maxSize: 512,
    renderer: ctx.renderer
  });
  const parkPathMat = track(
    new THREE.MeshStandardMaterial({
      map: paverTex,
      normalMap: paverPbr.normalMap || null,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: paverPbr.roughnessMap || null,
      bumpMap: paverPbr.normalMap ? null : paverTex,
      bumpScale: 0.015,
      roughness: 0.88,
      metalness: 0.04
    })
  );
  // ==========================================
  // PARK LAYOUT — single source of truth for the planned arrangement
  //   Gate (south wall) -> straight spur -> Entry Court with flower planter (focal point)
  //   -> continuous jogging loop around the park (no dead ends)
  //   Fountain plaza at the heart of the loop, linked by spokes to the loop
  //   Gazebo plaza (NW) linked to the fountain plaza; open-air gym (SW interior)
  //   Children's playground (east interior) opens straight onto the loop
  // ==========================================
  const GATE_X = 20.5;
  const ENTRY_COURT = { x: 20.5, z: 34.0, r: 2.6 };
  const RING = { xw: 20.5, xe: 39.4, zf: 34.0, zb: 43.2, w: 2.0 };
  const FOUNTAIN_POS = { x: 28.9, z: 38.8, r: 2.2 };
  const GAZEBO_POS = { x: 23.9, z: 39.8, r: 2.5 };
  const GAZEBO_ROT = -Math.PI * 0.55; // open bays face the fountain

  // Paver tiles are 1.8m x 2.4m; scale UVs by real size so every piece has the same brick scale
  const PAVER_TILE_U = 1.8;
  const PAVER_TILE_V = 2.4;
  const scaleUV = (geo, su, sv) => {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    uv.needsUpdate = true;
  };
  // Slightly different tops for overlapping pieces => no z-fighting
  const TOP_RING = -0.1000;
  const TOP_LINK = -0.0990;
  const TOP_PLAZA = -0.0970;
  const TOP_COURT = -0.0955;

  const paverGeos = [];
  const addPaverRect = (x0, x1, z0, z1, top) => {
    const w = x1 - x0;
    const d = z1 - z0;
    const geo = new THREE.BoxGeometry(w, 0.16, d);
    scaleUV(geo, w / PAVER_TILE_U, d / PAVER_TILE_V);
    geo.translate((x0 + x1) / 2, top - 0.08, (z0 + z1) / 2);
    paverGeos.push(geo);
  };
  const addPaverDisc = (cx, cz, r, top) => {
    const geo = new THREE.CylinderGeometry(r, r + 0.02, 0.16, 48);
    scaleUV(geo, (2 * r) / PAVER_TILE_U, (2 * r) / PAVER_TILE_V);
    geo.translate(cx, top - 0.08, cz);
    paverGeos.push(geo);
  };
  const addPaverStrip = (x1, z1, x2, z2, width, top) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const geo = new THREE.BoxGeometry(width, 0.16, len);
    scaleUV(geo, width / PAVER_TILE_U, len / PAVER_TILE_V);
    geo.rotateY(Math.atan2(x2 - x1, z2 - z1));
    geo.translate((x1 + x2) / 2, top - 0.08, (z1 + z2) / 2);
    paverGeos.push(geo);
  };

  const hw = RING.w / 2;
  const ringX0 = RING.xw - hw; // 19.5
  const ringX1 = RING.xe + hw; // 40.4
  const ringFrontZ0 = RING.zf - hw; // 33.0
  const ringFrontZ1 = RING.zf + hw; // 35.0
  const ringBackZ0 = RING.zb - hw; // 42.2
  const ringBackZ1 = RING.zb + hw; // 44.2

  // A. Continuous jogging loop (four non-overlapping legs, closed ring)
  addPaverRect(ringX0, ringX1, ringFrontZ0, ringFrontZ1, TOP_RING); // front leg
  addPaverRect(ringX0, ringX1, ringBackZ0, ringBackZ1, TOP_RING); // back leg
  addPaverRect(ringX0, RING.xw + hw, ringFrontZ1, ringBackZ0, TOP_RING); // west leg
  addPaverRect(RING.xe - hw, ringX1, ringFrontZ1, ringBackZ0, TOP_RING); // east leg

  // B. Entry spur: gate -> loop (3.0m wide to match the gate opening)
  addPaverRect(GATE_X - 1.5, GATE_X + 1.5, 30.5, ringFrontZ0, TOP_RING);

  // C. Plazas
  addPaverDisc(ENTRY_COURT.x, ENTRY_COURT.z, ENTRY_COURT.r, TOP_COURT);
  addPaverDisc(FOUNTAIN_POS.x, FOUNTAIN_POS.z, FOUNTAIN_POS.r, TOP_PLAZA);
  addPaverDisc(GAZEBO_POS.x, GAZEBO_POS.z, GAZEBO_POS.r, TOP_PLAZA);

  // D. Links: fountain plaza <-> gazebo plaza, and fountain plaza <-> loop (south & north spokes)
  addPaverStrip(GAZEBO_POS.x, GAZEBO_POS.z, FOUNTAIN_POS.x, FOUNTAIN_POS.z, 1.8, TOP_LINK);
  addPaverRect(FOUNTAIN_POS.x - 1.0, FOUNTAIN_POS.x + 1.0, ringFrontZ1, FOUNTAIN_POS.z - 2.0, TOP_LINK);
  addPaverRect(FOUNTAIN_POS.x - 1.0, FOUNTAIN_POS.x + 1.0, FOUNTAIN_POS.z + 2.0, ringBackZ0, TOP_LINK);

  // Merge all paver geometries into one single mesh
  if (paverGeos.length > 0) {
    const mergedPaverGeo = BufferGeometryUtils.mergeGeometries(paverGeos, false);
    paverGeos.forEach((g) => g.dispose());
    const paverMesh = new THREE.Mesh(mergedPaverGeo, parkPathMat);
    paverMesh.receiveShadow = true;
    paverMesh.userData.staticFreeze = true;
    parkGroup.add(paverMesh);
    track(mergedPaverGeo);
  }

  // Raised Concrete Edging Curbs along the outer edge of the loop
  const curbWhiteMat = track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 }));
  const curbTerraMat = track(new THREE.MeshStandardMaterial({ color: 0x945345, roughness: 0.85 }));
  const curbYellowMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.7 }));
  const curbBlackMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 }));

  const curbBuckets = new Map([
    [curbWhiteMat, []],
    [curbTerraMat, []],
    [curbYellowMat, []],
    [curbBlackMat, []]
  ]);

  const addStripedCurbLine = (x1, z1, x2, z2, matA, matB, segLen = 0.6) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const totalLen = Math.hypot(dx, dz);
    const count = Math.max(1, Math.floor(totalLen / segLen));
    const actualSeg = totalLen / count;
    const angle = Math.atan2(dx, dz);

    for (let i = 0; i < count; i++) {
      const segGeo = new THREE.BoxGeometry(0.12, 0.05, actualSeg - 0.01);
      const t = (i + 0.5) / count;
      segGeo.rotateY(angle);
      segGeo.translate(x1 + dx * t, -0.075, z1 + dz * t);
      const targetMat = i % 2 === 0 ? matA : matB;
      curbBuckets.get(targetMat)?.push(segGeo);
    }
  };

  addStripedCurbLine(ringX0 - 0.05, 36.5, ringX0 - 0.05, ringBackZ1, curbWhiteMat, curbTerraMat, 0.65); // west
  addStripedCurbLine(23.0, ringFrontZ0 - 0.05, ringX1 + 0.05, ringFrontZ0 - 0.05, curbWhiteMat, curbTerraMat, 0.65); // front
  addStripedCurbLine(ringX1 + 0.05, ringFrontZ0 - 0.05, ringX1 + 0.05, ringBackZ1, curbWhiteMat, curbTerraMat, 0.65); // east
  addStripedCurbLine(ringX0 - 0.05, ringBackZ1 + 0.01, ringX1 + 0.05, ringBackZ1 + 0.01, curbWhiteMat, curbTerraMat, 0.65); // back
  // Entrance outer black-and-yellow traffic curb stones
  addStripedCurbLine(17.1, 30.52, 18.4, 30.52, curbYellowMat, curbBlackMat, 0.35);
  addStripedCurbLine(22.6, 30.52, 41.9, 30.52, curbYellowMat, curbBlackMat, 0.45);

  curbBuckets.forEach((geos, mat) => {
    if (geos.length > 0) {
      const mergedGeo = BufferGeometryUtils.mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      const m = new THREE.Mesh(mergedGeo, mat);
      m.receiveShadow = true;
      m.userData.staticFreeze = true;
      parkGroup.add(m);
      track(mergedGeo);
    }
  });

  // ==========================================
  // SECTION 3: PERIMETER COMPOUND WALL, IRON GRILLE & GRAND ENTRANCE
  // ==========================================
  const wallPbr = derivePbrMapsFromTexture('parkWall', wallPlasterTex, {
    normalStrength: 1.6,
    roughMin: 0.72,
    roughMax: 0.96,
    maxSize: 512,
    renderer: ctx.renderer
  });
  const parkWallMat = track(
    new THREE.MeshStandardMaterial({
      map: wallPlasterTex,
      normalMap: wallPbr.normalMap || null,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: wallPbr.roughnessMap || null,
      bumpMap: wallPbr.normalMap ? null : wallPlasterTex,
      bumpScale: 0.012,
      roughness: 0.82
    })
  );
  const copingStoneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.72,
      metalness: 0.08
    })
  );
  const wroughtIronMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x18181b,
      metalness: 0.8,
      roughness: 0.35
    })
  );
  const goldAccentMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      metalness: 0.85,
      roughness: 0.25
    })
  );
  const municipalGreenMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x065f46,
      metalness: 0.6,
      roughness: 0.35
    })
  );

  // Masonry Walls
  const frontWallLeftGeo = track(new THREE.BoxGeometry(1.5, 0.65, 0.35));
  const frontWallRightGeo = track(new THREE.BoxGeometry(19.5, 0.65, 0.35));
  const sideWallGeo = track(new THREE.BoxGeometry(0.35, 0.65, 14.8));
  const backWallGeo = track(new THREE.BoxGeometry(25.0, 0.65, 0.35));

  const frontWallLeft = new THREE.Mesh(frontWallLeftGeo, parkWallMat);
  frontWallLeft.position.set(17.75, 0.13, 30.7);
  frontWallLeft.castShadow = true;
  frontWallLeft.receiveShadow = true;
  frontWallLeft.userData.staticFreeze = true;
  parkGroup.add(frontWallLeft);
  ctx.addBoxCollider?.({ minX: 17.0, maxX: 18.5, minZ: 30.5, maxZ: 30.9 }, { isJumpable: true, isFence: true, jumpClearance: 0.45 });

  const frontWallRight = new THREE.Mesh(frontWallRightGeo, parkWallMat);
  frontWallRight.position.set(32.25, 0.13, 30.7);
  frontWallRight.castShadow = true;
  frontWallRight.receiveShadow = true;
  frontWallRight.userData.staticFreeze = true;
  parkGroup.add(frontWallRight);
  ctx.addBoxCollider?.({ minX: 22.5, maxX: 42.0, minZ: 30.5, maxZ: 30.9 }, { isJumpable: true, isFence: true, jumpClearance: 0.45 });

  const westWall = new THREE.Mesh(sideWallGeo, parkWallMat);
  westWall.position.set(17.0, 0.13, 38.1);
  westWall.castShadow = true;
  westWall.receiveShadow = true;
  westWall.userData.staticFreeze = true;
  parkGroup.add(westWall);
  ctx.addBoxCollider?.({ minX: 16.8, maxX: 17.2, minZ: 30.7, maxZ: 45.5 }, { isJumpable: true, isFence: true, jumpClearance: 0.45 });

  const eastWall = new THREE.Mesh(sideWallGeo, parkWallMat);
  eastWall.position.set(42.0, 0.13, 38.1);
  eastWall.castShadow = true;
  eastWall.receiveShadow = true;
  eastWall.userData.staticFreeze = true;
  parkGroup.add(eastWall);
  ctx.addBoxCollider?.({ minX: 41.8, maxX: 42.2, minZ: 30.7, maxZ: 45.5 }, { isJumpable: true, isFence: true, jumpClearance: 0.45 });

  const backWall = new THREE.Mesh(backWallGeo, parkWallMat);
  backWall.position.set(29.5, 0.13, 45.5);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  backWall.userData.staticFreeze = true;
  parkGroup.add(backWall);
  ctx.addBoxCollider?.({ minX: 17.0, maxX: 42.0, minZ: 45.3, maxZ: 45.7 }, { isJumpable: true, isFence: true, jumpClearance: 0.45 });

  // Stepped Concrete Coping Stone Caps along top of masonry walls (y = 0.46) & Wrought-Iron Horizontal Rails
  const wallSegments = [
    { x: 17.75, z: 30.7, len: 1.5, axis: 'x' },
    { x: 32.25, z: 30.7, len: 19.5, axis: 'x' },
    { x: 17.0, z: 38.1, len: 14.8, axis: 'z' },
    { x: 42.0, z: 38.1, len: 14.8, axis: 'z' },
    { x: 29.5, z: 45.5, len: 25.0, axis: 'x' }
  ];

  const picketCoords = [];
  const wallCopingGeos = [];
  const wallRailGeos = [];

  wallSegments.forEach((seg) => {
    const w = seg.axis === 'x' ? seg.len : 0.43;
    const d = seg.axis === 'z' ? seg.len : 0.43;
    const copingGeo = new THREE.BoxGeometry(w, 0.06, d);
    copingGeo.translate(seg.x, 0.46, seg.z);
    wallCopingGeos.push(copingGeo);

    // Top & Bottom Horizontal Wrought-Iron Grille Rails
    const rw = seg.axis === 'x' ? seg.len : 0.04;
    const rd = seg.axis === 'z' ? seg.len : 0.04;
    [0.56, 0.94].forEach((ry) => {
      const railGeo = new THREE.BoxGeometry(rw, 0.03, rd);
      railGeo.translate(seg.x, ry, seg.z);
      wallRailGeos.push(railGeo);
    });

    // Collect picket coordinates: distance LOD beyond 30m uses 0.38m spacing instead of 0.22m
    const segDist = Math.hypot(seg.x, seg.z - 4.0);
    const step = segDist > 30 ? 0.38 : 0.22;
    const count = Math.floor((seg.len - 0.2) / step);
    for (let i = 0; i <= count; i++) {
      const offset = -seg.len * 0.5 + 0.12 + i * step;
      const px = seg.axis === 'x' ? seg.x + offset : seg.x;
      const pz = seg.axis === 'z' ? seg.z + offset : seg.z;
      const dist = Math.hypot(px, pz - 4.0);
      picketCoords.push({ x: px, z: pz, hasSpear: dist <= 30 });
    }
  });

  if (wallCopingGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(wallCopingGeos, false);
    wallCopingGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, copingStoneMat);
    m.receiveShadow = true;
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (wallRailGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(wallRailGeos, false);
    wallRailGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, wroughtIronMat);
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }

  // Instanced Wrought-Iron Vertical Pickets & Spear Finials (Spears only within 30m)
  const spearCoords = picketCoords.filter((p) => p.hasSpear);
  const picketShaftGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 4, 1, true));
  const picketSpearGeo = track(new THREE.ConeGeometry(0.024, 0.08, 4));
  const picketShaftInst = new THREE.InstancedMesh(picketShaftGeo, wroughtIronMat, picketCoords.length);
  picketShaftInst.castShadow = false;
  const picketSpearInst = new THREE.InstancedMesh(picketSpearGeo, goldAccentMat, Math.max(1, spearCoords.length));

  picketCoords.forEach((pt, idx) => {
    _pos.set(pt.x, 0.74, pt.z);
    _quat.identity();
    _scale.set(1, 1, 1);
    _mat.compose(_pos, _quat, _scale);
    picketShaftInst.setMatrixAt(idx, _mat);
  });

  spearCoords.forEach((pt, idx) => {
    _pos.set(pt.x, 1.04, pt.z);
    _euler.set(0, Math.PI * 0.25, 0);
    _quat.setFromEuler(_euler);
    _scale.set(1, 1, 1);
    _mat.compose(_pos, _quat, _scale);
    picketSpearInst.setMatrixAt(idx, _mat);
  });
  picketShaftInst.instanceMatrix.needsUpdate = true;
  picketShaftInst.frustumCulled = false;
  picketShaftInst.userData.staticFreeze = true;
  picketSpearInst.instanceMatrix.needsUpdate = true;
  picketSpearInst.frustumCulled = false;
  picketSpearInst.userData.staticFreeze = true;
  parkGroup.add(picketShaftInst, picketSpearInst);

  // Park Lighting Material (Shared with Entrance Finials, Gazebo & Lamp Posts)
  const parkLanternMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: 0xffedd5,
      emissiveIntensity: 0.85,
      roughness: 0.2
    })
  );
  ctx.parkLanternMat = parkLanternMat;
  ctx.emissiveMaterials?.push({ material: parkLanternMat, baseIntensity: 0.85 });

  // Grand Entrance Gate Pillars (X = 18.5 and X = 22.5, Z = 30.7)
  const pillarBaseGeo = track(new THREE.BoxGeometry(0.68, 0.35, 0.68));
  const pillarShaftGeo = track(new THREE.BoxGeometry(0.52, 1.35, 0.52));
  const pillarFluteGeo = track(new THREE.BoxGeometry(0.56, 1.15, 0.12));
  const pillarCapGeo = track(new THREE.BoxGeometry(0.66, 0.14, 0.66));
  const finialNeckGeo = track(new THREE.CylinderGeometry(0.08, 0.14, 0.12, 10));
  const finialGeo = track(new THREE.SphereGeometry(0.20, 14, 14));
  const pillarMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.68 }));

  const pillarCopingGeos = [];
  const pillarShaftGeos = [];
  const pillarNeckGeos = [];
  const pillarFinialGeos = [];

  [-1, 1].forEach((dir) => {
    const px = 20.5 + dir * 2.0;

    const bG = pillarBaseGeo.clone();
    bG.translate(px, -0.01, 30.7);
    pillarCopingGeos.push(bG);

    const sG = pillarShaftGeo.clone();
    sG.translate(px, 0.82, 30.7);
    pillarShaftGeos.push(sG);

    const fnsG = pillarFluteGeo.clone();
    fnsG.translate(px, 0.82, 30.7);
    pillarCopingGeos.push(fnsG);

    const fewG = pillarFluteGeo.clone();
    fewG.rotateY(Math.PI * 0.5);
    fewG.translate(px, 0.82, 30.7);
    pillarCopingGeos.push(fewG);

    const cG = pillarCapGeo.clone();
    cG.translate(px, 1.54, 30.7);
    pillarCopingGeos.push(cG);

    const nG = finialNeckGeo.clone();
    nG.translate(px, 1.66, 30.7);
    pillarNeckGeos.push(nG);

    const fG = finialGeo.clone();
    fG.translate(px, 1.84, 30.7);
    pillarFinialGeos.push(fG);

    ctx.addCircleCollider?.(px, 30.7, 0.32);
  });

  if (pillarCopingGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(pillarCopingGeos, false);
    pillarCopingGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, copingStoneMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (pillarShaftGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(pillarShaftGeos, false);
    pillarShaftGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, pillarMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (pillarNeckGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(pillarNeckGeos, false);
    pillarNeckGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, wroughtIronMat);
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (pillarFinialGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(pillarFinialGeos, false);
    pillarFinialGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, parkLanternMat);
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }

  // Ornamental Wrought-Iron Gate Leaves — fully open, folded back along the edges of the entry spur
  const gateFrameHorizGeo = track(new THREE.BoxGeometry(1.45, 0.04, 0.04));
  const gateFrameVertGeo = track(new THREE.BoxGeometry(0.045, 1.25, 0.045));
  const gateBarGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 1.22, 6));
  const gateMedallionGeo = track(new THREE.TorusGeometry(0.22, 0.018, 8, 20));
  const gateScrollRingGeo = track(new THREE.TorusGeometry(0.068, 0.010, 6, 14));
  const gateArchScrollGeo = track(new THREE.TorusGeometry(0.11, 0.011, 6, 14, Math.PI));
  const gateOuterRingGeo = track(new THREE.TorusGeometry(0.268, 0.011, 6, 20));
  const gateSpokeGeo = track(new THREE.CylinderGeometry(0.008, 0.008, 0.056, 5));
  const gateInnerRingGeo = track(new THREE.TorusGeometry(0.125, 0.012, 6, 16));
  const gateCenterBossGeo = track(new THREE.SphereGeometry(0.032, 8, 8));
  const gateFinialGeo = track(new THREE.ConeGeometry(0.020, 0.065, 4));

  const pushGatePart = (bucket, baseGeo, x, y, z, rz = 0, sx = 1, sy = 1, sz = 1) => {
    let g = baseGeo.clone();
    if (g.index) {
      const nonIdx = g.toNonIndexed();
      g.dispose();
      g = nonIdx;
    }
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rz !== 0) g.rotateZ(rz);
    g.translate(x, y, z);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv && g.attributes.position) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    bucket.push(g);
  };

  [-1, 1].forEach((dir) => {
    const gatePivot = new THREE.Group();
    gatePivot.position.set(20.5 + dir * 1.72, 0.0, 30.75);
    gatePivot.rotation.y = dir * Math.PI * 0.5; // 90deg: leaf lies parallel to the path, clear of the opening

    const leafCenter = -dir * 0.72;
    const ironParts = [];
    const goldParts = [];

    [0.18, 0.75, 1.32].forEach((gy) => {
      pushGatePart(ironParts, gateFrameHorizGeo, leafCenter, gy, 0);
    });

    [-dir * 0.02, -dir * 1.42].forEach((gx) => {
      pushGatePart(ironParts, gateFrameVertGeo, gx, 0.75, 0);
    });

    for (let b = 1; b <= 6; b++) {
      const bx = -dir * (b * 0.2);
      pushGatePart(ironParts, gateBarGeo, bx, 0.75, 0);
      // Small brass spear finial crowning each inner vertical bar
      pushGatePart(goldParts, gateFinialGeo, bx, 1.372, 0);
    }

    // Upper & lower frieze scrollwork rings tucked cleanly inside each picket bay
    [0.11, 0.30, 0.50, 0.70, 0.90, 1.10, 1.31].forEach((offset) => {
      const sx = -dir * offset;
      pushGatePart(ironParts, gateScrollRingGeo, sx, 1.21, 0);
      pushGatePart(ironParts, gateScrollRingGeo, sx, 0.29, 0);
    });

    // Outer wrought-iron framing ring & diagonal spokes around the medallion
    pushGatePart(ironParts, gateOuterRingGeo, leafCenter, 0.75, 0);
    for (let s = 0; s < 4; s++) {
      const sa = Math.PI * 0.25 + s * Math.PI * 0.5;
      pushGatePart(
        ironParts,
        gateSpokeGeo,
        leafCenter + Math.cos(sa) * 0.244,
        0.75 + Math.sin(sa) * 0.244,
        0,
        sa - Math.PI * 0.5
      );
    }

    // Four symmetric C-scroll tendrils flanking the medallion
    [-1, 1].forEach((side) => {
      pushGatePart(ironParts, gateArchScrollGeo, leafCenter + side * 0.33, 0.91, 0, -side * 0.55);
      pushGatePart(ironParts, gateArchScrollGeo, leafCenter + side * 0.33, 0.59, 0, Math.PI + side * 0.55);
    });

    // Gold medallion, inner rosette ring & subtle flattened center boss (merged into 1 gold draw call)
    pushGatePart(goldParts, gateMedallionGeo, leafCenter, 0.75, 0);
    pushGatePart(goldParts, gateInnerRingGeo, leafCenter, 0.75, 0);
    pushGatePart(goldParts, gateCenterBossGeo, leafCenter, 0.75, 0, 0, 1, 1, 0.55);

    const mergedIronGeo = BufferGeometryUtils.mergeGeometries(ironParts, false);
    ironParts.forEach((g) => g.dispose());
    if (mergedIronGeo) {
      const leafIronMesh = new THREE.Mesh(track(mergedIronGeo), wroughtIronMat);
      gatePivot.add(leafIronMesh);
    }

    const mergedGoldGeo = BufferGeometryUtils.mergeGeometries(goldParts, false);
    goldParts.forEach((g) => g.dispose());
    if (mergedGoldGeo) {
      const leafGoldMesh = new THREE.Mesh(track(mergedGoldGeo), goldAccentMat);
      gatePivot.add(leafGoldMesh);
    }

    gatePivot.userData.excludeFromMerge = true;
    parkGroup.add(gatePivot);
  });

  // Bilingual Overhead Archway Trusses & Header Board
  const archPostGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 1.45, 10));
  const archCurveGeo = track(new THREE.TorusGeometry(1.95, 0.055, 8, 24, Math.PI));
  [-1.95, 1.95].forEach((ox) => {
    const archPost = new THREE.Mesh(archPostGeo, municipalGreenMetalMat);
    archPost.position.set(20.5 + ox, 2.25, 30.7);
    archPost.castShadow = true;
    archPost.userData.staticFreeze = true;
    parkGroup.add(archPost);
  });
  // Arch curve crowns above the sign board (apex at Y = 3.53) without cutting across text
  const archCurve = new THREE.Mesh(archCurveGeo, municipalGreenMetalMat);
  archCurve.position.set(20.5, 2.85, 30.7);
  archCurve.scale.set(1.0, 0.35, 1.0);
  archCurve.castShadow = true;
  archCurve.userData.staticFreeze = true;
  parkGroup.add(archCurve);

  // Decorative gold municipal medallion crowning the top arch (cloned so merging won't dispose live gate-leaf geo)
  const archMedallion = new THREE.Mesh(gateMedallionGeo.clone(), goldAccentMat);
  archMedallion.position.set(20.5, 3.18, 30.7);
  archMedallion.scale.set(0.85, 0.85, 0.85);
  archMedallion.userData.staticFreeze = true;
  parkGroup.add(archMedallion);

  const signCasingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1f242d,
      roughness: 0.35,
      metalness: 0.85
    })
  );

  // Non-illuminated entrance board (MeshStandardMaterial receiving natural daylight and shadows)
  const parkSignGeo = track(new THREE.BoxGeometry(4.1, 0.80, 0.08));
  const parkSignFaceMat = track(
    new THREE.MeshStandardMaterial({
      map: archSignTex,
      roughness: 0.65,
      metalness: 0.08
    })
  );
  // Face 4 is the front sign face; rotated by Math.PI so it faces the street (-Z world) in front
  const parkSignMaterials = [
    signCasingMat,
    signCasingMat,
    signCasingMat,
    signCasingMat,
    parkSignFaceMat,
    signCasingMat
  ];
  const parkSignMesh = new THREE.Mesh(parkSignGeo, parkSignMaterials);
  parkSignMesh.position.set(20.5, 2.45, 30.68);
  parkSignMesh.rotation.y = Math.PI;
  parkSignMesh.castShadow = true;
  parkSignMesh.receiveShadow = true;
  parkSignMesh.userData.staticFreeze = true;
  parkGroup.add(parkSignMesh);

  // Park Rules & Walkers' Association Notice Board, just inside the gate (east of the entry spur)
  const noticeGroup = new THREE.Group();
  noticeGroup.position.set(23.6, -0.18, 32.3);
  noticeGroup.rotation.y = 0.25;
  const noticeLegGeo = track(new THREE.CylinderGeometry(0.025, 0.025, 1.45, 8));
  [-0.38, 0.38].forEach((nx) => {
    const nLeg = new THREE.Mesh(noticeLegGeo, municipalGreenMetalMat);
    nLeg.position.set(nx, 0.72, 0);
    nLeg.castShadow = true;
    noticeGroup.add(nLeg);
  });
  const noticeBoardGeo = track(new THREE.BoxGeometry(0.86, 0.82, 0.05));
  // Non-illuminated park warning/rules sign (MeshStandardMaterial receiving scene lighting)
  const noticeFaceMat = track(
    new THREE.MeshStandardMaterial({
      map: noticeBoardTex,
      roughness: 0.65,
      metalness: 0.08
    })
  );
  const noticeBoardMesh = new THREE.Mesh(noticeBoardGeo, [
    signCasingMat,
    signCasingMat,
    signCasingMat,
    signCasingMat,
    noticeFaceMat,
    signCasingMat
  ]);
  noticeBoardMesh.position.set(0, 1.12, 0);
  noticeBoardMesh.castShadow = true;
  noticeBoardMesh.receiveShadow = true;
  noticeGroup.add(noticeBoardMesh);
  parkGroup.add(noticeGroup);

  // ==========================================
  // SECTION 4: HIGH-DETAIL BOTANICAL SYSTEM (ZERO "CLOUD/BLOB" SPHERES)
  // ==========================================

  // 1. Entry Court Feature Planter: raised granite ring with a proper frangipani tree
  //    (sits at the centre of the entry court, directly on the gate axis)
  const PL = ENTRY_COURT;
  const woodyBarkMat = track(new THREE.MeshStandardMaterial({ color: 0x6b5442, roughness: 0.88 }));
  const planterGraniteMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.75 }));
  const pottingSoilMat = track(new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.95 }));

  const planterProfile = [
    [0.00, 0.00], [1.30, 0.00], [1.30, 0.40], [1.40, 0.42], [1.43, 0.50],
    [1.37, 0.55], [1.22, 0.55], [1.18, 0.47], [1.18, 0.40], [0.00, 0.40]
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const planterShell = new THREE.Mesh(track(new THREE.LatheGeometry(planterProfile, 56)), planterGraniteMat);
  planterShell.position.set(PL.x, -0.18, PL.z);
  planterShell.castShadow = true;
  planterShell.receiveShadow = true;
  parkGroup.add(planterShell);

  // Soil sits just under the inner rim (top at world y = 0.26)
  const planterSoil = new THREE.Mesh(track(new THREE.CylinderGeometry(1.17, 1.17, 0.10, 40)), pottingSoilMat);
  planterSoil.position.set(PL.x, 0.21, PL.z);
  planterSoil.receiveShadow = true;
  parkGroup.add(planterSoil);

  ctx.addCircleCollider?.(PL.x, PL.z, 1.45);

  // Limb helper: a tapered cylinder spanning exactly between two points (so trunk/branches always connect)
  const _limbUp = new THREE.Vector3(0, 1, 0);
  const _limbDir = new THREE.Vector3();
  const addLimb = (ax, ay, az, bx, by, bz, r0, r1) => {
    _limbDir.set(bx - ax, by - ay, bz - az);
    const len = _limbDir.length();
    const geo = track(new THREE.CylinderGeometry(r1, r0, len, 8, 1));
    const m = new THREE.Mesh(geo, woodyBarkMat);
    m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    m.quaternion.setFromUnitVectors(_limbUp, _limbDir.normalize());
    m.castShadow = true;
    parkGroup.add(m);
  };

  // Single stout trunk that forks into 5 limbs, each ending in a leaf rosette
  const forkX = PL.x + 0.04;
  const forkY = 1.10;
  const forkZ = PL.z - 0.03;
  addLimb(PL.x, 0.24, PL.z, forkX, forkY, forkZ, 0.12, 0.08);
  const crownTips = [];
  for (let k = 0; k < 5; k++) {
    const a = (k * Math.PI * 2) / 5 + 0.4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const midX = forkX + ca * 0.26;
    const midY = forkY + 0.26;
    const midZ = forkZ + sa * 0.26;
    const tipX = forkX + ca * 0.58;
    const tipY = forkY + 0.62 + (k % 2) * 0.12;
    const tipZ = forkZ + sa * 0.58;
    addLimb(forkX, forkY - 0.02, forkZ, midX, midY, midZ, 0.065, 0.05);
    addLimb(midX, midY, midZ, tipX, tipY, tipZ, 0.05, 0.034);
    crownTips.push({ x: tipX, y: tipY, z: tipZ });
  }

  // 2. Shared Micro-Foliage Sprig & Stem InstancedMesh System (1 Draw Call for all Park Bushes/Hedges/Flowers)
  const sprigGeo = track(new THREE.OctahedronGeometry(0.065, 1));
  sprigGeo.scale(1.35, 0.35, 0.85);
  const sprigMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      flatShading: true
    })
  );

  const stemGeo = track(new THREE.CylinderGeometry(0.01, 0.018, 0.28, 5));
  const sprigsData = [];
  const stemsData = [];

  const pushSprig = (x, y, z, rx, ry, rz, sx, sy, sz, hexColor) => {
    sprigsData.push({ x, y, z, rx, ry, rz, sx, sy, sz, hexColor });
  };
  const pushStem = (x, y, z, rx, ry, rz, sy = 1.0) => {
    stemsData.push({ x, y, z, rx, ry, rz, sy });
  };

  // A. Frangipani crown: big drooping leaf rosettes at every limb tip + cream/pink/yellow blossoms
  const plumeriaBlooms = [0xfef9c3, 0xfde68a, 0xffffff, 0xf9a8d4];
  crownTips.forEach((tip, ti) => {
    for (let l = 0; l < 14; l++) {
      const la = (l / 14) * Math.PI * 2 + rng() * 0.25;
      const rad = 0.12 + (l % 3) * 0.07;
      pushSprig(
        tip.x + Math.cos(la) * rad,
        tip.y + 0.02 - (l % 3) * 0.035,
        tip.z + Math.sin(la) * rad,
        0.0,
        -la,
        -0.30 - (l % 2) * 0.08, // droop outward like real plumeria leaves
        2.1 + (l % 3) * 0.2,
        2.0,
        2.0,
        l % 3 === 0 ? 0x15803d : l % 3 === 1 ? 0x166534 : 0x1a7a3c
      );
    }
    for (let f = 0; f < 6; f++) {
      const fa = (f / 6) * Math.PI * 2 + ti;
      pushSprig(
        tip.x + Math.cos(fa) * 0.07,
        tip.y + 0.10 + (f % 2) * 0.03,
        tip.z + Math.sin(fa) * 0.07,
        0.2,
        fa,
        0.2,
        1.5,
        1.8,
        1.5,
        plumeriaBlooms[(f + ti) % plumeriaBlooms.length]
      );
    }
  });

  // B. Central Planter Concentric Golden-Angle Spiral Flower Bed (240 Layered Sprigs + Stems)
  const goldenAngle = 2.399963229728653;
  for (let p = 0; p < 240; p++) {
    const frac = p / 240;
    const r = 0.30 + Math.sqrt(frac) * 0.82;
    const theta = p * goldenAngle;
    const sx = PL.x + Math.cos(theta) * r;
    const sz = PL.z + Math.sin(theta) * r;

    // Mound contour: arched high in middle, spilling slightly over outer stone lip
    const archY = 0.31 + (1 - frac) * 0.12; // gentle mound inside the rim (soil top = 0.26)
    const sy = archY + (rng() - 0.5) * 0.04;

    if (p % 3 === 0) {
      pushStem(sx, sy - 0.08, sz, (rng() - 0.5) * 0.4, theta, (rng() - 0.5) * 0.4, 0.85);
    }

    let col;
    let sc;
    if (frac < 0.32) {
      // Inner ring: Broad deep-emerald and chartreuse hosta/fern foliage
      const innerCols = [0x14532d, 0x15803d, 0x3f6212, 0x4d7c0f];
      col = innerCols[p % innerCols.length];
      sc = 1.25 + (p % 3) * 0.12;
    } else if (frac < 0.72) {
      // Mid ring: Dense Ixora and Hibiscus shrubs with scarlet, marigold & sunny yellow blossoms
      if (p % 3 === 0) {
        const midBlossoms = [0xef4444, 0xf97316, 0xfacc15];
        col = midBlossoms[p % midBlossoms.length];
        sc = 0.92;
      } else {
        col = p % 2 === 0 ? 0x15803d : 0x166534;
        sc = 1.12;
      }
    } else {
      // Outer rim: Cascading Bougainvillea magenta/rose sprigs spilling over lip
      const bougainvilleaCols = [0xe11d48, 0xd946ef, 0xfb7185, 0x15803d];
      col = bougainvilleaCols[p % bougainvilleaCols.length];
      sc = 0.98 + rng() * 0.25;
    }

    pushSprig(
      sx,
      sy,
      sz,
      (rng() - 0.5) * 0.65,
      theta + rng() * 0.5,
      (rng() - 0.5) * 0.65,
      sc,
      sc * 0.95,
      sc,
      col
    );
  }

  // C. Perimeter Manicured Boxwood Hedges & Floral Shrubs (Dense Multi-Layer Clumps + Sprigs + Blooms)
  const hedgeClumpsData = [];
  const hedgeBloomsData = [];

  // Higher-polygon subdivided icosahedron (detail=1, 80 faces) with organic botanical perturbation
  const hedgeClumpGeo = track(new THREE.IcosahedronGeometry(0.18, 1));
  const _clumpPos = hedgeClumpGeo.attributes.position;
  for (let i = 0; i < _clumpPos.count; i++) {
    const x = _clumpPos.getX(i);
    const y = _clumpPos.getY(i);
    const z = _clumpPos.getZ(i);
    const len = Math.hypot(x, y, z);
    if (len > 0.001) {
      const nx = x / len;
      const ny = y / len;
      const nz = z / len;
      // Organic multi-scale shrub ruffle to break up spherical symmetry
      const ruffle = 1.0 + 0.11 * Math.sin(nx * 8.0 + ny * 6.0) * Math.cos(nz * 7.0)
                         + 0.07 * Math.sin(nx * 14.0 + nz * 12.0);
      _clumpPos.setXYZ(i, x * ruffle, y * ruffle, z * ruffle);
    }
  }
  hedgeClumpGeo.computeVertexNormals();

  const hedgeClumpMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      flatShading: true
    })
  );

  // Higher-polygon floral bloom rosette (detail=1, 80 faces)
  const hedgeBloomGeo = track(new THREE.IcosahedronGeometry(0.044, 1));
  hedgeBloomGeo.scale(1.12, 0.78, 1.12);
  const hedgeBloomMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      flatShading: true
    })
  );

  const populateHedgeBox = (cx, cz, length, width, targetHeight, rotY, flowerPalette) => {
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);

    // Subtle undulating crest along run length (+/-8% wavy variation)
    const getWavyHeight = (lx) => {
      const wave = Math.sin(lx * 2.5) * 0.055 + Math.cos(lx * 5.1 + 0.8) * 0.035;
      return targetHeight * (1.0 + wave);
    };

    // Stems along run base
    const numStems = Math.max(4, Math.floor(length * 3.2));
    for (let s = 0; s < numStems; s++) {
      const lx = (rng() - 0.5) * (length - 0.2);
      const lz = (rng() - 0.5) * (width * 0.35);
      const wx = cx + lx * cosR - lz * sinR;
      const wz = cz + lx * sinR + lz * cosR;
      pushStem(wx, -0.04, wz, (rng() - 0.5) * 0.22, rng() * Math.PI, (rng() - 0.5) * 0.22, targetHeight * 1.35);
    }

    // Dense Foliage Clumps in 3 overlapping layers (Base, Mid, Crest)
    // Station step along run length
    const stationStep = 0.25;
    const numStations = Math.max(2, Math.floor(length / stationStep));

    for (let st = 0; st <= numStations; st++) {
      const lxCenter = -length * 0.5 + (st / numStations) * length;

      // 1. Base Layer: 2 staggered clumps across depth, sitting on ground (-0.08m)
      [-0.10, 0.10].forEach((zRatio, zi) => {
        const lx = lxCenter + (zi === 0 ? -0.04 : 0.04) + (rng() - 0.5) * 0.04;
        let lz = zRatio * width + (rng() - 0.5) * 0.03;

        let wx = cx + lx * cosR - lz * sinR;
        let wz = cz + lx * sinR + lz * cosR;

        // Obstacle clearance limits:
        // West hedge near entry court paving (edge at x = 17.90):
        if (Math.abs(rotY - Math.PI * 0.5) < 0.01 && Math.abs(cx - 17.55) < 0.1) {
          if (wz >= 33.0 && wz <= 35.0 && wx > 17.82) {
            wx = 17.82;
          }
        }
        // Back hedge near lamp posts at z = 44.43:
        if (rotY === 0 && Math.abs(cz - 44.85) < 0.1) {
          if ((Math.abs(wx - 25.5) < 0.4 || Math.abs(wx - 33.0) < 0.4) && wz < 44.59) {
            wz = 44.59;
          }
        }

        const wy = 0.13 + (rng() - 0.5) * 0.04;
        const s = 1.15 + rng() * 0.18;
        const col = rng() > 0.45 ? 0x14532d : 0x166534;

        hedgeClumpsData.push({
          x: wx, y: wy, z: wz,
          rx: (rng() - 0.5) * 0.25, ry: rng() * Math.PI * 2, rz: (rng() - 0.5) * 0.25,
          sx: s * 1.25, sy: s * 1.05, sz: s * 1.15,
          hexColor: col
        });
      });

      // 2. Mid Layer: 2 staggered clumps across depth, covering the 0.65m compound wall
      [-0.09, 0.09].forEach((zRatio) => {
        const lx = lxCenter + (st % 2 === 0 ? 0.06 : -0.06) + (rng() - 0.5) * 0.04;
        const lz = zRatio * width + (rng() - 0.5) * 0.03;

        let wx = cx + lx * cosR - lz * sinR;
        let wz = cz + lx * sinR + lz * cosR;

        if (Math.abs(rotY - Math.PI * 0.5) < 0.01 && Math.abs(cx - 17.55) < 0.1) {
          if (wz >= 33.0 && wz <= 35.0 && wx > 17.82) {
            wx = 17.82;
          }
        }
        if (rotY === 0 && Math.abs(cz - 44.85) < 0.1) {
          if ((Math.abs(wx - 25.5) < 0.4 || Math.abs(wx - 33.0) < 0.4) && wz < 44.59) {
            wz = 44.59;
          }
        }

        const wy = 0.46 + (rng() - 0.5) * 0.05;
        const s = 1.20 + rng() * 0.20;
        const col = rng() > 0.45 ? 0x166534 : 0x15803d;

        hedgeClumpsData.push({
          x: wx, y: wy, z: wz,
          rx: (rng() - 0.5) * 0.25, ry: rng() * Math.PI * 2, rz: (rng() - 0.5) * 0.25,
          sx: s * 1.25, sy: s * 1.15, sz: s * 1.15,
          hexColor: col
        });
      });

      // 3. Top Crest Layer: clumps along undulating crest standing above 0.65m wall
      const hCrest = getWavyHeight(lxCenter);
      const lxTop = lxCenter + (rng() - 0.5) * 0.05;
      let lzTop = (rng() - 0.5) * (width * 0.20);

      let wxTop = cx + lxTop * cosR - lzTop * sinR;
      let wzTop = cz + lxTop * sinR + lzTop * cosR;

      if (Math.abs(rotY - Math.PI * 0.5) < 0.01 && Math.abs(cx - 17.55) < 0.1) {
        if (wzTop >= 33.0 && wzTop <= 35.0 && wxTop > 17.82) wxTop = 17.82;
      }
      if (rotY === 0 && Math.abs(cz - 44.85) < 0.1) {
        if ((Math.abs(wxTop - 25.5) < 0.4 || Math.abs(wxTop - 33.0) < 0.4) && wzTop < 44.59) wzTop = 44.59;
      }

      const wyTop = -0.08 + hCrest - 0.09;
      const sTop = 1.25 + rng() * 0.18;
      const crestGreens = [0x15803d, 0x1e824c, 0x16a34a, 0x166534];
      const colTop = crestGreens[st % crestGreens.length];

      hedgeClumpsData.push({
        x: wxTop, y: wyTop, z: wzTop,
        rx: (rng() - 0.5) * 0.3, ry: rng() * Math.PI * 2, rz: (rng() - 0.5) * 0.3,
        sx: sTop * 1.25, sy: sTop * 1.05, sz: sTop * 1.18,
        hexColor: colTop
      });
    }

    // Corner junction clumps: fill corner transitions with seamless overlap
    // Junction A: Back Run 1 (cx=20.2, cz=44.85) meets West Hedge (cx=17.55, cz=38.4)
    if (rotY === 0 && Math.abs(cx - 20.2) < 0.1) {
      [-0.15, 0.0, 0.15].forEach((offset) => {
        hedgeClumpsData.push({
          x: 17.80 + offset * 0.5, y: 0.45, z: 44.75 + offset * 0.3,
          rx: 0, ry: 0, rz: 0,
          sx: 1.35, sy: 1.2, sz: 1.25,
          hexColor: 0x166534
        });
        hedgeClumpsData.push({
          x: 17.80 + offset * 0.5, y: 0.85, z: 44.75 + offset * 0.3,
          rx: 0, ry: 0, rz: 0,
          sx: 1.30, sy: 1.1, sz: 1.20,
          hexColor: 0x15803d
        });
      });
    }
    // Junction B: Back Run 3 (cx=36.1, cz=44.85) meets East Hedge (cx=41.35, cz=41.5)
    if (rotY === 0 && Math.abs(cx - 36.1) < 0.1) {
      [-0.15, 0.0, 0.15].forEach((offset) => {
        hedgeClumpsData.push({
          x: 41.25 + offset * 0.3, y: 0.45, z: 44.60 + offset * 0.5,
          rx: 0, ry: 0, rz: 0,
          sx: 1.35, sy: 1.2, sz: 1.25,
          hexColor: 0x166534
        });
        hedgeClumpsData.push({
          x: 41.25 + offset * 0.3, y: 0.85, z: 44.60 + offset * 0.5,
          rx: 0, ry: 0, rz: 0,
          sx: 1.30, sy: 1.1, sz: 1.20,
          hexColor: 0x15803d
        });
      });
    }

    // Small Blossom Clumps (8-12% coverage, nestled on exposed outer face and crest)
    if (flowerPalette && flowerPalette.length > 0) {
      const numBlooms = Math.floor(length * 8.0);
      for (let b = 0; b < numBlooms; b++) {
        const lx = (rng() - 0.5) * (length - 0.15);
        const hCrest = getWavyHeight(lx);

        const onCrest = rng() < 0.32;
        let lz;
        let wy;

        if (onCrest) {
          lz = (rng() - 0.5) * (width * 0.35);
          wy = -0.08 + hCrest + (rng() - 0.5) * 0.04;
        } else {
          // Park interior facing side
          const parkSideSign = (rotY === 0 && cz > 40) || (rotY !== 0 && cx < 30) ? -1 : 1;
          lz = parkSideSign * (width * 0.32 + rng() * 0.08);
          wy = 0.28 + rng() * (hCrest - 0.38);
        }

        let wx = cx + lx * cosR - lz * sinR;
        let wz = cz + lx * sinR + lz * cosR;

        if (Math.abs(rotY - Math.PI * 0.5) < 0.01 && Math.abs(cx - 17.55) < 0.1) {
          if (wz >= 33.0 && wz <= 35.0 && wx > 17.82) wx = 17.82;
        }
        if (rotY === 0 && Math.abs(cz - 44.85) < 0.1) {
          if ((Math.abs(wx - 25.5) < 0.4 || Math.abs(wx - 33.0) < 0.4) && wz < 44.59) wz = 44.59;
        }

        const bScale = 0.95 + rng() * 0.35;
        const bColor = flowerPalette[Math.floor(rng() * flowerPalette.length)];

        hedgeBloomsData.push({
          x: wx, y: wy, z: wz,
          rx: (rng() - 0.5) * 0.4, ry: rng() * Math.PI * 2, rz: (rng() - 0.5) * 0.4,
          sx: bScale, sy: bScale * 0.85, sz: bScale,
          hexColor: bColor
        });
      }
    }

    // Micro-Foliage Sprigs (dense fine leaf texture over the ruffled clump canopy)
    const numSprigs = Math.floor(length * 36);
    for (let i = 0; i < numSprigs; i++) {
      const lx = (rng() - 0.5) * length;
      const hCrest = getWavyHeight(lx);
      const lz = (rng() - 0.5) * (width * 0.55);
      const hFrac = 0.45 + rng() * 0.55;
      const wy = -0.08 + hFrac * hCrest;

      let wx = cx + lx * cosR - lz * sinR;
      let wz = cz + lx * sinR + lz * cosR;

      if (Math.abs(rotY - Math.PI * 0.5) < 0.01 && Math.abs(cx - 17.55) < 0.1) {
        if (wz >= 33.0 && wz <= 35.0 && wx > 17.82) wx = 17.82;
      }
      if (rotY === 0 && Math.abs(cz - 44.85) < 0.1) {
        if ((Math.abs(wx - 25.5) < 0.4 || Math.abs(wx - 33.0) < 0.4) && wz < 44.59) wz = 44.59;
      }

      let col = 0x15803d;
      let sc = 0.95 + rng() * 0.3;
      if (hFrac > 0.82) {
        col = rng() > 0.45 ? 0x22c55e : 0x16a34a;
      } else if (hFrac > 0.62) {
        col = 0x166534;
      }

      pushSprig(
        wx, wy, wz,
        (rng() - 0.5) * 0.6, rng() * Math.PI * 2, (rng() - 0.5) * 0.6,
        sc, sc * 0.9, sc,
        col
      );
    }
  };

  // Trimmed hedges along inner boundary walls & path intersections (bushes 0.96-1.15m tall, standing above 0.65m wall)
  populateHedgeBox(32.0, 31.25, 17.2, 0.55, 0.96, 0, [0xfef08a, 0xffffff, 0xfb7185]); // Front hedge (east of gate)
  populateHedgeBox(17.55, 38.4, 12.3, 0.58, 1.05, Math.PI * 0.5, [0xffffff, 0xfef9c3]); // West boundary hedge
  // Back boundary hedge in three runs, leaving clear gaps for the two back-line shade trees (x = 23.2, 30.0)
  populateHedgeBox(20.2, 44.85, 4.0, 0.6, 1.15, 0, [0xfacc15, 0xffffff]);
  populateHedgeBox(26.6, 44.85, 4.8, 0.6, 1.15, 0, [0xf97316, 0xffffff]);
  populateHedgeBox(36.1, 44.85, 10.2, 0.6, 1.15, 0, [0xfacc15, 0xf97316, 0xffffff]);
  populateHedgeBox(41.35, 41.5, 5.8, 0.58, 1.02, Math.PI * 0.5, [0xe11d48, 0xd946ef]); // East boundary hedge

  // Build the single consolidated InstancedMeshes for stems, sprigs, dense clumps and blooms
  const parkStemsMesh = new THREE.InstancedMesh(stemGeo, woodyBarkMat, stemsData.length);
  parkStemsMesh.userData.neverCull = true;
  parkStemsMesh.userData.excludeFromMerge = true;
  stemsData.forEach((st, idx) => {
    _pos.set(st.x, st.y, st.z);
    _euler.set(st.rx, st.ry, st.rz);
    _quat.setFromEuler(_euler);
    _scale.set(1, st.sy, 1);
    _mat.compose(_pos, _quat, _scale);
    parkStemsMesh.setMatrixAt(idx, _mat);
  });
  parkStemsMesh.instanceMatrix.needsUpdate = true;
  parkStemsMesh.frustumCulled = false;
  parkGroup.add(parkStemsMesh);

  const parkFoliageMesh = new THREE.InstancedMesh(sprigGeo, sprigMat, sprigsData.length);
  parkFoliageMesh.userData.neverCull = true;
  parkFoliageMesh.userData.excludeFromMerge = true;
  sprigsData.forEach((sp, idx) => {
    _pos.set(sp.x, sp.y, sp.z);
    _euler.set(sp.rx, sp.ry, sp.rz);
    _quat.setFromEuler(_euler);
    _scale.set(sp.sx, sp.sy, sp.sz);
    _mat.compose(_pos, _quat, _scale);
    parkFoliageMesh.setMatrixAt(idx, _mat);
    _color.setHex(sp.hexColor);
    parkFoliageMesh.setColorAt(idx, _color);
  });
  parkFoliageMesh.instanceMatrix.needsUpdate = true;
  if (parkFoliageMesh.instanceColor) parkFoliageMesh.instanceColor.needsUpdate = true;
  parkFoliageMesh.castShadow = true;
  parkFoliageMesh.receiveShadow = true;
  parkFoliageMesh.frustumCulled = false;
  parkGroup.add(parkFoliageMesh);

  // Instanced dense foliage clumps (solid volume filling each hedge run)
  const hedgeClumpMesh = new THREE.InstancedMesh(hedgeClumpGeo, hedgeClumpMat, hedgeClumpsData.length);
  hedgeClumpMesh.userData.neverCull = true;
  hedgeClumpMesh.userData.excludeFromMerge = true;
  hedgeClumpsData.forEach((c, idx) => {
    _pos.set(c.x, c.y, c.z);
    _euler.set(c.rx, c.ry, c.rz);
    _quat.setFromEuler(_euler);
    _scale.set(c.sx, c.sy, c.sz);
    _mat.compose(_pos, _quat, _scale);
    hedgeClumpMesh.setMatrixAt(idx, _mat);
    _color.setHex(c.hexColor);
    hedgeClumpMesh.setColorAt(idx, _color);
  });
  hedgeClumpMesh.instanceMatrix.needsUpdate = true;
  if (hedgeClumpMesh.instanceColor) hedgeClumpMesh.instanceColor.needsUpdate = true;
  hedgeClumpMesh.castShadow = true;
  hedgeClumpMesh.receiveShadow = true;
  hedgeClumpMesh.frustumCulled = false;
  parkGroup.add(hedgeClumpMesh);

  // Instanced flower blooms scattered on the outer hedge canopy
  const hedgeBloomMesh = new THREE.InstancedMesh(hedgeBloomGeo, hedgeBloomMat, hedgeBloomsData.length);
  hedgeBloomMesh.userData.neverCull = true;
  hedgeBloomMesh.userData.excludeFromMerge = true;
  hedgeBloomsData.forEach((b, idx) => {
    _pos.set(b.x, b.y, b.z);
    _euler.set(b.rx, b.ry, b.rz);
    _quat.setFromEuler(_euler);
    _scale.set(b.sx, b.sy, b.sz);
    _mat.compose(_pos, _quat, _scale);
    hedgeBloomMesh.setMatrixAt(idx, _mat);
    _color.setHex(b.hexColor);
    hedgeBloomMesh.setColorAt(idx, _color);
  });
  hedgeBloomMesh.instanceMatrix.needsUpdate = true;
  if (hedgeBloomMesh.instanceColor) hedgeBloomMesh.instanceColor.needsUpdate = true;
  hedgeBloomMesh.receiveShadow = true;
  hedgeBloomMesh.frustumCulled = false;
  parkGroup.add(hedgeBloomMesh);

  // ==========================================
  // SECTION 5: AUTHENTIC BENGALURU PARK AMENITIES & STRUCTURES
  // ==========================================

  // 1. Octagonal Walkers' Gazebo / Yoga Mantapa (NW of fountain plaza, open bays face the fountain)
  const gazeboGroup = new THREE.Group();
  gazeboGroup.position.set(GAZEBO_POS.x, -0.18, GAZEBO_POS.z);
  gazeboGroup.rotation.y = GAZEBO_ROT;

  const plinthStep1Geo = track(new THREE.CylinderGeometry(2.32, 2.38, 0.11, 8));
  const plinthStep2Geo = track(new THREE.CylinderGeometry(2.12, 2.18, 0.12, 8));
  const mantapaFloorMat = track(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.65 }));
  const mangaloreTileDarkMat = track(new THREE.MeshStandardMaterial({ color: 0x8a2e10, roughness: 0.76, metalness: 0.03, flatShading: true }));
  const mangaloreTileLightMat = track(new THREE.MeshStandardMaterial({ color: 0xc25b0d, roughness: 0.56, metalness: 0.06, flatShading: true }));

  const plinth1 = new THREE.Mesh(plinthStep1Geo, copingStoneMat);
  plinth1.position.set(0, 0.055, 0);
  plinth1.rotation.y = Math.PI / 8;
  plinth1.receiveShadow = true;
  gazeboGroup.add(plinth1);

  const plinth2 = new THREE.Mesh(plinthStep2Geo, mantapaFloorMat);
  plinth2.position.set(0, 0.17, 0);
  plinth2.rotation.y = Math.PI / 8;
  plinth2.receiveShadow = true;
  gazeboGroup.add(plinth2);

  // 8 Turned Granite Columns & Low Octagonal Stone Perimeter Seating Bench
  const colBaseGeo = track(new THREE.BoxGeometry(0.24, 0.22, 0.24));
  const colShaftGeo = track(new THREE.CylinderGeometry(0.085, 0.105, 1.85, 10));
  const colCapGeo = track(new THREE.CylinderGeometry(0.16, 0.09, 0.18, 8));
  const seatSlabGeo = track(new THREE.BoxGeometry(1.18, 0.08, 0.34));
  const seatSupportGeo = track(new THREE.BoxGeometry(0.16, 0.32, 0.28));

  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI * 2) / 8 + Math.PI / 8;
    const colR = 1.82;
    const cx = Math.cos(ang) * colR;
    const cz = Math.sin(ang) * colR;

    const cBase = new THREE.Mesh(colBaseGeo, copingStoneMat);
    cBase.position.set(cx, 0.34, cz);
    cBase.rotation.y = -ang;
    gazeboGroup.add(cBase);

    const cShaft = new THREE.Mesh(colShaftGeo, pillarMat);
    cShaft.position.set(cx, 1.35, cz);
    cShaft.castShadow = true;
    gazeboGroup.add(cShaft);

    const cCap = new THREE.Mesh(colCapGeo, copingStoneMat);
    cCap.position.set(cx, 2.34, cz);
    gazeboGroup.add(cCap);

    // Register individual pillar collider so player can walk inside the Mantapa
    ctx.addCircleCollider?.(
      GAZEBO_POS.x + cx * Math.cos(GAZEBO_ROT) + cz * Math.sin(GAZEBO_ROT),
      GAZEBO_POS.z - cx * Math.sin(GAZEBO_ROT) + cz * Math.cos(GAZEBO_ROT),
      0.16
    );

    // Leave front-west and front-north bays open as entryways; put stone benches on other 6 sides
    if (i !== 4 && i !== 5) {
      const nextAng = ((i + 1) * Math.PI * 2) / 8 + Math.PI / 8;
      const midAng = (ang + nextAng) * 0.5;
      const benchR = 1.56;
      const bx = Math.cos(midAng) * benchR;
      const bz = Math.sin(midAng) * benchR;

      const slab = new THREE.Mesh(seatSlabGeo, copingStoneMat);
      slab.position.set(bx, 0.56, bz);
      slab.rotation.y = -midAng + Math.PI * 0.5;
      slab.receiveShadow = true;
      slab.userData.staticFreeze = true;
      gazeboGroup.add(slab);

      const sup = new THREE.Mesh(seatSupportGeo, pillarMat);
      sup.position.set(bx, 0.38, bz);
      sup.rotation.y = -midAng + Math.PI * 0.5;
      sup.userData.staticFreeze = true;
      gazeboGroup.add(sup);
    }
  }

  // Double-Tiered Pyramidal Mangalore-Tile Terracotta Roof + Brass Kalasha Finial
  const lowerRoofGeo = track(new THREE.ConeGeometry(2.58, 0.78, 8));
  const upperTierNeckGeo = track(new THREE.CylinderGeometry(1.32, 1.38, 0.22, 8));
  const upperRoofGeo = track(new THREE.ConeGeometry(1.65, 0.68, 8));
  const kalashaBaseGeo = track(new THREE.SphereGeometry(0.11, 10, 10));
  const kalashaSpireGeo = track(new THREE.ConeGeometry(0.06, 0.26, 10));

  const lowerRoof = new THREE.Mesh(lowerRoofGeo, mangaloreTileDarkMat);
  lowerRoof.position.set(0, 2.78, 0);
  lowerRoof.rotation.y = Math.PI / 8;
  lowerRoof.castShadow = true;
  gazeboGroup.add(lowerRoof);

  const upperNeck = new THREE.Mesh(upperTierNeckGeo, copingStoneMat);
  upperNeck.position.set(0, 3.05, 0);
  upperNeck.rotation.y = Math.PI / 8;
  gazeboGroup.add(upperNeck);

  const upperRoof = new THREE.Mesh(upperRoofGeo, mangaloreTileLightMat);
  upperRoof.position.set(0, 3.42, 0);
  upperRoof.rotation.y = Math.PI / 8;
  upperRoof.castShadow = true;
  gazeboGroup.add(upperRoof);

  // Octagonal hip ridge-cap tiles & eave fascia trim (reuses existing copingStoneMat & mangaloreTileDarkMat)
  const _ridgeUp = new THREE.Vector3(0, 1, 0);
  const _ridgeStart = new THREE.Vector3();
  const _ridgeEnd = new THREE.Vector3();
  const _ridgeDir = new THREE.Vector3();

  const lowerRidgeLen = Math.hypot(2.58 - 1.35, 2.76 - 2.39);
  const lowerRidgeGeo = track(new THREE.CylinderGeometry(0.030, 0.040, lowerRidgeLen, 6));
  const upperRidgeLen = Math.hypot(1.65 - 0.08, 3.74 - 3.08);
  const upperRidgeGeo = track(new THREE.CylinderGeometry(0.026, 0.038, upperRidgeLen, 6));
  const lowerFasciaLen = 2 * 2.58 * Math.sin(Math.PI / 8) + 0.02;
  const lowerFasciaGeo = track(new THREE.BoxGeometry(lowerFasciaLen, 0.055, 0.045));
  const upperFasciaLen = 2 * 1.65 * Math.sin(Math.PI / 8) + 0.02;
  const upperFasciaGeo = track(new THREE.BoxGeometry(upperFasciaLen, 0.048, 0.040));

  const lowerApothem = 2.58 * Math.cos(Math.PI / 8);
  const upperApothem = 1.65 * Math.cos(Math.PI / 8);

  for (let i = 0; i < 8; i++) {
    const cornerAng = i * (Math.PI / 4) + Math.PI / 8;
    const sc = Math.sin(cornerAng);
    const cc = Math.cos(cornerAng);

    // Lower roof stone-toned ridge cap (eave -> upper neck intersection)
    _ridgeStart.set(sc * 2.58, 2.41, cc * 2.58);
    _ridgeEnd.set(sc * 1.35, 2.78, cc * 1.35);
    _ridgeDir.subVectors(_ridgeEnd, _ridgeStart).normalize();
    const lRidge = new THREE.Mesh(lowerRidgeGeo, copingStoneMat);
    lRidge.position.addVectors(_ridgeStart, _ridgeEnd).multiplyScalar(0.5);
    lRidge.quaternion.setFromUnitVectors(_ridgeUp, _ridgeDir);
    gazeboGroup.add(lRidge);

    // Upper roof dark terracotta ridge cap (high contrast against warmer upper tile sheen)
    _ridgeStart.set(sc * 1.65, 3.10, cc * 1.65);
    _ridgeEnd.set(sc * 0.08, 3.76, cc * 0.08);
    _ridgeDir.subVectors(_ridgeEnd, _ridgeStart).normalize();
    const uRidge = new THREE.Mesh(upperRidgeGeo, mangaloreTileDarkMat);
    uRidge.position.addVectors(_ridgeStart, _ridgeEnd).multiplyScalar(0.5);
    uRidge.quaternion.setFromUnitVectors(_ridgeUp, _ridgeDir);
    uRidge.castShadow = true;
    gazeboGroup.add(uRidge);

    // Eave fascia trim framing the octagonal silhouette cleanly at dusk & noon
    const midAng = i * (Math.PI / 4) + Math.PI / 4;
    const lFascia = new THREE.Mesh(lowerFasciaGeo, copingStoneMat);
    lFascia.position.set(Math.sin(midAng) * lowerApothem, 2.385, Math.cos(midAng) * lowerApothem);
    lFascia.rotation.y = midAng;
    gazeboGroup.add(lFascia);

    const uFascia = new THREE.Mesh(upperFasciaGeo, mangaloreTileDarkMat);
    uFascia.position.set(Math.sin(midAng) * upperApothem, 3.075, Math.cos(midAng) * upperApothem);
    uFascia.rotation.y = midAng;
    uFascia.castShadow = true;
    gazeboGroup.add(uFascia);
  }

  const kalashaBase = new THREE.Mesh(kalashaBaseGeo, goldAccentMat);
  kalashaBase.position.set(0, 3.82, 0);
  gazeboGroup.add(kalashaBase);

  const kalashaSpire = new THREE.Mesh(kalashaSpireGeo, goldAccentMat);
  kalashaSpire.position.set(0, 3.98, 0);
  gazeboGroup.add(kalashaSpire);

  // Overhead Gazebo Ceiling Warm Lantern
  const gazeboChainGeo = track(new THREE.CylinderGeometry(0.015, 0.015, 0.45, 6));
  const gazeboLanternGeo = track(new THREE.SphereGeometry(0.16, 12, 12));
  const gazeboChain = new THREE.Mesh(gazeboChainGeo, wroughtIronMat);
  gazeboChain.position.set(0, 2.38, 0);
  gazeboGroup.add(gazeboChain);

  const gazeboLantern = new THREE.Mesh(gazeboLanternGeo, parkLanternMat);
  gazeboLantern.position.set(0, 2.12, 0);
  gazeboGroup.add(gazeboLantern);

  parkGroup.add(gazeboGroup);

  // 2. Upgraded Cast-Iron & Teakwood Slatted Benches (4 Benches Total)
  // BBMP-style dark green park benches with subtle painted wood-grain PBR shading & beveled slats
  const benchWoodSourceTex = track(makePaintedWoodSlatTexture());
  const benchWoodPbr = derivePbrMapsFromTexture('parkBenchWood', benchWoodSourceTex, {
    normalStrength: 1.5,
    roughMin: 0.46,
    roughMax: 0.76,
    maxSize: 256,
    renderer: ctx.renderer
  });
  const benchWoodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x14532d,
      normalMap: benchWoodPbr.normalMap || null,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: benchWoodPbr.roughnessMap || null,
      roughness: benchWoodPbr.roughnessMap ? 1.0 : 0.62,
      metalness: 0.04
    })
  );
  const benchIronMat = track(new THREE.MeshStandardMaterial({ color: 0x0b2b1a, roughness: 0.45, metalness: 0.55 }));

  const seatSlatGeo = track(new RoundedBoxGeometry(1.65, 0.035, 0.09, 1, 0.008));
  const backSlatGeo = track(new RoundedBoxGeometry(1.65, 0.075, 0.03, 1, 0.007));
  const benchLegFrontGeo = track(new THREE.BoxGeometry(0.055, 0.44, 0.065));
  const benchLegRearGeo = track(new THREE.BoxGeometry(0.055, 0.86, 0.065));
  const benchSeatStringerGeo = track(new THREE.BoxGeometry(0.055, 0.05, 0.48));
  const benchArmrestGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.48, 8));
  const benchFootPadGeo = track(new THREE.BoxGeometry(0.11, 0.02, 0.11));

  const benchWoodGeos = [];
  const benchIronGeos = [];

  function createParkBench(bx, bz, rotY = 0) {
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const transformGeo = (g, lx, ly, lz, rx = 0) => {
      const cloned = g.clone();
      if (rx !== 0) cloned.rotateX(rx);
      // Local position -> rotate by rotY -> add bench world pos
      const wx = lx * cosY + lz * sinY + bx;
      const wy = ly - 0.18;
      const wz = -lx * sinY + lz * cosY + bz;
      cloned.rotateY(rotY);
      cloned.translate(wx, wy, wz);
      return cloned;
    };

    // 4 Individual Horizontal Teakwood Seat Slats with visible gaps
    for (let s = 0; s < 4; s++) {
      const sz = -0.15 + s * 0.105;
      benchWoodGeos.push(transformGeo(seatSlatGeo, 0, 0.45, sz));
    }

    // 4 Angled Wooden Backrest Slats with lumbar tilt
    for (let k = 0; k < 4; k++) {
      const ky = 0.56 + k * 0.092;
      const kz = -0.21 - k * 0.018;
      benchWoodGeos.push(transformGeo(backSlatGeo, 0, ky, kz, -0.18));
    }

    // 2 Ornate Black Cast-Iron Side Frames & Armrests
    [-0.72, 0.72].forEach((lx) => {
      benchIronGeos.push(transformGeo(benchLegFrontGeo, lx, 0.22, 0.17));
      benchIronGeos.push(transformGeo(benchLegRearGeo, lx, 0.43, -0.21, -0.10));
      benchIronGeos.push(transformGeo(benchSeatStringerGeo, lx, 0.42, -0.02));
      benchIronGeos.push(transformGeo(benchArmrestGeo, lx, 0.61, -0.02, Math.PI * 0.47));
      benchIronGeos.push(transformGeo(benchFootPadGeo, lx, 0.01, 0.17));
      benchIronGeos.push(transformGeo(benchFootPadGeo, lx, 0.01, -0.17));
    });

    const halfX = Math.abs(cosY) * 0.88 + Math.abs(sinY) * 0.35;
    const halfZ = Math.abs(sinY) * 0.88 + Math.abs(cosY) * 0.35;
    ctx.addBoxCollider?.({ minX: bx - halfX, maxX: bx + halfX, minZ: bz - halfZ, maxZ: bz + halfZ });
  }

  // Three benches ring the fountain plaza, all facing the fountain (225 deg bench removed for >=1.0m gym clearance)
  [35, 325, 135].forEach((deg) => {
    const a = (deg * Math.PI) / 180;
    const bx = FOUNTAIN_POS.x + Math.cos(a) * 1.7;
    const bz = FOUNTAIN_POS.z + Math.sin(a) * 1.7;
    createParkBench(bx, bz, Math.atan2(-Math.cos(a), -Math.sin(a)));
  });
  // One bench for parents, on the loop's inner edge facing the playground
  createParkBench(34.3, 41.95, Math.PI);

  if (benchWoodGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(benchWoodGeos, false);
    benchWoodGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, benchWoodMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (benchIronGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(benchIronGeos, false);
    benchIronGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, benchIronMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }

  // 3. BBMP Open-Air Gym Zone (Yellow & Forest Green Fitness Machines at X = 23.5..24.9, Z = 39.5..42.5)
  const gymYellowMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.45, roughness: 0.35 }));
  const gymGreenMat = track(new THREE.MeshStandardMaterial({ color: 0x16a34a, metalness: 0.45, roughness: 0.38 }));
  const gymRubberMat = track(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 }));

  // Machine 1: Double Air-Walker / Sky-Stepper (X = 24.2, Z = 40.2)
  const airWalkerGroup = new THREE.Group();
  airWalkerGroup.position.set(23.7, -0.18, 36.1);

  const awMainPostGeo = track(new THREE.CylinderGeometry(0.06, 0.065, 1.35, 10));
  const awArchBarGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 1.35, 10));
  const awLegTubeGeo = track(new THREE.CylinderGeometry(0.026, 0.026, 1.05, 8));
  const awFootplateGeo = track(new THREE.BoxGeometry(0.18, 0.04, 0.36));
  const awHandgripGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 8));

  const awPost = new THREE.Mesh(awMainPostGeo, gymGreenMat);
  awPost.position.set(0, 0.67, 0);
  awPost.castShadow = true;
  airWalkerGroup.add(awPost);

  const awCrossBar = new THREE.Mesh(awArchBarGeo, gymYellowMat);
  awCrossBar.rotation.z = Math.PI * 0.5;
  awCrossBar.position.set(0, 1.25, 0);
  airWalkerGroup.add(awCrossBar);

  const airWalkerPendulumL = new THREE.Group();
  airWalkerPendulumL.position.set(-0.34, 1.22, 0);
  const awLegL = new THREE.Mesh(awLegTubeGeo, gymYellowMat);
  awLegL.position.set(0, -0.48, 0);
  const awFootL = new THREE.Mesh(awFootplateGeo, gymRubberMat);
  awFootL.position.set(0, -0.98, 0.06);
  const awGripL = new THREE.Mesh(awHandgripGeo, gymRubberMat);
  awGripL.position.set(0, 0.16, 0);
  airWalkerPendulumL.add(awLegL, awFootL, awGripL);
  airWalkerGroup.add(airWalkerPendulumL);

  const airWalkerPendulumR = new THREE.Group();
  airWalkerPendulumR.position.set(0.34, 1.22, 0);
  const awLegR = new THREE.Mesh(awLegTubeGeo, gymYellowMat);
  awLegR.position.set(0, -0.48, 0);
  const awFootR = new THREE.Mesh(awFootplateGeo, gymRubberMat);
  awFootR.position.set(0, -0.98, 0.06);
  const awGripR = new THREE.Mesh(awHandgripGeo, gymRubberMat);
  awGripR.position.set(0, 0.16, 0);
  airWalkerPendulumR.add(awLegR, awFootR, awGripR);
  airWalkerGroup.add(airWalkerPendulumR);

  parkGroup.add(airWalkerGroup);
  ctx.addBoxCollider?.({ minX: 23.05, maxX: 24.35, minZ: 35.65, maxZ: 36.55 }, { isJumpable: true, jumpClearance: 0.45 });

  // Machine 2: Triple Waist-Twister & Tai-Chi Shoulder Wheels (X = 24.2, Z = 41.8)
  const twisterGroup = new THREE.Group();
  twisterGroup.position.set(25.9, -0.18, 36.1);

  const twCenterPostGeo = track(new THREE.CylinderGeometry(0.065, 0.07, 1.55, 10));
  const twDiscGeo = track(new THREE.CylinderGeometry(0.24, 0.25, 0.05, 16));
  const twHandleRingGeo = track(new THREE.TorusGeometry(0.22, 0.022, 8, 18));
  const twWheelGeo = track(new THREE.TorusGeometry(0.28, 0.024, 8, 20));
  const twSpokeGeo = track(new THREE.CylinderGeometry(0.015, 0.015, 0.54, 6));

  const twPost = new THREE.Mesh(twCenterPostGeo, gymGreenMat);
  twPost.position.set(0, 0.77, 0);
  twPost.castShadow = true;
  twisterGroup.add(twPost);

  const twGripRing = new THREE.Mesh(twHandleRingGeo, gymYellowMat);
  twGripRing.rotation.x = Math.PI * 0.5;
  twGripRing.position.set(0, 1.12, 0);
  twisterGroup.add(twGripRing);

  const twisterDiscs = [];
  for (let d = 0; d < 3; d++) {
    const da = (d * Math.PI * 2) / 3;
    const discPivot = new THREE.Group();
    discPivot.position.set(Math.cos(da) * 0.52, 0.06, Math.sin(da) * 0.52);
    const disc = new THREE.Mesh(twDiscGeo, gymYellowMat);
    const tread = new THREE.Mesh(awFootplateGeo, gymRubberMat);
    tread.scale.set(0.85, 0.6, 0.85);
    tread.position.set(0, 0.02, 0);
    discPivot.add(disc, tread);
    twisterGroup.add(discPivot);
    twisterDiscs.push(discPivot);
  }

  // Twin Overhead Tai-Chi Spinner Wheels
  const taiChiWheelL = new THREE.Group();
  taiChiWheelL.position.set(-0.32, 1.38, 0.14);
  const wRingL = new THREE.Mesh(twWheelGeo, gymYellowMat);
  const wSpokeL1 = new THREE.Mesh(twSpokeGeo, gymGreenMat);
  const wSpokeL2 = new THREE.Mesh(twSpokeGeo, gymGreenMat);
  wSpokeL2.rotation.z = Math.PI * 0.5;
  taiChiWheelL.add(wRingL, wSpokeL1, wSpokeL2);
  twisterGroup.add(taiChiWheelL);

  const taiChiWheelR = new THREE.Group();
  taiChiWheelR.position.set(0.32, 1.38, 0.14);
  const wRingR = new THREE.Mesh(twWheelGeo, gymYellowMat);
  const wSpokeR1 = new THREE.Mesh(twSpokeGeo, gymGreenMat);
  const wSpokeR2 = new THREE.Mesh(twSpokeGeo, gymGreenMat);
  wSpokeR2.rotation.z = Math.PI * 0.5;
  taiChiWheelR.add(wRingR, wSpokeR1, wSpokeR2);
  twisterGroup.add(taiChiWheelR);

  parkGroup.add(twisterGroup);
  ctx.addBoxCollider?.({ minX: 25.15, maxX: 26.65, minZ: 35.35, maxZ: 36.85 }, { isJumpable: true, jumpClearance: 0.45 });

// ==========================================
  // 4. Heritage Two-Tier Park Fountain with Lotus Pool & Flower Planter (centre of the park, FOUNTAIN_POS)
  // ==========================================
  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(FOUNTAIN_POS.x, -0.18, FOUNTAIN_POS.z);

  // ---- key heights (group space) ----
  const POOL_WATER_Y = 0.345;   // lower basin water surface
  const UPPER_WATER_Y = 0.965;  // upper bowl water surface
  const STREAM_COUNT = 8;       // spillway streams / splash points

  // ---- small helpers ----
  const lathe = (pts, seg = 48) =>
    track(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg));
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const fountainWaterFlowTex = track(makeFountainWaterFlowTexture());
  const fountainPoolTex = track(makeFountainPoolTexture());
  const fountainStoneTex = track(makeFountainStoneTexture());
  const fountainStonePbr = derivePbrMapsFromTexture('parkFountainStone', fountainStoneTex, {
    normalStrength: 1.8,
    roughMin: 0.56,
    roughMax: 0.90,
    maxSize: 256,
    renderer: ctx.renderer
  });
  const fountainStoneMat = track(
    new THREE.MeshStandardMaterial({
      map: fountainStoneTex,
      normalMap: fountainStonePbr.normalMap || null,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: fountainStonePbr.roughnessMap || null,
      bumpMap: fountainStonePbr.normalMap ? null : fountainStoneTex,
      bumpScale: 0.012,
      roughness: fountainStonePbr.roughnessMap ? 1.0 : 0.72,
      metalness: 0.06
    })
  );

  // ---- water materials ----
  const fountainPoolMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.14,
      map: fountainPoolTex,
      bumpMap: fountainPoolTex,
      bumpScale: 0.02,
      roughness: 0.05,
      metalness: 0.12,
      transparent: true,
      opacity: 0.90
    })
  );
  const fountainWaterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.20,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    })
  );
  const fountainWaterfallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd6f1ff,
      emissive: 0x0284c7,
      emissiveIntensity: 0.22,
      map: fountainWaterFlowTex,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  const fountainDropletMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.45,
      roughness: 0.05,
      metalness: 0.0,
      transparent: true,
      opacity: 0.75,
      depthWrite: false
    })
  );
  const fountainFoamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf0f9ff,
      transparent: true,
      opacity: 0.70,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  const fountainRippleMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );

  // A. Two-step granite plinth
  const ftStep1 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.66, 0.68, 0.06, 48)), copingStoneMat);
  ftStep1.position.set(0, 0.03, 0);
  ftStep1.receiveShadow = true;
  fountainGroup.add(ftStep1);

  const ftStep2 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.60, 0.62, 0.05, 48)), pillarMat);
  ftStep2.position.set(0, 0.085, 0);
  ftStep2.receiveShadow = true;
  fountainGroup.add(ftStep2);

  // B. Lower basin (moulded profile: foot, belly, overhanging coping, inner wall, floor)
  const lowerBasinGeo = lathe([
    [0.00, 0.10], [0.40, 0.10], [0.44, 0.125], [0.47, 0.16], [0.495, 0.22],
    [0.505, 0.30], [0.512, 0.345],
    [0.540, 0.358], [0.552, 0.378], [0.540, 0.398], [0.510, 0.405],   // rounded coping
    [0.485, 0.400], [0.470, 0.385], [0.460, 0.360],                    // inner lip
    [0.460, 0.300], [0.00, 0.300]                                      // inner wall + pool floor
  ]);
  const lowerBasin = new THREE.Mesh(lowerBasinGeo, fountainStoneMat);
  lowerBasin.castShadow = true;
  lowerBasin.receiveShadow = true;
  fountainGroup.add(lowerBasin);

  // Pool water surface (sits ~6cm below the coping like a real filled basin)
  const lowerWaterMesh = new THREE.Mesh(track(new THREE.CircleGeometry(0.466, 48)), fountainPoolMat);
  lowerWaterMesh.rotation.x = -Math.PI * 0.5;
  lowerWaterMesh.position.set(0, POOL_WATER_Y, 0);
  lowerWaterMesh.receiveShadow = true;
  fountainGroup.add(lowerWaterMesh);

  // 4 bronze lion-mask medallions on the basin belly
  const medallionDiscGeo = track(new THREE.CylinderGeometry(0.040, 0.040, 0.014, 20));
  const medallionBossGeo = track(new THREE.SphereGeometry(0.020, 10, 8));
  for (let m = 0; m < 4; m++) {
    const a = (m * Math.PI) / 2 + Math.PI / 4;
    const holder = new THREE.Group();
    holder.rotation.y = a;
    const disc = new THREE.Mesh(medallionDiscGeo, goldAccentMat);
    disc.rotation.x = Math.PI * 0.5;
    disc.position.set(0, 0.265, 0.506);
    holder.add(disc);
    const boss = new THREE.Mesh(medallionBossGeo, goldAccentMat);
    boss.scale.set(1, 1, 0.55);
    boss.position.set(0, 0.265, 0.514);
    holder.add(boss);
    fountainGroup.add(holder);
  }

  // C. Baluster-style central pedestal
  const pedestalGeo = lathe([
    [0.00, 0.30], [0.19, 0.30], [0.19, 0.325], [0.15, 0.335], [0.12, 0.360],
    [0.095, 0.400], [0.085, 0.450], [0.100, 0.500], [0.135, 0.550], [0.145, 0.595],
    [0.125, 0.640], [0.095, 0.670], [0.085, 0.700], [0.105, 0.730], [0.150, 0.755],
    [0.190, 0.775], [0.00, 0.800]
  ], 32);
  const pedestal = new THREE.Mesh(pedestalGeo, pillarMat);
  pedestal.castShadow = true;
  fountainGroup.add(pedestal);

  // D. Upper shallow bowl with rolled coping
  const upperBowlGeo = lathe([
    [0.00, 0.800], [0.07, 0.800], [0.11, 0.820], [0.18, 0.865], [0.25, 0.925],
    [0.29, 0.970], [0.31, 0.992], [0.320, 1.002], [0.310, 1.012], [0.290, 1.012],
    [0.272, 0.995], [0.20, 0.945], [0.10, 0.915], [0.00, 0.912]
  ], 40);
  const upperBowl = new THREE.Mesh(upperBowlGeo, fountainStoneMat);
  upperBowl.castShadow = true;
  upperBowl.receiveShadow = true;
  fountainGroup.add(upperBowl);

  const upperWaterMesh = new THREE.Mesh(track(new THREE.CircleGeometry(0.234, 36)), fountainPoolMat);
  upperWaterMesh.rotation.x = -Math.PI * 0.5;
  upperWaterMesh.position.set(0, UPPER_WATER_Y, 0);
  fountainGroup.add(upperWaterMesh);

  // 8 bronze weir lips on the bowl rim (where each spillway stream starts)
  const weirLipGeo = track(new THREE.BoxGeometry(0.05, 0.014, 0.07));
  for (let w = 0; w < STREAM_COUNT; w++) {
    const a = (w * Math.PI * 2) / STREAM_COUNT;
    const lip = new THREE.Mesh(weirLipGeo, goldAccentMat);
    lip.position.set(Math.sin(a) * 0.325, 0.996, Math.cos(a) * 0.325);
    lip.rotation.y = a;
    fountainGroup.add(lip);
  }

  // E. Bronze lotus-bud spire + jet nozzle (jet base sits at y ~ 1.105)
  const spireGeo = lathe([
    [0.00, 0.905], [0.070, 0.905], [0.070, 0.930], [0.045, 0.960], [0.034, 1.000],
    [0.052, 1.030], [0.056, 1.050], [0.046, 1.075], [0.028, 1.095], [0.020, 1.104],
    [0.012, 1.104], [0.00, 1.100]
  ], 20);
  const spire = new THREE.Mesh(spireGeo, goldAccentMat);
  spire.castShadow = true;
  fountainGroup.add(spire);

  // F. Ballistic jet + spray
  const JET_BASE_Y   = 1.104;                 // nozzle tip
  const JET_G        = 2.2;                   // gravity (scene units / s^2)
  const JET_V0       = 1.60;                  // launch speed -> apex ~ V0^2/(2g) = 0.58 above nozzle
  const JET_LAND_Y   = UPPER_WATER_Y + 0.004; // spray lands on the upper bowl water
  const JET_CORE_H   = 0.40;                  // solid water column before it breaks up
  const NUM_ARCS     = 28;                    // individual water threads
  const BEADS_PER_ARC = 20;                   // segments per thread
  const BEAD_DT      = 0.07;                  // seconds between consecutive beads
  const NUM_FOUNTAIN_DROPLETS = NUM_ARCS * BEADS_PER_ARC;

  // Solid core column (thin, tapering upward, pulses slightly in the animation)
  const fountainJetGeo = track(new THREE.CylinderGeometry(0.004, 0.011, JET_CORE_H, 10, 1, true));
  const fountainJetMesh = new THREE.Mesh(fountainJetGeo, fountainWaterMat);
  fountainJetMesh.position.set(0, JET_BASE_Y + JET_CORE_H * 0.5, 0);
  fountainGroup.add(fountainJetMesh);

  // Beads: unit-diameter ellipsoid (scale = width, length, width)
  const dropletGeo = track(new THREE.SphereGeometry(0.5, 6, 5));
  const fountainDropletsInst = new THREE.InstancedMesh(dropletGeo, fountainDropletMat, NUM_FOUNTAIN_DROPLETS);
  fountainDropletsInst.userData.neverCull = true;
  fountainDropletsInst.userData.excludeFromMerge = true;
  fountainDropletsInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fountainDropletsInst.frustumCulled = false;
  fountainGroup.add(fountainDropletsInst);

  // Per-thread launch data. First 6 threads go (almost) straight up = the core.
  // The rest tilt slightly outward, so they rise together, then fan out and fall as an umbrella.
  const jetArcs = [];
  for (let i = 0; i < NUM_ARCS; i++) {
    const core = i < 6;
    const sinPsi = core ? 0.004 + hash(i + 11) * 0.02 : 0.03 + hash(i + 11) * 0.065;
    const speed  = JET_V0 * (core ? 1.0 : 0.90 + hash(i + 23) * 0.10);
    const vh = speed * sinPsi;                               // horizontal speed
    const vy = speed * Math.sqrt(1 - sinPsi * sinPsi);       // vertical speed
    // time to come back down to the water surface (solve y0 + vy t - g t^2 / 2 = landY)
    const T = (vy + Math.sqrt(vy * vy + 2 * JET_G * (JET_BASE_Y - JET_LAND_Y))) / JET_G;
    const P = T + BEADS_PER_ARC * BEAD_DT;
    jetArcs.push({
      cx: Math.cos((i / NUM_ARCS) * Math.PI * 2 + hash(i + 7) * 0.5),
      cz: Math.sin((i / NUM_ARCS) * Math.PI * 2 + hash(i + 7) * 0.5),
      vh, vy, T, P,
      phase: hash(i + 31) * P
    });
  }

  const _jetUp = new THREE.Vector3(0, 1, 0);
  const _jetVel = new THREE.Vector3();
  const _jetObj = new THREE.Object3D();

  const updateFountainJet = (time) => {
    // core column breathes a little
    const pulse = 1 + 0.03 * Math.sin(time * 9.0) + 0.02 * Math.sin(time * 13.7 + 1.3);
    fountainJetMesh.scale.set(1, pulse, 1);
    fountainJetMesh.position.y = JET_BASE_Y + JET_CORE_H * 0.5 * pulse;

    let n = 0;
    for (let i = 0; i < NUM_ARCS; i++) {
      const a = jetArcs[i];
      const head = (time + a.phase) % a.P;

      for (let j = 0; j < BEADS_PER_ARC; j++, n++) {
        const age = head - j * BEAD_DT;

        if (age < 0 || age > a.T) {                // not in flight -> hide
          _jetObj.scale.set(0, 0, 0);
          _jetObj.updateMatrix();
          fountainDropletsInst.setMatrixAt(n, _jetObj.matrix);
          continue;
        }

        // ballistic motion: constant horizontal speed, gravity pulls vertical speed down
        const vyNow = a.vy - JET_G * age;
        _jetObj.position.set(
          a.cx * a.vh * age,
          JET_BASE_Y + a.vy * age - 0.5 * JET_G * age * age,
          a.cz * a.vh * age
        );

        // orient + stretch along velocity -> beads join into a smooth curved thread
        _jetVel.set(a.cx * a.vh, vyNow, a.cz * a.vh);
        const speed = _jetVel.length();
        _jetObj.quaternion.setFromUnitVectors(_jetUp, _jetVel.divideScalar(speed));

        const t01 = age / a.T;
        const breakup = THREE.MathUtils.smoothstep(t01, 0.35, 0.70);
        // rising: thin continuous thread (overlapping ellipsoids), falling: tiny rounded droplets
        const threadLen = speed * BEAD_DT * 1.25;               // overlaps neighbours -> no gaps
        const dropLen = 0.014 + 0.008 * (((j * 7 + i * 3) % 5) / 4);   // 1.4-2.2 cm
        const len = THREE.MathUtils.lerp(threadLen, dropLen, breakup);
        const thick = THREE.MathUtils.lerp(
          0.0065 + 0.004 * t01,                                  // thread width (6.5-10 mm)
          0.010 + 0.003 * (((j * 3 + i) % 4) / 3),               // droplet width (10-13 mm)
          breakup
        );
        _jetObj.scale.set(thick, Math.max(len, 0.004), thick);

        _jetObj.updateMatrix();
        fountainDropletsInst.setMatrixAt(n, _jetObj.matrix);
      }
    }
    fountainDropletsInst.instanceMatrix.needsUpdate = true;
  };

  // G. 8 parabolic spillway streams (upper bowl lip -> lower pool)
  const fountainWaterfalls = [];
  const STREAM_TOP_Y = 0.990;
  const STREAM_DROP = STREAM_TOP_Y - (POOL_WATER_Y + 0.003);
  const makeWaterfallMesh = (angleY) => {
    const geo = track(new THREE.BufferGeometry());
    const rows = 10;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      const y = STREAM_TOP_Y - v * STREAM_DROP;
      const rad = 0.355 + 0.070 * Math.sqrt(v);  // horizontal throw ~ sqrt(fall) (projectile arc)
      const width = 0.050 * (1.0 + 0.45 * v);    // stream spreads as it falls

      positions.push(-width * 0.5, y, rad);
      uvs.push(0, v * 2.0);
      positions.push(width * 0.5, y, rad);
      uvs.push(1, v * 2.0);
    }
    for (let r = 0; r < rows; r++) {
      const i0 = r * 2, i1 = r * 2 + 1, i2 = (r + 1) * 2, i3 = (r + 1) * 2 + 1;
      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const m = new THREE.Mesh(geo, fountainWaterfallMat);
    m.rotation.y = angleY;
    return m;
  };

  for (let k = 0; k < STREAM_COUNT; k++) {
    const wf = makeWaterfallMesh((k * Math.PI * 2) / STREAM_COUNT);
    fountainGroup.add(wf);
    fountainWaterfalls.push(wf);
  }

  // H. Splash foam + ripple rings (where each stream lands, plus upper bowl)
  const fountainSplashFoams = [];
  const fountainRippleRings = [];

  const foamGeo = track(new THREE.RingGeometry(0.014, 0.045, 14));
  const rippleGeo = track(new THREE.RingGeometry(0.010, 0.030, 18));
  const SPLASH_R = 0.405;
  const SPLASH_Y = POOL_WATER_Y + 0.004;

  for (let k = 0; k < STREAM_COUNT; k++) {
    const kang = (k * Math.PI * 2) / STREAM_COUNT;
    const px = Math.sin(kang) * SPLASH_R;
    const pz = Math.cos(kang) * SPLASH_R;

    const foamMesh = new THREE.Mesh(foamGeo, fountainFoamMat);
    foamMesh.rotation.x = -Math.PI * 0.5;
    foamMesh.position.set(px, SPLASH_Y, pz);
    fountainGroup.add(foamMesh);
    fountainSplashFoams.push(foamMesh);

    for (let j = 0; j < 2; j++) {
      const ripMat = track(fountainRippleMat.clone());
      const ripMesh = new THREE.Mesh(rippleGeo, ripMat);
      ripMesh.rotation.x = -Math.PI * 0.5;
      ripMesh.position.set(px, SPLASH_Y, pz);
      fountainGroup.add(ripMesh);
      fountainRippleRings.push({ mesh: ripMesh, mat: ripMat, phase: j / 2, isUpper: false });
    }
  }

  for (let j = 0; j < 3; j++) {
    const ripMat = track(fountainRippleMat.clone());
    const ripMesh = new THREE.Mesh(rippleGeo, ripMat);
    ripMesh.rotation.x = -Math.PI * 0.5;
    ripMesh.position.set(0, UPPER_WATER_Y + 0.004, 0);
    fountainGroup.add(ripMesh);
    fountainRippleRings.push({ mesh: ripMesh, mat: ripMat, phase: j / 3, isUpper: true });
  }

  // I. Lily pads + proper layered lotus blossoms
  const lilyPadMat = track(new THREE.MeshStandardMaterial({ color: 0x1f7a3a, roughness: 0.45, side: THREE.DoubleSide }));
  const lotusPinkMat = track(new THREE.MeshStandardMaterial({ color: 0xdb2777, roughness: 0.45 }));
  const lotusSoftPinkMat = track(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.45 }));
  const lotusBlushMat = track(new THREE.MeshStandardMaterial({ color: 0xfbcfe8, roughness: 0.45 }));
  const lotusWhiteMat = track(new THREE.MeshStandardMaterial({ color: 0xfdf4ff, roughness: 0.45 }));
  const lotusYellowMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 }));

  const fountainLilyPads = [];
  const fountainLotusBlossoms = [];

  // Lower pool pads (keep clear of the pedestal and the stream landing ring)
  const padGeo = track(new THREE.CircleGeometry(0.105, 18, 0.35, Math.PI * 2 - 0.70));
  const padAngles = [0.10, 1.60, 3.40, 4.20, 5.70];
  const padRadii = [0.30, 0.33, 0.31, 0.34, 0.30];
  padAngles.forEach((ang, idx) => {
    const pad = new THREE.Mesh(padGeo, lilyPadMat);
    pad.rotation.x = -Math.PI * 0.5;
    pad.rotation.z = ang * 1.7 + 0.8;
    pad.position.set(Math.cos(ang) * padRadii[idx], POOL_WATER_Y + 0.004, Math.sin(ang) * padRadii[idx]);
    pad.receiveShadow = true;
    fountainGroup.add(pad);
    fountainLilyPads.push(pad);
  });

  // Upper bowl mini pads
  const upperPadGeo = track(new THREE.CircleGeometry(0.055, 14, 0.35, Math.PI * 2 - 0.70));
  [1.1, 4.3].forEach((uang) => {
    const upad = new THREE.Mesh(upperPadGeo, lilyPadMat);
    upad.rotation.x = -Math.PI * 0.5;
    upad.rotation.z = uang + 0.5;
    upad.position.set(Math.cos(uang) * 0.15, UPPER_WATER_Y + 0.004, Math.sin(uang) * 0.15);
    fountainGroup.add(upad);
    fountainLilyPads.push(upad);
  });

  // Petal = tapered ellipsoid with its base at the origin, so it can be tilted outward like a real lotus
  const lotusPetalGeo = (() => {
    const g = new THREE.SphereGeometry(1, 10, 8);
    g.scale(0.020, 0.052, 0.007);
    g.translate(0, 0.050, 0);
    return track(g);
  })();
  const lotusPodGeo = track(new THREE.CylinderGeometry(0.016, 0.020, 0.016, 12));

  const lotusBuckets = new Map([
    [lotusYellowMat, []],
    [lotusPinkMat, []],
    [lotusSoftPinkMat, []],
    [lotusBlushMat, []],
    [lotusWhiteMat, []]
  ]);

  const createLotusFlower = (x, y, z, outerMat, innerMat, scale = 1.0) => {
    const pG = lotusPodGeo.clone();
    pG.scale(scale, scale, scale);
    pG.translate(x, y + 0.022 * scale, z);
    lotusBuckets.get(lotusYellowMat)?.push(pG);

    // outer (open), middle, inner (cupped) petal whorls
    const whorls = [
      { n: 8, tilt: 1.05, rad: 0.030, y: 0.004, s: 1.00, mat: outerMat, off: 0.0 },
      { n: 6, tilt: 0.65, rad: 0.020, y: 0.012, s: 0.85, mat: innerMat, off: 0.4 },
      { n: 5, tilt: 0.30, rad: 0.010, y: 0.020, s: 0.62, mat: innerMat, off: 0.2 }
    ];
    whorls.forEach((w) => {
      const bucket = lotusBuckets.get(w.mat);
      if (!bucket) return;
      for (let p = 0; p < w.n; p++) {
        const pang = (p / w.n) * Math.PI * 2 + w.off;
        const petG = lotusPetalGeo.clone();
        petG.scale(w.s * scale, w.s * scale, w.s * scale);
        petG.rotateX(w.tilt);
        petG.rotateY(pang);
        petG.translate(Math.sin(pang) * w.rad * scale + x, w.y * scale + y, Math.cos(pang) * w.rad * scale + z);
        bucket.push(petG);
      }
    });
  };

  const lotusAt = (ang, r) => [Math.cos(ang) * r, Math.sin(ang) * r];
  let lp = lotusAt(0.90, 0.29);
  createLotusFlower(lp[0], POOL_WATER_Y, lp[1], lotusPinkMat, lotusSoftPinkMat, 1.25);
  lp = lotusAt(2.50, 0.28);
  createLotusFlower(lp[0], POOL_WATER_Y, lp[1], lotusSoftPinkMat, lotusBlushMat, 1.15);
  lp = lotusAt(4.90, 0.30);
  createLotusFlower(lp[0], POOL_WATER_Y, lp[1], lotusWhiteMat, lotusBlushMat, 1.10);
  lp = lotusAt(2.80, 0.15);
  createLotusFlower(lp[0], UPPER_WATER_Y, lp[1], lotusSoftPinkMat, lotusBlushMat, 0.70);

  lotusBuckets.forEach((geos, mat) => {
    if (geos.length > 0) {
      const mergedGeo = BufferGeometryUtils.mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      const m = new THREE.Mesh(mergedGeo, mat);
      m.userData.staticFreeze = true;
      fountainGroup.add(m);
      track(mergedGeo);
    }
  });

  // J. Raised circular stone planter ring with dense bedding plants
  const planterGeo = lathe([
    [0.69, 0.00], [0.925, 0.00], [0.925, 0.175], [0.880, 0.175], [0.880, 0.130],
    [0.720, 0.130], [0.720, 0.175], [0.690, 0.175]
  ], 64);
  const planter = new THREE.Mesh(planterGeo, fountainStoneMat);
  planter.castShadow = true;
  planter.receiveShadow = true;
  fountainGroup.add(planter);

  const plinthSoil = new THREE.Mesh(track(new THREE.RingGeometry(0.72, 0.88, 64)), pottingSoilMat);
  plinthSoil.rotation.x = -Math.PI * 0.5;
  plinthSoil.position.set(0, 0.150, 0);
  plinthSoil.receiveShadow = true;
  fountainGroup.add(plinthSoil);

  // Foliage clumps + flower heads (instanced, per-instance colours)
  const NUM_FOLIAGE = 110;
  const NUM_BLOOMS = 72;
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  const foliageGeo = track(new THREE.IcosahedronGeometry(0.05, 0));
  const foliageMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, flatShading: true }));
  const foliageInst = new THREE.InstancedMesh(foliageGeo, foliageMat, NUM_FOLIAGE);
  foliageInst.userData.neverCull = true;
  foliageInst.userData.excludeFromMerge = true;
  for (let i = 0; i < NUM_FOLIAGE; i++) {
    const a = (i / NUM_FOLIAGE) * Math.PI * 2 + (hash(i) - 0.5) * 0.1;
    const r = 0.735 + hash(i + 50) * 0.13;
    dummy.position.set(Math.cos(a) * r, 0.165 + hash(i + 90) * 0.02, Math.sin(a) * r);
    const s = 0.85 + hash(i + 130) * 0.6;
    dummy.scale.set(1.4 * s, 0.75 * s, 1.4 * s);
    dummy.rotation.set(0, hash(i + 170) * Math.PI * 2, 0);
    dummy.updateMatrix();
    foliageInst.setMatrixAt(i, dummy.matrix);
    tmpColor.setHSL(0.33 + hash(i + 210) * 0.04, 0.55, 0.16 + hash(i + 250) * 0.09);
    foliageInst.setColorAt(i, tmpColor);
  }
  foliageInst.instanceMatrix.needsUpdate = true;
  if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
  foliageInst.receiveShadow = true;
  fountainGroup.add(foliageInst);

  // marigold orange / yellow, petunia crimson / magenta, jasmine white
  const bloomPalette = [0xea580c, 0xfacc15, 0xe11d48, 0xd946ef, 0xffffff, 0xfacc15, 0xea580c].map(
    (c) => new THREE.Color(c)
  );
  const bloomGeo = track(new THREE.IcosahedronGeometry(0.034, 1));
  bloomGeo.scale(1, 0.7, 1);
  const bloomMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, flatShading: true }));
  const bloomInst = new THREE.InstancedMesh(bloomGeo, bloomMat, NUM_BLOOMS);
  bloomInst.userData.neverCull = true;
  bloomInst.userData.excludeFromMerge = true;
  for (let i = 0; i < NUM_BLOOMS; i++) {
    const a = (i / NUM_BLOOMS) * Math.PI * 2 + (hash(i + 300) - 0.5) * 0.08;
    const r = 0.745 + hash(i + 340) * 0.11;
    dummy.position.set(Math.cos(a) * r, 0.195 + hash(i + 380) * 0.03, Math.sin(a) * r);
    const s = 0.8 + hash(i + 420) * 0.5;
    dummy.scale.set(s, s, s);
    dummy.rotation.set(0, hash(i + 460) * Math.PI * 2, 0);
    dummy.updateMatrix();
    bloomInst.setMatrixAt(i, dummy.matrix);
    bloomInst.setColorAt(i, bloomPalette[Math.floor(hash(i + 500) * bloomPalette.length)]);
  }
  bloomInst.instanceMatrix.needsUpdate = true;
  if (bloomInst.instanceColor) bloomInst.instanceColor.needsUpdate = true;
  bloomInst.castShadow = false;
  fountainGroup.add(bloomInst);

  // K. 2 fluttering butterflies (4-wing shape + body)
  const butterflyWingGeo = track(new THREE.BufferGeometry());
  const bWingPos = [
    // right upper / right lower
    0, 0, 0,   0.040, 0.050, 0,   0.075, 0.015, 0,
    0, 0, 0,   0.075, 0.015, 0,   0.045, -0.040, 0,
    // left upper / left lower
    0, 0, 0,  -0.075, 0.015, 0,  -0.040, 0.050, 0,
    0, 0, 0,  -0.045, -0.040, 0, -0.075, 0.015, 0
  ];
  butterflyWingGeo.setAttribute('position', new THREE.Float32BufferAttribute(bWingPos, 3));
  butterflyWingGeo.computeVertexNormals();

  const bfBodyGeo = track(new THREE.CylinderGeometry(0.003, 0.004, 0.045, 6));
  const bfBodyMat = track(new THREE.MeshBasicMaterial({ color: 0x1f2937 }));
  const bfMat1 = track(new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide }));
  const bfMat2 = track(new THREE.MeshBasicMaterial({ color: 0x06b6d4, side: THREE.DoubleSide }));

  const fountainBfGroup1 = new THREE.Group();
  const fountainBfMesh1 = new THREE.Mesh(butterflyWingGeo, bfMat1);
  fountainBfGroup1.add(fountainBfMesh1);
  fountainBfGroup1.add(new THREE.Mesh(bfBodyGeo, bfBodyMat));
  fountainGroup.add(fountainBfGroup1);

  const fountainBfGroup2 = new THREE.Group();
  const fountainBfMesh2 = new THREE.Mesh(butterflyWingGeo, bfMat2);
  fountainBfGroup2.add(fountainBfMesh2);
  fountainBfGroup2.add(new THREE.Mesh(bfBodyGeo, bfBodyMat));
  fountainGroup.add(fountainBfGroup2);

  parkGroup.add(fountainGroup);
  // Footprint now includes the 0.925-radius planter curb
  ctx.addCircleCollider?.(FOUNTAIN_POS.x, FOUNTAIN_POS.z, 0.92);

  // ==========================================
  // SECTION 6: RE-ENGINEERED PLAYGROUND EQUIPMENT (DETAILED & KINEMATIC-READY)
  // ==========================================

  // 1. Swing Set (X = 37.5, Z = 38.0) with Top-Beam Pivot Groups
  const swingGroup = new THREE.Group();
  swingGroup.position.set(34.3, -0.19, 40.0);

  const swingFrameMat = track(new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.5, roughness: 0.38 }));
  const swingGussetMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.4, roughness: 0.4 }));
  const swingSeatMat = track(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }));
  const chainMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.25 }));

  const topBeamGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 10));
  const aLegGeo = track(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 10));
  const aTieBarGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 1.02, 8));
  const gussetGeo = track(new THREE.BoxGeometry(0.14, 0.26, 0.48));
  const clevisGeo = track(new THREE.CylinderGeometry(0.075, 0.075, 0.08, 10));
  const chainGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 1.95, 6));
  const seatGeo = track(new THREE.BoxGeometry(0.54, 0.045, 0.24));
  const seatBumperGeo = track(new THREE.BoxGeometry(0.56, 0.055, 0.26));

  const topBeam = new THREE.Mesh(topBeamGeo, swingFrameMat);
  topBeam.rotation.z = Math.PI / 2;
  topBeam.position.set(0, 2.5, 0);
  topBeam.castShadow = true;
  swingGroup.add(topBeam);

  [-1.8, 1.8].forEach((lx) => {
    // Front leg: negative tilt so top converges at top beam (z ~ 0) and bottom spreads forward to ground
    const frontLeg = new THREE.Mesh(aLegGeo, swingFrameMat);
    frontLeg.position.set(lx, 1.25, 0.44);
    frontLeg.rotation.x = -0.332;
    frontLeg.castShadow = true;
    swingGroup.add(frontLeg);

    // Rear leg: positive tilt so top converges at top beam (z ~ 0) and bottom spreads rearward to ground
    const rearLeg = new THREE.Mesh(aLegGeo, swingFrameMat);
    rearLeg.position.set(lx, 1.25, -0.44);
    rearLeg.rotation.x = 0.332;
    rearLeg.castShadow = true;
    swingGroup.add(rearLeg);

    // Horizontal spreader tie bar forming the crossbar of the 'A'
    const tieBar = new THREE.Mesh(aTieBarGeo, swingFrameMat);
    tieBar.rotation.x = Math.PI * 0.5;
    tieBar.position.set(lx, 0.88, 0);
    tieBar.castShadow = false;
    swingGroup.add(tieBar);

    // Top beam connection gusset
    const gusset = new THREE.Mesh(gussetGeo, swingGussetMat);
    gusset.position.set(lx, 2.44, 0);
    swingGroup.add(gusset);
  });

  const buildSwingAssembly = (sx) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 2.5, 0);

    [-0.22, 0.22].forEach((cx) => {
      const clevis = new THREE.Mesh(clevisGeo, swingGussetMat);
      clevis.rotation.z = Math.PI * 0.5;
      clevis.position.set(cx, 0, 0);
      pivot.add(clevis);

      const chain = new THREE.Mesh(chainGeo, chainMat);
      chain.position.set(cx, -1.02, 0);
      pivot.add(chain);
    });

    const bumper = new THREE.Mesh(seatBumperGeo, gymRubberMat);
    bumper.position.set(0, -2.0, 0);
    pivot.add(bumper);

    const seat = new THREE.Mesh(seatGeo, swingSeatMat);
    seat.position.set(0, -1.99, 0);
    seat.castShadow = true;
    pivot.add(seat);

    swingGroup.add(pivot);
    return pivot;
  };

  const swingPivotL = buildSwingAssembly(-0.8);
  const swingPivotR = buildSwingAssembly(0.8);

  parkGroup.add(swingGroup);
  ctx.addBoxCollider?.({ minX: 32.3, maxX: 36.3, minZ: 39.3, maxZ: 40.7 }, { isJumpable: true, jumpClearance: 0.45 });

  // 2. Playground Slide with Canopy Roof & Engineered Stairs (X = 37.5, Z = 33.3)
  const slideGroup = new THREE.Group();
  slideGroup.position.set(37.2, -0.19, 40.0);

  const slideFrameMat = track(new THREE.MeshStandardMaterial({ color: 0x16a34a, metalness: 0.4, roughness: 0.4 }));
  const slideChuteMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.25, roughness: 0.28 }));
  const slideRoofMat = track(new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45, flatShading: true }));

  // A. Four Tower Stilts & Platform Deck (Platform at Z = +0.20, Y = 1.35)
  const stiltGeo = track(new THREE.CylinderGeometry(0.045, 0.045, 2.55, 10));
  const platformGeo = track(new THREE.BoxGeometry(1.04, 0.06, 1.04));
  const canopyRoofGeo = track(new THREE.ConeGeometry(0.96, 0.58, 4));
  const roofFinialGeo = track(new THREE.SphereGeometry(0.055, 8, 8));

  for (const sx of [-0.48, 0.48]) {
    for (const sz of [-0.28, 0.68]) {
      const stilt = new THREE.Mesh(stiltGeo, slideFrameMat);
      stilt.position.set(sx, 1.275, sz);
      stilt.castShadow = true;
      slideGroup.add(stilt);
    }
  }

  const platform = new THREE.Mesh(platformGeo, slideFrameMat);
  platform.position.set(0, 1.35, 0.20);
  platform.castShadow = true;
  platform.receiveShadow = true;
  slideGroup.add(platform);

  // Playful 4-Post Pyramid Canopy Roof & Finial
  const slideRoof = new THREE.Mesh(canopyRoofGeo, slideRoofMat);
  slideRoof.position.set(0, 2.72, 0.20);
  slideRoof.rotation.y = Math.PI * 0.25;
  slideRoof.castShadow = true;
  slideGroup.add(slideRoof);

  const roofFinial = new THREE.Mesh(roofFinialGeo, goldAccentMat);
  roofFinial.position.set(0, 3.05, 0.20);
  slideGroup.add(roofFinial);

  // B. Safety Enclosure & Porthole Panels
  const sideGuardrailGeo = track(new THREE.BoxGeometry(0.04, 0.65, 0.94));
  const portholeGeo = track(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 16));
  const returnGuardrailGeo = track(new THREE.BoxGeometry(0.22, 0.65, 0.04));
  const topArchBarGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 0.58, 8));

  // West & East safety side walls with decorative viewing portholes
  [-0.50, 0.50].forEach((gx) => {
    const guardrail = new THREE.Mesh(sideGuardrailGeo, swingGussetMat);
    guardrail.position.set(gx, 1.705, 0.20);
    guardrail.castShadow = false;
    slideGroup.add(guardrail);

    const porthole = new THREE.Mesh(portholeGeo, goldAccentMat);
    porthole.rotation.z = Math.PI * 0.5;
    porthole.position.set(gx, 1.75, 0.20);
    slideGroup.add(porthole);
  });

  // Rear doorway returns (+Z = +0.68) leaving open entry for stairs
  [-0.38, 0.38].forEach((rx) => {
    const ret = new THREE.Mesh(returnGuardrailGeo, swingGussetMat);
    ret.position.set(rx, 1.705, 0.68);
    slideGroup.add(ret);
  });
  const rearGrabArch = new THREE.Mesh(topArchBarGeo, swingGussetMat);
  rearGrabArch.rotation.z = Math.PI * 0.5;
  rearGrabArch.position.set(0, 2.05, 0.68);
  slideGroup.add(rearGrabArch);

  // Front threshold returns (-Z = -0.28) leaving open threshold for slide chute
  [-0.38, 0.38].forEach((rx) => {
    const ret = new THREE.Mesh(returnGuardrailGeo, swingGussetMat);
    ret.position.set(rx, 1.705, -0.28);
    slideGroup.add(ret);
  });
  const frontSitBar = new THREE.Mesh(topArchBarGeo, swingGussetMat);
  frontSitBar.rotation.z = Math.PI * 0.5;
  frontSitBar.position.set(0, 1.82, -0.28);
  slideGroup.add(frontSitBar);

  // C. Engineered Staircase with Twin Stringers, 5 Flat Treads & Handrails (at +Z)
  const stairStringerGeo = track(new THREE.CylinderGeometry(0.035, 0.035, 1.70, 10));
  const stairHandrailGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 1.72, 8));
  const balusterGeo = track(new THREE.CylinderGeometry(0.016, 0.016, 0.48, 6));
  const stepTreadGeo = track(new THREE.BoxGeometry(0.56, 0.036, 0.20));
  const newelPostGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 0.54, 8));
  const newelCapGeo = track(new THREE.SphereGeometry(0.042, 8, 8));
  const handrailConnectorGeo = track(new THREE.CylinderGeometry(0.020, 0.020, 0.19, 6));

  [-0.29, 0.29].forEach((sx) => {
    // Twin inclined main stringers (ground at Z = +1.78 to platform at Z = +0.68)
    const stringer = new THREE.Mesh(stairStringerGeo, slideFrameMat);
    stringer.position.set(sx, 0.70, 1.23);
    stringer.rotation.x = -0.703;
    stringer.castShadow = false;
    slideGroup.add(stringer);

    // Elevated parallel safety handrail (48cm above stringer)
    const handrail = new THREE.Mesh(stairHandrailGeo, swingGussetMat);
    handrail.position.set(sx, 1.18, 1.23);
    handrail.rotation.x = -0.703;
    handrail.castShadow = false;
    slideGroup.add(handrail);

    // Upright vertical balusters linking stringer directly to handrail
    [0.955, 1.23, 1.505].forEach((bz) => {
      const yStr = 0.70 - 1.1818 * (bz - 1.23);
      const bal = new THREE.Mesh(balusterGeo, slideFrameMat);
      bal.position.set(sx, yStr + 0.24, bz);
      bal.castShadow = false;
      slideGroup.add(bal);
    });

    // Ground-level newel post at the stair entrance
    const newel = new THREE.Mesh(newelPostGeo, slideFrameMat);
    newel.position.set(sx, 0.27, 1.78);
    newel.castShadow = false;
    slideGroup.add(newel);

    const cap = new THREE.Mesh(newelCapGeo, goldAccentMat);
    cap.position.set(sx, 0.54, 1.78);
    slideGroup.add(cap);

    // Top horizontal connector tying handrail to the platform rear stilt
    const conn = new THREE.Mesh(handrailConnectorGeo, swingGussetMat);
    conn.position.set(sx > 0 ? 0.385 : -0.385, 1.83, 0.68);
    conn.rotation.z = Math.PI * 0.5;
    slideGroup.add(conn);
  });

  // 5 Flat non-slip horizontal step treads
  for (let k = 1; k <= 5; k++) {
    const tFrac = k / 6;
    const sy = 0.05 + tFrac * 1.30;
    const sz = 1.78 - tFrac * 1.10;
    const step = new THREE.Mesh(stepTreadGeo, swingGussetMat);
    step.position.set(0, sy + 0.018, sz);
    step.castShadow = false;
    step.receiveShadow = true;
    slideGroup.add(step);
  }

  // D. The Slide Chute (Sloping DOWNWARDS toward -Z from platform to ground)
  const chuteBedGeo = track(new THREE.BoxGeometry(0.56, 0.05, 1.88));
  const chuteSideRailGeo = track(new THREE.BoxGeometry(0.045, 0.20, 1.88));
  const chuteSupportPostGeo = track(new THREE.CylinderGeometry(0.035, 0.035, 0.78, 8));

  // Inclined slide bed: platform edge (Z = -0.28, Y = 1.35) -> ground exit (Z = -1.72, Y = 0.20)
  const chute = new THREE.Mesh(chuteBedGeo, slideChuteMat);
  chute.position.set(0, 0.775, -1.00);
  chute.rotation.x = -0.695;
  chute.castShadow = true;
  chute.receiveShadow = true;
  slideGroup.add(chute);

  // Twin raised safety side rails along the chute
  [-0.28, 0.28].forEach((rx) => {
    const cr = new THREE.Mesh(chuteSideRailGeo, slideChuteMat);
    cr.position.set(rx, 0.855, -1.00);
    cr.rotation.x = -0.695;
    cr.castShadow = false;
    slideGroup.add(cr);
  });

  // Mid-span vertical green support posts under the chute
  [-0.26, 0.26].forEach((px) => {
    const sp = new THREE.Mesh(chuteSupportPostGeo, slideFrameMat);
    sp.position.set(px, 0.39, -1.00);
    sp.castShadow = false;
    slideGroup.add(sp);
  });

  // E. Deceleration Run-Out Lip (Horizontal landing bed flat on the ground)
  const chuteLipGeo = track(new THREE.BoxGeometry(0.56, 0.05, 0.50));
  const chuteLipRailGeo = track(new THREE.BoxGeometry(0.045, 0.14, 0.50));
  const lipNoseGeo = track(new THREE.CylinderGeometry(0.025, 0.025, 0.56, 12));
  const lipFootGeo = track(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 8));

  const chuteLip = new THREE.Mesh(chuteLipGeo, slideChuteMat);
  chuteLip.position.set(0, 0.175, -1.97);
  chuteLip.receiveShadow = true;
  slideGroup.add(chuteLip);

  [-0.28, 0.28].forEach((lx) => {
    const lr = new THREE.Mesh(chuteLipRailGeo, slideChuteMat);
    lr.position.set(lx, 0.22, -1.97);
    slideGroup.add(lr);

    const foot = new THREE.Mesh(lipFootGeo, slideFrameMat);
    foot.position.set(lx, 0.08, -2.12);
    slideGroup.add(foot);
  });

  const lipNose = new THREE.Mesh(lipNoseGeo, slideChuteMat);
  lipNose.rotation.z = Math.PI * 0.5;
  lipNose.position.set(0, 0.175, -2.22);
  slideGroup.add(lipNose);

  parkGroup.add(slideGroup);
  ctx.addBoxCollider?.({ minX: 36.5, maxX: 37.9, minZ: 37.5, maxZ: 42.0 }, { isJumpable: true, jumpClearance: 0.5 });

  // 3. Seesaw with Shock-Absorber Tires & Unified Pivot Group (X = 27.5, Z = 34.0)
  const seesawGroup = new THREE.Group();
  seesawGroup.position.set(34.0, -0.19, 36.4);

  const seesawBaseMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 }));
  const seesawPlankMat = track(new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.5 }));
  const baseTriangleGeo = track(new THREE.ConeGeometry(0.35, 0.65, 4));
  const shockTireGeo = track(new THREE.TorusGeometry(0.18, 0.075, 10, 18));
  const plankGeo = track(new THREE.BoxGeometry(3.2, 0.065, 0.34));
  const seesawSeatGeo = track(new THREE.BoxGeometry(0.36, 0.045, 0.36));
  const handleStemGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8));
  const handleTBarGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 8));

  const baseTriangle = new THREE.Mesh(baseTriangleGeo, seesawBaseMat);
  baseTriangle.position.set(0, 0.32, 0);
  baseTriangle.rotation.y = Math.PI / 4;
  seesawGroup.add(baseTriangle);

  // Two half-buried black rubber shock-absorber tires under plank ends
  [-1.35, 1.35].forEach((tx) => {
    const tire = new THREE.Mesh(shockTireGeo, gymRubberMat);
    tire.position.set(tx, 0.14, 0);
    seesawGroup.add(tire);
  });

  // Central pivot hinge group at (0, 0.64, 0)
  const seesawPivot = new THREE.Group();
  seesawPivot.position.set(0, 0.64, 0);

  const plank = new THREE.Mesh(plankGeo, seesawPlankMat);
  plank.castShadow = true;
  seesawPivot.add(plank);

  [-1.35, 1.35].forEach((hx, idx) => {
    const endSeat = new THREE.Mesh(seesawSeatGeo, swingGussetMat);
    endSeat.position.set(hx, 0.045, 0);
    seesawPivot.add(endSeat);

    const innerHx = idx === 0 ? hx + 0.32 : hx - 0.32;
    const hStem = new THREE.Mesh(handleStemGeo, seesawBaseMat);
    hStem.position.set(innerHx, 0.14, 0);
    seesawPivot.add(hStem);

    const hTBar = new THREE.Mesh(handleTBarGeo, gymRubberMat);
    hTBar.rotation.x = Math.PI * 0.5;
    hTBar.position.set(innerHx, 0.25, 0);
    seesawPivot.add(hTBar);
  });

  seesawGroup.add(seesawPivot);
  parkGroup.add(seesawGroup);
  ctx.addBoxCollider?.({ minX: 32.3, maxX: 35.7, minZ: 36.0, maxZ: 36.8 }, { isJumpable: true, jumpClearance: 0.35 });

  // 4. Sculpted Spring Rockers (X = 33.5, Z = 34.0 and X = 34.8, Z = 34.0)
  const springMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.22 }));
  const duckMat = track(new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.42 }));
  const beakMat = track(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 }));
  const dolphinMat = track(new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.42 }));

  const sprCoreGeo = track(new THREE.CylinderGeometry(0.065, 0.075, 0.38, 10));
  const sprCoilRingGeo = track(new THREE.TorusGeometry(0.095, 0.022, 8, 16));
  const hBarGeo = track(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8));

  const buildSpringBase = (rx, rz) => {
    const rGrp = new THREE.Group();
    rGrp.position.set(rx, -0.19, rz);

    const sprCore = new THREE.Mesh(sprCoreGeo, springMat);
    sprCore.position.set(0, 0.20, 0);
    rGrp.add(sprCore);

    for (let c = 0; c < 4; c++) {
      const coil = new THREE.Mesh(sprCoilRingGeo, springMat);
      coil.rotation.x = Math.PI * 0.5 + 0.12;
      coil.position.set(0, 0.08 + c * 0.08, 0);
      rGrp.add(coil);
    }

    const pivot = new THREE.Group();
    pivot.position.set(0, 0.40, 0);
    rGrp.add(pivot);
    parkGroup.add(rGrp);
    ctx.addCircleCollider?.(rx, rz, 0.35);
    return pivot;
  };

  // Yellow Duck Rocker at (36.4, 36.1)
  const rockerPivot1 = buildSpringBase(36.4, 36.1);
  const duckTorsoGeo = track(new THREE.BoxGeometry(0.56, 0.26, 0.26));
  const duckNeckGeo = track(new THREE.BoxGeometry(0.18, 0.28, 0.20));
  const duckHeadGeo = track(new THREE.SphereGeometry(0.13, 12, 10));
  const duckBeakGeo = track(new THREE.ConeGeometry(0.07, 0.18, 8));
  const duckTailGeo = track(new THREE.ConeGeometry(0.09, 0.18, 6));

  const dTorso = new THREE.Mesh(duckTorsoGeo, duckMat);
  dTorso.position.set(0, 0.14, 0);
  const dNeck = new THREE.Mesh(duckNeckGeo, duckMat);
  dNeck.position.set(0.18, 0.32, 0);
  dNeck.rotation.z = -0.2;
  const dHead = new THREE.Mesh(duckHeadGeo, duckMat);
  dHead.position.set(0.22, 0.48, 0);
  const dBeak = new THREE.Mesh(duckBeakGeo, beakMat);
  dBeak.rotation.z = -Math.PI * 0.5;
  dBeak.position.set(0.36, 0.47, 0);
  const dTail = new THREE.Mesh(duckTailGeo, duckMat);
  dTail.rotation.z = Math.PI * 0.32;
  dTail.position.set(-0.30, 0.24, 0);
  const dHandle = new THREE.Mesh(hBarGeo, springMat);
  dHandle.rotation.x = Math.PI * 0.5;
  dHandle.position.set(0.12, 0.38, 0);
  const dFootrest = new THREE.Mesh(hBarGeo, gymRubberMat);
  dFootrest.rotation.x = Math.PI * 0.5;
  dFootrest.position.set(0.14, 0.04, 0);

  rockerPivot1.add(dTorso, dNeck, dHead, dBeak, dTail, dHandle, dFootrest);

  // Cyan Dolphin Rocker at (37.5, 36.1)
  const rockerPivot2 = buildSpringBase(37.5, 36.1);
  const dolBodyGeo = track(new THREE.CylinderGeometry(0.11, 0.14, 0.64, 10));
  const dolSnoutGeo = track(new THREE.ConeGeometry(0.09, 0.24, 10));
  const dolFinGeo = track(new THREE.BoxGeometry(0.16, 0.20, 0.04));

  const dolBody = new THREE.Mesh(dolBodyGeo, dolphinMat);
  dolBody.rotation.z = Math.PI * 0.5;
  dolBody.position.set(0, 0.18, 0);
  const dolSnout = new THREE.Mesh(dolSnoutGeo, dolphinMat);
  dolSnout.rotation.z = -Math.PI * 0.5;
  dolSnout.position.set(0.38, 0.18, 0);
  const dolDorsal = new THREE.Mesh(dolFinGeo, dolphinMat);
  dolDorsal.rotation.z = 0.35;
  dolDorsal.position.set(-0.04, 0.32, 0);
  const dolHandle = new THREE.Mesh(hBarGeo, springMat);
  dolHandle.rotation.x = Math.PI * 0.5;
  dolHandle.position.set(0.18, 0.34, 0);
  const dolFootrest = new THREE.Mesh(hBarGeo, gymRubberMat);
  dolFootrest.rotation.x = Math.PI * 0.5;
  dolFootrest.position.set(0.14, 0.05, 0);

  rockerPivot2.add(dolBody, dolSnout, dolDorsal, dolHandle, dolFootrest);

  // ==========================================
  // SECTION 7: ORNAMENTAL LAMP POSTS, BUTTERFLIES, FALLING PETALS & ANIMATION LOOP
  // ==========================================

  // 1. 6 Ornate Victorian/BBMP Cast-Iron Lamp Posts & Warm Dusk/Night Glow Halos
  const lanternPoleMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.28 }));
  const lanternBaseGeo = track(new THREE.CylinderGeometry(0.09, 0.14, 0.45, 10));
  const lanternPoleGeo = track(new THREE.CylinderGeometry(0.042, 0.055, 2.55, 10));
  const lanternCollarGeo = track(new THREE.TorusGeometry(0.068, 0.018, 8, 14));
  const lanternCageCapGeo = track(new THREE.ConeGeometry(0.20, 0.14, 8));
  const lanternGlobeGeo = track(new THREE.SphereGeometry(0.16, 14, 14));
  const haloSpriteMat = track(
    new THREE.SpriteMaterial({
      map: haloTex,
      color: 0xffedd5,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      opacity: 0.25
    })
  );
  haloSpriteMat.onBeforeCompile = (shader) => {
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

  const lampPostCoords = [
    { x: 28.0, z: 32.65, addCollider: true }, // front, east of entry
    { x: 36.5, z: 32.65, addCollider: true }, // front, near playground
    { x: 40.78, z: 38.8, addCollider: true }, // east edge
    { x: 33.0, z: 44.43, addCollider: true }, // back edge
    { x: 25.5, z: 44.43, addCollider: true }, // back edge, by gazebo
    { x: 19.1, z: 41.5, addCollider: true }   // west edge
  ];

  const haloSprites = [];
  const lampPoleGeos = [];
  const lampCollarGeos = [];
  const lampGlobeGeos = [];

  lampPostCoords.forEach((lp) => {
    const bG = lanternBaseGeo.clone();
    bG.translate(lp.x, 0.04, lp.z);
    lampPoleGeos.push(bG);

    const pG = lanternPoleGeo.clone();
    pG.translate(lp.x, 1.14, lp.z);
    lampPoleGeos.push(pG);

    const cG = lanternCollarGeo.clone();
    cG.rotateX(Math.PI * 0.5);
    cG.translate(lp.x, 2.28, lp.z);
    lampCollarGeos.push(cG);

    const gG = lanternGlobeGeo.clone();
    gG.translate(lp.x, 2.46, lp.z);
    lampGlobeGeos.push(gG);

    const capG = lanternCageCapGeo.clone();
    capG.translate(lp.x, 2.64, lp.z);
    lampPoleGeos.push(capG);

    const halo = new THREE.Sprite(haloSpriteMat);
    halo.position.set(lp.x, 2.46, lp.z);
    halo.scale.set(0.54, 0.54, 1.0);
    parkGroup.add(halo);
    haloSprites.push(halo);

    if (lp.addCollider) {
      ctx.addCircleCollider?.(lp.x, lp.z, 0.22);
    }
  });

  if (lampPoleGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(lampPoleGeos, false);
    lampPoleGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, lanternPoleMat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (lampCollarGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(lampCollarGeos, false);
    lampCollarGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, goldAccentMat);
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }
  if (lampGlobeGeos.length > 0) {
    const geo = BufferGeometryUtils.mergeGeometries(lampGlobeGeos, false);
    lampGlobeGeos.forEach((g) => g.dispose());
    const m = new THREE.Mesh(geo, parkLanternMat);
    m.userData.staticFreeze = true;
    parkGroup.add(m);
    track(geo);
  }

  // Also add a warm halo inside the Gazebo ceiling lantern
  const gazeboHalo = new THREE.Sprite(haloSpriteMat);
  gazeboHalo.position.set(GAZEBO_POS.x, 1.94, GAZEBO_POS.z);
  gazeboHalo.scale.set(0.50, 0.50, 1.0);
  parkGroup.add(gazeboHalo);
  haloSprites.push(gazeboHalo);

  // Ground Light Pools: Soft warm radial illumination on grass & paver pathways
  const parkLightPoolGeo = track(new THREE.PlaneGeometry(1, 1, 32, 32));
  parkLightPoolGeo.rotateX(-Math.PI / 2);
  const parkLightPoolMat = track(
    new THREE.MeshBasicMaterial({
      map: makeSoftLightPoolTexture(),
      color: 0xffe0a8,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      fog: true,
      toneMapped: false
    })
  );
  ctx.parkLightPoolMat = parkLightPoolMat;

  // Illuminating light sources: Ground pools & physical PointLights for ground and nearby objects
  const parkLightSources = [
    { x: 28.0, z: 32.65, lightY: 2.45, poolY: -0.092, poolScale: 5.4, intensity: 2.6, dist: 8.5 },
    { x: 36.5, z: 32.65, lightY: 2.45, poolY: -0.092, poolScale: 5.4, intensity: 2.6, dist: 8.5 },
    { x: 40.78, z: 38.8, lightY: 2.45, poolY: -0.092, poolScale: 5.5, intensity: 2.6, dist: 8.5 },
    { x: 33.0, z: 44.43, lightY: 2.45, poolY: -0.092, poolScale: 5.5, intensity: 2.6, dist: 8.5 },
    { x: 25.5, z: 44.43, lightY: 2.45, poolY: -0.092, poolScale: 5.6, intensity: 2.8, dist: 9.0 },
    { x: 19.1, z: 41.5, lightY: 2.45, poolY: -0.092, poolScale: 5.2, intensity: 2.4, dist: 8.0 },
    { x: GAZEBO_POS.x, z: GAZEBO_POS.z, lightY: 1.90, poolY: 0.054, poolScale: 4.6, intensity: 2.8, dist: 6.5 },
    { x: 20.5, z: 30.7, lightY: 2.05, poolY: -0.092, poolScale: 4.8, intensity: 2.5, dist: 7.5 }
  ];

  const parkLightPoolsMesh = new THREE.InstancedMesh(parkLightPoolGeo, parkLightPoolMat, parkLightSources.length);
  parkLightPoolsMesh.renderOrder = 3;
  parkLightPoolsMesh.userData.neverCull = true;
  parkLightPoolsMesh.userData.excludeFromMerge = true;
  parkLightPoolsMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  parkLightPoolsMesh.frustumCulled = false;
  ctx.parkLightPoolsMesh = parkLightPoolsMesh;
  parkGroup.add(parkLightPoolsMesh);

  const parkPointLights = [];
  const _poolMat4 = new THREE.Matrix4();
  const _poolPos = new THREE.Vector3();
  const _poolScale = new THREE.Vector3();
  const _poolQuat = new THREE.Quaternion();

  parkLightSources.forEach((ls, i) => {
    _poolPos.set(ls.x, ls.poolY, ls.z);
    _poolScale.set(ls.poolScale, 1.0, ls.poolScale);
    _poolMat4.compose(_poolPos, _poolQuat, _poolScale);
    parkLightPoolsMesh.setMatrixAt(i, _poolMat4);
  });
  parkLightPoolsMesh.instanceMatrix.needsUpdate = true;
  ctx.parkPointLights = parkPointLights;

  // 2. Fluttering Butterflies (InstancedMesh of 18 V-Wing Butterflies - reduced 40% with dihedral V-shape)
  const butterflyGeo = track(new THREE.BufferGeometry());
  const bfVertices = new Float32Array([
    // Left Wing
    0.0, 0.0, -0.024,  -0.045, 0.027, -0.036,  -0.045, 0.027,  0.036,
    0.0, 0.0, -0.024,  -0.045, 0.027,  0.036,   0.0,   0.0,    0.024,
    // Right Wing
    0.0, 0.0, -0.024,   0.045, 0.027,  0.036,   0.045, 0.027, -0.036,
    0.0, 0.0, -0.024,   0.0,   0.0,    0.024,   0.045, 0.027,  0.036
  ]);
  butterflyGeo.setAttribute('position', new THREE.BufferAttribute(bfVertices, 3));
  butterflyGeo.computeVertexNormals();

  const butterflyMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide
    })
  );
  const NUM_BUTTERFLIES = 18;
  const butterflyInst = new THREE.InstancedMesh(butterflyGeo, butterflyMat, NUM_BUTTERFLIES);
  butterflyInst.userData.neverCull = true;
  butterflyInst.userData.excludeFromMerge = true;
  const bfPalette = [0xfbbf24, 0x38bdf8, 0xf43f5e, 0xa855f7, 0xf97316];
  const bfAnchors = [
    { x: 20.5, z: 34.0, r: 1.5, y: 0.95 }, // Entry planter
    { x: 20.5, z: 34.0, r: 1.1, y: 1.55 }, // Frangipani crown
    { x: 32.0, z: 31.3, r: 2.2, y: 0.55 }, // Front hedge
    { x: 36.1, z: 44.6, r: 2.1, y: 0.60 }  // Back flower hedge
  ];

  for (let i = 0; i < NUM_BUTTERFLIES; i++) {
    _color.setHex(bfPalette[i % bfPalette.length]);
    butterflyInst.setColorAt(i, _color);
  }
  if (butterflyInst.instanceColor) butterflyInst.instanceColor.needsUpdate = true;
  butterflyInst.frustumCulled = false;
  parkGroup.add(butterflyInst);

  // 3. Drifting Gulmohar & Tabebuia Blossom Petals (InstancedMesh of 45 Falling Petals)
  const petalGeo = track(new THREE.PlaneGeometry(0.055, 0.038));
  const petalMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide
    })
  );
  const NUM_PETALS = 45;
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, NUM_PETALS);
  petalInst.userData.neverCull = true;
  petalInst.userData.excludeFromMerge = true;
  const petalColors = [0xf472b6, 0xec4899, 0xef4444, 0xf97316, 0xfb7185];

  for (let i = 0; i < NUM_PETALS; i++) {
    _color.setHex(petalColors[i % petalColors.length]);
    petalInst.setColorAt(i, _color);
  }
  if (petalInst.instanceColor) petalInst.instanceColor.needsUpdate = true;
  petalInst.frustumCulled = false;
  parkGroup.add(petalInst);

  // ==========================================
  // ZERO-ALLOCATION KINEMATIC ANIMATION LOOP
  // ==========================================
  let lastUpdateFrameTime = -1;
  let lastLightFactor = -1;
  let lastFarParticlesTime = -1;
  const parkCenter = new THREE.Vector3(30.0, 1.5, 36.0);

  function updatePark(time) {
    const t = typeof time === 'number' ? time : performance.now() * 0.001;
    if (Math.abs(t - lastUpdateFrameTime) < 0.004) return;
    lastUpdateFrameTime = t;

    // 1. Physics-Harmonic Swings
    swingPivotL.rotation.x = Math.sin(t * 2.15) * 0.26;
    swingPivotR.rotation.x = Math.sin(t * 1.95 + 1.8) * 0.19;

    // 2. Seesaw Rocking & Open-Air Gym Machines
    seesawPivot.rotation.z = Math.sin(t * 1.4) * 0.16;

    const awSwing = Math.sin(t * 2.4) * 0.32;
    airWalkerPendulumL.rotation.x = awSwing;
    airWalkerPendulumR.rotation.x = -awSwing;

    taiChiWheelL.rotation.z = t * 0.85;
    taiChiWheelR.rotation.z = -t * 0.85;
    for (let d = 0; d < twisterDiscs.length; d++) {
      twisterDiscs[d].rotation.y = Math.sin(t * 1.6 + d * 2.1) * 0.45;
    }

    // 3. Spring Rockers Bobbing
    rockerPivot1.rotation.z = Math.sin(t * 3.1) * 0.11;
    rockerPivot1.rotation.x = Math.cos(t * 2.3) * 0.05;
    rockerPivot2.rotation.z = Math.sin(t * 2.8 + 2.0) * 0.09;
    rockerPivot2.rotation.x = Math.sin(t * 2.1 + 1.0) * 0.04;

    // 4. Sync Lamp Halo Opacity, Ground Light Pools & PointLights with Time-of-Day
    const emissiveInt = parkLanternMat.emissiveIntensity ?? 0.85;
    const isNightMode = emissiveInt > 0.4;
    const lightFactor = Math.max(0.0, Math.min(1.0, emissiveInt / 0.85));

    if (Math.abs(lightFactor - lastLightFactor) > 0.005) {
      lastLightFactor = lightFactor;
      haloSpriteMat.opacity = 0.25 * lightFactor;
      parkLightPoolMat.opacity = 0.16 * lightFactor;
      parkLightPoolsMesh.visible = lightFactor > 0.01;

      for (let i = 0; i < parkPointLights.length; i++) {
        const pl = parkPointLights[i];
        pl.intensity = pl.userData.baseIntensity * lightFactor;
        pl.visible = lightFactor > 0.01;
      }
    }

    // Throttle particles/butterflies when camera is far from park (> 45m, e.g. inside cafe)
    const cam = ctx.camera;
    const distToPark = cam ? cam.position.distanceTo(parkCenter) : 0;
    if (distToPark > 45.0) {
      if (t - lastFarParticlesTime < 0.1) { // 10 Hz when far
        return;
      }
      lastFarParticlesTime = t;
    }

    // 5. Fluttering Butterflies (Lissajous Figure-8 Orbits, Settle at Night)
    for (let i = 0; i < NUM_BUTTERFLIES; i++) {
      if (isNightMode) {
        _scale.set(0.0001, 0.0001, 0.0001);
        _pos.set(32.0, -5.0, 41.0);
        _quat.identity();
      } else {
        const anchor = bfAnchors[i % bfAnchors.length];
        const speed = 1.15 + (i % 5) * 0.18;
        const phase = i * 1.73;
        const bx = anchor.x + Math.sin(t * speed + phase) * anchor.r;
        const bz = anchor.z + Math.sin(t * speed * 2.0 + phase) * (anchor.r * 0.62);
        const by = anchor.y + Math.sin(t * 3.4 + i) * 0.22;

        // Forward heading tangent
        const dx = Math.cos(t * speed + phase) * speed * anchor.r;
        const dz = Math.cos(t * speed * 2.0 + phase) * speed * 2.0 * (anchor.r * 0.62);
        const heading = Math.atan2(dx, dz);

        _pos.set(bx, by, bz);
        _euler.set(0.15, heading, Math.sin(t * 4.0 + i) * 0.2);
        _quat.setFromEuler(_euler);
        const flapY = 0.25 + Math.abs(Math.sin(t * 18.0 + i * 0.9)) * 0.95;
        _scale.set(1.0, flapY, 1.0);
      }
      _mat.compose(_pos, _quat, _scale);
      butterflyInst.setMatrixAt(i, _mat);
    }
    butterflyInst.instanceMatrix.needsUpdate = true;

    // 6. Drifting Canopy Blossom Petals beneath the 5 PARK_TREES
    for (let i = 0; i < NUM_PETALS; i++) {
      const tree = PARK_TREES[i % PARK_TREES.length];
      const fallPeriod = 6.5 + (i % 7) * 0.65;
      const cycle = ((t + i * 0.83) % fallPeriod) / fallPeriod; // 0..1
      const py = 3.85 - cycle * 3.93; // drifts from y = 3.85 down to y = -0.08

      const baseAngle = i * 2.39996;
      const baseRad = 0.4 + (i % 9) * 0.22;
      const swayX = Math.sin(t * 1.45 + i) * 0.38;
      const swayZ = Math.cos(t * 1.25 + i * 1.3) * 0.38;

      const px = tree.x + Math.cos(baseAngle) * baseRad + swayX;
      const pz = tree.z + Math.sin(baseAngle) * baseRad + swayZ;

      _pos.set(px, py, pz);
      _euler.set(t * 1.8 + i, t * 1.3 + i * 0.5, Math.sin(t * 2.2 + i) * 0.8);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat.compose(_pos, _quat, _scale);
      petalInst.setMatrixAt(i, _mat);
    }
    petalInst.instanceMatrix.needsUpdate = true;

    // 7. Dynamic Fountain Animation (Water Jet, Ballistic Droplets, Waterfalls, Ripples, Splash Mist & Lotus Bobbing)
    // Cascading downward water texture offset animation
    fountainWaterFlowTex.offset.y = -(t * 2.8) % 1.0;

    // Ballistic fountain water jet + spray threads
    updateFountainJet(t);

    // Cascading waterfall sheets flutter
    for (let w = 0; w < fountainWaterfalls.length; w++) {
      const flutter = 1.0 + 0.07 * Math.sin(t * 8.5 + w * 1.6);
      fountainWaterfalls[w].scale.set(flutter, 1.0, 1.0);
    }

    // Splash foam pulsation & rotation at waterfall plunge points
    for (let f = 0; f < fountainSplashFoams.length; f++) {
      const fScale = 1.0 + 0.28 * Math.sin(t * 9.0 + f * 1.8);
      fountainSplashFoams[f].scale.set(fScale, fScale, 1.0);
      fountainSplashFoams[f].rotation.z = t * 1.5 + f;
    }

    // Expanding concentric water ripples
    for (let r = 0; r < fountainRippleRings.length; r++) {
      const rip = fountainRippleRings[r];
      const cycle = (t * 1.5 + rip.phase) % 1.0;
      const maxScale = rip.isUpper ? 2.6 : 3.4;
      const scale = 0.4 + cycle * maxScale;
      rip.mesh.scale.set(scale, scale, 1.0);
      rip.mat.opacity = Math.max(0, 0.65 * (1.0 - cycle));
    }

    // Bobbing water lilies (aligned with POOL_WATER_Y / UPPER_WATER_Y)
    for (let p = 0; p < fountainLilyPads.length; p++) {
      const pad = fountainLilyPads[p];
      const isUpper = pad.position.y > 0.7;
      const baseY = (isUpper ? UPPER_WATER_Y : POOL_WATER_Y) + 0.004;
      pad.position.y = baseY + 0.003 * Math.sin(t * 2.2 + p * 1.4);
      pad.rotation.x = -Math.PI * 0.5 + 0.02 * Math.sin(t * 1.8 + p);
    }

    // 2 Fountain Fluttering Butterflies (hover around flowers, settle at night)
    if (isNightMode) {
      fountainBfGroup1.position.set(0.65, 0.12, 0.35);
      fountainBfMesh1.scale.set(1.0, 1.0, 0.2);
      fountainBfGroup2.position.set(-0.60, 0.12, -0.40);
      fountainBfMesh2.scale.set(1.0, 1.0, 0.2);
    } else {
      const bf1X = Math.sin(t * 1.35) * 0.65;
      const bf1Z = Math.sin(t * 2.7) * 0.50;
      const bf1Y = 0.65 + Math.sin(t * 3.2) * 0.22;
      fountainBfGroup1.position.set(bf1X, bf1Y, bf1Z);
      fountainBfGroup1.rotation.y = Math.atan2(Math.cos(t * 1.35) * 1.35 * 0.65, Math.cos(t * 2.7) * 2.7 * 0.50);
      fountainBfMesh1.scale.set(0.2 + 0.8 * Math.abs(Math.sin(t * 22.0)), 1.0, 1.0);

      const bf2X = Math.sin(t * 1.15 + 2.0) * 0.58;
      const bf2Z = Math.sin(t * 2.3 + 1.0) * 0.62;
      const bf2Y = 0.82 + Math.cos(t * 3.5) * 0.20;
      fountainBfGroup2.position.set(bf2X, bf2Y, bf2Z);
      fountainBfGroup2.rotation.y = Math.atan2(Math.cos(t * 1.15 + 2.0) * 1.15 * 0.58, Math.cos(t * 2.3 + 1.0) * 2.3 * 0.62);
      fountainBfMesh2.scale.set(0.2 + 0.8 * Math.abs(Math.sin(t * 20.0 + 1.2)), 1.0, 1.0);
    }
  }

  // Tag animated/dynamic parts so mergeStaticByMaterial preserves their independent transforms
  swingPivotL.userData.excludeFromMerge = true;
  swingPivotR.userData.excludeFromMerge = true;
  seesawPivot.userData.excludeFromMerge = true;
  airWalkerPendulumL.userData.excludeFromMerge = true;
  airWalkerPendulumR.userData.excludeFromMerge = true;
  taiChiWheelL.userData.excludeFromMerge = true;
  taiChiWheelR.userData.excludeFromMerge = true;
  twisterDiscs.forEach((d) => {
    d.userData.excludeFromMerge = true;
  });
  rockerPivot1.userData.excludeFromMerge = true;
  rockerPivot2.userData.excludeFromMerge = true;
  parkLightPoolsMesh.userData.excludeFromMerge = true;
  fountainWaterfalls.forEach((m) => {
    m.userData.excludeFromMerge = true;
  });
  fountainSplashFoams.forEach((m) => {
    m.userData.excludeFromMerge = true;
  });
  fountainRippleRings.forEach((r) => {
    r.mesh.userData.excludeFromMerge = true;
  });
  fountainLilyPads.forEach((m) => {
    m.userData.excludeFromMerge = true;
  });
  fountainLotusBlossoms.forEach((b) => {
    (b.group || b).userData.excludeFromMerge = true;
  });
  fountainBfGroup1.userData.excludeFromMerge = true;
  fountainBfGroup2.userData.excludeFromMerge = true;
  fountainBfMesh1.userData.excludeFromMerge = true;
  fountainBfMesh2.userData.excludeFromMerge = true;
  if (typeof fountainJetMesh !== 'undefined') fountainJetMesh.userData.excludeFromMerge = true;

  // Merge static park props by material
  mergeStaticByMaterial(parkGroup, { ctx });

  // Distance culling for small static park props beyond 35m
  let parkCullClock = 0;
  const _parkCamPos = new THREE.Vector3();
  let cullableParkProps = null;

  function initCullableParkProps() {
    const list = [];
    const _parkSize = new THREE.Vector3();
    parkGroup.traverse((child) => {
      if (!child.isMesh || child.isInstancedMesh) return;
      if (child.userData.neverCull || child.userData.excludeFromMerge) return;
      if (child.name && child.name.startsWith('merged_')) return;
      if (child.name === 'parkLawn' || child.name === 'parkPath') return;
      if (!child.geometry) return;

      if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
      const bb = child.geometry.boundingBox;
      if (!bb) return;

      _parkSize.subVectors(bb.max, bb.min);
      const maxDim = Math.max(
        _parkSize.x * Math.abs(child.scale.x),
        _parkSize.y * Math.abs(child.scale.y),
        _parkSize.z * Math.abs(child.scale.z)
      );

      if (maxDim > 0.01 && maxDim < 0.8) {
        const worldPos = new THREE.Vector3();
        child.getWorldPosition(worldPos);
        list.push({ mesh: child, pos: worldPos });
      }
    });
    return list;
  }

  ctx.addUpdater?.((dt) => {
    parkCullClock += dt;
    if (parkCullClock < 0.25) return;
    parkCullClock = 0;
    if (!ctx.camera) return;

    if (!cullableParkProps) {
      cullableParkProps = initCullableParkProps();
    }

    _parkCamPos.copy(ctx.camera.position);
    for (let i = 0; i < cullableParkProps.length; i++) {
      const item = cullableParkProps[i];
      const dist = _parkCamPos.distanceTo(item.pos);
      if (dist > 35) {
        item.mesh.visible = false;
      } else if (dist < 30) {
        item.mesh.visible = true;
      }
    }
  }, 'parkDistanceCulling');

  // Mark parkGroup and its interactive/animated children so static merge & distance culler leave them intact
  parkGroup.userData.excludeFromMerge = true;
  parkGroup.userData.neverCull = true;

  // Wire animation hooks (single clock source: prefer ctx.addUpdater, fallback to onBeforeRender only if no loop hook)
  parkGroup.userData.update = updatePark;
  let hasExternalUpdater = false;
  if (typeof ctx.addUpdater === 'function') {
    ctx.addUpdater((dt, t) => updatePark(t, dt), 'parkAnimations');
    hasExternalUpdater = true;
  } else if (Array.isArray(ctx.updaters)) {
    ctx.updaters.push(updatePark);
    hasExternalUpdater = true;
  } else if (typeof ctx.onUpdate === 'function') {
    ctx.onUpdate(updatePark);
    hasExternalUpdater = true;
  } else if (Array.isArray(ctx.tickListeners)) {
    ctx.tickListeners.push(updatePark);
    hasExternalUpdater = true;
  }

  if (!hasExternalUpdater) {
    parkLawn.onBeforeRender = () => {
      updatePark(performance.now() * 0.001);
    };
  }

  // Run one initial pose frame immediately
  updatePark(0);

  if (parentGroup) {
    parentGroup.add(parkGroup);
  } else if (ctx.scene) {
    ctx.scene.add(parkGroup);
  }

  ctx.addDisposer?.(() => {
    parkLawn.onBeforeRender = () => {};
    parkDisposables.forEach((d) => d?.dispose?.());
  });

  return parkGroup;
}