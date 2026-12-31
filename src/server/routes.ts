import { Router, type Response } from 'express';
import { and, asc, desc, eq, ilike, or } from 'drizzle-orm';
import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import {
  birthdayCards,
  birthdays,
  notificationLogs,
  pushSubscriptions,
  reminders,
  scheduledSurprises,
} from '../db/schema.ts';
import { getOrCreateUser, updateUserPreferences } from '../db/users.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  getEntriesCollection,
  isMongoConfigured,
  MongoConfigError,
  parseMongoObjectId,
  type MongoEntryDocument,
} from './db/mongo.ts';
import {
  computeBirthdayDetails,
  computeNextReminderUtc,
  normalizeTimezone,
} from './services/birthdayMath.ts';
import { getVapidKeys, sendPushToUser } from './services/pushService.ts';
import { generateBirthdayWishes, isAiConfigured } from './services/aiService.ts';
import { getEmailConfigStatus } from './services/emailService.ts';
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
  birthdayInputSchema,
  cardInputSchema,
  cardWhatsappLinkSchema,
  entryInputSchema,
  geocodeQuerySchema,
  preferencesSchema,
  pushSubscribeSchema,
  reminderInputSchema,
  reminderUpdateSchema,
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

function parseId(raw: string | string[] | undefined): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

async function resolveUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const name = typeof req.user!.name === 'string' ? req.user!.name : '';
  return getOrCreateUser(uid, email, name);
}

function getBaseUrl(req?: { headers?: Record<string, string | string[] | undefined>; protocol?: string }): string {
  const configured = (process.env.APP_URL || '').replace(/\/$/, '');
  if (configured) return configured;
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  const hostStr = Array.isArray(host) ? host[0] : host;
  if (!hostStr) return '';
  const protoHeader = req?.headers?.['x-forwarded-proto'];
  const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader) || req?.protocol || 'https';
  return `${proto}://${hostStr}`;
}

