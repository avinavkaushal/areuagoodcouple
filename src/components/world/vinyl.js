// src/components/world/vinyl.js
// Vintage Vinyl Player module: Beautiful 3D turntable sitting on the cafe counter shelf desk.
// Plays /sfx/lofi.mp3 on click or via contextual [E] button, with spinning vinyl disc,
// tonearm movement, LED indicator, and floating musical note particles.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { makeBrushedMetalMaps, makeVinylLabelTexture } from './pbrTextures.js';

export function setupVinyl(ctx) {
  const { scene } = ctx;
  const vinylGroup = new THREE.Group();
  vinylGroup.name = 'vinylPlayerGroup';
  vinylGroup.userData.excludeFromMerge = true;

  // Sitting on the shelf desk near the couple table (Jenga is at z=0.54-2.25, counter extends z=-3.80 to -0.40)
  // Vinyl placed comfortably on the shelf desk at z = -0.65 - 2.25 = -2.90
  const VINYL_POS = new THREE.Vector3(3.08, 0.88, -0.65 - 2.25);
  vinylGroup.position.copy(VINYL_POS);
  vinylGroup.rotation.y = -Math.PI / 2; // Facing into cafe towards sitting counter
  scene.add(vinylGroup);
  ctx.vinylPos = VINYL_POS;

  const disposables = [];
  let isPlaying = false;
  let audioEl = null;
  let audioErrorHandler = null;

  const baseUrl = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL)
    ? import.meta.env.BASE_URL.replace(/\/$/, '')
    : '';
  const LOFI_SFX_URL = `${baseUrl}/sfx/lofi.mp3`;

  // 1. Audio Element Setup
  function initAudio() {
    if (typeof Audio === 'undefined') return;
    if (!audioEl) {
      try {
        audioEl = new Audio(LOFI_SFX_URL);
        audioEl.loop = true;
        const muted = ctx.audio?.isMuted ? ctx.audio.isMuted() : false;
        audioEl.volume = muted ? 0.0 : 0.35;
        audioErrorHandler = (err) => {
          console.warn('[Vinyl] Error loading /sfx/lofi.mp3:', err);
          if (isPlaying) revertPlayingUI();
        };
        audioEl.addEventListener('error', audioErrorHandler);
      } catch (e) {
        console.warn('[Vinyl] Audio initialization error:', e);
      }
    }
  }

  // 2. Turntable Materials
  const woodBaseMat = new THREE.MeshStandardMaterial({
    color: 0x3d271d, // Rich retro teak wood
    roughness: 0.38,
    metalness: 0.1
  });
  disposables.push(woodBaseMat);

  const brushedPlate = makeBrushedMetalMaps({ size: 256, repeat: [2, 2], strength: 0.65 });
  const topPlateMat = new THREE.MeshStandardMaterial({
    color: 0x242428, // Dark brushed aluminum top faceplate
    metalness: 0.78,
    roughness: 0.28,
    normalMap: brushedPlate.normalMap || null,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: brushedPlate.roughnessMap || null
  });
  disposables.push(topPlateMat);

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe4e4e7, // Polished chrome accents
    metalness: 0.92,
    roughness: 0.15
  });
  disposables.push(chromeMat);

  const vinylDiscMat = new THREE.MeshStandardMaterial({
    color: 0x09090b, // Deep black vinyl
    metalness: 0.35,
    roughness: 0.22
  });
  disposables.push(vinylDiscMat);

  const vinylLabelTex = makeVinylLabelTexture(256);
  const labelMat = new THREE.MeshStandardMaterial({
    color: vinylLabelTex ? 0xffffff : 0xe11d48,
    map: vinylLabelTex || null,
    metalness: 0.08,
    roughness: 0.42
  });
  disposables.push(labelMat);

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x3f3f46,
    emissive: 0x000000,
    emissiveIntensity: 0.0,
    roughness: 0.2
  });
  disposables.push(ledMat);

  // 3. Chassis Geometries
  // Wooden Base
  const baseGeo = new RoundedBoxGeometry(0.32, 0.042, 0.28, 2, 0.012);
  disposables.push(baseGeo);
  const baseMesh = new THREE.Mesh(baseGeo, woodBaseMat);
  baseMesh.position.y = 0.021;
  baseMesh.castShadow = false;
  baseMesh.receiveShadow = true;
  vinylGroup.add(baseMesh);

  // Top Inset Metal Plate
  const plateGeo = new THREE.BoxGeometry(0.30, 0.003, 0.26);
  disposables.push(plateGeo);
  const plateMesh = new THREE.Mesh(plateGeo, topPlateMat);
  plateMesh.position.y = 0.043;
  plateMesh.receiveShadow = true;
  vinylGroup.add(plateMesh);

  // 4 Rubber Feet
  const footGeo = new THREE.CylinderGeometry(0.012, 0.01, 0.008, 10);
  disposables.push(footGeo);
  const footMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
  disposables.push(footMat);
  [
    [-0.13, -0.11],
    [0.13, -0.11],
    [-0.13, 0.11],
    [0.13, 0.11]
  ].forEach(([fx, fz]) => {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, 0.004, fz);
    vinylGroup.add(foot);
  });

  // 4. Platter & Rotating Vinyl Disc
  const platterGeo = new THREE.CylinderGeometry(0.098, 0.098, 0.008, 32);
  disposables.push(platterGeo);
  const platterMesh = new THREE.Mesh(platterGeo, chromeMat);
  platterMesh.position.set(-0.045, 0.048, 0.0);
  vinylGroup.add(platterMesh);

  // Rotating record container
  const recordGroup = new THREE.Group();
  recordGroup.position.set(-0.045, 0.054, 0.0);
  vinylGroup.add(recordGroup);

  const discGeo = new THREE.CylinderGeometry(0.094, 0.094, 0.003, 36);
  disposables.push(discGeo);
  const discMesh = new THREE.Mesh(discGeo, vinylDiscMat);
  recordGroup.add(discMesh);

  // Grooves visual accent ring
  const grooveGeo = new THREE.RingGeometry(0.042, 0.088, 32);
  grooveGeo.rotateX(-Math.PI / 2);
  disposables.push(grooveGeo);
  const grooveMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.15,
    metalness: 0.6,
    side: THREE.DoubleSide
  });
  disposables.push(grooveMat);
  const grooveMesh = new THREE.Mesh(grooveGeo, grooveMat);
  grooveMesh.position.y = 0.002;
  recordGroup.add(grooveMesh);

  // Center Album Label
  const labelGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.004, 24);
  disposables.push(labelGeo);
  const labelMesh = new THREE.Mesh(labelGeo, labelMat);
  labelMesh.position.y = 0.0025;
  recordGroup.add(labelMesh);

  // Center Spindle Pin
  const spindleGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.016, 12);
  disposables.push(spindleGeo);
  const spindle = new THREE.Mesh(spindleGeo, chromeMat);
  spindle.position.set(-0.045, 0.058, 0.0);
  vinylGroup.add(spindle);

  // 5. Tonearm Assembly
  const armBaseGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.018, 16);
  disposables.push(armBaseGeo);
  const armBase = new THREE.Mesh(armBaseGeo, chromeMat);
  armBase.position.set(0.095, 0.052, -0.075);
  vinylGroup.add(armBase);

  // Tonearm pivot group (rotates towards record on play)
  const armPivot = new THREE.Group();
  armPivot.position.set(0.095, 0.062, -0.075);
  armPivot.rotation.y = -0.32; // Rest angle
  vinylGroup.add(armPivot);

  // Counterweight
  const weightGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.022, 16);
  weightGeo.rotateX(Math.PI / 2);
  disposables.push(weightGeo);
  const weight = new THREE.Mesh(weightGeo, chromeMat);
  weight.position.set(0, 0, -0.02);
  armPivot.add(weight);

  // Arm Tube
  const tubeGeo = new THREE.CylinderGeometry(0.002, 0.002, 0.125, 8);
  tubeGeo.rotateX(Math.PI / 2);
  disposables.push(tubeGeo);
  const tube = new THREE.Mesh(tubeGeo, chromeMat);
  tube.position.set(0, 0, 0.045);
  armPivot.add(tube);

  // Headshell / Stylus Cartridge
  const headGeo = new THREE.BoxGeometry(0.008, 0.006, 0.018);
  disposables.push(headGeo);
  const headMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.4 });
  disposables.push(headMat);
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.set(-0.003, -0.002, 0.11);
  armPivot.add(head);

  // Needle pin
  const needleGeo = new THREE.CylinderGeometry(0.0008, 0.0008, 0.006, 6);
  disposables.push(needleGeo);
  const needle = new THREE.Mesh(needleGeo, chromeMat);
  needle.position.set(-0.003, -0.006, 0.115);
  armPivot.add(needle);

  // 6. Dials & Status LED
  const dialGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.012, 16);
  disposables.push(dialGeo);
  const dial = new THREE.Mesh(dialGeo, chromeMat);
  dial.position.set(0.105, 0.048, 0.045);
  vinylGroup.add(dial);

  const speedSwitchGeo = new THREE.BoxGeometry(0.005, 0.008, 0.012);
  disposables.push(speedSwitchGeo);
  const speedSwitch = new THREE.Mesh(speedSwitchGeo, chromeMat);
  speedSwitch.position.set(0.105, 0.047, 0.08);
  vinylGroup.add(speedSwitch);

  const ledGeo = new THREE.SphereGeometry(0.0045, 12, 12);
  disposables.push(ledGeo);
  const led = new THREE.Mesh(ledGeo, ledMat);
  led.position.set(0.105, 0.046, 0.105);
  vinylGroup.add(led);

  // 7. Floating Musical Notes & Warm Particles
  const NOTES_COUNT = 16;
  const notesGeo = new THREE.BufferGeometry();
  disposables.push(notesGeo);
  const notePositions = new Float32Array(NOTES_COUNT * 3);
  const noteVelocities = [];

  for (let i = 0; i < NOTES_COUNT; i++) {
    notePositions[i * 3 + 0] = (Math.random() - 0.5) * 0.15;
    notePositions[i * 3 + 1] = 0.08 + Math.random() * 0.35;
    notePositions[i * 3 + 2] = (Math.random() - 0.5) * 0.15;
    noteVelocities.push({
      vy: 0.12 + Math.random() * 0.15,
      vx: (Math.random() - 0.5) * 0.05,
      vz: (Math.random() - 0.5) * 0.05,
      life: Math.random()
    });
  }
  notesGeo.setAttribute('position', new THREE.BufferAttribute(notePositions, 3));

  // Small procedural canvas for glowing music note texture
  let noteTex = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx2d = c.getContext('2d');
    if (ctx2d) {
      ctx2d.font = '36px sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText('🎵', 32, 32);
      noteTex = new THREE.CanvasTexture(c);
      disposables.push(noteTex);
    }
  }

  const notesMat = new THREE.PointsMaterial({
    size: 0.065,
    map: noteTex,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    color: 0xfbbf24
  });
  disposables.push(notesMat);

  const notesParticles = new THREE.Points(notesGeo, notesMat);
  notesParticles.position.set(-0.045, 0.05, 0.0);
  vinylGroup.add(notesParticles);

  // 8. Play / Pause Control Logic
  function revertPlayingUI() {
    isPlaying = false;
    ctx.isVinylPlaying = false;
    ledMat.color.setHex(0x3f3f46);
    ledMat.emissive.setHex(0x000000);
    ledMat.emissiveIntensity = 0.0;
    if (typeof ctx.updateUiVinyl === 'function') {
      ctx.updateUiVinyl();
    }
  }

  function setPlaying(play) {
    isPlaying = Boolean(play);
    ctx.isVinylPlaying = isPlaying;

    initAudio();

    if (isPlaying) {
      // Turn on LED
      ledMat.color.setHex(0x22c55e);
      ledMat.emissive.setHex(0x22c55e);
      ledMat.emissiveIntensity = 2.5;

      // Start Audio
      if (audioEl) {
        const muted = ctx.audio?.isMuted ? ctx.audio.isMuted() : false;
        audioEl.volume = muted ? 0.0 : 0.35;
        const playPromise = audioEl.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err) => {
            console.warn('[Vinyl] Autoplay catch:', err);
            if (isPlaying) revertPlayingUI();
          });
        }
      }
      // Note: Toast popup removed per user request
    } else {
      // Turn off LED
      ledMat.color.setHex(0x3f3f46);
      ledMat.emissive.setHex(0x000000);
      ledMat.emissiveIntensity = 0.0;

      // Pause Audio
      if (audioEl) {
        audioEl.pause();
      }
      // Note: Toast popup removed per user request
    }

    if (typeof ctx.updateUiVinyl === 'function') {
      ctx.updateUiVinyl();
    }
  }

  const onVisibilityChange = () => {
    if (typeof document === 'undefined' || !audioEl || !isPlaying) return;
    if (document.hidden) {
      audioEl.pause();
    } else {
      const muted = ctx.audio?.isMuted ? ctx.audio.isMuted() : false;
      audioEl.volume = muted ? 0.0 : 0.35;
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          console.warn('[Vinyl] Resume playback failed:', err);
          if (isPlaying) revertPlayingUI();
        });
      }
    }
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  function toggle() {
    setPlaying(!isPlaying);
  }

  // 9. Animation Updater
  let currentArmAngle = -0.32;
  const targetPlayingAngle = 0.24;
  const targetRestAngle = -0.32;

  ctx.addUpdater((dt) => {
    // A. Smooth tonearm rotation
    const targetAngle = isPlaying ? targetPlayingAngle : targetRestAngle;
    currentArmAngle += (targetAngle - currentArmAngle) * Math.min(1.0, dt * 4.0);
    armPivot.rotation.y = currentArmAngle;

    // B. Vinyl record spin
    if (isPlaying) {
      recordGroup.rotation.y += dt * 3.6; // ~33 RPM aesthetic spin

      // C. Floating notes
      notesMat.opacity = Math.min(0.9, notesMat.opacity + dt * 2.0);
      const pos = notesGeo.attributes.position.array;
      for (let i = 0; i < NOTES_COUNT; i++) {
        const vel = noteVelocities[i];
        vel.life += dt * 0.8;
        pos[i * 3 + 1] += vel.vy * dt;
        pos[i * 3 + 0] += vel.vx * dt;
        pos[i * 3 + 2] += vel.vz * dt;

        if (pos[i * 3 + 1] > 0.45 || vel.life > 1.0) {
          pos[i * 3 + 0] = (Math.random() - 0.5) * 0.12;
          pos[i * 3 + 1] = 0.06;
          pos[i * 3 + 2] = (Math.random() - 0.5) * 0.12;
          vel.life = 0;
        }
      }
      notesGeo.attributes.position.needsUpdate = true;
    } else {
      notesMat.opacity = Math.max(0.0, notesMat.opacity - dt * 3.0);
    }
  });

  // 10. Interactive Raycaster Registry
  if (ctx.interactive?.register) {
    ctx.interactive.register(baseMesh, {
      id: 'vinyl_player',
      label: 'Vintage Vinyl Player 🎵',
      onClick: () => {
        toggle();
      }
    });
    ctx.interactive.register(discMesh, {
      id: 'vinyl_disc',
      label: 'Vinyl Record: Lo-Fi Chill Beats 🎵',
      onClick: () => {
        toggle();
      }
    });
  }

  const api = {
    group: vinylGroup,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    toggle,
    isPlaying: () => isPlaying,
    getAudioElement: () => audioEl,
    setMuted: (muted) => {
      if (audioEl) {
        audioEl.volume = muted ? 0.0 : 0.35;
      }
    },
    position: VINYL_POS
  };

  ctx.vinyl = api;
  ctx.isVinylPlaying = false;

  // Cleanup disposer
  ctx.addDisposer?.(() => {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (audioEl) {
      try {
        if (audioErrorHandler) {
          audioEl.removeEventListener('error', audioErrorHandler);
          audioErrorHandler = null;
        }
        audioEl.pause();
        if (typeof audioEl.removeAttribute === 'function') {
          audioEl.removeAttribute('src');
        }
        if (typeof audioEl.load === 'function') {
          audioEl.load();
        }
      } catch (e) {
        void e;
      }
      audioEl = null;
    }
    if (vinylGroup.parent) {
      vinylGroup.parent.remove(vinylGroup);
    }
    disposables.forEach((d) => {
      try {
        d?.dispose?.();
      } catch (e) {
        void e;
      }
    });
    delete ctx.vinyl;
    delete ctx.isVinylPlaying;
  });

  return api;
}
