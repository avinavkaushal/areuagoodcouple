import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getCalendarHeat,
  getCalloutStats,
  getCrossPlatformStats,
  getHeatmapData,
  getHighlights,
  getInitiatorStats,
  getLongestStreak,
  getLoveWordStats,
  getMediaBreakdownStats,
  getMilestoneStats,
  getReactionStats,
  getReelStats,
  getResponseTimeStats,
} from '../src/lib/stats.js';

const senders = ['Her', 'Him'];

function message(sender, instant, wallTime = instant, options = {}) {
  const { platform = 'whatsapp', timingUnresolved, text = 'hello', ...rest } = options;
  return {
    sender,
    platform,
    type: 'text',
    text,
    timestamp: new Date(instant),
    meta: { calendarTime: Date.parse(wallTime), timingUnresolved },
    ...rest,
  };
}

test('calendar counts use written clock values, including unresolved WhatsApp rows', () => {
  const messages = [
    message('Her', '2024-03-10T04:59:00Z', '2024-03-09T23:59:00Z'),
    message('Him', '2024-03-10T07:30:00Z', '2024-03-10T02:30:00Z', { timingUnresolved: 'nonexistent' }),
  ];
  const heatmap = getHeatmapData(messages);
  assert.equal(heatmap[6][23], 1);
  assert.equal(heatmap[0][2], 1);
  assert.deepEqual(getCalendarHeat(messages).map(({ date, count }) => [date.toISOString().slice(0, 10), count]), [
    ['2024-03-09', 1], ['2024-03-10', 1],
  ]);
  assert.equal(getMilestoneStats(messages, senders).avgMessagesPerDay, 1);
});

test('calendar period leaders include all tied days and months in order', () => {
  const messages = [
    message('Her', '2024-04-01T04:30:00Z', '2024-03-31T23:30:00Z'),
    message('Him', '2024-04-01T05:30:00Z', '2024-04-01T00:30:00Z', { platform: 'telegram' }),
  ];
  const highlights = getHighlights(messages);
  assert.deepEqual(highlights.busiestDay.labels, ['March 31, 2024', 'April 1, 2024']);
  assert.deepEqual(highlights.busiestMonth.labels, ['March 2024', 'April 2024']);
  const crossPlatform = getCrossPlatformStats(messages);
  assert.deepEqual(crossPlatform.busiestDays.map((day) => day.dateKey), ['2024-03-31', '2024-04-01']);
  assert.deepEqual(crossPlatform.migrationTimeline.map((month) => month.monthKey), ['2024-03', '2024-04']);
});

test('reply estimates use elapsed time within each platform and break at unresolved WhatsApp rows', () => {
  const messages = [
    message('Her', '2024-11-03T05:00:00Z', '2024-11-03T01:00:00Z'),
    message('Her', '2024-11-03T05:05:00Z', '2024-11-03T01:05:00Z', { platform: 'telegram' }),
    message('Her', '2024-11-03T05:10:00Z', '2024-11-03T01:10:00Z', { timingUnresolved: 'ambiguous' }),
    message('Him', '2024-11-03T05:20:00Z', '2024-11-03T01:20:00Z', { platform: 'telegram' }),
    message('Him', '2024-11-03T07:00:00Z', '2024-11-03T02:00:00Z'),
    message('Her', '2024-11-03T07:10:00Z', '2024-11-03T02:10:00Z'),
  ];
  const stats = getResponseTimeStats(messages, senders);
  assert.equal(stats.Him.replyCount, 1);
  assert.equal(stats.Him.avgReplyMs, 900_000);
  assert.equal(stats.Him.longestGapMs, 900_000);
  assert.equal(stats.Her.replyCount, 1);
  assert.equal(stats.Her.avgReplyMs, 600_000);
});

test('resolved replies across a daylight saving jump use the absolute duration', () => {
  const messages = [
    message('Her', '2024-03-10T06:59:00Z', '2024-03-10T01:59:00Z'),
    message('Him', '2024-03-10T07:01:00Z', '2024-03-10T03:01:00Z'),
  ];
  assert.equal(getResponseTimeStats(messages, senders).Him.avgReplyMs, 120_000);
  assert.equal(getHighlights(messages).longestGapMs, 120_000);
});

test('a unified quiet gap cannot cross the later possible instant of a repeated WhatsApp time', () => {
  const repeated = message('Her', '2024-11-03T05:30:00Z', '2024-11-03T01:30:00Z', { timingUnresolved: 'ambiguous' });
  repeated.meta.timingLatest = Date.parse('2024-11-03T06:30:00Z');
  const messages = [repeated,
    message('Her', '2024-11-03T06:20:00Z', '2024-11-03T01:20:00Z', { platform: 'instagram' }),
    message('Him', '2024-11-03T06:40:00Z', '2024-11-03T01:40:00Z', { platform: 'instagram' }),
  ];
  const stats = getHighlights(messages);
  assert.equal(stats.longestGapMs, null);
  assert.equal(stats.busiestDay.count, 3);
  assert.equal(getResponseTimeStats(messages, senders).Him.avgReplyMs, 1_200_000);
});

