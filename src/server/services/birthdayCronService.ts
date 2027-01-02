import crypto from 'node:crypto';
import {
  getPushSubscriptionsCollection,
  getUsersCollection,
} from '../db/mongo.ts';
import { sendPushToUser } from './pushService.ts';
import { processDueReminders, type SchedulerTickSummary } from './scheduler.ts';

/**
 * Delegates directly to the single shared notification-sending path (`processDueReminders`)
 * so cron and background interval ticks share identical deduplication, pause handling,
 * and per-user timezone/reminder time rules.
 */
export async function runDailyBirthdayPushCron(
  referenceNow: Date = new Date(),
): Promise<SchedulerTickSummary> {
  const summary = await processDueReminders(referenceNow);
  console.log(
    `[cron:send-birthdays] completed at=${referenceNow.toISOString()} remindersSent=${summary.sent} defaultBirthdaysSent=${summary.defaultBirthdaysSent} surprisesSent=${summary.surprisesSent} skipped=${summary.skipped + summary.defaultBirthdaysSkipped} failed=${summary.failed + summary.surprisesFailed}`,
  );
  return summary;
}

export interface CronTestNotificationOptions {
  email?: string;
  userId?: number;
  title?: string;
  body?: string;
}

export interface CronTestNotificationSummary {
  targetedUsers: number;
  pushesSent: number;
  pushesFailed: number;
  subscriptionsRemoved: number;
  errors: string[];
}

export async function runCronTestNotification(
  options: CronTestNotificationOptions = {},
): Promise<CronTestNotificationSummary> {
  const userIds = new Set<number>();

  if (typeof options.userId === 'number' && Number.isSafeInteger(options.userId) && options.userId > 0) {
    userIds.add(options.userId);
  } else if (typeof options.email === 'string' && options.email.trim()) {
    const usersCol = await getUsersCollection();
    const user = await usersCol.findOne(
      { email: options.email.trim().toLowerCase() },
      { projection: { id: 1 } },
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

  const title =
    (typeof options.title === 'string' && options.title.trim()) || 'Birthday Buddy notification';
  const body =
    (typeof options.body === 'string' && options.body.trim()) ||
    'Your birthday notifications are working on this device.';

  let pushesSent = 0;
  let pushesFailed = 0;
  let subscriptionsRemoved = 0;
  const errors: string[] = [];

  for (const userId of userIds) {
    const dispatch = await sendPushToUser(userId, {
      title,
      body,
      tag: `cron-test-${crypto.randomUUID()}`,
      url: '/?view=notifications',
    });
    pushesSent += dispatch.deliveredCount;
    pushesFailed += dispatch.failedCount;
    subscriptionsRemoved += dispatch.deactivatedCount;
    if (dispatch.errors.length > 0) {
      errors.push(`userId=${userId}: ${dispatch.errors.join(' | ')}`);
    }
  }

  console.log(
    `[cron:test-notification] targetedUsers=${userIds.size} pushesSent=${pushesSent} pushesFailed=${pushesFailed} subsRemoved=${subscriptionsRemoved}`,
  );
  if (errors.length > 0) {
    console.error(`[cron:test-notification] errors: ${errors.join(' || ')}`);
  }

  return {
    targetedUsers: userIds.size,
    pushesSent,
    pushesFailed,
    subscriptionsRemoved,
    errors,
  };
}
