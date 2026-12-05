import { compareChatMessages, createWallClockResolver, getDeviceTimeZone, makeCalendarTime, projectInstant } from './analysisTime.js';

/**
 * Common normalized schema:
 * @typedef {Object} ChatMessage
 * @property {string} id - Stable id, synthesized for WhatsApp (index-based)
 * @property {'Her' | 'Him' | string} sender - Mapped via nickname config
 * @property {Date} timestamp - Real Date object
 * @property {Date} date - Alias for timestamp (for backwards compatibility)
 * @property {string} text - Plain text, emojis included inline
 * @property {'text' | 'media' | 'sticker' | 'system'} type
 * @property {string} [_rawSender] - Original unmapped sender name
 * @property {Object} [meta]
 * @property {number} [meta.calendarTime] - Wall-clock fields encoded in UTC for calendar stats
 * @property {'ambiguous' | 'nonexistent'} [meta.timingUnresolved]
 * @property {number} [meta.timingLatest] - Later possible instant of a repeated time
 * @property {boolean} [meta.isReply]
 * @property {boolean} [meta.isForwarded]
 * @property {Array<{ emoji: string, sender?: string }>} [meta.reactions]
 */

const WA_HEADER_RE = /^\[?(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?\s*m\.?))?(?:\]\s*|\s+-\s+)(.*)$/i;
const WA_SENDER_RE = /^(.+?):(?:\s+(.*)|$)/;
const WA_MEDIA_RE = /^(?:<(?:media|image|video|audio|gif|document)\s+omitted>|(?:image|video|audio|gif|document|contact card|video note) omitted|<attached:[^>]*>|.*\(file attached\))$/i;
const WA_PREFIX_MARKS = /^[\uFEFF\u200E\u200F\u202A-\u202E]+/;

function isLikelySystemSender(name) {
  return /\b(?:created group|changed the (?:subject|group)|changed this group|changed their phone number|security code|was added|were added|added you|joined using)\b/i.test(name);
}

function isWaSystemText(text) {
  return /^(?:messages and calls are end-to-end encrypted\b|(?:you )?(?:turned on|turned off|set) disappearing messages\b|(?:missed )?(?:voice|video) call\b)/i.test(text);
}

function readWhatsAppHeader(line) {
  const cleaned = line.replace(WA_PREFIX_MARKS, '');
  const code = cleaned.charCodeAt(0);
  if (code !== 91 && (code < 48 || code > 57)) return null;
  return cleaned.match(WA_HEADER_RE);
}

function checkedCalendarTime(year, month, day, hour, minute, second) {
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return NaN;
  const time = makeCalendarTime(year, month, day, hour, minute, second);
  return new Date(time).getUTCDate() === day ? time : NaN;
}

function whatsappDate(header, order) {
  const [, first, , middle, last, hours, mins, secs, meridiem] = header;
  const iso = first.length === 4;
  const yearText = iso ? first : last;
  if ((!iso && first.length > 2) || (iso && last.length > 2) || ![2, 4].includes(yearText.length)) {
    return { reason: 'Invalid year or date format.' };
  }
  const year = Number(yearText) + (yearText.length === 2 ? 2000 : 0);
  const month = Number(iso || order === 'dmy' ? middle : first);
  const day = Number(iso ? last : order === 'dmy' ? first : middle);
  let hour = Number(hours);
  const minute = Number(mins);
  const second = Number(secs ?? 0);
  if (meridiem) {
    if (hour < 1 || hour > 12) return { reason: 'Invalid 12-hour clock time.' };
    hour = hour % 12 + (meridiem.toLowerCase().startsWith('p') ? 12 : 0);
  }
  if (hour > 23 || minute > 59 || second > 59) return { reason: 'Invalid clock time.' };
  const time = checkedCalendarTime(year, month, day, hour, minute, second);
  return Number.isFinite(time) ? { time } : { reason: 'Invalid calendar date under this order.' };
}

function readWhatsAppRows(text) {
  const rows = [];
  const exclusions = { dmy: [], mdy: [] };
  let dateSample = null;
  let lastRow = null;
  let dmy = false;
  let mdy = false;
  let hasNonIso = false;
  const lines = typeof text === 'string' ? text.split(/\r?\n/) : [];
  for (const [index, line] of lines.entries()) {
    const header = readWhatsAppHeader(line);
    if (!header) {
      if (lastRow) lastRow.text += '\n' + line;
      continue;
    }
    lastRow = null;
    const senderMatch = header[9].match(WA_SENDER_RE);
    if (!senderMatch) continue;
    const sender = senderMatch[1].trim();
    if (!sender || isLikelySystemSender(sender)) continue;

    const [, first, separator, middle, last] = header;
    const dayFirst = whatsappDate(header, 'dmy');
    const monthFirst = first.length === 4 ? dayFirst : whatsappDate(header, 'mdy');
    if (first.length !== 4) {
      hasNonIso = true;
      if (Number(first) > 12 && dayFirst.reason === undefined) dmy = true;
      if (Number(middle) > 12 && monthFirst.reason === undefined) mdy = true;
      const differsByOrder = dayFirst.time !== undefined && monthFirst.time !== undefined && dayFirst.time !== monthFirst.time;
      const sampleAlreadyDiffers = dateSample?.dmy !== undefined && dateSample?.mdy !== undefined && dateSample.dmy !== dateSample.mdy;
      if ((!dateSample && (dayFirst.time !== undefined || monthFirst.time !== undefined)) || (differsByOrder && !sampleAlreadyDiffers)) {
        dateSample = { written: [first, middle, last].join(separator), dmy: dayFirst.time, mdy: monthFirst.time };
      }
    }

    const lineNumber = index + 1;
    const dates = { dmy: dayFirst.time, mdy: monthFirst.time };
    for (const [order, result] of [['dmy', dayFirst], ['mdy', monthFirst]]) {
      if (result.reason) exclusions[order].push({ line: lineNumber, reason: result.reason });
    }
    lastRow = { line: lineNumber, sender, text: senderMatch[2] ?? '', dates };
    rows.push(lastRow);
  }
  const detectedOrder = !hasNonIso ? 'iso' : dmy && mdy ? 'conflict' : dmy ? 'dmy' : mdy ? 'mdy' : 'ambiguous';
  return { rows, exclusions, dateSample, detectedOrder };
}

