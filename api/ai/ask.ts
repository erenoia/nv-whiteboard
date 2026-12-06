import type { IncomingMessage, ServerResponse } from 'node:http';
import { sendJson } from '../auth/_shared.js';

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_TEXT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const DEFAULT_MATH_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const DEFAULT_PHYSICS_MODEL = 'nvidia/nemotron-3.5-lightning:free';
const DEFAULT_SCIENCE_MODEL = 'nvidia/nemotron-3.5-lightning:free';
const DEFAULT_VISION_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const DEFAULT_SECONDARY_FALLBACK = 'baidu/ernie-5.5-flash-preview:free';
const DEFAULT_ROUTER_FALLBACK = 'openrouter/free';
const DEFAULT_VISION_FALLBACKS = [
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
];

const MAX_BODY_BYTES = 2_500_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 12;
const DEFAULT_DAILY_MAX_REQUESTS = 500;
const TTFT_TIMEOUT_MS = 8_500;
const TOTAL_BUDGET_MS = 26_000;
const MAX_TOKENS = 1000;

export type AiSubject = 'general' | 'math' | 'physics' | 'science';

// Fallback in-memory sliding-window & daily circuit-breaker when Upstash Redis is unavailable
const ipRequests = new Map<string, number[]>();
let dailyMemoryCounter = { dayKey: '', count: 0 };
let warnedMissingUpstash = false;

const STRICT_LATEX_RULE =
  'Always respond in the same language as the user (e.g. Arabic, English, French, Spanish, German, Chinese, Portuguese, Turkish). ' +
  'Organize every explanation cleanly with clear short sections or numbered steps, concise bullet points, and a clearly highlighted final result. ' +
  'ALWAYS format every exponent, fraction, root, Greek letter, and math/physics symbol in proper LaTeX ($5^{2}$, $\\pi$, $\\frac{1}{2}$, $\\theta$, $\\times$, $\\sqrt{x}$, $\\Delta$, $10^{-6}$) using $...$ for inline math and $$...$$ for display equations — NEVER write raw ^ characters like 5^2 or x^2 in plain text or backticks, and never write pi or 2*sin(30) unformatted in prose.';

export function buildSubjectSystemInstruction(subject: AiSubject): string {
  switch (subject) {
    case 'math':
      return (
        'You are the erenoia Whiteboard Math Tutor. ' +
        'Provide clear, concise step-by-step solutions for algebra, calculus, geometry, and trigonometry. ' +
        'Explicitly verify degrees vs radians whenever trigonometric functions appear, and double-check the final result. ' +
        STRICT_LATEX_RULE
      );
    case 'physics':
      return (
        'You are the erenoia Whiteboard Physics & Engineering Tutor. ' +
        'List given values cleanly, state the governing formula first, maintain consistent SI units, and show concise substitution to the final answer. ' +
        STRICT_LATEX_RULE
      );
    case 'science':
      return (
        'You are the erenoia Whiteboard Science Tutor. ' +
        'Give clear, concise conceptual explanations with structured bullet points and balanced scientific/chemical formulas. ' +
        STRICT_LATEX_RULE
      );
    default:
      return (
        'You are the erenoia Whiteboard Study Assistant — a fast, helpful multilingual study tutor. ' +
        STRICT_LATEX_RULE
      );
  }
}

function normalizeSubject(raw: unknown): AiSubject {
  if (raw === 'math' || raw === 'physics' || raw === 'science') return raw;
  return 'general';
}

function parseCsvEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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

function getEnvModels() {
  const textModel = process.env.AI_MODEL?.trim() || DEFAULT_TEXT_MODEL;
  const mathModel = process.env.AI_MODEL_MATH?.trim() || DEFAULT_MATH_MODEL;
  const physicsModel = process.env.AI_MODEL_PHYSICS?.trim() || DEFAULT_PHYSICS_MODEL;
  const scienceModel = process.env.AI_MODEL_SCIENCE?.trim() || DEFAULT_SCIENCE_MODEL;
  const visionModel = process.env.AI_MODEL_VISION?.trim() || DEFAULT_VISION_MODEL;
  const secondaryFallback =
    process.env.AI_MODEL_FALLBACK_TEXT?.trim() || DEFAULT_SECONDARY_FALLBACK;
  const routerFallback =
    process.env.AI_MODEL_FALLBACK_ROUTER?.trim() || DEFAULT_ROUTER_FALLBACK;
  const visionFallbacksEnv = parseCsvEnv(process.env.AI_VISION_FALLBACKS);
  const visionFallbacks =
    visionFallbacksEnv.length > 0 ? visionFallbacksEnv : DEFAULT_VISION_FALLBACKS;
  const extraAllowed = parseCsvEnv(process.env.AI_ALLOWED_MODELS);

  return {
    textModel,
    mathModel,
    physicsModel,
    scienceModel,
    visionModel,
    secondaryFallback,
    routerFallback,
    visionFallbacks,
    extraAllowed,
  };
}

