// src/components/world/cutscene.js
// ILU Cutscene module: "Place last block" HUD button, boy arm animation placing missing U block,
// camera ease to couple table, bloom pulse spike, burst of hearts scaled by quality,
// soft chime audio, centered message overlay with options.message ("I love you"),
// full replayability and leak-free cancel/dispose.
//
// STATE MACHINE: idle -> running -> done
//   idle  : block in boy's hand (rightArmPivot), button shows "Place last block"
//   running: animation playing, button disabled
//   done  : block reparented to jengaGroup at final U slot, button shows "Replay"
//   Replay transitions done -> idle, restores original parent/local transform.

import * as THREE from 'three';

export function getDaysSinceFirstDate(baseDate = new Date(), startDate = new Date(2024, 10, 14)) {
  const start = startDate instanceof Date ? startDate : new Date(startDate);
  const base = baseDate instanceof Date ? baseDate : new Date(baseDate);
  const d1 = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const d2 = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.max(1, Math.floor((d2 - d1) / (1000 * 60 * 60 * 24)));
}

// ---------------------------------------------------------------------------
// Slot position for the 4th U block (derived from the layout in shop.js).
// In shop.js addFlatBlock builds the U with blocks at:
//   addFlatBlock(0.19, -0.075, 0)   <- U left vertical top
//   addFlatBlock(0.19,  0.055, 0)   <- U left vertical bottom
//   addFlatBlock(0.26,  0.125, Math.PI/2)  <- U base
//   addFlatBlock(0.33,  0.055, 0)   <- U right vertical bottom
// The missing (4th) U block is the right vertical top:
//   addFlatBlock(0.33, -0.075, 0)
// These are jengaGroup-local positions.
// ---------------------------------------------------------------------------
const SLOT_LOCAL = Object.freeze({ x: 0.33, y: 0.012, z: -0.075, rotY: 0 });

