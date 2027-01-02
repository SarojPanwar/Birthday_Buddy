import express, { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  classifyMongoError,
  formatBirthdayDateForEntry,
  getBirthdaysCollection,
  getCardsCollection,
  getNextSequenceId,
  getNotificationLogsCollection,
  getPushSubscriptionsCollection,
  getRemindersCollection,
  getSurprisesCollection,
  isMongoConfigured,
  MongoConfigError,
  type MongoBirthdayCardDocument,
  type MongoBirthdayDocument,
  type MongoReminderDocument,
  type MongoScheduledSurpriseDocument,
} from './db/mongo.ts';
import {
  authenticateUser,
  clearSessionCookie,
  createPasswordResetToken,
  createSession,
  createUserAccount,
  findUserByEmailForReset,
  getRawSessionTokenFromRequest,
  getSessionUserByToken,
  resetPasswordWithToken,
  revokeSessionByToken,
  setSessionCookie,
  updateUserPreferencesInMongo,
  verifySameOriginForMutation,
} from './services/authService.ts';
import { sendPasswordResetEmail } from './services/emailService.ts';
import {
  computeBirthdayDetails,
  computeNextReminderUtc,
  normalizeTimezone,
} from './services/birthdayMath.ts';
import { getVapidKeys, sendPushToUser } from './services/pushService.ts';
import { generateBirthdayWishes, isAiConfigured } from './services/aiService.ts';
import {
  parseDecorationsJson,
  serializeDecorationsJson,
  type CardScene,
} from '../shared/cardScene.ts';
import {
  forwardGeocodeAddress,
  isServerReverseGeocodeConfigured,
  reverseGeocodeCoords,
} from './services/mapsProxyService.ts';
import {
  consumeDailyQuota,
  MAX_SAVED_PHOTO_CARDS_PER_USER,
} from './services/quotaService.ts';
import {
  birthdayInputSchema,
  cardInputSchema,
  cardWhatsappLinkSchema,
  entryInputSchema,
  forgotPasswordSchema,
  geocodeQuerySchema,
  loginSchema,
  preferencesSchema,
  pushSubscribeSchema,
  pushUnsubscribeSchema,
  reminderInputSchema,
  reminderUpdateSchema,
  resetPasswordSchema,
  signupSchema,
  surpriseInputSchema,
  surpriseStatusSchema,
  wishRequestSchema,
} from './validators.ts';
import {
  buildSurpriseDedupeKey,
  buildWhatsAppShareUrl,
  formatRecipientAddressLine,
} from '../shared/geo.ts';
import type {
  BirthdayCardDTO,
  BirthdayDTO,
  CardCategory,
  DashboardStats,
  IntegrationStatus,
  MongoEntryDTO,
  NotificationLogDTO,
  ReminderDTO,
  ScheduledSurpriseDTO,
  SurpriseType,
} from '../shared/types.ts';

export const apiRouter = Router();

const cardJsonParser = express.json({ limit: '3mb' });

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});

const passwordResetRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset attempts. Please wait a few minutes and try again.' },
});

const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many AI wish requests. Please wait a few minutes and try again.' },
});

const geocodeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many location lookup requests. Please try again shortly.' },
});

const cardUploadRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many card saves. Please wait a moment and try again.' },
});

function hasUploadedCardPhoto(data: {
  photoDataUrl?: string | null;
  scene?: {
    background?: { imageDataUrl?: string | null };
    elements?: Array<{ type?: string }>;
  } | null;
}): boolean {
  if (data.photoDataUrl) return true;
  if (data.scene?.background?.imageDataUrl) return true;
  if (data.scene?.elements?.some((el) => el.type === 'photo')) return true;
  return false;
}

