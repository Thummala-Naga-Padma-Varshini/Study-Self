import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { loadStore, saveStore } from './store.ts';
import type { AuthState } from '../src/types.ts';

const SESSION_COOKIE_NAME = 'folioiq_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

// Per-IP basic brute-force throttle for admin login attempts (in-memory)
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_LOGIN_ATTEMPTS = 8;
const LOCKOUT_MS = 10 * 60 * 1000;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function safeEqualString(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a).digest();
  const db = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(da, db);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, 'hex');
  const derived = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function getEnvAdminConfig(): {
  email: string;
  password: string;
  envConfigured: boolean;
} {
  const rawEmail = (process.env.ADMIN_EMAIL || '').trim();
  const rawPassword = (process.env.ADMIN_PASSWORD || '').trim();
  const rawPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const secret = rawPassword || rawPasscode;
  return {
    email: rawEmail,
    password: secret,
    envConfigured: secret.length > 0,
  };
}

export function isAdminSetupNeeded(): boolean {
  const env = getEnvAdminConfig();
  if (env.envConfigured) return false;
  const store = loadStore();
  return !store.adminAuth?.passwordHash;
}

export function verifyAdminCredentials(emailInput: string, passwordInput: string): {
  ok: boolean;
  email: string;
} {
  const cleanEmail = emailInput.trim().toLowerCase();
  const cleanPassword = passwordInput;
  if (!cleanPassword) return { ok: false, email: '' };

  const env = getEnvAdminConfig();
  if (env.envConfigured) {
    const passOk = safeEqualString(cleanPassword, env.password);
    if (!passOk) return { ok: false, email: '' };
    if (env.email) {
      const emailOk = safeEqualString(cleanEmail, env.email.toLowerCase());
      if (!emailOk) return { ok: false, email: '' };
      return { ok: true, email: env.email };
    }
    return { ok: true, email: cleanEmail || 'admin' };
  }

  const store = loadStore();
  if (store.adminAuth?.passwordHash) {
    const emailOk = safeEqualString(cleanEmail, store.adminAuth.email.trim().toLowerCase());
    const passOk = verifyPasswordHash(cleanPassword, store.adminAuth.passwordHash);
    if (emailOk && passOk) {
      return { ok: true, email: store.adminAuth.email };
    }
  }

  return { ok: false, email: '' };
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const entry = loginAttempts.get(ip);
  const now = Date.now();
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    loginAttempts.delete(ip);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
  }
  loginAttempts.set(ip, entry);
}

export function clearLoginFailures(ip: string): void {
  loginAttempts.delete(ip);
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsRequest(req)) {
    // Support embedded cross-site HTTPS preview iframes safely
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createAdminSession(email: string): string {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const store = loadStore();
  const active = (store.adminSessions || []).filter((s) => s.expiresAt > now);
  active.push({
    tokenHash: sha256Hex(token),
    email,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + SESSION_TTL_MS,
  });
  store.adminSessions = active.slice(-20);
  saveStore(store);
  return token;
}

export function revokeSessionFromRequest(req: Request): void {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return;
  const targetHash = sha256Hex(token);
  const store = loadStore();
  const before = (store.adminSessions || []).length;
  store.adminSessions = (store.adminSessions || []).filter(
    (s) => s.expiresAt > Date.now() && s.tokenHash !== targetHash
  );
  if (store.adminSessions.length !== before) {
    saveStore(store);
  }
}

export function getAuthState(req: Request): AuthState {
  const env = getEnvAdminConfig();
  const store = loadStore();
  const needsSetup = !env.envConfigured && !store.adminAuth?.passwordHash;

  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) {
    return {
      authenticated: false,
      role: 'student',
      needsSetup,
      envConfigured: env.envConfigured,
    };
  }

  const now = Date.now();
  const tokenHash = sha256Hex(rawToken);
  const sessions = store.adminSessions || [];
  const validSession = sessions.find((s) => {
    if (s.expiresAt <= now) return false;
    return safeEqualString(s.tokenHash, tokenHash);
  });

  if (!validSession) {
    return {
      authenticated: false,
      role: 'student',
      needsSetup,
      envConfigured: env.envConfigured,
    };
  }

  return {
    authenticated: true,
    role: 'admin',
    email: validSession.email,
    needsSetup: false,
    envConfigured: env.envConfigured,
  };
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.get('x-requested-with') === 'FolioIQ') return true;
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser direct API client (e.g. curl)
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = getAuthState(req);
  if (!auth.authenticated) {
    res.status(401).json({ error: 'Admin sign-in required.' });
    return;
  }
  if (auth.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  if (!isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Blocked cross-origin request.' });
    return;
  }
  next();
}
