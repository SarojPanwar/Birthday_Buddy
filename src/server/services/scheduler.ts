import { DateTime } from 'luxon';
import {
  getBirthdaysCollection,
  getCardsCollection,
  getNextSequenceId,
  getNotificationLogsCollection,
  getRemindersCollection,
  getSurprisesCollection,
  getUsersCollection,
  isMongoConfigured,
  type MongoNotificationLogDocument,
} from '../db/mongo.ts';
import {
  buildDailyBirthdayDedupeKey,
  buildDefaultReminderText,
  buildReminderDedupeKey,
  computeBirthdayDetails,
  computeNextReminderUtc,
  isLeapYear,
  normalizeTimezone,
} from './birthdayMath.ts';
import { sendPushToUser } from './pushService.ts';

const MAX_DELIVERY_ATTEMPTS = 3;
const RETRY_DELAY_MINUTES = 15;
const TICK_INTERVAL_MS = 60_000;
const STALE_LOCK_MS = 10 * 60_000; // 10 minutes
const NO_DEVICE_RETRY_MS = 4 * 60 * 60_000; // 4 hours while birthday window is still active
const DEFAULT_DAILY_REMINDER_HOUR = 9; // 09:00 local time when user has no custom reminder configured

let isProcessing = false;
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let startupTimer: ReturnType<typeof setTimeout> | null = null;

export interface SchedulerTickSummary {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
  retried: number;
  defaultBirthdaysChecked: number;
  defaultBirthdaysSent: number;
  defaultBirthdaysSkipped: number;
  surprisesChecked: number;
  surprisesSent: number;
  surprisesFailed: number;
  recoveredLocks: number;
}

export interface DefaultBirthdayEligibility {
  eligible: boolean;
  reason?: 'has_configured_reminder' | 'has_paused_reminder' | 'not_birthday_today' | 'before_default_hour';
  dateString: string;
  timezone: string;
  year: number;
  dedupeKey?: string;
  turningAge?: number | null;
}

/**
 * Determines whether a birthday with NO active reminder should fire a default
 * same-day notification in the user's configured timezone (at or after 09:00 local time).
 * Strictly skips any birthday that already has reminders (including paused reminders).
 */
export function evaluateDefaultBirthdayEligibility(params: {
  userId: number;
  birthdayId: number;
  birthMonth: number;
  birthDay: number;
  birthYear: number | null;
  userDefaultTimezone: string | null | undefined;
  existingReminders: Array<{ isPaused: boolean }>;
  referenceNow: Date;
  defaultHour?: number;
}): DefaultBirthdayEligibility {
  const timezone = normalizeTimezone(params.userDefaultTimezone);
  const local = DateTime.fromJSDate(params.referenceNow, { zone: timezone });
  const dateString = local.toFormat('yyyy-MM-dd');

  if (params.existingReminders.length > 0) {
    const allPaused = params.existingReminders.every((r) => r.isPaused);
    return {
      eligible: false,
      reason: allPaused ? 'has_paused_reminder' : 'has_configured_reminder',
      dateString,
      timezone,
      year: local.year,
    };
  }

  const matchesExact = local.month === params.birthMonth && local.day === params.birthDay;
  const matchesLeapFallback =
    local.month === 2 &&
    local.day === 28 &&
    !isLeapYear(local.year) &&
    params.birthMonth === 2 &&
    params.birthDay === 29;

  if (!matchesExact && !matchesLeapFallback) {
    return {
      eligible: false,
      reason: 'not_birthday_today',
      dateString,
      timezone,
      year: local.year,
    };
  }

  const targetHour = params.defaultHour ?? DEFAULT_DAILY_REMINDER_HOUR;
  if (local.hour < targetHour) {
    return {
      eligible: false,
      reason: 'before_default_hour',
      dateString,
      timezone,
      year: local.year,
    };
  }

  const turningAge =
    typeof params.birthYear === 'number' &&
    Number.isInteger(params.birthYear) &&
    params.birthYear <= local.year
      ? local.year - params.birthYear
      : null;

  return {
    eligible: true,
    dateString,
    timezone,
    year: local.year,
    turningAge,
    dedupeKey: buildDailyBirthdayDedupeKey({
      userId: params.userId,
      birthdayId: params.birthdayId,
      dateString,
      reminderType: 'default_daily',
    }),
  };
}

