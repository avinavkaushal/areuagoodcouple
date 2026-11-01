import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
  useId,
} from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import GlassButton from './GlassButton';

// Full class strings kept literal so Tailwind can see them.
const PLATFORMS = {
  whatsapp: { label: 'WhatsApp', dot: 'bg-wa-pink' },
  instagram: { label: 'Instagram', dot: 'bg-ig-pink' },
  telegram: { label: 'Telegram', dot: 'bg-tg-pink' },
};
const FALLBACK_PLATFORM = { label: 'Platform', dot: 'bg-wa-pink' };

const EMPTY = {};
const EXIT_DURATION = 0.24;
const DISMISS_DISTANCE = 75;
const DISMISS_SOFT_DISTANCE = 25;
const DISMISS_VELOCITY = 400;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const isDesktop = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(min-width: 640px)').matches;

const FOCUSABLE =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

function SettingsModal({
  isOpen,
  onClose,
  platform,
  loadedPlatforms = EMPTY,
  onAddPlatform,
  onRemovePlatform,
  rawSenders,
  currentMapping,
  onSaveMapping,
  onResetChat,
}) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const herId = `${uid}-her`;
  const himId = `${uid}-him`;

  const [herSender, setHerSender] = useState(
    () => currentMapping?.her || rawSenders?.[0] || 'Her'
  );
  const [himSender, setHimSender] = useState(
    () => currentMapping?.him || rawSenders?.[1] || 'Him'
  );
  const [isClosing, setIsClosing] = useState(false);
  // null | { type: 'remove', key } | { type: 'reset' }
  const [confirm, setConfirm] = useState(null);

  const overlayRef = useRef(null);
  const sheetRef = useRef(null);
  const closeBtnRef = useRef(null);
  const prevFocusRef = useRef(null);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const sheetDragRef = useRef({
    isDragging: false,
    startY: 0,
    currentY: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    pointerId: null,
  });

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Reset the form only when the sheet opens or the underlying names really change.
  // (currentMapping is a fresh object every App render, so it must not be a dependency.)
  const herCurrent = currentMapping?.her;
  const himCurrent = currentMapping?.him;
  const syncKey = isOpen
    ? `${herCurrent}\u0000${himCurrent}\u0000${(rawSenders || []).join('\u0001')}`
    : null;
  const [lastSyncKey, setLastSyncKey] = useState(syncKey);
  if (syncKey !== lastSyncKey) {
    setLastSyncKey(syncKey);
    if (isOpen) {
      setHerSender(herCurrent || rawSenders?.[0] || 'Her');
      setHimSender(himCurrent || rawSenders?.[1] || 'Him');
      setConfirm(null);
    }
  }

  const platformStats = useMemo(
    () =>
      Object.entries(loadedPlatforms || EMPTY).map(([key, data]) => ({
        key,
        count: (data?.messages || []).reduce(
          (n, m) => (m.type !== 'system' ? n + 1 : n),
          0
        ),
      })),
    [loadedPlatforms]
  );

  // ---- Animation: gsap only. One exit path for backdrop, X, Escape, drag, save. ----

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const sheet = sheetRef.current;
    const overlay = overlayRef.current;
    if (!sheet || !overlay) return undefined;

    closingRef.current = false;
    prevFocusRef.current = document.activeElement;

    const reduced = prefersReducedMotion();
    gsap.killTweensOf([sheet, overlay]);
    gsap.fromTo(
      overlay,
      { opacity: 0 },
      { opacity: 1, duration: reduced ? 0 : 0.2, ease: 'power1.out' }
    );
    gsap.fromTo(
      sheet,
      isDesktop()
        ? { y: 24, opacity: 0, scale: 0.97 }
        : { y: sheet.offsetHeight || 400, opacity: 1, scale: 1 },
      {
        y: 0,
        opacity: 1,
        scale: 1,
        duration: reduced ? 0 : 0.35,
        ease: 'power3.out',
      }
    );

    return () => gsap.killTweensOf([sheet, overlay]);
  }, [isOpen]);

  // Initial focus.
  useEffect(() => {
    if (!isOpen) return;
    const el = sheetRef.current?.querySelector('select') || closeBtnRef.current;
    el?.focus({ preventScroll: true });
  }, [isOpen]);

  const animateOut = useCallback((after) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);

    const sheet = sheetRef.current;
    const overlay = overlayRef.current;

    const finish = () => {
      closingRef.current = false;
      setIsClosing(false);
      onCloseRef.current?.();
      prevFocusRef.current?.focus?.({ preventScroll: true });
      if (typeof after === 'function') after();
    };

    if (!sheet || !overlay) {
      finish();
      return;
    }

    const duration = prefersReducedMotion() ? 0 : EXIT_DURATION;
    gsap.killTweensOf([sheet, overlay]);
    gsap.to(overlay, { opacity: 0, duration, ease: 'power1.in' });
    gsap.to(sheet, {
      y: isDesktop() ? 24 : (sheet.offsetHeight || 400) + 40,
      opacity: 0,
      duration,
      ease: 'power2.in',
      onComplete: finish,
    });
  }, []);

  // Escape + body scroll lock. Depends only on isOpen: animateOut is stable.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') animateOut();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, animateOut]);

  // Focus trap.
  const handleKeyDown = (e) => {
    if (e.key !== 'Tab') return;
    const nodes = sheetRef.current?.querySelectorAll(FOCUSABLE);
    if (!nodes || nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // ---- Drag to dismiss (mobile grabber) ----

  const handleSheetPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (closingRef.current) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignored
    }

    if (sheetRef.current) gsap.killTweensOf(sheetRef.current);

    sheetDragRef.current = {
      isDragging: true,
      startY: e.clientY,
      currentY: 0,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      pointerId: e.pointerId,
    };
  };

  const handleSheetPointerMove = (e) => {
    const drag = sheetDragRef.current;
    if (!drag.isDragging || drag.pointerId !== e.pointerId) return;

    const deltaY = e.clientY - drag.startY;
    const effectiveY = deltaY < 0 ? deltaY * 0.25 : deltaY;

    const now = performance.now();
    const dt = now - drag.lastTime;
    if (dt > 0) {
      const vy = (e.clientY - drag.lastY) / (dt / 1000);
      drag.velocityY = drag.velocityY * 0.4 + vy * 0.6;
    }
    drag.lastY = e.clientY;
    drag.lastTime = now;
    drag.currentY = effectiveY;

    if (sheetRef.current) gsap.set(sheetRef.current, { y: effectiveY });
  };

  const endDrag = (e, cancelled) => {
    const drag = sheetDragRef.current;
    if (!drag.isDragging || drag.pointerId !== e.pointerId) return;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignored
    }

    drag.isDragging = false;
    const sheet = sheetRef.current;
    if (!sheet) return;

    const shouldDismiss =
      !cancelled &&
      (drag.currentY > DISMISS_DISTANCE ||
        (drag.currentY > DISMISS_SOFT_DISTANCE && drag.velocityY > DISMISS_VELOCITY));

    if (shouldDismiss) {
      animateOut();
    } else {
      gsap.to(sheet, {
        y: 0,
        duration: cancelled ? 0.3 : 0.35,
        ease: 'power3.out',
      });
    }
  };

  // ---- Sender mapping ----

  const pickOther = (val) => rawSenders?.find((s) => s !== val);

  const handleHerChange = (val) => {
    setHerSender(val);
    if (val === himSender) {
      const other = pickOther(val);
      if (other) setHimSender(other);
    }
  };

  const handleHimChange = (val) => {
    setHimSender(val);
    if (val === herSender) {
      const other = pickOther(val);
      if (other) setHerSender(other);
    }
  };

  const sameSender = herSender === himSender;
  const unchanged =
    herSender === currentMapping?.her && himSender === currentMapping?.him;

  const handleSave = () => {
    if (sameSender) return;
    if (!unchanged) {
      onSaveMapping({
        her: herSender,
        him: himSender,
        prevHer: currentMapping?.her,
        mapping: {
          [herSender]: 'Her',
          [himSender]: 'Him',
        },
      });
    }
    animateOut();
  };

  if (!isOpen && !isClosing) return null;
  if (typeof document === 'undefined') return null;

  const hasLoadedPlatforms = platformStats.length > 0;
  const hasSenders = !!rawSenders && rawSenders.length >= 2;

  const confirmBtn =
    'text-[11px] px-2 py-0.5 rounded cursor-pointer font-medium';

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={`fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 ${
        isClosing ? 'pointer-events-none' : ''
      }`}
      style={{
        background: 'var(--scrim)',
        WebkitBackdropFilter: 'blur(10px)',
        backdropFilter: 'blur(10px)',
      }}
      onClick={() => animateOut()}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={sheetRef}
        className="w-full sm:max-w-md glass glass-strong rounded-t-[32px] sm:rounded-[32px] px-6 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-8 relative select-none max-h-[88vh] overflow-y-auto no-scrollbar"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sheet grabber (mobile) with drag-to-dismiss */}
        <div
          className="sm:hidden w-full pt-2 pb-4 flex flex-col items-center cursor-grab active:cursor-grabbing touch-none select-none"
          onPointerDown={handleSheetPointerDown}
          onPointerMove={handleSheetPointerMove}
          onPointerUp={(e) => endDrag(e, false)}
          onPointerCancel={(e) => endDrag(e, true)}
        >
          <div
            className="h-1.5 w-10 rounded-full transition-transform active:scale-110"
            style={{ backgroundColor: 'var(--modal-grabber)' }}
            aria-hidden="true"
          />
        </div>

        {/* Close icon button */}
        <button
          ref={closeBtnRef}
          type="button"
          onClick={() => animateOut()}
          className="lg-icon-btn absolute top-4 right-4 sm:top-5 sm:right-5"
          aria-label="Close settings"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {/* Header */}
        <h3 id={titleId} className="font-serif text-2xl text-cloud font-semibold mb-1 pr-10">
          Settings
        </h3>
        <p className="font-sans text-xs text-cloud/60 mb-6">
          Connected platforms and nicknames
        </p>

        {/* Connected Platforms List */}
        <div className="mb-6 p-4 rounded-2xl bg-track border border-glass-divider space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-sans text-xs uppercase tracking-wider text-pink font-semibold">
              Connected Platforms
            </span>
            {onAddPlatform && (
              <button
                type="button"
                onClick={() => animateOut(onAddPlatform)}
                className="text-[11px] text-pink hover:text-blush underline cursor-pointer font-medium"
              >
                + Add Another
              </button>
            )}
          </div>

          <div className="space-y-2">
            {hasLoadedPlatforms ? (
              platformStats.map(({ key, count }) => {
                const cfg = PLATFORMS[key] || { ...FALLBACK_PLATFORM, label: key };
                const confirmingThis =
                  confirm?.type === 'remove' && confirm.key === key;
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between p-2.5 rounded-xl glass-chip"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${cfg.dot}`} />
                      <span className="text-xs font-medium text-cloud capitalize">
                        {cfg.label}
                      </span>
                      <span className="text-[11px] text-cloud/50">
                        ({count.toLocaleString()} msgs)
                      </span>
                    </div>

                    {platformStats.length > 1 && onRemovePlatform && (
                      confirmingThis ? (
                        <div className="flex items-center gap-1" role="group" aria-label={`Confirm remove ${cfg.label}`}>
                          <span className="text-[11px] text-cloud/60">Sure?</span>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirm(null);
                              onRemovePlatform(key);
                            }}
                            className={`${confirmBtn} text-red-300 hover:bg-red-500/10`}
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirm(null)}
                            className={`${confirmBtn} text-cloud/70 hover:bg-white/5`}
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirm({ type: 'remove', key })}
                          className="text-[11px] text-red-400/70 hover:text-red-300 px-2 py-0.5 rounded hover:bg-red-500/10 cursor-pointer"
                          title={`Remove ${cfg.label}`}
                        >
                          Remove
                        </button>
                      )
                    )}
                  </div>
                );
              })
            ) : (
              <div className="text-xs text-cloud/60 capitalize">
                Active: {platform || 'WhatsApp'}
              </div>
            )}
          </div>
        </div>

        {/* Dropdowns */}
        {hasSenders ? (
          <div className="space-y-4 mb-6">
            <div>
              <label htmlFor={herId} className="block text-xs font-sans text-cloud/70 mb-1.5">
                Which sender corresponds to <strong className="text-pink font-semibold">Her</strong>?
              </label>
              <select
                id={herId}
                value={herSender}
                onChange={(e) => handleHerChange(e.target.value)}
                className="w-full glass-field px-3.5 py-2.5 text-sm cursor-pointer"
              >
                {rawSenders.map((name) => (
                  <option key={name} value={name} className="bg-night text-cloud">
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={himId} className="block text-xs font-sans text-cloud/70 mb-1.5">
                Which sender corresponds to <strong className="text-pink font-semibold">Him</strong>?
              </label>
              <select
                id={himId}
                value={himSender}
                onChange={(e) => handleHimChange(e.target.value)}
                className="w-full glass-field px-3.5 py-2.5 text-sm cursor-pointer"
              >
                {rawSenders.map((name) => (
                  <option key={name} value={name} className="bg-night text-cloud">
                    {name}
                  </option>
                ))}
              </select>
            </div>

            {sameSender && (
              <p role="alert" className="text-[11px] text-red-300/80 font-sans">
                Pick two different senders.
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs text-cloud/50 mb-6 font-sans">
            Sender names not detected in this chat.
          </p>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col items-center gap-3">
          <div
            aria-disabled={sameSender}
            className={`w-full flex justify-center ${sameSender ? 'opacity-50 pointer-events-none' : ''}`}
          >
            <GlassButton text="Save & Update Story" onClick={handleSave} icon="sparkle" />
          </div>

          {confirm?.type === 'reset' ? (
            <div
              className="flex items-center justify-center gap-2 py-1"
              role="group"
              aria-label="Confirm switch chat"
            >
              <span className="text-xs text-cloud/60">Leave this chat?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirm(null);
                  animateOut(onResetChat);
                }}
                className={`${confirmBtn} text-pink hover:bg-white/5`}
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className={`${confirmBtn} text-cloud/70 hover:bg-white/5`}
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirm({ type: 'reset' })}
              className="text-xs text-cloud/50 hover:text-cloud transition-colors underline cursor-pointer py-1"
            >
              Switch / Upload Another Chat
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

export default SettingsModal;