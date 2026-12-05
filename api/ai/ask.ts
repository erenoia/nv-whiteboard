import type { IncomingMessage, ServerResponse } from 'node:http';
import { sendJson } from '../auth/_shared.js';

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const FALLBACK_ROUTER_MODEL = 'openrouter/free';
const DEFAULT_TEXT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const DEFAULT_MATH_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const DEFAULT_PHYSICS_MODEL = 'nvidia/nemotron-3.5-lightning:free';
const DEFAULT_SCIENCE_MODEL = 'nvidia/nemotron-3.5-lightning:free';
const DEFAULT_VISION_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const SECONDARY_TEXT_FALLBACK = 'baidu/ernie-5.5-flash-preview:free';

const MAX_BODY_BYTES = 2_500_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 12;
const TTFT_TIMEOUT_MS = 6_500;
const MAX_TOKENS = 1000;

export type AiSubject = 'general' | 'math' | 'physics' | 'science';

// Lightweight per-IP sliding-window guard for shared server key requests
const ipRequests = new Map<string, number[]>();

const STRICT_LATEX_RULE =
  'Always respond in the same language as the user (e.g. Arabic, English, French, Spanish, German, Chinese, Portuguese, Turkish). ' +
  'Organize every explanation cleanly with clear short sections or numbered steps, concise bullet points, and a clearly highlighted final result. ' +
  'ALWAYS format every exponent, fraction, root, Greek letter, and math/physics symbol in proper LaTeX ($5^{2}$, $\\pi$, $\\frac{1}{2}$, $\\theta$, $\\times$, $\\sqrt{x}$, $\\Delta$, $10^{-6}$) using $...$ for inline math and $$...$$ for display equations — NEVER write raw ^ characters like 5^2 or x^2 in plain text or backticks, and never write pi or 2*sin(30) unformatted in prose.';

export function buildSubjectSystemInstruction(subject: AiSubject): string {
  switch (subject) {
    case 'math':
      return (
        'You are the NV Whiteboard Math Tutor. ' +
        'Provide clear, concise step-by-step solutions for algebra, calculus, geometry, and trigonometry. ' +
        'Explicitly verify degrees vs radians whenever trigonometric functions appear, and double-check the final result. ' +
        STRICT_LATEX_RULE
      );
    case 'physics':
      return (
        'You are the NV Whiteboard Physics & Engineering Tutor. ' +
        'List given values cleanly, state the governing formula first, maintain consistent SI units, and show concise substitution to the final answer. ' +
        STRICT_LATEX_RULE
      );
    case 'science':
      return (
        'You are the NV Whiteboard Science Tutor. ' +
        'Give clear, concise conceptual explanations with structured bullet points and balanced scientific/chemical formulas. ' +
        STRICT_LATEX_RULE
      );
    default:
      return (
        'You are the NV Whiteboard Study Assistant — a fast, helpful multilingual study tutor. ' +
        STRICT_LATEX_RULE
      );
  }
}

function normalizeSubject(raw: unknown): AiSubject {
  if (raw === 'math' || raw === 'physics' || raw === 'science') return raw;
  return 'general';
}

