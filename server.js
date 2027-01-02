// server.ts
import "dotenv/config";
import express2 from "express";
import helmet from "helmet";
import rateLimit2 from "express-rate-limit";
import crypto4 from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// src/server/routes.ts
import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import crypto2 from "node:crypto";

// src/server/services/authService.ts
import crypto from "node:crypto";

// src/server/db/mongo.ts
import { MongoClient, ObjectId, ServerApiVersion } from "mongodb";
var MongoConfigError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "MongoConfigError";
  }
};
function classifyMongoError(error) {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/ssl alert number 80|tlsv1 alert internal error|ssl3_read_bytes/i.test(raw)) {
    return 'MongoDB Atlas blocked the connection from this server IP (TLS alert 80). In MongoDB Atlas \u2192 Security \u2192 Network Access, click "Add IP Address" \u2192 "Allow Access from Anywhere" (0.0.0.0/0), wait ~1 minute for it to activate, and try again.';
  }
  if (/authentication failed|bad auth/i.test(raw)) {
    return "MongoDB authentication failed. Double-check the username and password in MONGODB_URI (and URL-encode special characters in the password).";
  }
  if (/enotfound|querysrv|getaddrinfo/i.test(raw)) {
    return "Could not resolve the MongoDB Atlas hostname. Verify your MONGODB_URI connection string.";
  }
  if (/server selection timed out|etimedout/i.test(raw)) {
    return "MongoDB connection timed out. Check that your Atlas cluster is active (not paused) and allows 0.0.0.0/0 in Network Access.";
  }
  return "Unable to reach MongoDB right now. Please check your connection settings and try again.";
}
var DEFAULT_DB_NAME = "Birthday_Buddy";
var DEFAULT_BIRTHDAYS_COLLECTION = "birthdays";
var cachedClient = null;
var cachedClientPromise = null;
var cachedUri = null;
var indexesPromise = null;
function readMongoConfig() {
  const uri = (process.env["MONGODB_URI"] || "").trim();
  const dbName = (process.env["MONGODB_DB_NAME"] || DEFAULT_DB_NAME).trim() || DEFAULT_DB_NAME;
  const birthdaysCollection = (process.env["MONGODB_COLLECTION_NAME"] || DEFAULT_BIRTHDAYS_COLLECTION).trim() || DEFAULT_BIRTHDAYS_COLLECTION;
  if (!uri) {
    throw new MongoConfigError(
      "MongoDB is not configured on the server. Add MONGODB_URI in Settings \u2192 Secrets."
    );
  }
  return { uri, dbName, birthdaysCollection };
}
function isMongoConfigured() {
  return Boolean(process.env["MONGODB_URI"]?.trim());
}
function getBirthdaysCollectionName() {
  return (process.env["MONGODB_COLLECTION_NAME"] || DEFAULT_BIRTHDAYS_COLLECTION).trim() || DEFAULT_BIRTHDAYS_COLLECTION;
}
async function getMongoClient(uri) {
  if (cachedClient && cachedUri === uri) {
    return cachedClient;
  }
  if (cachedClientPromise && cachedUri === uri) {
    return cachedClientPromise;
  }
  if (cachedClient && cachedUri !== uri) {
    await cachedClient.close().catch(() => void 0);
    cachedClient = null;
    cachedClientPromise = null;
    indexesPromise = null;
  }
  cachedUri = uri;
  const isSrv = uri.startsWith("mongodb+srv://");
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 8e3,
    connectTimeoutMS: 8e3,
    maxPoolSize: 10,
    ...isSrv ? { tls: true } : {},
    serverApi: {
      version: ServerApiVersion.v1,
      strict: true,
      deprecationErrors: true
    }
  });
  cachedClientPromise = client.connect().then((connected) => {
    cachedClient = connected;
    return connected;
  }).catch((err) => {
    cachedClient = null;
    cachedClientPromise = null;
    cachedUri = null;
    indexesPromise = null;
    throw err;
  });
  return cachedClientPromise;
}
async function ensureIndexes(db, birthdaysCollection) {
  if (indexesPromise) {
    return indexesPromise;
  }
  indexesPromise = (async () => {
    try {
      await Promise.all([
        db.collection("users").createIndex({ email: 1 }, { unique: true }),
        db.collection("users").createIndex({ id: 1 }, { unique: true }),
        db.collection("sessions").createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection("sessions").createIndex({ userId: 1 }),
        db.collection("password_reset_tokens").createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection("password_reset_tokens").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection("password_reset_tokens").createIndex({ userId: 1 }),
        db.collection(birthdaysCollection).createIndex({ id: 1 }, { unique: true, sparse: true }),
        db.collection(birthdaysCollection).createIndex({ userId: 1, birthMonth: 1, birthDay: 1 }),
        db.collection("reminders").createIndex({ id: 1 }, { unique: true }),
        db.collection("reminders").createIndex({ userId: 1 }),
        db.collection("reminders").createIndex({ birthdayId: 1 }),
        db.collection("reminders").createIndex({ isPaused: 1, nextRunAt: 1 }),
        db.collection("birthday_cards").createIndex({ id: 1 }, { unique: true }),
        db.collection("birthday_cards").createIndex({ shareToken: 1 }, { unique: true }),
        db.collection("birthday_cards").createIndex({ userId: 1, updatedAt: -1 }),
        db.collection("scheduled_surprises").createIndex({ id: 1 }, { unique: true }),
        db.collection("scheduled_surprises").createIndex({ dedupeKey: 1 }, { unique: true }),
        db.collection("scheduled_surprises").createIndex({ status: 1, scheduledFor: 1 }),
        db.collection("scheduled_surprises").createIndex({ userId: 1 }),
        db.collection("push_subscriptions").createIndex({ id: 1 }, { unique: true }),
        db.collection("push_subscriptions").createIndex({ endpoint: 1 }, { unique: true }),
        db.collection("push_subscriptions").createIndex({ userId: 1, isActive: 1 }),
        db.collection("notification_logs").createIndex({ id: 1 }, { unique: true }),
        db.collection("notification_logs").createIndex({ dedupeKey: 1 }, { unique: true }),
        db.collection("notification_logs").createIndex({ userId: 1, sentAt: -1 }),
        db.collection("app_configs").createIndex({ key: 1 }, { unique: true })
      ]);
    } catch (err) {
      indexesPromise = null;
      console.error("MongoDB index setup warning:", classifyMongoError(err));
    }
  })();
  return indexesPromise;
}
async function getMongoDb() {
  const { uri, dbName, birthdaysCollection } = readMongoConfig();
  const client = await getMongoClient(uri);
  const db = client.db(dbName);
  await ensureIndexes(db, birthdaysCollection);
  return db;
}
async function getNextSequenceId(name) {
  const db = await getMongoDb();
  const counters2 = db.collection("counters");
  const result = await counters2.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after" }
  );
  if (!result || typeof result.seq !== "number") {
    throw new Error(`Unable to allocate ID for ${name}.`);
  }
  return result.seq;
}
async function getUsersCollection() {
  const db = await getMongoDb();
  return db.collection("users");
}
async function getSessionsCollection() {
  const db = await getMongoDb();
  return db.collection("sessions");
}
async function getPasswordResetTokensCollection() {
  const db = await getMongoDb();
  return db.collection("password_reset_tokens");
}
async function getBirthdaysCollection() {
  const db = await getMongoDb();
  return db.collection(getBirthdaysCollectionName());
}
async function getRemindersCollection() {
  const db = await getMongoDb();
  return db.collection("reminders");
}
async function getCardsCollection() {
  const db = await getMongoDb();
  return db.collection("birthday_cards");
}
async function getSurprisesCollection() {
  const db = await getMongoDb();
  return db.collection("scheduled_surprises");
}
async function getPushSubscriptionsCollection() {
  const db = await getMongoDb();
  return db.collection("push_subscriptions");
}
async function getNotificationLogsCollection() {
  const db = await getMongoDb();
  return db.collection("notification_logs");
}
async function getAppConfigsCollection() {
  const db = await getMongoDb();
  return db.collection("app_configs");
}
function formatBirthdayDateForEntry(birthMonth, birthDay, birthYear) {
  const mm = String(birthMonth).padStart(2, "0");
  const dd = String(birthDay).padStart(2, "0");
  return birthYear ? `${birthYear}-${mm}-${dd}` : `${mm}-${dd}`;
}
async function closeMongoClient() {
  const client = cachedClient;
  cachedClient = null;
  cachedClientPromise = null;
  cachedUri = null;
  indexesPromise = null;
  if (client) {
    await client.close().catch(() => void 0);
  }
}

