import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { en, type TranslationDictionary } from './en';

export type SupportedLocale = 'en' | 'ar' | 'es' | 'fr' | 'de' | 'zh' | 'pt' | 'tr';

export interface LocaleOption {
  code: SupportedLocale;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'en', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ar', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'es', nativeLabel: 'Español', dir: 'ltr' },
  { code: 'fr', nativeLabel: 'Français', dir: 'ltr' },
  { code: 'de', nativeLabel: 'Deutsch', dir: 'ltr' },
  { code: 'zh', nativeLabel: '简体中文', dir: 'ltr' },
  { code: 'pt', nativeLabel: 'Português', dir: 'ltr' },
  { code: 'tr', nativeLabel: 'Türkçe', dir: 'ltr' },
];

const LOCALE_STORAGE_KEY = 'erenoia-whiteboard:locale:v1';
const VALID_LOCALES = new Set<string>(LOCALE_OPTIONS.map((l) => l.code));

export function detectInitialLocale(): SupportedLocale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved && VALID_LOCALES.has(saved)) {
      return saved as SupportedLocale;
    }
    const navLang = (navigator.language || 'en').toLowerCase().split('-')[0];
    if (VALID_LOCALES.has(navLang)) {
      return navLang as SupportedLocale;
    }
  } catch {
    // Ignore
  }
  return 'en';
}

function deepMergeDict<T extends Record<string, unknown>>(
  base: T,
  override: Record<string, unknown>
): T {
  const result: Record<string, unknown> = { ...base };
  for (const key of Object.keys(override)) {
    const ov = override[key];
    const bv = base[key];
    if (
      ov &&
      typeof ov === 'object' &&
      !Array.isArray(ov) &&
      bv &&
      typeof bv === 'object' &&
      !Array.isArray(bv)
    ) {
      result[key] = deepMergeDict(
        bv as Record<string, unknown>,
        ov as Record<string, unknown>
      );
    } else if (ov !== undefined) {
      result[key] = ov;
    }
  }
  return result as T;
}

const loadedCache = new Map<SupportedLocale, TranslationDictionary>([['en', en]]);

async function loadLocaleDictionary(
  code: SupportedLocale
): Promise<TranslationDictionary> {
  const cached = loadedCache.get(code);
  if (cached) return cached;

  let mod: Record<string, unknown>;
  switch (code) {
    case 'ar':
      mod = (await import('./locales/ar')).ar;
      break;
    case 'es':
      mod = (await import('./locales/es')).es;
      break;
    case 'fr':
      mod = (await import('./locales/fr')).fr;
      break;
    case 'de':
      mod = (await import('./locales/de')).de;
      break;
    case 'zh':
      mod = (await import('./locales/zh')).zh;
      break;
    case 'pt':
      mod = (await import('./locales/pt')).pt;
      break;
    case 'tr':
      mod = (await import('./locales/tr')).tr;
      break;
    default:
      return en;
  }

  const merged = deepMergeDict(
    en as unknown as Record<string, unknown>,
    mod
  ) as unknown as TranslationDictionary;
  loadedCache.set(code, merged);
  return merged;
}

export interface I18nContextValue {
  code: SupportedLocale;
  dir: 'ltr' | 'rtl';
  dictionary: TranslationDictionary;
  setLocale: (code: SupportedLocale) => void;
}

export const I18nContext = createContext<I18nContextValue>({
  code: 'en',
  dir: 'ltr',
  dictionary: en,
  setLocale: () => {},
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [code, setCode] = useState<SupportedLocale>(() => detectInitialLocale());
  const [dictionary, setDictionary] = useState<TranslationDictionary>(
    () => loadedCache.get(code) ?? en
  );

  const dir: 'ltr' | 'rtl' = code === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.dir = dir;
    document.documentElement.lang = code;
    let cancelled = false;
    void loadLocaleDictionary(code).then((dict) => {
      if (!cancelled) setDictionary(dict);
    });
    return () => {
      cancelled = true;
    };
  }, [code, dir]);

  const setLocale = useCallback((next: SupportedLocale) => {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
    document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = next;
    setCode(next);
  }, []);

  return createElement(
    I18nContext.Provider,
    { value: { code, dir, dictionary, setLocale } },
    children
  );
}

export function formatMessage(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in params ? String(params[key]) : `{${key}}`
  );
}

export function useTranslation() {
  const ctx = useContext(I18nContext);
  return {
    locale: ctx.code,
    dir: ctx.dir,
    t: ctx.dictionary,
    setLocale: ctx.setLocale,
    format: formatMessage,
  };
}
