import * as THREE from 'three';
import { resetPbrTextureCache } from './pbrTextures.js';

let activeRenderer = null;

let _groundTex = null;
let _sidewalkTex = null;
let _sidewalkBumpMap = null;
let _farSidewalkTex = null;
let _farSidewalkBumpMap = null;
let _shopApronTex = null;
let _shopApronBumpMap = null;
let _woodTex = null;
let _plasterTex = null;
let _asphaltTex = null;
let _asphaltRoughnessMap = null;
let _asphaltBumpMap = null;
let _softLightPoolTex = null;
let _contactShadowTex = null;
let _glowSpriteTex = null;
let _moonTex = null;
let _moonHaloTex = null;
let _cloudTex = null;
let _horizonSkylineTex = null;
let _farSkylineTex = null;
let _buildingWindowTexMap = new Map();
let _buildingWindowEmissiveTex = null;
let _farBuildingTexMap = new Map();
let _farBuildingEmissiveTex = null;
let _sunHaloTex = null;
let _puffyCloudTex = null;

let _signboardTex = null;
let _signboardCanvas = null;
let _asphaltMacroTex = null;
let _wornStripeTex = null;
let _bollardTex = null;
let _featheryLeafTex = null;
let _barkTex = null;
let _barkBumpMap = null;

let activeScenes = 0;

function disposeCachedTex(tex) {
  if (tex && typeof tex.dispose === 'function') {
    tex.dispose();
  }
  return null;
}

function clearTextureCache() {
  _groundTex = disposeCachedTex(_groundTex);
  _groundCanvas = null;
  _sidewalkTex = disposeCachedTex(_sidewalkTex);
  _sidewalkBumpMap = disposeCachedTex(_sidewalkBumpMap);
  _farSidewalkTex = disposeCachedTex(_farSidewalkTex);
  _farSidewalkBumpMap = disposeCachedTex(_farSidewalkBumpMap);
  _shopApronTex = disposeCachedTex(_shopApronTex);
  _shopApronBumpMap = disposeCachedTex(_shopApronBumpMap);
  _woodTex = disposeCachedTex(_woodTex);
  _plasterTex = disposeCachedTex(_plasterTex);
  _asphaltTex = disposeCachedTex(_asphaltTex);
  _asphaltRoughnessMap = disposeCachedTex(_asphaltRoughnessMap);
  _asphaltBumpMap = disposeCachedTex(_asphaltBumpMap);
  _asphaltMacroTex = disposeCachedTex(_asphaltMacroTex);
  _wornStripeTex = disposeCachedTex(_wornStripeTex);
  _bollardTex = disposeCachedTex(_bollardTex);
  _softLightPoolTex = disposeCachedTex(_softLightPoolTex);
  _contactShadowTex = disposeCachedTex(_contactShadowTex);
  _glowSpriteTex = disposeCachedTex(_glowSpriteTex);
  _sunHaloTex = disposeCachedTex(_sunHaloTex);
  _moonTex = disposeCachedTex(_moonTex);
  _moonHaloTex = disposeCachedTex(_moonHaloTex);
  _cloudTex = disposeCachedTex(_cloudTex);
  _puffyCloudTex = disposeCachedTex(_puffyCloudTex);
  _horizonSkylineTex = disposeCachedTex(_horizonSkylineTex);
  _farSkylineTex = disposeCachedTex(_farSkylineTex);
  _buildingWindowTexMap.forEach((tex) => disposeCachedTex(tex));
  _buildingWindowTexMap.clear();
  _buildingWindowEmissiveTex = disposeCachedTex(_buildingWindowEmissiveTex);
  _farBuildingTexMap.forEach((tex) => disposeCachedTex(tex));
  _farBuildingTexMap.clear();
  _farBuildingEmissiveTex = disposeCachedTex(_farBuildingEmissiveTex);
  _signboardTex = disposeCachedTex(_signboardTex);
  _signboardCanvas = null;
  _featheryLeafTex = disposeCachedTex(_featheryLeafTex);
  _barkTex = disposeCachedTex(_barkTex);
  _barkBumpMap = disposeCachedTex(_barkBumpMap);
  resetPbrTextureCache();
  activeRenderer = null;
}

export function resetTextureCache(force = false) {
  if (force) {
    activeScenes = 0;
    clearTextureCache();
    return;
  }
  if (activeScenes > 0) {
    activeScenes--;
  }
  if (activeScenes === 0) {
    clearTextureCache();
  }
}

export function initTextures(renderer) {
  activeRenderer = renderer;
  if (activeScenes === 0) {
    clearTextureCache();
  }
  activeScenes++;
}

export function getActiveSceneCount() {
  return activeScenes;
}

export function canvasTex(c, aniso = 8, colorSpace = THREE.SRGBColorSpace) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = colorSpace;
  const maxAniso = activeRenderer && activeRenderer.capabilities ? activeRenderer.capabilities.getMaxAnisotropy() : 8;
  t.anisotropy = Math.min(aniso, maxAniso);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

/**
 * Procedural Bangalore, Karnataka (KA) vehicle license plate texture.
 * Authentic Indian High Security Registration Plate (HSRP) layout:
 * - Blue IND band on left with Ashoka emblem
 * - Bold registration number (e.g. "KA 01 AB 1411")
 * - White background for private vehicles, yellow background for commercial (buses, tuk-tuks)
 */
export function createBangalorePlateTexture(plateNumber, isCommercial = false) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return new THREE.Texture();
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!ctx) return new THREE.Texture();

  // 1. Background
  ctx.fillStyle = isCommercial ? '#fbbf24' : '#ffffff';
  ctx.fillRect(0, 0, 256, 64);

  // 2. High-security dark outer border
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);

  // 3. Blue IND strip on the left side
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(4, 4, 32, 56);

  // 4. Chakra emblem on blue strip
  ctx.fillStyle = '#93c5fd';
  ctx.beginPath();
  if (typeof ctx.arc === 'function') {
    ctx.arc(20, 20, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // IND text
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IND', 20, 42);

  // 5. Bangalore registration number
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 27px "Segoe UI", system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateNumber, 146, 32);

  return canvasTex(canvas, 4);
}

/**
 * Helper to create a license plate box geometry.
 */
export function createPlateGeometry(widthX, heightY, lengthZ) {
  return new THREE.BoxGeometry(widthX, heightY, lengthZ);
}

export async function loadFonts() {
  if (typeof document !== 'undefined' && document.fonts && document.fonts.load) {
    try {
      await Promise.race([
        document.fonts.load('bold 20px "Noto Sans Kannada"'),
        new Promise((resolve) => setTimeout(resolve, 400))
      ]);
    } catch {
      // Offline fallback
    }
    if (_signboardTex && _signboardCanvas) {
      try {
        const sCtx = typeof _signboardCanvas.getContext === 'function' ? _signboardCanvas.getContext('2d') : null;
        if (sCtx && _signboardTex) {
          drawSignboard(sCtx);
          if (_signboardTex) {
            _signboardTex.needsUpdate = true;
          }
        }
      } catch {
        // Redraw safely if cache was reset
      }
    }
  }
}

export function drawTribalFlower(ctx, cx, cy, r) {
  const colors = ['#f97316', '#84cc16', '#06b6d4', '#eab308'];
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
    ctx.strokeStyle = colors[i];
    ctx.lineWidth = Math.max(6, r * 0.17);
    ctx.beginPath();
    ctx.roundRect(r * 0.14, r * 0.14, r, r, [0, r * 0.48, 0, r * 0.48]);
    ctx.stroke();
    ctx.restore();
  }
}

