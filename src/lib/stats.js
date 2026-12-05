import { isUnwantedMessageText, isDeletedMessageText } from './parseChat.js';
import { getMessageEmojis } from './emojiStats.js';
import { DAY_MS, elapsedSequence, formatCalendarDate, getCalendarDate, makeCalendarTime } from './analysisTime.js';

export { isUnwantedMessageText, isDeletedMessageText };
export { getKeywordStats } from './keywordStats.js';

export function buildPhraseRe(list) {
  const parts = [...new Set(list.map((w) => w.toLowerCase()))]
    .sort((a, b) => b.length - a.length)
    .map((w) => {
      const base = w.replace(/[\uFE0E\uFE0F]/g, '');
      const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const varSelector = /[\u2764\p{Extended_Pictographic}]/u.test(base) ? '(?:\\uFE0F|\\uFE0E)?' : '';
      const L = /^[\p{L}\p{N}]/u.test(base) ? '(?<![\\p{L}\\p{N}])' : '';
      const R = /[\p{L}\p{N}]$/u.test(base) ? '(?![\\p{L}\\p{N}])' : '';
      return `${L}${esc}${varSelector}${R}`;
    });
  return new RegExp(`(?:${parts.join('|')})`, 'gu');
}

export function formatDuration(firstDate, lastDate) {
  if (!firstDate || !lastDate) return 'our time';
  const start = firstDate instanceof Date ? firstDate : new Date(firstDate);
  const end = lastDate instanceof Date ? lastDate : new Date(lastDate);
  const diffDays = Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));

  if (diffDays < 30) {
    return diffDays === 1 ? '1 day' : `${diffDays} days`;
  }
  if (diffDays < 365) {
    const months = Math.max(1, Math.round(diffDays / 30.4375));
    return months === 1 ? '1 month' : `${months} months`;
  }
  const years = Math.floor(diffDays / 365.25);
  const remMonths = Math.round((diffDays % 365.25) / 30.4375);
  if (remMonths === 0 || remMonths === 12) {
    const totalYears = remMonths === 12 ? years + 1 : years;
    return totalYears === 1 ? '1 year' : `${totalYears} years`;
  }
  const yStr = years === 1 ? '1 year' : `${years} years`;
  const mStr = remMonths === 1 ? '1 month' : `${remMonths} months`;
  return `${yStr}, ${mStr}`;
}

export function formatSinceDate(firstDate) {
  if (!firstDate) return '';
  const date = firstDate instanceof Date ? firstDate : new Date(firstDate);
  return formatCalendarDate(date, { month: 'short', year: 'numeric' });
}

export function getNonSystemMessages(messages) {
  return (messages || []).filter((m) => m && m.type !== 'system');
}

function getMsgDate(m) {
  return m ? m.timestamp : new Date();
}

const FULL_DATE = { day: 'numeric', month: 'long', year: 'numeric' };
const FULL_MONTH = { month: 'long', year: 'numeric' };
const SHORT_MONTH = { month: 'short', year: '2-digit' };
const SHORT_DATE = { month: 'short', day: 'numeric', year: 'numeric' };

function calendarDay(date) {
  return Math.floor(date.getTime() / DAY_MS) * DAY_MS;
}

