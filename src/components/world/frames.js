// src/components/world/frames.js
// Photo frames module: Displays memory photos or authentic procedural Warli tribal art on café walls.
// 4 gallery wall frames (back wall and counter side), cover-fit cropping clamped to 1024px,
// click-to-zoom with larger HTML overlay and Escape key dismiss.
// Exposes ctx.frames.setPhotos(urls) with leak-free disposal; never revokes app-owned blob URLs.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function setupFrames(ctx, options = {}) {
  const { scene, camera, controls, root, renderer } = ctx;
  const framesGroup = new THREE.Group();
  framesGroup.name = 'photoFramesGroup';
  scene.add(framesGroup);

  const disposables = [];
  const createdTextures = [];
  const activeUserTextures = []; // Textures owned by loaded photos to dispose on setPhotos
  let activeOverlay = null;
  let overlayRemoveTimeout = null;
  let overlayRemovingEl = null;
  let activeZoomUpdater = null;
  let activeRestoreUpdater = null;
  let savedControlsEnabled = null;
  let restoreCamPos = null;
  let restoreTarget = null;
  let isZooming = false;
  let loadGeneration = 0;
  let disposed = false;
  let currentPhotosList = [];
  const warnedUrls = new Set();

  function cancelCameraTransition() {
    if (activeZoomUpdater) {
      const idx = ctx.updaters.indexOf(activeZoomUpdater);
      if (idx !== -1) ctx.updaters.splice(idx, 1);
      activeZoomUpdater = null;
    }
    if (activeRestoreUpdater) {
      const idx = ctx.updaters.indexOf(activeRestoreUpdater);
      if (idx !== -1) ctx.updaters.splice(idx, 1);
      activeRestoreUpdater = null;
    }
    isZooming = false;
    if (controls && savedControlsEnabled !== null) {
      if (ctx.mode === 'orbit' && !disposed) {
        controls.enabled = savedControlsEnabled;
      }
      savedControlsEnabled = null;
    }
  }

  function cancelOverlayRemoveTimeout() {
    if (overlayRemoveTimeout !== null) {
      clearTimeout(overlayRemoveTimeout);
      overlayRemoveTimeout = null;
    }
    if (overlayRemovingEl && overlayRemovingEl.parentNode) {
      overlayRemovingEl.parentNode.removeChild(overlayRemovingEl);
    }
    overlayRemovingEl = null;
  }

  function disposeTrackedTexture(tex) {
    if (!tex) return;
    const uIdx = activeUserTextures.indexOf(tex);
    if (uIdx !== -1) activeUserTextures.splice(uIdx, 1);
    const cIdx = createdTextures.indexOf(tex);
    if (cIdx !== -1) createdTextures.splice(cIdx, 1);
    try {
      tex.dispose?.();
    } catch {
      // ignore
    }
  }

  const maxAnisotropy = renderer?.capabilities?.getMaxAnisotropy?.() || 8;

  // Frame dimension specs for the 6 black wall frames
  const FRAME_W = 0.50;
  const FRAME_H = 0.65;
  const FRAME_D = 0.03;
  const MAT_W = 0.44;
  const MAT_H = 0.59;
  const PHOTO_W = 0.38;
  const PHOTO_H = 0.53;
  const TARGET_ASPECT = PHOTO_W / PHOTO_H; // ~0.717

  // 6 Black Photo Frames on Left and Right Walls
  const framePlacements = [
    // 0: Right interior wall 1
    { x: 3.41, y: 2.1, z: -1.2 - 2.25, rotY: -Math.PI / 2, tilt: 0, label: 'Memory Photo 1' },
    // 1: Right interior wall 2 (above couple table)
    { x: 3.41, y: 2.1, z: 0.2 - 2.25, rotY: -Math.PI / 2, tilt: 0, label: 'Memory Photo 2' },
    // 2: Right interior wall 3
    { x: 3.41, y: 2.1, z: 1.6 - 2.25, rotY: -Math.PI / 2, tilt: 0, label: 'Memory Photo 3' },
    // 3: Left interior wall 1
    { x: -3.41, y: 2.1, z: -1.2 - 2.25, rotY: Math.PI / 2, tilt: 0, label: 'Memory Photo 4' },
    // 4: Left interior wall 2
    { x: -3.41, y: 2.1, z: 0.2 - 2.25, rotY: Math.PI / 2, tilt: 0, label: 'Memory Photo 5' },
    // 5: Left interior wall 3
    { x: -3.41, y: 2.1, z: 1.6 - 2.25, rotY: Math.PI / 2, tilt: 0, label: 'Memory Photo 6' }
  ];

  const totalFrames = framePlacements.length; // 6 frames

  // Shared Geometries & Materials across frames to minimize draw calls
  const frameBorderGeo = new RoundedBoxGeometry(FRAME_W, FRAME_H, FRAME_D, 2, 0.008);
  disposables.push(frameBorderGeo);

  const frameWoodMat = new THREE.MeshStandardMaterial({
    color: 0x18181b, // Sleek matte-satin black molding
    roughness: 0.34,
    metalness: 0.22
  });
  disposables.push(frameWoodMat);

  const frameLinerGeo = new THREE.PlaneGeometry(PHOTO_W + 0.014, PHOTO_H + 0.014);
  disposables.push(frameLinerGeo);

  const frameLinerMat = new THREE.MeshStandardMaterial({
    color: 0xb08a57, // Subtle warm brass inner mat fillet
    roughness: 0.32,
    metalness: 0.75
  });
  disposables.push(frameLinerMat);

  const matBoardGeo = new THREE.PlaneGeometry(MAT_W, MAT_H);
  disposables.push(matBoardGeo);

  const matBoardMat = new THREE.MeshStandardMaterial({
    color: 0xf7f2e8, // Warm archival cotton mat board
    roughness: 0.78
  });
  disposables.push(matBoardMat);

  const photoGeo = new THREE.PlaneGeometry(PHOTO_W, PHOTO_H);
  disposables.push(photoGeo);

  // Procedural Warli-Style Placeholder Pattern (Tribal Brew Coffee theme)
  function createWarliTexture(index = 0) {
    if (typeof document === 'undefined') {
      const tex = new THREE.Texture();
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 680;
    const c = canvas.getContext('2d');
    if (!c) {
      const tex = new THREE.Texture();
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // Earthy red ochre / terracotta / charcoal background
    const bgs = ['#291a15', '#3b1d11', '#1e1b2e', '#2c1810'];
    c.fillStyle = bgs[index % bgs.length];
    c.fillRect(0, 0, 512, 680);

    // Warm radial glow in center
    const radial = c.createRadialGradient(256, 320, 10, 256, 320, 280);
    radial.addColorStop(0, 'rgba(234, 88, 12, 0.22)');
    radial.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = radial;
    c.fillRect(0, 0, 512, 680);

    // Traditional geometric triangular border
    c.strokeStyle = 'rgba(255, 245, 235, 0.45)';
    c.lineWidth = 3;
    c.strokeRect(24, 24, 464, 632);

    c.fillStyle = 'rgba(255, 245, 235, 0.55)';
    const step = 20;
    for (let x = 30; x < 480; x += step) {
      c.beginPath();
      c.moveTo(x, 26);
      c.lineTo(x + step / 2, 38);
      c.lineTo(x + step, 26);
      c.fill();

      c.beginPath();
      c.moveTo(x, 654);
      c.lineTo(x + step / 2, 642);
      c.lineTo(x + step, 654);
      c.fill();
    }

    c.strokeStyle = '#fffbf0';
    c.fillStyle = '#fffbf0';
    c.lineWidth = 2.5;

    const cx = 256;
    const cy = 310;

    if (index % 2 === 0) {
      // Tarpa Dance Circle: 12 Warli figures holding hands in celebration
      const numFigures = 12;
      const r = 100;
      for (let i = 0; i < numFigures; i++) {
        const angle = (i / numFigures) * Math.PI * 2;
        const fx = cx + Math.cos(angle) * r;
        const fy = cy + Math.sin(angle) * r;

        // Head
        c.beginPath();
        c.arc(fx, fy - 14, 5, 0, Math.PI * 2);
        c.fill();

        // Two connected triangles (upper & lower torso)
        c.beginPath();
        c.moveTo(fx, fy);
        c.lineTo(fx - 9, fy - 9);
        c.lineTo(fx + 9, fy - 9);
        c.closePath();
        c.fill();

        c.beginPath();
        c.moveTo(fx, fy);
        c.lineTo(fx - 10, fy + 10);
        c.lineTo(fx + 10, fy + 10);
        c.closePath();
        c.fill();

        // Linked hands
        const nextAngle = ((i + 1) / numFigures) * Math.PI * 2;
        const nx = cx + Math.cos(nextAngle) * r;
        const ny = cy + Math.sin(nextAngle) * r;
        c.beginPath();
        c.moveTo(fx, fy - 4);
        c.lineTo((fx + nx) / 2, (fy + ny) / 2 - 8);
        c.lineTo(nx, ny - 4);
        c.stroke();
      }

      // Center Tarpa / Sun Motif
      c.beginPath();
      c.arc(cx, cy, 14, 0, Math.PI * 2);
      c.stroke();
      c.font = '24px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('☀️', cx, cy);
    } else {
      // Sacred Warli Tree of Life & Two Lovers
      c.beginPath();
      c.moveTo(cx, cy + 110);
      c.lineTo(cx, cy - 65);
      c.stroke();

      for (let b = -45; b <= 75; b += 22) {
        const by = cy + b;
        c.beginPath();
        c.moveTo(cx, by);
        c.quadraticCurveTo(cx - 35, by - 18, cx - 70, by - 10);
        c.stroke();
        c.beginPath();
        c.moveTo(cx - 70, by - 10);
        c.lineTo(cx - 84, by - 18);
        c.lineTo(cx - 80, by - 2);
        c.closePath();
        c.fill();

        c.beginPath();
        c.moveTo(cx, by);
        c.quadraticCurveTo(cx + 35, by - 18, cx + 70, by - 10);
        c.stroke();
        c.beginPath();
        c.moveTo(cx + 70, by - 10);
        c.lineTo(cx + 84, by - 18);
        c.lineTo(cx + 80, by - 2);
        c.closePath();
        c.fill();
      }

      // Two Lovers at base
      [-26, 26].forEach((ox) => {
        const px = cx + ox;
        const py = cy + 105;
        c.beginPath();
        c.arc(px, py - 18, 6, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.moveTo(px, py - 6);
        c.lineTo(px - 9, py - 13);
        c.lineTo(px + 9, py - 13);
        c.closePath();
        c.fill();
        c.beginPath();
        c.moveTo(px, py - 6);
        c.lineTo(px - 10, py + 10);
        c.lineTo(px + 10, py + 10);
        c.closePath();
        c.fill();
      });
    }

    // Title / Subtitle
    c.font = '600 20px "Segoe UI", system-ui, sans-serif';
    c.fillStyle = '#fed7aa';
    c.textAlign = 'center';
    c.fillText('Tribal Brew Keepsake', cx, 570);
    c.font = '13px "Segoe UI", system-ui, sans-serif';
    c.fillStyle = '#cbd5e1';
    c.fillText('Warli Folk Art • Bangalore Cafe Wall', cx, 600);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    createdTextures.push(tex);
    return tex;
  }

  // Cover-fit crop image to frame aspect ratio and clamp longest side to 1024px
  function processImageToTexture(img) {
    if (typeof document === 'undefined') {
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    const imgW = img.width || img.naturalWidth || 512;
    const imgH = img.height || img.naturalHeight || 680;
    const imgAspect = imgW / imgH;

    let outW, outH;
    if (TARGET_ASPECT < 1) {
      outH = 1024;
      outW = Math.round(1024 * TARGET_ASPECT);
    } else {
      outW = 1024;
      outH = Math.round(1024 / TARGET_ASPECT);
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const c = canvas.getContext('2d');

    let cropX = 0, cropY = 0, cropW = imgW, cropH = imgH;
    if (imgAspect > TARGET_ASPECT) {
      cropW = imgH * TARGET_ASPECT;
      cropX = (imgW - cropW) / 2;
    } else {
      cropH = imgW / TARGET_ASPECT;
      cropY = (imgH - cropH) / 2;
    }

    c.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  // Create 4 individual Photo Plane Meshes & Materials
  const photoMeshes = [];
  const photoMats = [];

  framePlacements.forEach((cfg, idx) => {
    const frameGrp = new THREE.Group();
    frameGrp.name = `photo_frame_group_${idx}`;
    frameGrp.position.set(cfg.x, cfg.y, cfg.z);
    frameGrp.rotation.set(0, cfg.rotY, cfg.tilt);

    // 1. Dark Wood Frame Box
    const frameMesh = new THREE.Mesh(frameBorderGeo, frameWoodMat);
    frameMesh.castShadow = false;
    frameMesh.receiveShadow = true;
    frameGrp.add(frameMesh);

    // 2. Cream Mat Board
    const matMesh = new THREE.Mesh(matBoardGeo, matBoardMat);
    matMesh.position.z = FRAME_D / 2 + 0.002;
    matMesh.castShadow = false;
    matMesh.receiveShadow = true;
    frameGrp.add(matMesh);

    // 2.5. Warm brass inner mat fillet
    const linerMesh = new THREE.Mesh(frameLinerGeo, frameLinerMat);
    linerMesh.position.z = FRAME_D / 2 + 0.003;
    linerMesh.castShadow = false;
    linerMesh.receiveShadow = true;
    frameGrp.add(linerMesh);

    // 3. Photo Plane Texture (satin gallery-glass finish)
    const photoMat = new THREE.MeshStandardMaterial({
      roughness: 0.22,
      metalness: 0.08
    });
    disposables.push(photoMat);
    photoMats.push(photoMat);

    const photoMesh = new THREE.Mesh(photoGeo, photoMat);
    photoMesh.name = `photo_plane_${idx}`;
    photoMesh.position.z = FRAME_D / 2 + 0.004;

    frameGrp.add(photoMesh);
    framesGroup.add(frameGrp);
    photoMeshes.push(photoMesh);

    // Click to zoom interaction
    if (ctx.interactive?.register) {
      ctx.interactive.register(photoMesh, {
        id: `photo_frame_${idx}`,
        label: cfg.label,
        onClick: () => {
          zoomToPhoto(idx);
        }
      });
    }
  });

  // Load a photo URL or Warli fallback
  function loadTextureForFrame(url, index, onComplete) {
    if (!url || typeof url !== 'string' || url.trim().length === 0) {
      const fallback = createWarliTexture(index);
      onComplete(fallback, false);
      return;
    }

    const loader = new THREE.TextureLoader();
    try {
      loader.load(
        url,
        (loadedTex) => {
          if (loadedTex) {
            loadedTex.colorSpace = THREE.SRGBColorSpace;
            loadedTex.generateMipmaps = true;
            loadedTex.anisotropy = maxAnisotropy;

            if (loadedTex.image && (loadedTex.image.width || loadedTex.image.naturalWidth)) {
              try {
                const processed = processImageToTexture(loadedTex.image);
                loadedTex.dispose();
                onComplete(processed, true);
                return;
              } catch {
                // fallback to raw loadedTex
              }
            }
          }
          onComplete(loadedTex, true);
        },
        undefined,
        (err) => {
          if (!warnedUrls.has(url)) {
            warnedUrls.add(url);
            console.warn(`[Frames] Failed to load photo frame texture for URL: ${url}`, err);
          }
          const fallback = createWarliTexture(index);
          onComplete(fallback, false);
        }
      );
    } catch (err) {
      if (!warnedUrls.has(url)) {
        warnedUrls.add(url);
        console.warn(`[Frames] Synchronous error loading photo frame texture: ${url}`, err);
      }
      const fallback = createWarliTexture(index);
      onComplete(fallback, false);
    }
  }

  // setPhotos(urls): loads textures locally, disposes old ones, applies sRGB, cover-fit crop, clamps to 1024 px.
  // Never revokes the blob URLs in the scene code. Load failures: show Warli placeholder, console.warn once. Max 6 photos.
  function setPhotos(rawUrls) {
    if (disposed) return;
    const gen = ++loadGeneration;
    const urls = Array.isArray(rawUrls) ? rawUrls.slice(0, 6) : [];
    currentPhotosList = urls;

    for (let i = 0; i < totalFrames; i++) {
      const url = i < urls.length ? urls[i] : null;
      loadTextureForFrame(url, i, (tex, isUserPhoto) => {
        if (disposed || gen !== loadGeneration) {
          disposeTrackedTexture(tex);
          return;
        }
        const prevTex = photoMats[i]?.map || null;
        if (isUserPhoto && tex) {
          activeUserTextures.push(tex);
        }
        if (photoMats[i]) {
          photoMats[i].map = tex;
          photoMats[i].needsUpdate = true;
        }
        if (prevTex && prevTex !== tex) {
          disposeTrackedTexture(prevTex);
        }
      });
    }
  }

  // Zoom Camera Close to Frame & Open HTML Overlay
  function zoomToPhoto(index) {
    if (disposed) return;
    if (ctx.cutscene?.getState?.() === 'running') return;
    const cfg = framePlacements[index];
    if (!cfg) return;

    const walkMode = ctx.player?.getMode?.();
    const isNonOrbit =
      ctx.mode === 'walk' ||
      ctx.mode === 'fly' ||
      ctx.mode === 'tween_to_walk' ||
      ctx.mode === 'tween_to_orbit' ||
      ctx.mode === 'settling_to_orbit' ||
      ctx.mode === 'leveling_for_preset' ||
      Boolean(ctx.freecam?.isActive?.()) ||
      walkMode === 'walk' ||
      walkMode === 'tween_to_walk' ||
      walkMode === 'tween_to_orbit';

    if (isNonOrbit) {
      if (ctx.audio?.playChime) {
        ctx.audio.playChime();
      }
      showPhotoOverlay(index);
      return;
    }

    if (isZooming) {
      cancelCameraTransition();
    } else if (activeRestoreUpdater) {
      cancelCameraTransition();
    }

    if (ctx.audio?.playChime) {
      ctx.audio.playChime();
    }

    restoreCamPos = camera.position.clone();
    restoreTarget = controls?.target ? controls.target.clone() : new THREE.Vector3(0, 1.2, 0);

    const normal = new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(0, cfg.rotY, 0));
    const targetPos = new THREE.Vector3(cfg.x, cfg.y, cfg.z).add(normal.clone().multiplyScalar(1.2));
    const lookTarget = new THREE.Vector3(cfg.x, cfg.y, cfg.z);

    if (controls) {
      savedControlsEnabled = controls.enabled;
      controls.enabled = false;
    }

    isZooming = true;
    let t = 0;
    const duration = 0.8;
    const startPos = camera.position.clone();
    const startTarget = controls?.target ? controls.target.clone() : new THREE.Vector3(0, 1.2, 0);

    const zoomUpdater = (dt) => {
      t += dt;
      const p = Math.min(1.0, t / duration);
      const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;

      camera.position.lerpVectors(startPos, targetPos, ease);
      if (controls?.target) {
        controls.target.lerpVectors(startTarget, lookTarget, ease);
        controls.update();
      }

      if (p >= 1.0) {
        const uIdx = ctx.updaters.indexOf(zoomUpdater);
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
        if (activeZoomUpdater === zoomUpdater) activeZoomUpdater = null;
        isZooming = false;
        showPhotoOverlay(index);
      }
    };
    activeZoomUpdater = zoomUpdater;
    ctx.addUpdater(zoomUpdater);
  }

  function showPhotoOverlay(index) {
    if (typeof document === 'undefined' || disposed) return;
    closePhotoOverlay({ skipRestore: true, immediate: true });

    const cfg = framePlacements[index];
    const photoUrl = index < currentPhotosList.length ? currentPhotosList[index] : null;

    const overlay = document.createElement('div');
    overlay.className = 'interactive-photo-overlay';
    overlay.style.cssText = `
      position: absolute;
      inset: 0;
      background: rgba(10, 8, 20, 0.85);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      opacity: 0;
      transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      cursor: pointer;
      user-select: none;
      padding: 24px;
    `;

    const card = document.createElement('div');
    card.style.cssText = `
      background: #181424;
      border: 1px solid rgba(251, 146, 60, 0.4);
      border-radius: 18px;
      padding: 16px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85);
      display: flex;
      flex-direction: column;
      align-items: center;
      max-width: 90vw;
      max-height: 85vh;
      cursor: default;
    `;
    card.addEventListener('click', (e) => e.stopPropagation());

    if (photoUrl) {
      const img = document.createElement('img');
      img.src = photoUrl;
      img.alt = cfg.label;
      img.style.cssText = `
        max-width: 70vw;
        max-height: 65vh;
        object-fit: contain;
        border-radius: 10px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
      `;
      card.appendChild(img);
    } else {
      const warliBox = document.createElement('div');
      warliBox.style.cssText = `
        width: 320px;
        height: 420px;
        background: linear-gradient(135deg, #291a15, #1e1b2e);
        border: 2px dashed rgba(251, 146, 60, 0.4);
        border-radius: 10px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        color: #fed7aa;
        padding: 20px;
        text-align: center;
      `;
      warliBox.innerHTML = `
        <div style="font-size: 48px; margin-bottom: 12px;">☀️</div>
        <div style="font-size: 18px; font-weight: 700; color: #fff;">Warli Tribal Art</div>
        <div style="font-size: 13px; color: #fdba74; margin-top: 6px;">Traditional Café Wall Keepsake</div>
        <div style="font-size: 11px; color: #94a3b8; margin-top: 14px;">Select photos via "Add photos for cafe walls" on upload screen to personalize this frame.</div>
      `;
      card.appendChild(warliBox);
    }

    const caption = document.createElement('div');
    caption.style.cssText = `
      margin-top: 14px;
      color: #fed7aa;
      font-size: 13.5px;
      font-weight: 600;
      letter-spacing: 0.3px;
      display: flex;
      align-items: center;
      gap: 12px;
    `;
    caption.innerHTML = `
      <span>${cfg.label}</span>
      <span style="font-size: 11px; color: #94a3b8; font-weight: 400;">(Press Esc to close)</span>
    `;
    card.appendChild(caption);

    const closeBtn = document.createElement('button');
    closeBtn.className = 'hud-photo-close-btn';
    closeBtn.textContent = '✕ Close';
    closeBtn.style.cssText = `
      margin-top: 12px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 9999px;
      color: #fff;
      padding: 7px 20px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      user-select: none;
      -webkit-user-select: none;
    `;
    closeBtn.addEventListener('click', closePhotoOverlay);
    card.appendChild(closeBtn);

    overlay.appendChild(card);
    overlay.addEventListener('click', closePhotoOverlay);

    (root || document.body).appendChild(overlay);
    activeOverlay = overlay;

    requestAnimationFrame(() => {
      overlay.style.opacity = '1';
    });
  }

  function closePhotoOverlay(opts = {}) {
    if (activeOverlay) {
      const ov = activeOverlay;
      activeOverlay = null;
      cancelOverlayRemoveTimeout();
      ov.style.opacity = '0';
      if (opts.immediate || disposed) {
        if (ov.parentNode) ov.parentNode.removeChild(ov);
      } else {
        overlayRemovingEl = ov;
        overlayRemoveTimeout = setTimeout(() => {
          overlayRemoveTimeout = null;
          if (ov.parentNode) ov.parentNode.removeChild(ov);
          if (overlayRemovingEl === ov) overlayRemovingEl = null;
        }, 300);
      }
    }

    if (opts.skipRestore) return;

    if (!disposed && restoreCamPos && restoreTarget) {
      const prevSavedEnabled = savedControlsEnabled;
      cancelCameraTransition();
      if (controls) {
        savedControlsEnabled = prevSavedEnabled !== null ? prevSavedEnabled : controls.enabled;
        controls.enabled = false;
      }

      let t = 0;
      const duration = 0.7;
      const startPos = camera.position.clone();
      const startTarget = controls?.target ? controls.target.clone() : new THREE.Vector3(0, 1.2, 0);
      const targetPos = restoreCamPos.clone();
      const targetTarget = restoreTarget.clone();

      const restoreUpdater = (dt) => {
        t += dt;
        const p = Math.min(1.0, t / duration);
        const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;

        camera.position.lerpVectors(startPos, targetPos, ease);
        if (controls?.target) {
          controls.target.lerpVectors(startTarget, targetTarget, ease);
          controls.update();
        }

        if (p >= 1.0) {
          const uIdx = ctx.updaters.indexOf(restoreUpdater);
          if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
          if (activeRestoreUpdater === restoreUpdater) activeRestoreUpdater = null;
          restoreCamPos = null;
          restoreTarget = null;
          if (controls && savedControlsEnabled !== null) {
            if (ctx.mode === 'orbit' && !disposed) {
              controls.enabled = savedControlsEnabled;
            }
            savedControlsEnabled = null;
          }
        }
      };
      activeRestoreUpdater = restoreUpdater;
      ctx.addUpdater(restoreUpdater);
    } else if (savedControlsEnabled !== null) {
      if (controls && ctx.mode === 'orbit' && !disposed) {
        controls.enabled = savedControlsEnabled;
      }
      savedControlsEnabled = null;
    }
  }

  // Escape key closes overlay
  const onKeyDown = (e) => {
    if (e.key === 'Escape' || e.code === 'Escape') {
      if (activeOverlay) {
        closePhotoOverlay();
        e.preventDefault?.();
      }
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDown);
  }

  // Initial setPhotos with options.photos
  setPhotos(options.photos || []);

  framesGroup.setPhotos = setPhotos;
  framesGroup.getPhotos = () => currentPhotosList;
  framesGroup.zoomToPhoto = zoomToPhoto;
  framesGroup.closePhotoOverlay = closePhotoOverlay;
  framesGroup.photoMeshes = photoMeshes;
  framesGroup.photoMats = photoMats;

  ctx.frames = framesGroup;

  // Cleanup on scene unmount
  ctx.addDisposer?.(() => {
    disposed = true;
    loadGeneration++;
    cancelCameraTransition();
    closePhotoOverlay({ immediate: true, skipRestore: true });
    cancelOverlayRemoveTimeout();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onKeyDown);
    }
    disposables.forEach((d) => d?.dispose?.());
    createdTextures.forEach((t) => t?.dispose?.());
    activeUserTextures.forEach((t) => t?.dispose?.());
    createdTextures.length = 0;
    activeUserTextures.length = 0;
    scene.remove(framesGroup);
    delete ctx.frames;
  });

  return framesGroup;
}
