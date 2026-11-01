import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { setupLights } from '../src/components/world/lights.js';
import { setupSky } from '../src/components/world/sky.js';
import { setupCity } from '../src/components/world/city.js';
import { setupShop } from '../src/components/world/shop.js';
import { setupPlayer } from '../src/components/world/player.js';
import { setupTimeOfDay } from '../src/components/world/timeofday.js';
import { setupPostprocessing } from '../src/components/world/postprocessing.js';
import {
  makeMoonTexture,
  makeMoonHaloTexture,
  makeNeighborSignTexture
} from '../src/components/world/textures.js';

const dummyGrad = { addColorStop: () => {} };
const drawnTexts = [];
const dummyCtx = new Proxy(
  {
    width: 512,
    height: 512,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    createRadialGradient: () => dummyGrad,
    createLinearGradient: () => dummyGrad,
    measureText: function (text) {
      const match = String(this.font || '').match(/(\d+)px/);
      const size = match ? parseInt(match[1], 10) : 20;
      const isKannada = /[\u0C80-\u0CFF]/.test(text);
      const charW = isKannada ? 0.65 : 0.58;
      return { width: Math.max(text.length * size * charW, 100) };
    },
    fillText: function (text, x, y) {
      drawnTexts.push({
        text,
        x,
        y,
        font: this.font,
        align: this.textAlign,
        style: this.fillStyle
      });
    }
  },
  {
    get: (target, prop) => (prop in target ? target[prop] : () => {})
  }
);

function makeMockDocument() {
  return {
    createElement: (tag) => {
      if (tag === 'canvas') {
        return {
          width: 512,
          height: 512,
          getContext: () => dummyCtx,
          toDataURL: () => '',
          style: {},
          appendChild: () => {},
          setAttribute: () => {},
          addEventListener: () => {},
          removeEventListener: () => {}
        };
      }
      return {
        style: {},
        classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
        appendChild(c) { return c; },
        setAttribute() {},
        addEventListener() {},
        removeEventListener() {}
      };
    },
    head: { appendChild() {} },
    body: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {}
  };
}

if (!globalThis.window) {
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 2,
    location: { search: '' },
    addEventListener() {},
    removeEventListener() {}
  };
}
if (!globalThis.document) {
  globalThis.document = makeMockDocument();
}

function createMockContext() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1a1d26, 0.0076);
  const camera = new THREE.PerspectiveCamera(45, 1920 / 1080, 0.1, 850);
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 8 },
    getPixelRatio: () => 1,
    getSize: (t) => {
      t.x = 1920;
      t.y = 1080;
      return t;
    },
    setSize: () => {},
    setPixelRatio: () => {},
    render: () => {},
    info: { render: { calls: 120, triangles: 45000 } },
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.0,
    domElement: {
      get ownerDocument() {
        return globalThis.document;
      },
      addEventListener() {},
      removeEventListener() {}
    }
  };
  const updaters = [];
  const disposers = [];
  const colliders = [];
  const root = {
    clientWidth: 1920,
    clientHeight: 1080,
    appendChild: (c) => c,
    classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
    children: []
  };

  const controls = {
    enabled: true,
    target: new THREE.Vector3(0, 0, 0),
    update() {},
    dispose() {}
  };

  const ctx = {
    THREE,
    scene,
    camera,
    renderer,
    root,
    controls,
    updaters,
    disposers,
    colliders,
    emissiveMaterials: [],
    addUpdater(fn) {
      updaters.push(fn);
    },
    addDisposer(fn) {
      disposers.push(fn);
    },
    addCollider(c) {
      colliders.push(c);
    },
    addBoxCollider(b) {
      colliders.push(b);
    },
    addCircleCollider(x, z, r) {
      colliders.push({ x, z, r });
    }
  };

  return ctx;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Noon Time-of-Day Lighting, Sky, Clouds & Bloom