function drawSignboard(ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#164e87');
  grad.addColorStop(1, '#0c2d52');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 512);

  drawTribalFlower(ctx, 200, 250, 82);
  drawTribalFlower(ctx, 1385, 255, 74);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#081c33';
  ctx.font = "bold 108px 'Noto Sans Kannada','Nirmala UI',sans-serif";
  ctx.fillText('ಟ್ರೈಬಲ್', 546, 181);
  ctx.font = "bold 82px 'Noto Sans Kannada','Nirmala UI',sans-serif";
  ctx.fillText('— ಬ್ರೂ —', 546, 296);
  ctx.font = "bold 96px 'Noto Sans Kannada','Nirmala UI',sans-serif";
  ctx.fillText('ಕಾಫಿ', 546, 416);

  ctx.fillStyle = '#ffffff';
  ctx.font = "bold 108px 'Noto Sans Kannada','Nirmala UI',sans-serif";
  ctx.fillText('ಟ್ರೈಬಲ್', 540, 175);
  ctx.font = "bold 82px 'Noto Sans Kannada','Nirmala UI',sans-serif";
  ctx.fillText('— ಬ್ರೂ —', 540, 290);
  ctx.font = "bold 96px 'Noto Sans Kannada','Nirmala UI',sans-serif";
  ctx.fillText('ಕಾಫಿ', 540, 410);

  // Ornate Tiger Face in Center
  const tx = 985, ty = 256;
  ctx.save();
  ctx.translate(tx, ty);

  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.arc(0, 5, 198, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 7;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 145, Math.sin(a) * 145);
    ctx.lineTo(Math.cos(a) * 196, Math.sin(a) * 196);
    ctx.stroke();
  }

  ctx.fillStyle = '#d97706';
  ctx.beginPath();
  ctx.ellipse(-125, -145, 42, 58, -0.35, 0, Math.PI * 2);
  ctx.ellipse(125, -145, 42, 58, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#be123c';
  ctx.beginPath();
  ctx.ellipse(-125, -145, 25, 38, -0.35, 0, Math.PI * 2);
  ctx.ellipse(125, -145, 25, 38, 0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ea580c';
  ctx.beginPath();
  ctx.arc(0, 12, 148, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fef08a';
  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(-58, -18, 36, 22, -0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(58, -18, 36, 22, 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(-58, -18, 12, 0, Math.PI * 2);
  ctx.arc(58, -18, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(-115, -68); ctx.lineTo(-35, -52);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(115, -68); ctx.lineTo(35, -52);
  ctx.stroke();

  ctx.fillStyle = '#991b1b';
  ctx.beginPath();
  ctx.moveTo(0, 22); ctx.lineTo(-26, -12); ctx.lineTo(26, -12); ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(0, 72, 22, 0, Math.PI);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(-45, 82); ctx.lineTo(-32, 112); ctx.lineTo(-20, 82);
  ctx.moveTo(45, 82); ctx.lineTo(32, 112); ctx.lineTo(20, 82);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#081c33';
  ctx.font = 'bold 116px sans-serif';
  ctx.fillText('tribal', 1736, 201);
  ctx.font = 'bold 60px sans-serif';
  ctx.fillText('— BREW —', 1736, 296);
  ctx.font = 'bold 78px sans-serif';
  ctx.fillText('COFFEE', 1736, 396);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 116px sans-serif';
  ctx.fillText('tribal', 1730, 195);
  ctx.font = 'bold 60px sans-serif';
  ctx.fillText('— BREW —', 1730, 290);
  ctx.font = 'bold 78px sans-serif';
  ctx.fillText('COFFEE', 1730, 390);
}

export function makeSignboardTexture() {
  if (_signboardTex) return _signboardTex;
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const ctx = c.getContext('2d');
  drawSignboard(ctx);
  _signboardCanvas = c;
  _signboardTex = canvasTex(c);
  return _signboardTex;
}

export function makeKioskFrontLogoTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#154c86';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(10, 35, 66, 0.45)';
  ctx.lineWidth = 6;
  for (let y = 40; y < 500; y += 90) {
    for (let x = 40; x < 500; x += 90) {
      ctx.beginPath();
      ctx.ellipse(x, y, 28, 14, 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  drawTribalFlower(ctx, 256, 155, 68);

  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.font = 'bold 76px sans-serif';
  ctx.fillText('tribal', 256, 345);
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('— BREW —', 256, 398);
  ctx.font = 'bold 48px sans-serif';
  ctx.fillText('COFFEE', 256, 458);

  return canvasTex(c);
}

export function makeOrangeWarliTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#ea6a1f';
  ctx.fillRect(0, 0, 1024, 512);

  ctx.strokeStyle = 'rgba(180, 55, 10, 0.55)';
  ctx.fillStyle = 'rgba(180, 55, 10, 0.55)';
  ctx.lineWidth = 4;

  for (const y of [55, 115, 175]) {
    ctx.beginPath();
    for (let x = 0; x <= 1024; x += 28) {
      ctx.lineTo(x, y + (x % 56 === 0 ? -12 : 12));
    }
    ctx.stroke();
  }

  for (let x = 40; x < 1024; x += 64) {
    ctx.beginPath();
    ctx.arc(x, 235, 14, 0, Math.PI * 1.65);
    ctx.stroke();
  }

  for (let x = 45; x < 990; x += 68) {
    ctx.beginPath();
    ctx.arc(x, 340, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 12, 350); ctx.lineTo(x + 12, 350); ctx.lineTo(x, 370); ctx.closePath();
    ctx.moveTo(x, 370); ctx.lineTo(x - 12, 390); ctx.lineTo(x + 12, 390); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 22, 345); ctx.lineTo(x + 22, 345);
    ctx.moveTo(x - 8, 390); ctx.lineTo(x - 13, 408);
    ctx.moveTo(x + 8, 390); ctx.lineTo(x + 13, 408);
    ctx.stroke();
  }

  return canvasTex(c);
}

export function makeBlueTribalWallTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#1e6b9e';
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = '#0d3b5c';
  ctx.lineWidth = 4;

  for (let x = 32; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();

    ctx.beginPath();
    for (let y = 0; y <= 512; y += 24) {
      ctx.lineTo(x + 18 + (y % 48 === 0 ? -8 : 8), y);
    }
    ctx.stroke();

    for (let y = 20; y < 512; y += 36) {
      ctx.beginPath();
      ctx.ellipse(x - 16, y, 5, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  return canvasTex(c);
}

export function makeShelfEdgeTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c2410c';
  ctx.fillRect(0, 0, 512, 64);

  ctx.strokeStyle = '#ffedd5';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = 0; x <= 512; x += 24) {
    ctx.lineTo(x, x % 48 === 0 ? 12 : 52);
  }
  ctx.stroke();
  return canvasTex(c);
}

export function makeFiveMenuScreensTexture() {
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 420;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1600, 420);

  const screens = [
    { title: 'COMBO HEAVEN', bg: '#0284c7', text: '#ffffff', items: ['Coffee + Cookie', 'Cold Brew + Fries', 'Hot Choc + Bun', ' ₹159 Special'] },
    { title: 'FOOD ON THE GO', bg: '#1d4ed8', text: '#f8fafc', items: ['Peri Peri Fries  110', 'Cheese Garlic   120', 'Veg Burger      140', 'Choco Brownie    90'] },
    { title: 'BLACK COFFEE', bg: '#eff6ff', text: '#0f172a', items: ['Espresso         75', 'Americano        95', 'Long Black      105', 'Pour Over       130'] },
    { title: 'MILK COFFEE', bg: '#1e40af', text: '#f8fafc', items: ['Filter Kaapi     65', 'Cappuccino      125', 'Caramel Latte   145', 'Hazelnut Latte  150'] },
    { title: 'NO-COFFEE CLUB', bg: '#f8fafc', text: '#0f172a', items: ['Hot Chocolate   139', 'Iced Chocolate  139', 'Birds Eye Chilli 109', 'Berry Rush      109'] }
  ];

  screens.forEach((s, i) => {
    const x = 12 + i * 316;
    const w = 300;
    const h = 396;
    ctx.fillStyle = s.bg;
    ctx.fillRect(x, 12, w, h);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 8;
    ctx.strokeRect(x, 12, w, h);

    ctx.fillStyle = s.text;
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.title, x + w / 2, 58);

    ctx.font = '19px monospace';
    ctx.textAlign = 'left';
    s.items.forEach((item, idx) => {
      ctx.fillText(item, x + 22, 125 + idx * 55);
    });

    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.arc(x + w - 55, 345, 34, 0, Math.PI * 2);
    ctx.fill();
  });

  return canvasTex(c);
}

export function makeMiniChalkboardTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e242b';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, 484, 484);

  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'italic 58px Georgia, serif';
  ctx.fillText('Fresh', 55, 115);
  ctx.fillText('Vegetable', 65, 200);
  ctx.fillText('bowl &', 65, 285);
  ctx.fillText('Fruit', 75, 370);
  ctx.fillText('Bowl', 135, 450);
  return canvasTex(c);
}

export function makeQRStandTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 384);

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.font = 'italic 32px Georgia, serif';
  ctx.fillText('Leave us', 128, 55);
  ctx.fillText('a review?', 128, 95);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(38, 125, 180, 180);
  ctx.fillStyle = '#10b981';
  for (let r = 0; r < 6; r++) {
    for (let col = 0; col < 6; col++) {
      if ((r + col) % 2 === 0 || (r === 0 && col < 2)) {
        ctx.fillRect(50 + col * 26, 137 + r * 26, 20, 20);
      }
    }
  }
  return canvasTex(c);
}

