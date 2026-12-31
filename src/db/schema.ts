import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  defaultTimezone: text('default_timezone').notNull().default('UTC'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const birthdays = pgTable(
  'birthdays',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    personName: text('person_name').notNull(),
    birthMonth: integer('birth_month').notNull(),
    birthDay: integer('birth_day').notNull(),
    birthYear: integer('birth_year'),
    relationship: text('relationship').notNull().default('Friend'),
    notes: text('notes').notNull().default(''),
    // Optional private recipient contact & delivery address fields
    fullName: text('full_name'),
    phone: text('phone'),
    email: text('email'),
    whatsappNumber: text('whatsapp_number'),
    deliveryAddress: text('delivery_address'),
    city: text('city'),
    state: text('state'),
    pinCode: text('pin_code'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('birthdays_user_id_idx').on(table.userId),
    index('birthdays_user_month_day_idx').on(table.userId, table.birthMonth, table.birthDay),
  ],
);

export const reminders = pgTable(
  'reminders',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    birthdayId: integer('birthday_id')
      .references(() => birthdays.id, { onDelete: 'cascade' })
      .notNull(),
    daysBefore: integer('days_before').notNull().default(0),
    notifyTime: text('notify_time').notNull().default('09:00'),
    timezone: text('timezone').notNull().default('UTC'),
    customMessage: text('custom_message').notNull().default(''),
    isPaused: boolean('is_paused').notNull().default(false),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }),
    lastSentYear: integer('last_sent_year'),
    failedAttempts: integer('failed_attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('reminders_user_id_idx').on(table.userId),
    index('reminders_birthday_id_idx').on(table.birthdayId),
    index('reminders_schedule_idx').on(table.isPaused, table.nextRunAt),
  ],
);

export const birthdayCards = pgTable(
  'birthday_cards',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    birthdayId: integer('birthday_id').references(() => birthdays.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    category: text('category').notNull().default('Friends'),
    templateId: text('template_id').notNull(),
    recipientName: text('recipient_name').notNull(),
    senderName: text('sender_name').notNull().default(''),
    message: text('message').notNull(),
    bgColor: text('bg_color').notNull().default('#fff1f2'),
    accentColor: text('accent_color').notNull().default('#e11d48'),
    textColor: text('text_color').notNull().default('#1f1629'),
    fontFamily: text('font_family').notNull().default('Plus Jakarta Sans'),
    decorationsJson: text('decorations_json').notNull().default('[]'),
    photoDataUrl: text('photo_data_url'),
    shareToken: text('share_token').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('birthday_cards_user_id_idx').on(table.userId),
    index('birthday_cards_birthday_id_idx').on(table.birthdayId),
  ],
);

export const scheduledSurprises = pgTable(
  'scheduled_surprises',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    birthdayId: integer('birthday_id')
      .references(() => birthdays.id, { onDelete: 'cascade' })
      .notNull(),
    cardId: integer('card_id').references(() => birthdayCards.id, { onDelete: 'set null' }),
    surpriseType: text('surprise_type').notNull(), // email_card | cake_reminder | gift_reminder | scheduled_wish | whatsapp_reminder
    title: text('title').notNull(),
    message: text('message').notNull().default(''),
    recipientEmail: text('recipient_email'),
    recipientWhatsapp: text('recipient_whatsapp'),
    whatsappConsent: boolean('whatsapp_consent').notNull().default(false),
    deliveryAddressSnapshot: text('delivery_address_snapshot'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(),
    timezone: text('timezone').notNull().default('UTC'),
    status: text('status').notNull().default('scheduled'), // scheduled | processing | sent | failed | skipped | cancelled
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    errorMessage: text('error_message').notNull().default(''),
    dedupeKey: text('dedupe_key').notNull().unique(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('scheduled_surprises_user_id_idx').on(table.userId),
    index('scheduled_surprises_due_idx').on(table.status, table.scheduledFor),
  ],
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    deviceLabel: text('device_label').notNull().default('Web Browser'),
    userAgent: text('user_agent').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (table) => [index('push_subscriptions_user_id_idx').on(table.userId)],
);

export const notificationLogs = pgTable(
  'notification_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    birthdayId: integer('birthday_id').references(() => birthdays.id, { onDelete: 'set null' }),
    reminderId: integer('reminder_id').references(() => reminders.id, { onDelete: 'set null' }),
    cardId: integer('card_id').references(() => birthdayCards.id, { onDelete: 'set null' }),
    surpriseId: integer('surprise_id').references(() => scheduledSurprises.id, {
      onDelete: 'set null',
    }),
    recipient: text('recipient'),
    targetYear: integer('target_year').notNull(),
    channel: text('channel').notNull().default('web_push'), // web_push | email | whatsapp_business | whatsapp_share_link | surprise_reminder
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(1),
    errorMessage: text('error_message').notNull().default(''),
    dedupeKey: text('dedupe_key').notNull().unique(),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('notification_logs_user_sent_idx').on(table.userId, table.sentAt),
    index('notification_logs_status_idx').on(table.status),
    index('notification_logs_channel_idx').on(table.userId, table.channel),
  ],
);

