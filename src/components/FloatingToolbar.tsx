import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckSquare,
  Circle,
  Compass,
  Crosshair,
  Eraser,
  FileText,
  Frame,
  Hand,
  ImagePlus,
  LineChart,
  Minus,
  MousePointer2,
  Pin,
  PinOff,
  Plus,
  Redo2,
  Ruler,
  Shapes,
  Sigma,
  Sparkles,
  Square,
  StickyNote,
  Timer,
  Trash2,
  Triangle,
  Type,
  Undo2,
} from 'lucide-react';
import {
  getMaxPinnedTools,
  PINNABLE_TOOLS,
  type PinnableToolId,
} from '../constants/pinnableTools';
import {
  HIGHLIGHTER_PASS_ALPHA,
  type InkSlotConfig,
  type InkSlotId,
  type ShapeKind,
} from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { EraserSettingsPopover } from './EraserSettingsPopover';
import { InkSettingsPopover } from './InkSettingsPopover';
import { StampsPopover } from './StampsPopover';

const PEN_SLOT_IDS: readonly InkSlotId[] = ['pen-1', 'pen-2', 'pen-3', 'highlighter'];

function PenMarkerIcon({
  slot,
  active,
  darkMode,
}: {
  slot: InkSlotConfig;
  active: boolean;
  darkMode: boolean;
}) {
  const bodyStroke = darkMode ? '#D4D4D8' : '#3F3F46';
  const bodyFill = darkMode ? '#27272A' : '#F4F4F5';
  const isWhite = slot.color.toUpperCase() === '#FFFFFF';

  if (slot.isHighlighter) {
    return (
      <svg viewBox="0 0 28 32" className="h-7 w-6 overflow-visible">
        {/* Chisel Highlighter Tip */}
        <path
          d="M10 3 L18 5.5 L17 11 L11 11 Z"
          fill={slot.color}
          fillOpacity={Math.max(0.55, HIGHLIGHTER_PASS_ALPHA)}
          stroke={isWhite ? '#9CA3AF' : slot.color}
          strokeWidth="1"
          strokeLinejoin="round"
        />
        {/* Marker Collar */}
        <rect
          x="8.5"
          y="11"
          width="11"
          height="4.5"
          rx="1"
          fill={slot.color}
          fillOpacity={Math.max(0.65, HIGHLIGHTER_PASS_ALPHA)}
          stroke={bodyStroke}
          strokeWidth="1.2"
        />
        {/* Marker Body */}
        <path
          d="M7.5 15.5 H20.5 L21.5 31 H6.5 Z"
          fill={bodyFill}
          stroke={bodyStroke}
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        {/* Subtle upright nib indicator on barrel */}
        <rect
          x="12.2"
          y="19.5"
          width="3.6"
          height={Math.min(8, Math.max(4, slot.size / 4.5))}
          rx="0.6"
          fill={slot.color}
          fillOpacity={0.85}
          stroke={isWhite ? '#9CA3AF' : undefined}
          strokeWidth={isWhite ? 0.8 : 0}
        />
        {active && <circle cx="14" cy="29" r="1.4" fill="#2563EB" />}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 28 32" className="h-7 w-6 overflow-visible">
      {/* Fine Pen Nib */}
      <path
        d="M14 2.5 L17.5 10.5 H10.5 Z"
        fill={slot.color}
        fillOpacity={Math.max(0.35, slot.opacity)}
        stroke={isWhite ? '#9CA3AF' : bodyStroke}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Color Ring */}
      <rect
        x="9"
        y="10.5"
        width="10"
        height="3.5"
        rx="0.8"
        fill={slot.color}
        fillOpacity={Math.max(0.35, slot.opacity)}
        stroke={bodyStroke}
        strokeWidth="1.2"
      />
      {/* Pen Barrel */}
      <path
        d="M8.5 14 H19.5 L20.5 31 H7.5 Z"
        fill={bodyFill}
        stroke={bodyStroke}
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {/* Live size preview dot */}
      <circle
        cx="14"
        cy="22.5"
        r={Math.min(4, Math.max(1.4, slot.size / 7))}
        fill={slot.color}
        fillOpacity={Math.max(0.35, slot.opacity)}
        stroke={isWhite ? '#9CA3AF' : undefined}
        strokeWidth={isWhite ? 0.8 : 0}
      />
    </svg>
  );
}