// src/server/services/authService.ts
var SESSION_COOKIE_NAME = "bb_session";
var REMEMBER_ME_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
var SESSION_ONLY_TTL_MS = 24 * 60 * 60 * 1e3;
var PASSWORD_RESET_TTL_MS = 30 * 60 * 1e3;
var SCRYPT_KEY_LENGTH = 64;
var SCRYPT_N = 16384;
var SCRYPT_R = 8;
var SCRYPT_P = 1;
function toSafeUser(doc) {
  return {
    id: doc.id,
    username: doc.username,
    email: doc.email,
    displayName: doc.username,
    defaultTimezone: doc.defaultTimezone || "UTC",
    createdAt: doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt),
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt : new Date(doc.updatedAt)
  };
}
function normalizeEmail(raw) {
  return raw.trim().toLowerCase();
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEY_LENGTH,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, buf) => {
        if (err) reject(err);
        else resolve(buf);
      }
    );
  });
  return `scrypt:${SCRYPT_N}:${SCRYPT_R}:${SCRYPT_P}:${salt}:${derived.toString("hex")}`;
}
async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(n) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
    return false;
  }
  let expectedBuf;
  try {
    expectedBuf = Buffer.from(expectedHex, "hex");
  } catch {
    return false;
  }
  if (expectedBuf.length !== SCRYPT_KEY_LENGTH) return false;
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEY_LENGTH, { N: n, r, p }, (err, buf) => {
      if (err) reject(err);
      else resolve(buf);
    });
  });
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}
function getSessionSecret() {
  const secret = (process.env["SESSION_SECRET"] || "").trim();
  return secret.length > 0 ? secret : null;
}
function hashSessionToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
function signCookieToken(rawToken) {
  const secret = getSessionSecret();
  if (!secret) return rawToken;
  const sig = crypto.createHmac("sha256", secret).update(rawToken).digest("base64url");
  return `${rawToken}.${sig}`;
}
function extractVerifiedCookieToken(cookieValue) {
  const secret = getSessionSecret();
  const trimmed = cookieValue.trim();
  if (!trimmed) return null;
  if (secret) {
    const dotIdx = trimmed.indexOf(".");
    if (dotIdx === -1) return null;
    const rawToken = trimmed.slice(0, dotIdx);
    const providedSig = trimmed.slice(dotIdx + 1);
    if (!/^[a-f0-9]{64}$/.test(rawToken) || !providedSig) return null;
    const expectedSig = crypto.createHmac("sha256", secret).update(rawToken).digest("base64url");
    const a = Buffer.from(expectedSig, "utf8");
    const b = Buffer.from(providedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return rawToken;
  }
  if (!/^[a-f0-9]{64}$/.test(trimmed)) return null;
  return trimmed;
}
function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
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
function getRawSessionTokenFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie);
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (rawCookie) {
    return extractVerifiedCookieToken(rawCookie);
  }
  return null;
}
function isSecureRequest(req) {
  if (process.env["NODE_ENV"] === "production") return true;
  if (req.secure) return true;
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
  return Boolean(proto && proto.split(",")[0].trim().toLowerCase() === "https");
}
function setSessionCookie(req, res, rawToken, rememberMe) {
  const cookieVal = encodeURIComponent(signCookieToken(rawToken));
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=${cookieVal}`, "Path=/", "HttpOnly"];
  if (rememberMe) {
    parts.push(`Max-Age=${Math.floor(REMEMBER_ME_TTL_MS / 1e3)}`);
  }
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}
function clearSessionCookie(req, res) {
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, "Path=/", "HttpOnly", "Max-Age=0"];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.append("Set-Cookie", parts.join("; "));
}
function verifySameOriginForMutation(req) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  const requestedWith = req.headers["x-requested-with"];
  if (typeof requestedWith === "string" && requestedWith.toLowerCase() === "xmlhttprequest") {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !origin) {
    return false;
  }
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const fwdHostHeader = req.headers["x-forwarded-host"];
  const fwdHost = (Array.isArray(fwdHostHeader) ? fwdHostHeader[0] : fwdHostHeader)?.split(",")[0]?.trim()?.toLowerCase();
  const host = req.headers.host?.trim().toLowerCase();
  return Boolean(fwdHost && originHost === fwdHost || host && originHost === host);
}
async function createUserAccount(params) {
  const users = await getUsersCollection();
  const email = normalizeEmail(params.email);
  const existing = await users.findOne({ email }, { projection: { _id: 1 } });
  if (existing) {
    const err = new Error("An account with this email already exists.");
    err.statusCode = 409;
    throw err;
  }
  const id = await getNextSequenceId("users");
  const passwordHash = await hashPassword(params.password);
  const now = /* @__PURE__ */ new Date();
  const doc = {
    id,
    username: params.username.trim(),
    email,
    passwordHash,
    defaultTimezone: params.defaultTimezone || "UTC",
    createdAt: now,
    updatedAt: now
  };
  try {
    await users.insertOne(doc);
  } catch (dbErr) {
    const code = typeof dbErr === "object" && dbErr !== null && "code" in dbErr ? Number(dbErr.code) : 0;
    if (code === 11e3) {
      const dupErr = new Error("An account with this email already exists.");
      dupErr.statusCode = 409;
      throw dupErr;
    }
    throw dbErr;
  }
  return toSafeUser(doc);
}
async function authenticateUser(emailRaw, password) {
  const users = await getUsersCollection();
  const email = normalizeEmail(emailRaw);
  const userDoc = await users.findOne({ email });
  if (!userDoc) return null;
  const valid = await verifyPassword(password, userDoc.passwordHash);
  if (!valid) return null;
  return toSafeUser(userDoc);
}
async function createSession(userId, rememberMe) {
  const sessions = await getSessionsCollection();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const now = /* @__PURE__ */ new Date();
  const ttlMs = rememberMe ? REMEMBER_ME_TTL_MS : SESSION_ONLY_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttlMs);
  await sessions.insertOne({
    tokenHash,
    userId,
    rememberMe,
    expiresAt,
    createdAt: now
  });
  return { rawToken, expiresAt };
}
async function getSessionUserByToken(rawToken) {
  const sessions = await getSessionsCollection();
  const tokenHash = hashSessionToken(rawToken);
  const now = /* @__PURE__ */ new Date();
  const session = await sessions.findOne({
    tokenHash,
    expiresAt: { $gt: now }
  });
  if (!session) return null;
  const users = await getUsersCollection();
  const userDoc = await users.findOne(
    { id: session.userId },
    { projection: { passwordHash: 0 } }
  );
  if (!userDoc) return null;
  return toSafeUser(userDoc);
}
async function revokeSessionByToken(rawToken) {
  const sessions = await getSessionsCollection();
  const tokenHash = hashSessionToken(rawToken);
  await sessions.deleteOne({ tokenHash });
}
async function updateUserPreferencesInMongo(userId, updates) {
  const users = await getUsersCollection();
  const nextName = (updates.username ?? updates.displayName)?.trim();
  const setFields = {
    updatedAt: /* @__PURE__ */ new Date()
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
    { returnDocument: "after", projection: { passwordHash: 0 } }
  );
  if (!updated) return null;
  return toSafeUser(updated);
}
async function findUserByEmailForReset(emailRaw) {
  const users = await getUsersCollection();
  const email = normalizeEmail(emailRaw);
  const doc = await users.findOne({ email }, { projection: { id: 1, email: 1 } });
  if (!doc) return null;
  return { id: doc.id, email: doc.email };
}
async function createPasswordResetToken(userId) {
  const tokens = await getPasswordResetTokensCollection();
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const now = /* @__PURE__ */ new Date();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
  await tokens.deleteMany({ userId });
  await tokens.insertOne({
    tokenHash,
    userId,
    expiresAt,
    createdAt: now
  });
  return { rawToken, expiresAt };
}
async function resetPasswordWithToken(rawToken, newPassword) {
  const trimmed = rawToken.trim();
  if (!/^[a-f0-9]{64}$/.test(trimmed)) {
    return { ok: false };
  }
  const tokens = await getPasswordResetTokensCollection();
  const tokenHash = hashSessionToken(trimmed);
  const now = /* @__PURE__ */ new Date();
  const consumed = await tokens.findOneAndDelete({
    tokenHash,
    expiresAt: { $gt: now }
  });
  if (!consumed) {
    return { ok: false };
  }
  const passwordHash = await hashPassword(newPassword);
  const users = await getUsersCollection();
  const updated = await users.updateOne(
    { id: consumed.userId },
    { $set: { passwordHash, updatedAt: now } }
  );
  if (updated.matchedCount === 0) {
    return { ok: false };
  }
  const sessions = await getSessionsCollection();
  await Promise.all([
    tokens.deleteMany({ userId: consumed.userId }),
    sessions.deleteMany({ userId: consumed.userId })
  ]);
  return { ok: true };
}

// src/middleware/auth.ts
var requireAuth = async (req, res, next) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: "Forbidden: Cross-origin request rejected." });
    return;
  }
  const token = getRawSessionTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "Unauthorized: Please sign in to continue." });
    return;
  }
  try {
    const user = await getSessionUserByToken(token);
    if (!user) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: "Unauthorized: Invalid or expired session." });
      return;
    }
    req.user = user;
    req.sessionToken = token;
    next();
  } catch (error) {
    if (error instanceof MongoConfigError) {
      res.status(503).json({ error: error.message });
      return;
    }
    console.error("Session authentication failed:", classifyMongoError(error));
    res.status(503).json({ error: classifyMongoError(error) });
  }
};

// src/server/services/emailService.ts
var BREVO_EMAIL_ENDPOINT = "https://api.brevo.com/v3/smtp/email";
var DEFAULT_SENDER_NAME = "Birthday Reminder";
var BREVO_REQUEST_TIMEOUT_MS = 1e4;
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function sanitizeBaseUrl(raw) {
  const trimmed = (raw || "").trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "MY_APP_URL") return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  } catch {
    return "";
  }
}
function buildPasswordResetUrl(rawToken, fallbackBaseUrl) {
  const baseUrl = sanitizeBaseUrl(process.env["APP_URL"]) || sanitizeBaseUrl(fallbackBaseUrl);
  const encodedToken = encodeURIComponent(rawToken);
  return `${baseUrl}/reset-password?token=${encodedToken}`;
}
function buildPasswordResetEmailHtml(resetUrl) {
  const safeHref = escapeHtml(resetUrl);
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset your password</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FFFBF7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1F1629;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background-color:#FFFFFF;border:1px solid #F1DFE7;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="height:4px;background:linear-gradient(90deg,#E11D48,#EC4899,#F97316);"></td>
            </tr>
            <tr>
              <td style="padding:32px 28px;">
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;font-weight:800;color:#1F1629;">
                  Reset your password
                </h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.55;color:#4A3F57;">
                  We received a request to reset your password. Click the button below to choose a new password.
                </p>
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 22px;">
                  <tr>
                    <td align="center" style="border-radius:12px;background-color:#E11D48;">
                      <a href="${safeHref}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">
                        Reset password
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#6C5F79;">
                  This link expires in 30 minutes and can only be used once. If you did not request a password reset, you can safely ignore this email.
                </p>
                <p style="margin:18px 0 0;padding-top:16px;border-top:1px solid #F1DFE7;font-size:12px;line-height:1.5;color:#6C5F79;word-break:break-all;">
                  If the button does not work, copy and paste this link into your browser:<br />
                  <a href="${safeHref}" style="color:#BE123C;text-decoration:underline;">${safeHref}</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
function redactSensitiveText(text, apiKey, rawToken) {
  let cleaned = text;
  if (apiKey) {
    cleaned = cleaned.split(apiKey).join("[REDACTED_API_KEY]");
  }
  if (rawToken) {
    cleaned = cleaned.split(rawToken).join("[REDACTED_TOKEN]");
    const encoded = encodeURIComponent(rawToken);
    if (encoded !== rawToken) {
      cleaned = cleaned.split(encoded).join("[REDACTED_TOKEN]");
    }
  }
  return cleaned;
}
function extractBrevoErrorMessage(rawBody) {
  if (!rawBody) return "Empty response body";
  try {
    const parsed = JSON.parse(rawBody);
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      const codePrefix = typeof parsed.code === "string" && parsed.code ? `[${parsed.code}] ` : "";
      return `${codePrefix}${parsed.message.trim()}`;
    }
  } catch {
  }
  return rawBody.slice(0, 500).trim();
}
async function sendPasswordResetEmail(params) {
  const apiKey = (process.env["BREVO_API_KEY"] || "").trim();
  const senderEmail = (process.env["BREVO_SENDER_EMAIL"] || "").trim();
  const senderName = (process.env["BREVO_SENDER_NAME"] || "").trim() || DEFAULT_SENDER_NAME;
  if (!apiKey) {
    console.error("Brevo password reset email skipped: BREVO_API_KEY is not configured.");
    return { ok: false };
  }
  if (!senderEmail) {
    console.error("Brevo password reset email skipped: BREVO_SENDER_EMAIL is not configured.");
    return { ok: false };
  }
  const resetUrl = buildPasswordResetUrl(params.rawToken, params.fallbackBaseUrl);
  if (!/^https?:\/\//i.test(resetUrl)) {
    console.error(
      "Brevo password reset email skipped: APP_URL is missing or invalid (expected http/https origin)."
    );
    return { ok: false };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), BREVO_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(BREVO_EMAIL_ENDPOINT, {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        sender: {
          name: senderName,
          email: senderEmail
        },
        to: [{ email: params.toEmail }],
        subject: "Reset your password",
        htmlContent: buildPasswordResetEmailHtml(resetUrl)
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      const rawBody = await response.text().catch(() => "");
      const errorMessage = redactSensitiveText(
        extractBrevoErrorMessage(rawBody),
        apiKey,
        params.rawToken
      );
      console.error(
        `Brevo password reset email failed (HTTP ${response.status}): ${errorMessage}`
      );
      return { ok: false, status: response.status };
    }
    return { ok: true, status: response.status };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err ?? "Unknown error");
    const safeMessage = redactSensitiveText(message, apiKey, params.rawToken);
    console.error(`Brevo password reset email request error: ${safeMessage}`);
    return { ok: false };
  } finally {
    clearTimeout(timeout);
  }
}

// src/server/services/birthdayMath.ts
import { DateTime, IANAZone } from "luxon";
function isLeapYear(year) {
  return year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
}
function isValidTimezone(tz) {
  if (!tz || typeof tz !== "string") return false;
  return IANAZone.isValidZone(tz);
}
function normalizeTimezone(tz) {
  if (tz && isValidTimezone(tz)) return tz;
  return "UTC";
}
function isValidCalendarDay(month, day) {
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const dt = DateTime.fromObject({ year: 2024, month, day });
  return dt.isValid && dt.month === month && dt.day === day;
}
function resolveObservedDate(birthMonth, birthDay, year) {
  if (birthMonth === 2 && birthDay === 29 && !isLeapYear(year)) {
    return { month: 2, day: 28 };
  }
  return { month: birthMonth, day: birthDay };
}
function parseNotifyTime(notifyTime) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(notifyTime.trim());
  if (!match) {
    throw new Error("Notification time must use 24-hour HH:mm format.");
  }
  return { hour: Number(match[1]), minute: Number(match[2]) };
}
function computeBirthdayDetails(birthMonth, birthDay, birthYear, timezone, referenceNow = /* @__PURE__ */ new Date()) {
  const safeTz = normalizeTimezone(timezone);
  const nowLocal = DateTime.fromJSDate(referenceNow, { zone: safeTz }).startOf("day");
  const currentYear = nowLocal.year;
  let observedThisYear = resolveObservedDate(birthMonth, birthDay, currentYear);
  let candidate = DateTime.fromObject(
    { year: currentYear, month: observedThisYear.month, day: observedThisYear.day },
    { zone: safeTz }
  ).startOf("day");
  let targetYear = currentYear;
  if (candidate < nowLocal) {
    targetYear = currentYear + 1;
    observedThisYear = resolveObservedDate(birthMonth, birthDay, targetYear);
    candidate = DateTime.fromObject(
      { year: targetYear, month: observedThisYear.month, day: observedThisYear.day },
      { zone: safeTz }
    ).startOf("day");
  }
  const daysUntil = Math.round(candidate.diff(nowLocal, "days").days);
  const isToday = daysUntil === 0;
  const isUpcomingSoon = daysUntil >= 0 && daysUntil <= 30;
  const isLeapDayBirthday = birthMonth === 2 && birthDay === 29;
  const turningAge = typeof birthYear === "number" && Number.isInteger(birthYear) && birthYear <= targetYear ? targetYear - birthYear : null;
  const displayBase = DateTime.fromObject({ year: 2024, month: birthMonth, day: birthDay });
  const formattedDate = typeof birthYear === "number" ? `${displayBase.toFormat("MMM d")}, ${birthYear}` : displayBase.toFormat("MMM d");
  const formattedNextDate = candidate.toFormat("ccc, MMM d, yyyy");
  return {
    nextBirthdayDate: candidate.toFormat("yyyy-MM-dd"),
    daysUntil,
    isToday,
    isUpcomingSoon,
    isLeapDayBirthday,
    observedMonth: observedThisYear.month,
    observedDay: observedThisYear.day,
    turningAge,
    targetYear,
    formattedDate,
    formattedNextDate
  };
}
function computeNextReminderUtc(params) {
  const safeTz = normalizeTimezone(params.timezone);
  const { hour, minute } = parseNotifyTime(params.notifyTime);
  const refUtc = DateTime.fromJSDate(params.referenceNow ?? /* @__PURE__ */ new Date(), { zone: "utc" });
  const refLocal = refUtc.setZone(safeTz);
  const startYear = Math.max(refLocal.year, params.minTargetYear ?? refLocal.year);
  for (let offset = 0; offset <= 3; offset++) {
    const targetYear = startYear + offset;
    const observed2 = resolveObservedDate(params.birthMonth, params.birthDay, targetYear);
    const birthdayLocal = DateTime.fromObject(
      { year: targetYear, month: observed2.month, day: observed2.day, hour, minute, second: 0, millisecond: 0 },
      { zone: safeTz }
    );
    const triggerLocal = birthdayLocal.minus({ days: params.daysBefore });
    const triggerUtc = triggerLocal.toUTC();
    if (triggerUtc > refUtc) {
      return {
        nextRunAtUtc: triggerUtc.toJSDate(),
        targetBirthdayYear: targetYear
      };
    }
  }
  const fallbackYear = startYear + 4;
  const observed = resolveObservedDate(params.birthMonth, params.birthDay, fallbackYear);
  const fallback = DateTime.fromObject(
    { year: fallbackYear, month: observed.month, day: observed.day, hour, minute, second: 0, millisecond: 0 },
    { zone: safeTz }
  ).minus({ days: params.daysBefore }).toUTC();
  return {
    nextRunAtUtc: fallback.toJSDate(),
    targetBirthdayYear: fallbackYear
  };
}
function buildReminderDedupeKey(reminderId, targetBirthdayYear, daysBefore) {
  return `rem:${reminderId}:${targetBirthdayYear}:${daysBefore}`;
}
function buildDefaultReminderText(params) {
  const name = params.personName.trim();
  let title = "";
  let defaultBody = "";
  if (params.daysBefore === 0) {
    title = `Today is ${name}'s birthday!`;
    defaultBody = params.turningAge !== null && params.turningAge !== void 0 ? `${name} turns ${params.turningAge} today. Send them a warm birthday wish!` : `Celebrate ${name} today and send a thoughtful birthday wish!`;
  } else if (params.daysBefore === 1) {
    title = `${name}'s birthday is tomorrow`;
    defaultBody = params.turningAge !== null && params.turningAge !== void 0 ? `${name} turns ${params.turningAge} tomorrow. Time to get your wish ready!` : `A quick heads-up so you can make ${name}'s day special tomorrow.`;
  } else if (params.daysBefore === 7) {
    title = `${name}'s birthday is in 1 week`;
    defaultBody = `7 days until ${name}'s birthday \u2014 plenty of time to plan a gift or note.`;
  } else {
    title = `${name}'s birthday is in ${params.daysBefore} days`;
    defaultBody = `Upcoming birthday reminder for ${name}.`;
  }
  const body = params.customMessage?.trim() ? params.customMessage.trim() : defaultBody;
  return { title, body };
}

// src/server/services/pushService.ts
import * as webpush from "web-push";

// src/server/validators.ts
import { z } from "zod";

// src/shared/types.ts
var CARD_CATEGORIES = [
  "Friends",
  "Family",
  "Parents",
  "Siblings",
  "Romantic",
  "Funny",
  "Minimalist",
  "Professional",
  "Kids"
];

// src/server/validators.ts
var MAX_CARD_PHOTO_BYTES = 2 * 1024 * 1024;
function getCurrentYear(referenceDate = /* @__PURE__ */ new Date()) {
  return referenceDate.getUTCFullYear();
}
function estimateBase64DecodedBytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return Number.POSITIVE_INFINITY;
  const b64 = dataUrl.slice(commaIdx + 1).trim();
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor(b64.length * 3 / 4) - padding);
}
var optionalShortText = (max) => z.union([z.string().trim().max(max), z.null()]).optional().transform((v) => v && v.length > 0 ? v : null);
var optionalEmail = z.union([z.string().trim().email("Please enter a valid email address.").max(160), z.literal(""), z.null()]).optional().transform((v) => v && v.length > 0 ? v : null);
var optionalCoord = (min, max) => z.union([z.coerce.number().min(min).max(max), z.literal(""), z.null()]).optional().transform((v) => typeof v === "number" && Number.isFinite(v) ? v : null);
var birthdayInputSchema = z.object({
  personName: z.string().trim().min(1, "Please enter a name.").max(120, "Name is too long."),
  birthMonth: z.coerce.number().int().min(1).max(12),
  birthDay: z.coerce.number().int().min(1).max(31),
  birthYear: z.union([z.coerce.number().int().min(1900), z.null(), z.literal("")]).optional().refine((yr) => yr === null || yr === void 0 || yr === "" || yr <= getCurrentYear(), {
    message: "Birth year cannot be in the future."
  }),
  relationship: z.string().trim().min(1).max(50).default("Friend"),
  notes: z.string().trim().max(1e3).optional().default(""),
  // Optional private recipient contact & delivery address fields
  fullName: optionalShortText(140),
  phone: optionalShortText(40),
  email: optionalEmail,
  whatsappNumber: optionalShortText(40),
  deliveryAddress: optionalShortText(400),
  city: optionalShortText(100),
  state: optionalShortText(100),
  pinCode: optionalShortText(20),
  latitude: optionalCoord(-90, 90),
  longitude: optionalCoord(-180, 180)
}).refine((data) => isValidCalendarDay(data.birthMonth, data.birthDay), {
  message: "That calendar date does not exist (for example, Feb 30 or Apr 31).",
  path: ["birthDay"]
});
var reminderInputSchema = z.object({
  birthdayId: z.coerce.number().int().positive(),
  daysBefore: z.coerce.number().int().min(0, "Days before must be 0 or greater.").max(365, "Maximum is 365 days before."),
  notifyTime: z.string().trim().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Use 24-hour HH:mm time format (e.g. 09:00)."),
  timezone: z.string().trim().refine((tz) => isValidTimezone(tz), {
    message: "Select a valid IANA timezone."
  }),
  customMessage: z.string().trim().max(300, "Keep custom messages under 300 characters.").optional().default(""),
  isPaused: z.boolean().optional().default(false)
});
var reminderUpdateSchema = z.object({
  daysBefore: z.coerce.number().int().min(0).max(365).optional(),
  notifyTime: z.string().trim().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
  timezone: z.string().trim().refine((tz) => isValidTimezone(tz), { message: "Select a valid IANA timezone." }).optional(),
  customMessage: z.string().trim().max(300).optional(),
  isPaused: z.boolean().optional()
});
var ALLOWED_PUSH_EXACT_HOSTS = /* @__PURE__ */ new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "updates-autopush.stage.mozaws.net",
  "updates-autopush.dev.mozaws.net",
  "push.apple.com",
  "web.push.apple.com",
  "notify.windows.com"
]);
var ALLOWED_PUSH_SUFFIXES = [
  ".push.apple.com",
  ".notify.windows.com",
  ".push.services.mozilla.com"
];
function isIpLiteral(hostname) {
  if (hostname.includes(":") || hostname.startsWith("[") || hostname.endsWith("]")) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return true;
  }
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    return true;
  }
  return false;
}
function isAllowedPushEndpoint(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host.endsWith(".") || isIpLiteral(host)) {
    return false;
  }
  if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) {
    return true;
  }
  return ALLOWED_PUSH_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}
var pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(2048).refine(isAllowedPushEndpoint, "Push endpoint must use an approved Web Push service domain over HTTPS."),
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(5).max(200)
  }),
  deviceLabel: z.string().trim().max(80).optional().default("Web Browser")
});
var pushUnsubscribeSchema = z.object({
  endpoint: z.string().url().max(2048)
});
var wishRequestSchema = z.object({
  personName: z.string().trim().min(1, "Recipient name is required.").max(120),
  relationship: z.string().trim().min(1).max(60).default("Friend"),
  tone: z.enum(["emotional", "funny", "formal", "short"]),
  language: z.enum(["English", "Hindi"]),
  notes: z.string().trim().max(400).optional().default(""),
  turningAge: z.union([z.coerce.number().int().min(1).max(130), z.null()]).optional()
});
var signupSchema = z.object({
  username: z.string().trim().min(2, "Username must be at least 2 characters.").max(60, "Username must be 60 characters or fewer."),
  email: z.string().trim().email("Please enter a valid email address.").max(160),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128, "Password must be 128 characters or fewer."),
  rememberMe: z.boolean().optional().default(true),
  defaultTimezone: z.string().trim().refine((tz) => isValidTimezone(tz), {
    message: "Select a valid IANA timezone."
  }).optional()
});
var loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(160),
  password: z.string().min(1, "Please enter your password.").max(128),
  rememberMe: z.boolean().optional().default(false)
});
var forgotPasswordSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(160)
});
var resetPasswordSchema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{64}$/, "This password reset link is invalid or has expired."),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128, "Password must be 128 characters or fewer.")
});
var preferencesSchema = z.object({
  username: z.string().trim().min(2, "Username must be at least 2 characters.").max(60).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  defaultTimezone: z.string().trim().refine((tz) => isValidTimezone(tz), {
    message: "Select a valid IANA timezone."
  }).optional()
});
var safeImageDataUrl = z.union([
  z.string().max(28e5, "Uploaded photo is too large (max 2 MB).").refine(
    (val) => val.startsWith("data:image/jpeg;base64,") || val.startsWith("data:image/png;base64,") || val.startsWith("data:image/webp;base64,"),
    "Photo must be a JPEG, PNG, or WebP image."
  ).refine(
    (val) => estimateBase64DecodedBytes(val) <= MAX_CARD_PHOTO_BYTES,
    "Uploaded photo exceeds the 2 MB limit."
  ),
  z.null(),
  z.literal("")
]).optional().transform((v) => v && v.length > 0 ? v : null);
var hexColorSchema = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code.");
var optionalHexColor = z.union([hexColorSchema, z.null(), z.literal("")]).optional().transform((v) => v && v.length > 0 ? v : null);
var cardBackgroundSchema = z.object({
  type: z.enum(["solid", "gradient", "image"]),
  color: hexColorSchema,
  gradientFrom: hexColorSchema,
  gradientTo: hexColorSchema,
  gradientVia: optionalHexColor,
  gradientDirection: z.enum(["vertical", "horizontal", "diagonal", "radial"]),
  imageDataUrl: safeImageDataUrl,
  imageFit: z.enum(["cover", "contain"]).default("cover"),
  imageOpacity: z.number().min(0.05).max(1).default(1),
  showFrame: z.boolean().default(true),
  frameColor: hexColorSchema.default("#e11d48"),
  showTopRibbon: z.boolean().default(true)
});
var baseElementFields = {
  id: z.string().trim().min(1).max(64),
  x: z.number().finite().min(-300).max(900),
  y: z.number().finite().min(-300).max(1100),
  width: z.number().finite().min(20).max(1200),
  height: z.number().finite().min(20).max(1400),
  rotation: z.number().finite().min(-180).max(180),
  opacity: z.number().finite().min(0.05).max(1)
};
var cardTextElementSchema = z.object({
  ...baseElementFields,
  type: z.literal("text"),
  text: z.string().max(1500),
  fontFamily: z.string().trim().min(1).max(120),
  fontSize: z.number().finite().min(10).max(120),
  fontWeight: z.union([
    z.literal(400),
    z.literal(500),
    z.literal(600),
    z.literal(700),
    z.literal(800)
  ]),
  fontStyle: z.enum(["normal", "italic"]),
  textAlign: z.enum(["left", "center", "right"]),
  letterSpacing: z.number().finite().min(-2).max(14),
  lineHeight: z.number().finite().min(0.9).max(2.2),
  color: hexColorSchema,
  uppercase: z.boolean().optional(),
  shadow: z.boolean().optional(),
  bgPillColor: optionalHexColor,
  bgPillOpacity: z.number().finite().min(0).max(1).optional(),
  role: z.enum(["category", "heading", "recipient", "message", "senderLabel", "sender", "custom"]).optional()
});
var cardPhotoElementSchema = z.object({
  ...baseElementFields,
  type: z.literal("photo"),
  src: z.string().max(28e5, "Uploaded photo is too large (max 2 MB).").refine(
    (val) => val.startsWith("data:image/jpeg;base64,") || val.startsWith("data:image/png;base64,") || val.startsWith("data:image/webp;base64,"),
    "Photo must be a JPEG, PNG, or WebP image."
  ).refine(
    (val) => estimateBase64DecodedBytes(val) <= MAX_CARD_PHOTO_BYTES,
    "Uploaded photo exceeds the 2 MB limit."
  ),
  borderRadius: z.number().finite().min(0).max(300),
  borderWidth: z.number().finite().min(0).max(24),
  borderColor: hexColorSchema,
  cropZoom: z.number().finite().min(1).max(3),
  cropOffsetX: z.number().finite().min(-1).max(1),
  cropOffsetY: z.number().finite().min(-1).max(1),
  shadow: z.boolean().optional()
});
var cardStickerElementSchema = z.object({
  ...baseElementFields,
  type: z.literal("sticker"),
  stickerId: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(60),
  tint: optionalHexColor
});
var cardSceneSchema = z.object({
  version: z.literal(2),
  width: z.literal(600),
  height: z.literal(800),
  background: cardBackgroundSchema,
  elements: z.array(
    z.discriminatedUnion("type", [
      cardTextElementSchema,
      cardPhotoElementSchema,
      cardStickerElementSchema
    ])
  ).max(40, "A card can contain up to 40 elements.")
});
var cardInputSchema = z.object({
  birthdayId: z.union([z.coerce.number().int().positive(), z.null()]).optional().default(null),
  title: z.string().trim().min(1, "Enter a card title.").max(120),
  category: z.enum(CARD_CATEGORIES),
  templateId: z.string().trim().min(1).max(80),
  recipientName: z.string().trim().min(1, "Enter the recipient name.").max(120),
  senderName: z.string().trim().max(120).optional().default(""),
  message: z.string().trim().min(1, "Write a birthday message.").max(1500),
  bgColor: hexColorSchema.default("#fff1f2"),
  accentColor: hexColorSchema.default("#e11d48"),
  textColor: hexColorSchema.default("#1f1629"),
  fontFamily: z.string().trim().min(1).max(120).default("Plus Jakarta Sans"),
  decorations: z.array(z.string().trim().max(32)).max(16).optional().default([]),
  photoDataUrl: safeImageDataUrl,
  scene: cardSceneSchema.nullable().optional()
});
var cardWhatsappLinkSchema = z.object({
  phone: optionalShortText(40),
  messageOverride: z.string().trim().max(1e3).optional()
});
var surpriseInputSchema = z.object({
  birthdayId: z.coerce.number().int().positive(),
  cardId: z.union([z.coerce.number().int().positive(), z.null()]).optional().default(null),
  surpriseType: z.enum([
    "cake_reminder",
    "gift_reminder",
    "scheduled_wish",
    "whatsapp_reminder"
  ]),
  title: z.string().trim().min(1, "Enter a surprise title.").max(140),
  message: z.string().trim().max(1e3).optional().default(""),
  recipientWhatsapp: optionalShortText(40),
  whatsappConsent: z.boolean().optional().default(false),
  scheduledFor: z.string().datetime({ offset: true, error: "Pick a valid date and time." }),
  timezone: z.string().trim().refine((tz) => isValidTimezone(tz), {
    message: "Select a valid IANA timezone."
  })
});
var surpriseStatusSchema = z.object({
  status: z.enum(["scheduled", "cancelled"])
});
var geocodeQuerySchema = z.object({
  address: z.string().trim().min(2).max(240).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional()
});
function parseValidDateString(raw) {
  const maxYear = getCurrentYear();
  const trimmed = raw.trim();
  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (year < 1900 || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) {
      return null;
    }
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const year = parsed.getUTCFullYear();
      if (year >= 1900 && year <= maxYear) {
        return parsed.toISOString().slice(0, 10);
      }
    }
  }
  return null;
}
var entryInputSchema = z.object({
  name: z.string({ error: "Name must be a string." }).trim().min(1, "Please enter a name.").max(120, "Name must be 120 characters or fewer."),
  dateOfBirth: z.string({ error: "Date of birth is required." }).trim().refine((val) => parseValidDateString(val) !== null, {
    message: "Enter a valid date of birth in YYYY-MM-DD format (between 1900 and the current year)."
  }).transform((val) => parseValidDateString(val)),
  relationship: z.string({ error: "Relationship must be a string." }).trim().min(1, "Please select or enter a relationship.").max(80, "Relationship must be 80 characters or fewer."),
  personalNote: z.string({ error: "Personal note must be a string." }).trim().max(2e3, "Personal note must be 2000 characters or fewer.").optional().default("")
});

// src/server/services/pushService.ts
var cachedVapid = null;
var cachedSource = null;
var VAPID_PUBLIC_CONFIG_KEY = "vapid_public_key";
var VAPID_PRIVATE_CONFIG_KEY = "vapid_private_key";
function normalizeVapidSubject(raw) {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "mailto:notifications@birthdaybuddy.app";
  if (trimmed.startsWith("mailto:") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return `mailto:${trimmed}`;
  }
  return "mailto:notifications@birthdaybuddy.app";
}
function applyVapidDetails(keys) {
  try {
    webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  } catch {
    throw new Error(
      "Invalid VAPID configuration. Verify VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_EMAIL."
    );
  }
}
function getEndpointHost(endpoint) {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return "invalid-endpoint";
  }
}
async function getVapidKeys() {
  const envPub = process.env["VAPID_PUBLIC_KEY"]?.trim();
  const envPriv = process.env["VAPID_PRIVATE_KEY"]?.trim();
  const subject = normalizeVapidSubject(
    process.env["VAPID_EMAIL"] || process.env["VAPID_SUBJECT"]
  );
  if (envPub && envPriv) {
    if (cachedVapid && cachedSource === "env" && cachedVapid.publicKey === envPub && cachedVapid.privateKey === envPriv && cachedVapid.subject === subject) {
      return cachedVapid;
    }
    const next2 = { publicKey: envPub, privateKey: envPriv, subject };
    applyVapidDetails(next2);
    cachedVapid = next2;
    cachedSource = "env";
    return cachedVapid;
  }
  if (cachedVapid && cachedSource === "db") {
    return cachedVapid;
  }
  const appConfigs = await getAppConfigsCollection();
  const rows = await appConfigs.find({ key: { $in: [VAPID_PUBLIC_CONFIG_KEY, VAPID_PRIVATE_CONFIG_KEY] } }).toArray();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const storedPub = map.get(VAPID_PUBLIC_CONFIG_KEY);
  const storedPriv = map.get(VAPID_PRIVATE_CONFIG_KEY);
  if (storedPub && storedPriv) {
    const next2 = { publicKey: storedPub, privateKey: storedPriv, subject };
    applyVapidDetails(next2);
    cachedVapid = next2;
    cachedSource = "db";
    return cachedVapid;
  }
  const generated = webpush.generateVAPIDKeys();
  const now = /* @__PURE__ */ new Date();
  await Promise.all([
    appConfigs.updateOne(
      { key: VAPID_PUBLIC_CONFIG_KEY },
      { $setOnInsert: { key: VAPID_PUBLIC_CONFIG_KEY, value: generated.publicKey, updatedAt: now } },
      { upsert: true }
    ),
    appConfigs.updateOne(
      { key: VAPID_PRIVATE_CONFIG_KEY },
      { $setOnInsert: { key: VAPID_PRIVATE_CONFIG_KEY, value: generated.privateKey, updatedAt: now } },
      { upsert: true }
    )
  ]);
  const freshRows = await appConfigs.find({ key: { $in: [VAPID_PUBLIC_CONFIG_KEY, VAPID_PRIVATE_CONFIG_KEY] } }).toArray();
  const freshMap = new Map(freshRows.map((r) => [r.key, r.value]));
  const finalPub = freshMap.get(VAPID_PUBLIC_CONFIG_KEY) ?? generated.publicKey;
  const finalPriv = freshMap.get(VAPID_PRIVATE_CONFIG_KEY) ?? generated.privateKey;
  const next = { publicKey: finalPub, privateKey: finalPriv, subject };
  applyVapidDetails(next);
  cachedVapid = next;
  cachedSource = "db";
  return cachedVapid;
}
async function sendPushToUser(userId, payload) {
  const keys = await getVapidKeys();
  applyVapidDetails(keys);
  const pushSubs = await getPushSubscriptionsCollection();
  const subscriptions = await pushSubs.find({ userId, isActive: true }).toArray();
  if (subscriptions.length === 0) {
    return {
      totalAttempted: 0,
      deliveredCount: 0,
      failedCount: 0,
      deactivatedCount: 0,
      errors: ["No active push notification devices registered for this account."]
    };
  }
  const safeUrl = payload.url && payload.url.startsWith("/") && !payload.url.startsWith("//") ? payload.url : "/";
  const serializedPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag,
    url: safeUrl,
    birthdayId: payload.birthdayId ?? null,
    icon: "/pwa-192x192.png",
    badge: "/pwa-192x192.png",
    silent: false
  });
  let deliveredCount = 0;
  let failedCount = 0;
  let deactivatedCount = 0;
  const errors = [];
  for (const sub of subscriptions) {
    if (!isAllowedPushEndpoint(sub.endpoint)) {
      failedCount += 1;
      deactivatedCount += 1;
      await pushSubs.updateOne({ id: sub.id }, { $set: { isActive: false } });
      errors.push(`${sub.deviceLabel}: Subscription endpoint is not on the approved push service allowlist.`);
      continue;
    }
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth
          }
        },
        serializedPayload,
        {
          TTL: 60 * 60 * 24,
          urgency: "normal"
        }
      );
      deliveredCount += 1;
      await pushSubs.updateOne({ id: sub.id }, { $set: { lastUsedAt: /* @__PURE__ */ new Date() } });
    } catch (err) {
      failedCount += 1;
      const errObj = typeof err === "object" && err !== null ? err : {};
      const statusCode = errObj.statusCode !== void 0 ? Number(errObj.statusCode) : void 0;
      const detailText = typeof errObj.body === "string" && errObj.body.trim() ? errObj.body.trim().slice(0, 300) : errObj.message || "Unknown push error";
      const endpointHost = getEndpointHost(sub.endpoint);
      console.error(
        `[push] Delivery failed for userId=${userId} subId=${sub.id} device="${sub.deviceLabel}" host=${endpointHost} status=${statusCode ?? "none"} detail="${detailText}"`
      );
      if (statusCode === 404 || statusCode === 410) {
        deactivatedCount += 1;
        await pushSubs.deleteOne({ id: sub.id });
        console.log(
          `[push] Removed expired subscription id=${sub.id} (userId=${userId}, HTTP ${statusCode})`
        );
        errors.push(`${sub.deviceLabel}: Subscription expired and was removed.`);
      } else if (statusCode === 401 || statusCode === 403) {
        deactivatedCount += 1;
        await pushSubs.updateOne({ id: sub.id }, { $set: { isActive: false } });
        errors.push(
          `${sub.deviceLabel}: Push key mismatch. Re-enable notifications on this device.`
        );
      } else {
        const suffix = statusCode ? ` (HTTP ${statusCode})` : "";
        errors.push(`${sub.deviceLabel}: Push delivery failed${suffix}.`);
      }
    }
  }
  return {
    totalAttempted: subscriptions.length,
    deliveredCount,
    failedCount,
    deactivatedCount,
    errors
  };
}

// src/server/services/aiService.ts
import { GoogleGenAI } from "@google/genai";
var geminiClient = null;
function getClient() {
  const apiKey = process.env["GEMINI_API_KEY"]?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } }
    });
  }
  return geminiClient;
}
function isAiConfigured() {
  return getClient() !== null;
}
async function generateBirthdayWishes(params) {
  const ai = getClient();
  if (!ai) {
    throw new Error(
      "AI wish generation is currently unavailable because no Gemini API key is configured on the server."
    );
  }
  const toneInstructions = {
    emotional: "warm, heartfelt, sincere, and deeply appreciative without sounding clich\xE9",
    funny: "lighthearted, witty, playful, and genuinely funny while remaining kind",
    formal: "polished, respectful, gracious, and well-suited for a professional or esteemed connection",
    short: "concise (1 to 2 crisp sentences), memorable, and easy to send in a text or push note"
  };
  const langRule = params.language === "Hindi" ? "Write EVERY title and message naturally in Hindi (Devanagari script), culturally warm and idiomatic\u2014not awkward literal translation." : "Write EVERY title and message in natural, crisp English.";
  const contextLines = [
    `Recipient name: ${params.personName.trim()}`,
    `Relationship: ${params.relationship.trim()}`,
    `Desired tone: ${params.tone} (${toneInstructions[params.tone]})`,
    `Language: ${params.language}`
  ];
  if (params.turningAge && params.turningAge > 0) {
    contextLines.push(`Milestone age they are turning: ${params.turningAge}`);
  }
  if (params.notes?.trim()) {
    contextLines.push(`Personal detail/memory to weave in subtly: ${params.notes.trim().slice(0, 300)}`);
  }
  let rawJson;
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: [
        "You are an eloquent personal greeting card writer for Birthday Buddy.",
        "Generate exactly 3 distinct, thoughtful birthday wish options tailored to the recipient.",
        langRule,
        "Avoid excessive emojis (0 or 1 subtle emoji max). Do not include placeholders like [Your Name]."
      ].join(" "),
      input: contextLines.join("\n"),
      generation_config: {
        thinking_level: "low"
      },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            wishes: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  title: { type: "string", description: "Short 2-5 word label for the wish style." },
                  message: { type: "string", description: "The complete birthday wish ready to copy and send." }
                },
                required: ["title", "message"]
              }
            }
          },
          required: ["wishes"]
        }
      }
    });
    rawJson = interaction.output_text?.trim();
  } catch (err) {
    console.error("Gemini interaction error:", err);
    throw new Error("Unable to generate birthday wishes right now. Please try again shortly.");
  }
  if (!rawJson) {
    throw new Error("Unable to generate birthday wishes right now. Please try again shortly.");
  }
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed.wishes) || parsed.wishes.length === 0) {
      throw new Error("Invalid wish structure");
    }
    return parsed.wishes.slice(0, 4).map((w) => ({
      title: String(w.title || "Birthday Wish").trim(),
      message: String(w.message || "").trim()
    }));
  } catch (err) {
    console.error("Gemini response parse error:", err);
    throw new Error("Unable to generate birthday wishes right now. Please try again shortly.");
  }
}