// ─────────────────────────────────────────────────────────────────────────────
describe('Noon Time-of-Day Lighting, Sky, Clouds & Bloom Verification', () => {
  it('1. Fog & Haze: significantly lowered FogExp2 density and soft warm horizon blue color', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    const tod = setupTimeOfDay(ctx);

    tod.setHour(12.0); // Noon

    assert.strictEqual(ctx.scene.fog.density, 0.0022, 'fog density set to 0.0022 for clean far-plane horizon blending');
    assert.strictEqual(ctx.scene.fog.color.getHex(), 0x94c1dc, 'fog color set to soft, serene horizon blue #94c1dc');
  });

  it('2. Skybox & Sun Disc: azure zenith with tuned turbidity, rayleigh, mie coefficients and glowing sun disc', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    const skyObj = setupSky(ctx);
    const tod = setupTimeOfDay(ctx);

    tod.setHour(12.0); // Noon

    const uniforms = skyObj.sky.material.uniforms;
    assert.strictEqual(uniforms.turbidity.value, 2.4, 'turbidity is tuned to 2.4');
    assert.strictEqual(uniforms.rayleigh.value, 2.0, 'rayleigh is tuned to 2.0 for deep azure zenith');
    assert.strictEqual(uniforms.mieCoefficient.value, 0.0018, 'mieCoefficient is dialed down to 0.0018');
    assert.strictEqual(uniforms.mieDirectionalG.value, 0.65, 'mieDirectionalG is dialed down to 0.65');
    assert.strictEqual(uniforms.showSunDisc.value, 1.0, 'visible bright sun disc is enabled');

    assert(skyObj.sunHalo, 'sunHalo exists');
    assert.strictEqual(skyObj.sunHalo.visible, true, 'sunHalo is visible during day');
    assert(skyObj.sunHalo.material.opacity <= 0.10, 'sun halo opacity is dialed down massively');
  });

  it('3. Cartoon puffy clouds removed while multi-layer atmospheric clouds drift smoothly', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    setupTimeOfDay(ctx);

    const puffyGroup = ctx.scene.children.find((c) => c.name === 'puffyClouds');
    assert.strictEqual(puffyGroup, undefined, 'cartoon puffyClouds billboard group removed from sky');

    // Multi-layer atmospheric clouds remain intact and active
    const cloudGroup = ctx.scene.children.find(
      (c) => c.isGroup && c.children.some((ch) => ch.geometry && ch.geometry.parameters && ch.geometry.parameters.width === 1400)
    );
    assert(cloudGroup, 'high-altitude atmospheric cloud layers present in sky');
    assert.strictEqual(cloudGroup.children.length, 3, '3 high-altitude atmospheric cloud layers present');

    const firstCloudMesh = cloudGroup.children[0];
    const initialX = firstCloudMesh.position.x;
    ctx.updaters.forEach((fn) => fn(1.0, 1.0));
    assert.notStrictEqual(firstCloudMesh.position.x, initialX, 'atmospheric clouds drift smoothly with wind in updater');
  });

  it('4. Directional Sunlight & Shadows: warm golden-white sun and sky blue/tan bounce hemisphere light', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    const tod = setupTimeOfDay(ctx);

    tod.setHour(12.0); // Noon

    assert.strictEqual(ctx.sunLight.color.getHex(), 0xfff4e0, 'sun light is warm golden-white #fff4e0');
    assert.strictEqual(ctx.sunLight.intensity, 1.30, 'sun light intensity dialed down to 1.30');

    assert.strictEqual(ctx.hemiLight.color.getHex(), 0x7bb6e8, 'hemi sky color is calm sky blue #7bb6e8');
    assert.strictEqual(ctx.hemiLight.groundColor.getHex(), 0xb89c7c, 'hemi ground color is warm bounce #b89c7c');
    assert.strictEqual(ctx.hemiLight.intensity, 0.82, 'hemi ambient intensity dialed down to 0.82');
  });

  it('5. Tone Mapping & Bloom Control: elevated threshold, reduced strength at noon, and balanced exposure', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    setupPostprocessing(ctx);
    const tod = setupTimeOfDay(ctx);

    tod.setHour(12.0); // Noon

    assert(ctx.bloomPass.threshold >= 0.95, 'bloom luminance threshold raised (> 0.85) to prevent road/sky blowout');
    assert(ctx.bloomPass.strength <= 0.15, 'bloom strength reduced during bright noon');
    assert.strictEqual(ctx.renderer.toneMappingExposure, 1.0, 'renderer toneMappingExposure balanced at 1.0');

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.scene.children.find((c) => c.name === 'puffyClouds'), undefined, 'puffy clouds not present');
  });

  it('6. Road Reflection: sun reflection is zeroed in daytime (noon) and enabled only at sunset with very low illuminance', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    const tod = setupTimeOfDay(ctx);

    tod.setHour(12.0);
    assert.strictEqual(ctx.sunReflection, 0.0, 'sun reflection is 0.0 at noon');

    tod.setHour(18.2);
    assert.strictEqual(ctx.sunReflection, 0.020, 'sun reflection is dialed down to 0.020 at sunset');

    tod.setHour(6.2);
    assert.strictEqual(ctx.sunReflection, 0.0, 'sun reflection is 0.0 at dawn');

    tod.setHour(21.5);
    assert.strictEqual(ctx.sunReflection, 0.0, 'sun reflection is 0.0 at night');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Procedural Moon Geometry, Atmospheric Corona & Night Skybox
// ─────────────────────────────────────────────────────────────────────────────
describe('Procedural Moon Geometry, Atmospheric Corona, Moonlight & Night Skybox Verification', () => {
  it('1. Procedural Moon Geometry & Shader Material (Zero External Assets)', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    const tod = setupTimeOfDay(ctx);
    tod.setHour(21.5); // Night

    const moonGroup = ctx.moonGroup;
    assert(moonGroup, 'moonGroup exists in scene');
    assert.strictEqual(moonGroup.visible, true, 'moon is visible at night');
    assert(moonGroup.position.y > 150, 'moon is positioned high in the sky dome');
    assert(moonGroup.position.z < 0, 'moon is positioned in northern sky (z < 0)');

    const moonMesh = moonGroup.children.find((c) => c.name === 'moonMesh' || c.isMesh);
    assert(moonMesh, 'moonMesh found in moonGroup');
    assert(moonMesh.geometry instanceof THREE.SphereGeometry, 'moon geometry is SphereGeometry');
    assert.strictEqual(moonMesh.geometry.parameters.widthSegments, 64, 'SphereGeometry has 64 width segments');
    assert.strictEqual(moonMesh.geometry.parameters.heightSegments, 64, 'SphereGeometry has 64 height segments');

    const mat = moonMesh.material;
    assert(mat instanceof THREE.ShaderMaterial, 'material is custom ShaderMaterial for procedural generation');
    assert.strictEqual(mat.fog, false, 'fog is false so moon is never washed out by scene ground fog');

    assert(mat.uniforms.uMariaColor, 'uniform uMariaColor exists');
    assert.strictEqual(mat.uniforms.uMariaColor.value.getHexString(), '6b7c96', 'maria color is basalt plains #6b7c96');
    assert(mat.uniforms.uHighlandColor, 'uniform uHighlandColor exists');
    assert.strictEqual(mat.uniforms.uHighlandColor.value.getHexString(), 'e2ecf5', 'highlands color is bright #e2ecf5');
    assert(mat.uniforms.uGlowColor, 'uniform uGlowColor exists');
    assert.strictEqual(mat.uniforms.uGlowColor.value.getHexString(), 'dbe9f4', 'soft glow color is #dbe9f4');

    const frag = mat.fragmentShader;
    assert(frag.includes('snoise'), 'fragment shader contains procedural 3D simplex noise function');
    assert(frag.includes('mariaFactor') || frag.includes('mariaNoise'), 'fragment shader layers low-frequency noise for maria basalt plains');
    assert(frag.includes('craterRims') || frag.includes('ridgeNoise'), 'fragment shader layers high-frequency ridged noise for crater rims');
    assert(frag.includes('limbDarkening') || frag.includes('NdotV'), 'fragment shader includes soft limb darkening');
    assert(frag.includes('phase') || frag.includes('NdotL'), 'fragment shader includes directional phase shading');

    const tex = makeMoonTexture();
    assert(tex, 'makeMoonTexture returns procedural CanvasTexture with zero external URLs');
  });

  it('2. Lunar Corona & Atmospheric Halo Billboard', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    const tod = setupTimeOfDay(ctx);
    tod.setHour(21.5); // Night

    const moonGroup = ctx.moonGroup;
    const corona = moonGroup.children.find((c) => c.name === 'moonCorona' || c.isSprite);
    assert(corona, 'atmospheric halo sprite attached to moonGroup');
    assert(corona.scale.x > 50 && corona.scale.y > 50, 'corona sprite is slightly larger than moon sphere');
    assert(corona.position.z <= 0, 'corona billboard positioned behind/at moon sphere');
    assert.strictEqual(corona.renderOrder, -1, 'corona renderOrder ensures rendering behind moon surface');

    const coronaMat = corona.material;
    assert.strictEqual(coronaMat.blending, THREE.AdditiveBlending, 'corona uses AdditiveBlending');
    assert.strictEqual(coronaMat.depthWrite, false, 'corona depthWrite is false');
    assert.strictEqual(coronaMat.fog, false, 'corona fog is false');

    const haloTex = makeMoonHaloTexture();
    assert(haloTex, 'makeMoonHaloTexture returns canvas texture with ice-blue gradient');
  });

  it('3. Directional Moonlight & Night Shadows', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    const tod = setupTimeOfDay(ctx);
    tod.setHour(21.5); // Night

    const moonDir = ctx.moonGroup.position.clone().normalize();
    const lightDir = ctx.sunLight.position.clone().normalize();
    const dotProduct = moonDir.dot(lightDir);
    assert(dotProduct > 0.99, 'DirectionalLight position strictly matches 3D moon vector');

    assert.strictEqual(ctx.sunLight.color.getHex(), 0x8ab4f8, 'DirectionalLight set to cool silvery-blue #8ab4f8');
    assert(ctx.sunLight.intensity >= 0.3 && ctx.sunLight.intensity <= 0.5, 'DirectionalLight intensity is moderate (0.3 to 0.5)');
    assert.strictEqual(ctx.sunLight.shadow.radius, 2.5, 'DirectionalLight has soft shadow edges (radius 2.5)');

    assert.strictEqual(ctx.hemiLight.color.getHex(), 0x0f172a, 'HemisphereLight sky color is dark indigo #0f172a');
    assert.strictEqual(ctx.hemiLight.groundColor.getHex(), 0x1e293b, 'HemisphereLight ground bounce is #1e293b');
    assert.strictEqual(ctx.hemiLight.intensity, 0.25, 'HemisphereLight intensity is subtle 0.25 for indigo contrast');
  });

  it('4. Night Skybox Gradient, Starfield Fading & Fog', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    const skyObj = setupSky(ctx);
    const tod = setupTimeOfDay(ctx);
    tod.setHour(21.5); // Night

    assert(ctx.skyNightUniform, 'skyNightUniform exists');
    assert.strictEqual(ctx.skyNightUniform.value, 1.0, 'sky night factor is 1.0 at night');

    const starField = skyObj.starField;
    assert(starField, 'starField exists');
    assert.strictEqual(starField.visible, true, 'starfield visible at night');
    assert(starField.material.uniforms.uOpacity.value >= 0.80, 'starfield opacity high at night');

    const starVert = starField.material.vertexShader;
    assert(starVert.includes('horizonFade'), 'star vertex shader implements horizon fading');
    assert(starVert.includes('coronaFade'), 'star vertex shader implements moon corona fading');
    assert(starField.material.uniforms.uMoonDir, 'star material passes uMoonDir for corona exclusion');

    assert.strictEqual(ctx.scene.fog.color.getHex(), 0x0b111e, 'scene fog updated to deep navy-charcoal #0b111e');
    assert(ctx.scene.fog.density <= 0.0025, 'scene fog density lowered (<= 0.0025) for visible city silhouettes');
  });

  it('5. State Transition & Post-Processing Bloom Tuning', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    setupPostprocessing(ctx);
    const tod = setupTimeOfDay(ctx);

    tod.setHour(12.0); // Noon
    assert.strictEqual(ctx.moonGroup.visible, false, 'moon hidden during daytime noon');
    assert.strictEqual(ctx.starField.visible, false, 'starfield hidden during daytime noon');
    assert.strictEqual(ctx.skyNightUniform.value, 0.0, 'sky night gradient inactive during daytime');

    tod.setHour(18.2);
    assert.strictEqual(ctx.moonGroup.visible, true, 'moon becomes visible during dusk transition');
    assert(ctx.moonShaderMat.uniforms.uOpacity.value > 0.0 && ctx.moonShaderMat.uniforms.uOpacity.value < 1.0, 'moon opacity smoothly blends during dusk');
    assert(ctx.skyNightUniform.value >= 0.0 && ctx.skyNightUniform.value < 1.0, 'sky gradient blends during dusk');

    tod.setHour(21.5);
    assert.strictEqual(ctx.moonGroup.visible, true, 'moon visible at night');
    assert.strictEqual(ctx.moonShaderMat.uniforms.uOpacity.value, 1.0, 'moon full opacity at night');
    assert.strictEqual(ctx.moonCorona.material.opacity, 0.85, 'corona halo full opacity at night');
    assert.strictEqual(ctx.bloomPass.threshold, 0.93, 'bloom threshold sits at 0.93 for gentle halo without washing crater textures');
    assert.strictEqual(ctx.bloomPass.strength, 0.30, 'bloom strength tuned for night');

    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.scene.children.includes(ctx.moonGroup), false, 'moonGroup disposed cleanly from scene');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Realistic Moon Sizing & Cafe-Side Shop Signs Text Verification