/**
 * Creates a normalized ChatMessage object with both .timestamp and .date getters
 */
export function createChatMessage({ id, sender, timestamp, text, type, _rawSender, meta, platform }) {
  const ts = timestamp instanceof Date ? timestamp : new Date(timestamp);
  const msg = {
    id: String(id),
    sender: sender || 'unknown',
    timestamp: ts,
    text: text || '',
    type: type || 'text',
    ...(platform ? { platform } : {}),
    ...(meta ? { meta } : {}),
    ...(_rawSender ? { _rawSender } : {}),
  };

  // Provide date property pointing to timestamp for backwards compatibility
  Object.defineProperty(msg, 'date', {
    get() {
      return this.timestamp;
    },
    set(val) {
      this.timestamp = val instanceof Date ? val : new Date(val);
    },
    enumerable: true,
    configurable: true,
  });

  // Provide reactions property pointing directly to meta.reactions (single source of truth)
  Object.defineProperty(msg, 'reactions', {
    get() {
      return this.meta?.reactions || [];
    },
    enumerable: true,
    configurable: true,
  });

  // Provide content alias pointing to text
  Object.defineProperty(msg, 'content', {
    get() {
      return this.text || null;
    },
    set(val) {
      this.text = val || '';
    },
    enumerable: true,
    configurable: true,
  });

  return msg;
}

/**
 * Flatten Telegram text or text_entities into a single plain string
 */
export function flattenTelegramText(text, textEntities) {
  if (typeof text === 'string' && text.length > 0) {
    return text;
  }
  if (Array.isArray(text)) {
    return text
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  if (Array.isArray(textEntities) && textEntities.length > 0) {
    return textEntities
      .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('');
  }
  if (typeof text === 'string') {
    return text;
  }
  return '';
}

function telegramSenderId(id) {
  return typeof id === 'string' || typeof id === 'number' ? String(id).trim() : '';
}

function getTelegramConversations(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  if (!data) throw new Error('Invalid Telegram export: missing data.');

  if (Array.isArray(data.chats?.list)) {
    const choices = data.chats.list.flatMap((chat, index) =>
      chat?.type === 'personal_chat' && Array.isArray(chat.messages) ? [{ id: index, chat }] : []
    );
    if (!choices.length) throw new Error('No personal Telegram chats found. Select a two-person conversation export.');
    return choices.sort((a, b) => b.chat.messages.length - a.chat.messages.length);
  }
  if (!Array.isArray(data.messages)) throw new Error('Invalid Telegram export: missing top-level messages array.');
  if (data.type && data.type !== 'personal_chat') {
    throw new Error('This Telegram export is not a personal chat. Select a two-person conversation.');
  }
  return [{ id: 0, chat: data }];
}

const TG_ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|([+-])(\d{2}):?(\d{2}))?)?$/i;

function telegramTimestamp(message, resolveClock) {
  const epoch = message.date_unixtimestamp;
  if ((typeof epoch === 'number' || (typeof epoch === 'string' && epoch.trim()))) {
    const date = new Date(Number(epoch) * 1000);
    if (Number.isFinite(date.getTime())) return date;
  }
  const fields = typeof message.date === 'string' && message.date.match(TG_ISO_DATE);
  if (!fields) return null;
  const [, year, month, day, hour = 0, minute = 0, second = 0, fraction = '', zone, sign, offsetHour = 0, offsetMinute = 0] = fields;
  const wallTime = checkedCalendarTime(+year, +month, +day, +hour, +minute, +second) + Number(fraction.slice(0, 3).padEnd(3, '0'));
  if (!Number.isFinite(wallTime) || +offsetHour > 23 || +offsetMinute > 59) return null;
  if (!zone) {
    // Older exports may contain only a local ISO timestamp. Interpret it in
    // the source timezone captured at import, independent of the analysis override.
    const resolved = resolveClock(wallTime);
    return resolved.timingUnresolved ? null : resolved.timestamp;
  }
  return new Date(wallTime - (sign === '-' ? -1 : 1) * (+offsetHour * 60 + +offsetMinute) * 60_000);
}

function getTelegramParticipantNames(chats) {
  const exportedNames = new Set();
  const namesById = new Map();
  for (const chat of chats) {
    if (!Array.isArray(chat.messages)) continue;
    for (const message of chat.messages) {
      if (message?.type === 'service' || message?.action || typeof message?.from !== 'string') continue;
      const name = message.from.trim();
      if (!name) continue;
      exportedNames.add(name);
      const id = telegramSenderId(message.from_id);
      if (id && !namesById.has(id)) namesById.set(id, name);
    }
  }

  const labelsWithIds = new Set();
  for (const [id, name] of namesById) {
    let label = name;
    for (let suffix = 2; labelsWithIds.has(label) || (label !== name && exportedNames.has(label)); suffix++) {
      label = `${name} (${suffix})`;
    }
    namesById.set(id, label);
    labelsWithIds.add(label);
  }
  return namesById;
}

/**
 * Parse Telegram JSON export (result.json from Telegram Desktop).
 */
