import { useCallback, useEffect, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import { AiLauncherFab } from './components/AiLauncherFab';
import { CanvasStage } from './components/CanvasStage';
import { EditorHeader } from './components/EditorHeader';
import { FloatingToolbar } from './components/FloatingToolbar';
import { FrameNavigator } from './components/FrameNavigator';
import { ChecklistEditorOverlay } from './components/ChecklistEditorOverlay';
import { GalleryView } from './components/GalleryView';
import { InlineTextEditor } from './components/InlineTextEditor';
import { PrivacyView } from './components/PrivacyView';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import { QuickTipsModal, TIPS_SEEN_STORAGE_KEY } from './components/QuickTipsModal';
import { SelectionContextBar } from './components/SelectionContextBar';
import { TopControls } from './components/TopControls';
import { ZoomControls } from './components/ZoomControls';
import { useTranslation } from './i18n';
import { registerRemoteAssetFetcher } from './storage/imageAssets';
import { useWhiteboardStore } from './store/whiteboardStore';
import { downloadDriveAssetByAssetId } from './sync/googleDrive';

export function App() {
  const { t, dir } = useTranslation();
  const [pathname, setPathname] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  const currentView = useWhiteboardStore((s) => s.currentView);
  const theme = useWhiteboardStore((s) => s.theme);
  const zenMode = useWhiteboardStore((s) => s.zenMode);
  const setZenMode = useWhiteboardStore((s) => s.setZenMode);
  const loadGalleryBoards = useWhiteboardStore((s) => s.loadGalleryBoards);
  const flushAutoSave = useWhiteboardStore((s) => s.flushAutoSave);
  const setOnlineStatus = useWhiteboardStore((s) => s.setOnlineStatus);

  const darkMode = theme === 'dark';

  const [tipsOpen, setTipsOpen] = useState(false);

  useEffect(() => {
    if (currentView !== 'editor') return;
    try {
      if (window.localStorage.getItem(TIPS_SEEN_STORAGE_KEY) !== '1') {
        setTipsOpen(true);
      }
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, [currentView]);

  const handleCloseTips = useCallback(() => {
    setTipsOpen(false);
    try {
      window.localStorage.setItem(TIPS_SEEN_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const navigate = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
      setPathname(path);
    }
  }, []);

  useEffect(() => {
    registerRemoteAssetFetcher(downloadDriveAssetByAssetId);
    setOnlineStatus(navigator.onLine);
    void navigator.storage?.persist?.().catch(() => {});
    void loadGalleryBoards();

    const onPopState = () => setPathname(window.location.pathname);
    const onOnline = () => setOnlineStatus(true);
    const onOffline = () => setOnlineStatus(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushAutoSave();
      }
    };
    const onPageHide = () => {
      void flushAutoSave();
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [loadGalleryBoards, flushAutoSave, setOnlineStatus]);

  useEffect(() => {
    const win = window as unknown as {
      __erenoiaHandleAndroidBack?: () => boolean;
    };
    win.__erenoiaHandleAndroidBack = () => {
      if (pathname === '/privacy') {
        navigate('/');
        return true;
      }
      if (tipsOpen) {
        handleCloseTips();
        return true;
      }
      const state = useWhiteboardStore.getState();
      if (state.zenMode) {
        state.setZenMode(false);
        return true;
      }
      if (state.currentView === 'editor') {
        void state.returnToGallery();
        return true;
      }
      return false;
    };
    return () => {
      delete win.__erenoiaHandleAndroidBack;
    };
  }, [pathname, tipsOpen, navigate, handleCloseTips]);

  if (pathname === '/privacy') {
    return (
      <main dir={dir} className="h-[100dvh] w-screen overflow-hidden">
        <PrivacyView onBack={() => navigate('/')} />
      </main>
    );
  }

  if (currentView === 'gallery') {
    return (
      <main dir={dir} className="h-[100dvh] w-screen overflow-hidden">
        <GalleryView onOpenPrivacy={() => navigate('/privacy')} />
        <PwaUpdateBanner />
      </main>
    );
  }

  return (
    <main
      dir={dir}
      className={`relative h-[100dvh] w-screen overflow-hidden ${
        darkMode ? 'bg-[#141519] text-zinc-100' : 'bg-white text-zinc-900'
      }`}
    >
      {/* Full-viewport infinite drawing canvas */}
      <CanvasStage />
      <PwaUpdateBanner />

      {/* Zoom-synced inline text / sticky note editor */}
      <InlineTextEditor />
      <ChecklistEditorOverlay />

      {/* Contextual selection bar (Duplicate, Lock/Unlock, Delete, Colors/Sizes) */}
      <SelectionContextBar />

      {zenMode ? (
        <button
          type="button"
          title={`${t.settings.exitFocusMode} (Esc)`}
          aria-label={t.settings.exitFocusMode}
          onClick={() => setZenMode(false)}
          style={{
            top: 'max(0.875rem, env(safe-area-inset-top))',
            right: 'max(0.875rem, env(safe-area-inset-right))',
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className={`pointer-events-auto fixed z-30 flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-md backdrop-blur-md transition-opacity hover:opacity-100 ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/75 text-zinc-200 opacity-75 hover:bg-zinc-800'
              : 'border-zinc-200/90 bg-white/80 text-zinc-700 opacity-75 hover:bg-white'
          }`}
        >
          <Minimize2 className="h-3.5 w-3.5" />
          <span>{t.settings.exitFocusMode}</span>
        </button>
      ) : (
        <>
          {/* Unified top HUD bar wraps cleanly on <640px phones so right-edge controls never clip */}
          <div
            dir="ltr"
            style={{
              top: 'max(0.875rem, env(safe-area-inset-top))',
              paddingLeft: 'max(0.875rem, env(safe-area-inset-left))',
              paddingRight: 'max(0.875rem, env(safe-area-inset-right))',
            }}
            className="pointer-events-none fixed inset-x-0 z-30 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:flex-nowrap"
          >
            <EditorHeader />
            <TopControls onOpenTips={() => setTipsOpen(true)} />
          </div>

          {/* Bottom-center Microsoft-Whiteboard-style floating toolbar */}
          <FloatingToolbar />

          {/* Bottom-left A4 Frame page jumper (only visible when frames exist) */}
          <FrameNavigator />

          {/* Bottom-right AI launcher FAB stacked cleanly above zoom pill */}
          <AiLauncherFab />

          {/* Bottom-right zoom pill */}
          <ZoomControls />
        </>
      )}

      <QuickTipsModal open={tipsOpen} onClose={handleCloseTips} />
    </main>
  );
}

export default App;
