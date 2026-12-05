import { useEffect, useRef } from 'react';
import GlassButton from '../GlassButton';
import PlatformChips from './PlatformChips';

function UploadDropzone({
  pendingChat,
  job,
  onCancelJob,
  isDragging,
  errorMessage,
  fileInputRef,
  handleFileChange,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  children,
  onSelectPlatformTab,
}) {
  const busy = Boolean(job);
  const phase = pendingChat ? 'preview' : busy ? 'reading' : 'ready';
  const lastPhase = useRef(phase);
  const confirmationRef = useRef(null);
  const cancelRef = useRef(null);
  const chooseRef = useRef(null);

  useEffect(() => {
    if (lastPhase.current === phase) return;
    lastPhase.current = phase;
    if (phase === 'preview') {
      confirmationRef.current?.focus();
    } else if (document.activeElement === document.body) {
      const control = phase === 'reading' ? cancelRef.current : chooseRef.current?.querySelector('button');
      control?.focus();
    }
  }, [phase]);

  const ignoreDrop = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      onClick={() => !pendingChat && !busy && fileInputRef.current?.click()}
      onDragOver={busy ? ignoreDrop : handleDragOver}
      onDragEnter={busy ? ignoreDrop : handleDragOver}
      onDragLeave={busy ? ignoreDrop : handleDragLeave}
      onDrop={busy ? ignoreDrop : handleDrop}
      className={`w-full glass glass-strong rounded-[32px] p-7 sm:p-10 flex flex-col items-center text-center transition-all duration-500 ${
        pendingChat
          ? 'cursor-default animate-pop-in'
          : busy
            ? 'cursor-default'
            : isDragging
              ? 'scale-[1.03] cursor-copy ring-2 ring-pink/70 shadow-[0_0_80px_-10px_var(--color-pink)]'
              : 'cursor-pointer group glass-lift'
      }`}
      style={{ transitionTimingFunction: 'var(--ease-spring)' }}
    >
      {/* Hidden native file input accepting .txt and .json with multiple */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".txt,.json,text/plain,application/json"
        onChange={handleFileChange}
        className="hidden"
        disabled={busy}
      />

      {job && <span aria-hidden="true" className="mb-3 size-6 rounded-full border-2 border-pink/25 border-t-pink motion-safe:animate-spin" />}
      <p role="status" className={busy ? 'text-sm font-semibold text-cloud' : 'sr-only'}>{job?.label}</p>
      {job && job.cancellable !== false && (
        <button ref={cancelRef} type="button" className="min-h-11 px-2 text-sm text-cloud/85 hover:text-cloud underline focus-visible:outline-2 focus-visible:outline-pink" onClick={onCancelJob}>
          Cancel import
        </button>
      )}

      {pendingChat ? (
        <div ref={confirmationRef} tabIndex={-1} role="region" aria-label="Confirm chat import" className="w-full">
          {children}
        </div>
      ) : !busy && (
        // ----------------- DEFAULT INITIAL DROPZONE -----------------
        <>
          {/* Upload Icon Badge */}
          <div className="w-16 h-16 rounded-2xl glass-chip flex items-center justify-center text-pink mb-6 shadow-sm group-hover:scale-110 transition-transform">
            <svg
              className="w-8 h-8 text-pink"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
              />
            </svg>
          </div>

          {/* Headline */}
          <h2 className="font-serif text-2xl sm:text-3xl text-cloud font-semibold mb-2 leading-tight">
            Drop your chat export here
          </h2>

          {/* ONE short line: "or tap below to browse your files" on mobile, "or click to browse" on desktop */}
          <p className="font-sans text-cloud/80 text-xs sm:text-sm mb-6 max-w-sm">
            <span className="sm:hidden">or tap below to browse your files</span>
            <span className="hidden sm:inline">or click to browse</span>
          </p>

          {/* Primary Action Button */}
          <div ref={chooseRef} className="mt-2 mb-4" onClick={(e) => e.stopPropagation()}>
            <GlassButton
              text="CHOOSE CHAT EXPORT FILE(S)"
              onClick={() => fileInputRef.current?.click()}
            />
          </div>

          {/* Platform Chips Row (the ONLY place platforms are listed on this card) */}
          <PlatformChips onSelectPlatform={onSelectPlatformTab} />
        </>
      )}

      {errorMessage && (
        <div
          role="alert"
          onClick={(e) => e.stopPropagation()}
          className="mt-6 w-full p-4 rounded-2xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs font-sans text-left whitespace-pre-line wrap-anywhere animate-fade-in shadow-sm"
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
}

export default UploadDropzone;