export function parseTelegramJson(json, nicknameMap = {}, { sourceTimeZone = getDeviceTimeZone(), timeZone = sourceTimeZone } = {}) {
  const [{ chat }] = getTelegramConversations(json);
  return parseTelegramConversation(chat, nicknameMap, getTelegramParticipantNames([chat]), timeZone, createWallClockResolver(sourceTimeZone));
}

function parseTelegramConversation(data, nicknameMap, namesById, timeZone, resolveClock) {
  if (!Array.isArray(data.messages)) {
    throw new Error('Invalid Telegram export: missing top-level messages array.');
  }

  const rawSenderSet = new Set();
  const rawMessages = data.messages;
  const messages = [];
  const excludedRows = [];

  for (let i = 0; i < rawMessages.length; i++) {
    const m = rawMessages[i];
    if (!m || typeof m !== 'object') continue;
    const isService = m.type === 'service' || Boolean(m.action);

    // Determine text
    let plainText = flattenTelegramText(m.text, m.text_entities);
    if (!plainText && m.sticker_emoji) {
      plainText = m.sticker_emoji;
    }

    // Determine message type
    let type = 'text';
    if (isService) {
      type = 'system';
    } else if (
      m.media_type === 'sticker' ||
      m.type === 'sticker' ||
      Boolean(m.sticker_emoji) ||
      (!m.photo && !m.media_type && typeof m.file === 'string' && m.file.endsWith('.tgs'))
    ) {
      type = 'sticker';
    } else if (m.media_type || m.photo || m.file || m.mime_type) {
      type = 'media';
    }

    // Determine sender & raw sender
    const participantName = namesById.get(telegramSenderId(m.from_id)) || (typeof m.from === 'string' ? m.from.trim() : '');
    if (!isService && !participantName) {
      excludedRows.push({ line: i + 1, reason: 'Missing sender.' });
      continue;
    }
    const timestamp = telegramTimestamp(m, resolveClock);
    if (!timestamp) {
      excludedRows.push({ line: i + 1, reason: 'Missing or invalid timestamp.' });
      continue;
    }
    const rawSender = isService ? (m.actor || 'system') : participantName;
    if (!isService) rawSenderSet.add(participantName);
    const mappedSender = nicknameMap[rawSender] || rawSender;

    // Determine meta
    const isReply = Boolean(m.reply_to_message_id && m.reply_to_message_id !== 0);
    const isForwarded = Boolean(m.forwarded_from);

    let reactions = undefined;
    if (Array.isArray(m.reactions) && m.reactions.length > 0) {
      const list = [];
      for (const r of m.reactions) {
        const emoji = r.emoji;
        if (Array.isArray(r.recent) && r.recent.length > 0) {
          for (const recent of r.recent) {
            const actorRaw = namesById.get(telegramSenderId(recent.from_id)) || (recent.from ? String(recent.from).trim() : '');
            list.push({
              emoji,
              ...(actorRaw ? { sender: nicknameMap[actorRaw] || actorRaw, _rawActor: actorRaw } : {}),
            });
          }
        } else if (emoji) {
          const count = r.count || 1;
          for (let c = 0; c < count; c++) {
            list.push({ emoji });
          }
        }
      }
      if (list.length > 0) {
        reactions = list;
      }
    }

    const meta = {
      calendarTime: projectInstant(timestamp, timeZone),
      ...(isReply ? { isReply: true } : {}),
      ...(isForwarded ? { isForwarded: true } : {}),
      ...(reactions ? { reactions } : {}),
    };

    const message = createChatMessage({
      id: m.id != null ? String(m.id) : `tg-${i}`,
      sender: mappedSender,
      timestamp,
      text: plainText,
      type,
      _rawSender: rawSender,
      meta,
      platform: 'telegram',
    });

    messages.push(message);
  }

  if (!messages.length && excludedRows.length) {
    throw new Error('Invalid Telegram export: no message has a valid date and sender.');
  }

  // Keep the identities appearing in this file, even for a shared batch scope.
  const rawSenders = Array.from(rawSenderSet);
  const mappedSenders = rawSenders.map((name) => nicknameMap[name] || name);
  const participantIds = Object.fromEntries(
    Array.from(namesById, ([id, name]) => [name, id]).filter(([name]) => rawSenderSet.has(name))
  );

  return {
    platform: 'telegram',
    messages,
    senders: mappedSenders,
    rawSenders,
    ...(Object.keys(participantIds).length ? { participantIds } : {}),
    excludedRows,
  };
}

/**
 * Detects deleted / unsent message placeholders across platforms
 * (e.g. WhatsApp "This message was deleted", "You deleted this message",
 * Instagram "You unsent a message", etc.)
 * @param {string} text
 * @returns {boolean}
 */
export function isDeletedMessageText(text) {
  if (typeof text !== 'string') return false;
  const clean = text.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  return /^(?:this message was deleted|you deleted this message|this message was deleted by (?:an?|a group) admin|you unsent a message|unsent a message|this message was unsent)\.?$/i.test(clean);
}

/**
 * Parse WhatsApp chat export (.txt format)
 * @param {string} text
 * @param {Record<string, 'Her' | 'Him' | string>} [nicknameMap={}]
 * @returns {{ platform: 'whatsapp', messages: ChatMessage[], senders: string[], rawSenders: string[] }}
 */
export function parseWhatsApp(text, nicknameMap = {}, options = {}) {
  const input = readWhatsAppRows(text);
  if (input.detectedOrder === 'conflict' && !options.dateOrder) {
    throw new Error('Conflicting date orders in the WhatsApp export. Choose day-first or month-first.');
  }
  const order = options.dateOrder ?? (input.detectedOrder === 'mdy' ? 'mdy' : 'dmy');
  if (order !== 'dmy' && order !== 'mdy') throw new Error('Choose day-first or month-first.');
  return parseWhatsAppRows(input, nicknameMap, order, createWallClockResolver(options.timeZone || getDeviceTimeZone()));
}

