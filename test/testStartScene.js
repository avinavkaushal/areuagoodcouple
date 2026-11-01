import process from 'node:process';
import { createContext } from '../src/components/world/context.js';



import { initTextures, loadFonts } from '../src/components/world/textures.js';
import { setupSky } from '../src/components/world/sky.js';
import { setupShop } from '../src/components/world/shop.js';
import { setupLights } from '../src/components/world/lights.js';
import { setupCharacters } from '../src/components/world/characters.js';
import { setupCity } from '../src/components/world/city.js';
import { setupPostprocessing } from '../src/components/world/postprocessing.js';
import { setupUI } from '../src/components/world/ui.js';
import { setupQuality } from '../src/components/world/quality.js';
import { setupPlayer } from '../src/components/world/player.js';
import { setupDressing } from '../src/components/world/dressing.js';
import { setupTraffic } from '../src/components/world/traffic.js';
import { setupPedestrians } from '../src/components/world/pedestrians.js';
import { setupAnimals } from '../src/components/world/animals.js';

// Setup minimal browser mocks
function makeElement(tag = 'div') {
  const classList = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    children: [],
    dataset: {},
    classList: {
      add: (...cls) => cls.forEach(c => classList.add(c)),
      remove: (...cls) => cls.forEach(c => classList.delete(c)),
      contains: (c) => classList.has(c),
      toggle: (c) => classList.has(c) ? classList.delete(c) : classList.add(c)
    },
    appendChild: (c) => { el.children.push(c); return c; },
    insertBefore: (c) => { el.children.push(c); return c; },
    remove: () => {},
    replaceChildren: (...c) => { el.children = [...c]; },
    contains: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    setAttribute: (k, v) => { el[k] = v; },
    getAttribute: (k) => el[k],
    querySelector: () => null,
    querySelectorAll: () => [],
    ownerDocument: null,
    getRootNode: () => globalThis.document
  };
  el.ownerDocument = globalThis.document;
  return el;
}

globalThis.window = {
  innerWidth: 1920,
  innerHeight: 1080,
  devicePixelRatio: 1,
  location: { search: '' },
  addEventListener: () => {},
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false })
};

globalThis.document = {
  createElement: (tag) => {
    if (tag === 'canvas') {
      return {
        width: 1920,
        height: 1080,
        style: {},
        ownerDocument: globalThis.document,
        getRootNode: () => globalThis.document,
        getContext: (type) => {
          if (type === 'webgl' || type === 'webgl2') {
            return new Proxy({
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
            }, {
              get(target, prop) {
                if (prop in target) return target[prop];
                if (prop === 'getExtension') return () => null;
                if (prop === 'getParameter') return (param) => (param === 7938 ? 'WebGL 2.0' : 16);
                if (prop === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
                if (typeof prop === 'string' && prop.startsWith('create')) return () => ({});
                return () => {};
              }
            });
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
        },
        addEventListener: () => {},
        removeEventListener: () => {}
      };
    }
    return makeElement(tag);
  },
  createElementNS: (ns, tag) => globalThis.document.createElement(tag),
  head: makeElement('head'),
  body: makeElement('body'),
  fonts: {
    load: async () => []
  },
  addEventListener: () => {},
  removeEventListener: () => {}
};

async function testAll() {
  const root = makeElement('div');
  root.clientWidth = 1920;
  root.clientHeight = 1080;

  console.log('1. createContext...');
  const ctx = createContext(root);
  console.log('2. initTextures...');
  initTextures(ctx.renderer);
  console.log('3. loadFonts...');
  await loadFonts();
  console.log('4. setupSky...');
  setupSky(ctx);
  console.log('5. setupShop...');
  setupShop(ctx);
  console.log('6. setupLights...');
  setupLights(ctx);
  console.log('7. setupCharacters...');
  setupCharacters(ctx);
  console.log('8. setupCity...');
  setupCity(ctx);
  console.log('9. setupPostprocessing...');
  setupPostprocessing(ctx);
  console.log('10. setupUI...');
  setupUI(ctx);
  console.log('11. setupQuality...');
  setupQuality(ctx);
  console.log('12. setupPlayer...');
  setupPlayer(ctx);
  console.log('13. setupDressing...');
  setupDressing(ctx);
  console.log('14. setupTraffic...');
  setupTraffic(ctx);
  console.log('15. setupPedestrians...');
  setupPedestrians(ctx);
  console.log('16. setupAnimals...');
  setupAnimals(ctx);

  console.log('17. Testing 10 updater frame ticks (' + ctx.updaters.length + ' updaters registered)...');
  for (let frame = 0; frame < 10; frame++) {
    const dt = 0.016;
    const t = frame * dt;
    for (let i = 0; i < ctx.updaters.length; i++) {
      ctx.updaters[i](dt, t);
    }
  }

  console.log('18. Testing disposers (' + ctx.disposers.length + ' disposers registered)...');
  for (let i = 0; i < ctx.disposers.length; i++) {
    ctx.disposers[i]();
  }

  console.log('All setups, updaters, and disposers passed successfully!');
}

testAll().catch(err => {
  console.error('ERROR in testAll:', err);
  process.exit(1);
});
