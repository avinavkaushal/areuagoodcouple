import { useState, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import { createAnalyzerClient } from './lib/analyzerClient.js';
import { getDeviceTimeZone } from './lib/analysisTime.js';
import {
  forgetStoredNicknameConfig,
  getChatMapping,
  getStoredNicknameConfig,
  hasStoredNicknameConfig,
  rememberChatMapping,
  saveStoredNicknameConfig,
  resolveSenderMapping,
  buildSettingsMappings,
} from './lib/nicknameConfig';
import AmbientBackground from './components/AmbientBackground';
import SkipLink from './components/SkipLink';
import { installInteractions } from './lib/interactions';
import UploadHero from './components/landing/UploadHero';
import UploadDropzone from './components/landing/UploadDropzone';
import ExportGuideTabs from './components/landing/ExportGuideTabs';
import FaqAccordion from './components/landing/FaqAccordion';
import SiteFooter from './components/landing/SiteFooter';
import SiteHeader from './components/landing/SiteHeader';
import ImportConfirmation from './components/landing/ImportConfirmation';
import LandingBackdrop from './components/landing/LandingBackdrop';

import { useCafePhotos } from './hooks/useCafePhotos';
import { trapDialogTab, useModalDialog } from './hooks/useModalDialog.js';

const Env3D = lazy(() => import('./components/Env3D'));
const loadResults = () => import('./components/ResultsView');
const ResultsView = lazy(loadResults);
const emptyPlatforms = {};

function App() {
  const [is3DOpen, setIs3DOpen] = useState(() => {
    if (typeof window !== 'undefined' && window.location && window.location.search) {
      return (
        window.location.search.includes('3d') ||
        window.location.search.includes('debug') ||
        window.location.search.includes('audit') ||
        window.location.search.includes('eco')
      );
    }
    return false;
  });
  const { photos, addFiles, clear: clearPhotos } = useCafePhotos();
  const [platform, setPlatform] = useState(null);
  const [story, setStory] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [job, setJob] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [pendingChat, setPendingChat] = useState(null);
  const [pendingAdditionalChat, setPendingAdditionalChat] = useState(null);
  const [isLinkOpen, setIsLinkOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [exportGuideTab, setExportGuideTab] = useState('whatsapp');
  const [nameStorageStatus, setNameStorageStatus] = useState('');
  const [hasSavedNames, setHasSavedNames] = useState(hasStoredNicknameConfig);

  useEffect(() => {
    const syncSavedNames = () => {
      setHasSavedNames(hasStoredNicknameConfig());
      setNameStorageStatus('');
    };
    window.addEventListener('storage', syncSavedNames);
    return () => window.removeEventListener('storage', syncSavedNames);
  }, []);

  const fileInputRef = useRef(null);
  const addPlatformInputRef = useRef(null);
  const linkOpener = useRef(null);
  const linkDialog = useModalDialog(isLinkOpen, linkOpener);
  const analyzer = useRef(null);
  const runningJob = useRef(null);
  const committing = useRef(null);
  const sessionMappings = useRef({});
  const loadedPlatforms = story?.loadedPlatforms ?? emptyPlatforms;
  const currentChat = loadedPlatforms[platform] || Object.values(loadedPlatforms)[0];
  const hasChat = Boolean(currentChat);
  const landingMain = useRef(null);
  const wasShowingResults = useRef(false);

  useEffect(() => {
    if (wasShowingResults.current && !hasChat) {
      landingMain.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    wasShowingResults.current = hasChat;
  }, [hasChat]);

  const handleSelectPlatformTab = (platformId) => {
    setExportGuideTab(platformId);
    requestAnimationFrame(() => {
      const el = document.getElementById('export-guide');
      if (el) {
        el.scrollIntoView();
      }
    });
  };

  // Global reactive layer: scroll parallax, section reveals
  useEffect(() => installInteractions(), []);

  useEffect(() => () => analyzer.current?.dispose(), []);

  const getAnalyzer = useCallback(() => {
    analyzer.current ??= createAnalyzerClient();
    return analyzer.current;
  }, []);

  const storyRevision = story?.revision;
  const searchKeyword = useCallback((keyword, wholeWord) => getAnalyzer().request('search', {
    keyword, wholeWord, revision: storyRevision,
  }), [getAnalyzer, storyRevision]);
  const rollMemory = useCallback(() => getAnalyzer().request('memory', { revision: storyRevision }), [getAnalyzer, storyRevision]);

  async function runJob(kind, label, work) {
    if (runningJob.current) return;
    const controller = new AbortController();
    runningJob.current = controller;
    setJob({ kind, label });
    setErrorMessage(null);
    try {
      await work(getAnalyzer(), {
        signal: controller.signal,
        onProgress: (nextLabel) => {
          if (runningJob.current === controller) setJob({ kind, label: nextLabel });
        },
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        if (!story && analyzer.current?.isUnavailable()) {
          analyzer.current.dispose();
          analyzer.current = null;
          setPendingChat(null);
        }
        setErrorMessage(error.message || 'The chat could not be analyzed.');
      }
    } finally {
      if (runningJob.current === controller) {
        runningJob.current = null;
        setJob(null);
      }
    }
  }

  function cancelJob() {
    runningJob.current?.abort();
    runningJob.current = null;
    setJob(null);
  }

  function cancelImport(linked) {
    if (committing.current && runningJob.current?.signal === committing.current) return;
    cancelJob();
    setErrorMessage(null);
    if (linked) {
      void analyzer.current?.request('discard').catch(() => {});
      setPendingAdditionalChat(null);
      setIsLinkOpen(false);
    } else {
      analyzer.current?.dispose();
      analyzer.current = null;
      setPendingChat(null);
    }
  }

  function knownMapping(chat) {
    return getChatMapping(sessionMappings.current, chat) || getChatMapping(getStoredNicknameConfig(), chat);
  }

  function withPreview(pending, preview) {
    const chats = preview.chats.map((chat) => {
      const previous = pending.preview?.chats.find((entry) => entry.platform === chat.platform);
      const samePair = previous?.rawSenders.length === 2 && chat.rawSenders.length === 2
        && chat.rawSenders.every((name) => previous.rawSenders.includes(name)
          && previous.participantIds?.[name] === chat.participantIds?.[name]);
      const { her, him } = samePair ? previous : resolveSenderMapping(chat.rawSenders, { mapping: knownMapping(chat) });
      return { ...chat, her, him };
    });
    return { ...pending, preview: { ...preview, chats } };
  }

  function importOptions({ timeZone, dateOrders, conversations }) {
    return { timeZone, dateOrders, conversations };
  }

  function openImport(fileList, linked = false) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (runningJob.current || !files.length) return;
    const unsupported = files.filter((file) => {
      const name = (file.name || '').toLowerCase();
      return !name.endsWith('.txt') && !name.endsWith('.json') && file.type !== 'text/plain' && file.type !== 'application/json';
    });
    if (unsupported.length) {
      setErrorMessage(`${unsupported.map(({ name }) => name).join(', ')}: Invalid file format. Use a WhatsApp .txt, Telegram .json, or Instagram .json export.`);
      return;
    }

    const setPending = linked ? setPendingAdditionalChat : setPendingChat;
    setPending(null);
    if (!linked) void loadResults().catch(() => {});
    void runJob(linked ? 'link' : 'import', 'Reading chat files…', async (client, work) => {
      const sourceTimeZone = getDeviceTimeZone();
      const pending = {
        timeZone: linked ? currentChat.timeZone : sourceTimeZone,
        dateOrders: {}, conversations: {}, rememberNames: false,
      };
      const { preview, platforms } = await client.request('open', {
        files, sourceTimeZone, options: importOptions(pending), singlePlatformOnly: linked,
      }, work);
      work.signal.throwIfAborted();

      const next = withPreview({ ...pending, isBatch: platforms.length > 1, platform: platforms[0] }, preview);
      const chat = next.preview.chats[0];
      const remembered = chat && getChatMapping(getStoredNicknameConfig(), chat);
      if (linked && next.platform === 'instagram' && !loadedPlatforms.instagram && preview.canConfirm
          && remembered?.[chat.her] === 'Her' && remembered[chat.him] === 'Him') {
        await confirmPending(client, work, next, true);
      } else {
        setPending(next);
      }
    });
  }

  function changePreview(pending, changes, linked) {
    const next = { ...pending, ...changes };
    void runJob(linked ? 'link' : 'import', 'Checking the new selection…', async (client, work) => {
      const { preview } = await client.request('preview', { options: importOptions(next) }, work);
      work.signal.throwIfAborted();
      (linked ? setPendingAdditionalChat : setPendingChat)(withPreview(next, preview));
    });
  }

  function getRows(pending, kind, fileId, order, offset) {
    return getAnalyzer().request('details', { revision: pending.preview.revision, kind, fileId, order, offset });
  }

  function handleFileChange(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length > 0) openImport(files);
  }

  function handleAddPlatformFileChange(e) {
    const files = Array.from(e.target.files || []);
    if (files.length && !runningJob.current) {
      setIsLinkOpen(true);
      openImport(files, true);
    }
    // reset input so same file can be re-selected if needed
    e.target.value = '';
  }

  function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      openImport(files);
    }
  }

  function updateImportMapping(setPending, platformKey, role, name) {
    setPending((pending) => {
      if (!pending) return pending;
      const otherRole = role === 'her' ? 'him' : 'her';
      const chats = pending.preview.chats.map((chat) => {
        if (chat.platform !== platformKey) return chat;
        return { ...chat, [role]: name, [otherRole]: chat.rawSenders.find((sender) => sender !== name) };
      });
      return { ...pending, preview: { ...pending.preview, chats } };
    });
  }

  function saveRememberedMappings(records) {
    const saved = saveStoredNicknameConfig(records);
    setHasSavedNames(hasStoredNicknameConfig());
    setNameStorageStatus(saved
      ? ''
      : 'Could not save names on this device. Your current story still has its assignments.');
  }

  async function publishStory(client, prepared, nextPlatform, work) {
    work.signal.throwIfAborted();
    committing.current = work.signal;
    setJob((previous) => ({ ...previous, cancellable: false }));
    try {
      await client.request('publish', { revision: prepared.revision }, { signal: work.signal });
      work.signal.throwIfAborted();
      setStory({ ...prepared.snapshot, revision: prepared.revision });
      setPlatform(nextPlatform);
    } finally {
      if (committing.current === work.signal) committing.current = null;
    }
  }

  async function confirmPending(client, work, pending, linked) {
    let session = sessionMappings.current;
    let remembered = pending.rememberNames ? getStoredNicknameConfig() : null;
    const mappings = {};
    for (const chat of pending.preview.chats) {
      session = rememberChatMapping(session, chat, chat.her, chat.him);
      if (remembered) remembered = rememberChatMapping(remembered, chat, chat.her, chat.him);
      mappings[chat.platform] = getChatMapping(session, chat);
    }
    const prepared = await client.request('prepare', {
      revision: pending.preview.revision, mappings, replaceStory: !linked,
    }, work);
    await publishStory(client, prepared, linked ? platform : pending.isBatch ? 'unified' : pending.platform, work);
    work.signal.throwIfAborted();
    sessionMappings.current = session;
    if (remembered) saveRememberedMappings(remembered);
    (linked ? setPendingAdditionalChat : setPendingChat)(null);
    if (linked) setIsLinkOpen(false);
  }

  const handleConfirmPending = (pending, linked) => {
    if (!pending?.preview.canConfirm) return;
    return runJob(linked ? 'link' : 'import', 'Analyzing messages…', (client, work) => confirmPending(client, work, pending, linked));
  };

  const handleForgetNames = () => {
    sessionMappings.current = {};
    const forgotten = forgetStoredNicknameConfig();
    setHasSavedNames(hasStoredNicknameConfig());
    setNameStorageStatus(forgotten
      ? 'Saved names cleared.'
      : 'Could not clear saved names in this browser.');
  };

  const handleResetChat = () => {
    cancelJob();
    analyzer.current?.dispose();
    analyzer.current = null;
    setStory(null);
    setPlatform(null);
    setIsSettingsOpen(false);
    setPendingChat(null);
    setPendingAdditionalChat(null);
    setIsLinkOpen(false);
    setErrorMessage(null);
  };

  const handleRemovePlatform = (platformKey) => {
    const remainingKeys = Object.keys(loadedPlatforms).filter((key) => key !== platformKey);
    if (!remainingKeys.length) {
      handleResetChat();
      return;
    }
    void runJob('update', 'Updating platform stats…', async (client, work) => {
      const prepared = await client.request('prepare', { remove: platformKey }, work);
      await publishStory(client, prepared, remainingKeys[0], work);
    });
  };

  const handleSaveSettingsMapping = (choices) => {
    void runJob('update', 'Updating participant stats…', async (client, work) => {
      const mappings = buildSettingsMappings(loadedPlatforms, choices);
      if (Object.keys(mappings).length === 0) return;
      const changed = await client.request('prepare', { mappings }, work);
      await publishStory(client, changed, platform, work);
      work.signal.throwIfAborted();
      let session = sessionMappings.current;
      let remembered = getStoredNicknameConfig();
      let updateRemembered = false;
      for (const key of Object.keys(mappings)) {
        const chat = loadedPlatforms[key];
        const { her, him } = choices[key];
        session = rememberChatMapping(session, chat, her, him);
        if (getChatMapping(remembered, chat)) {
          remembered = rememberChatMapping(remembered, chat, her, him);
          updateRemembered = true;
        }
      }
      sessionMappings.current = session;
      if (updateRemembered) saveRememberedMappings(remembered);
    });
  };

  const pending = isLinkOpen ? pendingAdditionalChat : pendingChat;
  const setPending = isLinkOpen ? setPendingAdditionalChat : setPendingChat;
  const confirmation = pending && (
    <ImportConfirmation
      pending={pending}
      linked={isLinkOpen}
      busy={Boolean(job)}
      replacing={isLinkOpen && Boolean(loadedPlatforms[pending.platform])}
      onRows={(...args) => getRows(pending, ...args)}
      onOptions={(changes) => changePreview(pending, changes, isLinkOpen)}
      onMapping={(...args) => updateImportMapping(setPending, ...args)}
      onRemember={(rememberNames) => setPending((prev) => prev && { ...prev, rememberNames })}
      onConfirm={() => handleConfirmPending(pending, isLinkOpen)}
      onCancel={() => cancelImport(isLinkOpen)}
    />
  );

  if (!hasChat) {
    return (
      <div className="min-h-[100svh] flex flex-col items-center text-cloud pl-[max(1.25rem,env(safe-area-inset-left,0px))] pr-[max(1.25rem,env(safe-area-inset-right,0px))] sm:pl-[max(1.5rem,env(safe-area-inset-left,0px))] sm:pr-[max(1.5rem,env(safe-area-inset-right,0px))] pt-[calc(4.5rem+env(safe-area-inset-top,0px))] sm:pt-[calc(5.5rem+env(safe-area-inset-top,0px))] pb-[max(3rem,env(safe-area-inset-bottom,0px))] select-none relative">
        <SkipLink />
        <AmbientBackground />

        <LandingBackdrop busy={Boolean(job) || is3DOpen} />

        {/* Gradient overlay between video and card content for legibility */}
        <div className="fixed inset-0 bg-gradient-to-b from-night/90 via-night/65 to-night/95 pointer-events-none z-0" />

        {/* Sticky Glass Site Header */}
        <SiteHeader onReset={handleResetChat} />

        <main id="main-content" ref={landingMain} tabIndex={-1} className={`w-full max-w-[560px] flex flex-col items-center relative z-10 ${pendingChat ? 'my-auto flex-1 justify-center' : ''}`}>
          {!pendingChat && <UploadHero />}

          {/* Main Drop / Upload / Confirmation Card */}
          <UploadDropzone
            pendingChat={pendingChat}
            job={job}
            onCancelJob={() => cancelImport(false)}
            isDragging={isDragging}
            errorMessage={errorMessage}
            fileInputRef={fileInputRef}
            handleFileChange={handleFileChange}
            handleDragOver={handleDragOver}
            handleDragLeave={handleDragLeave}
            handleDrop={handleDrop}
            onSelectPlatformTab={handleSelectPlatformTab}
          >
            {confirmation}
          </UploadDropzone>

          {!pendingChat && (
            <div className="w-full space-y-6 sm:space-y-8 mt-6 sm:mt-8">
              <ExportGuideTabs
                activeTab={exportGuideTab}
                onSelectTab={setExportGuideTab}
              />
              <FaqAccordion onForgetNames={handleForgetNames} hasSavedNames={hasSavedNames} nameStorageStatus={nameStorageStatus} />
              <SiteFooter
                onUnlock={() => setIs3DOpen(true)}
                photos={photos}
                addFiles={addFiles}
                clearPhotos={clearPhotos}
              />
            </div>
          )}
        </main>

        {is3DOpen && (
          <Suspense fallback={null}>
            <Env3D
              photos={photos}
              message="I love you"
              onClose={() => setIs3DOpen(false)}
            />
          </Suspense>
        )}
      </div>
    );
  }

  return (
    <Suspense fallback={<p role="status" className="p-8 text-center text-cloud">Opening your story…</p>}>
      <ResultsView
        analysis={story.analysis}
        loadedPlatforms={loadedPlatforms}
        platform={platform}
        currentChat={currentChat}
        isSettingsOpen={isSettingsOpen}
        setIsSettingsOpen={setIsSettingsOpen}
        onAddPlatform={(event) => {
          if (job) return;
          linkOpener.current = event.currentTarget;
          addPlatformInputRef.current?.click();
        }}
        onRemovePlatform={handleRemovePlatform}
        onSaveMapping={handleSaveSettingsMapping}
        onForgetNames={handleForgetNames}
        hasSavedNames={hasSavedNames}
        onResetChat={handleResetChat}
        nameStorageStatus={nameStorageStatus}
        searchKeyword={searchKeyword}
        rollMemory={rollMemory}
      >
        {!isLinkOpen && (job || errorMessage) && (
          <div className="fixed z-[60] inset-x-4 bottom-24 sm:inset-x-auto sm:right-4 glass glass-strong rounded-2xl p-3 text-sm text-cloud">
            {job && <p role="status">{job.label}</p>}
            {errorMessage && <p role="alert" className="whitespace-pre-line text-red-200">{errorMessage}</p>}
            {!job && errorMessage && <button type="button" className="mt-2 text-pink underline" onClick={() => setErrorMessage(null)}>Dismiss</button>}
          </div>
        )}

        {/* Hidden file input for linking additional platforms */}
        <input
          ref={addPlatformInputRef}
          type="file"
          multiple
          accept=".txt,.json,text/plain,application/json"
          onChange={handleAddPlatformFileChange}
          className="hidden"
        />

        {isLinkOpen && (
          <dialog
            ref={linkDialog}
            aria-labelledby="linked-chat-title"
            className="analyzer-dialog open:flex items-center justify-center pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] animate-fade-in"
            onClick={(event) => { if (event.target === event.currentTarget && !job) cancelImport(true); }}
            onCancel={(event) => { event.preventDefault(); cancelImport(true); }}
            onKeyDown={trapDialogTab}
          >
            <div
              className="w-full max-w-md max-h-full overflow-y-auto overscroll-contain glass glass-strong rounded-[32px] p-6 relative"
            >
              <h2 id="linked-chat-title" tabIndex={-1} data-dialog-initial-focus className="mb-4 font-serif text-2xl font-semibold">Confirm linked chat</h2>
              <p role="status" className={job ? 'mb-2 text-sm text-cloud' : 'sr-only'}>{job?.label}</p>
              {errorMessage && <p role="alert" className="mb-4 whitespace-pre-line wrap-anywhere text-sm text-red-200">{errorMessage}</p>}
              {confirmation}
              <button
                type="button"
                aria-disabled={job?.cancellable === false}
                className="mt-2 min-h-11 rounded-lg px-2 text-sm text-cloud/85 underline focus-visible:outline-2 focus-visible:outline-pink aria-disabled:opacity-60"
                onClick={() => cancelImport(true)}
              >
                Cancel import
              </button>
            </div>
          </dialog>
        )}

        {is3DOpen && (
          <Suspense fallback={null}>
            <Env3D
              photos={photos}
              message="I love you"
              onClose={() => setIs3DOpen(false)}
            />
          </Suspense>
        )}
      </ResultsView>
    </Suspense>
  );
}

export default App;
