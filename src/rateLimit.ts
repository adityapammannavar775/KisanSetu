import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { getCollections, isDbConnected } from './db.ts';

interface RateLimitRecord {
  timestamps: number[];
}

interface AuthenticatedLikeRequest extends Request {
  authUser?: { uid?: string };
}

function hashId(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 24);
}

function getClientKey(req: AuthenticatedLikeRequest, keyBy: 'ip' | 'uid-or-ip' | 'uid'): string {
  const uid = req.authUser?.uid;
  const ip = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
  if (keyBy === 'uid' && uid) return `u:${hashId(uid)}`;
  if (keyBy === 'uid-or-ip' && uid) return `u:${hashId(uid)}`;
  return `ip:${hashId(ip)}`;
}

export function createRateLimiter(options: {
  name?: string;
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
  keyBy?: 'ip' | 'uid-or-ip' | 'uid';
  message?: string;
}) {
  const {
    name = 'default',
    windowMs,
    maxRequests,
    maxEntries = 10000,
    keyBy = 'uid-or-ip',
    message = 'Too many requests. Please wait a moment before trying again.',
  } = options;
  const memoryMap = new Map<string, RateLimitRecord>();

  // Opportunistic cleanup without keeping Node/serverless processes alive
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, record] of memoryMap.entries()) {
      record.timestamps = record.timestamps.filter((ts) => now - ts < windowMs);
      if (record.timestamps.length === 0) {
        memoryMap.delete(k);
      }
    }
  }, Math.min(Math.max(windowMs, 60 * 1000), 5 * 60 * 1000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  function checkMemory(clientKey: string, now: number): { allowed: boolean; retryAfterSeconds: number } {
    let record = memoryMap.get(clientKey);
    if (!record) {
      // Bound memory usage against distributed key floods
      if (memoryMap.size >= maxEntries) {
        const oldestKey = memoryMap.keys().next().value;
        if (oldestKey !== undefined) memoryMap.delete(oldestKey);
      }
      record = { timestamps: [] };
    } else {
      // Refresh LRU insertion order
      memoryMap.delete(clientKey);
    }

    record.timestamps = record.timestamps.filter((ts) => now - ts < windowMs);
    memoryMap.set(clientKey, record);

    if (record.timestamps.length >= maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.timestamps[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfterSeconds };
    }

    record.timestamps.push(now);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async function checkMongo(clientKey: string, now: number): Promise<{ allowed: boolean; retryAfterSeconds: number } | null> {
    if (!isDbConnected()) return null;
    const cols = getCollections();
    if (!cols?.rate_limits) return null;

    const bucket = Math.floor(now / windowMs);
    const key = `${name}:${bucket}:${clientKey}`;
    const resetAt = new Date((bucket + 1) * windowMs);

    try {
      const doc = await cols.rate_limits.findOneAndUpdate(
        { key },
        {
          $inc: { count: 1 },
          $setOnInsert: { resetAt },
        },
        { upsert: true, returnDocument: 'after' }
      );
      const count = doc?.count ?? 1;
      if (count > maxRequests) {
        const retryAfterSeconds = Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000));
        return { allowed: false, retryAfterSeconds };
      }
      return { allowed: true, retryAfterSeconds: 0 };
    } catch (err: unknown) {
      const code = (err as { code?: unknown })?.code;
      // Handle rare upsert duplicate-key race cleanly with a retry
      if (code === 11000) {
        try {
          const doc = await cols.rate_limits.findOneAndUpdate(
            { key },
            { $inc: { count: 1 } },
            { returnDocument: 'after' }
          );
          const count = doc?.count ?? 1;
          if (count > maxRequests) {
            const retryAfterSeconds = Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000));
            return { allowed: false, retryAfterSeconds };
          }
          return { allowed: true, retryAfterSeconds: 0 };
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  return async (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const clientKey = getClientKey(req as AuthenticatedLikeRequest, keyBy);

    // Prefer shared MongoDB limiter when connected; fall back to capped in-memory limiter otherwise
    const mongoResult = await checkMongo(clientKey, now);
    const result = mongoResult ?? checkMemory(clientKey, now);

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      return res.status(429).json({
        error: 'Too Many Requests',
        message,
        reply: message,
      });
    }

    next();
  };
}