// src/shared/cardScene.ts
var CARD_CANVAS_WIDTH = 600;
var CARD_CANVAS_HEIGHT = 800;
var STICKER_CATALOG = [
  { id: "balloon-ruby", label: "Ruby Balloon", category: "Balloons", defaultSize: 104, defaultTint: "#f43f5e" },
  { id: "balloon-gold", label: "Gold Balloon", category: "Balloons", defaultSize: 104, defaultTint: "#f59e0b" },
  { id: "balloon-sky", label: "Sky Balloon", category: "Balloons", defaultSize: 104, defaultTint: "#0ea5e9" },
  { id: "balloon-bouquet", label: "Balloon Trio", category: "Balloons", defaultSize: 130, defaultTint: "#ec4899" },
  { id: "cake-tier", label: "Birthday Cake", category: "Cakes", defaultSize: 126, defaultTint: "#fb7185" },
  { id: "cupcake", label: "Cupcake", category: "Cakes", defaultSize: 96, defaultTint: "#f472b6" },
  { id: "heart-gloss", label: "Heart", category: "Hearts", defaultSize: 88, defaultTint: "#e11d48" },
  { id: "hearts-pair", label: "Double Hearts", category: "Hearts", defaultSize: 106, defaultTint: "#ec4899" },
  { id: "star-gold", label: "Golden Star", category: "Stars", defaultSize: 86, defaultTint: "#facc15" },
  { id: "sparkles", label: "Sparkles", category: "Stars", defaultSize: 96, defaultTint: "#f59e0b" },
  { id: "crown", label: "Birthday Crown", category: "Stars", defaultSize: 106, defaultTint: "#eab308" },
  { id: "gift-box", label: "Gift Box", category: "Gifts", defaultSize: 112, defaultTint: "#ec4899" },
  { id: "ribbon-bow", label: "Ribbon Bow", category: "Gifts", defaultSize: 102, defaultTint: "#e11d48" },
  { id: "party-hat", label: "Party Hat", category: "Gifts", defaultSize: 106, defaultTint: "#8b5cf6" },
  { id: "flower-bloom", label: "Blossom", category: "Flowers", defaultSize: 96, defaultTint: "#f472b6" },
  { id: "flower-rose", label: "Rose Bouquet", category: "Flowers", defaultSize: 116, defaultTint: "#e11d48" },
  { id: "candle-single", label: "Birthday Candle", category: "Candles", defaultSize: 96, defaultTint: "#f97316" },
  { id: "candles-trio", label: "Candle Trio", category: "Candles", defaultSize: 112, defaultTint: "#ec4899" },
  { id: "confetti-burst", label: "Confetti Burst", category: "Confetti", defaultSize: 132, defaultTint: "#f59e0b" },
  { id: "party-popper", label: "Party Popper", category: "Confetti", defaultSize: 108, defaultTint: "#f97316" },
  { id: "confetti-ribbon", label: "Streamer Swirl", category: "Confetti", defaultSize: 120, defaultTint: "#0ea5e9" }
];
var STICKER_MAP = Object.fromEntries(
  STICKER_CATALOG.map((item) => [item.id, item])
);
function parseDecorationsJson(raw) {
  if (!raw) return { decorations: [], scene: null };
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        decorations: parsed.filter((item) => typeof item === "string"),
        scene: null
      };
    }
    if (parsed && typeof parsed === "object") {
      const obj = parsed;
      const decorations = Array.isArray(obj.decorations) ? obj.decorations.filter((item) => typeof item === "string") : [];
      const scene = isValidSceneObject(obj.scene) ? obj.scene : null;
      return { decorations, scene };
    }
  } catch {
  }
  return { decorations: [], scene: null };
}
function serializeDecorationsJson(decorations, scene) {
  if (scene && scene.version === 2) {
    return JSON.stringify({
      version: 2,
      decorations,
      scene
    });
  }
  return JSON.stringify(decorations ?? []);
}
function isValidSceneObject(val) {
  if (!val || typeof val !== "object") return false;
  const s = val;
  return s.version === 2 && s.width === CARD_CANVAS_WIDTH && s.height === CARD_CANVAS_HEIGHT && Boolean(s.background && typeof s.background === "object") && Array.isArray(s.elements);
}

// src/server/services/mapsProxyService.ts
function getServerMapsKey() {
  const key = (process.env.GOOGLE_MAPS_SERVER_API_KEY || "").trim();
  return key || null;
}
function isServerReverseGeocodeConfigured() {
  return Boolean(getServerMapsKey());
}
function extractAddressParts(components) {
  let city = "";
  let state = "";
  let pinCode = "";
  for (const c of components ?? []) {
    if (!city && (c.types.includes("locality") || c.types.includes("administrative_area_level_2"))) {
      city = c.long_name;
    }
    if (!state && c.types.includes("administrative_area_level_1")) {
      state = c.long_name;
    }
    if (!pinCode && c.types.includes("postal_code")) {
      pinCode = c.long_name;
    }
  }
  return { city, state, pinCode };
}
async function reverseGeocodeCoords(lat, lng) {
  const key = getServerMapsKey();
  if (!key) {
    return {
      result: null,
      configMissing: true,
      error: "Server geocoding is not configured. Set GOOGLE_MAPS_SERVER_API_KEY in server environment variables."
    };
  }
  try {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.searchParams.set("latlng", `${lat},${lng}`);
    url.searchParams.set("key", key);
    const response = await fetch(url.toString());
    if (response.status === 429) {
      return { result: null, quotaExceeded: true, error: "Location lookup limit reached. Please try again later." };
    }
    const data = await response.json();
    if (data.status === "OVER_QUERY_LIMIT") {
      return { result: null, quotaExceeded: true, error: "Location lookup limit reached. Please try again later." };
    }
    if (data.status !== "OK" || !data.results?.[0]) {
      console.error("Reverse geocoding upstream status:", data.status, data.error_message || "");
      return {
        result: null,
        error: "No address could be found for those coordinates."
      };
    }
    const top = data.results[0];
    const parts = extractAddressParts(top.address_components);
    return {
      result: {
        formattedAddress: top.formatted_address ?? "",
        city: parts.city,
        state: parts.state,
        pinCode: parts.pinCode,
        lat: top.geometry?.location?.lat ?? lat,
        lng: top.geometry?.location?.lng ?? lng
      }
    };
  } catch (error) {
    console.error("Reverse geocoding request failed:", error);
    return {
      result: null,
      error: "Unable to look up that location right now. Please try again."
    };
  }
}
async function forwardGeocodeAddress(query) {
  const key = getServerMapsKey();
  if (!key) {
    return {
      result: null,
      configMissing: true,
      error: "Server geocoding is not configured. Set GOOGLE_MAPS_SERVER_API_KEY in server environment variables."
    };
  }
  try {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.searchParams.set("address", query);
    url.searchParams.set("key", key);
    const response = await fetch(url.toString());
    if (response.status === 429) {
      return { result: null, quotaExceeded: true, error: "Location lookup limit reached. Please try again later." };
    }
    const data = await response.json();
    if (data.status === "OVER_QUERY_LIMIT") {
      return { result: null, quotaExceeded: true, error: "Location lookup limit reached. Please try again later." };
    }
    if (data.status !== "OK" || !data.results?.[0]?.geometry?.location) {
      console.error("Forward geocoding upstream status:", data.status, data.error_message || "");
      return {
        result: null,
        error: "No matching location was found for that address."
      };
    }
    const top = data.results[0];
    const parts = extractAddressParts(top.address_components);
    return {
      result: {
        formattedAddress: top.formatted_address ?? query,
        city: parts.city,
        state: parts.state,
        pinCode: parts.pinCode,
        lat: top.geometry.location.lat,
        lng: top.geometry.location.lng
      }
    };
  } catch (error) {
    console.error("Forward geocoding request failed:", error);
    return {
      result: null,
      error: "Unable to search that address right now. Please try again."
    };
  }
}

// src/server/services/quotaService.ts
var DAILY_QUOTA_LIMITS = {
  gemini: 30,
  geocode: 60,
  card_photo: 40
};
var MAX_SAVED_PHOTO_CARDS_PER_USER = 25;
var counters = /* @__PURE__ */ new Map();
function getUtcDayKey(now = /* @__PURE__ */ new Date()) {
  return now.toISOString().slice(0, 10);
}
function pruneStaleEntries(todayKey) {
  if (counters.size < 1e3) return;
  for (const [key, entry] of counters.entries()) {
    if (entry.dayKey !== todayKey) {
      counters.delete(key);
    }
  }
}
function consumeDailyQuota(userId, bucket, now = /* @__PURE__ */ new Date()) {
  const limit = DAILY_QUOTA_LIMITS[bucket];
  const dayKey = getUtcDayKey(now);
  pruneStaleEntries(dayKey);
  const key = `${userId}:${bucket}`;
  const existing = counters.get(key);
  if (!existing || existing.dayKey !== dayKey) {
    counters.set(key, { dayKey, count: 1 });
    return { allowed: true, used: 1, limit };
  }
  if (existing.count >= limit) {
    return { allowed: false, used: existing.count, limit };
  }
  existing.count += 1;
  return { allowed: true, used: existing.count, limit };
}

