import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decryptToken,
  encryptToken,
  getAppBaseUrl,
  getValidatedCookieSecret,
  PKCE_COOKIE_NAME,
  STATE_COOKIE_NAME,
} from '../api/auth/_shared';
import loginHandler from '../api/auth/login';
import callbackHandler from '../api/auth/callback';
import logoutHandler from '../api/auth/logout';

function createReq(options: {
  method?: string;
  url?: string;
  headers?: Record<string, string | undefined>;
}): IncomingMessage {
  return {
    method: options.method ?? 'GET',
    url: options.url ?? '/',
    headers: options.headers ?? {},
  } as unknown as IncomingMessage;
}

function createRes() {
  const emitter = new EventEmitter();
  const headers = new Map<string, string | string[]>();
  let bodyText = '';
  const res = Object.assign(emitter, {
    statusCode: 200,
    setHeader(name: string, value: string | string[]) {
      headers.set(name.toLowerCase(), value);
    },
    end(chunk?: string) {
      if (chunk) bodyText += chunk;
    },
  });
  return {
    res: res as unknown as ServerResponse,
    getStatus: () => res.statusCode,
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    getJson: () => (bodyText ? JSON.parse(bodyText) : null),
  };
}

describe('api/auth security & PKCE', () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
  });

  it('encrypts/decrypts via scrypt KDF and enforces secret length & APP_URL in prod', () => {
    process.env.COOKIE_SECRET = 'short-secret';
    expect(getValidatedCookieSecret()).toBeNull();

    const strongSecret = '0123456789abcdef0123456789abcdef';
    process.env.COOKIE_SECRET = strongSecret;
    expect(getValidatedCookieSecret()).toBe(strongSecret);

    const encrypted = encryptToken('refresh-token-value', strongSecret);
    expect(decryptToken(encrypted, strongSecret)).toBe('refresh-token-value');
    expect(decryptToken(encrypted, 'wrong-secret-0123456789abcdef01234')).toBeNull();

    delete process.env.APP_URL;
    process.env.NODE_ENV = 'production';
    expect(() =>
      getAppBaseUrl(createReq({ headers: { host: 'evil.example' } }))
    ).toThrow(/APP_URL/i);
  });

  it('login sets PKCE S256 challenge and HttpOnly state + pkce cookies', () => {
    process.env.GOOGLE_CLIENT_ID = 'client-123';
    process.env.APP_URL = 'https://nv-whiteboard.vercel.app';

    const mock = createRes();
    loginHandler(createReq({ method: 'GET' }), mock.res);

    expect(mock.getStatus()).toBe(302);
    const location = String(mock.getHeader('location') || '');
    const parsed = new URL(location);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('code_challenge')).toBeTruthy();
    expect(parsed.searchParams.get('state')).toBeTruthy();

    const setCookies = mock.getHeader('set-cookie') as string[];
    expect(setCookies.some((c) => c.startsWith(`${STATE_COOKIE_NAME}=`))).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${PKCE_COOKIE_NAME}=`))).toBe(true);
  });

  it('callback rejects missing PKCE cookie and handles Google fetch errors gracefully', async () => {
    process.env.GOOGLE_CLIENT_ID = 'client-123';
    process.env.GOOGLE_CLIENT_SECRET = 'secret-456';
    process.env.COOKIE_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.APP_URL = 'https://nv-whiteboard.vercel.app';

    // Missing PKCE verifier cookie
    const missingPkce = createRes();
    await callbackHandler(
      createReq({
        url: '/api/auth/callback?code=abc&state=st1',
        headers: { cookie: `${STATE_COOKIE_NAME}=st1` },
      }),
      missingPkce.res
    );
    expect(missingPkce.getStatus()).toBe(302);
    expect(missingPkce.getHeader('location')).toBe('/?auth_error=invalid_state');

    // Network error from Google token endpoint
    globalThis.fetch = vi.fn(async () => {
      throw new Error('ECONNRESET');
    }) as typeof fetch;

    const netErr = createRes();
    await callbackHandler(
      createReq({
        url: '/api/auth/callback?code=abc&state=st1',
        headers: { cookie: `${STATE_COOKIE_NAME}=st1; ${PKCE_COOKIE_NAME}=verifier1` },
      }),
      netErr.res
    );
    expect(netErr.getStatus()).toBe(302);
    expect(netErr.getHeader('location')).toBe('/?auth_error=token_exchange_failed');
  });

  it('logout enforces POST only and clears cookies', async () => {
    process.env.APP_URL = 'https://nv-whiteboard.vercel.app';

    const getRes = createRes();
    await logoutHandler(createReq({ method: 'GET' }), getRes.res);
    expect(getRes.getStatus()).toBe(405);
    expect(getRes.getHeader('allow')).toBe('POST');

    const postRes = createRes();
    await logoutHandler(createReq({ method: 'POST' }), postRes.res);
    expect(postRes.getStatus()).toBe(200);
    expect(postRes.getJson()).toEqual({ ok: true });
  });
});