function parseId(raw: string | string[] | undefined): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getBaseUrl(req?: {
  headers?: Record<string, string | string[] | undefined>;
  protocol?: string;
}): string {
  const configured = (process.env.APP_URL || '').replace(/\/$/, '');
  if (configured) return configured;
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  const hostStr = Array.isArray(host) ? host[0] : host;
  if (!hostStr) return '';
  const protoHeader = req?.headers?.['x-forwarded-proto'];
  const proto =
    (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || req?.protocol || 'https';
  return `${proto}://${hostStr}`;
}

function toBirthdayBaseFields(b: MongoBirthdayDocument) {
  return {
    id: b.id,
    personName: b.personName,
    birthMonth: b.birthMonth,
    birthDay: b.birthDay,
    birthYear: b.birthYear ?? null,
    relationship: b.relationship,
    notes: b.notes || '',
    fullName: b.fullName ?? null,
    phone: b.phone ?? null,
    email: b.email ?? null,
    whatsappNumber: b.whatsappNumber ?? null,
    deliveryAddress: b.deliveryAddress ?? null,
    city: b.city ?? null,
    state: b.state ?? null,
    pinCode: b.pinCode ?? null,
    latitude: b.latitude ?? null,
    longitude: b.longitude ?? null,
  };
}

function toReminderDTO(
  r: MongoReminderDocument,
  birthday?: { personName: string; relationship: string; birthMonth: number; birthDay: number },
): ReminderDTO {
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
    customMessage: r.customMessage || '',
    isPaused: Boolean(r.isPaused),
    nextRunAt: r.nextRunAt ? new Date(r.nextRunAt).toISOString() : null,
    lastSentYear: r.lastSentYear ?? null,
    failedAttempts: r.failedAttempts ?? 0,
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

function toCardDTO(
  c: MongoBirthdayCardDocument,
  baseUrl: string,
  personName?: string | null,
): BirthdayCardDTO {
  const { decorations, scene } = parseDecorationsJson(c.decorationsJson);
  return {
    id: c.id,
    birthdayId: c.birthdayId ?? null,
    personName: personName ?? null,
    title: c.title,
    category: c.category as CardCategory,
    templateId: c.templateId,
    recipientName: c.recipientName,
    senderName: c.senderName || '',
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
    updatedAt: new Date(c.updatedAt).toISOString(),
  };
}

function toSurpriseDTO(
  s: MongoScheduledSurpriseDocument,
  personName?: string,
  cardTitle?: string | null,
): ScheduledSurpriseDTO {
  return {
    id: s.id,
    birthdayId: s.birthdayId,
    personName,
    cardId: s.cardId ?? null,
    cardTitle: cardTitle ?? null,
    surpriseType: s.surpriseType as SurpriseType,
    title: s.title,
    message: s.message || '',
    recipientWhatsapp: s.recipientWhatsapp ?? null,
    whatsappConsent: Boolean(s.whatsappConsent),
    deliveryAddressSnapshot: s.deliveryAddressSnapshot ?? null,
    scheduledFor: new Date(s.scheduledFor).toISOString(),
    timezone: s.timezone,
    status: s.status,
    attempts: s.attempts ?? 0,
    maxAttempts: s.maxAttempts ?? 3,
    errorMessage: s.errorMessage || '',
    sentAt: s.sentAt ? new Date(s.sentAt).toISOString() : null,
    createdAt: new Date(s.createdAt).toISOString(),
    updatedAt: new Date(s.updatedAt).toISOString(),
  };
}

function toMongoEntryDTOFromBirthday(doc: MongoBirthdayDocument): MongoEntryDTO {
  return {
    id: String(doc.id),
    name: doc.personName,
    dateOfBirth: formatBirthdayDateForEntry(doc.birthMonth, doc.birthDay, doc.birthYear ?? null),
    relationship: doc.relationship,
    personalNote: doc.notes || '',
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

function handleZodError(
  res: Response,
  error: { issues?: Array<{ message: string; path: PropertyKey[] }> },
) {
  const first = error.issues?.[0]?.message ?? 'Invalid input provided.';
  res.status(400).json({ error: first, issues: error.issues ?? [] });
}

function handleMongoError(res: Response, error: unknown, context: string): void {
  if (error instanceof MongoConfigError) {
    console.error(`${context} configuration error:`, error.message);
    res.status(503).json({ error: 'Service is temporarily unavailable. Please try again shortly.' });
    return;
  }
  const friendly = classifyMongoError(error);
  console.error(`${context} failed:`, friendly);
  const status = /tls alert 80|authentication failed|timed out/i.test(friendly) ? 502 : 500;
  res.status(status).json({ error: 'Unable to complete this request right now. Please try again shortly.' });
}

function parseEntryDob(dateOfBirth: string): {
  birthYear: number | null;
  birthMonth: number;
  birthDay: number;
} {
  const match = dateOfBirth.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error('Invalid date format.');
  }
  return {
    birthYear: Number(match[1]),
    birthMonth: Number(match[2]),
    birthDay: Number(match[3]),
  };
}

// Public non-sensitive capability check (returns no secrets)
apiRouter.get('/ai/status', (_req, res) => {
  res.json({ available: isAiConfigured() });
});

apiRouter.get('/integrations/status', (_req, res) => {
  const payload: IntegrationStatus = {
    aiAvailable: isAiConfigured(),
    mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY),
    reverseGeocodeConfigured: isServerReverseGeocodeConfigured(),
    mongoConfigured: isMongoConfigured(),
  };
  res.json(payload);
});

// Public read-only shared birthday card view (unauthenticated recipients)
apiRouter.get('/cards/public/:shareToken', async (req, res) => {
  const token =
    typeof req.params['shareToken'] === 'string' ? req.params['shareToken'].trim() : '';
  if (!/^[a-f0-9]{24,64}$/.test(token)) {
    res.status(400).json({ error: 'Invalid birthday card link.' });
    return;
  }

  try {
    const cardsCol = await getCardsCollection();
    const card = await cardsCol.findOne({ shareToken: token });
    if (!card) {
      res.status(404).json({ error: 'Birthday card not found.' });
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
        createdAt: new Date(card.createdAt).toISOString(),
      },
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/cards/public/:shareToken');
  }
});

// Custom Email & Password Authentication routes (MongoDB-backed)
apiRouter.post('/auth/signup', authRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-origin request rejected.' });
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
      defaultTimezone: parsed.data.defaultTimezone,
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
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error: unknown) {
    const errObj =
      typeof error === 'object' && error !== null
        ? (error as { statusCode?: number; code?: string })
        : {};
    if (errObj.code === 'SIGNUP_REJECTED' || errObj.statusCode === 400 || errObj.statusCode === 409) {
      res.status(400).json({
        error:
          'Unable to create account with the provided details. If you already have an account, please log in or reset your password.',
      });
      return;
    }
    handleMongoError(res, error, 'POST /api/auth/signup');
  }
});

apiRouter.post('/auth/login', authRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-origin request rejected.' });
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
      res.status(401).json({ error: 'Invalid email or password.' });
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
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/auth/login');
  }
});

apiRouter.post('/auth/logout', async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-origin request rejected.' });
    return;
  }

  try {
    const rawToken = getRawSessionTokenFromRequest(req);
    if (rawToken) {
      await revokeSessionByToken(rawToken);
    }
  } catch (error) {
    console.error('POST /api/auth/logout session revocation warning:', classifyMongoError(error));
  } finally {
    clearSessionCookie(req, res);
  }
  res.json({ ok: true });
});

apiRouter.get('/auth/me', async (req, res) => {
  try {
    const rawToken = getRawSessionTokenFromRequest(req);
    if (!rawToken) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    const user = await getSessionUserByToken(rawToken);
    if (!user) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Session expired.' });
      return;
    }

    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        displayName: user.username,
        defaultTimezone: user.defaultTimezone,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/auth/me');
  }
});

const GENERIC_RESET_MESSAGE =
  "If an account exists for that email, we've sent a password reset link that expires in 30 minutes.";

apiRouter.post('/auth/forgot-password', passwordResetRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-origin request rejected.' });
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
      });
    }
  } catch (error) {
    // Log server-side error without exposing account existence or secrets to the caller
    console.error('POST /api/auth/forgot-password warning:', classifyMongoError(error));
  }

  res.json({ ok: true, message: GENERIC_RESET_MESSAGE });
});

apiRouter.post('/auth/reset-password', passwordResetRateLimiter, async (req, res) => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-origin request rejected.' });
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
        error: 'This password reset link is invalid or has expired. Please request a new one.',
      });
      return;
    }

    clearSessionCookie(req, res);
    res.json({
      ok: true,
      message: 'Your password has been updated. You can now log in with your new password.',
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/auth/reset-password');
  }
});

