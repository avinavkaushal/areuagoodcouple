import { useSyncExternalStore } from 'react';
import { getPrefersReducedMotion, subscribeToReducedMotion } from '../lib/motion.js';

export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribeToReducedMotion, getPrefersReducedMotion, () => false);
}
