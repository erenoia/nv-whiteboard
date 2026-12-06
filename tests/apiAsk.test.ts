import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, { getClientIp } from '../api/ai/ask';

function createMockReq(options: {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  remoteAddress?: string;
}): IncomingMessage {
  const payload =
    options.body !== undefined ? JSON.stringify(options.body) : '';
  const stream = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : []);
  const req = Object.assign(stream, {
    method: options.method ?? 'POST',
    headers: options.headers ?? {},
    socket: { remoteAddress: options.remoteAddress ?? '127.0.0.1' },
  });
  return req as unknown as IncomingMessage;
}

function createMockRes() {
  const emitter = new EventEmitter();
  const headers = new Map<string, string | string[]>();
  let bodyText = '';
  const res = Object.assign(emitter, {
    statusCode: 200,
    writableEnded: false,
    setHeader(name: string, value: string | string[]) {
      headers.set(name.toLowerCase(), value);
    },
    writeHead(status: number, hdrs?: Record<string, string>) {
      res.statusCode = status;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          headers.set(k.toLowerCase(), v);
        }
      }
    },
    write(chunk: string) {
      bodyText += chunk;
      return true;
    },
    end(chunk?: string) {
      if (chunk) bodyText += chunk;
      res.writableEnded = true;
    },
  });
  return {
    res: res as unknown as ServerResponse,
    getStatus: () => res.statusCode,
    getJson: () => (bodyText ? JSON.parse(bodyText) : null),
  };
}

describe('api/ai/ask', () => {
  const origFetch = globalThis.fetch;
  const origEnv = { ...process.env };

  afterEach(() => {
    globalThis.fetch = origFetch;
    process.env = { ...origEnv };
    vi.useRealTimers();
  });

  it('prefers Vercel edge IP headers over spoofable x-forwarded-for', () => {
    const req1 = createMockReq({
      headers: {
        'x-vercel-forwarded-for': '203.0.113.50, 10.0.0.1',
        'x-real-ip': '198.51.100.2',
        'x-forwarded-for': '1.2.3.4',
      },
    });
    expect(getClientIp(req1)).toBe('203.0.113.50');

    const req2 = createMockReq({
      headers: {
        'x-real-ip': '198.51.100.9',
        'x-forwarded-for': '1.2.3.4',
      },
    });
    expect(getClientIp(req2)).toBe('198.51.100.9');

    const req3 = createMockReq({
      headers: { 'x-forwarded-for': '192.0.2.44, 10.0.0.2' },
    });
    expect(getClientIp(req3)).toBe('192.0.2.44');

    const req4 = createMockReq({ remoteAddress: '127.0.0.9' });
    expect(getClientIp(req4)).toBe('127.0.0.9');
  });

  it('rejects non-POST, custom x-ai-base-url, and custom model without BYOK key', async () => {
    process.env.AI_API_KEY = 'server-test-key';

    const getRes = createMockRes();
    await handler(createMockReq({ method: 'GET' }), getRes.res);
    expect(getRes.getStatus()).toBe(405);

    const customUrlRes = createMockRes();
    await handler(
      createMockReq({
        headers: { 'x-ai-base-url': 'https://evil.example/v1', 'x-ai-api-key': 'sk-123' },
        body: { prompt: 'hello' },
      }),
      customUrlRes.res
    );
    expect(customUrlRes.getStatus()).toBe(400);
    expect(customUrlRes.getJson()?.code).toBe('CUSTOM_BASE_URL_DISALLOWED');

    const customModelRes = createMockRes();
    await handler(
      createMockReq({
        headers: { 'x-ai-model': 'openai/gpt-4o' },
        body: { prompt: 'hello' },
      }),
      customModelRes.res
    );
    expect(customModelRes.getStatus()).toBe(400);
    expect(customModelRes.getJson()?.code).toBe('CUSTOM_MODEL_REQUIRES_KEY');
  });

  it('keeps timeout active while reading a stalled non-streamed JSON body and returns 504', async () => {
    vi.useFakeTimers();
    process.env.AI_API_KEY = 'server-test-key';
    process.env.AI_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';

    globalThis.fetch = vi.fn(async (_url, init) => {
      const signal = init?.signal as AbortSignal | undefined;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              const err = new Error('The operation was aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      } as unknown as Response;
    }) as typeof fetch;

    const mock = createMockRes();
    const pending = handler(
      createMockReq({
        headers: { 'x-ai-api-key': 'byok-bypass-rl' },
        body: { prompt: 'Explain gravity', stream: false },
      }),
      mock.res
    );

    await vi.advanceTimersByTimeAsync(27_000);
    await pending;

    expect(mock.getStatus()).toBe(504);
    expect(mock.getJson()?.error).toMatch(/timed out/i);
  });
});