/**
 * Atomically reserves a notification dedupeKey slot inside notification_logs.
 * Returns true ONLY for the first caller that claims the slot; returns false
 * if already sent or currently processing (prevents duplicate sends on concurrent/repeated cron calls).
 */
export interface NotificationDedupeClaimDeps {
  logs?: {
    insertOne: (doc: MongoNotificationLogDocument) => Promise<unknown>;
    findOneAndUpdate: (
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options: { returnDocument: 'after' },
    ) => Promise<unknown>;
  };
  nextId?: () => Promise<number>;
}

export async function claimNotificationDedupeSlot(
  doc: Omit<MongoNotificationLogDocument, 'id' | 'sentAt' | 'status'> & { sentAt?: Date },
  deps?: NotificationDedupeClaimDeps,
): Promise<boolean> {
  const logs = deps?.logs ?? (await getNotificationLogsCollection());
  const now = doc.sentAt ?? new Date();
  const id = deps?.nextId ? await deps.nextId() : await getNextSequenceId('notification_logs');

  try {
    await logs.insertOne({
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
      status: 'processing',
      attempts: doc.attempts,
      errorMessage: '',
      dedupeKey: doc.dedupeKey,
      sentAt: now,
    });
    return true;
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? Number((err as { code?: number }).code)
        : 0;
    if (code === 11000) {
      // Allow reclaiming only if a previous attempt failed/skipped (never if sent or actively processing)
      const staleCutoff = new Date(now.getTime() - STALE_LOCK_MS);
      const reclaimed = await logs.findOneAndUpdate(
        {
          dedupeKey: doc.dedupeKey,
          $or: [
            { status: { $in: ['failed', 'skipped'] } },
            { status: 'processing', sentAt: { $lt: staleCutoff } },
          ],
        },
        {
          $set: {
            status: 'processing',
            attempts: doc.attempts,
            sentAt: now,
          },
        },
        { returnDocument: 'after' },
      );
      return Boolean(reclaimed);
    }
    throw err;
  }
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || '').replace(/\/$/, '');
}

async function upsertNotificationLog(
  doc: Omit<MongoNotificationLogDocument, 'id' | 'sentAt'> & { sentAt?: Date },
): Promise<void> {
  const logs = await getNotificationLogsCollection();
  const existing = await logs.findOne({ dedupeKey: doc.dedupeKey }, { projection: { id: 1 } });
  const now = doc.sentAt ?? new Date();
  if (existing) {
    await logs.updateOne(
      { dedupeKey: doc.dedupeKey },
      {
        $set: {
          status: doc.status,
          attempts: doc.attempts,
          errorMessage: doc.errorMessage,
          sentAt: now,
        },
      },
    );
    return;
  }

  const id = await getNextSequenceId('notification_logs');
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
        sentAt: now,
      },
    },
    { upsert: true },
  );
}