function uniqueModels(models: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of models) {
    const trimmed = m?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function resolveCandidateModels(
  subject: AiSubject,
  hasImage: boolean,
  userModel: string
): string[] {
  if (userModel) return [userModel];
  if (hasImage) {
    return uniqueModels([
      process.env.AI_MODEL_VISION || DEFAULT_VISION_MODEL,
      'google/gemma-4-26b-a4b-it:free',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
      FALLBACK_ROUTER_MODEL,
    ]);
  }
  switch (subject) {
    case 'math':
      return uniqueModels([
        process.env.AI_MODEL_MATH || DEFAULT_MATH_MODEL,
        DEFAULT_PHYSICS_MODEL,
        SECONDARY_TEXT_FALLBACK,
        FALLBACK_ROUTER_MODEL,
      ]);
    case 'physics':
      return uniqueModels([
        process.env.AI_MODEL_PHYSICS || DEFAULT_PHYSICS_MODEL,
        DEFAULT_TEXT_MODEL,
        SECONDARY_TEXT_FALLBACK,
        FALLBACK_ROUTER_MODEL,
      ]);
    case 'science':
      return uniqueModels([
        process.env.AI_MODEL_SCIENCE || DEFAULT_SCIENCE_MODEL,
        DEFAULT_TEXT_MODEL,
        SECONDARY_TEXT_FALLBACK,
        FALLBACK_ROUTER_MODEL,
      ]);
    default:
      return uniqueModels([
        process.env.AI_MODEL || DEFAULT_TEXT_MODEL,
        DEFAULT_PHYSICS_MODEL,
        SECONDARY_TEXT_FALLBACK,
        FALLBACK_ROUTER_MODEL,
      ]);
  }
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (raw) {
    const first = raw.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const timestamps = ipRequests.get(ip) ?? [];
  const recent = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    ipRequests.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipRequests.set(ip, recent);
  if (ipRequests.size > 500) {
    for (const [key, list] of ipRequests) {
      if (list.every((t) => now - t >= RATE_WINDOW_MS)) {
        ipRequests.delete(key);
      }
    }
  }
  return false;
}

function isPrivateOrBlockedIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function validateCustomBaseUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      host === '::' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      isPrivateOrBlockedIpv4(host)
    ) {
      return null;
    }

    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }

  const rawText = Buffer.concat(chunks).toString('utf8').trim();
  if (!rawText) return {};
  return JSON.parse(rawText) as Record<string, unknown>;
}

function readHeader(req: IncomingMessage, name: string): string {
  const val = req.headers[name];
  return (Array.isArray(val) ? val[0] : val)?.trim() || '';
}

interface HistoryTurn {
  role: 'user' | 'model' | 'assistant';
  text: string;
}

type OpenAiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

type ChatMessagePayload = {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiContentPart[];
};

type AttemptResult =
  | { ok: true; committed: boolean }
  | { ok: false; status: number; error: string; shouldFallback: boolean };

function extractContentText(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => {
        if (part && typeof part === 'object' && 'text' in part) {
          const t = (part as { text?: unknown }).text;
          return typeof t === 'string' ? t : '';
        }
        return '';
      })
      .join('');
  }
  return '';
}

function writeSseEvent(res: ServerResponse, payload: Record<string, unknown>): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function shouldFallbackStatus(status: number): boolean {
  return status === 400 || status === 404 || status === 429 || status >= 500;
}

