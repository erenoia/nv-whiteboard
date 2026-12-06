import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Copy,
  Crop,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  PlusCircle,
  RotateCcw,
  Send,
  ShieldAlert,
  Sigma,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n';
import {
  clearAllAiHistory,
  createAiSessionId,
  deleteAiHistorySession,
  deriveAiSessionTitle,
  listAiHistorySessions,
  loadActiveAiChats,
  saveActiveAiChat,
  upsertAiHistorySession,
  type AiChatMessage as ChatMessage,
  type AiChatSession,
} from '../storage/aiHistoryDb';
import { useWhiteboardStore, type AiSubject } from '../store/whiteboardStore';
import { getApiUrl } from '../utils/apiBase';
import { captureAutoBoardSnapshotBase64, extractBoardContext } from '../utils/boardContext';
import { parseAiSolutionBlocks, processSuperscriptInputChange } from '../utils/mathFormat';

const LazyRichMathMessage = lazy(() => import('./ai/RichMathMessage'));

function buildLocalSubjectInstruction(subject: AiSubject): string {
  const latexRule =
    'Always respond in the same language as the user (e.g. Arabic, English, French, Spanish, German, Chinese, Portuguese, Turkish). ' +
    'Keep explanations focused, accurate, and well-paced. ' +
    'ALWAYS format every exponent, fraction, root, Greek letter, and math/physics symbol in proper LaTeX ($5^{2}$, $\\pi$, $\\frac{1}{2}$, $\\theta$, $\\times$, $\\sqrt{x}$, $\\Delta$, $10^{-6}$) using $...$ for inline math and $$...$$ for display equations — NEVER write raw ^ characters like 5^2 or x^2 in plain text or backticks, and never write pi or 2*sin(30) unformatted in prose.';
  switch (subject) {
    case 'math':
      return (
        'You are a clear, concise step-by-step algebra, calculus, and trigonometry tutor inside erenoia Whiteboard. ' +
        'Explicitly verify degrees vs radians when trigonometric functions appear, and check final results. ' +
        latexRule
      );
    case 'physics':
      return (
        'You are a structured physics and engineering tutor inside erenoia Whiteboard. ' +
        'List given values, state the governing formula, maintain consistent SI units, and show concise substitution. ' +
        latexRule
      );
    case 'science':
      return (
        'You are a clear, concise science tutor inside erenoia Whiteboard. ' +
        'Use structured bullet points and balanced scientific/chemical formulas. ' +
        latexRule
      );
    default:
      return (
        'You are a fast, helpful multilingual study assistant inside erenoia Whiteboard. ' +
        latexRule
      );
  }
}

function extractOpenAiChunkText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part) {
          const val = (part as { text?: unknown }).text;
          return typeof val === 'string' ? val : '';
        }
        return '';
      })
      .join('');
  }
  return '';
}

