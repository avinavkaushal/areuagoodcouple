// Env3D.jsx
import { useEffect, useRef, useState } from "react";
import { startScene } from "./scene";
import { mountScene } from "./mountScene";

export default function Env3D({ onClose, message, photos, onReady, skipIntro }) {
  const ref = useRef(null);
  const [proceedMobile, setProceedMobile] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [retryKey, setRetryKey] = useState(0);

  // Consider it mobile only if screen is narrow or touch-only with no mouse/trackpad pointer.
  // Evaluated once on mount so resizing a live desktop window doesn't tear down an active scene.
  const [isNonDesktop] = useState(
    () =>
      typeof window !== "undefined" &&
      ((typeof matchMedia !== "undefined" && !matchMedia("(pointer: fine)").matches && matchMedia("(pointer: coarse)").matches) ||
        window.innerWidth < 700)
  );

  const shouldStart = !isNonDesktop || proceedMobile;

  const messageRef = useRef(message);
  const photosRef = useRef(photos);
  const skipIntroRef = useRef(skipIntro);
  const onReadyRef = useRef(onReady);
  const ctxRef = useRef(null);

  useEffect(() => {
    messageRef.current = message;
    photosRef.current = photos;
    skipIntroRef.current = skipIntro;
    onReadyRef.current = onReady;
  }, [message, photos, skipIntro, onReady]);

  useEffect(() => {
    if (!shouldStart) return;

    const cleanup = mountScene(ref.current, startScene, {
      message: messageRef.current,
      photos: photosRef.current,
      skipIntro: skipIntroRef.current,
      onSceneReady: (sceneCtx) => {
        ctxRef.current = sceneCtx || null;
        if (ctxRef.current?.frames?.setPhotos && photosRef.current !== undefined) {
          ctxRef.current.frames.setPhotos(photosRef.current);
        }
        setIsLoading(false);
      },
      onReady: (sceneCtx) => {
        const activeCtx = sceneCtx || ctxRef.current || null;
        if (activeCtx) ctxRef.current = activeCtx;
        setIsLoading(false);
        if (typeof onReadyRef.current === "function") onReadyRef.current(activeCtx);
      },
      onLoaded: () => {
        setIsLoading(false);
      },
      onError: (err) => {
        setLoadError(
          err?.message ||
            "Failed to initialize 3D scene. Please ensure hardware acceleration and WebGL are enabled in Chrome settings."
        );
        setIsLoading(false);
      }
    });

    return () => {
      cleanup();
      ctxRef.current = null;
    };
  }, [shouldStart, retryKey]);

  const isFirstMount = useRef(true);
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    const currentCtx = ctxRef.current;
    if (currentCtx?.frames?.setPhotos) {
      currentCtx.frames.setPhotos(photos);
    }
  }, [photos]);

  return (
    <div className="env3d-root" style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#070a12" }}>
      {!shouldStart ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            textAlign: "center",
            background: "#070a12",
            color: "#f8fafc",
            fontFamily: "'Segoe UI', system-ui, sans-serif",
            zIndex: 10,
          }}
        >
          <div
            style={{
              background: "rgba(15, 23, 42, 0.8)",
              border: "1px solid rgba(251, 146, 60, 0.35)",
              borderRadius: "16px",
              padding: "28px 24px",
              maxWidth: "360px",
              boxShadow: "0 20px 40px rgba(0,0,0,0.6)",
              backdropFilter: "blur(12px)",
            }}
          >
            <div style={{ fontSize: "28px", marginBottom: "12px" }}>🖥️</div>
            <h3 style={{ margin: "0 0 8px 0", fontSize: "17px", fontWeight: 700, color: "#fed7aa" }}>
              Best on a desktop browser
            </h3>
            <p style={{ margin: "0 0 20px 0", fontSize: "13px", lineHeight: "1.5", color: "#94a3b8" }}>
              This 3D world is designed for desktop keyboard/mouse controls and larger screens.
            </p>
            <button
              onClick={() => setProceedMobile(true)}
              style={{
                background: "linear-gradient(180deg, rgba(255, 255, 255, 0.25) 0%, rgba(249, 115, 22, 0.55) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35)",
                backdropFilter: "blur(8px) saturate(140%)",
                WebkitBackdropFilter: "blur(8px) saturate(140%)",
                color: "#ffffff",
                border: "1px solid rgba(253, 186, 116, 0.65)",
                borderRadius: "9999px",
                padding: "10px 22px",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
                boxShadow: "0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.55)",
              }}
            >
              Continue anyway
            </button>
          </div>
        </div>
      ) : (
        <>
          {isLoading && !loadError && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "14px",
                background: "#070a12",
                color: "#fed7aa",
                fontFamily: "'Segoe UI', system-ui, sans-serif",
                fontSize: "14px",
                fontWeight: 600,
                letterSpacing: "0.5px",
                zIndex: 5,
                pointerEvents: "none",
              }}
            >
              <div
                style={{
                  fontSize: "32px",
                  display: "inline-block",
                  animation: "env3dBounce 1.4s infinite ease-in-out",
                }}
              >
                ☕
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span>Loading Tribal Brew Coffee 3D...</span>
              </div>
              <div style={{ fontSize: "11px", color: "rgba(254, 215, 170, 0.6)", fontWeight: 400 }}>
                Preparing world, lights & life
              </div>
              <style>{`
                @keyframes env3dBounce {
                  0%, 100% { transform: translateY(0); }
                  50% { transform: translateY(-8px); }
                }
              `}</style>
            </div>
          )}

          {loadError && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "24px",
                textAlign: "center",
                background: "#070a12",
                color: "#f8fafc",
                fontFamily: "'Segoe UI', system-ui, sans-serif",
                zIndex: 10,
              }}
            >
              <div
                style={{
                  background: "rgba(15, 23, 42, 0.88)",
                  border: "1px solid rgba(239, 68, 68, 0.4)",
                  borderRadius: "16px",
                  padding: "28px 24px",
                  maxWidth: "380px",
                  boxShadow: "0 20px 40px rgba(0,0,0,0.6)",
                  backdropFilter: "blur(12px)",
                }}
              >
                <div style={{ fontSize: "32px", marginBottom: "12px" }}>⚠️</div>
                <h3 style={{ margin: "0 0 8px 0", fontSize: "16px", fontWeight: 700, color: "#fca5a5" }}>
                  Unable to Load 3D World
                </h3>
                <p style={{ margin: "0 0 20px 0", fontSize: "13px", lineHeight: "1.5", color: "#94a3b8" }}>
                  {loadError}
                </p>
                <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
                  <button
                    onClick={() => {
                      setLoadError(null);
                      setIsLoading(true);
                      setRetryKey((k) => k + 1);
                    }}
                    style={{
                      background: "linear-gradient(180deg, rgba(255, 255, 255, 0.25) 0%, rgba(249, 115, 22, 0.55) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35)",
                      backdropFilter: "blur(8px) saturate(140%)",
                      WebkitBackdropFilter: "blur(8px) saturate(140%)",
                      color: "#ffffff",
                      border: "1px solid rgba(253, 186, 116, 0.65)",
                      borderRadius: "9999px",
                      padding: "9px 22px",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                      boxShadow: "0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.55)",
                    }}
                  >
                    Retry
                  </button>
                  <button
                    onClick={onClose}
                    style={{
                      background: "linear-gradient(180deg, rgba(255, 255, 255, 0.18) 0%, rgba(249, 115, 22, 0.24) 100%), rgba(2, 26, 84, 0.30)",
                      backdropFilter: "blur(8px) saturate(140%)",
                      WebkitBackdropFilter: "blur(8px) saturate(140%)",
                      color: "#fed7aa",
                      border: "1px solid rgba(255, 255, 255, 0.18)",
                      borderRadius: "9999px",
                      padding: "9px 20px",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                      boxShadow: "0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30)",
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

          <div ref={ref} style={{ width: "100%", height: "100%", position: "relative", zIndex: 2 }} />
        </>
      )}
      <button
        onClick={onClose}
        className="hud-btn-close"
        style={{
          position: "absolute",
          top: 18,
          right: 20,
          zIndex: 20,
          background: "linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30)",
          backdropFilter: "blur(8px) saturate(140%)",
          WebkitBackdropFilter: "blur(8px) saturate(140%)",
          border: "1px solid rgba(255, 255, 255, 0.18)",
          borderRadius: "9999px",
          color: "#fff",
          padding: "8px 18px",
          fontSize: "12px",
          fontWeight: 600,
          cursor: "pointer",
          boxShadow: "0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30)",
          transition: "all 0.22s cubic-bezier(0.16, 1, 0.3, 1)",
          display: "flex",
          alignItems: "center",
          gap: "6px",
        }}
      >
        ✕ Close
      </button>
    </div>
  );
}
