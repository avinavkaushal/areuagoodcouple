import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { clampLook, DEFAULT_HEAD_LIMITS, DEFAULT_EYE_LIMITS } from '../src/components/world/clampLook.js';

function mockCanvas() {
  const noop = () => ({ appendChild: noop, removeChild: noop });
  return {
    width: 256,
    height: 256,
    style: {},
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    setAttribute: noop,
    removeAttribute: noop,
    appendChild: noop,
    removeChild: noop,
    remove: noop,
    addEventListener: noop,
    removeEventListener: noop,
    get ownerDocument() {
      return globalThis.document;
    },
    getContext: () => ({
      fillRect: noop, fill: noop, stroke: noop, beginPath: noop, moveTo: noop, lineTo: noop,
      arc: noop, ellipse: noop, closePath: noop, strokeRect: noop, clearRect: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
      createLinearGradient: () => ({ addColorStop: noop }),
      fillText: noop, measureText: () => ({ width: 50 }), save: noop, restore: noop,
      rotate: noop, translate: noop, setTransform: noop,
      getImageData: () => ({ data: new Uint8Array([45, 45, 47, 255]) })
    })
  };
}

const noop = () => ({ appendChild: noop, removeChild: noop });
if (!globalThis.window) {
  globalThis.window = { addEventListener: noop, removeEventListener: noop, location: { search: '' } };
}
if (!globalThis.document) {
  globalThis.document = {
    createElement: () => mockCanvas(),
    head: { appendChild: noop, removeChild: noop },
    body: { appendChild: noop, removeChild: noop },
    addEventListener: noop,
    removeEventListener: noop
  };
} else {
  if (!globalThis.document.head) globalThis.document.head = { appendChild: noop, removeChild: noop };
  if (!globalThis.document.body) globalThis.document.body = { appendChild: noop, removeChild: noop };
  if (!globalThis.document.addEventListener) globalThis.document.addEventListener = noop;
  if (!globalThis.document.removeEventListener) globalThis.document.removeEventListener = noop;
}

function makeCtx() {
  const scene = new THREE.Scene();
  const updaters = [];
  const disposers = [];
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(60, 3, 60);
  const controls = { target: new THREE.Vector3(), update: () => {}, enabled: true, dispose: () => {} };
  return {
    scene,
    updaters,
    disposers,
    colliders: [],
    qualityLevel: 3,
    qualityListeners: [],
    player: { position: new THREE.Vector3(60, 1.6, 60) },
    camera,
    controls,
    renderer: { domElement: globalThis.document.createElement('canvas') },
    addUpdater: (fn) => updaters.push(fn),
    addDisposer: (fn) => disposers.push(fn),
    addCircleCollider: (x, z, r) => {
      const c = { type: 'circle', x, z, r };
      return c;
    }
  };
}

const finite = (v) => Number.isFinite(v);

function lowestY(a) {
  const sm = a.built.mesh;
  a.group.updateMatrixWorld(true);
  const src = sm.geometry.attributes.position;
  const v = new THREE.Vector3();
  let lo = Infinity;
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i);
    sm.applyBoneTransform(i, v);
    v.applyMatrix4(sm.matrixWorld);
    lo = Math.min(lo, v.y);
  }
  return lo - a.group.position.y;
}