async function processDueSurprises(referenceNow: Date): Promise<{
  checked: number;
  sent: number;
  failed: number;
  recoveredLocks: number;
}> {
  let checked = 0;
  let sent = 0;
  let failed = 0;
  let recoveredLocks = 0;

  const surprises = await getSurprisesCollection();
  const birthdaysCol = await getBirthdaysCollection();
  const cardsCol = await getCardsCollection();
  const logsCol = await getNotificationLogsCollection();

  // Recover surprises stuck in `processing` (e.g., if a previous server instance crashed mid-send)
  const staleCutoff = new Date(referenceNow.getTime() - STALE_LOCK_MS);
  const recoverRes = await surprises.updateMany(
    { status: 'processing', updatedAt: { $lt: staleCutoff } },
    { $set: { status: 'scheduled', updatedAt: referenceNow } },
  );
  recoveredLocks = recoverRes.modifiedCount;

  const dueSurprises = await surprises
    .find({ status: 'scheduled', scheduledFor: { $lte: referenceNow } })
    .limit(50)
    .toArray();

  checked = dueSurprises.length;

  for (const surprise of dueSurprises) {
    try {
      // Atomic claim prevents two server instances from sending duplicate notifications
      const claimed = await surprises.findOneAndUpdate(
        { id: surprise.id, status: 'scheduled' },
        { $set: { status: 'processing', updatedAt: new Date() } },
        { returnDocument: 'after' },
      );

      if (!claimed) {
        continue;
      }

      const birthday = await birthdaysCol.findOne({
        id: surprise.birthdayId,
        userId: surprise.userId,
      });

      if (!birthday) {
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: 'skipped',
              errorMessage: 'Associated birthday record no longer exists.',
              updatedAt: new Date(),
            },
          },
        );
        continue;
      }

      const dedupeKey = surprise.dedupeKey;
      const existingLog = await logsCol.findOne(
        { dedupeKey },
        { projection: { id: 1, status: 1 } },
      );

      if (existingLog && existingLog.status === 'sent') {
        await surprises.updateOne(
          { id: surprise.id },
          { $set: { status: 'sent', sentAt: new Date(), updatedAt: new Date() } },
        );
        continue;
      }

      const attempt = surprise.attempts + 1;
      const targetYear = referenceNow.getUTCFullYear();
      const baseUrl = getAppBaseUrl();

      if (surprise.cardId) {
        const card = await cardsCol.findOne({
          id: surprise.cardId,
          userId: surprise.userId,
        });
        void (card && baseUrl ? `${baseUrl}/card/${card.shareToken}` : null);
      }

      const channel = 'surprise_reminder';
      const recipient: string | null = null;
      let delivered = false;
      let skipped = false;
      let noDevice = false;
      let errorMessage = '';

      if (surprise.surpriseType === 'email_card') {
        skipped = true;
        errorMessage =
          'Scheduled email birthday cards have been discontinued. Share wishes via WhatsApp or social media instead.';
      } else if (surprise.surpriseType === 'whatsapp_reminder') {
        const pushRes = await sendPushToUser(surprise.userId, {
          title: surprise.title,
          body:
            surprise.message ||
            `Time to send your birthday WhatsApp message to ${birthday.personName}.`,
          tag: dedupeKey,
          url: '/?view=cards',
          birthdayId: birthday.id,
        });
        if (pushRes.totalAttempted === 0) {
          noDevice = true;
          errorMessage = 'No active push devices registered to deliver this reminder.';
        } else {
          delivered = pushRes.deliveredCount > 0;
          errorMessage = pushRes.errors.join(' | ');
        }
      } else {
        const defaultUrl =
          surprise.surpriseType === 'cake_reminder' || surprise.surpriseType === 'gift_reminder'
            ? `/?view=shops&birthdayId=${birthday.id}`
            : `/?view=birthdays&highlight=${birthday.id}`;
        const pushRes = await sendPushToUser(surprise.userId, {
          title: surprise.title,
          body:
            surprise.message ||
            `Scheduled birthday surprise reminder for ${birthday.personName}.`,
          tag: dedupeKey,
          url: defaultUrl,
          birthdayId: birthday.id,
        });
        if (pushRes.totalAttempted === 0) {
          noDevice = true;
          errorMessage = 'No active push devices registered to deliver this reminder.';
        } else {
          delivered = pushRes.deliveredCount > 0;
          errorMessage = pushRes.errors.join(' | ');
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
          status: 'sent',
          attempts: attempt,
          errorMessage: '',
          dedupeKey,
        });

        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: 'sent',
              attempts: attempt,
              errorMessage: '',
              sentAt: new Date(),
              updatedAt: new Date(),
            },
          },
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
          status: 'skipped',
          attempts: attempt,
          errorMessage,
          dedupeKey,
        });

        const ageMs = referenceNow.getTime() - new Date(surprise.createdAt).getTime();
        const withinGraceWindow = ageMs < 365 * 24 * 60 * 60_000 && attempt <= 6;
        if (withinGraceWindow) {
          await surprises.updateOne(
            { id: surprise.id },
            {
              $set: {
                status: 'scheduled',
                attempts: attempt,
                scheduledFor: new Date(referenceNow.getTime() + NO_DEVICE_RETRY_MS),
                errorMessage: `${errorMessage} (waiting for a registered device)`,
                updatedAt: new Date(),
              },
            },
          );
        } else {
          await surprises.updateOne(
            { id: surprise.id },
            {
              $set: {
                status: 'skipped',
                attempts: attempt,
                errorMessage,
                updatedAt: new Date(),
              },
            },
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
          status: 'skipped',
          attempts: attempt,
          errorMessage,
          dedupeKey,
        });

        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: 'skipped',
              attempts: attempt,
              errorMessage,
              updatedAt: new Date(),
            },
          },
        );
      } else if (attempt < surprise.maxAttempts) {
        const retryAt = new Date(referenceNow.getTime() + RETRY_DELAY_MINUTES * 60_000 * attempt);
        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: 'scheduled',
              attempts: attempt,
              scheduledFor: retryAt,
              errorMessage: `${errorMessage} (retry ${attempt}/${surprise.maxAttempts} scheduled)`,
              updatedAt: new Date(),
            },
          },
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
          status: 'failed',
          attempts: attempt,
          errorMessage,
          dedupeKey,
        });

        await surprises.updateOne(
          { id: surprise.id },
          {
            $set: {
              status: 'failed',
              attempts: attempt,
              errorMessage,
              updatedAt: new Date(),
            },
          },
        );
        failed += 1;
      }
    } catch (itemError) {
      failed += 1;
      console.error(`Scheduler error processing surprise ${surprise.id}:`, itemError);
      await surprises
        .updateOne(
          { id: surprise.id },
          {
            $set: {
              status: 'scheduled',
              scheduledFor: new Date(referenceNow.getTime() + RETRY_DELAY_MINUTES * 60_000),
              updatedAt: new Date(),
            },
          },
        )
        .catch(() => undefined);
    }
  }

  return { checked, sent, failed, recoveredLocks };
}

