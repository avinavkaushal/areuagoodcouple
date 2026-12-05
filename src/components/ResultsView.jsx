import { useEffect, useRef, useState } from 'react';
import ActivityHeatmap from './ActivityHeatmap';
import AmbientBackground from './AmbientBackground';
import CalendarHeat from './CalendarHeat';
import CalloutStreak from './CalloutStreak';
import CrossPlatformStats from './CrossPlatformStats';
import EmojiStats from './EmojiStats';
import Hero from './Hero';
import Initiator from './Initiator';
import KeywordSearch from './KeywordSearch';
import LongestMessage from './LongestMessage';
import LoveWords from './LoveWords';
import MediaBreakdown from './MediaBreakdown';
import Milestones from './Milestones';
import Outro from './Outro';
import QuickNav from './QuickNav';
import RandomMemory from './RandomMemory';
import ReactionStats from './ReactionStats';
import ReelStats from './ReelStats';
import ResponseTime from './ResponseTime';
import SectionErrorBoundary from './SectionErrorBoundary';
import SettingsModal from './SettingsModal';
import SkipLink from './SkipLink';
import WordCloud from './WordCloud';

const senders = ['Her', 'Him'];

export default function ResultsView({
  analysis,
  loadedPlatforms,
  platform,
  currentChat,
  isSettingsOpen,
  setIsSettingsOpen,
  onAddPlatform,
  onRemovePlatform,
  onSaveMapping,
  onForgetNames,
  onResetChat,
  nameStorageStatus,
  searchKeyword,
  rollMemory,
  children,
}) {
  const mainRef = useRef(null);
  const settingsOpener = useRef(null);
  useEffect(() => {
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const [stage, setStage] = useState(() => typeof window === 'undefined' ? 5 : 0);
  useEffect(() => {
    if (stage >= 5) return;
    let timeout;
    // Paint each batch before mounting the next group of chapters.
    const frame = requestAnimationFrame(() => {
      timeout = setTimeout(() => setStage((current) => current + 1), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
    };
  }, [stage]);

  const { rawSenders, mapping } = currentChat;
  const [herName, himName] = senders.map((role) => rawSenders.find((name) => mapping[name] === role));
  const { firstPlatforms, platformCounts, milestoneViews, flags } = analysis;

  return (
    <div className="text-cloud relative min-h-screen pb-[max(7rem,calc(env(safe-area-inset-bottom,0px)+6rem))] md:pb-[max(3rem,env(safe-area-inset-bottom,0px))]">
      <SkipLink />
      <AmbientBackground />
      {stage >= 5 && (
        <QuickNav
          flags={flags}
          hasMemory={Boolean(analysis.memory)}
          onOpenSettings={(event) => {
            settingsOpener.current = event.currentTarget;
            setIsSettingsOpen(true);
          }}
        />
      )}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        openerRef={settingsOpener}
        platform={platform}
        loadedPlatforms={loadedPlatforms}
        onAddPlatform={onAddPlatform}
        onRemovePlatform={onRemovePlatform}
        rawSenders={rawSenders}
        currentMapping={{ her: herName, him: himName }}
        onSaveMapping={onSaveMapping}
        onForgetNames={onForgetNames}
        nameStorageStatus={nameStorageStatus}
        onResetChat={onResetChat}
      />

      <main id="main-content" ref={mainRef} tabIndex={-1} className="pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
        <SectionErrorBoundary name="Hero">
          <Hero calendarRange={analysis.calendarRange} herName={herName} himName={himName} rawSenders={rawSenders} />
        </SectionErrorBoundary>
        {stage >= 1 && (
          <SectionErrorBoundary name="CrossPlatformStats">
            <CrossPlatformStats computedStats={analysis.crossPlatform} onAddPlatform={onAddPlatform} />
          </SectionErrorBoundary>
        )}
        {stage >= 1 && (
          <SectionErrorBoundary name="Milestones">
            <Milestones views={milestoneViews} counts={platformCounts} firstPlatforms={firstPlatforms} />
          </SectionErrorBoundary>
        )}
        {stage >= 2 && (
          <SectionErrorBoundary name="CalendarHeat">
            <CalendarHeat views={milestoneViews} counts={platformCounts} firstPlatforms={firstPlatforms} />
          </SectionErrorBoundary>
        )}
        {stage >= 2 && (
          <SectionErrorBoundary name="ReelStats">
            <ReelStats computedStats={analysis.reels} hasInstagram={flags.hasInstagram} />
          </SectionErrorBoundary>
        )}
        {stage >= 2 && (
          <SectionErrorBoundary name="MediaBreakdown">
            <MediaBreakdown computedStats={analysis.media} hasInstagram={flags.hasInstagram} />
          </SectionErrorBoundary>
        )}
        {stage >= 2 && (
          <SectionErrorBoundary name="ActivityHeatmap">
            <ActivityHeatmap computedGrid={analysis.grid} />
          </SectionErrorBoundary>
        )}
        {stage >= 2 && (
          <SectionErrorBoundary name="Initiator">
            <Initiator computedStats={analysis.initiator} />
          </SectionErrorBoundary>
        )}
        {stage >= 3 && (
          <SectionErrorBoundary name="ResponseTime">
            <ResponseTime computedStats={analysis.response} />
          </SectionErrorBoundary>
        )}
        {stage >= 3 && (
          <SectionErrorBoundary name="LoveWords">
            <LoveWords computedStats={analysis.love} />
          </SectionErrorBoundary>
        )}
        {stage >= 3 && (
          <SectionErrorBoundary name="KeywordSearch">
            <KeywordSearch searchKeyword={searchKeyword} timestampRange={analysis.timestampRange} />
          </SectionErrorBoundary>
        )}
        {stage >= 3 && (
          <SectionErrorBoundary name="EmojiStats">
            <EmojiStats computedStats={analysis.emoji} />
          </SectionErrorBoundary>
        )}
        {stage >= 3 && (
          <SectionErrorBoundary name="ReactionStats">
            <ReactionStats computedStats={analysis.reactions} hasInstagram={flags.hasInstagram} />
          </SectionErrorBoundary>
        )}
        {stage >= 4 && (
          <SectionErrorBoundary name="WordCloud">
            <div id="word-cloud">
              <WordCloud computedWords={analysis.wordCloud} />
            </div>
          </SectionErrorBoundary>
        )}
        {stage >= 4 && (
          <SectionErrorBoundary name="RandomMemory">
            <RandomMemory initialMemory={analysis.memory} rollMemory={rollMemory} />
          </SectionErrorBoundary>
        )}
        {stage >= 4 && (
          <SectionErrorBoundary name="CalloutStreak">
            <CalloutStreak computedStats={analysis.callout} />
          </SectionErrorBoundary>
        )}
        {stage >= 4 && (
          <SectionErrorBoundary name="LongestMessage">
            <LongestMessage computedLongest={analysis.longest} />
          </SectionErrorBoundary>
        )}
        {stage >= 4 && (
          <SectionErrorBoundary name="Outro">
            <Outro timestampRange={analysis.timestampRange} />
          </SectionErrorBoundary>
        )}
      </main>

      {children}
    </div>
  );
}
