import { useEffect, useMemo, useRef, useState } from 'react';
import { getHeatmapData, getPeakSlot } from '../lib/stats';
import { formatMessageCount, revealHeatmapRange } from '../lib/heatmapInspection';

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const PERIOD_LABELS = [
  { id: 'night', name: 'Night', sub: '12a–6a' },
  { id: 'morning', name: 'Morning', sub: '6a–12p' },
  { id: 'afternoon', name: 'Afternoon', sub: '12p–6p' },
  { id: 'evening', name: 'Evening', sub: '6p–12a' },
];

const HOUR_TICKS_CLEAN = [
  '12a', '', '', '3a', '', '',
  '6a', '', '', '9a', '', '',
  '12p', '', '', '3p', '', '',
  '6p', '', '', '9p', '', '',
];

const HOUR_LABELS_12H = [
  '12 AM', '1 AM', '2 AM', '3 AM', '4 AM', '5 AM',
  '6 AM', '7 AM', '8 AM', '9 AM', '10 AM', '11 AM',
  '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM',
  '6 PM', '7 PM', '8 PM', '9 PM', '10 PM', '11 PM',
];

const timeControlClass = 'min-h-11 min-w-0 w-full rounded-lg border border-cloud/55 bg-night px-2 text-base text-cloud sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink';

function slotLabel(day, time, isHourly) {
  if (isHourly) return `${DAYS_FULL[day]} at ${HOUR_LABELS_12H[time]}`;
  const start = HOUR_LABELS_12H[time * 6];
  const end = HOUR_LABELS_12H[((time + 1) * 6) % 24];
  return `${DAYS_FULL[day]}, ${PERIOD_LABELS[time].name} (${start} to ${end})`;
}

function getIntensityClass(count, max) {
  if (count === 0) {
    return 'bg-empty-cell border-cloud/35 hover:border-pink';
  }
  const ratio = count / max;
  if (ratio < 0.25) {
    return 'bg-pink/20 border-pink/30 hover:border-pink/60';
  }
  if (ratio < 0.55) {
    return 'bg-pink/45 border-pink/55 hover:border-pink/80';
  }
  if (ratio < 0.8) {
    return 'bg-pink/75 border-pink/90 hover:border-white dark:shadow-[0_0_8px_rgba(255,133,187,0.3)] shadow-sm';
  }
  return 'bg-[#C93F82] border-pink hover:border-white dark:shadow-[0_0_14px_rgba(201,63,130,0.55)] shadow-md';
}