describe('3D Characters & Couple Building', () => {
  test('setupCharacters builds couple + barista, animates without NaN, disposes', async () => {
    const { setupCharacters } = await import('../src/components/world/characters.js');

    const scene = new THREE.Scene();
    const shopGroup = new THREE.Group();
    scene.add(shopGroup);
    const oldBarista = new THREE.Group();
    oldBarista.name = 'barista';
    oldBarista.position.set(-1.95, 0, 0.15);
    oldBarista.rotation.y = -Math.PI / 2;
    shopGroup.add(oldBarista);

    const updaters = [];
    const disposers = [];
    const ctx = {
      scene,
      addUpdater: (fn) => updaters.push(fn),
      addDisposer: (fn) => disposers.push(fn),
      addCircleCollider: () => {}
    };

    const res = setupCharacters(ctx);
    for (const k of ['girl', 'boy']) {
      assert.ok(res[k].pGroup, `${k}.pGroup`);
      assert.ok(res[k].headGroup, `${k}.headGroup`);
      assert.ok(res[k].rightArmPivot, `${k}.rightArmPivot`);
      assert.equal(res[k].eyeGroups.length, 1);
    }
    assert.ok(res.boy.heldBlock, 'boy holds the 5th block');
    assert.equal(res.girl.heldBlock, null);
    assert.ok(res.barista, 'barista replaced');
    assert.ok(!scene.getObjectByName('barista'), 'old placeholder removed');
    assert.equal(typeof res.createDetailedSeatedPerson, 'function');

    // draw call budget: couple should stay small
    let meshes = 0;
    res.girl.pGroup.traverse((o) => o.isMesh && meshes++);
    res.boy.pGroup.traverse((o) => o.isMesh && meshes++);
    assert.ok(meshes <= 60, `couple meshes ${meshes}`);

    // run 20 seconds of animation: blink, dart, laugh, breathing
    for (let t = 0; t < 20; t += 1 / 30) updaters.forEach((u) => u(1 / 30, t));
    for (const p of [res.girl, res.boy, res.barista]) {
      for (const v of [p.headGroup.rotation.x, p.headGroup.rotation.y, p.chestGroup.scale.y, p.eyeGroups[0].scale.y]) {
        assert.ok(Number.isFinite(v));
      }
      assert.ok(p.eyeGroups[0].scale.y > 0 && p.eyeGroups[0].scale.y <= 1.0001);
    }

    disposers.forEach((d) => d());
    disposers.forEach((d) => d());
  });
});

