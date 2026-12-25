// pbrTextures.js — Shared procedural PBR map synthesis (tangent-space normalMap,
// linear roughnessMap, and micro-detail canvas textures) for the 3D world.
// All data textures use THREE.NoColorSpace and are tracked for clean disposal.
import * as THREE from 'three';

const _trackedTextures = new Set();
const _cachedPairs = new Map();

function hasCanvas() {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function getSafeAniso(aniso, renderer) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? 8;
  return Math.min(aniso, maxAniso);
}

function configureDataTex(canvas, { repeat = [1, 1], aniso = 4, wrap = THREE.RepeatWrapping, renderer = null } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = getSafeAniso(aniso, renderer);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  _trackedTextures.add(tex);
  return tex;
}

export function resetPbrTextureCache() {
  _trackedTextures.forEach((tex) => {
    try {
      tex.dispose?.();
    } catch {
      // ignore disposal errors on mock textures
    }
  });
  _trackedTextures.clear();
  _cachedPairs.clear();
}

export function getTrackedPbrCount() {
  return _trackedTextures.size;
}

/**
 * Generates a seamless tangent-space normalMap from any grayscale/albedo canvas
 * using a 3x3 Sobel filter with wrapped edges.
 */
export function heightCanvasToNormalTexture(sourceCanvas, options = {}) {
  if (!hasCanvas() || !sourceCanvas?.getContext) return null;
  const { strength = 2.0, repeat = [1, 1], aniso = 4, wrap = THREE.RepeatWrapping, renderer = null, maxSize = 512 } = options;

  const srcW = sourceCanvas.width || 256;
  const srcH = sourceCanvas.height || 256;
  const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  let srcData;
  try {
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = w;
    sampleCanvas.height = h;
    const sCtx = sampleCanvas.getContext('2d');
    if (!sCtx) return null;
    sCtx.drawImage(sourceCanvas, 0, 0, w, h);
    srcData = sCtx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }

  const heights = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    heights[i] = (0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2]) / 255;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx || typeof outCtx.createImageData !== 'function' || typeof outCtx.putImageData !== 'function') return null;
  const outImg = outCtx.createImageData(w, h);
  const out = outImg.data;

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const tl = heights[ym * w + xm];
      const tc = heights[ym * w + x];
      const tr = heights[ym * w + xp];
      const ml = heights[y * w + xm];
      const mr = heights[y * w + xp];
      const bl = heights[yp * w + xm];
      const bc = heights[yp * w + x];
      const br = heights[yp * w + xp];

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const p = (y * w + x) * 4;
      out[p] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      out[p + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      out[p + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      out[p + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return configureDataTex(outCanvas, { repeat, aniso, wrap, renderer });
}

/**
 * Generates a seamless linear roughnessMap mapped into [min, max] from a source canvas.
 */
export function heightCanvasToRoughnessTexture(sourceCanvas, options = {}) {
  if (!hasCanvas() || !sourceCanvas?.getContext) return null;
  const {
    min = 0.45,
    max = 0.92,
    invert = true,
    repeat = [1, 1],
    aniso = 4,
    wrap = THREE.RepeatWrapping,
    renderer = null,
    maxSize = 512
  } = options;

  const srcW = sourceCanvas.width || 256;
  const srcH = sourceCanvas.height || 256;
  const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  let srcData;
  try {
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = w;
    sampleCanvas.height = h;
    const sCtx = sampleCanvas.getContext('2d');
    if (!sCtx) return null;
    sCtx.drawImage(sourceCanvas, 0, 0, w, h);
    srcData = sCtx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx || typeof outCtx.createImageData !== 'function' || typeof outCtx.putImageData !== 'function') return null;
  const outImg = outCtx.createImageData(w, h);
  const out = outImg.data;
  const span = max - min;

  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const lum = (0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2]) / 255;
    const t = invert ? 1 - lum : lum;
    const v = Math.max(0, Math.min(255, Math.round((min + t * span) * 255)));
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = 255;
  }

  outCtx.putImageData(outImg, 0, 0);
  return configureDataTex(outCanvas, { repeat, aniso, wrap, renderer });
}

/**
 * Derives and caches a { normalMap, roughnessMap } pair from an existing texture's image canvas.
 */