// All remaining routes require an active MongoDB-backed session
apiRouter.use(requireAuth);

// 1. Account profile & preferences
apiRouter.get('/me', async (req: AuthRequest, res) => {
  const user = req.user!;
  res.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.username,
      defaultTimezone: user.defaultTimezone,
      createdAt: user.createdAt.toISOString(),
    },
  });
});

apiRouter.patch('/me', async (req: AuthRequest, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const updated = await updateUserPreferencesInMongo(req.user!.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({
      user: {
        id: updated.id,
        username: updated.username,
        email: updated.email,
        displayName: updated.username,
        defaultTimezone: updated.defaultTimezone,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    handleMongoError(res, error, 'PATCH /api/me');
  }
});

// 2. Dashboard summary & upcoming birthdays
apiRouter.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const queryTz = typeof req.query['tz'] === 'string' ? req.query['tz'] : undefined;
    const tz = normalizeTimezone(queryTz || user.defaultTimezone);

    const [birthdaysCol, remindersCol, pushCol, logsCol, cardsCol, surprisesCol] =
      await Promise.all([
        getBirthdaysCollection(),
        getRemindersCollection(),
        getPushSubscriptionsCollection(),
        getNotificationLogsCollection(),
        getCardsCollection(),
        getSurprisesCollection(),
      ]);

    const [birthdayRows, reminderRows, activeDevices, logRows, savedCards, scheduledSurprises] =
      await Promise.all([
        birthdaysCol.find({ userId: user.id }).toArray(),
        remindersCol.find({ userId: user.id }).toArray(),
        pushCol.countDocuments({ userId: user.id, isActive: true }),
        logsCol.find({ userId: user.id }, { projection: { status: 1 } }).toArray(),
        cardsCol.countDocuments({ userId: user.id }),
        surprisesCol.countDocuments({ userId: user.id, status: 'scheduled' }),
      ]);

    const remCountByBirthday = new Map<number, { total: number; active: number }>();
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

    const enriched: BirthdayDTO[] = birthdayRows
      .map((b) => {
        const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
        const counts = remCountByBirthday.get(b.id) ?? { total: 0, active: 0 };
        return {
          ...toBirthdayBaseFields(b),
          ...computed,
          reminderCount: counts.total,
          activeReminderCount: counts.active,
          createdAt: new Date(b.createdAt).toISOString(),
          updatedAt: new Date(b.updatedAt).toISOString(),
        };
      })
      .sort((a, b) => a.daysUntil - b.daysUntil || a.personName.localeCompare(b.personName));

    const stats: DashboardStats = {
      totalBirthdays: enriched.length,
      todaysBirthdays: enriched.filter((b) => b.isToday).length,
      upcomingWeekBirthdays: enriched.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 7).length,
      upcomingMonthBirthdays: enriched.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 30).length,
      activeReminders,
      pausedReminders,
      activeDevices,
      sentNotifications: logRows.filter((l) => l.status === 'sent' || l.status === 'test').length,
      failedNotifications: logRows.filter((l) => l.status === 'failed').length,
      savedCards,
      scheduledSurprises,
    };

    res.json({
      stats,
      todays: enriched.filter((b) => b.isToday),
      upcoming: enriched.slice(0, 8),
      aiAvailable: isAiConfigured(),
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/dashboard');
  }
});

// 3. Birthdays CRUD (single unified MongoDB collection)
apiRouter.get('/birthdays', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const tz = normalizeTimezone(
      (typeof req.query['tz'] === 'string' ? req.query['tz'] : undefined) || user.defaultTimezone,
    );
    const search = typeof req.query['search'] === 'string' ? req.query['search'].trim() : '';
    const relationship =
      typeof req.query['relationship'] === 'string' ? req.query['relationship'].trim() : '';
    const filter = typeof req.query['filter'] === 'string' ? req.query['filter'].trim() : 'all';

    const query: Record<string, unknown> = { userId: user.id };
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      query['$or'] = [{ personName: rx }, { relationship: rx }, { notes: rx }, { city: rx }];
    }
    if (relationship && relationship !== 'All') {
      query['relationship'] = relationship;
    }

    const [birthdaysCol, remindersCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
    ]);

    const [birthdayRows, reminderRows] = await Promise.all([
      birthdaysCol.find(query).toArray(),
      remindersCol.find({ userId: user.id }).sort({ daysBefore: 1 }).toArray(),
    ]);

    const remMap = new Map<number, ReminderDTO[]>();
    for (const r of reminderRows) {
      const list = remMap.get(r.birthdayId) ?? [];
      list.push(toReminderDTO(r));
      remMap.set(r.birthdayId, list);
    }

    let items: BirthdayDTO[] = birthdayRows.map((b) => {
      const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
      const bReminders = remMap.get(b.id) ?? [];
      return {
        ...toBirthdayBaseFields(b),
        ...computed,
        reminderCount: bReminders.length,
        activeReminderCount: bReminders.filter((r) => !r.isPaused).length,
        reminders: bReminders,
        createdAt: new Date(b.createdAt).toISOString(),
        updatedAt: new Date(b.updatedAt).toISOString(),
      };
    });

    if (filter === 'today') {
      items = items.filter((b) => b.isToday);
    } else if (filter === 'week') {
      items = items.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 7);
    } else if (filter === 'month') {
      items = items.filter((b) => b.daysUntil >= 0 && b.daysUntil <= 30);
    }

    items.sort((a, b) => a.daysUntil - b.daysUntil || a.personName.localeCompare(b.personName));
    res.json({ birthdays: items });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/birthdays');
  }
});

