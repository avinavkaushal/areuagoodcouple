import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWhatsApp,
  parseTelegramJson,
  parseInstagramJson,
  applyNicknameMapping,
  detectPlatform,
} from '../src/lib/parseChat.js';
import { isEligibleMemoryCandidate, isValidMemoryWindowMessage } from '../src/lib/stats.js';

test('system line with a colon inside quotes does not create a fake sender', () => {
  const r = parseWhatsApp(
    '12/05/2023, 10:00 - A created group "Foo: bar"\n12/05/2023, 10:01 - A: hi\n12/05/2023, 10:02 - B: yo'
  );
  assert.deepEqual(r.rawSenders.sort(), ['A', 'B']);
  assert.equal(r.messages.length, 2);
});

test('ISO-dated WhatsApp exports parse and are detected', () => {
  const txt = '2023-05-12, 10:00 - A: hi\n2023-05-12, 10:01 - B: yo\ncontinued line\n[2023-05-13 09:30:15] A: bracket style';
  const r = parseWhatsApp(txt);
  assert.equal(r.messages.length, 3);
  assert.equal(r.messages[0].timestamp.getFullYear(), 2023);
  assert.equal(r.messages[0].timestamp.getMonth(), 4);
  assert.equal(r.messages[0].timestamp.getDate(), 12);
  assert.equal(r.messages[1].text, 'yo\ncontinued line');
  assert.equal(detectPlatform(txt).platform, 'whatsapp');
});

test('Telegram reactions can be re-mapped repeatedly (swap Her/Him)', () => {
  const tg = {
    messages: [
      { id: 1, type: 'message', date: '2023-05-12T10:00:00', from: 'x', text: 'hello there',
        reactions: [{ emoji: '❤', count: 1, recent: [{ from: 'y' }] }] },
      { id: 2, type: 'message', date: '2023-05-12T10:02:00', from: 'y', text: 'yo' },
    ],
  };
  const p = parseTelegramJson(tg, {});
  const m1 = applyNicknameMapping(p.messages, { x: 'Her', y: 'Him' });
  const m2 = applyNicknameMapping(m1, { x: 'Him', y: 'Her' });
  assert.equal(m1[0].meta.reactions[0].actor, 'Him');
  assert.equal(m2[0].meta.reactions[0].actor, 'Her');
  assert.equal(m2[0].sender, 'Him');
});

test('Telegram reports missing and invalid dates without assigning neighboring timestamps', () => {
  const tg = {
    messages: [
      { id: 1, type: 'message', date: '2023-05-12T10:00:00', from: 'x', text: 'one' },
      { id: 2, type: 'message', from: 'y', text: 'no date' },
      { id: 3, type: 'message', date: 'garbage', from: 'x', text: 'bad date' },
    ],
  };
  const r = parseTelegramJson(tg);
  assert.deepEqual(r.messages.map(({ text }) => text), ['one']);
  assert.deepEqual(r.excludedRows.map(({ line }) => line), [2, 3]);
  assert.throws(() => parseTelegramJson({ messages: [{ id: 1, from: 'x', text: 'hi' }] }), /no message has a valid date/);
});

test('Instagram message without timestamp_ms is skipped, not placed in 1970', () => {
  const r = parseInstagramJson({
    participants: [{ name: 'a' }, { name: 'b' }],
    messages: [
      { sender_name: 'a', timestamp_ms: 1700000000000, content: 'ok' },
      { sender_name: 'b', content: 'ghost' },
      { sender_name: 'b', timestamp_ms: 0, content: 'zero' },
    ],
  });
  assert.equal(r.messages.length, 1);
  assert.equal(r.messages[0].text, 'ok');
});

test('Instagram classifies pasted and native Instagram reel permalinks', () => {
  const pasted = 'Look at this (https://www.instagram.com/reel/pasted_123/).';
  const native = 'https://instagram.com/reels/native-123/?igsh=abc';
  const { messages } = parseInstagramJson({ messages: [
    { sender_name: 'a', timestamp_ms: 1700000000000, content: pasted },
    { sender_name: 'b', timestamp_ms: 1700000001000, content: 'Native caption', share: { link: native } },
  ] });

  assert.deepEqual(messages.map((message) => [message.type, message.text, message.meta?.reelLink]), [
    ['reel_share', pasted, 'https://www.instagram.com/reel/pasted_123/'],
    ['reel_share', '', native],
  ]);
});

