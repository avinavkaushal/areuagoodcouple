import { useState, useRef, useEffect } from 'react';
import gsap from 'gsap';
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion.js';
import { formatKeywordGap, getKeywordStats } from '../lib/keywordStats';
import CountUp from './CountUp';

const queryKeyOf = (keyword, wholeWord) => (keyword ? `${keyword}\u0000${wholeWord ? 1 : 0}` : '');

function KeywordSearch({ messages, timestampRange, searchKeyword }) {
  const [keyword, setKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [wholeWord, setWholeWord] = useState(false);
  const [result, setResult] = useState(null);
  const resultRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();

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
            className={`min-h-11 text-xs font-sans px-3 rounded-full transition-colors cursor-pointer border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink ${
              wholeWord
                ? 'bg-pink/20 text-cloud border-pink font-medium'
                : 'text-cloud/85 border-cloud/45 hover:text-cloud hover:border-cloud'
            }`}
          >
            Whole words only
          </button>
        </div>

        <div className="glass glass-lift rounded-3xl p-6 sm:p-9 shadow-xl">
          <h2 className="font-serif text-cloud text-3xl sm:text-5xl leading-snug">
            How many times did we say…
          </h2>
          <label htmlFor="keyword-query" className="mt-4 block text-sm font-medium text-cloud">Keyword and variants</label>
          <input
            id="keyword-query"
            type="text"
            value={keyword}
            onChange={handleInputChange}
            placeholder="sorry"
            aria-label="Keyword and variants"
            aria-describedby="keyword-variants-hint"
            className="mt-2 block min-h-11 w-full min-w-0 rounded-lg border border-cloud/55 bg-night/75 px-3 py-2 font-serif text-2xl italic text-pink placeholder:text-cloud/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink sm:text-3xl"
          />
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