async function processDefaultBirthdayNotifications(referenceNow: Date): Promise<{
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
}> {
  let checked = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  const birthdaysCol = await getBirthdaysCollection();
  const remindersCol = await getRemindersCollection();
  const usersCol = await getUsersCollection();

  // Compute UTC ±1 day candidate month/day window so every user timezone on Earth is covered
  const candidatePairs = new Set<string>();
  for (const offsetHours of [-14, 0, 14]) {
    const dt = DateTime.fromJSDate(referenceNow, { zone: 'utc' }).plus({ hours: offsetHours });
    candidatePairs.add(`${dt.month}:${dt.day}`);
    if (dt.month === 2 && dt.day === 28 && !isLeapYear(dt.year)) {
      candidatePairs.add('2:29');
    }
  }
  const orClauses = Array.from(candidatePairs).map((pair) => {
    const [m, d] = pair.split(':').map(Number);
    return { birthMonth: m, birthDay: d };
  });

  const candidateBirthdays = await birthdaysCol.find({ $or: orClauses }).toArray();
  checked = candidateBirthdays.length;
  if (candidateBirthdays.length === 0) {
    return { checked, sent, skipped, failed };
  }

  const userIds = Array.from(new Set(candidateBirthdays.map((b) => b.userId)));
  const birthdayIds = candidateBirthdays.map((b) => b.id);

  const [users, reminders] = await Promise.all([
    usersCol
      .find({ id: { $in: userIds } }, { projection: { id: 1, defaultTimezone: 1 } })
      .toArray(),
    remindersCol
      .find({ birthdayId: { $in: birthdayIds } }, { projection: { birthdayId: 1, isPaused: 1 } })
      .toArray(),
  ]);

  const userTzMap = new Map(users.map((u) => [u.id, u.defaultTimezone]));
  const remindersByBday = new Map<number, Array<{ isPaused: boolean }>>();
  for (const r of reminders) {
    const list = remindersByBday.get(r.birthdayId) ?? [];
    list.push({ isPaused: Boolean(r.isPaused) });
    remindersByBday.set(r.birthdayId, list);
  }

  for (const birthday of candidateBirthdays) {
    const eligibility = evaluateDefaultBirthdayEligibility({
      userId: birthday.userId,
      birthdayId: birthday.id,
      birthMonth: birthday.birthMonth,
      birthDay: birthday.birthDay,
      birthYear: birthday.birthYear,
      userDefaultTimezone: userTzMap.get(birthday.userId),
      existingReminders: remindersByBday.get(birthday.id) ?? [],
      referenceNow,
    });

    if (!eligibility.eligible || !eligibility.dedupeKey) {
      skipped += 1;
      continue;
    }

    const { title, body } = buildDefaultReminderText({
      personName: birthday.personName,
      daysBefore: 0,
      turningAge: eligibility.turningAge,
    });

    const claimed = await claimNotificationDedupeSlot({
      userId: birthday.userId,
      birthdayId: birthday.id,
      reminderId: null,
      cardId: null,
      surpriseId: null,
      recipient: null,
      targetYear: eligibility.year,
      channel: 'web_push',
      title,
      body,
      attempts: 1,
      errorMessage: '',
      dedupeKey: eligibility.dedupeKey,
      sentAt: referenceNow,
    });

    if (!claimed) {
      skipped += 1;
      continue;
    }

    const dispatch = await sendPushToUser(birthday.userId, {
      title,
      body,
      tag: eligibility.dedupeKey,
      url: `/?view=birthdays&highlight=${birthday.id}`,
      birthdayId: birthday.id,
    });

    if (dispatch.totalAttempted === 0) {
      await upsertNotificationLog({
        userId: birthday.userId,
        birthdayId: birthday.id,
        reminderId: null,
        cardId: null,
        surpriseId: null,
        recipient: null,
        targetYear: eligibility.year,
        channel: 'web_push',
        title,
        body,
        status: 'skipped',
        attempts: 1,
        errorMessage: 'No active push notification devices registered.',
        dedupeKey: eligibility.dedupeKey,
        sentAt: referenceNow,
      });
      skipped += 1;
    } else if (dispatch.deliveredCount > 0) {
      await upsertNotificationLog({
        userId: birthday.userId,
        birthdayId: birthday.id,
        reminderId: null,
        cardId: null,
        surpriseId: null,
        recipient: null,
        targetYear: eligibility.year,
        channel: 'web_push',
        title,
        body,
        status: 'sent',
        attempts: 1,
        errorMessage: dispatch.errors.join(' | '),
        dedupeKey: eligibility.dedupeKey,
        sentAt: referenceNow,
      });
      sent += 1;
    } else {
      await upsertNotificationLog({
        userId: birthday.userId,
        birthdayId: birthday.id,
        reminderId: null,
        cardId: null,
        surpriseId: null,
        recipient: null,
        targetYear: eligibility.year,
        channel: 'web_push',
        title,
        body,
        status: 'failed',
        attempts: 1,
        errorMessage: dispatch.errors.join(' | ') || 'Push delivery failed.',
        dedupeKey: eligibility.dedupeKey,
        sentAt: referenceNow,
      });
      failed += 1;
    }
  }

  return { checked, sent, skipped, failed };
}

