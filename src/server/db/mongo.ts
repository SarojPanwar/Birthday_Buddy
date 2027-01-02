import { MongoClient, ObjectId, ServerApiVersion, type Collection, type Db } from 'mongodb';

export interface MongoUserDocument {
  _id?: ObjectId;
  id: number;
  username: string;
  email: string; // normalized lowercase, unique
  passwordHash: string; // scrypt: salt:derivedKeyHex
  defaultTimezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoSessionDocument {
  _id?: ObjectId;
  tokenHash: string; // SHA-256 hex of opaque session token
  userId: number;
  rememberMe: boolean;
  expiresAt: Date;
  createdAt: Date;
}

export interface MongoPasswordResetTokenDocument {
  _id?: ObjectId;
  tokenHash: string; // SHA-256 hex of opaque reset token
  userId: number;
  expiresAt: Date;
  createdAt: Date;
}

export interface MongoBirthdayDocument {
  _id?: ObjectId;
  id: number;
  userId: number;
  personName: string;
  birthMonth: number;
  birthDay: number;
  birthYear: number | null;
  relationship: string;
  notes: string;
  // Optional private recipient contact & delivery address fields
  fullName: string | null;
  phone: string | null;
  email: string | null;
  whatsappNumber: string | null;
  deliveryAddress: string | null;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoReminderDocument {
  _id?: ObjectId;
  id: number;
  userId: number;
  birthdayId: number;
  daysBefore: number;
  notifyTime: string;
  timezone: string;
  customMessage: string;
  isPaused: boolean;
  nextRunAt: Date | null;
  lastSentYear: number | null;
  failedAttempts: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoBirthdayCardDocument {
  _id?: ObjectId;
  id: number;
  userId: number;
  birthdayId: number | null;
  title: string;
  category: string;
  templateId: string;
  recipientName: string;
  senderName: string;
  message: string;
  bgColor: string;
  accentColor: string;
  textColor: string;
  fontFamily: string;
  decorationsJson: string;
  photoDataUrl: string | null;
  shareToken: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoScheduledSurpriseDocument {
  _id?: ObjectId;
  id: number;
  userId: number;
  birthdayId: number;
  cardId: number | null;
  surpriseType: string;
  title: string;
  message: string;
  recipientWhatsapp: string | null;
  whatsappConsent: boolean;
  deliveryAddressSnapshot: string | null;
  scheduledFor: Date;
  timezone: string;
  status: 'scheduled' | 'processing' | 'sent' | 'failed' | 'skipped' | 'cancelled';
  attempts: number;
  maxAttempts: number;
  errorMessage: string;
  dedupeKey: string;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoPushSubscriptionDocument {
  _id?: ObjectId;
  id: number;
  userId: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  deviceLabel: string;
  userAgent: string;
  isActive: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
}

export interface MongoNotificationLogDocument {
  _id?: ObjectId;
  id: number;
  userId: number;
  birthdayId: number | null;
  reminderId: number | null;
  cardId: number | null;
  surpriseId: number | null;
  recipient: string | null;
  targetYear: number;
  channel: string;
  title: string;
  body: string;
  status: string;
  attempts: number;
  errorMessage: string;
  dedupeKey: string;
  sentAt: Date;
}

export interface MongoAppConfigDocument {
  _id?: ObjectId;
  key: string;
  value: string;
  updatedAt: Date;
}

export interface MongoDailyQuotaDocument {
  _id?: ObjectId;
  key: string; // `${userId}:${bucket}:${dayKey}`
  userId: number;
  bucket: string;
  dayKey: string; // YYYY-MM-DD (UTC)
  count: number;
  expiresAt: Date;
}

interface MongoCounterDocument {
  _id: string;
  seq: number;
}

export class MongoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MongoConfigError';
  }
}

export function classifyMongoError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (/ssl alert number 80|tlsv1 alert internal error|ssl3_read_bytes/i.test(raw)) {
    return 'MongoDB Atlas blocked the connection from this server IP (TLS alert 80). In MongoDB Atlas → Security → Network Access, click "Add IP Address" → "Allow Access from Anywhere" (0.0.0.0/0), wait ~1 minute for it to activate, and try again.';
  }
  if (/authentication failed|bad auth/i.test(raw)) {
    return 'MongoDB authentication failed. Double-check the username and password in MONGODB_URI (and URL-encode special characters in the password).';
  }
  if (/enotfound|querysrv|getaddrinfo/i.test(raw)) {
    return 'Could not resolve the MongoDB Atlas hostname. Verify your MONGODB_URI connection string.';
  }
  if (/server selection timed out|etimedout/i.test(raw)) {
    return 'MongoDB connection timed out. Check that your Atlas cluster is active (not paused) and allows 0.0.0.0/0 in Network Access.';
  }
  return 'Unable to reach MongoDB right now. Please check your connection settings and try again.';
}

const DEFAULT_DB_NAME = 'Birthday_Buddy';
const DEFAULT_BIRTHDAYS_COLLECTION = 'birthdays';

let cachedClient: MongoClient | null = null;
let cachedClientPromise: Promise<MongoClient> | null = null;
let cachedUri: string | null = null;
let indexesPromise: Promise<void> | null = null;

function readMongoConfig(): { uri: string; dbName: string; birthdaysCollection: string } {
  const uri = (process.env['MONGODB_URI'] || '').trim();
  const dbName = (process.env['MONGODB_DB_NAME'] || DEFAULT_DB_NAME).trim() || DEFAULT_DB_NAME;
  const birthdaysCollection =
    (process.env['MONGODB_COLLECTION_NAME'] || DEFAULT_BIRTHDAYS_COLLECTION).trim() ||
    DEFAULT_BIRTHDAYS_COLLECTION;

  if (!uri) {
    throw new MongoConfigError(
      'MongoDB is not configured on the server. Add MONGODB_URI in Settings → Secrets.',
    );
  }

  return { uri, dbName, birthdaysCollection };
}

export function isMongoConfigured(): boolean {
  return Boolean(process.env['MONGODB_URI']?.trim());
}

export function getBirthdaysCollectionName(): string {
  return (
    (process.env['MONGODB_COLLECTION_NAME'] || DEFAULT_BIRTHDAYS_COLLECTION).trim() ||
    DEFAULT_BIRTHDAYS_COLLECTION
  );
}

async function getMongoClient(uri: string): Promise<MongoClient> {
  if (cachedClient && cachedUri === uri) {
    return cachedClient;
  }

  if (cachedClientPromise && cachedUri === uri) {
    return cachedClientPromise;
  }

  if (cachedClient && cachedUri !== uri) {
    await cachedClient.close().catch(() => undefined);
    cachedClient = null;
    cachedClientPromise = null;
    indexesPromise = null;
  }

  cachedUri = uri;
  const isSrv = uri.startsWith('mongodb+srv://');
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
    maxPoolSize: 10,
    ...(isSrv ? { tls: true } : {}),
    serverApi: {
      version: ServerApiVersion.v1,
      strict: true,
      deprecationErrors: true,
    },
  });