export function derivePbrMapsFromTexture(key, texture, options = {}) {
  if (!texture?.image) return { normalMap: null, roughnessMap: null };
  const rep = texture.repeat ? [texture.repeat.x, texture.repeat.y] : [1, 1];
  const cacheKey = `${key}|${rep[0].toFixed(2)}x${rep[1].toFixed(2)}|${options.normalStrength ?? 2.0}|${options.roughMin ?? 0.5}|${options.roughMax ?? 0.92}`;
  if (_cachedPairs.has(cacheKey)) return _cachedPairs.get(cacheKey);

  const normalMap = heightCanvasToNormalTexture(texture.image, {
    strength: options.normalStrength ?? 2.0,
    repeat: rep,
    aniso: options.aniso ?? 4,
    wrap: options.wrap ?? THREE.RepeatWrapping,
    renderer: options.renderer ?? null,
    maxSize: options.maxSize ?? 512
  });
  const roughnessMap = heightCanvasToRoughnessTexture(texture.image, {
    min: options.roughMin ?? 0.5,
    max: options.roughMax ?? 0.92,
    invert: options.invertRough ?? true,
    repeat: rep,
    aniso: options.aniso ?? 4,
    wrap: options.wrap ?? THREE.RepeatWrapping,
    renderer: options.renderer ?? null,
    maxSize: options.maxSize ?? 512
  });

  const pair = { normalMap, roughnessMap };
  _cachedPairs.set(cacheKey, pair);
  return pair;
}

/**
 * Subtle canvas fabric weave normal + roughness pair for awnings & canopies.
 */
export function makeFabricWeaveMaps({ size = 256, repeat = [8, 2], strength = 1.6 } = {}) {
  const cacheKey = `fabric|${size}|${repeat[0]}x${repeat[1]}|${strength}`;
  if (_cachedPairs.has(cacheKey)) return _cachedPairs.get(cacheKey);
  if (!hasCanvas()) return { normalMap: null, roughnessMap: null };

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return { normalMap: null, roughnessMap: null };

  g.fillStyle = '#787878';
  g.fillRect(0, 0, size, size);
  const step = 4;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const over = ((x / step) + (y / step)) % 2 === 0;
      g.fillStyle = over ? '#c8c8c8' : '#4a4a4a';
      g.fillRect(x, y, step - 1, step - 1);
      g.fillStyle = over ? '#a0a0a0' : '#666666';
      g.fillRect(x + (over ? 0 : 1), y + (over ? 1 : 0), step - 1, 1);
    }
  }

  const normalMap = heightCanvasToNormalTexture(c, { strength, repeat, maxSize: size });
  const roughnessMap = heightCanvasToRoughnessTexture(c, { min: 0.78, max: 0.96, invert: true, repeat, maxSize: size });
  const pair = { normalMap, roughnessMap };
  _cachedPairs.set(cacheKey, pair);
  return pair;
}

/**
 * Subtle horizontal brushed stainless / aluminum normal + roughness pair.
 */
export function makeBrushedMetalMaps({ size = 256, repeat = [2, 2], strength = 0.8 } = {}) {
  const cacheKey = `brushed|${size}|${repeat[0]}x${repeat[1]}|${strength}`;
  if (_cachedPairs.has(cacheKey)) return _cachedPairs.get(cacheKey);
  if (!hasCanvas()) return { normalMap: null, roughnessMap: null };

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return { normalMap: null, roughnessMap: null };

  g.fillStyle = '#808080';
  g.fillRect(0, 0, size, size);
  let seed = 4219;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < size; y++) {
    const shade = 105 + Math.floor(rng() * 52);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 180; i++) {
    const y = Math.floor(rng() * size);
    const x = Math.floor(rng() * size);
    const len = 30 + Math.floor(rng() * 110);
    const bright = rng() > 0.5 ? 185 : 85;
    g.fillStyle = `rgba(${bright},${bright},${bright},0.35)`;
    g.fillRect(x, y, len, 1);
  }

  const normalMap = heightCanvasToNormalTexture(c, { strength, repeat, maxSize: size });
  const roughnessMap = heightCanvasToRoughnessTexture(c, { min: 0.16, max: 0.36, invert: true, repeat, maxSize: size });
  const pair = { normalMap, roughnessMap };
  _cachedPairs.set(cacheKey, pair);
  return pair;
}

