import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWhatsApp,
  parseTelegramJson,
  parseInstagramJson,
  parseChatFiles,
  applyNicknameMapping,
} from '../src/lib/parseChat.js';
import { getKeywordStats } from '../src/lib/stats.js';
import * as nicknameConfig from '../src/lib/nicknameConfig.js';
const { buildSettingsMappings } = nicknameConfig;

test('whole-word keyword search survives regex metacharacters', () => {
  const msgs = parseWhatsApp('12/05/2023, 10:00 - A: hello (hi) c++ what?\n12/05/2023, 10:01 - B: ok').messages;
  for (const kw of ['(hi', 'c++', 'what?', 'hi)', '[x', 'a\\b']) {
    assert.doesNotThrow(() => getKeywordStats(msgs, kw, { wholeWord: true }), kw);
  }
  assert.equal(getKeywordStats(msgs, 'c++', { wholeWord: true }).count, 1);
  assert.equal(getKeywordStats(msgs, 'hel', { wholeWord: true }).count, 0);
});

test('mdy dates detected even when day>12 appears after line 2000', () => {
  const lines = [];
  for (let i = 0; i < 2100; i++) lines.push(`01/05/2023, 10:00 - A: msg ${i}`);
  lines.push('01/20/2023, 10:00 - B: late');
  const { messages } = parseWhatsApp(lines.join('\n'));
  const last = messages[messages.length - 1].timestamp;
  assert.equal(last.getFullYear(), 2023);
  assert.equal(last.getMonth(), 0);
  assert.equal(last.getDate(), 20);
});

const file = (name, text) => ({ name, text: async () => text });

test('a batch reports every missing or corrupt file without importing a partial selection', async () => {
  const valid = file('valid.txt', '21/10/24, 16:13 - A: hello\n21/10/24, 16:14 - B: hi');
  await assert.rejects(
    parseChatFiles([valid, file('message_2.json', '{'), file('empty.txt', '')]),
    /message_2\.json:.*malformed JSON[\s\S]*empty\.txt:.*empty/i
  );
});

test('a recognized but empty Instagram page cannot disappear from a batch', async () => {
  const payload = { participants: [{ name: 'A' }, { name: 'B' }], messages: [] };
  const valid = { ...payload, messages: [{ sender_name: 'A', timestamp_ms: 1700000000000, content: 'Hello' }] };
  await assert.rejects(
    parseChatFiles([file('message_1.json', JSON.stringify(valid)), file('message_2.json', JSON.stringify(payload))]),
    /message_2\.json:.*no messages/i
  );
});

test('an Instagram page with no usable timestamps cannot disappear from a batch', async () => {
  const valid = file('message_1.json', '{"messages":[{"sender_name":"A","timestamp_ms":1700000000000,"content":"hi"}]}');
  const invalid = file('message_2.json', '{"messages":[{"sender_name":"B","timestamp_ms":"invalid"}]}');
  const overflow = file('message_3.json', '{"messages":[{"sender_name":"B","timestamp_ms":1e309}]}');
  await assert.rejects(parseChatFiles([valid, invalid, overflow]), /message_2\.json:.*no usable timestamps[\s\S]*message_3\.json:.*out-of-range timestamp/i);
});

test('an Instagram timestamp outside the Date range is reported before analysis', async () => {
  const payload = {
    messages: [
      { sender_name: 'A', timestamp_ms: 1700000000000, content: 'hello' },
      { sender_name: 'B', timestamp_ms: 9e15, content: 'hi' },
    ],
  };
  await assert.rejects(parseChatFiles([file('message_1.json', JSON.stringify(payload))]), /message_1\.json:.*out-of-range timestamp/i);
});

test('a 150,000-message Instagram page parses without a spread-argument limit', () => {
  const chat = parseInstagramJson({
    messages: Array.from({ length: 150_000 }, (_, i) => ({
      sender_name: i % 2 ? 'A' : 'B', timestamp_ms: 1700000000000 + i, content: 'hi',
    })),
  });
  assert.equal(chat.messages.length, 150_000);
});

test('Telegram reports stable participant IDs even if a sender name changes', () => {
  const chat = parseTelegramJson({
    messages: [
      { from: 'A', from_id: 'user1', date_unixtimestamp: '1700000000', text: 'one' },
      { from: 'B', from_id: 'user2', date_unixtimestamp: '1700000001', text: 'two' },
      { from: 'Renamed A', from_id: 'user1', date_unixtimestamp: '1700000002', text: 'three' },
    ],
  });
  assert.deepEqual(chat.rawSenders, ['A', 'B']);
  assert.deepEqual(chat.participantIds, { A: 'user1', B: 'user2' });
  assert.deepEqual(chat.messages.map((m) => m._rawSender), ['A', 'B', 'A']);
});

test('Telegram merges overlapping exports through a rename without inventing a third participant', async () => {
  const a = { from: 'A', from_id: 'user1', date_unixtimestamp: '1700000000', text: 'one' };
  const b = { from: 'B', from_id: 'user2', date_unixtimestamp: '1700000001', text: 'two' };
  const first = file('first.json', JSON.stringify({ messages: [a, b] }));
  const second = file('second.json', JSON.stringify({ messages: [{ ...a, from: 'New A' }, b] }));
  const chat = await parseChatFiles([first, second]);
  assert.deepEqual(chat.rawSenders, ['A', 'B']);
  assert.deepEqual(chat.participantIds, { A: 'user1', B: 'user2' });
  assert.equal(chat.messages.length, 2);
});

