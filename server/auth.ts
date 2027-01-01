
import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { AdminAuthModel } from './models/AdminAuth.ts';
import { AdminSessionModel } from './models/AdminSession.ts';
import type { AuthState } from '../src/types.ts';

const SESSION_COOKIE_NAME = 'folioiq_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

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
  if (!salt || !hexHash || !/^[a-f0-9]+$/i.test(hexHash) || hexHash.length % 2 !== 0) {
    return false;
  }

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
  const email = (process.env.ADMIN_EMAIL || '').trim();
  const password = (
    process.env.ADMIN_PASSWORD ||
    process.env.ADMIN_PASSCODE ||
    ''
  ).trim();

  return {
    email,
    password,
    envConfigured: password.length > 0,
  };
}

export async function isAdminSetupNeeded(): Promise<boolean> {
  const env = getEnvAdminConfig();
  if (env.envConfigured) return false;

  const admin = await AdminAuthModel.findOne().lean();
  return !admin?.passwordHash;
}

export async function verifyAdminCredentials(
  emailInput: string,
  passwordInput: string
): Promise<{ ok: boolean; email: string }> {
  const cleanEmail = emailInput.trim().toLowerCase();
  if (!passwordInput) return { ok: false, email: '' };

  const env = getEnvAdminConfig();

  if (env.envConfigured) {
    if (!safeEqualString(passwordInput, env.password)) {
      return { ok: false, email: '' };
    }

    if (env.email) {
      if (!safeEqualString(cleanEmail, env.email.toLowerCase())) {
        return { ok: false, email: '' };
      }
      return { ok: true, email: env.email };
    }

    return { ok: true, email: cleanEmail || 'admin' };
  }

  const admin = await AdminAuthModel.findOne().lean();

  if (admin?.passwordHash) {
    const emailOk = safeEqualString(cleanEmail, admin.email.toLowerCase());
    const passOk = verifyPasswordHash(passwordInput, admin.passwordHash);

    if (emailOk && passOk) {
      return { ok: true, email: admin.email };
    }
  }

  return { ok: false, email: '' };
}

export function checkLoginRateLimit(
  ip: string
): { allowed: boolean; retryAfterSec: number } {
  const entry = loginAttempts.get(ip);
  const now = Date.now();

  if (!entry) return { allowed: true, retryAfterSec: 0 };

  if (entry.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000),
    };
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
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  return req.secure || proto === 'https';
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string
): void {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];

  if (isHttpsRequest(req)) {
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

export async function createAdminSession(email: string): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();

  await AdminSessionModel.deleteMany({ expiresAt: { $lte: now } });

  await AdminSessionModel.create({
    tokenHash: sha256Hex(token),
    email,
    createdAt: new Date(now).toISOString(),
    expiresAt: now + SESSION_TTL_MS,
  });

  return token;
}

export async function revokeSessionFromRequest(req: Request): Promise<void> {
  const token = parseCookies(req)[SESSION_COOKIE_NAME];
  if (!token) return;

  await AdminSessionModel.deleteOne({
    tokenHash: sha256Hex(token),
  });
}

export async function getAuthState(req: Request): Promise<AuthState> {
  const env = getEnvAdminConfig();
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME];

  const needsSetup = !env.envConfigured && (await isAdminSetupNeeded());

  if (!rawToken) {
    return {
      authenticated: false,
      role: 'student',
      needsSetup,
      envConfigured: env.envConfigured,
    };
  }

  const now = Date.now();

  const session = await AdminSessionModel.findOne({
    tokenHash: sha256Hex(rawToken),
    expiresAt: { $gt: now },
  }).lean();

  if (!session) {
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
    email: session.email,
    needsSetup: false,
    envConfigured: env.envConfigured,
  };
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.get('x-requested-with') === 'FolioIQ') return true;
  const origin = req.headers.origin;

  if (!origin) return true;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(
      req.headers['x-forwarded-host'] || req.headers.host || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();

    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

export async function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = await getAuthState(req);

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
  } catch (error) {
    console.error('Admin authentication failed:', error);
    res.status(500).json({ error: 'Authentication service unavailable.' });
  }
}
export async function saveAdminCredentials(
  email: string,
  passwordHash: string
): Promise<boolean> {
  const existing = await AdminAuthModel.findOne().select('_id').lean();

  if (existing) {
    return false;
  }

  await AdminAuthModel.create({
    email,
    passwordHash,
    claimedAt: new Date().toISOString(),
  });

  return true;
}