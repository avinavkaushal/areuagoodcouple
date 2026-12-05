import { compareChatMessages } from './analysisTime.js';
import { analyzeStoryInStages } from './analyzeStory.js';
import { prepareKeywordMessages, searchKeywordMessages } from './keywordStats.js';
import { applyNicknameMapping, readChatImport, resolveChatImport } from './parseChat.js';
import { getRandomMemory } from './stats.js';

const emptyMapping = Object.create(null);
const pageSize = 50;

function chatInfo({ platform, rawSenders, participantIds, timeZone, fileName, mapping, count }) {
  return { platform, rawSenders, participantIds, timeZone, fileName, mapping, count };
}

function compactPreview(preview, revision) {
  return {
    ...preview,
    revision,
    chats: preview.chats.map(chatInfo),
    dateFiles: preview.dateFiles.map(({ exclusions, timingExclusions, ...file }) => ({
      ...file,
      exclusionCounts: { dmy: exclusions.dmy.length, mdy: exclusions.mdy.length },
      timingExclusionCount: timingExclusions.length,
    })),
    telegramFiles: preview.telegramFiles.map(({ excludedRows, ...file }) => ({ ...file, excludedRowCount: excludedRows.length })),
  };
}

function assignRoles(chat, mapping) {
  const roles = chat.rawSenders.map((name) => Object.hasOwn(mapping || {}, name) ? mapping[name] : undefined);
  if (roles.length !== 2 || !roles.includes('Her') || !roles.includes('Him')) {
    throw new Error('Assign Her and Him to two different participants before confirming.');
  }
  const messages = applyNicknameMapping(chat.messages, mapping);
  return { ...chatInfo(chat), messages, mapping, count: messages.reduce((n, message) => n + Number(message.type !== 'system'), 0) };
}

export function createAnalyzerSession() {
  let revision = 0;
  let draft;
  let preview;
  let previewRevision;
  let prepared;
  let active = { platforms: {}, messages: [], keywordIndex: null };

  function discardDraft() {
    draft = preview = prepared = null;
    previewRevision = null;
  }

  function requirePreview(id) {
    if (!preview || id !== previewRevision) throw new Error('The selected import is no longer available.');
  }

  function requireStory(id) {
    if (id != null && id !== active.revision) throw new Error('The story has been updated.');
  }

  async function updatePreview(options, stage, signal) {
    const source = draft;
    await stage('Checking dates and participants…');
    if (!source || source !== draft) throw new Error('The selected import is no longer available.');
    const result = resolveChatImport(source, options, emptyMapping);
    signal?.throwIfAborted();
    preview = result;
    previewRevision = ++revision;
    const platforms = [...new Set(source.items.map((item) => item.platform))];
    return { preview: compactPreview(result, previewRevision), platforms };
  }

  return async function run(action, payload = {}, { signal, onProgress } = {}) {
    async function checkpoint() {
      signal?.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 0));
      signal?.throwIfAborted();
    }

    async function stage(label) {
      onProgress?.(label);
      await checkpoint();
    }

    signal?.throwIfAborted();
    switch (action) {
      case 'open': {
        discardDraft();
        const openRevision = ++revision;
        await stage('Reading chat files…');
        const source = await readChatImport(payload.files, { sourceTimeZone: payload.sourceTimeZone });
        signal?.throwIfAborted();
        if (revision !== openRevision) throw new Error('The selected import is no longer available.');
        if (source.failures.length) throw new Error(source.failures.join('\n'));
        if (payload.singlePlatformOnly && new Set(source.items.map((item) => item.platform)).size > 1) {
          throw new Error('Please add one platform at a time (WhatsApp, Telegram or Instagram).');
        }
        draft = source;
        return updatePreview(payload.options, stage, signal);
      }
      case 'preview':
        return updatePreview(payload.options, stage, signal);
      case 'details': {
        requirePreview(payload.revision);
        const { fileId, kind, order, offset = 0 } = payload;
        const file = (kind === 'telegram' ? preview.telegramFiles : preview.dateFiles).find(({ id }) => id === fileId);
        const rows = kind === 'telegram' ? file?.excludedRows : kind === 'timing' ? file?.timingExclusions : file?.exclusions[order];
        return rows?.slice(offset, offset + pageSize) ?? [];
      }
      case 'prepare': {
        const { mappings = {}, replaceStory, remove } = payload;
        const importRevision = payload.revision;
        await stage('Analyzing messages…');
        const platforms = replaceStory ? {} : { ...active.platforms };
        if (remove) delete platforms[remove];
        if (importRevision != null) {
          requirePreview(importRevision);
          if (!preview.canConfirm) throw new Error('Resolve the import warnings before confirming.');
          for (const chat of preview.chats) platforms[chat.platform] = assignRoles(chat, mappings[chat.platform]);
        } else {
          for (const [key, mapping] of Object.entries(mappings)) {
            if (platforms[key]) platforms[key] = assignRoles(platforms[key], mapping);
          }
        }

        const messages = [];
        for (const chat of Object.values(platforms)) {
          for (const message of chat.messages) if (message.type !== 'system') messages.push(message);
        }
        messages.sort(compareChatMessages);
        const loadedPlatforms = Object.fromEntries(Object.entries(platforms).map(([key, chat]) => [key, chatInfo(chat)]));
        const analysis = await analyzeStoryInStages(messages, loadedPlatforms, checkpoint);
        await stage('Preparing your story…');
        const preparedRevision = ++revision;
        prepared = { revision: preparedRevision, platforms, messages, keywordIndex: null, importRevision };
        return { revision: preparedRevision, snapshot: { loadedPlatforms, analysis } };
      }
      case 'publish':
        if (!prepared || payload.revision !== prepared.revision) throw new Error('The prepared story is no longer available.');
        active = prepared;
        if (prepared.importRevision != null) discardDraft();
        else prepared = null;
        return null;
      case 'discard':
        revision++;
        discardDraft();
        return null;
      case 'search':
        requireStory(payload.revision);
        active.keywordIndex ??= prepareKeywordMessages(active.messages);
        return searchKeywordMessages(active.keywordIndex, payload.keyword, { wholeWord: payload.wholeWord });
      case 'memory':
        requireStory(payload.revision);
        return getRandomMemory(active.messages);
      default:
        throw new Error('Unknown analysis request.');
    }
  };
}
