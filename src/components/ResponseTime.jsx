import { useMemo, useRef, useEffect } from 'react';
import gsap from 'gsap';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { getResponseTimeStats } from '../lib/stats';

gsap.registerPlugin(ScrollTrigger);

function ResponseTime({ messages, senders, computedStats }) {
  const sectionRef = useRef(null);
  const stats = useMemo(
    () => computedStats ?? getResponseTimeStats(messages, senders),
    [computedStats, messages, senders]
  );
  const [p1, p2] = stats.order;

  const data1 = stats[p1];
  const data2 = stats[p2];

  const maxAvg = Math.max(data1.avgReplyMs ?? 0, data2.avgReplyMs ?? 0, 1);
  const bothHaveReplies = data1.replyCount > 0 && data2.replyCount > 0;
  const [fasterSender] = stats.fasterSenders;

  const prefersReducedMotion = usePrefersReducedMotion();
  useEffect(() => {
    if (prefersReducedMotion) return;
    const ctx = gsap.context(() => {
      gsap.from('.response-card', {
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
  }, [prefersReducedMotion]);

  return (
    <section
      id="response-time"
      ref={sectionRef}
      className="relative overflow-hidden flex flex-col justify-center px-6 sm:px-14 md:px-20 py-24 sm:py-32"
    >
      <div className="relative z-10 max-w-3xl mx-auto w-full">
        <p data-reveal className="font-sans text-pink text-xs uppercase tracking-wider font-semibold mb-3">
          estimated reply time
        </p>

        <h2 data-reveal="2" className="font-serif text-cloud text-3xl sm:text-5xl leading-tight font-semibold mb-8 sm:mb-12">
          {bothHaveReplies ? (
            stats.fasterSenders.length === 2
              ? `${stats.fasterSenders.join(' and ')} have the same estimated reply time.`
              : `${fasterSender} usually replies sooner.`
          ) : fasterSender ? `Estimated replies for ${fasterSender}` : 'No reply samples'}
        </h2>

        {(fasterSender || data1.longestGapDate || data2.longestGapDate) && (
          <div className="response-card glass glass-lift rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="space-y-5">
              {[data1, data2].map((data, index) => {
                const color = index === 0 ? 'text-pink' : 'text-blush';
                const background = index === 0 ? 'bg-pink' : 'bg-blush';
                const dotGlow = index === 0 ? 'dark:shadow-[0_0_8px_var(--color-pink)]' : 'dark:shadow-[0_0_8px_var(--color-blush)]';
                const barGlow = index === 0 ? 'dark:shadow-[0_0_12px_rgba(255,133,187,0.4)]' : 'dark:shadow-[0_0_12px_rgba(255,206,227,0.3)]';
                return (
                  <div key={data.name}>
                    <div className="flex justify-between items-baseline gap-2 mb-2">
                      <span className="font-serif text-cloud text-lg font-semibold flex items-center gap-2">
                        <span className={`w-2.5 h-2.5 rounded-full ${background} ${dotGlow} inline-block`} />
                        {data.name}
                      </span>
                      <span className="font-sans text-cloud/70 text-sm font-medium">
                        {data.replyCount > 0
                          ? <>estimated <strong className={`${color} font-semibold`}>{data.formattedAvg}</strong></>
                          : data.formattedAvg}
                      </span>
                    </div>
                    {data.replyCount > 0 && (
                      <div className="h-4 w-full bg-track rounded-full overflow-hidden p-0.5 border border-glass-divider shadow-inner">
                        <div
                          style={{ width: `${Math.round((data.avgReplyMs / maxAvg) * 100)}%` }}
                          className={`h-full ${background} ${barGlow} rounded-full transition-all duration-700`}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-4 border-t border-glass-divider grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[data1, data2].map((data, index) => (
                <div key={data.name} className="glass-chip rounded-2xl p-4">
                  <span className="font-sans text-xs text-cloud/50 block font-medium">Longest wait for {data.name}</span>
                  <span className={`font-serif text-lg sm:text-xl font-semibold mt-1 block ${index === 0 ? 'text-pink' : 'text-blush'}`}>
                    {data.formattedLongestGap}
                  </span>
                  {data.formattedLongestGapDate && (
                    <span className="font-sans text-[11px] text-cloud/40 mt-0.5 block">
                      {data.formattedLongestGapDate}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default ResponseTime;