/**
 * Crisp espresso machine brew-pressure gauge dial (9 bar green sweet spot, red overpressure).
 */
export function makePressureGaugeTexture(size = 128) {
  const cacheKey = `gauge|${size}`;
  if (_cachedPairs.has(cacheKey)) return _cachedPairs.get(cacheKey);
  if (!hasCanvas()) return null;

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;

  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.45;

  g.fillStyle = '#0f172a';
  g.beginPath();
  g.arc(cx, cy, r + 4, 0, Math.PI * 2);
  g.fill();

  const dialGrad = g.createRadialGradient(cx, cy - r * 0.2, r * 0.1, cx, cy, r);
  dialGrad.addColorStop(0, '#fffdf7');
  dialGrad.addColorStop(1, '#e7e0d2');
  g.fillStyle = dialGrad;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();

  // Green brew-pressure band (8-10 bar)
  g.strokeStyle = '#15803d';
  g.lineWidth = size * 0.055;
  g.beginPath();
  g.arc(cx, cy, r * 0.72, Math.PI * 1.15, Math.PI * 1.52);
  g.stroke();

  // Red over-pressure band
  g.strokeStyle = '#b91c1c';
  g.lineWidth = size * 0.055;
  g.beginPath();
  g.arc(cx, cy, r * 0.72, Math.PI * 1.65, Math.PI * 1.92);
  g.stroke();

  // Ticks
  g.strokeStyle = '#1e293b';
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI * 0.75 + (i / 12) * Math.PI * 1.5;
    const inner = i % 3 === 0 ? r * 0.58 : r * 0.68;
    const outer = r * 0.84;
    g.lineWidth = i % 3 === 0 ? 2.2 : 1.1;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    g.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    g.stroke();
  }

  g.fillStyle = '#334155';
  g.font = `bold ${Math.round(size * 0.11)}px sans-serif`;
  g.textAlign = 'center';
  g.fillText('BAR', cx, cy + r * 0.42);

  // Needle at ~9 bar
  const na = Math.PI * 1.38;
  g.strokeStyle = '#dc2626';
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(cx - Math.cos(na) * r * 0.16, cy - Math.sin(na) * r * 0.16);
  g.lineTo(cx + Math.cos(na) * r * 0.68, cy + Math.sin(na) * r * 0.68);
  g.stroke();

  g.fillStyle = '#1e293b';
  g.beginPath();
  g.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  _trackedTextures.add(tex);
  _cachedPairs.set(cacheKey, tex);
  return tex;
}

/**
 * Warm lo-fi center label for the Tribal Brew vinyl record.
 */
export function makeVinylLabelTexture(size = 256) {
  const cacheKey = `vinylLabel|${size}`;
  if (_cachedPairs.has(cacheKey)) return _cachedPairs.get(cacheKey);
  if (!hasCanvas()) return null;

  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;

  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.49;

  const bg = g.createRadialGradient(cx, cy - r * 0.25, r * 0.08, cx, cy, r);
  bg.addColorStop(0, '#fde68a');
  bg.addColorStop(0.55, '#f97316');
  bg.addColorStop(1, '#9a3412');
  g.fillStyle = bg;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = 'rgba(255,255,255,0.65)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = '#1e1b4b';
  g.textAlign = 'center';
  g.font = `bold ${Math.round(size * 0.11)}px sans-serif`;
  g.fillText('TRIBAL BREW', cx, cy - r * 0.34);
  g.font = `italic ${Math.round(size * 0.085)}px serif`;
  g.fillText('Late Night Lo-Fi', cx, cy + r * 0.42);
  g.font = `bold ${Math.round(size * 0.062)}px sans-serif`;
  g.fillText('SIDE A • 33 RPM', cx, cy + r * 0.6);

  // Spindle hole
  g.fillStyle = '#09090b';
  g.beginPath();
  g.arc(cx, cy, r * 0.085, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  _trackedTextures.add(tex);
  _cachedPairs.set(cacheKey, tex);
  return tex;
}
