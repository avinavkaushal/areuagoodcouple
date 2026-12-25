import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createContext(root) {
  // Desktop tier detection: adaptive quality steps down on hardwareConcurrency <= 4
  const LOW = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 4;

  const container = document.createElement('div');
  container.className = 'canvas-container';
  container.style.width = '100%';
  container.style.height = '100%';
  container.style.position = 'relative';
  container.style.overflow = 'hidden';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0d16);
  // Distance fog whose color syncs with sky horizon (cool dark navy-slate at dusk: 70% at 150m, 95% at 250m)
  scene.fog = new THREE.FogExp2(0x1a1d26, 0.0076);

  const width = root.clientWidth || window.innerWidth;
  const height = root.clientHeight || window.innerHeight;

  const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 850);
  camera.position.set(0.5, 2.5, 9.5 - 2.25);

  const renderer = new THREE.WebGLRenderer({
    antialias: !LOW,
    powerPreference: 'high-performance',
    alpha: false
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, LOW ? 1.25 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);
  root.appendChild(container);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0.3, 1.35, 0.3 - 2.25);
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.minPolarAngle = 0.04;
  controls.minDistance = 0.6;
  controls.maxDistance = 55;

  // If ?sky query flag present, orient camera toward the horizon and up for sky inspection
  const isSky = typeof window !== 'undefined' && window.location && window.location.search.includes('sky');
  if (isSky) {
    controls.minPolarAngle = 0.01;
    controls.target.set(0.3, 12.0, -25.0);
    camera.position.set(0.5, 2.2, 12.0);
    controls.update();
  }

  const updaters = [];
  const disposers = [];
  const colliders = [];

  const ctx = {
    THREE,
    scene,
    camera,
    renderer,
    controls,
    root,
    container,
    LOW,
    updaters,
    disposers,
    colliders,
    mode: 'orbit',
    freecam: null,
    requestMode: null,
    isGateOpen: false,
    composer: null,
    useComposer: true,
    bloom: null,
    bloomPass: null,
    sky: null,
    setTimeOfDay: null,
    nightFactor: 0.8,
    qualityLevel: 3,
    qualityListeners: [],
    sceneInfo: { calls: 0, triangles: 0 },
    shadowPointLights: [],
    emissiveMaterials: [],
    addUpdater(fn, name) {
      if (name) {
        fn.__debugName = name;
      } else if (fn.name) {
        fn.__debugName = fn.name;
      } else {
        try {
          const stack = new Error().stack?.split('\n') || [];
          const callerLine = stack[2] || stack[1] || '';
          const match = callerLine.match(/([a-zA-Z0-9_-]+\.js:\d+)/);
          fn.__debugName = match ? match[1] : 'anonymous';
        } catch {
          fn.__debugName = 'anonymous';
        }
      }
      updaters.push(fn);
    },
    addDisposer(fn) {
      disposers.push(fn);
    },
    addBoxCollider(boundsOrObject, extra = {}) {
      let minX, maxX, minZ, maxZ;
      if (boundsOrObject && boundsOrObject.isObject3D) {
        boundsOrObject.updateWorldMatrix(true, true);
        const box = new THREE.Box3().setFromObject(boundsOrObject);
        minX = box.min.x;
        maxX = box.max.x;
        minZ = box.min.z;
        maxZ = box.max.z;
      } else if (boundsOrObject && boundsOrObject.min && boundsOrObject.max) {
        minX = boundsOrObject.min.x;
        maxX = boundsOrObject.max.x;
        minZ = boundsOrObject.min.z;
        maxZ = boundsOrObject.max.z;
      } else if (boundsOrObject) {
        minX = boundsOrObject.minX;
        maxX = boundsOrObject.maxX;
        minZ = boundsOrObject.minZ;
        maxZ = boundsOrObject.maxZ;
      }
      const entry = { type: 'box', minX, maxX, minZ, maxZ, ...extra };
      colliders.push(entry);
      return entry;
    },
    addCircleCollider(x, z, r, extra = {}) {
      const entry = { type: 'circle', x, z, r, ...extra };
      colliders.push(entry);
      return entry;
    },
    shadowCallers: {},
    shadowCallersInSec: {},
    shadowCallerRates: {},
    requestShadowUpdate(reason) {
      let caller = reason;
      if (!caller) {
        try {
          const stack = new Error().stack;
          if (stack) {
            const lines = stack.split('\n');
            for (let i = 2; i < lines.length; i++) {
              const line = lines[i];
              if (!line.includes('context.js') && !line.includes('requestShadowUpdate')) {
                const match = line.trim().match(/at\s+(?:([^\s(]+)\s+\((.*?)\)|(.*?))$/);
                if (match) {
                  const fn = match[1] || match[3] || 'anonymous';
                  const rawFile = match[2] || match[3] || '';
                  const fileMatch = rawFile.match(/([a-zA-Z0-9_-]+\.jsx?)/);
                  const file = fileMatch ? fileMatch[1] : 'unknown';
                  caller = `${file}:${fn}`;
                  break;
                }
              }
            }
          }
        } catch {
          // ignore stack inspection errors
        }
      }
      caller = caller || 'unknown';
      ctx.shadowCallers[caller] = (ctx.shadowCallers[caller] || 0) + 1;
      ctx.shadowCallersInSec[caller] = (ctx.shadowCallersInSec[caller] || 0) + 1;

      if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
      if (ctx.sunLight?.shadow) ctx.sunLight.shadow.needsUpdate = true;
    }
  };

  return ctx;
}
