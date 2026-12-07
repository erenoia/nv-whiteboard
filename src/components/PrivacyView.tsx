import { ArrowLeft, Globe, Moon, ShieldCheck, Sun } from 'lucide-react';
import { LOCALE_OPTIONS, useTranslation, type SupportedLocale } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { AppLogo } from './AppLogo';

interface PrivacyViewProps {
  onBack: () => void;
}

export function PrivacyView({ onBack }: PrivacyViewProps) {
  const { t, locale, setLocale } = useTranslation();
  const theme = useWhiteboardStore((s) => s.theme);
  const toggleTheme = useWhiteboardStore((s) => s.toggleTheme);
  const darkMode = theme === 'dark';

  const sections = [
    {
      title: t.privacy.sections.localStorageTitle,
      body: t.privacy.sections.localStorageBody,
    },
    {
      title: t.privacy.sections.driveSyncTitle,
      body: t.privacy.sections.driveSyncBody,
    },
    {
      title: t.privacy.sections.authCookiesTitle,
      body: t.privacy.sections.authCookiesBody,
    },
    {
      title: t.privacy.sections.dataSharingTitle,
      body: t.privacy.sections.dataSharingBody,
    },
  ];

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      className={`flex h-[100dvh] w-screen flex-col overflow-hidden transition-colors ${
        darkMode ? 'bg-[#141519] text-zinc-100' : 'bg-zinc-50 text-zinc-900'
      }`}
    >
      <header
        className={`flex items-center justify-between border-b px-4 py-3 backdrop-blur-md sm:px-6 ${
          darkMode ? 'border-zinc-800/90 bg-zinc-900/70' : 'border-zinc-200/80 bg-white/85'
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{t.gallery.actions.backToBoards}</span>
          </button>
          <AppLogo darkMode={darkMode} className="hidden sm:inline-flex" />
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Globe className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 opacity-60" />
            <select
              value={locale}
              aria-label={t.settings.language}
              onChange={(e) => setLocale(e.target.value as SupportedLocale)}
              className={`h-9 cursor-pointer rounded-full border py-0 pe-3 ps-7 text-xs font-medium leading-9 outline-none transition-colors ${
                darkMode
                  ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              {LOCALE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            title={darkMode ? t.background.lightMode : t.background.darkMode}
            aria-label={darkMode ? t.background.lightMode : t.background.darkMode}
            onClick={toggleTheme}
            className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800/80 text-amber-300 hover:bg-zinc-700'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-8 sm:px-6">
        <article
          className={`mx-auto max-w-2xl rounded-2xl border p-6 shadow-xs sm:p-8 ${
            darkMode ? 'border-zinc-800 bg-zinc-900/80' : 'border-zinc-200/90 bg-white'
          }`}
        >
          <div className="mb-6 flex items-center gap-3">
            <span
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                darkMode ? 'bg-blue-500/20 text-blue-400' : 'bg-blue-50 text-blue-600'
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">{t.privacy.title}</h1>
              <p className={`text-xs ${darkMode ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {t.privacy.subtitle}
              </p>
            </div>
          </div>

          <div className="space-y-5">
            {sections.map((sec) => (
              <section key={sec.title}>
                <h2 className="text-sm font-semibold">{sec.title}</h2>
                <p
                  className={`mt-1.5 text-sm leading-relaxed ${
                    darkMode ? 'text-zinc-300' : 'text-zinc-600'
                  }`}
                >
                  {sec.body}
                </p>
              </section>
            ))}
          </div>
        </article>
      </div>
    </div>
  );
}
