import { MongoClient, ObjectId, type Collection } from 'mongodb';

export interface MongoEntryDocument {
  _id?: ObjectId;
  ownerUid: string;
  name: string;
  dateOfBirth: string;
  relationship: string;
  personalNote: string;
  createdAt: Date;
  updatedAt?: Date;
}

export class MongoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MongoConfigError';
  }
}

interface MongoEnvConfig {
  uri: string;
  dbName: string;
  collectionName: string;
}

let cachedClient: MongoClient | null = null;
let cachedClientPromise: Promise<MongoClient> | null = null;
let cachedUri: string | null = null;

function readMongoConfig(): MongoEnvConfig {
  const uri = (process.env['MONGODB_URI'] || '').trim();
  const dbName = (process.env['MONGODB_DB_NAME'] || '').trim();
  const collectionName = (process.env['MONGODB_COLLECTION_NAME'] || '').trim();

  const missing: string[] = [];
  if (!uri) missing.push('MONGODB_URI');
  if (!dbName) missing.push('MONGODB_DB_NAME');
  if (!collectionName) missing.push('MONGODB_COLLECTION_NAME');

  if (missing.length > 0) {
    throw new MongoConfigError(
      `MongoDB is not configured on the server. Missing environment variable${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`,
    );
  }

  return { uri, dbName, collectionName };
}

export function isMongoConfigured(): boolean {
  return Boolean(
    process.env['MONGODB_URI']?.trim() &&
      process.env['MONGODB_DB_NAME']?.trim() &&
      process.env['MONGODB_COLLECTION_NAME']?.trim(),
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
  }

  cachedUri = uri;
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
    maxPoolSize: 10,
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
      throw err;
    });

  return cachedClientPromise;
}

export async function getEntriesCollection(): Promise<Collection<MongoEntryDocument>> {
  const { uri, dbName, collectionName } = readMongoConfig();
  const client = await getMongoClient(uri);
  return client.db(dbName).collection<MongoEntryDocument>(collectionName);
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
  if (client) {
    await client.close().catch(() => undefined);
  }
}