function toBirthdayBaseFields(b: typeof birthdays.$inferSelect) {
  return {
    id: b.id,
    personName: b.personName,
    birthMonth: b.birthMonth,
    birthDay: b.birthDay,
    birthYear: b.birthYear,
    relationship: b.relationship,
    notes: b.notes,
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
  r: typeof reminders.$inferSelect,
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
    customMessage: r.customMessage,
    isPaused: r.isPaused,
    nextRunAt: r.nextRunAt ? r.nextRunAt.toISOString() : null,
    lastSentYear: r.lastSentYear,
    failedAttempts: r.failedAttempts,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function toCardDTO(
  c: typeof birthdayCards.$inferSelect,
  baseUrl: string,
  personName?: string | null,
): BirthdayCardDTO {
  const { decorations, scene } = parseDecorationsJson(c.decorationsJson);

  return {
    id: c.id,
    birthdayId: c.birthdayId,
    personName: personName ?? null,
    title: c.title,
    category: c.category as CardCategory,
    templateId: c.templateId,
    recipientName: c.recipientName,
    senderName: c.senderName,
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
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function toSurpriseDTO(
  s: typeof scheduledSurprises.$inferSelect,
  personName?: string,
  cardTitle?: string | null,
): ScheduledSurpriseDTO {
  return {
    id: s.id,
    birthdayId: s.birthdayId,
    personName,
    cardId: s.cardId,
    cardTitle: cardTitle ?? null,
    surpriseType: s.surpriseType as SurpriseType,
    title: s.title,
    message: s.message,
    recipientWhatsapp: s.recipientWhatsapp ?? null,
    whatsappConsent: s.whatsappConsent,
    deliveryAddressSnapshot: s.deliveryAddressSnapshot ?? null,
    scheduledFor: s.scheduledFor.toISOString(),
    timezone: s.timezone,
    status: s.status as ScheduledSurpriseDTO['status'],
    attempts: s.attempts,
    maxAttempts: s.maxAttempts,
    errorMessage: s.errorMessage,
    sentAt: s.sentAt ? s.sentAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

function handleZodError(
  res: Response,
  error: { issues?: Array<{ message: string; path: PropertyKey[] }> },
) {
  const first = error.issues?.[0]?.message ?? 'Invalid input provided.';
  res.status(400).json({ error: first, issues: error.issues ?? [] });
}

// Public non-sensitive capability check (returns no secrets)
apiRouter.get('/ai/status', (_req, res) => {
  res.json({ available: isAiConfigured() });
});

apiRouter.get('/integrations/status', (_req, res) => {
  const email = getEmailConfigStatus();
  const payload: IntegrationStatus = {
    aiAvailable: isAiConfigured(),
    emailConfigured: email.configured,
    emailProvider: email.provider,
    mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY),
    reverseGeocodeConfigured: isServerReverseGeocodeConfigured(),
    mongoConfigured: isMongoConfigured(),
  };
  res.json(payload);
});

// Public read-only shared birthday card view (unauthenticated recipients)
apiRouter.get('/cards/public/:shareToken', async (req, res) => {
  const token = typeof req.params['shareToken'] === 'string' ? req.params['shareToken'].trim() : '';
  if (!/^[a-f0-9]{24,64}$/.test(token)) {
    res.status(400).json({ error: 'Invalid birthday card link.' });
    return;
  }

  try {
    const [card] = await db
      .select()
      .from(birthdayCards)
      .where(eq(birthdayCards.shareToken, token))
      .limit(1);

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
        createdAt: card.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('GET /api/cards/public/:shareToken failed:', error);
    res.status(500).json({ error: 'Unable to load this birthday card.' });
  }
});

// All remaining routes require a verified Firebase ID token
apiRouter.use(requireAuth);

// 1. Account profile & preferences
apiRouter.get('/me', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    res.json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        defaultTimezone: user.defaultTimezone,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('GET /api/me failed:', error);
    res.status(500).json({ error: 'Unable to load account profile.' });
  }
});

apiRouter.patch('/me', async (req: AuthRequest, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = await resolveUser(req);
    const updated = await updateUserPreferences(user.id, parsed.data);
    res.json({
      user: {
        id: updated.id,
        email: updated.email,
        displayName: updated.displayName,
        defaultTimezone: updated.defaultTimezone,
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('PATCH /api/me failed:', error);
    res.status(500).json({ error: 'Unable to save account preferences.' });
  }
});

// 2. Dashboard summary & upcoming birthdays
apiRouter.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const queryTz = typeof req.query['tz'] === 'string' ? req.query['tz'] : undefined;
    const tz = normalizeTimezone(queryTz || user.defaultTimezone);

    const [birthdayRows, reminderRows, subRows, logRows, cardRows, surpriseRows] =
      await Promise.all([
        db.select().from(birthdays).where(eq(birthdays.userId, user.id)),
        db.select().from(reminders).where(eq(reminders.userId, user.id)),
        db
          .select()
          .from(pushSubscriptions)
          .where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.isActive, true))),
        db
          .select({ status: notificationLogs.status })
          .from(notificationLogs)
          .where(eq(notificationLogs.userId, user.id)),
        db
          .select({ id: birthdayCards.id })
          .from(birthdayCards)
          .where(eq(birthdayCards.userId, user.id)),
        db
          .select({ status: scheduledSurprises.status })
          .from(scheduledSurprises)
          .where(eq(scheduledSurprises.userId, user.id)),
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
          createdAt: b.createdAt.toISOString(),
          updatedAt: b.updatedAt.toISOString(),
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
      activeDevices: subRows.length,
      sentNotifications: logRows.filter((l) => l.status === 'sent' || l.status === 'test').length,
      failedNotifications: logRows.filter((l) => l.status === 'failed').length,
      savedCards: cardRows.length,
      scheduledSurprises: surpriseRows.filter((s) => s.status === 'scheduled').length,
    };

    res.json({
      stats,
      todays: enriched.filter((b) => b.isToday),
      upcoming: enriched.slice(0, 8),
      aiAvailable: isAiConfigured(),
    });
  } catch (error) {
    console.error('GET /api/dashboard failed:', error);
    res.status(500).json({ error: 'Unable to load dashboard summary.' });
  }
});

