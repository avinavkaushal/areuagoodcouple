import test from 'node:test';
import assert from 'node:assert/strict';
import { getEmojiComparison, getEmojiStats, getKeywordStats } from '../src/lib/stats.js';
import { formatKeywordGap, makeKeywordWorkerPayload } from '../src/lib/keywordStats.js';

function message(text, time = 0, extra = {}) {
  return { sender: 'Her', text, timestamp: new Date(time), ...extra };
}

const mixedPlatformMessages = [
  message('nearby', Date.UTC(2024, 10, 3, 5, 30), {
    platform: 'whatsapp',
    meta: {
      calendarTime: Date.UTC(2024, 10, 3, 1, 30),
      timingUnresolved: 'ambiguous',
      timingLatest: Date.UTC(2024, 10, 3, 6, 30),
    },
  }),
  message('late', Date.UTC(2024, 10, 3, 6, 20), { platform: 'instagram' }),
  message('late', Date.UTC(2024, 10, 3, 6, 40), { platform: 'instagram' }),
];

test('keyword counts occurrences and reports no median gap for one matching message', () => {
  const result = getKeywordStats([message('Miss you, miss you'), message('bye', 1)], 'miss you');
  assert.equal(result.count, 2);
  assert.equal(result.messageCount, 1);
  assert.equal(result.medianGapMs, null);
  assert.deepEqual(result.timelineTimestamps, [0]);
});

test('keyword variants use NFC and case folding with explicit accent-free and Hinglish forms', () => {
  const messages = [message('CAFE\u0301 cafe accha achha')];
  assert.equal(getKeywordStats(messages, 'Café').count, 1);
  assert.equal(getKeywordStats(messages, 'cafe').count, 1);
  assert.equal(getKeywordStats(messages, 'Café, cafe, accha, achha, CAFÉ').count, 4);
});

test('keyword counts the longest listed variant once and treats combining marks as part of a word', () => {
  assert.equal(getKeywordStats([message('miss you miss you miss')], 'miss, miss you, you').count, 3);
  assert.equal(getKeywordStats([message('कल की क')], 'क', { wholeWord: true }).count, 1);
});

test('keyword gives the longest overlapping span priority across different starting offsets', () => {
  assert.equal(getKeywordStats([message('a b c d')], 'a b, b c d, c d', { wholeWord: true }).count, 1);
  assert.equal(getKeywordStats([message('abcdef')], 'ab, abc, cdef').count, 2);
  assert.equal(getKeywordStats([message('abcde')], 'ab, bc, cd, de').count, 2);
  assert.equal(getKeywordStats([message('🙂🙂🙂')], '🙂, 🙂🙂').count, 2);
});

test('keyword median uses consecutive matching messages and includes equal timestamps', () => {
  const messages = [
    message('hit'),
    message('hit'),
    message('hit', 60_000),
    message('hit hit', 120_000),
    message('hit', 3_720_000),
  ];
  assert.equal(getKeywordStats(messages, 'hit').medianGapMs, 60_000);
  assert.equal(getKeywordStats(messages.slice(0, 2), 'hit').medianGapMs, 0);
});

test('keyword median labels zero and formats gaps in human units', () => {
  assert.equal(formatKeywordGap(null), '');
  assert.equal(formatKeywordGap(0), 'under a minute');
  assert.equal(formatKeywordGap(60_000), '1 minute');
  assert.equal(formatKeywordGap(120_000), '2 minutes');
  assert.equal(formatKeywordGap(3_600_000), '1 hour');
  assert.equal(formatKeywordGap(86_400_000), '1 day');
});

test('keyword counts unresolved matches by their written hour and breaks elapsed gaps at unresolved rows', () => {
  const unresolved = { calendarTime: Date.UTC(2024, 10, 3, 1, 30), timingUnresolved: 'ambiguous' };
  const result = getKeywordStats([
    message('late', Date.UTC(2024, 10, 3, 4), { meta: { calendarTime: Date.UTC(2024, 10, 3, 0) } }),
    message('late late', Date.UTC(2024, 10, 3, 5, 30), { meta: unresolved }),
    message('late', Date.UTC(2024, 10, 3, 7), { meta: { calendarTime: Date.UTC(2024, 10, 3, 2) } }),
    message('nearby', Date.UTC(2024, 10, 3, 8), { meta: unresolved }),
    message('late', Date.UTC(2024, 10, 3, 9), { meta: { calendarTime: Date.UTC(2024, 10, 3, 4) } }),
    message('late', Date.UTC(2024, 10, 3, 9, 20), { meta: { calendarTime: Date.UTC(2024, 10, 3, 4, 20) } }),
  ], 'late');
  assert.equal(result.count, 6);
  assert.equal(result.messageCount, 5);
  assert.equal(result.topHour, 1);
  assert.equal(result.medianGapMs, 1_200_000);
});

test('keyword breaks a unified gap that crosses the later candidate of a repeated wall time', () => {
  const result = getKeywordStats(mixedPlatformMessages, 'late');
  assert.equal(result.messageCount, 2);
  assert.equal(result.medianGapMs, null);
});

test('keyword worker and direct search agree and keep at most 500 matching-message points', async () => {
  const posts = [];
  globalThis.self = { postMessage: (payload) => posts.push(payload) };
  try {
    await import('../src/lib/searchWorker.js');
    const messages = [
      message('hit in a system notice', 0, { type: 'system' }),
      ...Array.from({ length: 600 }, (_, i) => message('hit hit', i * 1_000)),
      ...mixedPlatformMessages,
    ];
    const payload = makeKeywordWorkerPayload(messages);
    globalThis.self.onmessage({ data: { type: 'INIT', payload: structuredClone(payload) } });
    globalThis.self.onmessage({ data: { type: 'SEARCH', payload: { searchId: 1, keyword: 'hit', wholeWord: false } } });
    const direct = getKeywordStats(messages, 'hit');
    assert.deepEqual(posts, [{ type: 'INIT_DONE' }, { type: 'SEARCH_RESULT', searchId: 1, result: direct }]);
    assert.equal(direct.count, 1_200);
    assert.equal(direct.timelineTimestamps.length, 500);
    assert.equal(direct.timelineTimestamps.at(0), 0);
    assert.equal(direct.timelineTimestamps.at(-1), 599_000);

    globalThis.self.onmessage({ data: { type: 'SEARCH', payload: { searchId: 2, keyword: 'late', wholeWord: true } } });
    assert.equal(posts[2].result.medianGapMs, null);
  } finally {
    delete globalThis.self;
  }
});

test('emoji counts full graphemes with tones, ZWJ, flags, and keycaps', () => {
  const messages = [message('👩🏽‍💻 🇮🇳 2⃣ ✌🏿 👩‍❤‍👩 2'), message('👩🏽‍💻', 1, { sender: 'Him' })];
  const her = Object.fromEntries(getEmojiStats(messages).Her);
  assert.deepEqual(her, { '👩🏽‍💻': 1, '🇮🇳': 1, '2️⃣': 1, '✌🏿': 1, '👩‍❤️‍👩': 1 });
  assert.deepEqual(getEmojiComparison(messages, ['Her', 'Him']).rows[0], { emoji: '👩🏽‍💻', left: 1, right: 1 });
});

test('emoji ignores literal URL emoji and keeps canonical variants in ordinary text', () => {
  const counts = getEmojiStats([message('https://example.com/😈 ❤️ ❤︎ www.example.com/👻 © ® ™')]);
  assert.deepEqual(counts.Her, [['❤️', 2]]);
});