function calendarMonth(date) {
  return makeCalendarTime(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function calendarDateKey(date) {
  return date.toISOString().split('T')[0];
}

function bumpCount(counts, key) {
  counts.set(key, (counts.get(key) || 0) + 1);
}

function getPeakPeriods(counts, dateOptions) {
  let count = 0;
  let dates = [];
  for (const [date, value] of counts) {
    if (value > count) {
      count = value;
      dates = [date];
    } else if (value === count) {
      dates.push(date);
    }
  }
  if (dates.length === 0) return null;
  const labels = dates.sort((a, b) => a - b).map((date) => formatCalendarDate(new Date(date), dateOptions));
  return { label: labels[0], labels, count };
}

function getMonthlyTrend(counts) {
  return [...counts].sort(([a], [b]) => a - b).map(([time, count]) => {
    const date = new Date(time);
    return {
      key: calendarDateKey(date).slice(0, -3),
      label: formatCalendarDate(date, SHORT_MONTH),
      count,
    };
  });
}

function leadingSenders(p1, p2, first, second) {
  if (first == null) return second == null ? [] : [p2];
  if (second == null || first > second) return [p1];
  return first < second ? [p2] : [p1, p2];
}

function countLeaders(p1, p2, first, second) {
  return leadingSenders(p1, p2, first || null, second || null);
}

function soloLeader(leaders) {
  return leaders.length === 1 ? leaders[0] : null;
}

export function getCalendarRange(messages) {
  let first = Infinity;
  let last = -Infinity;
  for (const message of messages || []) {
    const time = getCalendarDate(message).getTime();
    if (!Number.isFinite(time)) continue;
    first = Math.min(first, time);
    last = Math.max(last, time);
  }
  return {
    firstDate: Number.isFinite(first) ? new Date(first) : null,
    lastDate: Number.isFinite(last) ? new Date(last) : null,
  };
}

export function getEmojiStats(messages) {
  const counts = {}; // { sender: { emoji: count } }
  const validMessages = messages || [];

  for (const m of validMessages) {
    if (!counts[m.sender]) counts[m.sender] = {};
    for (const e of getMessageEmojis(m.text)) {
      counts[m.sender][e] = (counts[m.sender][e] || 0) + 1;
    }
  }
  const result = {};
  for (const sender in counts) {
    const sorted = Object.entries(counts[sender]).sort((a, b) => b[1] - a[1]);
    result[sender] = sorted.slice(0, 5); // top 5 per person
  }
  return result;
}

export function getEmojiComparison(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const order = [p1, p2];
  const bySender = { [p1]: {}, [p2]: {} };
  const total = {};
  const validMessages = messages || [];

  for (const m of validMessages) {
    if (!bySender[m.sender]) continue;
    for (const e of getMessageEmojis(m.text)) {
      bySender[m.sender][e] = (bySender[m.sender][e] || 0) + 1;
      total[e] = (total[e] || 0) + 1;
    }
  }

  const topEmojis = Object.entries(total)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([e]) => e);

  const rows = topEmojis.map((e) => ({
    emoji: e,
    left: bySender[p1]?.[e] || 0,
    right: bySender[p2]?.[e] || 0,
  }));

  const maxVal = Math.max(...rows.map((r) => Math.max(r.left, r.right)), 1);

  return { order, rows, maxVal };
}

export function getHeatmapData(messages) {
  // grid[day][hour] = count, day 0=Sun..6=Sat
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  const validMessages = messages || [];

  validMessages.forEach((m) => {
    const d = getCalendarDate(m);
    grid[d.getUTCDay()][d.getUTCHours()]++;
  });
  return grid;
}

// Reusable streak helper: longest run of consecutive calendar days where matchFn(m) is true
export function getLongestStreak(messages, matchFn) {
  const days = new Set();
  let longest = 0;
  const finishSegment = () => {
    let previousDay;
    let current = 0;
    for (const day of [...days].sort((a, b) => a - b)) {
      current = day - previousDay === DAY_MS ? current + 1 : 1;
      longest = Math.max(longest, current);
      previousDay = day;
    }
    days.clear();
  };

  for (const message of elapsedSequence(messages || [])) {
    if (message.meta?.timingUnresolved) {
      finishSegment();
    } else if (!matchFn || matchFn(message)) {
      days.add(calendarDay(getCalendarDate(message)));
    }
  }
  finishSegment();
  return longest;
}

export function getHighlights(messages) {
  const dayCounts = new Map();
  const monthCounts = new Map();
  let previousTime = null;
  let longestGapMs = null;
  for (const message of elapsedSequence(messages || [])) {
    if (!message.meta?.syntheticTimingBarrier) {
      const date = getCalendarDate(message);
      bumpCount(dayCounts, calendarDay(date));
      bumpCount(monthCounts, calendarMonth(date));
    }

    const time = message.meta?.timingUnresolved ? null : getMsgDate(message).getTime();
    if (time !== null && previousTime !== null && time >= previousTime) {
      longestGapMs = Math.max(longestGapMs ?? 0, time - previousTime);
    }
    previousTime = time;
  }

  return {
    busiestDay: getPeakPeriods(dayCounts, FULL_DATE),
    busiestMonth: getPeakPeriods(monthCounts, FULL_MONTH),
    longestStreak: getLongestStreak(messages),
    longestGapMs,
    longestGapDays: Math.round((longestGapMs ?? 0) / DAY_MS),
  };
}

const STOPWORDS = new Set([
  'the','a','an','is','to','and','of','in','it','you','i','for','on','with','this','that',
  'hai','ho','ka','ki','ke','h','na','se','ko','bhi','toh','hi','ye','main','tha','thi',
  'nahi','kya','to','me','my','your','are','was','be','but','so','just','not','de','do','media','omitted',
  'voice','deleted','message','tum','tu','have','rhi','hum','get','we','nahi','aur','nhi',
  'mein','don','can','tho','will','mujhe','tumhe','waha','kuch','kya','hogi','kar','liye',
  'hun','rha','meh','yeh','mei','woh','are','what','why','how','meri','teri','mera', "http", 
  "link","https", 'sent', 'attachment', 'reacted', 'link', 'audio', "started", "ended",
  "chat", 'liked', 'reply', 'forwarded', "video", "mere", "then", "mereko", 'meko', 'mujhe', 'us', 'ko', 'aur',
  'bhaiya', 'bhau', 'phone', 'saying', 'say', 'haan', 'ha', 'hnn', 'haa', 'haaa', 'ohh', 'oho', 'omg', 
  'okay', 'okk', 'ok', 'oke', 'okkk', 'haa','okie', 'ohk', 'ohkay', 'ohkkay', 'ohkk', 'hmm', 'hmmm', 
  'acha', 'accha', 'acha', 'achha', 'accha', 'good', 'hehe', 'haha', 'hahaa', 'hehehe', 'hahaha', 'hahahahaha',
  'she', 'he', 'mrs', 'mr', 'hahahahaha', 'hahahhahah', 'hahahahah', 
  
]);

export function getWordCloudData(messages, topN = 40) {
  return summarizeWordCloud(getConversationTextMessages(messages), topN);
}

function summarizeWordCloud(messages, topN = 40) {
  const counts = {};

  messages.forEach((m) => {
    const words =
      (m.text || '')
        .toLowerCase()
        .replace(/https?:\/\/\S+|www\.\S+/g, ' ')
        .match(/[\p{L}\p{M}]+/gu) || [];
    words.forEach((w) => {
      if (w.length < 3 || STOPWORDS.has(w)) return;
      counts[w] = (counts[w] || 0) + 1;
    });
  });
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, topN)
    .map(([text, value]) => ({ text, value }));
}

export function isMediaMessage(m) {
  if (!m) return false;
  return (
    m.type === 'media' ||
    m.type === 'sticker' ||
    m.type === 'photo' ||
    m.type === 'video' ||
    m.type === 'reel_share' ||
    Boolean(
      m.text &&
        (m.text.includes('<Media omitted>') ||
          m.text.includes('omitted>') ||
          /^(?:.*?\s+)?sent (?:an?\s+)?(?:attachment|photo|video|audio file|voice message|link|clip|post|story|reel)\.?$/i.test(
            m.text.trim()
          ))
    )
  );
}

function getConversationTextMessages(messages) {
  return (messages || []).filter((message) => message && !isMediaMessage(message) && !isUnwantedMessageText(message.text));
}

export function getMediaStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  let count1 = 0;
  let count2 = 0;
  const validMessages = messages || [];

  validMessages.forEach((m) => {
    if (isMediaMessage(m)) {
      if (m.sender === p1) count1++;
      else if (m.sender === p2) count2++;
    }
  });
  const total = count1 + count2;
  return { [p1]: count1, [p2]: count2, count1, count2, total };
}

export function getOverviewStats(messages) {
  const validMessages = messages || [];
  if (validMessages.length === 0) {
    return { totalMessages: 0, totalWords: 0, uniqueDays: 0, totalMedia: 0, firstDate: null, lastDate: null };
  }
  const totalMessages = validMessages.length;
  const totalWords = validMessages.reduce((sum, m) => sum + (m.text || '').trim().split(/\s+/).filter(Boolean).length, 0);
  const uniqueDays = new Set(validMessages.map((m) => calendarDay(getCalendarDate(m)))).size;
  const totalMedia = validMessages.filter(isMediaMessage).length;
  const firstDate = getMsgDate(validMessages[0]);
  const lastDate = getMsgDate(validMessages[validMessages.length - 1]);
  return { totalMessages, totalWords, uniqueDays, totalMedia, firstDate, lastDate };
}

export function getPeakSlot(grid) {
  const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  let best = { day: 0, hour: 0, count: 0 };
  grid.forEach((row, d) => {
    row.forEach((count, h) => {
      if (count > best.count) best = { day: d, hour: h, count };
    });
  });
  const period = best.hour < 12 ? 'am' : 'pm';
  const h12 = best.hour % 12 === 0 ? 12 : best.hour % 12;
  return { dayName: DAYS[best.day], hourLabel: `${h12}${period}`, count: best.count };
}

