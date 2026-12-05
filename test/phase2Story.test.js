import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeStory } from '../src/lib/analyzeStory.js';

function message(platform, sender, isoDate, text, fields = {}) {
  const timestamp = new Date(isoDate);
  return { platform, sender, timestamp, text, type: 'text', meta: { calendarTime: +timestamp }, ...fields };
}

test('story snapshots keep platform filters and reply sequences independent', () => {
  const messages = [
    message('telegram', 'Her', '2024-04-02T00:00:00Z', 'Morning coffee'),
    message('whatsapp', 'Him', '2024-04-02T00:02:00Z', 'Breakfast'),
    message('telegram', 'Him', '2024-04-02T00:10:00Z', 'Coffee sounds great'),
    message('whatsapp', 'Her', '2024-04-04T12:00:00Z', 'Yes, coffee!'),
  ];
  const story = analyzeStory(messages, { telegram: {}, whatsapp: {} });

  assert.deepEqual(story.platformCounts, { all: 4, whatsapp: 2, telegram: 2, instagram: 0 });
  assert.deepEqual(story.firstPlatforms, ['telegram', 'whatsapp']);
  assert.deepEqual(story.timestampRange, { first: messages[0].timestamp, last: messages[3].timestamp });
  assert.deepEqual(story.calendarRange, { firstDate: messages[0].timestamp, lastDate: messages[3].timestamp });
  assert.equal(story.crossPlatform.isMultiPlatform, true);
  assert.equal(story.crossPlatform.firstMessage.platform, 'telegram');
  assert.equal(story.milestoneViews.all.stats.totalWords, 8);
  const april2 = Date.parse('2024-04-02');
  const april4 = Date.parse('2024-04-04');
  assert.deepEqual(story.milestoneViews.all.calendar, {
    firstDay: april2, lastDay: april4, maxCount: 3, counts: new Map([[april2, 3], [april4, 1]]),
  });
  assert.equal(story.milestoneViews.telegram.highlights.busiestDay.count, 2);
  assert.equal(story.milestoneViews.telegram.verb.p2.avg, 3);
  assert.deepEqual(story.milestoneViews.whatsapp.calendar.counts, new Map([[april2, 1], [april4, 1]]));
  assert.equal(story.milestoneViews.whatsapp.late.p2.count, 1);
  assert.deepEqual(story.milestoneViews.instagram.calendar, {
    firstDay: null, lastDay: null, maxCount: 1, counts: new Map(),
  });
  assert.equal(story.response.Him.avgReplyMs, 10 * 60 * 1000);
  assert.equal(story.response.Her.replyCount, 0);
});

test('story flags distinguish reels, media and reactions for navigation', () => {
  const reel = message('instagram', 'Her', '2024-04-02T10:00:00Z', 'Clip', { type: 'reel_share' });
  const photo = message('instagram', 'Him', '2024-04-02T10:15:00Z', 'Attached', {
    meta: { calendarTime: Date.parse('2024-04-02T10:15:00Z'), photos: [{ uri: 'synthetic.jpg' }] },
  });
  const reaction = message('instagram', 'Her', '2024-04-02T10:20:00Z', 'Thanks', {
    reactions: [{ actor: 'Him', emoji: '❤️' }],
  });

  const reelStory = analyzeStory([reel], { instagram: {} });
  assert.deepEqual(reelStory.flags, { hasInstagram: true, hasReels: true, hasMedia: false, hasReactions: false });
  assert.equal(reelStory.reels.totalReels, 1);
  assert.strictEqual(reelStory.milestoneViews.instagram, reelStory.milestoneViews.all);

  const mediaStory = analyzeStory([photo, reaction], { instagram: {} });
  assert.deepEqual(mediaStory.flags, { hasInstagram: true, hasReels: false, hasMedia: true, hasReactions: true });
  assert.equal(mediaStory.reactions.totalReactionsSent, 1);
});

test('worker summaries keep message excerpts bounded regardless of chat size', () => {
  const messages = Array.from({ length: 5_000 }, (_, index) => (
    message('whatsapp', index % 2 ? 'Her' : 'Him', '2024-04-02T12:00:00Z', 'Coffee after work?')
  ));
  const story = structuredClone(analyzeStory(messages, { whatsapp: {} }));

  assert.equal(story.milestoneViews.all.stats.totalMessages, 5_000);
  assert.equal(story.milestoneViews.all.calendar.counts.size, 1);
  assert.ok(story.memory.messages.length <= 3);
  assert.deepEqual(story.wordCloud, [
    { text: 'coffee', value: 5_000 },
    { text: 'after', value: 5_000 },
    { text: 'work', value: 5_000 },
  ]);
  assert.ok(JSON.stringify(story).length < 20_000);
});

test('calendar snapshots keep only active days across a centuries-long gap', () => {
  const firstDay = Date.parse('2024-04-02');
  const lastDay = Date.parse('2500-04-04');
  const messages = [
    message('whatsapp', 'Her', '2024-04-02T19:00:00Z', 'Coffee after work?'),
    message('whatsapp', 'Him', '2500-04-04T20:00:00Z', 'Tomorrow sounds great'),
  ];
  const { milestoneViews } = structuredClone(analyzeStory(messages, { whatsapp: {} }));

  assert.deepEqual(milestoneViews.all.calendar, {
    firstDay, lastDay, maxCount: 1, counts: new Map([[firstDay, 1], [lastDay, 1]]),
  });
  assert.equal(Object.hasOwn(milestoneViews.all, 'days'), false);
});
