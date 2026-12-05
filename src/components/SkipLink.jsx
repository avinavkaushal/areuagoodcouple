export default function SkipLink() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:top-[max(0.75rem,env(safe-area-inset-top,0px))] focus:left-[max(0.75rem,env(safe-area-inset-left,0px))] focus:z-[100] focus:rounded-lg focus:bg-night focus:px-4 focus:py-3 focus:text-cloud focus:outline-2 focus:outline-pink"
    >
      Skip to main content
    </a>
  );
}
