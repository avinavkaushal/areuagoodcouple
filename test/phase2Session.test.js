import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sessionModule from '../src/lib/analyzerSession.js';
import { createAnalyzerClient } from '../src/lib/analyzerClient.js';

const chatFile = (text, name = 'chat.txt') => new File([text], name);
const chat = chatFile('21/10/24, 16:13 - A: hi hi\n21/10/24, 16:14 - B: hi');

test('analysis keeps the chat in the session and exposes paged preview details', async () => {
  const run = sessionModule.createAnalyzerSession();
  const options = { timeZone: 'UTC', dateOrders: {}, conversations: {} };
  const { preview } = await run('open', { files: [chat], options });
  assert.equal(preview.canConfirm, true);
  assert.equal(preview.chats[0].messages, undefined);
  assert.deepEqual(preview.dateFiles[0].exclusionCounts, { dmy: 0, mdy: 2 });
  assert.equal(preview.dateFiles[0].exclusions, undefined);
  assert.deepEqual((await run('details', { revision: preview.revision, kind: 'date', fileId: 0, order: 'mdy', offset: 0 })).map(({ line }) => line), [1, 2]);

  const prepared = await run('prepare', { revision: preview.revision, mappings: { whatsapp: { A: 'Her', B: 'Him' } }, replaceStory: true });
  assert.equal(prepared.snapshot.loadedPlatforms.whatsapp.messages, undefined);
  assert.equal((await run('search', { keyword: 'hi' })), null);
  await run('publish', { revision: prepared.revision });
  assert.equal((await run('search', { keyword: 'hi' })).count, 3);
  assert.equal((await run('search', { keyword: 'hi' })).messageCount, 2);
});

test('discarding an analysis draft keeps the active story and rejects stale confirmation', async () => {
  const run = sessionModule.createAnalyzerSession();
  const options = { timeZone: 'UTC' };
  const { preview } = await run('open', { files: [chat], options });
  const original = await run('prepare', { revision: preview.revision, mappings: { whatsapp: { A: 'Her', B: 'Him' } }, replaceStory: true });
  await run('publish', { revision: original.revision });
  const next = await run('open', { files: [chatFile('21/10/24, 16:13 - A: new\n21/10/24, 16:14 - B: new')], options });
  const replacement = await run('prepare', { revision: next.preview.revision, mappings: { whatsapp: { A: 'Her', B: 'Him' } } });
  await run('discard');
  await assert.rejects(run('publish', { revision: replacement.revision }), /no longer available/i);
  assert.equal((await run('search', { keyword: 'hi' })).count, 3);
});

test('fallback has the same session protocol and cancels before publishing results', async () => {
  const client = createAnalyzerClient(() => { throw new Error('Workers unavailable'); });
  const controller = new AbortController();
  await assert.rejects(client.request('open', { files: [chat], options: { timeZone: 'UTC' } }, {
    signal: controller.signal,
    onProgress: () => controller.abort(),
  }), { name: 'AbortError' });
  const { preview } = await client.request('open', { files: [chat], options: { timeZone: 'UTC' } });
  const prepared = await client.request('prepare', { revision: preview.revision, mappings: { whatsapp: { A: 'Her', B: 'Him' } } });
  await client.request('publish', { revision: prepared.revision });
  await assert.rejects(client.request('search', { keyword: 'hi', revision: prepared.revision - 1 }), /story has been updated/i);
  assert.equal((await client.request('search', { keyword: 'hi', revision: prepared.revision })).count, 3);
  client.dispose();
  await assert.rejects(client.request('memory'), { name: 'AbortError' });
});

test('a worker startup failure falls back, but a failed live session is marked unavailable', async () => {
  function failWorker(sendProgress) {
    return {
      postMessage({ id }) {
        queueMicrotask(() => {
          if (sendProgress) this.onmessage({ data: { id, progress: 'Reading' } });
          this.onerror({ preventDefault() {} });
        });
      },
      terminate() {},
    };
  }
  const options = { timeZone: 'UTC' };
  const startup = createAnalyzerClient(() => failWorker(false));
  const { preview } = await startup.request('open', { files: [chat], options });
  assert.equal(preview.canConfirm, true);
  assert.equal(startup.isUnavailable(), false);
  startup.dispose();

  const live = createAnalyzerClient(() => failWorker(true));
  await assert.rejects(live.request('open', { files: [chat], options }), /stopped unexpectedly/i);
  assert.equal(live.isUnavailable(), true);
  live.dispose();
});

test('a single-platform link rejects mixed files without retaining a preview', async () => {
  const run = sessionModule.createAnalyzerSession();
  const telegram = chatFile(JSON.stringify({ messages: [
    { from: 'A', date_unixtimestamp: '1729540800', text: 'first' },
    { from: 'B', date_unixtimestamp: '1729540860', text: 'second' },
  ] }), 'result.json');
  await assert.rejects(run('open', { files: [chat, telegram], options: { timeZone: 'UTC' }, singlePlatformOnly: true }), /one platform at a time/i);
  await assert.rejects(run('preview', { options: { timeZone: 'UTC' } }), /no longer available/i);
});