// 3. Birthdays CRUD (including private optional recipient contact & delivery address)
apiRouter.get('/birthdays', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const tz = normalizeTimezone(
      (typeof req.query['tz'] === 'string' ? req.query['tz'] : undefined) || user.defaultTimezone,
    );
    const search = typeof req.query['search'] === 'string' ? req.query['search'].trim() : '';
    const relationship =
      typeof req.query['relationship'] === 'string' ? req.query['relationship'].trim() : '';
    const filter = typeof req.query['filter'] === 'string' ? req.query['filter'].trim() : 'all';

    const conditions = [eq(birthdays.userId, user.id)];
    if (search) {
      conditions.push(
        or(
          ilike(birthdays.personName, `%${search}%`),
          ilike(birthdays.relationship, `%${search}%`),
          ilike(birthdays.notes, `%${search}%`),
          ilike(birthdays.city, `%${search}%`),
        )!,
      );
    }
    if (relationship && relationship !== 'All') {
      conditions.push(eq(birthdays.relationship, relationship));
    }

    const [birthdayRows, reminderRows] = await Promise.all([
      db
        .select()
        .from(birthdays)
        .where(and(...conditions)),
      db
        .select()
        .from(reminders)
        .where(eq(reminders.userId, user.id))
        .orderBy(asc(reminders.daysBefore)),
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
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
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
    console.error('GET /api/birthdays failed:', error);
    res.status(500).json({ error: 'Unable to load birthdays.' });
  }
});

apiRouter.get('/birthdays/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid birthday ID.' });
    return;
  }

  try {
    const user = await resolveUser(req);
    const tz = normalizeTimezone(user.defaultTimezone);
    const [b] = await db
      .select()
      .from(birthdays)
      .where(and(eq(birthdays.id, id), eq(birthdays.userId, user.id)))
      .limit(1);

    if (!b) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    const bReminders = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.birthdayId, b.id), eq(reminders.userId, user.id)))
      .orderBy(asc(reminders.daysBefore));

    const computed = computeBirthdayDetails(b.birthMonth, b.birthDay, b.birthYear, tz);
    res.json({
      birthday: {
        ...toBirthdayBaseFields(b),
        ...computed,
        reminderCount: bReminders.length,
        activeReminderCount: bReminders.filter((r) => !r.isPaused).length,
        reminders: bReminders.map((r) => toReminderDTO(r, b)),
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('GET /api/birthdays/:id failed:', error);
    res.status(500).json({ error: 'Unable to load birthday details.' });
  }
});

apiRouter.post('/birthdays', async (req: AuthRequest, res) => {
  const parsed = birthdayInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = await resolveUser(req);
    const birthYear =
      parsed.data.birthYear === '' || parsed.data.birthYear === undefined
        ? null
        : parsed.data.birthYear;

    const [created] = await db
      .insert(birthdays)
      .values({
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
      })
      .returning();

    const tz = normalizeTimezone(user.defaultTimezone);
    const computed = computeBirthdayDetails(
      created.birthMonth,
      created.birthDay,
      created.birthYear,
      tz,
    );
    res.status(201).json({
      birthday: {
        ...toBirthdayBaseFields(created),
        ...computed,
        reminderCount: 0,
        activeReminderCount: 0,
        reminders: [],
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/birthdays failed:', error);
    res.status(500).json({ error: 'Unable to save birthday.' });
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
    const user = await resolveUser(req);
    const birthYear =
      parsed.data.birthYear === '' || parsed.data.birthYear === undefined
        ? null
        : parsed.data.birthYear;

    const [updated] = await db
      .update(birthdays)
      .set({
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
      })
      .where(and(eq(birthdays.id, id), eq(birthdays.userId, user.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    const attachedReminders = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.birthdayId, updated.id), eq(reminders.userId, user.id)));

    for (const r of attachedReminders) {
      const next = computeNextReminderUtc({
        birthMonth: updated.birthMonth,
        birthDay: updated.birthDay,
        daysBefore: r.daysBefore,
        notifyTime: r.notifyTime,
        timezone: r.timezone,
      });
      await db
        .update(reminders)
        .set({ nextRunAt: next.nextRunAtUtc, updatedAt: new Date() })
        .where(eq(reminders.id, r.id));
    }

    const tz = normalizeTimezone(user.defaultTimezone);
    const computed = computeBirthdayDetails(
      updated.birthMonth,
      updated.birthDay,
      updated.birthYear,
      tz,
    );
    res.json({
      birthday: {
        ...toBirthdayBaseFields(updated),
        ...computed,
        reminderCount: attachedReminders.length,
        activeReminderCount: attachedReminders.filter((r) => !r.isPaused).length,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('PUT /api/birthdays/:id failed:', error);
    res.status(500).json({ error: 'Unable to update birthday.' });
  }
});

apiRouter.delete('/birthdays/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid birthday ID.' });
    return;
  }

  try {
    const user = await resolveUser(req);
    const [deleted] = await db
      .delete(birthdays)
      .where(and(eq(birthdays.id, id), eq(birthdays.userId, user.id)))
      .returning({ id: birthdays.id });

    if (!deleted) {
      res.status(404).json({ error: 'Birthday not found.' });
      return;
    }

    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/birthdays/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete birthday.' });
  }
});

// 4. Reminders CRUD
apiRouter.get('/reminders', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const rows = await db
      .select({
        reminder: reminders,
        birthday: {
          personName: birthdays.personName,
          relationship: birthdays.relationship,
          birthMonth: birthdays.birthMonth,
          birthDay: birthdays.birthDay,
        },
      })
      .from(reminders)
      .innerJoin(birthdays, eq(reminders.birthdayId, birthdays.id))
      .where(eq(reminders.userId, user.id))
      .orderBy(asc(reminders.nextRunAt));

    res.json({
      reminders: rows.map((row) => toReminderDTO(row.reminder, row.birthday)),
    });
  } catch (error) {
    console.error('GET /api/reminders failed:', error);
    res.status(500).json({ error: 'Unable to load reminders.' });
  }
});

