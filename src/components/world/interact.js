// src/components/world/interact.js
// Click Interactions & Registry module: Raycasting at event-time only, 15Hz hover throttling,
// interactive reactions (mugs steam/bounce, tuk-tuk honk/blink, cat/dog looks & sounds,
// menu board ease, lamp flicker, sign bloom pulse) and floating tooltips.

import * as THREE from 'three';

export function setupInteract(ctx) {
  const { camera, renderer, scene, root } = ctx;
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();

  const registeredItems = []; // { object3D, id, label, onClick, meshes: [] }
  const meshToItemMap = new Map();
  const activeTooltips = [];
  const activeTimers = new Set();
  const disposables = [];
  let disposed = false;
  let activeFlickerUpdater = null;
  let activeDogWagUpdater = null;

  function safeTimeout(fn, ms) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (disposed) return;
      fn();
    }, ms);
    activeTimers.add(id);
    return id;
  }

  function clearAllTimers() {
    for (const id of activeTimers) {
      clearTimeout(id);
    }
    activeTimers.clear();
  }

  function isObjectVisibleInTree(obj) {
    if (!obj || !obj.parent) return false;
    let curr = obj;
    while (curr) {
      if (curr.visible === false) return false;
      curr = curr.parent;
    }
    return true;
  }

  function isEmissiveManagedMaterial(mat) {
    if (!mat || !Array.isArray(ctx.emissiveMaterials)) return false;
    return ctx.emissiveMaterials.some((entry) => entry && entry.material === mat);
  }

  // 1. Shared Hover State (in-place emissive highlight, never detaches live material mutations)
  let hoveredMesh = null;
  let hoveredMat = null;
  let savedEmissive = null;
  let savedEmissiveIntensity = 0;

  function clearHover() {
    if (hoveredMat) {
      if (savedEmissive && hoveredMat.emissive) {
        hoveredMat.emissive.copy(savedEmissive);
      }
      if ('emissiveIntensity' in hoveredMat) {
        hoveredMat.emissiveIntensity = savedEmissiveIntensity;
      }
      hoveredMat = null;
      savedEmissive = null;
      savedEmissiveIntensity = 0;
    }
    hoveredMesh = null;
  }

  // 2. Interactive Registry API
  function register(object3D, meta = {}) {
    if (!object3D) return () => {};

    const item = {
      object3D,
      id: meta.id || `interactive_${registeredItems.length}`,
      label: meta.label || 'Interactive Object',
      onClick: meta.onClick || (() => {}),
      meshes: []
    };

    if (object3D.isMesh) {
      item.meshes.push(object3D);
      meshToItemMap.set(object3D, item);
    } else {
      object3D.traverse((child) => {
        if (child.isMesh) {
          item.meshes.push(child);
          meshToItemMap.set(child, item);
        }
      });
    }

    registeredItems.push(item);

    return () => {
      const idx = registeredItems.indexOf(item);
      if (idx !== -1) registeredItems.splice(idx, 1);
      item.meshes.forEach((m) => meshToItemMap.delete(m));
    };
  }

  function hitTest(rc) {
    if (!rc || typeof rc.intersectObjects !== 'function') return null;
    const candidateMeshes = [];
    registeredItems.forEach((item) => {
      item.meshes.forEach((m) => {
        if (isObjectVisibleInTree(m)) candidateMeshes.push(m);
      });
    });
    const hits = rc.intersectObjects(candidateMeshes, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const item = meshToItemMap.get(hit.object);
      return { hit, item };
    }
    return null;
  }

  ctx.interactive = {
    register,
    getRegistered: () => registeredItems,
    hitTest,
    triggerCatLook,
    triggerDogReaction,
    petAnimal,
    triggerLampFlicker
  };

  // 3. Floating Tooltip Overlay (owned by module, removed on fade or dispose)
  function showTooltip(x, y, text) {
    if (!text || typeof document === 'undefined') return;

    const tip = document.createElement('div');
    tip.className = 'interactive-tooltip';
    tip.textContent = text;
    tip.style.cssText = `
      position: absolute;
      left: ${x}px;
      top: ${Math.max(10, y - 36)}px;
      transform: translate(-50%, -100%);
      background: rgba(15, 12, 28, 0.94);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(251, 146, 60, 0.5);
      border-radius: 8px;
      padding: 6px 14px;
      color: #fed7aa;
      font-family: 'Segoe UI', system-ui, sans-serif;
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: 0.3px;
      white-space: nowrap;
      pointer-events: none;
      z-index: 100;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65), 0 0 12px rgba(251, 146, 60, 0.25);
      opacity: 1;
      transition: opacity 0.35s cubic-bezier(0.16, 1, 0.3, 1), transform 0.35s ease;
    `;

    (ctx.container || root).appendChild(tip);
    activeTooltips.push(tip);

    safeTimeout(() => {
      tip.style.opacity = '0';
      tip.style.transform = 'translate(-50%, -120%)';
    }, 1250);

    safeTimeout(() => {
      if (tip.parentNode) tip.parentNode.removeChild(tip);
      const idx = activeTooltips.indexOf(tip);
      if (idx !== -1) activeTooltips.splice(idx, 1);
    }, 1600);
  }

  // 4. Mug Steam Sprites Pool (4 to 6 sprites reusing 1 shared material)
  function makeSteamTexture() {
    if (typeof document === 'undefined') return new THREE.Texture();
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const c = canvas.getContext('2d');
    if (!c) return new THREE.Texture();

    const g = c.createRadialGradient(64, 64, 4, 64, 64, 60);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    g.addColorStop(0.3, 'rgba(254, 215, 170, 0.5)');
    g.addColorStop(0.7, 'rgba(240, 240, 245, 0.2)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    disposables.push(tex);
    return tex;
  }

  const steamMat = new THREE.SpriteMaterial({
    map: makeSteamTexture(),
    transparent: true,
    opacity: 0.65,
    depthWrite: false
  });
  disposables.push(steamMat);

  function triggerMugReaction(mugGroup) {
    if (ctx.audio?.playBounce) {
      ctx.audio.playBounce();
    }

    // A. Small Bounce Animation
    const originY = mugGroup.position.y;
    let bounceTime = 0;
    const bounceDuration = 0.45;
    const bounceUpdater = (dt) => {
      bounceTime += dt;
      const p = Math.min(1.0, bounceTime / bounceDuration);
      mugGroup.position.y = originY + Math.sin(p * Math.PI) * 0.04;
      if (p >= 1.0) {
        mugGroup.position.y = originY;
        const uIdx = ctx.updaters.indexOf(bounceUpdater);
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
      }
    };
    ctx.addUpdater(bounceUpdater);

    // B. Steam Puff: 5 sprites rising upwards reusing 1 shared material
    const steamCount = 5;
    const steamSprites = [];
    for (let i = 0; i < steamCount; i++) {
      const sp = new THREE.Sprite(steamMat.clone());
      disposables.push(sp.material);
      const angle = (i / steamCount) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.02 + Math.random() * 0.02;
      sp.position.set(
        mugGroup.position.x + Math.cos(angle) * r,
        originY + 0.12 + Math.random() * 0.02,
        mugGroup.position.z + Math.sin(angle) * r
      );
      sp.scale.set(0.04, 0.04, 1);
      sp.userData = {
        vy: 0.12 + Math.random() * 0.08,
        vx: (Math.random() - 0.5) * 0.02,
        vz: (Math.random() - 0.5) * 0.02,
        age: 0,
        lifetime: 1.1 + Math.random() * 0.4
      };
      scene.add(sp);
      steamSprites.push(sp);
    }

    const steamUpdater = (dt) => {
      for (let i = steamSprites.length - 1; i >= 0; i--) {
        const sp = steamSprites[i];
        sp.userData.age += dt;
        const progress = sp.userData.age / sp.userData.lifetime;
        sp.position.y += sp.userData.vy * dt;
        sp.position.x += sp.userData.vx * dt;
        sp.position.z += sp.userData.vz * dt;
        const s = 0.04 + progress * 0.11;
        sp.scale.set(s, s, 1);
        sp.material.opacity = Math.max(0, (1 - progress) * 0.65);

        if (progress >= 1.0) {
          scene.remove(sp);
          const dIdx = disposables.indexOf(sp.material);
          if (dIdx !== -1) disposables.splice(dIdx, 1);
          sp.material.dispose();
          steamSprites.splice(i, 1);
        }
      }
      if (steamSprites.length === 0) {
        const uIdx = ctx.updaters.indexOf(steamUpdater);
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
      }
    };
    ctx.addUpdater(steamUpdater);
  }

  // 5. Street Lamps Warm Flicker Reaction (1 second duration)
  function triggerLampFlicker() {
    if (disposed) return;
    if (typeof ctx.nightFactor === 'number' && ctx.nightFactor < 0.15) {
      return;
    }
    if (typeof ctx.timeOfDay?.getHour === 'function') {
      const h = ctx.timeOfDay.getHour();
      if (h >= 7 && h <= 17 && (typeof ctx.nightFactor !== 'number' || ctx.nightFactor < 0.15)) {
        return;
      }
    }

    const emissives = ctx.emissiveMaterials || [];
    if (activeFlickerUpdater) {
      const oldIdx = ctx.updaters?.indexOf?.(activeFlickerUpdater) ?? -1;
      if (oldIdx !== -1) ctx.updaters.splice(oldIdx, 1);
      activeFlickerUpdater = null;
    }
    let flickerElapsed = 0;

    const flickerUpdater = (dt) => {
      flickerElapsed += dt;
      const flickerFactor = flickerElapsed < 1.0
        ? (0.4 + 0.6 * Math.sin(flickerElapsed * 36) * Math.cos(flickerElapsed * 50))
        : 1.0;

      emissives.forEach((item) => {
        if (item.material && 'emissiveIntensity' in item.material) {
          item.material.emissiveIntensity = item.baseIntensity * flickerFactor;
        }
      });

      if (flickerElapsed >= 1.0) {
        if (typeof ctx.setTimeOfDay === 'function' && typeof ctx.timeOfDay?.getHour === 'function') {
          ctx.setTimeOfDay(ctx.timeOfDay.getHour());
        } else {
          emissives.forEach((item) => {
            if (item.material && 'emissiveIntensity' in item.material) {
              item.material.emissiveIntensity = item.baseIntensity;
            }
          });
        }
        const uIdx = ctx.updaters.indexOf(flickerUpdater);
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
        if (activeFlickerUpdater === flickerUpdater) activeFlickerUpdater = null;
      }
    };
    activeFlickerUpdater = flickerUpdater;
    ctx.addUpdater(flickerUpdater);
  }

  // 6. Cats Look Reaction
  function triggerCatLook(cat) {
    if (ctx.audio?.playPurr) {
      ctx.audio.playPurr(1.8);
    }
    if (!cat || !cat.headPivot) return;
    cat.interacted = true;
    cat.interactTimer = 3.0;
  }

  // 7. Dog Wag & Bark Reaction
  function triggerDogReaction(dog) {
    if (ctx.audio?.playBark) {
      ctx.audio.playBark();
    }
    if (!dog) return;
    const dogId = dog.id || dog.animalId || dog.group?.userData?.interactive?.id;
    if (typeof dog.pet === 'function') {
      dog.pet();
    } else if (dogId && typeof ctx.animals?.pet === 'function') {
      ctx.animals.pet(dogId);
    }
    if (!Array.isArray(dog.tailSegments) || dog.tailSegments.length === 0) return;

    if (activeDogWagUpdater) {
      const oldIdx = ctx.updaters?.indexOf?.(activeDogWagUpdater) ?? -1;
      if (oldIdx !== -1) ctx.updaters.splice(oldIdx, 1);
      activeDogWagUpdater = null;
    }

    let wagTime = 0;
    const wagUpdater = (dt) => {
      if (disposed) {
        const uIdx = ctx.updaters?.indexOf?.(wagUpdater) ?? -1;
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
        if (activeDogWagUpdater === wagUpdater) activeDogWagUpdater = null;
        return;
      }
      wagTime += dt;
      const wave = Math.sin(wagTime * 24.0) * 0.35;
      dog.tailSegments.forEach((seg, i) => {
        const target = seg?.mesh || seg;
        if (target?.rotation) target.rotation.y = wave * (1 + i * 0.4);
      });

      if (wagTime >= 2.0) {
        dog.tailSegments.forEach((seg) => {
          const target = seg?.mesh || seg;
          if (target?.rotation) target.rotation.y = 0;
        });
        const uIdx = ctx.updaters?.indexOf?.(wagUpdater) ?? -1;
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
        if (activeDogWagUpdater === wagUpdater) activeDogWagUpdater = null;
      }
    };
    activeDogWagUpdater = wagUpdater;
    ctx.addUpdater?.(wagUpdater);
  }

  // 7b. General Animal Pet / Purr handler
  function petAnimal(animal) {
    if (!animal) return;
    const isCat = animal.group?.userData?.interactive?.type === 'cat' || animal.name?.includes('cat');
    if (isCat) {
      triggerCatLook(animal);
    } else {
      triggerDogReaction(animal);
    }
  }

  // 8. Register built-in scene interactives
  function registerBuiltIns() {
    if (disposed) return;
    // A. Jenga Blocks
    const jenga = scene.getObjectByName('jengaGroup') || ctx.shop?.jengaGroup;
    if (jenga) {
      register(jenga, {
        id: 'jenga_blocks',
        label: 'Jenga Blocks: letters I, L, U on the table 🧩',
        onClick: () => {
          if (ctx.audio?.playBounce) ctx.audio.playBounce();
          if (ctx.cutscene?.trigger && (ctx.cutscene.getState?.() ?? 'idle') === 'idle') {
            ctx.cutscene.trigger();
          }
        }
      });
    }

    // B. Couple Paper Cups (Mugs)
    const cupCoords = [
      { x: 3.15, y: 0.88, z: -0.04 - 2.25 },
      { x: 3.15, y: 0.88, z: 1.12 - 2.25 }
    ];
    cupCoords.forEach((coord, i) => {
      const helper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 0.14, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      helper.position.set(coord.x, coord.y + 0.07, coord.z);
      scene.add(helper);
      disposables.push(helper.geometry, helper.material);

      register(helper, {
        id: `mug_${i}`,
        label: 'Tribal Brew Filter Coffee ☕',
        onClick: () => {
          triggerMugReaction(helper);
        }
      });
    });

    // C. Tuk-Tuk
    const vehicles = ctx.traffic?.getVehicles?.() || [];
    const tukTuk = vehicles.find((v) => v.type === 'tuktuk');
    if (tukTuk && tukTuk.group) {
      register(tukTuk.group, {
        id: 'tuk_tuk',
        label: 'Auto Rickshaw (Honk Honk!) 🛺',
        onClick: () => {
          if (ctx.traffic?.honk) {
            ctx.traffic.honk(tukTuk.index);
          }
          if (ctx.audio?.playHonk) {
            ctx.audio.playHonk();
          }
        }
      });
    }

    // D. Menu Board
    if (ctx.menuScreensPos) {
      const menuTrigger = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 0.8, 0.1),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      menuTrigger.position.copy(ctx.menuScreensPos);
      scene.add(menuTrigger);
      disposables.push(menuTrigger.geometry, menuTrigger.material);

      register(menuTrigger, {
        id: 'menu_board',
        label: 'Café Menu: South Indian Filter Coffee & Biscuits 📋',
        onClick: () => {
          if (ctx.goToPreset && ctx.camPresets && ctx.camPresets[5]) {
            ctx.goToPreset(ctx.camPresets[5]);
          }
        }
      });
    }

    // E. Counter Gate
    const gatePos = ctx.gatePos || new THREE.Vector3(0.72, 0.52, -2.365);
    const gateHelper = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 1.0, 1.0),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    gateHelper.position.copy(gatePos);
    scene.add(gateHelper);
    disposables.push(gateHelper.geometry, gateHelper.material);

    register(gateHelper, {
      id: 'counter_gate',
      label: 'Counter Gate: Click to Open / Close 🚪',
      onClick: () => {
        ctx.isGateOpen = !ctx.isGateOpen;
        if (ctx.audio?.playDoor) ctx.audio.playDoor();
        else if (ctx.audio?.playSwitch) ctx.audio.playSwitch();
        if (ctx.updateGateBtnText) ctx.updateGateBtnText();
      }
    });

    // F. Cats & Dog (from ctx.animals)
    const animals = ctx.animals?.getAnimals?.() || [];
    animals.forEach((an) => {
      if (an.group) {
        const isCat = an.group.userData.interactive?.type === 'cat';
        const isDog = an.group.userData.interactive?.type === 'dog';
        register(an.group, {
          id: an.group.userData.interactive?.id || (isCat ? 'cat' : 'dog'),
          label: isCat ? 'Cozy Café Cat 🐱' : 'Friendly Stray Dog 🐶',
          onClick: () => {
            if (isCat) triggerCatLook(an);
            else if (isDog) triggerDogReaction(an);
          }
        });
      }
    });

    // G. Street lamps are intentionally non-clickable per user request (no pop-up tooltip)

    // H. Shop Signboard (Fascia)
    const signHelper = new THREE.Mesh(
      new THREE.BoxGeometry(7.5, 1.3, 0.4),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    signHelper.position.set(0, 3.72, 2.58 - 2.25);
    scene.add(signHelper);
    disposables.push(signHelper.geometry, signHelper.material);

    register(signHelper, {
      id: 'shop_sign',
      label: 'Tribal Brew Coffee — 80ft Rd, Bengaluru ☕',
      onClick: () => {
        if (ctx.bloom?.pulse) {
          ctx.bloom.pulse(2.2, 1.1);
        }
      }
    });
  }

  // Defer built-in registration to next tick so all modules finish adding meshes
  safeTimeout(registerBuiltIns, 50);

  // Helper to determine if a mesh belongs to an animal (cat, dog, etc.)
  function isAnimalMesh(mesh) {
    if (!mesh) return false;
    const item = meshToItemMap.get(mesh);
    if (item && (item.id === 'cat' || item.id === 'dog' || item.id?.startsWith('cat') || item.id?.startsWith('dog'))) {
      return true;
    }
    let curr = mesh;
    while (curr) {
      if (curr.name === 'animalGroup' || curr.name === 'catA' || curr.name === 'catB' || curr.name === 'strayDog') {
        return true;
      }
      const it = curr.userData?.interactive;
      if (it && (it.type === 'cat' || it.type === 'dog' || it.id === 'cat' || it.id === 'dog' || it.id?.startsWith('cat') || it.id?.startsWith('dog'))) {
        return true;
      }
      curr = curr.parent;
    }
    return false;
  }

  // 9. Hover System (Throttled strictly to 15 Hz = 66ms)
  let lastHoverTime = 0;
  const onPointerMove = (e) => {
    if (ctx.introRunning) return;
    // If walk mode pointer lock is active, ignore hover
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      return;
    }

    const now = performance.now();
    if (now - lastHoverTime < 66) return; // 15 Hz throttle
    lastHoverTime = now;

    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Raycast only against registered interactive meshes
    const candidateMeshes = [];
    registeredItems.forEach((item) => {
      item.meshes.forEach((m) => {
        if (isObjectVisibleInTree(m)) candidateMeshes.push(m);
      });
    });

    const hits = raycaster.intersectObjects(candidateMeshes, false);

    if (hits.length > 0) {
      const hitMesh = hits[0].object;
      renderer.domElement.style.cursor = 'pointer';

      // Never modify or swap materials for animals — preserve 100% natural fur/coat colors
      if (isAnimalMesh(hitMesh)) {
        clearHover();
        return;
      }

      if (hoveredMesh !== hitMesh) {
        clearHover();
        hoveredMesh = hitMesh;
        // Subtle in-place emissive highlight on non-animal, non-time-of-day-managed props
        const mat = hitMesh.material;
        if (mat && mat.isMeshStandardMaterial && !Array.isArray(mat) && !isEmissiveManagedMaterial(mat)) {
          hoveredMat = mat;
          savedEmissive = mat.emissive ? mat.emissive.clone() : null;
          savedEmissiveIntensity = mat.emissiveIntensity || 0;
          if (mat.emissive && mat.color && savedEmissiveIntensity === 0) {
            mat.emissive.copy(mat.color);
          }
          mat.emissiveIntensity = Math.max(savedEmissiveIntensity, 0.2);
        }
      }
    } else {
      renderer.domElement.style.cursor = 'default';
      clearHover();
    }
  };

  // 10. Click Interaction System (Event-time only, never per frame)
  let pointerDownX = 0;
  let pointerDownY = 0;
  let activePointerId = null;

  const onPointerDown = (e) => {
    if (e.button !== 0) {
      activePointerId = null;
      return;
    }
    activePointerId = e.pointerId !== undefined ? e.pointerId : null;
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
  };

  const onPointerUp = (e) => {
    if (ctx.introRunning) return;
    if (e.button !== 0) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    activePointerId = null;

    // Distinguish clean click from camera orbit drag
    const moveDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (moveDist > 7) return; // Ignore drag

    const isLocked = typeof document !== 'undefined' && Boolean(document.pointerLockElement);

    if (isLocked) {
      // In walk mode with pointer lock: raycast from screen center
      mouse.set(0, 0);
    } else {
      // In orbit mode: raycast from mouse position
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }

    raycaster.setFromCamera(mouse, camera);

    const candidateMeshes = [];
    registeredItems.forEach((item) => {
      item.meshes.forEach((m) => {
        if (isObjectVisibleInTree(m)) candidateMeshes.push(m);
      });
    });

    const hits = raycaster.intersectObjects(candidateMeshes, false);

    if (hits.length > 0) {
      const hit = hits[0];
      const item = meshToItemMap.get(hit.object);
      if (item) {
        item.onClick(hit);
        const screenPos = hit.point.clone().project(camera);
        const rect = renderer.domElement.getBoundingClientRect();
        const container = ctx.container || root;
        const containerRect = container?.getBoundingClientRect ? container.getBoundingClientRect() : rect;
        const tipX = isLocked
          ? (containerRect.width || window.innerWidth) / 2
          : ((screenPos.x + 1) / 2) * rect.width + (rect.left - containerRect.left);
        const tipY = isLocked
          ? (containerRect.height || window.innerHeight) / 2
          : ((-screenPos.y + 1) / 2) * rect.height + (rect.top - containerRect.top);
        showTooltip(tipX, tipY, item.label);
      }
    }
  };

  if (typeof window !== 'undefined') {
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerdown', onPointerDown, { passive: true });
    renderer.domElement.addEventListener('pointerup', onPointerUp, { passive: true });
  }

  // 11. Disposer
  ctx.addDisposer?.(() => {
    disposed = true;
    clearAllTimers();
    if (activeFlickerUpdater) {
      const fIdx = ctx.updaters?.indexOf?.(activeFlickerUpdater) ?? -1;
      if (fIdx !== -1) ctx.updaters.splice(fIdx, 1);
      activeFlickerUpdater = null;
      (ctx.emissiveMaterials || []).forEach((item) => {
        if (item.material && 'emissiveIntensity' in item.material) {
          item.material.emissiveIntensity = item.baseIntensity;
        }
      });
    }
    if (activeDogWagUpdater) {
      const wIdx = ctx.updaters?.indexOf?.(activeDogWagUpdater) ?? -1;
      if (wIdx !== -1) ctx.updaters.splice(wIdx, 1);
      activeDogWagUpdater = null;
    }
    if (typeof window !== 'undefined') {
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
    }
    clearHover();
    activeTooltips.forEach((tip) => {
      if (tip.parentNode) tip.parentNode.removeChild(tip);
    });
    activeTooltips.length = 0;
    registeredItems.length = 0;
    meshToItemMap.clear();
    disposables.forEach((d) => d?.dispose?.());
    delete ctx.interactive;
  });

  return ctx.interactive;
}
