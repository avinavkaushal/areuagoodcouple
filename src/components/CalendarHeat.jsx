import { useMemo, useState, useEffect, useRef } from 'react';
import { getCalendarBuckets, formatDuration } from '../lib/stats';
import { DAY_MS, formatCalendarDate } from '../lib/analysisTime';
import { formatMessageCount, revealHeatmapRange } from '../lib/heatmapInspection';
import LiquidGlassSwitcher from './LiquidGlassSwitcher';

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const cellSize = 14;
const gridGap = 3;
const weekWidth = cellSize + gridGap;
const labelWidth = 30;
const overscan = 5;
const dateDisplay = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
const dayControlClass = 'min-h-11 rounded-lg border border-cloud/55 bg-night px-2 text-cloud focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink';

function dateInputValue(day) {
  return day === null ? '' : new Date(day).toISOString().split('T')[0].replace(/^\+/, '');
}

function CalendarHeat({ messages, views, counts, firstPlatforms }) {
  const [selectedFilter, setActiveFilter] = useState('all');
  const [inspection, setInspection] = useState(null);
  const [hoveredDay, setHoveredDay] = useState(null);
  const [showSquares, setShowSquares] = useState(() => typeof IntersectionObserver === 'undefined');
  const sectionRef = useRef(null);
  const scrollerRef = useRef(null);
  const dayTrackRef = useRef(null);
  const [visibleWeeks, setVisibleWeeks] = useState({ from: 0, to: 30 });

  function measureWeeks(node) {
    if (!node) return;
    const left = node.scrollLeft;
    const from = Math.max(0, Math.floor((left - labelWidth) / weekWidth) - overscan);
    const to = Math.ceil((left + node.clientWidth) / weekWidth) + overscan;
    setVisibleWeeks((previous) => previous.from === from && previous.to === to ? previous : { from, to });
  }

  useEffect(() => {
    if (showSquares || !sectionRef.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setShowSquares(true);
    }, { rootMargin: '320px 0px' });
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, [showSquares]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => measureWeeks(scroller));
      observer.observe(scroller);
      return () => observer.disconnect();
    }
    const resize = () => measureWeeks(scroller);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!hoveredDay) return;

    const handleScroll = () => {
      setHoveredDay(null);
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', handleScroll, { capture: true });
    };
  }, [hoveredDay]);

  const platformCounts = useMemo(() => {
    if (counts) return counts;
    const totals = { all: (messages || []).length, whatsapp: 0, instagram: 0, telegram: 0 };
    for (const m of messages || []) {
      const p = m.platform || 'whatsapp';
      totals[p] = (totals[p] || 0) + 1;
    }
    return totals;
  }, [counts, messages]);

  const platformSources = useMemo(() => {
    if (firstPlatforms) return firstPlatforms;
    const set = new Set();
    for (const m of messages || []) {
      if (m && m.type !== 'system' && m.platform) {
        set.add(m.platform);
      }
    }
    return Array.from(set);
  }, [firstPlatforms, messages]);

  const hasMultiplePlatforms = platformSources.length > 1;
  const activeFilter = hasMultiplePlatforms && platformCounts[selectedFilter] > 0 ? selectedFilter : 'all';

  const filterOptions = useMemo(() => {
    if (!hasMultiplePlatforms) return [];
    const opts = [{ id: 'all', label: 'All', count: platformCounts.all }];
    if (platformCounts.whatsapp > 0) {
      opts.push({ id: 'whatsapp', label: 'WhatsApp', color: 'var(--color-wa-pink)', count: platformCounts.whatsapp });
    }
    if (platformCounts.instagram > 0) {
      opts.push({ id: 'instagram', label: 'Instagram', color: 'var(--color-ig-pink)', count: platformCounts.instagram });
    }
    if (platformCounts.telegram > 0) {
      opts.push({ id: 'telegram', label: 'Telegram', color: 'var(--color-tg-pink)', count: platformCounts.telegram });
    }
    return opts;
  }, [platformCounts, hasMultiplePlatforms]);

  const calendar = useMemo(() => {
    if (views) return views[activeFilter].calendar;
    const filtered = activeFilter === 'all'
      ? messages || []
      : (messages || []).filter((m) => (m.platform || 'whatsapp') === activeFilter);
    return getCalendarBuckets(filtered);
  }, [views, messages, activeFilter]);
  const { firstDay, lastDay, counts: dayCounts, maxCount } = calendar;
  const inspectedDate = inspection ? inspection.value : dateInputValue(firstDay);
  const inspectedDay = inspection ? inspection.day : firstDay;
  const hasInspectedDay = Number.isFinite(inspectedDay) && inspectedDay >= firstDay && inspectedDay <= lastDay;
  const duration = firstDay === null ? 'no messages' : formatDuration(new Date(firstDay), new Date(lastDay));
  const padding = firstDay === null ? 0 : new Date(firstDay).getUTCDay();
  const cellCount = firstDay === null ? 0 : padding + (lastDay - firstDay) / DAY_MS + 1;
  const weekCount = Math.ceil(cellCount / 7);
  const firstWeek = Math.min(visibleWeeks.from, Math.max(0, weekCount - 1));
  const firstCell = firstWeek * 7;
  const visibleDays = useMemo(() => {
    if (!showSquares) return [];
    const length = Math.max(0, Math.min(cellCount, visibleWeeks.to * 7) - firstCell);
    return Array.from({ length }, (_, index) => {
      const dayOffset = firstCell + index - padding;
      if (dayOffset < 0) return null;
      const day = firstDay + dayOffset * DAY_MS;
      return { day, count: dayCounts.get(day) ?? 0 };
    });
  }, [showSquares, cellCount, visibleWeeks.to, firstCell, padding, firstDay, dayCounts]);

  // Active color for heat squares
  const activeSquareColor =
    activeFilter === 'whatsapp'
      ? 'bg-wa-pink'
      : activeFilter === 'instagram'
      ? 'bg-ig-pink'
      : activeFilter === 'telegram'
      ? 'bg-tg-pink'
      : 'bg-pink';

  function inspectDate(value, day) {
    setInspection({ value, day });
    setHoveredDay(null);

    const scroller = scrollerRef.current;
    const track = dayTrackRef.current;
    if (!scroller || !track || !Number.isFinite(day) || day < firstDay || day > lastDay) return;
    const week = Math.floor(((day - firstDay) / DAY_MS + padding) / 7);
    const left = track.getBoundingClientRect().left + week * weekWidth;
    revealHeatmapRange(scroller, left, left + cellSize);
    measureWeeks(scroller);
  }

  function stepDate(direction) {
    const day = hasInspectedDay ? inspectedDay + direction * DAY_MS : firstDay;
    if (day < firstDay || day > lastDay) return;
    inspectDate(dateInputValue(day), day);
  }

  function showDay(event, item) {
    if (event.pointerType !== 'mouse') return;
    const r = event.currentTarget.getBoundingClientRect();
    setHoveredDay({
      date: formatCalendarDate(new Date(item.day), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
      count: item.count,
      x: Math.min(window.innerWidth - 118, Math.max(118, r.left + r.width / 2)),
      y: r.top,
    });
  }

  return (
    <section
      id="calendar"
      ref={sectionRef}
      className="relative overflow-hidden flex flex-col justify-center px-6 sm:px-14 md:px-20 py-24 sm:py-32"
    >
      <div className="relative z-10 max-w-5xl mx-auto w-full">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4 sm:mb-6 min-w-0">
          <p data-reveal className="font-sans text-pink text-xs uppercase tracking-wider font-semibold">
            every single day
          </p>

          {/* Platform Switcher */}
          {hasMultiplePlatforms && (
            <LiquidGlassSwitcher
              options={filterOptions}
              activeValue={activeFilter}
              onChange={(filter) => {
                const scroller = scrollerRef.current;
                if (scroller) scroller.scrollLeft = 0;
                measureWeeks(scroller);
                setInspection(null);
                setHoveredDay(null);
                setActiveFilter(filter);
              }}
            />
          )}
        </div>

        <h2 data-reveal="2" className="font-serif text-cloud text-3xl sm:text-5xl leading-tight max-w-2xl font-semibold mb-8 sm:mb-10">
          {duration}, one square per day.
        </h2>

        {/* Glass card enclosing the graph */}
        <div className="glass rounded-3xl p-4 sm:p-8 space-y-4">
          <div
            ref={scrollerRef}
            role="img"
            aria-label="Daily message heatmap"
            className="overflow-x-auto no-scrollbar py-3 px-2"
            tabIndex={-1}
            onScroll={(event) => {
              setHoveredDay(null);
              measureWeeks(event.currentTarget);
            }}
          >
            <div className="inline-flex gap-3 items-center min-w-max">
              {/* Day of week labels */}
              <div className="grid grid-rows-7 gap-[3px] text-xs font-sans text-cloud pr-1 select-none">
                {DAY_LABELS.map((label, idx) => (
                  <div key={idx} className="h-3.5 w-3.5 flex items-center justify-center font-medium">
                    {idx % 2 === 1 ? label : ''}
                  </div>
                ))}
              </div>

              {/* Grid of contribution squares (7 rows, flow col) */}
              <div ref={dayTrackRef} className="relative shrink-0" style={{ width: Math.max(0, weekCount * weekWidth - gridGap), height: 7 * weekWidth - gridGap }}>
                <div className="absolute top-0 grid grid-rows-7 grid-flow-col gap-[3px] [&:hover>div:not(:hover)]:brightness-75" style={{ left: firstWeek * weekWidth }}>
                  {visibleDays.map((item, idx) => {
                    if (!item) {
                      return <div key={`pad-${idx}`} className="size-[14px]" />;
                    }
                    const isZero = item.count === 0;
                    const isSelected = hasInspectedDay && item.day === inspectedDay;
                    const opacity = isZero || isSelected ? 1 : 0.35 + (item.count / maxCount) * 0.65;

                    return (
                      <div
                        key={item.day}
                        data-selected={isSelected ? 'true' : undefined}
                        onPointerEnter={(event) => showDay(event, item)}
                        onPointerLeave={() => setHoveredDay(null)}
                        onClick={() => inspectDate(dateInputValue(item.day), item.day)}
                        style={{ opacity }}
                        className={`size-[14px] rounded-[3px] cursor-pointer transition-[transform,opacity,filter,box-shadow] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:scale-[1.7] hover:z-20 hover:opacity-100! hover:brightness-125! hover:ring-2 hover:ring-white/50 hover:shadow-[0_0_12px_rgba(255,133,187,0.7)] ${
                          isZero ? 'bg-empty-cell' : activeSquareColor
                        } ${isSelected ? 'z-10 outline-2 outline-offset-1 outline-cloud' : ''}`}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {firstDay !== null && (
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3 border-t border-glass-divider pt-3 font-sans text-cloud">
              <div>
                <label htmlFor="calendar-date" className="block mb-1 text-xs font-semibold">Calendar date</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Previous calendar date"
                    aria-disabled={hasInspectedDay && inspectedDay === firstDay}
                    className={`${dayControlClass} min-w-11 text-xl leading-none aria-disabled:opacity-60`}
                    onClick={() => stepDate(-1)}
                  >
                    <span aria-hidden="true">‹</span>
                  </button>
                  <input
                    id="calendar-date"
                    type="date"
                    min={dateInputValue(firstDay)}
                    max={dateInputValue(lastDay)}
                    value={inspectedDate}
                    aria-invalid={Boolean(inspectedDate) && !hasInspectedDay}
                    className={`${dayControlClass} w-34 text-base sm:text-sm`}
                    onChange={(event) => inspectDate(event.currentTarget.value, event.currentTarget.valueAsNumber)}
                  />
                  <button
                    type="button"
                    aria-label="Next calendar date"
                    aria-disabled={hasInspectedDay && inspectedDay === lastDay}
                    className={`${dayControlClass} min-w-11 text-xl leading-none aria-disabled:opacity-60`}
                    onClick={() => stepDate(1)}
                  >
                    <span aria-hidden="true">›</span>
                  </button>
                </div>
              </div>
              <p role="status" className="min-h-5 text-sm">
                {hasInspectedDay ? (
                  <>
                    <strong className="font-semibold">{formatCalendarDate(new Date(inspectedDay), dateDisplay)}</strong>
                    {' · '}{formatMessageCount(dayCounts.get(inspectedDay) ?? 0)}
                  </>
                ) : 'Choose a date within the chat range.'}
              </p>
            </div>
          )}
          <div aria-hidden="true" className="flex items-center justify-end gap-2 text-xs font-sans text-cloud">
            <span>Less</span>
            <div className="flex gap-1 items-center">
              <div className="w-2.5 h-2.5 rounded-[2px] bg-empty-cell" />
              <div className={`w-2.5 h-2.5 rounded-[2px] ${activeSquareColor} opacity-[0.35]`} />
              <div className={`w-2.5 h-2.5 rounded-[2px] ${activeSquareColor} opacity-[0.65]`} />
              <div className={`w-2.5 h-2.5 rounded-[2px] ${activeSquareColor} opacity-[1]`} />
            </div>
            <span>More</span>
          </div>
        </div>
      </div>

      {hoveredDay && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-full -mt-3 px-3 py-1.5 rounded-xl border border-cloud/55 bg-night text-xs font-sans whitespace-nowrap text-cloud shadow-xl"
          style={{
            left: hoveredDay.x,
            top: hoveredDay.y,
          }}
        >
          <span className="text-pink font-semibold">
            {hoveredDay.date}
          </span>
          {' · '}{formatMessageCount(hoveredDay.count)}
        </div>
      )}
    </section>
  );
}

export default CalendarHeat;
