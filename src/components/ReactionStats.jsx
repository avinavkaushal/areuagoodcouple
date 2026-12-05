import { useMemo, useRef, useEffect } from 'react';
import gsap from 'gsap';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { getReactionStats } from '../lib/stats';
import CountUp from './CountUp';

gsap.registerPlugin(ScrollTrigger);

function ReactionStats({ messages, senders, computedStats, hasInstagram: includesInstagram }) {
  const sectionRef = useRef(null);
  const stats = useMemo(
    () => computedStats ?? getReactionStats(messages, senders),
    [computedStats, messages, senders]
  );
  const hasReactions = stats.totalReactionsSent > 0;
  const hasInstagram = useMemo(
    () => includesInstagram ?? messages?.some((message) => message.platform === 'instagram'),
    [includesInstagram, messages]
  );

  const prefersReducedMotion = usePrefersReducedMotion();
  useEffect(() => {
    if (prefersReducedMotion || !hasReactions) return;
    const ctx = gsap.context(() => {
      gsap.from('.reaction-card', {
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
  }, [hasReactions, prefersReducedMotion]);

  if (!hasReactions) {
    return hasInstagram ? (
      <section id="reactions" className="px-6 sm:px-14 md:px-20 py-12">
        <p className="max-w-4xl mx-auto text-cloud/70 font-sans">No reactions recorded</p>
      </section>
    ) : null;
  }

  const [p1, p2] = stats.senders;
  const p1Rate = stats.reactionRates[p1];
  const p2Rate = stats.reactionRates[p2];
  const rateLeaders = stats.reactionRates.leaders;
  const [rateLeader] = rateLeaders;

  return (
    <section
      id="reactions"
      ref={sectionRef}
      className="relative overflow-hidden flex flex-col justify-center px-6 sm:px-14 md:px-20 py-24 sm:py-32"
    >
      <div className="relative z-10 max-w-4xl mx-auto w-full">
        <p data-reveal className="font-sans text-pink text-xs uppercase tracking-wider font-semibold mb-3">
          our reaction chemistry
        </p>

        <h2 data-reveal="2" className="font-serif text-cloud text-3xl sm:text-5xl leading-tight font-semibold mb-8 sm:mb-12">
          {rateLeader ? (
            <>
              {rateLeaders.length === 2 ? `${rateLeaders.join(' and ')} each get reactions on ` : `${rateLeader} gets reactions on `}
              <span className="text-pink"><CountUp value={stats.reactionRates[rateLeader].rate} />%</span>{' '}
              of their messages.
            </>
          ) : 'No messages received a reaction from the other person'}
        </h2>

        {/* Total Reactions Sent: Split Bar */}
        <div className="reaction-card glass glass-lift rounded-3xl p-6 sm:p-8 space-y-5 mb-6">
          <div className="flex justify-between items-baseline font-serif text-cloud text-lg sm:text-xl">
            <div className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded-full bg-pink dark:shadow-[0_0_8px_var(--color-pink)] inline-block" />
              <span className="font-semibold">
                {p1} (<span className="text-pink tabular-nums">{stats.reactionsSent[p1].pct}%</span>)
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-semibold">
                {p2} (<span className="text-blush tabular-nums">{stats.reactionsSent[p2].pct}%</span>)
              </span>
              <span className="w-3 h-3 rounded-full bg-blush dark:shadow-[0_0_8px_var(--color-blush)] inline-block" />
            </div>
          </div>

          <div className="h-5 w-full bg-track rounded-full flex overflow-hidden p-0.5 border border-glass-divider shadow-inner">
            <div
              style={{ width: `${stats.reactionsSent[p1].pct}%` }}
              className="h-full bg-pink rounded-l-full transition-all duration-700 dark:shadow-[0_0_12px_rgba(255,133,187,0.4)]"
            />
            <div
              style={{ width: `${stats.reactionsSent[p2].pct}%` }}
              className="h-full bg-blush rounded-r-full transition-all duration-700 dark:shadow-[0_0_12px_rgba(255,206,227,0.3)]"
            />
          </div>

          <div className="flex justify-between text-xs font-sans text-cloud/50 pt-1">
            <span><strong className="text-cloud/80 font-semibold">{stats.reactionsSent[p1].count.toLocaleString()}</strong> reactions given</span>
            <span><strong className="text-cloud/80 font-semibold">{stats.reactionsSent[p2].count.toLocaleString()}</strong> reactions given</span>
          </div>
        </div>

        {/* Reaction Rates Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 mb-6">
          {/* Card: P1 Engagement Rate */}
          <div className="reaction-card glass glass-lift rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <span className="font-sans text-xs uppercase tracking-wider text-pink font-semibold">
                {p1}&apos;s Message Engagement
              </span>
              <div className="font-serif font-semibold text-pink text-4xl sm:text-5xl my-2.5">
                <CountUp value={p1Rate.rate} />%
              </div>
              <p className="font-sans text-cloud/70 text-xs mt-1">
                {p1Rate.messagesReacted.toLocaleString()} of {p1Rate.totalMessages.toLocaleString()} messages got a
                reaction from {p2}
              </p>
            </div>
          </div>

          {/* Card: P2 Engagement Rate */}
          <div className="reaction-card glass glass-lift rounded-3xl p-6 sm:p-7 flex flex-col justify-between">
            <div>
              <span className="font-sans text-xs uppercase tracking-wider text-blush font-semibold">
                {p2}&apos;s Message Engagement
              </span>
              <div className="font-serif font-semibold text-blush text-4xl sm:text-5xl my-2.5">
                <CountUp value={p2Rate.rate} />%
              </div>
              <p className="font-sans text-cloud/70 text-xs mt-1">
                {p2Rate.messagesReacted.toLocaleString()} of {p2Rate.totalMessages.toLocaleString()} messages got a
                reaction from {p1}
              </p>
            </div>
          </div>
        </div>

        {/* Most-Used Reaction Emojis */}
        {stats.comparison.rows.length > 0 && (
          <div className="reaction-card glass glass-lift rounded-3xl p-6 sm:p-8 space-y-6 mb-6">
            <div className="flex justify-between items-center font-serif text-base sm:text-lg pb-3 border-b border-glass-divider">
              <span className="text-pink font-semibold flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-pink dark:shadow-[0_0_8px_var(--color-pink)] inline-block" />
                {p1}&apos;s Reactions
              </span>
              <span className="text-xs text-cloud/40 font-sans uppercase tracking-wider font-semibold">
                Top Reaction Emojis
              </span>
              <span className="text-blush font-semibold flex items-center gap-2">
                {p2}&apos;s Reactions
                <span className="w-2.5 h-2.5 rounded-full bg-blush dark:shadow-[0_0_8px_var(--color-blush)] inline-block" />
              </span>
            </div>

            <div className="space-y-3.5">
              {stats.comparison.rows.map((r) => (
                <div key={r.emoji} className="flex items-center gap-3 group">
                  {/* Left (P1) Bar */}
                  <div className="flex-1 flex justify-end items-center gap-2.5">
                    <span className="font-mono text-cloud/50 text-xs w-8 text-right tabular-nums">
                      {r.left || ''}
                    </span>
                    <div
                      className="h-3.5 bg-pink rounded-l-full transition-all duration-500 dark:shadow-[0_0_8px_rgba(255,133,187,0.3)]"
                      style={{
                        width: `${(r.left / stats.comparison.maxVal) * 100}%`,
                        minWidth: r.left ? '4px' : '0px',
                      }}
                    />
                  </div>

                  <span className="text-2xl w-10 text-center shrink-0 transition-transform duration-300 group-hover:scale-135 select-none">
                    {r.emoji.replace(/[\uFE0E\uFE0F]/g, '') === '❤' ? '❤️' : r.emoji}
                  </span>

                  {/* Right (P2) Bar */}
                  <div className="flex-1 flex items-center gap-2.5">
                    <div
                      className="h-3.5 bg-blush rounded-r-full transition-all duration-500 dark:shadow-[0_0_8px_rgba(255,206,227,0.3)]"
                      style={{
                        width: `${(r.right / stats.comparison.maxVal) * 100}%`,
                        minWidth: r.right ? '4px' : '0px',
                      }}
                    />
                    <span className="font-mono text-cloud/50 text-xs w-8 tabular-nums">
                      {r.right || ''}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Reaction Timing Card */}
        <div className="reaction-card glass glass-lift rounded-3xl p-6 sm:p-7">
          {stats.timing.hasReactionTimestamps ? (
            <div className="space-y-4">
              <span className="font-sans text-xs uppercase tracking-wider text-pink font-semibold">
                Reaction Response Latency
              </span>
              <div className="grid grid-cols-2 gap-4 text-center sm:text-left">
                <div>
                  <span className="text-xs text-cloud/60 font-sans">{p1} Reacts In:</span>
                  <div className="font-serif text-2xl sm:text-3xl font-semibold text-pink mt-1">
                    {stats.timing[p1].formattedAvg || 'No reaction timing samples'}
                  </div>
                  {stats.timing[p1].formattedFastest && (
                    <span className="text-[11px] text-cloud/50 font-sans block mt-1">
                      fastest: {stats.timing[p1].formattedFastest}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-xs text-cloud/60 font-sans">{p2} Reacts In:</span>
                  <div className="font-serif text-2xl sm:text-3xl font-semibold text-blush mt-1">
                    {stats.timing[p2].formattedAvg || 'No reaction timing samples'}
                  </div>
                  {stats.timing[p2].formattedFastest && (
                    <span className="text-[11px] text-cloud/50 font-sans block mt-1">
                      fastest: {stats.timing[p2].formattedFastest}
                    </span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-cloud/60 text-xs font-sans">
              <svg className="w-4 h-4 text-pink/80 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span>
                Reaction timestamps are omitted in this export format (fastest reaction speed unavailable).
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default ReactionStats;
