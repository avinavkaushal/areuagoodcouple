// test/worldInteractionsAndAudio.test.js
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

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
    textContent: '',
    _innerHTML: '',
    get ownerDocument() {
      return globalThis.document;
    },
    getRootNode: () => globalThis.document,
    get innerHTML() {
      return el._innerHTML;
    },
    set innerHTML(html) {
      el._innerHTML = html;
      el.children = [];
      const matches = html.matchAll(/<([a-z0-9]+)([^>]*)>(.*?)<\/\1>/gis);
      for (const m of matches) {
        const t = m[1];
        const a = m[2];
        const text = m[3];
        const child = makeMockElement(t);
        child.textContent = text;
        const classMatch = a.match(/class=["']([^"']+)["']/i);
        if (classMatch) {
          child.className = classMatch[1];
          classMatch[1].split(/\s+/).forEach((c) => child.classList.add(c));
        }
        el.appendChild(child);
      }
    },
    classList: {
      add: (...cls) => {
        cls.forEach((c) => classList.add(c));
        el.className = Array.from(classList).join(' ');
      },
      remove: (...cls) => {
        cls.forEach((c) => classList.delete(c));
        el.className = Array.from(classList).join(' ');
      },
      contains: (c) => classList.has(c),
      toggle: (c, force) => {
        if (force !== undefined) {
          if (force) classList.add(c);
          else classList.delete(c);
        } else if (classList.has(c)) {
          classList.delete(c);
        } else {
          classList.add(c);
        }
        el.className = Array.from(classList).join(' ');
      }
    },
    appendChild: (c) => {
      el.children.push(c);
      c.parentNode = el;
      return c;
    },
    insertBefore: (c) => {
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
    remove: () => {
      if (el.parentNode) el.parentNode.removeChild(el);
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
        copy.forEach((fn) => fn({ stopPropagation: () => {}, ...ev }));
      }
    },
    _dispatch: (type, ev = {}) => {
      if (listeners[type]) {
        listeners[type].forEach((fn) => fn(ev));
      }
    },
    click: () => {
      if (el.disabled) return;
      el.dispatchEvent('click', {});
    },
    setAttribute: (k, v) => {
      attrs[k] = String(v);
      el[k] = v;
    },
    getAttribute: (k) => attrs[k] ?? el[k],
    querySelector: (sel) => {
      if (sel.startsWith('.')) {
        const classes = sel.split('.').filter(Boolean);
        const matches = (node) =>
          classes.every((cls) => node.classList?.contains(cls) || node.className?.includes(cls));
        const search = (node) => {
          if (node !== el && matches(node)) return node;
          for (const ch of node.children || []) {
            const found = search(ch);
            if (found) return found;
          }
          return null;
        };
        return search(el);
      }
      return null;
    },
    querySelectorAll: (sel) => {
      const results = [];
      if (sel.startsWith('.')) {
        const classes = sel.split('.').filter(Boolean);
        const matches = (node) =>
          classes.every((cls) => node.classList?.contains(cls) || node.className?.includes(cls));
        const search = (node) => {
          if (node !== el && matches(node)) results.push(node);
          for (const ch of node.children || []) {
            search(ch);
          }
        };
        search(el);
      }
      return results;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1920, height: 1080 })
  };

  el.getContext = (type) => {
    if (type === 'webgl' || type === 'webgl2') {
      return new Proxy(
        {
          canvas: { width: 1920, height: 1080 },
          drawingBufferWidth: 1920,
          drawingBufferHeight: 1080,
          RENDERER: 7937,
          VERSION: 7938,
          MAX_TEXTURE_SIZE: 3379,
          MAX_CUBE_MAP_TEXTURE_SIZE: 34076,
          MAX_VERTEX_ATTRIBS: 34921,
          MAX_VERTEX_UNIFORM_VECTORS: 36347,
          MAX_VARYING_VECTORS: 36348,
          MAX_COMBINED_TEXTURE_IMAGE_UNITS: 35661,
          MAX_VERTEX_TEXTURE_IMAGE_UNITS: 35660,
          MAX_TEXTURE_IMAGE_UNITS: 34930,
          MAX_FRAGMENT_UNIFORM_VECTORS: 36349,
          SHADING_LANGUAGE_VERSION: 35724
        },
        {
          get(target, prop) {
            if (prop in target) return target[prop];
            if (prop === 'getExtension') return () => null;
            if (prop === 'getParameter') return (param) => (param === 7938 ? 'WebGL 2.0' : 16);
            if (prop === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
            if (typeof prop === 'string' && prop.startsWith('create')) return () => ({});
            return () => {};
          }
        }
      );
    }
    return {
      fillRect: () => {},
      clearRect: () => {},
      beginPath: () => {},
      arc: () => {},
      ellipse: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      bezierCurveTo: () => {},
      quadraticCurveTo: () => {},
      rect: () => {},
      strokeRect: () => {},
      setLineDash: () => {},
      getLineDash: () => [],
      clip: () => {},
      fill: () => {},
      stroke: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      roundRect: () => {},
      fillText: () => {},
      measureText: () => ({ width: 100 }),
      drawImage: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray(1024) }),
      putImageData: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} })
    };
  };

  return el;
}