export function FloatingToolbar() {
  const { t, format } = useTranslation();
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [maxPinned, setMaxPinned] = useState(() => getMaxPinnedTools());
  const [popoverLeft, setPopoverLeft] = useState<number | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const anchorRefs = useRef<Record<string, HTMLElement | null>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTool = useWhiteboardStore((s) => s.activeTool);
  const openPopover = useWhiteboardStore((s) => s.openPopover);
  const inkSlots = useWhiteboardStore((s) => s.inkSlots);
  const eraserMode = useWhiteboardStore((s) => s.eraserMode);
  const eraserSize = useWhiteboardStore((s) => s.eraserSize);
  const activeShapeKind = useWhiteboardStore((s) => s.activeShapeKind);
  const activeStampId = useWhiteboardStore((s) => s.activeStampId);
  const pinnedTools = useWhiteboardStore((s) => s.pinnedTools);
  const rulerVisible = useWhiteboardStore((s) => s.ruler.visible);
  const protractorVisible = useWhiteboardStore((s) => s.protractor.visible);
  const calculatorOpen = useWhiteboardStore((s) => s.calculatorOpen);
  const pomodoroOpen = useWhiteboardStore((s) => s.pomodoroOpen);
  const aiPanelOpen = useWhiteboardStore((s) => s.aiPanelOpen);
  const pdfPanelOpen = useWhiteboardStore((s) => s.pdfPanelOpen);
  const formulasPanelOpen = useWhiteboardStore((s) => s.formulasPanelOpen);
  const formulasActiveTab = useWhiteboardStore((s) => s.formulasActiveTab);
  const theme = useWhiteboardStore((s) => s.theme);
  const canUndo = useWhiteboardStore((s) => s.past.length > 0);
  const canRedo = useWhiteboardStore((s) => s.future.length > 0);
  const hasElements = useWhiteboardStore((s) => s.elements.length > 0);

  const selectTool = useWhiteboardStore((s) => s.selectTool);
  const closePopover = useWhiteboardStore((s) => s.closePopover);
  const togglePopover = useWhiteboardStore((s) => s.togglePopover);
  const updateInkSlot = useWhiteboardStore((s) => s.updateInkSlot);
  const setEraserMode = useWhiteboardStore((s) => s.setEraserMode);
  const setEraserSize = useWhiteboardStore((s) => s.setEraserSize);
  const setActiveShapeKind = useWhiteboardStore((s) => s.setActiveShapeKind);
  const setActiveStampId = useWhiteboardStore((s) => s.setActiveStampId);
  const placeA4Frame = useWhiteboardStore((s) => s.placeA4Frame);
  const placeChecklist = useWhiteboardStore((s) => s.placeChecklist);
  const insertImageFile = useWhiteboardStore((s) => s.insertImageFile);
  const togglePinTool = useWhiteboardStore((s) => s.togglePinTool);
  const toggleRuler = useWhiteboardStore((s) => s.toggleRuler);
  const toggleProtractor = useWhiteboardStore((s) => s.toggleProtractor);
  const toggleCalculator = useWhiteboardStore((s) => s.toggleCalculator);
  const togglePomodoro = useWhiteboardStore((s) => s.togglePomodoro);
  const toggleAiPanel = useWhiteboardStore((s) => s.toggleAiPanel);
  const togglePdfPanel = useWhiteboardStore((s) => s.togglePdfPanel);
  const toggleFormulasPanel = useWhiteboardStore((s) => s.toggleFormulasPanel);
  const openGraphPlotterTab = useWhiteboardStore((s) => s.openGraphPlotterTab);
  const undo = useWhiteboardStore((s) => s.undo);
  const redo = useWhiteboardStore((s) => s.redo);
  const clearBoard = useWhiteboardStore((s) => s.clearBoard);

  useEffect(() => {
    const onResize = () => setMaxPinned(getMaxPinnedTools(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const darkMode = theme === 'dark';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closePopover();
        setConfirmClearOpen(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-canvas-surface="true"]')) {
        return;
      }
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        closePopover();
        setConfirmClearOpen(false);
      }
    };
    const onDismissMenus = () => setConfirmClearOpen(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('erenoia-dismiss-menus', onDismissMenus);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('erenoia-dismiss-menus', onDismissMenus);
    };
  }, [closePopover]);

  const slotLabel = (slotId: InkSlotId, index: number) =>
    slotId === 'highlighter'
      ? t.tools.highlighter
      : format(t.tools.penSlot, { n: index + 1 });

  const iconBtnBase = `relative flex h-8 w-8 shrink-0 sm:h-9 sm:w-9 items-center justify-center rounded-xl transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`;
  const inactiveBtn = darkMode
    ? 'text-zinc-300 hover:bg-zinc-800 hover:text-white active:scale-95'
    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 active:scale-95';
  const activeBtn = darkMode
    ? 'bg-blue-500/20 text-blue-400 ring-1 ring-blue-500/40'
    : 'bg-blue-50 text-blue-600 ring-1 ring-blue-500/30';

  const isEraserPopoverOpen = openPopover === 'eraser';
  const isShapePopoverOpen = openPopover === 'shape';
  const isStampsPopoverOpen = openPopover === 'stamps';
  const isA4FramePopoverOpen = openPopover === 'a4-frame';
  const isMoreToolsOpen = openPopover === 'more-tools';

  const pinnableMeta: Record<
    PinnableToolId,
    {
      label: string;
      desc: string;
      Icon: typeof Ruler;
      active: boolean;
      onToggle: () => void;
    }
  > = {
    ruler: {
      label: t.pinnableTools.ruler,
      desc: t.pinnableTools.rulerDesc,
      Icon: Ruler,
      active: rulerVisible,
      onToggle: toggleRuler,
    },
    protractor: {
      label: t.pinnableTools.protractor,
      desc: t.pinnableTools.protractorDesc,
      Icon: Compass,
      active: protractorVisible,
      onToggle: toggleProtractor,
    },
    laser: {
      label: t.pinnableTools.laser,
      desc: t.pinnableTools.laserDesc,
      Icon: Crosshair,
      active: activeTool === 'laser',
      onToggle: () => selectTool(activeTool === 'laser' ? 'pen-1' : 'laser'),
    },
    'a4-frame': {
      label: t.pinnableTools.a4Frame,
      desc: t.pinnableTools.a4FrameDesc,
      Icon: Frame,
      active: isA4FramePopoverOpen,
      onToggle: () => togglePopover('a4-frame'),
    },
    checklist: {
      label: t.pinnableTools.checklist,
      desc: t.pinnableTools.checklistDesc,
      Icon: CheckSquare,
      active: false,
      onToggle: placeChecklist,
    },
    calculator: {
      label: t.pinnableTools.calculator,
      desc: t.pinnableTools.calculatorDesc,
      Icon: Calculator,
      active: calculatorOpen,
      onToggle: toggleCalculator,
    },
    stamps: {
      label: t.pinnableTools.stamps,
      desc: t.pinnableTools.stampsDesc,
      Icon: Shapes,
      active: activeTool === 'stamp' || isStampsPopoverOpen,
      onToggle: () => togglePopover('stamps'),
    },
    'pdf-panel': {
      label: t.pinnableTools.pdfPanel,
      desc: t.pinnableTools.pdfPanelDesc,
      Icon: FileText,
      active: pdfPanelOpen,
      onToggle: togglePdfPanel,
    },
    formulas: {
      label: t.pinnableTools.formulas,
      desc: t.pinnableTools.formulasDesc,
      Icon: Sigma,
      active: formulasPanelOpen && formulasActiveTab !== 'graph',
      onToggle: toggleFormulasPanel,
    },
    'graph-plotter': {
      label: t.pinnableTools.graphPlotter,
      desc: t.pinnableTools.graphPlotterDesc,
      Icon: LineChart,
      active: formulasPanelOpen && formulasActiveTab === 'graph',
      onToggle: openGraphPlotterTab,
    },
    pomodoro: {
      label: t.pinnableTools.pomodoro,
      desc: t.pinnableTools.pomodoroDesc,
      Icon: Timer,
      active: pomodoroOpen,
      onToggle: togglePomodoro,
    },
    'ai-assistant': {
      label: t.pinnableTools.aiAssistant,
      desc: t.pinnableTools.aiAssistantDesc,
      Icon: Sparkles,
      active: aiPanelOpen,
      onToggle: toggleAiPanel,
    },
  };

  const visiblePinnedTools = pinnedTools.slice(0, maxPinned);
  const atPinLimit = pinnedTools.length >= maxPinned;

  const shapeIcons: Record<ShapeKind, typeof Square> = {
    rect: Square,
    ellipse: Circle,
    line: Minus,
    arrow: ArrowRight,
    triangle: Triangle,
  };
  const ActiveShapeIcon = shapeIcons[activeShapeKind] ?? Square;

  const openInkSlotId = PEN_SLOT_IDS.find((id) => openPopover === id) ?? null;
  const hasToolbarPopover = Boolean(
    openInkSlotId ||
      isEraserPopoverOpen ||
      isShapePopoverOpen ||
      isA4FramePopoverOpen ||
      isStampsPopoverOpen ||
      isMoreToolsOpen
  );

  const updatePopoverPosition = useCallback(() => {
    if (!openPopover || !toolbarRef.current) {
      setPopoverLeft(null);
      return;
    }
    const anchor =
      anchorRefs.current[openPopover] ??
      (openPopover === 'stamps' || openPopover === 'a4-frame'
        ? anchorRefs.current['more-tools']
        : null);
    if (!anchor) {
      setPopoverLeft(null);
      return;
    }
    const toolbarRect = toolbarRef.current.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const desiredCenter = anchorRect.left + anchorRect.width / 2 - toolbarRect.left;
    const popWidth = popoverRef.current?.getBoundingClientRect().width ?? 0;

    if (popWidth > 0) {
      const halfW = popWidth / 2;
      const minLeft = 8 - toolbarRect.left + halfW;
      const maxLeft = window.innerWidth - 8 - toolbarRect.left - halfW;
      const clamped =
        minLeft <= maxLeft
          ? Math.max(minLeft, Math.min(maxLeft, desiredCenter))
          : window.innerWidth / 2 - toolbarRect.left;
      setPopoverLeft(clamped);
    } else {
      setPopoverLeft(desiredCenter);
    }
  }, [openPopover]);

  useLayoutEffect(() => {
    updatePopoverPosition();
  }, [updatePopoverPosition]);

  useEffect(() => {
    if (!hasToolbarPopover) return;
    const navEl = navRef.current;
    navEl?.addEventListener('scroll', updatePopoverPosition, { passive: true });
    window.addEventListener('resize', updatePopoverPosition);
    return () => {
      navEl?.removeEventListener('scroll', updatePopoverPosition);
      window.removeEventListener('resize', updatePopoverPosition);
    };
  }, [hasToolbarPopover, updatePopoverPosition]);

  return (
    <div
      ref={toolbarRef}
      style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      className="pointer-events-auto fixed left-1/2 z-30 -translate-x-1/2"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Popovers rendered outside the horizontally scrollable <nav> and anchored above the active button */}
      {hasToolbarPopover && (
        <div
          ref={popoverRef}
          style={popoverLeft !== null ? { left: `${popoverLeft}px` } : undefined}
          className="absolute bottom-14 left-1/2 z-40 -translate-x-1/2"
        >
          {openInkSlotId && (
            <InkSettingsPopover
              slot={inkSlots[openInkSlotId]}
              darkMode={darkMode}
              onUpdate={(patch) => updateInkSlot(openInkSlotId, patch)}
            />
          )}

          {isEraserPopoverOpen && (
            <EraserSettingsPopover
              mode={eraserMode}
              size={eraserSize}
              darkMode={darkMode}
              onModeChange={setEraserMode}
              onSizeChange={setEraserSize}
            />
          )}

          {isShapePopoverOpen && (
            <div
              className={`flex items-center gap-1 rounded-2xl border p-1.5 shadow-xl backdrop-blur-xl ${
                darkMode
                  ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
                  : 'border-zinc-200/90 bg-white/95 text-zinc-800'
              }`}
            >
              {(['rect', 'ellipse', 'triangle', 'line', 'arrow'] as const).map((kind) => {
                const Icon = shapeIcons[kind];
                const label = t.shapes[kind];
                const isSelected = activeShapeKind === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setActiveShapeKind(kind);
                      closePopover();
                    }}
                    className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                      isSelected ? activeBtn : inactiveBtn
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </button>
                );
              })}
              <div
                className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
                aria-hidden="true"
              />
              <button
                type="button"
                title={t.pinnableTools.stamps}
                aria-label={t.pinnableTools.stamps}
                onClick={() => togglePopover('stamps')}
                className={`flex h-9 items-center gap-1 rounded-xl px-2 text-xs font-medium transition-colors ${inactiveBtn}`}
              >
                <Shapes className="h-4 w-4" />
                <span className="hidden sm:inline">{t.pinnableTools.stamps}</span>
              </button>
            </div>
          )}

          {isA4FramePopoverOpen && (
            <div
              className={`flex items-center gap-1.5 rounded-2xl border p-1.5 shadow-xl backdrop-blur-xl ${
                darkMode
                  ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
                  : 'border-zinc-200/90 bg-white/95 text-zinc-800'
              }`}
            >
              <button
                type="button"
                onClick={() => placeA4Frame('portrait')}
                className={`flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${inactiveBtn}`}
              >
                <Frame className="h-3.5 w-3.5" />
                <span>{t.a4Frame.portrait}</span>
              </button>
              <button
                type="button"
                onClick={() => placeA4Frame('landscape')}
                className={`flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${inactiveBtn}`}
              >
                <Frame className="h-3.5 w-3.5 rotate-90" />
                <span>{t.a4Frame.landscape}</span>
              </button>
            </div>
          )}

          {isStampsPopoverOpen && (
            <StampsPopover
              darkMode={darkMode}
              activeStampId={activeStampId}
              activeToolIsStamp={activeTool === 'stamp'}
              onSelectStamp={(id) => setActiveStampId(id)}
            />
          )}

          {isMoreToolsOpen && (
            <div
              className={`w-72 max-w-[calc(100vw-1.5rem)] overflow-x-hidden rounded-2xl border p-2 shadow-xl backdrop-blur-xl ${
                darkMode
                  ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
                  : 'border-zinc-200/90 bg-white/95 text-zinc-800'
              }`}
            >
          <div className="mb-1.5 flex items-center justify-between px-2 pt-0.5">
            <span className="text-xs font-semibold">{t.pinnableTools.title}</span>
            <span
              className={`text-[11px] font-medium tabular-nums ${
                darkMode ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              {format(t.pinnableTools.pinnedCounter, {
                count: visiblePinnedTools.length,
                max: maxPinned,
              })}
            </span>
          </div>

          <div className="max-h-72 space-y-1 overflow-x-hidden overflow-y-auto pr-0.5">
            {PINNABLE_TOOLS.map((def) => {
              const meta = pinnableMeta[def.id];
              const Icon = meta.Icon;
              const isPinned = pinnedTools.includes(def.id);
              const pinDisabled = !isPinned && atPinLimit;
              return (
                <div
                  key={def.id}
                  className={`flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 transition-colors ${
                    meta.active
                      ? darkMode
                        ? 'bg-blue-500/15 text-blue-300'
                        : 'bg-blue-50 text-blue-700'
                      : darkMode
                        ? 'hover:bg-zinc-800/80'
                        : 'hover:bg-zinc-100/80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      meta.onToggle();
                      if (def.id !== 'stamps' && def.id !== 'a4-frame') {
                        closePopover();
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium leading-tight">{meta.label}</div>
                      <div
                        className={`truncate text-[11px] ${
                          darkMode ? 'text-zinc-400' : 'text-zinc-500'
                        }`}
                      >
                        {meta.desc}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={pinDisabled}
                    title={
                      pinDisabled
                        ? t.pinnableTools.limitReached
                        : isPinned
                          ? t.pinnableTools.unpin
                          : t.pinnableTools.pin
                    }
                    aria-label={isPinned ? t.pinnableTools.unpin : t.pinnableTools.pin}
                    aria-pressed={isPinned}
                    onClick={() => togglePinTool(def.id, maxPinned)}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      pinDisabled
                        ? 'cursor-not-allowed opacity-35'
                        : isPinned
                          ? darkMode
                            ? 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'
                            : 'bg-blue-100 text-blue-600 hover:bg-blue-200/80'
                          : darkMode
                            ? 'text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100'
                            : 'text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700'
                    }`}
                  >
                    {isPinned ? (
                      <Pin className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <PinOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
          )}
        </div>
      )}

      {confirmClearOpen && (
        <div
          role="dialog"
          data-dismiss-on-canvas-click="true"
          aria-label={t.clearConfirm.title}
          className={`absolute bottom-14 end-0 z-40 w-60 rounded-2xl border p-3.5 shadow-xl backdrop-blur-xl ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
              : 'border-zinc-200/90 bg-white/95 text-zinc-800'
          }`}
        >
          <p className="text-sm font-semibold">{t.clearConfirm.title}</p>
          <p
            className={`mt-1 text-xs leading-relaxed ${
              darkMode ? 'text-zinc-400' : 'text-zinc-500'
            }`}
          >
            {t.clearConfirm.description}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmClearOpen(false)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                darkMode
                  ? 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                  : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
              }`}
            >
              {t.clearConfirm.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                clearBoard();
                setConfirmClearOpen(false);
              }}
              className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-700"
            >
              {t.clearConfirm.confirm}
            </button>
          </div>
        </div>
      )}

      <nav
        ref={navRef}
        aria-label={t.aria.toolbar}
        className={`flex max-w-[calc(100vw-1rem)] flex-nowrap items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-2xl border px-1.5 py-1 shadow-lg backdrop-blur-xl transition-colors sm:gap-1 sm:px-2 ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/90 text-zinc-100'
            : 'border-zinc-200/90 bg-white/92 text-zinc-800'
        }`}
      >
        {/* Select / Move / Resize */}
        <button
          type="button"
          title={t.tools.select}
          aria-label={t.tools.select}
          aria-pressed={activeTool === 'select'}
          onClick={() => {
            setConfirmClearOpen(false);
            selectTool('select');
          }}
          className={`${iconBtnBase} ${activeTool === 'select' ? activeBtn : inactiveBtn}`}
        >
          <MousePointer2 className="h-[18px] w-[18px]" />
        </button>

        {/* 3 Pen Slots + 1 Highlighter Slot */}
        {PEN_SLOT_IDS.map((slotId, index) => {
          const slot = inkSlots[slotId];
          const isActive = activeTool === slotId;
          const isPopoverOpen = openPopover === slotId;
          const label = slotLabel(slotId, index);

          return (
            <div key={slotId} className="relative shrink-0">

              <button
                ref={(el) => {
                  anchorRefs.current[slotId] = el;
                }}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={isActive}
                aria-expanded={isPopoverOpen}
                onClick={() => {
                  setConfirmClearOpen(false);
                  selectTool(slotId);
                }}
                className={`${iconBtnBase} ${
                  isActive
                    ? `${
                        darkMode ? 'bg-zinc-800/90' : 'bg-zinc-100/95'
                      } -translate-y-1 shadow-sm ring-1 ${
                        darkMode ? 'ring-zinc-600' : 'ring-zinc-300'
                      }`
                    : inactiveBtn
                }`}
              >
                <PenMarkerIcon slot={slot} active={isActive} darkMode={darkMode} />
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 h-0.5 w-4 rounded-full transition-opacity"
                  style={{
                    backgroundColor: slot.color,
                    opacity: isActive ? 1 : 0,
                  }}
                />
              </button>
            </div>
          );
        })}

        {/* Dual-Mode Eraser */}
        <div className="relative shrink-0">
          <button
            ref={(el) => {
              anchorRefs.current.eraser = el;
            }}
            type="button"
            title={t.tools.eraser}
            aria-label={t.tools.eraser}
            aria-pressed={activeTool === 'eraser'}
            aria-expanded={isEraserPopoverOpen}
            onClick={() => {
              setConfirmClearOpen(false);
              selectTool('eraser');
            }}
            className={`${iconBtnBase} ${activeTool === 'eraser' ? activeBtn : inactiveBtn}`}
          >
            <Eraser className="h-[19px] w-[19px]" />
            {eraserMode === 'area' && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 bottom-1.5 h-1.5 w-1.5 rounded-full bg-blue-500"
              />
            )}
          </button>
        </div>

        {/* Sticky Note */}
        <button
          type="button"
          title={t.tools.stickyNote}
          aria-label={t.tools.stickyNote}
          aria-pressed={activeTool === 'sticky-note'}
          onClick={() => {
            setConfirmClearOpen(false);
            selectTool('sticky-note');
          }}
          className={`${iconBtnBase} ${activeTool === 'sticky-note' ? activeBtn : inactiveBtn}`}
        >
          <StickyNote className="h-[18px] w-[18px]" />
        </button>

        {/* Canvas Text */}
        <button
          type="button"
          title={t.tools.text}
          aria-label={t.tools.text}
          aria-pressed={activeTool === 'text'}
          onClick={() => {
            setConfirmClearOpen(false);
            selectTool('text');
          }}
          className={`${iconBtnBase} ${activeTool === 'text' ? activeBtn : inactiveBtn}`}
        >
          <Type className="h-[18px] w-[18px]" />
        </button>

        {/* Shapes */}
        <div className="relative shrink-0">
          <button
            ref={(el) => {
              anchorRefs.current.shape = el;
            }}
            type="button"
            title={t.tools.shape}
            aria-label={t.tools.shape}
            aria-pressed={activeTool === 'shape'}
            aria-expanded={isShapePopoverOpen}
            onClick={() => {
              setConfirmClearOpen(false);
              selectTool('shape');
            }}
            className={`${iconBtnBase} ${activeTool === 'shape' ? activeBtn : inactiveBtn}`}
          >
            <ActiveShapeIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Insert Image */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              void insertImageFile(file);
            }
          }}
        />
        <button
          type="button"
          title={t.tools.insertImage}
          aria-label={t.tools.insertImage}
          onClick={() => {
            setConfirmClearOpen(false);
            closePopover();
            fileInputRef.current?.click();
          }}
          className={`${iconBtnBase} ${inactiveBtn}`}
        >
          <ImagePlus className="h-[18px] w-[18px]" />
        </button>

        {/* Pinned Optional Tools (e.g. Ruler) */}
        {visiblePinnedTools.map((toolId) => {
          const meta = pinnableMeta[toolId];
          if (!meta) return null;
          const Icon = meta.Icon;
          return (
            <button
              key={toolId}
              ref={(el) => {
                anchorRefs.current[toolId] = el;
              }}
              type="button"
              title={meta.label}
              aria-label={meta.label}
              aria-pressed={meta.active}
              onClick={() => {
                setConfirmClearOpen(false);
                if (toolId !== 'stamps' && toolId !== 'a4-frame') {
                  closePopover();
                }
                meta.onToggle();
              }}
              className={`${iconBtnBase} ${meta.active ? activeBtn : inactiveBtn}`}
            >
              <Icon className="h-[18px] w-[18px]" />
            </button>
          );
        })}

        {/* More Tools Tray (+ button with Pin toggles) */}
        <div className="relative shrink-0">
          <button
            ref={(el) => {
              anchorRefs.current['more-tools'] = el;
            }}
            type="button"
            title={t.tools.moreTools}
            aria-label={t.tools.moreTools}
            aria-expanded={isMoreToolsOpen}
            onClick={() => {
              setConfirmClearOpen(false);
              togglePopover('more-tools');
            }}
            className={`${iconBtnBase} ${isMoreToolsOpen ? activeBtn : inactiveBtn}`}
          >
            <Plus className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Pan / Hand Tool */}
        <button
          type="button"
          title={t.tools.pan}
          aria-label={t.tools.pan}
          aria-pressed={activeTool === 'pan'}
          onClick={() => {
            setConfirmClearOpen(false);
            selectTool('pan');
          }}
          className={`${iconBtnBase} ${activeTool === 'pan' ? activeBtn : inactiveBtn}`}
        >
          <Hand className="h-[19px] w-[19px]" />
        </button>

        {/* Divider */}
        <div
          className={`mx-1 h-6 w-px ${darkMode ? 'bg-zinc-700/80' : 'bg-zinc-200'}`}
          aria-hidden="true"
        />

        {/* Undo */}
        <button
          type="button"
          title={t.tools.undo}
          aria-label={t.tools.undo}
          disabled={!canUndo}
          onClick={() => {
            setConfirmClearOpen(false);
            undo();
          }}
          className={`${iconBtnBase} ${canUndo ? inactiveBtn : 'cursor-not-allowed opacity-35'}`}
        >
          <Undo2 className="h-[19px] w-[19px]" />
        </button>

        {/* Redo */}
        <button
          type="button"
          title={t.tools.redo}
          aria-label={t.tools.redo}
          disabled={!canRedo}
          onClick={() => {
            setConfirmClearOpen(false);
            redo();
          }}
          className={`${iconBtnBase} ${canRedo ? inactiveBtn : 'cursor-not-allowed opacity-35'}`}
        >
          <Redo2 className="h-[19px] w-[19px]" />
        </button>

        {/* Clear Board with inline confirmation popover */}
        <div className="relative shrink-0">
          <button
            type="button"
            title={t.tools.clearBoard}
            aria-label={t.tools.clearBoard}
            disabled={!hasElements}
            onClick={() => {
              closePopover();
              setConfirmClearOpen((prev) => !prev);
            }}
            className={`${iconBtnBase} ${
              hasElements
                ? darkMode
                  ? 'text-zinc-300 hover:bg-red-500/15 hover:text-red-400 active:scale-95'
                  : 'text-zinc-600 hover:bg-red-50 hover:text-red-600 active:scale-95'
                : 'cursor-not-allowed opacity-35'
            }`}
          >
            <Trash2 className="h-[19px] w-[19px]" />
          </button>
        </div>
      </nav>
    </div>
  );
}