test('Instagram posts and reel lookalike links count as ordinary messages or native media shares', () => {
  const links = [
    'https://www.instagram.com/p/post123/',
    'https://example.com/reel/fake/',
    'https://www.instagram.com.example.com/reel/fake/',
    'https://www.instagram.com@example.com/reel/fake/',
    'https://www.instagram.com/p/reel/fake/',
    'https://www.instagram.com/p/post123/?next=/reel/fake/',
    'https://www.instagram.com/reels/',
  ];
  const { messages } = parseInstagramJson({ messages: links.flatMap((link, i) => [
    { sender_name: 'a', timestamp_ms: 1700000000000 + i * 2, content: link },
    { sender_name: 'b', timestamp_ms: 1700000000001 + i * 2, share: { link } },
  ]) });

  assert.deepEqual(messages.map((message) => [message.type, message.text, message.meta?.reelLink]),
    links.flatMap((link) => [['text', link, undefined], ['media', '', undefined]]));
  assert.equal(isEligibleMemoryCandidate(messages[0]), false);
  assert.equal(isValidMemoryWindowMessage(messages[0]), false);
});

test('Instagram overlapping pages keep distinct attachments sent in the same millisecond', () => {
  const base = { sender_name: 'a', timestamp_ms: 1700000001000 };
  const firstPhoto = { ...base, photos: [{ uri: 'photos/first.jpg', creation_timestamp: 1700000001 }] };
  const secondPhoto = { ...base, photos: [{ uri: 'photos/second.jpg' }] };
  const video = { ...base, videos: [{ uri: 'videos/clip.mp4' }] };
  const { messages } = parseInstagramJson([
    { messages: [firstPhoto, secondPhoto, video] },
    { messages: [
      { ...base, photos: [{ creation_timestamp: 1700000001, uri: 'photos/first.jpg' }] },
      { sender_name: 'b', timestamp_ms: 1700000000000, content: 'Earlier message' },
    ] },
  ]);

  assert.deepEqual(messages.map((message) => message.type), ['text', 'photo', 'photo', 'video']);
  assert.deepEqual(messages.slice(1).map((message) => (message.meta.photos || message.meta.videos)[0].uri), [
    'photos/first.jpg', 'photos/second.jpg', 'videos/clip.mp4',
  ]);
});

test('Instagram overlapping pages merge complementary reactions without duplicating normalized reactions', () => {
  const base = { sender_name: 'a', timestamp_ms: 1700000000000, content: 'Hello \u00f0\u009f\u0098\u008a' };
  const heart = { reaction: '\u00e2\u009d\u00a4\u00ef\u00b8\u008f', actor: 'b', timestamp: 1700000001 };
  const { messages } = parseInstagramJson([
    { messages: [{ ...base, reactions: [heart] }] },
    { messages: [{ ...base, content: 'Hello 😊', reactions: [
      { reaction: '❤️', actor: 'b', timestamp_ms: 1700000001000 },
      { reaction: '😂', actor: 'a' },
    ] }] },
  ], { a: 'Her', b: 'Him' });

  assert.equal(messages.length, 1);
  assert.equal(messages[0].text, 'Hello 😊');
  assert.deepEqual(messages[0].reactions.map(({ emoji, actor, timestamp }) => [emoji, actor, timestamp?.getTime()]), [
    ['❤️', 'Him', 1700000001000], ['😂', 'Her', undefined],
  ]);
});

test('Instagram keeps a native story reply with no caption', () => {
  const { messages } = parseInstagramJson({ messages: [{
    sender_name: 'A', timestamp_ms: 1700000000000, story_share: { uri: 'stories/photo.jpg' },
  }] });
  assert.equal(messages[0]?.type, 'story_reply');
});