  cachedClientPromise = client
    .connect()
    .then((connected) => {
      cachedClient = connected;
      return connected;
    })
    .catch((err) => {
      cachedClient = null;
      cachedClientPromise = null;
      cachedUri = null;
      indexesPromise = null;
      throw err;
    });

  return cachedClientPromise;
}

async function ensureIndexes(db: Db, birthdaysCollection: string): Promise<void> {
  if (indexesPromise) {
    return indexesPromise;
  }

  indexesPromise = (async () => {
    try {
      await Promise.all([
        db.collection('users').createIndex({ email: 1 }, { unique: true }),
        db.collection('users').createIndex({ id: 1 }, { unique: true }),
        db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection('sessions').createIndex({ userId: 1 }),
        db.collection('password_reset_tokens').createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection('password_reset_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection('password_reset_tokens').createIndex({ userId: 1 }),
        db.collection(birthdaysCollection).createIndex({ id: 1 }, { unique: true, sparse: true }),
        db.collection(birthdaysCollection).createIndex({ userId: 1, birthMonth: 1, birthDay: 1 }),
        db.collection('reminders').createIndex({ id: 1 }, { unique: true }),
        db.collection('reminders').createIndex({ userId: 1 }),
        db.collection('reminders').createIndex({ birthdayId: 1 }),
        db.collection('reminders').createIndex({ isPaused: 1, nextRunAt: 1 }),
        db.collection('birthday_cards').createIndex({ id: 1 }, { unique: true }),
        db.collection('birthday_cards').createIndex({ shareToken: 1 }, { unique: true }),
        db.collection('birthday_cards').createIndex({ userId: 1, updatedAt: -1 }),
        db.collection('scheduled_surprises').createIndex({ id: 1 }, { unique: true }),
        db.collection('scheduled_surprises').createIndex({ dedupeKey: 1 }, { unique: true }),
        db.collection('scheduled_surprises').createIndex({ status: 1, scheduledFor: 1 }),
        db.collection('scheduled_surprises').createIndex({ userId: 1 }),
        db.collection('push_subscriptions').createIndex({ id: 1 }, { unique: true }),
        db.collection('push_subscriptions').createIndex({ endpoint: 1 }, { unique: true }),
        db.collection('push_subscriptions').createIndex({ userId: 1, isActive: 1 }),
        db.collection('notification_logs').createIndex({ id: 1 }, { unique: true }),
        db.collection('notification_logs').createIndex({ dedupeKey: 1 }, { unique: true }),
        db.collection('notification_logs').createIndex({ userId: 1, sentAt: -1 }),
        db.collection('app_configs').createIndex({ key: 1 }, { unique: true }),
        db.collection('daily_quotas').createIndex({ key: 1 }, { unique: true }),
        db.collection('daily_quotas').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
    } catch (err) {
      indexesPromise = null;
      console.error('MongoDB index setup warning:', classifyMongoError(err));
    }
  })();

  return indexesPromise;
}

export async function getMongoDb(): Promise<Db> {
  const { uri, dbName, birthdaysCollection } = readMongoConfig();
  const client = await getMongoClient(uri);
  const db = client.db(dbName);
  await ensureIndexes(db, birthdaysCollection);
  return db;
}

export async function getNextSequenceId(name: string): Promise<number> {
  const db = await getMongoDb();
  const counters = db.collection<MongoCounterDocument>('counters');
  const result = await counters.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  );
  if (!result || typeof result.seq !== 'number') {
    throw new Error(`Unable to allocate ID for ${name}.`);
  }
  return result.seq;
}

export async function getUsersCollection(): Promise<Collection<MongoUserDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoUserDocument>('users');
}

export async function getSessionsCollection(): Promise<Collection<MongoSessionDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoSessionDocument>('sessions');
}