export function makeNeighborSignTexture(title, subtitle, bgHex, textHex) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = textHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = textHex;
  ctx.textAlign = 'center';

  const maxW = 440;
  let titleSize = 38;
  const titleCharRatio = 0.58;
  if (title && title.length * titleCharRatio * titleSize > maxW) {
    titleSize = Math.max(18, Math.floor(maxW / (title.length * titleCharRatio)));
  }
  ctx.font = `bold ${titleSize}px sans-serif`;
  let tm = ctx.measureText ? ctx.measureText(title) : null;
  let sCount = 30;
  while (tm && tm.width > maxW && titleSize > 18 && sCount-- > 0) {
    titleSize -= 1;
    ctx.font = `bold ${titleSize}px sans-serif`;
    tm = ctx.measureText ? ctx.measureText(title) : null;
  }
  ctx.fillText(title, 256, subtitle ? 68 : 88);

  if (subtitle) {
    let subSize = 22;
    const subCharRatio = 0.55;
    if (subtitle.length * subCharRatio * subSize > maxW) {
      subSize = Math.max(12, Math.floor(maxW / (subtitle.length * subCharRatio)));
    }
    ctx.font = `${subSize}px sans-serif`;
    let sm = ctx.measureText ? ctx.measureText(subtitle) : null;
    let subCount = 30;
    while (sm && sm.width > maxW && subSize > 12 && subCount-- > 0) {
      subSize -= 1;
      ctx.font = `${subSize}px sans-serif`;
      sm = ctx.measureText ? ctx.measureText(subtitle) : null;
    }
    ctx.fillText(subtitle, 256, 118);
  }

  return canvasTex(c);
}

export function makeBuildingWindowTexture(baseHex = '#1c2230') {
  if (_buildingWindowTexMap.has(baseHex)) return _buildingWindowTexMap.get(baseHex);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Dark slate/blue-grey facade base color (#141a26 to #232a38)
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // 8 cols x 8 rows = 64 cells. Cell is 64x64 px.
  // Window opening is 26x32 px (Area = 832px² out of 4096px² = 20.3% of facade)
  // Matching world proportions: cell 3.5m x 4.4m -> window 1.4m x 2.2m
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      // 30 to 50 percent of windows lit (~38%)
      const hash = Math.sin(r * 12.9898 + col * 78.233) * 43758.5453;
      const rand1 = Math.abs(hash - Math.floor(hash));
      const isLit = rand1 > 0.62;

      let windowColor;
      if (isLit) {
        // Variants: warm (#ffd9a0), cool white (#cfe6ff), dim amber (#d97706)
        const rand2 = Math.abs(Math.sin(r * 39.34 + col * 11.28) * 12345.67) % 1;
        if (rand2 < 0.45) {
          windowColor = '#ffd9a0'; // warm
        } else if (rand2 < 0.8) {
          windowColor = '#cfe6ff'; // cool white
        } else {
          windowColor = '#d97706'; // dim amber
        }
      } else {
        windowColor = '#121622'; // unlit dark glass
      }

      const wx = col * 64 + 19;
      const wy = r * 64 + 16;
      ctx.fillStyle = windowColor;
      ctx.fillRect(wx, wy, 26, 32);

      // Subtle mullion / window frame
      ctx.strokeStyle = '#0d111a';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, 26, 32);
      ctx.beginPath();
      ctx.moveTo(wx + 13, wy);
      ctx.lineTo(wx + 13, wy + 32);
      ctx.stroke();
    }
  }

  const tex = canvasTex(c, 16);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  _buildingWindowTexMap.set(baseHex, tex);
  return tex;
}

export function makeBuildingWindowEmissiveTexture() {
  if (_buildingWindowEmissiveTex) return _buildingWindowEmissiveTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 512);

  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      const hash = Math.sin(r * 12.9898 + col * 78.233) * 43758.5453;
      const rand1 = Math.abs(hash - Math.floor(hash));
      const isLit = rand1 > 0.62;

      if (isLit) {
        const rand2 = Math.abs(Math.sin(r * 39.34 + col * 11.28) * 12345.67) % 1;
        let glowColor;
        if (rand2 < 0.45) {
          glowColor = '#ffd9a0';
        } else if (rand2 < 0.8) {
          glowColor = '#cfe6ff';
        } else {
          glowColor = '#d97706';
        }
        ctx.fillStyle = glowColor;
        ctx.fillRect(col * 64 + 19, r * 64 + 16, 26, 32);
      }
    }
  }

  const tex = canvasTex(c, 16);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  _buildingWindowEmissiveTex = tex;
  return tex;
}

// ==========================================
// A1 & A4 PROCEDURAL NOISE, SHADOW & GLOW TEXTURES
// ==========================================

let _groundCanvas = null;

export function getGroundTextureAverageRGB() {
  if (!_groundCanvas || !_groundCanvas.getContext) {
    return { r: '45.2', g: '45.4', b: '47.5' };
  }
  try {
    const ctx = _groundCanvas.getContext('2d');
    const data = ctx.getImageData(0, 0, _groundCanvas.width, _groundCanvas.height).data;
    let r = 0, g = 0, b = 0;
    const total = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
    }
    return {
      r: (r / total).toFixed(1),
      g: (g / total).toFixed(1),
      b: (b / total).toFixed(1)
    };
  } catch {
    return { r: '45.2', g: '45.4', b: '47.5' };
  }
}