export function setupCutscene(ctx, options = {}) {
  const { scene, camera, controls, root } = ctx;

  // ── state ────────────────────────────────────────────────────────────────
  let state = 'idle'; // 'idle' | 'running' | 'done'
  let isPlaying = false;
  let activeTimers = [];
  const activeUpdaters = new Set();
  let activeCountUpAnimId = null;
  let dismissListeners = [];
  let activeOverlay = null;
  let activeHeartsMesh = null;
  let heartParticles = [];

  // Stored original local transform of the heldBlock (for Replay)
  let _origParent = null;
  let _origLocalPos = null;
  let _origLocalRot = null;
  let _origLocalScale = null;
  let _origArmPos = null;

  const disposables = [];

  function addCutsceneUpdater(fn) {
    activeUpdaters.add(fn);
    ctx.addUpdater(fn);
  }

  function removeCutsceneUpdater(fn) {
    activeUpdaters.delete(fn);
    const uIdx = ctx.updaters.indexOf(fn);
    if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
  }

  function clearAllUpdaters() {
    for (const fn of Array.from(activeUpdaters)) {
      removeCutsceneUpdater(fn);
    }
    activeUpdaters.clear();
  }

  function cancelCountUpAnim() {
    if (activeCountUpAnimId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(activeCountUpAnimId);
    }
    activeCountUpAnimId = null;
  }

  function safeTimeout(fn, ms) {
    const id = setTimeout(() => {
      const idx = activeTimers.indexOf(id);
      if (idx !== -1) activeTimers.splice(idx, 1);
      fn();
    }, ms);
    activeTimers.push(id);
    return id;
  }

  function clearAllTimers() {
    activeTimers.forEach((id) => clearTimeout(id));
    activeTimers.length = 0;
  }

  // ── locate helpers ────────────────────────────────────────────────────────
  function getJengaGroup() {
    return scene.getObjectByName('jengaGroup') || ctx.shop?.jengaGroup || null;
  }

  function getHeldBlock() {
    const boy = ctx.characters?.boy;
    if (boy?.heldBlock) return boy.heldBlock;
    const armPivot = boy?.rightArmPivot;
    if (armPivot) {
      return armPivot.children.find((c) => c.isMesh && (c.name === 'heldBlock' || c.geometry === ctx.blockGeo)) || null;
    }
    return null;
  }

  function getArmPivot() {
    return ctx.characters?.boy?.rightArmPivot || null;
  }

  // ── 2. Heart Geometry & Material for the Burst of Hearts ─────────────────
  function createHeartGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.2);
    shape.bezierCurveTo(0, 0.4, -0.3, 0.6, -0.5, 0.6);
    shape.bezierCurveTo(-0.8, 0.6, -0.9, 0.3, -0.9, 0.0);
    shape.bezierCurveTo(-0.9, -0.3, -0.5, -0.6, 0, -1.0);
    shape.bezierCurveTo(0.5, -0.6, 0.9, -0.3, 0.9, 0.0);
    shape.bezierCurveTo(0.9, 0.3, 0.8, 0.6, 0.5, 0.6);
    shape.bezierCurveTo(0.3, 0.6, 0, 0.4, 0, 0.2);

    const geo = new THREE.ShapeGeometry(shape);
    geo.scale(0.08, 0.08, 0.08);
    geo.rotateZ(Math.PI);
    disposables.push(geo);
    return geo;
  }

  const heartGeo = createHeartGeometry();
  const heartMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 1.1,
    roughness: 0.25,
    metalness: 0.1,
    side: THREE.DoubleSide
  });
  disposables.push(heartMat);

  // ── 3. HUD Button ────────────────────────────────────────────────────────
  let cutsceneBtn = ctx.cutsceneMenuBtn || null;
  if (!cutsceneBtn && typeof document !== 'undefined') {
    const hudContainer = ctx.hudModeContainer || ctx.hudControls || root;
    if (hudContainer) {
      cutsceneBtn = document.createElement('button');
      cutsceneBtn.className = 'hud-btn hud-btn-cutscene';
      cutsceneBtn.setAttribute('title', 'Place the last Jenga block to complete I L U');
      cutsceneBtn.style.cssText = `
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.32) 100%), rgba(2, 26, 84, 0.30);
        backdrop-filter: blur(8px) saturate(140%);
        -webkit-backdrop-filter: blur(8px) saturate(140%);
        border: 1px solid rgba(255, 255, 255, 0.20);
        border-radius: 9999px;
        padding: 10px 18px;
        color: #ffffff;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.4px;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 8px;
        box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
        pointer-events: auto;
        transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        margin-top: 8px;
        user-select: none;
        -webkit-user-select: none;
      `;
      cutsceneBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state === 'done' || state === 'running') {
          replayFromDone();
        } else {
          triggerCutscene();
        }
      });
      hudContainer.appendChild(cutsceneBtn);
    }
  }

  function syncButtonLabel() {
    if (!cutsceneBtn) return;
    if (state === 'done') {
      cutsceneBtn.innerHTML = `<span>🔁</span><span>Replay</span>`;
      cutsceneBtn.disabled = false;
      cutsceneBtn.style.opacity = '1';
      cutsceneBtn.style.cursor = 'pointer';
      cutsceneBtn.setAttribute('title', 'Replay the I L U cutscene');
    } else if (state === 'running') {
      cutsceneBtn.disabled = true;
      cutsceneBtn.style.opacity = '0.5';
      cutsceneBtn.style.cursor = 'not-allowed';
    } else {
      // idle
      cutsceneBtn.innerHTML = `<span>🧩</span><span>Place last block</span>`;
      cutsceneBtn.disabled = false;
      cutsceneBtn.style.opacity = '1';
      cutsceneBtn.style.cursor = 'pointer';
      cutsceneBtn.setAttribute('title', 'Place the last Jenga block to complete I L U');
    }
    if (typeof ctx.updateUiCutscene === 'function') ctx.updateUiCutscene();
  }

  // ── Block-placement helpers ───────────────────────────────────────────────

  /**
   * Snap the heldBlock (currently a child of jengaGroup after attach) to the
   * exact slot local position / rotation derived from the U layout constants.
   */
  function snapBlockToSlot(block) {
    block.position.set(SLOT_LOCAL.x, SLOT_LOCAL.y, SLOT_LOCAL.z);
    block.rotation.set(0, SLOT_LOCAL.rotY, 0);
    block.scale.set(1, 1, 1);
    block.castShadow = true;
    block.receiveShadow = true;
    block.visible = true;
    // Preserve jenga userData so other systems treat it like the other blocks.
    block.userData.jenga = true;
    // Register as interactive if a registry exists.
    if (ctx.interactions?.register) {
      ctx.interactions.register(block, { type: 'jengaBlock', clickable: true });
    }
  }

  /**
   * Reparent heldBlock from rightArmPivot to jengaGroup, keeping world transform.
   * Returns true on success.
   */
  function placeBlockOnTable() {
    const jengaGroup = getJengaGroup();
    const block = getHeldBlock();
    if (!jengaGroup || !block) return false;

    // Ensure world matrix is current before attach (keeps world transform).
    jengaGroup.updateMatrixWorld(true);
    block.updateMatrixWorld(true);
    jengaGroup.attach(block);      // reparent, world transform preserved
    snapBlockToSlot(block); // then snap to exact slot

    // Update boy reference so nothing else re-uses it.
    if (ctx.characters?.boy) {
      ctx.characters.boy.heldBlock = null;
    }
    return true;
  }

  /**
   * Reparent block from jengaGroup back to rightArmPivot at its original local
   * transform, restoring the idle state for Replay.
   */
  function returnBlockToHand() {
    if (!_origParent || !_origLocalPos) return;
    const block = getPlacedBlock();
    if (!block) return;

    _origParent.updateMatrixWorld(true);
    block.updateMatrixWorld(true);
    _origParent.attach(block);  // reparent, world transform kept temporarily

    // Restore exact original local transform.
    block.position.copy(_origLocalPos);
    block.rotation.copy(_origLocalRot);
    block.scale.copy(_origLocalScale);
    block.castShadow = true;
    block.visible = true;

    // Restore heldBlock reference.
    if (ctx.characters?.boy) {
      ctx.characters.boy.heldBlock = block;
    }
  }

  /**
   * Find the placed block in jengaGroup by name or slot position.
   */
  function getPlacedBlock() {
    const jengaGroup = getJengaGroup();
    if (!jengaGroup) return null;
    // First try by name (set in characters.js)
    let b = jengaGroup.getObjectByName('heldBlock');
    if (!b) {
      // Fallback: find by slot position proximity
      b = jengaGroup.children.find((c) => {
        if (!c.isMesh) return false;
        return (
          Math.abs(c.position.x - SLOT_LOCAL.x) < 0.01 &&
          Math.abs(c.position.z - SLOT_LOCAL.z) < 0.01
        );
      }) || null;
    }
    return b;
  }

  // ── 4. Trigger Cutscene Animation Sequence ────────────────────────────────
  function triggerCutscene() {
    if (state !== 'idle') return;
    isPlaying = true;
    state = 'running';
    syncButtonLabel();

    // Force ctx.pacing active profile for smooth 60fps cinematic
    if (ctx.pacing?.setProfile) {
      ctx.pacing.setProfile('active');
    }

    // Capture original block parent/transform for Replay before touching anything.
    const block = getHeldBlock();
    if (block) {
      _origParent = block.parent;
      _origLocalPos = block.position.clone();
      _origLocalRot = block.rotation.clone();
      _origLocalScale = block.scale.clone();
    }

    // A. Camera Ease to Couple Table (Lateral side view framing both characters)
    const tableCenter = ctx.coupleTablePos || new THREE.Vector3(3.08, 0.88, 0.54 - 2.25);
    const startCamPos = camera.position.clone();
    const startTarget = controls.target.clone();
    // Lateral side view framing both characters, counter table, jenga blocks and vinyl
    const targetCamPos = new THREE.Vector3(3.15, 1.65, 2.78 - 2.25);
    const targetTarget = new THREE.Vector3(2.92, 0.80, -0.01 - 2.25);

    let camTweenTime = 0;
    const camDuration = 1.0;
    const camUpdater = (dt) => {
      camTweenTime += dt;
      const progress = Math.min(1.0, camTweenTime / camDuration);
      const ease = progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2;

      camera.position.lerpVectors(startCamPos, targetCamPos, ease);
      controls.target.lerpVectors(startTarget, targetTarget, ease);
      controls.update();

      if (progress >= 1.0) {
        removeCutsceneUpdater(camUpdater);
      }
    };
    addCutsceneUpdater(camUpdater);

    // B. Boy's Arm & Held Block Animation onto table
    const armPivot = getArmPivot();
    const boyHeldBlock = getHeldBlock();
    const boy = ctx.characters?.boy;

    if (armPivot && !_origArmPos) {
      _origArmPos = armPivot.position.clone();
    }

    let armTime = 0;
    const armDuration = 0.95;
    const overlayHoldDuration = 0.7;
    const initialArmRotX = armPivot ? armPivot.rotation.x : 0;
    const initialArmRotY = armPivot ? armPivot.rotation.y : 0;
    const initialArmRotZ = armPivot ? armPivot.rotation.z : 0;
    const initialArmPosX = armPivot ? armPivot.position.x : 0;
    const initialArmPosY = armPivot ? armPivot.position.y : 0;
    const initialArmPosZ = armPivot ? armPivot.position.z : 0;

    const initialUbRotX = boy?.upperBody ? boy.upperBody.rotation.x : 0;
    const initialUbRotY = boy?.upperBody ? boy.upperBody.rotation.y : 0;
    const initialUbPosZ = boy?.upperBody ? boy.upperBody.position.z : 0;

    const initialHeadRotX = boy?.headGroup ? boy.headGroup.rotation.x : 0;
    const initialHeadRotY = boy?.headGroup ? boy.headGroup.rotation.y : 0;
    let vinylStarted = false;
    let blockHidden = false;
    let placementCompleted = false;

    function runPlacementCompletion() {
      if (placementCompleted) return;
      placementCompleted = true;

      // Ensure vinyl starts playing even if armUpdater did not trigger
      if (!vinylStarted && ctx.vinyl?.play) {
        vinylStarted = true;
        ctx.vinyl.play();
        if (typeof ctx.updateUiVinyl === 'function') {
          ctx.updateUiVinyl();
        }
      }

      // NOW do the actual reparent so the block is in jengaGroup at the slot.
      placeBlockOnTable();

      // 1. Bloom Pulse Spike
      if (ctx.bloom?.pulse) {
        ctx.bloom.pulse(2.4, 1.2);
      }

      // 2. Soft Chime (fires once)
      if (ctx.audio?.playChime) {
        ctx.audio.playChime();
      }

      // 3. Burst of Hearts (Scale count with quality: q3 ~40, q2 ~30, q1 ~20, q0 ~10)
      const q = ctx.qualityLevel ?? 3;
      const count = q === 3 ? 40 : (q === 2 ? 30 : (q === 1 ? 20 : 12));
      spawnBurstOfHearts(count, tableCenter);
    }

    if (armPivot) {
      let overlayDelayTime = 0;
      const overlayDelayUpdater = (dt) => {
        overlayDelayTime += dt;
        if (overlayDelayTime >= overlayHoldDuration) {
          removeCutsceneUpdater(overlayDelayUpdater);
          showCenteredOverlay(options.message);
        }
      };

      const armUpdater = (dt) => {
        armTime += dt;
        const progress = Math.min(1.0, armTime / armDuration);

        let reachFrac;
        if (progress < 0.75) {
          // Smoothstep reach toward table slot (lands accurately right on slot at 0.75)
          const u = progress / 0.75;
          reachFrac = u * u * (3 - 2 * u);
        } else {
          // Smooth ease retract after placing block
          const u = (progress - 0.75) / 0.25;
          reachFrac = 1.0 - u * u;
        }

        // 1. Natural lift arc so the hand and block clear any surface while moving forward
        const arcLift = Math.sin(Math.min(1.0, progress / 0.75) * Math.PI) * 0.055;

        // 2. Torso leans forward and turns slightly toward the table
        if (boy?.upperBody) {
          boy.upperBody.rotation.x = initialUbRotX + 0.22 * reachFrac;
          boy.upperBody.rotation.y = initialUbRotY - 0.22 * reachFrac;
          boy.upperBody.position.z = initialUbPosZ + 0.12 * reachFrac;
        }

        // 3. Head tilts down to look at the block being placed
        if (boy?.headGroup) {
          boy.headGroup.rotation.x = initialHeadRotX + 0.16 * reachFrac;
          boy.headGroup.rotation.y = initialHeadRotY - 0.14 * reachFrac;
        }

        // 4. Shoulder extension / reach forward
        armPivot.position.x = initialArmPosX - 0.112 * reachFrac;
        armPivot.position.y = initialArmPosY - 0.021 * reachFrac + arcLift;
        armPivot.position.z = initialArmPosZ + 0.123 * reachFrac;

        // 5. Arm rotation bringing the held block right to the slot
        armPivot.rotation.x = initialArmRotX + 0.233 * reachFrac + (progress < 0.75 ? Math.sin(progress / 0.75 * Math.PI) * 0.08 : 0);
        armPivot.rotation.y = initialArmRotY - 0.777 * reachFrac;
        armPivot.rotation.z = initialArmRotZ - 0.013 * reachFrac;

        // At placement apex: hide the held block only if still parented to armPivot.
        if (progress >= 0.75 && !blockHidden) {
          blockHidden = true;
          if (boyHeldBlock && boyHeldBlock.parent === armPivot) {
            boyHeldBlock.visible = false;
          }
        }

        // Requirement 2: As soon as block places, start vinyl playing
        if (progress >= 0.75 && !vinylStarted) {
          vinylStarted = true;
          if (ctx.vinyl?.play) {
            ctx.vinyl.play();
          }
          if (typeof ctx.updateUiVinyl === 'function') {
            ctx.updateUiVinyl();
          }
        }

        if (progress >= 1.0) {
          removeCutsceneUpdater(armUpdater);

          // Drive placement, bloom pulse, hearts, and overlay off dt progress
          runPlacementCompletion();
          addCutsceneUpdater(overlayDelayUpdater);

          // Arm transitions smoothly over ~0.6s to idle pose above counter
          startArmReturnToIdle(
            armPivot,
            armPivot.rotation.x, armPivot.rotation.y, armPivot.rotation.z,
            initialArmRotX, initialArmRotY, initialArmRotZ,
            armPivot.position.x, armPivot.position.y, armPivot.position.z,
            initialArmPosX, initialArmPosY, initialArmPosZ,
            boy
          );
        }
      };
      addCutsceneUpdater(armUpdater);
    } else {
      // Fallback when no boy arm rig exists (do not register/leak armUpdater)
      safeTimeout(() => {
        runPlacementCompletion();
        safeTimeout(() => {
          showCenteredOverlay(options.message);
        }, 700);
      }, 950);
    }
  }

  // ── Arm return to idle (smooth 0.6s spring eased) ────────────────────────
  function startArmReturnToIdle(
    armPivot,
    fromRotX, fromRotY = 0, fromRotZ = 0,
    toRotX = 0, toRotY = 0, toRotZ = 0,
    fromPosX = 0, fromPosY = 0, fromPosZ = 0,
    toPosX = 0, toPosY = 0, toPosZ = 0,
    boy = null
  ) {
    let t = 0;
    const dur = 0.6;
    const fromUbRotX = boy?.upperBody ? boy.upperBody.rotation.x : 0;
    const fromUbRotY = boy?.upperBody ? boy.upperBody.rotation.y : 0;
    const fromUbPosZ = boy?.upperBody ? boy.upperBody.position.z : 0;
    const fromHeadRotX = boy?.headGroup ? boy.headGroup.rotation.x : 0;
    const fromHeadRotY = boy?.headGroup ? boy.headGroup.rotation.y : 0;

    const returnUpdater = (dt) => {
      t += dt;
      const p = Math.min(1.0, t / dur);
      // smooth ease out
      const e = 1 - Math.pow(1 - p, 3);
      armPivot.rotation.x = fromRotX + (toRotX - fromRotX) * e;
      armPivot.rotation.y = fromRotY + (toRotY - fromRotY) * e;
      armPivot.rotation.z = fromRotZ + (toRotZ - fromRotZ) * e;

      armPivot.position.x = fromPosX + (toPosX - fromPosX) * e;
      armPivot.position.y = fromPosY + (toPosY - fromPosY) * e;
      armPivot.position.z = fromPosZ + (toPosZ - fromPosZ) * e;

      if (boy?.upperBody) {
        boy.upperBody.rotation.x = fromUbRotX * (1 - e);
        boy.upperBody.rotation.y = fromUbRotY * (1 - e);
        boy.upperBody.position.z = fromUbPosZ * (1 - e);
      }
      if (boy?.headGroup) {
        boy.headGroup.rotation.x = fromHeadRotX * (1 - e);
        boy.headGroup.rotation.y = fromHeadRotY * (1 - e);
      }

      if (p >= 1.0) {
        armPivot.rotation.x = toRotX;
        armPivot.rotation.y = toRotY;
        armPivot.rotation.z = toRotZ;
        armPivot.position.x = toPosX;
        armPivot.position.y = toPosY;
        armPivot.position.z = toPosZ;
        if (boy?.upperBody) {
          boy.upperBody.rotation.set(0, 0, 0);
          boy.upperBody.position.z = 0;
        }
        if (boy?.headGroup) {
          boy.headGroup.rotation.set(0, 0, 0);
        }
        const uIdx = ctx.updaters.indexOf(returnUpdater);
        if (uIdx !== -1) ctx.updaters.splice(uIdx, 1);
        activeUpdaters.delete(returnUpdater);
      }
    };
    addCutsceneUpdater(returnUpdater);
  }

  // ── 5. Instanced Hearts Particle Burst (Zero extra draw calls per particle) ─
  function spawnBurstOfHearts(count, origin) {
    if (activeHeartsMesh) {
      scene.remove(activeHeartsMesh);
      activeHeartsMesh.dispose?.();
    }

    const mesh = new THREE.InstancedMesh(heartGeo, heartMat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    activeHeartsMesh = mesh;

    heartParticles = [];
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speedH = 0.3 + Math.random() * 0.9;
      const p = {
        x: origin.x + (Math.random() - 0.5) * 0.3,
        y: origin.y + 0.12,
        z: origin.z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(angle) * speedH,
        vy: 1.1 + Math.random() * 1.5,
        vz: Math.sin(angle) * speedH,
        rotY: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 5.0,
        scale: 0.6 + Math.random() * 0.6,
        age: 0,
        lifetime: 1.8 + Math.random() * 0.8
      };
      heartParticles.push(p);

      pos.set(p.x, p.y, p.z);
      scale.set(p.scale, p.scale, p.scale);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rotY);
      mat4.compose(pos, quat, scale);
      mesh.setMatrixAt(i, mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;

    const heartsUpdater = (dt) => {
      if (!activeHeartsMesh || heartParticles.length === 0) {
        removeCutsceneUpdater(heartsUpdater);
        return;
      }

      let allDead = true;
      for (let i = 0; i < heartParticles.length; i++) {
        const p = heartParticles[i];
        p.age += dt;
        if (p.age < p.lifetime) {
          allDead = false;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.rotY += p.rotSpeed * dt;
          p.vy -= 0.6 * dt; // Soft gravity

          const progress = p.age / p.lifetime;
          const currentScale = progress < 0.15
            ? (progress / 0.15) * p.scale
            : (1.0 - progress) * p.scale;

          pos.set(p.x, p.y, p.z);
          scale.set(currentScale, currentScale, currentScale);
          quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rotY);
          mat4.compose(pos, quat, scale);
          mesh.setMatrixAt(i, mat4);
        } else {
          scale.set(0, 0, 0);
          mat4.compose(pos, quat, scale);
          mesh.setMatrixAt(i, mat4);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;

      if (allDead) {
        scene.remove(mesh);
        mesh.dispose();
        if (activeHeartsMesh === mesh) activeHeartsMesh = null;
        heartParticles = [];
        removeCutsceneUpdater(heartsUpdater);
      }
    };

    addCutsceneUpdater(heartsUpdater);
  }

  // ── 6. Centered Romantic Days Counter Overlay ─────────────────────────────
  function showCenteredOverlay(customMessage) {
    // Transition to 'done': block is already on the table in jengaGroup.
    state = 'done';
    syncButtonLabel();
    isPlaying = false;

    // Clear forced active profile on pacing now that cinematic is done.
    if (ctx.pacing?.setProfile) {
      ctx.pacing.setProfile(null);
    }

    if (typeof document === 'undefined') return;

    if (activeOverlay) {
      if (activeOverlay.parentNode) activeOverlay.parentNode.removeChild(activeOverlay);
      activeOverlay = null;
    }

    const totalDays = options.daysCount ?? getDaysSinceFirstDate();

    // ── Inject one-time keyframes ──────────────────────────────────────────
    if (typeof document.getElementById === 'function' && !document.getElementById('ilu-overlay-styles') && document.head) {
      const s = document.createElement('style');
      s.id = 'ilu-overlay-styles';
      s.textContent = `
        @keyframes iluPulseRing {
          0%   { transform: scale(0.7); opacity: 0.7; }
          100% { transform: scale(2.2); opacity: 0; }
        }
        @keyframes iluCountFlicker {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0.75; }
        }
        @keyframes iluSlideUp {
          from { opacity: 0; transform: translateY(18px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes iluShimmer {
          0%   { background-position: -200% center; }
          100% { background-position: 200% center; }
        }
        @keyframes iluHeartbeat {
          0%, 100% { transform: scale(1); }
          20%       { transform: scale(1.28); }
          40%       { transform: scale(1); }
          60%       { transform: scale(1.14); }
        }
        @keyframes iluDotBlink {
          0%, 80%, 100% { opacity: 0; }
          40%            { opacity: 1; }
        }
        .ilu-line { animation: iluSlideUp 0.55s cubic-bezier(0.16, 1, 0.3, 1) both; }
        .ilu-line:nth-child(1) { animation-delay: 0.10s; }
        .ilu-line:nth-child(2) { animation-delay: 0.22s; }
        .ilu-line:nth-child(3) { animation-delay: 0.34s; }
        .ilu-line:nth-child(4) { animation-delay: 0.46s; }
        .ilu-line:nth-child(5) { animation-delay: 0.58s; }
      `;
      document.head.appendChild(s);
    }

    // ── Overlay backdrop ───────────────────────────────────────────────────
    const overlay = document.createElement('div');
    overlay.className = 'ilu-centered-overlay';
    overlay.style.cssText = `
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: radial-gradient(ellipse at 50% 60%, rgba(30, 8, 40, 0.92) 0%, rgba(4, 6, 20, 0.96) 100%);
      backdrop-filter: blur(24px) saturate(140%);
      -webkit-backdrop-filter: blur(24px) saturate(140%);
      z-index: 999;
      opacity: 0;
      transition: opacity 0.65s cubic-bezier(0.16, 1, 0.3, 1);
      cursor: pointer;
      user-select: none;
      overflow: hidden;
    `;

    // ── Ambient glow blobs ─────────────────────────────────────────────────
    [
      { color: 'rgba(244,63,94,0.18)', x: '20%',  y: '25%',  size: '380px' },
      { color: 'rgba(168,85,247,0.12)', x: '78%', y: '70%',  size: '320px' },
      { color: 'rgba(251,146,60,0.10)', x: '55%', y: '80%',  size: '260px' },
    ].forEach(({ color, x, y, size }) => {
      const blob = document.createElement('div');
      blob.style.cssText = `
        position: absolute;
        left: ${x}; top: ${y};
        width: ${size}; height: ${size};
        border-radius: 50%;
        background: ${color};
        filter: blur(80px);
        transform: translate(-50%, -50%);
        pointer-events: none;
      `;
      overlay.appendChild(blob);
    });

    // ── Main glass card ────────────────────────────────────────────────────
    const card = document.createElement('div');
    card.style.cssText = `
      position: relative;
      background: linear-gradient(145deg, rgba(255,255,255,0.07) 0%, rgba(15,8,35,0.88) 100%);
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 36px;
      padding: 44px 56px 36px;
      width: min(460px, calc(100vw - 40px));
      text-align: center;
      box-shadow:
        0 32px 80px rgba(0,0,0,0.85),
        0 0 0 1px rgba(244,63,94,0.18),
        inset 0 1px 0 rgba(255,255,255,0.12),
        0 0 60px rgba(244,63,94,0.12);
      transform: scale(0.88) translateY(20px);
      transition: transform 0.65s cubic-bezier(0.34, 1.56, 0.64, 1);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0;
      overflow: hidden;
    `;

    // Card shimmer highlight (top edge)
    const shimmerEdge = document.createElement('div');
    shimmerEdge.style.cssText = `
      position: absolute;
      top: 0; left: 10%; right: 10%; height: 1px;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent);
      border-radius: 1px;
    `;
    card.appendChild(shimmerEdge);

    // ── Pulse rings behind heart ────────────────────────────────────────────
    const ringWrap = document.createElement('div');
    ringWrap.style.cssText = 'position: relative; width: 72px; height: 72px; margin-bottom: 20px; flex-shrink: 0;';
    [0, 0.8, 1.6].forEach((delay) => {
      const ring = document.createElement('div');
      ring.style.cssText = `
        position: absolute;
        inset: 0;
        border-radius: 50%;
        border: 1.5px solid rgba(244,63,94,0.6);
        animation: iluPulseRing 2.4s ${delay}s ease-out infinite;
      `;
      ringWrap.appendChild(ring);
    });

    // Heart icon with beat
    const heartEl = document.createElement('div');
    heartEl.style.cssText = `
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 34px;
      line-height: 1;
      animation: iluHeartbeat 2.4s ease-in-out infinite;
      filter: drop-shadow(0 0 18px rgba(244,63,94,0.9)) drop-shadow(0 0 40px rgba(244,63,94,0.5));
    `;
    heartEl.textContent = '💖';
    ringWrap.appendChild(heartEl);
    card.appendChild(ringWrap);

    // ── Date chip ──────────────────────────────────────────────────────────
    const chip = document.createElement('div');
    chip.className = 'ilu-line';
    chip.style.cssText = `
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 2.5px;
      text-transform: uppercase;
      color: rgba(253,186,116,0.9);
      background: rgba(251,146,60,0.1);
      border: 1px solid rgba(251,146,60,0.25);
      border-radius: 999px;
      padding: 5px 16px;
      margin-bottom: 20px;
    `;
    chip.textContent = '14 Nov 2024 → Today';
    card.appendChild(chip);

    // ── Counter block ──────────────────────────────────────────────────────
    const counterWrap = document.createElement('div');
    counterWrap.className = 'ilu-line';
    counterWrap.style.cssText = `
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 18px;
      margin-bottom: 6px;
      line-height: 1;
      width: 100%;
      padding: 0 8px;
      box-sizing: border-box;
    `;

    const countNum = document.createElement('span');
    countNum.className = 'days-counter-number';
    countNum.style.cssText = `
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 76px;
      font-weight: 800;
      line-height: 1;
      background: linear-gradient(135deg, #ffffff 0%, #fecdd3 45%, #f9a8d4 100%);
      background-size: 200% auto;
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
      letter-spacing: -2px;
      animation: iluShimmer 3s linear infinite;
      font-variant-numeric: tabular-nums;
      min-width: 0;
      flex-shrink: 1;
    `;
    countNum.textContent = '0';

    const unitStack = document.createElement('div');
    unitStack.style.cssText = `
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      justify-content: center;
      gap: 4px;
      padding-bottom: 6px;
      flex-shrink: 0;
    `;

    const unitTop = document.createElement('span');
    unitTop.style.cssText = `
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 3px;
      text-transform: uppercase;
      color: rgba(253,186,116,0.95);
    `;
    unitTop.textContent = 'DAYS';

    const unitSub = document.createElement('span');
    unitSub.style.cssText = `
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: rgba(244,63,94,0.7);
    `;
    unitSub.textContent = 'TOGETHER';

    unitStack.appendChild(unitTop);
    unitStack.appendChild(unitSub);
    counterWrap.appendChild(countNum);
    counterWrap.appendChild(unitStack);
    card.appendChild(counterWrap);

    // ── Animated tick dots (loading feel during count-up) ──────────────────
    const dots = document.createElement('div');
    dots.style.cssText = 'display: flex; gap: 5px; justify-content: center; margin-bottom: 20px;';
    [0, 0.2, 0.4].forEach((delay) => {
      const d = document.createElement('div');
      d.style.cssText = `
        width: 5px; height: 5px; border-radius: 50%;
        background: rgba(244,63,94,0.6);
        animation: iluDotBlink 1.2s ${delay}s ease-in-out infinite;
      `;
      dots.appendChild(d);
    });
    card.appendChild(dots);

    // ── Message / quote ────────────────────────────────────────────────────
    const msgLine = document.createElement('div');
    msgLine.className = 'ilu-line';
    msgLine.style.cssText = `
      font-family: 'Fraunces', Georgia, serif;
      font-size: 18px;
      font-weight: 600;
      font-style: italic;
      color: rgba(242, 244, 250, 0.92);
      letter-spacing: 0.2px;
      line-height: 1.35;
      margin-bottom: 24px;
    `;
    msgLine.textContent = customMessage || 'I love you';
    card.appendChild(msgLine);

    // ── Divider ─────────────────────────────────────────────────────────────
    const divider = document.createElement('div');
    divider.className = 'ilu-line';
    divider.style.cssText = `
      width: 100%;
      height: 1px;
      background: linear-gradient(90deg, transparent, rgba(255,255,255,0.10), transparent);
      margin-bottom: 16px;
    `;
    card.appendChild(divider);

    // ── Dismiss hint ─────────────────────────────────────────────────────────
    const hint = document.createElement('div');
    hint.className = 'ilu-line';
    hint.style.cssText = `
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 11px;
      font-weight: 500;
      color: rgba(148,163,184,0.6);
      letter-spacing: 0.6px;
      display: flex;
      align-items: center;
      gap: 6px;
    `;
    hint.innerHTML = `<span style="font-size:14px">✦</span> tap anywhere or press any key <span style="font-size:14px">✦</span>`;
    card.appendChild(hint);

    overlay.appendChild(card);
    (ctx.container || root).appendChild(overlay);
    activeOverlay = overlay;

    // ── Count-up animation ──────────────────────────────────────────────────
    cancelCountUpAnim();
    const animDuration = 1800;
    const animStart = typeof performance !== 'undefined' ? performance.now() : Date.now();

    function tick() {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const progress = Math.min(1.0, (now - animStart) / animDuration);
      // Expo ease out — fast at start, slow landing
      const ease = progress === 1.0 ? 1.0 : 1 - Math.pow(2, -10 * progress);
      const currentVal = Math.round(ease * totalDays);
      countNum.textContent = currentVal.toLocaleString();
      if (progress >= 1.0) {
        activeCountUpAnimId = null;
        dots.style.opacity = '0';
        dots.style.transition = 'opacity 0.4s ease';
      } else if (typeof requestAnimationFrame !== 'undefined') {
        activeCountUpAnimId = requestAnimationFrame(tick);
      }
    }
    if (typeof requestAnimationFrame !== 'undefined') {
      activeCountUpAnimId = requestAnimationFrame(tick);
    } else {
      countNum.textContent = totalDays.toLocaleString();
    }

    // ── Fade in on next microtask ──────────────────────────────────────────
    safeTimeout(() => {
      overlay.style.opacity = '1';
      card.style.transform = 'scale(1) translateY(0)';
    }, 20);

    // ── Dismiss ────────────────────────────────────────────────────────────
    function dismiss() {
      cleanupDismiss();
      cancelCountUpAnim();
      overlay.style.opacity = '0';
      card.style.transform = 'scale(0.88) translateY(20px)';

      safeTimeout(() => {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        if (activeOverlay === overlay) activeOverlay = null;
      }, 500);
    }

    const onPointerDownDismiss = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      dismiss();
    };
    const onKeyDownDismiss = (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      dismiss();
    };

    function cleanupDismiss() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', onPointerDownDismiss);
        window.removeEventListener('keydown', onKeyDownDismiss);
      }
    }

    dismissListeners.push(cleanupDismiss);

    safeTimeout(() => {
      if (typeof window !== 'undefined') {
        window.addEventListener('pointerdown', onPointerDownDismiss, { once: true });
        window.addEventListener('keydown', onKeyDownDismiss, { once: true });
      }
    }, 200);
  }

  // ── 7. Replay: done -> idle (also callable from running for backward compat) ─
  function replayFromDone() {
    if (state !== 'done' && state !== 'running') return;

    clearAllTimers();
    clearAllUpdaters();
    cancelCountUpAnim();
    if (ctx.pacing?.setProfile) {
      ctx.pacing.setProfile(null);
    }

    // Dismiss overlay if still visible.
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
      activeOverlay = null;
    }
    dismissListeners.forEach((cleanup) => cleanup());
    dismissListeners.length = 0;

    // Clear lingering hearts.
    if (activeHeartsMesh) {
      scene.remove(activeHeartsMesh);
      activeHeartsMesh.dispose();
      activeHeartsMesh = null;
    }
    heartParticles = [];

    // Return block from jengaGroup back to rightArmPivot.
    returnBlockToHand();
    const restoredHeld = getHeldBlock();
    if (restoredHeld) restoredHeld.visible = true;

    // Reset arm pose and position.
    const armPivot = getArmPivot();
    if (armPivot) {
      armPivot.rotation.x = 0;
      armPivot.rotation.y = 0;
      armPivot.rotation.z = 0;
      if (_origArmPos) {
        armPivot.position.copy(_origArmPos);
      }
    }
    const boy = ctx.characters?.boy;
    if (boy?.upperBody) {
      boy.upperBody.rotation.set(0, 0, 0);
      boy.upperBody.position.z = 0;
    }
    if (boy?.headGroup) {
      boy.headGroup.rotation.set(0, 0, 0);
    }

    isPlaying = false;
    state = 'idle';
    syncButtonLabel();
  }

  // ── Public API ────────────────────────────────────────────────────────────
  ctx.cutscene = {
    trigger: triggerCutscene,
    play: triggerCutscene,
    replay: replayFromDone,
    /** @deprecated kept for backward compat – use replay() */
    reset: replayFromDone,
    isPlaying: () => isPlaying,
    getState: () => state,
    getActiveTimers: () => activeTimers,
    getDaysSinceFirstDate,
    /** Returns the slot position in world coords (for logging/tests) */
    getSlotWorldPos() {
      const jg = getJengaGroup();
      if (!jg) return null;
      const v = new THREE.Vector3(SLOT_LOCAL.x, SLOT_LOCAL.y, SLOT_LOCAL.z);
      return v.applyMatrix4(jg.matrixWorld);
    }
  };

  // Initial label
  syncButtonLabel();

  // ── 8. Full Disposer ──────────────────────────────────────────────────────
  ctx.addDisposer?.(() => {
    clearAllTimers();
    clearAllUpdaters();
    cancelCountUpAnim();
    if (ctx.pacing?.setProfile) {
      ctx.pacing.setProfile(null);
    }
    const heldBlock = getHeldBlock();
    if (heldBlock) heldBlock.visible = true;

    isPlaying = false;
    state = 'idle';
    activeTimers.length = 0;
    dismissListeners.forEach((cleanup) => cleanup());
    dismissListeners.length = 0;

    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
      activeOverlay = null;
    }

    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      const styleEl = document.getElementById('ilu-overlay-styles');
      if (styleEl && styleEl.parentNode) {
        styleEl.parentNode.removeChild(styleEl);
      }
    }

    if (activeHeartsMesh) {
      scene.remove(activeHeartsMesh);
      activeHeartsMesh.dispose();
      activeHeartsMesh = null;
    }

    if (cutsceneBtn && cutsceneBtn.parentNode) {
      cutsceneBtn.parentNode.removeChild(cutsceneBtn);
    }

    disposables.forEach((d) => d?.dispose?.());
    delete ctx.cutscene;
  });

  return ctx.cutscene;
}
