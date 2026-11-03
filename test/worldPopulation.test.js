import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { setupDressing } from '../src/components/world/dressing.js';
import { setupTraffic } from '../src/components/world/traffic.js';
import { setupPedestrians } from '../src/components/world/pedestrians.js';
import { setupAnimals } from '../src/components/world/animals.js';
import { setupCity } from '../src/components/world/city.js';

describe('World Population Modules (Dressing, Traffic, Pedestrians, Animals)', () => {
  let origDocument, origWindow;
  let ctx;

  beforeEach(() => {
    origDocument = globalThis.document;
    origWindow = globalThis.window;

    globalThis.window = {
      innerWidth: 1920,
      innerHeight: 1080,
      devicePixelRatio: 1,
      location: { search: '' }
    };

    globalThis.document = {
      createElement: (tag) => {
        if (tag === 'canvas') {
          const dummyCtx = new Proxy(
            {
              width: 256,
              height: 256,
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1
            },
            {
              get(target, prop) {
                if (prop in target) return target[prop];
                if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
                  return () => ({ addColorStop() {} });
                }
                if (prop === 'measureText') {
                  return () => ({ width: 100 });
                }
                return () => {};
              }
            }
          );
          return {
            width: 256,
            height: 256,
            getContext: () => dummyCtx
          };
        }
        return { style: {} };
      }
    };

    const scene = new THREE.Scene();
    const updaters = [];
    const disposers = [];
    const colliders = [];
    const qualityListeners = [];

    ctx = {
      THREE,
      scene,
      updaters,
      disposers,
      colliders,
      qualityListeners,
      qualityLevel: 3,
      emissiveMaterials: [],
      player: {
        position: new THREE.Vector3(1.5, 1.65, 4.0),
        radius: 0.3
      },
      addUpdater(fn) {
        updaters.push(fn);
      },
      addDisposer(fn) {
        disposers.push(fn);
      },
      addBoxCollider(boundsOrObject, extra = {}) {
        const entry = { type: 'box', ...boundsOrObject, ...extra };
        colliders.push(entry);
        return entry;
      },
      addCircleCollider(x, z, r, extra = {}) {
        const entry = { type: 'circle', x, z, r, ...extra };
        colliders.push(entry);
        return entry;
      }
    };
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  // 1. DRESSING MODULE TESTS
  test('setupDressing: creates props, registers colliders, keeps entrance & crossing clear', () => {
    const res = setupDressing(ctx);
    assert.ok(res.dressingGroup, 'creates dressingGroup');
    assert.ok(ctx.scene.children.includes(res.dressingGroup), 'dressingGroup added to scene');
    assert.ok(ctx.colliders.length >= 15, `registered ${ctx.colliders.length} colliders`);

    // Verify shop entrance is kept clear of colliders (X in [0.8, 2.2], Z in [2.4, 4.0])
    ctx.colliders.forEach((c) => {
      if (c.type === 'box') {
        const overlapsEntrance =
          c.maxX > 0.8 && c.minX < 2.2 && c.maxZ > 2.4 && c.minZ < 4.0;
        assert.ok(!overlapsEntrance, `Box collider overlaps shop entrance: [${c.minX}, ${c.maxX}]`);
      } else if (c.type === 'circle') {
        const insideEntrance = c.x > 0.8 && c.x < 2.2 && c.z > 2.4 && c.z < 4.0;
        assert.ok(!insideEntrance, `Circle collider inside shop entrance: (${c.x}, ${c.z})`);
      }
    });

    // Verify zebra crossing is kept clear (X in [13.7, 16.3], Z in [2.8, 27.0])
    ctx.colliders.forEach((c) => {
      if (c.type === 'box') {
        const overlapsZebra =
          c.maxX > 13.7 && c.minX < 16.3 && c.maxZ > 2.8 && c.minZ < 27.0;
        assert.ok(!overlapsZebra, `Box collider overlaps zebra crossing: [${c.minX}, ${c.maxX}]`);
      } else if (c.type === 'circle') {
        const insideZebra = c.x > 13.7 && c.x < 16.3 && c.z > 2.8 && c.z < 27.0;
        assert.ok(!insideZebra, `Circle collider inside zebra crossing: (${c.x}, ${c.z})`);
      }
    });

    // Verify upgraded parked cars (2 sculpted cars) and parked motorcycles (6 bikes)
    const parkedCars = [];
    const parkedMotos = [];
    res.dressingGroup.traverse((o) => {
      if (o.name === 'parkedCar') parkedCars.push(o);
      if (o.name === 'parkedMotorcycle') parkedMotos.push(o);
    });
    assert.strictEqual(parkedCars.length, 2, '2 parked cars placed along curb');
    assert.strictEqual(parkedMotos.length, 6, '6 parked motorcycles placed along street');

    // Parked car features full sculpted vehicle materials (paint, glass, chrome, dark metal, plates, lights, tires)
    const car1 = parkedCars[0];
    assert.strictEqual(car1.children.length, 8, 'Parked car has 8 merged material meshes');
    const carMatTypes = new Set(car1.children.map((c) => c.material.type));
    assert.ok(carMatTypes.has('MeshStandardMaterial'), 'Car has standard materials');

    // Parked motorcycle features full bike materials (tank paint, chrome forks/muffler, dark metal frame/fins, glass, plate, lights, tires)
    const moto1 = parkedMotos[0];
    assert.strictEqual(moto1.children.length, 8, 'Parked motorcycle has 8 merged material meshes');

    // Verify car license plates are proud of bumpers (not recessed/covered)
    const carPlateMesh = car1.children.find((c) => c.material && c.material.map && c.material.map.isCanvasTexture);
    assert.ok(carPlateMesh, 'Car has license plate mesh');
    carPlateMesh.geometry.computeBoundingBox();
    const carPlateBB = carPlateMesh.geometry.boundingBox;
    assert.ok(carPlateBB.min.x <= -1.86, `Car rear plate is proud of bumper: ${carPlateBB.min.x} <= -1.86`);
    assert.ok(carPlateBB.max.x >= 1.86, `Car front plate is proud of bumper: ${carPlateBB.max.x} >= 1.86`);

    // Verify motorcycle rear plate is mounted on tail bracket behind rear tire (tire edge is x = -0.95)
    const motoPlateMesh = moto1.children.find((c) => c.material && c.material.map && c.material.map.isCanvasTexture);
    assert.ok(motoPlateMesh, 'Motorcycle has license plate mesh');
    assert.ok(motoPlateMesh.position.x <= -1.02, `Motorcycle rear plate extends behind rear tire: ${motoPlateMesh.position.x} <= -1.02`);

    // Quality scaling: Level 0 scales down instances without throwing
    res.applyQuality(0);
    assert.strictEqual(parkedCars[0].visible, true, 'Q0 parked car remains visible at quality 0');
    assert.strictEqual(parkedCars[1].visible, false, 'Q2 parked car hidden at quality 0');
    res.applyQuality(2);
    assert.strictEqual(parkedCars[1].visible, true, 'Q2 parked car visible at quality 2');
    res.applyQuality(3);

    // Full disposal
    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.colliders.length, 0, 'colliders cleared on disposal');
    assert.ok(!ctx.scene.children.includes(res.dressingGroup), 'dressingGroup removed on disposal');
  });

  // 2. TRAFFIC MODULE TESTS
  test('setupTraffic: creates moving vehicles, left-hand traffic, wraps at +-110, yields for zebra crossing', () => {
    const res = setupTraffic(ctx);
    assert.ok(ctx.traffic, 'ctx.traffic exposed');
    assert.ok(typeof ctx.traffic.honk === 'function', 'honk function exposed');
    assert.ok(ctx.scene.children.includes(res.trafficGroup), 'trafficGroup added to scene');

    const vehicles = ctx.traffic.getVehicles();
    assert.ok(vehicles.length >= 4, `fleet has ${vehicles.length} vehicles`);

    // Verify Left-Hand Traffic:
    // Near lanes (Z < 14.5) must travel in +X (direction === 1)
    // Far lanes (Z > 14.5) must travel in -X (direction === -1)
    vehicles.forEach((v) => {
      if (v.z < 14.5) {
        assert.strictEqual(v.direction, 1, `Near lane vehicle ${v.index} travels in +X`);
      } else {
        assert.strictEqual(v.direction, -1, `Far lane vehicle ${v.index} travels in -X`);
      }
      assert.ok(v.baseSpeed >= 6.0 && v.baseSpeed <= 12.0, `Speed within 6-12 m/s: ${v.baseSpeed}`);
    });

    // Simulate 1.0 second of simulation (updater index 0)
    const initX = vehicles[0].x;
    ctx.updaters[0](0.1, 0.1);
    ctx.updaters[0](0.1, 0.2); // triggers 5 Hz AI loop
    assert.ok(vehicles[0].x > initX, 'Vehicle moves forward in +X');

    // Test Wrap at +-110m
    vehicles[0].x = 112;
    ctx.updaters[0](0.016, 0.3);
    assert.ok(vehicles[0].x <= -109, `Vehicle wraps to -110m: ${vehicles[0].x}`);

    // Test Zebra Crossing Yield
    // Place vehicle 0 approaching crossing from left: x = 5, zebra at 15.0
    vehicles[0].x = 5.0;
    vehicles[0].direction = 1;
    vehicles[0].currentSpeed = 8.0;
    ctx.isPedestrianOnCrossing = true;

    // Run 5 Hz AI cycle
    ctx.updaters[0](0.25, 0.55);
    assert.strictEqual(vehicles[0].targetSpeed, 0, 'Vehicle target speed drops to 0 for occupied zebra crossing');

    // Step simulation to verify deceleration
    for (let s = 0; s < 10; s++) {
      ctx.updaters[0](0.03, 0.6 + s * 0.03);
    }
    assert.ok(vehicles[0].currentSpeed < 4.0, 'Vehicle decelerates smoothly');

    // Pedestrian clears crossing: vehicle resumes speed
    ctx.isPedestrianOnCrossing = false;
    ctx.updaters[0](0.25, 1.0);
    assert.strictEqual(vehicles[0].targetSpeed, vehicles[0].baseSpeed, 'Vehicle resumes base speed after pedestrian clears');

    // Test Footpath Pedestrian detection at Zebra Crossing
    // When a pedestrian is on the footpath at the zebra crossing (z = 3.2, x = 15.0), oncoming traffic yields
    ctx.pedestrians = {
      getPedestrians: () => [
        { x: 15.0, z: 3.2, active: true }
      ]
    };
    vehicles[0].x = 5.0;
    vehicles[0].direction = 1;
    vehicles[0].currentSpeed = 8.0;
    ctx.updaters[0](0.25, 1.1);
    assert.strictEqual(vehicles[0].targetSpeed, 0, 'Vehicle yields for pedestrian on footpath at zebra crossing');
    ctx.pedestrians = undefined;

    // Test Player on Road pushback
    ctx.player.position.set(vehicles[1].x, 1.65, vehicles[1].z);
    const pStartX = ctx.player.position.x;
    ctx.updaters[0](0.05, 1.2);
    // Player should be gently pushed away from vehicle center
    assert.ok(
      Math.abs(ctx.player.position.x - pStartX) > 0 || Math.abs(ctx.player.position.z - vehicles[1].z) > 0,
      'Player pushed gently when colliding with vehicle on road'
    );

    // Test honk
    ctx.traffic.honk(0);

    // Verify vehicle license plates:
    // 1. Bus has front/rear yellow commercial plates mounted outside bumpers (+-3.985) and tailgate registration
    const bus = vehicles.find((v) => v.type === 'bus');
    assert.ok(bus, 'Bus found in traffic');
    let busPlateMesh;
    bus.group.traverse((o) => {
      if (o.isMesh && o.material && o.material.map && o.material.map.isCanvasTexture) busPlateMesh = o;
    });
    assert.ok(busPlateMesh, 'Bus has license plate mesh');
    busPlateMesh.geometry.computeBoundingBox();
    const busPlateBB = busPlateMesh.geometry.boundingBox;
    assert.ok(busPlateBB.min.x <= -4.0, `Bus rear plate mounted outside bumper: ${busPlateBB.min.x} <= -4.0`);
    assert.ok(busPlateBB.max.x >= 4.0, `Bus front plate mounted outside bumper: ${busPlateBB.max.x} >= 4.0`);

    // 2. Bike has rear plate mounted behind rear tire
    const bike = vehicles.find((v) => v.type === 'bike');
    assert.ok(bike, 'Bike found in traffic');
    let bikePlateMesh;
    bike.group.traverse((o) => {
      if (o.isMesh && o.material && o.material.map && o.material.map.isCanvasTexture) bikePlateMesh = o;
    });
    assert.ok(bikePlateMesh, 'Bike has license plate mesh');
    assert.ok(bikePlateMesh.position.x <= -1.02, `Bike rear plate mounted behind rear wheel: ${bikePlateMesh.position.x} <= -1.02`);

    // 3. Small car has plates proud of bumper
    const car = vehicles.find((v) => v.type === 'car');
    assert.ok(car, 'Car found in traffic');
    let carPlateTrafficMesh;
    car.group.traverse((o) => {
      if (o.isMesh && o.material && o.material.map && o.material.map.isCanvasTexture) carPlateTrafficMesh = o;
    });
    assert.ok(carPlateTrafficMesh, 'Car has license plate mesh');
    carPlateTrafficMesh.geometry.computeBoundingBox();
    const carTrafficPlateBB = carPlateTrafficMesh.geometry.boundingBox;
    assert.ok(carTrafficPlateBB.min.x <= -1.86, `Traffic car rear plate proud of bumper: ${carTrafficPlateBB.min.x}`);
    assert.ok(carTrafficPlateBB.max.x >= 1.86, `Traffic car front plate proud of bumper: ${carTrafficPlateBB.max.x}`);

    // Full disposal
    ctx.disposers.forEach((d) => d());
    assert.strictEqual(ctx.traffic, undefined, 'ctx.traffic cleaned up on dispose');
    assert.ok(!ctx.scene.children.includes(res.trafficGroup), 'trafficGroup removed on dispose');
  });

  // 3. PEDESTRIANS MODULE TESTS
  test('setupPedestrians: creates pedestrians, crossing pedestrian triggers ctx.isPedestrianOnCrossing', () => {
    const res = setupPedestrians(ctx);
    assert.ok(res.pedestrianGroup, 'creates pedestrianGroup');
    assert.ok(ctx.scene.children.includes(res.pedestrianGroup), 'pedestrianGroup added to scene');
    assert.ok(res.pedestrians.length >= 4, `created ${res.pedestrians.length} pedestrians`);

    const crossingPed = res.pedestrians.find((p) => p.type === 'crossing');
    assert.ok(crossingPed, 'has dedicated crossing pedestrian');
    assert.strictEqual(crossingPed.x, 15.0, 'crossing pedestrian walks along X = 15.0 zebra stripes');

    // Advance pedestrian onto the road
    crossingPed.z = 10.0;
    ctx.updaters[0](0.25, 0.25); // triggers 5 Hz AI loop
    assert.strictEqual(ctx.isPedestrianOnCrossing, true, 'isPedestrianOnCrossing set true while on road');

    // Advance pedestrian to far sidewalk
    crossingPed.z = 28.5;
    ctx.updaters[0](0.25, 0.50);
    assert.strictEqual(ctx.isPedestrianOnCrossing, false, 'isPedestrianOnCrossing false on sidewalk');

    // Verify leg swing animation occurs during walking
    const legRotBefore = crossingPed.built.leftLeg.rotation.x;
    crossingPed.state = 'walking';
    ctx.updaters[0](0.1, 0.6);
    assert.notStrictEqual(crossingPed.built.leftLeg.rotation.x, legRotBefore, 'Leg swings during walk');

    // Footpath player detection: pedestrian stops when player is ahead on sidewalk
    const sidewalkPed = res.pedestrians.find((p) => p.type === 'sidewalk_near');
    assert.ok(sidewalkPed, 'has sidewalk pedestrian');
    sidewalkPed.x = 0.0;
    sidewalkPed.z = 3.2;
    sidewalkPed.direction = 1;
    sidewalkPed.state = 'walking';

    // Place player 0.8m directly ahead of walking pedestrian
    ctx.player.position.set(0.8, 1.65, 3.2);
    for (let i = 0; i < 5; i++) {
      ctx.updaters[0](0.03, 0.7 + i * 0.03);
    }
    assert.strictEqual(sidewalkPed.x, 0.0, 'Pedestrian halted by player ahead on footpath');
    assert.strictEqual(sidewalkPed.built.leftLeg.rotation.x, 0, 'Legs held upright in idle pose while waiting for player');

    // Move player away: pedestrian resumes walking
    ctx.player.position.set(10.0, 1.65, 3.2);
    for (let i = 0; i < 5; i++) {
      ctx.updaters[0](0.03, 0.9 + i * 0.03);
    }
    assert.ok(sidewalkPed.x > 0.0, 'Pedestrian resumed walking after player moved away');

    // Quality scaling: Level 0 keeps essential pedestrians active
    res.applyQuality(0);
    assert.strictEqual(crossingPed.active, true, 'Crossing pedestrian stays active at quality level 0');

    // Full disposal
    ctx.disposers.forEach((d) => d());
    assert.ok(!ctx.scene.children.includes(res.pedestrianGroup), 'pedestrianGroup removed on disposal');
    assert.strictEqual(ctx.isPedestrianOnCrossing, false, 'isPedestrianOnCrossing reset on disposal');
  });

  test('zebra crossing: single pedestrian with randomized pause intervals, traffic flows freely while pausing', () => {
    const pedRes = setupPedestrians(ctx);
    setupTraffic(ctx);

    const crossingPeds = pedRes.pedestrians.filter((p) => p.type === 'crossing');
    assert.strictEqual(crossingPeds.length, 1, 'exactly one dedicated crossing pedestrian exists');
    assert.strictEqual(pedRes.pedestrians.some((p) => p.type === 'crossing_south'), false, 'no second crossing pedestrian');

    const p0 = crossingPeds[0];
    assert.strictEqual(p0.state, 'pausing', 'starts in pausing state on sidewalk');
    assert.ok(p0.pauseTimer > 0, 'initial random pause timer assigned');
    assert.strictEqual(ctx.isPedestrianOnCrossing, false, 'isPedestrianOnCrossing is false while pausing on sidewalk');

    // Run traffic updater: vehicles move freely while pedestrian pauses
    const v0 = ctx.traffic.getVehicles()[0];
    const initialX = v0.x;
    for (let i = 0; i < 5; i++) {
      ctx.updaters.forEach((u) => u(0.1, i * 0.1));
    }
    assert.ok(v0.x > initialX, 'vehicle moves forward past initial position while pedestrian is pausing');
    assert.strictEqual(v0.targetSpeed, v0.baseSpeed, 'vehicle target speed remains at cruising base speed');

    // Cleanup
    ctx.disposers.forEach((d) => d());
  });

  // 4. ANIMALS MODULE TESTS
  test('setupAnimals: creates 2 cats and 1 stray dog with 5-segment tails, state machines, and interactive metadata', () => {
    const res = setupAnimals(ctx);
    assert.ok(res.animalGroup, 'creates animalGroup');
    assert.ok(ctx.scene.children.includes(res.animalGroup), 'animalGroup added to scene');
    assert.strictEqual(res.cats.length, 2, 'created 2 cats (Cat A & Cat B)');
    assert.strictEqual(res.dogs.length, 1, 'created 1 stray dog');

    const [catA, catB] = res.cats;
    const [strayDog] = res.dogs;

    // Cat A: Sits on crate, 5-segment tail, interactive metadata
    assert.strictEqual(catA.tailSegments.length, 5, 'Cat A has 5-segment jointed tail');
    assert.ok(catA.eyelids.length >= 2, 'Cat A has eyelids for blinking');
    assert.strictEqual(catA.group.userData.interactive.type, 'cat', 'Cat A interactive type is cat');
    assert.strictEqual(catA.group.userData.interactive.id, 'catA', 'Cat A id is catA');
    assert.ok(catA.group.userData.boundingSphere, 'Cat A has bounding sphere');

    // Cat B: Sidewalk wanderer, 5-segment tail, interactive metadata
    assert.strictEqual(catB.tailSegments.length, 5, 'Cat B has 5-segment jointed tail');
    assert.strictEqual(catB.group.userData.interactive.type, 'cat', 'Cat B interactive type is cat');
    assert.strictEqual(catB.group.userData.interactive.id, 'catB', 'Cat B id is catB');

    // Stray Dog: Open sidewalk (X = -2.8, Z = 3.3, not buried in buildings)
    assert.strictEqual(strayDog.startX, -2.8, 'Dog is positioned on open sidewalk X = -2.8');
    assert.strictEqual(strayDog.startZ, 3.3, 'Dog is positioned on open sidewalk Z = 3.3 (clear of shop wall Z <= 1.8)');
    assert.strictEqual(strayDog.group.userData.interactive.type, 'dog', 'Stray dog interactive type is dog');
    assert.strictEqual(strayDog.group.userData.interactive.id, 'strayDog', 'Stray dog id is strayDog');
    assert.ok(strayDog.collider, 'stray dog has collider');

    // Stray Dog torso geometry and sleep head position check
    strayDog.torsoMesh.geometry.computeBoundingBox();
    assert.ok(strayDog.torsoMesh.geometry.boundingBox.max.x <= 0.20, 'Torso does not have protruding chest sphere past cylinder front');
    assert.ok(strayDog.headPivot.position.x >= 0.22, 'Head pivot is in front of torso during sleep state');

    // Stray Dog breathing animation in sleep state
    const initTorsoScaleY = strayDog.torsoMesh.scale.y;
    ctx.updaters[0](0.2, 1.0);
    assert.notStrictEqual(strayDog.torsoMesh.scale.y, initTorsoScaleY, 'Stray dog torso breathes in sleep state');

    // Proximity Reaction: Player within 2.5m triggers reaction
    ctx.player.position.set(strayDog.x + 0.5, 1.65, strayDog.z + 0.5);
    ctx.updaters[0](0.25, 1.5); // triggers 5 Hz AI loop
    assert.strictEqual(strayDog.state, 'react', 'Stray dog reacts when player is within 2.5m');

    // Quality scaling: Level 0 keeps essential stray dog and Cat A active
    res.applyQuality(0);
    assert.strictEqual(strayDog.group.visible, true, 'Stray dog visible at quality 0');
    assert.strictEqual(catA.group.visible, true, 'Cat A visible at quality 0');

    // Full disposal
    ctx.disposers.forEach((d) => d());
    assert.ok(!ctx.scene.children.includes(res.animalGroup), 'animalGroup removed on disposal');
    assert.strictEqual(ctx.animals, undefined, 'ctx.animals cleaned up on disposal');
  });

  test('setupCity: initializes city, park, playground, and streetlamps without TDZ errors', () => {
    assert.doesNotThrow(() => {
      setupCity(ctx);
    }, 'setupCity should initialize without ReferenceError or TDZ exceptions');

    // Confirm streetlamps, park lantern posts, and park equipment colliders exist
    assert.ok(ctx.colliders.length > 0, 'colliders registered by city');
    const parkLanternColliders = ctx.colliders.filter(
      (c) => c.type === 'circle' && (c.x === 28.0 && c.z === 32.65 || c.x === 36.5 && c.z === 32.65)
    );
    assert.strictEqual(parkLanternColliders.length, 2, 'Park lantern colliders registered');

    // Verify shop alley sidewalk base does not overlap nearSidewalk (maxZ <= 2.001)
    let shopSidewalkBaseFound = false;
    ctx.cityGroup.traverse((o) => {
      if (o.name === 'shopSidewalkBase' || (o.geometry && o.geometry.parameters?.width === 78.0)) {
        shopSidewalkBaseFound = true;
        const maxZ = o.position.z + o.geometry.parameters.depth / 2;
        assert.ok(maxZ <= 2.001, `shopSidewalkBase maxZ (${maxZ}) must be <= 2.0 to avoid overlapping nearSidewalk`);
      }
    });
    assert.ok(shopSidewalkBaseFound, 'shopSidewalkBase found and verified');

    // Clean up city disposers
    ctx.disposers.forEach((d) => {
      try {
        d();
      } catch {
        // Disposer safety
      }
    });
  });

  // 6. SHOP PLANTS & COLLIDER EXCLUSION
  test('no dressing collider sits inside shop floor bounding box (x in [-3.6, 3.6], z in [-2.6, 2.6])', () => {
    const res = setupDressing(ctx);
    assert.ok(res.dressingGroup, 'dressingGroup created');

    const SHOP_MIN_X = -3.6;
    const SHOP_MAX_X = 3.6;
    const SHOP_MIN_Z = -2.6;
    const SHOP_MAX_Z = 2.6;

    ctx.colliders.forEach((col) => {
      if (col.type === 'circle') {
        const insideShop =
          col.x >= SHOP_MIN_X &&
          col.x <= SHOP_MAX_X &&
          col.z >= SHOP_MIN_Z &&
          col.z <= SHOP_MAX_Z;
        assert.ok(
          !insideShop,
          `Circle collider at (${col.x}, ${col.z}) violates shop interior exclusion zone [${SHOP_MIN_X}, ${SHOP_MAX_X}] x [${SHOP_MIN_Z}, ${SHOP_MAX_Z}]`
        );
      } else if (col.type === 'box') {
        const centerX = (col.minX + col.maxX) / 2;
        const centerZ = (col.minZ + col.maxZ) / 2;
        const insideShop =
          centerX >= SHOP_MIN_X &&
          centerX <= SHOP_MAX_X &&
          centerZ >= SHOP_MIN_Z &&
          centerZ <= SHOP_MAX_Z;
        assert.ok(
          !insideShop,
          `Box collider with center (${centerX}, ${centerZ}) violates shop interior exclusion zone`
        );
      }
    });

    // Verify all dressing objects with plant or pot tag/name do not sit inside shop footprint
    res.dressingGroup.traverse((obj) => {
      const isPlant = obj.userData?.isPlant || obj.userData?.isPot || obj.name?.toLowerCase().includes('plant') || obj.name?.toLowerCase().includes('pot');
      if (!isPlant) return;

      if (obj.isInstancedMesh) {
        const dummyMat = new THREE.Matrix4();
        const dummyPos = new THREE.Vector3();
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, dummyMat);
          dummyPos.setFromMatrixPosition(dummyMat);
          const insideShop =
            dummyPos.x >= SHOP_MIN_X &&
            dummyPos.x <= SHOP_MAX_X &&
            dummyPos.z >= SHOP_MIN_Z &&
            dummyPos.z <= SHOP_MAX_Z;
          assert.ok(
            !insideShop,
            `Instanced plant instance #${i} at (${dummyPos.x.toFixed(2)}, ${dummyPos.z.toFixed(2)}) is inside shop interior`
          );
        }
      } else if (obj.isMesh) {
        const worldPos = new THREE.Vector3();
        obj.getWorldPosition(worldPos);
        const insideShop =
          worldPos.x >= SHOP_MIN_X &&
          worldPos.x <= SHOP_MAX_X &&
          worldPos.z >= SHOP_MIN_Z &&
          worldPos.z <= SHOP_MAX_Z;
        assert.ok(
          !insideShop,
          `Plant mesh at (${worldPos.x.toFixed(2)}, ${worldPos.z.toFixed(2)}) is inside shop interior`
        );
      }
    });

    ctx.disposers.forEach((d) => d());
  });
});