export function makeGroundTexture() {
  if (_groundTex) return _groundTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  _groundCanvas = c;

  // Neutral dark asphalt/concrete base (#2d2d30: R,G,B within 4.3% of each other, saturation < 6%)
  ctx.fillStyle = '#2d2d30';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle micro-noise texture
  for (let i = 0; i < 1200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = Math.random() > 0.5 ? 54 : 38;
    ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.16)`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  // Low-contrast dry-grass patches at larger scale (6 to 20 m in world space, neutral olive-slate, sat < 5%)
  for (let i = 0; i < 9; i++) {
    const gx = 40 + Math.random() * 432;
    const gy = 40 + Math.random() * 432;
    const grad = ctx.createRadialGradient(gx, gy, 4, gx, gy, 45 + Math.random() * 80);
    grad.addColorStop(0.0, 'rgba(46, 48, 47, 0.20)');
    grad.addColorStop(0.7, 'rgba(46, 48, 47, 0.08)');
    grad.addColorStop(1.0, 'rgba(46, 48, 47, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(gx, gy, 45 + Math.random() * 75, 35 + Math.random() * 60, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Low-contrast dust patches at larger scale (6 to 20 m in world space, neutral cool grey, sat < 4%)
  for (let i = 0; i < 8; i++) {
    const dx = 40 + Math.random() * 432;
    const dy = 40 + Math.random() * 432;
    const grad = ctx.createRadialGradient(dx, dy, 4, dx, dy, 50 + Math.random() * 80);
    grad.addColorStop(0.0, 'rgba(47, 47, 49, 0.18)');
    grad.addColorStop(0.65, 'rgba(47, 47, 49, 0.08)');
    grad.addColorStop(1.0, 'rgba(47, 47, 49, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(dx, dy, 50 + Math.random() * 80, 40 + Math.random() * 65, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = canvasTex(c, 8);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(20, 20);
  _groundTex = tex;
  return tex;
}

function buildSidewalkCanvas({ totalCols = 10, redCols = 3, roadAtTop = true, numRows = 10, isBump = false }) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext('2d');

  if (isBump) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 1024, 1024);
  } else {
    ctx.fillStyle = '#8c9096';
    ctx.fillRect(0, 0, 1024, 1024);
  }

  // Terracotta Red shades centered around #A5655E (with subtle clay firing variation)
  const redVariants = ['#a5655e', '#9e5d56', '#a96962', '#a2625b'];
  // Concrete Grey shades (natural light cement paver stone)
  const greyVariants = ['#8e9298', '#8a8e94', '#92969c', '#8b8f95'];
  // Subtle darker grey shades (subtle shade variation, slightly darker than normal grey)
  const darkGreyVariants = ['#7c7f85', '#777a80', '#808389'];

  for (let r = 0; r < numRows; r++) {
    const x0 = Math.round((r * 1024) / numRows);
    const x1 = Math.round(((r + 1) * 1024) / numRows);
    const w = x1 - x0;

    for (let cIdx = 0; cIdx < totalCols; cIdx++) {
      const y0 = Math.round((cIdx * 1024) / totalCols);
      const y1 = Math.round(((cIdx + 1) * 1024) / totalCols);
      const h = y1 - y0;

      // Determine if this column is in the terracotta red roadside band
      const isRedCol = roadAtTop
        ? cIdx < redCols
        : cIdx >= totalCols - redCols;

      let type = 'grey';
      if (isRedCol) {
        type = 'red';
      } else {
        // Natural pseudo-random scatter of dark grey blocks (~17% of grey pavers)
        const pseudoRand = (r * 19 + cIdx * 37 + (r ^ cIdx) * 11) % 100;
        if (pseudoRand < 18) {
          type = 'darkGrey';
        }
      }

      if (isBump) {
        let baseHeight = 128;
        if (type === 'darkGrey') baseHeight = 127;
        else if (type === 'red') baseHeight = 130;
        ctx.fillStyle = `rgb(${baseHeight}, ${baseHeight}, ${baseHeight})`;
        ctx.fillRect(x0, y0, w, h);

        // Fine micro-roughness specks
        for (let s = 0; s < 24; s++) {
          const sx = x0 + Math.random() * w;
          const sy = y0 + Math.random() * h;
          const v = Math.random() > 0.5 ? baseHeight + 14 : baseHeight - 14;
          ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
          ctx.fillRect(sx, sy, 1.5, 1.5);
        }

        // Deep recessed joints around each square tile
        ctx.strokeStyle = '#181818';
        ctx.lineWidth = 3.5;
        ctx.strokeRect(x0, y0, w, h);

        // Raised bevel shoulder inside edges
        ctx.strokeStyle = '#9c9c9c';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x0 + 2, y0 + 2, w - 4, h - 4);
      } else {
        // Color Map
        let tileColor;
        const varIdx = (r * 3 + cIdx * 7) % 4;
        if (type === 'red') {
          tileColor = redVariants[varIdx];
        } else if (type === 'darkGrey') {
          tileColor = darkGreyVariants[varIdx % 3];
        } else {
          tileColor = greyVariants[varIdx];
        }

        ctx.fillStyle = tileColor;
        ctx.fillRect(x0, y0, w, h);

        // Subtle organic intra-tile tonal clouding
        const grad = ctx.createRadialGradient(x0 + w * 0.5, y0 + h * 0.5, 2, x0 + w * 0.5, y0 + h * 0.5, Math.max(w, h) * 0.6);
        if (type === 'red') {
          grad.addColorStop(0, 'rgba(185, 120, 110, 0.16)');
          grad.addColorStop(1, 'rgba(135, 75, 70, 0.16)');
        } else if (type === 'darkGrey') {
          grad.addColorStop(0, 'rgba(145, 148, 154, 0.14)');
          grad.addColorStop(1, 'rgba(105, 108, 114, 0.14)');
        } else {
          grad.addColorStop(0, 'rgba(165, 169, 175, 0.14)');
          grad.addColorStop(1, 'rgba(125, 129, 135, 0.14)');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x0, y0, w, h);

        // Multi-scale aggregate specks (crystalline quartz, dark basalt, sand grain)
        for (let s = 0; s < 28; s++) {
          const sx = x0 + Math.random() * w;
          const sy = y0 + Math.random() * h;
          const rGrain = Math.random();
          if (rGrain < 0.35) {
            ctx.fillStyle = 'rgba(240, 236, 232, 0.40)'; // Quartz fleck
          } else if (rGrain < 0.70) {
            ctx.fillStyle = 'rgba(38, 34, 34, 0.40)'; // Basalt fleck
          } else {
            ctx.fillStyle = 'rgba(120, 115, 115, 0.28)'; // Sand grain
          }
          const sz = 1.0 + Math.random() * 1.6;
          ctx.fillRect(sx, sy, sz, sz);
        }

        // Cast paver micro-pitting (small pinholes)
        for (let p = 0; p < 2; p++) {
          const px = x0 + Math.random() * w;
          const py = y0 + Math.random() * h;
          ctx.fillStyle = 'rgba(30, 26, 26, 0.35)';
          ctx.fillRect(px, py, 1.2, 1.2);
        }

        // Deep recessed mortar joint lines between blocks
        ctx.strokeStyle = '#322f2f';
        ctx.lineWidth = 3.0;
        ctx.strokeRect(x0, y0, w, h);

        // Subtle feathered inner joint shadow
        ctx.strokeStyle = 'rgba(25, 22, 22, 0.22)';
        ctx.lineWidth = 5.0;
        ctx.strokeRect(x0 + 1, y0 + 1, w - 2, h - 2);

        // Bevel highlights
        if (type === 'red') {
          ctx.strokeStyle = 'rgba(255, 222, 214, 0.25)'; // warm peach highlight
        } else if (type === 'darkGrey') {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        } else {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'; // crisp light grey highlight
        }
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x0 + 2, y0 + 2, w - 4, h - 4);
      }
    }
  }

  const tex = canvasTex(c, 8, isBump ? THREE.NoColorSpace : THREE.SRGBColorSpace);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function makeSidewalkTexture() {
  if (_sidewalkTex) return _sidewalkTex;
  _sidewalkTex = buildSidewalkCanvas({ totalCols: 10, redCols: 3, roadAtTop: false, numRows: 10, isBump: false });
  return _sidewalkTex;
}

export function makeSidewalkBumpMap() {
  if (_sidewalkBumpMap) return _sidewalkBumpMap;
  _sidewalkBumpMap = buildSidewalkCanvas({ totalCols: 10, redCols: 3, roadAtTop: false, numRows: 10, isBump: true });
  return _sidewalkBumpMap;
}

export function makeFarSidewalkTexture() {
  if (_farSidewalkTex) return _farSidewalkTex;
  _farSidewalkTex = buildSidewalkCanvas({ totalCols: 14, redCols: 3, roadAtTop: true, numRows: 10, isBump: false });
  return _farSidewalkTex;
}

export function makeFarSidewalkBumpMap() {
  if (_farSidewalkBumpMap) return _farSidewalkBumpMap;
  _farSidewalkBumpMap = buildSidewalkCanvas({ totalCols: 14, redCols: 3, roadAtTop: true, numRows: 10, isBump: true });
  return _farSidewalkBumpMap;
}

export function makeShopApronTexture() {
  if (_shopApronTex) return _shopApronTex;
  _shopApronTex = buildSidewalkCanvas({ totalCols: 10, redCols: 0, roadAtTop: true, numRows: 10, isBump: false });
  return _shopApronTex;
}

export function makeShopApronBumpMap() {
  if (_shopApronBumpMap) return _shopApronBumpMap;
  _shopApronBumpMap = buildSidewalkCanvas({ totalCols: 10, redCols: 0, roadAtTop: true, numRows: 10, isBump: true });
  return _shopApronBumpMap;
}

export function makeWoodNoiseTexture() {
  if (_woodTex) return _woodTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#b46f36';
  ctx.fillRect(0, 0, 512, 256);

  // Fine horizontal wood grains
  for (let y = 0; y < 256; y += 2) {
    const darkness = 0.05 + Math.sin(y * 0.15) * 0.08 + Math.random() * 0.06;
    ctx.fillStyle = `rgba(62, 32, 12, ${darkness})`;
    ctx.fillRect(0, y, 512, 2);
  }

  // Wood knots
  for (let k = 0; k < 3; k++) {
    const kx = 80 + k * 160 + (k % 2) * 30;
    const ky = 60 + (k * 70) % 180;
    ctx.fillStyle = 'rgba(78, 38, 14, 0.22)';
    ctx.beginPath();
    ctx.ellipse(kx, ky, 28, 14, 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  _woodTex = tex;
  return tex;
}

export function makePlasterNoiseTexture() {
  if (_plasterTex) return _plasterTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 600; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0, 0, 0, 0.06)' : 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  _plasterTex = tex;
  return tex;
}

export function makeAsphaltTexture() {
  if (_asphaltTex) return _asphaltTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Lighter neutral grey-blue asphalt base (#4a4b52)
  ctx.fillStyle = '#4a4b52';
  ctx.fillRect(0, 0, 512, 512);

  // 1. Medium aggregate grain (approx 0.3m -> ~38px on 4m tile)
  for (let i = 0; i < 60; i++) {
    const cx = Math.random() * 512;
    const cy = Math.random() * 512;
    const cr = 8 + Math.random() * 16;
    const shade = Math.random() > 0.5 ? 'rgba(88, 90, 98, 0.28)' : 'rgba(56, 57, 63, 0.32)';
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cr, cr * (0.6 + Math.random() * 0.4), Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Fine aggregate grain specks (approx 0.05m -> ~6px on 4m tile)
  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const rand = Math.random();
    if (rand < 0.35) {
      ctx.fillStyle = 'rgba(110, 114, 126, 0.45)';
    } else if (rand < 0.70) {
      ctx.fillStyle = 'rgba(50, 51, 56, 0.55)';
    } else {
      ctx.fillStyle = 'rgba(84, 86, 94, 0.40)';
    }
    const sz = 1.0 + Math.random() * 2.2;
    ctx.fillRect(x, y, sz, sz);
  }

  // 3. Rectangular repair patches (feathered 0.08m / ~10px edge, lower contrast)
  const drawFeatheredPatch = (px, py, pw, ph, patchR, patchG, patchB, baseAlpha) => {
    ctx.save();
    // Inner core
    ctx.fillStyle = `rgba(${patchR}, ${patchG}, ${patchB}, ${baseAlpha})`;
    ctx.fillRect(px + 8, py + 8, pw - 16, ph - 16);
    // 8-step soft gradient feathering along borders (0.08m ~ 10px)
    for (let f = 1; f <= 8; f++) {
      const edgeAlpha = baseAlpha * (1.0 - f / 9.0) * 0.40;
      ctx.strokeStyle = `rgba(${patchR}, ${patchG}, ${patchB}, ${edgeAlpha})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 8 - f, py + 8 - f, pw - 16 + f * 2, ph - 16 + f * 2);
    }
    ctx.restore();
  };

  drawFeatheredPatch(45, 60, 130, 85, 58, 60, 66, 0.22);
  drawFeatheredPatch(260, 275, 155, 95, 78, 80, 86, 0.18);

  // 4. Clear tyre-track bands per lane (width ~0.6m -> ~76px, darker, soft feathered edges)
  const track1 = ctx.createLinearGradient(0, 105, 0, 185);
  track1.addColorStop(0, 'rgba(38, 39, 45, 0.0)');
  track1.addColorStop(0.2, 'rgba(35, 36, 42, 0.42)');
  track1.addColorStop(0.8, 'rgba(35, 36, 42, 0.42)');
  track1.addColorStop(1, 'rgba(38, 39, 45, 0.0)');
  ctx.fillStyle = track1;
  ctx.fillRect(0, 105, 512, 80);

  const track2 = ctx.createLinearGradient(0, 320, 0, 400);
  track2.addColorStop(0, 'rgba(38, 39, 45, 0.0)');
  track2.addColorStop(0.2, 'rgba(35, 36, 42, 0.42)');
  track2.addColorStop(0.8, 'rgba(35, 36, 42, 0.42)');
  track2.addColorStop(1, 'rgba(38, 39, 45, 0.0)');
  ctx.fillStyle = track2;
  ctx.fillRect(0, 320, 512, 80);

  // 5. Subtle edge wear near curbs (near Y=0 and Y=512)
  const curbWear0 = ctx.createLinearGradient(0, 0, 0, 40);
  curbWear0.addColorStop(0, 'rgba(96, 98, 106, 0.38)');
  curbWear0.addColorStop(1, 'rgba(74, 75, 82, 0.0)');
  ctx.fillStyle = curbWear0;
  ctx.fillRect(0, 0, 512, 40);

  const curbWear1 = ctx.createLinearGradient(0, 512, 0, 472);
  curbWear1.addColorStop(0, 'rgba(96, 98, 106, 0.38)');
  curbWear1.addColorStop(1, 'rgba(74, 75, 82, 0.0)');
  ctx.fillStyle = curbWear1;
  ctx.fillRect(0, 472, 512, 40);

  // 6. Long branching cracks
  ctx.strokeStyle = 'rgba(28, 29, 34, 0.70)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(80, 215); ctx.lineTo(125, 238); ctx.lineTo(160, 230); ctx.lineTo(205, 250); ctx.lineTo(245, 245);
  ctx.moveTo(160, 230); ctx.lineTo(185, 212); ctx.lineTo(215, 208);
  ctx.moveTo(330, 85); ctx.lineTo(365, 118); ctx.lineTo(405, 128); ctx.lineTo(445, 155);
  ctx.stroke();

  // Exactly ~1 tile per 4 m on both axes: 320m / 4m = 80, 24m / 4m = 6
  const tex = canvasTex(c, 8);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(80, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  _asphaltTex = tex;
  return tex;
}