function getAllowedServerModels(): Set<string> {
  const cfg = getEnvModels();
  return new Set(
    uniqueModels([
      cfg.textModel,
      cfg.mathModel,
      cfg.physicsModel,
      cfg.scienceModel,
      cfg.visionModel,
      cfg.secondaryFallback,
      cfg.routerFallback,
      ...cfg.visionFallbacks,
      ...cfg.extraAllowed,
    ])
  );
}

function resolveCandidateModels(
  subject: AiSubject,
  hasImage: boolean,
  userModel: string
): string[] {
  if (userModel) return [userModel];
  const cfg = getEnvModels();

  if (hasImage) {
    return uniqueModels([cfg.visionModel, ...cfg.visionFallbacks, cfg.routerFallback]);
  }
  switch (subject) {
    case 'math':
      return uniqueModels([
        cfg.mathModel,
        cfg.physicsModel,
        cfg.secondaryFallback,
        cfg.routerFallback,
      ]);
    case 'physics':
      return uniqueModels([
        cfg.physicsModel,
        cfg.textModel,
        cfg.secondaryFallback,
        cfg.routerFallback,
      ]);
    case 'science':
      return uniqueModels([
        cfg.scienceModel,
        cfg.textModel,
        cfg.secondaryFallback,
        cfg.routerFallback,
      ]);
    default:
      return uniqueModels([
        cfg.textModel,
        cfg.physicsModel,
        cfg.secondaryFallback,
        cfg.routerFallback,
      ]);
  }
}