apiRouter.post('/reminders', async (req: AuthRequest, res) => {
  const parsed = reminderInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = await resolveUser(req);
    const [birthday] = await db
      .select()
      .from(birthdays)
      .where(and(eq(birthdays.id, parsed.data.birthdayId), eq(birthdays.userId, user.id)))
      .limit(1);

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

    const [created] = await db
      .insert(reminders)
      .values({
        userId: user.id,
        birthdayId: birthday.id,
        daysBefore: parsed.data.daysBefore,
        notifyTime: parsed.data.notifyTime,
        timezone: parsed.data.timezone,
        customMessage: parsed.data.customMessage ?? '',
        isPaused: parsed.data.isPaused ?? false,
        nextRunAt: next.nextRunAtUtc,
        failedAttempts: 0,
      })
      .returning();

    res.status(201).json({ reminder: toReminderDTO(created, birthday) });
  } catch (error) {
    console.error('POST /api/reminders failed:', error);
    res.status(500).json({ error: 'Unable to create reminder.' });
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
    const user = await resolveUser(req);
    const [existing] = await db
      .select({ reminder: reminders, birthday: birthdays })
      .from(reminders)
      .innerJoin(birthdays, eq(reminders.birthdayId, birthdays.id))
      .where(and(eq(reminders.id, id), eq(reminders.userId, user.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }

    const daysBefore = parsed.data.daysBefore ?? existing.reminder.daysBefore;
    const notifyTime = parsed.data.notifyTime ?? existing.reminder.notifyTime;
    const timezone = parsed.data.timezone ?? existing.reminder.timezone;
    const customMessage = parsed.data.customMessage ?? existing.reminder.customMessage;
    const isPaused = parsed.data.isPaused ?? existing.reminder.isPaused;

    const next = computeNextReminderUtc({
      birthMonth: existing.birthday.birthMonth,
      birthDay: existing.birthday.birthDay,
      daysBefore,
      notifyTime,
      timezone,
    });

    const [updated] = await db
      .update(reminders)
      .set({
        daysBefore,
        notifyTime,
        timezone,
        customMessage,
        isPaused,
        nextRunAt: next.nextRunAtUtc,
        failedAttempts: isPaused ? existing.reminder.failedAttempts : 0,
        updatedAt: new Date(),
      })
      .where(and(eq(reminders.id, id), eq(reminders.userId, user.id)))
      .returning();

    res.json({ reminder: toReminderDTO(updated, existing.birthday) });
  } catch (error) {
    console.error('PATCH /api/reminders/:id failed:', error);
    res.status(500).json({ error: 'Unable to update reminder.' });
  }
});

apiRouter.delete('/reminders/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid reminder ID.' });
    return;
  }

  try {
    const user = await resolveUser(req);
    const [deleted] = await db
      .delete(reminders)
      .where(and(eq(reminders.id, id), eq(reminders.userId, user.id)))
      .returning({ id: reminders.id });

    if (!deleted) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }

    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/reminders/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete reminder.' });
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
    const user = await resolveUser(req);
    const rows = await db
      .select({
        id: pushSubscriptions.id,
        deviceLabel: pushSubscriptions.deviceLabel,
        userAgent: pushSubscriptions.userAgent,
        isActive: pushSubscriptions.isActive,
        createdAt: pushSubscriptions.createdAt,
        lastUsedAt: pushSubscriptions.lastUsedAt,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, user.id))
      .orderBy(desc(pushSubscriptions.createdAt));

    res.json({
      subscriptions: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
      })),
    });
  } catch (error) {
    console.error('GET /api/push/subscriptions failed:', error);
    res.status(500).json({ error: 'Unable to load registered devices.' });
  }
});