apiRouter.get('/birthdays/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid birthday ID.' });
    return;
  }

  try {
    const user = req.user!;
    const tz = normalizeTimezone(user.defaultTimezone);
    const [birthdaysCol, remindersCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
    ]);

    const b = await birthdaysCol.findOne({ id, userId: user.id });
    if (!b) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    const bReminders = await remindersCol
      .find({ birthdayId: b.id, userId: user.id })
      .sort({ daysBefore: 1 })
      .toArray();

    const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
    res.json({
      birthday: {
        ...toBirthdayBaseFields(b),
        ...computed,
        reminderCount: bReminders.length,
        activeReminderCount: bReminders.filter((r) => !r.isPaused).length,
        reminders: bReminders.map((r) => toReminderDTO(r, b)),
        createdAt: new Date(b.createdAt).toISOString(),
        updatedAt: new Date(b.updatedAt).toISOString(),
      },
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/birthdays/:id');
  }
});

apiRouter.post('/birthdays', async (req: AuthRequest, res) => {
  const parsed = birthdayInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const birthYear =
      parsed.data.birthYear === '' || parsed.data.birthYear === undefined
        ? null
        : parsed.data.birthYear;

    const birthdaysCol = await getBirthdaysCollection();
    const id = await getNextSequenceId('birthdays');
    const now = new Date();

    const doc: MongoBirthdayDocument = {
      id,
      userId: user.id,
      personName: parsed.data.personName,
      birthMonth: parsed.data.birthMonth,
      birthDay: parsed.data.birthDay,
      birthYear,
      relationship: parsed.data.relationship,
      notes: parsed.data.notes ?? '',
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
      updatedAt: now,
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
        updatedAt: doc.updatedAt.toISOString(),
      },
      mongoSync: { synced: true },
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/birthdays');
  }
});

apiRouter.put('/birthdays/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid birthday ID.' });
    return;
  }

  const parsed = birthdayInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const [birthdaysCol, remindersCol, logsCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getNotificationLogsCollection(),
    ]);

    const existingBirthday = await birthdaysCol.findOne({ id, userId: user.id });
    if (!existingBirthday) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    const dateChanged =
      existingBirthday.birthMonth !== parsed.data.birthMonth ||
      existingBirthday.birthDay !== parsed.data.birthDay;

    const birthYear =
      parsed.data.birthYear === '' || parsed.data.birthYear === undefined
        ? null
        : parsed.data.birthYear;

    const updated = await birthdaysCol.findOneAndUpdate(
      { id, userId: user.id },
      {
        $set: {
          personName: parsed.data.personName,
          birthMonth: parsed.data.birthMonth,
          birthDay: parsed.data.birthDay,
          birthYear,
          relationship: parsed.data.relationship,
          notes: parsed.data.notes ?? '',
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
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    const attachedReminders = await remindersCol
      .find({ birthdayId: updated.id, userId: user.id })
      .toArray();

    const tz = normalizeTimezone(user.defaultTimezone);
    const computed = computeBirthdayDetails(
      updated.birthMonth,
      updated.birthDay,
      updated.birthYear,
      tz,
    );

    for (const r of attachedReminders) {
      const next = computeNextReminderUtc({
        birthMonth: updated.birthMonth,
        birthDay: updated.birthDay,
        daysBefore: r.daysBefore,
        notifyTime: r.notifyTime,
        timezone: r.timezone,
      });

      await remindersCol.updateOne(
        { id: r.id, userId: user.id },
        {
          $set: {
            nextRunAt: next.nextRunAtUtc,
            ...(dateChanged ? { lastSentYear: null, failedAttempts: 0 } : {}),
            updatedAt: new Date(),
          },
        },
      );

      if (dateChanged) {
        await logsCol.deleteMany({
          userId: user.id,
          reminderId: r.id,
          targetYear: next.targetBirthdayYear,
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
        updatedAt: new Date(updated.updatedAt).toISOString(),
      },
      mongoSync: { synced: true },
    });
  } catch (error) {
    handleMongoError(res, error, 'PUT /api/birthdays/:id');
  }
});

apiRouter.delete('/birthdays/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid birthday ID.' });
    return;
  }

  try {
    const user = req.user!;
    const [birthdaysCol, remindersCol, surprisesCol, cardsCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getSurprisesCollection(),
      getCardsCollection(),
    ]);

    const result = await birthdaysCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    await Promise.all([
      remindersCol.deleteMany({ birthdayId: id, userId: user.id }),
      surprisesCol.deleteMany({ birthdayId: id, userId: user.id }),
      cardsCol.updateMany({ birthdayId: id, userId: user.id }, { $set: { birthdayId: null } }),
    ]);

    res.json({ deletedId: id, mongoSync: { synced: true } });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/birthdays/:id');
  }
});

// 4. Reminders CRUD
apiRouter.get('/reminders', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const [remindersCol, birthdaysCol] = await Promise.all([
      getRemindersCollection(),
      getBirthdaysCollection(),
    ]);

    const [reminderRows, birthdayRows] = await Promise.all([
      remindersCol.find({ userId: user.id }).sort({ nextRunAt: 1 }).toArray(),
      birthdaysCol.find({ userId: user.id }).toArray(),
    ]);

    const bMap = new Map(birthdayRows.map((b) => [b.id, b]));
    res.json({
      reminders: reminderRows
        .filter((r) => bMap.has(r.birthdayId))
        .map((r) => toReminderDTO(r, bMap.get(r.birthdayId)!)),
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/reminders');
  }
});

apiRouter.post('/reminders', async (req: AuthRequest, res) => {
  const parsed = reminderInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const [birthdaysCol, remindersCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
    ]);

    const birthday = await birthdaysCol.findOne({ id: parsed.data.birthdayId, userId: user.id });
    if (!birthday) {
      res.status(404).json({ error: 'Birthday record not found.' });
      return;
    }

    const next = computeNextReminderUtc({
      birthMonth: birthday.birthMonth,
      birthDay: birthday.birthDay,
      daysBefore: parsed.data.daysBefore,
      notifyTime: parsed.data.notifyTime,
      timezone: parsed.data.timezone,
    });

    const id = await getNextSequenceId('reminders');
    const now = new Date();
    const doc: MongoReminderDocument = {
      id,
      userId: user.id,
      birthdayId: birthday.id,
      daysBefore: parsed.data.daysBefore,
      notifyTime: parsed.data.notifyTime,
      timezone: parsed.data.timezone,
      customMessage: parsed.data.customMessage ?? '',
      isPaused: parsed.data.isPaused ?? false,
      nextRunAt: next.nextRunAtUtc,
      lastSentYear: null,
      failedAttempts: 0,
      createdAt: now,
      updatedAt: now,
    };

    await remindersCol.insertOne(doc);
    res.status(201).json({ reminder: toReminderDTO(doc, birthday) });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/reminders');
  }
});