// src/shared/geo.ts
function sanitizeExternalUrl(raw) {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
function normalizePhoneDigits(raw) {
  if (!raw) return "";
  return raw.replace(/[^\d]/g, "");
}
function buildWhatsAppShareUrl(options) {
  const digits = normalizePhoneDigits(options.phone);
  const parts = [options.message.trim()];
  if (options.cardUrl && sanitizeExternalUrl(options.cardUrl)) {
    parts.push(`View your birthday card: ${options.cardUrl.trim()}`);
  }
  const text = encodeURIComponent(parts.filter(Boolean).join("\n\n"));
  if (digits.length >= 7) {
    return `https://wa.me/${digits}?text=${text}`;
  }
  return `https://wa.me/?text=${text}`;
}
function buildSurpriseDedupeKey(surpriseId, scheduledIso) {
  return `surprise:${surpriseId}:${scheduledIso.slice(0, 16)}`;
}
function formatRecipientAddressLine(b) {
  return [b.deliveryAddress, b.city, b.state, b.pinCode].map((p) => (p ?? "").trim()).filter(Boolean).join(", ");
}

// src/server/routes.ts
var apiRouter = Router();
var cardJsonParser = express.json({ limit: "3mb" });
var authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Please wait a few minutes and try again." }
});
var passwordResetRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset attempts. Please wait a few minutes and try again." }
});
var aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many AI wish requests. Please wait a few minutes and try again." }
});
var geocodeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many location lookup requests. Please try again shortly." }
});
var cardUploadRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1e3,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many card saves. Please wait a moment and try again." }
});
function hasUploadedCardPhoto(data) {
  if (data.photoDataUrl) return true;
  if (data.scene?.background?.imageDataUrl) return true;
  if (data.scene?.elements?.some((el) => el.type === "photo")) return true;
  return false;
}
function parseId(raw) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function getBaseUrl(req) {
  const configured = (process.env.APP_URL || "").replace(/\/$/, "");
  if (configured) return configured;
  const host = req?.headers?.["x-forwarded-host"] || req?.headers?.host;
  const hostStr = Array.isArray(host) ? host[0] : host;
  if (!hostStr) return "";
  const protoHeader = req?.headers?.["x-forwarded-proto"];
  const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || req?.protocol || "https";
  return `${proto}://${hostStr}`;
}
function toBirthdayBaseFields(b) {
  return {
    id: b.id,
    personName: b.personName,
    birthMonth: b.birthMonth,
    birthDay: b.birthDay,
    birthYear: b.birthYear ?? null,
    relationship: b.relationship,
    notes: b.notes || "",
    fullName: b.fullName ?? null,
    phone: b.phone ?? null,
    email: b.email ?? null,
    whatsappNumber: b.whatsappNumber ?? null,
    deliveryAddress: b.deliveryAddress ?? null,
    city: b.city ?? null,
    state: b.state ?? null,
    pinCode: b.pinCode ?? null,
    latitude: b.latitude ?? null,
    longitude: b.longitude ?? null
  };
}
function toReminderDTO(r, birthday) {
  return {
    id: r.id,
    birthdayId: r.birthdayId,
    personName: birthday?.personName,
    relationship: birthday?.relationship,
    birthMonth: birthday?.birthMonth,
    birthDay: birthday?.birthDay,
    daysBefore: r.daysBefore,
    notifyTime: r.notifyTime,
    timezone: r.timezone,
    customMessage: r.customMessage || "",
    isPaused: Boolean(r.isPaused),
    nextRunAt: r.nextRunAt ? new Date(r.nextRunAt).toISOString() : null,
    lastSentYear: r.lastSentYear ?? null,
    failedAttempts: r.failedAttempts ?? 0,
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString()
  };
}
function toCardDTO(c, baseUrl, personName) {
  const { decorations, scene } = parseDecorationsJson(c.decorationsJson);
  return {
    id: c.id,
    birthdayId: c.birthdayId ?? null,
    personName: personName ?? null,
    title: c.title,
    category: c.category,
    templateId: c.templateId,
    recipientName: c.recipientName,
    senderName: c.senderName || "",
    message: c.message,
    bgColor: c.bgColor,
    accentColor: c.accentColor,
    textColor: c.textColor,
    fontFamily: c.fontFamily,
    decorations,
    photoDataUrl: c.photoDataUrl ?? null,
    scene,
    shareToken: c.shareToken,
    shareUrl: baseUrl ? `${baseUrl}/card/${c.shareToken}` : `/card/${c.shareToken}`,
    createdAt: new Date(c.createdAt).toISOString(),
    updatedAt: new Date(c.updatedAt).toISOString()
  };
}
function toSurpriseDTO(s, personName, cardTitle) {
  return {
    id: s.id,
    birthdayId: s.birthdayId,
    personName,
    cardId: s.cardId ?? null,
    cardTitle: cardTitle ?? null,
    surpriseType: s.surpriseType,
    title: s.title,
    message: s.message || "",
    recipientWhatsapp: s.recipientWhatsapp ?? null,
    whatsappConsent: Boolean(s.whatsappConsent),
    deliveryAddressSnapshot: s.deliveryAddressSnapshot ?? null,
    scheduledFor: new Date(s.scheduledFor).toISOString(),
    timezone: s.timezone,
    status: s.status,
    attempts: s.attempts ?? 0,
    maxAttempts: s.maxAttempts ?? 3,
    errorMessage: s.errorMessage || "",
    sentAt: s.sentAt ? new Date(s.sentAt).toISOString() : null,
    createdAt: new Date(s.createdAt).toISOString(),
    updatedAt: new Date(s.updatedAt).toISOString()
  };
}
function toMongoEntryDTOFromBirthday(doc) {
  return {
    id: String(doc.id),
    name: doc.personName,
    dateOfBirth: formatBirthdayDateForEntry(doc.birthMonth, doc.birthDay, doc.birthYear ?? null),
    relationship: doc.relationship,
    personalNote: doc.notes || "",
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null
  };
}
function handleZodError(res, error) {
  const first = error.issues?.[0]?.message ?? "Invalid input provided.";
  res.status(400).json({ error: first, issues: error.issues ?? [] });
}
function handleMongoError(res, error, context) {
  if (error instanceof MongoConfigError) {
    console.error(`${context} configuration error:`, error.message);
    res.status(503).json({ error: "Service is temporarily unavailable. Please try again shortly." });
    return;
  }
  const friendly = classifyMongoError(error);
  console.error(`${context} failed:`, friendly);
  const status = /tls alert 80|authentication failed|timed out/i.test(friendly) ? 502 : 500;
  res.status(status).json({ error: "Unable to complete this request right now. Please try again shortly." });
}
function parseEntryDob(dateOfBirth) {
  const match = dateOfBirth.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error("Invalid date format.");
  }
  return {
    birthYear: Number(match[1]),
    birthMonth: Number(match[2]),
    birthDay: Number(match[3])
  };
}
apiRouter.get("/ai/status", (_req, res) => {
  res.json({ available: isAiConfigured() });
});
apiRouter.get("/integrations/status", (_req, res) => {
  const payload = {
    aiAvailable: isAiConfigured(),
    mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
    reverseGeocodeConfigured: isServerReverseGeocodeConfigured(),
    mongoConfigured: isMongoConfigured()
  };
  res.json(payload);
});
apiRouter.get("/cards/public/:shareToken", async (req, res) => {
  const token = typeof req.params["shareToken"] === "string" ? req.params["shareToken"].trim() : "";
  if (!/^[a-f0-9]{24,64}$/.test(token)) {
    res.status(400).json({ error: "Invalid birthday card link." });
    return;
  }
  try {
    const cardsCol = await getCardsCollection();
    const card = await cardsCol.findOne({ shareToken: token });
    if (!card) {
      res.status(404).json({ error: "Birthday card not found." });
      return;
    }
    const { decorations, scene } = parseDecorationsJson(card.decorationsJson);
    res.json({
      card: {
        title: card.title,
        category: card.category,
        templateId: card.templateId,
        recipientName: card.recipientName,
        senderName: card.senderName,
        message: card.message,
        bgColor: card.bgColor,
        accentColor: card.accentColor,
        textColor: card.textColor,
        fontFamily: card.fontFamily,
        decorations,
        photoDataUrl: card.photoDataUrl ?? null,
        scene,
        createdAt: new Date(card.createdAt).toISOString()
      }
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/cards/public/:shareToken");
  }
});
apiRouter.post("/auth/signup", authRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: "Forbidden: Cross-origin request rejected." });
    return;
  }
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = await createUserAccount({
      username: parsed.data.username,
      email: parsed.data.email,
      password: parsed.data.password,
      defaultTimezone: parsed.data.defaultTimezone
    });
    const session = await createSession(user.id, Boolean(parsed.data.rememberMe));
    setSessionCookie(req, res, session.rawToken, Boolean(parsed.data.rememberMe));
    res.status(201).json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        displayName: user.username,
        defaultTimezone: user.defaultTimezone,
        createdAt: user.createdAt.toISOString()
      }
    });
  } catch (error) {
    const statusCode = typeof error === "object" && error !== null && "statusCode" in error ? Number(error.statusCode) : 0;
    if (statusCode === 409) {
      res.status(409).json({ error: "An account with this email already exists." });
      return;
    }
    handleMongoError(res, error, "POST /api/auth/signup");
  }
});
apiRouter.post("/auth/login", authRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: "Forbidden: Cross-origin request rejected." });
    return;
  }
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = await authenticateUser(parsed.data.email, parsed.data.password);
    if (!user) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }
    const session = await createSession(user.id, Boolean(parsed.data.rememberMe));
    setSessionCookie(req, res, session.rawToken, Boolean(parsed.data.rememberMe));
    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        displayName: user.username,
        defaultTimezone: user.defaultTimezone,
        createdAt: user.createdAt.toISOString()
      }
    });
  } catch (error) {
    handleMongoError(res, error, "POST /api/auth/login");
  }
});
apiRouter.post("/auth/logout", async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: "Forbidden: Cross-origin request rejected." });
    return;
  }
  try {
    const rawToken = getRawSessionTokenFromRequest(req);
    if (rawToken) {
      await revokeSessionByToken(rawToken);
    }
  } catch (error) {
    console.error("POST /api/auth/logout session revocation warning:", classifyMongoError(error));
  } finally {
    clearSessionCookie(req, res);
  }
  res.json({ ok: true });
});
apiRouter.get("/auth/me", async (req, res) => {
  try {
    const rawToken = getRawSessionTokenFromRequest(req);
    if (!rawToken) {
      res.status(401).json({ error: "Not authenticated." });
      return;
    }
    const user = await getSessionUserByToken(rawToken);
    if (!user) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: "Session expired." });
      return;
    }
    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        displayName: user.username,
        defaultTimezone: user.defaultTimezone,
        createdAt: user.createdAt.toISOString()
      }
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/auth/me");
  }
});
var GENERIC_RESET_MESSAGE = "If an account exists for that email, we've sent a password reset link that expires in 30 minutes.";
apiRouter.post("/auth/forgot-password", passwordResetRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: "Forbidden: Cross-origin request rejected." });
    return;
  }
  const parsed = forgotPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = await findUserByEmailForReset(parsed.data.email);
    if (user) {
      const { rawToken } = await createPasswordResetToken(user.id);
      await sendPasswordResetEmail({
        toEmail: user.email,
        rawToken,
        fallbackBaseUrl: getBaseUrl(req)
      });
    }
  } catch (error) {
    console.error("POST /api/auth/forgot-password warning:", classifyMongoError(error));
  }
  res.json({ ok: true, message: GENERIC_RESET_MESSAGE });
});
apiRouter.post("/auth/reset-password", passwordResetRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: "Forbidden: Cross-origin request rejected." });
    return;
  }
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const result = await resetPasswordWithToken(parsed.data.token, parsed.data.password);
    if (!result.ok) {
      res.status(400).json({
        error: "This password reset link is invalid or has expired. Please request a new one."
      });
      return;
    }
    clearSessionCookie(req, res);
    res.json({
      ok: true,
      message: "Your password has been updated. You can now log in with your new password."
    });
  } catch (error) {
    handleMongoError(res, error, "POST /api/auth/reset-password");
  }
});
apiRouter.use(requireAuth);
apiRouter.get("/me", async (req, res) => {
  const user = req.user;
  res.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.username,
      defaultTimezone: user.defaultTimezone,
      createdAt: user.createdAt.toISOString()
    }
  });
});
apiRouter.patch("/me", async (req, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const updated = await updateUserPreferencesInMongo(req.user.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: "Account not found." });
      return;
    }
    res.json({
      user: {
        id: updated.id,
        username: updated.username,
        email: updated.email,
        displayName: updated.username,
        defaultTimezone: updated.defaultTimezone,
        createdAt: updated.createdAt.toISOString()
      }
    });
  } catch (error) {
    handleMongoError(res, error, "PATCH /api/me");
  }
});
apiRouter.get("/dashboard", async (req, res) => {
  try {
    const user = req.user;
    const queryTz = typeof req.query["tz"] === "string" ? req.query["tz"] : void 0;
    const tz = normalizeTimezone(queryTz || user.defaultTimezone);
    const [birthdaysCol, remindersCol, pushCol, logsCol, cardsCol, surprisesCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getPushSubscriptionsCollection(),
      getNotificationLogsCollection(),
      getCardsCollection(),
      getSurprisesCollection()
    ]);
    const [birthdayRows, reminderRows, activeDevices, logRows, savedCards, scheduledSurprises] = await Promise.all([
      birthdaysCol.find({ userId: user.id }).toArray(),
      remindersCol.find({ userId: user.id }).toArray(),
      pushCol.countDocuments({ userId: user.id, isActive: true }),
      logsCol.find({ userId: user.id }, { projection: { status: 1 } }).toArray(),
      cardsCol.countDocuments({ userId: user.id }),
      surprisesCol.countDocuments({ userId: user.id, status: "scheduled" })
    ]);
    const remCountByBirthday = /* @__PURE__ */ new Map();
    let activeReminders = 0;
    let pausedReminders = 0;
    for (const r of reminderRows) {
      const current = remCountByBirthday.get(r.birthdayId) ?? { total: 0, active: 0 };
      current.total += 1;
      if (!r.isPaused) {
        current.active += 1;
        activeReminders += 1;
      } else {
        pausedReminders += 1;
      }
      remCountByBirthday.set(r.birthdayId, current);
    }
    const enriched = birthdayRows.map((b) => {
      const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
      const counts = remCountByBirthday.get(b.id) ?? { total: 0, active: 0 };
      return {
        ...toBirthdayBaseFields(b),
        ...computed,
        reminderCount: counts.total,
        activeReminderCount: counts.active,
        createdAt: new Date(b.createdAt).toISOString(),
        updatedAt: new Date(b.updatedAt).toISOString()
      };
    }).sort((a, b) => a.daysUntil - b.daysUntil || a.personName.localeCompare(b.personName));
    const stats = {
      totalBirthdays: enriched.length,
      todaysBirthdays: enriched.filter((b) => b.isToday).length,
      upcomingWeekBirthdays: enriched.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 7).length,
      upcomingMonthBirthdays: enriched.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 30).length,
      activeReminders,
      pausedReminders,
      activeDevices,
      sentNotifications: logRows.filter((l) => l.status === "sent" || l.status === "test").length,
      failedNotifications: logRows.filter((l) => l.status === "failed").length,
      savedCards,
      scheduledSurprises
    };
    res.json({
      stats,
      todays: enriched.filter((b) => b.isToday),
      upcoming: enriched.slice(0, 8),
      aiAvailable: isAiConfigured()
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/dashboard");
  }
});
apiRouter.get("/birthdays", async (req, res) => {
  try {
    const user = req.user;
    const tz = normalizeTimezone(
      (typeof req.query["tz"] === "string" ? req.query["tz"] : void 0) || user.defaultTimezone
    );
    const search = typeof req.query["search"] === "string" ? req.query["search"].trim() : "";
    const relationship = typeof req.query["relationship"] === "string" ? req.query["relationship"].trim() : "";
    const filter = typeof req.query["filter"] === "string" ? req.query["filter"].trim() : "all";
    const query = { userId: user.id };
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      query["$or"] = [{ personName: rx }, { relationship: rx }, { notes: rx }, { city: rx }];
    }
    if (relationship && relationship !== "All") {
      query["relationship"] = relationship;
    }
    const [birthdaysCol, remindersCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection()
    ]);
    const [birthdayRows, reminderRows] = await Promise.all([
      birthdaysCol.find(query).toArray(),
      remindersCol.find({ userId: user.id }).sort({ daysBefore: 1 }).toArray()
    ]);
    const remMap = /* @__PURE__ */ new Map();
    for (const r of reminderRows) {
      const list = remMap.get(r.birthdayId) ?? [];
      list.push(toReminderDTO(r));
      remMap.set(r.birthdayId, list);
    }
    let items = birthdayRows.map((b) => {
      const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
      const bReminders = remMap.get(b.id) ?? [];
      return {
        ...toBirthdayBaseFields(b),
        ...computed,
        reminderCount: bReminders.length,
        activeReminderCount: bReminders.filter((r) => !r.isPaused).length,
        reminders: bReminders,
        createdAt: new Date(b.createdAt).toISOString(),
        updatedAt: new Date(b.updatedAt).toISOString()
      };
    });
    if (filter === "today") {
      items = items.filter((b) => b.isToday);
    } else if (filter === "week") {
      items = items.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 7);
    } else if (filter === "month") {
      items = items.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 30);
    }
    items.sort((a, b) => a.daysUntil - b.daysUntil || a.personName.localeCompare(b.personName));
    res.json({ birthdays: items });
  } catch (error) {
    handleMongoError(res, error, "GET /api/birthdays");
  }
});
apiRouter.get("/birthdays/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid birthday ID." });
    return;
  }
  try {
    const user = req.user;
    const tz = normalizeTimezone(user.defaultTimezone);
    const [birthdaysCol, remindersCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection()
    ]);
    const b = await birthdaysCol.findOne({ id, userId: user.id });
    if (!b) {
      res.status(404).json({ error: "Birthday not found." });
      return;
    }
    const bReminders = await remindersCol.find({ birthdayId: b.id, userId: user.id }).sort({ daysBefore: 1 }).toArray();
    const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
    res.json({
      birthday: {
        ...toBirthdayBaseFields(b),
        ...computed,
        reminderCount: bReminders.length,
        activeReminderCount: bReminders.filter((r) => !r.isPaused).length,
        reminders: bReminders.map((r) => toReminderDTO(r, b)),
        createdAt: new Date(b.createdAt).toISOString(),
        updatedAt: new Date(b.updatedAt).toISOString()
      }
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/birthdays/:id");
  }
});
apiRouter.post("/birthdays", async (req, res) => {
  const parsed = birthdayInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const birthYear = parsed.data.birthYear === "" || parsed.data.birthYear === void 0 ? null : parsed.data.birthYear;
    const birthdaysCol = await getBirthdaysCollection();
    const id = await getNextSequenceId("birthdays");
    const now = /* @__PURE__ */ new Date();
    const doc = {
      id,
      userId: user.id,
      personName: parsed.data.personName,
      birthMonth: parsed.data.birthMonth,
      birthDay: parsed.data.birthDay,
      birthYear,
      relationship: parsed.data.relationship,
      notes: parsed.data.notes ?? "",
      fullName: parsed.data.fullName ?? null,
      phone: parsed.data.phone ?? null,
      email: parsed.data.email ?? null,
      whatsappNumber: parsed.data.whatsappNumber ?? null,
      deliveryAddress: parsed.data.deliveryAddress ?? null,
      city: parsed.data.city ?? null,
      state: parsed.data.state ?? null,
      pinCode: parsed.data.pinCode ?? null,
      latitude: parsed.data.latitude ?? null,
      longitude: parsed.data.longitude ?? null,
      createdAt: now,
      updatedAt: now
    };
    await birthdaysCol.insertOne(doc);
    const tz = normalizeTimezone(user.defaultTimezone);
    const computed = computeBirthdayDetails(doc.birthMonth, doc.birthDay, doc.birthYear, tz);
    res.status(201).json({
      birthday: {
        ...toBirthdayBaseFields(doc),
        ...computed,
        reminderCount: 0,
        activeReminderCount: 0,
        reminders: [],
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString()
      },
      mongoSync: { synced: true }
    });
  } catch (error) {
    handleMongoError(res, error, "POST /api/birthdays");
  }
});
apiRouter.put("/birthdays/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid birthday ID." });
    return;
  }
  const parsed = birthdayInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const [birthdaysCol, remindersCol, logsCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getNotificationLogsCollection()
    ]);
    const existingBirthday = await birthdaysCol.findOne({ id, userId: user.id });
    if (!existingBirthday) {
      res.status(404).json({ error: "Birthday not found." });
      return;
    }
    const dateChanged = existingBirthday.birthMonth !== parsed.data.birthMonth || existingBirthday.birthDay !== parsed.data.birthDay;
    const birthYear = parsed.data.birthYear === "" || parsed.data.birthYear === void 0 ? null : parsed.data.birthYear;
    const updated = await birthdaysCol.findOneAndUpdate(
      { id, userId: user.id },
      {
        $set: {
          personName: parsed.data.personName,
          birthMonth: parsed.data.birthMonth,
          birthDay: parsed.data.birthDay,
          birthYear,
          relationship: parsed.data.relationship,
          notes: parsed.data.notes ?? "",
          fullName: parsed.data.fullName ?? null,
          phone: parsed.data.phone ?? null,
          email: parsed.data.email ?? null,
          whatsappNumber: parsed.data.whatsappNumber ?? null,
          deliveryAddress: parsed.data.deliveryAddress ?? null,
          city: parsed.data.city ?? null,
          state: parsed.data.state ?? null,
          pinCode: parsed.data.pinCode ?? null,
          latitude: parsed.data.latitude ?? null,
          longitude: parsed.data.longitude ?? null,
          updatedAt: /* @__PURE__ */ new Date()
        }
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      res.status(404).json({ error: "Birthday not found." });
      return;
    }
    const attachedReminders = await remindersCol.find({ birthdayId: updated.id, userId: user.id }).toArray();
    const tz = normalizeTimezone(user.defaultTimezone);
    const computed = computeBirthdayDetails(
      updated.birthMonth,
      updated.birthDay,
      updated.birthYear,
      tz
    );
    for (const r of attachedReminders) {
      const next = computeNextReminderUtc({
        birthMonth: updated.birthMonth,
        birthDay: updated.birthDay,
        daysBefore: r.daysBefore,
        notifyTime: r.notifyTime,
        timezone: r.timezone
      });
      await remindersCol.updateOne(
        { id: r.id, userId: user.id },
        {
          $set: {
            nextRunAt: next.nextRunAtUtc,
            ...dateChanged ? { lastSentYear: null, failedAttempts: 0 } : {},
            updatedAt: /* @__PURE__ */ new Date()
          }
        }
      );
      if (dateChanged) {
        await logsCol.deleteMany({
          userId: user.id,
          reminderId: r.id,
          targetYear: next.targetBirthdayYear
        });
      }
    }
    res.json({
      birthday: {
        ...toBirthdayBaseFields(updated),
        ...computed,
        reminderCount: attachedReminders.length,
        activeReminderCount: attachedReminders.filter((r) => !r.isPaused).length,
        createdAt: new Date(updated.createdAt).toISOString(),
        updatedAt: new Date(updated.updatedAt).toISOString()
      },
      mongoSync: { synced: true }
    });
  } catch (error) {
    handleMongoError(res, error, "PUT /api/birthdays/:id");
  }
});
apiRouter.delete("/birthdays/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid birthday ID." });
    return;
  }
  try {
    const user = req.user;
    const [birthdaysCol, remindersCol, surprisesCol, cardsCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getSurprisesCollection(),
      getCardsCollection()
    ]);
    const result = await birthdaysCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: "Birthday not found." });
      return;
    }
    await Promise.all([
      remindersCol.deleteMany({ birthdayId: id, userId: user.id }),
      surprisesCol.deleteMany({ birthdayId: id, userId: user.id }),
      cardsCol.updateMany({ birthdayId: id, userId: user.id }, { $set: { birthdayId: null } })
    ]);
    res.json({ deletedId: id, mongoSync: { synced: true } });
  } catch (error) {
    handleMongoError(res, error, "DELETE /api/birthdays/:id");
  }
});
apiRouter.get("/reminders", async (req, res) => {
  try {
    const user = req.user;
    const [remindersCol, birthdaysCol] = await Promise.all([
      getRemindersCollection(),
      getBirthdaysCollection()
    ]);
    const [reminderRows, birthdayRows] = await Promise.all([
      remindersCol.find({ userId: user.id }).sort({ nextRunAt: 1 }).toArray(),
      birthdaysCol.find({ userId: user.id }).toArray()
    ]);
    const bMap = new Map(birthdayRows.map((b) => [b.id, b]));
    res.json({
      reminders: reminderRows.filter((r) => bMap.has(r.birthdayId)).map((r) => toReminderDTO(r, bMap.get(r.birthdayId)))
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/reminders");
  }
});
apiRouter.post("/reminders", async (req, res) => {
  const parsed = reminderInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const [birthdaysCol, remindersCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection()
    ]);
    const birthday = await birthdaysCol.findOne({ id: parsed.data.birthdayId, userId: user.id });
    if (!birthday) {
      res.status(404).json({ error: "Birthday record not found." });
      return;
    }
    const next = computeNextReminderUtc({
      birthMonth: birthday.birthMonth,
      birthDay: birthday.birthDay,
      daysBefore: parsed.data.daysBefore,
      notifyTime: parsed.data.notifyTime,
      timezone: parsed.data.timezone
    });
    const id = await getNextSequenceId("reminders");
    const now = /* @__PURE__ */ new Date();
    const doc = {
      id,
      userId: user.id,
      birthdayId: birthday.id,
      daysBefore: parsed.data.daysBefore,
      notifyTime: parsed.data.notifyTime,
      timezone: parsed.data.timezone,
      customMessage: parsed.data.customMessage ?? "",
      isPaused: parsed.data.isPaused ?? false,
      nextRunAt: next.nextRunAtUtc,
      lastSentYear: null,
      failedAttempts: 0,
      createdAt: now,
      updatedAt: now
    };
    await remindersCol.insertOne(doc);
    res.status(201).json({ reminder: toReminderDTO(doc, birthday) });
  } catch (error) {
    handleMongoError(res, error, "POST /api/reminders");
  }
});
apiRouter.patch("/reminders/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid reminder ID." });
    return;
  }
  const parsed = reminderUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const [remindersCol, birthdaysCol] = await Promise.all([
      getRemindersCollection(),
      getBirthdaysCollection()
    ]);
    const existing = await remindersCol.findOne({ id, userId: user.id });
    if (!existing) {
      res.status(404).json({ error: "Reminder not found." });
      return;
    }
    const birthday = await birthdaysCol.findOne({ id: existing.birthdayId, userId: user.id });
    if (!birthday) {
      res.status(404).json({ error: "Associated birthday record not found." });
      return;
    }
    const daysBefore = parsed.data.daysBefore ?? existing.daysBefore;
    const notifyTime = parsed.data.notifyTime ?? existing.notifyTime;
    const timezone = parsed.data.timezone ?? existing.timezone;
    const customMessage = parsed.data.customMessage ?? existing.customMessage;
    const isPaused = parsed.data.isPaused ?? existing.isPaused;
    const next = computeNextReminderUtc({
      birthMonth: birthday.birthMonth,
      birthDay: birthday.birthDay,
      daysBefore,
      notifyTime,
      timezone
    });
    const updated = await remindersCol.findOneAndUpdate(
      { id, userId: user.id },
      {
        $set: {
          daysBefore,
          notifyTime,
          timezone,
          customMessage,
          isPaused,
          nextRunAt: next.nextRunAtUtc,
          failedAttempts: isPaused ? existing.failedAttempts : 0,
          updatedAt: /* @__PURE__ */ new Date()
        }
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      res.status(404).json({ error: "Reminder not found." });
      return;
    }
    res.json({ reminder: toReminderDTO(updated, birthday) });
  } catch (error) {
    handleMongoError(res, error, "PATCH /api/reminders/:id");
  }
});
apiRouter.delete("/reminders/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid reminder ID." });
    return;
  }
  try {
    const user = req.user;
    const remindersCol = await getRemindersCollection();
    const result = await remindersCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: "Reminder not found." });
      return;
    }
    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, "DELETE /api/reminders/:id");
  }
});
apiRouter.use("/push", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  next();
});
apiRouter.get("/push/vapid-public-key", async (_req, res) => {
  try {
    const keys = await getVapidKeys();
    res.json({ publicKey: keys.publicKey });
  } catch (error) {
    console.error("GET /api/push/vapid-public-key failed:", error);
    res.status(500).json({ error: "Push notification service is unavailable right now." });
  }
});
apiRouter.get("/push/subscriptions", async (req, res) => {
  try {
    const user = req.user;
    const pushCol = await getPushSubscriptionsCollection();
    const rows = await pushCol.find(
      { userId: user.id },
      {
        projection: {
          id: 1,
          deviceLabel: 1,
          userAgent: 1,
          isActive: 1,
          createdAt: 1,
          lastUsedAt: 1
        }
      }
    ).sort({ createdAt: -1 }).toArray();
    res.json({
      subscriptions: rows.map((r) => ({
        id: r.id,
        deviceLabel: r.deviceLabel,
        userAgent: r.userAgent,
        isActive: r.isActive,
        createdAt: new Date(r.createdAt).toISOString(),
        lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt).toISOString() : null
      }))
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/push/subscriptions");
  }
});
apiRouter.post("/push/subscribe", async (req, res) => {
  const parsed = pushSubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const ua = String(req.headers["user-agent"] ?? "").slice(0, 250);
    const pushCol = await getPushSubscriptionsCollection();
    const existing = await pushCol.findOne(
      { endpoint: parsed.data.endpoint },
      { projection: { id: 1 } }
    );
    const id = existing?.id ?? await getNextSequenceId("push_subscriptions");
    const now = /* @__PURE__ */ new Date();
    const saved = await pushCol.findOneAndUpdate(
      { endpoint: parsed.data.endpoint },
      {
        $set: {
          userId: user.id,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          deviceLabel: parsed.data.deviceLabel || "Web Browser",
          userAgent: ua,
          isActive: true
        },
        $setOnInsert: {
          id,
          endpoint: parsed.data.endpoint,
          createdAt: now,
          lastUsedAt: null
        }
      },
      { upsert: true, returnDocument: "after" }
    );
    let endpointHost = "unknown-host";
    try {
      endpointHost = new URL(parsed.data.endpoint).hostname;
    } catch {
      endpointHost = "invalid-endpoint";
    }
    console.log(
      `[push] Subscription ${existing ? "updated" : "saved"} id=${saved.id} userId=${user.id} device="${saved.deviceLabel}" host=${endpointHost}`
    );
    res.status(201).json({
      subscription: {
        id: saved.id,
        deviceLabel: saved.deviceLabel,
        userAgent: saved.userAgent,
        isActive: saved.isActive,
        createdAt: new Date(saved.createdAt).toISOString(),
        lastUsedAt: saved.lastUsedAt ? new Date(saved.lastUsedAt).toISOString() : null
      }
    });
  } catch (error) {
    handleMongoError(res, error, "POST /api/push/subscribe");
  }
});
apiRouter.delete("/push/subscriptions/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid device ID." });
    return;
  }
  try {
    const user = req.user;
    const pushCol = await getPushSubscriptionsCollection();
    const result = await pushCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: "Device not found." });
      return;
    }
    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, "DELETE /api/push/subscriptions/:id");
  }
});
apiRouter.post("/push/unsubscribe", async (req, res) => {
  const parsed = pushUnsubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const pushCol = await getPushSubscriptionsCollection();
    const result = await pushCol.deleteOne({
      endpoint: parsed.data.endpoint,
      userId: user.id
    });
    res.json({ unsubscribed: result.deletedCount > 0 });
  } catch (error) {
    handleMongoError(res, error, "POST /api/push/unsubscribe");
  }
});
apiRouter.post("/push/test", async (req, res) => {
  try {
    const user = req.user;
    const title = "Birthday Buddy test notification";
    const body = "Your browser push notifications are connected and ready for upcoming birthdays.";
    const tag = `test-${crypto2.randomUUID()}`;
    const dispatch = await sendPushToUser(user.id, {
      title,
      body,
      tag,
      url: "/?view=notifications"
    });
    const status = dispatch.deliveredCount > 0 ? "test" : "failed";
    const errorMessage = dispatch.deliveredCount > 0 ? dispatch.errors.join(" | ") : dispatch.errors.join(" | ") || "No active push devices registered.";
    const logsCol = await getNotificationLogsCollection();
    const logId = await getNextSequenceId("notification_logs");
    await logsCol.insertOne({
      id: logId,
      userId: user.id,
      birthdayId: null,
      reminderId: null,
      cardId: null,
      surpriseId: null,
      recipient: null,
      targetYear: (/* @__PURE__ */ new Date()).getUTCFullYear(),
      channel: "web_push",
      title,
      body,
      status,
      attempts: 1,
      errorMessage,
      dedupeKey: tag,
      sentAt: /* @__PURE__ */ new Date()
    });
    if (dispatch.deliveredCount === 0) {
      res.status(400).json({ error: errorMessage, result: dispatch });
      return;
    }
    res.json({
      message: `Delivered to ${dispatch.deliveredCount} registered device${dispatch.deliveredCount === 1 ? "" : "s"}.`,
      result: dispatch
    });
  } catch (error) {
    handleMongoError(res, error, "POST /api/push/test");
  }
});
apiRouter.post("/maps/geocode", geocodeRateLimiter, async (req, res) => {
  const parsed = geocodeQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const quota = consumeDailyQuota(user.id, "geocode");
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily location lookup limit (${quota.limit}) reached. Please try again tomorrow.`
      });
      return;
    }
    if (typeof parsed.data.lat === "number" && typeof parsed.data.lng === "number") {
      const outcome = await reverseGeocodeCoords(parsed.data.lat, parsed.data.lng);
      if (outcome.configMissing) {
        res.status(503).json({ error: outcome.error });
        return;
      }
      if (outcome.quotaExceeded) {
        res.status(429).json({ error: outcome.error, status: "RESOURCE_EXHAUSTED" });
        return;
      }
      if (!outcome.result) {
        res.status(404).json({ error: outcome.error || "No address found for coordinates." });
        return;
      }
      res.json({ address: outcome.result });
      return;
    }
    if (parsed.data.address) {
      const outcome = await forwardGeocodeAddress(parsed.data.address);
      if (outcome.configMissing) {
        res.status(503).json({ error: outcome.error });
        return;
      }
      if (outcome.quotaExceeded) {
        res.status(429).json({ error: outcome.error, status: "RESOURCE_EXHAUSTED" });
        return;
      }
      if (!outcome.result) {
        res.status(404).json({ error: outcome.error || "Address not found." });
        return;
      }
      res.json({ address: outcome.result });
      return;
    }
    res.status(400).json({ error: "Provide either coordinates (lat/lng) or an address." });
  } catch (error) {
    console.error("POST /api/maps/geocode failed:", error);
    res.status(500).json({ error: "Unable to geocode location." });
  }
});
apiRouter.get("/cards", async (req, res) => {
  try {
    const user = req.user;
    const baseUrl = getBaseUrl(req);
    const [cardsCol, birthdaysCol] = await Promise.all([
      getCardsCollection(),
      getBirthdaysCollection()
    ]);
    const [cards, birthdays] = await Promise.all([
      cardsCol.find({ userId: user.id }).sort({ updatedAt: -1 }).toArray(),
      birthdaysCol.find({ userId: user.id }, { projection: { id: 1, personName: 1 } }).toArray()
    ]);
    const nameMap = new Map(birthdays.map((b) => [b.id, b.personName]));
    res.json({
      cards: cards.map((c) => toCardDTO(c, baseUrl, c.birthdayId ? nameMap.get(c.birthdayId) ?? null : null))
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/cards");
  }
});
apiRouter.post("/cards", cardUploadRateLimiter, cardJsonParser, async (req, res) => {
  const parsed = cardInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const [cardsCol, birthdaysCol] = await Promise.all([
      getCardsCollection(),
      getBirthdaysCollection()
    ]);
    if (hasUploadedCardPhoto(parsed.data)) {
      const photoQuota = consumeDailyQuota(user.id, "card_photo");
      if (!photoQuota.allowed) {
        res.status(429).json({
          error: `Daily card photo upload limit (${photoQuota.limit}) reached. Please try again tomorrow.`
        });
        return;
      }
      const existingPhotoCards = await cardsCol.countDocuments({
        userId: user.id,
        photoDataUrl: { $ne: null }
      });
      if (existingPhotoCards >= MAX_SAVED_PHOTO_CARDS_PER_USER) {
        res.status(429).json({
          error: `You can store up to ${MAX_SAVED_PHOTO_CARDS_PER_USER} saved cards with uploaded photos. Delete an older photo card to upload a new one.`
        });
        return;
      }
    }
    let personName = null;
    if (parsed.data.birthdayId) {
      const b = await birthdaysCol.findOne(
        { id: parsed.data.birthdayId, userId: user.id },
        { projection: { id: 1, personName: 1 } }
      );
      if (!b) {
        res.status(404).json({ error: "Selected birthday record not found." });
        return;
      }
      personName = b.personName;
    }
    const shareToken = crypto2.randomBytes(16).toString("hex");
    const id = await getNextSequenceId("birthday_cards");
    const now = /* @__PURE__ */ new Date();
    const doc = {
      id,
      userId: user.id,
      birthdayId: parsed.data.birthdayId ?? null,
      title: parsed.data.title,
      category: parsed.data.category,
      templateId: parsed.data.templateId,
      recipientName: parsed.data.recipientName,
      senderName: parsed.data.senderName ?? "",
      message: parsed.data.message,
      bgColor: parsed.data.bgColor,
      accentColor: parsed.data.accentColor,
      textColor: parsed.data.textColor,
      fontFamily: parsed.data.fontFamily,
      decorationsJson: serializeDecorationsJson(
        parsed.data.decorations ?? [],
        parsed.data.scene ?? null
      ),
      photoDataUrl: parsed.data.photoDataUrl ?? null,
      shareToken,
      createdAt: now,
      updatedAt: now
    };
    await cardsCol.insertOne(doc);
    res.status(201).json({ card: toCardDTO(doc, getBaseUrl(req), personName) });
  } catch (error) {
    handleMongoError(res, error, "POST /api/cards");
  }
});
apiRouter.put(
  "/cards/:id",
  cardUploadRateLimiter,
  cardJsonParser,
  async (req, res) => {
    const id = parseId(req.params["id"]);
    if (!id) {
      res.status(400).json({ error: "Invalid card ID." });
      return;
    }
    const parsed = cardInputSchema.safeParse(req.body);
    if (!parsed.success) {
      handleZodError(res, parsed.error);
      return;
    }
    try {
      const user = req.user;
      if (hasUploadedCardPhoto(parsed.data)) {
        const photoQuota = consumeDailyQuota(user.id, "card_photo");
        if (!photoQuota.allowed) {
          res.status(429).json({
            error: `Daily card photo upload limit (${photoQuota.limit}) reached. Please try again tomorrow.`
          });
          return;
        }
      }
      const [cardsCol, birthdaysCol] = await Promise.all([
        getCardsCollection(),
        getBirthdaysCollection()
      ]);
      let personName = null;
      if (parsed.data.birthdayId) {
        const b = await birthdaysCol.findOne(
          { id: parsed.data.birthdayId, userId: user.id },
          { projection: { id: 1, personName: 1 } }
        );
        if (!b) {
          res.status(404).json({ error: "Selected birthday record not found." });
          return;
        }
        personName = b.personName;
      }
      const updated = await cardsCol.findOneAndUpdate(
        { id, userId: user.id },
        {
          $set: {
            birthdayId: parsed.data.birthdayId ?? null,
            title: parsed.data.title,
            category: parsed.data.category,
            templateId: parsed.data.templateId,
            recipientName: parsed.data.recipientName,
            senderName: parsed.data.senderName ?? "",
            message: parsed.data.message,
            bgColor: parsed.data.bgColor,
            accentColor: parsed.data.accentColor,
            textColor: parsed.data.textColor,
            fontFamily: parsed.data.fontFamily,
            decorationsJson: serializeDecorationsJson(
              parsed.data.decorations ?? [],
              parsed.data.scene ?? null
            ),
            photoDataUrl: parsed.data.photoDataUrl ?? null,
            updatedAt: /* @__PURE__ */ new Date()
          }
        },
        { returnDocument: "after" }
      );
      if (!updated) {
        res.status(404).json({ error: "Birthday card not found." });
        return;
      }
      res.json({ card: toCardDTO(updated, getBaseUrl(req), personName) });
    } catch (error) {
      handleMongoError(res, error, "PUT /api/cards/:id");
    }
  }
);
apiRouter.delete("/cards/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid card ID." });
    return;
  }
  try {
    const user = req.user;
    const [cardsCol, surprisesCol] = await Promise.all([
      getCardsCollection(),
      getSurprisesCollection()
    ]);
    const result = await cardsCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: "Birthday card not found." });
      return;
    }
    await surprisesCol.updateMany({ cardId: id, userId: user.id }, { $set: { cardId: null } });
    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, "DELETE /api/cards/:id");
  }
});
apiRouter.post("/cards/:id/whatsapp-link", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid card ID." });
    return;
  }
  const parsed = cardWhatsappLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const [cardsCol, logsCol] = await Promise.all([
      getCardsCollection(),
      getNotificationLogsCollection()
    ]);
    const card = await cardsCol.findOne({ id, userId: user.id });
    if (!card) {
      res.status(404).json({ error: "Birthday card not found." });
      return;
    }
    const baseUrl = getBaseUrl(req);
    const shareUrl = baseUrl ? `${baseUrl}/card/${card.shareToken}` : null;
    const messageText = parsed.data.messageOverride || card.message;
    const whatsappUrl = buildWhatsAppShareUrl({
      phone: parsed.data.phone ?? null,
      message: messageText,
      cardUrl: shareUrl
    });
    const logId = await getNextSequenceId("notification_logs");
    await logsCol.insertOne({
      id: logId,
      userId: user.id,
      birthdayId: card.birthdayId,
      reminderId: null,
      cardId: card.id,
      surpriseId: null,
      recipient: parsed.data.phone ?? null,
      targetYear: (/* @__PURE__ */ new Date()).getUTCFullYear(),
      channel: "whatsapp_share_link",
      title: `WhatsApp link prepared for ${card.recipientName}`,
      body: messageText,
      status: "opened",
      attempts: 1,
      errorMessage: "",
      dedupeKey: `wa-link-${card.id}-${crypto2.randomUUID()}`,
      sentAt: /* @__PURE__ */ new Date()
    });
    res.json({
      whatsappUrl,
      shareUrl,
      note: "WhatsApp share link ready. Opening WhatsApp does not confirm delivery\u2014press Send inside WhatsApp."
    });
  } catch (error) {
    handleMongoError(res, error, "POST /api/cards/:id/whatsapp-link");
  }
});
apiRouter.get("/surprises", async (req, res) => {
  try {
    const user = req.user;
    const [surprisesCol, birthdaysCol, cardsCol] = await Promise.all([
      getSurprisesCollection(),
      getBirthdaysCollection(),
      getCardsCollection()
    ]);
    const [surprises, birthdays, cards] = await Promise.all([
      surprisesCol.find({ userId: user.id }).sort({ scheduledFor: 1 }).toArray(),
      birthdaysCol.find({ userId: user.id }, { projection: { id: 1, personName: 1 } }).toArray(),
      cardsCol.find({ userId: user.id }, { projection: { id: 1, title: 1 } }).toArray()
    ]);
    const bMap = new Map(birthdays.map((b) => [b.id, b.personName]));
    const cMap = new Map(cards.map((c) => [c.id, c.title]));
    res.json({
      surprises: surprises.filter((s) => bMap.has(s.birthdayId)).map((s) => toSurpriseDTO(s, bMap.get(s.birthdayId), s.cardId ? cMap.get(s.cardId) ?? null : null))
    });
  } catch (error) {
    handleMongoError(res, error, "GET /api/surprises");
  }
});
apiRouter.post("/surprises", async (req, res) => {
  const parsed = surpriseInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const [birthdaysCol, cardsCol, surprisesCol] = await Promise.all([
      getBirthdaysCollection(),
      getCardsCollection(),
      getSurprisesCollection()
    ]);
    const birthday = await birthdaysCol.findOne({ id: parsed.data.birthdayId, userId: user.id });
    if (!birthday) {
      res.status(404).json({ error: "Birthday record not found." });
      return;
    }
    let cardTitle = null;
    if (parsed.data.cardId) {
      const card = await cardsCol.findOne(
        { id: parsed.data.cardId, userId: user.id },
        { projection: { id: 1, title: 1 } }
      );
      if (!card) {
        res.status(404).json({ error: "Selected birthday card not found." });
        return;
      }
      cardTitle = card.title;
    }
    const scheduledDate = new Date(parsed.data.scheduledFor);
    if (scheduledDate.getTime() <= Date.now() - 6e4) {
      res.status(400).json({ error: "Pick a future date and time for this surprise." });
      return;
    }
    const id = await getNextSequenceId("scheduled_surprises");
    const now = /* @__PURE__ */ new Date();
    const stableKey = buildSurpriseDedupeKey(id, scheduledDate.toISOString());
    const addressSnapshot = formatRecipientAddressLine(birthday) || null;
    const doc = {
      id,
      userId: user.id,
      birthdayId: birthday.id,
      cardId: parsed.data.cardId ?? null,
      surpriseType: parsed.data.surpriseType,
      title: parsed.data.title,
      message: parsed.data.message ?? "",
      recipientWhatsapp: parsed.data.recipientWhatsapp ?? birthday.whatsappNumber ?? null,
      whatsappConsent: parsed.data.whatsappConsent ?? false,
      deliveryAddressSnapshot: addressSnapshot,
      scheduledFor: scheduledDate,
      timezone: parsed.data.timezone,
      status: "scheduled",
      attempts: 0,
      maxAttempts: 3,
      errorMessage: "",
      dedupeKey: stableKey,
      sentAt: null,
      createdAt: now,
      updatedAt: now
    };
    await surprisesCol.insertOne(doc);
    res.status(201).json({ surprise: toSurpriseDTO(doc, birthday.personName, cardTitle) });
  } catch (error) {
    handleMongoError(res, error, "POST /api/surprises");
  }
});
apiRouter.patch("/surprises/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid surprise ID." });
    return;
  }
  const parsed = surpriseStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const surprisesCol = await getSurprisesCollection();
    const updated = await surprisesCol.findOneAndUpdate(
      { id, userId: user.id },
      { $set: { status: parsed.data.status, updatedAt: /* @__PURE__ */ new Date() } },
      { returnDocument: "after" }
    );
    if (!updated) {
      res.status(404).json({ error: "Scheduled surprise not found." });
      return;
    }
    res.json({ surprise: toSurpriseDTO(updated) });
  } catch (error) {
    handleMongoError(res, error, "PATCH /api/surprises/:id");
  }
});
apiRouter.delete("/surprises/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid surprise ID." });
    return;
  }
  try {
    const user = req.user;
    const surprisesCol = await getSurprisesCollection();
    const result = await surprisesCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: "Scheduled surprise not found." });
      return;
    }
    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, "DELETE /api/surprises/:id");
  }
});
apiRouter.get("/notifications", async (req, res) => {
  try {
    const user = req.user;
    const channelFilter = typeof req.query["channel"] === "string" ? req.query["channel"].trim() : "";
    const query = { userId: user.id };
    if (channelFilter && channelFilter !== "all") {
      query["channel"] = channelFilter;
    }
    const [logsCol, birthdaysCol] = await Promise.all([
      getNotificationLogsCollection(),
      getBirthdaysCollection()
    ]);
    const [logRows, birthdays] = await Promise.all([
      logsCol.find(query).sort({ sentAt: -1 }).limit(150).toArray(),
      birthdaysCol.find({ userId: user.id }, { projection: { id: 1, personName: 1 } }).toArray()
    ]);
    const nameMap = new Map(birthdays.map((b) => [b.id, b.personName]));
    const logs = logRows.map((log) => ({
      id: log.id,
      birthdayId: log.birthdayId ?? null,
      reminderId: log.reminderId ?? null,
      cardId: log.cardId ?? null,
      surpriseId: log.surpriseId ?? null,
      recipient: log.recipient ?? null,
      personName: log.birthdayId ? nameMap.get(log.birthdayId) ?? null : null,
      targetYear: log.targetYear,
      channel: log.channel,
      title: log.title,
      body: log.body,
      status: log.status,
      attempts: log.attempts,
      errorMessage: log.errorMessage || "",
      sentAt: new Date(log.sentAt).toISOString()
    }));
    res.json({ notifications: logs });
  } catch (error) {
    handleMongoError(res, error, "GET /api/notifications");
  }
});
apiRouter.post("/ai/wishes", aiRateLimiter, async (req, res) => {
  const parsed = wishRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  if (!isAiConfigured()) {
    res.status(503).json({
      error: "AI wish generation is unavailable right now because GEMINI_API_KEY is not configured. All birthday reminders still work normally."
    });
    return;
  }
  try {
    const user = req.user;
    const quota = consumeDailyQuota(user.id, "gemini");
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily AI wish limit (${quota.limit}) reached. Please try again tomorrow.`
      });
      return;
    }
    const wishes = await generateBirthdayWishes({
      personName: parsed.data.personName,
      relationship: parsed.data.relationship,
      tone: parsed.data.tone,
      language: parsed.data.language,
      notes: parsed.data.notes,
      turningAge: parsed.data.turningAge ?? null
    });
    res.json({ wishes });
  } catch (error) {
    console.error("POST /api/ai/wishes failed:", error);
    res.status(502).json({
      error: "Unable to generate birthday wishes right now. Please try again shortly."
    });
  }
});
apiRouter.get("/entries", async (req, res) => {
  try {
    const user = req.user;
    const sortParam = req.query["sort"];
    const birthdaysCol = await getBirthdaysCollection();
    const docs = await birthdaysCol.find({ userId: user.id }).limit(500).toArray();
    const entries = docs.map(toMongoEntryDTOFromBirthday);
    if (sortParam === "dateOfBirth") {
      entries.sort((a, b) => a.dateOfBirth.localeCompare(b.dateOfBirth));
    } else {
      entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    res.json({ entries });
  } catch (error) {
    handleMongoError(res, error, "GET /api/entries");
  }
});
apiRouter.post("/entries", async (req, res) => {
  const parsed = entryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const { birthYear, birthMonth, birthDay } = parseEntryDob(parsed.data.dateOfBirth);
    const birthdaysCol = await getBirthdaysCollection();
    const id = await getNextSequenceId("birthdays");
    const now = /* @__PURE__ */ new Date();
    const doc = {
      id,
      userId: user.id,
      personName: parsed.data.name,
      birthMonth,
      birthDay,
      birthYear,
      relationship: parsed.data.relationship,
      notes: parsed.data.personalNote,
      fullName: null,
      phone: null,
      email: null,
      whatsappNumber: null,
      deliveryAddress: null,
      city: null,
      state: null,
      pinCode: null,
      latitude: null,
      longitude: null,
      createdAt: now,
      updatedAt: now
    };
    await birthdaysCol.insertOne(doc);
    res.status(201).json({ entry: toMongoEntryDTOFromBirthday(doc) });
  } catch (error) {
    handleMongoError(res, error, "POST /api/entries");
  }
});
apiRouter.put("/entries/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid entry ID format." });
    return;
  }
  const parsed = entryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }
  try {
    const user = req.user;
    const { birthYear, birthMonth, birthDay } = parseEntryDob(parsed.data.dateOfBirth);
    const birthdaysCol = await getBirthdaysCollection();
    const updated = await birthdaysCol.findOneAndUpdate(
      { id, userId: user.id },
      {
        $set: {
          personName: parsed.data.name,
          birthMonth,
          birthDay,
          birthYear,
          relationship: parsed.data.relationship,
          notes: parsed.data.personalNote,
          updatedAt: /* @__PURE__ */ new Date()
        }
      },
      { returnDocument: "after" }
    );
    if (!updated) {
      res.status(404).json({ error: "Entry not found." });
      return;
    }
    res.json({ entry: toMongoEntryDTOFromBirthday(updated) });
  } catch (error) {
    handleMongoError(res, error, "PUT /api/entries/:id");
  }
});
apiRouter.delete("/entries/:id", async (req, res) => {
  const id = parseId(req.params["id"]);
  if (!id) {
    res.status(400).json({ error: "Invalid entry ID format." });
    return;
  }
  try {
    const user = req.user;
    const [birthdaysCol, remindersCol, surprisesCol, cardsCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getSurprisesCollection(),
      getCardsCollection()
    ]);
    const result = await birthdaysCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: "Entry not found." });
      return;
    }
    await Promise.all([
      remindersCol.deleteMany({ birthdayId: id, userId: user.id }),
      surprisesCol.deleteMany({ birthdayId: id, userId: user.id }),
      cardsCol.updateMany({ birthdayId: id, userId: user.id }, { $set: { birthdayId: null } })
    ]);
    res.json({ deleted: true, id: String(id) });
  } catch (error) {
    handleMongoError(res, error, "DELETE /api/entries/:id");
  }
});