apiRouter.post('/push/subscribe', async (req: AuthRequest, res) => {
  const parsed = pushSubscribeSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = await resolveUser(req);
    const ua = String(req.headers['user-agent'] ?? '').slice(0, 250);

    const [saved] = await db
      .insert(pushSubscriptions)
      .values({
        userId: user.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        deviceLabel: parsed.data.deviceLabel || 'Web Browser',
        userAgent: ua,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId: user.id,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          deviceLabel: parsed.data.deviceLabel || 'Web Browser',
          userAgent: ua,
          isActive: true,
        },
      })
      .returning({
        id: pushSubscriptions.id,
        deviceLabel: pushSubscriptions.deviceLabel,
        userAgent: pushSubscriptions.userAgent,
        isActive: pushSubscriptions.isActive,
        createdAt: pushSubscriptions.createdAt,
        lastUsedAt: pushSubscriptions.lastUsedAt,
      });

    res.status(201).json({
      subscription: {
        ...saved,
        createdAt: saved.createdAt.toISOString(),
        lastUsedAt: saved.lastUsedAt ? saved.lastUsedAt.toISOString() : null,
      },
    });
  } catch (error) {
    console.error('POST /api/push/subscribe failed:', error);
    res.status(500).json({ error: 'Unable to register this browser for push notifications.' });
  }
});

apiRouter.delete('/push/subscriptions/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid device ID.' });
    return;
  }

  try {
    const user = await resolveUser(req);
    const [deleted] = await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, user.id)))
      .returning({ id: pushSubscriptions.id });

    if (!deleted) {
      res.status(404).json({ error: 'Device not found.' });
      return;
    }

    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/push/subscriptions/:id failed:', error);
    res.status(500).json({ error: 'Unable to remove device.' });
  }
});

apiRouter.post('/push/test', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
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

    await db.insert(notificationLogs).values({
      userId: user.id,
      birthdayId: null,
      reminderId: null,
      targetYear: new Date().getFullYear(),
      channel: 'web_push',
      title,
      body,
      status,
      attempts: 1,
      errorMessage,
      dedupeKey: tag,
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
    console.error('POST /api/push/test failed:', error);
    res.status(500).json({ error: 'Unable to send test notification.' });
  }
});

// 6. Geocoding proxy (avoids CORS CF1 for reverse geocode / manual address lookup)
apiRouter.post('/maps/geocode', async (req: AuthRequest, res) => {
  const parsed = geocodeQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    await resolveUser(req);
    if (typeof parsed.data.lat === 'number' && typeof parsed.data.lng === 'number') {
      const outcome = await reverseGeocodeCoords(parsed.data.lat, parsed.data.lng);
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

// 7. Digital Birthday Cards CRUD & Delivery (Email + WhatsApp)
apiRouter.get('/cards', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const baseUrl = getBaseUrl(req);
    const rows = await db
      .select({
        card: birthdayCards,
        personName: birthdays.personName,
      })
      .from(birthdayCards)
      .leftJoin(birthdays, eq(birthdayCards.birthdayId, birthdays.id))
      .where(eq(birthdayCards.userId, user.id))
      .orderBy(desc(birthdayCards.updatedAt));

    res.json({
      cards: rows.map((r) => toCardDTO(r.card, baseUrl, r.personName)),
    });
  } catch (error) {
    console.error('GET /api/cards failed:', error);
    res.status(500).json({ error: 'Unable to load saved birthday cards.' });
  }
});

apiRouter.post('/cards', async (req: AuthRequest, res) => {
  const parsed = cardInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = await resolveUser(req);
    let personName: string | null = null;
    if (parsed.data.birthdayId) {
      const [b] = await db
        .select({ id: birthdays.id, personName: birthdays.personName })
        .from(birthdays)
        .where(and(eq(birthdays.id, parsed.data.birthdayId), eq(birthdays.userId, user.id)))
        .limit(1);
      if (!b) {
        res.status(404).json({ error: 'Selected birthday record not found.' });
        return;
      }
      personName = b.personName;
    }

    const shareToken = crypto.randomBytes(16).toString('hex');
    const [created] = await db
      .insert(birthdayCards)
      .values({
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
      })
      .returning();

    res.status(201).json({ card: toCardDTO(created, getBaseUrl(req), personName) });
  } catch (error) {
    console.error('POST /api/cards failed:', error);
    res.status(500).json({ error: 'Unable to save birthday card.' });
  }
});

