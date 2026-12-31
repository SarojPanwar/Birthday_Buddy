import {
  getBirthdaysCollection,
  getCardsCollection,
  getNextSequenceId,
  getNotificationLogsCollection,
  getRemindersCollection,
  getSurprisesCollection,
  isMongoConfigured,
  type MongoNotificationLogDocument,
} from '../db/mongo.ts';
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
const STALE_LOCK_MS = 10 * 60_000; // 10 minutes
const NO_DEVICE_RETRY_MS = 4 * 60 * 60_000; // 4 hours while birthday window is still active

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
  recoveredLocks: number;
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

/**
 * Processes due reminders and scheduled surprises across all users directly from MongoDB.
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

    const surpriseSummary = await processDueSurprises(referenceNow);
    summary.surprisesChecked = surpriseSummary.checked;
    summary.surprisesSent = surpriseSummary.sent;
    summary.surprisesFailed = surpriseSummary.failed;
    summary.recoveredLocks = surpriseSummary.recoveredLocks;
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