export function getCalendarBuckets(messages) {
  const counts = new Map();
  let firstDay = Infinity;
  let lastDay = -Infinity;
  let maxCount = 1;
  for (const message of messages || []) {
    const day = calendarDay(getCalendarDate(message));
    const count = (counts.get(day) || 0) + 1;
    counts.set(day, count);
    firstDay = Math.min(firstDay, day);
    lastDay = Math.max(lastDay, day);
    maxCount = Math.max(maxCount, count);
  }
  return {
    firstDay: Number.isFinite(firstDay) ? firstDay : null,
    lastDay: Number.isFinite(lastDay) ? lastDay : null,
    maxCount,
    counts,
  };
}

export function getCalendarHeat(messages) {
  const { firstDay, lastDay, counts } = getCalendarBuckets(messages);
  if (firstDay === null) return [];

  const result = [];
  for (let day = firstDay; day <= lastDay; day += DAY_MS) {
    result.push({ date: new Date(day), count: counts.get(day) || 0 });
  }

  return result;
}

export function getInitiatorStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const firstMsgByDay = new Map();
  const validMessages = messages || [];

  const QUIET_MS = 3 * 60 * 60 * 1000;
  let prevT = -Infinity;
  validMessages.forEach((m) => {
    if (m.meta?.timingUnresolved) {
      prevT = null;
      return;
    }
    const t = getMsgDate(m).getTime();
    const key = calendarDay(getCalendarDate(m));
    // Count the first message after a quiet interval in each calendar day.
    if (prevT !== null && !firstMsgByDay.has(key) && t - prevT > QUIET_MS) {
      firstMsgByDay.set(key, m.sender);
    }
    prevT = t;
  });

  let count1 = 0;
  let count2 = 0;
  firstMsgByDay.forEach((sender) => {
    if (sender === p1) count1++;
    else if (sender === p2) count2++;
  });

  const total = count1 + count2;
  const p1Pct = total > 0 ? Math.round((count1 / total) * 100) : 0;
  const p2Pct = total > 0 ? 100 - p1Pct : 0;

  return {
    leaders: countLeaders(p1, p2, count1, count2),
    p1: { name: p1, count: count1, pct: p1Pct },
    p2: { name: p2, count: count2, pct: p2Pct },
  };
}

export function getLongestMessage(messages, senders) {
  return summarizeLongestMessage(getConversationTextMessages(messages), senders);
}

function summarizeLongestMessage(messages, senders) {
  const defaultSender = senders && senders[0] ? senders[0] : 'unknown';

  let best = null;
  let maxWords = -1;

  messages.forEach((m) => {
    const words = m.text.trim().split(/\s+/).length;
    if (words > maxWords) {
      maxWords = words;
      best = m;
    }
  });

  if (!best) {
    return { text: '', wordCount: 0, sender: defaultSender, date: new Date() };
  }

  const rawText = (best.text || '').trim();
  const truncatedText = rawText.length > 200 ? rawText.slice(0, 200).trim() + '…' : rawText;

  return {
    text: truncatedText,
    wordCount: maxWords,
    sender: best.sender,
    date: getMsgDate(best),
    formattedDate: formatCalendarDate(getCalendarDate(best), FULL_DATE),
  };
}

export function getLateNightStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  let count1Total = 0;
  let count2Total = 0;
  let count1Late = 0;
  let count2Late = 0;
  const validMessages = messages || [];

  validMessages.forEach((m) => {
    const h = getCalendarDate(m).getUTCHours();
    const isLate = h >= 0 && h < 4;
    if (m.sender === p1) {
      count1Total++;
      if (isLate) count1Late++;
    } else if (m.sender === p2) {
      count2Total++;
      if (isLate) count2Late++;
    }
  });

  const p1Pct = count1Total > 0 ? Math.round((count1Late / count1Total) * 100) : 0;
  const p2Pct = count2Total > 0 ? Math.round((count2Late / count2Total) * 100) : 0;

  return {
    p1: { name: p1, count: count1Late, pct: p1Pct },
    p2: { name: p2, count: count2Late, pct: p2Pct },
  };
}

export function getVerbosityStats(messages, senders) {
  return summarizeVerbosity(getConversationTextMessages(messages), senders);
}

function summarizeVerbosity(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  let words1 = 0;
  let msgs1 = 0;
  let words2 = 0;
  let msgs2 = 0;
  messages.forEach((m) => {
    const words = m.text.trim().split(/\s+/).length;
    if (m.sender === p1) {
      words1 += words;
      msgs1++;
    } else if (m.sender === p2) {
      words2 += words;
      msgs2++;
    }
  });

  const avg1 = msgs1 > 0 ? +(words1 / msgs1).toFixed(1) : 0;
  const avg2 = msgs2 > 0 ? +(words2 / msgs2).toFixed(1) : 0;

  return {
    p1: { name: p1, avg: avg1 },
    p2: { name: p2, avg: avg2 },
  };
}

export function getStoryTextStats(messages, senders, platforms) {
  const conversation = getConversationTextMessages(messages);
  const emptyVerbosity = summarizeVerbosity([], senders);
  const verbosity = { all: summarizeVerbosity(conversation, senders), empty: emptyVerbosity };
  for (const platform of platforms) {
    verbosity[platform] = platforms.length === 1
      ? verbosity.all
      : summarizeVerbosity(conversation.filter((message) => (message.platform || 'whatsapp') === platform), senders);
  }
  return {
    verbosity,
    longest: summarizeLongestMessage(conversation, senders),
    wordCloud: summarizeWordCloud(conversation),
  };
}

// ---------------------------------------------------------------------------
// FEATURE BATCH 2 STAT COMPUTATIONS
// ---------------------------------------------------------------------------

// Format milliseconds into human-friendly duration
export function formatResponseTime(ms) {
  if (ms == null || isNaN(ms) || ms < 0) return '—';
  const mins = Math.round(ms / 60000);
  if (mins < 1) return '< 1 min';
  if (mins < 60) return `~${mins} min`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) {
    return remMins > 0 ? `~${hrs}h ${remMins}m` : `~${hrs}h`;
  }
  const days = Math.round(mins / 1440);
  return `~${days} day${days === 1 ? '' : 's'}`;
}

