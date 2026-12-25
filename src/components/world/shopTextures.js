// shopTextures.js — procedural canvas textures for the Tribal Brew shop.
// Everything here is drawn from code (no image files) and sized in real-world
// metres where it matters, so patterns keep their scale on every surface.
import * as THREE from 'three';
import { makeRng } from './shopKit.js';

const TAU = Math.PI * 2;
let ANISO = 4;
export function setTextureAnisotropy(n) {
  ANISO = Math.max(1, n | 0);
}

/** Real-world size covered by one tile of the repeating wall textures (metres). */
export const ORANGE_WALL_TILE = 3.3;
export const BLUE_WALL_TILE = 3.2;

/** Silhouette of the jaguar crest (metres, centred) — shared with shop.js so geometry matches the art. */
export const CREST_W = 1.4;
export const CREST_H = 1.8;
export const CREST_OUTLINE = [
  [-0.7, -0.9],
  [0.7, -0.9],
  [0.7, 0.6],
  [0.56, 0.6],
  [0.56, 0.9],
  [-0.56, 0.9],
  [-0.56, 0.6],
  [-0.7, 0.6]
];

function cv(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTex(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO;
  return t;
}

function tri(g, x1, y1, x2, y2, x3, y3) {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.lineTo(x3, y3);
  g.closePath();
}

function line(g, x1, y1, x2, y2) {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

function spiral(g, cx, cy, r, turns = 2.6) {
  g.beginPath();
  const steps = 60;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * turns * TAU;
    const rr = (i / steps) * r;
    const x = cx + rr * Math.cos(t);
    const y = cy + rr * Math.sin(t);
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
}

function zigzagH(g, y0, amp, period) {
  g.beginPath();
  const half = period / 2;
  for (let x = 0, i = 0; x <= 1024; x += half, i++) {
    const yy = y0 + (i % 2 ? amp : 0);
    if (i === 0) g.moveTo(x, yy);
    else g.lineTo(x, yy);
  }
  g.stroke();
}

function spaced(g, text, x, y, spacing, align = 'center') {
  let total = 0;
  const widths = [...text].map((ch) => {
    const w = g.measureText(ch).width;
    total += w + spacing;
    return w;
  });
  total -= spacing;
  let cx = align === 'center' ? x - total / 2 : x;
  const prev = g.textAlign;
  g.textAlign = 'left';
  [...text].forEach((ch, i) => {
    g.fillText(ch, cx, y);
    cx += widths[i] + spacing;
  });
  g.textAlign = prev;
}

// ---------------------------------------------------------------- logo + art

/** The Tribal Brew triskelion: three blue drops, green V strokes, orange arrowheads. */
export function drawLogo(g, cx, cy, r, c = {}) {
  const blue = c.blue || '#2f8fe8';
  const blue2 = c.blue2 || '#86d3f8';
  const green = c.green || '#2faa4e';
  const orange = c.orange || '#f08a24';
  g.save();
  g.translate(cx, cy);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let k = 0; k < 3; k++) {
    g.save();
    g.rotate(k * (TAU / 3));
    // green V under the drop
    g.strokeStyle = green;
    g.lineWidth = 0.15 * r;
    g.beginPath();
    g.moveTo(-0.66 * r, -0.66 * r);
    g.lineTo(0, -0.04 * r);
    g.lineTo(0.66 * r, -0.66 * r);
    g.stroke();
    // drop
    g.fillStyle = k === 0 ? blue2 : blue;
    g.beginPath();
    g.moveTo(0, -0.12 * r);
    g.bezierCurveTo(0.5 * r, -0.28 * r, 0.56 * r, -0.86 * r, 0, -0.98 * r);
    g.bezierCurveTo(-0.56 * r, -0.86 * r, -0.5 * r, -0.28 * r, 0, -0.12 * r);
    g.fill();
    g.restore();
  }
  // orange chevrons in the gaps
  g.fillStyle = orange;
  for (let k = 0; k < 3; k++) {
    g.save();
    g.rotate(k * (TAU / 3) + TAU / 6);
    g.beginPath();
    g.moveTo(-0.22 * r, -0.78 * r);
    g.lineTo(0, -1.08 * r);
    g.lineTo(0.22 * r, -0.78 * r);
    g.lineTo(0, -0.9 * r);
    g.closePath();
    g.fill();
    g.restore();
  }
  g.restore();
}

function drawLeaf(g, x, y, len, wid, ang, fill = '#2fa84f', vein = '#14632c') {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(wid, -len * 0.25, wid * 0.9, -len * 0.7, 0, -len);
  g.bezierCurveTo(-wid * 0.9, -len * 0.7, -wid, -len * 0.25, 0, 0);
  g.fill();
  g.strokeStyle = vein;
  g.lineWidth = Math.max(2, wid * 0.07);
  g.lineCap = 'round';
  line(g, 0, 0, 0, -len * 0.96);
  for (let i = 1; i < 6; i++) {
    const yy = -len * (i / 6.4);
    const ww = wid * 0.62 * Math.sin((i / 6.4) * Math.PI * 0.95);
    line(g, 0, yy, ww, yy - len * 0.09);
    line(g, 0, yy, -ww, yy - len * 0.09);
  }
  g.restore();
}

function beanField(g, w, h, seed, fill, stroke, size = 1) {
  const rng = makeRng(seed);
  const n = Math.floor((w * h) / (5200 * size * size));
  for (let i = 0; i < n; i++) {
    g.save();
    g.translate(rng() * w, rng() * h);
    g.rotate(rng() * TAU);
    g.fillStyle = fill;
    g.strokeStyle = stroke;
    g.lineWidth = 3 * size;
    g.beginPath();
    g.ellipse(0, 0, 46 * size, 28 * size, 0, 0, TAU);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-34 * size, 0);
    g.bezierCurveTo(-12 * size, -9 * size, 12 * size, 9 * size, 34 * size, 0);
    g.stroke();
    g.restore();
  }
}