function parseWhatsAppRows(input, nicknameMap, order, resolveClock) {
  const messages = [];
  const rawSenderSet = new Set();
  const timingExclusions = [];
  for (const row of input.rows) {
    const calendarTime = row.dates[order];
    if (!Number.isFinite(calendarTime)) continue;

    const rawSender = row.sender;
    rawSenderSet.add(rawSender);
    const text = row.text.replace(/\s*<This message was edited>\s*$/i, '');
    const trimmed = text.replace(WA_PREFIX_MARKS, '').trim();
    if (isDeletedMessageText(trimmed)) continue;

    let type = 'text';
    if (/^<?sticker omitted>?$/i.test(trimmed)) type = 'sticker';
    else if (WA_MEDIA_RE.test(trimmed)) type = 'media';
    else if (isWaSystemText(trimmed)) type = 'system';

    const { timestamp, ...timing } = resolveClock(calendarTime);
    const { timingUnresolved } = timing;
    if (timingUnresolved && type !== 'system') timingExclusions.push({ line: row.line, reason: timingUnresolved });
    messages.push(createChatMessage({
      id: `wa-${messages.length}`,
      sender: nicknameMap[rawSender] || rawSender,
      timestamp,
      text,
      type,
      _rawSender: rawSender,
      platform: 'whatsapp',
      meta: { calendarTime, ...timing },
    }));
  }

  const rawSenders = Array.from(rawSenderSet);
  return { platform: 'whatsapp', messages, senders: rawSenders.map((name) => nicknameMap[name] || name), rawSenders, timingExclusions };
}

/**
 * Re-maps message senders based on a newly selected nickname mapping
 * @param {ChatMessage[]} messages
 * @param {Record<string, 'Her' | 'Him' | string>} mapping
 * @returns {ChatMessage[]}
 */
export function applyNicknameMapping(messages, mapping = {}) {
  const mapped = (name) => Object.hasOwn(mapping, name) ? mapping[name] : undefined;
  return (messages || []).map((m) => {
    const raw = m._rawSender || m.sender;
    const newSender = mapped(raw) || mapped(m.sender) || m.sender;

    let updatedMeta = m.meta;
    if (m.meta?.reactions) {
      updatedMeta = {
        ...m.meta,
        reactions: m.meta.reactions.map((r) => {
          const rawActor = r._rawActor || r.actor || r.sender;
          const role = mapped(rawActor) || mapped(r.actor) || mapped(r.sender) || r.actor || r.sender;
          return {
            ...r,
            sender: role,
            actor: role,
          };
        }),
      };
    }

    const newMsg = createChatMessage({
      id: m.id,
      sender: newSender,
      timestamp: m.timestamp,
      text: m.text,
      type: m.type,
      _rawSender: raw,
      meta: updatedMeta,
      platform: m.platform,
    });
    newMsg.content = newMsg.text || null;
    return newMsg;
  });
}

export function fixMojibake(str) {
  if (typeof str !== 'string' || !str) return str;

  let hasHighByte = false;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code > 255) {
      // String already has genuine multi-byte Unicode code points
      return str;
    }
    if (code >= 0x80) {
      hasHighByte = true;
    }
  }

  // Pure ASCII doesn't need re-decoding
  if (!hasHighByte) {
    return str;
  }

  try {
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      bytes[i] = str.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return str;
  }
}

/**
 * Check if an Instagram message is unsent / deleted or empty ghost entry
 */
function isDeletedOrUnsent(m, decodedContent) {
  if (m.is_unsent === true) return true;
  const hasPhotos = Array.isArray(m.photos) && m.photos.length > 0;
  const hasVideos = Array.isArray(m.videos) && m.videos.length > 0;
  const hasAudio = Array.isArray(m.audio_files) && m.audio_files.length > 0;
  const hasShare = Boolean(m.share && (m.share.link || m.share.share_text));
  const hasMedia = hasPhotos || hasVideos || hasAudio || hasShare || Boolean(m.story_share);

  const text = (decodedContent || '').trim();
  // Empty content with no media/share
  if (!hasMedia && !text) return true;
  // Deleted / unsent placeholder text
  if (!hasMedia && isDeletedMessageText(text)) {
    return true;
  }
  return false;
}

/**
 * Detects unwanted system, call, attachment, or non-conversational event messages
 * (e.g. "you sent an attachment", "Liked a message", "reacted ❤️ to your message",
 * "you change the theme to <theme>", "started an audio call", "audio call ended", "you missed an audio call",
 * "This message was deleted", "You deleted this message", etc.)
 * @param {string} text
 * @param {{ excludeBareLinks?: boolean }} [options]
 * @returns {boolean}
 */