async function attemptUpstreamRequest(params: {
  res: ServerResponse;
  baseUrl: string;
  apiKey: string;
  model: string;
  messages: ChatMessagePayload[];
  wantStream: boolean;
}): Promise<AttemptResult> {
  const { res, baseUrl, apiKey, model, messages, wantStream } = params;
  const controller = new AbortController();
  let ttftCleared = false;
  let committed = false;

  const ttftTimer = setTimeout(() => {
    controller.abort(new Error('TTFT_TIMEOUT'));
  }, TTFT_TIMEOUT_MS);

  const clearTtftTimer = () => {
    if (!ttftCleared) {
      ttftCleared = true;
      clearTimeout(ttftTimer);
    }
  };

  const onClientClose = () => {
    if (res.writableEnded) return;
    clearTtftTimer();
    controller.abort();
  };
  res.on('close', onClientClose);

  try {
    const endpoint = `${baseUrl}/chat/completions`;
    const upstreamRes = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://nv-whiteboard.vercel.app',
        'X-Title': 'NV Whiteboard',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: MAX_TOKENS,
        stream: wantStream,
      }),
    });

    if (!upstreamRes.ok) {
      clearTtftTimer();
      const errJson = (await upstreamRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const status =
        upstreamRes.status >= 400 && upstreamRes.status < 500 ? upstreamRes.status : 502;
      return {
        ok: false,
        status,
        error: errJson.error?.message || `AI provider error (${upstreamRes.status})`,
        shouldFallback: shouldFallbackStatus(upstreamRes.status),
      };
    }

    const contentType = upstreamRes.headers.get('content-type') || '';

    // Handle SSE stream from upstream provider
    if (wantStream && contentType.includes('text/event-stream') && upstreamRes.body) {
      const reader = upstreamRes.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let activeModel = model;
      let streamError: string | null = null;

      const commitHeaders = () => {
        if (committed) return;
        committed = true;
        clearTtftTimer();
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        writeSseEvent(res, { model: activeModel });
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line || line.startsWith(':')) continue;
            if (!line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr || payloadStr === '[DONE]') continue;

            let parsed: {
              model?: string;
              error?: { message?: string };
              choices?: Array<{
                delta?: { content?: unknown };
                message?: { content?: unknown };
              }>;
            };
            try {
              parsed = JSON.parse(payloadStr) as typeof parsed;
            } catch {
              continue;
            }

            if (parsed.error?.message) {
              streamError = parsed.error.message;
              break;
            }
            if (typeof parsed.model === 'string' && parsed.model.trim()) {
              activeModel = parsed.model.trim();
            }

            const choice = parsed.choices?.[0];
            const deltaText =
              extractContentText(choice?.delta?.content) ||
              extractContentText(choice?.message?.content);

            if (deltaText) {
              commitHeaders();
              writeSseEvent(res, { delta: deltaText, model: activeModel });
            }
          }

          if (streamError) break;
        }
      } finally {
        reader.releaseLock();
      }

      if (streamError && !committed) {
        clearTtftTimer();
        return { ok: false, status: 502, error: streamError, shouldFallback: true };
      }

      if (!committed) {
        clearTtftTimer();
        return {
          ok: false,
          status: 502,
          error: 'Empty streamed response from AI provider',
          shouldFallback: true,
        };
      }

      writeSseEvent(res, { done: true, model: activeModel });
      res.end();
      return { ok: true, committed: true };
    }

    // Fallback when upstream returns regular JSON (non-streamed or stream: false)
    clearTtftTimer();
    const data = (await upstreamRes.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: unknown } }>;
      error?: { message?: string };
      model?: string;
    };

    const replyText = extractContentText(data.choices?.[0]?.message?.content).trim();
    const resolvedModel = data.model?.trim() || model;

    if (!replyText) {
      return {
        ok: false,
        status: 502,
        error: data.error?.message || 'Empty response from AI provider',
        shouldFallback: true,
      };
    }

    if (wantStream) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      writeSseEvent(res, { model: resolvedModel, delta: replyText });
      writeSseEvent(res, { done: true, model: resolvedModel });
      res.end();
      return { ok: true, committed: true };
    }

    sendJson(res, 200, { reply: replyText, model: resolvedModel });
    return { ok: true, committed: true };
  } catch (err) {
    clearTtftTimer();
    if (committed) {
      writeSseEvent(res, { error: 'Stream interrupted' });
      res.end();
      return { ok: true, committed: true };
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 504,
      error: isAbort ? 'AI model timed out waiting for first token' : 'Failed to reach AI provider',
      shouldFallback: true,
    };
  } finally {
    res.off('close', onClientClose);
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const userBaseUrlRaw = readHeader(req, 'x-ai-base-url');
  const userModel = readHeader(req, 'x-ai-model');
  const userApiKey = readHeader(req, 'x-ai-api-key');

  let baseUrl = (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');
  if (userBaseUrlRaw) {
    const validated = validateCustomBaseUrl(userBaseUrlRaw);
    if (!validated) {
      sendJson(res, 400, {
        error: 'Invalid custom AI Base URL. Must be a public https:// URL.',
      });
      return;
    }
    if (!userApiKey) {
      sendJson(res, 400, {
        error: 'Custom AI Base URL requires your own API key.',
      });
      return;
    }
    baseUrl = validated;
  }

  const serverApiKey = process.env.AI_API_KEY?.trim();
  const apiKey = userApiKey || serverApiKey;

  if (!apiKey) {
    sendJson(res, 503, {
      error:
        'AI Assistant requires an API key. Add your own key in Settings (BYOK), use Local Ollama/LM Studio, or configure AI_API_KEY on the server.',
      code: 'MISSING_API_KEY',
    });
    return;
  }

  // Only rate-limit shared server quota (BYOK users use their own quota)
  if (!userApiKey) {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      sendJson(res, 429, {
        error:
          'Rate limit exceeded. Wait a minute, add a BYOK API key, or switch to Local Ollama in Settings.',
        code: 'RATE_LIMITED',
      });
      return;
    }
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE';
    sendJson(res, tooLarge ? 413 : 400, {
      error: tooLarge ? 'Image payload too large' : 'Invalid JSON request body',
    });
    return;
  }

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const mimeType =
    typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
      ? body.mimeType
      : 'image/webp';
  const subject = normalizeSubject(body.subject);
  const rawBoardContext =
    typeof body.boardContext === 'string' ? body.boardContext.trim().slice(0, 2000) : '';
  const acceptHeader = readHeader(req, 'accept');
  const wantStream = body.stream === true || acceptHeader.includes('text/event-stream');

  if (!prompt && !rawImage) {
    sendJson(res, 400, { error: 'Prompt or board region image is required' });
    return;
  }

  const base64Data = rawImage.includes(',') ? rawImage.split(',')[1] ?? '' : rawImage;
  const hasImage = Boolean(base64Data);

  const baseInstruction = buildSubjectSystemInstruction(subject);
  const contextParts: string[] = [baseInstruction];
  if (hasImage) {
    contextParts.push(
      'An image of the student\'s whiteboard (including handwritten ink strokes, equations, diagrams, shapes, and annotations) is attached. Read all handwritten and drawn visual content directly from the image carefully before answering.'
    );
  }
  if (rawBoardContext) {
    contextParts.push(
      `EXTRACTED TEXT / FORMULAS ON THE BOARD (use together with any attached board image to understand topic, notation, and scope):\n${rawBoardContext}`
    );
  }

  const messages: ChatMessagePayload[] = [
    { role: 'system', content: contextParts.join('\n\n') },
  ];

  if (Array.isArray(body.history)) {
    const recentHistory = (body.history as Partial<HistoryTurn>[]).slice(-8);
    for (const turn of recentHistory) {
      if (
        turn &&
        (turn.role === 'user' || turn.role === 'model' || turn.role === 'assistant') &&
        typeof turn.text === 'string' &&
        turn.text.trim()
      ) {
        messages.push({
          role: turn.role === 'user' ? 'user' : 'assistant',
          content: turn.text.trim(),
        });
      }
    }
  }

  const userText =
    prompt || 'Explain or solve what is shown in this whiteboard region step-by-step.';
  if (hasImage) {
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: userText },
        {
          type: 'image_url',
          image_url: { url: `data:${mimeType};base64,${base64Data}` },
        },
      ],
    });
  } else {
    messages.push({ role: 'user', content: userText });
  }

  const candidates = resolveCandidateModels(subject, hasImage, userModel);
  const allowMultiCandidate = !userBaseUrlRaw && !userModel;
  let lastResult: { ok: false; status: number; error: string; shouldFallback: boolean } = {
    ok: false,
    status: 502,
    error: 'No AI model available',
    shouldFallback: false,
  };

  for (let i = 0; i < candidates.length; i += 1) {
    const model = candidates[i];
    const result = await attemptUpstreamRequest({
      res,
      baseUrl,
      apiKey,
      model,
      messages,
      wantStream,
    });
    if (result.ok) return;
    lastResult = result;
    if (!allowMultiCandidate || !result.shouldFallback || res.headersSent) break;
  }

  if (!res.headersSent) {
    sendJson(res, lastResult.status, { error: lastResult.error });
  }
}
