// src/components/world/timeofday.js
// Time of Day module: Smooth transitions between Dawn, Noon, Dusk & Night with Glass UI HUD controls.
import gsap from 'gsap';

// Inset-only shadows with warm saffron/orange liquid glass accent.
const PILL_SHADOW_REST =
  'inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30)';
const PILL_SHADOW_LIFT =
  'inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -9px 14px -6px rgba(249, 115, 22, 0.55)';

const MAX_SIDE_GROW = 3.5;
const LIFT_SCALE_Y = 1.06;

function isReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function getScaleXCap(width) {
  return 1 + (MAX_SIDE_GROW * 2) / Math.max(width, 1);
}

function normalizeHour(value) {
  const n = Number(value) || 0;
  const mod = n % 24;
  return mod < 0 ? mod + 24 : mod;
}

export function setupTimeOfDay(ctx) {
  let currentHour = 18.2; // Default Bangalore dusk (6:15 PM)
  let isTransitioning = false;
  let startHour = 18.2;
  let targetHour = 18.2;
  let transElapsed = 0;
  let transDuration = 1.2;

  const presets = [
    { id: 'dawn', label: 'Dawn', icon: '🌅', hour: 6.2, tooltip: 'Dawn (6:15 AM)' },
    { id: 'noon', label: 'Noon', icon: '☀️', hour: 12.0, tooltip: 'Noon (12:00 PM)' },
    { id: 'dusk', label: 'Dusk', icon: '🌇', hour: 18.2, tooltip: 'Golden Dusk (6:15 PM)' },
    { id: 'night', label: 'Night', icon: '🌙', hour: 21.5, tooltip: 'Night (9:30 PM)' }
  ];

  function getCurrentPreset() {
    let closest = presets[0];
    let minDiff = 999;
    presets.forEach((p) => {
      const rawDiff = Math.abs(p.hour - currentHour);
      const diff = Math.min(rawDiff, 24 - rawDiff);
      if (diff < minDiff) {
        minDiff = diff;
        closest = p;
      }
    });
    return closest;
  }

  function setHour(hour) {
    currentHour = Math.max(0, Math.min(24, Number(hour) || 0));
    isTransitioning = false;
    if (typeof ctx.setTimeOfDay === 'function') {
      ctx.setTimeOfDay(currentHour);
    }
    if (typeof ctx.audio?.setTimeOfDay === 'function') {
      ctx.audio.setTimeOfDay(currentHour);
    }
    updateHudActive();
  }

  function transitionToHour(target, duration = 1.2) {
    startHour = Math.max(0, Math.min(24, Number(currentHour) || 0));
    targetHour = Math.max(0, Math.min(24, Number(target) || 0));
    transDuration = Math.max(0.1, Number(duration) || 1.2);
    transElapsed = 0;
    isTransitioning = true;
    if (ctx.pacing?.markActive) {
      ctx.pacing.markActive();
    }
  }

  function cycleNext(duration = 1.2) {
    const current = getCurrentPreset();
    const currIdx = presets.findIndex((p) => p.id === current.id || p.label === current.label);
    const nextIdx = (currIdx + 1) % presets.length;
    const nextPreset = presets[nextIdx];
    transitionToHour(nextPreset.hour, duration);
    return nextPreset;
  }

  // Updater for smooth easing
  ctx.addUpdater((dt) => {
    if (!isTransitioning) return;
    if (ctx.pacing?.markActive) {
      ctx.pacing.markActive();
    }
    transElapsed += dt;
    const progress = Math.min(1.0, transElapsed / transDuration);
    // Smooth cubic easeInOut
    const ease = progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;

    // Shortest signed path around the 24h clock when strictly inside [0, 24)
    // (e.g. Night 21.5 -> Dawn 6.2 wraps forward through midnight), while keeping explicit 0 / 24 clamps.
    const rawDelta = targetHour - startHour;
    const wrapAcrossMidnight = startHour < 24 && targetHour < 24 && Math.abs(rawDelta) > 12;
    const delta = wrapAcrossMidnight
      ? ((((rawDelta) % 24) + 36) % 24 - 12)
      : rawDelta;
    if (progress >= 1.0) {
      currentHour = targetHour;
    } else if (wrapAcrossMidnight) {
      currentHour = normalizeHour(startHour + delta * ease);
    } else {
      currentHour = Math.max(0, Math.min(24, startHour + delta * ease));
    }

    if (typeof ctx.setTimeOfDay === 'function') {
      ctx.setTimeOfDay(currentHour);
    }
    if (typeof ctx.audio?.setTimeOfDay === 'function') {
      ctx.audio.setTimeOfDay(currentHour);
    }

    if (progress >= 1.0) {
      currentHour = targetHour;
      isTransitioning = false;
      updateHudActive();
    }
  });

  // HUD Time of Day Pill Container (Top-Left)
  const hudContainer = ctx.hudControls || ctx.root;
  let todBar = null;
  let rail = null;
  let pill = null;
  let disposed = false;
  let rafId = null;
  let lastPointerTapId = null;
  let lastPointerTapTime = 0;
  let ro = null;
  const buttons = [];

  let activePresetId = 'dusk';
  let liveHighlightedId = 'dusk';

  const dragState = {
    isDragging: false,
    pointerId: null,
    startX: 0,
    startPillX: 0,
    currentX: 0,
    currentPillWidth: 0,
    hasMoved: false,
    velocity: 0,
    lastX: 0,
    lastTime: 0,
    sourceId: null,
    captureEl: null
  };

  const isRealDOM = typeof window !== 'undefined' &&
    typeof window.HTMLElement !== 'undefined' &&
    typeof document !== 'undefined';

  function getAllMetas() {
    return presets.map((p) => getMetaById(p.id));
  }

  function getMetaById(id) {
    const item = buttons.find((b) => b.preset.id === id);
    if (!item || !item.btn || !rail) {
      const idx = presets.findIndex((p) => p.id === id);
      const safeIdx = Math.max(0, idx);
      return { id, left: safeIdx * 76 + 4, width: 72, center: safeIdx * 76 + 40 };
    }
    const btn = item.btn;
    if (typeof btn.offsetLeft === 'number' && typeof btn.offsetWidth === 'number' && btn.offsetWidth > 0) {
      const left = btn.offsetLeft;
      const width = btn.offsetWidth;
      return { id, left, width, center: left + width / 2 };
    }
    if (typeof btn.getBoundingClientRect === 'function' && typeof rail.getBoundingClientRect === 'function') {
      const bRect = btn.getBoundingClientRect();
      const rRect = rail.getBoundingClientRect();
      if (bRect && rRect && bRect.width > 0) {
        const left = bRect.left - rRect.left;
        const width = bRect.width;
        return { id, left, width, center: left + width / 2 };
      }
    }
    const idx = presets.findIndex((p) => p.id === id);
    const safeIdx = Math.max(0, idx);
    return { id, left: safeIdx * 76 + 4, width: 72, center: safeIdx * 76 + 40 };
  }

  function getInterpolatedWidth(pillCenterX, metas) {
    if (!metas || metas.length === 0) return 70;
    if (pillCenterX <= metas[0].center) return metas[0].width;
    if (pillCenterX >= metas[metas.length - 1].center) return metas[metas.length - 1].width;

    for (let i = 0; i < metas.length - 1; i++) {
      const m1 = metas[i];
      const m2 = metas[i + 1];
      if (pillCenterX >= m1.center && pillCenterX <= m2.center) {
        const span = m2.center - m1.center;
        if (span <= 0) return m1.width;
        const t = (pillCenterX - m1.center) / span;
        return m1.width + t * (m2.width - m1.width);
      }
    }
    return metas[metas.length - 1].width;
  }

  function tweenPillTo(targetMeta, { spring = 'back', soft = false } = {}) {
    if (!targetMeta || !pill) return;
    const reduced = isReducedMotion();
    const moveDur = reduced ? 0.15 : soft ? 0.3 : 0.45;
    const moveEase = reduced ? 'power1.out' : soft ? 'power2.out' : 'expo.out';
    const scaleDur = reduced ? 0.15 : spring === 'elastic' ? 0.6 : 0.4;
    const scaleEase = reduced
      ? 'power1.out'
      : spring === 'elastic'
      ? 'elastic.out(1, 0.7)'
      : 'back.out(1.4)';

    if (isRealDOM && pill instanceof window.HTMLElement) {
      try {
        gsap.to(pill, {
          x: targetMeta.left,
          width: targetMeta.width,
          yPercent: -50,
          duration: moveDur,
          ease: moveEase,
          overwrite: 'auto'
        });
        if (!soft) {
          gsap.to(pill, {
            scaleX: 1,
            scaleY: 1,
            yPercent: -50,
            boxShadow: PILL_SHADOW_REST,
            filter: 'brightness(1)',
            duration: scaleDur,
            ease: scaleEase,
            overwrite: 'auto'
          });
        }
      } catch {
        pill.style.transform = `translate(${targetMeta.left}px, -50%)`;
        pill.style.width = `${targetMeta.width}px`;
      }
    } else if (pill.style) {
      pill.style.transform = `translate(${targetMeta.left}px, -50%)`;
      pill.style.width = `${targetMeta.width}px`;
    }

    dragState.currentX = targetMeta.left;
    dragState.currentPillWidth = targetMeta.width;
  }

  function liftPill() {
    if (!pill) return;
    const reduced = isReducedMotion();
    const width = dragState.currentPillWidth || pill.offsetWidth || 70;
    const sx = Math.min(1.06, getScaleXCap(width));
    if (isRealDOM && pill instanceof window.HTMLElement) {
      try {
        gsap.to(pill, {
          scaleX: reduced ? 1 : sx,
          scaleY: reduced ? 1 : LIFT_SCALE_Y,
          yPercent: -50,
          boxShadow: PILL_SHADOW_LIFT,
          filter: 'brightness(1.12)',
          duration: 0.15,
          ease: 'power2.out',
          overwrite: 'auto'
        });
      } catch {
        /* ignored */
      }
    } else if (pill.style) {
      pill.style.boxShadow = PILL_SHADOW_LIFT;
    }
  }

  function dropPill() {
    if (!pill) return;
    if (isRealDOM && pill instanceof window.HTMLElement) {
      try {
        gsap.to(pill, {
          scaleX: 1,
          scaleY: 1,
          yPercent: -50,
          boxShadow: PILL_SHADOW_REST,
          filter: 'brightness(1)',
          duration: 0.2,
          ease: 'power2.out',
          overwrite: 'auto'
        });
      } catch {
        /* ignored */
      }
    } else if (pill.style) {
      pill.style.boxShadow = PILL_SHADOW_REST;
    }
  }

  function updateButtonHighlight(activeId) {
    buttons.forEach(({ btn, preset }) => {
      const isActive = preset.id === activeId;
      if (isActive) {
        btn.classList?.add?.('active');
        btn.setAttribute('aria-current', 'page');
        btn.style.color = '#F5F5F5';
        btn.style.fontWeight = '600';
      } else {
        btn.classList?.remove?.('active');
        btn.removeAttribute?.('aria-current');
        btn.style.color = 'rgba(245, 245, 245, 0.70)';
        btn.style.fontWeight = '500';
      }
    });
  }

  function selectPreset(preset, { spring = 'back' } = {}) {
    if (!preset) return;
    const prevActiveId = activePresetId;
    activePresetId = preset.id;
    liveHighlightedId = preset.id;

    const meta = getMetaById(preset.id);
    tweenPillTo(meta, { spring });
    updateButtonHighlight(preset.id);

    if (prevActiveId !== preset.id && ctx.audio?.playClick) {
      ctx.audio.playClick();
    }

    transitionToHour(preset.hour, 1.2);
  }

  let windowDragCleanup = null;

  function setupWindowDragListeners(pointerId) {
    if (typeof window === 'undefined') return;
    cleanupWindowDragListeners();

    const onWinMove = (e) => {
      if (e.pointerId === pointerId || e.pointerId === undefined) {
        handlePointerMove(e);
      }
    };
    const onWinUp = (e) => {
      if (e.pointerId === pointerId || e.pointerId === undefined) {
        handlePointerUp(e);
      }
    };
    const onWinCancel = (e) => {
      if (e.pointerId === pointerId || e.pointerId === undefined) {
        handlePointerCancel(e);
      }
    };

    window.addEventListener('pointermove', onWinMove, { capture: true, passive: false });
    window.addEventListener('pointerup', onWinUp, { capture: true, passive: false });
    window.addEventListener('pointercancel', onWinCancel, { capture: true, passive: false });

    windowDragCleanup = () => {
      window.removeEventListener('pointermove', onWinMove, { capture: true });
      window.removeEventListener('pointerup', onWinUp, { capture: true });
      window.removeEventListener('pointercancel', onWinCancel, { capture: true });
      windowDragCleanup = null;
    };
  }

  function cleanupWindowDragListeners() {
    if (windowDragCleanup) {
      try {
        windowDragCleanup();
      } catch {
        /* ignored */
      }
    }
  }

  function handlePointerDown(e, sourceId) {
    if (e.button !== undefined && e.button !== 0) return;
    e.stopPropagation?.();

    // Immediately halt in-flight hour transitions so updateHudActive doesn't interrupt dragging
    isTransitioning = false;

    const isPill = sourceId === 'pill';
    const isCurrentActive = sourceId === activePresetId;
    const currentMeta = getMetaById(activePresetId);
    let currentPillX = dragState.currentX || currentMeta.left;
    let currentPillWidth = dragState.currentPillWidth || currentMeta.width;

    if (isRealDOM && pill instanceof window.HTMLElement) {
      try {
        currentPillX = Number(gsap.getProperty(pill, 'x')) || currentPillX;
        currentPillWidth = Number(gsap.getProperty(pill, 'width')) || currentPillWidth;
        gsap.killTweensOf(pill);
      } catch {
        /* ignored */
      }
    }

    try {
      e.currentTarget?.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignored */
    }

    let startX = e.clientX;
    let startPillX = currentPillX;
    let startWidth = currentPillWidth;

    if (!isPill && !isCurrentActive) {
      const sourceMeta = getMetaById(sourceId);
      startPillX = sourceMeta.left;
      startWidth = sourceMeta.width;
    }

    dragState.isDragging = true;
    dragState.pointerId = e.pointerId;
    dragState.startX = startX;
    dragState.startPillX = startPillX;
    dragState.currentX = startPillX;
    dragState.currentPillWidth = startWidth;
    dragState.hasMoved = false;
    dragState.velocity = 0;
    dragState.lastX = startX;
    dragState.lastTime = performance.now();
    dragState.sourceId = sourceId;
    dragState.captureEl = e.currentTarget;

    setupWindowDragListeners(e.pointerId);

    if (isPill || isCurrentActive) {
      liftPill();
    }
  }

  function handlePointerMove(e) {
    const state = dragState;
    if (!state.isDragging) return;
    if (state.pointerId !== null && e.pointerId !== undefined && state.pointerId !== e.pointerId) return;
    e.stopPropagation?.();

    const dx = e.clientX - state.startX;
    if (!state.hasMoved && Math.abs(dx) > 3) {
      state.hasMoved = true;
      if (pill) {
        pill.classList?.add?.('is-dragging');
      }
      liftPill();
    }

    if (!state.hasMoved) return;

    const metas = getAllMetas();
    if (metas.length === 0) return;

    const unclampedX = state.startPillX + dx;
    const estimatedCenter = unclampedX + (state.currentPillWidth || 70) / 2;
    const currentWidth = getInterpolatedWidth(estimatedCenter, metas);
    state.currentPillWidth = currentWidth;

    const minX = metas[0].left;
    const maxX = metas[metas.length - 1].left + metas[metas.length - 1].width - currentWidth;
    const clampedX = Math.max(minX, Math.min(maxX, unclampedX));
    state.currentX = clampedX;

    const now = performance.now();
    const dt = now - state.lastTime;
    if (dt > 0) {
      const dtSec = Math.max(0.008, dt / 1000);
      const instantVx = (e.clientX - state.lastX) / dtSec;
      state.velocity = state.velocity * 0.6 + instantVx * 0.4;
    }
    state.lastX = e.clientX;
    state.lastTime = now;

    // Liquid velocity stretch
    const reduced = isReducedMotion();
    const speed = Math.abs(state.velocity);
    const cap = getScaleXCap(currentWidth);
    const baseX = Math.min(1.05, cap);
    const stretch = reduced ? 0 : Math.min(0.03, (speed / 2000) * 0.03);
    const scaleX = reduced ? 1 : Math.min(cap, baseX + stretch);
    const scaleY = reduced ? 1 : Math.max(0.98, LIFT_SCALE_Y - stretch * 0.5);

    if (isRealDOM && pill instanceof window.HTMLElement) {
      try {
        gsap.set(pill, {
          x: clampedX,
          width: currentWidth,
          scaleX,
          scaleY,
          yPercent: -50
        });
      } catch {
        pill.style.transform = `translate(${clampedX}px, -50%) scale(${scaleX}, ${scaleY})`;
        pill.style.width = `${currentWidth}px`;
      }
    } else if (pill?.style) {
      pill.style.transform = `translate(${clampedX}px, -50%) scale(${scaleX}, ${scaleY})`;
      pill.style.width = `${currentWidth}px`;
    }

    // Live highlight of preset under pill center
    const pillCenter = clampedX + currentWidth / 2;
    let nearest = metas[0];
    let minDiff = Infinity;
    for (const m of metas) {
      const diff = Math.abs(m.center - pillCenter);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = m;
      }
    }

    if (nearest.id !== liveHighlightedId) {
      liveHighlightedId = nearest.id;
      updateButtonHighlight(nearest.id);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate(8);
        } catch {
          /* ignored */
        }
      }
    }
  }

  function handlePointerUp(e) {
    const state = dragState;
    if (!state.isDragging) return;
    if (state.pointerId !== null && e.pointerId !== undefined && state.pointerId !== e.pointerId) return;
    e.stopPropagation?.();

    cleanupWindowDragListeners();

    try {
      state.captureEl?.releasePointerCapture?.(state.pointerId);
    } catch {
      /* ignored */
    }

    if (pill) {
      pill.classList?.remove?.('is-dragging');
    }

    const metas = getAllMetas();
    state.isDragging = false;

    // Plain tap (< 3px movement)
    if (!state.hasMoved) {
      if (state.sourceId && state.sourceId !== 'pill') {
        lastPointerTapId = state.sourceId;
        lastPointerTapTime = performance.now();
      }
      if (state.sourceId === 'pill' || state.sourceId === activePresetId) {
        dropPill();
        return;
      }
      const targetPreset = presets.find((p) => p.id === state.sourceId);
      if (targetPreset) {
        selectPreset(targetPreset, { spring: 'back' });
      } else {
        dropPill();
      }
      return;
    }

    // Drag release: snap to preset with organic flick assist
    if (metas.length === 0) {
      dropPill();
      return;
    }

    const currentCenter = state.currentX + (state.currentPillWidth || 70) / 2;
    const timeSinceLast = performance.now() - state.lastTime;
    let flickBias = 0;
    if (timeSinceLast < 80 && Math.abs(state.velocity) > 200) {
      flickBias = Math.max(-35, Math.min(35, state.velocity * 0.05));
    }

    const targetCenter = currentCenter + flickBias;
    let nearest = metas[0];
    let minDiff = Infinity;
    for (const m of metas) {
      const diff = Math.abs(m.center - targetCenter);
      if (diff < minDiff) {
        minDiff = diff;
        nearest = m;
      }
    }

    const targetPreset = presets.find((p) => p.id === nearest.id) || presets[0];
    selectPreset(targetPreset, { spring: 'elastic' });
  }

  function handlePointerCancel(e) {
    const state = dragState;
    if (!state.isDragging) return;
    if (state.pointerId !== null && e.pointerId !== undefined && state.pointerId !== e.pointerId) return;

    cleanupWindowDragListeners();

    try {
      state.captureEl?.releasePointerCapture?.(state.pointerId);
    } catch {
      /* ignored */
    }

    if (pill) {
      pill.classList?.remove?.('is-dragging');
    }

    state.isDragging = false;

    const targetId = liveHighlightedId || activePresetId;
    const targetPreset = presets.find((p) => p.id === targetId) || presets[0];
    selectPreset(targetPreset, { spring: 'back' });
  }

  function handleKeyDown(e, currentIndex) {
    let nextIndex = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % presets.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + presets.length) % presets.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = presets.length - 1;
    }

    if (nextIndex >= 0) {
      e.preventDefault();
      e.stopPropagation?.();
      const nextPreset = presets[nextIndex];
      selectPreset(nextPreset, { spring: 'back' });
      buttons[nextIndex]?.btn?.focus?.();
    }
  }

  if (hudContainer && typeof document !== 'undefined') {
    todBar = document.createElement('div');
    todBar.className = 'hud-tod-bar';
    todBar.setAttribute('role', 'toolbar');
    todBar.setAttribute('aria-label', 'Time of day presets');
    todBar.style.cssText = `
      position: absolute;
      top: 18px;
      left: 20px;
      display: flex;
      align-items: center;
      border-radius: 9999px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.20);
      z-index: 20;
      pointer-events: auto;
      user-select: none;
      -webkit-user-select: none;
      overflow: visible;
    `;

    // Dedicated glass background layer (stacked at z-index 0)
    const bgLayer = document.createElement('div');
    bgLayer.className = 'hud-tod-bg';
    bgLayer.setAttribute('aria-hidden', 'true');
    bgLayer.style.cssText = `
      position: absolute;
      inset: 0;
      border-radius: inherit;
      pointer-events: none;
      z-index: 0;
      background: rgba(2, 26, 84, 0.25);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.20);
    `;
    todBar.appendChild(bgLayer);

    // Rail container
    rail = document.createElement('div');
    rail.className = 'hud-tod-rail';
    rail.style.cssText = `
      position: relative;
      display: flex;
      align-items: center;
      gap: 2px;
      padding: 3px 4px;
      border-radius: inherit;
      z-index: 1;
      overflow: visible;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    `;

    // Draggable & sliding glass pill (stacked at z-index 1)
    pill = document.createElement('div');
    pill.className = 'hud-tod-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.style.cssText = `
      position: absolute;
      left: 0;
      top: 50%;
      height: calc(100% - 6px);
      border-radius: 9999px;
      z-index: 1;
      pointer-events: auto;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      transform-origin: 50% 50%;
      will-change: transform, width;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.18) 0%, rgba(249, 115, 22, 0.28) 100%);
      box-shadow: ${PILL_SHADOW_REST};
      border: 1px solid rgba(255, 255, 255, 0.18);
    `;

    pill.addEventListener('pointerdown', (e) => handlePointerDown(e, 'pill'));
    pill.addEventListener('pointermove', handlePointerMove);
    pill.addEventListener('pointerup', handlePointerUp);
    pill.addEventListener('pointercancel', handlePointerCancel);

    rail.appendChild(pill);

    // Scoped styles for focus rings and hover transitions
    const styleTag = document.createElement('style');
    styleTag.textContent = `
      .hud-tod-btn {
        outline: none;
        -webkit-tap-highlight-color: transparent;
      }
      .hud-tod-btn:focus-visible {
        box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.85), 0 0 0 4px rgba(2, 26, 84, 0.6);
      }
      .hud-tod-btn:hover:not(.active) {
        color: #ffffff !important;
      }
      .hud-tod-pill.is-dragging,
      .hud-tod-pill:active {
        cursor: grabbing !important;
      }
    `;
    todBar.appendChild(styleTag);

    // Preset buttons
    presets.forEach((p, index) => {
      const btn = document.createElement('button');
      btn.className = 'hud-tod-btn';
      btn.setAttribute('type', 'button');
      btn.setAttribute('title', p.tooltip);
      btn.setAttribute('aria-label', p.tooltip);
      btn.setAttribute('data-id', p.id);
      btn.style.cssText = `
        position: relative;
        z-index: 2;
        background: transparent;
        border: none;
        border-radius: 9999px;
        padding: 6px 13px;
        color: rgba(245, 245, 245, 0.70);
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
        transition: color 0.2s cubic-bezier(0.16, 1, 0.3, 1);
        transform: none;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
      `;
      btn.innerHTML = `<span>${p.icon}</span><span>${p.label}</span>`;

      btn.addEventListener('click', (e) => {
        e.stopPropagation?.();
        if (dragState.hasMoved) return;
        const now = performance.now();
        if (e.detail !== 0 && lastPointerTapId === p.id && now - lastPointerTapTime < 400) {
          lastPointerTapId = null;
          return;
        }
        selectPreset(p, { spring: 'back' });
      });

      btn.addEventListener('pointerdown', (e) => handlePointerDown(e, p.id));
      btn.addEventListener('pointermove', handlePointerMove);
      btn.addEventListener('pointerup', handlePointerUp);
      btn.addEventListener('pointercancel', handlePointerCancel);
      btn.addEventListener('keydown', (e) => handleKeyDown(e, index));

      rail.appendChild(btn);
      buttons.push({ btn, preset: p });
    });

    todBar.appendChild(rail);
    hudContainer.appendChild(todBar);

    // Initial pill placement
    const initMeta = getMetaById(activePresetId);
    if (isRealDOM && pill instanceof window.HTMLElement) {
      try {
        gsap.set(pill, {
          x: initMeta.left,
          width: initMeta.width,
          yPercent: -50
        });
      } catch {
        pill.style.transform = `translate(${initMeta.left}px, -50%)`;
        pill.style.width = `${initMeta.width}px`;
      }
    } else if (pill.style) {
      pill.style.transform = `translate(${initMeta.left}px, -50%)`;
      pill.style.width = `${initMeta.width}px`;
    }

    // Dynamic measurement on resize
    if (typeof ResizeObserver !== 'undefined' && rail) {
      try {
        ro = new ResizeObserver(() => {
          const meta = getMetaById(activePresetId);
          if (meta && pill) {
            tweenPillTo(meta, { soft: true });
          }
        });
        ro.observe(rail);
      } catch {
        /* ignored */
      }
    }

    // Re-measure after fonts load
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (disposed) return;
        const meta = getMetaById(activePresetId);
        if (meta && pill) {
          tweenPillTo(meta, { soft: true });
        }
      }).catch(() => {
        /* ignored */
      });
    }

    // Settle pill position on next animation frame after layout
    if (typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (disposed) return;
        const meta = getMetaById(activePresetId);
        if (meta && pill) {
          tweenPillTo(meta, { soft: true });
        }
      });
    }
  }

  function updateHudActive() {
    const closest = getCurrentPreset();
    const isNew = closest.id !== activePresetId;
    activePresetId = closest.id;

    if (!dragState.isDragging) {
      liveHighlightedId = closest.id;
      const meta = getMetaById(closest.id);
      tweenPillTo(meta, { spring: 'back', soft: !isNew });
    }
    updateButtonHighlight(liveHighlightedId);
  }

  updateHudActive();

  const api = {
    getHour: () => currentHour,
    setHour,
    transitionToHour,
    cycleNext,
    getCurrentPreset,
    getPresets: () => presets,
    presets,
    isTransitioning: () => isTransitioning
  };

  ctx.timeOfDay = api;

  // Sync initial state
  if (typeof ctx.setTimeOfDay === 'function') {
    ctx.setTimeOfDay(currentHour);
  }
  if (typeof ctx.audio?.setTimeOfDay === 'function') {
    ctx.audio.setTimeOfDay(currentHour);
  }

  ctx.addDisposer?.(() => {
    disposed = true;
    if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    cleanupWindowDragListeners();
    if (ro) {
      try {
        ro.disconnect();
      } catch {
        /* ignored */
      }
      ro = null;
    }
    if (isRealDOM && pill && pill instanceof window.HTMLElement) {
      try {
        gsap.killTweensOf(pill);
      } catch {
        /* ignored */
      }
    }
    if (todBar && todBar.parentNode) {
      todBar.parentNode.removeChild(todBar);
    }
    delete ctx.timeOfDay;
  });

  return api;
}