function warli(g, x, y, s, pose) {
  g.lineCap = 'round';
  g.lineWidth = Math.max(2, s * 0.05);
  const hipY = y - s * 0.34;
  const waistY = y - s * 0.5;
  const neckY = y - s * 0.7;
  g.beginPath();
  g.arc(x, y - s * 0.86, s * 0.1, 0, TAU);
  g.fill();
  tri(g, x - s * 0.15, neckY, x + s * 0.15, neckY, x, waistY);
  g.fill();
  tri(g, x - s * 0.12, hipY, x + s * 0.12, hipY, x, waistY);
  g.fill();
  const sw = pose ? 1 : -1;
  line(g, x - s * 0.05, hipY, x - s * 0.15 * sw, y);
  line(g, x + s * 0.05, hipY, x + s * 0.17 * sw, y - s * 0.04);
  line(g, x - s * 0.13, neckY + s * 0.02, x - s * 0.3, neckY - s * (pose ? 0.16 : 0.02));
  line(g, x + s * 0.13, neckY + s * 0.02, x + s * 0.3, neckY - s * (pose ? 0.02 : 0.16));
}

// ---------------------------------------------------------------- walls

export function makeOrangeWallTexture(isLow = false) {
  const size = isLow ? 512 : 1024;
  const [c, g] = cv(size, size);
  if (isLow) g.scale(0.5, 0.5);
  const rng = makeRng(11);
  g.fillStyle = '#ea8f2e';
  g.fillRect(0, 0, 1024, 1024);
  const count = isLow ? 900 : 1800;
  for (let i = 0; i < count; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,205,130,0.05)' : 'rgba(150,70,0,0.05)';
    g.fillRect(rng() * 1024, rng() * 1024, 3 + rng() * 14, 3 + rng() * 14);
  }
  const P = '#cf6d1c';
  g.strokeStyle = P;
  g.fillStyle = P;
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // A: triangle chain
  g.lineWidth = 7;
  for (let i = 0; i < 8; i++) {
    tri(g, i * 128 + 6, 150, i * 128 + 64, 80, i * 128 + 122, 150);
    g.stroke();
  }
  line(g, 0, 150, 1024, 150);
  // B: bean ovals
  g.lineWidth = 5;
  line(g, 0, 170, 1024, 170);
  line(g, 0, 226, 1024, 226);
  for (let i = 0; i < 16; i++) {
    g.beginPath();
    g.ellipse(i * 64 + 32, 198, 22, 11, 0, 0, TAU);
    g.stroke();
  }
  // C: double zigzag
  g.lineWidth = 7;
  zigzagH(g, 252, 42, 128);
  zigzagH(g, 288, 42, 128);
  // D: spirals
  g.lineWidth = 6;
  for (let i = 0; i < 8; i++) spiral(g, i * 128 + 64, 410, 34);
  line(g, 0, 470, 1024, 470);

  // Warli band
  g.lineWidth = 4;
  line(g, 0, 738, 1024, 738);
  for (let i = 0; i < 4; i++) {
    const b = i * 256;
    warli(g, b + 50, 734, 130, 0);
    warli(g, b + 125, 734, 130, 1);
    g.lineWidth = 5;
    g.beginPath();
    g.arc(b + 205, 690, 38, 0, TAU);
    g.stroke();
    line(g, b + 205 - 38, 690, b + 205 + 38, 690);
    line(g, b + 205, 690 - 38, b + 205, 690 + 38);
  }
  return toTex(c, { repeat: true });
}

