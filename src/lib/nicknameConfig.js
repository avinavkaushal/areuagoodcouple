const STORAGE_KEY = 'couple_nickname_config_v2';
const LEGACY_STORAGE_KEY = 'couple_nickname_config';

/**
 * Read only the opt-in, platform-scoped records.
 */
export function getStoredNicknameConfig(storage) {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(STORAGE_KEY);
    const records = raw ? JSON.parse(raw) : null;
    return records && typeof records === 'object' && !Array.isArray(records) ? records : {};
  } catch {
    return {};
  }
}

export function hasStoredNicknameConfig(storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    return Object.keys(getStoredNicknameConfig(target)).length > 0 || Boolean(target?.getItem(LEGACY_STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * Write only after the user opts in, or updates an already remembered pair.
 */
export function saveStoredNicknameConfig(records, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function forgetStoredNicknameConfig(storage) {
  try {
    const target = storage ?? globalThis.localStorage;
    target.removeItem(STORAGE_KEY);
    target.removeItem(LEGACY_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function chatIdentity({ platform, rawSenders = [], participantIds = {} }) {
  if (rawSenders.length !== 2 || rawSenders[0] === rawSenders[1]) return null;
  const identities = rawSenders.map((name) => {
    const id = Object.hasOwn(participantIds, name) ? participantIds[name] : undefined;
    return id ? `id:${id}` : `name:${name}`;
  });
  if (identities[0] === identities[1]) return null;
  return { identities, key: JSON.stringify([platform, ...identities.slice().sort()]) };
}

export function getChatMapping(records, chat) {
  const identity = chatIdentity(chat);
  if (!identity) return null;
  const index = identity.identities.indexOf(records[identity.key]);
  if (index === -1) return null;
  return { [chat.rawSenders[index]]: 'Her', [chat.rawSenders[1 - index]]: 'Him' };
}

export function rememberChatMapping(records, chat, her, him) {
  const identity = chatIdentity(chat);
  if (!identity || her === him || !chat.rawSenders.includes(her) || !chat.rawSenders.includes(him)) {
    throw new Error('Assign Her and Him to two different participants before confirming.');
  }
  return { ...records, [identity.key]: identity.identities[chat.rawSenders.indexOf(her)] };
}

/**
 * Given two raw sender names from chat export, resolve which maps to 'Her' and 'Him'.
 * Checks stored mapping first, then heuristics, then defaults.
 *
 * @param {string[]} rawSenders
 * @param {{ mapping?: Record<string, string> }} [storedConfig]
 * @returns {{ her: string, him: string, mapping: Record<string, 'Her' | 'Him'> }}
 */
const hasWord = (s, w) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`, 'i').test(s);

export function resolveSenderMapping(rawSenders = [], storedConfig = {}) {
  const [s1 = 'Her', s2 = 'Him'] = rawSenders;
  const storedMapping = storedConfig?.mapping || Object.create(null);

  // If both senders already have valid mappings in stored config
  if (
    storedMapping[s1] &&
    storedMapping[s2] &&
    storedMapping[s1] !== storedMapping[s2] &&
    ((storedMapping[s1] === 'Her' && storedMapping[s2] === 'Him') ||
      (storedMapping[s1] === 'Him' && storedMapping[s2] === 'Her'))
  ) {
    const herSender = storedMapping[s1] === 'Her' ? s1 : s2;
    const himSender = storedMapping[s1] === 'Him' ? s1 : s2;
    return {
      her: herSender,
      him: himSender,
      mapping: { [herSender]: 'Her', [himSender]: 'Him' },
    };
  }

  // If one sender is stored, deduce the other
  if (storedMapping[s1] === 'Her') {
    return {
      her: s1,
      him: s2,
      mapping: { [s1]: 'Her', [s2]: 'Him' },
    };
  }
  if (storedMapping[s1] === 'Him') {
    return {
      her: s2,
      him: s1,
      mapping: { [s2]: 'Her', [s1]: 'Him' },
    };
  }
  if (storedMapping[s2] === 'Her') {
    return {
      her: s2,
      him: s1,
      mapping: { [s2]: 'Her', [s1]: 'Him' },
    };
  }
  if (storedMapping[s2] === 'Him') {
    return {
      her: s1,
      him: s2,
      mapping: { [s1]: 'Her', [s2]: 'Him' },
    };
  }

  // Exact name matching
  if (s1.toLowerCase() === 'her' || s2.toLowerCase() === 'him') {
    return {
      her: s1,
      him: s2,
      mapping: { [s1]: 'Her', [s2]: 'Him' },
    };
  }
  if (s1.toLowerCase() === 'him' || s2.toLowerCase() === 'her') {
    return {
      her: s2,
      him: s1,
      mapping: { [s2]: 'Her', [s1]: 'Him' },
    };
  }

  // Whole-word matching (no Heather/Himanshu/Karuna false hits)
  if (hasWord(s1, 'her') || hasWord(s2, 'him')) {
    return {
      her: s1,
      him: s2,
      mapping: { [s1]: 'Her', [s2]: 'Him' },
    };
  }
  if (hasWord(s1, 'him') || hasWord(s2, 'her')) {
    return {
      her: s2,
      him: s1,
      mapping: { [s2]: 'Her', [s1]: 'Him' },
    };
  }

  // Aru (Her) & Avu (Him) heuristics
  if (hasWord(s1, 'aru') || hasWord(s2, 'avu')) {
    return {
      her: s1,
      him: s2,
      mapping: { [s1]: 'Her', [s2]: 'Him' },
    };
  }
  if (hasWord(s1, 'avu') || hasWord(s2, 'aru')) {
    return {
      her: s2,
      him: s1,
      mapping: { [s2]: 'Her', [s1]: 'Him' },
    };
  }

  // Default: first sender is Her, second is Him
  return {
    her: s1,
    him: s2,
    mapping: { [s1]: 'Her', [s2]: 'Him' },
  };
}

/** Validate the submitted roles and build updates for the platforms that changed. */
export function buildSettingsMappings(loadedPlatforms, choices) {
  const mappings = {};
  for (const [platform, { her, him }] of Object.entries(choices)) {
    const chat = loadedPlatforms[platform];
    if (!chat) continue;
    if (her === him || !chat.rawSenders.includes(her) || !chat.rawSenders.includes(him)) {
      throw new Error('Assign Her and Him to two different participants before confirming.');
    }
    if (chat.mapping[her] !== 'Her' || chat.mapping[him] !== 'Him') {
      mappings[platform] = { [her]: 'Her', [him]: 'Him' };
    }
  }
  return mappings;
}