export function AiAssistantDrawer() {
  const { t, locale } = useTranslation();
  const aiPanelOpen = useWhiteboardStore((s) => s.aiPanelOpen);
  const setAiPanelOpen = useWhiteboardStore((s) => s.setAiPanelOpen);
  const aiSnippedImage = useWhiteboardStore((s) => s.aiSnippedImage);
  const clearAiSnippedImage = useWhiteboardStore((s) => s.clearAiSnippedImage);
  const activeTool = useWhiteboardStore((s) => s.activeTool);
  const selectTool = useWhiteboardStore((s) => s.selectTool);
  const isOnline = useWhiteboardStore((s) => s.isOnline);
  const aiConfig = useWhiteboardStore((s) => s.aiConfig);
  const aiSubject = useWhiteboardStore((s) => s.aiSubject);
  const setAiSubject = useWhiteboardStore((s) => s.setAiSubject);
  const elements = useWhiteboardStore((s) => s.elements);
  const camera = useWhiteboardStore((s) => s.camera);
  const activeBoardTitle = useWhiteboardStore((s) => s.activeBoardTitle);
  const insertFormulaToBoard = useWhiteboardStore((s) => s.insertFormulaToBoard);
  const insertAiSolutionToBoard = useWhiteboardStore((s) => s.insertAiSolutionToBoard);
  const theme = useWhiteboardStore((s) => s.theme);

  const [readBoardContext, setReadBoardContext] = useState(true);
  const boardSummary = useMemo(
    () => extractBoardContext(elements, activeBoardTitle),
    [elements, activeBoardTitle]
  );
  const hasBoardContent = boardSummary.readableCount > 0 || boardSummary.visualCount > 0;

  const [messagesBySubject, setMessagesBySubject] = useState<Record<AiSubject, ChatMessage[]>>({
    general: [],
    math: [],
    physics: [],
    science: [],
  });
  const [historySessions, setHistorySessions] = useState<AiChatSession[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [promptSupMode, setPromptSupMode] = useState(false);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [elapsedSecLive, setElapsedSecLive] = useState(0);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [streamingSubject, setStreamingSubject] = useState<AiSubject | null>(null);
  const [errorBySubject, setErrorBySubject] = useState<Partial<Record<AiSubject, string | null>>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [drawerWidth, setDrawerWidth] = useState(410);
  const resizeDragRef = useRef<{ startX: number; startW: number } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<{ prompt: string; subject: AiSubject } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef(messagesBySubject);
  const sessionIdsRef = useRef<Record<AiSubject, string>>({
    general: createAiSessionId(),
    math: createAiSessionId(),
    physics: createAiSessionId(),
    science: createAiSessionId(),
  });
  const sessionCreatedAtRef = useRef<Record<AiSubject, number>>({
    general: Date.now(),
    math: Date.now(),
    physics: Date.now(),
    science: Date.now(),
  });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadActiveAiChats(), listAiHistorySessions()]).then(
      ([activeChats, sessions]) => {
        if (cancelled) return;
        const subjects: readonly AiSubject[] = ['general', 'math', 'physics', 'science'];
        for (const subj of subjects) {
          if (messagesRef.current[subj].length === 0) {
            sessionIdsRef.current[subj] = activeChats[subj].sessionId;
            sessionCreatedAtRef.current[subj] =
              activeChats[subj].messages[0]?.createdAt ?? Date.now();
          }
        }
        setMessagesBySubject((prev) => {
          const next = {
            general: prev.general.length > 0 ? prev.general : activeChats.general.messages,
            math: prev.math.length > 0 ? prev.math : activeChats.math.messages,
            physics: prev.physics.length > 0 ? prev.physics : activeChats.physics.messages,
            science: prev.science.length > 0 ? prev.science : activeChats.science.messages,
          };
          messagesRef.current = next;
          return next;
        });
        setHistorySessions(sessions);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const quickActions = useMemo(
    () =>
      locale === 'ar'
        ? [
            {
              label: t.ai.quickActions.explainBoard,
              prompt: 'اقرأ ما على السبورة الآن واشرح الفكرة والموضوع خطوة بخطوة بشكل منظم.',
            },
            {
              label: t.ai.quickActions.solveStep,
              prompt: 'حل المسألة الموجودة على السبورة خطوة بخطوة مع توضيح القوانين والنتيجة النهائية.',
            },
            {
              label: t.ai.quickActions.checkWork,
              prompt: 'راجع الحل أو الخطوات المكتوبة على السبورة وصحح أي خطأ إن وجد.',
            },
            {
              label: t.ai.quickActions.quizMe,
              prompt: 'اعطني سؤال تدريب سريع مع خيارات أو خطوات بناءً على موضوع السبورة الحالية.',
            },
          ]
        : [
            {
              label: t.ai.quickActions.explainBoard,
              prompt: 'Read everything on the board and explain the topic and scope clearly in structured sections.',
            },
            {
              label: t.ai.quickActions.solveStep,
              prompt: 'Solve the problem shown on the board step-by-step and highlight the final answer.',
            },
            {
              label: t.ai.quickActions.checkWork,
              prompt: 'Review my work on the board, verify each step, and point out any mistakes if present.',
            },
            {
              label: t.ai.quickActions.quizMe,
              prompt: 'Create a quick practice question based on the current board topic to test my understanding.',
            },
          ],
    [locale, t.ai.quickActions]
  );

  if (!aiPanelOpen) return null;

  const messages = messagesBySubject[aiSubject];
  const errorMsg = errorBySubject[aiSubject] ?? null;
  const setSubjectError = (subject: AiSubject, message: string | null) => {
    setErrorBySubject((prev) => ({ ...prev, [subject]: message }));
  };

  const persistSubjectThread = (subject: AiSubject, list: ChatMessage[]) => {
    const sid = sessionIdsRef.current[subject];
    const createdAt = sessionCreatedAtRef.current[subject] || Date.now();
    sessionCreatedAtRef.current[subject] = createdAt;
    void saveActiveAiChat(subject, sid, list);
    if (list.length > 0) {
      const session: AiChatSession = {
        id: sid,
        subject,
        title: deriveAiSessionTitle(list),
        messages: list,
        createdAt,
        updatedAt: Date.now(),
      };
      void upsertAiHistorySession(session).then(() => {
        setHistorySessions((curr) =>
          [session, ...curr.filter((s) => s.id !== sid)].slice(0, 60)
        );
      });
    }
  };

  const darkMode = theme === 'dark';
  const isSnipping = activeTool === 'ai-snip';
  const isLocalMode = aiConfig.mode === 'local';
  const isOfflineBlocked = !isOnline && !isLocalMode;

  const scrollToBottom = () => {
    window.setTimeout(() => {
      listRef.current?.scrollTo({
        top: listRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }, 30);
  };

  const upsertStreamingMessage = (
    targetSubject: AiSubject,
    msgId: string,
    delta: string,
    modelName?: string,
    durationSec?: number,
    persist = false
  ) => {
    setMessagesBySubject((prev) => {
      const list = prev[targetSubject];
      const idx = list.findIndex((m) => m.id === msgId);
      let nextList: ChatMessage[];
      if (idx === -1) {
        nextList = [
          ...list,
          {
            id: msgId,
            role: 'model',
            text: delta,
            model: modelName,
            durationSec,
            createdAt: Date.now(),
          },
        ];
      } else {
        nextList = [...list];
        const existing = nextList[idx];
        nextList[idx] = {
          ...existing,
          text: existing.text + delta,
          model: modelName || existing.model,
          durationSec: durationSec ?? existing.durationSec,
        };
      }
      const nextAll = { ...prev, [targetSubject]: nextList };
      messagesRef.current = nextAll;
      if (persist) {
        persistSubjectThread(targetSubject, nextList);
      }
      return nextAll;
    });
  };

  const handleNewChat = () => {
    const newId = createAiSessionId();
    sessionIdsRef.current[aiSubject] = newId;
    sessionCreatedAtRef.current[aiSubject] = Date.now();
    setMessagesBySubject((prev) => {
      const nextAll = { ...prev, [aiSubject]: [] };
      messagesRef.current = nextAll;
      return nextAll;
    });
    setSubjectError(aiSubject, null);
    void saveActiveAiChat(aiSubject, newId, []);
  };

  const handleLoadSession = (session: AiChatSession) => {
    sessionIdsRef.current[session.subject] = session.id;
    sessionCreatedAtRef.current[session.subject] = session.createdAt;
    setMessagesBySubject((prev) => {
      const nextAll = { ...prev, [session.subject]: session.messages };
      messagesRef.current = nextAll;
      return nextAll;
    });
    setSubjectError(session.subject, null);
    void saveActiveAiChat(session.subject, session.id, session.messages);
    setAiSubject(session.subject);
    setShowHistory(false);
    scrollToBottom();
  };

  const handleDeleteSession = async (sessionId: string) => {
    await deleteAiHistorySession(sessionId);
    setHistorySessions((prev) => prev.filter((s) => s.id !== sessionId));
  };

  const handleClearAllHistory = async () => {
    await clearAllAiHistory();
    setHistorySessions([]);
  };

  const handleSend = async (overridePrompt?: string) => {
    if (isOfflineBlocked || loading) return;
    const trimmed = (overridePrompt ?? prompt).trim();
    if (!trimmed && !aiSnippedImage) return;

    const targetSubject = aiSubject;
    setMinimized(false);
    setShowHistory(false);
    setSubjectError(targetSubject, null);
    lastRequestRef.current = { prompt: trimmed || t.ai.snipArea, subject: targetSubject };
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setElapsedSecLive(0);
    const elapsedTimer = window.setInterval(() => {
      setElapsedSecLive((prev) => Number((prev + 0.2).toFixed(1)));
    }, 200);
    const userMsg: ChatMessage = {
      id: `${Date.now()}-u`,
      role: 'user',
      text: trimmed || t.ai.snipArea,
      imagePreview: aiSnippedImage?.previewUrl,
      createdAt: Date.now(),
    };
    const manualSnipBase64 = aiSnippedImage?.base64;
    const priorMessages = messagesBySubject[targetSubject].slice(-6);
    const modelMsgId = `${Date.now()}-m`;
    const startedAt = performance.now();

    setMessagesBySubject((prev) => {
      const nextList = [...prev[targetSubject], userMsg];
      const nextAll = { ...prev, [targetSubject]: nextList };
      messagesRef.current = nextAll;
      persistSubjectThread(targetSubject, nextList);
      return nextAll;
    });
    if (!overridePrompt) {
      setPrompt('');
      setPromptSupMode(false);
    }
    clearAiSnippedImage();
    setLoading(true);
    setStreamingId(modelMsgId);
    setStreamingSubject(targetSubject);
    scrollToBottom();

    try {
      // Automatically capture handwritten strokes/diagrams/images when Reading Board is active
      const autoBoardBase64 =
        !manualSnipBase64 && readBoardContext && boardSummary.visualCount > 0
          ? await captureAutoBoardSnapshotBase64(elements, camera, theme)
          : null;
      const attachedBase64 = manualSnipBase64 || autoBoardBase64 || undefined;

      const useDirectClientCall = isLocalMode || aiConfig.mode === 'byok';
      if (useDirectClientCall) {
        const directBase = isLocalMode
          ? (aiConfig.localBaseUrl || 'http://localhost:11434/v1').trim().replace(/\/+$/, '')
          : (aiConfig.byokBaseUrl || 'https://openrouter.ai/api/v1').trim().replace(/\/+$/, '');
        const directModel = isLocalMode
          ? aiConfig.localModel.trim() || 'gemma4'
          : aiConfig.byokModel.trim() || 'nvidia/nemotron-3-ultra-550b-a55b:free';
        const directHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (!isLocalMode && aiConfig.byokApiKey.trim()) {
          directHeaders.Authorization = `Bearer ${aiConfig.byokApiKey.trim()}`;
        }
        const historyMessages = priorMessages.map((m) => ({
          role: m.role === 'model' ? ('assistant' as const) : ('user' as const),
          content: m.text,
        }));
        const userContent = attachedBase64
          ? [
              {
                type: 'text' as const,
                text: trimmed || 'Analyze this board selection and explain clearly.',
              },
              {
                type: 'image_url' as const,
                image_url: { url: `data:image/webp;base64,${attachedBase64}` },
              },
            ]
          : trimmed;

        const boardCtxText =
          readBoardContext && boardSummary.text ? boardSummary.text : '';
        const localSystemPrompt = boardCtxText
          ? `${buildLocalSubjectInstruction(targetSubject)}\n\nCURRENT WHITEBOARD CONTEXT:\n${boardCtxText}`
          : buildLocalSubjectInstruction(targetSubject);

        const res = await fetch(`${directBase}/chat/completions`, {
          method: 'POST',
          signal: controller.signal,
          headers: directHeaders,
          body: JSON.stringify({
            model: directModel,
            messages: [
              { role: 'system', content: localSystemPrompt },
              ...historyMessages,
              { role: 'user', content: userContent },
            ],
            temperature: 0.3,
            max_tokens: 1000,
            stream: true,
          }),
        });

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';
          let activeModel = directModel;
          let receivedStreamText = false;

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? '';

              let chunkDelta = '';
              let chunkError: string | null = null;
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith('data:')) continue;
                const payloadStr = line.slice(5).trim();
                if (!payloadStr || payloadStr === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(payloadStr) as {
                    model?: string;
                    error?: { message?: string } | string;
                    choices?: Array<{
                      delta?: { content?: unknown };
                      message?: { content?: unknown };
                    }>;
                  };
                  if (parsed.error) {
                    chunkError =
                      typeof parsed.error === 'string'
                        ? parsed.error
                        : parsed.error.message || 'AI stream returned an error';
                    continue;
                  }
                  if (parsed.model) activeModel = parsed.model;
                  const deltaText =
                    extractOpenAiChunkText(parsed.choices?.[0]?.delta?.content) ||
                    extractOpenAiChunkText(parsed.choices?.[0]?.message?.content);
                  if (deltaText) chunkDelta += deltaText;
                } catch {
                  // Ignore partial SSE chunk
                }
              }

              if (chunkError) {
                setSubjectError(targetSubject, chunkError);
              }
              if (chunkDelta) {
                receivedStreamText = true;
                upsertStreamingMessage(targetSubject, modelMsgId, chunkDelta, activeModel);
              }
            }
          } finally {
            reader.releaseLock();
          }

          if (receivedStreamText) {
            const elapsedSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));
            upsertStreamingMessage(targetSubject, modelMsgId, '', activeModel, elapsedSec, true);
          } else {
            setSubjectError(targetSubject, 'AI provider returned an empty response');
          }
        } else {
          const data = (await res.json().catch(() => ({}))) as {
            model?: string;
            choices?: Array<{ message?: { content?: unknown } }>;
            error?: { message?: string };
          };
          const reply = extractOpenAiChunkText(data.choices?.[0]?.message?.content).trim();
          if (!res.ok || !reply) {
            setSubjectError(
              targetSubject,
              data.error?.message || `AI provider request failed (${res.status})`
            );
          } else {
            const elapsedSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));
            upsertStreamingMessage(
              targetSubject,
              modelMsgId,
              reply,
              data.model || directModel,
              elapsedSec,
              true
            );
          }
        }
      } else {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        };

        const res = await fetch(getApiUrl('/api/ai/ask'), {
          method: 'POST',
          signal: controller.signal,
          headers,
          body: JSON.stringify({
            prompt: trimmed,
            subject: targetSubject,
            stream: true,
            ...(readBoardContext && boardSummary.text
              ? { boardContext: boardSummary.text }
              : {}),
            ...(attachedBase64
              ? { imageBase64: attachedBase64, mimeType: 'image/webp' }
              : {}),
            history: priorMessages.map((m) => ({ role: m.role, text: m.text })),
          }),
        });

        const contentType = res.headers.get('content-type') || '';

        if (res.ok && contentType.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';
          let activeModel: string | undefined;
          let streamErr: string | null = null;
          let receivedAnyText = false;

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? '';

              let chunkDelta = '';
              let isDoneEvent = false;
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith('data:')) continue;
                const payloadStr = line.slice(5).trim();
                if (!payloadStr || payloadStr === '[DONE]') {
                  isDoneEvent = true;
                  continue;
                }
                try {
                  const parsed = JSON.parse(payloadStr) as {
                    delta?: string;
                    model?: string;
                    done?: boolean;
                    error?: string;
                  };
                  if (parsed.error) {
                    streamErr = parsed.error;
                    break;
                  }
                  if (parsed.model) activeModel = parsed.model;
                  if (parsed.delta) {
                    chunkDelta += parsed.delta;
                    receivedAnyText = true;
                  }
                  if (parsed.done) isDoneEvent = true;
                } catch {
                  // Ignore partial JSON lines
                }
              }

              if (chunkDelta) {
                upsertStreamingMessage(targetSubject, modelMsgId, chunkDelta, activeModel);
              }
              if (streamErr || isDoneEvent) break;
            }
          } finally {
            reader.releaseLock();
          }

          if (streamErr && !receivedAnyText) {
            setSubjectError(targetSubject, streamErr);
          } else if (receivedAnyText) {
            const elapsedSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));
            upsertStreamingMessage(targetSubject, modelMsgId, '', activeModel, elapsedSec, true);
          } else {
            setSubjectError(targetSubject, 'Empty response from AI provider');
          }
        } else {
          const data = (await res.json().catch(() => ({}))) as {
            reply?: string;
            model?: string;
            error?: string;
          };

          if (!res.ok || !data.reply) {
            setSubjectError(targetSubject, data.error || 'Request failed');
          } else {
            const elapsedSec = Number(((performance.now() - startedAt) / 1000).toFixed(1));
            upsertStreamingMessage(
              targetSubject,
              modelMsgId,
              data.reply,
              data.model,
              elapsedSec,
              true
            );
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setSubjectError(targetSubject, t.ai.cancelledHint);
      } else {
        setSubjectError(
          targetSubject,
          isLocalMode
            ? 'Could not reach local model. Ensure Ollama/LM Studio is running (with OLLAMA_ORIGINS=*).'
            : 'Network error reaching AI service.'
        );
      }
    } finally {
      window.clearInterval(elapsedTimer);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      persistSubjectThread(targetSubject, messagesRef.current[targetSubject]);
      setLoading(false);
      setStreamingId(null);
      setStreamingSubject(null);
      scrollToBottom();
    }
  };

  const handleStopRequest = () => {
    abortControllerRef.current?.abort();
  };

  const handleRetryLast = () => {
    const last = lastRequestRef.current;
    if (!last || loading) return;
    if (last.subject !== aiSubject) {
      setAiSubject(last.subject);
    }
    void handleSend(last.prompt);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleInsertReply = (text: string, mode: 'all' | 'formulas-only' = 'all') => {
    const trimmed = text.trim();
    if (!trimmed) return;
    insertAiSolutionToBoard(trimmed, mode);
  };

  const subjectOptions: Array<{ id: AiSubject; label: string }> = [
    { id: 'general', label: t.ai.subjects.general },
    { id: 'math', label: t.ai.subjects.math },
    { id: 'physics', label: t.ai.subjects.physics },
    { id: 'science', label: t.ai.subjects.science },
  ];

  const hasVisibleStreamingContent =
    streamingId !== null && messages.some((m) => m.id === streamingId && m.text.length > 0);

  const startDrawerResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    resizeDragRef.current = { startX: e.clientX, startW: drawerWidth };
  };

  const moveDrawerResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeDragRef.current) return;
    const isRtl = document.documentElement.dir === 'rtl';
    const delta = isRtl
      ? e.clientX - resizeDragRef.current.startX
      : resizeDragRef.current.startX - e.clientX;
    setDrawerWidth(Math.max(300, Math.min(620, Math.round(resizeDragRef.current.startW + delta))));
  };

  const endDrawerResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeDragRef.current) return;
    resizeDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  return (
    <aside
      data-canvas-ui="modal"
      style={{
        ...(minimized
          ? {}
          : { top: 'max(4rem, calc(env(safe-area-inset-top) + 3.25rem))', width: `min(${drawerWidth}px, calc(100vw - 1.5rem))` }),
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto fixed right-[max(0.75rem,env(safe-area-inset-right))] bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.25rem)] z-40 flex flex-col rounded-2xl border shadow-2xl backdrop-blur-xl sm:right-[calc(max(0.75rem,env(safe-area-inset-right))+3.5rem)] sm:bottom-[calc(max(1rem,env(safe-area-inset-bottom))+3.75rem)] ${
        minimized ? 'w-auto min-w-[230px]' : ''
      } ${
        darkMode
          ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
          : 'border-zinc-200/90 bg-white/95 text-zinc-800'
      }`}
    >
      {!minimized && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag to resize"
          onPointerDown={startDrawerResize}
          onPointerMove={moveDrawerResize}
          onPointerUp={endDrawerResize}
          onPointerCancel={endDrawerResize}
          className="absolute inset-y-4 inset-s-0 hidden w-2 cursor-ew-resize rounded-s-2xl hover:bg-blue-500/20 sm:block"
        />
      )}

      {/* Header */}
      <div
        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 ${
          minimized ? '' : 'border-b'
        } ${
          darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-blue-500" />
          <span className="text-xs font-semibold">{t.ai.title}</span>
          {aiConfig.mode !== 'default' && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                darkMode
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {aiConfig.mode === 'local' ? t.ai.localActive : t.ai.byokActive}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title={t.ai.history}
            aria-label={t.ai.history}
            aria-pressed={showHistory}
            onClick={() => setShowHistory((prev) => !prev)}
            className={`relative flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors ${
              showHistory
                ? 'bg-blue-600 text-white'
                : darkMode
                  ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                  : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            {historySessions.length > 0 && (
              <span className="text-[10px] opacity-80">{historySessions.length}</span>
            )}
          </button>

          {!showHistory && messages.length > 0 && (
            <button
              type="button"
              title={t.ai.clearChat}
              aria-label={t.ai.clearChat}
              onClick={handleNewChat}
              className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                darkMode
                  ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                  : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
              }`}
            >
              <SquarePen className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            title={minimized ? t.ai.expandPanel : t.ai.minimizePanel}
            aria-label={minimized ? t.ai.expandPanel : t.ai.minimizePanel}
            onClick={() => setMinimized((prev) => !prev)}
            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
              darkMode
                ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            {minimized ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <Minimize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            aria-label="Close AI assistant"
            onClick={() => setAiPanelOpen(false)}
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

      {!minimized && (
        <>

      {/* Subject Mode Selector & Board Context Indicator */}
      {!showHistory && (
        <div
          className={`border-b px-3 py-1.5 ${
            darkMode ? 'border-zinc-800/80 bg-zinc-900/50' : 'border-zinc-200/60 bg-zinc-50/70'
          }`}
        >
          <div className="grid grid-cols-4 gap-1">
            {subjectOptions.map((opt) => {
              const active = aiSubject === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAiSubject(opt.id)}
                  aria-pressed={active}
                  className={`min-w-0 truncate rounded-full px-1.5 py-1 text-center text-[10.5px] font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : darkMode
                        ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                        : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {hasBoardContent && (
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setReadBoardContext((prev) => !prev)}
                aria-pressed={readBoardContext}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  readBoardContext
                    ? darkMode
                      ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : darkMode
                      ? 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                      : 'bg-zinc-200/70 text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <BookOpen className="h-3 w-3 shrink-0" />
                <span>
                  {readBoardContext ? t.ai.readingBoard : t.ai.readingBoardOff}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {showHistory ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div
            className={`flex items-center justify-between gap-2 border-b px-3 py-2 ${
              darkMode ? 'border-zinc-800/80 bg-zinc-900/50' : 'border-zinc-200/60 bg-zinc-50/70'
            }`}
          >
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                darkMode
                  ? 'text-zinc-200 hover:bg-zinc-800'
                  : 'text-zinc-700 hover:bg-zinc-200/70'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
              <span>{t.ai.backToChat}</span>
            </button>

            <span className="text-[10px] opacity-60">{t.ai.savedLocallyHint}</span>

            {historySessions.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearAllHistory()}
                title={t.ai.clearHistory}
                className="rounded-lg px-2 py-1 text-[10.5px] font-medium text-red-500 hover:bg-red-500/10"
              >
                {t.ai.clearHistory}
              </button>
            )}
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {historySessions.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center opacity-65">
                <History className="h-7 w-7 text-blue-500" />
                <p className="text-xs leading-relaxed">{t.ai.historyEmpty}</p>
              </div>
            ) : (
              historySessions.map((session) => {
                const subjLabel = t.ai.subjects[session.subject];
                const isActiveSession =
                  sessionIdsRef.current[session.subject] === session.id;
                const timeStr = new Intl.DateTimeFormat(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(session.updatedAt);

                return (
                  <div
                    key={session.id}
                    className={`group flex items-center justify-between gap-2 rounded-xl border p-2.5 transition-colors ${
                      isActiveSession
                        ? darkMode
                          ? 'border-blue-500/50 bg-blue-500/10'
                          : 'border-blue-300 bg-blue-50/70'
                        : darkMode
                          ? 'border-zinc-800 bg-zinc-800/50 hover:border-zinc-700'
                          : 'border-zinc-200/80 bg-zinc-50 hover:border-zinc-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadSession(session)}
                      className="min-w-0 flex-1 text-start"
                    >
                      <div className="mb-1 flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${
                            darkMode
                              ? 'bg-blue-500/20 text-blue-300'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {subjLabel}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] opacity-55">
                          <Clock className="h-2.5 w-2.5" />
                          {timeStr}
                        </span>
                        <span className="text-[10px] opacity-50">
                          · {session.messages.length}
                        </span>
                      </div>
                      <div dir="auto" className="truncate text-xs font-medium">
                        {session.title}
                      </div>
                    </button>

                    <button
                      type="button"
                      title={t.ai.deleteSession}
                      aria-label={t.ai.deleteSession}
                      onClick={() => void handleDeleteSession(session.id)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 opacity-75 hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>

      {/* Offline Banner */}
      {isOfflineBlocked && (
        <div
          className={`mx-3 mt-2.5 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
            darkMode
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t.ai.offlineNotice}</span>
        </div>
      )}

      {/* Snipping Active Hint */}
      {isSnipping && (
        <div className="mx-3 mt-2.5 flex items-center justify-between rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-2 text-xs font-medium text-blue-500">
          <span>{t.ai.snipActiveHint}</span>
          <button type="button" onClick={() => selectTool('pen-1')}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Messages Feed */}
      <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center opacity-65">
            <Sparkles className="h-7 w-7 text-blue-500" />
            <p className="text-xs leading-relaxed">{t.ai.emptyPrompt}</p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-2xl border p-2.5 ${
                msg.role === 'user'
                  ? darkMode
                    ? 'ms-6 border-blue-500/30 bg-blue-500/15 text-zinc-100'
                    : 'ms-6 border-blue-200 bg-blue-50/75 text-zinc-900'
                  : darkMode
                    ? 'me-3 border-zinc-800 bg-zinc-800/60 text-zinc-100'
                    : 'me-3 border-zinc-200/80 bg-zinc-50 text-zinc-800'
              }`}
            >
              {msg.imagePreview && (
                <img
                  src={msg.imagePreview}
                  alt="Snipped board region"
                  className="mb-2 max-h-32 w-full rounded-lg border border-black/10 bg-white object-contain"
                />
              )}

              <Suspense
                fallback={
                  <div className="whitespace-pre-wrap text-xs leading-relaxed">
                    {msg.text}
                  </div>
                }
              >
                <LazyRichMathMessage
                  text={msg.text}
                  darkMode={darkMode}
                  insertFormulaLabel={t.ai.insertFormula}
                  onInsertFormula={insertFormulaToBoard}
                />
              </Suspense>

              {msg.role === 'model' && (
                <div
                  className={`mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t pt-1.5 ${
                    darkMode ? 'border-white/10' : 'border-black/5'
                  }`}
                >
                  <div className="flex min-w-0 max-w-[175px] items-center gap-1 text-[9.5px] opacity-60">
                    <span className="truncate">
                      {msg.model ? msg.model.replace(/:free$/, '') : ''}
                    </span>
                    {msg.durationSec !== undefined && (
                      <span className="shrink-0">· {msg.durationSec}s</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.text)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium transition-colors ${
                        darkMode
                          ? 'text-zinc-300 hover:bg-zinc-700'
                          : 'text-zinc-600 hover:bg-zinc-200/70'
                      }`}
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          <span>{t.ai.copied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>{t.ai.copy}</span>
                        </>
                      )}
                    </button>

                    {parseAiSolutionBlocks(msg.text).some((b) => b.kind === 'formula') && (
                      <button
                        type="button"
                        onClick={() => handleInsertReply(msg.text, 'formulas-only')}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-medium transition-colors ${
                          darkMode
                            ? 'bg-zinc-700/60 text-zinc-200 hover:bg-zinc-700'
                            : 'bg-zinc-200/70 text-zinc-700 hover:bg-zinc-200'
                        }`}
                      >
                        <Sigma className="h-3 w-3" />
                        <span>{t.ai.insertFormulasOnly}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleInsertReply(msg.text, 'all')}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                        darkMode
                          ? 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'
                          : 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                      }`}
                    >
                      <PlusCircle className="h-3 w-3" />
                      <span>{t.ai.insertToBoard}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}

        {loading && streamingSubject === aiSubject && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-500/20 bg-blue-500/5 px-2.5 py-1.5 text-xs">
            <div className="flex items-center gap-2 opacity-80">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />
              <span>
                {hasVisibleStreamingContent ? 'Streaming' : t.ai.thinking} ({elapsedSecLive.toFixed(1)}s)
              </span>
            </div>
            <button
              type="button"
              onClick={handleStopRequest}
              className="inline-flex items-center gap-1 rounded-lg bg-red-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-red-500 hover:bg-red-500/25"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>{t.ai.stopRequest}</span>
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-500">
            <span className="flex-1">{errorMsg}</span>
            {lastRequestRef.current && (
              <button
                type="button"
                onClick={handleRetryLast}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-500/15 px-2 py-1 text-[10.5px] font-semibold hover:bg-red-500/25 ${
                  darkMode ? 'text-red-300' : 'text-red-600'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{t.ai.retryRequest}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Input, Quick Actions & Vision Snip Controls */}
      <div
        className={`border-t p-2.5 ${
          darkMode ? 'border-zinc-800' : 'border-zinc-200/80'
        }`}
      >
        {hasBoardContent && !isOfflineBlocked && (
          <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-0.5">
            {quickActions.map((act) => (
              <button
                key={act.label}
                type="button"
                disabled={loading}
                onClick={() => void handleSend(act.prompt)}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors disabled:opacity-45 ${
                  darkMode
                    ? 'border-zinc-700/80 bg-zinc-800/70 text-zinc-200 hover:border-blue-500/50 hover:bg-blue-500/15 hover:text-blue-300'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-blue-400/60 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                {act.label}
              </button>
            ))}
          </div>
        )}

        {!isLocalMode && (aiSnippedImage || (readBoardContext && boardSummary.visualCount > 0)) && (
          <div
            className={`mb-2 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10.5px] ${
              darkMode
                ? 'bg-amber-500/10 text-amber-300'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>{t.ai.privacyNotice}</span>
          </div>
        )}

        {aiSnippedImage && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 p-1.5">
            <img
              src={aiSnippedImage.previewUrl}
              alt="Captured board area"
              className="h-10 w-16 rounded-md bg-white object-contain"
            />
            <span className="flex-1 truncate text-[11px] font-medium text-blue-500">
              {t.ai.snipArea}
            </span>
            <button
              type="button"
              aria-label="Remove attached image"
              onClick={clearAiSnippedImage}
              className={`rounded-full p-1 ${
                darkMode ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-end gap-1.5">
          <button
            type="button"
            disabled={isOfflineBlocked}
            title={t.ai.snipArea}
            aria-label={t.ai.snipArea}
            onClick={() => selectTool(isSnipping ? 'pen-1' : 'ai-snip')}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              isSnipping
                ? 'border-blue-500 bg-blue-600 text-white'
                : darkMode
                  ? 'border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40'
            }`}
          >
            <Crop className="h-4 w-4" />
          </button>

          <textarea
            ref={promptInputRef}
            rows={1}
            dir="auto"
            disabled={isOfflineBlocked}
            value={prompt}
            onChange={(e) => {
              const el = e.target;
              const processed = processSuperscriptInputChange({
                prevValue: prompt,
                nextValue: el.value,
                selectionStart: el.selectionStart,
                supMode: promptSupMode,
              });
              setPrompt(processed.value);
              setPromptSupMode(processed.nextSupMode);
              if (processed.nextCursor !== null) {
                const posCursor = processed.nextCursor;
                requestAnimationFrame(() =>
                  promptInputRef.current?.setSelectionRange(posCursor, posCursor)
                );
              }
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={t.ai.placeholder}
            className={`max-h-24 min-h-[36px] flex-1 resize-none rounded-xl border px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-45 ${
              darkMode
                ? 'border-zinc-700 bg-zinc-800/80 text-zinc-100 placeholder:text-zinc-500'
                : 'border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400'
            }`}
          />

          <button
            type="button"
            disabled={isOfflineBlocked || loading || (!prompt.trim() && !aiSnippedImage)}
            title={t.ai.send}
            aria-label={t.ai.send}
            onClick={() => void handleSend()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white transition-colors hover:bg-blue-700 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
        </>
      )}
        </>
      )}
    </aside>
  );
}