export function makeBlueWallTexture(isLow = false) {
  const size = isLow ? 512 : 1024;
  const [c, g] = cv(size, size);
  if (isLow) g.scale(0.5, 0.5);
  g.fillStyle = '#1c78c0';
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,40,0.05)';
    g.fillRect(i * 128, 0, 128, 1024);
    g.fillStyle = 'rgba(8,60,120,0.35)';
    g.fillRect(i * 128, 0, 3, 1024);
  }
  const D = '#0d3e73';
  g.strokeStyle = D;
  g.fillStyle = D;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let col = 0; col < 8; col++) {
    const cx = col * 128 + 64;
    switch (col % 4) {
      case 0:
        g.lineWidth = 6;
        for (let y = 64; y < 1024; y += 116) spiral(g, cx, y, 32);
        break;
      case 1:
        g.lineWidth = 7;
        for (const dx of [-14, 14]) {
          g.beginPath();
          for (let y = 0, i = 0; y <= 1024; y += 42, i++) {
            const x = cx + dx + (i % 2 ? 14 : -14);
            if (i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.stroke();
        }
        break;
      case 2:
        for (let y = 56; y < 1024; y += 96) {
          g.beginPath();
          g.ellipse(cx, y, 20, 38, 0, 0, TAU);
          g.fill();
          g.strokeStyle = '#6db8ee';
          g.lineWidth = 4;
          line(g, cx - 5, y - 24, cx + 5, y + 24);
          g.strokeStyle = D;
        }
        break;
      default:
        g.lineWidth = 6;
        for (let y = 30; y < 1024; y += 54) {
          tri(g, cx - 34, y + 36, cx, y, cx + 34, y + 36);
          g.stroke();
        }
    }
  }
  return toTex(c, { repeat: true });
}

// ---------------------------------------------------------------- floors / ceiling / surfaces

export function makeTileFloorTexture() {
  const [c, g] = cv(512, 512);
  const rng = makeRng(5);
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const v = 170 + Math.floor(rng() * 14);
      g.fillStyle = `rgb(${v},${v + 6},${v + 14})`;
      g.fillRect(tx * 256, ty * 256, 256, 256);
    }
  }
  for (let i = 0; i < 2200; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    g.fillRect(rng() * 512, rng() * 512, 2 + rng() * 6, 2 + rng() * 6);
  }
  g.fillStyle = '#7c848d';
  for (const p of [0, 256]) {
    g.fillRect(p - 2, 0, 4, 512);
    g.fillRect(0, p - 2, 512, 4);
  }
  g.fillRect(510, 0, 2, 512);
  g.fillRect(0, 510, 512, 2);
  return toTex(c, { repeat: true });
}

export function makeWoodFloorTexture() {
  const [c, g] = cv(512, 512);
  const rng = makeRng(8);
  const plank = 64;
  for (let i = 0; i < 8; i++) {
    const tint = 196 + Math.floor(rng() * 22);
    g.fillStyle = `rgb(${tint},${Math.floor(tint * 0.78)},${Math.floor(tint * 0.54)})`;
    g.fillRect(i * plank, 0, plank, 512);
    for (let k = 0; k < 26; k++) {
      g.strokeStyle = `rgba(110,70,35,${0.05 + rng() * 0.1})`;
      g.lineWidth = 1 + rng() * 1.5;
      const x = i * plank + rng() * plank;
      line(g, x, 0, x + (rng() - 0.5) * 6, 512);
    }
    g.fillStyle = 'rgba(70,40,20,0.55)';
    g.fillRect(i * plank, 0, 2, 512);
    const j = Math.floor(rng() * 500);
    g.fillRect(i * plank, j, plank, 2);
  }
  return toTex(c, { repeat: true });
}

