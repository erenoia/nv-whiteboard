import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import katex from 'katex';
import { Download, Plus, Search, Sigma, Star, Upload, X } from 'lucide-react';
import formulasData from '../data/formulas.json';
import { createElementId } from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

const LazyGraphPlotterContent = lazy(() =>
  import('./GraphPlotterContent').then((m) => ({ default: m.GraphPlotterContent }))
);

export type FormulaCategory =
  | 'derivatives'
  | 'integrals'
  | 'physics'
  | 'algebra-trig'
  | 'ode-transforms';

export interface FormulaItem {
  id: string;
  category: FormulaCategory;
  en: string;
  ar: string;
  keywords: string[];
  latex: string;
  custom?: boolean;
}

const STARRED_STORAGE_KEY = 'erenoia-whiteboard:starred-formulas:v1';
const CUSTOM_FORMULAS_STORAGE_KEY = 'erenoia-whiteboard:custom-formulas:v1';

const BUILTIN_FORMULAS = formulasData as FormulaItem[];

function loadStarredIds(): Set<string> {
  try {
    const raw = localStorage.getItem(STARRED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((s): s is string => typeof s === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function saveStarredIds(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(STARRED_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage errors
  }
}

function loadCustomFormulas(): FormulaItem[] {
  try {
    const raw = localStorage.getItem(CUSTOM_FORMULAS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (f): f is FormulaItem =>
          Boolean(f) &&
          typeof f.id === 'string' &&
          typeof f.en === 'string' &&
          typeof f.latex === 'string'
      )
      .map((f) => ({
        ...f,
        ar: typeof f.ar === 'string' ? f.ar : '',
        keywords: Array.isArray(f.keywords) ? f.keywords : [],
        custom: true,
      }));
  } catch {
    return [];
  }
}

function saveCustomFormulas(items: readonly FormulaItem[]): void {
  try {
    localStorage.setItem(CUSTOM_FORMULAS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore
  }
}

function KatexPreview({ latex }: { latex: string }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode: false,
        throwOnError: false,
        output: 'html',
      });
    } catch {
      return latex;
    }
  }, [latex]);

  return (
    <div
      className="overflow-x-auto overflow-y-hidden py-1.5 text-sm"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function FormulasPanel() {
  const { t } = useTranslation();
  const formulasPanelOpen = useWhiteboardStore((s) => s.formulasPanelOpen);
  const formulasActiveTab = useWhiteboardStore((s) => s.formulasActiveTab);
  const setFormulasActiveTab = useWhiteboardStore((s) => s.setFormulasActiveTab);
  const closeFormulasPanel = useWhiteboardStore((s) => s.closeFormulasPanel);
  const insertFormulaToBoard = useWhiteboardStore((s) => s.insertFormulaToBoard);
  const theme = useWhiteboardStore((s) => s.theme);

  const [searchQuery, setSearchQuery] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [starredIds, setStarredIds] = useState<Set<string>>(() => loadStarredIds());
  const [customFormulas, setCustomFormulas] = useState<FormulaItem[]>(() =>
    loadCustomFormulas()
  );

  // Add Custom Formula modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newNameEn, setNewNameEn] = useState('');
  const [newNameAr, setNewNameAr] = useState('');
  const [newCategory, setNewCategory] = useState<FormulaCategory>('physics');
  const [newLatex, setNewLatex] = useState('');
  const [newKeywords, setNewKeywords] = useState('');

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const allFormulas = useMemo(
    () => [...customFormulas, ...BUILTIN_FORMULAS],
    [customFormulas]
  );

  const fuse = useMemo(
    () =>
      new Fuse(allFormulas, {
        keys: [
          { name: 'en', weight: 0.45 },
          { name: 'ar', weight: 0.4 },
          { name: 'keywords', weight: 0.3 },
          { name: 'latex', weight: 0.2 },
        ],
        threshold: 0.38,
        ignoreLocation: true,
      }),
    [allFormulas]
  );

  const displayedFormulas = useMemo(() => {
    const q = searchQuery.trim();
    let pool: FormulaItem[];
    if (q) {
      pool = fuse.search(q).map((r) => r.item);
    } else if (starredOnly) {
      pool = allFormulas;
    } else {
      pool = allFormulas.filter((f) => f.category === formulasActiveTab);
    }
    if (starredOnly) {
      pool = pool.filter((f) => starredIds.has(f.id));
    }
    return pool;
  }, [searchQuery, starredOnly, formulasActiveTab, allFormulas, fuse, starredIds]);

  if (!formulasPanelOpen) return null;

  const darkMode = theme === 'dark';

  const tabs: { id: FormulaCategory | 'graph'; label: string }[] = [
    { id: 'derivatives', label: t.formulas.tabs.derivatives },
    { id: 'integrals', label: t.formulas.tabs.integrals },
    { id: 'physics', label: t.formulas.tabs.physics },
    { id: 'algebra-trig', label: t.formulas.tabs['algebra-trig'] },
    { id: 'ode-transforms', label: t.formulas.tabs['ode-transforms'] },
    { id: 'graph', label: t.formulas.tabs.graph },
  ];

  const toggleStar = (id: string) => {
    setStarredIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveStarredIds(next);
      return next;
    });
  };

  const handleSaveCustom = () => {
    if (!newNameEn.trim() || !newLatex.trim()) return;
    const item: FormulaItem = {
      id: `custom-${createElementId()}`,
      category: newCategory,
      en: newNameEn.trim(),
      ar: newNameAr.trim(),
      keywords: newKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      latex: newLatex.trim(),
      custom: true,
    };
    const next = [item, ...customFormulas];
    setCustomFormulas(next);
    saveCustomFormulas(next);
    setAddModalOpen(false);
    setNewNameEn('');
    setNewNameAr('');
    setNewLatex('');
    setNewKeywords('');
    setFormulasActiveTab(newCategory);
  };

  const handleExportPack = () => {
    const payload = {
      name: 'erenoia-whiteboard-formulas',
      version: 1,
      formulas: customFormulas.length > 0 ? customFormulas : allFormulas.filter((f) => starredIds.has(f.id)),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'erenoia-formula-pack.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportPack = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.formulas)
          ? parsed.formulas
          : [];
      const imported: FormulaItem[] = [];
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const r = raw as Partial<FormulaItem>;
        if (typeof r.en === 'string' && typeof r.latex === 'string') {
          const validCat: FormulaCategory =
            r.category === 'derivatives' ||
            r.category === 'integrals' ||
            r.category === 'physics' ||
            r.category === 'algebra-trig' ||
            r.category === 'ode-transforms'
              ? r.category
              : 'physics';
          imported.push({
            id: typeof r.id === 'string' ? `imp-${r.id}` : `imp-${createElementId()}`,
            category: validCat,
            en: r.en,
            ar: typeof r.ar === 'string' ? r.ar : '',
            keywords: Array.isArray(r.keywords) ? r.keywords : [],
            latex: r.latex,
            custom: true,
          });
        }
      }
      if (imported.length > 0) {
        const existingIds = new Set(customFormulas.map((c) => c.id));
        const merged = [
          ...imported.filter((f) => !existingIds.has(f.id)),
          ...customFormulas,
        ];
        setCustomFormulas(merged);
        saveCustomFormulas(merged);
      }
    } catch {
      // Ignore malformed JSON pack gracefully
    }
  };

  const isGraphTab = formulasActiveTab === 'graph';

  return (
    <aside
      data-canvas-ui="modal"
      style={{
        top: 'max(4rem, calc(env(safe-area-inset-top) + 3.25rem))',
        bottom: 'max(5.5rem, calc(env(safe-area-inset-bottom) + 4.5rem))',
        right: 'max(0.75rem, env(safe-area-inset-right))',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto fixed z-40 flex w-[356px] max-w-[calc(100vw-1.5rem)] flex-col rounded-2xl border shadow-2xl backdrop-blur-xl sm:w-[430px] ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/94 text-zinc-100'
          : 'border-zinc-200/90 bg-white/94 text-zinc-800'
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-3.5 py-2.5 ${
          darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <Sigma className="h-4 w-4 text-blue-500" />
          <span className="text-xs font-semibold">
            {isGraphTab ? t.graphPlotter.title : t.formulas.title}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!isGraphTab && (
            <>
              <button
                type="button"
                title={t.formulas.starredOnly}
                aria-pressed={starredOnly}
                onClick={() => setStarredOnly((v) => !v)}
                className={`flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                  starredOnly
                    ? 'bg-amber-500/20 text-amber-500'
                    : darkMode
                      ? 'text-zinc-300 hover:bg-zinc-800'
                      : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${starredOnly ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">{t.formulas.starredOnly}</span>
              </button>

              <button
                type="button"
                title={t.formulas.addCustom}
                onClick={() => setAddModalOpen((v) => !v)}
                className={`flex h-7 items-center gap-0.5 rounded-lg px-2 text-[11px] font-medium transition-colors ${
                  darkMode
                    ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Add</span>
              </button>

              <button
                type="button"
                title={t.formulas.exportPack}
                aria-label={t.formulas.exportPack}
                onClick={handleExportPack}
                className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                  darkMode ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
              </button>

              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleImportPack(file);
                }}
              />
              <button
                type="button"
                title={t.formulas.importPack}
                aria-label={t.formulas.importPack}
                onClick={() => importInputRef.current?.click()}
                className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                  darkMode ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            aria-label="Close formulas"
            onClick={closeFormulasPanel}
            className={`flex h-7 w-7 items-center justify-center rounded-full ${
              darkMode
                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Category Tabs */}
      <div
        className={`flex flex-wrap gap-1 border-b px-3 py-1.5 ${
          darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
        }`}
      >
        {tabs.map((tab) => {
          const active = formulasActiveTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFormulasActiveTab(tab.id);
                setAddModalOpen(false);
              }}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                active
                  ? 'bg-blue-600 text-white'
                  : darkMode
                    ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Body */}
      {isGraphTab ? (
        <div className="flex-1 overflow-y-auto p-3">
          <Suspense fallback={null}>
          <LazyGraphPlotterContent />
        </Suspense>
        </div>
      ) : addModalOpen ? (
        <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
          <div className="text-xs font-semibold">{t.formulas.customModalTitle}</div>

          <input
            type="text"
            value={newNameEn}
            onChange={(e) => setNewNameEn(e.target.value)}
            placeholder={t.formulas.nameEn}
            className={`h-8 w-full rounded-lg border px-2.5 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-800'
            }`}
          />

          <input
            type="text"
            dir="auto"
            value={newNameAr}
            onChange={(e) => setNewNameAr(e.target.value)}
            placeholder={t.formulas.nameAr}
            className={`h-8 w-full rounded-lg border px-2.5 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-800'
            }`}
          />

          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as FormulaCategory)}
            className={`h-8 w-full rounded-lg border px-2 text-xs outline-none ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-800'
            }`}
          >
            <option value="derivatives">{t.formulas.tabs.derivatives}</option>
            <option value="integrals">{t.formulas.tabs.integrals}</option>
            <option value="physics">{t.formulas.tabs.physics}</option>
            <option value="algebra-trig">{t.formulas.tabs['algebra-trig']}</option>
            <option value="ode-transforms">{t.formulas.tabs['ode-transforms']}</option>
          </select>

          <textarea
            rows={2}
            value={newLatex}
            onChange={(e) => setNewLatex(e.target.value)}
            placeholder={t.formulas.latexLabel}
            className={`w-full rounded-lg border p-2 text-xs font-mono outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-800'
            }`}
          />

          {newLatex.trim() && (
            <div
              className={`rounded-xl border p-2 text-center ${
                darkMode ? 'border-zinc-700 bg-zinc-800/50' : 'border-zinc-200 bg-zinc-50'
              }`}
            >
              <KatexPreview latex={newLatex} />
            </div>
          )}

          <input
            type="text"
            value={newKeywords}
            onChange={(e) => setNewKeywords(e.target.value)}
            placeholder={t.formulas.keywordsLabel}
            className={`h-8 w-full rounded-lg border px-2.5 text-xs outline-none ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                : 'border-zinc-200 bg-white text-zinc-800'
            }`}
          />

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                darkMode ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              {t.formulas.cancel}
            </button>
            <button
              type="button"
              disabled={!newNameEn.trim() || !newLatex.trim()}
              onClick={handleSaveCustom}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              {t.formulas.saveFormula}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Fuzzy Search */}
          <div className="px-3 pt-2.5 pb-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 start-2.5 h-3.5 w-3.5 -translate-y-1/2 opacity-45" />
              <input
                type="text"
                dir="auto"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.formulas.searchPlaceholder}
                className={`h-8 w-full rounded-xl border pe-7 ps-8 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 ${
                  darkMode
                    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-100 placeholder:text-zinc-500'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
                }`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 end-2 -translate-y-1/2 opacity-60 hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Formula Cards List */}
          <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
            {displayedFormulas.length === 0 ? (
              <div className="py-10 text-center text-xs opacity-60">{t.formulas.noResults}</div>
            ) : (
              displayedFormulas.map((item) => {
                const isStarred = starredIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => insertFormulaToBoard(item.latex)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        e.stopPropagation();
                        insertFormulaToBoard(item.latex);
                      }
                    }}
                    className={`group cursor-pointer rounded-xl border px-3 py-2 transition-colors ${
                      darkMode
                        ? 'border-zinc-800 bg-zinc-800/45 hover:border-blue-500/40 hover:bg-zinc-800'
                        : 'border-zinc-200/80 bg-zinc-50/70 hover:border-blue-400/50 hover:bg-blue-50/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                          <span className="text-xs font-semibold">{item.en}</span>
                          {item.ar && (
                            <span
                              dir="rtl"
                              className={`text-[11px] font-medium ${
                                darkMode ? 'text-zinc-400' : 'text-zinc-500'
                              }`}
                            >
                              {item.ar}
                            </span>
                          )}
                        </div>
                        <KatexPreview latex={item.latex} />
                      </div>

                      <button
                        type="button"
                        aria-label={isStarred ? 'Unstar formula' : 'Star formula'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleStar(item.id);
                        }}
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                          isStarred
                            ? 'text-amber-500'
                            : darkMode
                              ? 'text-zinc-500 hover:text-amber-400'
                              : 'text-zinc-400 hover:text-amber-500'
                        }`}
                      >
                        <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div
            className={`border-t px-3 py-1.5 text-center text-[10px] ${
              darkMode ? 'border-zinc-800 text-zinc-400' : 'border-zinc-200/80 text-zinc-500'
            }`}
          >
            {t.formulas.insertTip}
          </div>
        </>
      )}
    </aside>
  );
}