/**
 * Single shared notification-sending path for due configured reminders,
 * default same-day birthday notifications (honoring per-user timezone & pause state),
 * and scheduled surprises across all users.
 */
export async function processDueReminders(
  referenceNow: Date = new Date(),
): Promise<SchedulerTickSummary> {
  const emptySummary: SchedulerTickSummary = {
    checked: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    retried: 0,
    defaultBirthdaysChecked: 0,
    defaultBirthdaysSent: 0,
    defaultBirthdaysSkipped: 0,
    surprisesChecked: 0,
    surprisesSent: 0,
    surprisesFailed: 0,
    recoveredLocks: 0,
  };

  if (isProcessing || !isMongoConfigured()) {
    return emptySummary;
  }

  isProcessing = true;
  const summary: SchedulerTickSummary = { ...emptySummary };

  try {
    const remindersCol = await getRemindersCollection();
    const birthdaysCol = await getBirthdaysCollection();
    const logsCol = await getNotificationLogsCollection();

    const dueReminders = await remindersCol
      .find({ isPaused: false, nextRunAt: { $lte: referenceNow } })
      .limit(100)
      .toArray();

    summary.checked = dueReminders.length;

    for (const reminder of dueReminders) {
      try {
        const leaseUntil = new Date(referenceNow.getTime() + STALE_LOCK_MS);
        const claimed = await remindersCol.findOneAndUpdate(
          {
            id: reminder.id,
            isPaused: false,
            nextRunAt: { $lte: referenceNow },
          },
          { $set: { nextRunAt: leaseUntil, updatedAt: new Date() } },
          { returnDocument: 'before' },
        );

        if (!claimed) {
          continue;
        }

        const birthday = await birthdaysCol.findOne({
          id: reminder.birthdayId,
          userId: reminder.userId,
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
          originalRunAt,
        );
        const targetYear = details.targetYear;
        const dedupeKey = buildReminderDedupeKey(reminder.id, targetYear, reminder.daysBefore);

        const existingLog = await logsCol.findOne(
          { dedupeKey },
          { projection: { id: 1, status: 1 } },
        );

        if (existingLog && existingLog.status === 'sent') {
          const nextOcc = computeNextReminderUtc({
            birthMonth: birthday.birthMonth,
            birthDay: birthday.birthDay,
            daysBefore: reminder.daysBefore,
            notifyTime: reminder.notifyTime,
            timezone: reminder.timezone,
            referenceNow,
            minTargetYear: targetYear + 1,
          });
          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                nextRunAt: nextOcc.nextRunAtUtc,
                lastSentYear: targetYear,
                failedAttempts: 0,
                updatedAt: new Date(),
              },
            },
          );
          summary.skipped += 1;
          continue;
        }

        const { title, body } = buildDefaultReminderText({
          personName: birthday.personName,
          daysBefore: reminder.daysBefore,
          customMessage: reminder.customMessage,
          turningAge: details.turningAge,
        });

        const currentAttempt = reminder.failedAttempts + 1;
        const slotClaimed = await claimNotificationDedupeSlot({
          userId: reminder.userId,
          birthdayId: birthday.id,
          reminderId: reminder.id,
          cardId: null,
          surpriseId: null,
          recipient: null,
          targetYear,
          channel: 'web_push',
          title,
          body,
          attempts: currentAttempt,
          errorMessage: '',
          dedupeKey,
          sentAt: referenceNow,
        });
        if (!slotClaimed) {
          summary.skipped += 1;
          continue;
        }

        const dispatch = await sendPushToUser(reminder.userId, {
          title,
          body,
          tag: dedupeKey,
          url: `/?view=birthdays&highlight=${birthday.id}`,
          birthdayId: birthday.id,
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
            channel: 'web_push',
            title,
            body,
            status: 'skipped',
            attempts: currentAttempt,
            errorMessage: 'No active push notification devices registered.',
            dedupeKey,
          });

          const currentDetails = computeBirthdayDetails(
            birthday.birthMonth,
            birthday.birthDay,
            birthday.birthYear,
            reminder.timezone,
            referenceNow,
          );
          const stillInWindow =
            currentDetails.targetYear === targetYear &&
            (currentDetails.isToday || currentDetails.daysUntil > 0);

          if (stillInWindow) {
            await remindersCol.updateOne(
              { id: reminder.id },
              {
                $set: {
                  nextRunAt: new Date(referenceNow.getTime() + NO_DEVICE_RETRY_MS),
                  failedAttempts: 0,
                  updatedAt: new Date(),
                },
              },
            );
          } else {
            const nextOcc = computeNextReminderUtc({
              birthMonth: birthday.birthMonth,
              birthDay: birthday.birthDay,
              daysBefore: reminder.daysBefore,
              notifyTime: reminder.notifyTime,
              timezone: reminder.timezone,
              referenceNow,
              minTargetYear: targetYear + 1,
            });
            await remindersCol.updateOne(
              { id: reminder.id },
              {
                $set: {
                  nextRunAt: nextOcc.nextRunAtUtc,
                  failedAttempts: 0,
                  updatedAt: new Date(),
                },
              },
            );
          }

          summary.skipped += 1;
          continue;
        }

        if (dispatch.deliveredCount > 0) {
          const errNote = dispatch.errors.length > 0 ? dispatch.errors.join(' | ') : '';
          await upsertNotificationLog({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            cardId: null,
            surpriseId: null,
            recipient: null,
            targetYear,
            channel: 'web_push',
            title,
            body,
            status: 'sent',
            attempts: currentAttempt,
            errorMessage: errNote,
            dedupeKey,
          });

          const nextOcc = computeNextReminderUtc({
            birthMonth: birthday.birthMonth,
            birthDay: birthday.birthDay,
            daysBefore: reminder.daysBefore,
            notifyTime: reminder.notifyTime,
            timezone: reminder.timezone,
            referenceNow,
            minTargetYear: targetYear + 1,
          });

          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                nextRunAt: nextOcc.nextRunAtUtc,
                lastSentYear: targetYear,
                failedAttempts: 0,
                updatedAt: new Date(),
              },
            },
          );

          summary.sent += 1;
          continue;
        }

        const errorText =
          dispatch.errors.join(' | ') || 'Push delivery failed on all registered devices.';
        if (currentAttempt < MAX_DELIVERY_ATTEMPTS) {
          const retryAt = new Date(
            referenceNow.getTime() + RETRY_DELAY_MINUTES * 60_000 * currentAttempt,
          );
          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                failedAttempts: currentAttempt,
                nextRunAt: retryAt,
                updatedAt: new Date(),
              },
            },
          );

          await upsertNotificationLog({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            cardId: null,
            surpriseId: null,
            recipient: null,
            targetYear,
            channel: 'web_push',
            title,
            body,
            status: 'failed',
            attempts: currentAttempt,
            errorMessage: `${errorText} (retry scheduled)`,
            dedupeKey,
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
            channel: 'web_push',
            title,
            body,
            status: 'failed',
            attempts: currentAttempt,
            errorMessage: errorText,
            dedupeKey,
          });

          const nextOcc = computeNextReminderUtc({
            birthMonth: birthday.birthMonth,
            birthDay: birthday.birthDay,
            daysBefore: reminder.daysBefore,
            notifyTime: reminder.notifyTime,
            timezone: reminder.timezone,
            referenceNow,
            minTargetYear: targetYear + 1,
          });

          await remindersCol.updateOne(
            { id: reminder.id },
            {
              $set: {
                nextRunAt: nextOcc.nextRunAtUtc,
                failedAttempts: 0,
                updatedAt: new Date(),
              },
            },
          );

          summary.failed += 1;
        }
      } catch (itemError) {
        summary.failed += 1;
        console.error(`Scheduler error processing reminder ${reminder.id}:`, itemError);
      }
    }

    const defaultSummary = await processDefaultBirthdayNotifications(referenceNow);
    summary.defaultBirthdaysChecked = defaultSummary.checked;
    summary.defaultBirthdaysSent = defaultSummary.sent;
    summary.defaultBirthdaysSkipped = defaultSummary.skipped;
    summary.failed += defaultSummary.failed;

    const surpriseSummary = await processDueSurprises(referenceNow);
    summary.surprisesChecked = surpriseSummary.checked;
    summary.surprisesSent = surpriseSummary.sent;
    summary.surprisesFailed = surpriseSummary.failed;
    summary.recoveredLocks = surpriseSummary.recoveredLocks;

    console.log(
      `[scheduler] tick at=${referenceNow.toISOString()} reminders=${summary.checked}/${summary.sent}sent defaultBirthdays=${summary.defaultBirthdaysChecked}/${summary.defaultBirthdaysSent}sent/${summary.defaultBirthdaysSkipped}skipped surprises=${summary.surprisesChecked}/${summary.surprisesSent}sent failed=${summary.failed + summary.surprisesFailed}`,
    );
  } catch (error) {
    console.error('Reminder scheduler tick error:', error);
  } finally {
    isProcessing = false;
  }

  return summary;
}

export function startReminderScheduler(): void {
  if (schedulerTimer || startupTimer) return;

  startupTimer = setTimeout(() => {
    startupTimer = null;
    void processDueReminders();
    schedulerTimer = setInterval(() => {
      void processDueReminders();
    }, TICK_INTERVAL_MS);
  }, 10_000);
}

export function stopReminderScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
