import { useEffect, useRef, useState } from 'react';
import { Cloud, LogOut, RefreshCw, WifiOff, X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { isNativeCapacitor } from '../utils/apiBase';

/**
 * Connectivity-aware header controls for GalleryView:
 * - Offline: subtle "Offline • Saved locally" pill (never shows sign-in modals/errors)
 * - Online + Expired: compact "Reconnect Drive" pill
 * - Online + Signed In: "Sync Now" button + Account Menu (avatar, email, Sign Out)
 */
export function GallerySyncHeaderControls() {
  const { t, format } = useTranslation();
  const isOnline = useWhiteboardStore((s) => s.isOnline);
  const driveAuthStatus = useWhiteboardStore((s) => s.driveAuthStatus);
  const driveUser = useWhiteboardStore((s) => s.driveUser);
  const isSyncing = useWhiteboardStore((s) => s.isSyncing);
  const lastSyncedAt = useWhiteboardStore((s) => s.lastSyncedAt);
  const connectGoogleDrive = useWhiteboardStore((s) => s.connectGoogleDrive);
  const signOutDrive = useWhiteboardStore((s) => s.signOutDrive);
  const syncNow = useWhiteboardStore((s) => s.syncNow);
  const theme = useWhiteboardStore((s) => s.theme);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const darkMode = theme === 'dark';

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  if (isNativeCapacitor() && driveAuthStatus !== 'signed_in') {
    return null;
  }

  if (!isOnline) {
    return (
      <span
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-800/80 text-zinc-300'
            : 'border-zinc-200 bg-zinc-100 text-zinc-600'
        }`}
      >
        <WifiOff className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">{t.sync.offlineBadge}</span>
      </span>
    );
  }

  if (driveAuthStatus === 'expired') {
    return (
      <button
        type="button"
        onClick={() => void connectGoogleDrive()}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
          darkMode
            ? 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
            : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
        }`}
      >
        <RefreshCw className="h-3.5 w-3.5" />
        <span>{t.sync.reconnectDrive}</span>
      </button>
    );
  }

  if (driveAuthStatus !== 'signed_in') {
    return null;
  }

  const timeFormatted = lastSyncedAt
    ? new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(
        lastSyncedAt
      )
    : null;

  const initial = (driveUser?.displayName || driveUser?.emailAddress || 'G')
    .charAt(0)
    .toUpperCase();

  return (
    <div className="flex items-center gap-2">
      {/* Sync Now */}
      <button
        type="button"
        disabled={isSyncing}
        onClick={() => void syncNow()}
        title={timeFormatted ? format(t.sync.lastSynced, { time: timeFormatted }) : t.sync.syncNow}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
          darkMode
            ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700 disabled:opacity-60'
            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 disabled:opacity-60'
        }`}
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin text-blue-500' : ''}`} />
        <span className="hidden sm:inline">
          {isSyncing ? t.sync.syncing : t.sync.syncNow}
        </span>
      </button>

      {/* Account Avatar Menu */}
      <div ref={menuRef} className="relative">
        <button
          type="button"
          aria-label={t.sync.accountMenu}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className={`flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border transition-colors ${
            darkMode
              ? 'border-zinc-700 bg-zinc-800 hover:border-zinc-600'
              : 'border-zinc-200 bg-white hover:border-zinc-300'
          }`}
        >
          {driveUser?.photoLink ? (
            <img
              src={driveUser.photoLink}
              alt={driveUser.displayName}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="text-xs font-semibold text-blue-600">{initial}</span>
          )}
        </button>

        {menuOpen && (
          <div
            role="menu"
            className={`absolute top-11 right-0 z-50 w-60 rounded-2xl border p-3 shadow-xl backdrop-blur-xl ${
              darkMode
                ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
                : 'border-zinc-200/90 bg-white/95 text-zinc-800'
            }`}
          >
            <div className="mb-2.5 flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-500/15 text-xs font-semibold text-blue-500">
                {driveUser?.photoLink ? (
                  <img
                    src={driveUser.photoLink}
                    alt={driveUser.displayName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  initial
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold">
                  {driveUser?.displayName || 'Google Drive'}
                </p>
                {driveUser?.emailAddress && (
                  <p
                    className={`truncate text-[11px] ${
                      darkMode ? 'text-zinc-400' : 'text-zinc-500'
                    }`}
                  >
                    {driveUser.emailAddress}
                  </p>
                )}
              </div>
            </div>

            {timeFormatted && (
              <p
                className={`mb-2.5 text-[11px] ${
                  darkMode ? 'text-zinc-400' : 'text-zinc-500'
                }`}
              >
                {format(t.sync.lastSynced, { time: timeFormatted })}
              </p>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void signOutDrive();
              }}
              className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
                darkMode
                  ? 'text-red-400 hover:bg-red-500/15'
                  : 'text-red-600 hover:bg-red-50'
              }`}
            >
              <LogOut className="h-3.5 w-3.5" />
              {t.sync.signOut}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Connectivity-aware Google Drive connection prompt banner for GalleryView.
 * Never rendered when offline or when dismissed for the session.
 */
export function DriveConnectBanner() {
  const { t } = useTranslation();
  const isOnline = useWhiteboardStore((s) => s.isOnline);
  const driveAuthStatus = useWhiteboardStore((s) => s.driveAuthStatus);
  const drivePromptDismissed = useWhiteboardStore((s) => s.drivePromptDismissed);
  const syncError = useWhiteboardStore((s) => s.syncError);
  const theme = useWhiteboardStore((s) => s.theme);
  const connectGoogleDrive = useWhiteboardStore((s) => s.connectGoogleDrive);
  const dismissDrivePrompt = useWhiteboardStore((s) => s.dismissDrivePrompt);
  const clearSyncError = useWhiteboardStore((s) => s.clearSyncError);

  const darkMode = theme === 'dark';

  // CRITICAL: Never show Google sign-in modal, popup, or error when offline
  // or inside native Capacitor WebView where web OAuth redirects are blocked.
  if (!isOnline || isNativeCapacitor()) {
    return null;
  }

  if (syncError === 'SYNC_FAILED' && driveAuthStatus === 'signed_in') {
    return (
      <div
        className={`mb-5 flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs ${
          darkMode
            ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        <span>{t.sync.syncError}</span>
        <button type="button" onClick={clearSyncError}>
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  if (driveAuthStatus !== 'signed_out' || drivePromptDismissed) {
    return null;
  }

  return (
    <div
      className={`mb-5 flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-xs sm:flex-row sm:items-center ${
        darkMode
          ? 'border-blue-500/25 bg-blue-500/10 text-zinc-100'
          : 'border-blue-200/80 bg-blue-50/75 text-zinc-900'
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
            darkMode ? 'bg-blue-500/20 text-blue-300' : 'bg-blue-100 text-blue-600'
          }`}
        >
          <Cloud className="h-4.5 w-4.5" />
        </span>
        <div>
          <p className="text-sm font-semibold">{t.sync.connectBannerTitle}</p>
          <p className={`mt-0.5 text-xs ${darkMode ? 'text-zinc-300' : 'text-zinc-600'}`}>
            {t.sync.connectBannerDesc}
          </p>
          {syncError && (
            <p className="mt-1.5 text-xs font-medium text-amber-500">
              {syncError === 'NOT_CONFIGURED' ? t.sync.notConfiguredHint : syncError}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
        <button
          type="button"
          onClick={dismissDrivePrompt}
          className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
            darkMode
              ? 'text-zinc-300 hover:bg-zinc-800'
              : 'text-zinc-600 hover:bg-zinc-200/70'
          }`}
        >
          {t.sync.keepOfflineButton}
        </button>
        <button
          type="button"
          onClick={() => void connectGoogleDrive()}
          className="rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
        >
          {t.sync.connectButton}
        </button>
      </div>
    </div>
  );
}