test('Telegram display labels cannot collide with another sender’s exported name', () => {
  const chat = parseTelegramJson({
    messages: [
      { from: 'Alex', from_id: 'user1', date_unixtimestamp: '1700000000', text: 'one' },
      { from: 'Alex', from_id: 'user2', date_unixtimestamp: '1700000001', text: 'two' },
      { from: 'Alex (2)', date_unixtimestamp: '1700000002', text: 'three' },
    ],
  });
  assert.equal(chat.rawSenders.length, 3);
  assert.equal(new Set(chat.messages.map((message) => message._rawSender)).size, 3);
  assert.equal(chat.participantIds['Alex (2)'], undefined);
});

test('remembered roles are scoped to a platform and pair, and IDs survive renames', () => {
  const { rememberChatMapping, getChatMapping } = nicknameConfig;
  const whatsapp = { platform: 'whatsapp', rawSenders: ['A', 'B'] };
  const telegram = { platform: 'telegram', rawSenders: ['A', 'B'], participantIds: { A: 'user1', B: 'user2' } };
  const records = rememberChatMapping(rememberChatMapping({}, whatsapp, 'A', 'B'), telegram, 'B', 'A');
  assert.deepEqual(getChatMapping(records, whatsapp), { A: 'Her', B: 'Him' });
  assert.deepEqual(getChatMapping(records, { ...telegram, rawSenders: ['New A', 'B'], participantIds: { 'New A': 'user1', B: 'user2' } }), { 'New A': 'Him', B: 'Her' });
  assert.equal(getChatMapping(records, { ...whatsapp, rawSenders: ['A', 'C'] }), null);
  assert.throws(() => rememberChatMapping(records, whatsapp, 'A', 'A'), /two different/i);
});

test('legacy automatic mappings are ignored and forget clears browser storage', () => {
  const { forgetStoredNicknameConfig, getStoredNicknameConfig, saveStoredNicknameConfig } = nicknameConfig;
  const values = new Map([['couple_nickname_config', JSON.stringify({ mapping: { A: 'Her', B: 'Him' } })]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  assert.deepEqual(getStoredNicknameConfig(storage), {});
  const records = { '["whatsapp","name:A","name:B"]': 'name:A' };
  saveStoredNicknameConfig(records, storage);
  assert.deepEqual(getStoredNicknameConfig(storage), records);
  forgetStoredNicknameConfig(storage);
  assert.deepEqual(getStoredNicknameConfig(storage), {});
  assert.equal(values.size, 0);
});

test('multiple WhatsApp files merge, sort, and drop cross-file overlap', async () => {
  const a = file('a.txt', '12/05/2023, 10:00 - A: one\n12/05/2023, 10:01 - B: two\n12/05/2023, 10:02 - A: ok\n12/05/2023, 10:02 - A: ok');
  const b = file('b.txt', '12/05/2023, 10:02 - A: ok\n12/05/2023, 10:02 - A: ok\n13/05/2023, 10:00 - B: three');
  const out = await parseChatFiles([b, a]);
  assert.equal(out.platform, 'whatsapp');
  assert.deepEqual(out.messages.map((m) => m.text), ['one', 'two', 'ok', 'ok', 'three']);
  assert.equal(new Set(out.messages.map((m) => m.id)).size, out.messages.length);
  assert.deepEqual([...out.rawSenders].sort(), ['A', 'B']);
});

test('settings swap flips every platform, not just the primary one', () => {
  const wa = parseWhatsApp('12/05/2023, 10:00 - Aru: hi\n12/05/2023, 10:01 - Avu: yo').messages;
  const ig = parseInstagramJson({
    participants: [{ name: 'aru_x' }, { name: 'avu_y' }],
    messages: [
      { sender_name: 'aru_x', timestamp_ms: 1700000000000, content: 'hello' },
      { sender_name: 'avu_y', timestamp_ms: 1700000060000, content: 'hey' },
    ],
  }).messages;
  const init = { Aru: 'Her', Avu: 'Him', aru_x: 'Her', avu_y: 'Him' };
  const loaded = {
    whatsapp: { rawSenders: ['Aru', 'Avu'], messages: applyNicknameMapping(wa, init) },
    instagram: { rawSenders: ['aru_x', 'avu_y'], messages: applyNicknameMapping(ig, init) },
  };

  const { perPlatform, combined } = buildSettingsMappings(loaded, { her: 'Avu', him: 'Aru', prevHer: 'Aru' });
  const waAfter = applyNicknameMapping(loaded.whatsapp.messages, perPlatform.whatsapp).map((m) => m.sender);
  const igAfter = applyNicknameMapping(loaded.instagram.messages, perPlatform.instagram).map((m) => m.sender);
  assert.deepEqual(waAfter, ['Him', 'Her']);
  assert.deepEqual(igAfter, ['Him', 'Her']);
  assert.equal(combined.aru_x, 'Him');
  assert.equal(combined.avu_y, 'Her');

  const same = buildSettingsMappings(loaded, { her: 'Aru', him: 'Avu', prevHer: 'Aru' });
  assert.deepEqual(applyNicknameMapping(loaded.instagram.messages, same.perPlatform.instagram).map((m) => m.sender), ['Her', 'Him']);
});
