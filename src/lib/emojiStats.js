const URL_RE = /\b(?:[a-z][a-z\d+.-]*:\/\/|www\.)[^\s<>"']+/gi;
const POSSIBLE_EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u;
const EMOJI_CANDIDATES = new RegExp(POSSIBLE_EMOJI.source, 'gu');
const PICTOGRAPH = /(\p{Extended_Pictographic})[\uFE0E\uFE0F]?(\p{Emoji_Modifier})?/gu;
const DEFAULT_PRESENTATION = /\p{Emoji_Presentation}/u;
const FLAG = /^\p{Regional_Indicator}{2}$/u;
const KEYCAP = /^([#*0-9])[\uFE0E\uFE0F]?\u20E3$/u;
const EXCLUDED_SYMBOLS = new Set(['©', '®', '™']);
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function* getMessageEmojis(text = '') {
  if (!POSSIBLE_EMOJI.test(text)) return;
  const visibleText = text.replace(URL_RE, ' ');

  let segments;
  let previousGraphemeEnd = 0;
  for (const { index } of visibleText.matchAll(EMOJI_CANDIDATES)) {
    if (index < previousGraphemeEnd) continue;
    segments ??= graphemes.segment(visibleText);
    const { segment, index: start } = segments.containing(index);
    previousGraphemeEnd = start + segment.length;

    if (FLAG.test(segment)) {
      yield segment;
      continue;
    }

    const keycap = KEYCAP.exec(segment);
    if (keycap) {
      yield `${keycap[1]}\uFE0F\u20E3`;
      continue;
    }

    let isEmoji = false;
    const canonical = segment.replace(PICTOGRAPH, (raw, base, tone) => {
      if (EXCLUDED_SYMBOLS.has(base)) return raw;
      isEmoji = true;
      if (tone) return base + tone;
      return DEFAULT_PRESENTATION.test(base) ? base : `${base}\uFE0F`;
    });
    if (isEmoji) yield canonical;
  }
}