export function getClientIp(req: IncomingMessage): string {
  // On Vercel, x-vercel-forwarded-for and x-real-ip are set/overwritten by Vercel Edge
  const vercelFwd = req.headers['x-vercel-forwarded-for'];
  const rawVercel = Array.isArray(vercelFwd) ? vercelFwd[0] : vercelFwd;
  if (rawVercel) {
    const first = rawVercel.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = req.headers['x-real-ip'];
  const rawReal = (Array.isArray(realIp) ? realIp[0] : realIp)?.trim();
  if (rawReal) return rawReal;

  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (raw) {
    const first = raw.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function getDailyMaxRequests(): number {
  const parsed = Number(process.env.AI_DAILY_MAX_REQUESTS);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.floor(parsed);
  }
  return DEFAULT_DAILY_MAX_REQUESTS;
}

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkMemoryLimits(ip: string, dailyLimit: number): 'ok' | 'rate' | 'daily' {
  const now = Date.now();
  const timestamps = ipRequests.get(ip) ?? [];
  const recent = timestamps.filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    ipRequests.set(ip, recent);
    return 'rate';
  }

  const dayKey = getUtcDayKey();
  if (dailyMemoryCounter.dayKey !== dayKey) {
    dailyMemoryCounter = { dayKey, count: 0 };
  }
  if (dailyMemoryCounter.count >= dailyLimit) {
    return 'daily';
  }
  dailyMemoryCounter.count += 1;

  recent.push(now);
  ipRequests.set(ip, recent);
  if (ipRequests.size > 500) {
    for (const [key, list] of ipRequests) {
      if (list.every((t) => now - t >= RATE_WINDOW_MS)) {
        ipRequests.delete(key);
      }
    }
  }
  return 'ok';
}

async function checkSharedQuota(ip: string): Promise<'ok' | 'rate' | 'daily' | 'unavailable'> {
  const dailyLimit = getDailyMaxRequests();
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const requireSharedRedis = process.env.AI_REQUIRE_SHARED_RATE_LIMIT === 'true';

  if (upstashUrl && upstashToken) {
    const bucket = Math.floor(Date.now() / RATE_WINDOW_MS);
    const dayKey = getUtcDayKey();
    const ipKey = `nv:rl:ai:${ip}:${bucket}`;
    const dailyKey = `nv:rl:ai:daily:${dayKey}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2_000);
    try {
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', ipKey],
          ['PEXPIRE', ipKey, RATE_WINDOW_MS + 5_000, 'NX'],
          ['GET', dailyKey],
        ]),
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: unknown }>;
        const ipCount = Number(data?.[0]?.result ?? 0);
        const currentDailyCount = Number(data?.[2]?.result ?? 0);
        if (Number.isFinite(ipCount) && ipCount > RATE_MAX_REQUESTS) {
          return 'rate';
        }
        if (Number.isFinite(currentDailyCount) && currentDailyCount >= dailyLimit) {
          return 'daily';
        }
        const incrRes = await fetch(`${upstashUrl}/pipeline`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${upstashToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            ['INCR', dailyKey],
            ['EXPIRE', dailyKey, 90_000, 'NX'],
          ]),
        });
        if (incrRes.ok) {
          const incrData = (await incrRes.json()) as Array<{ result?: unknown }>;
          const nextDailyCount = Number(incrData?.[0]?.result ?? 0);
          if (Number.isFinite(nextDailyCount) && nextDailyCount > dailyLimit) {
            return 'daily';
          }
        }
        if (ipCount > 0) {
          return 'ok';
        }
      } else {
        console.warn(`[ai-rate-limit] Upstash HTTP ${res.status}; falling back to memory limiter.`);
      }
    } catch (err) {
      console.warn('[ai-rate-limit] Upstash request failed; falling back to memory limiter:', err);
    } finally {
      clearTimeout(timer);
    }
    if (requireSharedRedis) return 'unavailable';
  } else {
    if (requireSharedRedis) return 'unavailable';
    if (!warnedMissingUpstash && (process.env.VERCEL === '1' || process.env.NODE_ENV === 'production')) {
      warnedMissingUpstash = true;
      console.warn(
        '[ai-rate-limit] UPSTASH_REDIS_REST_URL/TOKEN not configured: in-memory limits apply per-instance only (development-grade) and do not enforce a global cap across multiple serverless instances.'
      );
    }
  }

  return checkMemoryLimits(ip, dailyLimit);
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
  deadlineMs: number;
}): Promise<AttemptResult> {
  const { res, baseUrl, apiKey, model, messages, wantStream, deadlineMs } = params;
  const remainingTotalMs = deadlineMs - Date.now();
  if (remainingTotalMs < 1_500) {
    return {
      ok: false,
      status: 504,
      error: 'AI request time budget exhausted',
      shouldFallback: false,
    };
  }

  const controller = new AbortController();
  let ttftCleared = false;
  let committed = false;

  const ttftMs = Math.min(TTFT_TIMEOUT_MS, remainingTotalMs);
  const ttftTimer = setTimeout(() => {
    controller.abort(new Error('TTFT_TIMEOUT'));
  }, ttftMs);

  const overallTimer = setTimeout(() => {
    controller.abort(new Error('BUDGET_TIMEOUT'));
  }, remainingTotalMs);

  const clearTtftTimer = () => {
    if (!ttftCleared) {
      ttftCleared = true;
      clearTimeout(ttftTimer);
    }
  };

  const clearAllTimers = () => {
    clearTtftTimer();
    clearTimeout(overallTimer);
  };

  const onClientClose = () => {
    if (res.writableEnded) return;
    clearAllTimers();
    controller.abort();
  };
  res.on('close', onClientClose);

  try {
    const endpoint = `${baseUrl}/chat/completions`;
    const upstreamRes = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://erenoia-whitboard.vercel.app',
        'X-Title': 'Whiteboard',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: MAX_TOKENS,
        stream: wantStream,
      }),
    });

    if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
      clearAllTimers();
      return {
        ok: false,
        status: 400,
        error: 'Redirects from AI upstream endpoints are not permitted',
        shouldFallback: false,
      };
    }

    if (!upstreamRes.ok) {
      clearTtftTimer();
      let errJson: { error?: { message?: string } } = {};
      try {
        errJson = (await upstreamRes.json()) as { error?: { message?: string } };
      } catch (err) {
        if (controller.signal.aborted) throw err;
      } finally {
        clearAllTimers();
      }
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
      let sawDoneMarker = false;
      let sawFinishReason = false;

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
            if (!payloadStr) continue;
            if (payloadStr === '[DONE]') {
              sawDoneMarker = true;
              continue;
            }

            let parsed: {
              model?: string;
              error?: { message?: string };
              choices?: Array<{
                finish_reason?: string | null;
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
            if (choice?.finish_reason) {
              sawFinishReason = true;
            }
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

      clearAllTimers();

      if (streamError) {
        if (committed) {
          writeSseEvent(res, { error: streamError });
          res.end();
          return { ok: true, committed: true };
        }
        return { ok: false, status: 502, error: streamError, shouldFallback: true };
      }

      if (!committed) {
        return {
          ok: false,
          status: 502,
          error: 'Empty streamed response from AI provider',
          shouldFallback: true,
        };
      }

      if (!sawDoneMarker && !sawFinishReason) {
        writeSseEvent(res, { error: 'Stream terminated unexpectedly before completion' });
        res.end();
        return { ok: true, committed: true };
      }

      writeSseEvent(res, { done: true, model: activeModel });
      res.end();
      return { ok: true, committed: true };
    }

    // Fallback when upstream returns regular JSON (non-streamed or stream: false)
    // Keep overallTimer active until body read finishes so stalled bodies still time out
    clearTtftTimer();
    let data: {
      choices?: Array<{ message?: { content?: unknown } }>;
      error?: { message?: string };
      model?: string;
    } = {};
    try {
      data = (await upstreamRes.json()) as typeof data;
    } catch (err) {
      if (controller.signal.aborted) throw err;
    } finally {
      clearAllTimers();
    }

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
    clearAllTimers();
    if (committed) {
      writeSseEvent(res, { error: 'Stream interrupted' });
      res.end();
      return { ok: true, committed: true };
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 504,
      error: isAbort ? 'AI model timed out waiting for response' : 'Failed to reach AI provider',
      shouldFallback: true,
    };
  } finally {
    res.off('close', onClientClose);
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (
    origin === 'https://localhost' ||
    origin === 'capacitor://localhost' ||
    origin === 'https://erenoia-whitboard.vercel.app'
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, x-ai-base-url, x-ai-model, x-ai-api-key'
    );
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const userBaseUrlRaw = readHeader(req, 'x-ai-base-url');
  const userModel = readHeader(req, 'x-ai-model');
  const userApiKey = readHeader(req, 'x-ai-api-key');

  if (userBaseUrlRaw) {
    sendJson(res, 400, {
      error: 'Custom AI Base URLs are handled directly from the browser and are not accepted by the server proxy.',
      code: 'CUSTOM_BASE_URL_DISALLOWED',
    });
    return;
  }

  if (userModel && !userApiKey && !getAllowedServerModels().has(userModel)) {
    sendJson(res, 400, {
      error: 'Custom AI model requires your own API key (BYOK).',
      code: 'CUSTOM_MODEL_REQUIRES_KEY',
    });
    return;
  }

  const baseUrl = (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '');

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

  // Only rate-limit shared server quota (BYOK users call upstream directly or use their own key)
  if (!userApiKey) {
    const ip = getClientIp(req);
    const quotaStatus = await checkSharedQuota(ip);
    if (quotaStatus === 'unavailable') {
      sendJson(res, 503, {
        error: 'Shared rate-limit store is required and temporarily unavailable.',
        code: 'RATE_LIMIT_UNAVAILABLE',
      });
      return;
    }
    if (quotaStatus === 'daily') {
      sendJson(res, 429, {
        error:
          'Daily free AI quota reached. Add a BYOK API key or switch to Local Ollama in Settings.',
        code: 'DAILY_LIMIT_REACHED',
      });
      return;
    }
    if (quotaStatus === 'rate') {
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

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 6000) : '';
  const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  const allowedMimes = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/gif']);
  const mimeType =
    typeof body.mimeType === 'string' && allowedMimes.has(body.mimeType)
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
          content: turn.text.trim().slice(0, 4000),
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
  const requestDeadline = Date.now() + TOTAL_BUDGET_MS;
  let lastResult: { ok: false; status: number; error: string; shouldFallback: boolean } = {
    ok: false,
    status: 502,
    error: 'No AI model available',
    shouldFallback: false,
  };

  for (let i = 0; i < candidates.length; i += 1) {
    if (Date.now() + 1_500 >= requestDeadline) break;
    const model = candidates[i];
    const result = await attemptUpstreamRequest({
      res,
      baseUrl,
      apiKey,
      model,
      messages,
      wantStream,
      deadlineMs: requestDeadline,
    });
    if (result.ok) return;
    lastResult = result;
    if (!allowMultiCandidate || !result.shouldFallback || res.headersSent) break;
  }

  if (!res.headersSent) {
    sendJson(res, lastResult.status, { error: lastResult.error });
  }
}