export function isUnwantedMessageText(text, { excludeBareLinks = true } = {}) {
  if (typeof text !== 'string') return true;
  const t = text.trim();
  if (!t) return true;

  const clean = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (!clean) return true;

  // 1. Attachment notifications & omitted media placeholders
  if (
    /^(?:.*?\s+)?sent (?:an?\s+)?(?:attachment|photo|video|audio file|voice message|link|clip|post|story|reel)\.?$/i.test(clean) ||
    /<(?:media|sticker|photo|video|audio|image|document)\s+omitted>/i.test(clean) ||
    /^(?:omitted>|\(file attached\)|<attached:)/i.test(clean)
  ) {
    return true;
  }

  // 2. Liked a message / story / post / media
  if (
    /^(?:.*?\s+)?liked (?:a|an|your|their) (?:message|image|photo|video|reel|story|post)\.?$/i.test(clean)
  ) {
    return true;
  }

  // 3. Reacted to message or story
  if (
    /^(?:.*?\s+)?reacted(?:\s+.*?)?\s+to (?:your|their|this|a|an) (?:message|story|post|photo|video)\.?$/i.test(clean) ||
    /^(?:replied to (?:their|your) story|reacted to (?:their|your) story)\.?$/i.test(clean)
  ) {
    return true;
  }

  // 4. Theme changes
  if (
    /^(?:.*?\s+)?change[sd]? the (?:chat )?theme to\b.*$/i.test(clean)
  ) {
    return true;
  }

  // 5. Calls started (audio or video)
  if (
    /^(?:.*?\s+)?started (?:an?\s+)?(?:audio|video|voice)?\s*(?:call|chat)\.?$/i.test(clean) ||
    /^(?:audio|video|voice)?\s*(?:call|chat) started\.?$/i.test(clean)
  ) {
    return true;
  }

  // 6. Calls ended (audio or video)
  if (
    /^(?:the\s+)?(?:audio|video|voice)?\s*(?:call|chat) ended(?:\b.*)?$/i.test(clean)
  ) {
    return true;
  }

  // 7. Missed calls (audio or video)
  if (
    /^(?:.*?\s+)?missed (?:an?\s+)?(?:audio|video|voice)?\s*(?:call|chat)\.?$/i.test(clean)
  ) {
    return true;
  }

  // 8. Other system events (disappearing messages, polls, group names, pins, unsent, deleted)
  if (
    /(?:turned on|turned off|set) disappearing messages/i.test(clean) ||
    /^(?:.*?\s+)?(?:named the group|changed the group name|changed the group photo)\b.*$/i.test(clean) ||
    /^(?:.*?\s+)?(?:created a poll|voted in a poll)\b.*$/i.test(clean) ||
    /^(?:.*?\s+)?(?:pinned a message|unpinned a message)\.?$/i.test(clean) ||
    isDeletedMessageText(clean) ||
    /end-to-end encrypted/i.test(clean)
  ) {
    return true;
  }

  return excludeBareLinks && /^https?:\/\/\S+$/i.test(clean);
}

