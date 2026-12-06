import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BringToFront,
  Check,
  Copy,
  FlipHorizontal2,
  Lock,
  PaintBucket,
  RotateCw,
  SendToBack,
  Trash2,
  Unlock,
  Wand2,
} from 'lucide-react';
import {
  computeFrameBounds,
  computeShapeBounds,
  computeStampBounds,
  computeTextBounds,
  SHAPE_COLOR_OPTIONS,
  SHAPE_WIDTH_OPTIONS,
  STICKY_NOTE_COLORS,
  TEXT_COLOR_OPTIONS,
  TEXT_SIZE_PRESETS,
  worldToScreen,
  type FormulaElement,
  type FrameElement,
  type FrameOrientation,
  type ShapeElement,
  type StampElement,
  type StickyNoteElement,
  type TextElement,
} from '../engine';
import { computeUnionBounds } from '../engine/tools/selectTool';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

export function SelectionContextBar() {
  const { t } = useTranslation();
  const barRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(380);
  const [frameTitleDraft, setFrameTitleDraft] = useState('');
  const elements = useWhiteboardStore((s) => s.elements);
  const selectedIds = useWhiteboardStore((s) => s.selectedIds);
  const editingElementId = useWhiteboardStore((s) => s.editingElementId);
  const camera = useWhiteboardStore((s) => s.camera);
  const theme = useWhiteboardStore((s) => s.theme);

  const duplicateSelected = useWhiteboardStore((s) => s.duplicateSelected);
  const toggleLockSelected = useWhiteboardStore((s) => s.toggleLockSelected);
  const bringSelectedToFront = useWhiteboardStore((s) => s.bringSelectedToFront);
  const sendSelectedToBack = useWhiteboardStore((s) => s.sendSelectedToBack);
  const deleteSelected = useWhiteboardStore((s) => s.deleteSelected);
  const updateElements = useWhiteboardStore((s) => s.updateElements);
  const alignSelectedHandwriting = useWhiteboardStore((s) => s.alignSelectedHandwriting);

  const selectionKey = selectedIds.join(',');
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const measured = Math.round(el.getBoundingClientRect().width);
    if (measured > 0 && Math.abs(measured - barWidth) > 2) {
      setBarWidth(measured);
    }
  }, [selectionKey, editingElementId, barWidth]);

  useEffect(() => {
    if (selectedIds.length === 1) {
      const f = elements.find((e) => e.id === selectedIds[0] && e.type === 'frame');
      if (f && f.type === 'frame') {
        setFrameTitleDraft(f.title);
      }
    }
  }, [selectedIds, elements]);

  if (selectedIds.length === 0 || editingElementId !== null) return null;

  const selectedSet = new Set(selectedIds);
  const selected = elements.filter((el) => selectedSet.has(el.id));
  if (selected.length === 0) return null;

  const union = computeUnionBounds(selected);
  if (!union) return null;

  const [sx1, sy1] = worldToScreen(union[0], union[1], camera);
  const [sx2, sy2] = worldToScreen(union[2], union[3], camera);
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  // Hide contextual bar when the selected element(s) are panned completely off-screen
  if (sx2 < 0 || sx1 > vw || sy2 < 0 || sy1 > vh) return null;

  const centerX = (sx1 + sx2) / 2;
  const halfW = Math.min(vw - 16, barWidth) / 2 + 8;
  const clampedX = Math.max(halfW, Math.min(vw - halfW, centerX));
  const barTop = Math.max(64, Math.min(vh - 140, sy1 - 54));

  const darkMode = theme === 'dark';
  const allLocked = selected.every((e) => Boolean(e.locked));
  const hasUnlocked = selected.some((e) => !e.locked);

  const onlyStickyNotes =
    hasUnlocked && selected.every((e): e is StickyNoteElement => e.type === 'sticky-note');
  const onlyText = hasUnlocked && selected.every((e): e is TextElement => e.type === 'text');
  const onlyShapes = hasUnlocked && selected.every((e): e is ShapeElement => e.type === 'shape');
  const onlyStamps = hasUnlocked && selected.every((e): e is StampElement => e.type === 'stamp');
  const onlyFormulas =
    hasUnlocked && selected.every((e): e is FormulaElement => e.type === 'formula');
  const onlySingleFrame =
    hasUnlocked && selected.length === 1 && selected[0].type === 'frame';
  const unlockedInkStrokesCount = selected.filter(
    (e) => e.type === 'stroke' && !e.locked
  ).length;
  const canAlignHandwriting = unlockedInkStrokesCount >= 2;

  const hasNonFrameSelection = selected.some((e) => e.type !== 'frame' && e.type !== 'eraser');
  const zScopeIds = (
    hasNonFrameSelection
      ? elements.filter((e) => e.type !== 'frame' && e.type !== 'eraser')
      : elements.filter((e) => e.type === 'frame')
  ).map((e) => e.id);
  const zSelectedIds = zScopeIds.filter((id) => selectedSet.has(id));
  const canBringToFront =
    zSelectedIds.length > 0 &&
    zScopeIds.length > zSelectedIds.length &&
    zScopeIds.slice(-zSelectedIds.length).some((id, idx) => id !== zSelectedIds[idx]);
  const canSendToBack =
    zSelectedIds.length > 0 &&
    zScopeIds.length > zSelectedIds.length &&
    zScopeIds.slice(0, zSelectedIds.length).some((id, idx) => id !== zSelectedIds[idx]);

  const activeStickyColor = onlyStickyNotes ? selected[0].color.toUpperCase() : null;
  const activeTextColor = onlyText ? selected[0].color.toUpperCase() : null;
  const activeFontSize = onlyText ? selected[0].fontSize : null;
  const activeShapeColor = onlyShapes ? selected[0].strokeColor.toUpperCase() : null;
  const activeShapeWidth = onlyShapes ? selected[0].strokeWidth : null;
  const activeStampColor = onlyStamps ? selected[0].color.toUpperCase() : null;
  const activeStampWidth = onlyStamps ? selected[0].strokeWidth : null;
  const activeFormulaColor = onlyFormulas ? selected[0].color.toUpperCase() : null;
  const hasFillableShape =
    onlyShapes &&
    selected.some((s) => s.shape === 'rect' || s.shape === 'ellipse' || s.shape === 'triangle');
  const activeFillEnabled =
    hasFillableShape &&
    selected.every((s) =>
      s.shape === 'rect' || s.shape === 'ellipse' || s.shape === 'triangle'
        ? Boolean(s.fillEnabled)
        : true
    );

  const btnClass = `flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
    darkMode
      ? 'text-zinc-200 hover:bg-zinc-800 hover:text-white'
      : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
  }`;

  return (
    <div
      ref={barRef}
      style={{ left: clampedX, top: barTop }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto fixed z-20 flex max-w-[calc(100vw-16px)] -translate-x-1/2 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-2xl border px-2 py-1.5 shadow-xl backdrop-blur-xl ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
          : 'border-zinc-200/90 bg-white/95 text-zinc-800'
      }`}
    >
      {/* 5-color strip for Sticky Notes */}
      {onlyStickyNotes && (
        <>
          <div className="flex items-center gap-1 px-1">
            {STICKY_NOTE_COLORS.map((preset) => {
              const isSelected = preset.hex.toUpperCase() === activeStickyColor;
              const label = t.selection.stickyColors[preset.key];
              return (
                <button
                  key={preset.key}
                  type="button"
                  title={label}
                  aria-label={label}
                  onClick={() => {
                    const updated = selected
                      .filter((n) => !n.locked)
                      .map((n) => ({ ...n, color: preset.hex }));
                    updateElements(updated);
                  }}
                  className={`flex h-5 w-5 items-center justify-center rounded-full border border-black/15 transition-transform hover:scale-110 ${
                    isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''
                  }`}
                  style={{ backgroundColor: preset.hex }}
                >
                  {isSelected && <Check className="h-3 w-3 stroke-[2.75] text-zinc-900" />}
                </button>
              );
            })}
          </div>
          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* S / M / L size & color controls for Text */}
      {onlyText && (
        <>
          <div className="flex items-center gap-0.5 px-0.5">
            {(['s', 'm', 'l'] as const).map((presetKey) => {
              const targetSize = TEXT_SIZE_PRESETS[presetKey];
              const active =
                activeFontSize !== null && Math.abs(activeFontSize - targetSize) <= 2;
              const label =
                presetKey === 's'
                  ? t.selection.fontSizeS
                  : presetKey === 'm'
                    ? t.selection.fontSizeM
                    : t.selection.fontSizeL;
              return (
                <button
                  key={presetKey}
                  type="button"
                  onClick={() => {
                    const updated = selected
                      .filter((tEl) => !tEl.locked)
                      .map((tEl) => {
                        const measured = computeTextBounds(
                          tEl.x,
                          tEl.y,
                          tEl.width,
                          tEl.text,
                          targetSize
                        );
                        return {
                          ...tEl,
                          fontSize: targetSize,
                          height: measured.height,
                          bounds: measured.bounds,
                        };
                      });
                    updateElements(updated);
                  }}
                  className={`flex h-7 min-w-[26px] items-center justify-center rounded-lg px-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : darkMode
                        ? 'text-zinc-300 hover:bg-zinc-800'
                        : 'text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 px-1">
            {TEXT_COLOR_OPTIONS.map((hex) => {
              const isSelected = hex.toUpperCase() === activeTextColor;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex}
                  onClick={() => {
                    const updated = selected
                      .filter((tEl) => !tEl.locked)
                      .map((tEl) => ({ ...tEl, color: hex }));
                    updateElements(updated);
                  }}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    hex === '#FFFFFF' ? 'border-zinc-300' : 'border-black/15'
                  } ${isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>

          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* Stroke width, color & soft fill controls for Shapes */}
      {onlyShapes && (
        <>
          <div className="flex items-center gap-0.5 px-0.5">
            {SHAPE_WIDTH_OPTIONS.map((w) => {
              const active = activeShapeWidth === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    const updated = selected
                      .filter((sEl) => !sEl.locked)
                      .map((sEl) => {
                        const next = { ...sEl, strokeWidth: w };
                        next.bounds = computeShapeBounds(next);
                        return next;
                      });
                    updateElements(updated);
                  }}
                  className={`flex h-7 min-w-[26px] items-center justify-center rounded-lg px-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : darkMode
                        ? 'text-zinc-300 hover:bg-zinc-800'
                        : 'text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  {w}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 px-1">
            {SHAPE_COLOR_OPTIONS.map((hex) => {
              const isSelected = hex.toUpperCase() === activeShapeColor;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex}
                  onClick={() => {
                    const updated = selected
                      .filter((sEl) => !sEl.locked)
                      .map((sEl) => ({ ...sEl, strokeColor: hex }));
                    updateElements(updated);
                  }}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    hex === '#FFFFFF' ? 'border-zinc-300' : 'border-black/15'
                  } ${isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>

          {hasFillableShape && (
            <button
              type="button"
              title={t.shapes.softFill}
              aria-label={t.shapes.softFill}
              aria-pressed={activeFillEnabled}
              onClick={() => {
                const nextFill = !activeFillEnabled;
                const updated = selected
                  .filter((sEl) => !sEl.locked)
                  .map((sEl) =>
                    sEl.shape === 'rect' || sEl.shape === 'ellipse' || sEl.shape === 'triangle'
                      ? { ...sEl, fillEnabled: nextFill }
                      : sEl
                  );
                updateElements(updated);
              }}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                activeFillEnabled
                  ? 'bg-blue-600 text-white'
                  : darkMode
                    ? 'text-zinc-300 hover:bg-zinc-800'
                    : 'text-zinc-600 hover:bg-zinc-100'
              }`}
            >
              <PaintBucket className="h-3.5 w-3.5" />
            </button>
          )}

          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* Stroke width, color, rotate & flip controls for Stamps */}
      {onlyStamps && (
        <>
          <div className="flex items-center gap-0.5 px-0.5">
            {SHAPE_WIDTH_OPTIONS.map((w) => {
              const active = activeStampWidth === w;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    const updated = selected
                      .filter((st) => !st.locked)
                      .map((st) => {
                        const next = { ...st, strokeWidth: w };
                        next.bounds = computeStampBounds(next);
                        return next;
                      });
                    updateElements(updated);
                  }}
                  className={`flex h-7 min-w-[26px] items-center justify-center rounded-lg px-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : darkMode
                        ? 'text-zinc-300 hover:bg-zinc-800'
                        : 'text-zinc-600 hover:bg-zinc-100'
                  }`}
                >
                  {w}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 px-1">
            {SHAPE_COLOR_OPTIONS.map((hex) => {
              const isSelected = hex.toUpperCase() === activeStampColor;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex}
                  onClick={() => {
                    const updated = selected
                      .filter((st) => !st.locked)
                      .map((st) => ({ ...st, color: hex }));
                    updateElements(updated);
                  }}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    hex === '#FFFFFF' ? 'border-zinc-300' : 'border-black/15'
                  } ${isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>

          <button
            type="button"
            title={t.selection.rotate90}
            aria-label={t.selection.rotate90}
            onClick={() => {
              const updated = selected
                .filter((st) => !st.locked)
                .map((st) => {
                  const next = { ...st, rotation: (st.rotation + 90) % 360 };
                  next.bounds = computeStampBounds(next);
                  return next;
                });
              updateElements(updated);
            }}
            className={btnClass}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            title={t.selection.flipH}
            aria-label={t.selection.flipH}
            onClick={() => {
              const updated = selected
                .filter((st) => !st.locked)
                .map((st) => ({ ...st, flipX: !st.flipX }));
              updateElements(updated);
            }}
            className={btnClass}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
          </button>

          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* Color swatches for Formulas */}
      {onlyFormulas && (
        <>
          <div className="flex items-center gap-1 px-1">
            {SHAPE_COLOR_OPTIONS.map((hex) => {
              const isSelected = hex.toUpperCase() === activeFormulaColor;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={hex}
                  onClick={() => {
                    const updated = selected
                      .filter((fEl) => !fEl.locked)
                      .map((fEl) => ({ ...fEl, color: hex }));
                    updateElements(updated);
                  }}
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                    hex === '#FFFFFF' ? 'border-zinc-300' : 'border-black/15'
                  } ${isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* Page Title & Orientation Flip for A4 Frame */}
      {onlySingleFrame && (
        <>
          <input
            type="text"
            value={frameTitleDraft}
            placeholder={t.selection.frameTitlePlaceholder}
            onChange={(e) => setFrameTitleDraft(e.target.value)}
            onBlur={() => {
              const f = selected[0] as FrameElement;
              if (frameTitleDraft !== f.title) {
                updateElements([{ ...f, title: frameTitleDraft }]);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                const f = selected[0] as FrameElement;
                setFrameTitleDraft(f.title);
                e.currentTarget.blur();
              }
            }}
            className={`h-7 w-28 rounded-lg border px-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800 text-zinc-100 placeholder:text-zinc-500'
                : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
            }`}
          />
          <button
            type="button"
            title={t.selection.flipOrientation}
            aria-label={t.selection.flipOrientation}
            onClick={() => {
              const f = selected[0] as FrameElement;
              const nextOrientation: FrameOrientation =
                f.orientation === 'portrait' ? 'landscape' : 'portrait';
              const nextW = f.height;
              const nextH = f.width;
              updateElements([
                {
                  ...f,
                  orientation: nextOrientation,
                  width: nextW,
                  height: nextH,
                  bounds: computeFrameBounds(f.x, f.y, nextW, nextH),
                },
              ]);
            }}
            className={btnClass}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* Optional Handwriting Mean-Slant Alignment */}
      {canAlignHandwriting && (
        <>
          <button
            type="button"
            title={t.selection.alignHandwriting}
            aria-label={t.selection.alignHandwriting}
            onClick={alignSelectedHandwriting}
            className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
              darkMode
                ? 'text-blue-300 hover:bg-zinc-800'
                : 'text-blue-600 hover:bg-blue-50'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.selection.alignHandwriting}</span>
          </button>
          <div
            className={`mx-0.5 h-5 w-px ${darkMode ? 'bg-zinc-700' : 'bg-zinc-200'}`}
            aria-hidden="true"
          />
        </>
      )}

      {/* Bring to Front / Send to Back */}
      <button
        type="button"
        title={t.selection.bringToFront}
        aria-label={t.selection.bringToFront}
        disabled={!canBringToFront}
        onClick={bringSelectedToFront}
        className={`${btnClass} disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent`}
      >
        <BringToFront className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        title={t.selection.sendToBack}
        aria-label={t.selection.sendToBack}
        disabled={!canSendToBack}
        onClick={sendSelectedToBack}
        className={`${btnClass} disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent`}
      >
        <SendToBack className="h-3.5 w-3.5" />
      </button>

      {/* Duplicate */}
      <button
        type="button"
        title={t.selection.duplicate}
        aria-label={t.selection.duplicate}
        onClick={duplicateSelected}
        className={btnClass}
      >
        <Copy className="h-4 w-4" />
      </button>

      {/* Lock / Unlock */}
      <button
        type="button"
        title={allLocked ? t.selection.unlock : t.selection.lock}
        aria-label={allLocked ? t.selection.unlock : t.selection.lock}
        onClick={toggleLockSelected}
        className={`${btnClass} ${allLocked ? 'text-amber-500' : ''}`}
      >
        {allLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
      </button>

      {/* Delete */}
      <button
        type="button"
        title={t.selection.delete}
        aria-label={t.selection.delete}
        onClick={deleteSelected}
        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
          darkMode
            ? 'text-zinc-200 hover:bg-red-500/20 hover:text-red-400'
            : 'text-zinc-700 hover:bg-red-50 hover:text-red-600'
        }`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