test('simultaneous replies count as samples and yield joint leaders, with empty estimates reported separately', () => {
  const first = message('Her', '2024-04-01T08:00:00Z');
  const second = message('Him', '2024-04-01T08:00:00Z');
  const tie = getResponseTimeStats([first, second, first], senders);
  assert.deepEqual(tie.fasterSenders, senders);
  assert.equal(tie.Him.avgReplyMs, 0);
  assert.equal(tie.Him.longestGapMs, 0);

  const empty = getResponseTimeStats([first, { ...second, platform: 'telegram' }], senders);
  assert.deepEqual(empty.fasterSenders, []);
  assert.equal(empty.Him.avgReplyMs, null);
  assert.equal(empty.Him.formattedAvg, 'No reply samples');
  assert.equal(empty.Him.longestGapMs, null);
});

test('unresolved rows interrupt the elapsed gaps and daily greeting streaks', () => {
  const messages = [
    message('Her', '2024-11-01T05:00:00Z', '2024-11-01T01:00:00Z', { text: 'good morning' }),
    message('Him', '2024-11-03T04:00:00Z', '2024-11-03T00:00:00Z', { text: 'good morning' }),
    message('Her', '2024-11-03T05:30:00Z', '2024-11-03T01:30:00Z', { timingUnresolved: 'ambiguous', text: 'good morning' }),
    message('Him', '2024-11-04T12:00:00Z', '2024-11-04T07:00:00Z', { text: 'good morning' }),
    message('Her', '2025-11-02T05:30:00Z', '2025-11-02T01:30:00Z', { timingUnresolved: 'ambiguous' }),
    message('Him', '2025-11-03T15:00:00Z', '2025-11-03T10:00:00Z'),
  ];
  assert.equal(getLongestStreak(messages), 1);
  assert.equal(getCalloutStats(messages, senders).morning.longestStreak, 1);
  assert.equal(getHighlights(messages).longestGapDays, 2);
  assert.deepEqual(getInitiatorStats(messages, senders).leaders, senders);
});

test('equal reel, media, and love counts name both leaders, and empty categories name none', () => {
  const messages = [
    message('Her', '2024-05-01T03:00:00Z', '2024-04-30T23:00:00Z', { type: 'reel_share', platform: 'instagram', text: 'love' }),
    message('Him', '2024-05-01T07:00:00Z', '2024-05-01T03:00:00Z', { type: 'reel_share', platform: 'instagram', text: 'love' }),
  ];
  const reels = getReelStats(messages, senders);
  assert.deepEqual(reels.leaders, senders);
  assert.deepEqual(reels.busiestMonth.labels, ['April 2024', 'May 2024']);
  assert.deepEqual(reels.busiestDay.labels, ['April 30, 2024', 'May 1, 2024']);
  assert.deepEqual(getMediaBreakdownStats(messages, senders).leaders, senders);
  assert.deepEqual(getLoveWordStats(messages, senders).loveLeaders, senders);
  assert.deepEqual(getReelStats([], senders).leaders, []);
  assert.deepEqual(getMediaBreakdownStats([], senders).leaders, []);
  assert.deepEqual(getLoveWordStats([], senders).loveLeaders, []);
  assert.deepEqual(getCalloutStats([], senders).morning.leaders, []);
});

test('an older reaction cannot replace the latest reaction from the same person', () => {
  const messages = [message('Her', '2024-05-01T00:00:00Z', undefined, {
    platform: 'instagram',
    reactions: [
      { actor: 'Him', emoji: '👍', timestamp: new Date('2024-05-01T00:05:00Z') },
      { actor: 'Him', emoji: '😃', timestamp: new Date('2024-05-01T00:01:00Z') },
      { actor: 'Him', emoji: '🔥' },
    ],
  })];
  const stats = getReactionStats(messages, senders);
  assert.equal(stats.reactionsSent.Him.count, 1);
  assert.equal(stats.topEmoji.Him.emoji, '👍');
  assert.equal(stats.timing.Him.avgMs, 300_000);
  assert.equal(stats.timing.Her.avgMs, null);
  assert.deepEqual(getReactionStats([], senders).reactionRates.leaders, []);
});

test('reaction rate leaders compare exact rates before display rounding', () => {
  const reaction = (sender, actor) => message(sender, '2024-05-01T00:00:00Z', undefined, {
    platform: 'instagram',
    reactions: [{ actor, emoji: '👍' }],
  });
  const messages = [
    ...Array.from({ length: 499 }, () => message('Her', '2024-05-01T00:00:00Z')),
    ...Array.from({ length: 500 }, () => message('Him', '2024-05-01T00:00:00Z')),
    reaction('Her', 'Him'),
    reaction('Him', 'Her'),
  ];
  const stats = getReactionStats(messages, senders);
  assert.equal(stats.reactionRates.Her.rate, 0.2);
  assert.equal(stats.reactionRates.Him.rate, 0.2);
  assert.deepEqual(stats.reactionRates.leaders, ['Her']);
  assert.deepEqual(stats.reactionsSent.leaders, senders);
  assert.equal(stats.timing.hasReactionTimestamps, false);
});

test('a timestamped self-reaction leaves peer reaction rate and timing empty', () => {
  const messages = [message('Her', '2024-05-01T00:00:00Z', undefined, {
    platform: 'instagram',
    reactions: [{ actor: 'Her', emoji: '👍', timestamp: new Date('2024-05-01T00:05:00Z') }],
  })];
  const stats = getReactionStats(messages, senders);
  assert.deepEqual(stats.reactionRates.leaders, []);
  assert.equal(stats.timing.hasReactionTimestamps, true);
  assert.equal(stats.timing.Her.avgMs, null);
});