apiRouter.patch('/reminders/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid reminder ID.' });
    return;
  }

  const parsed = reminderUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const [remindersCol, birthdaysCol] = await Promise.all([
      getRemindersCollection(),
      getBirthdaysCollection(),
    ]);

    const existing = await remindersCol.findOne({ id, userId: user.id });
    if (!existing) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }

    const birthday = await birthdaysCol.findOne({ id: existing.birthdayId, userId: user.id });
    if (!birthday) {
      res.status(404).json({ error: 'Associated birthday record not found.' });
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
      timezone,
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
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }

    res.json({ reminder: toReminderDTO(updated, birthday) });
  } catch (error) {
    handleMongoError(res, error, 'PATCH /api/reminders/:id');
  }
});

apiRouter.delete('/reminders/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid reminder ID.' });
    return;
  }

  try {
    const user = req.user!;
    const remindersCol = await getRemindersCollection();
    const result = await remindersCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }

    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/reminders/:id');
  }
});

// 5. Real Web Push API subscription & device management
apiRouter.use('/push', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  next();
});

apiRouter.get('/push/vapid-public-key', async (_req, res) => {
  try {
    const keys = await getVapidKeys();
    res.json({ publicKey: keys.publicKey });
  } catch (error) {
    console.error('GET /api/push/vapid-public-key failed:', error);
    res.status(500).json({ error: 'Push notification service is unavailable right now.' });
  }
});

apiRouter.get('/push/subscriptions', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const pushCol = await getPushSubscriptionsCollection();
    const rows = await pushCol
      .find(
        { userId: user.id },
        {
          projection: {
            id: 1,
            deviceLabel: 1,
            userAgent: 1,
            isActive: 1,
            createdAt: 1,
            lastUsedAt: 1,
          },
        },
      )
      .sort({ createdAt: -1 })
      .toArray();

    res.json({
      subscriptions: rows.map((r) => ({
        id: r.id,
        deviceLabel: r.deviceLabel,
        userAgent: r.userAgent,
        isActive: r.isActive,
        createdAt: new Date(r.createdAt).toISOString(),
        lastUsedAt: r.lastUsedAt ? new Date(r.lastUsedAt).toISOString() : null,
      })),
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/push/subscriptions');
  }
});

apiRouter.post('/push/subscribe', async (req: AuthRequest, res) => {
  const parsed = pushSubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 250);
    const pushCol = await getPushSubscriptionsCollection();
    const existing = await pushCol.findOne(
      { endpoint: parsed.data.endpoint },
      { projection: { id: 1 } },
    );

    const id = existing?.id ?? (await getNextSequenceId('push_subscriptions'));
    const now = new Date();
    const saved = await pushCol.findOneAndUpdate(
      { endpoint: parsed.data.endpoint },
      {
        $set: {
          userId: user.id,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          deviceLabel: parsed.data.deviceLabel || 'Web Browser',
          userAgent: ua,
          isActive: true,
        },
        $setOnInsert: {
          id,
          endpoint: parsed.data.endpoint,
          createdAt: now,
          lastUsedAt: null,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );

    let endpointHost = 'unknown-host';
    try {
      endpointHost = new URL(parsed.data.endpoint).hostname;
    } catch {
      endpointHost = 'invalid-endpoint';
    }
    console.log(
      `[push] Subscription ${existing ? 'updated' : 'saved'} id=${saved!.id} userId=${user.id} device="${saved!.deviceLabel}" host=${endpointHost}`,
    );

    res.status(201).json({
      subscription: {
        id: saved!.id,
        deviceLabel: saved!.deviceLabel,
        userAgent: saved!.userAgent,
        isActive: saved!.isActive,
        createdAt: new Date(saved!.createdAt).toISOString(),
        lastUsedAt: saved!.lastUsedAt ? new Date(saved!.lastUsedAt).toISOString() : null,
      },
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/push/subscribe');
  }
});

apiRouter.delete('/push/subscriptions/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid device ID.' });
    return;
  }

  try {
    const user = req.user!;
    const pushCol = await getPushSubscriptionsCollection();
    const result = await pushCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }

    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/push/subscriptions/:id');
  }
});

apiRouter.post('/push/unsubscribe', async (req: AuthRequest, res) => {
  const parsed = pushUnsubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const pushCol = await getPushSubscriptionsCollection();
    const result = await pushCol.deleteOne({
      endpoint: parsed.data.endpoint,
      userId: user.id,
    });
    res.json({ unsubscribed: result.deletedCount > 0 });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/push/unsubscribe');
  }
});

apiRouter.post('/push/test', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const title = 'Birthday Buddy test notification';
    const body =
      'Your browser push notifications are connected and ready for upcoming birthdays.';
    const tag = `test-${crypto.randomUUID()}`;

    const dispatch = await sendPushToUser(user.id, {
      title,
      body,
      tag,
      url: '/?view=notifications',
    });

    const status = dispatch.deliveredCount > 0 ? 'test' : 'failed';
    const errorMessage =
      dispatch.deliveredCount > 0
        ? dispatch.errors.join(' | ')
        : dispatch.errors.join(' | ') || 'No active push devices registered.';

    const logsCol = await getNotificationLogsCollection();
    const logId = await getNextSequenceId('notification_logs');
    await logsCol.insertOne({
      id: logId,
      userId: user.id,
      birthdayId: null,
      reminderId: null,
      cardId: null,
      surpriseId: null,
      recipient: null,
      targetYear: new Date().getUTCFullYear(),
      channel: 'web_push',
      title,
      body,
      status,
      attempts: 1,
      errorMessage,
      dedupeKey: tag,
      sentAt: new Date(),
    });

    if (dispatch.deliveredCount === 0) {
      res.status(400).json({ error: errorMessage, result: dispatch });
      return;
    }

    res.json({
      message: `Delivered to ${dispatch.deliveredCount} registered device${dispatch.deliveredCount === 1 ? '' : 's'}.`,
      result: dispatch,
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/push/test');
  }
});

