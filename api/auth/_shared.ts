import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const REFRESH_COOKIE_NAME = 'erenoia_drive_rt';
export const STATE_COOKIE_NAME = 'erenoia_oauth_state';
export const PKCE_COOKIE_NAME = 'erenoia_oauth_pkce';
export const ONE_YEAR_SECONDS = 31536000;
export const MIN_COOKIE_SECRET_LENGTH = 32;

const KDF_SALT = 'erenoia-whitboard:oauth-cookie:v1';
const derivedKeyCache = new Map<string, Buffer>();

export function getValidatedCookieSecret(): string | null {
  const secret = process.env.COOKIE_SECRET?.trim();
  if (!secret || secret.length < MIN_COOKIE_SECRET_LENGTH) {
    return null;
  }
  return secret;
}

export function getAppBaseUrl(req: IncomingMessage): string {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;

  const isProd = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
  if (isProd) {
    throw new Error('APP_URL environment variable is required in production');
  }

  const rawHost =
    (Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host']) ??
    req.headers.host ??
    'localhost:5173';

  const rawProto = Array.isArray(req.headers['x-forwarded-proto'])
    ? req.headers['x-forwarded-proto'][0]
    : req.headers['x-forwarded-proto'];

  const isLocal = rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1');
  const proto = rawProto || (isLocal ? 'http' : 'https');

  return `${proto}://${rawHost}`;
}

export function isHttpsUrl(baseUrl: string): boolean {
  return baseUrl.startsWith('https://');
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;

  const pairs = header.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export interface CookieOptions {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Lax' | 'Strict' | 'None';
  path?: string;
  maxAge?: number;
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieOptions = {}
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? '/'}`);
  parts.push(`SameSite=${options.sameSite ?? 'Lax'}`);
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (options.secure) parts.push('Secure');
  if (typeof options.maxAge === 'number') parts.push(`Max-Age=${options.maxAge}`);
  return parts.join('; ');
}

function deriveKey(secret: string): Buffer {
  const cached = derivedKeyCache.get(secret);
  if (cached) return cached;
  const derived = crypto.scryptSync(secret, KDF_SALT, 32);
  derivedKeyCache.set(secret, derived);
  return derived;
}

export function encryptToken(plaintext: string, secret: string): string {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptToken(encoded: string, secret: string): string | null {
  const parts = encoded.split('.');
  if (parts.length !== 3) return null;
  try {
    const key = deriveKey(secret);
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  cookies?: string[]
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (cookies && cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
  res.end(JSON.stringify(body));
}

export function redirect(
  res: ServerResponse,
  location: string,
  cookies?: string[]
): void {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  if (cookies && cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
  res.end();
}