function isInstagramReelUrl(link) {
  try {
    const url = new URL(link);
    return (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username && !url.password && !url.port &&
      /^(?:www\.|m\.)?instagram\.com$/.test(url.hostname) &&
      /^\/reels?\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

function getInstagramReelLink(share, decodedContent) {
  if (share) {
    const link = typeof share.link === 'string' ? share.link.trim() : '';
    return link && isInstagramReelUrl(link) ? link : '';
  }

  for (const [match] of decodedContent.matchAll(/(?<![\p{L}\p{N}_])https?:\/\/[^\s<>"'“”‘’]+/giu)) {
    const link = match.replace(/[),.!?;:\]}]+$/, '');
    if (isInstagramReelUrl(link)) return link;
  }
  return '';
}

function deriveInstagramMessageType(m, decodedContent, reelLink) {
  if (reelLink) return 'reel_share';

  const shareLink = typeof m.share?.link === 'string' ? m.share.link.toLowerCase() : '';
  const text = decodedContent.trim();
  const isStoryLink = shareLink && shareLink.includes('/stories/');
  const isStoryText = /^(replied to (their|your) story|reacted to (their|your) story)/i.test(text);
  if (isStoryLink || isStoryText || m.story_share) {
    return 'story_reply';
  }

  // 3. Photos: message contains photos array, no share/reel link
  if (Array.isArray(m.photos) && m.photos.length > 0 && m.photos.some((p) => p && p.uri)) {
    return 'photo';
  }

  // 4. Videos: message contains videos array, no share/reel link
  if (Array.isArray(m.videos) && m.videos.length > 0 && m.videos.some((v) => v && v.uri)) {
    return 'video';
  }

  // 5. Fallback media
  if ((Array.isArray(m.audio_files) && m.audio_files.length > 0) || shareLink) {
    return 'media';
  }

  // 6. Attachment placeholder without media files downloaded (e.g. "You sent an attachment.")
  if (
    /^(?:.*?\s+)?sent (?:an?\s+)?(?:attachment|photo|video|audio file|voice message|link|clip|post|story|reel)\.?$/i.test(text)
  ) {
    return 'media';
  }

  // 7. System / call / theme / reaction log events
  if (m.type === 'Call' || m.call_duration != null || isUnwantedMessageText(text, { excludeBareLinks: false })) {
    return 'system';
  }

  return 'text';
}

function instagramAttachmentKeys(items) {
  return Array.isArray(items) && items.length > 0 ? items.map((item) => item?.uri ?? item) : null;
}

function mergeInstagramReactions(message, incoming, nicknameMap) {
  if (!Array.isArray(incoming)) return;

  for (const reaction of incoming) {
    const emoji = fixMojibake(reaction?.reaction);
    if (!emoji) continue;

    const actorRaw = fixMojibake(reaction.actor);
    const actor = actorRaw ? nicknameMap[actorRaw] || actorRaw : undefined;
    let timestamp;
    if (reaction.timestamp_ms) {
      timestamp = new Date(Number(reaction.timestamp_ms));
    } else if (reaction.timestamp) {
      const rawTimestamp = Number(reaction.timestamp);
      timestamp = new Date(rawTimestamp > 1e11 ? rawTimestamp : rawTimestamp * 1000);
    }
    const time = timestamp?.getTime();
    const key = JSON.stringify([emoji, actorRaw || '', time]);
    const reactions = message.reactions ??= new Map();
    if (reactions.has(key)) continue;

    reactions.set(key, {
      emoji,
      reaction: emoji,
      sender: actor,
      actor,
      _rawActor: actorRaw,
      ...(Number.isFinite(time) ? { timestamp } : {}),
    });
  }
}

const MAX_DATE_TIMESTAMP = 8_640_000_000_000_000;

/**
 * Parse Instagram DM JSON export (single or multiple message_N.json files)
 * @param {object|string|Array<object|string>} jsonOrArray
 * @param {Record<string, 'Her' | 'Him' | string>} [nicknameMap={}]
 * @returns {{ platform: 'instagram', messages: ChatMessage[], senders: string[], rawSenders: string[] }}
 */
export function parseInstagramJson(jsonOrArray, nicknameMap = {}) {
  const inputs = Array.isArray(jsonOrArray) ? jsonOrArray : [jsonOrArray];
  const allRawMessages = [];
  const rawSenderSet = new Set();

  for (const input of inputs) {
    const data = typeof input === 'string' ? JSON.parse(input) : input;
    if (!data) continue;

    // Collect participants if present
    if (Array.isArray(data.participants)) {
      for (const p of data.participants) {
        if (p && p.name) {
          const fixedName = fixMojibake(p.name).trim();
          if (fixedName) rawSenderSet.add(fixedName);
        }
      }
    }

    if (Array.isArray(data.messages)) {
      for (const message of data.messages) allRawMessages.push(message);
    }
  }

  if (allRawMessages.length === 0) {
    throw new Error('Invalid Instagram export: no messages found.');
  }

  const messagesByKey = new Map();

  for (const m of allRawMessages) {
    if (!m) continue;
    const rawSender = fixMojibake(m.sender_name || 'unknown').trim();
    if (rawSender && rawSender !== 'unknown') {
      rawSenderSet.add(rawSender);
    }

    const decodedContent = typeof m.content === 'string' ? fixMojibake(m.content) : '';

    // Filter out unsent / deleted messages
    if (isDeletedOrUnsent(m, decodedContent)) {
      continue;
    }

    const ts = Number(m.timestamp_ms);
    if (Math.abs(ts) > MAX_DATE_TIMESTAMP) {
      throw new Error('Invalid Instagram export: a message has an out-of-range timestamp.');
    }
    // no usable timestamp: cannot place it on the timeline (used to land in 1970)
    if (!Number.isFinite(ts) || ts <= 0) continue;
    // Attachment URIs distinguish rows sent together. Reactions can change across exports.
    const dedupeKey = JSON.stringify([
      rawSender, ts, decodedContent, m.share?.link || '', fixMojibake(m.share?.share_text) || '',
      instagramAttachmentKeys(m.photos), instagramAttachmentKeys(m.videos), instagramAttachmentKeys(m.audio_files),
      m.story_share, m.type === 'Call', m.call_duration,
    ]);
    let message = messagesByKey.get(dedupeKey);
    if (!message) {
      message = { raw: m, rawSender, decodedContent, timestamp_ms: ts };
      messagesByKey.set(dedupeKey, message);
    }
    mergeInstagramReactions(message, m.reactions, nicknameMap);
  }

  const dedupedMessages = Array.from(messagesByKey.values()).sort((a, b) => a.timestamp_ms - b.timestamp_ms);

  const rawSenders = Array.from(rawSenderSet);
  const messages = [];

  for (let i = 0; i < dedupedMessages.length; i++) {
    const { raw: m, rawSender, decodedContent, timestamp_ms, reactions } = dedupedMessages[i];
    const mappedSender = nicknameMap[rawSender] || rawSender;
    const timestamp = new Date(timestamp_ms);
    const reelLink = getInstagramReelLink(m.share, decodedContent);
    const type = deriveInstagramMessageType(m, decodedContent, reelLink);
    const hasNativeShareCaption = m.share && (type === 'reel_share' || type === 'media');

    // Filter broken photos/videos in meta
    const validPhotos = Array.isArray(m.photos)
      ? m.photos.filter((p) => p && typeof p.uri === 'string' && p.uri.trim() !== '')
      : undefined;
    const validVideos = Array.isArray(m.videos)
      ? m.videos.filter((v) => v && typeof v.uri === 'string' && v.uri.trim() !== '')
      : undefined;

    const meta = {
      ...(reactions ? { reactions: Array.from(reactions.values()) } : {}),
      ...(m.share ? { share: m.share } : {}),
      ...(reelLink ? { reelLink } : {}),
      ...(validPhotos && validPhotos.length > 0 ? { photos: validPhotos } : {}),
      ...(validVideos && validVideos.length > 0 ? { videos: validVideos } : {}),
      ...(type === 'story_reply' ? { isStoryReply: true } : {}),
    };

    const chatMsg = createChatMessage({
      id: `ig-${timestamp_ms}-${i}`,
      sender: mappedSender,
      timestamp,
      text: hasNativeShareCaption ? '' : decodedContent,
      type,
      _rawSender: rawSender,
      meta: Object.keys(meta).length > 0 ? meta : undefined,
      platform: 'instagram',
    });

    chatMsg.content = chatMsg.text || null;

    messages.push(chatMsg);
  }

  const mappedSenders = rawSenders.map((s) => nicknameMap[s] || s);

  return {
    platform: 'instagram',
    messages,
    senders: mappedSenders,
    rawSenders,
  };
}

/**
 * Detect platform format from text and optional filename
 * @param {string} text
 * @param {string} [fileName='']
 * @returns {{ platform: 'whatsapp' | 'telegram' | 'instagram' | null, data?: any }}
 */
export function detectPlatform(text, fileName = '') {
  if (typeof text !== 'string') return { platform: null };

  const trimmed = text.trim();
  const lowerName = (fileName || '').toLowerCase();

  // JSON detection
  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const isArray = Array.isArray(parsed);
      const obj = isArray ? parsed[0] : parsed;

      if (obj && typeof obj === 'object') {
        // Instagram detection:
        // Has participants array or messages with sender_name or timestamp_ms
        if (
          Array.isArray(obj.participants) ||
          (Array.isArray(obj.messages) &&
            obj.messages.some((m) => m && typeof m === 'object' && ('sender_name' in m || 'timestamp_ms' in m)))
        ) {
          return { platform: 'instagram', data: parsed };
        }

        // Telegram detection:
        // Has top-level messages array or chats.list
        if (Array.isArray(obj.messages) || (obj.chats && Array.isArray(obj.chats.list))) {
          return { platform: 'telegram', data: parsed };
        }
      }
    } catch {
      if (lowerName.endsWith('.json')) return { platform: null, malformedJson: true };
      // A bracketed WhatsApp export can also start with '['.
    }
  }

  // WhatsApp detection inspects dated headers, including exports with early system notices.
  for (const line of trimmed.split(/\r?\n/)) {
    if (readWhatsAppHeader(line)?.[9].match(WA_SENDER_RE)) return { platform: 'whatsapp' };
  }

  return { platform: null };
}

