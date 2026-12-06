import { create } from 'zustand';
import { computeUnionBounds } from '../engine/tools/selectTool';
import { formatMathForBoard, parseAiSolutionBlocks } from '../utils/mathFormat';
import {
  alignHandwritingStrokes,
  clamp,
  clearAllEngineCaches,
  computeChecklistBounds,
  computeChecklistHeight,
  computeFormulaBounds,
  computeFrameBounds,
  computeGraphBounds,
  computeImageBounds,
  computeTextBounds,
  createElementId,
  DEFAULT_CHECKLIST_WIDTH,
  DEFAULT_TEXT_WIDTH,
  elementRegistry,
  exportBoardRegionWebPBlob,
  getA4Dimensions,
  HIGHLIGHTER_PASS_ALPHA,
  measureFormulaBox,
  PROTRACTOR_DEFAULT_RADIUS_PX,
  quantizeCoord,
  renderBoardThumbnailWebP,
  resolveBoardInsertFontSize,
  resolveBoundConnectors,
  screenToWorld,
  type Bounds,
  type CameraState,
  type CanvasBackground,
  type CanvasElement,
  type ChecklistElement,
  type EraserMode,
  type FormulaElement,
  type FrameElement,
  type FrameOrientation,
  type GraphCurveSpec,
  type GraphElement,
  type ImageElement,
  type InkSlotConfig,
  type InkSlotId,
  type Point2D,
  type PopoverTarget,
  type ProtractorState,
  type RulerState,
  type ShapeKind,
  type StampId,
  type StrokeElement,
  type TextElement,
  type ThemeMode,
  type ToolId,
} from '../engine';
import {
  loadPinnedTools,
  savePinnedTools,
  type PinnableToolId,
} from '../constants/pinnableTools';
import { importImageFileToAsset } from '../storage/imageAssets';
import { closeActivePdf, renderPdfPageToWebPAsset } from '../storage/pdfLoader';
import {
  cleanupOrphanedAssets,
  createBoardRecord,
  deleteBoardRecord,
  duplicateBoardRecord,
  getBoard,
  listBoards,
  renameBoardRecord,
  saveBoard,
  type BoardRecord,
  type SyncStatus,
} from '../storage/boardDb';
import type { DecodedBoardArchive } from '../storage/compression';
import { importScannedBoardFiles } from '../storage/folderScanner';
import {
  DriveAuthError,
  fetchServerAuthToken,
  getValidAccessToken,
  loadDriveSessionMeta,
  signOutGoogleDrive,
  startGoogleDriveLogin,
  type DriveUserProfile,
} from '../sync/googleDrive';
import { syncWithGoogleDrive } from '../sync/syncManager';

const INK_SLOTS_STORAGE_KEY = 'erenoia-whiteboard:ink-slots:v1';
const PREFS_STORAGE_KEY = 'erenoia-whiteboard:prefs:v1';
const AI_CONFIG_STORAGE_KEY = 'erenoia-whiteboard:ai-config:v1';
const AI_SUBJECT_STORAGE_KEY = 'erenoia-whiteboard:ai-subject:v1';
const PROMPT_DISMISSED_SESSION_KEY = 'erenoia-whiteboard:drive-prompt-dismissed:v1';
const MAX_HISTORY = 100;
const AUTO_SAVE_DEBOUNCE_MS = 1000;
const SYNC_RETRY_DELAY_MS = 15000;

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
export const MIN_ERASER_SIZE = 8;
export const MAX_ERASER_SIZE = 80;

export type DriveAuthStatus = 'signed_out' | 'signed_in' | 'expired';

export type HistoryPatch =
  | { kind: 'add'; element: CanvasElement }
  | { kind: 'add-many'; elements: CanvasElement[] }
  | { kind: 'remove'; removed: { index: number; element: CanvasElement }[] }
  | { kind: 'update'; before: CanvasElement[]; after: CanvasElement[] }
  | { kind: 'reorder'; beforeIds: string[]; afterIds: string[] }
  | { kind: 'clear'; previous: CanvasElement[] };

function reorderElementsByIds(
  elements: readonly CanvasElement[],
  orderedIds: readonly string[]
): CanvasElement[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const result: CanvasElement[] = [];
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item) {
      result.push(item);
      byId.delete(id);
    }
  }
  for (const leftover of byId.values()) {
    result.push(leftover);
  }
  return result;
}

function applyUndoPatch(
  elements: readonly CanvasElement[],
  patch: HistoryPatch
): CanvasElement[] {
  if (patch.kind === 'add') {
    return elements.filter((el) => el.id !== patch.element.id);
  }
  if (patch.kind === 'add-many') {
    const addedIds = new Set(patch.elements.map((e) => e.id));
    return elements.filter((el) => !addedIds.has(el.id));
  }
  if (patch.kind === 'update') {
    const beforeMap = new Map(patch.before.map((e) => [e.id, e]));
    return elements.map((el) => beforeMap.get(el.id) ?? el);
  }
  if (patch.kind === 'reorder') {
    return reorderElementsByIds(elements, patch.beforeIds);
  }
  if (patch.kind === 'clear') {
    return [...patch.previous];
  }
  const next = [...elements];
  const sorted = [...patch.removed].sort((a, b) => a.index - b.index);
  for (const item of sorted) {
    const idx = Math.min(item.index, next.length);
    next.splice(idx, 0, item.element);
  }
  return next;
}

function applyRedoPatch(
  elements: readonly CanvasElement[],
  patch: HistoryPatch
): CanvasElement[] {
  if (patch.kind === 'add') {
    return [...elements, patch.element];
  }
  if (patch.kind === 'add-many') {
    return [...elements, ...patch.elements];
  }
  if (patch.kind === 'update') {
    const afterMap = new Map(patch.after.map((e) => [e.id, e]));
    return elements.map((el) => afterMap.get(el.id) ?? el);
  }
  if (patch.kind === 'reorder') {
    return reorderElementsByIds(elements, patch.afterIds);
  }
  if (patch.kind === 'clear') {
    return [];
  }
  const removeIds = new Set(patch.removed.map((r) => r.element.id));
  return elements.filter((el) => !removeIds.has(el.id));
}

const DEFAULT_INK_SLOTS: Record<InkSlotId, InkSlotConfig> = {
  'pen-1': {
    id: 'pen-1',
    color: '#000000',
    size: 4,
    opacity: 1,
    isHighlighter: false,
  },
  'pen-2': {
    id: 'pen-2',
    color: '#2563EB',
    size: 4,
    opacity: 1,
    isHighlighter: false,
  },
  'pen-3': {
    id: 'pen-3',
    color: '#DC2626',
    size: 4,
    opacity: 1,
    isHighlighter: false,
  },
  highlighter: {
    id: 'highlighter',
    color: '#FFF200',
    size: 24,
    opacity: HIGHLIGHTER_PASS_ALPHA,
    isHighlighter: true,
  },
};

function loadInkSlots(): Record<InkSlotId, InkSlotConfig> {
  try {
    const raw = localStorage.getItem(INK_SLOTS_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_INK_SLOTS);
    const parsed = JSON.parse(raw) as Partial<Record<InkSlotId, Partial<InkSlotConfig>>>;
    const result = structuredClone(DEFAULT_INK_SLOTS);

    (Object.keys(DEFAULT_INK_SLOTS) as InkSlotId[]).forEach((slotId) => {
      const saved = parsed[slotId];
      if (!saved) return;
      if (typeof saved.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(saved.color)) {
        result[slotId].color = saved.color;
      }
      if (typeof saved.size === 'number' && Number.isFinite(saved.size)) {
        result[slotId].size = clamp(saved.size, 1, 40);
      }
      if (
        slotId !== 'highlighter' &&
        typeof saved.opacity === 'number' &&
        Number.isFinite(saved.opacity)
      ) {
        result[slotId].opacity = clamp(saved.opacity, 0.1, 1);
      }
    });
    result.highlighter.opacity = HIGHLIGHTER_PASS_ALPHA;
    result.highlighter.isHighlighter = true;
    return result;
  } catch {
    return structuredClone(DEFAULT_INK_SLOTS);
  }
}

function saveInkSlots(slots: Record<InkSlotId, InkSlotConfig>): void {
  try {
    localStorage.setItem(INK_SLOTS_STORAGE_KEY, JSON.stringify(slots));
  } catch {
    // Ignore storage quota or private mode errors gracefully
  }
}

interface StoredPrefs {
  background: CanvasBackground;
  theme: ThemeMode;
  eraserMode: EraserMode;
  eraserSize: number;
  holdToSnap: boolean;
  stylusOnly: boolean;
}

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        background: 'dots',
        theme: 'light',
        eraserMode: 'stroke',
        eraserSize: 28,
        holdToSnap: true,
        stylusOnly: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    const background: CanvasBackground =
      parsed.background === 'solid' || parsed.background === 'dots' || parsed.background === 'grid'
        ? parsed.background
        : 'dots';
    const theme: ThemeMode = parsed.theme === 'dark' ? 'dark' : 'light';
    const eraserMode: EraserMode = parsed.eraserMode === 'area' ? 'area' : 'stroke';
    const eraserSize =
      typeof parsed.eraserSize === 'number' && Number.isFinite(parsed.eraserSize)
        ? clamp(parsed.eraserSize, MIN_ERASER_SIZE, MAX_ERASER_SIZE)
        : 28;
    const holdToSnap = parsed.holdToSnap !== false;
    const stylusOnly = parsed.stylusOnly === true;
    return { background, theme, eraserMode, eraserSize, holdToSnap, stylusOnly };
  } catch {
    return {
      background: 'dots',
      theme: 'light',
      eraserMode: 'stroke',
      eraserSize: 28,
      holdToSnap: true,
      stylusOnly: false,
    };
  }
}