apiRouter.put('/cards/:id', async (req: AuthRequest, res) => {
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
    const user = await resolveUser(req);
    let personName: string | null = null;
    if (parsed.data.birthdayId) {
      const [b] = await db
        .select({ id: birthdays.id, personName: birthdays.personName })
        .from(birthdays)
        .where(and(eq(birthdays.id, parsed.data.birthdayId), eq(birthdays.userId, user.id)))
        .limit(1);
      if (!b) {
        res.status(404).json({ error: 'Selected birthday record not found.' });
        return;
      }
      personName = b.personName;
    }

    const [updated] = await db
      .update(birthdayCards)
      .set({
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
      })
      .where(and(eq(birthdayCards.id, id), eq(birthdayCards.userId, user.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Birthday card not found.' });
      return;
    }

    res.json({ card: toCardDTO(updated, getBaseUrl(req), personName) });
  } catch (error) {
    console.error('PUT /api/cards/:id failed:', error);
    res.status(500).json({ error: 'Unable to update birthday card.' });
  }
});

apiRouter.delete('/cards/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid card ID.' });
    return;
  }

  try {
    const user = await resolveUser(req);
    const [deleted] = await db
      .delete(birthdayCards)
      .where(and(eq(birthdayCards.id, id), eq(birthdayCards.userId, user.id)))
      .returning({ id: birthdayCards.id });

    if (!deleted) {
      res.status(404).json({ error: 'Birthday card not found.' });
      return;
    }

    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/cards/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete birthday card.' });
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
    const user = await resolveUser(req);
    const [card] = await db
      .select()
      .from(birthdayCards)
      .where(and(eq(birthdayCards.id, id), eq(birthdayCards.userId, user.id)))
      .limit(1);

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

    // Record honestly as "opened" (NOT "sent") — user completes sending inside WhatsApp
    await db.insert(notificationLogs).values({
      userId: user.id,
      birthdayId: card.birthdayId,
      cardId: card.id,
      recipient: parsed.data.phone ?? null,
      targetYear: new Date().getFullYear(),
      channel: 'whatsapp_share_link',
      title: `WhatsApp link prepared for ${card.recipientName}`,
      body: messageText,
      status: 'opened',
      attempts: 1,
      errorMessage: '',
      dedupeKey: `wa-link-${card.id}-${crypto.randomUUID()}`,
    });

    res.json({
      whatsappUrl,
      shareUrl,
      note: 'WhatsApp share link ready. Opening WhatsApp does not confirm delivery—press Send inside WhatsApp.',
    });
  } catch (error) {
    console.error('POST /api/cards/:id/whatsapp-link failed:', error);
    res.status(500).json({ error: 'Unable to prepare WhatsApp share link.' });
  }
});

// 8. Scheduled Birthday Surprises CRUD
apiRouter.get('/surprises', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const rows = await db
      .select({
        surprise: scheduledSurprises,
        personName: birthdays.personName,
        cardTitle: birthdayCards.title,
      })
      .from(scheduledSurprises)
      .innerJoin(birthdays, eq(scheduledSurprises.birthdayId, birthdays.id))
      .leftJoin(birthdayCards, eq(scheduledSurprises.cardId, birthdayCards.id))
      .where(eq(scheduledSurprises.userId, user.id))
      .orderBy(asc(scheduledSurprises.scheduledFor));

    res.json({
      surprises: rows.map((r) => toSurpriseDTO(r.surprise, r.personName, r.cardTitle)),
    });
  } catch (error) {
    console.error('GET /api/surprises failed:', error);
    res.status(500).json({ error: 'Unable to load scheduled surprises.' });
  }
});