// 1. Response Time
export function getResponseTimeStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const data = new Map([p1, p2].map((sender) => [sender, { sumMs: 0, count: 0, longestGapMs: null, longestGapMessage: null }]));
  const MAX_REPLY_GAP = 12 * 60 * 60 * 1000; // 12 hours
  const previousByPlatform = new Map();
  for (const current of elapsedSequence(messages || [])) {
    const platform = current.platform || 'whatsapp';
    if (current.meta?.timingUnresolved) {
      previousByPlatform.delete(platform);
      continue;
    }
    const previous = previousByPlatform.get(platform);
    previousByPlatform.set(platform, current);
    if (!previous || previous.sender === current.sender || !data.has(previous.sender)) continue;
    const reply = data.get(current.sender);
    if (!reply) continue;

    const gapMs = getMsgDate(current) - getMsgDate(previous);
    if (!Number.isFinite(gapMs) || gapMs < 0) continue;
    if (gapMs <= MAX_REPLY_GAP) {
      reply.sumMs += gapMs;
      reply.count++;
    }
    if (reply.longestGapMs === null || gapMs > reply.longestGapMs) {
      reply.longestGapMs = gapMs;
      reply.longestGapMessage = current;
    }
  }

  const average = ({ sumMs, count }) => count > 0 ? sumMs / count : null;
  const p1Avg = average(data.get(p1));
  const p2Avg = average(data.get(p2));
  const fasterSenders = leadingSenders(p1, p2, p1Avg === null ? null : -p1Avg, p2Avg === null ? null : -p2Avg);
  const describeReply = (sender, avg) => {
    const { longestGapMs, longestGapMessage, count } = data.get(sender);
    return {
      name: sender,
      avgReplyMs: avg === null ? null : Math.round(avg),
      formattedAvg: avg === null ? 'No reply samples' : formatResponseTime(avg),
      longestGapMs,
      formattedLongestGap: longestGapMs === null ? 'No reply samples' : formatResponseTime(longestGapMs),
      longestGapDate: longestGapMessage ? getMsgDate(longestGapMessage) : null,
      formattedLongestGapDate: longestGapMessage ? formatCalendarDate(getCalendarDate(longestGapMessage), SHORT_DATE) : null,
      replyCount: count,
    };
  };

  return {
    [p1]: describeReply(p1, p1Avg),
    [p2]: describeReply(p2, p2Avg),
    order: [p1, p2],
    fasterSender: soloLeader(fasterSenders),
    fasterSenders,
  };
}

// 2. Milestone Counter
export function getMilestoneStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const validMessages = messages || [];
  const totalMessages = validMessages.length;
  let totalWords = 0;
  const msgsBySender = { [p1]: 0, [p2]: 0 };
  const wordsBySender = { [p1]: 0, [p2]: 0 };
  const dayCounts = new Map();
  let firstDay = Infinity;
  let lastDay = -Infinity;

  for (let i = 0; i < validMessages.length; i++) {
    const m = validMessages[i];
    const words = (m.text || '').trim().split(/\s+/).filter(Boolean).length;
    totalWords += words;
    if (msgsBySender[m.sender] !== undefined) {
      msgsBySender[m.sender]++;
      wordsBySender[m.sender] += words;
    }
    const day = calendarDay(getCalendarDate(m));
    bumpCount(dayCounts, day);
    firstDay = Math.min(firstDay, day);
    lastDay = Math.max(lastDay, day);
  }

  const daySpan = totalMessages > 0 ? (lastDay - firstDay) / DAY_MS + 1 : 1;

  const avgMessagesPerDay = totalMessages > 0 ? +(totalMessages / daySpan).toFixed(1) : 0;

  const peakDay = getPeakPeriods(dayCounts, FULL_DATE);
  const busiestDay = peakDay ? { date: peakDay.label, dates: peakDay.labels, count: peakDay.count } : null;

  const longestDailyStreak = getLongestStreak(validMessages);

  return {
    totalMessages,
    totalWords,
    daySpan,
    avgMessagesPerDay,
    busiestDay,
    longestDailyStreak,
    senders: [p1, p2],
    p1: { name: p1, messages: msgsBySender[p1], words: wordsBySender[p1] },
    p2: { name: p2, messages: msgsBySender[p2], words: wordsBySender[p2] },
  };
}

// 3. Love Word Tracker
export const LOVE_WORDS = ["love", "miss you", "miss u", "pyaar", "jaan", "baby", "babe", "cutie", "❤️", "😘", "darling", "shona", "bae", "miss uh",
  "sweetheart", "ily", "bubu", "dudu", "jaanu", 'honey', "😚", 'babyy', 'babyyy', 'muah', 'mwah', 'kiss u', 'kiss you', 'kiss uv',
];

const LOVE_RE = buildPhraseRe(LOVE_WORDS);

export function getLoveWordStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const wordCounts = {};
  LOVE_WORDS.forEach((w) => {
    wordCounts[w] = { [p1]: 0, [p2]: 0, total: 0 };
  });

  const totals = { [p1]: 0, [p2]: 0, overall: 0 };
  const monthlyCounts = new Map();
  const validMessages = messages || [];

  for (let i = 0; i < validMessages.length; i++) {
    const m = validMessages[i];
    const hits = (m.text || '').toLowerCase().match(LOVE_RE);
    if (!hits) continue;
    for (const rawLw of hits) {
      const lw = rawLw.replace(/[\uFE0E\uFE0F]/g, '') === '❤' ? '❤️' : rawLw;
      if (!wordCounts[lw]) continue;
      if (wordCounts[lw][m.sender] !== undefined) wordCounts[lw][m.sender]++;
      wordCounts[lw].total++;
      if (totals[m.sender] !== undefined) totals[m.sender]++;
      totals.overall++;
    }
    const month = calendarMonth(getCalendarDate(m));
    bumpCount(monthlyCounts, month);
  }

  const leaderboard = Object.entries(wordCounts)
    .map(([word, counts]) => ({
      word,
      total: counts.total,
      [p1]: counts[p1],
      [p2]: counts[p2],
    }))
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total);

  const topWord = leaderboard[0] || null;
  const loveComparison = wordCounts['love'] || { [p1]: 0, [p2]: 0, total: 0 };
  const loveLeaders = countLeaders(p1, p2, loveComparison[p1], loveComparison[p2]);
  const overallLeaders = countLeaders(p1, p2, totals[p1], totals[p2]);

  return {
    senders: [p1, p2],
    totals,
    leaderboard,
    topWord,
    whoSaysLoveMore: soloLeader(loveLeaders),
    whoSaysMoreOverall: soloLeader(overallLeaders),
    loveLeaders,
    overallLeaders,
    loveComparison,
    monthlyTrend: getMonthlyTrend(monthlyCounts),
  };
}

export function isEligibleMemoryCandidate(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.type && m.type !== 'text') return false;
  if (isMediaMessage(m)) return false;
  const t = (m.text || m.content || '').trim();
  if (t.length <= 5) return false;
  if (isUnwantedMessageText(t)) return false;
  return true;
}

export function isValidMemoryWindowMessage(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.type && m.type !== 'text') return false;
  if (isMediaMessage(m)) return false;
  const t = (m.text || m.content || '').trim();
  if (!t) return false;
  if (isUnwantedMessageText(t)) return false;
  return true;
}

