import { useMemo, useRef, useEffect } from 'react';
import gsap from 'gsap';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { getMediaBreakdownStats } from '../lib/stats';
import CountUp from './CountUp';

gsap.registerPlugin(ScrollTrigger);

function MediaBreakdown({ messages, senders, computedStats, hasInstagram: includesInstagram }) {
  const sectionRef = useRef(null);
  const stats = useMemo(
    () => computedStats ?? getMediaBreakdownStats(messages, senders),
    [computedStats, messages, senders]
  );

  const prefersReducedMotion = usePrefersReducedMotion();
  useEffect(() => {
    if (prefersReducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.media-card', {
        y: 20,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 82%',
          once: true,
        },
      });
    }, sectionRef);

    return () => ctx.revert();
  }, [stats, prefersReducedMotion]);

  const [p1, p2] = stats.senders;
  const hasInstagram = useMemo(
    () => includesInstagram ?? messages?.some((message) => message.platform === 'instagram'),
    [includesInstagram, messages]
  );
  const hasDirectMedia = stats.totals.totalMediaShared > 0;

  if (!hasDirectMedia && stats.totals.storyReplies === 0) {
    return hasInstagram ? (
      <section id="media-breakdown" className="px-6 sm:px-14 md:px-20 py-12">
        <p className="max-w-4xl mx-auto text-cloud/70 font-sans">No media shared</p>
      </section>
    ) : null;
  }

  const p1Data = stats[p1];
  const p2Data = stats[p2];

  const categories = [
    {
      key: 'photos',
      label: 'Photos',
      empty: 'No photos shared',
      icon: '📸',
      p1: p1Data.photos || 0,
      p2: p2Data.photos || 0,
      total: stats.totals?.photos || 0,
      isDirectMedia: true,
    },
    {
      key: 'videos',
      label: 'Videos',
      empty: 'No videos shared',
      icon: '🎥',
      p1: p1Data.videos || 0,
      p2: p2Data.videos || 0,
      total: stats.totals?.videos || 0,
      isDirectMedia: true,
    },
    {
      key: 'reels',
      label: 'Reels / Video Shares',
      empty: 'No reels shared',
      icon: '🎬',
      p1: p1Data.reels || 0,
      p2: p2Data.reels || 0,
      total: stats.totals?.reels || 0,
      isDirectMedia: true,
    },
    {
      key: 'storyReplies',
      label: 'Story Replies',
      empty: 'No story replies',
      icon: '💬',
      p1: p1Data.storyReplies || 0,
      p2: p2Data.storyReplies || 0,
      total: stats.totals?.storyReplies || 0,
      isDirectMedia: false,
    },
  ];

  const maxCategoryVal = Math.max(
    ...categories.map((c) => Math.max(c.p1, c.p2)),
    1
  );

  return (
    <section
      id="media-breakdown"
      ref={sectionRef}
      className="relative overflow-hidden flex flex-col justify-center px-6 sm:px-14 md:px-20 py-24 sm:py-32"
    >
      <div className="relative z-10 max-w-4xl mx-auto w-full">
        <p data-reveal className="font-sans text-pink text-xs uppercase tracking-wider font-semibold mb-3">
          our visual archives
        </p>

        <h2 data-reveal="2" className="font-serif text-cloud text-3xl sm:text-5xl leading-tight font-semibold mb-4 sm:mb-6">
          {hasDirectMedia
            ? <><CountUp value={stats.totals.totalMediaShared} /> media items shared.</>
            : 'No media shared'}
        </h2>

        {/* Informational badge */}
        <div data-reveal className="inline-flex items-center gap-2 px-4 py-2 rounded-full glass-chip text-cloud/70 text-xs font-sans mb-10 max-w-xl">
          <svg className="w-3.5 h-3.5 text-pink shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>
            Story replies are tracked separately from shared media as interactions with Instagram stories.
          </span>
        </div>

        {/* Total media shared summary card */}
        {hasDirectMedia && <div className="media-card glass glass-lift rounded-3xl p-6 sm:p-8 mb-6">
          <div className="flex justify-between items-center mb-5">
            <span className="font-sans text-xs uppercase tracking-wider text-pink font-semibold">
              Total Direct Media Exchanged
            </span>
            <span className="text-xs text-cloud/50 font-sans">Photos + Videos + Reels</span>
          </div>

          <div className="grid grid-cols-2 gap-4 text-center sm:text-left">
            <div className="border-r border-glass-divider pr-4">
              <span className="text-xs font-sans text-cloud/60 font-medium">{p1}</span>
              <div className="font-serif text-3xl sm:text-4xl font-semibold text-pink mt-1">
                <CountUp value={p1Data.totalMediaShared} />
              </div>
            </div>
            <div className="pl-2">
              <span className="text-xs font-sans text-cloud/60 font-medium">{p2}</span>
              <div className="font-serif text-3xl sm:text-4xl font-semibold text-blush mt-1">
                <CountUp value={p2Data.totalMediaShared} />
              </div>
            </div>
          </div>
          <p className="mt-4 font-sans text-xs text-cloud/60">
            {stats.leaders.length === 2 ? `${stats.leaders.join(' and ')} tied for most media shared.` : `${stats.leader} shared the most media.`}
          </p>
        </div>}

        {/* Category Breakdown Comparison Bars */}
        <div className="media-card glass glass-lift rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex justify-between items-center font-serif text-base sm:text-lg pb-3 border-b border-glass-divider">
            <span className="text-pink font-semibold flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-pink dark:shadow-[0_0_8px_var(--color-pink)] inline-block" />
              {p1}
            </span>
            <span className="text-xs text-cloud/40 font-sans uppercase tracking-wider font-semibold">
              Category Comparison
            </span>
            <span className="text-blush font-semibold flex items-center gap-2">
              {p2}
              <span className="w-2.5 h-2.5 rounded-full bg-blush dark:shadow-[0_0_8px_var(--color-blush)] inline-block" />
            </span>
          </div>

          <div className="space-y-5">
            {categories.map((c) => {
              if (c.total === 0) return <p key={c.key} className="text-xs font-sans text-cloud/60">{c.empty}</p>;
              const p1Width = (c.p1 / maxCategoryVal) * 100;
              const p2Width = (c.p2 / maxCategoryVal) * 100;

              return (
                <div key={c.key} className="space-y-1.5">
                  <div className="flex justify-between items-center text-xs font-sans">
                    <span className="text-cloud/80 font-medium flex items-center gap-1.5">
                      <span>{c.icon}</span>
                      <span>{c.label}</span>
                      {!c.isDirectMedia && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full glass-chip text-cloud/60">
                          separate
                        </span>
                      )}
                    </span>
                    <span className="text-cloud/40 font-mono text-[11px]">
                      total: {c.total.toLocaleString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    {/* Left (P1) Bar */}
                    <div className="flex-1 flex justify-end items-center gap-2">
                      <span className="font-sans text-cloud/50 text-xs w-8 text-right font-mono">
                        {c.p1.toLocaleString()}
                      </span>
                      <div
                        className="h-3 bg-pink rounded-l-full transition-all duration-500 dark:shadow-[0_0_8px_rgba(255,133,187,0.3)]"
                        style={{
                          width: `${p1Width}%`,
                          minWidth: c.p1 > 0 ? '4px' : '0px',
                        }}
                      />
                    </div>

                    <div className="w-2 h-2 rounded-full bg-[var(--glass-divider)] shrink-0" />

                    {/* Right (P2) Bar */}
                    <div className="flex-1 flex items-center gap-2">
                      <div
                        className="h-3 bg-blush rounded-r-full transition-all duration-500 dark:shadow-[0_0_8px_rgba(255,206,227,0.3)]"
                        style={{
                          width: `${p2Width}%`,
                          minWidth: c.p2 > 0 ? '4px' : '0px',
                        }}
                      />
                      <span className="font-sans text-cloud/50 text-xs w-8 font-mono">
                        {c.p2.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export default MediaBreakdown;
