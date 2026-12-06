import type { ReactNode } from 'react';
import { useTranslation } from '../i18n';

export interface AppLogoProps {
  /** Optional custom logo mark (SVG/PNG element) to swap in later */
  customMark?: ReactNode;
  darkMode?: boolean;
  className?: string;
}

/**
 * Clean, swappable brand mark for NV Whiteboard.
 * Pass `customMark` (e.g., an <img src="..." /> or custom <svg />) to replace the default mark.
 */
export function AppLogo({ customMark, darkMode = false, className = '' }: AppLogoProps) {
  const { t } = useTranslation();
  const baseDisplay = /\bhidden\b/.test(className) ? '' : 'inline-flex';

  return (
    <div
      className={`${baseDisplay} items-center gap-2 rounded-2xl px-2.5 py-1 backdrop-blur-md shadow-sm border transition-colors ${
        darkMode
          ? 'bg-white/95 border-zinc-700/70 text-zinc-900'
          : 'bg-white/92 border-zinc-200/80 text-zinc-800'
      } ${className}`}
    >
      {customMark ?? (
        <img
          src="/logo-mark.png"
          alt={t.appName}
          className="h-8 w-auto shrink-0 rounded-lg object-contain sm:h-9"
        />
      )}
      <span className="sr-only">{t.appName}</span>
    </div>
  );
}