export function makeMeshCeilingTexture() {
  const [c, g] = cv(256, 256);
  g.fillStyle = '#6a4630';
  g.fillRect(0, 0, 256, 256);
  const rng = makeRng(3);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(${rng() < 0.5 ? '90,60,40' : '0,0,0'},0.12)`;
    g.fillRect(rng() * 256, rng() * 256, 6 + rng() * 20, 6 + rng() * 20);
  }
  for (let i = 0; i < 8; i++) {
    const p = i * 32;
    g.fillStyle = '#9a7054';
    g.fillRect(p + 1, 0, 1.5, 256);
    g.fillRect(0, p + 1, 256, 1.5);
    g.fillStyle = '#060606';
    g.fillRect(p - 1.5, 0, 3.5, 256);
    g.fillRect(0, p - 1.5, 256, 3.5);
  }
  return toTex(c, { repeat: true });
}

export function makeGraniteTexture() {
  const [c, g] = cv(256, 256);
  const rng = makeRng(21);
  g.fillStyle = '#1a1c1f';
  g.fillRect(0, 0, 256, 256);
  const cols = ['rgba(240,240,240,0.85)', 'rgba(150,150,160,0.7)', 'rgba(120,85,62,0.6)', 'rgba(70,76,86,0.8)', 'rgba(210,215,225,0.6)'];
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = cols[Math.floor(rng() * cols.length)];
    const s = 0.6 + rng() * 1.1;
    g.fillRect(rng() * 256, rng() * 256, s, s * (0.6 + rng() * 0.8));
  }
  return toTex(c, { repeat: true });
}

export function makeBeansTexture() {
  const [c, g] = cv(512, 512);
  const rng = makeRng(77);
  g.fillStyle = '#22130b';
  g.fillRect(0, 0, 512, 512);
  const bean = (x, y, a, s) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    const grad = g.createRadialGradient(-5 * s, -6 * s, 2, 0, 0, 28 * s);
    grad.addColorStop(0, '#80512e');
    grad.addColorStop(1, '#35200f');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(0, 0, 25 * s, 15 * s, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#150b05';
    g.lineWidth = 2.6 * s;
    g.beginPath();
    g.moveTo(-20 * s, 0);
    g.bezierCurveTo(-8 * s, -6 * s, 8 * s, 6 * s, 20 * s, 0);
    g.stroke();
    g.restore();
  };
  for (let i = 0; i < 360; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const a = rng() * Math.PI;
    const s = 0.8 + rng() * 0.35;
    for (const dx of [-512, 0, 512]) {
      for (const dy of [-512, 0, 512]) {
        const px = x + dx;
        const py = y + dy;
        if (px > -40 && px < 552 && py > -40 && py < 552) bean(px, py, a, s);
      }
    }
  }
  return toTex(c, { repeat: true });
}

/** Orange/cream pattern bands (shelf fronts, bean-counter edge). kind: 'beans' | 'triangles' */
export function makeBandTexture(kind, w, h) {
  const [c, g] = cv(w, h);
  const O = '#e4602b';
  const C = '#f5ead6';
  if (kind === 'beans') {
    g.fillStyle = O;
    g.fillRect(0, 0, w, h);
    const period = h * 1.55;
    const n = Math.round(w / period);
    const p = w / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = C;
      g.beginPath();
      g.ellipse(i * p + p / 2, h / 2, h * 0.4, h * 0.27, 0, 0, TAU);
      g.fill();
      g.strokeStyle = O;
      g.lineWidth = h * 0.06;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(i * p + p / 2 - h * 0.28, h / 2);
      g.bezierCurveTo(i * p + p / 2 - h * 0.1, h / 2 - h * 0.1, i * p + p / 2 + h * 0.1, h / 2 + h * 0.1, i * p + p / 2 + h * 0.28, h / 2);
      g.stroke();
    }
  } else {
    g.fillStyle = C;
    g.fillRect(0, 0, w, h);
    const period = h * 1.3;
    const n = Math.round(w / period);
    const p = w / n;
    g.fillStyle = O;
    for (let i = 0; i < n; i++) {
      tri(g, i * p, h * 0.92, i * p + p / 2, h * 0.08, i * p + p, h * 0.92);
      g.fill();
      g.fillStyle = C;
      tri(g, i * p + p * 0.28, h * 0.92, i * p + p / 2, h * 0.42, i * p + p * 0.72, h * 0.92);
      g.fill();
      g.fillStyle = O;
    }
    g.fillRect(0, 0, w, h * 0.06);
    g.fillRect(0, h * 0.94, w, h * 0.06);
  }
  return toTex(c);
}

// ---------------------------------------------------------------- signage

function inkText(g, text, x, y, fill = '#f6f6f6', shadow = '#0b2a57', d = 0.035) {
  const size = parseInt(g.font.match(/(\d+)px/)?.[1] || 100, 10);
  g.fillStyle = shadow;
  g.fillText(text, x + size * d, y + size * d * 1.2);
  g.fillStyle = fill;
  g.fillText(text, x, y);
}

const KANNADA = "'Noto Sans Kannada','Kohinoor Kannada','Nirmala UI','Tunga',sans-serif";
const LATIN = "'Trebuchet MS','Avenir Next','Helvetica Neue',Arial,sans-serif";

function signBase(g, w, h) {
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1f4a8e');
  grad.addColorStop(1, '#163a73');
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(150,190,240,0.55)';
  g.lineWidth = 6;
  g.strokeRect(14, 14, w - 28, h - 28);
}

export function makeSignLeftTexture() {
  const [c, g] = cv(1600, 700);
  signBase(g, 1600, 700);
  drawLogo(g, 290, 350, 190);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `bold 215px ${KANNADA}`;
  inkText(g, 'ಟ್ರೈಬಲ್', 1010, 270);
  g.fillStyle = '#f6f6f6';
  g.fillRect(660, 372, 150, 10);
  g.fillRect(1210, 372, 150, 10);
  g.font = `bold 150px ${KANNADA}`;
  inkText(g, 'ಬ್ರೂ', 1010, 440);
  g.font = `bold 205px ${KANNADA}`;
  inkText(g, 'ಕಾಫಿ', 1010, 640);
  return toTex(c);
}

export function makeSignRightTexture() {
  const [c, g] = cv(1400, 575);
  signBase(g, 1400, 575);
  drawLogo(g, 250, 290, 160);
  g.textAlign = 'center';
  g.font = `bold 235px ${LATIN}`;
  inkText(g, 'tribal', 850, 290);
  g.fillStyle = '#f6f6f6';
  g.fillRect(520, 345, 160, 9);
  g.fillRect(1020, 345, 160, 9);
  g.font = `bold 78px ${LATIN}`;
  g.fillStyle = '#f6f6f6';
  spaced(g, 'BREW', 850, 372, 14);
  g.font = `bold 112px ${LATIN}`;
  spaced(g, 'COFFEE', 850, 500, 22);
  return toTex(c);
}

export function makeCrestTexture() {
  const W = 560;
  const H = 720;
  const [c, g] = cv(W, H);
  const mx = (x) => ((x + CREST_W / 2) / CREST_W) * W;
  const my = (y) => ((CREST_H / 2 - y) / CREST_H) * H;
  // silhouette + bevel
  g.beginPath();
  CREST_OUTLINE.forEach(([x, y], i) => (i ? g.lineTo(mx(x), my(y)) : g.moveTo(mx(x), my(y))));
  g.closePath();
  g.fillStyle = '#1f7bc9';
  g.fill();
  g.lineWidth = 16;
  g.strokeStyle = '#e8f2ff';
  g.stroke();

  const cx = W / 2;
  const cy = H * 0.54;
  // white mane
  g.fillStyle = '#eef2f7';
  g.strokeStyle = '#c8d3df';
  g.lineWidth = 3;
  g.beginPath();
  const spikes = 64;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * TAU;
    const r = i % 2 ? 1.0 : 0.9;
    const x = cx + Math.cos(a) * W * 0.44 * r;
    const y = cy + Math.sin(a) * H * 0.37 * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  g.stroke();
  // ears
  for (const s of [-1, 1]) {
    g.fillStyle = '#d3472c';
    g.strokeStyle = '#f2c44a';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(cx + s * W * 0.1, cy - H * 0.2);
    g.quadraticCurveTo(cx + s * W * 0.3, cy - H * 0.52, cx + s * W * 0.27, cy - H * 0.3);
    g.quadraticCurveTo(cx + s * W * 0.31, cy - H * 0.14, cx + s * W * 0.2, cy - H * 0.1);
    g.closePath();
    g.fill();
    g.stroke();
  }
  // face
  g.fillStyle = '#f0b52f';
  g.strokeStyle = '#c4571f';
  g.lineWidth = 6;
  g.beginPath();
  g.ellipse(cx, cy, W * 0.27, H * 0.3, 0, 0, TAU);
  g.fill();
  g.stroke();
  const rng = makeRng(4);
  g.fillStyle = '#d9541f';
  for (let i = 0; i < 30; i++) {
    const a = rng() * TAU;
    const r = Math.sqrt(rng()) * 0.8;
    g.beginPath();
    g.arc(cx + Math.cos(a) * W * 0.25 * r, cy + Math.sin(a) * H * 0.28 * r - H * 0.04, 4 + rng() * 5, 0, TAU);
    g.fill();
  }
  // forehead stripes
  g.strokeStyle = '#c4361f';
  g.lineWidth = 6;
  for (const dx of [-0.1, -0.05, 0, 0.05, 0.1]) line(g, cx + dx * W, cy - H * 0.27, cx + dx * W * 0.8, cy - H * 0.17);
  // eyes
  for (const s of [-1, 1]) {
    const ex = cx + s * W * 0.115;
    const ey = cy - H * 0.04;
    g.fillStyle = '#16407f';
    g.beginPath();
    g.ellipse(ex, ey, W * 0.105, H * 0.062, s * -0.2, 0, TAU);
    g.fill();
    g.fillStyle = '#1aa39a';
    g.beginPath();
    g.ellipse(ex, ey, W * 0.082, H * 0.045, s * -0.2, 0, TAU);
    g.fill();
    g.fillStyle = '#f7f7f2';
    g.beginPath();
    g.ellipse(ex, ey, W * 0.05, H * 0.03, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#1b1b1b';
    g.beginPath();
    g.arc(ex, ey, W * 0.02, 0, TAU);
    g.fill();
  }
  // nose bridge + nose
  g.fillStyle = '#f7da7c';
  g.beginPath();
  g.moveTo(cx - W * 0.035, cy - H * 0.04);
  g.lineTo(cx + W * 0.035, cy - H * 0.04);
  g.lineTo(cx + W * 0.06, cy + H * 0.1);
  g.lineTo(cx - W * 0.06, cy + H * 0.1);
  g.closePath();
  g.fill();
  g.fillStyle = '#b8402a';
  tri(g, cx - W * 0.08, cy + H * 0.1, cx + W * 0.08, cy + H * 0.1, cx, cy + H * 0.175);
  g.fill();
  // cheeks
  g.fillStyle = '#2f9b5a';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + s * W * 0.17, cy + H * 0.12, W * 0.06, H * 0.04, s * 0.5, 0, TAU);
    g.fill();
  }
  // muzzle / mouth
  g.fillStyle = '#d94b2b';
  g.beginPath();
  g.ellipse(cx, cy + H * 0.2, W * 0.14, H * 0.06, 0, 0, TAU);
  g.fill();
  g.fillStyle = '#fff';
  for (let i = -2; i <= 2; i++) tri(g, cx + i * W * 0.04 - 8, cy + H * 0.19, cx + i * W * 0.04 + 8, cy + H * 0.19, cx + i * W * 0.04, cy + H * 0.225), g.fill();
  return toTex(c);
}

export function makeRoundSignTexture() {
  const S = 512;
  // Supersample to 1024x1024 for razor-sharp hanging sign lettering close up
  const [c, g] = cv(S * 2, S * 2);
  g.scale(2, 2);
  g.fillStyle = '#f4f4f1';
  g.beginPath();
  g.arc(S / 2, S / 2, S / 2, 0, TAU);
  g.fill();
  g.strokeStyle = '#1b4687';
  g.lineWidth = 8;
  g.beginPath();
  g.arc(S / 2, S / 2, S / 2 - 20, 0, TAU);
  g.stroke();
  g.beginPath();
  g.arc(S / 2, S / 2, S / 2 - 108, 0, TAU);
  g.stroke();
  // ring text
  const ring = (text, start, end, r, size, bottom = false) => {
    g.save();
    g.translate(S / 2, S / 2);
    g.fillStyle = '#1b4687';
    g.font = `bold ${size}px ${LATIN}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const n = text.length;
    for (let i = 0; i < n; i++) {
      const a = start + ((end - start) * (i + 0.5)) / n;
      g.save();
      g.rotate(a);
      g.translate(0, bottom ? r : -r);
      g.fillText(text[i], 0, 0);
      g.restore();
    }
    g.restore();
  };
  ring('COFFEE ON THE GO', -Math.PI * 0.36, Math.PI * 0.36, 198, 34, false);
  ring('NEW BEL ROAD', Math.PI * 0.30, -Math.PI * 0.30, 198, 32, true);
  drawLogo(g, S / 2, S / 2 - 22, 78);
  g.fillStyle = '#1b4687';
  g.textAlign = 'center';
  g.font = `bold 50px ${LATIN}`;
  g.fillText('tribal', S / 2, S / 2 + 82);
  return toTex(c);
}

