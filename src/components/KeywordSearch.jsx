import { useState, useRef, useEffect } from 'react';
import gsap from 'gsap';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import { formatKeywordGap, getKeywordStats } from '../lib/keywordStats';
import { observeDecorativeMotion } from '../lib/motion.js';
import CountUp from './CountUp';

const queryKeyOf = (keyword, wholeWord) => (keyword ? `${keyword}\u0000${wholeWord ? 1 : 0}` : '');
const keywordExamples = ['sorry', 'love', 'miss you', 'good night'];

function KeywordSearch({ messages, timestampRange, searchKeyword }) {
  const [keyword, setKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [wholeWord, setWholeWord] = useState(false);
  const [result, setResult] = useState(null);
  const inputRef = useRef(null);
  const examplesRef = useRef(null);
  const resultRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();
  const animateExamples = !keyword && !reducedMotion;

  useEffect(() => {
    if (!animateExamples) return;

    const input = inputRef.current;
    const animation = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 0.18 });
    for (const word of examplesRef.current.children) {
      const letters = Array.from(word.children);
      animation
        .to(letters, { opacity: 1, duration: 0.24, ease: 'power2.out', stagger: 0.115 }, '+=0.16')
        .to(letters, { opacity: 0, duration: 0.21, ease: 'power1.inOut', stagger: { each: 0.075, from: 'end' } }, '+=1.1');
    }

    let visible = false;
    const syncPlayback = () => animation.paused(!visible || input.matches(':focus'));
    input.addEventListener('focus', syncPlayback);
    input.addEventListener('blur', syncPlayback);
    const stopObserving = observeDecorativeMotion(input, (active) => {
      visible = active;
      syncPlayback();
    });
    return () => {
      stopObserving();
      input.removeEventListener('focus', syncPlayback);
      input.removeEventListener('blur', syncPlayback);
      animation.revert();
    };
  }, [animateExamples]);

  const trimmedKeyword = keyword.trim();
  const dataset = timestampRange ?? messages;
  const isCurrentResult = trimmedKeyword === debouncedKeyword
    && result?.key === queryKeyOf(trimmedKeyword, wholeWord)
    && result.dataset === dataset;
  const isSearching = Boolean(trimmedKeyword) && !isCurrentResult;
  const stats = isCurrentResult ? result.stats : null;

  const firstMessage = messages?.[0];
  const lastMessage = messages?.[messages.length - 1];
  const firstDate = timestampRange ? timestampRange.first : firstMessage?.timestamp || firstMessage?.date;
  const lastDate = timestampRange ? timestampRange.last : lastMessage?.timestamp || lastMessage?.date;
  const firstTime = firstDate ? new Date(firstDate).getTime() : 0;
  const lastTime = lastDate ? new Date(lastDate).getTime() : 0;
  const span = lastTime - firstTime;

  // Handle typing with immediate state clear on empty input
  const handleInputChange = (e) => {
    const val = e.target.value;
    setKeyword(val);
    if (!val.trim()) {
      setDebouncedKeyword('');
    }
  };

  // Debounce the keyword input (350ms)
  useEffect(() => {
    const trimmed = keyword.trim();
    if (!trimmed) return;

    const timer = setTimeout(() => {
      setDebouncedKeyword(trimmed);
    }, 350);

    return () => clearTimeout(timer);
  }, [keyword]);

  // Queries can finish after a platform edit, mode change or a newer query.
  useEffect(() => {
    if (!debouncedKeyword) return undefined;

    const key = queryKeyOf(debouncedKeyword, wholeWord);
    let cancelled = false;
    async function runSearch() {
      let found = null;
      try {
        found = searchKeyword
          ? await searchKeyword(debouncedKeyword, wholeWord)
          : getKeywordStats(messages, debouncedKeyword, { wholeWord });
      } catch {
        // Clear the searching state on failure.
      }
      if (!cancelled) setResult({ key, stats: found, dataset });
    }
    const timer = setTimeout(runSearch, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [dataset, debouncedKeyword, wholeWord, messages, searchKeyword]);

  // Animate result apparition
  useEffect(() => {
    if (stats && resultRef.current && !reducedMotion) {
      const ctx = gsap.context(() => {
        gsap.fromTo(
          resultRef.current,
          { opacity: 0, y: 12 },
          { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
      });
      return () => ctx.revert();
    }
  }, [stats, reducedMotion]);

  const hourLabel = (h) => {
    if (h === null || h === undefined) return '—';
    const period = h < 12 ? 'am' : 'pm';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}${period}`;
  };

  return (
    <section id="search" className="relative overflow-hidden flex flex-col justify-center px-6 sm:px-14 md:px-20 py-24 sm:py-32">
      <div className="relative z-10 max-w-3xl mx-auto w-full">
        <div className="flex flex-wrap items-center justify-between gap-x-3 mb-3">
          <p data-reveal className="font-sans text-pink text-xs uppercase tracking-wider font-semibold">
            a word, counted
          </p>
          <button
            type="button"
            onClick={() => setWholeWord((prev) => !prev)}
            aria-pressed={wholeWord}
            className="glass-chip min-h-11 rounded-full px-4 text-xs font-sans font-medium text-cloud/85 hover:text-cloud focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink aria-pressed:border-pink/75 aria-pressed:bg-pink/20 aria-pressed:text-cloud cursor-pointer"
          >
            Whole words only
          </button>
        </div>

        <div className="glass glass-lift rounded-3xl p-6 sm:p-9 shadow-xl">
          <h2 className="font-serif text-cloud text-3xl sm:text-5xl leading-snug">
            How many times did we say…
          </h2>
          <label htmlFor="keyword-query" className="mt-4 block text-sm font-medium text-cloud">Keyword and variants</label>
          <div className="relative mt-2 font-serif text-2xl italic sm:text-3xl">
            <input
              id="keyword-query"
              ref={inputRef}
              type="text"
              value={keyword}
              onChange={handleInputChange}
              placeholder={keywordExamples[0]}
              aria-label="Keyword and variants"
              aria-describedby="keyword-variants-hint"
              className={`glass-field glass-field--control [--field-bg:color-mix(in_oklab,var(--color-night)_36%,transparent)] block min-h-11 w-full min-w-0 px-4 py-2 ${animateExamples ? 'placeholder:text-transparent' : 'placeholder:text-cloud/55'}`}
            />
            {animateExamples && (
              <span ref={examplesRef} aria-hidden="true" data-keyword-examples className="pointer-events-none absolute inset-y-0 inset-x-4 grid items-center overflow-hidden whitespace-pre text-cloud/55">
                {keywordExamples.map((word) => (
                  <span key={word} className="col-start-1 row-start-1">
                    {Array.from(word, (letter, index) => <span key={index} className="opacity-0">{letter}</span>)}
                  </span>
                ))}
              </span>
            )}
          </div>
          <p id="keyword-variants-hint" className="mt-2 font-sans text-sm text-cloud/85">
            Separate variants with commas.
          </p>
          <p role="status" className={isSearching || (isCurrentResult && !stats) ? 'mt-2 text-sm text-cloud/85' : 'sr-only'}>
            {isSearching ? 'Searching…' : stats
              ? `${stats.count.toLocaleString()} ${stats.count === 1 ? 'occurrence' : 'occurrences'} in ${stats.messageCount.toLocaleString()} ${stats.messageCount === 1 ? 'message' : 'messages'}.`
              : isCurrentResult && trimmedKeyword ? 'Search could not finish.' : ''}
          </p>

          {stats && (
            <div ref={resultRef} className="mt-8 pt-6 border-t border-glass-divider">
              <div className="flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-4">
                <span className="font-serif font-semibold text-pink text-5xl sm:text-7xl">
                  <CountUp value={stats.count} />
                </span>
                <span className="font-sans text-cloud/70 text-sm sm:text-base font-medium">
                  {stats.count === 1 ? 'time' : 'times'} in {stats.messageCount.toLocaleString()}{' '}
                  {stats.messageCount === 1 ? 'message' : 'messages'}
                  {stats.topHour !== null ? `, mostly around ${hourLabel(stats.topHour)}` : ''}
                </span>
              </div>
              {stats.medianGapMs !== null && (
                <p className="mt-2 font-sans text-sm text-cloud/70">
                  The median gap between matching messages was {formatKeywordGap(stats.medianGapMs)}.
                </p>
              )}

              {/* Timeline dots represent matching messages with resolved timestamps. */}
              {stats.count > 0 && span > 0 && stats.timelineTimestamps?.length > 0 && (
                <div className="relative mt-8 h-8 px-2">
                  <div className="absolute top-1/2 left-2 right-2 h-0.5 bg-[var(--glass-divider)] rounded-full" />
                  {stats.timelineTimestamps.map((ts, i) => {
                    const pct = Math.max(0, Math.min(100, ((ts - firstTime) / span) * 100));
                    return (
                      <div
                        key={i}
                        className="absolute top-1/2 w-2.5 h-2.5 rounded-full bg-pink -translate-x-1/2 -translate-y-1/2 pointer-events-none dark:shadow-[0_0_8px_var(--color-pink)] shadow-sm"
                        style={{ left: `${pct}%` }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default KeywordSearch;