// 4. Random Memory Picker
export function getRandomMemory(messages) {
  const validMessages = messages || [];
  if (validMessages.length === 0) return null;

  const candidates = [];
  for (let i = 0; i < validMessages.length; i++) {
    const m = validMessages[i];
    if (isEligibleMemoryCandidate(m)) {
      candidates.push(i);
    }
  }

  if (candidates.length === 0) return null;

  const randIdx = candidates[Math.floor(Math.random() * candidates.length)];
  const primaryMsg = validMessages[randIdx];
  const primaryDate = getMsgDate(primaryMsg);

  const windowMsgs = [primaryMsg];

  // Scan backwards for the closest valid conversational message within 15 minutes
  for (let step = 1; !primaryMsg.meta?.timingUnresolved && step <= 3 && randIdx - step >= 0; step++) {
    const prev = validMessages[randIdx - step];
    if (prev.meta?.timingUnresolved) break;
    const prevDate = getMsgDate(prev);
    if (Math.abs(primaryDate.getTime() - prevDate.getTime()) >= 15 * 60 * 1000) {
      break;
    }
    if (isValidMemoryWindowMessage(prev)) {
      windowMsgs.unshift(prev);
      break;
    }
  }

  // Scan forwards for the closest valid conversational message within 15 minutes
  if (!primaryMsg.meta?.timingUnresolved && windowMsgs.length < 3) {
    for (let step = 1; step <= 3 && randIdx + step < validMessages.length; step++) {
      const next = validMessages[randIdx + step];
      if (next.meta?.timingUnresolved) break;
      const nextDate = getMsgDate(next);
      if (Math.abs(nextDate.getTime() - primaryDate.getTime()) >= 15 * 60 * 1000) {
        break;
      }
      if (isValidMemoryWindowMessage(next)) {
        windowMsgs.push(next);
        break;
      }
    }
  }

  const calendarDate = getCalendarDate(primaryMsg);
  return {
    id: `${randIdx}-${Date.now()}-${Math.random()}`,
    date: formatCalendarDate(calendarDate, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    time: calendarDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }),
    messages: windowMsgs,
    primarySender: primaryMsg.sender,
  };
}

// 5. Call-out Streak
export const MORNING_PHRASES = ["good morning", "gm", "morning!"];
export const NIGHT_PHRASES = ["good night", "gn", "night night", "nite"];

const MORNING_RE = buildPhraseRe(MORNING_PHRASES);
const NIGHT_RE = buildPhraseRe(NIGHT_PHRASES);

function matchesAnyPhrase(text, re) {
  re.lastIndex = 0;
  return re.test((text || '').toLowerCase());
}

export function getCalloutStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const morningCounts = { [p1]: 0, [p2]: 0, total: 0 };
  const nightCounts = { [p1]: 0, [p2]: 0, total: 0 };
  const validMessages = messages || [];

  for (let i = 0; i < validMessages.length; i++) {
    const m = validMessages[i];
    if (matchesAnyPhrase(m.text, MORNING_RE)) {
      if (morningCounts[m.sender] !== undefined) morningCounts[m.sender]++;
      morningCounts.total++;
    }
    if (matchesAnyPhrase(m.text, NIGHT_RE)) {
      if (nightCounts[m.sender] !== undefined) nightCounts[m.sender]++;
      nightCounts.total++;
    }
  }

  const morningLeaders = countLeaders(p1, p2, morningCounts[p1], morningCounts[p2]);
  const nightLeaders = countLeaders(p1, p2, nightCounts[p1], nightCounts[p2]);

  const longestMorningStreak = getLongestStreak(validMessages, (m) => matchesAnyPhrase(m.text, MORNING_RE));
  const longestNightStreak = getLongestStreak(validMessages, (m) => matchesAnyPhrase(m.text, NIGHT_RE));

  return {
    senders: [p1, p2],
    morning: {
      counts: morningCounts,
      leader: soloLeader(morningLeaders),
      leaders: morningLeaders,
      longestStreak: longestMorningStreak,
    },
    night: {
      counts: nightCounts,
      leader: soloLeader(nightLeaders),
      leaders: nightLeaders,
      longestStreak: longestNightStreak,
    },
  };
}

// ---------------------------------------------------------------------------
// INSTAGRAM REEL & MEDIA BREAKDOWN STATS
// ---------------------------------------------------------------------------

/**
 * Calculates Reel statistics:
 * 1. Reel count per person and comparison
 * 2. Ping-pong streak: longest alternating streak between Aru & Avu
 * 3. Most active reel month and day
 *
 * @param {ChatMessage[]} messages
 * @param {string[]} senders
 */
export function getReelStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const validMessages = messages || [];
  const reelMessages = validMessages.filter((m) => m.type === 'reel_share');

  // 1. Reel count per person
  let count1 = 0;
  let count2 = 0;
  const monthlyCounts = new Map();
  const dailyCounts = new Map();

  reelMessages.forEach((m) => {
    if (m.sender === p1) count1++;
    else if (m.sender === p2) count2++;

    const date = getCalendarDate(m);
    bumpCount(monthlyCounts, calendarMonth(date));
    bumpCount(dailyCounts, calendarDay(date));
  });

  const totalReels = count1 + count2;
  const p1Pct = totalReels > 0 ? Math.round((count1 / totalReels) * 100) : 0;
  const p2Pct = totalReels > 0 ? 100 - p1Pct : 0;
  const leaders = countLeaders(p1, p2, count1, count2);

  // 2. Reel ping-pong streak:
  // Longest run of reels sent back-and-forth alternately (Aru -> Avu -> Aru -> Avu...)
  // with no reel from the same person twice in a row breaking the streak.
  let maxStreak = 0;
  let maxStart = null;
  let maxEnd = null;

  if (reelMessages.length === 1) {
    maxStreak = 1;
    maxStart = reelMessages[0];
    maxEnd = reelMessages[0];
  } else if (reelMessages.length > 1) {
    let currentStreak = 1;
    let currentStart = reelMessages[0];
    maxStreak = 1;
    maxStart = reelMessages[0];
    maxEnd = reelMessages[0];

    for (let i = 1; i < reelMessages.length; i++) {
      const prevMsg = reelMessages[i - 1];
      const currMsg = reelMessages[i];

      if (currMsg.sender !== prevMsg.sender) {
        currentStreak++;
        if (currentStreak > maxStreak) {
          maxStreak = currentStreak;
          maxStart = currentStart;
          maxEnd = currMsg;
        }
      } else {
        currentStreak = 1;
        currentStart = currMsg;
      }
    }
  }

  return {
    senders: [p1, p2],
    totalReels,
    p1: { name: p1, count: count1, pct: p1Pct },
    p2: { name: p2, count: count2, pct: p2Pct },
    leader: soloLeader(leaders),
    leaders,
    streak: {
      length: maxStreak,
      startDate: maxStart ? getMsgDate(maxStart) : null,
      endDate: maxEnd ? getMsgDate(maxEnd) : null,
      formattedStartDate: maxStart ? formatCalendarDate(getCalendarDate(maxStart), SHORT_DATE) : null,
      formattedEndDate: maxEnd ? formatCalendarDate(getCalendarDate(maxEnd), SHORT_DATE) : null,
    },
    busiestMonth: getPeakPeriods(monthlyCounts, FULL_MONTH),
    busiestDay: getPeakPeriods(dailyCounts, FULL_DATE),
    monthlyTrend: getMonthlyTrend(monthlyCounts),
  };
}