export async function getPasswordResetTokensCollection(): Promise<
  Collection<MongoPasswordResetTokenDocument>
> {
  const db = await getMongoDb();
  return db.collection<MongoPasswordResetTokenDocument>('password_reset_tokens');
}

export async function getBirthdaysCollection(): Promise<Collection<MongoBirthdayDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoBirthdayDocument>(getBirthdaysCollectionName());
}

export async function getRemindersCollection(): Promise<Collection<MongoReminderDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoReminderDocument>('reminders');
}

export async function getCardsCollection(): Promise<Collection<MongoBirthdayCardDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoBirthdayCardDocument>('birthday_cards');
}

export async function getSurprisesCollection(): Promise<Collection<MongoScheduledSurpriseDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoScheduledSurpriseDocument>('scheduled_surprises');
}

export async function getPushSubscriptionsCollection(): Promise<
  Collection<MongoPushSubscriptionDocument>
> {
  const db = await getMongoDb();
  return db.collection<MongoPushSubscriptionDocument>('push_subscriptions');
}

export async function getNotificationLogsCollection(): Promise<
  Collection<MongoNotificationLogDocument>
> {
  const db = await getMongoDb();
  return db.collection<MongoNotificationLogDocument>('notification_logs');
}

export async function getAppConfigsCollection(): Promise<Collection<MongoAppConfigDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoAppConfigDocument>('app_configs');
}

export async function getDailyQuotasCollection(): Promise<Collection<MongoDailyQuotaDocument>> {
  const db = await getMongoDb();
  return db.collection<MongoDailyQuotaDocument>('daily_quotas');
}

export function formatBirthdayDateForEntry(
  birthMonth: number,
  birthDay: number,
  birthYear: number | null,
): string {
  const mm = String(birthMonth).padStart(2, '0');
  const dd = String(birthDay).padStart(2, '0');
  return birthYear ? `${birthYear}-${mm}-${dd}` : `${mm}-${dd}`;
}

export function parseMongoObjectId(rawId: string | string[] | undefined): ObjectId | null {
  if (typeof rawId !== 'string' || !/^[a-fA-F0-9]{24}$/.test(rawId)) {
    return null;
  }
  return new ObjectId(rawId);
}

export async function closeMongoClient(): Promise<void> {
  const client = cachedClient;
  cachedClient = null;
  cachedClientPromise = null;
  cachedUri = null;
  indexesPromise = null;
  if (client) {
    await client.close().catch(() => undefined);
  }
}
