import test from 'node:test';
import assert from 'node:assert/strict';
import * as parser from '../src/lib/parseChat.js';

const file = (name, text) => new File([text], name);

test('conflicting WhatsApp evidence blocks until a choice, with dated exclusion reasons and independent ISO handling', async () => {
  const draft = await parser.readChatImport([file('chat.txt', [
    '21/10/24, 16:13 - A: day first',
    '10/22/24, 16:13 - B: month first',
    '31/02/24, 16:13 - C: impossible date',
    '2024-04-05, 16:14 - B: ISO',
    '03/04/24, 16:13 - A: ambiguous',
  ].join('\n'))]);
  const unresolved = parser.resolveChatImport(draft, { timeZone: 'Asia/Kolkata' });
  assert.equal(unresolved.canConfirm, false);
  assert.equal(unresolved.dateFiles[0].detectedOrder, 'conflict');
  const dayFirst = parser.resolveChatImport(draft, { timeZone: 'Asia/Kolkata', dateOrders: { 0: 'dmy' } });
  assert.equal(dayFirst.canConfirm, true);
  assert.deepEqual(dayFirst.dateFiles[0].exclusions.dmy.map(({ line }) => line), [2, 3]);
  assert.deepEqual(dayFirst.dateFiles[0].exclusions.mdy.map(({ line }) => line), [1, 3]);
  assert.match(dayFirst.dateFiles[0].exclusions.dmy[1].reason, /February|date/i);
  assert.deepEqual(dayFirst.chats[0].rawSenders, ['A', 'B']);
  assert.equal(dayFirst.chats[0].messages.find((m) => m.text === 'ISO').timestamp.toISOString(), '2024-04-05T10:44:00.000Z');
});

test('WhatsApp flags a missing role after exclusions and retains colon names and bare links', async () => {
  const draft = await parser.readChatImport([file('chat.txt', [
    '\uFEFF03/04/24, 4:13 PM - Team:A: https://example.com/resource',
    '01/31/24, 16:14 - B: month first only',
  ].join('\r\n'))]);
  const dayFirst = parser.resolveChatImport(draft, { timeZone: 'UTC', dateOrders: { 0: 'dmy' } });
  assert.equal(dayFirst.canConfirm, false);
  assert.match(dayFirst.failures.join(' '), /two participants|2 participants/i);
  const monthFirst = parser.resolveChatImport(draft, { timeZone: 'UTC' });
  assert.equal(monthFirst.canConfirm, true);
  const link = monthFirst.chats[0].messages.find((m) => m.text.startsWith('https://'));
  assert.equal(link._rawSender, 'Team:A');
  assert.equal(link.type, 'text');
});

test('WhatsApp preserves written DST clocks and flags both skipped and repeated instants', () => {
  const chat = parser.parseWhatsApp([
    '10/03/24, 01:59 - A: before',
    '10/03/24, 02:30 - B: skipped',
    '10/03/24, 03:00 - A: after',
    '03/11/24, 01:30 - B: repeated',
  ].join('\n'), {}, { timeZone: 'America/New_York', dateOrder: 'dmy' });
  assert.equal(chat.messages[0].timestamp.toISOString(), '2024-03-10T06:59:00.000Z');
  assert.equal(chat.messages[1].meta.timingUnresolved, 'nonexistent');
  assert.equal(chat.messages[1].meta.calendarTime, Date.UTC(2024, 2, 10, 2, 30));
  assert.equal(chat.messages[2].timestamp.toISOString(), '2024-03-10T07:00:00.000Z');
  assert.equal(chat.messages[3].meta.timingUnresolved, 'ambiguous');
  assert.equal(chat.messages[3].meta.timingLatest, Date.parse('2024-11-03T06:30:00Z'));
  assert.equal(chat.messages[3].meta.calendarTime, Date.UTC(2024, 10, 3, 1, 30));
});

test('direct WhatsApp parsing requires an order for conflicting dates', () => {
  const text = '21/10/24, 16:13 - A: day-first\n10/22/24, 16:14 - B: month-first';
  assert.throws(() => parser.parseWhatsApp(text), /conflicting date orders/i);
});

test('WhatsApp date-order examples interpret the same written date', async () => {
  const draft = await parser.readChatImport([file('chat.txt', [
    '2024-01-01, 12:00 - A: ISO',
    '21/10/24, 12:00 - B: day-first only',
    '01/11/24, 12:00 - A: either way',
  ].join('\n'))]);
  const { dateFiles: [{ dateSample }] } = parser.resolveChatImport(draft, { timeZone: 'UTC' });
  assert.deepEqual(dateSample, { written: '01/11/24', dmy: Date.UTC(2024, 10, 1, 12), mdy: Date.UTC(2024, 0, 11, 12) });

  const onlyDayFirst = await parser.readChatImport([file('chat.txt', '21/10/24, 12:00 - A: day-first only')]);
  const { dateFiles: [fileInfo] } = parser.resolveChatImport(onlyDayFirst, { timeZone: 'UTC' });
  assert.deepEqual(fileInfo.dateSample, { written: '21/10/24', dmy: Date.UTC(2024, 9, 21, 12), mdy: undefined });
});