describe('clampLook Anatomical Angle Limiter', () => {
  const DEG2RAD = Math.PI / 180;

  test('Target directly forward produces zero yaw and pitch', () => {
    const res = clampLook({ x: 0, y: 0, z: 1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(res.isWithinLimit, true);
    assert.strictEqual(res.yaw, 0);
    assert.strictEqual(res.pitch, 0);
  });

  test('Target behind (+Z forward, target at -Z): yaw clamped to +-65 degrees, never spins backwards', () => {
    const resBehind = clampLook({ x: 0.01, y: 0, z: -1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(resBehind.isWithinLimit, false);
    assert.ok(resBehind.yaw <= 65 * DEG2RAD + 1e-6);
    assert.ok(resBehind.yaw >= -65 * DEG2RAD - 1e-6);
    assert.ok(Math.abs(resBehind.rawYaw) > 100 * DEG2RAD, 'Raw angle indicates behind');

    const resBehindLeft = clampLook({ x: -1, y: 0, z: -1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(resBehindLeft.isWithinLimit, false);
    assert.ok(Math.abs(resBehindLeft.yaw - (-65 * DEG2RAD)) < 1e-6);

    const resBehindRight = clampLook({ x: 1, y: 0, z: -1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(resBehindRight.isWithinLimit, false);
    assert.ok(Math.abs(resBehindRight.yaw - (65 * DEG2RAD)) < 1e-6);
  });

  test('Target above (+Y): pitch clamped to maxPitchUp (-25 degrees)', () => {
    const res = clampLook({ x: 0, y: 10, z: 1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(res.isWithinLimit, false);
    assert.ok(Math.abs(res.pitch - (-25 * DEG2RAD)) < 1e-6, `Clamped pitch: ${res.pitch}`);
    assert.ok(res.pitch >= -25 * DEG2RAD);
  });

  test('Target below (-Y): pitch clamped to maxPitchDown (+35 degrees)', () => {
    const res = clampLook({ x: 0, y: -10, z: 1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(res.isWithinLimit, false);
    assert.ok(Math.abs(res.pitch - (35 * DEG2RAD)) < 1e-6, `Clamped pitch: ${res.pitch}`);
    assert.ok(res.pitch <= 35 * DEG2RAD);
  });

  test('Target extreme left (-X): yaw clamped to minYaw (-65 degrees)', () => {
    const res = clampLook({ x: -10, y: 0, z: 1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(res.isWithinLimit, false);
    assert.ok(Math.abs(res.yaw - (-65 * DEG2RAD)) < 1e-6, `Clamped yaw: ${res.yaw}`);
  });

  test('Target extreme right (+X): yaw clamped to maxYaw (+65 degrees)', () => {
    const res = clampLook({ x: 10, y: 0, z: 1 }, DEFAULT_HEAD_LIMITS, 'z');
    assert.strictEqual(res.isWithinLimit, false);
    assert.ok(Math.abs(res.yaw - (65 * DEG2RAD)) < 1e-6, `Clamped yaw: ${res.yaw}`);
  });

  test('Supports forwardAxis = "x" (for Cat B and Stray Dog models)', () => {
    const resFwd = clampLook({ x: 1, y: 0, z: 0 }, DEFAULT_HEAD_LIMITS, 'x');
    assert.strictEqual(resFwd.isWithinLimit, true);
    assert.strictEqual(resFwd.yaw, 0);

    const resBehind = clampLook({ x: -1, y: 0, z: 0.1 }, DEFAULT_HEAD_LIMITS, 'x');
    assert.strictEqual(resBehind.isWithinLimit, false);
    assert.ok(resBehind.yaw <= 65 * DEG2RAD + 1e-6);
    assert.ok(resBehind.yaw >= -65 * DEG2RAD - 1e-6);
  });

  test('Eye limits clamp to +-20 degrees and +-15 degrees pitch', () => {
    const res = clampLook({ x: 5, y: -5, z: 1 }, DEFAULT_EYE_LIMITS, 'z');
    assert.ok(res.yaw <= 20 * DEG2RAD + 1e-6);
    assert.ok(res.pitch <= 15 * DEG2RAD + 1e-6);
  });
});

describe('3D Animals Building & Behaviors', () => {
  test('setupAnimals builds skinned animals with a compatible API', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    const res = setupAnimals(ctx);

    assert.equal(res.cats.length, 2);
    assert.equal(res.dogs.length, 1);
    assert.equal(res.pigeons.length, 2);
    assert.equal(ctx.animals.getCount(), 3);

    for (const a of [...res.cats, ...res.dogs, ...res.pigeons]) {
      let skinned = 0;
      a.group.traverse((o) => o.isSkinnedMesh && skinned++);
      assert.equal(skinned, 1, `${a.id} skinned meshes`);
      assert.ok(a.built.skeleton.bones.length >= 6);
    }
    for (const c of res.cats) {
      assert.equal(c.tailSegments.length, 5);
      assert.equal(c.eyelids.length, 2);
      assert.equal(c.earPivots.length, 2);
      assert.ok(c.headPivot);
      assert.ok(c.legs.frontLeft && c.legs.rearRight);
    }
    assert.equal(res.dogs[0].tailSegments.length, 5);
    assert.ok(res.dogs[0].group.userData.interactive);
    assert.ok(res.dogs[0].group.userData.boundingSphere);
    for (const d of ctx.disposers) d();
    for (const d of ctx.disposers) d();
  });

  test('animals survive a long fuzz run (player walking around) without NaN', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    setupAnimals(ctx);
    const animals = ctx.animals.getAnimals();
    const sounds = [];
    ctx.animals.onSound = (name) => sounds.push(name);

    let t = 0;
    for (let i = 0; i < 60 * 240; i++) {
      const dt = 1 / 30;
      t += dt;
      const ang = t * 0.15;
      ctx.player.position.set(Math.sin(ang) * 6 - 0.5, 1.6, 3.3 + Math.cos(ang * 1.7) * 3);
      if (i % 600 === 300) ctx.animals.pet('catB');
      if (i % 900 === 450) ctx.animals.call('strayDog');
      if (i % 1100 === 700) ctx.animals.pet('catA');
      ctx.updaters.forEach((u) => u(dt, t));
      if (i % 50 === 0) {
        for (const a of animals) {
          assert.ok(finite(a.x) && finite(a.z), `${a.id} position`);
          for (const b of a.bones) {
            assert.ok(finite(b.rotation.x) && finite(b.rotation.y) && finite(b.rotation.z), `${a.id}.${b.name} rotation`);
          }
          for (const lid of a.eyelids) assert.ok(lid.scale.y > 0 && lid.scale.y <= 1.0001);
        }
        const catB = ctx.animals.get('catB');
        assert.ok(catB.x > -3 && catB.x < 8, `catB x ${catB.x}`);
        const dog = ctx.animals.get('strayDog');
        assert.ok(Math.hypot(dog.x - dog.startX, dog.z - dog.startZ) < 6, 'dog stays near home');
      }
    }
    assert.ok(sounds.includes('purr') && sounds.includes('bark'), 'sound hooks fire');
    for (const d of ctx.disposers) d();
  });

  test('quality levels hide and show animals and their colliders', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    const res = setupAnimals(ctx);
    res.applyQuality(0);
    assert.equal(ctx.animals.getCount(), 2);
    res.applyQuality(3);
    assert.equal(ctx.animals.getCount(), 3);
    for (const d of ctx.disposers) d();
  });

  test('cat B extends and stretches hind limbs while walking instead of staying bent', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    const res = setupAnimals(ctx);
    const catB = res.cats[1];
    const hShinL = catB.bones.find((x) => x.name === 'hShinL');
    const hThighL = catB.bones.find((x) => x.name === 'hThighL');

    let minShinRot = 0;
    let maxThighRot = -999;
    for (let i = 0; i < 90; i++) {
      ctx.updaters.forEach((u) => u(1 / 30, i / 30));
      if (hShinL.rotation.x < minShinRot) minShinRot = hShinL.rotation.x;
      if (hThighL.rotation.x > maxThighRot) maxThighRot = hThighL.rotation.x;
    }
    assert.ok(minShinRot < -0.5, `hShin extends (opens knee) during walk push-off, got ${minShinRot}`);
    assert.ok(maxThighRot > 0.35, `hThigh reaches backward during pushoff, got ${maxThighRot}`);
    for (const d of ctx.disposers) d();
  });

  test('cat A is oriented toward the couple and customer entryway (+X, +Z)', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    const res = setupAnimals(ctx);
    const catA = res.cats[0];
    assert.ok(catA.group.rotation.y > 0, 'Cat A rotated positively toward customer entrance/couple');
    assert.ok(Math.sin(catA.heading) > 0, 'Heading points toward +X (couple side)');
    assert.ok(Math.cos(catA.heading) > 0, 'Heading points toward +Z (customer entrance)');
    assert.strictEqual(catA.shadow.rotation.z, catA.heading, 'Shadow rotation matches heading');
    for (const d of ctx.disposers) d();
  });

  test('animal colliders move dynamically in ctx.colliders and resolve collisions at new positions', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    setupAnimals(ctx);
    const catB = ctx.animals.get('catB');
    const initialX = catB.x;
    const initialColX = catB.collider.x;
    assert.strictEqual(initialColX, initialX, 'Initial collider matches animal position');

    const entryInCtx = ctx.colliders.find((c) => c === catB.collider);
    assert.ok(entryInCtx, 'catB.collider is the exact object reference in ctx.colliders');

    for (let i = 0; i < 60; i++) {
      ctx.updaters.forEach((u) => u(1 / 30, i / 30));
    }

    assert.notStrictEqual(catB.x, initialX, 'Cat B has moved along its lane');
    assert.strictEqual(catB.collider.x, catB.x, 'Collider x moved with Cat B');
    assert.strictEqual(entryInCtx.x, catB.x, 'ctx.colliders entry moved with Cat B');
    assert.strictEqual(entryInCtx.z, catB.z, 'ctx.colliders entry z moved with Cat B');

    const rSum = catB.collider.r + 0.3;
    const distNew = Math.hypot(catB.x - entryInCtx.x, catB.z - entryInCtx.z);
    assert.ok(distNew < rSum, 'New position intersects moved collider');
    const distOld = Math.hypot(initialX - entryInCtx.x, 3.35 - entryInCtx.z);
    assert.ok(distOld > rSum, 'Old spawn position is now clear of the moved collider');

    for (const d of ctx.disposers) d();
  });

  test('player in walk mode collides with animal at its updated dynamic position', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const { setupPlayer } = await import('../src/components/world/player.js');
    const ctx = makeCtx();
    ctx.root = mockCanvas();
    const player = setupPlayer(ctx);
    setupAnimals(ctx);
    const catB = ctx.animals.get('catB');

    for (let i = 0; i < 40; i++) {
      ctx.updaters.forEach((u) => u(1 / 30, i / 30));
    }

    player.startWalkMode();
    ctx.camera.position.set(catB.x, 1.65, catB.z + 0.35);
    ctx.updaters.forEach((u) => u(1 / 30, 2.0));
    assert.ok(ctx.camera.position.z >= catB.z + 0.51, `Player pushed out by dynamic animal collider, got Z=${ctx.camera.position.z}`);
    for (const d of ctx.disposers) d();
  });

  test('both pigeons have feet world y within 5 mm of the wire at that x', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const { wireYAt } = await import('../src/components/world/dressing.js');
    const ctx = makeCtx();
    const res = setupAnimals(ctx);
    const pigeons = res.pigeons;
    assert.equal(pigeons.length, 2, 'Two wire pigeons created');
    for (const p of pigeons) {
      const wireY = wireYAt(p.x);
      const feetY = p.group.position.y - 0.077;
      const diffMm = Math.abs(feetY - wireY) * 1000;
      assert.ok(diffMm <= 5.0, `Pigeon at x=${p.x} feet Y (${feetY.toFixed(4)}) is within 5mm of wire (${wireY.toFixed(4)}), diff was ${diffMm.toFixed(2)} mm`);
    }
    for (const d of ctx.disposers) d();
  });

  test('calling dog.call() triggers bark audio and barking state', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    let barksPlayed = 0;
    ctx.audio = {
      playBark: () => {
        barksPlayed++;
      }
    };
    setupAnimals(ctx);
    const dog = ctx.animals.get('strayDog');
    assert.ok(dog, 'strayDog found');
    const res = ctx.animals.call('strayDog');
    assert.strictEqual(res, true, 'call() returned true');
    assert.strictEqual(dog.state, 'bark', 'dog state transitioned to bark');
    assert.ok(barksPlayed >= 1, 'bark sound fired via ctx.audio.playBark');
    for (const d of ctx.disposers) d();
  });

  test('every pose keeps the body on the ground (no floating or sinking)', async () => {
    const { setupAnimals } = await import('../src/components/world/animals.js');
    const ctx = makeCtx();
    setupAnimals(ctx);
    const cases = [
      ['catA', ['loaf', 'groom', 'sleep']],
      ['catB', ['stop', 'sit', 'lick_paw', 'stand', 'walk']],
      ['strayDog', ['sleep', 'lie_down', 'sniff', 'wake', 'stand', 'alert', 'walk']]
    ];
    let t = 0;
    for (const [id, states] of cases) {
      const a = ctx.animals.get(id);
      for (const s of states) {
        a.state = s;
        a.stateTime = s === 'lie_down' ? 1.2 : 0;
        a.stateDur = 999;
        a.idlePitch = 0;
        a.idleYaw = 0;
        for (let i = 0; i < 120; i++) {
          t += 1 / 30;
          ctx.updaters.forEach((u) => u(1 / 30, t));
        }
        const lo = lowestY(a);
        console.log(`[Ground Test] ${id}/${s} lowest y: ${lo.toFixed(4)}`);
        assert.ok(lo >= -0.025 && lo <= 0.025, `${id}/${s} lowest y ${lo.toFixed(4)} is outside +-0.025m`);
      }
    }
  });
});