// ---------------------------------------------------------------- counter fronts

/** Front of the kiosk counter: leaf end-panel | orange line | big logo panel. 2.35 x 1.05 m. */
export function makeKioskFrontTexture() {
  const W = 1024;
  const H = 458;
  const [c, g] = cv(W, H);
  g.fillStyle = '#2d73c2';
  g.fillRect(0, 0, W, H);
  beanField(g, W, H, 31, 'rgba(12,60,125,0.30)', 'rgba(130,190,245,0.30)', 1.1);
  // leaf end panel
  const LW = 240;
  g.fillStyle = '#18467f';
  g.fillRect(0, 0, LW, H);
  beanField(g, LW, H, 9, 'rgba(8,38,88,0.5)', 'rgba(80,130,200,0.25)', 0.9);
  const leaves = [
    [60, 440, 330, 70, -0.25],
    [150, 450, 360, 74, 0.2],
    [40, 300, 250, 58, -0.8],
    [190, 330, 250, 56, 0.75],
    [110, 250, 230, 54, 0.05]
  ];
  leaves.forEach(([x, y, l, w, a]) => drawLeaf(g, x, y, l, w, a));
  g.fillStyle = '#f3a31f';
  g.fillRect(LW, 0, 9, H);
  // logo panel
  const cx = LW + 9 + (W - LW - 9) / 2;
  drawLogo(g, cx, 150, 108);
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = `bold 132px ${LATIN}`;
  g.fillText('tribal', cx, 322);
  g.fillRect(cx - 200, 352, 90, 6);
  g.fillRect(cx + 110, 352, 90, 6);
  g.font = `bold 40px ${LATIN}`;
  spaced(g, 'BREW', cx, 365, 10);
  g.font = `bold 60px ${LATIN}`;
  spaced(g, 'COFFEE', cx, 430, 16);
  return toTex(c);
}