// 6. Geocoding proxy
apiRouter.post('/maps/geocode', geocodeRateLimiter, async (req: AuthRequest, res) => {
  const parsed = geocodeQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const quota = await consumeDailyQuota(user.id, 'geocode');
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily location lookup limit (${quota.limit}) reached. Please try again tomorrow.`,
      });
      return;
    }

    if (typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number') {
      const outcome = await reverseGeocodeCoords(parsed.data.lat, parsed.data.lng);
      if (outcome.configMissing) {
        res.status(503).json({ error: outcome.error });
        return;
      }
      if (outcome.quotaExceeded) {
        res.status(429).json({ error: outcome.error, status: 'RESOURCE_EXHAUSTED' });
        return;
      }
      if (!outcome.result) {
        res.status(404).json({ error: outcome.error || 'No address found for coordinates.' });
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
        res.status(429).json({ error: outcome.error, status: 'RESOURCE_EXHAUSTED' });
        return;
      }
      if (!outcome.result) {
        res.status(404).json({ error: outcome.error || 'Address not found.' });
        return;
      }
      res.json({ address: outcome.result });
      return;
    }

    res.status(400).json({ error: 'Provide either coordinates (lat/lng) or an address.' });
  } catch (error) {
    console.error('POST /api/maps/geocode failed:', error);
    res.status(500).json({ error: 'Unable to geocode location.' });
  }
});

// 7. Digital Birthday Cards CRUD & Delivery
apiRouter.get('/cards', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const baseUrl = getBaseUrl(req);
    const [cardsCol, birthdaysCol] = await Promise.all([
      getCardsCollection(),
      getBirthdaysCollection(),
    ]);

    const [cards, birthdays] = await Promise.all([
      cardsCol.find({ userId: user.id }).sort({ updatedAt: -1 }).toArray(),
      birthdaysCol.find({ userId: user.id }, { projection: { id: 1, personName: 1 } }).toArray(),
    ]);

    const nameMap = new Map(birthdays.map((b) => [b.id, b.personName]));
    res.json({
      cards: cards.map((c) => toCardDTO(c, baseUrl, c.birthdayId ? nameMap.get(c.birthdayId) ?? null : null)),
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/cards');
  }
});

apiRouter.post('/cards', cardUploadRateLimiter, cardJsonParser, async (req: AuthRequest, res) => {
  const parsed = cardInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const [cardsCol, birthdaysCol] = await Promise.all([
      getCardsCollection(),
      getBirthdaysCollection(),
    ]);

    if (hasUploadedCardPhoto(parsed.data)) {
      const photoQuota = await consumeDailyQuota(user.id, 'card_photo');
      if (!photoQuota.allowed) {
        res.status(429).json({
          error: `Daily card photo upload limit (${photoQuota.limit}) reached. Please try again tomorrow.`,
        });
        return;
      }
      const existingPhotoCards = await cardsCol.countDocuments({
        userId: user.id,
        photoDataUrl: { $ne: null },
      });
      if (existingPhotoCards >= MAX_SAVED_PHOTO_CARDS_PER_USER) {
        res.status(429).json({
          error: `You can store up to ${MAX_SAVED_PHOTO_CARDS_PER_USER} saved cards with uploaded photos. Delete an older photo card to upload a new one.`,
        });
        return;
      }
    }

    let personName: string | null = null;
    if (parsed.data.birthdayId) {
      const b = await birthdaysCol.findOne(
        { id: parsed.data.birthdayId, userId: user.id },
        { projection: { id: 1, personName: 1 } },
      );
      if (!b) {
        res.status(404).json({ error: 'Selected birthday record not found.' });
        return;
      }
      personName = b.personName;
    }

    const shareToken = crypto.randomBytes(16).toString('hex');
    const id = await getNextSequenceId('birthday_cards');
    const now = new Date();
    const doc: MongoBirthdayCardDocument = {
      id,
      userId: user.id,
      birthdayId: parsed.data.birthdayId ?? null,
      title: parsed.data.title,
      category: parsed.data.category,
      templateId: parsed.data.templateId,
      recipientName: parsed.data.recipientName,
      senderName: parsed.data.senderName ?? '',
      message: parsed.data.message,
      bgColor: parsed.data.bgColor,
      accentColor: parsed.data.accentColor,
      textColor: parsed.data.textColor,
      fontFamily: parsed.data.fontFamily,
      decorationsJson: serializeDecorationsJson(
        parsed.data.decorations ?? [],
        (parsed.data.scene as CardScene | null | undefined) ?? null,
      ),
      photoDataUrl: parsed.data.photoDataUrl ?? null,
      shareToken,
      createdAt: now,
      updatedAt: now,
    };

    await cardsCol.insertOne(doc);
    res.status(201).json({ card: toCardDTO(doc, getBaseUrl(req), personName) });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/cards');
  }
});

apiRouter.put(
  '/cards/:id',
  cardUploadRateLimiter,
  cardJsonParser,
  async (req: AuthRequest, res) => {
    const id = parseId(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid card ID.' });
      return;
    }

    const parsed = cardInputSchema.safeParse(req.body);
    if (!parsed.success) {
      handleZodError(res, parsed.error);
      return;
    }

    try {
      const user = req.user!;
      if (hasUploadedCardPhoto(parsed.data)) {
        const photoQuota = await consumeDailyQuota(user.id, 'card_photo');
        if (!photoQuota.allowed) {
          res.status(429).json({
            error: `Daily card photo upload limit (${photoQuota.limit}) reached. Please try again tomorrow.`,
          });
          return;
        }
      }

      const [cardsCol, birthdaysCol] = await Promise.all([
        getCardsCollection(),
        getBirthdaysCollection(),
      ]);

      let personName: string | null = null;
      if (parsed.data.birthdayId) {
        const b = await birthdaysCol.findOne(
          { id: parsed.data.birthdayId, userId: user.id },
          { projection: { id: 1, personName: 1 } },
        );
        if (!b) {
          res.status(404).json({ error: 'Selected birthday record not found.' });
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
            senderName: parsed.data.senderName ?? '',
            message: parsed.data.message,
            bgColor: parsed.data.bgColor,
            accentColor: parsed.data.accentColor,
            textColor: parsed.data.textColor,
            fontFamily: parsed.data.fontFamily,
            decorationsJson: serializeDecorationsJson(
              parsed.data.decorations ?? [],
              (parsed.data.scene as CardScene | null | undefined) ?? null,
            ),
            photoDataUrl: parsed.data.photoDataUrl ?? null,
            updatedAt: new Date(),
          },
        },
        { returnDocument: 'after' },
      );

      if (!updated) {
        res.status(404).json({ error: 'Birthday card not found.' });
        return;
      }

      res.json({ card: toCardDTO(updated, getBaseUrl(req), personName) });
    } catch (error) {
      handleMongoError(res, error, 'PUT /api/cards/:id');
    }
  },
);

apiRouter.delete('/cards/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid card ID.' });
    return;
  }

  try {
    const user = req.user!;
    const [cardsCol, surprisesCol] = await Promise.all([
      getCardsCollection(),
      getSurprisesCollection(),
    ]);
    const result = await cardsCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Birthday card not found.' });
      return;
    }

    await surprisesCol.updateMany({ cardId: id, userId: user.id }, { $set: { cardId: null } });
    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/cards/:id');
  }
});

apiRouter.post('/cards/:id/whatsapp-link', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid card ID.' });
    return;
  }

  const parsed = cardWhatsappLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const [cardsCol, logsCol] = await Promise.all([
      getCardsCollection(),
      getNotificationLogsCollection(),
    ]);

    const card = await cardsCol.findOne({ id, userId: user.id });
    if (!card) {
      res.status(404).json({ error: 'Birthday card not found.' });
      return;
    }

    const baseUrl = getBaseUrl(req);
    const shareUrl = baseUrl ? `${baseUrl}/card/${card.shareToken}` : null;
    const messageText = parsed.data.messageOverride || card.message;
    const whatsappUrl = buildWhatsAppShareUrl({
      phone: parsed.data.phone ?? null,
      message: messageText,
      cardUrl: shareUrl,
    });

    const logId = await getNextSequenceId('notification_logs');
    await logsCol.insertOne({
      id: logId,
      userId: user.id,
      birthdayId: card.birthdayId,
      reminderId: null,
      cardId: card.id,
      surpriseId: null,
      recipient: parsed.data.phone ?? null,
      targetYear: new Date().getUTCFullYear(),
      channel: 'whatsapp_share_link',
      title: `WhatsApp link prepared for ${card.recipientName}`,
      body: messageText,
      status: 'opened',
      attempts: 1,
      errorMessage: '',
      dedupeKey: `wa-link-${card.id}-${crypto.randomUUID()}`,
      sentAt: new Date(),
    });

    res.json({
      whatsappUrl,
      shareUrl,
      note: 'WhatsApp share link ready. Opening WhatsApp does not confirm delivery—press Send inside WhatsApp.',
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/cards/:id/whatsapp-link');
  }
});

// 8. Scheduled Birthday Surprises CRUD
apiRouter.get('/surprises', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const [surprisesCol, birthdaysCol, cardsCol] = await Promise.all([
      getSurprisesCollection(),
      getBirthdaysCollection(),
      getCardsCollection(),
    ]);

    const [surprises, birthdays, cards] = await Promise.all([
      surprisesCol.find({ userId: user.id }).sort({ scheduledFor: 1 }).toArray(),
      birthdaysCol.find({ userId: user.id }, { projection: { id: 1, personName: 1 } }).toArray(),
      cardsCol.find({ userId: user.id }, { projection: { id: 1, title: 1 } }).toArray(),
    ]);

    const bMap = new Map(birthdays.map((b) => [b.id, b.personName]));
    const cMap = new Map(cards.map((c) => [c.id, c.title]));

    res.json({
      surprises: surprises
        .filter((s) => bMap.has(s.birthdayId))
        .map((s) => toSurpriseDTO(s, bMap.get(s.birthdayId), s.cardId ? cMap.get(s.cardId) ?? null : null)),
    });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/surprises');
  }
});

apiRouter.post('/surprises', async (req: AuthRequest, res) => {
  const parsed = surpriseInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const [birthdaysCol, cardsCol, surprisesCol] = await Promise.all([
      getBirthdaysCollection(),
      getCardsCollection(),
      getSurprisesCollection(),
    ]);

    const birthday = await birthdaysCol.findOne({ id: parsed.data.birthdayId, userId: user.id });
    if (!birthday) {
      res.status(404).json({ error: 'Birthday record not found.' });
      return;
    }

    let cardTitle: string | null = null;
    if (parsed.data.cardId) {
      const card = await cardsCol.findOne(
        { id: parsed.data.cardId, userId: user.id },
        { projection: { id: 1, title: 1 } },
      );
      if (!card) {
        res.status(404).json({ error: 'Selected birthday card not found.' });
        return;
      }
      cardTitle = card.title;
    }

    const scheduledDate = new Date(parsed.data.scheduledFor);
    if (scheduledDate.getTime() <= Date.now() - 60_000) {
      res.status(400).json({ error: 'Pick a future date and time for this surprise.' });
      return;
    }

    const id = await getNextSequenceId('scheduled_surprises');
    const now = new Date();
    const stableKey = buildSurpriseDedupeKey(id, scheduledDate.toISOString());
    const addressSnapshot = formatRecipientAddressLine(birthday) || null;

    const doc: MongoScheduledSurpriseDocument = {
      id,
      userId: user.id,
      birthdayId: birthday.id,
      cardId: parsed.data.cardId ?? null,
      surpriseType: parsed.data.surpriseType,
      title: parsed.data.title,
      message: parsed.data.message ?? '',
      recipientWhatsapp: parsed.data.recipientWhatsapp ?? birthday.whatsappNumber ?? null,
      whatsappConsent: parsed.data.whatsappConsent ?? false,
      deliveryAddressSnapshot: addressSnapshot,
      scheduledFor: scheduledDate,
      timezone: parsed.data.timezone,
      status: 'scheduled',
      attempts: 0,
      maxAttempts: 3,
      errorMessage: '',
      dedupeKey: stableKey,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await surprisesCol.insertOne(doc);
    res.status(201).json({ surprise: toSurpriseDTO(doc, birthday.personName, cardTitle) });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/surprises');
  }
});

apiRouter.patch('/surprises/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid surprise ID.' });
    return;
  }

  const parsed = surpriseStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const surprisesCol = await getSurprisesCollection();
    const updated = await surprisesCol.findOneAndUpdate(
      { id, userId: user.id },
      { $set: { status: parsed.data.status, updatedAt: new Date() } },
      { returnDocument: 'after' },
    );

    if (!updated) {
      res.status(404).json({ error: 'Scheduled surprise not found.' });
      return;
    }

    res.json({ surprise: toSurpriseDTO(updated) });
  } catch (error) {
    handleMongoError(res, error, 'PATCH /api/surprises/:id');
  }
});

apiRouter.delete('/surprises/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid surprise ID.' });
    return;
  }

  try {
    const user = req.user!;
    const surprisesCol = await getSurprisesCollection();
    const result = await surprisesCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Scheduled surprise not found.' });
      return;
    }

    res.json({ deletedId: id });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/surprises/:id');
  }
});

// 9. Unified Notification, WhatsApp & Surprise Delivery History
apiRouter.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const channelFilter =
      typeof req.query['channel'] === 'string' ? req.query['channel'].trim() : '';

    const query: Record<string, unknown> = { userId: user.id };
    if (channelFilter && channelFilter !== 'all') {
      query['channel'] = channelFilter;
    }

    const [logsCol, birthdaysCol] = await Promise.all([
      getNotificationLogsCollection(),
      getBirthdaysCollection(),
    ]);

    const [logRows, birthdays] = await Promise.all([
      logsCol.find(query).sort({ sentAt: -1 }).limit(150).toArray(),
      birthdaysCol.find({ userId: user.id }, { projection: { id: 1, personName: 1 } }).toArray(),
    ]);

    const nameMap = new Map(birthdays.map((b) => [b.id, b.personName]));
    const logs: NotificationLogDTO[] = logRows.map((log) => ({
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
      status: log.status as NotificationLogDTO['status'],
      attempts: log.attempts,
      errorMessage: log.errorMessage || '',
      sentAt: new Date(log.sentAt).toISOString(),
    }));

    res.json({ notifications: logs });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/notifications');
  }
});

// 10. Optional Gemini AI Birthday Wish Generator
apiRouter.post('/ai/wishes', aiRateLimiter, async (req: AuthRequest, res) => {
  const parsed = wishRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  if (!isAiConfigured()) {
    res.status(503).json({
      error:
        'AI wish generation is unavailable right now because GEMINI_API_KEY is not configured. All birthday reminders still work normally.',
    });
    return;
  }

  try {
    const user = req.user!;
    const quota = await consumeDailyQuota(user.id, 'gemini');
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily AI wish limit (${quota.limit}) reached. Please try again tomorrow.`,
      });
      return;
    }

    const wishes = await generateBirthdayWishes({
      personName: parsed.data.personName,
      relationship: parsed.data.relationship,
      tone: parsed.data.tone,
      language: parsed.data.language,
      notes: parsed.data.notes,
      turningAge: parsed.data.turningAge ?? null,
    });
    res.json({ wishes });
  } catch (error) {
    console.error('POST /api/ai/wishes failed:', error);
    res.status(502).json({
      error: 'Unable to generate birthday wishes right now. Please try again shortly.',
    });
  }
});