test('Telegram offers personal conversations explicitly and preserves absolute instants in the chosen analysis zone', async () => {
  const first = { from: 'A', from_id: 'user1', date: '2024-05-01T23:30:00-04:00', text: ['see ', { text: 'you' }] };
  const second = { from: 'B', from_id: 'user2', date_unixtimestamp: '1714620720', text: 'https://example.com' };
  const draft = await parser.readChatImport([file('result.json', JSON.stringify({ chats: { list: [
    { type: 'private_group', name: 'Group', messages: Array(5).fill(first) },
    { type: 'personal_chat', name: 'Smaller', messages: [first, second] },
    { type: 'personal_chat', name: 'Larger', messages: [first, second, { ...first, text: 'extra' }] },
  ] } }))]);
  const defaultResult = parser.resolveChatImport(draft, { timeZone: 'Asia/Kolkata' });
  assert.equal(defaultResult.telegramFiles[0].selected.name, 'Larger');
  assert.equal(defaultResult.telegramFiles[0].choices.length, 2);
  const selected = defaultResult.telegramFiles[0].choices.find(({ name }) => name === 'Smaller');
  const result = parser.resolveChatImport(draft, { timeZone: 'Asia/Kolkata', conversations: { 0: selected.id } });
  assert.equal(result.telegramFiles[0].selected.name, 'Smaller');
  assert.equal(result.canConfirm, true);
  assert.equal(result.chats[0].messages[0].timestamp.toISOString(), '2024-05-02T03:30:00.000Z');
  assert.equal(result.chats[0].messages[0].meta.calendarTime, Date.UTC(2024, 4, 2, 9));
  assert.equal(result.chats[0].messages[1].type, 'text');
});

test('Telegram excludes missing senders and invalid dates and detects a WebP photo as media', () => {
  const draft = { messages: [
    { from: 'A', date_unixtimestamp: '1714620720', photo: 'photo.webp', file: 'photo.webp' },
    { from: null, date_unixtimestamp: '1714620721', text: 'unknown' },
    { from: 'C', date: '2024-02-30T10:00:00', text: 'bad date' },
    { from: 'B', date_unixtimestamp: '1714620723', text: 'hi' },
  ] };
  const parsed = parser.parseTelegramJson(draft);
  assert.deepEqual(parsed.rawSenders, ['A', 'B']);
  assert.deepEqual(parsed.messages.map(({ type }) => type), ['media', 'text']);
  assert.equal(parsed.excludedRows.length, 2);
});

test('an analysis timezone override does not shift an older Telegram export’s source clock', async () => {
  const messages = [
    { from: 'A', date: '2024-05-01T04:00:00', text: 'first' },
    { from: 'B', date: '2024-05-01T04:01:00', text: 'second' },
  ];
  const draft = await parser.readChatImport([file('result.json', JSON.stringify({ messages }))], { sourceTimeZone: 'UTC' });
  const utc = parser.resolveChatImport(draft, { timeZone: 'UTC' }).chats[0].messages[0];
  const india = parser.resolveChatImport(draft, { timeZone: 'Asia/Kolkata' }).chats[0].messages[0];
  assert.equal(utc.timestamp.toISOString(), '2024-05-01T04:00:00.000Z');
  assert.equal(india.timestamp.getTime(), utc.timestamp.getTime());
  assert.equal(india.meta.calendarTime, Date.UTC(2024, 4, 1, 9, 30));
});

test('two single-sender Telegram conversations with different chat IDs cannot form a pair', async () => {
  const date = '2024-05-01T04:00:00Z';
  const draft = await parser.readChatImport([
    file('first.json', JSON.stringify({ id: 100, name: 'First', messages: [{ from: 'A', date, text: 'one' }] })),
    file('second.json', JSON.stringify({ id: 200, name: 'Second', messages: [{ from: 'B', date, text: 'two' }] })),
  ]);
  const result = parser.resolveChatImport(draft, { timeZone: 'UTC' });
  assert.equal(result.telegramFiles.length, 2);
  assert.equal(result.canConfirm, false);
  assert.match(result.failures.join(' '), /different Telegram conversations/i);
});

test('Telegram exports from opposite participants can share one stable sender pair', async () => {
  const messages = [
    { from: 'A', from_id: 'user100', date: '2024-05-01T04:00:00Z', text: 'one' },
    { from: 'B', from_id: 'user200', date: '2024-05-01T04:01:00Z', text: 'two' },
  ];
  const draft = await parser.readChatImport([
    file('first.json', JSON.stringify({ id: 100, messages })),
    file('second.json', JSON.stringify({ id: 200, messages })),
  ]);
  const result = parser.resolveChatImport(draft, { timeZone: 'UTC' });
  assert.equal(result.canConfirm, true);
  assert.equal(result.chats[0].messages.length, 2);
});

test('a row excluded under both WhatsApp orders cannot create a date-order conflict', async () => {
  const draft = await parser.readChatImport([file('chat.txt', [
    '31/10/24, 13:14 - A: one',
    '10/25/24, 99:14 - C: invalid clock',
    '31/10/24, 13:16 - B: two',
  ].join('\n'))]);
  const result = parser.resolveChatImport(draft, { timeZone: 'UTC' });
  assert.equal(result.dateFiles[0].detectedOrder, 'dmy');
  assert.deepEqual(result.dateFiles[0].exclusions.dmy, [{ line: 2, reason: 'Invalid clock time.' }]);
  assert.equal(result.canConfirm, true);
});
