import { useEffect, useRef } from 'react';
import poster from '../../assets/landing-backdrop.webp';
import motion from '../../assets/landing-backdrop.mp4';

export default function LandingBackdrop({ busy }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    const desktopMotion = window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    const connection = navigator.connection;
    let timer;

    const play = () => video.play().catch(() => {});
    const syncMotion = () => {
      window.clearTimeout(timer);
      const slowConnection = ['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
      if (busy || document.hidden || !desktopMotion.matches || connection?.saveData || slowConnection) {
        video.pause();
      } else if (video.hasAttribute('src')) {
        play();
      } else {
        timer = window.setTimeout(() => {
          video.src = motion;
          play();
        }, 3000);
      }
    };

    syncMotion();
    desktopMotion.addEventListener?.('change', syncMotion);
    connection?.addEventListener?.('change', syncMotion);
    document.addEventListener('visibilitychange', syncMotion);
    return () => {
      window.clearTimeout(timer);
      video.pause();
      desktopMotion.removeEventListener?.('change', syncMotion);
      connection?.removeEventListener?.('change', syncMotion);
      document.removeEventListener('visibilitychange', syncMotion);
    };
  }, [busy]);

  return (
    <video
      ref={videoRef}
      poster={poster}
      preload="none"
      muted
      loop
      playsInline
      aria-hidden="true"
      className="fixed inset-0 w-full h-full object-cover z-0 pointer-events-none opacity-70"
    />
  );
}
