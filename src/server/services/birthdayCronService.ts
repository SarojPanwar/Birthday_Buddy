import crypto from 'node:crypto';
import { DateTime } from 'luxon';
import {
  getBirthdaysCollection,
  getNextSequenceId,
  getNotificationLogsCollection,
  getPushSubscriptionsCollection,
  getUsersCollection,
} from '../db/mongo.ts';
import { isLeapYear } from './birthdayMath.ts';
import { sendPushToUser } from './pushService.ts';

const IST_TIMEZONE = 'Asia/Kolkata';

export interface KolkataDateParts {
  year: number;
  month: number;
  day: number;
  dateString: string;
  isNonLeapFeb28: boolean;
}

export function getKolkataDateParts(referenceNow: Date = new Date()): KolkataDateParts {
  const ist = DateTime.fromJSDate(referenceNow, { zone: IST_TIMEZONE });
  return {
    year: ist.year,
    month: ist.month,
    day: ist.day,
    dateString: ist.toFormat('yyyy-MM-dd'),
    isNonLeapFeb28: ist.month === 2 && ist.day === 28 && !isLeapYear(ist.year),
  };
}

export interface DailyBirthdayCronSummary {
  dateChecked: string;
  timezone: string;
  matchesFound: number;
  usersMatched: number;
  usersWithSubscriptions: number;
  pushesSent: number;
  pushesFailed: number;
  subscriptionsRemoved: number;
  errors: string[];
}

export async function runDailyBirthdayPushCron(
  referenceNow: Date = new Date(),
): Promise<DailyBirthdayCronSummary> {
  const parts = getKolkataDateParts(referenceNow);
  const dateFilter = parts.isNonLeapFeb28
    ? {
        $or: [
          { birthMonth: 2, birthDay: 28 },
          { birthMonth: 2, birthDay: 29 },
        ],
      }
    : { birthMonth: parts.month, birthDay: parts.day };

  const birthdaysCol = await getBirthdaysCollection();
  const matchingBirthdays = await birthdaysCol.find(dateFilter).toArray();

  const byUser = new Map<number, typeof matchingBirthdays>();
  for (const b of matchingBirthdays) {
    const list = byUser.get(b.userId) ?? [];
    list.push(b);
    byUser.set(b.userId, list);
  }

  let usersWithSubscriptions = 0;
  let pushesSent = 0;
  let pushesFailed = 0;
  let subscriptionsRemoved = 0;
  const errors: string[] = [];

  const logsCol = await getNotificationLogsCollection();

  for (const [userId, userBirthdays] of byUser.entries()) {
    const names = userBirthdays.map((b) => b.personName).filter(Boolean);
    const title =
      userBirthdays.length === 1
        ? `It's ${names[0]}'s birthday today!`
        : `${userBirthdays.length} birthdays today!`;
    const body =
      userBirthdays.length === 1
        ? `Don't forget to send your wishes to ${names[0]}.`
        : `Celebrate with ${names.join(', ')} today.`;
    const tag = `cron-birthday-${parts.dateString}-u${userId}`;

    const dispatch = await sendPushToUser(userId, {
      title,
      body,
      tag,
      url: '/?view=birthdays',
      birthdayId: userBirthdays.length === 1 ? userBirthdays[0].id : null,
    });

    if (dispatch.totalAttempted > 0) {
      usersWithSubscriptions += 1;
    }
    pushesSent += dispatch.deliveredCount;
    pushesFailed += dispatch.failedCount;
    subscriptionsRemoved += dispatch.deactivatedCount;
    if (dispatch.errors.length > 0) {
      errors.push(`userId=${userId}: ${dispatch.errors.join(' | ')}`);
    }

    if (dispatch.totalAttempted > 0) {
      const logId = await getNextSequenceId('notification_logs');
      await logsCol.insertOne({
        id: logId,
        userId,
        birthdayId: userBirthdays.length === 1 ? userBirthdays[0].id : null,
        reminderId: null,
        cardId: null,
        surpriseId: null,
        recipient: null,
        targetYear: parts.year,
        channel: 'web_push',
        title,
        body,
        status: dispatch.deliveredCount > 0 ? 'sent' : 'failed',
        attempts: 1,
        errorMessage: dispatch.errors.join(' | '),
        dedupeKey: `${tag}-${crypto.randomUUID().slice(0, 8)}`,
        sentAt: new Date(),
      });
    }
  }

  console.log(
    `[cron:send-birthdays] date=${parts.dateString} (${IST_TIMEZONE}) matches=${matchingBirthdays.length} usersMatched=${byUser.size} usersWithSubs=${usersWithSubscriptions} pushesSent=${pushesSent} pushesFailed=${pushesFailed} subsRemoved=${subscriptionsRemoved}`,
  );
  if (errors.length > 0) {
    console.error(`[cron:send-birthdays] errors: ${errors.join(' || ')}`);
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
    errors,
  };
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