function savePrefs(prefs: StoredPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

function persistPrefs(state: StoredPrefs, patch?: Partial<StoredPrefs>): void {
  savePrefs({
    background: patch?.background ?? state.background,
    theme: patch?.theme ?? state.theme,
    eraserMode: patch?.eraserMode ?? state.eraserMode,
    eraserSize: patch?.eraserSize ?? state.eraserSize,
    holdToSnap: patch?.holdToSnap ?? state.holdToSnap,
    stylusOnly: patch?.stylusOnly ?? state.stylusOnly,
  });
}

function loadPromptDismissed(): boolean {
  try {
    return sessionStorage.getItem(PROMPT_DISMISSED_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export type AiMode = 'default' | 'byok' | 'local';
export type AiSubject = 'general' | 'math' | 'physics' | 'science';
export type AiByokPreset = 'openrouter' | 'groq' | 'huggingface' | 'mistral' | 'custom';
export type AiLocalPreset = 'ollama' | 'lmstudio';

export interface AiConfig {
  mode: AiMode;
  byokPreset: AiByokPreset;
  byokBaseUrl: string;
  byokModel: string;
  byokApiKey: string;
  localPreset: AiLocalPreset;
  localBaseUrl: string;
  localModel: string;
}

export const AI_BYOK_PRESETS: Record<
  AiByokPreset,
  { label: string; baseUrl: string; defaultModel: string }
> = {
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
  },
  huggingface: {
    label: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
  },
  mistral: {
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
  },
  custom: {
    label: 'Custom',
    baseUrl: '',
    defaultModel: '',
  },
};

export const AI_LOCAL_PRESETS: Record<
  AiLocalPreset,
  { label: string; baseUrl: string; defaultModel: string }
> = {
  ollama: {
    label: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'gemma4',
  },
  lmstudio: {
    label: 'LM Studio',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'gemma4',
  },
};

const DEFAULT_AI_CONFIG: AiConfig = {
  mode: 'default',
  byokPreset: 'openrouter',
  byokBaseUrl: AI_BYOK_PRESETS.openrouter.baseUrl,
  byokModel: AI_BYOK_PRESETS.openrouter.defaultModel,
  byokApiKey: '',
  localPreset: 'ollama',
  localBaseUrl: AI_LOCAL_PRESETS.ollama.baseUrl,
  localModel: AI_LOCAL_PRESETS.ollama.defaultModel,
};

function loadAiConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiConfig>;
    const mode: AiMode =
      parsed.mode === 'byok' || parsed.mode === 'local' ? parsed.mode : 'default';
    const byokPreset: AiByokPreset =
      parsed.byokPreset && parsed.byokPreset in AI_BYOK_PRESETS
        ? parsed.byokPreset
        : 'openrouter';
    const localPreset: AiLocalPreset =
      parsed.localPreset && parsed.localPreset in AI_LOCAL_PRESETS
        ? parsed.localPreset
        : 'ollama';
    return {
      mode,
      byokPreset,
      byokBaseUrl:
        typeof parsed.byokBaseUrl === 'string'
          ? parsed.byokBaseUrl
          : AI_BYOK_PRESETS[byokPreset].baseUrl,
      byokModel:
        typeof parsed.byokModel === 'string'
          ? parsed.byokModel
          : AI_BYOK_PRESETS[byokPreset].defaultModel,
      byokApiKey: typeof parsed.byokApiKey === 'string' ? parsed.byokApiKey : '',
      localPreset,
      localBaseUrl:
        typeof parsed.localBaseUrl === 'string'
          ? parsed.localBaseUrl
          : AI_LOCAL_PRESETS[localPreset].baseUrl,
      localModel:
        typeof parsed.localModel === 'string'
          ? parsed.localModel
          : AI_LOCAL_PRESETS[localPreset].defaultModel,
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

function saveAiConfig(config: AiConfig): void {
  try {
    localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

function staggerInsertPosition(
  elements: readonly CanvasElement[],
  baseX: number,
  baseY: number
): [number, number] {
  let x = baseX;
  let y = baseY;
  for (let step = 0; step < 8; step++) {
    const overlaps = elements.some(
      (item) => 'x' in item && 'y' in item && Math.abs(item.x - x) < 18 && Math.abs(item.y - y) < 18
    );
    if (!overlaps) break;
    x = quantizeCoord(x + 24);
    y = quantizeCoord(y + 24);
  }
  return [x, y];
}

function loadAiSubject(): AiSubject {
  try {
    const raw = localStorage.getItem(AI_SUBJECT_STORAGE_KEY);
    if (raw === 'math' || raw === 'physics' || raw === 'science') return raw;
    return 'general';
  } catch {
    return 'general';
  }
}

function getInitialDriveAuth(): {
  status: DriveAuthStatus;
  user: DriveUserProfile | null;
} {
  const meta = loadDriveSessionMeta();
  const token = getValidAccessToken();
  if (token) {
    return { status: 'signed_in', user: meta.user ?? null };
  }
  return { status: 'signed_out', user: meta.user ?? null };
}

export function isInkSlotId(tool: ToolId): tool is InkSlotId {
  return tool === 'pen-1' || tool === 'pen-2' || tool === 'pen-3' || tool === 'highlighter';
}

let autoSaveTimer: number | null = null;
let tokenRefreshTimer: number | null = null;
let syncRetryTimer: number | null = null;

function clearTokenRefreshTimer(): void {
  if (tokenRefreshTimer !== null) {
    window.clearTimeout(tokenRefreshTimer);
    tokenRefreshTimer = null;
  }
}

function clearSyncRetryTimer(): void {
  if (syncRetryTimer !== null) {
    window.clearTimeout(syncRetryTimer);
    syncRetryTimer = null;
  }
}

interface WhiteboardState {
  // Navigation & Gallery
  currentView: 'gallery' | 'editor';
  boards: BoardRecord[];
  boardsLoading: boolean;

  // Connectivity & Google Drive Sync
  isOnline: boolean;
  driveAuthStatus: DriveAuthStatus;
  driveUser: DriveUserProfile | null;
  drivePromptDismissed: boolean;
  isSyncing: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;

  // Active Board Metadata
  activeBoardId: string | null;
  activeBoardTitle: string;
  activeBoardCreatedAt: number;
  activeBoardSyncStatus: SyncStatus;
  activeBoardDriveFileId?: string;
  activeBoardRemoteModifiedTime?: number;
  activeBoardRemoteHeadRevisionId?: string;
  activeBoardPinned?: boolean;
  activeBoardTags?: string[];
  hasUnsavedChanges: boolean;

  // Canvas Engine State (patch-based undo/redo)
  elements: CanvasElement[];
  selectedIds: string[];
  editingElementId: string | null;
  past: HistoryPatch[];
  future: HistoryPatch[];
  camera: CameraState;
  activeTool: ToolId;
  activeShapeKind: ShapeKind;
  activeStampId: StampId;
  openPopover: PopoverTarget;
  inkSlots: Record<InkSlotId, InkSlotConfig>;
  eraserMode: EraserMode;
  eraserSize: number;
  background: CanvasBackground;
  theme: ThemeMode;
  holdToSnap: boolean;
  stylusOnly: boolean;
  zenMode: boolean;
  aiConfig: AiConfig;
  aiSubject: AiSubject;
  pinnedTools: PinnableToolId[];
  ruler: RulerState;
  protractor: ProtractorState;
  calculatorOpen: boolean;
  pomodoroOpen: boolean;
  pdfPanelOpen: boolean;
  formulasPanelOpen: boolean;
  formulasActiveTab: string;
  aiPanelOpen: boolean;
  aiSnippedImage: { previewUrl: string; base64: string } | null;

  // Connectivity & Sync Actions
  setOnlineStatus: (online: boolean) => void;
  dismissDrivePrompt: () => void;
  initializeDriveSession: () => Promise<void>;
  connectGoogleDrive: () => Promise<void>;
  signOutDrive: () => Promise<void>;
  syncNow: () => Promise<void>;
  clearSyncError: () => void;

  // Gallery / Persistence Actions
  loadGalleryBoards: () => Promise<void>;
  createNewBoard: (title: string) => Promise<void>;
  openBoard: (id: string) => Promise<void>;
  returnToGallery: () => Promise<void>;
  flushAutoSave: () => Promise<void>;
  renameBoard: (id: string, title: string) => Promise<void>;
  toggleBoardPinned: (id: string) => Promise<void>;
  updateBoardTags: (id: string, tags: string[]) => Promise<void>;
  setBoardFolder: (id: string, folder?: string) => Promise<void>;
  scanAndImportFiles: (
    files: readonly File[]
  ) => Promise<{ importedCount: number; skippedCount: number }>;
  duplicateBoard: (id: string, copySuffix: string) => Promise<void>;
  deleteBoard: (id: string) => Promise<void>;
  importBoardArchive: (
    archive: DecodedBoardArchive,
    openAfterImport?: boolean
  ) => Promise<BoardRecord>;
  setActiveBoardTitle: (title: string) => void;

  // Tool & Canvas Actions
  selectTool: (tool: ToolId) => void;
  setActiveShapeKind: (shape: ShapeKind) => void;
  setActiveStampId: (stampId: StampId) => void;
  insertImageFile: (file: Blob, worldCenter?: Point2D) => Promise<void>;
  insertPdfPage: (pageNumber: number, worldCenter?: Point2D) => Promise<void>;
  insertCalculatorText: (text: string) => void;
  insertFormulaToBoard: (latex: string) => void;
  insertAiSolutionToBoard: (markdownText: string, mode?: 'all' | 'formulas-only') => void;
  insertGraphToBoard: (
    expressions: GraphCurveSpec[],
    domain: [number, number],
    range: [number, number]
  ) => void;
  placeA4Frame: (orientation: FrameOrientation) => void;
  placeChecklist: () => void;
  alignSelectedHandwriting: () => void;
  closePopover: () => void;
  updateInkSlot: (
    slotId: InkSlotId,
    patch: Partial<Pick<InkSlotConfig, 'color' | 'size' | 'opacity'>>
  ) => void;
  setEraserMode: (mode: EraserMode) => void;
  setEraserSize: (size: number) => void;

  addElement: (element: CanvasElement) => void;
  updateElements: (updated: CanvasElement[]) => void;
  eraseElements: (ids: ReadonlySet<string>) => void;
  setSelectedIds: (ids: string[]) => void;
  setEditingElementId: (id: string | null) => void;
  duplicateSelected: () => void;
  toggleLockSelected: () => void;
  bringSelectedToFront: () => void;
  sendSelectedToBack: () => void;
  deleteSelected: () => void;
  clearBoard: () => void;
  undo: () => void;
  redo: () => void;

  setCamera: (camera: CameraState) => void;
  zoomAtScreenPoint: (nextZoom: number, screenX: number, screenY: number) => void;
  resetZoom: (viewportWidth: number, viewportHeight: number) => void;
  fitToContent: (viewportWidth: number, viewportHeight: number) => void;
  jumpToFrame: (frameId: string, viewportWidth: number, viewportHeight: number) => void;

  setBackground: (background: CanvasBackground) => void;
  toggleTheme: () => void;
  setHoldToSnap: (enabled: boolean) => void;
  setStylusOnly: (enabled: boolean) => void;
  toggleZenMode: () => void;
  setZenMode: (zen: boolean) => void;
  setAiConfig: (patch: Partial<AiConfig>) => void;
  setAiSubject: (subject: AiSubject) => void;
  togglePopover: (target: Exclude<PopoverTarget, null>) => void;
  togglePinTool: (id: PinnableToolId, maxPinned: number) => void;
  toggleRuler: () => void;
  setRulerVisible: (visible: boolean) => void;
  updateRuler: (patch: Partial<RulerState>) => void;
  toggleProtractor: () => void;
  setProtractorVisible: (visible: boolean) => void;
  updateProtractor: (patch: Partial<ProtractorState>) => void;
  toggleCalculator: () => void;
  setCalculatorOpen: (open: boolean) => void;
  togglePomodoro: () => void;
  setPomodoroOpen: (open: boolean) => void;
  togglePdfPanel: () => void;
  setPdfPanelOpen: (open: boolean) => void;
  toggleFormulasPanel: () => void;
  openGraphPlotterTab: () => void;
  setFormulasActiveTab: (tab: string) => void;
  closeFormulasPanel: () => void;
  toggleAiPanel: () => void;
  setAiPanelOpen: (open: boolean) => void;
  captureAiRegion: (worldBounds: Bounds) => Promise<void>;
  clearAiSnippedImage: () => void;
}

const initialPrefs = loadPrefs();
const initialAuth = getInitialDriveAuth();

let editRevision = 0;
let openBoardSeq = 0;
let activeInlineCommitter: (() => void) | null = null;

export function registerInlineTextCommitter(fn: (() => void) | null): void {
  activeInlineCommitter = fn;
}

function scheduleAutoSave(flushFn: () => Promise<void>): void {
  if (autoSaveTimer !== null) {
    window.clearTimeout(autoSaveTimer);
  }
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null;
    void flushFn();
  }, AUTO_SAVE_DEBOUNCE_MS);
}

export const useWhiteboardStore = create<WhiteboardState>((set, get) => {
  const triggerDebouncedSave = () => {
    const state = get();
    if (state.currentView !== 'editor' || !state.activeBoardId) return;
    editRevision++;
    const nextSyncStatus: SyncStatus =
      state.activeBoardDriveFileId || state.driveAuthStatus !== 'signed_out'
        ? 'pending'
        : 'local';
    set({ hasUnsavedChanges: true, activeBoardSyncStatus: nextSyncStatus });
    scheduleAutoSave(get().flushAutoSave);
  };

  const triggerBackgroundSyncIfConnected = () => {
    const { isOnline, driveAuthStatus } = get();
    if (isOnline && driveAuthStatus === 'signed_in') {
      void get().syncNow();
    }
  };

  const scheduleSilentRefresh = (expiresInSec: number) => {
    clearTokenRefreshTimer();
    const delayMs = Math.max(30_000, (expiresInSec - 120) * 1000);
    tokenRefreshTimer = window.setTimeout(() => {
      tokenRefreshTimer = null;
      if (navigator.onLine) {
        void get().initializeDriveSession();
      }
    }, delayMs);
  };

  const scheduleSyncRetry = () => {
    clearSyncRetryTimer();
    syncRetryTimer = window.setTimeout(() => {
      syncRetryTimer = null;
      const { isOnline, driveAuthStatus } = get();
      if (isOnline && driveAuthStatus === 'signed_in') {
        void get().syncNow();
      }
    }, SYNC_RETRY_DELAY_MS);
  };

  return {
    currentView: 'gallery',
    boards: [],
    boardsLoading: true,

    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    driveAuthStatus: initialAuth.status,
    driveUser: initialAuth.user,
    drivePromptDismissed: loadPromptDismissed(),
    isSyncing: false,
    lastSyncedAt: null,
    syncError: null,

    activeBoardId: null,
    activeBoardTitle: 'Untitled Board',
    activeBoardCreatedAt: Date.now(),
    activeBoardSyncStatus: 'local',
    activeBoardDriveFileId: undefined,
    activeBoardRemoteModifiedTime: undefined,
    activeBoardRemoteHeadRevisionId: undefined,
    hasUnsavedChanges: false,

    elements: [],
    selectedIds: [],
    editingElementId: null,
    past: [],
    future: [],
    camera: { x: 0, y: 0, zoom: 1 },
    activeTool: 'pen-1',
    activeShapeKind: 'rect',
    activeStampId: 'axes-4',
    openPopover: null,
    inkSlots: loadInkSlots(),
    eraserMode: initialPrefs.eraserMode,
    eraserSize: initialPrefs.eraserSize,
    background: initialPrefs.background,
    theme: initialPrefs.theme,
    holdToSnap: initialPrefs.holdToSnap,
    stylusOnly: initialPrefs.stylusOnly,
    zenMode: false,
    aiConfig: loadAiConfig(),
    aiSubject: loadAiSubject(),
    pinnedTools: loadPinnedTools(),
    ruler: { visible: false, cx: null, cy: null, angleDeg: 0 },
    protractor: {
      visible: false,
      cx: null,
      cy: null,
      radiusPx: PROTRACTOR_DEFAULT_RADIUS_PX,
      angleDeg: 0,
      mode: '180',
    },
    calculatorOpen: false,
    pomodoroOpen: false,
    pdfPanelOpen: false,
    formulasPanelOpen: false,
    formulasActiveTab: 'derivatives',
    aiPanelOpen: false,
    aiSnippedImage: null,

    setOnlineStatus: (online) => {
      const prev = get().isOnline;
      set({ isOnline: online, ...(online ? {} : { syncError: null }) });
      if (!online) {
        clearTokenRefreshTimer();
        clearSyncRetryTimer();
      } else if (!prev && online) {
        void get().initializeDriveSession();
      }
    },

    dismissDrivePrompt: () => {
      try {
        sessionStorage.setItem(PROMPT_DISMISSED_SESSION_KEY, '1');
      } catch {
        // Ignore
      }
      set({ drivePromptDismissed: true, syncError: null });
    },

    clearSyncError: () => set({ syncError: null }),

    initializeDriveSession: async () => {
      if (!navigator.onLine) {
        return;
      }

      try {
        const result = await fetchServerAuthToken();
        if (!result) {
          clearTokenRefreshTimer();
          clearSyncRetryTimer();
          set({
            driveAuthStatus: 'signed_out',
            driveUser: null,
          });
          return;
        }

        set({
          driveAuthStatus: 'signed_in',
          driveUser: result.user,
          drivePromptDismissed: false,
          syncError: null,
        });
        scheduleSilentRefresh(result.expiresIn);
        await get().syncNow();
      } catch {
        // Never block local/offline editing if /api/auth/token is unreachable
      }
    },

    connectGoogleDrive: async () => {
      if (!get().isOnline) return;
      await get().flushAutoSave();
      startGoogleDriveLogin();
    },

    signOutDrive: async () => {
      clearTokenRefreshTimer();
      clearSyncRetryTimer();
      await signOutGoogleDrive();
      set({
        driveAuthStatus: 'signed_out',
        driveUser: null,
        isSyncing: false,
        syncError: null,
      });
    },

    syncNow: async () => {
      const state = get();
      if (!state.isOnline || state.driveAuthStatus !== 'signed_in' || state.isSyncing) {
        return;
      }

      clearSyncRetryTimer();
      set({ isSyncing: true, syncError: null });
      try {
        const result = await syncWithGoogleDrive();
        const refreshedBoards = await listBoards();

        const currentId = get().activeBoardId;
        const activeMatch = currentId
          ? refreshedBoards.find((b) => b.id === currentId)
          : undefined;
        const remoteContentChanged = Boolean(
          activeMatch &&
            !get().hasUnsavedChanges &&
            (activeMatch.remoteHeadRevisionId !== get().activeBoardRemoteHeadRevisionId ||
              activeMatch.remoteModifiedTime !== get().activeBoardRemoteModifiedTime)
        );
        if (remoteContentChanged) {
          clearAllEngineCaches();
        }

        set((curr) => {
          const shouldApplyMeta = Boolean(activeMatch && !curr.hasUnsavedChanges);
          const shouldApplyContent = Boolean(
            activeMatch &&
              !curr.hasUnsavedChanges &&
              (activeMatch.remoteHeadRevisionId !== curr.activeBoardRemoteHeadRevisionId ||
                activeMatch.remoteModifiedTime !== curr.activeBoardRemoteModifiedTime)
          );
          return {
            boards: refreshedBoards,
            isSyncing: false,
            lastSyncedAt: result.syncedAt,
            ...(shouldApplyMeta && activeMatch
              ? {
                  activeBoardSyncStatus: activeMatch.syncStatus,
                  activeBoardDriveFileId: activeMatch.driveFileId,
                  activeBoardRemoteModifiedTime: activeMatch.remoteModifiedTime,
                  activeBoardRemoteHeadRevisionId: activeMatch.remoteHeadRevisionId,
                  activeBoardTitle: activeMatch.title,
                  activeBoardPinned: activeMatch.pinned,
                  activeBoardTags: activeMatch.tags,
                }
              : {}),
            ...(shouldApplyContent && activeMatch
              ? {
                  elements: activeMatch.elements,
                  camera: activeMatch.camera,
                  background: activeMatch.background,
                  selectedIds: [],
                  editingElementId: null,
                  past: [],
                  future: [],
                }
              : {}),
          };
        });
      } catch (err) {
        if (err instanceof DriveAuthError) {
          // Attempt silent token refresh once before surfacing Reconnect Drive
          try {
            const refreshed = await fetchServerAuthToken();
            if (refreshed) {
              set({
                driveAuthStatus: 'signed_in',
                driveUser: refreshed.user,
                isSyncing: false,
              });
              scheduleSilentRefresh(refreshed.expiresIn);
              scheduleSyncRetry();
              return;
            }
          } catch {
            // Fall through to expired
          }

          clearTokenRefreshTimer();
          set({
            driveAuthStatus: 'expired',
            isSyncing: false,
            syncError: null,
          });
        } else {
          set({
            isSyncing: false,
            syncError: 'SYNC_FAILED',
          });
          if (navigator.onLine) {
            scheduleSyncRetry();
          }
        }
      }
    },

    loadGalleryBoards: async () => {
      set({ boardsLoading: true });
      try {
        const boards = await listBoards();
        set({ boards, boardsLoading: false });
        if (navigator.onLine) {
          void get().initializeDriveSession();
        }
      } catch {
        set({ boardsLoading: false });
      }
    },

    createNewBoard: async (title) => {
      openBoardSeq++;
      activeInlineCommitter?.();
      await get().flushAutoSave();
      clearAllEngineCaches();
      void closeActivePdf();

      const { background, theme, driveAuthStatus } = get();
      const initialSyncStatus: SyncStatus =
        driveAuthStatus === 'signed_in' ? 'pending' : 'local';
      const record = await createBoardRecord({
        title,
        background,
        theme,
        syncStatus: initialSyncStatus,
        camera: { x: 0, y: 0, zoom: 1 },
        elements: [],
      });
      set((state) => ({
        boards: [record, ...state.boards],
        currentView: 'editor',
        activeBoardId: record.id,
        activeBoardTitle: record.title,
        activeBoardCreatedAt: record.createdAt,
        activeBoardSyncStatus: record.syncStatus,
        activeBoardDriveFileId: record.driveFileId,
        activeBoardRemoteModifiedTime: record.remoteModifiedTime,
        activeBoardRemoteHeadRevisionId: record.remoteHeadRevisionId,
        activeBoardPinned: record.pinned,
        activeBoardTags: record.tags,
        hasUnsavedChanges: false,
        elements: [],
        selectedIds: [],
        editingElementId: null,
        past: [],
        future: [],
        camera: record.camera,
        background: record.background,
        openPopover: null,
      }));
      triggerBackgroundSyncIfConnected();
    },

    openBoard: async (id) => {
      if (get().activeBoardId === id && get().currentView === 'editor') return;
      const seq = ++openBoardSeq;
      activeInlineCommitter?.();
      await get().flushAutoSave();
      const record = await getBoard(id);
      if (!record || seq !== openBoardSeq) return;
      clearAllEngineCaches();
      void closeActivePdf();

      set({
        currentView: 'editor',
        activeBoardId: record.id,
        activeBoardTitle: record.title,
        activeBoardCreatedAt: record.createdAt,
        activeBoardSyncStatus: record.syncStatus,
        activeBoardDriveFileId: record.driveFileId,
        activeBoardRemoteModifiedTime: record.remoteModifiedTime,
        activeBoardRemoteHeadRevisionId: record.remoteHeadRevisionId,
        activeBoardPinned: record.pinned,
        activeBoardTags: record.tags,
        hasUnsavedChanges: false,
        elements: record.elements,
        selectedIds: [],
        editingElementId: null,
        past: [],
        future: [],
        camera: record.camera,
        background: record.background,
        openPopover: null,
      });
    },

    flushAutoSave: async () => {
      if (autoSaveTimer !== null) {
        window.clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
      const state = get();
      if (!state.activeBoardId || !state.hasUnsavedChanges) return;
      const saveRevision = editRevision;

      const updated: BoardRecord = {
        id: state.activeBoardId,
        title: state.activeBoardTitle,
        createdAt: state.activeBoardCreatedAt,
        updatedAt: Date.now(),
        syncStatus: state.activeBoardSyncStatus,
        driveFileId: state.activeBoardDriveFileId,
        remoteModifiedTime: state.activeBoardRemoteModifiedTime,
        remoteHeadRevisionId: state.activeBoardRemoteHeadRevisionId,
        ...(state.activeBoardPinned ? { pinned: true } : {}),
        ...(state.activeBoardTags && state.activeBoardTags.length > 0
          ? { tags: state.activeBoardTags }
          : {}),
        background: state.background,
        theme: state.theme,
        camera: state.camera,
        thumbnail: renderBoardThumbnailWebP(state.elements, state.theme),
        elements: state.elements,
      };

      await saveBoard(updated);
      set((curr) => ({
        ...(curr.activeBoardId === updated.id && editRevision === saveRevision
          ? { hasUnsavedChanges: false }
          : {}),
        boards: [updated, ...curr.boards.filter((b) => b.id !== updated.id)],
      }));

      triggerBackgroundSyncIfConnected();
    },

    returnToGallery: async () => {
      openBoardSeq++;
      activeInlineCommitter?.();
      await get().flushAutoSave();
      clearAllEngineCaches();
      void closeActivePdf();
      const boards = await listBoards();
      set({
        currentView: 'gallery',
        boards,
        selectedIds: [],
        editingElementId: null,
        openPopover: null,
      });
      triggerBackgroundSyncIfConnected();
    },

    renameBoard: async (id, title) => {
      const updated = await renameBoardRecord(id, title);
      if (!updated) return;
      set((state) => ({
        boards: state.boards.map((b) => (b.id === id ? updated : b)),
        ...(state.activeBoardId === id
          ? {
              activeBoardTitle: updated.title,
              activeBoardSyncStatus: updated.syncStatus,
            }
          : {}),
      }));
      triggerBackgroundSyncIfConnected();
    },

    toggleBoardPinned: async (id) => {
      const existing = await getBoard(id);
      if (!existing) return;
      const nextPinned = !existing.pinned;
      const updated: BoardRecord = {
        ...existing,
        pinned: nextPinned || undefined,
        updatedAt: Date.now(),
        syncStatus: existing.driveFileId ? 'pending' : existing.syncStatus,
      };
      await saveBoard(updated);
      set((state) => ({
        boards: state.boards.map((b) => (b.id === id ? updated : b)),
        ...(state.activeBoardId === id ? { activeBoardPinned: nextPinned } : {}),
      }));
      triggerBackgroundSyncIfConnected();
    },

    updateBoardTags: async (id, tags) => {
      const existing = await getBoard(id);
      if (!existing) return;
      const cleaned = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean))).slice(0, 8);
      const updated: BoardRecord = {
        ...existing,
        tags: cleaned.length > 0 ? cleaned : undefined,
        updatedAt: Date.now(),
        syncStatus: existing.driveFileId ? 'pending' : existing.syncStatus,
      };
      await saveBoard(updated);
      set((state) => ({
        boards: state.boards.map((b) => (b.id === id ? updated : b)),
        ...(state.activeBoardId === id ? { activeBoardTags: updated.tags } : {}),
      }));
      triggerBackgroundSyncIfConnected();
    },

    setBoardFolder: async (id, folder) => {
      const existing = await getBoard(id);
      if (!existing) return;
      const cleaned = folder?.trim();
      const updated: BoardRecord = {
        ...existing,
        folder: cleaned ? cleaned : undefined,
        updatedAt: Date.now(),
        syncStatus: existing.driveFileId ? 'pending' : existing.syncStatus,
      };
      await saveBoard(updated);
      set((state) => ({
        boards: state.boards.map((b) => (b.id === id ? updated : b)),
      }));
      triggerBackgroundSyncIfConnected();
    },

    scanAndImportFiles: async (files) => {
      const existingBoards = get().boards;
      const { imported, skipped } = await importScannedBoardFiles(files, existingBoards);
      if (imported.length > 0) {
        set((state) => ({
          boards: [...imported, ...state.boards],
        }));
        triggerBackgroundSyncIfConnected();
      }
      return { importedCount: imported.length, skippedCount: skipped };
    },

    duplicateBoard: async (id, copySuffix) => {
      const duplicated = await duplicateBoardRecord(id, copySuffix);
      if (!duplicated) return;
      set((state) => ({
        boards: [duplicated, ...state.boards],
      }));
      triggerBackgroundSyncIfConnected();
    },

    deleteBoard: async (id) => {
      const { wasTombstoned } = await deleteBoardRecord(id);
      if (!wasTombstoned) {
        void cleanupOrphanedAssets();
      }
      set((state) => ({
        boards: state.boards.filter((b) => b.id !== id),
      }));
      triggerBackgroundSyncIfConnected();
    },

    importBoardArchive: async (archive, openAfterImport = true) => {
      if (openAfterImport) {
        openBoardSeq++;
        activeInlineCommitter?.();
        await get().flushAutoSave();
        clearAllEngineCaches();
        void closeActivePdf();
      }
      const record = await createBoardRecord({
        title: archive.title,
        background: archive.background,
        theme: archive.theme,
        camera: archive.camera,
        pinned: archive.pinned,
        tags: archive.tags,
        thumbnail: archive.thumbnail,
        elements: archive.elements,
      });

      set((state) => ({
        boards: [record, ...state.boards],
        ...(openAfterImport
          ? {
              currentView: 'editor' as const,
              activeBoardId: record.id,
              activeBoardTitle: record.title,
              activeBoardCreatedAt: record.createdAt,
              activeBoardSyncStatus: record.syncStatus,
              activeBoardDriveFileId: record.driveFileId,
              activeBoardRemoteModifiedTime: record.remoteModifiedTime,
              activeBoardRemoteHeadRevisionId: record.remoteHeadRevisionId,
              activeBoardPinned: record.pinned,
              activeBoardTags: record.tags,
              hasUnsavedChanges: false,
              elements: record.elements,
              selectedIds: [],
              editingElementId: null,
              past: [],
              future: [],
              camera: record.camera,
              background: record.background,
              openPopover: null,
            }
          : {}),
      }));

      triggerBackgroundSyncIfConnected();
      return record;
    },

    setActiveBoardTitle: (title) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      set({ activeBoardTitle: trimmed });
      triggerDebouncedSave();
    },

    selectTool: (tool) => {
      const { activeTool, openPopover } = get();
      if (tool === 'eraser') {
        if (activeTool === 'eraser') {
          set({ openPopover: openPopover === 'eraser' ? null : 'eraser' });
        } else {
          set({
            activeTool: 'eraser',
            openPopover: null,
            selectedIds: [],
            editingElementId: null,
          });
        }
        return;
      }
      if (tool === 'shape') {
        if (activeTool === 'shape') {
          set({ openPopover: openPopover === 'shape' ? null : 'shape' });
        } else {
          set({
            activeTool: 'shape',
            openPopover: 'shape',
            selectedIds: [],
            editingElementId: null,
          });
        }
        return;
      }
      if (isInkSlotId(tool) && activeTool === tool) {
        set({ openPopover: openPopover === tool ? null : tool });
        return;
      }
      set({
        activeTool: tool,
        openPopover: null,
        ...(tool !== 'select' ? { selectedIds: [], editingElementId: null } : {}),
      });
    },

    setActiveShapeKind: (activeShapeKind) => {
      set({
        activeShapeKind,
        activeTool: 'shape',
        openPopover: null,
        selectedIds: [],
        editingElementId: null,
      });
    },

    setActiveStampId: (activeStampId) => {
      set({
        activeStampId,
        activeTool: 'stamp',
        openPopover: null,
        selectedIds: [],
        editingElementId: null,
      });
    },

    insertPdfPage: async (pageNumber, worldCenter) => {
      try {
        const rendered = await renderPdfPageToWebPAsset(pageNumber);
        if (!rendered) return;
        const { assetId, width, height } = rendered;
        const { camera } = get();
        const center =
          worldCenter ??
          screenToWorld(
            (typeof window !== 'undefined' ? window.innerWidth : 1024) / 2,
            (typeof window !== 'undefined' ? window.innerHeight : 768) / 2,
            camera
          );
        const aspectRatio = width / Math.max(1, height);
        const maxInitialW = 540 / Math.max(0.4, camera.zoom);
        const worldW = quantizeCoord(Math.min(width, maxInitialW));
        const worldH = quantizeCoord(worldW / Math.max(0.05, aspectRatio));
        const x = quantizeCoord(center[0] - worldW / 2);
        const y = quantizeCoord(center[1] - worldH / 2);

        const imgEl: ImageElement = {
          id: createElementId(),
          type: 'image',
          assetId,
          x,
          y,
          width: worldW,
          height: worldH,
          aspectRatio,
          locked: true,
          bounds: computeImageBounds(x, y, worldW, worldH),
        };
        get().addElement(imgEl);
      } catch {
        // Ignore transient PDF rendering issues
      }
    },

    insertFormulaToBoard: (latex) => {
      const trimmed = latex.trim();
      if (!trimmed) return;
      const { camera, theme, elements } = get();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const [cx, cy] = screenToWorld(vw / 2, vh / 2, camera);
      const measured = measureFormulaBox(trimmed);
      const targetFontSize = resolveBoardInsertFontSize(elements, camera, vw, vh);
      const scale = clamp(Math.round((targetFontSize / 24) * 100) / 100, 0.5, 4);
      const width = quantizeCoord(measured.width * scale);
      const height = quantizeCoord(measured.height * scale);
      const [x, y] = staggerInsertPosition(
        elements,
        quantizeCoord(cx - width / 2),
        quantizeCoord(cy - height / 2)
      );
      const color = theme === 'dark' ? '#F4F4F5' : '#111827';
      const el: FormulaElement = {
        id: createElementId(),
        type: 'formula',
        latex: trimmed,
        x,
        y,
        width,
        height,
        scale,
        color,
        bounds: computeFormulaBounds(x, y, width, height),
      };
      get().addElement(el);
      set({ activeTool: 'select', selectedIds: [el.id], openPopover: null });
    },

    insertGraphToBoard: (expressions, domain, range) => {
      const valid = expressions.filter((e) => e.expr.trim().length > 0);
      if (valid.length === 0) return;
      const { camera, elements } = get();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const [cx, cy] = screenToWorld(vw / 2, vh / 2, camera);
      const width = 360;
      const height = 240;
      const [x, y] = staggerInsertPosition(
        elements,
        quantizeCoord(cx - width / 2),
        quantizeCoord(cy - height / 2)
      );
      const el: GraphElement = {
        id: createElementId(),
        type: 'graph',
        expressions: valid,
        domain,
        range,
        x,
        y,
        width,
        height,
        bounds: computeGraphBounds(x, y, width, height),
      };
      get().addElement(el);
      set({ activeTool: 'select', selectedIds: [el.id], openPopover: null });
    },

    placeA4Frame: (orientation) => {
      const { camera, elements } = get();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const [cx, cy] = screenToWorld(vw / 2, vh / 2, camera);
      const { width, height } = getA4Dimensions(orientation);
      const existingFrames = elements.filter((e): e is FrameElement => e.type === 'frame');
      const maxPage = existingFrames.reduce((m, f) => Math.max(m, f.pageNumber), 0);
      const pageNumber = maxPage + 1;

      let x = quantizeCoord(cx - width / 2);
      let y = quantizeCoord(cy - height / 2);
      const overlapsExisting = existingFrames.some(
        (f) => x < f.x + f.width && x + width > f.x && y < f.y + f.height && y + height > f.y
      );
      if (overlapsExisting && existingFrames.length > 0) {
        const rightmost = existingFrames.reduce((a, b) =>
          a.x + a.width >= b.x + b.width ? a : b
        );
        x = quantizeCoord(rightmost.x + rightmost.width + 48);
        y = rightmost.y;
      }

      const frame: FrameElement = {
        id: createElementId(),
        type: 'frame',
        orientation,
        x,
        y,
        width,
        height,
        pageNumber,
        title: '',
        bounds: computeFrameBounds(x, y, width, height),
      };
      get().addElement(frame);
      set({ activeTool: 'select', selectedIds: [frame.id], openPopover: null });
      if (overlapsExisting) {
        get().jumpToFrame(frame.id, vw, vh);
      }
    },

    placeChecklist: () => {
      const { camera } = get();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const [cx, cy] = screenToWorld(vw / 2, vh / 2, camera);
      const items = [
        { id: createElementId(), text: 'Review key concepts', done: false },
        { id: createElementId(), text: 'Solve practice problems', done: false },
      ];
      const width = DEFAULT_CHECKLIST_WIDTH;
      const height = computeChecklistHeight(items.length);
      const x = quantizeCoord(cx - width / 2);
      const y = quantizeCoord(cy - height / 2);
      const checklist: ChecklistElement = {
        id: createElementId(),
        type: 'checklist',
        x,
        y,
        width,
        height,
        title: 'Study Checklist',
        items,
        bounds: computeChecklistBounds(x, y, width, height),
      };
      get().addElement(checklist);
      set({ activeTool: 'select', selectedIds: [checklist.id], openPopover: null });
    },

    alignSelectedHandwriting: () => {
      const { selectedIds, elements } = get();
      if (selectedIds.length < 2) return;
      const selectedSet = new Set(selectedIds);
      const selectedStrokes = elements.filter(
        (el): el is StrokeElement =>
          selectedSet.has(el.id) && el.type === 'stroke' && !el.locked
      );
      if (selectedStrokes.length < 2) return;
      const aligned = alignHandwritingStrokes(selectedStrokes);
      get().updateElements(aligned);
    },

    insertCalculatorText: (text) => {
      const formatted = formatMathForBoard(text);
      if (!formatted) return;
      const { camera, theme, elements } = get();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const [cx, cy] = screenToWorld(vw / 2, vh / 2, camera);
      const fontSize = resolveBoardInsertFontSize(elements, camera, vw, vh);
      const width = quantizeCoord(
        fontSize === 24
          ? DEFAULT_TEXT_WIDTH
          : clamp(DEFAULT_TEXT_WIDTH * (fontSize / 24), 180, 680)
      );
      const preliminary = computeTextBounds(0, 0, width, formatted, fontSize);
      const [x, y] = staggerInsertPosition(
        elements,
        quantizeCoord(cx - width / 2),
        quantizeCoord(cy - preliminary.height / 2)
      );
      const measured = computeTextBounds(x, y, width, formatted, fontSize);
      const color = theme === 'dark' ? '#F4F4F5' : '#111827';
      const el: TextElement = {
        id: createElementId(),
        type: 'text',
        x,
        y,
        width,
        height: measured.height,
        fontSize,
        color,
        text: formatted,
        bounds: measured.bounds,
      };
      get().addElement(el);
      set({ activeTool: 'select', selectedIds: [el.id], openPopover: null });
    },

    insertAiSolutionToBoard: (markdownText, mode = 'all') => {
      const parsedBlocks = parseAiSolutionBlocks(markdownText);
      const blocks =
        mode === 'formulas-only'
          ? parsedBlocks.filter((b) => b.kind === 'formula')
          : parsedBlocks;
      if (blocks.length === 0) return;

      if (blocks.length === 1 && blocks[0].kind === 'formula') {
        get().insertFormulaToBoard(blocks[0].latex);
        return;
      }
      if (blocks.length === 1 && blocks[0].kind === 'text') {
        get().insertCalculatorText(blocks[0].text);
        return;
      }

      const { camera, theme, elements } = get();
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const [cx, cy] = screenToWorld(vw / 2, vh / 2, camera);
      const fontSize = resolveBoardInsertFontSize(elements, camera, vw, vh);
      const formulaScale = clamp(Math.round((fontSize / 24) * 100) / 100, 0.5, 4);
      const visibleWorldW = vw / Math.max(0.25, camera.zoom);
      const textWidth = quantizeCoord(
        clamp(Math.min(540 * (fontSize / 24), visibleWorldW * 0.62), 340, 720)
      );
      const gapY = Math.round(fontSize * 0.55);
      const color = theme === 'dark' ? '#F4F4F5' : '#111827';

      type PlannedItem =
        | { kind: 'text'; text: string; width: number; height: number }
        | { kind: 'formula'; latex: string; width: number; height: number };

      const planned: PlannedItem[] = [];
      let totalHeight = 0;
      let maxBlockWidth = textWidth;

      for (const block of blocks) {
        if (block.kind === 'formula') {
          const measured = measureFormulaBox(block.latex);
          const width = quantizeCoord(measured.width * formulaScale);
          const height = quantizeCoord(measured.height * formulaScale);
          planned.push({ kind: 'formula', latex: block.latex, width, height });
          totalHeight += height;
          maxBlockWidth = Math.max(maxBlockWidth, width);
        } else {
          const measured = computeTextBounds(0, 0, textWidth, block.text, fontSize);
          planned.push({
            kind: 'text',
            text: block.text,
            width: textWidth,
            height: measured.height,
          });
          totalHeight += measured.height;
        }
      }
      totalHeight += Math.max(0, planned.length - 1) * gapY;

      const maxViewportStartOffset = Math.max(80, (vh * 0.38) / Math.max(0.25, camera.zoom));
      const desiredStartX = quantizeCoord(cx - maxBlockWidth / 2);
      const desiredStartY = quantizeCoord(
        cy - Math.min(totalHeight / 2, maxViewportStartOffset)
      );
      const [baseX, baseY] = staggerInsertPosition(elements, desiredStartX, desiredStartY);

      let cursorY = baseY;
      const newElements: CanvasElement[] = [];

      for (const item of planned) {
        const y = quantizeCoord(cursorY);
        if (item.kind === 'formula') {
          newElements.push({
            id: createElementId(),
            type: 'formula',
            latex: item.latex,
            x: baseX,
            y,
            width: item.width,
            height: item.height,
            scale: formulaScale,
            color,
            bounds: computeFormulaBounds(baseX, y, item.width, item.height),
          });
        } else {
          const measured = computeTextBounds(baseX, y, item.width, item.text, fontSize);
          newElements.push({
            id: createElementId(),
            type: 'text',
            x: baseX,
            y,
            width: item.width,
            height: measured.height,
            fontSize,
            color,
            text: item.text,
            bounds: measured.bounds,
          });
        }
        cursorY += item.height + gapY;
      }

      set((state) => {
        const patch: HistoryPatch = { kind: 'add-many', elements: newElements };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return {
          elements: [...state.elements, ...newElements],
          past: nextPast,
          future: [],
          activeTool: 'select',
          selectedIds: newElements.map((e) => e.id),
          openPopover: null,
        };
      });
      triggerDebouncedSave();
    },

    insertImageFile: async (file, worldCenter) => {
      try {
        const { assetId, width, height } = await importImageFileToAsset(file);
        const { camera } = get();
        const center =
          worldCenter ??
          screenToWorld(
            (typeof window !== 'undefined' ? window.innerWidth : 1024) / 2,
            (typeof window !== 'undefined' ? window.innerHeight : 768) / 2,
            camera
          );

        const aspectRatio = width / Math.max(1, height);
        const maxInitialW = 420 / Math.max(0.4, camera.zoom);
        const worldW = quantizeCoord(Math.min(width, maxInitialW));
        const worldH = quantizeCoord(worldW / Math.max(0.05, aspectRatio));
        const x = quantizeCoord(center[0] - worldW / 2);
        const y = quantizeCoord(center[1] - worldH / 2);

        const imgEl: ImageElement = {
          id: createElementId(),
          type: 'image',
          assetId,
          x,
          y,
          width: worldW,
          height: worldH,
          aspectRatio,
          bounds: computeImageBounds(x, y, worldW, worldH),
        };

        get().addElement(imgEl);
        set({ activeTool: 'select', selectedIds: [imgEl.id], openPopover: null });
      } catch {
        // Ignore invalid or unreadable image files gracefully
      }
    },

    closePopover: () => {
      if (get().openPopover !== null) {
        set({ openPopover: null });
      }
    },

    updateInkSlot: (slotId, patch) => {
      set((state) => {
        const prevSlot = state.inkSlots[slotId];
        const nextSlot: InkSlotConfig = {
          ...prevSlot,
          ...(patch.color !== undefined ? { color: patch.color } : {}),
          ...(patch.size !== undefined ? { size: clamp(patch.size, 1, 40) } : {}),
          ...(slotId !== 'highlighter' && patch.opacity !== undefined
            ? { opacity: clamp(patch.opacity, 0.1, 1) }
            : {}),
        };
        if (slotId === 'highlighter') {
          nextSlot.opacity = HIGHLIGHTER_PASS_ALPHA;
        }
        const nextSlots = {
          ...state.inkSlots,
          [slotId]: nextSlot,
        };
        saveInkSlots(nextSlots);
        return { inkSlots: nextSlots };
      });
    },

    setEraserMode: (eraserMode) => {
      set((state) => {
        persistPrefs(state, { eraserMode });
        return { eraserMode };
      });
    },

    setEraserSize: (size) => {
      const eraserSize = clamp(size, MIN_ERASER_SIZE, MAX_ERASER_SIZE);
      set((state) => {
        persistPrefs(state, { eraserSize });
        return { eraserSize };
      });
    },

    addElement: (element) => {
      set((state) => {
        const patch: HistoryPatch = { kind: 'add', element };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return {
          elements: [...state.elements, element],
          past: nextPast,
          future: [],
        };
      });
      triggerDebouncedSave();
    },

    updateElements: (updated) => {
      if (updated.length === 0) return;
      let changed = false;
      set((state) => {
        const boundUpdates = resolveBoundConnectors(updated, state.elements);
        const allUpdated = boundUpdates.length > 0 ? [...updated, ...boundUpdates] : updated;
        const updatedMap = new Map(allUpdated.map((e) => [e.id, e]));
        const before: CanvasElement[] = [];
        const after: CanvasElement[] = [];
        const nextElements = state.elements.map((el) => {
          const next = updatedMap.get(el.id);
          if (!next) return el;
          before.push(el);
          after.push(next);
          return next;
        });
        if (before.length === 0) return state;
        changed = true;
        const patch: HistoryPatch = { kind: 'update', before, after };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return {
          elements: nextElements,
          past: nextPast,
          future: [],
        };
      });
      if (changed) triggerDebouncedSave();
    },

    setSelectedIds: (selectedIds) => set({ selectedIds }),

    setEditingElementId: (editingElementId) => set({ editingElementId }),

    duplicateSelected: () => {
      const { selectedIds, elements } = get();
      if (selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      const candidates = elements.filter((el) => selectedSet.has(el.id) && el.type !== 'eraser');
      if (candidates.length === 0) return;

      const idMap = new Map<string, string>();
      for (const el of candidates) {
        idMap.set(el.id, createElementId());
      }
      let nextFramePage = elements.reduce(
        (maxPage, el) => (el.type === 'frame' ? Math.max(maxPage, el.pageNumber) : maxPage),
        0
      );

      const clones: CanvasElement[] = [];
      for (const el of candidates) {
        const clonedBase = {
          ...structuredClone(el),
          id: idMap.get(el.id)!,
          locked: false,
        } as CanvasElement;
        if (clonedBase.type === 'frame') {
          clonedBase.pageNumber = ++nextFramePage;
        } else if (
          clonedBase.type === 'shape' &&
          (clonedBase.shape === 'line' || clonedBase.shape === 'arrow')
        ) {
          const mappedStart = clonedBase.startBinding
            ? idMap.get(clonedBase.startBinding.elementId)
            : undefined;
          const mappedEnd = clonedBase.endBinding
            ? idMap.get(clonedBase.endBinding.elementId)
            : undefined;
          clonedBase.startBinding = mappedStart ? { elementId: mappedStart } : undefined;
          clonedBase.endBinding = mappedEnd ? { elementId: mappedEnd } : undefined;
        }
        const offsetClone = elementRegistry.transform(clonedBase, {
          dx: 24,
          dy: 24,
          originX: 0,
          originY: 0,
          scaleX: 1,
          scaleY: 1,
        });
        clones.push(offsetClone);
      }

      if (clones.length === 0) return;
      set((state) => {
        const patch: HistoryPatch = { kind: 'add-many', elements: clones };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return {
          elements: [...state.elements, ...clones],
          selectedIds: clones.map((c) => c.id),
          past: nextPast,
          future: [],
        };
      });
      triggerDebouncedSave();
    },

    toggleLockSelected: () => {
      const { selectedIds, elements } = get();
      if (selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      const selected = elements.filter((el) => selectedSet.has(el.id));
      if (selected.length === 0) return;
      const allLocked = selected.every((el) => Boolean(el.locked));
      const updated = selected.map((el) => ({ ...el, locked: !allLocked }));
      get().updateElements(updated);
    },

    deleteSelected: () => {
      const { selectedIds, elements } = get();
      if (selectedIds.length === 0) return;
      const selectedSet = new Set(selectedIds);
      const erasableIds = new Set(
        elements.filter((el) => selectedSet.has(el.id) && !el.locked).map((el) => el.id)
      );
      if (erasableIds.size === 0) return;
      set((state) => ({
        selectedIds: state.selectedIds.filter((id) => !erasableIds.has(id)),
        editingElementId:
          state.editingElementId && erasableIds.has(state.editingElementId)
            ? null
            : state.editingElementId,
      }));
      get().eraseElements(erasableIds);
    },

    bringSelectedToFront: () => {
      const { selectedIds } = get();
      if (selectedIds.length === 0) return;
      let changed = false;
      set((state) => {
        const selectedSet = new Set(selectedIds);
        const unselected: CanvasElement[] = [];
        const picked: CanvasElement[] = [];
        for (const el of state.elements) {
          if (selectedSet.has(el.id)) picked.push(el);
          else unselected.push(el);
        }
        if (picked.length === 0) return state;
        const nextElements = [...unselected, ...picked];
        const beforeIds = state.elements.map((e) => e.id);
        const afterIds = nextElements.map((e) => e.id);
        if (beforeIds.every((id, idx) => id === afterIds[idx])) return state;
        changed = true;
        const patch: HistoryPatch = { kind: 'reorder', beforeIds, afterIds };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return { elements: nextElements, past: nextPast, future: [] };
      });
      if (changed) triggerDebouncedSave();
    },

    sendSelectedToBack: () => {
      const { selectedIds } = get();
      if (selectedIds.length === 0) return;
      let changed = false;
      set((state) => {
        const selectedSet = new Set(selectedIds);
        const unselected: CanvasElement[] = [];
        const picked: CanvasElement[] = [];
        for (const el of state.elements) {
          if (selectedSet.has(el.id)) picked.push(el);
          else unselected.push(el);
        }
        if (picked.length === 0) return state;
        const nextElements = [...picked, ...unselected];
        const beforeIds = state.elements.map((e) => e.id);
        const afterIds = nextElements.map((e) => e.id);
        if (beforeIds.every((id, idx) => id === afterIds[idx])) return state;
        changed = true;
        const patch: HistoryPatch = { kind: 'reorder', beforeIds, afterIds };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return { elements: nextElements, past: nextPast, future: [] };
      });
      if (changed) triggerDebouncedSave();
    },

    eraseElements: (ids) => {
      if (ids.size === 0) return;
      let changed = false;
      set((state) => {
        const removed: { index: number; element: CanvasElement }[] = [];
        const remaining: CanvasElement[] = [];
        for (let i = 0; i < state.elements.length; i++) {
          const el = state.elements[i];
          if (ids.has(el.id)) {
            removed.push({ index: i, element: el });
          } else if (
            el.type === 'shape' &&
            (el.shape === 'line' || el.shape === 'arrow') &&
            ((el.startBinding && ids.has(el.startBinding.elementId)) ||
              (el.endBinding && ids.has(el.endBinding.elementId)))
          ) {
            remaining.push({
              ...el,
              startBinding:
                el.startBinding && ids.has(el.startBinding.elementId) ? undefined : el.startBinding,
              endBinding:
                el.endBinding && ids.has(el.endBinding.elementId) ? undefined : el.endBinding,
            });
          } else {
            remaining.push(el);
          }
        }
        if (removed.length === 0) return state;
        changed = true;
        const patch: HistoryPatch = { kind: 'remove', removed };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return {
          elements: remaining,
          selectedIds: state.selectedIds.filter((id) => !ids.has(id)),
          editingElementId:
            state.editingElementId && ids.has(state.editingElementId)
              ? null
              : state.editingElementId,
          past: nextPast,
          future: [],
        };
      });
      if (changed) triggerDebouncedSave();
    },

    clearBoard: () => {
      let changed = false;
      set((state) => {
        if (state.elements.length === 0) return state;
        changed = true;
        const patch: HistoryPatch = { kind: 'clear', previous: state.elements };
        const nextPast = [...state.past, patch];
        if (nextPast.length > MAX_HISTORY) nextPast.shift();
        return {
          elements: [],
          selectedIds: [],
          editingElementId: null,
          past: nextPast,
          future: [],
        };
      });
      if (changed) triggerDebouncedSave();
    },

    undo: () => {
      let changed = false;
      set((state) => {
        if (state.past.length === 0) return state;
        changed = true;
        const patch = state.past[state.past.length - 1];
        const nextElements = applyUndoPatch(state.elements, patch);
        const validIds = new Set(nextElements.map((e) => e.id));
        return {
          elements: nextElements,
          selectedIds: state.selectedIds.filter((id) => validIds.has(id)),
          editingElementId:
            state.editingElementId && validIds.has(state.editingElementId)
              ? state.editingElementId
              : null,
          past: state.past.slice(0, -1),
          future: [patch, ...state.future].slice(0, MAX_HISTORY),
        };
      });
      if (changed) triggerDebouncedSave();
    },

    redo: () => {
      let changed = false;
      set((state) => {
        if (state.future.length === 0) return state;
        changed = true;
        const [patch, ...restFuture] = state.future;
        const nextElements = applyRedoPatch(state.elements, patch);
        const validIds = new Set(nextElements.map((e) => e.id));
        return {
          elements: nextElements,
          selectedIds: state.selectedIds.filter((id) => validIds.has(id)),
          editingElementId:
            state.editingElementId && validIds.has(state.editingElementId)
              ? state.editingElementId
              : null,
          past: [...state.past, patch].slice(-MAX_HISTORY),
          future: restFuture,
        };
      });
      if (changed) triggerDebouncedSave();
    },

    setCamera: (camera) => {
      set({
        camera: {
          x: camera.x,
          y: camera.y,
          zoom: clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM),
        },
      });
      triggerDebouncedSave();
    },

    zoomAtScreenPoint: (nextZoomRaw, screenX, screenY) => {
      let changed = false;
      set((state) => {
        const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
        const { x, y, zoom } = state.camera;
        if (nextZoom === zoom) return state;
        changed = true;

        const worldX = (screenX - x) / zoom;
        const worldY = (screenY - y) / zoom;
        return {
          camera: {
            x: screenX - worldX * nextZoom,
            y: screenY - worldY * nextZoom,
            zoom: nextZoom,
          },
        };
      });
      if (changed) triggerDebouncedSave();
    },

    resetZoom: (viewportWidth, viewportHeight) => {
      const centerX = viewportWidth / 2;
      const centerY = viewportHeight / 2;
      get().zoomAtScreenPoint(1, centerX, centerY);
    },

    fitToContent: (viewportWidth, viewportHeight) => {
      const { elements } = get();
      const bounds = computeUnionBounds(elements);
      if (!bounds) {
        get().resetZoom(viewportWidth, viewportHeight);
        return;
      }
      const [minX, minY, maxX, maxY] = bounds;
      const contentW = Math.max(40, maxX - minX);
      const contentH = Math.max(40, maxY - minY);
      const pad = Math.min(80, Math.min(viewportWidth, viewportHeight) * 0.14);
      const availW = Math.max(120, viewportWidth - pad * 2);
      const availH = Math.max(120, viewportHeight - pad * 2);
      const nextZoom = clamp(Math.min(availW / contentW, availH / contentH), 0.15, 1.5);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      get().setCamera({
        x: viewportWidth / 2 - cx * nextZoom,
        y: viewportHeight / 2 - cy * nextZoom,
        zoom: nextZoom,
      });
    },

    jumpToFrame: (frameId, viewportWidth, viewportHeight) => {
      const frame = get().elements.find(
        (el): el is FrameElement => el.type === 'frame' && el.id === frameId
      );
      if (!frame) return;
      const padX = Math.min(72, viewportWidth * 0.1);
      const padY = Math.min(88, viewportHeight * 0.14);
      const availW = Math.max(120, viewportWidth - padX * 2);
      const availH = Math.max(120, viewportHeight - padY * 2);
      const nextZoom = clamp(Math.min(availW / frame.width, availH / frame.height), 0.2, 2);
      const cx = frame.x + frame.width / 2;
      const cy = frame.y + frame.height / 2;
      get().setCamera({
        x: viewportWidth / 2 - cx * nextZoom,
        y: viewportHeight / 2 - cy * nextZoom,
        zoom: nextZoom,
      });
    },

    setBackground: (background) => {
      set((state) => {
        persistPrefs(state, { background });
        return { background };
      });
      triggerDebouncedSave();
    },

    toggleTheme: () => {
      set((state) => {
        const nextTheme: ThemeMode = state.theme === 'light' ? 'dark' : 'light';
        persistPrefs(state, { theme: nextTheme });
        return { theme: nextTheme };
      });
    },

    setHoldToSnap: (holdToSnap) => {
      set((state) => {
        persistPrefs(state, { holdToSnap });
        return { holdToSnap };
      });
    },

    setStylusOnly: (stylusOnly) => {
      set((state) => {
        persistPrefs(state, { stylusOnly });
        return { stylusOnly };
      });
    },

    toggleZenMode: () => {
      set((state) => ({ zenMode: !state.zenMode, openPopover: null }));
    },

    setZenMode: (zenMode) => {
      set({ zenMode, openPopover: null });
    },

    setAiConfig: (patch) => {
      set((state) => {
        const next: AiConfig = {
          ...state.aiConfig,
          ...patch,
        };
        saveAiConfig(next);
        return { aiConfig: next };
      });
    },

    setAiSubject: (aiSubject) => {
      try {
        localStorage.setItem(AI_SUBJECT_STORAGE_KEY, aiSubject);
      } catch {
        // Ignore storage errors
      }
      set({ aiSubject });
    },

    togglePopover: (target) => {
      set((state) => ({
        openPopover: state.openPopover === target ? null : target,
      }));
    },

    togglePinTool: (id, maxPinned) => {
      set((state) => {
        const exists = state.pinnedTools.includes(id);
        let next: PinnableToolId[];
        if (exists) {
          next = state.pinnedTools.filter((item) => item !== id);
        } else {
          if (state.pinnedTools.length >= maxPinned) {
            return state;
          }
          next = [...state.pinnedTools, id];
        }
        savePinnedTools(next);
        return { pinnedTools: next };
      });
    },

    toggleRuler: () => {
      set((state) => {
        const nextVisible = !state.ruler.visible;
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
        return {
          ruler: {
            ...state.ruler,
            visible: nextVisible,
            cx: state.ruler.cx ?? vw / 2,
            cy: state.ruler.cy ?? vh / 2,
          },
        };
      });
    },

    setRulerVisible: (visible) => {
      set((state) => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
        return {
          ruler: {
            ...state.ruler,
            visible,
            cx: state.ruler.cx ?? vw / 2,
            cy: state.ruler.cy ?? vh / 2,
          },
        };
      });
    },

    updateRuler: (patch) => {
      set((state) => ({
        ruler: {
          ...state.ruler,
          ...patch,
        },
      }));
    },

    toggleProtractor: () => {
      set((state) => {
        const nextVisible = !state.protractor.visible;
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
        return {
          protractor: {
            ...state.protractor,
            visible: nextVisible,
            cx: state.protractor.cx ?? vw / 2,
            cy: state.protractor.cy ?? vh / 2,
          },
        };
      });
    },

    setProtractorVisible: (visible) => {
      set((state) => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
        return {
          protractor: {
            ...state.protractor,
            visible,
            cx: state.protractor.cx ?? vw / 2,
            cy: state.protractor.cy ?? vh / 2,
          },
        };
      });
    },

    updateProtractor: (patch) => {
      set((state) => ({
        protractor: {
          ...state.protractor,
          ...patch,
        },
      }));
    },

    toggleCalculator: () => {
      set((state) => ({ calculatorOpen: !state.calculatorOpen }));
    },

    setCalculatorOpen: (calculatorOpen) => {
      set({ calculatorOpen });
    },

    togglePomodoro: () => {
      set((state) => ({ pomodoroOpen: !state.pomodoroOpen }));
    },

    setPomodoroOpen: (pomodoroOpen) => {
      set({ pomodoroOpen });
    },

    togglePdfPanel: () => {
      set((state) => ({ pdfPanelOpen: !state.pdfPanelOpen }));
    },

    setPdfPanelOpen: (pdfPanelOpen) => {
      set({ pdfPanelOpen });
    },

    toggleFormulasPanel: () => {
      set((state) => {
        if (state.formulasPanelOpen && state.formulasActiveTab === 'graph') {
          return { formulasPanelOpen: true, formulasActiveTab: 'derivatives' };
        }
        return {
          formulasPanelOpen: !state.formulasPanelOpen,
          ...(state.formulasActiveTab === 'graph' && !state.formulasPanelOpen
            ? { formulasActiveTab: 'derivatives' }
            : {}),
        };
      });
    },

    openGraphPlotterTab: () => {
      set((state) => {
        if (state.formulasPanelOpen && state.formulasActiveTab === 'graph') {
          return { formulasPanelOpen: false };
        }
        return { formulasPanelOpen: true, formulasActiveTab: 'graph' };
      });
    },

    setFormulasActiveTab: (formulasActiveTab) => {
      set({ formulasActiveTab });
    },

    closeFormulasPanel: () => {
      set({ formulasPanelOpen: false });
    },

    toggleAiPanel: () => {
      set((state) => ({ aiPanelOpen: !state.aiPanelOpen }));
    },

    setAiPanelOpen: (aiPanelOpen) => {
      set({ aiPanelOpen });
    },

    captureAiRegion: async (worldBounds) => {
      const { elements, theme } = get();
      const blob = await exportBoardRegionWebPBlob(elements, worldBounds, theme);
      if (!blob) return;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(new Error('Failed to encode WebP'));
        reader.readAsDataURL(blob);
      });
      if (!dataUrl) return;
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] ?? '' : dataUrl;
      set({
        aiPanelOpen: true,
        aiSnippedImage: { previewUrl: dataUrl, base64 },
      });
    },

    clearAiSnippedImage: () => {
      set({ aiSnippedImage: null });
    },
  };
});