apiRouter.post('/surprises', async (req: AuthRequest, res) => {
  const parsed = surpriseInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const user = await resolveUser(req);
    const [birthday] = await db
      .select()
      .from(birthdays)
      .where(and(eq(birthdays.id, parsed.data.birthdayId), eq(birthdays.userId, user.id)))
      .limit(1);

    if (!birthday) {
      res.status(404).json({ error: 'Birthday record not found.' });
      return;
    }

    let cardTitle: string | null = null;
    if (parsed.data.cardId) {
      const [card] = await db
        .select({ id: birthdayCards.id, title: birthdayCards.title })
        .from(birthdayCards)
        .where(and(eq(birthdayCards.id, parsed.data.cardId), eq(birthdayCards.userId, user.id)))
        .limit(1);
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

    const tempKey = `surprise-${birthday.id}-${crypto.randomUUID()}`;
    const addressSnapshot = formatRecipientAddressLine(birthday) || null;

    const [created] = await db
      .insert(scheduledSurprises)
      .values({
        userId: user.id,
        birthdayId: birthday.id,
        cardId: parsed.data.cardId ?? null,
        surpriseType: parsed.data.surpriseType,
        title: parsed.data.title,
        message: parsed.data.message ?? '',
        recipientEmail: null,
        recipientWhatsapp: parsed.data.recipientWhatsapp ?? birthday.whatsappNumber ?? null,
        whatsappConsent: parsed.data.whatsappConsent ?? false,
        deliveryAddressSnapshot: addressSnapshot,
        scheduledFor: scheduledDate,
        timezone: parsed.data.timezone,
        status: 'scheduled',
        dedupeKey: tempKey,
      })
      .returning();

    // Update dedupeKey deterministically after insert
    const stableKey = buildSurpriseDedupeKey(created.id, scheduledDate.toISOString());
    const [finalRow] = await db
      .update(scheduledSurprises)
      .set({ dedupeKey: stableKey })
      .where(eq(scheduledSurprises.id, created.id))
      .returning();

    res.status(201).json({
      surprise: toSurpriseDTO(finalRow, birthday.personName, cardTitle),
    });
  } catch (error) {
    console.error('POST /api/surprises failed:', error);
    res.status(500).json({ error: 'Unable to schedule surprise.' });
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
    const user = await resolveUser(req);
    const [updated] = await db
      .update(scheduledSurprises)
      .set({
        status: parsed.data.status,
        updatedAt: new Date(),
      })
      .where(and(eq(scheduledSurprises.id, id), eq(scheduledSurprises.userId, user.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Scheduled surprise not found.' });
      return;
    }

    res.json({ surprise: toSurpriseDTO(updated) });
  } catch (error) {
    console.error('PATCH /api/surprises/:id failed:', error);
    res.status(500).json({ error: 'Unable to update scheduled surprise.' });
  }
});

apiRouter.delete('/surprises/:id', async (req: AuthRequest, res) => {
  const id = parseId(req.params['id']);
  if (!id) {
    res.status(400).json({ error: 'Invalid surprise ID.' });
    return;
  }

  try {
    const user = await resolveUser(req);
    const [deleted] = await db
      .delete(scheduledSurprises)
      .where(and(eq(scheduledSurprises.id, id), eq(scheduledSurprises.userId, user.id)))
      .returning({ id: scheduledSurprises.id });

    if (!deleted) {
      res.status(404).json({ error: 'Scheduled surprise not found.' });
      return;
    }

    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/surprises/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete scheduled surprise.' });
  }
});

// 9. Unified Notification, Email, WhatsApp & Surprise Delivery History
apiRouter.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const channelFilter =
      typeof req.query['channel'] === 'string' ? req.query['channel'].trim() : '';

    const conditions = [eq(notificationLogs.userId, user.id)];
    if (channelFilter && channelFilter !== 'all') {
      conditions.push(eq(notificationLogs.channel, channelFilter));
    }

    const rows = await db
      .select({
        log: notificationLogs,
        personName: birthdays.personName,
      })
      .from(notificationLogs)
      .leftJoin(birthdays, eq(notificationLogs.birthdayId, birthdays.id))
      .where(and(...conditions))
      .orderBy(desc(notificationLogs.sentAt))
      .limit(150);

    const logs: NotificationLogDTO[] = rows.map(({ log, personName }) => ({
      id: log.id,
      birthdayId: log.birthdayId,
      reminderId: log.reminderId,
      cardId: log.cardId ?? null,
      surpriseId: log.surpriseId ?? null,
      recipient: log.recipient ?? null,
      personName: personName ?? null,
      targetYear: log.targetYear,
      channel: log.channel,
      title: log.title,
      body: log.body,
      status: log.status as NotificationLogDTO['status'],
      attempts: log.attempts,
      errorMessage: log.errorMessage,
      sentAt: log.sentAt.toISOString(),
    }));

    res.json({ notifications: logs });
  } catch (error) {
    console.error('GET /api/notifications failed:', error);
    res.status(500).json({ error: 'Unable to load delivery history.' });
  }
});