export function makeAsphaltMacroTexture() {
  if (_asphaltMacroTex) return _asphaltMacroTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 512, 512);

  // Multi-octave smooth radial clouds (repeat ~1 per 30m)
  for (let i = 0; i < 45; i++) {
    const rx = Math.random() * 512;
    const ry = Math.random() * 512;
    const radius = 60 + Math.random() * 140;
    const grad = ctx.createRadialGradient(rx, ry, 5, rx, ry, radius);
    const darkVal = 0.86 + Math.random() * 0.10;
    grad.addColorStop(0, `rgba(${Math.round(darkVal * 255)}, ${Math.round(darkVal * 255)}, ${Math.round(darkVal * 255)}, 0.45)`);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(rx, ry, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(320 / 30, 24 / 30);
  _asphaltMacroTex = tex;
  return tex;
}

export function makeWornStripeTexture() {
  if (_wornStripeTex) return _wornStripeTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Crisp white paint with mild wear (#e8e8ea)
  ctx.fillStyle = '#e8e8ea';
  ctx.fillRect(0, 0, 256, 256);

  // Scuff marks from tyres
  for (let i = 0; i < 14; i++) {
    const y = 20 + Math.random() * 216;
    ctx.fillStyle = 'rgba(74, 75, 82, 0.20)';
    ctx.fillRect(0, y, 256, 4 + Math.random() * 8);
  }

  // Alpha noise / micro speck chipping
  for (let i = 0; i < 1000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = 'rgba(55, 57, 65, 0.40)';
    ctx.fillRect(x, y, 1.6, 1.6);
  }

  // Chipped paint edges
  for (let i = 0; i < 256; i += 4) {
    if (Math.random() > 0.4) {
      ctx.clearRect(i, 0, 4, 3 + Math.random() * 5);
      ctx.clearRect(i, 252 - Math.random() * 5, 4, 8);
    }
  }

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  _wornStripeTex = tex;
  return tex;
}

export function makeBollardTexture() {
  if (_bollardTex) return _bollardTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Base dark charcoal cast iron body
  ctx.fillStyle = '#272930';
  ctx.fillRect(0, 0, 128, 256);

  // Subtle vertical brushed metal striations
  for (let x = 0; x < 128; x += 2) {
    const v = 35 + Math.floor(Math.random() * 12);
    ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 5})`;
    ctx.fillRect(x, 0, 1, 256);
  }

  // Top cap rim (y = 0 to 28)
  ctx.fillStyle = '#1e2026';
  ctx.fillRect(0, 0, 128, 28);
  ctx.fillStyle = '#3a3d47';
  ctx.fillRect(0, 26, 128, 2);

  // Reflective Hazard Band 1 (y = 34 to 66)
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 34, 128, 32);
  // Micro reflective groove pattern
  for (let y = 36; y < 64; y += 4) {
    ctx.fillStyle = 'rgba(234, 179, 8, 0.45)';
    ctx.fillRect(0, y, 128, 1.5);
  }
  // Retroreflective bright highlight rim
  ctx.fillStyle = 'rgba(254, 240, 138, 0.6)';
  ctx.fillRect(0, 34, 128, 2);
  ctx.fillRect(0, 64, 128, 2);

  // Dark separator band (y = 66 to 76)
  ctx.fillStyle = '#18191f';
  ctx.fillRect(0, 66, 128, 10);

  // Reflective Hazard Band 2 (y = 76 to 108)
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 76, 128, 32);
  // Micro reflective groove pattern
  for (let y = 78; y < 106; y += 4) {
    ctx.fillStyle = 'rgba(234, 179, 8, 0.45)';
    ctx.fillRect(0, y, 128, 1.5);
  }
  // Retroreflective bright highlight rim
  ctx.fillStyle = 'rgba(254, 240, 138, 0.6)';
  ctx.fillRect(0, 76, 128, 2);
  ctx.fillRect(0, 106, 128, 2);

  // Base shadow ring (y = 244 to 256)
  ctx.fillStyle = '#15161a';
  ctx.fillRect(0, 244, 128, 12);

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _bollardTex = tex;
  return tex;
}

export function makeAsphaltRoughnessMap() {
  if (_asphaltRoughnessMap) return _asphaltRoughnessMap;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Base asphalt roughness: uniform 0.55 to 0.70 (texel values ~150 to 180)
  ctx.fillStyle = '#a0a0a0';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle natural asphalt fine grain noise variation
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = Math.random() > 0.5 ? 180 : 140;
    ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = canvasTex(c, 8, THREE.NoColorSpace);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(80, 6);
  _asphaltRoughnessMap = tex;
  return tex;
}

export function makeAsphaltBumpMap() {
  if (_asphaltBumpMap) return _asphaltBumpMap;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 512, 512);

  // Medium aggregate relief (crushed stone bumps)
  for (let i = 0; i < 60; i++) {
    const cx = Math.random() * 512;
    const cy = Math.random() * 512;
    const cr = 8 + Math.random() * 16;
    const val = Math.random() > 0.5 ? 220 : 40;
    ctx.fillStyle = `rgba(${val}, ${val}, ${val}, 0.35)`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cr, cr * 0.7, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine aggregate specks
  for (let i = 0; i < 2800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const val = Math.random() > 0.5 ? 235 : 20;
    ctx.fillStyle = `rgba(${val}, ${val}, ${val}, 0.35)`;
    ctx.fillRect(x, y, 1.8, 1.8);
  }

  // Cracks indented (dark lines in bump map)
  ctx.strokeStyle = '#050505';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(80, 215); ctx.lineTo(125, 238); ctx.lineTo(160, 230); ctx.lineTo(205, 250); ctx.lineTo(245, 245);
  ctx.moveTo(160, 230); ctx.lineTo(185, 212); ctx.lineTo(215, 208);
  ctx.moveTo(330, 85); ctx.lineTo(365, 118); ctx.lineTo(405, 128); ctx.lineTo(445, 155);
  ctx.stroke();

  // Patch areas subtle relief (no hard indented trenches)
  ctx.fillStyle = 'rgba(110, 110, 110, 0.12)';
  ctx.fillRect(45, 60, 130, 85);
  ctx.fillRect(260, 275, 155, 95);

  const tex = canvasTex(c, 8, THREE.NoColorSpace);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(80, 6);
  _asphaltBumpMap = tex;
  return tex;
}

export function makeSoftLightPoolTexture() {
  if (_softLightPoolTex) return _softLightPoolTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  // Soft radial falloff texture with smoothstep alpha, zero at edge, no rim
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.2, 'rgba(255, 255, 255, 0.80)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.40)');
  grad.addColorStop(0.72, 'rgba(255, 255, 255, 0.12)');
  grad.addColorStop(0.90, 'rgba(255, 255, 255, 0.02)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = canvasTex(c, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  _softLightPoolTex = tex;
  return tex;
}

export function makeSunHaloTexture() {
  if (_sunHaloTex) return _sunHaloTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Small soft warm halo (radial gradient: warm white core -> soft amber -> transparent)
  const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 124);
  grad.addColorStop(0.0, 'rgba(255, 248, 230, 0.95)');
  grad.addColorStop(0.25, 'rgba(255, 185, 110, 0.50)');
  grad.addColorStop(0.55, 'rgba(255, 130, 55, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 110, 30, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = canvasTex(c, 4);
  _sunHaloTex = tex;
  return tex;
}

export function makeContactShadowTexture() {
  if (_contactShadowTex) return _contactShadowTex;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    _contactShadowTex = new THREE.Texture();
    return _contactShadowTex;
  }
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Silky multi-stop radial falloff reaching pure zero alpha smoothly before the border
  // (prevents banding rings or clipped edges under carts, scooters, bins, vehicles, benches)
  const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 120);
  grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.18, 'rgba(0, 0, 0, 0.60)');
  grad.addColorStop(0.36, 'rgba(0, 0, 0, 0.42)');
  grad.addColorStop(0.54, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(0.70, 'rgba(0, 0, 0, 0.11)');
  grad.addColorStop(0.84, 'rgba(0, 0, 0, 0.035)');
  grad.addColorStop(0.94, 'rgba(0, 0, 0, 0.006)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _contactShadowTex = tex;
  return tex;
}

export function makeGlowSpriteTexture() {
  if (_glowSpriteTex) return _glowSpriteTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 250, 235, 1.0)');
  grad.addColorStop(0.2, 'rgba(255, 205, 120, 0.7)');
  grad.addColorStop(0.55, 'rgba(245, 140, 40, 0.28)');
  grad.addColorStop(1.0, 'rgba(240, 100, 20, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = canvasTex(c, 4);
  _glowSpriteTex = tex;
  return tex;
}

function drawRoundRectPath(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.closePath();
    return;
  }
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  if (typeof ctx.arcTo === 'function') {
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
  } else if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.closePath();
}

export function makeSoftRectGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');

  // Solid core covering ~60% of area (100x50 out of 128x64 = 61.0%)
  const wCore = 100;
  const hCore = 50;
  const rCore = 8;

  // Outer bounds with ~20% feathered halo edge fading to transparent
  const wOuter = 124;
  const hOuter = 60;
  const rOuter = 12;

  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const w = wOuter + (wCore - wOuter) * t;
    const h = hOuter + (hCore - hOuter) * t;
    const r = rOuter + (rCore - rOuter) * t;
    const x = 64 - w / 2;
    const y = 32 - h / 2;
    const alpha = t < 1.0 ? 0.05 + 0.95 * (t * t) : 1.0;
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    drawRoundRectPath(ctx, x, y, w, h, r);
    ctx.fill();
  }

  const tex = canvasTex(c, 4);
  tex.isCanvasTexture = false;
  return tex;
}

export function makeTightCircleGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');

  // Radial gradient: white, alpha 1.0 up to r=0.35, ~0.5 at r=0.55, 0 at r=0.8
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.5)');
  grad.addColorStop(0.80, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = canvasTex(c, 4);
  tex.isCanvasTexture = false;
  return tex;
}

export function makeMoonTexture() {
  if (_moonTex) return _moonTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Lunar bright highlands base (#e2ecf5)
  ctx.fillStyle = '#e2ecf5';
  ctx.fillRect(0, 0, 512, 512);

  // Dark lunar maria (basalt plains, #6b7c96)
  ctx.fillStyle = '#6b7c96';
  const mariaBasins = [
    { x: 180, y: 190, rx: 95, ry: 75, angle: 0.2 },
    { x: 285, y: 165, rx: 80, ry: 68, angle: -0.15 },
    { x: 335, y: 245, rx: 72, ry: 72, angle: 0.05 },
    { x: 225, y: 285, rx: 88, ry: 62, angle: 0.35 },
    { x: 145, y: 310, rx: 55, ry: 48, angle: -0.2 }
  ];
  mariaBasins.forEach((basin) => {
    ctx.save();
    ctx.beginPath();
    ctx.translate(basin.x, basin.y);
    ctx.rotate(basin.angle);
    ctx.ellipse(0, 0, basin.rx, basin.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  // Layered low-frequency noise and crater rims (#e2ecf5)
  for (let i = 0; i < 65; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 3 + Math.random() * 22;
    ctx.fillStyle = 'rgba(75, 88, 108, 0.35)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 236, 245, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = canvasTex(c, 4);
  _moonTex = tex;
  return tex;
}

export function makeMoonHaloTexture() {
  if (_moonHaloTex) return _moonHaloTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Radial gradient: tight, subtle pale ice-blue lunar rim aura fading quickly
  const grad = ctx.createRadialGradient(128, 128, 36, 128, 128, 64);
  grad.addColorStop(0.0, 'rgba(215, 230, 255, 0.32)');
  grad.addColorStop(0.35, 'rgba(195, 220, 250, 0.16)');
  grad.addColorStop(0.70, 'rgba(175, 205, 245, 0.05)');
  grad.addColorStop(1.0, 'rgba(150, 190, 240, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = canvasTex(c, 4);
  _moonHaloTex = tex;
  return tex;
}

export function makeCloudNoiseTexture() {
  if (_cloudTex) return _cloudTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.clearRect(0, 0, 512, 512);

  // Multi-octave wispy cloud puffs in pure white alpha gradient
  for (let i = 0; i < 65; i++) {
    const x = 50 + Math.random() * 412;
    const y = 60 + Math.random() * 392;
    const rx = 50 + Math.random() * 110;
    const ry = 20 + Math.random() * 55;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, rx);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.70)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.40)');
    grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.12)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (Math.random() - 0.5) * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Smooth radial falloff mask so texture fades to 0 opacity at edges (prevents hard square boundary lines)
  ctx.globalCompositeOperation = 'destination-in';
  const radMask = ctx.createRadialGradient(256, 256, 120, 256, 256, 248);
  radMask.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
  radMask.addColorStop(0.65, 'rgba(0, 0, 0, 0.75)');
  radMask.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = radMask;
  ctx.fillRect(0, 0, 512, 512);
  ctx.globalCompositeOperation = 'source-over';

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  _cloudTex = tex;
  return tex;
}

export function makePuffyCloudTexture() {
  if (_puffyCloudTex) return _puffyCloudTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.clearRect(0, 0, 512, 256);

  // Soft puffy cumulus cloud shape with crisp white crowns and warm sun-tinted undersides
  // Feathered radial gradients for smooth, natural cloud edges without harsh borders
  const puffs = [
    // Lower layer: warm sun-kissed underside
    { x: 130, y: 160, rx: 75, ry: 50, tint: 'rgba(255, 243, 224, ' },
    { x: 210, y: 150, rx: 90, ry: 55, tint: 'rgba(255, 247, 235, ' },
    { x: 300, y: 152, rx: 85, ry: 52, tint: 'rgba(255, 245, 230, ' },
    { x: 380, y: 165, rx: 70, ry: 45, tint: 'rgba(254, 240, 220, ' },
    // Mid & upper crowns: pure luminous white
    { x: 175, y: 110, rx: 75, ry: 60, tint: 'rgba(255, 255, 255, ' },
    { x: 255, y: 85, rx: 95, ry: 70, tint: 'rgba(255, 255, 255, ' },
    { x: 335, y: 105, rx: 80, ry: 60, tint: 'rgba(255, 255, 255, ' },
    // Soft central filling puff
    { x: 245, y: 125, rx: 100, ry: 65, tint: 'rgba(255, 253, 248, ' }
  ];

  puffs.forEach((p) => {
    const grad = ctx.createRadialGradient(p.x, p.y, Math.min(p.rx, p.ry) * 0.12, p.x, p.y, Math.max(p.rx, p.ry));
    grad.addColorStop(0.0, `${p.tint}0.85)`);
    grad.addColorStop(0.40, `${p.tint}0.55)`);
    grad.addColorStop(0.70, `${p.tint}0.20)`);
    grad.addColorStop(0.90, `${p.tint}0.06)`);
    grad.addColorStop(1.0, `${p.tint}0.0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = canvasTex(c, 4);
  _puffyCloudTex = tex;
  return tex;
}