const winListeners = new Map();
globalThis.window = {
  innerWidth: 1920,
  innerHeight: 1080,
  devicePixelRatio: 2,
  location: { search: '' },
  addEventListener: (ev, fn) => {
    if (!winListeners.has(ev)) winListeners.set(ev, []);
    winListeners.get(ev).push(fn);
  },
  removeEventListener: (ev, fn) => {
    if (winListeners.has(ev)) {
      const arr = winListeners.get(ev);
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  },
  dispatchEvent: (type, e = {}) => {
    if (winListeners.has(type)) {
      const copy = [...winListeners.get(type)];
      copy.forEach((fn) => fn(e));
    }
  },
  _dispatch: (type, e = {}) => {
    if (winListeners.has(type)) {
      const copy = [...winListeners.get(type)];
      copy.forEach((fn) => fn(e));
    }
  }
};

const docListeners = new Map();
globalThis.document = {
  head: makeMockElement('head'),
  body: makeMockElement('body'),
  createElement: (tag) => {
    if (tag === 'canvas') {
      const el = makeMockElement('canvas');
      el.width = 1920;
      el.height = 1080;
      return el;
    }
    return makeMockElement(tag);
  },
  createElementNS: (ns, tag) => globalThis.document.createElement(tag),
  fonts: { load: async () => [] },
  addEventListener: (type, fn) => {
    if (!docListeners.has(type)) docListeners.set(type, []);
    docListeners.get(type).push(fn);
  },
  removeEventListener: (type, fn) => {
    if (docListeners.has(type)) {
      const arr = docListeners.get(type);
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  }
};

const { createContext } = await import('../src/components/world/context.js');
const { setupAudio } = await import('../src/components/world/audio.js');
const { setupTimeOfDay } = await import('../src/components/world/timeofday.js');
const { setupFrames } = await import('../src/components/world/frames.js');
const { setupInteract } = await import('../src/components/world/interact.js');
const { setupCutscene } = await import('../src/components/world/cutscene.js');
const { setupVinyl } = await import('../src/components/world/vinyl.js');
const { setupUI } = await import('../src/components/world/ui.js');

describe('Audio, Time of Day, Frames, Cutscene & Interact Unit Tests', () => {
  it('1. INTERACTIVE REGISTRY (interact.js): register, hit test with mock raycaster, dispose clears', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupInteract(ctx);

    assert(ctx.interactive, 'ctx.interactive is defined');
    assert.strictEqual(typeof ctx.interactive.register, 'function');
    assert.strictEqual(typeof ctx.interactive.hitTest, 'function');

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const boxMat = new THREE.MeshBasicMaterial();
    const boxMesh = new THREE.Mesh(boxGeo, boxMat);
    boxMesh.position.set(0, 1, 0);
    ctx.scene.add(boxMesh);

    let clicked = false;
    const unregister = ctx.interactive.register(boxMesh, {
      id: 'mock_interactive_target',
      label: 'Mock Target Box',
      onClick: () => {
        clicked = true;
      }
    });

    const registered = ctx.interactive.getRegistered();
    assert(registered.some((item) => item.id === 'mock_interactive_target'), 'item registered in registry');

    const mockRaycaster = {
      intersectObjects: (candidates) => {
        if (candidates.includes(boxMesh)) {
          return [{ object: boxMesh, point: new THREE.Vector3(0, 1, 0), distance: 2.0 }];
        }
        return [];
      }
    };

    const hitResult = ctx.interactive.hitTest(mockRaycaster);
    assert(hitResult, 'hit test found object');
    assert.strictEqual(hitResult.item.id, 'mock_interactive_target', 'hit test returns correct item metadata');
    hitResult.item.onClick();
    assert.strictEqual(clicked, true, 'onClick was executed from hit test item');

    unregister();
    assert(!ctx.interactive.getRegistered().some((item) => item.id === 'mock_interactive_target'), 'unregistered successfully');

    ctx.interactive.register(boxMesh, { id: 'dispose_test_target' });
    assert(ctx.interactive.getRegistered().length > 0, 'registry populated before dispose');

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.interactive, undefined, 'ctx.interactive removed on dispose');

    boxGeo.dispose();
    boxMat.dispose();
  });

  it('2. CUTSCENE STATE MACHINE (cutscene.js): idle -> running -> done -> reset -> dispose mid-run leaves no timers', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupCutscene(ctx, { message: 'I love you' });

    assert(ctx.cutscene, 'ctx.cutscene is defined');
    assert.strictEqual(typeof ctx.cutscene.getState, 'function');
    assert.strictEqual(ctx.cutscene.getState(), 'idle', 'initial state is idle');
    assert.strictEqual(ctx.cutscene.isPlaying(), false, 'not playing initially');

    ctx.cutscene.trigger();
    assert.strictEqual(ctx.cutscene.getState(), 'running', 'state is running after trigger');
    assert.strictEqual(ctx.cutscene.isPlaying(), true, 'isPlaying is true while running');

    ctx.cutscene.trigger();
    assert.strictEqual(ctx.cutscene.getState(), 'running', 'duplicate trigger ignored while running');

    let simTime = 0;
    while (simTime < 1.2) {
      ctx.updaters.forEach((u) => u(0.1, simTime));
      simTime += 0.1;
    }

    ctx.cutscene.reset();
    assert.strictEqual(ctx.cutscene.getState(), 'idle', 'state returns to idle after reset');
    assert.strictEqual(ctx.cutscene.isPlaying(), false, 'isPlaying is false after reset');

    ctx.cutscene.trigger();
    assert.strictEqual(ctx.cutscene.getState(), 'running');
    const activeTimersBeforeDispose = ctx.cutscene.getActiveTimers();
    assert(activeTimersBeforeDispose.length > 0, 'timers scheduled during cutscene run');

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(activeTimersBeforeDispose.length, 0, 'dispose mid-run leaves no active timers');
    assert.strictEqual(ctx.cutscene, undefined, 'cutscene cleaned up on dispose');
  });

  it('3. TIME OF DAY TWEEN CLAMPS (timeofday.js): clamps to [0, 24], duration and pacing active, cycleNext', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    let pacingActiveCount = 0;
    ctx.pacing = {
      markActive: () => {
        pacingActiveCount++;
      }
    };
    ctx.setTimeOfDay = (h) => {
      ctx.lastSetHour = h;
    };

    const tod = setupTimeOfDay(ctx);
    assert(tod, 'timeofday initialized');

    tod.setHour(-10);
    assert.strictEqual(tod.getHour(), 0, 'negative hour clamped to 0');
    assert.strictEqual(ctx.lastSetHour, 0);

    tod.setHour(35);
    assert.strictEqual(tod.getHour(), 24, 'excessive hour clamped to 24');
    assert.strictEqual(ctx.lastSetHour, 24);

    tod.setHour(12.0);
    tod.transitionToHour(30, 3.0);
    assert.strictEqual(pacingActiveCount > 0, true, 'pacing marked active on transition start');

    ctx.updaters.forEach((u) => u(1.5, 1.5));
    assert(tod.getHour() <= 24 && tod.getHour() >= 0, 'hour strictly clamped during tween');
    assert(pacingActiveCount > 1, 'pacing kept active during tween frames');

    ctx.updaters.forEach((u) => u(1.6, 3.1));
    assert.strictEqual(tod.getHour(), 24, 'hour clamped at targetHour 24');

    tod.setHour(18.2);
    const next1 = tod.cycleNext(1.2);
    assert.strictEqual(next1.id, 'night', 'next after Dusk is Night');

    tod.setHour(21.5);
    const next2 = tod.cycleNext(1.2);
    assert.strictEqual(next2.id, 'dawn', 'next after Night is Dawn');

    tod.setHour(6.2);
    const next3 = tod.cycleNext(1.2);
    assert.strictEqual(next3.id, 'noon', 'next after Dawn is Noon');

    tod.setHour(12.0);
    const next4 = tod.cycleNext(1.2);
    assert.strictEqual(next4.id, 'dusk', 'next after Noon is Dusk');
  });

  it('4. AUDIO MODULE NO-OPS SAFELY WITHOUT AUDIOCONTEXT (audio.js): node test environment', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    const audio = setupAudio(ctx);

    assert(audio, 'audio module initialized');
    assert.strictEqual(audio.getAudioContext(), null, 'AudioContext is null prior to user gesture in Node test env');

    assert.doesNotThrow(() => {
      audio.playChime();
      audio.playPurr();
      audio.playBark();
      audio.playHonk();
      audio.playBounce();
      audio.playFlicker();
      audio.playSwitch();
      audio.playFootstep();
      audio.playClick();
      audio.setTimeOfDay(21.5);
    }, 'sound methods execute safely without AudioContext');

    assert.strictEqual(audio.isMuted(), false, 'audio starts unmuted');
    assert.strictEqual(audio.toggleMute(), true, 'toggleMute returns true when muted');
    assert.strictEqual(audio.isMuted(), true, 'isMuted is true');
    assert.strictEqual(audio.toggleMute(), false, 'toggleMute returns false when unmuted');
    assert.strictEqual(audio.isMuted(), false, 'isMuted is false');

    assert.doesNotThrow(() => {
      ctx.disposers.forEach((d) => d());
    }, 'audio dispose runs cleanly');
    assert.strictEqual(ctx.audio, undefined, 'ctx.audio removed on dispose');
  });

  it('5. PHOTO FRAMES SETPHOTOS (frames.js): replace, empty array, >6 clamped, error fallback and warning', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupInteract(ctx);

    let loadCallCount = 0;
    let shouldFailLoad = false;
    const originalLoad = THREE.TextureLoader.prototype.load;

    THREE.TextureLoader.prototype.load = function (url, onLoad, onProgress, onError) {
      loadCallCount++;
      if (shouldFailLoad) {
        if (typeof onError === 'function') {
          onError(new Error('Simulated network load failure'));
        }
        return new THREE.Texture();
      }
      const mockTex = new THREE.Texture();
      mockTex.name = `mock_tex_for_${url}`;
      if (typeof onLoad === 'function') {
        onLoad(mockTex);
      }
      return mockTex;
    };

    const frames = setupFrames(ctx, { photos: [] });
    assert(frames, 'frames group returned');
    assert.strictEqual(typeof frames.setPhotos, 'function', 'setPhotos exposed');

    frames.setPhotos([]);
    assert.strictEqual(frames.getPhotos().length, 0, 'photos list is empty');
    frames.photoMats.forEach((mat) => {
      assert(mat.map, 'material has texture fallback');
    });

    frames.setPhotos(['blob:photo-1', 'blob:photo-2']);
    assert.strictEqual(frames.getPhotos().length, 2, '2 photos registered');
    assert.strictEqual(frames.photoMats[0].map.name, 'mock_tex_for_blob:photo-1');
    assert.strictEqual(frames.photoMats[1].map.name, 'mock_tex_for_blob:photo-2');

    const eightPhotos = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
    frames.setPhotos(eightPhotos);
    assert.strictEqual(frames.getPhotos().length, 6, 'photos array clamped to maximum 6 photos');

    shouldFailLoad = true;
    let warnCount = 0;
    const origWarn = console.warn;
    console.warn = (...args) => {
      warnCount++;
      origWarn(...args);
    };

    frames.setPhotos(['blob:corrupt-image-1']);
    assert.strictEqual(warnCount, 1, 'warned exactly once for corrupt image URL');
    frames.setPhotos(['blob:corrupt-image-1']);
    assert.strictEqual(warnCount, 1, 'did not warn a second time for duplicate failing URL');

    assert(loadCallCount > 0, 'TextureLoader mock load was called');
    console.warn = origWarn;
    THREE.TextureLoader.prototype.load = originalLoad;

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.frames, undefined, 'ctx.frames removed on dispose');
  });

  it('6. VINYL RECORD PLAYER (vinyl.js): placement, playback toggling, interactive registration, and disposal', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    setupInteract(ctx);

    const vinyl = setupVinyl(ctx);
    assert(vinyl, 'vinyl module initialized');
    assert(ctx.vinyl, 'ctx.vinyl is defined');

    assert.strictEqual(vinyl.position.x, 3.08);
    assert.strictEqual(vinyl.position.y, 0.88);
    assert.strictEqual(vinyl.position.z, -0.65 - 2.25);

    assert.strictEqual(vinyl.isPlaying(), false, 'vinyl is not playing initially');
    assert.strictEqual(ctx.isVinylPlaying, false);

    vinyl.play();
    assert.strictEqual(vinyl.isPlaying(), true, 'vinyl is playing after play()');
    assert.strictEqual(ctx.isVinylPlaying, true);

    vinyl.pause();
    assert.strictEqual(vinyl.isPlaying(), false, 'vinyl is paused after pause()');
    assert.strictEqual(ctx.isVinylPlaying, false);

    vinyl.toggle();
    assert.strictEqual(vinyl.isPlaying(), true, 'vinyl toggles back to playing');

    const registered = ctx.interactive.getRegistered();
    const vinylItems = registered.filter((i) => i.id === 'vinyl_player' || i.id === 'vinyl_disc');
    assert(vinylItems.length >= 1, 'vinyl player registered for raycast click interaction');

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.vinyl, undefined, 'ctx.vinyl cleaned up on dispose');
    assert.strictEqual(ctx.isVinylPlaying, undefined);
  });
});