/**
 * Calculates Instagram Media Breakdown:
 * Categories:
 * - 'photo': individual photos (counts batch items, skips broken references)
 * - 'video': individual videos (counts batch items, skips broken references)
 * - 'reel_share': reel shares
 * - 'story_reply': story replies (tracked separately; EXCLUDED from totalMediaShared)
 *
 * Decision: Story replies are reactions to external content, not media exchanged directly.
 * Therefore totalMediaShared = photos + videos + reel_share.
 *
 * @param {ChatMessage[]} messages
 * @param {string[]} senders
 */
export function getMediaBreakdownStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const validMessages = messages || [];

  const initPerson = (name) => ({
    name,
    photos: 0,
    videos: 0,
    reels: 0,
    storyReplies: 0,
    totalMediaShared: 0,
  });

  const bySender = {
    [p1]: initPerson(p1),
    [p2]: initPerson(p2),
  };

  for (const m of validMessages) {
    const s = bySender[m.sender];
    if (!s) continue;

    if (m.type === 'reel_share') {
      s.reels++;
      s.totalMediaShared++;
    } else if (m.type === 'photo') {
      // Count individual photos in batch, skipping missing/broken URIs
      const count = Array.isArray(m.meta?.photos)
        ? m.meta.photos.filter((p) => p && typeof p.uri === 'string' && p.uri.trim() !== '').length || 1
        : 1;
      s.photos += count;
      s.totalMediaShared += count;
    } else if (m.type === 'video') {
      // Count individual videos in batch, skipping missing/broken URIs
      const count = Array.isArray(m.meta?.videos)
        ? m.meta.videos.filter((v) => v && typeof v.uri === 'string' && v.uri.trim() !== '').length || 1
        : 1;
      s.videos += count;
      s.totalMediaShared += count;
    } else if (m.type === 'story_reply') {
      // Explicitly tracked separately, NOT added to totalMediaShared
      s.storyReplies++;
    }
  }

  const totals = {
    photos: bySender[p1].photos + bySender[p2].photos,
    videos: bySender[p1].videos + bySender[p2].videos,
    reels: bySender[p1].reels + bySender[p2].reels,
    storyReplies: bySender[p1].storyReplies + bySender[p2].storyReplies,
    totalMediaShared: bySender[p1].totalMediaShared + bySender[p2].totalMediaShared,
  };

  const leaders = countLeaders(p1, p2, bySender[p1].totalMediaShared, bySender[p2].totalMediaShared);

  return {
    senders: [p1, p2],
    [p1]: bySender[p1],
    [p2]: bySender[p2],
    totals,
    leader: soloLeader(leaders),
    leaders,
  };
}

/**
 * Calculates Instagram Reaction statistics:
 * 1. Total reactions sent per person
 * 2. Most-used reaction emoji per person (sent to the other person) + comparison rows
 * 3. Reaction rate: percentage of person X's messages that received a reaction from person Y
 *    (Formula: (messages sent by X receiving >= 1 reaction from Y) / (total messages sent by X))
 *    Strictly excludes self-reactions and deduplicates multiple reactions on the same message per actor.
 * 4. Fastest reaction time (conditional):
 *    If reaction timestamps are present in export, compute fastest and average reaction latency.
 *    If absent, set hasReactionTimestamps: false and note that Instagram exports omit reaction timestamps.
 *
 * @param {ChatMessage[]} messages
 * @param {string[]} senders
 */