async function readFileText(file) {
  if (typeof file.text === 'function') {
    return await file.text();
  }
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result || '');
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

/**
 * Merge several parsed exports of the SAME platform (e.g. two WhatsApp .txt files
 * covering different date ranges). Sorted by time. Overlap between files is
 * dropped, but repeated identical messages inside one file are kept.
 */
function mergeParsedChats(parsedList, platform) {
  const counts = new Map();
  const merged = [];

  for (const p of parsedList) {
    const local = new Map();
    for (const m of p.messages) {
      const key = JSON.stringify([m._rawSender || m.sender, m.timestamp.getTime(), m.meta?.calendarTime, m.type, m.text]);
      const n = (local.get(key) || 0) + 1;
      local.set(key, n);
      if (n > (counts.get(key) || 0)) merged.push(m);
    }
    for (const [key, n] of local) {
      counts.set(key, Math.max(counts.get(key) || 0, n));
    }
  }

  merged.sort(compareChatMessages);

  const seenIds = new Set();
  merged.forEach((m, i) => {
    let id = m.id;
    if (platform === 'whatsapp' || seenIds.has(id)) id = `${platform === 'whatsapp' ? 'wa' : m.id}-${i}`;
    while (seenIds.has(id)) id = `${id}_`;
    seenIds.add(id);
    m.id = id;
  });

  const rawSenders = [...new Set(parsedList.flatMap((p) => p.rawSenders))];
  const senders = [...new Set(parsedList.flatMap((p) => p.senders))];
  const participantIds = new Map();
  for (const chat of parsedList) {
    for (const [name, id] of Object.entries(chat.participantIds || {})) {
      if (participantIds.has(name) && participantIds.get(name) !== id) {
        throw new Error(`Multiple Telegram exports use “${name}” for different participants. Select files for one conversation.`);
      }
      participantIds.set(name, id);
    }
  }
  return {
    platform, messages: merged, senders, rawSenders,
    ...(participantIds.size ? { participantIds: Object.fromEntries(participantIds) } : {}),
  };
}

async function readExportItem(file, id) {
  const name = file.name || 'Selected file';
  try {
    const text = await readFileText(file);
    if (typeof text !== 'string' || !text.trim()) throw new Error('The selected file is empty.');

    const { platform, data, malformedJson } = detectPlatform(text, name);
    if (malformedJson) throw new Error('Malformed JSON. Export the chat as JSON again.');
    if (!platform) {
      throw new Error('Unrecognized format. Use a WhatsApp .txt, Telegram .json, or Instagram .json export.');
    }

    const pages = platform === 'instagram' ? (Array.isArray(data) ? data : [data]) : [];
    for (const page of pages) {
      if (!Array.isArray(page?.messages) || page.messages.length === 0) throw new Error('No messages found in this Instagram export.');
      let hasUsableTimestamp = false;
      for (const message of page.messages) {
        const ts = Number(message?.timestamp_ms);
        if (Math.abs(ts) > MAX_DATE_TIMESTAMP) throw new Error('A message has an out-of-range timestamp.');
        if (ts > 0) hasUsableTimestamp = true;
      }
      if (!hasUsableTimestamp) throw new Error('No usable timestamps found in this Instagram export.');
    }
    return {
      id, name, platform, pages,
      ...(platform === 'whatsapp' ? { whatsapp: readWhatsAppRows(text) } : {}),
      ...(platform === 'telegram' ? { conversations: getTelegramConversations(data) } : {}),
    };
  } catch (error) {
    throw new Error(`${name}: ${error.message}`, { cause: error });
  }
}

export async function readChatImport(files, { sourceTimeZone = getDeviceTimeZone() } = {}) {
  const fileArray = Array.from(files || []).filter(Boolean);
  if (!fileArray.length) throw new Error('No files provided.');

  const outcomes = await Promise.allSettled(fileArray.map(readExportItem));
  return {
    sourceTimeZone,
    failures: outcomes.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message),
    items: outcomes.filter(({ status }) => status === 'fulfilled').map(({ value }) => value),
  };
}

function telegramSelection(item, conversationId) {
  return item.conversations.find(({ id }) => id === conversationId) || item.conversations[0];
}

function shareTelegramPair(selections) {
  const signatures = selections.map(({ chat }) => {
    const ids = new Set();
    for (const message of chat.messages) {
      if (message?.type === 'service' || message?.action) continue;
      const id = telegramSenderId(message?.from_id);
      if (id) ids.add(id);
    }
    return ids.size === 2 ? JSON.stringify([...ids].sort()) : null;
  });
  return signatures[0] !== null && signatures.every((signature) => signature === signatures[0]);
}

function telegramDateRange(messages) {
  let from = Infinity;
  let to = -Infinity;
  for (const message of messages) {
    if (message.type === 'system') continue;
    from = Math.min(from, message.meta.calendarTime);
    to = Math.max(to, message.meta.calendarTime);
  }
  return Number.isFinite(from) ? { from, to } : null;
}

