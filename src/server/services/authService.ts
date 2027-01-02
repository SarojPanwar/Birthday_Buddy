import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import {
  getNextSequenceId,
  getPasswordResetTokensCollection,
  getSessionsCollection,
  getUsersCollection,
  type MongoUserDocument,
} from '../db/mongo.ts';

export const SESSION_COOKIE_NAME = 'bb_session';
const REMEMBER_ME_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_ONLY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export interface SafeUser {
  id: number;
  username: string;
  email: string;
  displayName: string;
  defaultTimezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toSafeUser(doc: MongoUserDocument): SafeUser {
  return {
    id: doc.id,
    username: doc.username,
    email: doc.email,
    displayName: doc.username,
    defaultTimezone: doc.defaultTimezone || 'UTC',
    createdAt: doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt),
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt : new Date(doc.updatedAt),
  };
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEY_LENGTH,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, buf) => {
        if (err) reject(err);
        else resolve(buf);
      },
    );
  });
  return `scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
    return false;
  }

  let expectedBuf: Buffer;
  try {
    expectedBuf = Buffer.from(expectedHex, 'hex');
  } catch {
    return false;
  }
  if (expectedBuf.length !== SCRYPT_KEY_LENGTH) return false;

  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEY_LENGTH, { N: n, r, p }, (err, buf) => {
      if (err) reject(err);
      else resolve(buf);
    });
  });

  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function getSessionSecret(): string | null {
  const secret = (process.env['SESSION_SECRET'] || '').trim();
  return secret.length > 0 ? secret : null;
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signCookieToken(rawToken: string): string {
  const secret = getSessionSecret();
  if (!secret) return rawToken;
  const sig = crypto.createHmac('sha256', secret).update(rawToken).digest('base64url');
  return `${rawToken}.${sig}`;
}

function extractVerifiedCookieToken(cookieValue: string): string | null {
  const secret = getSessionSecret();
  const trimmed = cookieValue.trim();
  if (!trimmed) return null;

  if (secret) {
    const dotIdx = trimmed.indexOf('.');
    if (dotIdx === -1) return null;
    const rawToken = trimmed.slice(0, dotIdx);
    const providedSig = trimmed.slice(dotIdx + 1);
    if (!/^[a-f0-9]{64}$/.test(rawToken) || !providedSig) return null;

    const expectedSig = crypto.createHmac('sha256', secret).update(rawToken).digest('base64url');
    const a = Buffer.from(expectedSig, 'utf8');
    const b = Buffer.from(providedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return rawToken;
  }

  // When SESSION_SECRET is unset, validate raw 256-bit opaque token format
  if (!/^[a-f0-9]{64}$/.test(trimmed)) return null;
  return trimmed;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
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

export function getRawSessionTokenFromRequest(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (rawCookie) {
    return extractVerifiedCookieToken(rawCookie);
  }
  return null;
}

function isSecureRequest(req: Request): boolean {
  if (process.env['NODE_ENV'] === 'production') return true;
  if (req.secure) return true;
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
  return Boolean(proto && proto.split(',')[0].trim().toLowerCase() === 'https');
}

export function setSessionCookie(
  req: Request,
  res: Response,
  rawToken: string,
  rememberMe: boolean,
): void {
  const cookieVal = encodeURIComponent(signCookieToken(rawToken));
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=${cookieVal}`, 'Path=/', 'HttpOnly'];

  if (rememberMe) {
    parts.push(`Max-Age=${Math.floor(REMEMBER_ME_TTL_MS / 1000)}`);
  }

  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function verifySameOriginForMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  // Custom header cannot be attached by cross-site simple HTML form posts
  const requestedWith = req.headers['x-requested-with'];
  if (typeof requestedWith === 'string' && requestedWith.toLowerCase() === 'xmlhttprequest') {
    return true;
  }

  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) {
    return false;
  }

  let originHost = '';
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }

  const fwdHostHeader = req.headers['x-forwarded-host'];
  const fwdHost = (Array.isArray(fwdHostHeader) ? fwdHostHeader[0] : fwdHostHeader)
    ?.split(',')[0]
    ?.trim()
    ?.toLowerCase();
  const host = req.headers.host?.trim().toLowerCase();

  return Boolean((fwdHost && originHost === fwdHost) || (host && originHost === host));
}

