// src/components/mountScene.js

export function mountScene(root, startScene, { onLoaded, onError, ...sceneOptions } = {}) {
  let dispose = null;
  let cancelled = false;
  let rafId = null;

  const schedule = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : (cb) => setTimeout(cb, 0);

  const cancel = typeof cancelAnimationFrame === 'function'
    ? cancelAnimationFrame
    : (id) => clearTimeout(id);

  async function init() {
    rafId = null;
    if (!root || cancelled) return;
    try {
      const cleanup = await startScene(root, sceneOptions);
      if (cancelled) {
        if (typeof cleanup === 'function') {
          try {
            cleanup();
          } catch (e) {
            console.warn('Error during scene cleanup after cancel:', e);
          }
        }
      } else {
        dispose = cleanup;
        if (typeof onLoaded === 'function') {
          try {
            onLoaded();
          } catch (cbErr) {
            console.error('Error in onLoaded callback:', cbErr);
            if (!cancelled && typeof onError === 'function') {
              onError(cbErr);
            }
            if (dispose) {
              try { dispose(); } catch (e) { console.warn('Error disposing after onLoaded failure:', e); }
              dispose = null;
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to start 3D scene:', err?.stack || err);
      if (!cancelled && typeof onError === 'function') {
        onError(err);
      }
    }
  }

  rafId = schedule(init);

  return function cleanup() {
    cancelled = true;
    if (rafId !== null) {
      cancel(rafId);
      rafId = null;
    }
    if (dispose) {
      try {
        dispose();
      } catch (e) {
        console.warn('Error during scene disposal:', e);
      }
      dispose = null;
    }
  };
}
