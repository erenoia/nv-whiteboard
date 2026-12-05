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
      className={`${baseDisplay} items-center gap-2.5 rounded-full px-3.5 py-1.5 backdrop-blur-md shadow-sm border transition-colors ${
        darkMode
          ? 'bg-zinc-900/80 border-zinc-700/70 text-zinc-100'
          : 'bg-white/85 border-zinc-200/80 text-zinc-800'
      } ${className}`}
    >
      {customMark ?? (
        <img
          src="/logo-mark.png"
          alt=""
          aria-hidden="true"
          className="h-7 w-7 shrink-0 object-contain"
        />
      )}
      <span className="text-sm font-semibold tracking-tight">{t.appName}</span>
    </div>
  );
}
