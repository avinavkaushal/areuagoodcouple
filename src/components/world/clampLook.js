const DEG2RAD = Math.PI / 180;

export const DEFAULT_HEAD_LIMITS = {
  maxYaw: 65 * DEG2RAD,
  minYaw: -65 * DEG2RAD,
  maxPitchDown: 35 * DEG2RAD,
  maxPitchUp: -25 * DEG2RAD,
  deadzone: 2 * DEG2RAD
};

export const DEFAULT_EYE_LIMITS = {
  maxOffsetFraction: 0.25,
  maxYaw: 20 * DEG2RAD,
  minYaw: -20 * DEG2RAD,
  maxPitchDown: 15 * DEG2RAD,
  maxPitchUp: -15 * DEG2RAD,
  deadzone: 1 * DEG2RAD
};

/**
 * Clamps a look direction in local coordinates to safe anatomical limits.
 *
 * @param {{x: number, y: number, z: number}} localDir - Direction vector in head parent's local space
 * @param {Object} [limits] - Clamping limits
 * @param {'z'|'x'} [forwardAxis='z'] - Model's forward axis in local space ('z' for Cat A, 'x' for Cat B & Dog)
 * @returns {{ yaw: number, pitch: number, isWithinLimit: boolean, rawYaw: number, rawPitch: number }}
 */
export function clampLook(localDir, limits = DEFAULT_HEAD_LIMITS, forwardAxis = 'z') {
  let fwd, right, up;
  if (forwardAxis === 'x') {
    fwd = localDir.x;
    right = -localDir.z;
    up = localDir.y;
  } else {
    fwd = localDir.z;
    right = localDir.x;
    up = localDir.y;
  }

  const horizDist = Math.hypot(fwd, right);
  const rawYaw = Math.atan2(right, fwd);
  const rawPitch = Math.atan2(-up, horizDist);

  const maxYaw = limits.maxYaw ?? 65 * DEG2RAD;
  const minYaw = limits.minYaw ?? -65 * DEG2RAD;
  const maxPitchDown = limits.maxPitchDown ?? 35 * DEG2RAD;
  const maxPitchUp = limits.maxPitchUp ?? -25 * DEG2RAD;

  const isWithinLimit = rawYaw >= minYaw && rawYaw <= maxYaw && rawPitch >= maxPitchUp && rawPitch <= maxPitchDown;

  let clampedYaw = Math.max(minYaw, Math.min(maxYaw, rawYaw));
  let clampedPitch = Math.max(maxPitchUp, Math.min(maxPitchDown, rawPitch));

  if (limits.deadzone && Math.abs(clampedYaw) < limits.deadzone) {
    clampedYaw = 0;
  }
  if (limits.deadzone && Math.abs(clampedPitch) < limits.deadzone) {
    clampedPitch = 0;
  }

  return {
    yaw: clampedYaw,
    pitch: clampedPitch,
    isWithinLimit,
    rawYaw,
    rawPitch
  };
}