function ActivityHeatmap({ messages, computedGrid }) {
  const grid = useMemo(() => computedGrid ?? getHeatmapData(messages), [computedGrid, messages]);
  const peak = useMemo(() => getPeakSlot(grid), [grid]);

  // Hourly peak slot
  const peakSlot = useMemo(() => {
    let best = { day: 0, hour: 0, count: 0 };
    grid.forEach((row, d) => {
      row.forEach((count, h) => {
        if (count > best.count) {
          best = { day: d, hour: h, count };
        }
      });
    });
    return best;
  }, [grid]);

  const maxHourCount = useMemo(() => Math.max(peakSlot.count, 1), [peakSlot.count]);

  // Group into 4 periods per day (Night, Morning, Afternoon, Evening) for uncluttered mobile view
  const periodGrid = useMemo(() => {
    return grid.map((row) => {
      let night = 0;     // 0..5
      let morning = 0;   // 6..11
      let afternoon = 0; // 12..17
      let evening = 0;   // 18..23
      row.forEach((count, h) => {
        if (h < 6) night += count;
        else if (h < 12) morning += count;
        else if (h < 18) afternoon += count;
        else evening += count;
      });
      return [night, morning, afternoon, evening];
    });
  }, [grid]);

  const peakPeriodSlot = useMemo(() => {
    let best = { day: 0, period: 0, count: 0 };
    periodGrid.forEach((row, d) => {
      row.forEach((count, p) => {
        if (count > best.count) {
          best = { day: d, period: p, count };
        }
      });
    });
    return best;
  }, [periodGrid]);

  const maxPeriodCount = useMemo(() => Math.max(peakPeriodSlot.count, 1), [peakPeriodSlot.count]);

  // View mode: default to 'period' on mobile to prevent cramps, 'hourly' on desktop
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return 'period';
    }
    return 'hourly';
  });

  const [inspection, setInspection] = useState(null);
  const [hovered, setHovered] = useState(null);
  const scrollerRef = useRef(null);
  const inspectedCellRef = useRef(null);
  const isHourly = viewMode === 'hourly';
  const selected = inspection ?? (isHourly ? peakSlot : { day: peakPeriodSlot.day, hour: peakPeriodSlot.period * 6 });
  const selectedDay = selected.day;
  const selectedTime = isHourly ? selected.hour : Math.floor(selected.hour / 6);
  const activeGrid = isHourly ? grid : periodGrid;
  const peakDay = isHourly ? peakSlot.day : peakPeriodSlot.day;
  const peakTime = isHourly ? peakSlot.hour : peakPeriodSlot.period;
  const maxCount = isHourly ? maxHourCount : maxPeriodCount;
  const gridColumns = isHourly
    ? 'grid-cols-[36px_repeat(24,minmax(0,1fr))] gap-1'
    : 'grid-cols-[28px_repeat(4,minmax(0,1fr))] gap-1 sm:grid-cols-[40px_repeat(4,minmax(0,1fr))] sm:gap-3';

  useEffect(() => {
    const scroller = scrollerRef.current;
    const cell = inspectedCellRef.current;
    if (!isHourly || !scroller || !cell) return;
    const { left, right } = cell.getBoundingClientRect();
    revealHeatmapRange(scroller, left, right);
  }, [isHourly, selectedDay, selectedTime]);

  function inspectHour(day, hour) {
    setInspection({ day, hour });
    setHovered(null);
  }

  return (
    <section id="activity" className="relative overflow-hidden flex flex-col justify-center px-6 sm:px-14 md:px-20 py-24 sm:py-32">
      <div className="relative z-10 max-w-5xl w-full mx-auto">
        <p data-reveal className="font-sans text-pink text-xs uppercase tracking-wider font-semibold mb-3">
          our loudest hour
        </p>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 sm:mb-10">
          <h2 data-reveal="2" className="font-serif text-cloud text-3xl sm:text-5xl leading-tight max-w-2xl font-semibold">
            {peak.dayName}s around {peak.hourLabel}, we talk the most.
          </h2>

          {/* Liquid Glass View Toggle */}
          <div role="group" aria-label="Activity chart view" className="inline-flex p-1 rounded-full glass glass-strong text-xs shrink-0 self-start sm:self-auto shadow-md">
            <button
              type="button"
              aria-pressed={!isHourly}
              onClick={() => {
                setViewMode('period');
                setHovered(null);
              }}
              className={`min-h-11 px-3.5 rounded-full font-sans transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink ${
                viewMode === 'period'
                  ? 'bg-pink text-on-pink font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_4px_12px_-2px_color-mix(in_oklab,var(--color-pink)_65%,transparent)]'
                  : 'text-cloud'
              }`}
            >
              4 Periods
            </button>
            <button
              type="button"
              aria-pressed={isHourly}
              onClick={() => {
                setViewMode('hourly');
                setHovered(null);
              }}
              className={`min-h-11 px-3.5 rounded-full font-sans transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink ${
                viewMode === 'hourly'
                  ? 'bg-pink text-on-pink font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_4px_12px_-2px_color-mix(in_oklab,var(--color-pink)_65%,transparent)]'
                  : 'text-cloud'
              }`}
            >
              24 Hours
            </button>
          </div>
        </div>

        <div className="glass rounded-3xl p-4 sm:p-8 select-none">
          <div
            key={viewMode}
            ref={scrollerRef}
            role="img"
            aria-label={isHourly ? 'Activity heatmap by weekday and hour' : 'Activity heatmap by weekday and period'}
            tabIndex={-1}
            className={`animate-fade-in ${isHourly ? 'overflow-x-auto no-scrollbar px-1 pb-1' : ''} ${hovered ? 'chart-dim' : ''}`}
          >
            <div className={isHourly ? 'min-w-[540px]' : ''}>
              <div className={`grid ${gridColumns} mb-2 text-center text-cloud`}>
                <div />
                {isHourly ? HOUR_TICKS_CLEAN.map((tick, hour) => (
                  <div key={hour} className="flex h-4 items-center justify-center text-[10px] font-mono">
                    {tick || <span className="size-1 rounded-full bg-cloud/65" />}
                  </div>
                )) : PERIOD_LABELS.map((period) => (
                  <div key={period.id} className="flex flex-col items-center">
                    <span className="text-[11px] font-sans font-medium sm:text-xs">{period.name}</span>
                    <span className="text-[10px] font-mono text-cloud/85">{period.sub}</span>
                  </div>
                ))}
              </div>

              <div className={isHourly ? 'space-y-1.5' : 'space-y-2'}>
                {activeGrid.map((row, day) => (
                  <div key={day} className={`grid ${gridColumns} items-center`}>
                    <span className="text-xs font-sans font-medium text-cloud">{DAYS_SHORT[day]}</span>

                    {row.map((count, time) => {
                      const isPeak = day === peakDay && time === peakTime && count > 0;
                      const isHovered = hovered?.day === day && hovered.time === time;
                      const isSelected = day === selectedDay && time === selectedTime;

                      return (
                        <div
                          key={time}
                          ref={isSelected ? inspectedCellRef : undefined}
                          data-cell="true"
                          data-active={isHovered ? 'true' : undefined}
                          data-selected={isSelected ? 'true' : undefined}
                          onPointerEnter={(event) => {
                            if (event.pointerType === 'mouse') setHovered({ day, time, count });
                          }}
                          onPointerLeave={() => setHovered(null)}
                          onClick={() => inspectHour(day, isHourly ? time : time * 6)}
                          className={`relative cursor-pointer border transition-all duration-150 ${
                            isHourly ? 'h-6 rounded sm:h-7' : 'h-11 rounded-xl sm:h-12'
                          } ${getIntensityClass(count, maxCount)} ${
                            isPeak ? 'ring-2 ring-pink dark:shadow-[0_0_12px_rgba(255,133,187,0.5)] shadow-sm' : ''
                          } ${isSelected ? 'outline-2 outline-offset-1 outline-cloud z-10' : ''} ${
                            isHovered ? `shadow-xl brightness-125 z-20 ${isHourly ? 'scale-125' : 'scale-105'}` : ''
                          }`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-3 border-t border-glass-divider pt-3 font-sans text-cloud">
            <div className="grid max-w-xs grid-cols-2 gap-2">
              <div>
                <label htmlFor="activity-day" className="block mb-1 text-xs font-semibold">Activity day</label>
                <select
                  id="activity-day"
                  value={selectedDay}
                  className={timeControlClass}
                  onChange={(event) => inspectHour(Number(event.currentTarget.value), selected.hour)}
                >
                  {DAYS_FULL.map((day, index) => <option key={day} value={index}>{day}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="activity-time" className="block mb-1 text-xs font-semibold">
                  {isHourly ? 'Activity hour' : 'Activity period'}
                </label>
                <select
                  id="activity-time"
                  value={selectedTime}
                  className={timeControlClass}
                  onChange={(event) => {
                    const time = Number(event.currentTarget.value);
                    inspectHour(selectedDay, isHourly ? time : time * 6);
                  }}
                >
                  {isHourly
                    ? HOUR_LABELS_12H.map((hour, index) => <option key={hour} value={index}>{hour}</option>)
                    : PERIOD_LABELS.map((period, index) => <option key={period.id} value={index}>{period.name}</option>)}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className={hovered ? 'sr-only' : 'min-h-5 text-sm'}>
                <strong className="font-semibold">{slotLabel(selectedDay, selectedTime, isHourly)}</strong>
                {' · '}{formatMessageCount(activeGrid[selectedDay][selectedTime])}
              </p>
              {hovered && (
                <p aria-hidden="true" className="min-h-5 text-sm">
                  <strong className="font-semibold">{slotLabel(hovered.day, hovered.time, isHourly)}</strong>
                  {' · '}{formatMessageCount(hovered.count)}
                </p>
              )}

              <div aria-hidden="true" className="flex shrink-0 items-center gap-2 text-xs">
                <span>Quiet</span>
                <div className="flex items-center gap-1">
                  <div className="size-2.5 rounded-[2px] border border-cloud/35 bg-empty-cell" />
                  <div className="size-2.5 rounded-[2px] bg-pink/25" />
                  <div className="size-2.5 rounded-[2px] bg-pink/55" />
                  <div className="size-2.5 rounded-[2px] bg-[#C93F82]" />
                </div>
                <span>Peak</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ActivityHeatmap;
