const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

export function getPrefersReducedMotion(win = globalThis.window) {
  return win?.matchMedia?.(reducedMotionQuery).matches ?? false;
}

export function subscribeToReducedMotion(onChange, win = globalThis.window) {
  const preference = win?.matchMedia?.(reducedMotionQuery);
  if (!preference) return () => {};
  if (preference.addEventListener) {
    preference.addEventListener('change', onChange);
    return () => preference.removeEventListener('change', onChange);
  }
  preference.addListener?.(onChange);
  return () => preference.removeListener?.(onChange);
}

// A decorative video can start after its first intersection report and should
// stop as soon as its page is hidden or removed.
export function observeDecorativeMotion(element, onActiveChange) {
  const doc = element.ownerDocument;
  const Observer = doc.defaultView?.IntersectionObserver;
  let intersects = !Observer;
  let active = false;
  let disposed = false;

  const sync = () => {
    const next = !disposed && intersects && !doc.hidden;
    if (next === active) return;
    active = next;
    onActiveChange(active);
  };

  const observer = Observer && new Observer(([entry]) => {
    intersects = entry.isIntersecting;
    sync();
  });
  observer?.observe(element);
  doc.addEventListener('visibilitychange', sync);
  sync();

  return () => {
    disposed = true;
    observer?.disconnect();
    doc.removeEventListener('visibilitychange', sync);
    sync();
  };
}
