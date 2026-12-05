import {
  getCalendarBuckets,
  getCalendarRange,
  getCalloutStats,
  getCrossPlatformStats,
  getEmojiComparison,
  getHeatmapData,
  getHighlights,
  getInitiatorStats,
  getLateNightStats,
  getLoveWordStats,
  getMediaBreakdownStats,
  getMilestoneStats,
  getRandomMemory,
  getReactionStats,
  getReelStats,
  getResponseTimeStats,
  getStoryTextStats,
} from './stats.js';

const senders = ['Her', 'Him'];
const platforms = ['whatsapp', 'telegram', 'instagram'];

function getMilestoneView(messages, verb) {
  return {
    stats: getMilestoneStats(messages, senders),
    highlights: getHighlights(messages),
    late: getLateNightStats(messages, senders),
    verb,
    calendar: getCalendarBuckets(messages),
  };
}

// Messages are already chronological, role-mapped and free of system rows.
function* storyParts(messages, loadedPlatforms) {
  const byPlatform = new Map();
  const platformCounts = { all: messages.length, whatsapp: 0, telegram: 0, instagram: 0 };
  const flags = { hasInstagram: false, hasReels: false, hasMedia: false, hasReactions: false };

  for (const { platform: source, type, meta, reactions } of messages) {
    const platform = source || 'whatsapp';
    platformCounts[platform]++;
    flags.hasReels ||= type === 'reel_share';
    flags.hasMedia ||= type === 'photo' || type === 'video' || type === 'story_reply'
      || (Array.isArray(meta?.photos) && meta.photos.length > 0)
      || (Array.isArray(meta?.videos) && meta.videos.length > 0);
    flags.hasReactions ||= Boolean(reactions?.length || meta?.reactions?.length);
    if (!byPlatform.has(platform)) byPlatform.set(platform, []);
  }
  flags.hasInstagram = platformCounts.instagram > 0;

  const firstPlatforms = [...byPlatform.keys()];
  if (firstPlatforms.length > 1) {
    for (const message of messages) byPlatform.get(message.platform || 'whatsapp').push(message);
  }
  yield { platformCounts, firstPlatforms, flags };

  const { verbosity, wordCloud, longest } = getStoryTextStats(messages, senders, firstPlatforms);
  yield { wordCloud, longest };
  const milestoneViews = { all: getMilestoneView(messages, verbosity.all) };
  const emptyView = getMilestoneView([], verbosity.empty);
  for (const platform of platforms) {
    if (platformCounts[platform] === 0) milestoneViews[platform] = emptyView;
    else if (firstPlatforms.length === 1) milestoneViews[platform] = milestoneViews.all;
    else milestoneViews[platform] = getMilestoneView(byPlatform.get(platform), verbosity[platform]);
  }

  yield {
    calendarRange: getCalendarRange(messages),
    timestampRange: { first: messages[0]?.timestamp ?? null, last: messages.at(-1)?.timestamp ?? null },
    milestoneViews,
  };
  yield { crossPlatform: getCrossPlatformStats(messages, loadedPlatforms) };
  yield {
    grid: getHeatmapData(messages),
    initiator: getInitiatorStats(messages, senders),
    response: getResponseTimeStats(messages, senders),
    love: getLoveWordStats(messages, senders),
  };
  yield {
    emoji: getEmojiComparison(messages, senders),
    reels: getReelStats(messages, senders),
    media: getMediaBreakdownStats(messages, senders),
    reactions: getReactionStats(messages, senders),
  };
  yield {
    memory: getRandomMemory(messages),
    callout: getCalloutStats(messages, senders),
  };
}

export function analyzeStory(messages, loadedPlatforms) {
  return Object.assign({}, ...storyParts(messages, loadedPlatforms));
}

export async function analyzeStoryInStages(messages, loadedPlatforms, checkpoint) {
  const analysis = {};
  for (const part of storyParts(messages, loadedPlatforms)) {
    Object.assign(analysis, part);
    await checkpoint();
  }
  return analysis;
}
