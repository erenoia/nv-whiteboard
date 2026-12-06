import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;

export function PwaUpdateBanner() {
  const { t, dir } = useTranslation();
  const theme = useWhiteboardStore((s) => s.theme);
  const flushAutoSave = useWhiteboardStore((s) => s.flushAutoSave);

  const [needRefresh, setNeedRefresh] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    let intervalId: number | null = null;
    let regRef: ServiceWorkerRegistration | undefined;
    const hadControllerAtBoot =
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      Boolean(navigator.serviceWorker.controller);

    const triggerCheck = () => {
      if (navigator.onLine && regRef) {
        void regRef.update().catch(() => {});
      }
    };

    const showPrompt = () => {
      setNeedRefresh(true);
      setDismissed(false);
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        showPrompt();
      },
      onRegisteredSW(_swUrl, registration) {
        regRef = registration;
        if (!registration) return;
        if (registration.waiting) {
          showPrompt();
        }
        intervalId = window.setInterval(triggerCheck, UPDATE_CHECK_INTERVAL_MS);
      },
    });

    updateSwRef.current = updateSW;

    const onControllerChange = () => {
      if (hadControllerAtBoot) {
        showPrompt();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerCheck();
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', triggerCheck);

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', triggerCheck);
    };
  }, []);

  if (!needRefresh || dismissed) return null;

  const darkMode = theme === 'dark';

  const handleUpdateClick = async () => {
    if (updating) return;
    setUpdating(true);
    try {
      await flushAutoSave();
      const reg = await navigator.serviceWorker?.getRegistration?.();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await updateSwRef.current?.(true);
    } finally {
      window.location.reload();
    }
  };

  return (
    <div
      dir={dir}
      role="status"
      aria-live="polite"
      style={{
        bottom: 'max(4.75rem, calc(env(safe-area-inset-bottom) + 4.25rem))',
        insetInlineStart: 'max(0.75rem, env(safe-area-inset-left))',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto fixed z-50 flex items-center gap-2 rounded-full border py-1.5 ps-3 pe-1.5 text-xs shadow-xl backdrop-blur-xl ${
        darkMode
          ? 'border-blue-500/40 bg-zinc-900/95 text-zinc-100'
          : 'border-blue-300 bg-white/95 text-zinc-800'
      }`}
    >
      <RefreshCw className={`h-3.5 w-3.5 shrink-0 text-blue-500 ${updating ? 'animate-spin' : ''}`} />
      <span className="font-medium">{t.pwaUpdate.available}</span>

      <button
        type="button"
        disabled={updating}
        onClick={() => void handleUpdateClick()}
        className="rounded-full bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
      >
        {updating ? t.pwaUpdate.updating : t.pwaUpdate.updateNow}
      </button>

      <button
        type="button"
        aria-label={t.pwaUpdate.dismiss}
        onClick={() => setDismissed(true)}
        className={`flex h-6 w-6 items-center justify-center rounded-full ${
          darkMode ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-500 hover:bg-zinc-100'
        }`}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
