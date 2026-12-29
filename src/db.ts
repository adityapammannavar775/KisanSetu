import { MongoClient, Db, Collection } from 'mongodb';
import dotenv from 'dotenv';

dotenv.config();

export interface UserSettings {
  lang?: string;
  theme?: 'light' | 'dark';
  notify?: boolean;
  auto?: boolean;
  rate?: number;
  about?: string;
  style?: 'simple' | 'detailed';
  age?: string;
  handle?: string;
  publicName?: string;
}

export interface UserDoc {
  uid: string;
  email?: string;
  phoneNumber?: string;
  displayName?: string;
  district?: string;
  primaryCrop?: string;
  preferredLanguage?: 'en' | 'kn' | 'hi';
  settings?: UserSettings;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChatDoc {
  chatId: string;
  uid: string;
  title: string;
  language: string;
  archived?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageDoc {
  chatId: string;
  uid: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  imageUrl?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

export interface UploadDoc {
  uploadId: string;
  chatId?: string;
  uid: string;
  filename: string;
  originalName: string;
  mimetype: string;
  size: number;
  diagnosis?: unknown;
  createdAt: Date;
}

export interface FeedbackDoc {
  feedbackId?: string;
  uid: string;
  chatId?: string;
  messageId?: string;
  rating?: number;
  comment?: string;
  createdAt: Date;
}

export interface MandiPriceDoc {
  crop: string;
  market: string;
  district: string;
  state: string;
  minPrice: number;
  maxPrice: number;
  modalPrice: number;
  date: string;
  source?: string;
}

export interface TimetableDayDoc {
  day: string;
  task: string;
  reason: string;
}

export interface TimetableDoc {
  timetableId: string;
  uid: string;
  crop: string;
  sowingDate: string;
  soil: string;
  irrigationType: string;
  district: string;
  language: string;
  timetable: TimetableDayDoc[];
  createdAt: Date;
}

export interface NearbySearchDoc {
  searchId: string;
  uid: string;
  category: string;
  place: string; // typed village or district only; GPS coordinates are never stored
  createdAt: Date;
}

export interface SchemeLinkDoc {
  label: string;
  url: string;
}

export interface SchemeDoc {
  schemeKey: string;
  cat: string;
  level: string;
  name: string;
  desc: string;
  links: SchemeLinkDoc[];
  checkedDate: string;
  sourceFile: string;
  sortOrder: number;
  updatedAt: Date;
}

export interface PluginLinkDoc {
  key: string;
  group: 'weather' | 'rental' | 'mandi' | 'schemes' | 'groundwater';
  label: string;
  url: string;
  description?: string;
  sortOrder: number;
  updatedAt: Date;
}

export interface PluginConfigDoc {
  key: string;
  title: string;
  data: Record<string, unknown>;
  updatedAt: Date;
}

export interface RateLimitDoc {
  key: string;
  count: number;
  resetAt: Date;
}

export interface Collections {
  users: Collection<UserDoc>;
  chats: Collection<ChatDoc>;
  messages: Collection<MessageDoc>;
  uploads: Collection<UploadDoc>;
  feedback: Collection<FeedbackDoc>;
  mandi_prices: Collection<MandiPriceDoc>;
  timetables: Collection<TimetableDoc>;
  nearby_searches: Collection<NearbySearchDoc>;
  schemes: Collection<SchemeDoc>;
  plugin_links: Collection<PluginLinkDoc>;
  plugins: Collection<PluginConfigDoc>;
  rate_limits: Collection<RateLimitDoc>;
}

const DATABASE_NAME = 'kisansetu';
let client: MongoClient | null = null;
let db: Db | null = null;
let collections: Collections | null = null;
let isConnected = false;
let lastError: string | null = null;

export async function connectToDatabase(): Promise<{ isConnected: boolean; error?: string }> {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    const errorMsg = 'MONGODB_URI is not set in environment. Database is disconnected.';
    console.warn(`[KisanSetu DB] ${errorMsg}`);
    isConnected = false;
    lastError = errorMsg;
    return { isConnected: false, error: errorMsg };
  }

  try {
    if (!client) {
      client = new MongoClient(uri, {
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
      });
    }

    await client.connect();
    db = client.db(DATABASE_NAME);

    // Initialize collections
    const usersCol = db.collection<UserDoc>('users');
    const chatsCol = db.collection<ChatDoc>('chats');
    const messagesCol = db.collection<MessageDoc>('messages');
    const uploadsCol = db.collection<UploadDoc>('uploads');
    const feedbackCol = db.collection<FeedbackDoc>('feedback');
    const mandiPricesCol = db.collection<MandiPriceDoc>('mandi_prices');
    const timetablesCol = db.collection<TimetableDoc>('timetables');
    const nearbySearchesCol = db.collection<NearbySearchDoc>('nearby_searches');
    const schemesCol = db.collection<SchemeDoc>('schemes');
    const pluginLinksCol = db.collection<PluginLinkDoc>('plugin_links');
    const pluginsCol = db.collection<PluginConfigDoc>('plugins');
    const rateLimitsCol = db.collection<RateLimitDoc>('rate_limits');

    collections = {
      users: usersCol,
      chats: chatsCol,
      messages: messagesCol,
      uploads: uploadsCol,
      feedback: feedbackCol,
      mandi_prices: mandiPricesCol,
      timetables: timetablesCol,
      nearby_searches: nearbySearchesCol,
      schemes: schemesCol,
      plugin_links: pluginLinksCol,
      plugins: pluginsCol,
      rate_limits: rateLimitsCol,
    };

    // Create required indexes: on uid, chatId, and unique keys for idempotent plugins data
    await Promise.all([
      usersCol.createIndex({ uid: 1 }, { unique: true, background: true }),
      chatsCol.createIndex({ uid: 1 }, { background: true }),
      chatsCol.createIndex({ chatId: 1 }, { unique: true, background: true }),
      messagesCol.createIndex({ chatId: 1 }, { background: true }),
      messagesCol.createIndex({ uid: 1 }, { background: true }),
      messagesCol.createIndex({ chatId: 1, createdAt: 1 }, { background: true }),
      uploadsCol.createIndex({ uid: 1 }, { background: true }),
      uploadsCol.createIndex({ chatId: 1 }, { background: true }),
      feedbackCol.createIndex({ uid: 1 }, { background: true }),
      feedbackCol.createIndex({ chatId: 1 }, { background: true }),
      mandiPricesCol.createIndex({ crop: 1, district: 1 }, { background: true }),
      timetablesCol.createIndex({ uid: 1, createdAt: -1 }, { background: true }),
      timetablesCol.createIndex({ timetableId: 1 }, { unique: true, background: true }),
      nearbySearchesCol.createIndex({ uid: 1, createdAt: -1 }, { background: true }),
      nearbySearchesCol.createIndex({ searchId: 1 }, { unique: true, background: true }),
      schemesCol.createIndex({ schemeKey: 1 }, { unique: true, background: true }),
      schemesCol.createIndex({ sortOrder: 1 }, { background: true }),
      pluginLinksCol.createIndex({ key: 1 }, { unique: true, background: true }),
      pluginLinksCol.createIndex({ group: 1, sortOrder: 1 }, { background: true }),
      pluginsCol.createIndex({ key: 1 }, { unique: true, background: true }),
      rateLimitsCol.createIndex({ key: 1 }, { unique: true, background: true }),
      rateLimitsCol.createIndex({ resetAt: 1 }, { expireAfterSeconds: 0, background: true }),
    ]);

    isConnected = true;
    lastError = null;
    console.log(`[KisanSetu DB] Successfully connected to MongoDB database: "${DATABASE_NAME}" with all collections and indexes initialized.`);
    return { isConnected: true };
  } catch (err: unknown) {
    isConnected = false;
    const code = (err as { code?: unknown; name?: unknown })?.code;
    const label =
      typeof code === 'string' || typeof code === 'number'
        ? String(code)
        : err instanceof Error
          ? err.name
          : 'db_error';
    lastError = 'Database connection failed.';
    console.error(`[KisanSetu DB] Connection failed (${label}).`);
    return { isConnected: false, error: lastError };
  }
}

export function getDatabase(): Db | null {
  return db;
}

export function getCollections(): Collections | null {
  return collections;
}

export function isDbConnected(): boolean {
  return isConnected;
}

export async function checkDbHealth(): Promise<{
  connected: boolean;
}> {
  if (!isConnected || !db || !client) {
    return { connected: false };
  }

  try {
    // Run ping to verify live connection
    await db.command({ ping: 1 });
    return { connected: true };
  } catch (err: unknown) {
    isConnected = false;
    const code = (err as { code?: unknown; name?: unknown })?.code;
    const label =
      typeof code === 'string' || typeof code === 'number'
        ? String(code)
        : err instanceof Error
          ? err.name
          : 'db_error';
    lastError = 'Database health check failed.';
    console.error(`[KisanSetu DB] Health check failed (${label}).`);
    return { connected: false };
  }
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
    collections = null;
    isConnected = false;
  }
}