export function getReactionStats(messages, senders) {
  const [p1 = 'unknown', p2 = 'unknown'] = senders && senders.length === 2 ? senders : ['unknown', 'unknown'];
  const validMessages = messages || [];

  let reactionsSent1 = 0;
  let reactionsSent2 = 0;

  // Track emoji frequencies when reacting to the OTHER person
  // bySenderToOther[p1][emoji] = count of times p1 reacted with emoji to p2's messages
  const bySenderToOther = { [p1]: {}, [p2]: {} };
  const totalByEmoji = {};

  // For reaction rate:
  // totalSent[person] = total messages sent by that person
  // receivedReactionFromOther[person] = count of messages sent by that person that received >= 1 reaction from the other
  let totalSent1 = 0;
  let totalSent2 = 0;
  let reactedSent1 = 0;
  let reactedSent2 = 0;

  // For reaction latency (conditional):
  let latencyCount1 = 0;
  let latencySumMs1 = 0;
  let fastestMs1 = Infinity;

  let latencyCount2 = 0;
  let latencySumMs2 = 0;
  let fastestMs2 = Infinity;

  let anyReactionHasTimestamp = false;

  for (const m of validMessages) {
    if (m.sender === p1) totalSent1++;
    else if (m.sender === p2) totalSent2++;

    const rawReactions = m.reactions || m.meta?.reactions || [];
    if (!rawReactions || rawReactions.length === 0) continue;

    // Deduplicate reactions per actor on this message (keep latest one per person per message)
    const latestByActor = new Map();
    for (const r of rawReactions) {
      const actor = r.actor || r.sender;
      if (!actor || !(r.emoji || r.reaction)) continue;
      const time = r.timestamp instanceof Date ? r.timestamp.getTime() : NaN;
      const previous = latestByActor.get(actor);
      // Keep the last occurrence only when the timestamps are absent or equal.
      if (!previous || !Number.isFinite(previous.time) || time >= previous.time) {
        latestByActor.set(actor, { reaction: r, time });
      }
    }

    let p1ReactedToThisMsg = false;
    let p2ReactedToThisMsg = false;

    for (const [actor, { reaction: r, time }] of latestByActor) {
      const rawEmoji = r.emoji || r.reaction;
      const emoji = rawEmoji.replace(/[\uFE0E\uFE0F]/g, '') === '❤' ? '❤️' : rawEmoji;
      if (Number.isFinite(time)) anyReactionHasTimestamp = true;

      if (actor === p1) reactionsSent1++;
      else if (actor === p2) reactionsSent2++;

      // When actor reacts to the OTHER person's message:
      if (m.sender !== actor) {
        if (actor === p1 && m.sender === p2) {
          bySenderToOther[p1][emoji] = (bySenderToOther[p1][emoji] || 0) + 1;
          totalByEmoji[emoji] = (totalByEmoji[emoji] || 0) + 1;
          p1ReactedToThisMsg = true;

          // Latency check
          if (Number.isFinite(time) && !m.meta?.timingUnresolved && m.timestamp instanceof Date) {
            const diffMs = time - m.timestamp.getTime();
            if (diffMs >= 0 && diffMs < 14 * DAY_MS) {
              latencySumMs1 += diffMs;
              latencyCount1++;
              if (diffMs < fastestMs1) fastestMs1 = diffMs;
            }
          }
        } else if (actor === p2 && m.sender === p1) {
          bySenderToOther[p2][emoji] = (bySenderToOther[p2][emoji] || 0) + 1;
          totalByEmoji[emoji] = (totalByEmoji[emoji] || 0) + 1;
          p2ReactedToThisMsg = true;

          // Latency check
          if (Number.isFinite(time) && !m.meta?.timingUnresolved && m.timestamp instanceof Date) {
            const diffMs = time - m.timestamp.getTime();
            if (diffMs >= 0 && diffMs < 14 * DAY_MS) {
              latencySumMs2 += diffMs;
              latencyCount2++;
              if (diffMs < fastestMs2) fastestMs2 = diffMs;
            }
          }
        }
      }
    }

    // Reaction rate engagement tracking (strictly excluding self-reactions):
    if (m.sender === p1 && p2ReactedToThisMsg) {
      reactedSent1++;
    }
    if (m.sender === p2 && p1ReactedToThisMsg) {
      reactedSent2++;
    }
  }

  const totalReactionsSent = reactionsSent1 + reactionsSent2;
  const p1SentPct = totalReactionsSent > 0 ? Math.round((reactionsSent1 / totalReactionsSent) * 100) : 0;
  const p2SentPct = totalReactionsSent > 0 ? 100 - p1SentPct : 0;
  const reactionsSentLeaders = countLeaders(p1, p2, reactionsSent1, reactionsSent2);

  // Reaction rates:
  const p1ReactionRate = totalSent1 > 0 ? reactedSent1 / totalSent1 : 0;
  const p2ReactionRate = totalSent2 > 0 ? reactedSent2 / totalSent2 : 0;
  const reactionRateLeaders = countLeaders(p1, p2, p1ReactionRate, p2ReactionRate);

  // Most used reaction emoji per person
  const sortedP1Emojis = Object.entries(bySenderToOther[p1]).sort((a, b) => b[1] - a[1]);
  const sortedP2Emojis = Object.entries(bySenderToOther[p2]).sort((a, b) => b[1] - a[1]);

  const p1TopEmoji = sortedP1Emojis[0] ? { emoji: sortedP1Emojis[0][0], count: sortedP1Emojis[0][1] } : null;
  const p2TopEmoji = sortedP2Emojis[0] ? { emoji: sortedP2Emojis[0][0], count: sortedP2Emojis[0][1] } : null;

  // Emoji comparison rows for visualization matching EmojiStats.jsx
  const topReactionEmojis = Object.entries(totalByEmoji)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([e]) => e);

  const comparisonRows = topReactionEmojis.map((e) => ({
    emoji: e,
    left: bySenderToOther[p1]?.[e] || 0,
    right: bySenderToOther[p2]?.[e] || 0,
  }));

  const maxVal = Math.max(...comparisonRows.map((r) => Math.max(r.left, r.right)), 1);

  // Reaction times (conditional)
  const p1AvgLatency = latencyCount1 > 0 ? Math.round(latencySumMs1 / latencyCount1) : null;
  const p2AvgLatency = latencyCount2 > 0 ? Math.round(latencySumMs2 / latencyCount2) : null;
  const p1Fastest = fastestMs1 !== Infinity ? fastestMs1 : null;
  const p2Fastest = fastestMs2 !== Infinity ? fastestMs2 : null;

  return {
    senders: [p1, p2],
    totalReactionsSent,
    reactionsSent: {
      [p1]: { count: reactionsSent1, pct: p1SentPct },
      [p2]: { count: reactionsSent2, pct: p2SentPct },
      leader: soloLeader(reactionsSentLeaders),
      leaders: reactionsSentLeaders,
    },
    reactionRates: {
      [p1]: {
        rate: +(p1ReactionRate * 100).toFixed(1),
        messagesReacted: reactedSent1,
        totalMessages: totalSent1,
      },
      [p2]: {
        rate: +(p2ReactionRate * 100).toFixed(1),
        messagesReacted: reactedSent2,
        totalMessages: totalSent2,
      },
      leader: soloLeader(reactionRateLeaders),
      leaders: reactionRateLeaders,
    },
    topEmoji: {
      [p1]: p1TopEmoji,
      [p2]: p2TopEmoji,
    },
    comparison: {
      order: [p1, p2],
      rows: comparisonRows,
      maxVal,
    },
    timing: {
      hasReactionTimestamps: anyReactionHasTimestamp,
      [p1]: {
        avgMs: p1AvgLatency,
        formattedAvg: p1AvgLatency != null ? formatResponseTime(p1AvgLatency) : null,
        fastestMs: p1Fastest,
        formattedFastest: p1Fastest != null ? formatResponseTime(p1Fastest) : null,
      },
      [p2]: {
        avgMs: p2AvgLatency,
        formattedAvg: p2AvgLatency != null ? formatResponseTime(p2AvgLatency) : null,
        fastestMs: p2Fastest,
        formattedFastest: p2Fastest != null ? formatResponseTime(p2Fastest) : null,
      },
    },
  };
}

/**
 * Cross-Platform Unification Statistics (Phase 4)
 * Combines messages from multiple platforms (WhatsApp, Telegram, Instagram)
 * into a single unified relationship view.
 *
 * @param {ChatMessage[]} messages - Unified chronological message array
 * @param {Record<string, { platform: string, messages: ChatMessage[], rawSenders?: string[] }>} [loadedPlatforms]
 * @returns {Object}
 */