// 10. Optional Gemini AI Birthday Wish Generator
apiRouter.post('/ai/wishes', async (req: AuthRequest, res) => {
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
    await resolveUser(req);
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
    const msg = error instanceof Error ? error.message : 'Unable to generate wishes right now.';
    res.status(502).json({ error: msg });
  }
});

// 11. MongoDB Saved Form Entries CRUD (/api/entries)
function toMongoEntryDTO(doc: MongoEntryDocument): MongoEntryDTO {
  return {
    id: doc._id ? doc._id.toHexString() : '',
    name: doc.name,
    dateOfBirth: doc.dateOfBirth,
    relationship: doc.relationship,
    personalNote: doc.personalNote || '',
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : null,
  };
}

function handleMongoError(res: Response, error: unknown, context: string): void {
  if (error instanceof MongoConfigError) {
    res.status(503).json({ error: error.message });
    return;
  }
  console.error(`${context} failed:`, error instanceof Error ? error.message : 'Unknown error');
  res.status(500).json({
    error: 'Unable to reach MongoDB right now. Please check your connection settings and try again.',
  });
}

apiRouter.get('/entries', async (req: AuthRequest, res) => {
  try {
    const ownerUid = req.user!.uid;
    const sortParam = req.query['sort'];
    const sortSpec: Record<string, 1 | -1> =
      sortParam === 'dateOfBirth' ? { dateOfBirth: 1, createdAt: -1 } : { createdAt: -1 };

    const collection = await getEntriesCollection();
    const docs = await collection.find({ ownerUid }).sort(sortSpec).limit(500).toArray();
    res.json({ entries: docs.map(toMongoEntryDTO) });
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
    const ownerUid = req.user!.uid;
    const now = new Date();
    const doc: MongoEntryDocument = {
      ownerUid,
      name: parsed.data.name,
      dateOfBirth: parsed.data.dateOfBirth,
      relationship: parsed.data.relationship,
      personalNote: parsed.data.personalNote,
      createdAt: now,
      updatedAt: now,
    };

    const collection = await getEntriesCollection();
    const result = await collection.insertOne(doc);
    res.status(201).json({
      entry: toMongoEntryDTO({ ...doc, _id: result.insertedId }),
    });
  } catch (error) {
    handleMongoError(res, error, 'POST /api/entries');
  }
});

apiRouter.put('/entries/:id', async (req: AuthRequest, res) => {
  const objectId = parseMongoObjectId(req.params['id']);
  if (!objectId) {
    res.status(400).json({ error: 'Invalid entry ID format.' });
    return;
  }

  const parsed = entryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    handleZodError(res, parsed.error);
    return;
  }

  try {
    const ownerUid = req.user!.uid;
    const collection = await getEntriesCollection();
    const now = new Date();
    const updated = await collection.findOneAndUpdate(
      { _id: objectId, ownerUid },
      {
        $set: {
          name: parsed.data.name,
          dateOfBirth: parsed.data.dateOfBirth,
          relationship: parsed.data.relationship,
          personalNote: parsed.data.personalNote,
          updatedAt: now,
        },
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      res.status(404).json({ error: 'Entry not found.' });
      return;
    }

    res.json({ entry: toMongoEntryDTO(updated) });
  } catch (error) {
    handleMongoError(res, error, 'PUT /api/entries/:id');
  }
});

apiRouter.delete('/entries/:id', async (req: AuthRequest, res) => {
  const objectId = parseMongoObjectId(req.params['id']);
  if (!objectId) {
    res.status(400).json({ error: 'Invalid entry ID format.' });
    return;
  }

  try {
    const ownerUid = req.user!.uid;
    const collection = await getEntriesCollection();
    const result = await collection.deleteOne({ _id: objectId, ownerUid });

    if (result.deletedCount === 0) {
      res.status(404).json({ error: 'Entry not found.' });
      return;
    }

    res.json({ deleted: true, id: objectId.toHexString() });
  } catch (error) {
    handleMongoError(res, error, 'DELETE /api/entries/:id');
  }
});
