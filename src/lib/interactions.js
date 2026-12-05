/**
 * Global, delegated interaction engine for the liquid-glass UI.
 *
 * Clean, efficient, and lightweight:
 *  - Scroll parallax: sets --scroll (0..1 page progress) on the ambient layer.
 *  - Reveal: adds `.is-visible` to `[data-reveal]` elements entering the viewport.
 *  - Refraction: flags Chromium so SVG backdrop refraction can be enabled.
 */

import { getPrefersReducedMotion, subscribeToReducedMotion } from './motion.js';

export function checkAmbientBarrier(
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null
) {
  if (!win || !doc) return false;

  const unifiedEl = doc.getElementById('unified');
  const milestonesEl = doc.getElementById('milestones');
  const exportGuideEl = doc.getElementById('export-guide');

  // Results screen: trigger when scrolled halfway through Unified or almost reaching Milestones
  if (unifiedEl || milestonesEl) {
    if (unifiedEl) {
      const uRect = unifiedEl.getBoundingClientRect();
      // Halfway through Unified: midpoint reached/passed viewport center or top scrolled into 2nd half
      const halfwayUnified =
        uRect.top + uRect.height * 0.5 <= win.innerHeight * 0.5 ||
        uRect.top <= -(uRect.height * 0.35);
      if (halfwayUnified) return true;
    }
    if (milestonesEl) {
      const mRect = milestonesEl.getBoundingClientRect();
      // Almost reaching Milestones: milestone top is close to entering or within viewport
      const nearMilestones = mRect.top <= win.innerHeight + 150;
      if (nearMilestones) return true;
    }
    return false;
  }

  // Landing screen fallback: fade in when scrolled past hero towards export guide/FAQ
  if (exportGuideEl) {
    const egRect = exportGuideEl.getBoundingClientRect();
    return egRect.top <= win.innerHeight * 0.85 || (win.scrollY || 0) > 250;
  }

  // Generic fallback if neither story nor landing is mounted
  return (win.scrollY || 0) > 300;
}

function setupScrollProgress(win, doc, reducedMotion) {
  const root = doc.documentElement;
  let frame = null;

  const update = () => {
    frame = null;
    const ambientEl = doc.querySelector('.ambient');
    if (!ambientEl) return;

    ambientEl.classList.toggle('is-visible', checkAmbientBarrier(win, doc));
    if (reducedMotion()) {
      ambientEl.style.removeProperty('--scroll');
      return;
    }
    const max = Math.max(1, root.scrollHeight - win.innerHeight);
    const progress = Math.min(1, Math.max(0, win.scrollY / max));
    ambientEl.style.setProperty('--scroll', progress.toFixed(4));
  };
  const scheduleUpdate = () => {
    if (!doc.hidden && frame === null) frame = win.requestAnimationFrame(update);
  };
  const cancelUpdate = () => {
    if (frame === null) return;
    win.cancelAnimationFrame(frame);
    frame = null;
  };
  const syncVisibility = () => {
    root.classList.toggle('motion-page-hidden', doc.hidden);
    if (doc.hidden) cancelUpdate();
    else scheduleUpdate();
  };
  win.addEventListener('scroll', scheduleUpdate, { passive: true });
  win.addEventListener('resize', scheduleUpdate, { passive: true });
  doc.addEventListener('visibilitychange', syncVisibility);

  const mo = win.MutationObserver && new win.MutationObserver(scheduleUpdate);
  if (doc.body) {
    mo?.observe(doc.body, { childList: true, subtree: true });
  }

  root.classList.toggle('motion-page-hidden', doc.hidden);
  if (!doc.hidden) update();
  return {
    scheduleUpdate,
    cleanup() {
      win.removeEventListener('scroll', scheduleUpdate);
      win.removeEventListener('resize', scheduleUpdate);
      doc.removeEventListener('visibilitychange', syncVisibility);
      root.classList.remove('motion-page-hidden');
      mo?.disconnect();
      cancelUpdate();
    },
  };
}

function setupReveal(win, doc) {
  const root = doc.documentElement;
  if (!win.IntersectionObserver) return;

  const io = new win.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
  );

  const observeAll = (scope) => {
    scope.querySelectorAll?.('[data-reveal]:not(.is-visible)').forEach((el) => io.observe(el));
  };

  observeAll(doc);
  root.classList.add('reveal-ready');

  // Pick up sections that mount later (after upload, platform switch, etc.)
  const mo = win.MutationObserver && new win.MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches?.('[data-reveal]')) io.observe(node);
        observeAll(node);
      });
    }
  });
  if (doc.body) mo?.observe(doc.body, { childList: true, subtree: true });

  return () => {
    io.disconnect();
    mo?.disconnect();
    root.classList.remove('reveal-ready');
  };
}

function setupRefractionFlag(win, doc) {
  const brands = win.navigator?.userAgentData?.brands || [];
  const isChromium = brands.some((b) => /Chromium/i.test(b.brand));
  if (isChromium) doc.documentElement.classList.add('supports-refraction');
}

/** Install all global interactions. Returns a cleanup function. */
export function installInteractions(win = globalThis.window, doc = globalThis.document) {
  if (!win || !doc) return () => {};
  setupRefractionFlag(win, doc);
  let reducedMotion = getPrefersReducedMotion(win);
  let stopReveal = reducedMotion ? undefined : setupReveal(win, doc);
  const ambient = setupScrollProgress(win, doc, () => reducedMotion);

  const unsubscribe = subscribeToReducedMotion(() => {
    reducedMotion = getPrefersReducedMotion(win);
    stopReveal?.();
    stopReveal = reducedMotion ? undefined : setupReveal(win, doc);
    ambient.scheduleUpdate();
  }, win);

  return () => {
    unsubscribe();
    stopReveal?.();
    ambient.cleanup();
  };
}