export function getCrossPlatformStats(messages, loadedPlatforms = {}) {
  const validMessages = messages || [];

  const platformCounts = {
    whatsapp: 0,
    telegram: 0,
    instagram: 0,
  };

  const platformDates = {
    whatsapp: { first: null, last: null },
    telegram: { first: null, last: null },
    instagram: { first: null, last: null },
  };

  const dayMap = new Map();
  let earliestMsg = null;
  let earliestTime = Infinity;
  for (const m of validMessages) {
    const p = m.platform || 'whatsapp';
    if (platformCounts[p] == null) {
      platformCounts[p] = 0;
      platformDates[p] = { first: null, last: null };
    }
    platformCounts[p]++;

    const d = getMsgDate(m);
    if (!platformDates[p].first || d < platformDates[p].first) {
      platformDates[p].first = d;
    }
    if (!platformDates[p].last || d > platformDates[p].last) {
      platformDates[p].last = d;
    }
    const time = d.getTime();
    if (time < earliestTime) {
      earliestTime = time;
      earliestMsg = m;
    }

    const dayKey = calendarDay(getCalendarDate(m));
    let day = dayMap.get(dayKey);
    if (!day) {
      day = { date: new Date(dayKey), total: 0, whatsapp: 0, telegram: 0, instagram: 0 };
      dayMap.set(dayKey, day);
    }
    day.total++;
    day[p] = (day[p] || 0) + 1;
  }

  if (loadedPlatforms && typeof loadedPlatforms === 'object') {
    for (const key of Object.keys(loadedPlatforms)) {
      if (platformCounts[key] == null) {
        platformCounts[key] = 0;
        platformDates[key] = { first: null, last: null };
      }
    }
  }

  const activePlatforms = Object.keys(platformCounts).filter((p) => platformCounts[p] > 0);
  const isMultiPlatform = activePlatforms.length > 1;
  const totalMessages = validMessages.length;

  const platformBreakdown = activePlatforms
    .map((p) => {
      const count = platformCounts[p];
      const pct = totalMessages > 0 ? Math.round((count / totalMessages) * 1000) / 10 : 0;
      const dates = platformDates[p] || {};
      return {
        platform: p,
        name: p === 'whatsapp' ? 'WhatsApp' : p === 'telegram' ? 'Telegram' : p === 'instagram' ? 'Instagram' : p,
        count,
        pct,
        firstDate: dates.first,
        lastDate: dates.last,
        color: p === 'whatsapp' ? '#25D366' : p === 'telegram' ? '#2AABEE' : '#8A2BE2',
      };
    })
    .sort((a, b) => b.count - a.count);

  // 1. Absolute first message ever across all loaded platforms
  let firstMessage = null;
  if (earliestMsg) {
    const d = getMsgDate(earliestMsg);
    const calendarDate = getCalendarDate(earliestMsg);
    firstMessage = {
      id: earliestMsg.id,
      sender: earliestMsg.sender,
      platform: earliestMsg.platform || 'whatsapp',
      platformName:
        earliestMsg.platform === 'instagram'
          ? 'Instagram'
          : earliestMsg.platform === 'telegram'
          ? 'Telegram'
          : 'WhatsApp',
      text: earliestMsg.text || '',
      timestamp: d,
      formattedDate: formatCalendarDate(calendarDate, SHORT_DATE),
      formattedTime: calendarDate.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'UTC',
      }),
    };
  }

  // 2. Busiest days and 3. platform migration share the same calendar day counts.
  const monthMap = {};
  let maxDayTotal = 0;
  let peakDays = [];
  for (const day of dayMap.values()) {
    if (day.total > maxDayTotal) {
      maxDayTotal = day.total;
      peakDays = [day];
    } else if (day.total === maxDayTotal) {
      peakDays.push(day);
    }

    const monthKey = calendarDateKey(day.date).slice(0, -3);
    const month = monthMap[monthKey] ??= {
      date: new Date(calendarMonth(day.date)), total: 0, whatsapp: 0, telegram: 0, instagram: 0,
    };
    month.total += day.total;
    month.whatsapp += day.whatsapp;
    month.telegram += day.telegram;
    month.instagram += day.instagram;
  }

  const busiestDays = peakDays.sort((a, b) => a.date - b.date).map((day) => {
    const bTotal = day.total;
    return {
      dateKey: calendarDateKey(day.date),
      total: bTotal,
      formattedDate: formatCalendarDate(day.date, SHORT_DATE),
      weekday: formatCalendarDate(day.date, { weekday: 'long' }),
      breakdown: {
        whatsapp: day.whatsapp,
        telegram: day.telegram,
        instagram: day.instagram,
      },
      shares: {
        whatsapp: Math.round((day.whatsapp / bTotal) * 100),
        telegram: Math.round((day.telegram / bTotal) * 100),
        instagram: Math.round((day.instagram / bTotal) * 100),
      },
    };
  });

  const sortedMonthKeys = Object.keys(monthMap).sort();
  const migrationTimeline = sortedMonthKeys.map((key) => {
    const item = monthMap[key];
    const total = item.total;
    return {
      monthKey: key,
      label: formatCalendarDate(item.date, SHORT_MONTH),
      fullLabel: formatCalendarDate(item.date, FULL_MONTH),
      total,
      whatsapp: item.whatsapp || 0,
      telegram: item.telegram || 0,
      instagram: item.instagram || 0,
      shares: {
        whatsapp: total > 0 ? Math.round(((item.whatsapp || 0) / total) * 100) : 0,
        telegram: total > 0 ? Math.round(((item.telegram || 0) / total) * 100) : 0,
        instagram: total > 0 ? Math.round(((item.instagram || 0) / total) * 100) : 0,
      },
      dominantPlatform:
        (item.whatsapp || 0) >= (item.telegram || 0) && (item.whatsapp || 0) >= (item.instagram || 0)
          ? 'whatsapp'
          : (item.telegram || 0) >= (item.instagram || 0)
          ? 'telegram'
          : 'instagram',
    };
  });

  const maxMonthTotal = Math.max(...migrationTimeline.map((m) => m.total), 1);

  let migrationNarrative = '';
  if (migrationTimeline.length > 0) {
    if (!isMultiPlatform) {
      const p = activePlatforms[0] || 'whatsapp';
      const name = p === 'whatsapp' ? 'WhatsApp' : p === 'telegram' ? 'Telegram' : 'Instagram';
      migrationNarrative = `Currently showing your entire conversation history on ${name}.`;
    } else {
      const firstMonth = migrationTimeline[0];
      const lastMonth = migrationTimeline[migrationTimeline.length - 1];
      const pName = (p) => (p === 'whatsapp' ? 'WhatsApp' : p === 'telegram' ? 'Telegram' : 'Instagram');
      if (firstMonth.dominantPlatform === lastMonth.dominantPlatform) {
        migrationNarrative = `Your primary home has been ${pName(firstMonth.dominantPlatform)}, with rich conversations spanning across platforms.`;
      } else {
        migrationNarrative = `Your conversation journey started on ${pName(firstMonth.dominantPlatform)} in ${firstMonth.label}, and steadily expanded onto ${pName(lastMonth.dominantPlatform)}.`;
      }
    }
  }

  return {
    isMultiPlatform,
    activePlatforms,
    totalMessages,
    platformBreakdown,
    firstMessage,
    busiestDay: busiestDays[0] || null,
    busiestDays,
    migrationTimeline,
    maxMonthTotal,
    migrationNarrative,
  };
}