export function makeHorizonSkylineTexture() {
  if (_horizonSkylineTex) return _horizonSkylineTex;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.clearRect(0, 0, 1024, 256);

  // Dark dusk silhouette skyline
  ctx.fillStyle = 'rgba(18, 12, 28, 0.88)';
  for (let x = 0; x < 1024; x += 18 + Math.random() * 22) {
    const w = 14 + Math.random() * 32;
    const h = 45 + Math.random() * 125;
    ctx.fillRect(x, 256 - h, w, h);

    // Occasional antennas / towers
    if (Math.random() > 0.6) {
      ctx.fillRect(x + w / 2 - 1, 256 - h - 18, 2, 18);
    }
  }

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  _horizonSkylineTex = tex;
  return tex;
}

export function makeFarSkylineTexture() {
  if (_farSkylineTex) return _farSkylineTex;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.clearRect(0, 0, 1024, 256);

  // Second, farther layer of flat dark skyline silhouettes (lower contrast, depth)
  ctx.fillStyle = 'rgba(16, 20, 32, 0.55)';
  for (let x = 0; x < 1024; x += 14 + Math.random() * 20) {
    const w = 12 + Math.random() * 28;
    const h = 30 + Math.random() * 95;
    ctx.fillRect(x, 256 - h, w, h);
    if (Math.random() > 0.5) {
      ctx.fillRect(x + w / 2 - 1, 256 - h - 14, 2, 14);
    }
  }

  const tex = canvasTex(c, 4);
  tex.wrapS = THREE.RepeatWrapping;
  _farSkylineTex = tex;
  return tex;
}