// src/server/services/scheduler.ts
var MAX_DELIVERY_ATTEMPTS = 3;
var RETRY_DELAY_MINUTES = 15;
var TICK_INTERVAL_MS = 6e4;
var STALE_LOCK_MS = 10 * 6e4;
var NO_DEVICE_RETRY_MS = 4 * 60 * 6e4;
var isProcessing = false;
var schedulerTimer = null;
var startupTimer = null;
function getAppBaseUrl() {
  return (process.env.APP_URL || "").replace(/\/$/, "");
}
async function upsertNotificationLog(doc) {
  const logs = await getNotificationLogsCollection();
  const existing = await logs.findOne({ dedupeKey: doc.dedupeKey }, { projection: { id: 1 } });
  const now = doc.sentAt ?? /* @__PURE__ */ new Date();
  if (existing) {
    await logs.updateOne(
      { dedupeKey: doc.dedupeKey },
      {
        $set: {
          status: doc.status,
          attempts: doc.attempts,
          errorMessage: doc.errorMessage,
          sentAt: now
        }
      }
    );
    return;
  }
  const id = await getNextSequenceId("notification_logs");
  await logs.updateOne(
    { dedupeKey: doc.dedupeKey },
    {
      $setOnInsert: {
        id,
        userId: doc.userId,
        birthdayId: doc.birthdayId,
        reminderId: doc.reminderId,
        cardId: doc.cardId,
        surpriseId: doc.surpriseId,
        recipient: doc.recipient,
        targetYear: doc.targetYear,
        channel: doc.channel,
        title: doc.title,
        body: doc.body,
        status: doc.status,
        attempts: doc.attempts,
        errorMessage: doc.errorMessage,
        dedupeKey: doc.dedupeKey,
        sentAt: now
      }
    },
    { upsert: true }
  );
}
async function processDueSurprises(referenceNow) {
  let checked = 0;
  let sent = 0;
  let failed = 0;
  let recoveredLocks = 0;
  const surprises = await getSurprisesCollection();
  const birthdaysCol = await getBirthdaysCollection();
  const cardsCol = await getCardsCollection();
  const logsCol = await getNotificationLogsCollection();
  const staleCutoff = new Date(referenceNow.getTime() - STALE_LOCK_MS);
  const recoverRes = await surprises.updateMany(
    { status: "processing", updatedAt: { $lt: staleCutoff } },
    { $set: { status: "scheduled", updatedAt: referenceNow } }
  );
  recoveredLocks = recoverRes.modifiedCount;
  const dueSurprises = await surprises.find({ status: "scheduled", scheduledFor: { $lte: referenceNow } }).limit(50).toArray();
  checked = dueSurprises.length;
  for (const surprise of dueSurprises) {
    try {
      const claimed = await surprises.findOneAndUpdate(
        { id: surprise.id, status: "scheduled" },
        { $set: { status: "processing", updatedAt: /* @__PURE__ */ new Date() } },
        { returnDocument: "after" }
      );
      if (!claimed) {
        continue;
      }
      const birthday = await birthdaysCol.findOne({
        id: surprise.birthdayId,
        userId: surprise.userId
      });
      if (!birthday) {
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: "skipped",
              errorMessage: "Associated birthday record no longer exists.",
              updatedAt: /* @__PURE__ */ new Date()
            }
          }
        );
        continue;
      }
      const dedupeKey = surprise.dedupeKey;
      const existingLog = await logsCol.findOne(
        { dedupeKey },
        { projection: { id: 1, status: 1 } }
      );
      if (existingLog && existingLog.status === "sent") {
        await surprises.updateOne(
          { id: surprise.id },
          { $set: { status: "sent", sentAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() } }
        );
        continue;
      }
      const attempt = surprise.attempts + 1;
      const targetYear = referenceNow.getUTCFullYear();
      const baseUrl = getAppBaseUrl();
      if (surprise.cardId) {
        const card = await cardsCol.findOne({
          id: surprise.cardId,
          userId: surprise.userId
        });
        void (card && baseUrl ? `${baseUrl}/card/${card.shareToken}` : null);
      }
      const channel = "surprise_reminder";
      const recipient = null;
      let delivered = false;
      let skipped = false;
      let noDevice = false;
      let errorMessage = "";
      if (surprise.surpriseType === "email_card") {
        skipped = true;
        errorMessage = "Scheduled email birthday cards have been discontinued. Share wishes via WhatsApp or social media instead.";
      } else if (surprise.surpriseType === "whatsapp_reminder") {
        const pushRes = await sendPushToUser(surprise.userId, {
          title: surprise.title,
          body: surprise.message || `Time to send your birthday WhatsApp message to ${birthday.personName}.`,
          tag: dedupeKey,
          url: "/?view=cards",
          birthdayId: birthday.id
        });
        if (pushRes.totalAttempted === 0) {
          noDevice = true;
          errorMessage = "No active push devices registered to deliver this reminder.";
        } else {
          delivered = pushRes.deliveredCount > 0;
          errorMessage = pushRes.errors.join(" | ");
        }
      } else {
        const defaultUrl = surprise.surpriseType === "cake_reminder" || surprise.surpriseType === "gift_reminder" ? `/?view=shops&birthdayId=${birthday.id}` : `/?view=birthdays&highlight=${birthday.id}`;
        const pushRes = await sendPushToUser(surprise.userId, {
          title: surprise.title,
          body: surprise.message || `Scheduled birthday surprise reminder for ${birthday.personName}.`,
          tag: dedupeKey,
          url: defaultUrl,
          birthdayId: birthday.id
        });
        if (pushRes.totalAttempted === 0) {
          noDevice = true;
          errorMessage = "No active push devices registered to deliver this reminder.";
        } else {
          delivered = pushRes.deliveredCount > 0;
          errorMessage = pushRes.errors.join(" | ");
        }
      }
      if (delivered) {
        await upsertNotificationLog({
          userId: surprise.userId,
          birthdayId: birthday.id,
          reminderId: null,
          cardId: surprise.cardId,
          surpriseId: surprise.id,
          recipient,
          targetYear,
          channel,
          title: surprise.title,
          body: surprise.message || surprise.title,
          status: "sent",
          attempts: attempt,
          errorMessage: "",
          dedupeKey
        });
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: "sent",
              attempts: attempt,
              errorMessage: "",
              sentAt: /* @__PURE__ */ new Date(),
              updatedAt: /* @__PURE__ */ new Date()
            }
          }
        );
        sent += 1;
      } else if (noDevice) {
        await upsertNotificationLog({
          userId: surprise.userId,
          birthdayId: birthday.id,
          reminderId: null,
          cardId: surprise.cardId,
          surpriseId: surprise.id,
          recipient,
          targetYear,
          channel,
          title: surprise.title,
          body: surprise.message || surprise.title,
          status: "skipped",
          attempts: attempt,
          errorMessage,
          dedupeKey
        });
        const ageMs = referenceNow.getTime() - new Date(surprise.createdAt).getTime();
        const withinGraceWindow = ageMs < 365 * 24 * 60 * 6e4 && attempt <= 6;
        if (withinGraceWindow) {
          await surprises.updateOne(
            { id: surprise.id },
            {
              $set: {
                status: "scheduled",
                attempts: attempt,
                scheduledFor: new Date(referenceNow.getTime() + NO_DEVICE_RETRY_MS),
                errorMessage: `${errorMessage} (waiting for a registered device)`,
                updatedAt: /* @__PURE__ */ new Date()
              }
            }
          );
        } else {
          await surprises.updateOne(
            { id: surprise.id },
            {
              $set: {
                status: "skipped",
                attempts: attempt,
                errorMessage,
                updatedAt: /* @__PURE__ */ new Date()
              }
            }
          );
        }
      } else if (skipped) {
        await upsertNotificationLog({
          userId: surprise.userId,
          birthdayId: birthday.id,
          reminderId: null,
          cardId: surprise.cardId,
          surpriseId: surprise.id,
          recipient,
          targetYear,
          channel,
          title: surprise.title,
          body: surprise.message || surprise.title,
          status: "skipped",
          attempts: attempt,
          errorMessage,
          dedupeKey
        });
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: "skipped",
              attempts: attempt,
              errorMessage,
              updatedAt: /* @__PURE__ */ new Date()
            }
          }
        );
      } else if (attempt < surprise.maxAttempts) {
        const retryAt = new Date(referenceNow.getTime() + RETRY_DELAY_MINUTES * 6e4 * attempt);
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: "scheduled",
              attempts: attempt,
              scheduledFor: retryAt,
              errorMessage: `${errorMessage} (retry ${attempt}/${surprise.maxAttempts} scheduled)`,
              updatedAt: /* @__PURE__ */ new Date()
            }
          }
        );
      } else {
        await upsertNotificationLog({
          userId: surprise.userId,
          birthdayId: birthday.id,
          reminderId: null,
          cardId: surprise.cardId,
          surpriseId: surprise.id,
          recipient,
          targetYear,
          channel,
          title: surprise.title,
          body: surprise.message || surprise.title,
          status: "failed",
          attempts: attempt,
          errorMessage,
          dedupeKey
        });
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: "failed",
              attempts: attempt,
              errorMessage,
              updatedAt: /* @__PURE__ */ new Date()
            }
          }
        );
        failed += 1;
      }
    } catch (itemError) {
      failed += 1;
      console.error(`Scheduler error processing surprise ${surprise.id}:`, itemError);
      await surprises.updateOne(
        { id: surprise.id },
        {
          $set: {
            status: "scheduled",
            scheduledFor: new Date(referenceNow.getTime() + RETRY_DELAY_MINUTES * 6e4),
            updatedAt: /* @__PURE__ */ new Date()
          }
        }
      ).catch(() => void 0);
    }
  }
  return { checked, sent, failed, recoveredLocks };
}
async function processDueReminders(referenceNow = /* @__PURE__ */ new Date()) {
  const emptySummary = {
    checked: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    retried: 0,
    surprisesChecked: 0,
    surprisesSent: 0,
    surprisesFailed: 0,
    recoveredLocks: 0
  };
  if (isProcessing || !isMongoConfigured()) {
    return emptySummary;
  }
  isProcessing = true;
  const summary = { ...emptySummary };
  try {
    const remindersCol = await getRemindersCollection();
    const birthdaysCol = await getBirthdaysCollection();
    const logsCol = await getNotificationLogsCollection();
    const dueReminders = await remindersCol.find({ isPaused: false, nextRunAt: { $lte: referenceNow } }).limit(100).toArray();
    summary.checked = dueReminders.length;
    for (const reminder of dueReminders) {
      try {
        const leaseUntil = new Date(referenceNow.getTime() + STALE_LOCK_MS);
        const claimed = await remindersCol.findOneAndUpdate(
          {
            id: reminder.id,
            isPaused: false,
            nextRunAt: { $lte: referenceNow }
          },
          { $set: { nextRunAt: leaseUntil, updatedAt: /* @__PURE__ */ new Date() } },
          { returnDocument: "before" }
        );
        if (!claimed) {
          continue;
        }
        const birthday = await birthdaysCol.findOne({
          id: reminder.birthdayId,
          userId: reminder.userId
        });
        if (!birthday) {
          await remindersCol.deleteOne({ id: reminder.id });
          summary.skipped += 1;
          continue;
        }
        const originalRunAt = claimed.nextRunAt ?? referenceNow;
        const details = computeBirthdayDetails(
          birthday.birthMonth,
          birthday.birthDay,
          birthday.birthYear,
          reminder.timezone,
          originalRunAt
        );
        const targetYear = details.targetYear;
        const dedupeKey = buildReminderDedupeKey(reminder.id, targetYear, reminder.daysBefore);
        const existingLog = await logsCol.findOne(
          { dedupeKey },
          { projection: { id: 1, status: 1 } }
        );
        if (existingLog && existingLog.status === "sent") {
          const nextOcc = computeNextReminderUtc({
            birthMonth: birthday.birthMonth,
            birthDay: birthday.birthDay,
            daysBefore: reminder.daysBefore,
            notifyTime: reminder.notifyTime,
            timezone: reminder.timezone,
            referenceNow,
            minTargetYear: targetYear + 1
          });
          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                nextRunAt: nextOcc.nextRunAtUtc,
                lastSentYear: targetYear,
                failedAttempts: 0,
                updatedAt: /* @__PURE__ */ new Date()
              }
            }
          );
          summary.skipped += 1;
          continue;
        }
        const { title, body } = buildDefaultReminderText({
          personName: birthday.personName,
          daysBefore: reminder.daysBefore,
          customMessage: reminder.customMessage,
          turningAge: details.turningAge
        });
        const currentAttempt = reminder.failedAttempts + 1;
        const dispatch = await sendPushToUser(reminder.userId, {
          title,
          body,
          tag: dedupeKey,
          url: `/?view=birthdays&highlight=${birthday.id}`,
          birthdayId: birthday.id
        });
        if (dispatch.totalAttempted === 0) {
          await upsertNotificationLog({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            cardId: null,
            surpriseId: null,
            recipient: null,
            targetYear,
            channel: "web_push",
            title,
            body,
            status: "skipped",
            attempts: currentAttempt,
            errorMessage: "No active push notification devices registered.",
            dedupeKey
          });
          const currentDetails = computeBirthdayDetails(
            birthday.birthMonth,
            birthday.birthDay,
            birthday.birthYear,
            reminder.timezone,
            referenceNow
          );
          const stillInWindow = currentDetails.targetYear === targetYear && (currentDetails.isToday || currentDetails.daysUntil > 0);
          if (stillInWindow) {
            await remindersCol.updateOne(
              { id: reminder.id },
              {
                $set: {
                  nextRunAt: new Date(referenceNow.getTime() + NO_DEVICE_RETRY_MS),
                  failedAttempts: 0,
                  updatedAt: /* @__PURE__ */ new Date()
                }
              }
            );
          } else {
            const nextOcc = computeNextReminderUtc({
              birthMonth: birthday.birthMonth,
              birthDay: birthday.birthDay,
              daysBefore: reminder.daysBefore,
              notifyTime: reminder.notifyTime,
              timezone: reminder.timezone,
              referenceNow,
              minTargetYear: targetYear + 1
            });
            await remindersCol.updateOne(
              { id: reminder.id },
              {
                $set: {
                  nextRunAt: nextOcc.nextRunAtUtc,
                  failedAttempts: 0,
                  updatedAt: /* @__PURE__ */ new Date()
                }
              }
            );
          }
          summary.skipped += 1;
          continue;
        }
        if (dispatch.deliveredCount > 0) {
          const errNote = dispatch.errors.length > 0 ? dispatch.errors.join(" | ") : "";
          await upsertNotificationLog({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            cardId: null,
            surpriseId: null,
            recipient: null,
            targetYear,
            channel: "web_push",
            title,
            body,
            status: "sent",
            attempts: currentAttempt,
            errorMessage: errNote,
            dedupeKey
          });
          const nextOcc = computeNextReminderUtc({
            birthMonth: birthday.birthMonth,
            birthDay: birthday.birthDay,
            daysBefore: reminder.daysBefore,
            notifyTime: reminder.notifyTime,
            timezone: reminder.timezone,
            referenceNow,
            minTargetYear: targetYear + 1
          });
          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                nextRunAt: nextOcc.nextRunAtUtc,
                lastSentYear: targetYear,
                failedAttempts: 0,
                updatedAt: /* @__PURE__ */ new Date()
              }
            }
          );
          summary.sent += 1;
          continue;
        }
        const errorText = dispatch.errors.join(" | ") || "Push delivery failed on all registered devices.";
        if (currentAttempt < MAX_DELIVERY_ATTEMPTS) {
          const retryAt = new Date(
            referenceNow.getTime() + RETRY_DELAY_MINUTES * 6e4 * currentAttempt
          );
          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                failedAttempts: currentAttempt,
                nextRunAt: retryAt,
                updatedAt: /* @__PURE__ */ new Date()
              }
            }
          );
          await upsertNotificationLog({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            cardId: null,
            surpriseId: null,
            recipient: null,
            targetYear,
            channel: "web_push",
            title,
            body,
            status: "failed",
            attempts: currentAttempt,
            errorMessage: `${errorText} (retry scheduled)`,
            dedupeKey
          });
          summary.retried += 1;
        } else {
          await upsertNotificationLog({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            cardId: null,
            surpriseId: null,
            recipient: null,
            targetYear,
            channel: "web_push",
            title,
            body,
            status: "failed",
            attempts: currentAttempt,
            errorMessage: errorText,
            dedupeKey
          });
          const nextOcc = computeNextReminderUtc({
            birthMonth: birthday.birthMonth,
            birthDay: birthday.birthDay,
            daysBefore: reminder.daysBefore,
            notifyTime: reminder.notifyTime,
            timezone: reminder.timezone,
            referenceNow,
            minTargetYear: targetYear + 1
          });
          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                nextRunAt: nextOcc.nextRunAtUtc,
                failedAttempts: 0,
                updatedAt: /* @__PURE__ */ new Date()
              }
            }
          );
          summary.failed += 1;
        }
      } catch (itemError) {
        summary.failed += 1;
        console.error(`Scheduler error processing reminder ${reminder.id}:`, itemError);
      }
    }
    const surpriseSummary = await processDueSurprises(referenceNow);
    summary.surprisesChecked = surpriseSummary.checked;
    summary.surprisesSent = surpriseSummary.sent;
    summary.surprisesFailed = surpriseSummary.failed;
    summary.recoveredLocks = surpriseSummary.recoveredLocks;
  } catch (error) {
    console.error("Reminder scheduler tick error:", error);
  } finally {
    isProcessing = false;
  }
  return summary;
}
function startReminderScheduler() {
  if (schedulerTimer || startupTimer) return;
  startupTimer = setTimeout(() => {
    startupTimer = null;
    void processDueReminders();
    schedulerTimer = setInterval(() => {
      void processDueReminders();
    }, TICK_INTERVAL_MS);
  }, 1e4);
}
function stopReminderScheduler() {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

// src/server/services/birthdayCronService.ts
import crypto3 from "node:crypto";
import { DateTime as DateTime2 } from "luxon";
var IST_TIMEZONE = "Asia/Kolkata";
function getKolkataDateParts(referenceNow = /* @__PURE__ */ new Date()) {
  const ist = DateTime2.fromJSDate(referenceNow, { zone: IST_TIMEZONE });
  return {
    year: ist.year,
    month: ist.month,
    day: ist.day,
    dateString: ist.toFormat("yyyy-MM-dd"),
    isNonLeapFeb28: ist.month === 2 && ist.day === 28 && !isLeapYear(ist.year)
  };
}
async function runDailyBirthdayPushCron(referenceNow = /* @__PURE__ */ new Date()) {
  const parts = getKolkataDateParts(referenceNow);
  const dateFilter = parts.isNonLeapFeb28 ? {
    $or: [
      { birthMonth: 2, birthDay: 28 },
      { birthMonth: 2, birthDay: 29 }
    ]
  } : { birthMonth: parts.month, birthDay: parts.day };
  const birthdaysCol = await getBirthdaysCollection();
  const matchingBirthdays = await birthdaysCol.find(dateFilter).toArray();
  const byUser = /* @__PURE__ */ new Map();
  for (const b of matchingBirthdays) {
    const list = byUser.get(b.userId) ?? [];
    list.push(b);
    byUser.set(b.userId, list);
  }
  let usersWithSubscriptions = 0;
  let pushesSent = 0;
  let pushesFailed = 0;
  let subscriptionsRemoved = 0;
  const errors = [];
  const logsCol = await getNotificationLogsCollection();
  for (const [userId, userBirthdays] of byUser.entries()) {
    const names = userBirthdays.map((b) => b.personName).filter(Boolean);
    const title = userBirthdays.length === 1 ? `It's ${names[0]}'s birthday today!` : `${userBirthdays.length} birthdays today!`;
    const body = userBirthdays.length === 1 ? `Don't forget to send your wishes to ${names[0]}.` : `Celebrate with ${names.join(", ")} today.`;
    const tag = `cron-birthday-${parts.dateString}-u${userId}`;
    const dispatch = await sendPushToUser(userId, {
      title,
      body,
      tag,
      url: "/?view=birthdays",
      birthdayId: userBirthdays.length === 1 ? userBirthdays[0].id : null
    });
    if (dispatch.totalAttempted > 0) {
      usersWithSubscriptions += 1;
    }
    pushesSent += dispatch.deliveredCount;
    pushesFailed += dispatch.failedCount;
    subscriptionsRemoved += dispatch.deactivatedCount;
    if (dispatch.errors.length > 0) {
      errors.push(`userId=${userId}: ${dispatch.errors.join(" | ")}`);
    }
    if (dispatch.totalAttempted > 0) {
      const logId = await getNextSequenceId("notification_logs");
      await logsCol.insertOne({
        id: logId,
        userId,
        birthdayId: userBirthdays.length === 1 ? userBirthdays[0].id : null,
        reminderId: null,
        cardId: null,
        surpriseId: null,
        recipient: null,
        targetYear: parts.year,
        channel: "web_push",
        title,
        body,
        status: dispatch.deliveredCount > 0 ? "sent" : "failed",
        attempts: 1,
        errorMessage: dispatch.errors.join(" | "),
        dedupeKey: `${tag}-${crypto3.randomUUID().slice(0, 8)}`,
        sentAt: /* @__PURE__ */ new Date()
      });
    }
  }
  console.log(
    `[cron:send-birthdays] date=${parts.dateString} (${IST_TIMEZONE}) matches=${matchingBirthdays.length} usersMatched=${byUser.size} usersWithSubs=${usersWithSubscriptions} pushesSent=${pushesSent} pushesFailed=${pushesFailed} subsRemoved=${subscriptionsRemoved}`
  );
  if (errors.length > 0) {
    console.error(`[cron:send-birthdays] errors: ${errors.join(" || ")}`);
  }
  return {
    dateChecked: parts.dateString,
    timezone: IST_TIMEZONE,
    matchesFound: matchingBirthdays.length,
    usersMatched: byUser.size,
    usersWithSubscriptions,
    pushesSent,
    pushesFailed,
    subscriptionsRemoved,
    errors
  };
}
async function runCronTestNotification(options = {}) {
  const userIds = /* @__PURE__ */ new Set();
  if (typeof options.userId === "number" && Number.isSafeInteger(options.userId) && options.userId > 0) {
    userIds.add(options.userId);
  } else if (typeof options.email === "string" && options.email.trim()) {
    const usersCol = await getUsersCollection();
    const user = await usersCol.findOne(
      { email: options.email.trim().toLowerCase() },
      { projection: { id: 1 } }
    );
    if (user) {
      userIds.add(user.id);
    }
  } else {
    const pushCol = await getPushSubscriptionsCollection();
    const activeSubs = await pushCol.find({ isActive: true }, { projection: { userId: 1 } }).toArray();
    for (const sub of activeSubs) {
      userIds.add(sub.userId);
    }
  }
  const title = typeof options.title === "string" && options.title.trim() || "Birthday Buddy notification";
  const body = typeof options.body === "string" && options.body.trim() || "Your birthday notifications are working on this device.";
  let pushesSent = 0;
  let pushesFailed = 0;
  let subscriptionsRemoved = 0;
  const errors = [];
  for (const userId of userIds) {
    const dispatch = await sendPushToUser(userId, {
      title,
      body,
      tag: `cron-test-${crypto3.randomUUID()}`,
      url: "/?view=notifications"
    });
    pushesSent += dispatch.deliveredCount;
    pushesFailed += dispatch.failedCount;
    subscriptionsRemoved += dispatch.deactivatedCount;
    if (dispatch.errors.length > 0) {
      errors.push(`userId=${userId}: ${dispatch.errors.join(" | ")}`);
    }
  }
  console.log(
    `[cron:test-notification] targetedUsers=${userIds.size} pushesSent=${pushesSent} pushesFailed=${pushesFailed} subsRemoved=${subscriptionsRemoved}`
  );
  if (errors.length > 0) {
    console.error(`[cron:test-notification] errors: ${errors.join(" || ")}`);
  }
  return {
    targetedUsers: userIds.size,
    pushesSent,
    pushesFailed,
    subscriptionsRemoved,
    errors
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var distDir = path.resolve(__dirname, "dist");
var PORT = Number(process.env["PORT"] || 3e3);
var isProduction = process.env["NODE_ENV"] === "production" || path.basename(__filename) === "server.js";
function verifyCronSecret(req) {
  const expected = (process.env["CRON_SECRET"] || "").trim();
  if (!expected) return false;
  const authHeader = req.headers.authorization;
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
  const headerSecret = typeof req.headers["x-cron-secret"] === "string" ? req.headers["x-cron-secret"].trim() : "";
  const provided = bearer || headerSecret;
  if (!provided) return false;
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto4.timingSafeEqual(expectedBuf, providedBuf);
}
function verifyBearerCronSecret(req) {
  const expected = (process.env["CRON_SECRET"] || "").trim();
  if (!expected) return false;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const provided = authHeader.slice("Bearer ".length).trim();
  if (!provided) return false;
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto4.timingSafeEqual(expectedBuf, providedBuf);
}
function isCardUploadRoute(req) {
  if (req.method === "POST" && req.path === "/api/cards") return true;
  if (req.method === "PUT" && /^\/api\/cards\/\d+$/.test(req.path)) return true;
  return false;
}
async function startServer() {
  const app = express2();
  app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      frameguard: false
    })
  );
  const defaultJsonParser = express2.json({ limit: "200kb" });
  app.use((req, res, next) => {
    if (isCardUploadRoute(req)) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });
  const apiRateLimiter = rateLimit2({
    windowMs: 15 * 60 * 1e3,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === "/health" || req.path === "/cron/run" || req.path === "/cron/send-birthdays" || req.path === "/cron/test-notification",
    message: { error: "Too many requests. Please wait a moment and try again." }
  });
  app.use("/api", apiRateLimiter);
  const cronRateLimiter = rateLimit2({
    windowMs: 15 * 60 * 1e3,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many cron trigger attempts." }
  });
  app.get("/sw.js", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Service-Worker-Allowed", "/");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.post("/api/cron/run", cronRateLimiter, async (req, res) => {
    if (!(process.env["CRON_SECRET"] || "").trim()) {
      res.status(503).json({ error: "Cron trigger is not configured (missing CRON_SECRET)." });
      return;
    }
    if (!verifyCronSecret(req)) {
      res.status(401).json({ error: "Unauthorized: Invalid cron secret." });
      return;
    }
    try {
      const summary = await processDueReminders(/* @__PURE__ */ new Date());
      res.json({ ok: true, summary });
    } catch (err) {
      console.error("POST /api/cron/run failed:", err);
      res.status(500).json({ error: "Scheduler run failed." });
    }
  });
  app.post("/api/cron/send-birthdays", cronRateLimiter, async (req, res) => {
    if (!verifyBearerCronSecret(req)) {
      res.status(401).json({ error: "Unauthorized: Invalid or missing bearer token." });
      return;
    }
    try {
      const summary = await runDailyBirthdayPushCron(/* @__PURE__ */ new Date());
      res.json({ ok: true, summary });
    } catch (err) {
      console.error("[cron:send-birthdays] unhandled error:", err);
      res.status(500).json({ error: "Birthday notification cron failed." });
    }
  });
  app.post("/api/cron/test-notification", cronRateLimiter, async (req, res) => {
    if (!verifyBearerCronSecret(req)) {
      res.status(401).json({ error: "Unauthorized: Invalid or missing bearer token." });
      return;
    }
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const summary = await runCronTestNotification({
        email: typeof body.email === "string" ? body.email : void 0,
        userId: typeof body.userId === "number" ? body.userId : void 0,
        title: typeof body.title === "string" ? body.title : void 0,
        body: typeof body.body === "string" ? body.body : void 0
      });
      res.json({ ok: true, summary });
    } catch (err) {
      console.error("[cron:test-notification] unhandled error:", err);
      res.status(500).json({ error: "Test notification failed." });
    }
  });
  app.use("/api", apiRouter);
  app.use("/api", (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`
    });
  });
  app.use(
    (err, req, res, next) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (req.originalUrl.startsWith("/api")) {
        if (err.type === "entity.parse.failed") {
          res.status(400).json({ error: "Invalid JSON request body." });
          return;
        }
        if (err.type === "entity.too.large") {
          res.status(413).json({ error: "Request payload is too large." });
          return;
        }
        const status = Number(err.status || err.statusCode) || 500;
        console.error(`API error on ${req.method} ${req.originalUrl}:`, err);
        res.status(status >= 400 && status < 600 ? status : 500).json({
          error: status >= 500 ? "Internal server error." : err.message || "Request failed."
        });
        return;
      }
      next(err);
    }
  );
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express2.static(distDir));
    app.get(/.*/, (req, res) => {
      if (req.path === "/api" || req.path.startsWith("/api/")) {
        res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
        return;
      }
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output missing. Run npm run build.");
      }
    });
  }
  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `Birthday Buddy server (${isProduction ? "production" : "development"}) running on http://0.0.0.0:${PORT}`
    );
    startReminderScheduler();
  });
  const shutdown = () => {
    stopReminderScheduler();
    void closeMongoClient();
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
startServer().catch((err) => {
  console.error("Failed to start Birthday Buddy server:", err);
  process.exit(1);
});