// 11. Unified Entries CRUD (/api/entries reads/writes the exact same MongoDB birthdays collection)
apiRouter.get('/entries', async (req: AuthRequest, res) => {
  try {
    const user = req.user!;
    const sortParam = req.query['sort'];
    const birthdaysCol = await getBirthdaysCollection();
    const docs = await birthdaysCol.find({ userId: user.id }).limit(500).toArray();
    const entries = docs.map(toMongoEntryDTOFromBirthday);
    if (sortParam === 'dateOfBirth') {
      entries.sort((a, b) => a.dateOfBirth.localeCompare(b.dateOfBirth));
    } else {
      entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    res.json({ entries });
  } catch (error) {
    handleMongoError(res, error, 'GET /api/entries');
  }
});

apiRouter.post('/entries', async (req: AuthRequest, res) => {
  const parsed = entryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
    const { birthYear, birthMonth, birthDay } = parseEntryDob(parsed.data.dateOfBirth);
    const birthdaysCol = await getBirthdaysCollection();
    const id = await getNextSequenceId('birthdays');
    const now = new Date();

    const doc: MongoBirthdayDocument = {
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
      updatedAt: now,
    };

    await birthdaysCol.insertOne(doc);
    res.status(201).json({ entry: toMongoEntryDTOFromBirthday(doc) });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/entries');
  }
});

apiRouter.put('/entries/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid entry ID format.' });
    return;
  }

  const parsed = entryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.user!;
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
          updatedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      res.status(404).json({ error: 'Entry not found.' });
      return;
    }

    res.json({ entry: toMongoEntryDTOFromBirthday(updated) });
  } catch (error) {
    handleMongoError(res, error, 'PUT /api/entries/:id');
  }
});

apiRouter.delete('/entries/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid entry ID format.' });
    return;
  }

  try {
    const user = req.user!;
    const [birthdaysCol, remindersCol, surprisesCol, cardsCol] = await Promise.all([
      getBirthdaysCollection(),
      getRemindersCollection(),
      getSurprisesCollection(),
      getCardsCollection(),
    ]);

    const result = await birthdaysCol.deleteOne({ id, userId: user.id });
    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Entry not found.' });
      return;
    }

    await Promise.all([
      remindersCol.deleteMany({ birthdayId: id, userId: user.id }),
      surprisesCol.deleteMany({ birthdayId: id, userId: user.id }),
      cardsCol.updateMany({ birthdayId: id, userId: user.id }, { $set: { birthdayId: null } }),
    ]);

    res.json({ deleted: true, id: String(id) });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/entries/:id');
  }
});