export async function createUserAccount(params: {
  username: string;
  email: string;
  password: string;
  defaultTimezone?: string;
}): Promise<SafeUser> {
  const users = await getUsersCollection();
  const email = normalizeEmail(params.email);
  const existing = await users.findOne({ email }, { projection: { _id: 1 } });
  if (existing) {
    // Perform equivalent password hashing work to reduce timing side-channels
    await hashPassword(params.password);
    const err = new Error(
      'Unable to create account with the provided details. If you already have an account, please log in or reset your password.',
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 400;
    err.code = 'SIGNUP_REJECTED';
    throw err;
  }

  const id = await getNextSequenceId('users');
  const passwordHash = await hashPassword(params.password);
  const now = new Date();
  const doc: MongoUserDocument = {
    id,
    username: params.username.trim(),
    email,
    passwordHash,
    defaultTimezone: params.defaultTimezone || 'UTC',
    createdAt: now,
    updatedAt: now,
  };

  try {
    await users.insertOne(doc);
  } catch (dbErr: unknown) {
    const code =
      typeof dbErr === 'object' && dbErr !== null && 'code' in dbErr
        ? Number((dbErr as { code?: number }).code)
        : 0;
    if (code === 11000) {
      const dupErr = new Error(
        'Unable to create account with the provided details. If you already have an account, please log in or reset your password.',
      ) as Error & { statusCode?: number; code?: string };
      dupErr.statusCode = 400;
      dupErr.code = 'SIGNUP_REJECTED';
      throw dupErr;
    }
    throw dbErr;
  }

  return toSafeUser(doc);
}

export async function authenticateUser(
  emailRaw: string,
  password: string,
): Promise<SafeUser | null> {
  const users = await getUsersCollection();
  const email = normalizeEmail(emailRaw);
  const userDoc = await users.findOne({ email });
  if (!userDoc) return null;

  const valid = await verifyPassword(password, userDoc.passwordHash);
  if (!valid) return null;
  return toSafeUser(userDoc);
}

export async function createSession(userId: number, rememberMe: boolean): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const sessions = await getSessionsCollection();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const ttlMs = rememberMe ? REMEMBER_ME_TTL_MS : SESSION_ONLY_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttlMs);

  await sessions.insertOne({
    tokenHash,
    userId,
    rememberMe,
    expiresAt,
    createdAt: now,
  });

  return { rawToken, expiresAt };
}

export async function getSessionUserByToken(rawToken: string): Promise<SafeUser | null> {
  const sessions = await getSessionsCollection();
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const session = await sessions.findOne({
    tokenHash,
    expiresAt: { $gt: now },
  });
  if (!session) return null;

  const users = await getUsersCollection();
  const userDoc = await users.findOne(
    { id: session.userId },
    { projection: { passwordHash: 0 } },
  );
  if (!userDoc) return null;
  return toSafeUser(userDoc as MongoUserDocument);
}

export async function revokeSessionByToken(rawToken: string): Promise<void> {
  const sessions = await getSessionsCollection();
  const tokenHash = hashSessionToken(rawToken);
  await sessions.deleteOne({ tokenHash });
}

export async function updateUserPreferencesInMongo(
  userId: number,
  updates: { username?: string; displayName?: string; defaultTimezone?: string },
): Promise<SafeUser | null> {
  const users = await getUsersCollection();
  const nextName = (updates.username ?? updates.displayName)?.trim();
  const setFields: Partial<MongoUserDocument> = {
    updatedAt: new Date(),
  };
  if (nextName) {
    setFields.username = nextName;
  }
  if (updates.defaultTimezone) {
    setFields.defaultTimezone = updates.defaultTimezone;
  }

  const updated = await users.findOneAndUpdate(
    { id: userId },
    { $set: setFields },
    { returnDocument: 'after', projection: { passwordHash: 0 } },
  );
  if (!updated) return null;
  return toSafeUser(updated as MongoUserDocument);
}

export async function findUserByEmailForReset(
  emailRaw: string,
): Promise<{ id: number; email: string } | null> {
  const users = await getUsersCollection();
  const email = normalizeEmail(emailRaw);
  const doc = await users.findOne({ email }, { projection: { id: 1, email: 1 } });
  if (!doc) return null;
  return { id: doc.id, email: doc.email };
}

export async function createPasswordResetToken(userId: number): Promise<{
  rawToken: string;
  expiresAt: Date;
}> {
  const tokens = await getPasswordResetTokensCollection();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

  // Invalidate any previous unused reset tokens for this user
  await tokens.deleteMany({ userId });
  await tokens.insertOne({
    tokenHash,
    userId,
    expiresAt,
    createdAt: now,
  });

  return { rawToken, expiresAt };
}

export async function resetPasswordWithToken(
  rawToken: string,
  newPassword: string,
): Promise<{ ok: boolean }> {
  const trimmed = rawToken.trim();
  if (!/^[a-f0-9]{64}$/.test(trimmed)) {
    return { ok: false };
  }

  const tokens = await getPasswordResetTokensCollection();
  const tokenHash = hashSessionToken(trimmed);
  const now = new Date();

  // Atomically consume the unexpired token so it can only be used once
  const consumed = await tokens.findOneAndDelete({
    tokenHash,
    expiresAt: { $gt: now },
  });
  if (!consumed) {
    return { ok: false };
  }

  const passwordHash = await hashPassword(newPassword);
  const users = await getUsersCollection();
  const updated = await users.updateOne(
    { id: consumed.userId },
    { $set: { passwordHash, updatedAt: now } },
  );
  if (updated.matchedCount === 0) {
    return { ok: false };
  }

  // Invalidate any other reset tokens and all active sessions for this account
  const sessions = await getSessionsCollection();
  await Promise.all([
    tokens.deleteMany({ userId: consumed.userId }),
    sessions.deleteMany({ userId: consumed.userId }),
  ]);

  return { ok: true };
}
