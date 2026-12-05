export const DAY_MS = 86_400_000;

const formatters = new Map();
const calendarFormatters = new Map();

export function getDeviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function makeCalendarTime(year, month, day, hour = 0, minute = 0, second = 0, millisecond = 0) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);
  return date.getTime();
}

function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-GB', {
      timeZone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }));
  }
  return formatters.get(timeZone);
}

// Encodes civil date/time fields in UTC for calendar arithmetic and formatting.
export function projectInstant(timestamp, timeZone) {
  const epoch = Number(timestamp);
  if (!Number.isFinite(epoch) || timeZone === 'UTC') return epoch;
  const fields = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(epoch)) {
    if (type !== 'literal') fields[type] = Number(value);
  }
  return makeCalendarTime(fields.year, fields.month, fields.day, fields.hour, fields.minute, fields.second, ((epoch % 1000) + 1000) % 1000);
}

export function createWallClockResolver(timeZone) {
  if (timeZone === 'UTC') return (calendarTime) => ({ timestamp: new Date(calendarTime) });

  const offsetsByDay = new Map();
  const offsetAt = (instant) => projectInstant(instant, timeZone) - instant;
  return (calendarTime) => {
    const day = Math.floor(calendarTime / DAY_MS) * DAY_MS;
    if (!offsetsByDay.has(day)) {
      offsetsByDay.set(day, [...new Set([day - DAY_MS, day, day + DAY_MS, day + 2 * DAY_MS].map(offsetAt))]);
    }
    const offsets = offsetsByDay.get(day);
    if (offsets.length === 1) return { timestamp: new Date(calendarTime - offsets[0]) };

    const guesses = offsets.map((offset) => calendarTime - offset).sort((a, b) => a - b);
    const exact = guesses.filter((instant) => projectInstant(instant, timeZone) === calendarTime);
    if (exact.length) {
      return {
        timestamp: new Date(exact[0]),
        ...(exact.length > 1 ? { timingUnresolved: 'ambiguous', timingLatest: exact[exact.length - 1] } : {}),
      };
    }

    // Order skipped wall times at the transition, before the first real wall time
    // after it. The representative timestamp never feeds elapsed-time metrics.
    let lo = guesses[0];
    let hi = guesses[guesses.length - 1];
    const priorOffset = offsetAt(lo);
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (offsetAt(mid) === priorOffset) lo = mid;
      else hi = mid;
    }
    return { timestamp: new Date(hi), timingUnresolved: 'nonexistent' };
  };
}

export function getCalendarDate(message) {
  if (Number.isFinite(message?.meta?.calendarTime)) return new Date(message.meta.calendarTime);
  const value = message?.timestamp ?? message?.date;
  const date = value instanceof Date ? value : new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
}

export function formatCalendarDate(date, options = {}) {
  if (!Number.isFinite(date.getTime())) return '—';
  const key = JSON.stringify(options);
  if (!calendarFormatters.has(key)) {
    calendarFormatters.set(key, new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }));
  }
  return calendarFormatters.get(key).format(date);
}

export function compareChatMessages(a, b) {
  return a.timestamp - b.timestamp || (a.meta?.calendarTime ?? 0) - (b.meta?.calendarTime ?? 0);
}

// Calendar counts visit real messages only. Elapsed-time sequences must also
// break at the later possible instant of an ambiguous WhatsApp message.
export function* elapsedSequence(messages = []) {
  const laterBarriers = [];
  for (const message of messages) {
    if (message.type !== 'system' && Number.isFinite(message.meta?.timingLatest)) {
      laterBarriers.push({
        timestamp: new Date(message.meta.timingLatest),
        platform: message.platform,
        type: 'system',
        meta: { timingUnresolved: 'ambiguous', syntheticTimingBarrier: true },
      });
    }
  }
  laterBarriers.sort(compareChatMessages);

  let index = 0;
  for (const message of messages) {
    while (index < laterBarriers.length && laterBarriers[index].timestamp <= (message.timestamp ?? message.date)) {
      yield laterBarriers[index++];
    }
    yield message;
  }
}