export const appConfigs = pgTable('app_configs', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  birthdays: many(birthdays),
  reminders: many(reminders),
  cards: many(birthdayCards),
  surprises: many(scheduledSurprises),
  pushSubscriptions: many(pushSubscriptions),
  notificationLogs: many(notificationLogs),
}));

export const birthdaysRelations = relations(birthdays, ({ one, many }) => ({
  owner: one(users, {
    fields: [birthdays.userId],
    references: [users.id],
  }),
  reminders: many(reminders),
  cards: many(birthdayCards),
  surprises: many(scheduledSurprises),
  notificationLogs: many(notificationLogs),
}));

export const remindersRelations = relations(reminders, ({ one, many }) => ({
  owner: one(users, {
    fields: [reminders.userId],
    references: [users.id],
  }),
  birthday: one(birthdays, {
    fields: [reminders.birthdayId],
    references: [birthdays.id],
  }),
  notificationLogs: many(notificationLogs),
}));

export const birthdayCardsRelations = relations(birthdayCards, ({ one, many }) => ({
  owner: one(users, {
    fields: [birthdayCards.userId],
    references: [users.id],
  }),
  birthday: one(birthdays, {
    fields: [birthdayCards.birthdayId],
    references: [birthdays.id],
  }),
  surprises: many(scheduledSurprises),
  notificationLogs: many(notificationLogs),
}));

export const scheduledSurprisesRelations = relations(scheduledSurprises, ({ one, many }) => ({
  owner: one(users, {
    fields: [scheduledSurprises.userId],
    references: [users.id],
  }),
  birthday: one(birthdays, {
    fields: [scheduledSurprises.birthdayId],
    references: [birthdays.id],
  }),
  card: one(birthdayCards, {
    fields: [scheduledSurprises.cardId],
    references: [birthdayCards.id],
  }),
  notificationLogs: many(notificationLogs),
}));

export const pushSubscriptionsRelations = relations(pushSubscriptions, ({ one }) => ({
  owner: one(users, {
    fields: [pushSubscriptions.userId],
    references: [users.id],
  }),
}));

export const notificationLogsRelations = relations(notificationLogs, ({ one }) => ({
  owner: one(users, {
    fields: [notificationLogs.userId],
    references: [users.id],
  }),
  birthday: one(birthdays, {
    fields: [notificationLogs.birthdayId],
    references: [birthdays.id],
  }),
  reminder: one(reminders, {
    fields: [notificationLogs.reminderId],
    references: [reminders.id],
  }),
  card: one(birthdayCards, {
    fields: [notificationLogs.cardId],
    references: [birthdayCards.id],
  }),
  surprise: one(scheduledSurprises, {
    fields: [notificationLogs.surpriseId],
    references: [scheduledSurprises.id],
  }),
}));
