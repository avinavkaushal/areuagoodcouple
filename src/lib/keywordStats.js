import { elapsedSequence, getCalendarDate } from './analysisTime.js';

const WORD_CHARACTER = '[\\p{L}\\p{M}\\p{N}]';
const TIMELINE_POINTS = 500;

function getSearchPatterns(keyword, wholeWord) {
  const variants = new Set((keyword || '').split(',').map((term) => term.trim().normalize('NFC')).filter(Boolean));
  const variantsByLength = new Map();
  for (const term of variants) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const group = variantsByLength.get(term.length);
    if (group) group.push(escaped);
    else variantsByLength.set(term.length, [escaped]);
  }

  return [...variantsByLength].sort(([a], [b]) => b - a).map(([, group]) => {
    const pattern = `(?:${group.join('|')})`;
    return new RegExp(wholeWord ? `(?<!${WORD_CHARACTER})${pattern}(?!${WORD_CHARACTER})` : pattern, 'giu');
  });
}

function countOccurrences(text, patterns) {
  let count = 0;
  if (patterns.length === 1) {
    while (patterns[0].test(text)) count++;
    return count;
  }

  let claimedEnds;
  // Reserve longer spans first. Among equal lengths, the first match wins.
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(text))) {
      const start = match.index;
      const end = pattern.lastIndex;
      claimedEnds ??= new Int32Array(text.length);

      let overlap = start;
      while (overlap < end && !claimedEnds[overlap]) overlap++;
      if (overlap < end) {
        // Any match starting before the end of this claimed span would also overlap it.
        pattern.lastIndex = claimedEnds[overlap];
        continue;
      }

      claimedEnds.fill(end, start, end);
      count++;
    }
  }
  return count;
}

export function makeKeywordWorkerPayload(messages) {
  return messages.map((message) => {
    const timestamp = message.timestamp ?? message.date;
    return {
      text: message.text,
      timestamp: timestamp instanceof Date ? timestamp.getTime() : timestamp,
      type: message.type,
      platform: message.platform,
      meta: {
        calendarTime: message.meta?.calendarTime,
        timingUnresolved: message.meta?.timingUnresolved,
        timingLatest: message.meta?.timingLatest,
      },
    };
  });
}

export function prepareKeywordMessages(messages) {
  const prepared = [];
  for (const message of elapsedSequence(messages || [])) {
    if (!message) continue;
    const barrier = message.meta?.syntheticTimingBarrier;
    if (message.type === 'system' && !barrier) continue;

    const timestamp = message.timestamp ?? message.date;
    prepared.push({
      text: barrier ? '' : (message.text || '').normalize('NFC'),
      time: timestamp == null ? NaN : new Date(timestamp).getTime(),
      hour: getCalendarDate(message).getUTCHours(),
      timingUnresolved: Boolean(barrier || message.meta?.timingUnresolved),
    });
  }
  return prepared;
}

export function searchKeywordMessages(messages, keyword, options = {}) {
  const wholeWord = typeof options === 'boolean' ? options : Boolean(options?.wholeWord);
  const patterns = getSearchPatterns(keyword, wholeWord);
  if (!patterns.length || !messages.length) return null;

  const hourCounts = new Array(24).fill(0);
  const hitTimestamps = [];
  const gaps = [];
  let count = 0;
  let messageCount = 0;
  let previousMatch = null;

  for (const { text, time, hour, timingUnresolved } of messages) {
    if (timingUnresolved) previousMatch = null;

    const occurrences = countOccurrences(text, patterns);
    if (!occurrences) continue;

    count += occurrences;
    messageCount++;
    if (Number.isInteger(hour)) hourCounts[hour] += occurrences;
    if (timingUnresolved || !Number.isFinite(time)) {
      previousMatch = null;
      continue;
    }

    hitTimestamps.push(time);
    if (previousMatch !== null && time >= previousMatch) gaps.push(time - previousMatch);
    previousMatch = time;
  }

  const maxHourCount = Math.max(...hourCounts);
  const topHour = maxHourCount ? hourCounts.indexOf(maxHourCount) : null;
  gaps.sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  let medianGapMs = null;
  if (gaps.length) {
    medianGapMs = gaps.length % 2 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2;
  }

  const timelineTimestamps = hitTimestamps.length <= TIMELINE_POINTS
    ? hitTimestamps
    : Array.from({ length: TIMELINE_POINTS }, (_, i) => (
        hitTimestamps[Math.round(i * (hitTimestamps.length - 1) / (TIMELINE_POINTS - 1))]
      ));
  return { count, messageCount, topHour, medianGapMs, timelineTimestamps };
}

export function getKeywordStats(messages, keyword, options) {
  return searchKeywordMessages(prepareKeywordMessages(messages), keyword, options);
}

export function formatKeywordGap(milliseconds) {
  if (milliseconds === null) return '';
  if (milliseconds < 60_000) return 'under a minute';

  const minutes = Math.round(milliseconds / 60_000);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

  const hours = Math.round(milliseconds / 3_600_000);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;

  const days = Math.round(milliseconds / 86_400_000);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}