// ─────────────────────────────────────────────────────────────────────────────
describe('Realistic Moon Sizing & Cafe-Side Shop Signs Text Verification', () => {
  it('1. Realistic Moon Sizing: sphere radius and corona scale reduced to realistic proportions', () => {
    const ctx = createMockContext();
    setupSky(ctx);

    const moonGroup = ctx.moonGroup;
    assert.ok(moonGroup, 'moonGroup exists in scene');

    const moonMesh = moonGroup.children.find((c) => c.name === 'moonMesh' || c.isMesh);
    assert.ok(moonMesh, 'moonMesh found');
    const radius = moonMesh.geometry.parameters.radius;

    assert.ok(radius <= 8.0, `Moon radius (${radius}) is realistically sized (<= 8.0)`);
    assert.ok(radius >= 6.0, `Moon radius (${radius}) remains visible and detailed (>= 6.0)`);

    const corona = moonGroup.children.find((c) => c.name === 'moonCorona' || c.isSprite);
    assert.ok(corona, 'moonCorona found');
    assert.ok(corona.scale.x <= 60 && corona.scale.x > 50, `Corona scale (${corona.scale.x}) is properly proportioned (> 50 and <= 60)`);

    const frag = moonMesh.material.fragmentShader;
    assert.ok(frag.includes('luminousTerrain') || frag.includes('coreGlow'), 'Moon fragment shader incorporates self-luminous core radiance for blooming disk');
  });

  it('2. Cafe-Side Road Shops: signboards fit long texts without overlapping or clipping', () => {
    drawnTexts.length = 0;
    const ctx = createMockContext();
    setupCity(ctx);

    assert.ok(drawnTexts.length > 20, 'Shop signs rendered texts');

    const smokyKan = drawnTexts.find((t) => t.text === 'ಸ್ಮೋಕಿ ಡೋಕಿ');
    const smokyTitle = drawnTexts.find((t) => t.text === 'SMOKY DOCKY');
    const smokySub = drawnTexts.find((t) => t.text === 'SHAWARMA • GRILL • ROLLS');
    assert.ok(smokyKan && smokyTitle && smokySub, 'Smoky Docky texts found');

    assert.ok(smokyKan.x < 256, 'Smoky Docky Kannada centered in left column');
    assert.ok(smokyTitle.x > 256, 'Smoky Docky Title centered in right column');
    assert.ok(smokySub.x > 256, 'Smoky Docky Subtitle centered in right column');

    const bodyKan = drawnTexts.find((t) => t.text === 'ಬಾಡಿಕ್ರಾಫ್ಟ್ ಕ್ಲಿನಿಕ್');
    const bodyTitle = drawnTexts.find((t) => t.text === 'bodycraft CLINIC');
    const bodySub = drawnTexts.find((t) => t.text === 'SKIN • HAIR • AESTHETICS');
    assert.ok(bodyKan && bodyTitle && bodySub, 'Bodycraft Clinic texts found');

    const bodyKanFontSize = parseInt(bodyKan.font.match(/(\d+)px/)[1], 10);
    const bodyTitleFontSize = parseInt(bodyTitle.font.match(/(\d+)px/)[1], 10);
    assert.ok(bodyKanFontSize <= 22, `Bodycraft Kannada font scaled to fit (${bodyKanFontSize}px <= 22px)`);
    assert.ok(bodyTitleFontSize <= 24, `Bodycraft Title font scaled to fit (${bodyTitleFontSize}px <= 24px)`);

    const chKan = drawnTexts.find((t) => t.text === 'ಕಾರ್ನರ್ ಹೌಸ್');
    const chTitle = drawnTexts.find((t) => t.text === 'CORNER HOUSE');
    const chSub = drawnTexts.find((t) => t.text === 'ICE CREAMS & DESSERTS');
    assert.ok(chKan && chTitle && chSub, 'Corner House texts found');
    assert.ok(chKan.x < 256 && chTitle.x > 256, 'Corner House bilingual split cleanly separated by center divider');

    const shakes = drawnTexts.find((t) => t.text === 'THICK SHAKES');
    const bbq = drawnTexts.find((t) => t.text === 'BBQ CHICKEN');
    const fries = drawnTexts.find((t) => t.text === 'FRENCH FRIES');
    assert.ok(shakes && bbq && fries, 'Menu item box texts found');

    const shakesSize = parseInt(shakes.font.match(/(\d+)px/)[1], 10);
    assert.ok(shakesSize <= 22, `THICK SHAKES font scaled down (${shakesSize}px <= 22px) so it does not cut off on 160px box`);
  });

  it('3. makeNeighborSignTexture auto-fits long titles and subtitles', () => {
    drawnTexts.length = 0;
    makeNeighborSignTexture('CORNER JUICE & CHATS', 'Green Bengaluru • Open 5:00 AM - 8:30 PM', '#14532d', '#bbf7d0');

    const parkTitle = drawnTexts.find((t) => t.text === 'CORNER JUICE & CHATS');
    const parkSub = drawnTexts.find((t) => t.text === 'Green Bengaluru • Open 5:00 AM - 8:30 PM');
    assert.ok(parkTitle && parkSub, 'Neighbor sign texts drawn');

    const titleSize = parseInt(parkTitle.font.match(/(\d+)px/)[1], 10);
    const subSize = parseInt(parkSub.font.match(/(\d+)px/)[1], 10);

    assert.ok(titleSize <= 38, `Title fits within 440px (${titleSize}px <= 38px)`);
    assert.ok(subSize <= 20, `40-char subtitle scaled down (${subSize}px <= 20px) to prevent cutoff`);
  });

  it('4. Signboard cuboid sides have dark grey metallic casing and reduced width/depth', () => {
    const ctx = createMockContext();
    setupCity(ctx);

    const signMeshes = [];
    ctx.cityGroup.traverse((o) => {
      if (o.isMesh && Array.isArray(o.material) && o.material.length === 6) {
        signMeshes.push(o);
      }
    });

    assert.ok(signMeshes.length >= 8, `Found ${signMeshes.length} sign meshes using 6-face material arrays`);

    signMeshes.forEach((mesh) => {
      const mats = mesh.material;
      const sideMat = mats[0];
      assert.strictEqual(sideMat.isMeshStandardMaterial, true, 'Side casing is MeshStandardMaterial');
      assert.strictEqual(sideMat.color.getHex(), 0x1f242d, 'Side casing is dark grey (#1f242d)');
      assert.strictEqual(sideMat.metalness, 0.85, 'Side casing has metallic finish (0.85)');

      assert.strictEqual(mats[1], sideMat, 'Left face is metallic casing');
      assert.strictEqual(mats[2], sideMat, 'Top face is metallic casing');
      assert.strictEqual(mats[3], sideMat, 'Bottom face is metallic casing');
      assert.strictEqual(mats[5], sideMat, 'Back face is metallic casing');
      assert.notStrictEqual(mats[4], sideMat, 'Front face retains sign graphic texture');

      const d = mesh.geometry.parameters.depth;
      assert.ok(d <= 0.10, `Signboard depth/thickness (${d}m) is slim (<= 0.10m)`);
    });
  });

  it('5. Caramel Hotels: Circular green board has complete Caramel branding, lower brown ledge is removed, and upper sills fit building width', () => {
    drawnTexts.length = 0;
    const addedToChGroup = [];
    const origGroupAdd = THREE.Group.prototype.add;
    THREE.Group.prototype.add = function (...args) {
      if (Math.abs(this.position.x - (-25.4)) < 0.01 && Math.abs(this.position.z - (-3.00)) < 0.01) {
        addedToChGroup.push(...args);
      }
      return origGroupAdd.apply(this, args);
    };

    let ctx;
    try {
      ctx = createMockContext();
      setupCity(ctx);
    } finally {
      THREE.Group.prototype.add = origGroupAdd;
    }

    const caramelKan = drawnTexts.find((t) => t.text === 'ಕ್ಯಾರಮೆಲ್' && t.y === 150);
    const caramelTitle = drawnTexts.find((t) => t.text === 'Caramel' && t.y === 245);
    const caramelStars = drawnTexts.find((t) => t.text.includes('★') && t.y === 295);
    const caramelHotels = drawnTexts.find((t) => t.text === 'H O T E L S' && t.y === 340);
    const caramelKanSub = drawnTexts.find((t) => t.text.includes('ಹೋಟೆಲ್ಸ್') && t.y === 385);

    assert.ok(caramelKan, 'Circular board has Kannada title "ಕ್ಯಾರಮೆಲ್" at top');
    assert.ok(caramelTitle, 'Circular board has center title "Caramel"');
    assert.ok(caramelStars, 'Circular board has star trio');
    assert.ok(caramelHotels, 'Circular board has subtitle "H O T E L S"');
    assert.ok(caramelKanSub, 'Circular board has Kannada subtitle');

    assert.ok(addedToChGroup.length > 0, 'Found Caramel Hotels meshes added to chGroup');

    const circleFaceMesh = addedToChGroup.find(
      (c) => c.isMesh && c.geometry && c.geometry.type === 'CircleGeometry'
    );
    assert.ok(circleFaceMesh, 'Found circular face mesh on Caramel Hotels');
    assert.ok(circleFaceMesh.material.map, 'Circular face mesh has branding canvas texture mapped');
    const circleRadius = circleFaceMesh.geometry.parameters.radius;
    assert.ok(circleRadius >= 1.2 && circleRadius <= 1.4, `Circle face radius (${circleRadius}m) is authentic feature size`);

    const circleCasingMesh = addedToChGroup.find(
      (c) => c.isMesh && c.geometry && c.geometry.type === 'CylinderGeometry'
    );
    assert.ok(circleCasingMesh, 'Found cylindrical casing on Caramel Hotels');
    assert.strictEqual(circleCasingMesh.material.color.getHex(), 0x1f242d, 'Cylindrical casing has dark grey color (#1f242d)');
    assert.strictEqual(circleCasingMesh.material.metalness, 0.85, 'Cylindrical casing has metallic finish (0.85)');
    const casingThickness = circleCasingMesh.geometry.parameters.height;
    assert.ok(casingThickness <= 0.10, `Cylindrical casing thickness (${casingThickness}m) is slim`);

    const ledges = addedToChGroup.filter((c) => {
      if (!c.isMesh || !c.geometry || c.geometry.type !== 'BoxGeometry') return false;
      const { width, height, depth } = c.geometry.parameters;
      return width >= 3.0 && width <= 8.5 && height <= 0.6 && depth <= 0.5;
    });

    const lowerLedge = ledges.find((l) => l.position.y < 5.0);
    assert.strictEqual(lowerLedge, undefined, 'Lower brown ledge (Y < 5.0) is removed so signs are unobstructed');

    assert.strictEqual(ledges.length, 2, 'Exactly 2 upper floor window sills remain');

    ledges.forEach((sill) => {
      const { width } = sill.geometry.parameters;
      assert.ok(width <= 5.0, `Window sill width (${width}m) is proportional to window, not oversized`);
      const rightEdge = sill.position.x + width / 2;
      assert.ok(
        rightEdge <= 1.98,
        `Sill right edge (${rightEdge.toFixed(2)}m) does not exceed main facade wall (+1.98m)`
      );
      const leftEdge = sill.position.x - width / 2;
      assert.ok(
        leftEdge >= -4.50,
        `Sill left edge (${leftEdge.toFixed(2)}m) does not exceed main facade wall (-4.50m)`
      );
    });

    const purpleSign = addedToChGroup.find((c) => {
      if (!c.isMesh || !c.geometry || c.geometry.type !== 'BoxGeometry') return false;
      const { width, height } = c.geometry.parameters;
      return Math.abs(width - 3.2) < 0.1 && Math.abs(height - 0.95) < 0.1;
    });
    assert.ok(purpleSign, 'Found ground-floor purple signboard');
    assert.strictEqual(purpleSign.position.y, 2.75, 'Purple sign is at Y = 2.75');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Cafe-Side Road Shops Shadow Verification
// ─────────────────────────────────────────────────────────────────────────────
describe('Cafe-Side Road Shops Shadow Verification', () => {
  function createSceneWithShops() {
    const ctx = createMockContext();
    setupSky(ctx);
    ctx.shop = setupShop(ctx);
    setupLights(ctx);
    setupCity(ctx);
    return ctx;
  }

  it('1. Directional light shadow camera frustum covers all cafe-side shops (-40m to +36m)', () => {
    const ctx = createSceneWithShops();
    const cam = ctx.sunLight.shadow.camera;

    assert.ok(ctx.sunLight.castShadow, 'sunLight casts shadow');
    assert.strictEqual(cam.left, -48, 'shadow camera left covers west shops beyond Corner House (-39.7m)');
    assert.strictEqual(cam.right, 48, 'shadow camera right covers east shops beyond Health & Glow (+35.5m)');
    assert.strictEqual(cam.top, 40, 'shadow camera top covers building heights up to 16m and dusk projection');
    assert.strictEqual(cam.bottom, -30, 'shadow camera bottom covers ground shadow depth');
    assert.ok(cam.near <= 2, 'shadow camera near allows shallow dusk shadows without near clipping');
    assert.ok(cam.far >= 100, 'shadow camera far prevents far clipping across 80m road diagonal');
  });

  it('2. Tribal Brew Cafe structural shell and features cast & receive shadows', () => {
    const ctx = createSceneWithShops();
    const shopGroup = ctx.shopGroup;

    let hasCastShadowMesh = false;
    let hasReceiveShadowMesh = false;
    shopGroup.traverse((o) => {
      if (o.isMesh || o.isInstancedMesh) {
        if (o.castShadow) hasCastShadowMesh = true;
        if (o.receiveShadow) hasReceiveShadowMesh = true;
      }
    });

    assert.ok(hasCastShadowMesh, 'Tribal Brew Cafe has meshes casting shadow');
    assert.ok(hasReceiveShadowMesh, 'Tribal Brew Cafe has meshes receiving shadow');
  });

  it('3. Every cafe-side shop building has castShadow and receiveShadow enabled', () => {
    const ctx = createSceneWithShops();

    const expectedXLocations = [-35.0, -25.4, -16.2, -10.2, -6.3, 9.8, 20.8, 30.8];

    const cafeSideCastMeshes = [];
    ctx.cityGroup.traverse((o) => {
      if ((o.isMesh || o.isInstancedMesh) && o.castShadow) {
        const wp = new THREE.Vector3();
        o.getWorldPosition(wp);
        if (wp.z < 2.0 && Math.abs(wp.x) < 42) {
          cafeSideCastMeshes.push({ pos: wp, name: o.name });
        }
      }
    });

    expectedXLocations.forEach((expX) => {
      const found = cafeSideCastMeshes.some((m) => Math.abs(m.pos.x - expX) < 4.5);
      assert.ok(found, `Found shadow-casting mesh for shop near X = ${expX}`);
    });
  });

  it('4. Shadow frustum completely bounds all shops across all times of day', () => {
    const ctx = createSceneWithShops();
    const sun = ctx.sunLight;
    const cam = sun.shadow.camera;

    const shops = [
      { name: 'Corner House', minX: -39.7, maxX: -30.3, minY: 0, maxY: 15.0, minZ: -6.5, maxZ: 1.5 },
      { name: 'Caramel Hotels', minX: -29.9, maxX: -20.9, minY: 0, maxY: 15.0, minZ: -6.5, maxZ: 1.5 },
      { name: 'Chung Wah', minX: -20.5, maxX: -11.9, minY: 0, maxY: 14.5, minZ: -6.0, maxZ: 1.5 },
      { name: 'Small Stall', minX: -11.7, maxX: -8.7, minY: 0, maxY: 3.5, minZ: -4.5, maxZ: 1.5 },
      { name: 'Smoky Docky', minX: -8.6, maxX: -4.0, minY: 0, maxY: 3.5, minZ: -4.5, maxZ: 1.5 },
      { name: 'Cafe', minX: -3.7, maxX: 3.7, minY: 0, maxY: 4.0, minZ: -5.0, maxZ: 1.5 },
      { name: 'Closed Stalls', minX: 4.2, maxX: 15.6, minY: 0, maxY: 3.5, minZ: -4.5, maxZ: 1.5 },
      { name: 'SV Complex', minX: 16.0, maxX: 25.6, minY: 0, maxY: 16.0, minZ: -6.5, maxZ: 1.5 },
      { name: 'Health & Glow', minX: 26.1, maxX: 35.5, minY: 0, maxY: 15.5, minZ: -6.5, maxZ: 1.5 }
    ];

    [6.5, 12.0, 18.2, 21.0].forEach((hour) => {
      ctx.setTimeOfDay(hour);
      ctx.scene.updateMatrixWorld(true);
      sun.shadow.updateMatrices(sun);
      const viewMatrix = new THREE.Matrix4().copy(cam.matrixWorldInverse);

      shops.forEach((s) => {
        const corners = [
          new THREE.Vector3(s.minX, s.minY, s.minZ),
          new THREE.Vector3(s.maxX, s.maxY, s.maxZ)
        ];
        corners.forEach((p) => {
          p.applyMatrix4(viewMatrix);
          assert.ok(p.x >= cam.left - 2 && p.x <= cam.right + 2, `${s.name} X within shadow camera at hour ${hour}`);
          assert.ok(p.y >= cam.bottom - 2 && p.y <= cam.top + 2, `${s.name} Y within shadow camera at hour ${hour}`);
          assert.ok(-p.z >= cam.near && -p.z <= cam.far + 2, `${s.name} depth within shadow camera at hour ${hour}`);
        });
      });
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Walk Mode Road Reflection Filtering
// ─────────────────────────────────────────────────────────────────────────────
describe('Walk Mode Road Reflection Filtering', () => {
  test('setupCity initializes roadUniforms with uWalkMode = 0.0 in Orbit mode', () => {
    const ctx = createMockContext();
    setupCity(ctx);

    assert.ok(ctx.roadMat, 'ctx.roadMat should be defined');
    assert.ok(ctx.roadUniforms, 'ctx.roadUniforms should be defined');
    assert.strictEqual(ctx.roadUniforms.uWalkMode.value, 0.0, 'Initial uWalkMode should be 0.0 in orbit mode');
    assert.strictEqual(ctx.roadMat.envMapIntensity, 0.06, 'Initial envMapIntensity should be 0.06 in orbit mode');
  });

  test('roadMat shader hooks correctly into lights_fragment to preserve point lights specular and zero sky/sun specular in walk mode', () => {
    const ctx = createMockContext();
    setupCity(ctx);

    const dummyShader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader
    };

    ctx.roadMat.onBeforeCompile(dummyShader);

    assert.ok(dummyShader.uniforms.uWalkMode, 'uWalkMode uniform attached to shader');
    assert.ok(dummyShader.uniforms.uSunReflection, 'uSunReflection uniform attached to shader');
    assert.ok(dummyShader.fragmentShader.includes('pointLightsOnlySpecular'), 'pointLightsOnlySpecular captured in fragment shader');
    assert.ok(dummyShader.fragmentShader.includes('reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(0.0), uWalkMode)'), 'sky reflection zeroed in walk mode');
    assert.ok(dummyShader.fragmentShader.includes('reflectedLight.directSpecular = mix(reflectedLight.directSpecular, pointLightsOnlySpecular, uWalkMode)'), 'sun reflection removed, keeping only point lights');
    assert.ok(dummyShader.fragmentShader.includes('uSunReflection <= 0.001'), 'zeroes sun specular in daytime and night');
    assert.ok(dummyShader.fragmentShader.includes('sunSpec *= min(1.0, uSunReflection / max(sunSpecLum, 0.0001))'), 'clamps sun specular at sunset to uSunReflection');
    assert.ok(dummyShader.fragmentShader.includes('skyReflFactor = (uSunReflection > 0.001) ? min(1.0, uSunReflection * 3.5) : 0.0'), 'attenuates indirect sky specular at sunset and zeroes in day');
  });

  test('entering Walk mode sets uWalkMode to 1.0 and envMapIntensity to 0.0; exiting restores orbit properties', () => {
    const ctx = createMockContext();
    setupCity(ctx);
    const player = setupPlayer(ctx);

    assert.strictEqual(player.getMode(), 'orbit');
    assert.strictEqual(ctx.roadUniforms.uWalkMode.value, 0.0);
    assert.strictEqual(ctx.roadMat.envMapIntensity, 0.06);

    player.startWalkMode();
    assert.strictEqual(ctx.isWalkMode, true);
    assert.strictEqual(ctx.roadUniforms.uWalkMode.value, 1.0, 'uWalkMode must be 1.0 in walk mode');
    assert.strictEqual(ctx.roadMat.envMapIntensity, 0.0, 'envMapIntensity must be 0.0 in walk mode (no sky reflection)');
    assert.strictEqual(ctx.roadMat.metalness, 0.0, 'metalness must be 0.0 in walk mode');

    ctx.updaters.forEach((fn) => fn(1.5));
    assert.strictEqual(player.getMode(), 'walk');

    player.startOrbitMode();
    assert.strictEqual(ctx.isWalkMode, false);
    assert.strictEqual(ctx.roadUniforms.uWalkMode.value, 0.0, 'uWalkMode must be restored to 0.0 in orbit mode');
    assert.strictEqual(ctx.roadMat.envMapIntensity, 0.06, 'envMapIntensity must be restored to 0.06 in orbit mode');
    assert.strictEqual(ctx.roadMat.metalness, 0.04, 'metalness must be restored to 0.04 in orbit mode');
  });

  test('Time-of-day sun reflection on road: strictly 0.0 in day time, dawn, and night; dialed down to very low (0.020) at sunset', () => {
    const ctx = createMockContext();
    setupLights(ctx);
    setupSky(ctx);
    setupCity(ctx);
    const tod = setupTimeOfDay(ctx);

    assert.strictEqual(ctx.sunReflection, 0.020, 'Initial sunReflection at 18.2h dusk is 0.020');
    assert.strictEqual(ctx.roadUniforms.uSunReflection.value, 0.020, 'Initial road uniform uSunReflection is 0.020 at sunset');

    tod.setHour(12.0);
    assert.strictEqual(ctx.sunReflection, 0.0, 'Daytime noon sunReflection must be 0.0');
    assert.strictEqual(ctx.roadUniforms.uSunReflection.value, 0.0, 'Daytime road uniform uSunReflection must be 0.0 (no reflection in day time)');

    tod.setHour(6.2);
    assert.strictEqual(ctx.sunReflection, 0.0, 'Dawn sunReflection must be 0.0');
    assert.strictEqual(ctx.roadUniforms.uSunReflection.value, 0.0, 'Dawn road uniform uSunReflection must be 0.0');

    tod.setHour(21.5);
    assert.strictEqual(ctx.sunReflection, 0.0, 'Night sunReflection must be 0.0');
    assert.strictEqual(ctx.roadUniforms.uSunReflection.value, 0.0, 'Night road uniform uSunReflection must be 0.0');

    tod.setHour(18.2);
    assert.strictEqual(ctx.sunReflection, 0.020, 'Sunset dusk sunReflection must be 0.020 (very low, glare-free)');
    assert.strictEqual(ctx.roadUniforms.uSunReflection.value, 0.020, 'Sunset road uniform uSunReflection must be 0.020');
  });
});