describe('Animal Purring via [E] Key, Vinyl Pop-up Removal & Warm Light Sound Removal', () => {
  it('1. Warm light sound effect removed, street lamps unclickable, and real click/door SFX wired', async () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    const audio = setupAudio(ctx);

    assert(typeof audio.playFlicker === 'function', 'audio.playFlicker exists');
    assert.doesNotThrow(() => {
      audio.playFlicker();
    }, 'playFlicker executes silently without errors');

    assert(typeof audio.playClick === 'function', 'audio.playClick exists');
    assert.doesNotThrow(() => {
      audio.playClick();
    }, 'playClick executes cleanly');

    assert(typeof audio.playDoor === 'function', 'audio.playDoor exists');
    assert.doesNotThrow(() => {
      audio.playDoor();
    }, 'playDoor executes cleanly');

    assert.strictEqual(audio.trafficSource, undefined, 'trafficSource procedural node removed');
    assert.strictEqual(audio.cafeSource, undefined, 'cafeSource procedural node removed');

    const interact = setupInteract(ctx);
    assert(interact, 'interact initialized');

    await new Promise((resolve) => setTimeout(resolve, 80));

    const lamp = ctx.interactive.getRegistered().find((i) => i.id === 'street_lamps');
    assert.strictEqual(lamp, undefined, 'street lamps must NOT be registered as interactive');
  });

  it('2. Vinyl player removes toast pop-up when playing and pausing', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);
    let toastCount = 0;
    ctx.showToast = () => {
      toastCount++;
    };

    const vinyl = setupVinyl(ctx);
    assert(vinyl, 'vinyl player module initialized');

    vinyl.play();
    assert.strictEqual(vinyl.isPlaying(), true, 'vinyl is playing');
    assert.strictEqual(toastCount, 0, 'no toast popup shown when vinyl starts playing');

    vinyl.pause();
    assert.strictEqual(vinyl.isPlaying(), false, 'vinyl is paused');
    assert.strictEqual(toastCount, 0, 'no toast popup shown when vinyl pauses');
  });

  it('3. Animals can be purred/petted by pressing E key when in proximity', () => {
    const root = makeMockElement('div');
    const ctx = createContext(root);

    let purrPlayed = 0;
    ctx.audio = {
      playPurr: () => {
        purrPlayed++;
      },
      playBark: () => {},
      playBounce: () => {},
      playChime: () => {}
    };

    setupInteract(ctx);

    const mockCatGroup = new THREE.Group();
    mockCatGroup.position.set(3.6, -0.12, 3.1);
    mockCatGroup.userData.interactive = { type: 'cat', id: 'catA' };
    const mockCat = {
      group: mockCatGroup,
      headPivot: new THREE.Group(),
      active: true,
      interacted: false,
      interactTimer: 0
    };

    ctx.animals = {
      getAnimals: () => [mockCat],
      getCount: () => 1
    };

    setupUI(ctx);

    const animalBtn = root.querySelector('.hud-btn.animal-action');
    assert(animalBtn, 'contextual animalBtn created');
    assert.strictEqual(animalBtn.classList.contains('visible'), false, 'initially hidden when far');

    ctx.camera.position.set(3.5, 1.65, 3.0);
    ctx.updaters.forEach((u) => u(0.016, 0.1));

    assert.strictEqual(animalBtn.classList.contains('visible'), true, 'animalBtn visible near cat');
    const label = animalBtn.querySelector('.animal-label');
    assert.strictEqual(label?.textContent, 'Purr Cat', 'label displays Purr Cat');

    globalThis.window._dispatch('keydown', { code: 'KeyE' });
    assert.strictEqual(purrPlayed, 1, 'cat was purred by clicking E');
    assert.strictEqual(mockCat.interacted, true, 'mockCat interacted state set to true');

    globalThis.window._dispatch('keydown', { code: 'KeyE' });
    assert.strictEqual(purrPlayed, 2, 'cat was purred again by clicking E');
  });
});
