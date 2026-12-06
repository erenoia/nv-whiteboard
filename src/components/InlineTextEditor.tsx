import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CANVAS_SYSTEM_FONT_FAMILY,
  computeTextBounds,
  getStickyNoteFontSize,
  resolveThemeColor,
  STICKY_PADDING,
  worldToScreen,
  type StickyNoteElement,
  type TextElement,
} from '../engine';
import { useTranslation } from '../i18n';
import { registerInlineTextCommitter, useWhiteboardStore } from '../store/whiteboardStore';
import { processSuperscriptInputChange } from '../utils/mathFormat';

export function InlineTextEditor() {
  const { t } = useTranslation();
  const editingElementId = useWhiteboardStore((s) => s.editingElementId);
  const elements = useWhiteboardStore((s) => s.elements);
  const camera = useWhiteboardStore((s) => s.camera);
  const theme = useWhiteboardStore((s) => s.theme);
  const updateElements = useWhiteboardStore((s) => s.updateElements);
  const eraseElements = useWhiteboardStore((s) => s.eraseElements);
  const setEditingElementId = useWhiteboardStore((s) => s.setEditingElementId);
  const setCamera = useWhiteboardStore((s) => s.setCamera);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [draftText, setDraftText] = useState('');
  const [supMode, setSupMode] = useState(false);
  const latestDraftRef = useRef('');
  const latestElementIdRef = useRef<string | null>(null);
  const committedRef = useRef(false);

  const element = editingElementId
    ? elements.find(
        (el): el is StickyNoteElement | TextElement =>
          el.id === editingElementId && (el.type === 'sticky-note' || el.type === 'text')
      )
    : undefined;

  const commitDraftForId = useCallback(
    (targetId: string, textToCommit: string) => {
      if (committedRef.current) return;
      committedRef.current = true;

      const latestElements = useWhiteboardStore.getState().elements;
      const target = latestElements.find((e) => e.id === targetId);
      if (!target) return;

      if (target.type === 'text') {
        if (textToCommit.trim().length === 0) {
          eraseElements(new Set([target.id]));
        } else if (textToCommit !== target.text) {
          const measured = computeTextBounds(
            target.x,
            target.y,
            target.width,
            textToCommit,
            target.fontSize
          );
          updateElements([
            {
              ...target,
              text: textToCommit,
              height: measured.height,
              bounds: measured.bounds,
            },
          ]);
        }
      } else if (target.type === 'sticky-note') {
        if (textToCommit !== target.text) {
          updateElements([
            {
              ...target,
              text: textToCommit,
            },
          ]);
        }
      }
    },
    [eraseElements, updateElements]
  );

  useEffect(() => {
    if (!element) return;
    committedRef.current = false;
    setSupMode(false);
    latestElementIdRef.current = element.id;
    latestDraftRef.current = element.text;
    setDraftText(element.text);

    const timer = window.setTimeout(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        const len = ta.value.length;
        ta.setSelectionRange(len, len);
      }
    }, 10);

    const activeId = element.id;
    registerInlineTextCommitter(() => {
      commitDraftForId(activeId, latestDraftRef.current);
    });
    return () => {
      window.clearTimeout(timer);
      registerInlineTextCommitter(null);
      // Commit on unmount / outside canvas pointerdown before blur can be skipped
      commitDraftForId(activeId, latestDraftRef.current);
    };
  }, [element?.id, commitDraftForId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android virtual keyboard anchoring via visualViewport
  useEffect(() => {
    if (!element) return;
    const vv = window.visualViewport;
    if (!vv) return;

    const ensureVisibleAboveKeyboard = () => {
      const cam = useWhiteboardStore.getState().camera;
      const [, screenTop] = worldToScreen(element.x, element.y, cam);
      const screenHeight = element.height * cam.zoom;
      const bottom = screenTop + screenHeight;
      const safeLimit = vv.height - 20;

      if (bottom > safeLimit) {
        const shiftY = bottom - safeLimit;
        setCamera({
          ...cam,
          y: cam.y - shiftY,
        });
      }
    };

    vv.addEventListener('resize', ensureVisibleAboveKeyboard);
    return () => vv.removeEventListener('resize', ensureVisibleAboveKeyboard);
  }, [element, setCamera]);

  if (!element) return null;

  const commitAndClose = () => {
    if (latestElementIdRef.current) {
      commitDraftForId(latestElementIdRef.current, latestDraftRef.current);
    }
    setEditingElementId(null);
  };

  const [sx, sy] = worldToScreen(element.x, element.y, camera);
  const isSticky = element.type === 'sticky-note';
  const fontSizeWorld = isSticky
    ? getStickyNoteFontSize(element.width, element.height)
    : element.fontSize;
  const padScreen = isSticky ? STICKY_PADDING * camera.zoom : 0;
  const screenW = element.width * camera.zoom;
  const screenH = element.height * camera.zoom;

  const liveMeasuredHeight = !isSticky
    ? computeTextBounds(element.x, element.y, element.width, draftText, element.fontSize)
        .height * camera.zoom
    : screenH;

  return (
    <textarea
      ref={textareaRef}
      dir="auto"
      value={draftText}
      placeholder={isSticky ? t.selection.notePlaceholder : t.selection.textPlaceholder}
      onChange={(e) => {
        const el = e.target;
        const processed = processSuperscriptInputChange({
          prevValue: latestDraftRef.current,
          nextValue: el.value,
          selectionStart: el.selectionStart,
          supMode,
        });
        const nextVal = processed.value;
        latestDraftRef.current = nextVal;
        setDraftText(nextVal);
        setSupMode(processed.nextSupMode);
        if (processed.nextCursor !== null) {
          const posCursor = processed.nextCursor;
          requestAnimationFrame(() => textareaRef.current?.setSelectionRange(posCursor, posCursor));
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={commitAndClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          commitAndClose();
        }
      }}
      style={{
        position: 'fixed',
        left: sx + padScreen,
        top: sy + padScreen,
        width: Math.max(40, screenW - padScreen * 2),
        height: isSticky
          ? Math.max(30, screenH - padScreen * 2)
          : Math.max(fontSizeWorld * camera.zoom * 1.6, liveMeasuredHeight + 16),
        fontSize: `${fontSizeWorld * camera.zoom}px`,
        lineHeight: 1.32,
        fontFamily: CANVAS_SYSTEM_FONT_FAMILY,
        color: isSticky ? '#1F2937' : resolveThemeColor(element.color, theme === 'dark'),
        backgroundColor: 'transparent',
        resize: 'none',
        overflow: isSticky ? 'auto' : 'hidden',
        outline: isSticky ? 'none' : '1.5px dashed rgba(37, 99, 235, 0.55)',
        borderRadius: isSticky ? 0 : 4,
        padding: 0,
        margin: 0,
        border: 'none',
        zIndex: 35,
      }}
    />
  );
}