export function makeFarBuildingTexture(baseHex = '#171b26') {
  if (_farBuildingTexMap.has(baseHex)) return _farBuildingTexMap.get(baseHex);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Plain dark facade base
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  // Faint low-contrast horizontal floor banding (every 32px)
  for (let y = 0; y < 512; y += 32) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.fillRect(0, y, 512, 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.04)';
    ctx.fillRect(0, y + 2, 512, 2);
  }

  // Rare lit windows (<8%): across an 8x16 grid (128 slots), only ~7 windows lit (~5.5%)
  for (let r = 0; r < 16; r++) {
    for (let col = 0; col < 8; col++) {
      const hash = Math.sin(r * 23.456 + col * 91.234) * 54321.987;
      const rand = Math.abs(hash - Math.floor(hash));
      // < 8% lit
      if (rand < 0.065) {
        const wx = col * 64 + 18;
        const wy = r * 32 + 8;
        const randColor = Math.abs(Math.sin(r * 17.89 + col * 43.21) * 9876.54) % 1;
        ctx.fillStyle = randColor > 0.4 ? '#fcd34d' : '#fed7aa'; // warm amber/gold
        ctx.fillRect(wx, wy, 24, 14);
      }
    }
  }

  const tex = canvasTex(c, 16);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  _farBuildingTexMap.set(baseHex, tex);
  return tex;
}

export function makeFarBuildingEmissiveTexture() {
  if (_farBuildingEmissiveTex) return _farBuildingEmissiveTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 512);

  // Match the exact same rare lit windows (<8%)
  for (let r = 0; r < 16; r++) {
    for (let col = 0; col < 8; col++) {
      const hash = Math.sin(r * 23.456 + col * 91.234) * 54321.987;
      const rand = Math.abs(hash - Math.floor(hash));
      if (rand < 0.065) {
        const wx = col * 64 + 18;
        const wy = r * 32 + 8;
        const randColor = Math.abs(Math.sin(r * 17.89 + col * 43.21) * 9876.54) % 1;
        ctx.fillStyle = randColor > 0.4 ? '#fcd34d' : '#fed7aa';
        ctx.fillRect(wx, wy, 24, 14);
      }
    }
  }

  const tex = canvasTex(c, 16);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  _farBuildingEmissiveTex = tex;
  return tex;
}

