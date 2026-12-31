import { and, eq, lte } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  birthdayCards,
  birthdays,
  notificationLogs,
  reminders,
  scheduledSurprises,
} from '../../db/schema.ts';
import {
  buildDefaultReminderText,
  buildReminderDedupeKey,
  computeBirthdayDetails,
  computeNextReminderUtc,
} from './birthdayMath.ts';
import { sendPushToUser } from './pushService.ts';

const MAX_DELIVERY_ATTEMPTS = 3;
const RETRY_DELAY_MINUTES = 15;
const TICK_INTERVAL_MS = 60_000;

let isProcessing = false;
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let startupTimer: ReturnType<typeof setTimeout> | null = null;

export interface SchedulerTickSummary {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
  retried: number;
  surprisesChecked: number;
  surprisesSent: number;
  surprisesFailed: number;
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || '').replace(/\/$/, '');
}

async function processDueSurprises(referenceNow: Date): Promise<{
  checked: number;
  sent: number;
  failed: number;
}> {
  let checked = 0;
  let sent = 0;
  let failed = 0;

  const dueSurprises = await db
    .select({
      surprise: scheduledSurprises,
      birthday: birthdays,
    })
    .from(scheduledSurprises)
    .innerJoin(birthdays, eq(scheduledSurprises.birthdayId, birthdays.id))
    .where(
      and(
        eq(scheduledSurprises.status, 'scheduled'),
        lte(scheduledSurprises.scheduledFor, referenceNow),
      ),
    )
    .limit(50);

  checked = dueSurprises.length;

  for (const { surprise, birthday } of dueSurprises) {
    const dedupeKey = surprise.dedupeKey;
    const [existingLog] = await db
      .select({ id: notificationLogs.id, status: notificationLogs.status })
      .from(notificationLogs)
      .where(eq(notificationLogs.dedupeKey, dedupeKey))
      .limit(1);

    if (existingLog && existingLog.status === 'sent') {
      await db
        .update(scheduledSurprises)
        .set({ status: 'sent', sentAt: new Date(), updatedAt: new Date() })
        .where(eq(scheduledSurprises.id, surprise.id));
      continue;
    }

    // Lock row as processing to avoid duplicate ticks
    await db
      .update(scheduledSurprises)
      .set({ status: 'processing', updatedAt: new Date() })
      .where(eq(scheduledSurprises.id, surprise.id));

    const attempt = surprise.attempts + 1;
    const targetYear = referenceNow.getUTCFullYear();
    const baseUrl = getAppBaseUrl();

    let cardRow: typeof birthdayCards.$inferSelect | null = null;
    if (surprise.cardId) {
      const [c] = await db
        .select()
        .from(birthdayCards)
        .where(
          and(eq(birthdayCards.id, surprise.cardId), eq(birthdayCards.userId, surprise.userId)),
        )
        .limit(1);
      cardRow = c ?? null;
    }

    const shareUrl = cardRow && baseUrl ? `${baseUrl}/card/${cardRow.shareToken}` : null;
    void shareUrl;
    let channel: string = 'surprise_reminder';
    const recipient: string | null = null;
    let delivered = false;
    let skipped = false;
    let errorMessage = '';

    if (surprise.surpriseType === 'email_card') {
      // Legacy scheduled email birthday cards are discontinued; email is reserved for gift order transactions.
      skipped = true;
      errorMessage =
        'Scheduled email birthday cards have been discontinued. Share wishes via WhatsApp or social media instead.';
    } else if (surprise.surpriseType === 'whatsapp_reminder') {
      // Deliver a Web Push reminder prompting the sender to open WhatsApp (Click to Chat / PNG share).
      channel = 'surprise_reminder';
      const pushRes = await sendPushToUser(surprise.userId, {
        title: surprise.title,
        body:
          surprise.message ||
          `Time to send your birthday WhatsApp message to ${birthday.personName}.`,
        tag: dedupeKey,
        url: `/?view=cards`,
        birthdayId: birthday.id,
      });
      if (pushRes.totalAttempted === 0) {
        skipped = true;
        errorMessage = 'No active push devices registered to deliver this reminder.';
      } else {
        delivered = pushRes.deliveredCount > 0;
        errorMessage = pushRes.errors.join(' | ');
      }
    } else {
      // cake_reminder | gift_reminder | scheduled_wish -> Web Push reminder to the owner
      channel = 'surprise_reminder';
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
        skipped = true;
        errorMessage = 'No active push devices registered to deliver this reminder.';
      } else {
        delivered = pushRes.deliveredCount > 0;
        errorMessage = pushRes.errors.join(' | ');
      }
    }

    if (delivered) {
      await db
        .insert(notificationLogs)
        .values({
          userId: surprise.userId,
          birthdayId: birthday.id,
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
        })
        .onConflictDoUpdate({
          target: notificationLogs.dedupeKey,
          set: {
            status: 'sent',
            attempts: attempt,
            errorMessage: '',
            sentAt: new Date(),
          },
        });

      await db
        .update(scheduledSurprises)
        .set({
          status: 'sent',
          attempts: attempt,
          errorMessage: '',
          sentAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(scheduledSurprises.id, surprise.id));

      sent += 1;
    } else if (skipped) {
      await db
        .insert(notificationLogs)
        .values({
          userId: surprise.userId,
          birthdayId: birthday.id,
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
        })
        .onConflictDoNothing({ target: notificationLogs.dedupeKey });

      await db
        .update(scheduledSurprises)
        .set({
          status: 'skipped',
          attempts: attempt,
          errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(scheduledSurprises.id, surprise.id));
    } else if (attempt < surprise.maxAttempts) {
      const retryAt = new Date(referenceNow.getTime() + RETRY_DELAY_MINUTES * 60_000 * attempt);
      await db
        .update(scheduledSurprises)
        .set({
          status: 'scheduled',
          attempts: attempt,
          scheduledFor: retryAt,
          errorMessage: `${errorMessage} (retry ${attempt}/${surprise.maxAttempts} scheduled)`,
          updatedAt: new Date(),
        })
        .where(eq(scheduledSurprises.id, surprise.id));
    } else {
      await db
        .insert(notificationLogs)
        .values({
          userId: surprise.userId,
          birthdayId: birthday.id,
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
        })
        .onConflictDoUpdate({
          target: notificationLogs.dedupeKey,
          set: {
            status: 'failed',
            attempts: attempt,
            errorMessage,
            sentAt: new Date(),
          },
        });

      await db
        .update(scheduledSurprises)
        .set({
          status: 'failed',
          attempts: attempt,
          errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(scheduledSurprises.id, surprise.id));

      failed += 1;
    }
  }

  return { checked, sent, failed };
}

/**
 * Processes due reminders and scheduled surprises across all users.
 * Idempotency is guaranteed by UNIQUE `dedupe_key` constraints.
 */
export async function processDueReminders(
  referenceNow: Date = new Date(),
): Promise<SchedulerTickSummary> {
  if (isProcessing) {
    return {
      checked: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      retried: 0,
      surprisesChecked: 0,
      surprisesSent: 0,
      surprisesFailed: 0,
    };
  }

  isProcessing = true;
  const summary: SchedulerTickSummary = {
    checked: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    retried: 0,
    surprisesChecked: 0,
    surprisesSent: 0,
    surprisesFailed: 0,
  };

  try {
    const dueRows = await db
      .select({
        reminder: reminders,
        birthday: birthdays,
      })
      .from(reminders)
      .innerJoin(birthdays, eq(reminders.birthdayId, birthdays.id))
      .where(and(eq(reminders.isPaused, false), lte(reminders.nextRunAt, referenceNow)))
      .limit(100);

    summary.checked = dueRows.length;

    for (const { reminder, birthday } of dueRows) {
      const details = computeBirthdayDetails(
        birthday.birthMonth,
        birthday.birthDay,
        birthday.birthYear,
        reminder.timezone,
        reminder.nextRunAt ?? referenceNow,
      );
      const targetYear = details.targetYear;
      const dedupeKey = buildReminderDedupeKey(reminder.id, targetYear, reminder.daysBefore);

      const [existingLog] = await db
        .select({ id: notificationLogs.id, status: notificationLogs.status })
        .from(notificationLogs)
        .where(eq(notificationLogs.dedupeKey, dedupeKey))
        .limit(1);

      if (existingLog && (existingLog.status === 'sent' || existingLog.status === 'skipped')) {
        const nextOcc = computeNextReminderUtc({
          birthMonth: birthday.birthMonth,
          birthDay: birthday.birthDay,
          daysBefore: reminder.daysBefore,
          notifyTime: reminder.notifyTime,
          timezone: reminder.timezone,
          referenceNow,
          minTargetYear: targetYear + 1,
        });
        await db
          .update(reminders)
          .set({
            nextRunAt: nextOcc.nextRunAtUtc,
            lastSentYear: targetYear,
            failedAttempts: 0,
            updatedAt: new Date(),
          })
          .where(eq(reminders.id, reminder.id));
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
      const dispatch = await sendPushToUser(reminder.userId, {
        title,
        body,
        tag: dedupeKey,
        url: `/?view=birthdays&highlight=${birthday.id}`,
        birthdayId: birthday.id,
      });

      if (dispatch.totalAttempted === 0) {
        await db
          .insert(notificationLogs)
          .values({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            targetYear,
            channel: 'web_push',
            title,
            body,
            status: 'skipped',
            attempts: currentAttempt,
            errorMessage: 'No active push notification devices registered.',
            dedupeKey,
          })
          .onConflictDoNothing({ target: notificationLogs.dedupeKey });

        const nextOcc = computeNextReminderUtc({
          birthMonth: birthday.birthMonth,
          birthDay: birthday.birthDay,
          daysBefore: reminder.daysBefore,
          notifyTime: reminder.notifyTime,
          timezone: reminder.timezone,
          referenceNow,
          minTargetYear: targetYear + 1,
        });

        await db
          .update(reminders)
          .set({
            nextRunAt: nextOcc.nextRunAtUtc,
            lastSentYear: targetYear,
            failedAttempts: 0,
            updatedAt: new Date(),
          })
          .where(eq(reminders.id, reminder.id));

        summary.skipped += 1;
        continue;
      }

      if (dispatch.deliveredCount > 0) {
        const logStatus = 'sent';
        const errNote = dispatch.errors.length > 0 ? dispatch.errors.join(' | ') : '';

        await db
          .insert(notificationLogs)
          .values({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            targetYear,
            channel: 'web_push',
            title,
            body,
            status: logStatus,
            attempts: currentAttempt,
            errorMessage: errNote,
            dedupeKey,
          })
          .onConflictDoUpdate({
            target: notificationLogs.dedupeKey,
            set: {
              status: logStatus,
              attempts: currentAttempt,
              errorMessage: errNote,
              sentAt: new Date(),
            },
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

        await db
          .update(reminders)
          .set({
            nextRunAt: nextOcc.nextRunAtUtc,
            lastSentYear: targetYear,
            failedAttempts: 0,
            updatedAt: new Date(),
          })
          .where(eq(reminders.id, reminder.id));

        summary.sent += 1;
        continue;
      }

      const errorText =
        dispatch.errors.join(' | ') || 'Push delivery failed on all registered devices.';
      if (currentAttempt < MAX_DELIVERY_ATTEMPTS) {
        const retryAt = new Date(
          referenceNow.getTime() + RETRY_DELAY_MINUTES * 60_000 * currentAttempt,
        );
        await db
          .update(reminders)
          .set({
            failedAttempts: currentAttempt,
            nextRunAt: retryAt,
            updatedAt: new Date(),
          })
          .where(eq(reminders.id, reminder.id));

        await db
          .insert(notificationLogs)
          .values({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            targetYear,
            channel: 'web_push',
            title,
            body,
            status: 'failed',
            attempts: currentAttempt,
            errorMessage: `${errorText} (retry scheduled)`,
            dedupeKey,
          })
          .onConflictDoUpdate({
            target: notificationLogs.dedupeKey,
            set: {
              status: 'failed',
              attempts: currentAttempt,
              errorMessage: `${errorText} (retry scheduled)`,
              sentAt: new Date(),
            },
          });

        summary.retried += 1;
      } else {
        await db
          .insert(notificationLogs)
          .values({
            userId: reminder.userId,
            birthdayId: birthday.id,
            reminderId: reminder.id,
            targetYear,
            channel: 'web_push',
            title,
            body,
            status: 'failed',
            attempts: currentAttempt,
            errorMessage: errorText,
            dedupeKey,
          })
          .onConflictDoUpdate({
            target: notificationLogs.dedupeKey,
            set: {
              status: 'failed',
              attempts: currentAttempt,
              errorMessage: errorText,
              sentAt: new Date(),
            },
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

        await db
          .update(reminders)
          .set({
            nextRunAt: nextOcc.nextRunAtUtc,
            failedAttempts: 0,
            updatedAt: new Date(),
          })
          .where(eq(reminders.id, reminder.id));

        summary.failed += 1;
      }
    }

    const surpriseSummary = await processDueSurprises(referenceNow);
    summary.surprisesChecked = surpriseSummary.checked;
    summary.surprisesSent = surpriseSummary.sent;
    summary.surprisesFailed = surpriseSummary.failed;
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
