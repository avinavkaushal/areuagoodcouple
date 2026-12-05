import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import CafePhotosPicker from './CafePhotosPicker';

const CORRECT_PIN = '1411';

/**
 * SecretGateway
 * Hidden entry point to the 3D world. Triggered by clicking the footer credit link.
 * Shows a PIN modal. On success, fires onUnlock() to open the 3D env and moves
 * the CafePhotosPicker into the modal.
 */
export default function SecretGateway({ onUnlock, photos, addFiles, clearPhotos, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pin, setPin] = useState(['', '', '', '']);
  const [error, setError] = useState(false);
  const [shake, setShake] = useState(false);
  const [success, setSuccess] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const inputRefs = useRef([]);
  const openerRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const openModal = useCallback((e) => {
    openerRef.current = e.currentTarget;
    clearTimeout(timerRef.current);
    setPin(['', '', '', '']);
    setError(false);
    setShake(false);
    setSuccess(false);
    setIsClosing(false);
    setIsOpen(true);
  }, []);

  const finishModal = useCallback((launch) => {
    clearTimeout(timerRef.current);
    setIsClosing(true);
    timerRef.current = setTimeout(() => {
      setIsOpen(false);
      setIsClosing(false);
      if (launch) onUnlock();
      else openerRef.current?.focus({ preventScroll: true });
    }, 260);
  }, [onUnlock]);

  const closeModal = useCallback(() => finishModal(false), [finishModal]);

  // Focus first digit on open
  useEffect(() => {
    if (isOpen && !isClosing) {
      const t = setTimeout(() => inputRefs.current[0]?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [isOpen, isClosing]);

  // Escape key to close
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e) => { if (e.key === 'Escape') closeModal(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, closeModal]);

  function handleDigit(idx, value) {
    const char = value.replace(/\D/g, '').slice(-1);
    const next = [...pin];
    next[idx] = char;
    setPin(next);
    setError(false);

    if (char && idx < 3) {
      inputRefs.current[idx + 1]?.focus();
    }

    // Auto-submit when all 4 digits are filled
    const filled = next.join('');
    if (filled.length === 4) {
      checkPin(filled);
    }
  }

  function handleKeyDown(idx, e) {
    if (e.key === 'Backspace' && !pin[idx] && idx > 0) {
      const next = [...pin];
      next[idx - 1] = '';
      setPin(next);
      inputRefs.current[idx - 1]?.focus();
    }
    if (e.key === 'Enter') {
      const code = pin.join('');
      if (code.length === 4) checkPin(code);
    }
  }

  function handlePaste(e) {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;
    const next = ['', '', '', ''];
    for (let i = 0; i < pasted.length; i++) next[i] = pasted[i];
    setPin(next);
    const lastFilled = Math.min(pasted.length, 3);
    inputRefs.current[lastFilled]?.focus();
    if (pasted.length === 4) checkPin(pasted);
  }

  function checkPin(code) {
    clearTimeout(timerRef.current);
    if (code === CORRECT_PIN) {
      setSuccess(true);
      setError(false);
      timerRef.current = setTimeout(() => finishModal(true), 700);
    } else {
      setError(true);
      setShake(true);
      timerRef.current = setTimeout(() => {
        setShake(false);
        setPin(['', '', '', '']);
        setError(false);
        inputRefs.current[0]?.focus();
      }, 700);
    }
  }

  return (
    <>
      {/* Trigger */}
      <button
        type="button"
        onClick={openModal}
        className="cursor-pointer select-none rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink"
        aria-label="Secret access"
        aria-haspopup="dialog"
      >
        {children}
      </button>

      {/* Modal — portalled to document.body so it covers the full viewport */}
      {isOpen && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Access the 3D world"
          className={`${isClosing ? 'animate-fade-out' : 'animate-fade-in'}`}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
            background: 'rgba(0, 4, 18, 0.80)',
            backdropFilter: 'blur(20px) saturate(150%)',
            WebkitBackdropFilter: 'blur(20px) saturate(150%)',
          }}
          onClick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
        >
          <div
            className={`relative w-full max-w-sm ${isClosing ? 'animate-sheet-down' : 'animate-pop-in'}`}
            style={{
              background: 'linear-gradient(160deg, rgba(255,255,255,0.09) 0%, rgba(3,17,61,0.55) 100%)',
              border: '1px solid rgba(255, 255, 255, 0.13)',
              borderRadius: 32,
              padding: '2rem 2rem 1.75rem',
              boxShadow: '0 32px 80px -12px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,255,255,0.18)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close button */}
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close"
              className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-cloud/50 hover:text-cloud hover:bg-white/10 transition-all duration-200 cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            {/* Header */}
            <div className="flex flex-col items-center text-center mb-7">
              {/* Icon */}
              <div
                className="mb-4 w-14 h-14 rounded-full flex items-center justify-center"
                style={{
                  background: success
                    ? 'linear-gradient(135deg, rgba(74,222,128,0.25), rgba(34,197,94,0.15))'
                    : 'linear-gradient(135deg, rgba(255,133,187,0.25), rgba(201,63,130,0.15))',
                  border: success
                    ? '1px solid rgba(74,222,128,0.35)'
                    : '1px solid rgba(255,133,187,0.3)',
                  transition: 'all 0.4s ease',
                  boxShadow: success
                    ? '0 0 24px rgba(74,222,128,0.2)'
                    : '0 0 24px rgba(255,133,187,0.15)',
                }}
              >
                {success ? (
                  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="rgba(74,222,128,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="rgba(255,133,187,0.85)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                )}
              </div>

              <h2 className="font-serif text-cloud text-2xl font-semibold mb-1">
                {success ? 'Welcome back' : 'Enter PIN'}
              </h2>
              <p className="font-sans text-cloud/50 text-xs leading-relaxed">
                {success ? 'Opening the 3D world…' : 'This space is for known people only.'}
              </p>
            </div>

            {/* PIN Inputs */}
            <div
              className={`flex justify-center gap-3 mb-2 ${shake ? 'pin-shake' : ''}`}
            >
              {pin.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(element) => { inputRefs.current[idx] = element; }}
                  type="password"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleDigit(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  onPaste={idx === 0 ? handlePaste : undefined}
                  autoComplete="off"
                  disabled={success}
                  className="pin-digit"
                  aria-label={`PIN digit ${idx + 1}`}
                  style={{
                    width: 56,
                    height: 64,
                    borderRadius: 16,
                    border: error
                      ? '1.5px solid rgba(252,100,100,0.7)'
                      : success
                        ? '1.5px solid rgba(74,222,128,0.6)'
                        : digit
                          ? '1.5px solid rgba(255,133,187,0.55)'
                          : '1.5px solid rgba(255,255,255,0.12)',
                    background: error
                      ? 'rgba(252,100,100,0.08)'
                      : success
                        ? 'rgba(74,222,128,0.07)'
                        : digit
                          ? 'rgba(255,133,187,0.08)'
                          : 'rgba(255,255,255,0.05)',
                    color: error ? '#fca5a5' : success ? 'rgba(74,222,128,0.9)' : '#F2F4FA',
                    fontSize: 28,
                    fontWeight: 700,
                    fontFamily: 'var(--font-sans)',
                    textAlign: 'center',
                    outline: 'none',
                    caretColor: 'transparent',
                    transition: 'border-color 0.25s, background 0.25s, box-shadow 0.25s',
                    boxShadow: digit && !error && !success
                      ? '0 0 0 3px rgba(255,133,187,0.12)'
                      : success
                        ? '0 0 0 3px rgba(74,222,128,0.12)'
                        : 'none',
                    cursor: 'text',
                  }}
                />
              ))}
            </div>

            {/* Error message */}
            <div
              className="text-center mb-5"
              style={{ minHeight: 20 }}
            >
              {error && (
                <p
                  className="text-xs font-sans font-medium animate-fade-in"
                  style={{ color: '#fca5a5' }}
                >
                  Incorrect PIN. Try again.
                </p>
              )}
            </div>

            {/* Divider */}
            <div
              className="mb-5"
              style={{
                height: 1,
                background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.1), transparent)',
              }}
            />

            {/* CafePhotosPicker — moved here from homepage */}
            <div className="flex flex-col items-center gap-2">
              <CafePhotosPicker
                photos={photos}
                addFiles={addFiles}
                clear={clearPhotos}
                compact
              />
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