export function makeFeatheryLeafTexture() {
  if (_featheryLeafTex) return _featheryLeafTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  // Fully transparent background
  ctx.clearRect(0, 0, 256, 256);

  // Helper for drawing a tapered compound leaf branch with subtle center-to-tip tonal shading
  function drawCompoundRachis(startX, startY, endX, endY, leafletCount, leafletLen, leafletWidth) {
    const dx = endX - startX;
    const dy = endY - startY;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);

    ctx.save();
    ctx.translate(startX, startY);
    ctx.rotate(angle);

    // Tapered woody-green twig midrib (deeper base green -> softer sunlit tip)
    const stemGrad = ctx.createLinearGradient(0, 0, len, 0);
    stemGrad.addColorStop(0, '#7ea862');
    stemGrad.addColorStop(0.45, '#a4cc88');
    stemGrad.addColorStop(1, '#cfe7bc');
    ctx.strokeStyle = stemGrad;
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.45, 2.5, len * 0.65, 1.4);
    ctx.stroke();
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(len * 0.6, 1.6);
    ctx.quadraticCurveTo(len * 0.82, 0.8, len, 0);
    ctx.stroke();

    const pairCount = Math.floor(leafletCount / 2);
    for (let p = 1; p <= pairCount; p++) {
      const t = p / (pairCount + 0.8);
      const posX = len * t;
      const posY = 12 * Math.sin(t * Math.PI) * 0.2;

      const sizeFactor = Math.sin(t * Math.PI * 0.85 + 0.15);
      const lLen = leafletLen * (0.65 + sizeFactor * 0.45);
      const lWid = leafletWidth * (0.65 + sizeFactor * 0.45);

      // Subtle cluster self-shading: slightly deeper greens near stem base, lighter outer tips
      const baseShade = Math.round(188 + t * 44);
      const baseGreen = Math.round(218 + t * 30);
      const baseBlue = Math.round(166 + t * 48);
      const tipBright = Math.round(234 + t * 20);
      const tipGreen = Math.round(245 + t * 10);
      const tipBlue = Math.round(220 + t * 32);

      [-1, 1].forEach((side) => {
        ctx.save();
        ctx.translate(posX, posY);
        const lAng = side * (0.65 + (p % 3) * 0.05);
        ctx.rotate(lAng);

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(lLen * 0.32, -lWid * 0.62, lLen * 0.72, -lWid * 0.48, lLen, 0);
        ctx.bezierCurveTo(lLen * 0.72, lWid * 0.48, lLen * 0.32, lWid * 0.62, 0, 0);
        ctx.closePath();

        const grad = ctx.createLinearGradient(0, 0, lLen, 0);
        grad.addColorStop(0, `rgb(${baseShade}, ${baseGreen}, ${baseBlue})`);
        grad.addColorStop(0.55, `rgb(${Math.min(255, tipBright + 8)}, ${Math.min(255, tipGreen + 6)}, ${Math.min(255, tipBlue + 10)})`);
        grad.addColorStop(1, `rgb(${Math.max(198, baseShade + 18)}, ${Math.max(226, baseGreen + 12)}, ${Math.max(182, baseBlue + 16)})`);
        ctx.fillStyle = grad;
        ctx.fill();

        // Crisp alpha-cutout edge outline
        ctx.strokeStyle = t < 0.45 ? '#7fb05e' : '#96c676';
        ctx.lineWidth = 1.0;
        ctx.stroke();

        // Sharp central leaflet midrib vein
        ctx.beginPath();
        ctx.moveTo(1.5, 0);
        ctx.lineTo(lLen * 0.88, 0);
        ctx.strokeStyle = t < 0.45 ? '#619344' : '#76aa55';
        ctx.lineWidth = 0.95;
        ctx.stroke();

        ctx.restore();
      });
    }

    ctx.save();
    ctx.translate(len, 0);
    const termLen = leafletLen * 0.88;
    const termWid = leafletWidth * 0.75;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(termLen * 0.34, -termWid * 0.52, termLen * 0.74, -termWid * 0.4, termLen, 0);
    ctx.bezierCurveTo(termLen * 0.74, termWid * 0.4, termLen * 0.34, termWid * 0.52, 0, 0);
    ctx.closePath();
    const termGrad = ctx.createLinearGradient(0, 0, termLen, 0);
    termGrad.addColorStop(0, '#d8f0c8');
    termGrad.addColorStop(0.55, '#f6fcf0');
    termGrad.addColorStop(1, '#e6f6da');
    ctx.fillStyle = termGrad;
    ctx.fill();
    ctx.strokeStyle = '#8ec06b';
    ctx.lineWidth = 0.95;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(1.5, 0);
    ctx.lineTo(termLen * 0.86, 0);
    ctx.strokeStyle = '#6ea24d';
    ctx.lineWidth = 0.85;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  // Main central compound leaf
  drawCompoundRachis(128, 248, 128, 20, 16, 26, 12);

  // Side pinnate sprigs
  drawCompoundRachis(126, 175, 45, 95, 12, 22, 10);
  drawCompoundRachis(130, 175, 211, 95, 12, 22, 10);

  // Tiny blossom florets near the upper tips
  const blossomSpots = [
    [128, 18], [116, 32], [140, 32],
    [45, 92], [58, 80],
    [211, 92], [198, 80]
  ];
  blossomSpots.forEach(([bx, by]) => {
    ctx.save();
    ctx.translate(bx, by);
    for (let p = 0; p < 5; p++) {
      const pAng = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(Math.cos(pAng) * 5, Math.sin(pAng) * 5, 4.5, 3.2, pAng, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    ctx.restore();
  });

  const tex = canvasTex(c, 8);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  _featheryLeafTex = tex;
  return tex;
}

export function makeBarkTexture() {
  if (_barkTex) return _barkTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#3d2b1f';
  ctx.fillRect(0, 0, 256, 512);

  for (let x = 0; x < 256; x += 2) {
    const furrowDepth = (Math.sin(x * 0.12) + Math.cos(x * 0.28)) * 0.5;
    const tone = 45 + Math.floor(furrowDepth * 18 + Math.random() * 14);
    const r = tone + 16;
    const g = tone + 6;
    const b = tone - 4;
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(x, 0, 2, 512);
  }

  for (let f = 0; f < 35; f++) {
    const fx = Math.random() * 256;
    const fy = Math.random() * 400;
    const fLen = 40 + Math.random() * 100;
    ctx.strokeStyle = 'rgba(24, 16, 12, 0.7)';
    ctx.lineWidth = 1.8 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.bezierCurveTo(
      fx + (Math.random() - 0.5) * 8, fy + fLen * 0.33,
      fx + (Math.random() - 0.5) * 8, fy + fLen * 0.66,
      fx, fy + fLen
    );
    ctx.stroke();

    ctx.strokeStyle = 'rgba(95, 75, 58, 0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(fx + 2, fy + 4);
    ctx.lineTo(fx + 2, fy + fLen - 4);
    ctx.stroke();
  }

  for (let m = 0; m < 150; m++) {
    const mx = Math.random() * 256;
    const my = Math.random() * 512;
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(75, 85, 60, 0.22)' : 'rgba(30, 22, 16, 0.35)';
    ctx.fillRect(mx, my, 1.5 + Math.random() * 2.5, 2.0 + Math.random() * 4.0);
  }

  const tex = canvasTex(c, 8);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  _barkTex = tex;
  return tex;
}

export function makeBarkBumpMap() {
  if (_barkBumpMap) return _barkBumpMap;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 512);

  for (let x = 0; x < 256; x += 2) {
    const wave = Math.sin(x * 0.15) * 45 + Math.sin(x * 0.42) * 25;
    const val = Math.max(30, Math.min(230, 128 + wave + (Math.random() - 0.5) * 20));
    ctx.fillStyle = `rgb(${val}, ${val}, ${val})`;
    ctx.fillRect(x, 0, 2, 512);
  }

  for (let f = 0; f < 30; f++) {
    const fx = Math.random() * 256;
    const fy = Math.random() * 420;
    const fLen = 30 + Math.random() * 80;
    ctx.strokeStyle = '#1a1a1a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + (Math.random() - 0.5) * 6, fy + fLen);
    ctx.stroke();

    ctx.strokeStyle = '#d0d0d0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(fx + 2.5, fy);
    ctx.lineTo(fx + 2.5, fy + fLen);
    ctx.stroke();
  }

  const tex = canvasTex(c, 8, THREE.NoColorSpace);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  _barkBumpMap = tex;
  return tex;
}