/** Side of the L-return counter: blue field with a leaf cluster. 1.42 x 1.05 m. */
export function makeLeafSideTexture() {
  const W = 768;
  const H = 568;
  const [c, g] = cv(W, H);
  g.fillStyle = '#1c4f90';
  g.fillRect(0, 0, W, H);
  beanField(g, W, H, 17, 'rgba(8,40,95,0.45)', 'rgba(110,170,235,0.28)', 1.1);
  const leaves = [
    [80, 560, 420, 80, -0.2],
    [190, 570, 440, 84, 0.25],
    [320, 570, 330, 70, 0.7],
    [30, 430, 300, 66, -0.75],
    [150, 330, 290, 62, 0.05]
  ];
  leaves.forEach(([x, y, l, w, a]) => drawLeaf(g, x, y, l, w, a));
  return toTex(c);
}

/** Orange cabinet doors along the barista work counter. 3.8 x 0.96 m. */
export function makeCabinetDoorTexture() {
  const W = 1024;
  const H = 260;
  const [c, g] = cv(W, H);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#f59a26');
  grad.addColorStop(1, '#e98318');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const doors = 6;
  const dw = W / doors;
  for (let i = 0; i <= doors; i++) {
    g.fillStyle = '#b4610f';
    g.fillRect(i * dw - 2, 0, 4, H);
  }
  g.fillStyle = '#b4610f';
  g.fillRect(0, 0, W, 5);
  for (let i = 0; i < doors; i++) {
    g.fillStyle = 'rgba(255,230,170,0.35)';
    g.fillRect(i * dw + 6, 8, dw - 12, 3);
    g.fillStyle = '#6b3a0a';
    const hx = i % 2 ? i * dw + 18 : i * dw + dw - 26;
    g.fillRect(hx, 22, 8, 46);
  }
  return toTex(c);
}

