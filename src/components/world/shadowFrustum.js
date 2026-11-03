import * as THREE from 'three';

const _v1 = new THREE.Vector3();
const _sunDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _worldSnapOffset = new THREE.Vector3();
const _snappedFocus = new THREE.Vector3();

// Frustum configuration:
// Half-size 18m gives a 36m x 36m box centered on camera focus.
// Texel resolution at 2048x2048 map is ~0.0175m (1.75 cm/texel, exceptionally crisp).
// Culls distant street & park casters (< 60 shadow draws per preset) while keeping
// all preset casters sharp and artifact-free.
const HALF_SIZE = 18.0;
const NEAR_PLANE = 18.0;
const FAR_PLANE = 68.0;
const MOVE_THRESHOLD = 2.0; // Only recalculate when camera focus moves > 2m

/**
 * Updates the sun shadow frustum to follow the camera focus point.
 * Snaps the center to the shadow texel grid to prevent edge shimmering.
 * Only updates when the camera moves more than 2 meters (or forced).
 */
export function updateShadowFrustum(ctx, force = false) {
  const sunLight = ctx.sunLight;
  if (!sunLight || !sunLight.shadow) return;

  const camera = ctx.camera;
  if (!camera) return;

  // 1. Determine camera focus point
  const focus = _v1;
  if (ctx.controls && ctx.controls.target) {
    focus.copy(ctx.controls.target);
  } else {
    camera.getWorldDirection(focus);
    focus.multiplyScalar(10).add(camera.position);
  }

  // 2. Check if moved more than 2 meters
  if (!ctx.lastFrustumFocus) {
    ctx.lastFrustumFocus = new THREE.Vector3();
    force = true;
  }

  const distMoved = focus.distanceTo(ctx.lastFrustumFocus);
  if (!force && distMoved < MOVE_THRESHOLD) {
    return;
  }

  ctx.lastFrustumFocus.copy(focus);

  // 3. Current sun direction unit vector (from target towards light)
  _sunDir.subVectors(sunLight.position, sunLight.target.position).normalize();
  if (_sunDir.lengthSq() < 0.1) {
    _sunDir.set(-0.6, 0.7, 0.4).normalize();
  }

  const mapSize = sunLight.shadow.mapSize.x || 2048;
  const worldUnitsPerTexel = (HALF_SIZE * 2.0) / mapSize;

  // 4. Temporary orientation of shadow camera looking at focus
  const shadowCam = sunLight.shadow.camera;
  sunLight.target.position.copy(focus);
  sunLight.position.copy(focus).addScaledVector(_sunDir, 45);

  sunLight.updateMatrixWorld();
  sunLight.target.updateMatrixWorld();

  shadowCam.position.copy(sunLight.position);
  shadowCam.lookAt(sunLight.target.position);
  shadowCam.updateMatrixWorld();
  shadowCam.matrixWorldInverse.copy(shadowCam.matrixWorld).invert();

  // 5. Transform focus to shadow camera view space and snap to texel grid
  const viewFocus = focus.clone().applyMatrix4(shadowCam.matrixWorldInverse);
  const snappedX = Math.floor(viewFocus.x / worldUnitsPerTexel) * worldUnitsPerTexel;
  const snappedY = Math.floor(viewFocus.y / worldUnitsPerTexel) * worldUnitsPerTexel;
  const diffX = snappedX - viewFocus.x;
  const diffY = snappedY - viewFocus.y;

  // 6. Convert (diffX, diffY) snap offset to world coordinates using camera right and up vectors
  _camRight.setFromMatrixColumn(shadowCam.matrixWorld, 0);
  _camUp.setFromMatrixColumn(shadowCam.matrixWorld, 1);

  _worldSnapOffset.set(0, 0, 0)
    .addScaledVector(_camRight, diffX)
    .addScaledVector(_camUp, diffY);

  _snappedFocus.copy(focus).add(_worldSnapOffset);

  // 7. Apply snapped focus to sunlight and target
  sunLight.target.position.copy(_snappedFocus);
  sunLight.position.copy(_snappedFocus).addScaledVector(_sunDir, 45);

  sunLight.updateMatrixWorld();
  sunLight.target.updateMatrixWorld();

  shadowCam.position.copy(sunLight.position);
  shadowCam.lookAt(sunLight.target.position);

  // 8. Update shadow camera orthographic bounds
  shadowCam.left = -HALF_SIZE;
  shadowCam.right = HALF_SIZE;
  shadowCam.top = HALF_SIZE;
  shadowCam.bottom = -HALF_SIZE;
  shadowCam.near = NEAR_PLANE;
  shadowCam.far = FAR_PLANE;
  shadowCam.updateProjectionMatrix();
  shadowCam.updateMatrixWorld();
  shadowCam.matrixWorldInverse.copy(shadowCam.matrixWorld).invert();

  // Request shadow refresh on frustum change
  ctx.requestShadowUpdate?.('frustum-shift');
}

/**
 * Sets up shadow frustum management on ctx.
 */
export function setupShadowFrustum(ctx) {
  // Expose API on ctx
  ctx.updateShadowFrustum = (force = false) => updateShadowFrustum(ctx, force);

  // Initial calibration
  ctx.updateShadowFrustum(true);

  // Register updater to check for camera movement > 2m
  ctx.addUpdater?.(() => {
    updateShadowFrustum(ctx, false);
  });
}
