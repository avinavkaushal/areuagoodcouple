import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupTimeOfDay } from '../src/components/world/timeofday.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function makeMockElement(tag = 'div') {
  const classList = new Set();
  const listeners = {};
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    children: [],
    dataset: {},
    disabled: false,
    clientWidth: 1920,
    clientHeight: 1080,
    offsetLeft: 0,
    offsetWidth: 70,
    classList: {
      add: (...cls) => cls.forEach((c) => classList.add(c)),
      remove: (...cls) => cls.forEach((c) => classList.delete(c)),
      contains: (c) => classList.has(c),
      toggle: (c) => (classList.has(c) ? classList.delete(c) : classList.add(c))
    },
    appendChild: (c) => {
      el.children.push(c);
      c.parentNode = el;
      return c;
    },
    removeChild: (c) => {
      const idx = el.children.indexOf(c);
      if (idx !== -1) el.children.splice(idx, 1);
      c.parentNode = null;
      return c;
    },
    addEventListener: (type, fn) => {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners[type]) {
        listeners[type] = listeners[type].filter((f) => f !== fn);
      }
    },
    dispatchEvent: (type, ev = {}) => {
      if (listeners[type]) {
        const copy = [...listeners[type]];
        copy.forEach((fn) => fn({
          stopPropagation: () => {},
          currentTarget: el,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          ...ev
        }));
      }
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k],
    removeAttribute: (k) => { delete attrs[k]; },
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    focus: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 70, height: 32 })
  };
  return el;
}