/** Stainless under-counter fridges with a red LED readout. 3.6 x 0.98 m. */
export function makeFridgeTexture() {
  const W = 1024;
  const H = 280;
  const [c, g] = cv(W, H);
  const rng = makeRng(13);
  g.fillStyle = '#b7bec5';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(${rng() < 0.5 ? '255,255,255' : '80,90,100'},${0.05 + rng() * 0.07})`;
    g.fillRect(rng() * W, 0, 1 + rng() * 2, H);
  }
  const doors = 3;
  const dw = W / doors;
  for (let i = 0; i < doors; i++) {
    g.strokeStyle = '#6b737b';
    g.lineWidth = 5;
    g.strokeRect(i * dw + 8, 10, dw - 16, H - 20);
    g.fillStyle = '#4a5057';
    g.fillRect(i * dw + dw - 38, 40, 9, 150);
    // vent slots
    g.fillStyle = '#3b4046';
    for (let k = 0; k < 4; k++) g.fillRect(i * dw + dw * 0.3 + k * 26, H - 40, 16, 6);
  }
  g.fillStyle = '#1a0606';
  g.fillRect(70, 26, 120, 54);
  g.fillStyle = '#ff3b2f';
  g.font = 'bold 40px monospace';
  g.textAlign = 'center';
  g.fillText('-2.0', 130, 66);
  return toTex(c);
}

// ---------------------------------------------------------------- small props

export function makeTvTexture() {
  const [c, g] = cv(512, 288);
  const bg = g.createLinearGradient(0, 0, 512, 288);
  bg.addColorStop(0, '#0a0e18');
  bg.addColorStop(1, '#1a1208');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 288);
  const glow = g.createRadialGradient(190, 150, 6, 190, 150, 170);
  glow.addColorStop(0, 'rgba(255,190,110,0.95)');
  glow.addColorStop(0.35, 'rgba(230,120,40,0.45)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 288);
  g.strokeStyle = 'rgba(255,230,190,0.85)';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(190, 40);
  g.bezierCurveTo(196, 90, 184, 120, 192, 160);
  g.stroke();
  g.fillStyle = 'rgba(30,20,12,0.9)';
  g.beginPath();
  g.ellipse(190, 190, 90, 26, 0, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.font = 'bold 20px sans-serif';
  g.textAlign = 'left';
  g.fillText('Tribal Brew', 330, 240);
  return toTex(c);
}

export function makeBagTexture(dark = false) {
  const [c, g] = cv(128, 192);
  g.fillStyle = dark ? '#201d1b' : '#eadfc6';
  g.fillRect(0, 0, 128, 192);
  g.fillStyle = dark ? '#34302c' : '#d8cba9';
  g.fillRect(0, 0, 128, 14);
  const cx = 64;
  const cy = 98;
  const rings = dark ? ['#caa24a', '#7a5a22', '#caa24a', '#4a3512'] : ['#d9822b', '#1f8f8a', '#e8b53a', '#b2452a'];
  rings.forEach((col, i) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(cx, cy, 44 - i * 10, 0, TAU);
    g.fill();
  });
  g.fillStyle = dark ? '#caa24a' : '#1b4687';
  g.font = 'bold 14px sans-serif';
  g.textAlign = 'center';
  g.fillText('tribal', 64, 28);
  return toTex(c);
}

/** Leaf-print paper cup wrap (U runs around the cup). */
export function makeCupTexture() {
  const [c, g] = cv(256, 128);
  g.fillStyle = '#34a853';
  g.fillRect(0, 0, 256, 128);
  const rng = makeRng(6);
  for (let i = 0; i < 16; i++) {
    const x = rng() * 256;
    const y = 10 + rng() * 120;
    const a = (rng() - 0.5) * 2.4;
    for (const dx of [-256, 0, 256]) drawLeaf(g, x + dx, y, 56, 16, a, '#16803a', '#0d4f23');
  }
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fillRect(0, 0, 256, 4);
  return toTex(c, { repeat: true });
}