export function resolveChatImport(draft, {
  timeZone = draft.sourceTimeZone,
  dateOrders = {},
  conversations = {},
  validateParticipants = true,
} = {}, nicknameMap = {}) {
  const chats = [];
  const dateFiles = [];
  const telegramFiles = [];
  const failures = [...draft.failures];
  const resolveWallClock = createWallClockResolver(timeZone);
  const resolveTelegramClock = timeZone === draft.sourceTimeZone ? resolveWallClock : createWallClockResolver(draft.sourceTimeZone);

  for (const platform of ['whatsapp', 'telegram', 'instagram']) {
    const files = draft.items.filter((item) => item.platform === platform);
    if (!files.length) continue;
    const selected = platform === 'telegram' ? files.map((item) => telegramSelection(item, conversations[item.id])) : [];
    const telegramIds = new Set(selected.map(({ chat }) => telegramSenderId(chat.id)).filter(Boolean));
    const distinctTelegramChats = telegramIds.size > 1 && !shareTelegramPair(selected);
    if (distinctTelegramChats) failures.push('The selected files contain different Telegram conversations. Select exports of the same conversation.');
    const telegramNames = platform === 'telegram' && !distinctTelegramChats ? getTelegramParticipantNames(selected.map(({ chat }) => chat)) : null;
    const parsed = [];

    if (platform === 'instagram') {
      try {
        const chat = parseInstagramJson(files.flatMap(({ pages }) => pages), nicknameMap);
        for (const message of chat.messages) {
          message.meta = { ...message.meta, calendarTime: projectInstant(message.timestamp, timeZone) };
        }
        parsed.push(chat);
      } catch (error) {
        failures.push(`${files.map(({ name }) => name).join(', ')}: ${error.message}`);
      }
    } else {
      for (const [index, item] of files.entries()) {
        try {
          if (platform === 'whatsapp') {
            const { rows, detectedOrder, exclusions, dateSample } = item.whatsapp;
            const explicit = dateOrders[item.id];
            const order = explicit === 'dmy' || explicit === 'mdy' ? explicit
              : detectedOrder === 'conflict' ? null : detectedOrder === 'mdy' ? 'mdy' : 'dmy';
            const chat = order ? parseWhatsAppRows(item.whatsapp, nicknameMap, order, resolveWallClock) : null;
            dateFiles.push({
              id: item.id, name: item.name, detectedOrder, order, exclusions, dateSample, totalRows: rows.length,
              timingExclusions: chat?.timingExclusions ?? [],
            });
            if (chat) parsed.push(chat);
          } else {
            const selection = selected[index];
            const names = item.conversations.map(({ id, chat }) => ({
              id, name: chat.name || item.name, count: chat.messages.length,
            }));
            const info = {
              id: item.id, name: item.name, choices: names,
              selected: names.find(({ id }) => id === selection.id), dateRange: null, excludedRows: [],
            };
            telegramFiles.push(info);
            const namesById = telegramNames ?? getTelegramParticipantNames([selection.chat]);
            const chat = parseTelegramConversation(selection.chat, nicknameMap, namesById, timeZone, resolveTelegramClock);
            info.dateRange = telegramDateRange(chat.messages);
            info.excludedRows = chat.excludedRows;
            parsed.push(chat);
          }
        } catch (error) {
          failures.push(`${item.name}: ${error.message}`);
        }
      }
    }

    if (!parsed.length || distinctTelegramChats) continue;
    const chat = parsed.length === 1 ? parsed[0] : mergeParsedChats(parsed, platform);
    const fileName = files.length === 1 ? files[0].name : `${files.length} ${platform} export files`;
    if (!chat.messages.length) {
      failures.push(`${fileName}: No usable messages found in this export.`);
    }
    if (validateParticipants && (platform !== 'whatsapp' || dateFiles.every((file) => file.order !== null))) {
      const participants = platform === 'whatsapp'
        ? [...new Set(chat.messages.filter((message) => message.type !== 'system').map((message) => message._rawSender))]
        : chat.rawSenders;
      if (participants.length !== 2) {
        failures.push(`${fileName}: Expected two participants in the remaining messages. Found ${participants.length}.`);
      }
      chat.rawSenders = participants;
    }
    chats.push({ ...chat, fileName, timeZone });
  }

  return {
    timeZone, chats, dateFiles, telegramFiles, failures,
    canConfirm: chats.length > 0 && failures.length === 0 && dateFiles.every((file) => file.order !== null),
  };
}

/**
 * Parses multiple chat files using their detected formats.
 */
export async function parseChatFiles(files, nicknameMap = {}) {
  const result = resolveChatImport(await readChatImport(files), { validateParticipants: false }, nicknameMap);
  const conflicts = result.dateFiles.filter((file) => file.order === null);
  if (conflicts.length) {
    throw new Error(conflicts.map(({ name }) => `${name}: Conflicting date orders. Confirm the order before importing.`).join('\n'));
  }
  if (result.failures.length) throw new Error(result.failures.join('\n'));
  const platforms = result.chats;
  return platforms.length === 1 ? platforms[0] : { multiPlatform: true, platforms };
}

export async function parseChatFile(fileOrFiles, nicknameMap = {}) {
  if (!fileOrFiles) throw new Error('No file provided.');
  if (Array.isArray(fileOrFiles) || (typeof FileList !== 'undefined' && fileOrFiles instanceof FileList)) {
    return parseChatFiles(fileOrFiles, nicknameMap);
  }
  return parseChatFiles([fileOrFiles], nicknameMap);
}

/**
 * Backwards-compatible export for existing callers
 */
export function parseChat(text, nicknameMap = {}) {
  const result = parseWhatsApp(text, nicknameMap);
  return {
    messages: result.messages,
    senders: result.senders,
    rawSenders: result.rawSenders,
  };
}