if (!globalThis.document) {
  globalThis.document = {
    createElement: (tag) => makeMockElement(tag),
    head: makeMockElement('head'),
    body: makeMockElement('body')
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Liquid Glass Effect with Orange/Saffron across all UI/HUD buttons
// ─────────────────────────────────────────────────────────────────────────────
describe('Liquid Glass Effect with Orange/Saffron across all UI/HUD buttons', () => {
  const uiCode = fs.readFileSync(path.join(rootDir, 'src/components/world/ui.js'), 'utf-8');
  const playerCode = fs.readFileSync(path.join(rootDir, 'src/components/world/player.js'), 'utf-8');
  const cutsceneCode = fs.readFileSync(path.join(rootDir, 'src/components/world/cutscene.js'), 'utf-8');
  const framesCode = fs.readFileSync(path.join(rootDir, 'src/components/world/frames.js'), 'utf-8');
  const env3dCode = fs.readFileSync(path.join(rootDir, 'src/components/Env3D.jsx'), 'utf-8');
  const switcherCode = fs.readFileSync(path.join(rootDir, 'src/components/LiquidGlassSwitcher.jsx'), 'utf-8');
  const todCode = fs.readFileSync(path.join(rootDir, 'src/components/world/timeofday.js'), 'utf-8');

  it('1. HUD Walk/Orbit Mode switch adopts liquid glass with saffron/orange', () => {
    assert.ok(uiCode.includes('.hud-btn-mode'), 'Contains .hud-btn-mode in ui.js');
    assert.ok(uiCode.includes('linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22,'), 'Uses liquid glass saffron gradient');
    assert.ok(uiCode.includes('backdrop-filter: blur(8px) saturate(140%)'), 'Uses liquid glass blur and saturation');
    assert.ok(uiCode.includes('border: 1px solid rgba(255, 255, 255, 0.18)'), 'Uses specular border');
    assert.ok(playerCode.includes('rgba(249, 115, 22,'), 'Player.js mode button matches saffron palette');
  });

  it('2. Contextual action buttons (Love, Gate, Vinyl, Animal) adopt liquid glass with saffron/orange', () => {
    assert.ok(uiCode.includes('.hud-btn.love'), 'Contains .hud-btn.love in ui.js');
    assert.ok(uiCode.includes('rgba(249, 115, 22, 0.34)'), 'Spark Love button has saffron gradient');
    assert.ok(uiCode.includes('rgba(234, 88, 12,'), 'Love pulse animation uses rich saffron/orange glow');

    assert.ok(uiCode.includes('.hud-btn.gate-action'), 'Contains .hud-btn.gate-action');
    assert.ok(uiCode.includes('.hud-btn.vinyl-action'), 'Contains .hud-btn.vinyl-action');
    assert.ok(uiCode.includes('.hud-btn.animal-action'), 'Contains .hud-btn.animal-action');
  });

  it('3. HUD Views menu trigger and dropdown items adopt liquid glass with saffron/orange', () => {
    assert.ok(uiCode.includes('.hud-menu-trigger'), 'Contains .hud-menu-trigger');
    assert.ok(uiCode.includes('.hud-menu-card'), 'Contains .hud-menu-card');
    assert.ok(uiCode.includes('.hud-btn'), 'Contains .hud-btn');
    assert.ok(uiCode.includes('.hud-btn.active'), 'Contains .hud-btn.active with saffron active styling');
  });

  it('4. Cutscene button and Frames close button adopt liquid glass with saffron/orange', () => {
    assert.ok(cutsceneCode.includes('rgba(249, 115, 22, 0.32)'), 'Cutscene button uses saffron liquid glass');
    assert.ok(framesCode.includes('rgba(249, 115, 22, 0.28)'), 'Photo frame close button uses saffron liquid glass');
  });

  it('5. Env3D Close button and dialogs adopt liquid glass with saffron/orange', () => {
    assert.ok(env3dCode.includes('hud-btn-close'), 'Env3D has hud-btn-close class');
    assert.ok(env3dCode.includes('rgba(249, 115, 22, 0.28)'), 'Env3D close button has saffron liquid glass');
  });

  it('6. LiquidGlassSwitcher adopts media section style with bg-pink text-on-pink (non-liquid glass)', () => {
    assert.ok(switcherCode.includes('bg-pink text-on-pink'), 'LiquidGlassSwitcher uses media section pink button class');
    assert.ok(!switcherCode.includes('rgba(249, 115, 22, 0.60)'), 'LiquidGlassSwitcher does not use saffron liquid glass');
  });

  it('7. Time changing nav adopts liquid glass saffron/orange without pink', () => {
    assert.ok(!todCode.includes('rgba(255, 133, 187,'), 'Time of day code no longer uses pink');
    assert.ok(todCode.includes('rgba(249, 115, 22, 0.28)'), 'Time of day pill gradient uses orange/saffron');
    assert.ok(todCode.includes('rgba(249, 115, 22, 0.30)'), 'Time of day pill rest shadow uses orange/saffron');
    assert.ok(todCode.includes('rgba(249, 115, 22, 0.55)'), 'Time of day pill lift shadow uses orange/saffron');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. 3D World Time of Day Glass UI & Moving Pill Effects
// ─────────────────────────────────────────────────────────────────────────────
describe('3D World Time of Day Glass UI & Moving Pill Effects', () => {
  const timeOfDayCodePath = path.join(rootDir, 'src/components/world/timeofday.js');
  const code = fs.readFileSync(timeOfDayCodePath, 'utf-8');

  it('1. Architecture & DOM Stacking Order: .hud-tod-bg (0) < .hud-tod-pill (1) < .hud-tod-btn (2)', () => {
    assert.ok(code.includes("bgLayer.className = 'hud-tod-bg'"), 'Dedicated background layer .hud-tod-bg');
    assert.ok(code.includes("z-index: 0") || code.includes("zIndex: 0") || code.includes("z-index: 0;"), 'bgLayer stacked at z-index 0');
    assert.ok(code.includes("pointer-events: none"), 'bgLayer pointer-events: none');

    assert.ok(code.includes("pill.className = 'hud-tod-pill'"), 'Pill element .hud-tod-pill');
    assert.ok(code.includes("z-index: 1"), 'Pill stacked at z-index 1');
    assert.ok(code.includes("will-change: transform"), 'Pill has will-change: transform');
    assert.ok(code.includes("transform-origin: 50% 50%"), 'Pill preserves transform-origin 50% 50%');

    assert.ok(code.includes("btn.className = 'hud-tod-btn'"), 'Preset buttons .hud-tod-btn');
    assert.ok(code.includes("z-index: 2"), 'Buttons stacked at z-index 2');
    assert.ok(code.includes("overflow: visible"), 'Container overflow visible so pill does not clip');
  });

  it('2. Apple Glass UI Design Tokens: backdrop blur, borders, inset shadows, gradient pill', () => {
    assert.ok(code.includes('rgba(2, 26, 84'), 'Glass background matches app ink-navy glass palette');
    assert.ok(code.includes('backdrop-filter: blur('), 'Glass background has backdrop-filter blur');
    assert.ok(code.includes('-webkit-backdrop-filter: blur('), 'Glass background has -webkit-backdrop-filter');
    assert.ok(code.includes('rgba(255, 255, 255, 0.14)') || code.includes('rgba(255, 255, 255, 0.12)'), 'Glass container has specular border');

    assert.ok(code.includes('PILL_SHADOW_REST'), 'Pill uses PILL_SHADOW_REST');
    assert.ok(code.includes('PILL_SHADOW_LIFT'), 'Pill uses PILL_SHADOW_LIFT');
    assert.ok(code.includes('rgba(249, 115, 22,'), 'Pill uses signature saffron/orange gradient accent');
    assert.ok(code.includes('linear-gradient(180deg,'), 'Pill uses linear-gradient glass effect');

    const pillCreationSection = code.slice(code.indexOf("pill = document.createElement('div')"), code.indexOf("rail.appendChild(pill)"));
    assert.ok(!pillCreationSection.includes('backdrop-filter') && !pillCreationSection.includes('backdropFilter'), 'Pill must NOT have backdropFilter');
  });

  it('3. Pill Moving Effects: Spring eases, velocity projection stretch, and drag mechanics', () => {
    assert.ok(code.includes('gsap') || code.includes('import gsap'), 'Uses GSAP animation engine');
    assert.ok(code.includes('elastic.out(1, 0.7)') || code.includes('back.out(1.4)'), 'Uses spring easing for organic bounce');
    assert.ok(code.includes('getScaleXCap'), 'Uses horizontal scale capping so pill stays within rail');
    assert.ok(code.includes('LIFT_SCALE_Y'), 'Uses LIFT_SCALE_Y for lift effect');
    assert.ok(code.includes('navigator.vibrate'), 'Supports guarded haptic feedback on crossing presets');
    assert.ok(code.includes('setPointerCapture'), 'Uses pointer capture for smooth dragging');
    assert.ok(code.includes('touch-action: none'), 'Pill has touch-action: none');
    assert.ok(code.includes('ArrowRight') && code.includes('ArrowLeft'), 'Keyboard navigation with arrow keys');
  });

  it('4. Runtime DOM Initialization and Preset Switching', () => {
    const root = makeMockElement('div');
    const hudControls = makeMockElement('div');
    const ctx = {
      root,
      hudControls,
      updaters: [],
      disposers: [],
      addUpdater: (fn) => ctx.updaters.push(fn),
      addDisposer: (fn) => ctx.disposers.push(fn),
      audio: {
        playClick: () => { ctx.clickAudioPlayed = true; }
      },
      setTimeOfDay: (h) => { ctx.lastSetHour = h; }
    };

    const tod = setupTimeOfDay(ctx);
    assert.ok(tod, 'Time of Day initialized');
    assert.strictEqual(tod.getHour(), 18.2, 'Default hour is 18.2 (Dusk)');

    const todBar = hudControls.children.find((c) => c.className === 'hud-tod-bar');
    assert.ok(todBar, 'hud-tod-bar attached to HUD');

    const rail = todBar.children.find((c) => c.className === 'hud-tod-rail');
    assert.ok(rail, 'hud-tod-rail inside bar');

    const pill = rail.children.find((c) => c.className === 'hud-tod-pill');
    assert.ok(pill, 'hud-tod-pill inside rail');

    const btns = rail.children.filter((c) => c.className === 'hud-tod-btn');
    assert.strictEqual(btns.length, 4, '4 preset buttons created (Dawn, Noon, Dusk, Night)');

    const duskBtn = btns.find((b) => b.getAttribute('data-id') === 'dusk');
    assert.ok(duskBtn.classList.contains('active'), 'Dusk button is initially active');
    assert.strictEqual(duskBtn.getAttribute('aria-current'), 'page');

    const nightBtn = btns.find((b) => b.getAttribute('data-id') === 'night');
    nightBtn.dispatchEvent('click');
    assert.strictEqual(ctx.clickAudioPlayed, true, 'Click audio played');
    assert.ok(nightBtn.classList.contains('active'), 'Night button becomes active');
    assert.strictEqual(nightBtn.getAttribute('aria-current'), 'page');
    assert.ok(!duskBtn.classList.contains('active'), 'Dusk button becomes inactive');

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(hudControls.children.includes(todBar), false, 'todBar removed on dispose');
  });

  it('5. Smooth Drag Mechanics: Pill dragging, hover feedback, and snap to target preset without snap-back', () => {
    const root = makeMockElement('div');
    const hudControls = makeMockElement('div');
    const ctx = {
      root,
      hudControls,
      updaters: [],
      disposers: [],
      addUpdater: (fn) => ctx.updaters.push(fn),
      addDisposer: (fn) => ctx.disposers.push(fn),
      audio: { playClick: () => { ctx.clickAudioPlayed = true; } },
      setTimeOfDay: (h) => { ctx.lastSetHour = h; }
    };

    const tod = setupTimeOfDay(ctx);
    const todBar = hudControls.children.find((c) => c.className === 'hud-tod-bar');
    const rail = todBar.children.find((c) => c.className === 'hud-tod-rail');
    const pill = rail.children.find((c) => c.className === 'hud-tod-pill');
    const btns = rail.children.filter((c) => c.className === 'hud-tod-btn');

    btns.forEach((b, i) => {
      b.offsetLeft = i * 76 + 4;
      b.offsetWidth = 72;
    });

    pill.dispatchEvent('pointerdown', { clientX: 190, clientY: 25, pointerId: 1 });
    pill.dispatchEvent('pointermove', { clientX: 120, clientY: 25, pointerId: 1 });

    const noonBtn = btns.find((b) => b.getAttribute('data-id') === 'noon');
    assert.ok(noonBtn.classList.contains('active'), 'Noon button becomes active during hover');

    pill.dispatchEvent('pointerup', { clientX: 120, clientY: 25, pointerId: 1 });
    ctx.updaters.forEach((fn) => fn(1.5));
    assert.strictEqual(tod.getHour(), 12.0, 'Hour updated to 12.0 (Noon)');
    assert.ok(noonBtn.classList.contains('active'), 'Noon stays active on release, no snap back to Dusk');

    ctx.disposers.forEach((d) => d());
  });

  it('6. Drag from Inactive Button: Starts dragging smoothly from the grabbed button', () => {
    const root = makeMockElement('div');
    const hudControls = makeMockElement('div');
    const ctx = {
      root,
      hudControls,
      updaters: [],
      disposers: [],
      addUpdater: (fn) => ctx.updaters.push(fn),
      addDisposer: (fn) => ctx.disposers.push(fn),
      audio: { playClick: () => {} },
      setTimeOfDay: (h) => { ctx.lastSetHour = h; }
    };

    const tod = setupTimeOfDay(ctx);
    const todBar = hudControls.children.find((c) => c.className === 'hud-tod-bar');
    const rail = todBar.children.find((c) => c.className === 'hud-tod-rail');
    const btns = rail.children.filter((c) => c.className === 'hud-tod-btn');
    btns.forEach((b, i) => {
      b.offsetLeft = i * 76 + 4;
      b.offsetWidth = 72;
    });

    const dawnBtn = btns.find((b) => b.getAttribute('data-id') === 'dawn');
    dawnBtn.dispatchEvent('pointerdown', { clientX: 40, clientY: 25, pointerId: 2 });
    dawnBtn.dispatchEvent('pointermove', { clientX: 110, clientY: 25, pointerId: 2 });

    const noonBtn = btns.find((b) => b.getAttribute('data-id') === 'noon');
    assert.ok(noonBtn.classList.contains('active'), 'Noon highlighted as drag crosses into it');

    dawnBtn.dispatchEvent('pointerup', { clientX: 110, clientY: 25, pointerId: 2 });
    ctx.updaters.forEach((fn) => fn(1.5));
    assert.strictEqual(tod.getHour(), 12.0, 'Snapped smoothly to Noon');

    ctx.disposers.forEach((d) => d());
  });

  it('7. Pointer Cancel Settle: Gracefully settles on hovered preset rather than snapping back to start', () => {
    const root = makeMockElement('div');
    const hudControls = makeMockElement('div');
    const ctx = {
      root,
      hudControls,
      updaters: [],
      disposers: [],
      addUpdater: (fn) => ctx.updaters.push(fn),
      addDisposer: (fn) => ctx.disposers.push(fn),
      audio: { playClick: () => {} },
      setTimeOfDay: (h) => { ctx.lastSetHour = h; }
    };

    const tod = setupTimeOfDay(ctx);
    const todBar = hudControls.children.find((c) => c.className === 'hud-tod-bar');
    const rail = todBar.children.find((c) => c.className === 'hud-tod-rail');
    const pill = rail.children.find((c) => c.className === 'hud-tod-pill');
    const btns = rail.children.filter((c) => c.className === 'hud-tod-btn');
    btns.forEach((b, i) => {
      b.offsetLeft = i * 76 + 4;
      b.offsetWidth = 72;
    });

    pill.dispatchEvent('pointerdown', { clientX: 190, clientY: 25, pointerId: 3 });
    pill.dispatchEvent('pointermove', { clientX: 40, clientY: 25, pointerId: 3 });

    const dawnBtn = btns.find((b) => b.getAttribute('data-id') === 'dawn');
    assert.ok(dawnBtn.classList.contains('active'), 'Dawn highlighted under cursor');

    pill.dispatchEvent('pointercancel', { clientX: 40, clientY: 25, pointerId: 3 });
    ctx.updaters.forEach((fn) => fn(1.5));
    assert.strictEqual(tod.getHour(), 6.2, 'Settled on Dawn (6.2) on cancel');
    assert.ok(dawnBtn.classList.contains('active'), 'Dawn remains active');

    ctx.disposers.forEach((d) => d());
  });
});
