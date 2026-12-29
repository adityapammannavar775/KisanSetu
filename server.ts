import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import dotenv from 'dotenv';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { connectToDatabase, checkDbHealth, getCollections, isDbConnected, type UserSettings } from './src/db.ts';
import { generateChatReply, generateCropTimetable, ChatRequestPayload } from './src/ai.ts';
import { createRateLimiter } from './src/rateLimit.ts';
import {
  requireAuth,
  isAdminUser,
  requireAdmin,
  tryDeleteAuthUser,
  isServiceAccountConfigured,
  getConfiguredProjectId,
  getConfiguredAdminEmails,
  type AuthenticatedRequest,
} from './src/auth.ts';
import { seedPluginsData } from './src/seed.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
const PORT = parseInt(process.env.PORT || '3000', 10);

// Security headers (CSP in report-only mode so existing inline scripts/preview iframe remain unbroken)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self), camera=(self)');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy-Report-Only',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.gstatic.com https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' data: blob:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://www.gstatic.com https://geocoding-api.open-meteo.com https://api.open-meteo.com; frame-ancestors 'self' https://*.ai.studio https://*.google.com; base-uri 'self'; form-action 'self'"
  );
  next();
});

// Prevent caching of private API responses in browsers or shared proxies
app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Defense-in-depth: block cross-origin browser mutations when an Origin header is supplied
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!rawHost) return next();
  try {
    const originHost = new URL(String(origin)).host.toLowerCase();
    if (originHost !== rawHost.toLowerCase()) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
  } catch {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  next();
});

// Minimal structured request logging (method, path only, status, duration — never query strings, IPs, tokens, or GPS)
app.use((req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api/')) return next();
  const started = Date.now();
  res.on('finish', () => {
    console.log(
      JSON.stringify({
        event: 'api_request',
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - started,
        env: process.env.NODE_ENV || 'development',
      })
    );
  });
  next();
});

// Ensure MongoDB connection is initialized lazily in serverless runtimes (e.g. Vercel)
let serverlessDbPromise: Promise<unknown> | null = null;
app.use('/api', async (req: Request, _res: Response, next: NextFunction) => {
  if (req.path === '/health' || isDbConnected()) return next();
  if (process.env.VERCEL && !serverlessDbPromise) {
    serverlessDbPromise = connectToDatabase()
      .then((res) => {
        if (!res.isConnected) serverlessDbPromise = null;
        return res;
      })
      .catch(() => {
        serverlessDbPromise = null;
        return null;
      });
  }
  if (serverlessDbPromise) {
    await serverlessDbPromise;
  }
  next();
});

// Route-specific request body limits (100kb default; 10mb chat images; 2mb CSV JSON import)
const defaultJsonParser = express.json({ limit: '100kb' });
const chatJsonParser = express.json({ limit: '10mb' });
const csvJsonParser = express.json({ limit: '2mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/chat' || req.path === '/api/mandi-prices/import') return next();
  return defaultJsonParser(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Early Content-Length guard matching each endpoint's cap
app.use((req: Request, res: Response, next: NextFunction) => {
  const contentLength = req.headers['content-length'];
  if (contentLength) {
    const len = parseInt(contentLength, 10);
    const maxBytes =
      req.path === '/api/chat'
        ? 10 * 1024 * 1024
        : req.path === '/api/analyse'
          ? 6 * 1024 * 1024
          : req.path === '/api/mandi-prices/import'
            ? 2 * 1024 * 1024
            : 100 * 1024;
    if (Number.isFinite(len) && len > maxBytes && !req.is('multipart/form-data')) {
      return res.status(413).json({
        error: 'Payload Too Large',
        message: 'Request payload exceeds the allowed size limit for this endpoint.',
      });
    }
  }
  next();
});

// Serve static assets from public folder (without auto-serving public/index.html)
app.use(express.static(path.resolve(__dirname, 'public'), { index: false }));

// HTML Routes: Login page served at "/"
app.get('/', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'kisansetu-login.html'));
});

app.get('/login', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'kisansetu-login.html'));
});

app.get('/kisansetu-login.html', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'kisansetu-login.html'));
});

// Home page routes
app.get('/home', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'kisansetu-home.html'));
});

app.get('/kisansetu-home.html', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'kisansetu-home.html'));
});

// Legal & privacy policy pages
app.get('/privacy', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'privacy.html'));
});

app.get('/privacy.html', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'privacy.html'));
});

app.get('/terms', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'terms.html'));
});

app.get('/terms.html', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'terms.html'));
});

// Helper: extract only a safe error label (code/status/name) for server logs — never log raw error objects or credentials
function safeErrorLabel(err: unknown): string {
  if (!err || typeof err !== 'object') return 'unknown_error';
  const rec = err as { status?: unknown; statusCode?: unknown; code?: unknown; name?: unknown };
  if (typeof rec.status === 'number' || typeof rec.status === 'string') return `status_${rec.status}`;
  if (typeof rec.statusCode === 'number' || typeof rec.statusCode === 'string') return `status_${rec.statusCode}`;
  if (typeof rec.code === 'string' && rec.code.trim()) return rec.code.trim();
  if (typeof rec.code === 'number') return String(rec.code);
  if (typeof rec.name === 'string' && rec.name.trim()) return rec.name.trim();
  return 'unknown_error';
}

// Shared rate limiters (MongoDB-backed when connected, capped memory fallback otherwise)
const healthRateLimiter = createRateLimiter({
  name: 'health_ip',
  windowMs: 60 * 1000,
  maxRequests: 60,
  keyBy: 'ip',
  message: 'Too many health check requests. Please slow down.',
});

const apiRateLimiter = createRateLimiter({
  name: 'api_rw',
  windowMs: 60 * 1000,
  maxRequests: 120,
  keyBy: 'uid-or-ip',
  message: 'Too many requests. Please wait a moment and try again.',
});

const adminRateLimiter = createRateLimiter({
  name: 'admin_write',
  windowMs: 60 * 1000,
  maxRequests: 10,
  keyBy: 'uid',
  message: 'Too many admin requests. Please wait a minute and try again.',
});

// Health check endpoint: minimal public liveness status only (no internals or errors)
app.get('/api/health', healthRateLimiter, async (_req: Request, res: Response) => {
  const dbHealth = await checkDbHealth();
  const isHealthy = dbHealth.connected;

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    service: 'KisanSetu',
    timestamp: new Date().toISOString(),
  });
});

// Rate limiters & daily per-user quotas for AI/TTS endpoints
const chatRateLimiter = createRateLimiter({
  name: 'ai_min',
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyBy: 'uid',
  message: 'You have sent too many requests. Please wait a moment before sending another message.',
});

const aiDailyQuota = createRateLimiter({
  name: 'ai_day',
  windowMs: 24 * 60 * 60 * 1000,
  maxRequests: 150,
  keyBy: 'uid',
  message: 'You have reached today’s limit for AI questions. Please try again tomorrow.',
});

const ttsRateLimiter = createRateLimiter({
  name: 'tts_min',
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyBy: 'uid',
  message: 'Too many voice requests. Please wait a moment and try again.',
});

const ttsDailyQuota = createRateLimiter({
  name: 'tts_day',
  windowMs: 24 * 60 * 60 * 1000,
  maxRequests: 150,
  keyBy: 'uid',
  message: 'You have reached today’s voice playback limit. Please try again tomorrow.',
});

// Module-scope Gemini audio client (TTS requires v1beta; SDK 3.0+ defaults to v1).
let audioAiClient: GoogleGenAI | null = null;
let audioAiKey: string | undefined;

function getAudioAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!audioAiClient || audioAiKey !== apiKey) {
    audioAiKey = apiKey;
    audioAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return audioAiClient;
}

const MAX_TTS_CHARS = 2000;

function hasRiffWavHeader(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  );
}

function parseSampleRate(mimeType: string): number {
  const match = mimeType.match(/rate\s*=\s*(\d+)/i);
  if (match) {
    const rate = parseInt(match[1], 10);
    if (Number.isFinite(rate) && rate >= 8000 && rate <= 96000) return rate;
  }
  return 24000;
}

function pcmToWav(pcmBuffer: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // Audio format: PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function sanitizeTtsErrorMessage(err: unknown): string {
  const status =
    (err as { status?: number; statusCode?: number })?.status ||
    (err as { statusCode?: number })?.statusCode;
  if (status === 429) {
    return 'Voice service is busy right now. Please try again in a moment.';
  }
  return 'Could not generate voice audio right now. Please try again.';
}

function normalizeTtsLanguage(raw: unknown): string {
  if (typeof raw !== 'string') return 'en-IN';
  const v = raw.trim().toLowerCase();
  if (v.startsWith('kn')) return 'kn-IN';
  if (v.startsWith('hi')) return 'hi-IN';
  return 'en-IN';
}

// Input sanitization helpers (prevent NoSQL operator injection & oversized fields)
function cleanString(value: unknown, maxLen = 500): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim().slice(0, maxLen);
}

function cleanChatId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) return undefined;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return undefined;
  return trimmed;
}

function cleanSettings(raw: unknown): UserSettings {
  const out: UserSettings = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const src = raw as Record<string, unknown>;

  const lang = cleanString(src.lang, 20);
  if (lang) out.lang = lang;

  if (src.theme === 'light' || src.theme === 'dark') {
    out.theme = src.theme;
  }
  if (typeof src.notify === 'boolean') out.notify = src.notify;
  if (typeof src.auto === 'boolean') out.auto = src.auto;
  if (typeof src.rate === 'number' && Number.isFinite(src.rate)) {
    out.rate = Math.min(1.5, Math.max(0.6, src.rate));
  }
  const about = cleanString(src.about, 2000);
  if (about !== undefined) out.about = about;

  if (src.style === 'simple' || src.style === 'detailed') {
    out.style = src.style;
  }
  if (src.age === '' || src.age === 'teen' || src.age === 'adult') {
    out.age = src.age;
  }
  const handle = cleanString(src.handle, 64);
  if (handle !== undefined) out.handle = handle;

  const publicName = cleanString(src.publicName, 100);
  if (publicName !== undefined) out.publicName = publicName;

  return out;
}

function sanitizeFilename(raw: unknown, fallback = 'crop-photo'): string {
  if (typeof raw !== 'string') return fallback;
  const base = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .split(/[\\/]/)
    .pop() || '';
  const cleaned = base.replace(/\.\.+/g, '.').replace(/[^a-zA-Z0-9._ -]/g, '_').trim().slice(0, 120);
  return cleaned && cleaned !== '.' ? cleaned : fallback;
}

function neutralizeCsvFormula(val: string): string {
  if (!val) return val;
  if (/^[=+\-@\t\r]/.test(val)) return `'${val}`;
  return val;
}

function requireDb(res: Response) {
  if (!isDbConnected()) {
    res.status(503).json({
      error: 'Database disconnected',
      message: 'MongoDB is not connected right now. Please try again later.',
    });
    return null;
  }
  const cols = getCollections();
  if (!cols) {
    res.status(503).json({
      error: 'Database unavailable',
      message: 'Database collections are not initialized.',
    });
    return null;
  }
  return cols;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function sniffImageMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF: GIF87a or GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

interface ValidatedImageFile {
  name: string;
  type: string;
  data: string;
  byteSize: number;
}

function validateImageAttachment(raw: {
  name?: unknown;
  type?: unknown;
  data?: unknown;
}): { ok: true; file: ValidatedImageFile } | { ok: false; status: number; message: string } {
  if (typeof raw.data !== 'string' || !raw.data.trim()) {
    return { ok: false, status: 400, message: 'Invalid image data.' };
  }

  let declaredMime = typeof raw.type === 'string' ? raw.type.toLowerCase().trim() : '';
  let base64Part = raw.data.trim();
  const dataUrlMatch = base64Part.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    declaredMime = dataUrlMatch[1].toLowerCase().trim();
    base64Part = dataUrlMatch[2];
  }

  if (!ALLOWED_IMAGE_MIMES.has(declaredMime)) {
    return {
      ok: false,
      status: 400,
      message: 'Only image files (JPEG, PNG, WebP, or GIF) are allowed.',
    };
  }

  // Fast upper-bound check before allocating full buffer
  const approxBytes = Math.floor((base64Part.length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BYTES + 64) {
    return {
      ok: false,
      status: 413,
      message: 'Each image must be 5 MB or smaller.',
    };
  }

  const buffer = Buffer.from(base64Part, 'base64');
  if (buffer.length === 0) {
    return { ok: false, status: 400, message: 'The uploaded image is empty.' };
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    return { ok: false, status: 413, message: 'Each image must be 5 MB or smaller.' };
  }

  const detectedMime = sniffImageMime(buffer);
  if (!detectedMime || !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    return {
      ok: false,
      status: 400,
      message: 'The uploaded file is not a valid image (JPEG, PNG, WebP, or GIF).',
    };
  }

  const safeName = sanitizeFilename(raw.name, 'crop-photo');
  return {
    ok: true,
    file: {
      name: safeName,
      type: detectedMime,
      data: `data:${detectedMime};base64,${buffer.toString('base64')}`,
      byteSize: buffer.length,
    },
  };
}

const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIMES.has((file.mimetype || '').toLowerCase())) {
      return cb(new Error('INVALID_IMAGE_TYPE'));
    }
    cb(null, true);
  },
});

// POST /api/analyse: Multipart crop photo analysis (images only, max 5 MB, auth required)
app.post('/api/analyse', requireAuth, chatRateLimiter, aiDailyQuota, (req: AuthenticatedRequest, res: Response) => {
  photoUpload.single('photo')(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const code = (uploadErr as { code?: string; message?: string })?.code;
      const msg = (uploadErr as { message?: string })?.message;
      if (code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'Image too large',
          message: 'Please upload an image that is 5 MB or smaller.',
        });
      }
      if (msg === 'INVALID_IMAGE_TYPE') {
        return res.status(400).json({
          error: 'Invalid file type',
          message: 'Only image files (JPEG, PNG, WebP, or GIF) are allowed.',
        });
      }
      return res.status(400).json({
        error: 'Upload failed',
        message: 'Could not read the uploaded photo.',
      });
    }

    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({
        error: 'Missing photo',
        message: 'Please attach a crop photo.',
      });
    }

    const detectedMime = sniffImageMime(file.buffer);
    if (!detectedMime || !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
      return res.status(400).json({
        error: 'Invalid image',
        message: 'The uploaded file is not a valid image (JPEG, PNG, WebP, or GIF).',
      });
    }

    const lang = typeof req.body?.language === 'string' ? req.body.language : 'en';
    const langCode = lang.startsWith('kn') ? 'kn' : lang.startsWith('hi') ? 'hi' : 'en';
    const prompt = cleanString(req.body?.prompt, 2000) || 'Please analyse this crop photo.';

    const safeOrigName = sanitizeFilename(file.originalname, 'crop-photo');
    try {
      const reply = await generateChatReply({
        messages: [{ role: 'user', text: prompt }],
        files: [
          {
            name: safeOrigName,
            type: detectedMime,
            data: `data:${detectedMime};base64,${file.buffer.toString('base64')}`,
          },
        ],
        language: langCode,
      });

      const savePhoto = req.body?.savePhoto === true || req.body?.savePhoto === 'true';
      if (savePhoto && isDbConnected()) {
        const cols = getCollections();
        if (cols) {
          const requestedChatId = cleanChatId(req.body?.chatId);
          if (requestedChatId) {
            try {
              const existingChat = await cols.chats.findOne({ chatId: requestedChatId });
              if (existingChat && existingChat.uid !== req.authUser!.uid) {
                return res.status(403).json({
                  error: 'Forbidden',
                  message: 'You do not have permission to attach a photo to this chat.',
                });
              }
            } catch (ownErr) {
              console.warn('[KisanSetu DB] Upload ownership check failed:', safeErrorLabel(ownErr));
              return res.status(503).json({
                error: 'Database unavailable',
                message: 'Could not verify chat ownership right now. Please try again.',
              });
            }
          }
          await cols.uploads.insertOne({
            uploadId: crypto.randomUUID(),
            chatId: requestedChatId,
            uid: req.authUser!.uid,
            filename: safeOrigName,
            originalName: safeOrigName,
            mimetype: detectedMime,
            size: file.buffer.length,
            createdAt: new Date(),
          });
        }
      }

      return res.status(200).json({ answer: reply, reply, stored: savePhoto });
    } catch (err) {
      console.error('[KisanSetu AI] Photo analysis error:', safeErrorLabel(err));
      return res.status(500).json({
        error: 'Could not analyse the photo',
        message: 'Could not analyse the photo right now. Please try again.',
      });
    }
  });
});

// POST /api/chat: Gemini-powered farming assistant chat endpoint (requires verified Firebase ID token)
app.post('/api/chat', chatJsonParser, requireAuth, chatRateLimiter, aiDailyQuota, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const body = req.body as Partial<ChatRequestPayload> & {
    chatId?: unknown;
    title?: unknown;
    savePhoto?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    radius?: unknown;
  };
  const { messages, files, language, profile } = body;
  const savePhoto = body.savePhoto === true;

  // Validate optional ephemeral location fields (never saved in DB or logged)
  const hasLat = body.latitude !== undefined && body.latitude !== null;
  const hasLng = body.longitude !== undefined && body.longitude !== null;
  let validatedRadius = 25;
  if (body.radius !== undefined && body.radius !== null) {
    if (typeof body.radius !== 'number' || !Number.isFinite(body.radius) || ![10, 25, 50].includes(body.radius)) {
      return res.status(400).json({
        error: 'Invalid radius',
        message: 'Search radius must be 10, 25, or 50 km.',
      });
    }
    validatedRadius = body.radius;
  }

  let ephemeralLocation: { latitude: number; longitude: number; radiusKm: number } | null = null;
  if (hasLat || hasLng) {
    if (
      !hasLat ||
      !hasLng ||
      typeof body.latitude !== 'number' ||
      typeof body.longitude !== 'number' ||
      !Number.isFinite(body.latitude) ||
      !Number.isFinite(body.longitude) ||
      body.latitude < -90 ||
      body.latitude > 90 ||
      body.longitude < -180 ||
      body.longitude > 180
    ) {
      return res.status(400).json({
        error: 'Invalid location',
        message: 'Both latitude (-90 to 90) and longitude (-180 to 180) must be valid numbers.',
      });
    }
    ephemeralLocation = {
      latitude: body.latitude,
      longitude: body.longitude,
      radiusKm: validatedRadius,
    };
  }

  // Input validation
  if (!messages || !Array.isArray(messages) || (messages.length === 0 && (!files || !Array.isArray(files) || files.length === 0))) {
    return res.status(400).json({
      error: 'Invalid input',
      message: 'Please provide at least one message or crop photo.',
      reply: 'Please provide a farming question or crop photo.',
    });
  }

  const sanitizedMessages = messages
    .filter((m) => m && typeof m === 'object' && typeof m.text === 'string')
    .slice(-50)
    .map((m) => ({
      // Block client-supplied "system" role to prevent prompt hijacking
      role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      text: m.text.slice(0, 12000),
    }));

  // Validate every attachment strictly on the server: images only, max 5 MB decoded
  const validatedImages: ValidatedImageFile[] = [];
  if (files !== undefined) {
    if (!Array.isArray(files)) {
      return res.status(400).json({
        error: 'Invalid attachments',
        message: 'Attachments must be an array of images.',
      });
    }
    if (files.length > 5) {
      return res.status(400).json({
        error: 'Too many images',
        message: 'You can attach up to 5 images at a time.',
      });
    }
    for (const rawFile of files) {
      if (!rawFile || typeof rawFile !== 'object') {
        return res.status(400).json({
          error: 'Invalid image',
          message: 'One of the attached files is invalid.',
        });
      }
      const result = validateImageAttachment(rawFile as { name?: unknown; type?: unknown; data?: unknown });
      if (!result.ok) {
        return res.status(result.status).json({
          error: 'Invalid image upload',
          message: result.message,
          reply: result.message,
        });
      }
      validatedImages.push(result.file);
    }
  }

  if (sanitizedMessages.length === 0 && validatedImages.length === 0) {
    return res.status(400).json({
      error: 'Invalid input',
      message: 'Please provide a valid farming question or crop photo.',
      reply: 'Please provide a farming question or crop photo.',
    });
  }

  const safeLanguage = typeof language === 'string' ? language.slice(0, 20) : 'en';
  const langCode = safeLanguage.startsWith('kn') ? 'kn' : safeLanguage.startsWith('hi') ? 'hi' : 'en';

  const requestedChatId = cleanChatId(body.chatId);
  const chatId = requestedChatId || crypto.randomUUID();
  const cols = isDbConnected() ? getCollections() : null;

  // Verify chat ownership before continuing an existing chat (fail closed on DB error)
  if (cols && requestedChatId) {
    try {
      const existing = await cols.chats.findOne({ chatId: requestedChatId });
      if (existing && existing.uid !== uid) {
        return res.status(403).json({
          error: 'Forbidden',
          message: 'You do not have permission to access this chat.',
        });
      }
    } catch (err) {
      console.warn('[KisanSetu DB] Ownership check failed:', safeErrorLabel(err));
      return res.status(503).json({
        error: 'Database unavailable',
        message: 'Could not verify chat ownership right now. Please try again.',
      });
    }
  }

  const sanitizedProfile = cleanSettings(profile);

  try {
    const reply = await generateChatReply({
      messages: sanitizedMessages,
      files: validatedImages.map(({ name, type, data }) => ({ name, type, data })),
      language: langCode,
      profile: {
        about: sanitizedProfile.about,
        style: sanitizedProfile.style,
        age: sanitizedProfile.age,
      },
      location: ephemeralLocation,
      radiusKm: validatedRadius,
    });

    // Save chat and messages to MongoDB scoped strictly to verified uid.
    // Photo/upload records are ONLY stored when the farmer gave explicit permission (savePhoto === true).
    if (cols) {
      const lastMsg = sanitizedMessages[sanitizedMessages.length - 1];
      const now = new Date();
      const firstUserText = sanitizedMessages.find((m) => m.role === 'user')?.text || validatedImages[0]?.name || 'New chat';
      const title = cleanString(body.title, 80) || firstUserText.slice(0, 40) || 'New chat';

      try {
        await cols.chats.updateOne(
          { chatId, uid },
          {
            $set: { language: safeLanguage, updatedAt: now },
            $setOnInsert: { chatId, uid, title, archived: false, createdAt: now },
          },
          { upsert: true }
        );

        const userContent = lastMsg?.text || (validatedImages.length ? `Photo: ${validatedImages[0].name}` : '');
        await cols.messages.insertMany([
          {
            chatId,
            uid,
            role: 'user',
            content: userContent,
            createdAt: now,
          },
          {
            chatId,
            uid,
            role: 'assistant',
            content: reply,
            createdAt: new Date(now.getTime() + 1),
          },
        ]);

        if (validatedImages.length > 0 && savePhoto) {
          await cols.uploads.insertMany(
            validatedImages.map((f) => ({
              uploadId: crypto.randomUUID(),
              chatId,
              uid,
              filename: f.name,
              originalName: f.name,
              mimetype: f.type,
              size: f.byteSize,
              createdAt: now,
            }))
          );
        }
      } catch (dbErr) {
        console.warn('[KisanSetu DB] Failed to persist chat messages:', safeErrorLabel(dbErr));
      }
    }

    return res.status(200).json({ reply, chatId });
  } catch (err: unknown) {
    console.error('[KisanSetu AI] Chat error:', safeErrorLabel(err));

    const fallbackReply =
      langCode === 'kn'
        ? 'ಕ್ಷಮಿಸಿ, ಕೃಷಿ ಸಲಹಾ ಸೇವೆ ಪ್ರಸ್ತುತ ಕಾರ್ಯನಿರತವಾಗಿದೆ. ದಯವಿಟ್ಟು ಕೆಲವು ಕ್ಷಣಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. ತುರ್ತು ಕೃಷಿ ಸಹಾಯಕ್ಕಾಗಿ, 1800-180-1551 ಸಂಖ್ಯೆಗೆ ಉಚಿತವಾಗಿ ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್‌ಗೆ ಕರೆ ಮಾಡಿ.'
        : langCode === 'hi'
          ? 'क्षमा करें, कृषि परामर्श सेवा वर्तमान में व्यस्त है। कृपया कुछ क्षण बाद पुनः प्रयास करें। आपातकालीन कृषि सहायता के लिए निःशुल्क किसान कॉल सेंटर 1800-180-1551 पर कॉल करें।'
          : 'KisanSetu is currently unable to reach the agricultural service. Please try again in a moment. For urgent farming assistance, call the Kisan Call Centre toll-free at 1800-180-1551.';

    return res.status(200).json({
      reply: fallbackReply,
      chatId,
      warning: 'Service temporarily unavailable',
    });
  }
});

// GET /api/me: Fetch authenticated user's profile and settings
app.get('/api/me', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const userDoc = await cols.users.findOne({ uid }, { projection: { _id: 0 } });
    return res.status(200).json({
      uid,
      email: userDoc?.email || req.authUser!.email || null,
      displayName: userDoc?.displayName || req.authUser!.name || null,
      district: userDoc?.district || null,
      primaryCrop: userDoc?.primaryCrop || null,
      preferredLanguage: userDoc?.preferredLanguage || null,
      settings: userDoc?.settings || {},
      isAdmin: isAdminUser(req.authUser),
      updatedAt: userDoc?.updatedAt || null,
    });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load profile:', err instanceof Error ? safeErrorLabel(err) : 'unknown_error');
    return res.status(500).json({ error: 'Database error', message: 'Could not load your profile.' });
  }
});

// PUT /api/me: Save authenticated user's profile and settings
app.put('/api/me', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const now = new Date();
  const updateFields: Record<string, unknown> = { updatedAt: now };

  const displayName = cleanString(body.displayName, 100);
  if (displayName !== undefined) updateFields.displayName = displayName;

  const district = cleanString(body.district, 100);
  if (district !== undefined) updateFields.district = district;

  const primaryCrop = cleanString(body.primaryCrop, 100);
  if (primaryCrop !== undefined) updateFields.primaryCrop = primaryCrop;

  if (body.preferredLanguage === 'en' || body.preferredLanguage === 'kn' || body.preferredLanguage === 'hi') {
    updateFields.preferredLanguage = body.preferredLanguage;
  }

  if (req.authUser!.email) {
    updateFields.email = req.authUser!.email;
  }

  if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
    const cleaned = cleanSettings(body.settings);
    for (const [k, v] of Object.entries(cleaned)) {
      updateFields[`settings.${k}`] = v;
    }
    if (typeof cleaned.lang === 'string') {
      updateFields.preferredLanguage = cleaned.lang.startsWith('kn') ? 'kn' : cleaned.lang.startsWith('hi') ? 'hi' : 'en';
    }
  }

  try {
    await cols.users.updateOne(
      { uid },
      {
        $set: updateFields,
        $setOnInsert: { uid, createdAt: now },
      },
      { upsert: true }
    );
    const saved = await cols.users.findOne({ uid }, { projection: { _id: 0 } });
    return res.status(200).json({ ok: true, user: saved });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to save profile:', err instanceof Error ? safeErrorLabel(err) : 'unknown_error');
    return res.status(500).json({ error: 'Database error', message: 'Could not save your profile and settings.' });
  }
});

// GET /api/chats: List authenticated user's chats with messages
app.get('/api/chats', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const chatDocs = await cols.chats
      .find({ uid }, { projection: { _id: 0 } })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray();

    const chatIds = chatDocs.map((c) => c.chatId);
    const messageDocs = chatIds.length
      ? await cols.messages
          .find({ uid, chatId: { $in: chatIds } }, { projection: { _id: 0 } })
          .sort({ createdAt: 1 })
          .toArray()
      : [];

    const byChat = new Map<string, Array<{ role: string; text: string; createdAt: Date }>>();
    for (const m of messageDocs) {
      const list = byChat.get(m.chatId) || [];
      list.push({ role: m.role, text: m.content, createdAt: m.createdAt });
      byChat.set(m.chatId, list);
    }

    const chats = chatDocs.map((c) => ({
      chatId: c.chatId,
      title: c.title,
      language: c.language,
      archived: Boolean(c.archived),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      messages: byChat.get(c.chatId) || [],
    }));

    return res.status(200).json({ chats });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load chats:', err instanceof Error ? safeErrorLabel(err) : 'unknown_error');
    return res.status(500).json({ error: 'Database error', message: 'Could not load your chats.' });
  }
});

// PATCH /api/chats/:chatId: Archive, unarchive, or rename a chat owned by the authenticated user
app.patch('/api/chats/:chatId', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const chatId = cleanChatId(req.params.chatId);
  if (!chatId) {
    return res.status(400).json({ error: 'Invalid chatId', message: 'A valid chatId is required.' });
  }

  const cols = requireDb(res);
  if (!cols) return;

  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.archived === 'boolean') updates.archived = body.archived;
  const title = cleanString(body.title, 80);
  if (title !== undefined) updates.title = title;

  try {
    const result = await cols.chats.updateOne({ chatId, uid }, { $set: updates });
    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'Chat not found.' });
    }
    return res.status(200).json({ ok: true, chatId });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to update chat:', err instanceof Error ? safeErrorLabel(err) : 'unknown_error');
    return res.status(500).json({ error: 'Database error', message: 'Could not update chat.' });
  }
});

// DELETE /api/chats/:chatId: Delete a single chat and all matching messages, uploads, and feedback
app.delete('/api/chats/:chatId', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const chatId = cleanChatId(req.params.chatId);
  if (!chatId) {
    return res.status(400).json({ error: 'Invalid chatId', message: 'A valid chatId is required.' });
  }

  const cols = requireDb(res);
  if (!cols) return;

  try {
    const chatRes = await cols.chats.deleteOne({ chatId, uid });
    const [msgRes, upRes, fbRes] = await Promise.all([
      cols.messages.deleteMany({ chatId, uid }),
      cols.uploads.deleteMany({ chatId, uid }),
      cols.feedback.deleteMany({ chatId, uid }),
    ]);

    if (chatRes.deletedCount === 0 && msgRes.deletedCount === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'Chat not found.' });
    }

    return res.status(200).json({
      ok: true,
      deletedChatId: chatId,
      deleted: {
        chats: chatRes.deletedCount,
        messages: msgRes.deletedCount,
        uploads: upRes.deletedCount,
        feedback: fbRes.deletedCount,
      },
    });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to delete chat:', err instanceof Error ? safeErrorLabel(err) : 'unknown_error');
    return res.status(500).json({ error: 'Database error', message: 'Could not delete chat.' });
  }
});

// DELETE /api/chats: Delete ALL chats and matching messages/uploads/feedback for the authenticated user
app.delete('/api/chats', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const [chatRes, msgRes, upRes, fbRes] = await Promise.all([
      cols.chats.deleteMany({ uid }),
      cols.messages.deleteMany({ uid }),
      cols.uploads.deleteMany({ uid }),
      cols.feedback.deleteMany({ uid }),
    ]);

    return res.status(200).json({
      ok: true,
      deleted: {
        chats: chatRes.deletedCount,
        messages: msgRes.deletedCount,
        uploads: upRes.deletedCount,
        feedback: fbRes.deletedCount,
      },
    });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to delete all chats:', err instanceof Error ? safeErrorLabel(err) : 'unknown_error');
    return res.status(500).json({ error: 'Database error', message: 'Could not delete all chats.' });
  }
});

// DELETE /api/account: Delete MongoDB data first, then delete the Firebase Auth user on the server (or let the browser finish when no service account key exists)
app.delete('/api/account', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  let deletedCounts: Record<string, number>;
  try {
    const [msgRes, chatRes, upRes, fbRes, ttRes, nsRes, userRes] = await Promise.all([
      cols.messages.deleteMany({ uid }),
      cols.chats.deleteMany({ uid }),
      cols.uploads.deleteMany({ uid }),
      cols.feedback.deleteMany({ uid }),
      cols.timetables.deleteMany({ uid }),
      cols.nearby_searches.deleteMany({ uid }),
      cols.users.deleteOne({ uid }),
    ]);
    deletedCounts = {
      users: userRes.deletedCount,
      chats: chatRes.deletedCount,
      messages: msgRes.deletedCount,
      uploads: upRes.deletedCount,
      feedback: fbRes.deletedCount,
      timetables: ttRes.deletedCount,
      nearby_searches: nsRes.deletedCount,
    };
  } catch (err) {
    console.error('[KisanSetu DB] Failed to delete account data:', safeErrorLabel(err));
    return res.status(500).json({
      error: 'Database error',
      dbDeleted: false,
      authDeletedServerSide: false,
      retryable: true,
      message: 'Could not delete your saved data right now. Please try again.',
    });
  }

  if (!isServiceAccountConfigured()) {
    return res.status(200).json({
      ok: true,
      dbDeleted: true,
      authDeletedServerSide: false,
      requiresClientDelete: true,
      deleted: deletedCounts,
    });
  }

  const authDeletedServerSide = await tryDeleteAuthUser(uid);
  if (!authDeletedServerSide) {
    return res.status(502).json({
      error: 'Auth deletion incomplete',
      dbDeleted: true,
      authDeletedServerSide: false,
      retryable: true,
      deleted: deletedCounts,
      message: 'Your saved data was deleted, but removing your sign-in did not finish. Please tap Delete again to retry safely.',
    });
  }

  return res.status(200).json({
    ok: true,
    dbDeleted: true,
    authDeletedServerSide: true,
    deleted: deletedCounts,
  });
});

// Helper: Escape regex metacharacters to prevent ReDoS/injection
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Helper: RFC-4180 CSV parser (handles quoted fields, escaped quotes, CRLF/LF, UTF-8 BOM)
function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function normalizeHeaderKey(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parsePriceNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === '') return null;
  const cleaned = raw.replace(/[,₹\s]/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_CSV_ROWS = 5000;
const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CSV_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    const isCsvName = (file.originalname || '').toLowerCase().endsWith('.csv');
    if (
      isCsvName &&
      (mime === 'text/csv' ||
        mime === 'text/plain' ||
        mime === 'application/csv' ||
        mime === 'application/vnd.ms-excel' ||
        mime === 'application/octet-stream')
    ) {
      return cb(null, true);
    }
    return cb(new Error('INVALID_CSV_TYPE'));
  },
});

// Guard: never store GPS coordinate pairs in nearby_searches
function looksLikeGpsCoords(value: string): boolean {
  return /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(value.trim());
}

async function getWeatherLinksFromDb(): Promise<Array<{ label: string; url: string }>> {
  const cols = isDbConnected() ? getCollections() : null;
  if (!cols) return [];
  try {
    const docs = await cols.plugin_links
      .find({ group: 'weather' }, { projection: { _id: 0, label: 1, url: 1 } })
      .sort({ sortOrder: 1 })
      .toArray();
    return docs.map((d) => ({ label: d.label, url: d.url }));
  } catch {
    return [];
  }
}

// POST /api/timetable: Generate a 7-day crop care timetable and save it under verified uid
app.post('/api/timetable', requireAuth, chatRateLimiter, aiDailyQuota, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const crop = cleanString(body.crop, 80);
  const sowingDate = cleanString(body.sowingDate, 40);
  const soil = cleanString(body.soil, 80);
  const irrigationType = cleanString(body.irrigationType, 80);
  const district = cleanString(body.district, 80);
  const rawLang = typeof body.language === 'string' ? body.language.slice(0, 20) : 'en';
  const language = rawLang.startsWith('kn') ? 'kn' : rawLang.startsWith('hi') ? 'hi' : 'en';

  if (!crop || !sowingDate || !soil || !irrigationType || !district) {
    return res.status(400).json({
      error: 'Missing fields',
      message: 'Please fill in crop, sowing date, soil type, irrigation type, and district.',
    });
  }

  try {
    const timetable = await generateCropTimetable({
      crop,
      sowingDate,
      soil,
      irrigationType,
      district,
      language,
    });
    const weatherLinks = await getWeatherLinksFromDb();

    let savedTimetable: Record<string, unknown> | null = null;
    const cols = isDbConnected() ? getCollections() : null;
    if (cols) {
      const now = new Date();
      const timetableId = crypto.randomUUID();
      await cols.timetables.insertOne({
        timetableId,
        uid,
        crop,
        sowingDate,
        soil,
        irrigationType,
        district,
        language,
        timetable,
        createdAt: now,
      });
      savedTimetable = {
        timetableId,
        crop,
        sowingDate,
        soil,
        irrigationType,
        district,
        language,
        timetable,
        createdAt: now,
      };
    }

    return res.status(200).json({
      timetable,
      saved: savedTimetable,
      weatherLinks,
      note: 'Weather forecasts are not invented here. Check IMD or KSNDMC before irrigating; skip or delay watering if rain is forecast and soil is moist.',
    });
  } catch (err) {
    console.error('[KisanSetu AI] Timetable generation failed:', safeErrorLabel(err));
    const weatherLinks = await getWeatherLinksFromDb();
    return res.status(500).json({
      error: 'Timetable unavailable',
      message: 'Could not generate your 7-day crop timetable right now. Please try again in a moment.',
      weatherLinks,
    });
  }
});

// GET /api/timetables: List authenticated user's saved timetables only
app.get('/api/timetables', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const timetables = await cols.timetables
      .find({ uid }, { projection: { _id: 0, uid: 0 } })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    return res.status(200).json({ timetables });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load timetables:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not load saved timetables.' });
  }
});

// DELETE /api/timetables/:timetableId: Delete a single saved timetable owned by the authenticated user
app.delete('/api/timetables/:timetableId', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const timetableId = cleanChatId(req.params.timetableId);
  if (!timetableId) {
    return res.status(400).json({ error: 'Invalid timetableId', message: 'A valid timetable ID is required.' });
  }

  const cols = requireDb(res);
  if (!cols) return;

  try {
    const result = await cols.timetables.deleteOne({ timetableId, uid });
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'Saved timetable not found.' });
    }
    return res.status(200).json({ ok: true, deletedTimetableId: timetableId });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to delete timetable:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not delete this timetable.' });
  }
});

// GET /api/nearby-searches: List authenticated user's saved nearby searches (no GPS coordinates)
app.get('/api/nearby-searches', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const searches = await cols.nearby_searches
      .find({ uid }, { projection: { _id: 0, uid: 0 } })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    return res.status(200).json({ searches });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load nearby searches:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not load saved nearby searches.' });
  }
});

// POST /api/nearby-searches: Save uid, category, typed village/district, and date (NEVER GPS coordinates)
app.post('/api/nearby-searches', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const cols = requireDb(res);
  if (!cols) return;

  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const category = cleanString(body.category, 80);
  const rawPlace = cleanString(body.place, 120) || '';

  if (!category) {
    return res.status(400).json({ error: 'Missing category', message: 'Category is required.' });
  }

  // Strictly block GPS coordinates from ever being stored in MongoDB
  if (rawPlace && looksLikeGpsCoords(rawPlace)) {
    return res.status(400).json({
      error: 'GPS not allowed',
      message: 'GPS coordinates are never stored. Send only a typed village or district.',
    });
  }

  const now = new Date();
  const searchId = crypto.randomUUID();
  const doc = {
    searchId,
    uid,
    category,
    place: rawPlace,
    createdAt: now,
  };

  try {
    await cols.nearby_searches.insertOne(doc);
    return res.status(201).json({
      ok: true,
      search: { searchId, category, place: rawPlace, createdAt: now },
    });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to save nearby search:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not save this search.' });
  }
});

// DELETE /api/nearby-searches/:searchId: Delete a saved nearby search owned by the authenticated user
app.delete('/api/nearby-searches/:searchId', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  const searchId = cleanChatId(req.params.searchId);
  if (!searchId) {
    return res.status(400).json({ error: 'Invalid searchId', message: 'A valid search ID is required.' });
  }

  const cols = requireDb(res);
  if (!cols) return;

  try {
    const result = await cols.nearby_searches.deleteOne({ searchId, uid });
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'Saved search not found.' });
    }
    return res.status(200).json({ ok: true, deletedSearchId: searchId });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to delete nearby search:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not delete this search.' });
  }
});

// GET /api/schemes: Read official farmer schemes from MongoDB schemes collection
app.get('/api/schemes', requireAuth, apiRateLimiter, async (_req: AuthenticatedRequest, res: Response) => {
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const schemes = await cols.schemes
      .find({}, { projection: { _id: 0 } })
      .sort({ sortOrder: 1 })
      .toArray();
    return res.status(200).json({
      schemes,
      count: schemes.length,
      checkedDate: schemes[0]?.checkedDate || 'checked 28 December 2026',
    });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load schemes:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not load schemes.' });
  }
});

// GET /api/plugin-links: Read weather, rental, mandi, FRUITS ID, and Bhuvan groundwater links from MongoDB
app.get('/api/plugin-links', requireAuth, apiRateLimiter, async (_req: AuthenticatedRequest, res: Response) => {
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const links = await cols.plugin_links
      .find({}, { projection: { _id: 0 } })
      .sort({ sortOrder: 1 })
      .toArray();
    return res.status(200).json({ links });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load plugin_links:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not load plugin links.' });
  }
});

// GET /api/plugins: Read all backend-stored plugin configs, links, and schemes from MongoDB
app.get('/api/plugins', requireAuth, apiRateLimiter, async (_req: AuthenticatedRequest, res: Response) => {
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const [configs, links, schemes] = await Promise.all([
      cols.plugins.find({}, { projection: { _id: 0 } }).toArray(),
      cols.plugin_links.find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
      cols.schemes.find({}, { projection: { _id: 0 } }).sort({ sortOrder: 1 }).toArray(),
    ]);
    return res.status(200).json({ configs, links, schemes });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to load plugins data:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Database error', message: 'Could not load backend plugins data.' });
  }
});

// POST /api/plugins/seed: Admin-only idempotent reload of schemes, plugin_links, and plugin configs
app.post('/api/plugins/seed', requireAuth, requireAdmin, adminRateLimiter, async (_req: AuthenticatedRequest, res: Response) => {
  const cols = requireDb(res);
  if (!cols) return;

  try {
    const summary = await seedPluginsData(cols);
    return res.status(200).json({ ok: true, summary });
  } catch (err) {
    console.error('[KisanSetu Seed] Manual seed failed:', safeErrorLabel(err));
    return res.status(500).json({ error: 'Seed failed', message: 'Could not load schemes and plugin links.' });
  }
});

// GET /api/mandi-prices: Read mandi prices strictly from MongoDB mandi_prices (no fake data)
app.get('/api/mandi-prices', requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const cols = requireDb(res);
  if (!cols) return;

  const crop = cleanString(req.query.crop, 80);
  const district = cleanString(req.query.district, 80);

  const filter: Record<string, unknown> = {};
  if (crop) {
    filter.crop = { $regex: escapeRegex(crop), $options: 'i' };
  }
  if (district) {
    filter.district = { $regex: escapeRegex(district), $options: 'i' };
  }

  try {
    const prices = await cols.mandi_prices
      .find(filter, { projection: { _id: 0 } })
      .sort({ date: -1 })
      .limit(100)
      .toArray();

    return res.status(200).json({
      prices,
      count: prices.length,
      officialUrl: 'https://krishimaratavahini.karnataka.gov.in',
      message:
        prices.length > 0
          ? 'Showing saved mandi prices from the KisanSetu database with each entry\'s date and source.'
          : 'No mandi prices are stored for this search yet. Prices are never invented here; check Krishi Marata Vahini for official rates or ask an admin to import a CSV.',
    });
  } catch (err) {
    console.error('[KisanSetu DB] Failed to query mandi_prices:', safeErrorLabel(err));
    return res.status(500).json({
      error: 'Database error',
      message: 'Could not load mandi prices right now.',
    });
  }
});

// POST /api/mandi-prices/import: Admin-only CSV import into mandi_prices
app.post('/api/mandi-prices/import', csvJsonParser, requireAuth, requireAdmin, adminRateLimiter, (req: AuthenticatedRequest, res: Response) => {
  const handleImport = async () => {
    const cols = requireDb(res);
    if (!cols) return;

    let csvText = '';
    if (req.file && req.file.buffer) {
      csvText = req.file.buffer.toString('utf8');
    } else if (typeof req.body?.csv === 'string') {
      if (Buffer.byteLength(req.body.csv, 'utf8') > MAX_CSV_BYTES) {
        return res.status(413).json({
          error: 'CSV too large',
          message: 'CSV content must be 2 MB or smaller.',
        });
      }
      csvText = req.body.csv;
    } else {
      return res.status(400).json({
        error: 'Missing CSV',
        message: 'Upload a CSV file (field "file") or provide JSON with a "csv" string.',
      });
    }

    const defaultSource = cleanString(req.body?.source, 160);
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return res.status(400).json({
        error: 'Invalid CSV',
        message: 'CSV must include a header row and at least one data row.',
      });
    }
    if (rows.length - 1 > MAX_CSV_ROWS) {
      return res.status(400).json({
        error: 'Too many rows',
        message: `Please import at most ${MAX_CSV_ROWS} price rows at a time.`,
      });
    }

    const headers = rows[0].map(normalizeHeaderKey);
    const colIndex = (aliases: string[]): number => {
      for (const alias of aliases) {
        const idx = headers.indexOf(alias);
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const idxCrop = colIndex(['crop', 'commodity']);
    const idxMarket = colIndex(['market', 'mandi']);
    const idxDistrict = colIndex(['district']);
    const idxState = colIndex(['state']);
    const idxMin = colIndex(['minprice', 'min']);
    const idxMax = colIndex(['maxprice', 'max']);
    const idxModal = colIndex(['modalprice', 'modal']);
    const idxDate = colIndex(['date', 'pricedate', 'reporteddate']);
    const idxSource = colIndex(['source', 'pricesource']);

    const missing: string[] = [];
    if (idxCrop === -1) missing.push('crop');
    if (idxMarket === -1) missing.push('market');
    if (idxDistrict === -1) missing.push('district');
    if (idxMin === -1) missing.push('minPrice');
    if (idxMax === -1) missing.push('maxPrice');
    if (idxModal === -1) missing.push('modalPrice');
    if (idxDate === -1) missing.push('date');
    if (idxSource === -1 && !defaultSource) missing.push('source');

    if (missing.length > 0) {
      return res.status(400).json({
        error: 'Missing required columns',
        message: `CSV is missing required column(s): ${missing.join(', ')}.`,
      });
    }

    const ops: Array<{
      updateOne: {
        filter: { crop: string; market: string; district: string; date: string; source: string };
        update: {
          $set: {
            crop: string;
            market: string;
            district: string;
            state: string;
            minPrice: number;
            maxPrice: number;
            modalPrice: number;
            date: string;
            source: string;
          };
        };
        upsert: true;
      };
    }> = [];
    const errors: string[] = [];
    let skipped = 0;

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const lineNum = i + 1;
      const crop = neutralizeCsvFormula(cleanString(r[idxCrop], 80) || '');
      const market = neutralizeCsvFormula(cleanString(r[idxMarket], 120) || '');
      const district = neutralizeCsvFormula(cleanString(r[idxDistrict], 80) || '');
      const state = neutralizeCsvFormula((idxState !== -1 ? cleanString(r[idxState], 80) : undefined) || 'Karnataka');
      const minPrice = parsePriceNumber(r[idxMin]);
      const maxPrice = parsePriceNumber(r[idxMax]);
      const modalPrice = parsePriceNumber(r[idxModal]);
      const date = neutralizeCsvFormula(cleanString(r[idxDate], 40) || '');
      const source = neutralizeCsvFormula((idxSource !== -1 ? cleanString(r[idxSource], 160) : undefined) || defaultSource || '');

      if (!crop || !market || !district || !date || !source) {
        skipped++;
        if (errors.length < 20) errors.push(`Row ${lineNum}: missing crop, market, district, date, or source.`);
        continue;
      }
      if (minPrice === null || maxPrice === null || modalPrice === null) {
        skipped++;
        if (errors.length < 20) errors.push(`Row ${lineNum}: minPrice, maxPrice, and modalPrice must be non-negative numbers.`);
        continue;
      }
      if (minPrice > maxPrice) {
        skipped++;
        if (errors.length < 20) errors.push(`Row ${lineNum}: minPrice cannot be greater than maxPrice.`);
        continue;
      }

      ops.push({
        updateOne: {
          filter: { crop, market, district, date, source },
          update: {
            $set: { crop, market, district, state, minPrice, maxPrice, modalPrice, date, source },
          },
          upsert: true,
        },
      });
    }

    if (ops.length === 0) {
      return res.status(400).json({
        error: 'No valid rows',
        message: 'No valid mandi price rows were found in the CSV.',
        skipped,
        errors,
      });
    }

    try {
      const result = await cols.mandi_prices.bulkWrite(ops, { ordered: false });
      return res.status(200).json({
        ok: true,
        inserted: result.upsertedCount,
        updated: result.modifiedCount,
        matched: result.matchedCount,
        skipped,
        errors,
      });
    } catch (err) {
      console.error('[KisanSetu DB] Failed to import mandi prices:', safeErrorLabel(err));
      return res.status(500).json({
        error: 'Import failed',
        message: 'Could not save the CSV rows to mandi_prices.',
      });
    }
  };

  if (req.is('multipart/form-data')) {
    csvUpload.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        const code = (uploadErr as { code?: string })?.code;
        const msg = (uploadErr as { message?: string })?.message;
        if (code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: 'CSV too large',
            message: 'CSV file must be 2 MB or smaller.',
          });
        }
        if (msg === 'INVALID_CSV_TYPE') {
          return res.status(400).json({
            error: 'Invalid file type',
            message: 'Please upload a .csv file.',
          });
        }
        return res.status(400).json({
          error: 'Upload failed',
          message: 'Could not read the uploaded CSV file.',
        });
      }
      handleImport().catch((err) => {
        console.error('[KisanSetu DB] CSV import error:', safeErrorLabel(err));
        res.status(500).json({ error: 'Import failed', message: 'Could not import CSV.' });
      });
    });
  } else {
    handleImport().catch((err) => {
      console.error('[KisanSetu DB] CSV import error:', safeErrorLabel(err));
      res.status(500).json({ error: 'Import failed', message: 'Could not import CSV.' });
    });
  }
});

// POST /api/tts: Generate spoken audio via Gemini 3.8 Flash Lite TTS (voice "Kore")
app.post('/api/tts', requireAuth, ttsRateLimiter, ttsDailyQuota, async (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const rawText = typeof body.text === 'string' ? body.text.trim() : '';
  const speechLang = normalizeTtsLanguage(body.language);

  if (!rawText) {
    return res.status(400).json({
      error: 'Missing text',
      message: 'Please provide text to speak.',
    });
  }

  if (rawText.length > MAX_TTS_CHARS) {
    return res.status(400).json({
      error: 'Text too long',
      message: `Text must be ${MAX_TTS_CHARS} characters or fewer.`,
    });
  }

  const audioAi = getAudioAiClient();
  if (!audioAi) {
    console.error('[KisanSetu TTS] Voice service unavailable: missing API key configuration.');
    return res.status(503).json({
      error: 'TTS unavailable',
      message: 'Voice service is not available right now.',
    });
  }

  const ttsAc = new AbortController();
  const ttsTimer = setTimeout(() => ttsAc.abort(), 20000);
  try {
    const interaction = await audioAi.interactions.create(
      {
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: rawText,
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: speechLang,
              voice: 'Kore',
            },
          ],
        },
        store: false,
      },
      { signal: ttsAc.signal }
    );

    let audioData: string | undefined;
    let mimeType = '';

    const outputAudio = (interaction as { output_audio?: { data?: string; mime_type?: string; mimeType?: string } }).output_audio;
    if (outputAudio?.data) {
      audioData = outputAudio.data;
      mimeType = outputAudio.mime_type || outputAudio.mimeType || '';
    } else {
      const steps = (interaction as { steps?: Array<{ content?: Array<{ type?: string; data?: string; mime_type?: string; mimeType?: string }> }> }).steps;
      if (Array.isArray(steps)) {
        for (const step of steps) {
          for (const part of step.content || []) {
            if (part?.type === 'audio' && part.data) {
              audioData = part.data;
              mimeType = part.mime_type || part.mimeType || '';
              break;
            }
          }
          if (audioData) break;
        }
      }
    }

    if (!audioData) {
      console.error('[KisanSetu TTS] Empty audio response', { lang: speechLang });
      return res.status(502).json({
        error: 'Empty audio',
        message: 'Could not generate voice audio right now.',
      });
    }

    const rawBytes = Buffer.from(audioData, 'base64');
    if (rawBytes.length === 0) {
      console.error('[KisanSetu TTS] Empty decoded audio bytes', { lang: speechLang });
      return res.status(502).json({
        error: 'Empty audio',
        message: 'Could not generate voice audio right now.',
      });
    }

    const lowerMime = mimeType.toLowerCase();
    const isAlreadyWav = hasRiffWavHeader(rawBytes) || lowerMime.includes('audio/wav') || lowerMime.includes('audio/x-wav') || lowerMime.includes('audio/wave');
    const isRawPcm = !isAlreadyWav && (!lowerMime || lowerMime.includes('audio/l16') || lowerMime.includes('audio/pcm') || lowerMime.includes('audio/raw'));

    let finalBuffer: Buffer = rawBytes;
    let contentType = mimeType || 'audio/wav';

    if (isAlreadyWav) {
      contentType = 'audio/wav';
    } else if (isRawPcm) {
      const sampleRate = parseSampleRate(mimeType);
      finalBuffer = pcmToWav(rawBytes, sampleRate, 1, 16);
      contentType = 'audio/wav';
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(finalBuffer.length));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(finalBuffer);
  } catch (err) {
    const safeMsg = sanitizeTtsErrorMessage(err);
    const status = (err as { status?: number; statusCode?: number })?.status || (err as { statusCode?: number })?.statusCode;
    console.error('[KisanSetu TTS] Generation failed:', {
      lang: speechLang,
      label: safeErrorLabel(err),
    });
    const httpStatus = status === 429 ? 429 : status === 400 ? 400 : 502;
    return res.status(httpStatus).json({
      error: 'TTS failed',
      message: safeMsg,
    });
  } finally {
    clearTimeout(ttsTimer);
  }
});

// Rate limiter for weather endpoint: 30 requests per minute per user
const weatherRateLimiter = createRateLimiter({
  name: 'weather_min',
  windowMs: 60 * 1000,
  maxRequests: 30,
  keyBy: 'uid',
  message: 'Too many weather requests. Please wait a moment and try again.',
});

type WeatherIcon = 'sun' | 'cloud' | 'rain';
type WeatherLang = 'en' | 'kn' | 'hi';
type WeatherCategory = 'sunny' | 'cloudy' | 'rainy';

interface HourlyRainPoint {
  time: string;
  hourLabel: string;
  rainProb: number | null;
  weatherCode: number | null;
}

interface RainAnalysis {
  maxHourlyRainProb: number | null;
  rainLikely: boolean;
  expectedRainTime: string | null;
  expectedRainText: string;
  peakHourLabel: string | null;
  hourly: HourlyRainPoint[];
}

function normalizeWeatherLang(raw: unknown): WeatherLang {
  if (typeof raw !== 'string') return 'en';
  const v = raw.trim().toLowerCase();
  if (v.startsWith('kn')) return 'kn';
  if (v.startsWith('hi')) return 'hi';
  return 'en';
}

function detectWeatherLang(query: unknown, fallback: unknown): WeatherLang {
  if (typeof query === 'string' && query.trim()) {
    const q = query.trim();
    if (/[\u0C80-\u0CFF]/.test(q)) return 'kn';
    if (/[\u0900-\u097F]/.test(q)) return 'hi';
    if (/\b(havamaana|havaman|havaamaana|indina\s*hava|male\s*(?:barutta|barbahuda|ideya|idya|beelutta)|indu\s*male)\b/i.test(q)) {
      return 'kn';
    }
    if (/\b(mausam|mausum|mosam|barish|baarish|barsat|barsaat|aaj\s*ka\s*mausam|kya\s*aaj\s*ba?rish)\b/i.test(q)) {
      return 'hi';
    }
  }
  return normalizeWeatherLang(fallback);
}

function describeWmoCode(code: number | null): {
  icon: WeatherIcon;
  category: WeatherCategory;
  categoryLabels: Record<WeatherLang, string>;
  labels: Record<WeatherLang, string>;
} {
  const catLabels: Record<WeatherCategory, Record<WeatherLang, string>> = {
    sunny: { en: 'Sunny', kn: 'ಬಿಸಿಲು', hi: 'धूप' },
    cloudy: { en: 'Cloudy', kn: 'ಮೋಡ', hi: 'बादल' },
    rainy: { en: 'Rainy', kn: 'ಮಳೆ', hi: 'बारिश' },
  };
  if (code === 0) {
    return { icon: 'sun', category: 'sunny', categoryLabels: catLabels.sunny, labels: { en: 'Clear sky (sunny)', kn: 'ಸ್ಪಷ್ಟ ಆಕಾಶ (ಬಿಸಿಲು)', hi: 'साफ़ आसमान (धूप)' } };
  }
  if (code === 1) {
    return { icon: 'sun', category: 'sunny', categoryLabels: catLabels.sunny, labels: { en: 'Mainly clear (sunny)', kn: 'ಮುಖ್ಯವಾಗಿ ಸ್ಪಷ್ಟ (ಬಿಸಿಲು)', hi: 'मुख्यतः साफ़ (धूप)' } };
  }
  if (code === 2) {
    return { icon: 'cloud', category: 'cloudy', categoryLabels: catLabels.cloudy, labels: { en: 'Partly cloudy', kn: 'ಭಾಗಶಃ ಮೋಡ ಕವಿದಿದೆ', hi: 'आंशिक रूप से बादल' } };
  }
  if (code === 3) {
    return { icon: 'cloud', category: 'cloudy', categoryLabels: catLabels.cloudy, labels: { en: 'Overcast (cloudy)', kn: 'ಮೋಡ ಕವಿದಿದೆ', hi: 'घने बादल' } };
  }
  if (code === 45 || code === 48) {
    return { icon: 'cloud', category: 'cloudy', categoryLabels: catLabels.cloudy, labels: { en: 'Foggy (cloudy)', kn: 'ಮಂಜು ಕವಿದಿದೆ', hi: 'कोहरा' } };
  }
  if (code === 51 || code === 53 || code === 55 || code === 56 || code === 57) {
    return { icon: 'rain', category: 'rainy', categoryLabels: catLabels.rainy, labels: { en: 'Light drizzle (rainy)', kn: 'ತುಂತುರು ಮಳೆ', hi: 'हल्की बूंदाबांदी' } };
  }
  if (code === 61 || code === 63 || code === 65 || code === 66 || code === 67) {
    return { icon: 'rain', category: 'rainy', categoryLabels: catLabels.rainy, labels: { en: 'Rain', kn: 'ಮಳೆ', hi: 'बारिश' } };
  }
  if (code === 71 || code === 73 || code === 75 || code === 77 || code === 85 || code === 86) {
    return { icon: 'cloud', category: 'cloudy', categoryLabels: catLabels.cloudy, labels: { en: 'Snow', kn: 'ಹಿಮ', hi: 'बर्फबारी' } };
  }
  if (code === 80 || code === 81 || code === 82) {
    return { icon: 'rain', category: 'rainy', categoryLabels: catLabels.rainy, labels: { en: 'Rain showers', kn: 'ಮಳೆ ಸುರಿತ', hi: 'बारिश की बौछारें' } };
  }
  if (code === 95 || code === 96 || code === 99) {
    return { icon: 'rain', category: 'rainy', categoryLabels: catLabels.rainy, labels: { en: 'Thunderstorm (rainy)', kn: 'ಗುಡುಗು ಸಹಿತ ಮಳೆ', hi: 'गरज के साथ बारिश' } };
  }
  return { icon: 'cloud', category: 'cloudy', categoryLabels: catLabels.cloudy, labels: { en: 'Weather condition unavailable', kn: 'ಹವಾಮಾನ ವಿವರ ಲಭ್ಯವಿಲ್ಲ', hi: 'मौसम की स्थिति उपलब्ध नहीं' } };
}

function formatHourLabel(isoTime: string, lang: WeatherLang): string {
  const m = isoTime.match(/T(\d{2}):(\d{2})/);
  if (!m) return isoTime;
  const h24 = Number(m[1]);
  const min = m[2];
  if (!Number.isFinite(h24)) return isoTime;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hhmm = `${h12}:${min}`;
  if (lang === 'kn') {
    if (h24 < 6) return `ರಾತ್ರಿ ${hhmm}`;
    if (h24 < 12) return `ಬೆಳಿಗ್ಗೆ ${hhmm}`;
    if (h24 < 16) return `ಮಧ್ಯಾಹ್ನ ${hhmm}`;
    if (h24 < 19) return `ಸಂಜೆ ${hhmm}`;
    return `ರಾತ್ರಿ ${hhmm}`;
  }
  if (lang === 'hi') {
    if (h24 < 5) return `रात ${hhmm}`;
    if (h24 < 12) return `सुबह ${hhmm}`;
    if (h24 < 16) return `दोपहर ${hhmm}`;
    if (h24 < 20) return `शाम ${hhmm}`;
    return `रात ${hhmm}`;
  }
  return `${hhmm} ${h24 < 12 ? 'AM' : 'PM'}`;
}

function isRainWmoCode(code: number | null): boolean {
  if (code === null) return false;
  return (
    (code >= 51 && code <= 57) ||
    (code >= 61 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (code >= 95 && code <= 99)
  );
}

function analyzeRainNext12Hours(
  times: unknown[],
  probs: unknown[],
  codes: unknown[],
  currentTime: string | null,
  lang: WeatherLang
): RainAnalysis {
  const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  let startIdx = 0;
  if (currentTime && times.length > 0) {
    const hourPrefix = currentTime.slice(0, 13);
    const exactIdx = times.findIndex((t) => typeof t === 'string' && t.slice(0, 13) === hourPrefix);
    if (exactIdx >= 0) {
      startIdx = exactIdx;
    } else {
      const nextIdx = times.findIndex((t) => typeof t === 'string' && t >= currentTime);
      if (nextIdx >= 0) startIdx = nextIdx;
    }
  }

  const hourly: HourlyRainPoint[] = [];
  const limit = Math.min(times.length, startIdx + 12);
  for (let i = startIdx; i < limit; i++) {
    const t = times[i];
    if (typeof t !== 'string') continue;
    hourly.push({
      time: t,
      hourLabel: formatHourLabel(t, lang),
      rainProb: numOrNull(probs[i]),
      weatherCode: numOrNull(codes[i]),
    });
  }

  let maxHourlyRainProb: number | null = null;
  let peakHourLabel: string | null = null;
  const likelyIndices: number[] = [];

  for (let i = 0; i < hourly.length; i++) {
    const p = hourly[i];
    if (p.rainProb !== null && (maxHourlyRainProb === null || p.rainProb > maxHourlyRainProb)) {
      maxHourlyRainProb = p.rainProb;
      peakHourLabel = p.hourLabel;
    }
    if ((p.rainProb !== null && p.rainProb >= 40) || isRainWmoCode(p.weatherCode)) {
      likelyIndices.push(i);
    }
  }

  const rainLikely = likelyIndices.length > 0;
  let expectedRainTime: string | null = null;

  if (rainLikely) {
    // Group first contiguous rain window so farmers get a practical start–end estimate
    const first = likelyIndices[0];
    let last = first;
    for (let k = 1; k < likelyIndices.length; k++) {
      if (likelyIndices[k] === last + 1) {
        last = likelyIndices[k];
      } else {
        break;
      }
    }
    const startLabel = hourly[first].hourLabel;
    const endLabel = hourly[last].hourLabel;
    if (first === last) {
      expectedRainTime = lang === 'kn' ? `ಸುಮಾರು ${startLabel}` : lang === 'hi' ? `लगभग ${startLabel}` : `around ${startLabel}`;
    } else {
      expectedRainTime = `${startLabel} – ${endLabel}`;
    }
  }

  const expectedRainText = rainLikely
    ? lang === 'kn'
      ? `ನಿರೀಕ್ಷಿತ ಮಳೆ ಸಮಯ: ${expectedRainTime}`
      : lang === 'hi'
        ? `बारिश का संभावित समय: ${expectedRainTime}`
        : `Expected rain time: ${expectedRainTime}`
    : maxHourlyRainProb !== null
      ? lang === 'kn'
        ? `ಮುಂದಿನ 12 ಗಂಟೆಗಳಲ್ಲಿ ಮಳೆ ಸಾಧ್ಯತೆ ಕಡಿಮೆ (ಗರಿಷ್ಠ ${Math.round(maxHourlyRainProb)}%)`
        : lang === 'hi'
          ? `अगले 12 घंटों में बारिश की संभावना कम (अधिकतम ${Math.round(maxHourlyRainProb)}%)`
          : `No rain likely in next 12 hours (peak ${Math.round(maxHourlyRainProb)}%)`
      : lang === 'kn'
        ? 'ಮುಂದಿನ 12 ಗಂಟೆಗಳ ಮಳೆ ಸಮಯ ಲಭ್ಯವಿಲ್ಲ'
        : lang === 'hi'
          ? 'अगले 12 घंटों के बारिश समय की जानकारी उपलब्ध नहीं'
          : 'Expected rain time unavailable';

  return {
    maxHourlyRainProb,
    rainLikely,
    expectedRainTime,
    expectedRainText,
    peakHourLabel,
    hourly,
  };
}

function buildFarmingTip(params: {
  lang: WeatherLang;
  icon: WeatherIcon;
  rainLikely: boolean;
  maxTemp: number | null;
  maxHourlyRainProb: number | null;
}): string {
  const { lang, icon, rainLikely, maxTemp, maxHourlyRainProb } = params;
  if (rainLikely || icon === 'rain') {
    if (lang === 'kn') return 'ಕೃಷಿ ಸಲಹೆ: ಮಳೆ ನಿರೀಕ್ಷೆಯಿರುವುದರಿಂದ ಔಷಧಿ ಸಿಂಪಡಣೆಯನ್ನು ಮುಂದೂಡಿ, ಕೊಯ್ಲು ಮಾಡಿದ ಧಾನ್ಯವನ್ನು ಮುಚ್ಚಿಡಿ ಮತ್ತು ಹೊಲದಲ್ಲಿ ನೀರು ಹರಿಯಲು ವ್ಯವಸ್ಥೆ ಮಾಡಿ.';
    if (lang === 'hi') return 'खेती सलाह: बारिश की संभावना है, इसलिए दवा का छिड़काव टाल दें, कटी फ़सल ढक कर रखें और खेत में जल-निकासी साफ़ रखें।';
    return 'Farming tip: Delay spraying pesticides or fertilisers until after the rain, cover harvested grain, and keep field drainage clear.';
  }
  if (maxTemp !== null && maxTemp >= 35) {
    if (lang === 'kn') return 'ಕೃಷಿ ಸಲಹೆ: ಬಿಸಿಲು ಹೆಚ್ಚಿರುವುದರಿಂದ ಬೆಳಿಗ್ಗೆ ಬೇಗ ಅಥವಾ ಸಂಜೆ ನೀರು ಹಾಯಿಸಿ ಮತ್ತು ಮಣ್ಣಿನ ತೇವಾಂಶ ಉಳಿಸಲು ಹೊದಿಕೆ (ಮಲ್ಚಿಂಗ್) ಬಳಸಿ.';
    if (lang === 'hi') return 'खेती सलाह: गर्मी अधिक है, इसलिए सुबह जल्दी या शाम को सिंचाई करें और नमी बचाने के लिए मल्चिंग रखें।';
    return 'Farming tip: With high heat today, irrigate early in the morning or evening and keep mulch on the soil to hold moisture.';
  }
  if (maxHourlyRainProb !== null && maxHourlyRainProb >= 25) {
    if (lang === 'kn') return 'ಕೃಷಿ ಸಲಹೆ: ಸ್ವಲ್ಪ ಮಳೆ ಸಾಧ್ಯತೆ ಇರುವುದರಿಂದ ಸಿಂಪಡಣೆಗೆ ಮುನ್ನ ಆಕಾಶ ಗಮನಿಸಿ ಮತ್ತು ಒಣಗಲು ಇಟ್ಟ ಧಾನ್ಯವನ್ನು ಮುಚ್ಚಲು ಸಿದ್ಧವಾಗಿಡಿ.';
    if (lang === 'hi') return 'खेती सलाह: हल्की बारिश की संभावना है, इसलिए छिड़काव से पहले आसमान देखें और सुखाई जा रही फ़सल ढकने के लिए तैयार रहें।';
    return 'Farming tip: There is a small chance of rain, so check the sky before spraying and stay ready to cover produce drying outdoors.';
  }
  if (lang === 'kn') return 'ಕೃಷಿ ಸಲಹೆ: ಒಣ ಹವಾಮಾನವಿರುವುದರಿಂದ ಹೊಲದ ಕೆಲಸ ಮತ್ತು ಅಗತ್ಯ ಸಿಂಪಡಣೆಗೆ ಅನುಕೂಲಕರ (ಲೇಬಲ್ ಪ್ರಮಾಣ ಪಾಲಿಸಿ). ನೀರು ಹಾಯಿಸುವ ಮುನ್ನ ಮಣ್ಣಿನ ತೇವಾಂಶ ಪರಿಶೀಲಿಸಿ.';
  if (lang === 'hi') return 'खेती सलाह: मौसम सूखा रहने की संभावना है, इसलिए खेत के काम और ज़रूरी छिड़काव के लिए ठीक समय है (लेबल अनुसार मात्रा रखें)। सिंचाई से पहले मिट्टी की नमी जाँचें।';
  return 'Farming tip: Dry weather is good for field work and planned spraying (follow label dose). Check soil moisture before irrigating.';
}

function buildWeatherSummary(params: {
  lang: WeatherLang;
  placeLabel: string | null;
  condition: string;
  currentTemp: number | null;
  maxTemp: number | null;
  minTemp: number | null;
  rainProb: number | null;
  rainAnalysis: RainAnalysis;
  farmingTip: string;
}): string {
  const { lang, placeLabel, condition, currentTemp, maxTemp, minTemp, rainProb, rainAnalysis, farmingTip } = params;
  const fmt = (n: number) => `${Math.round(n)}°C`;
  const effectiveRainProb = rainProb ?? rainAnalysis.maxHourlyRainProb;

  if (lang === 'kn') {
    const loc = placeLabel ? `${placeLabel}` : 'ನಿಮ್ಮ ಸ್ಥಳ';
    const parts = [`${loc} ಇಂದಿನ ಹವಾಮಾನ: ${condition}.`];
    if (currentTemp !== null) parts.push(`ಈಗಿನ ತಾಪಮಾನ ${fmt(currentTemp)}.`);
    if (maxTemp !== null && minTemp !== null) parts.push(`ಗರಿಷ್ಠ ${fmt(maxTemp)}, ಕನಿಷ್ಠ ${fmt(minTemp)}.`);
    if (effectiveRainProb !== null) parts.push(`ಇಂದಿನ ಮಳೆ ಸಾಧ್ಯತೆ ${Math.round(effectiveRainProb)}%.`);
    if (rainAnalysis.rainLikely && rainAnalysis.expectedRainTime) {
      const peakStr =
        rainAnalysis.maxHourlyRainProb !== null ? ` (ಗರಿಷ್ಠ ${Math.round(rainAnalysis.maxHourlyRainProb)}% ಸಾಧ್ಯತೆ)` : '';
      parts.push(`ಮುಂದಿನ 12 ಗಂಟೆಗಳಲ್ಲಿ ${rainAnalysis.expectedRainTime} ಮಳೆ ಬರುವ ಸಾಧ್ಯತೆ ಇದೆ${peakStr}.`);
    } else if (rainAnalysis.maxHourlyRainProb !== null) {
      const peakTime = rainAnalysis.peakHourLabel ? ` (${rainAnalysis.peakHourLabel})` : '';
      parts.push(`ಮುಂದಿನ 12 ಗಂಟೆಗಳಲ್ಲಿ ಮಳೆ ಬರುವ ಸಾಧ್ಯತೆ ಕಡಿಮೆ; ಗರಿಷ್ಠ ಸಾಧ್ಯತೆ ${Math.round(rainAnalysis.maxHourlyRainProb)}%${peakTime}.`);
    }
    parts.push(farmingTip);
    return parts.join(' ');
  }
  if (lang === 'hi') {
    const loc = placeLabel ? `${placeLabel}` : 'आपके स्थान';
    const parts = [`${loc} में आज का मौसम: ${condition}।`];
    if (currentTemp !== null) parts.push(`अभी तापमान ${fmt(currentTemp)} है।`);
    if (maxTemp !== null && minTemp !== null) parts.push(`अधिकतम ${fmt(maxTemp)}, न्यूनतम ${fmt(minTemp)}।`);
    if (effectiveRainProb !== null) parts.push(`आज बारिश की संभावना ${Math.round(effectiveRainProb)}% है।`);
    if (rainAnalysis.rainLikely && rainAnalysis.expectedRainTime) {
      const peakStr =
        rainAnalysis.maxHourlyRainProb !== null ? ` (अधिकतम ${Math.round(rainAnalysis.maxHourlyRainProb)}% संभावना)` : '';
      parts.push(`अगले 12 घंटों में ${rainAnalysis.expectedRainTime} बारिश होने की संभावना है${peakStr}।`);
    } else if (rainAnalysis.maxHourlyRainProb !== null) {
      const peakTime = rainAnalysis.peakHourLabel ? ` (${rainAnalysis.peakHourLabel})` : '';
      parts.push(`अगले 12 घंटों में बारिश की संभावना कम है; अधिकतम संभावना ${Math.round(rainAnalysis.maxHourlyRainProb)}%${peakTime}।`);
    }
    parts.push(farmingTip);
    return parts.join(' ');
  }
  const loc = placeLabel ? `in ${placeLabel}` : 'at your location';
  const parts = [`Today’s weather ${loc}: ${condition}.`];
  if (currentTemp !== null) parts.push(`Current temperature is ${fmt(currentTemp)}.`);
  if (maxTemp !== null && minTemp !== null) parts.push(`High ${fmt(maxTemp)}, low ${fmt(minTemp)}.`);
  if (effectiveRainProb !== null) parts.push(`Chance of rain today: ${Math.round(effectiveRainProb)}%.`);
  if (rainAnalysis.rainLikely && rainAnalysis.expectedRainTime) {
    const peakStr =
      rainAnalysis.maxHourlyRainProb !== null ? ` (up to ${Math.round(rainAnalysis.maxHourlyRainProb)}% chance)` : '';
    parts.push(`Rain is likely ${rainAnalysis.expectedRainTime}${peakStr}.`);
  } else if (rainAnalysis.maxHourlyRainProb !== null) {
    const peakTime = rainAnalysis.peakHourLabel ? ` around ${rainAnalysis.peakHourLabel}` : '';
    parts.push(`Rain is unlikely in the next 12 hours (highest chance ${Math.round(rainAnalysis.maxHourlyRainProb)}%${peakTime}).`);
  }
  parts.push(farmingTip);
  return parts.join(' ');
}

// POST /api/weather: Live today's weather from Open-Meteo (never stores or logs GPS coordinates)
app.post('/api/weather', requireAuth, weatherRateLimiter, async (req: AuthenticatedRequest, res: Response) => {
  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}) as Record<string, unknown>;
  const lang = detectWeatherLang(body.query, body.language);
  const rawPlace = typeof body.place === 'string' ? body.place.trim().slice(0, 100) : '';
  const hasLat = body.latitude !== undefined && body.latitude !== null;
  const hasLng = body.longitude !== undefined && body.longitude !== null;

  let lat: number | null = null;
  let lng: number | null = null;
  let placeName: string | null = null;
  let usedGeocoding = false;

  const fetchWithTimeout = async (url: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      return await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    if (hasLat || hasLng) {
      if (
        !hasLat ||
        !hasLng ||
        typeof body.latitude !== 'number' ||
        typeof body.longitude !== 'number' ||
        !Number.isFinite(body.latitude) ||
        !Number.isFinite(body.longitude) ||
        body.latitude < -90 ||
        body.latitude > 90 ||
        body.longitude < -180 ||
        body.longitude > 180
      ) {
        return res.status(400).json({
          error: 'Invalid location',
          message:
            lang === 'kn'
              ? 'ಅಮಾನ್ಯ ಸ್ಥಳ ವಿವರ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಗ್ರಾಮ ಅಥವಾ ಜಿಲ್ಲೆಯ ಹೆಸರನ್ನು ಬರೆಯಿರಿ.'
              : lang === 'hi'
                ? 'अमान्य स्थान। कृपया अपने गाँव या ज़िले का नाम लिखें।'
                : 'Invalid location. Please share your village or district name.',
        });
      }
      lat = body.latitude;
      lng = body.longitude;
    } else if (rawPlace) {
      usedGeocoding = true;
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(rawPlace)}&count=5&language=en&format=json`;
      const geoRes = await fetchWithTimeout(geoUrl);
      if (!geoRes.ok) {
        console.error('[KisanSetu Weather] Geocoding HTTP error:', geoRes.status);
        return res.status(502).json({
          error: 'Geocoding unavailable',
          message:
            lang === 'kn'
              ? 'ಈಗ ಸ್ಥಳವನ್ನು ಹುಡುಕಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
              : lang === 'hi'
                ? 'अभी स्थान खोजा नहीं जा सका। कृपया थोड़ी देर बाद फिर कोशिश करें।'
                : 'Could not look up that place right now. Please try again shortly.',
        });
      }
      const geoData = (await geoRes.json()) as {
        results?: Array<{
          name?: string;
          admin1?: string;
          country?: string;
          country_code?: string;
          latitude?: number;
          longitude?: number;
        }>;
      };
      const results = Array.isArray(geoData.results) ? geoData.results : [];
      if (results.length === 0) {
        return res.status(404).json({
          error: 'Place not found',
          message:
            lang === 'kn'
              ? 'ಆ ಸ್ಥಳ ಸಿಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಜಿಲ್ಲೆ ಅಥವಾ ಹತ್ತಿರದ ಪಟ್ಟಣದ ಹೆಸರನ್ನು ಬರೆಯಿರಿ.'
              : lang === 'hi'
                ? 'वह स्थान नहीं मिला। कृपया अपने ज़िले या पास के शहर का नाम लिखें।'
                : 'Could not find that place. Please try your district or nearest town name.',
        });
      }

      const best =
        results.find((r) => r.country_code === 'IN' && /karnataka/i.test(r.admin1 || '')) ||
        results.find((r) => r.country_code === 'IN') ||
        results[0];

      if (typeof best.latitude !== 'number' || typeof best.longitude !== 'number') {
        return res.status(502).json({
          error: 'Geocoding unavailable',
          message:
            lang === 'kn'
              ? 'ಈ ಸ್ಥಳಕ್ಕೆ ಹವಾಮಾನ ಮಾಹಿತಿ ಲಭ್ಯವಿಲ್ಲ.'
              : lang === 'hi'
                ? 'इस स्थान के लिए मौसम जानकारी उपलब्ध नहीं है।'
                : 'Weather coordinates were not available for that place.',
        });
      }

      lat = best.latitude;
      lng = best.longitude;
      placeName = [best.name, best.admin1, best.country].filter(Boolean).join(', ') || rawPlace;
    } else {
      return res.status(400).json({
        error: 'Missing location',
        needsPlace: true,
        message:
          lang === 'kn'
            ? 'ಇಂದಿನ ಹವಾಮಾನ ತಿಳಿಯಲು ದಯವಿಟ್ಟು Location ಆನ್ ಮಾಡಿ, ಅಥವಾ ನಿಮ್ಮ ಗ್ರಾಮ ಅಥವಾ ಜಿಲ್ಲೆಯ ಹೆಸರನ್ನು ಬರೆಯಿರಿ.'
            : lang === 'hi'
              ? 'आज का मौसम जानने के लिए कृपया Location चालू करें, या अपने गाँव या ज़िले का नाम लिखें।'
              : 'To check today’s weather, please turn on Location or tell me your village or district.',
      });
    }

    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(String(lat))}` +
      `&longitude=${encodeURIComponent(String(lng))}` +
      `&current=temperature_2m,weather_code` +
      `&hourly=precipitation_probability,weather_code` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&forecast_days=2&timezone=auto`;

    const weatherRes = await fetchWithTimeout(forecastUrl);
    if (!weatherRes.ok) {
      console.error('[KisanSetu Weather] Forecast HTTP error:', weatherRes.status);
      return res.status(502).json({
        error: 'Weather unavailable',
        message:
          lang === 'kn'
            ? 'ಈಗ ಹವಾಮಾನ ಮಾಹಿತಿಯನ್ನು ಪಡೆಯಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಪ್ರಯತ್ನಿಸಿ.'
            : lang === 'hi'
              ? 'अभी मौसम की जानकारी लोड नहीं हो सकी। कृपया बाद में फिर कोशिश करें।'
              : 'Could not load today’s weather from Open-Meteo right now. Please try again later.',
      });
    }

    const data = (await weatherRes.json()) as {
      timezone?: string;
      current?: { time?: unknown; temperature_2m?: unknown; weather_code?: unknown };
      hourly?: {
        time?: unknown[];
        precipitation_probability?: unknown[];
        weather_code?: unknown[];
      };
      daily?: {
        weather_code?: unknown[];
        temperature_2m_max?: unknown[];
        temperature_2m_min?: unknown[];
        precipitation_probability_max?: unknown[];
      };
    };

    const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const currentTime = typeof data.current?.time === 'string' ? data.current.time : null;
    const currentTemp = numOrNull(data.current?.temperature_2m);
    const weatherCode = numOrNull(data.current?.weather_code) ?? numOrNull(data.daily?.weather_code?.[0]);
    const maxTemp = numOrNull(data.daily?.temperature_2m_max?.[0]);
    const minTemp = numOrNull(data.daily?.temperature_2m_min?.[0]);
    const rainProb = numOrNull(data.daily?.precipitation_probability_max?.[0]);

    const rainAnalysis = analyzeRainNext12Hours(
      Array.isArray(data.hourly?.time) ? data.hourly.time : [],
      Array.isArray(data.hourly?.precipitation_probability) ? data.hourly.precipitation_probability : [],
      Array.isArray(data.hourly?.weather_code) ? data.hourly.weather_code : [],
      currentTime,
      lang
    );

    if (
      currentTemp === null &&
      maxTemp === null &&
      minTemp === null &&
      rainProb === null &&
      rainAnalysis.maxHourlyRainProb === null &&
      weatherCode === null
    ) {
      console.error('[KisanSetu Weather] Forecast returned empty fields');
      return res.status(502).json({
        error: 'Weather unavailable',
        message:
          lang === 'kn'
            ? 'ಹವಾಮಾನ ಡೇಟಾ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಪ್ರಯತ್ನಿಸಿ.'
            : lang === 'hi'
              ? 'मौसम डेटा उपलब्ध नहीं है। कृपया बाद में फिर कोशिश करें।'
              : 'Weather data is currently unavailable from Open-Meteo. Please try again later.',
      });
    }

    const wmo = describeWmoCode(weatherCode);
    const condition = wmo.labels[lang];
    const farmingTip = buildFarmingTip({
      lang,
      icon: wmo.icon,
      rainLikely: rainAnalysis.rainLikely,
      maxTemp,
      maxHourlyRainProb: rainAnalysis.maxHourlyRainProb,
    });
    const summary = buildWeatherSummary({
      lang,
      placeLabel: placeName,
      condition,
      currentTemp,
      maxTemp,
      minTemp,
      rainProb,
      rainAnalysis,
      farmingTip,
    });

    // Return response WITHOUT GPS coordinates
    return res.status(200).json({
      source: 'Open-Meteo',
      language: lang,
      usedGeocoding,
      placeName,
      icon: wmo.icon,
      conditionCategory: wmo.category,
      weatherCode,
      condition,
      currentTemp,
      maxTemp,
      minTemp,
      rainProb: rainProb ?? rainAnalysis.maxHourlyRainProb,
      maxHourlyRainProb: rainAnalysis.maxHourlyRainProb,
      rainLikely: rainAnalysis.rainLikely,
      expectedRainTime: rainAnalysis.expectedRainTime,
      expectedRainText: rainAnalysis.expectedRainText,
      hourly: rainAnalysis.hourly,
      farmingTip,
      timezone: typeof data.timezone === 'string' ? data.timezone : null,
      summary,
    });
  } catch (err) {
    console.error('[KisanSetu Weather] Request failed:', safeErrorLabel(err));
    return res.status(502).json({
      error: 'Weather unavailable',
      message:
        lang === 'kn'
          ? 'ಹವಾಮಾನ ಮಾಹಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕವನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.'
          : lang === 'hi'
            ? 'मौसम की जानकारी लोड नहीं हो सकी। कृपया अपना इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।'
            : 'Could not load today’s weather right now. Please check your connection and try again.',
    });
  }
});

// Payload and syntax error handling
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err && typeof err === 'object') {
    const errorObj = err as { type?: string; status?: number; message?: string };
    if (errorObj.type === 'entity.too.large' || errorObj.status === 413) {
      return res.status(413).json({
        error: 'Payload Too Large',
        message: 'Request payload exceeds the 10MB limit.',
      });
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Malformed JSON payload.',
      });
    }
  }
  console.error('[KisanSetu] Unhandled request error:', safeErrorLabel(err));
  return res.status(500).json({
    error: 'Server error',
    message: 'Something went wrong. Please try again.',
  });
});

// Generic 404 for unknown API endpoints
app.use('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({
    error: 'Not Found',
    message: 'The requested API route does not exist.',
  });
});

// Catch-all: fallback to login page
app.get('*', (_req: Request, res: Response) => {
  res.sendFile(path.resolve(__dirname, 'public', 'kisansetu-login.html'));
});

// Start server and initialize database connection
async function startServer() {
  if (!getConfiguredProjectId()) {
    console.warn('[KisanSetu Auth] WARNING: FIREBASE_PROJECT_ID is not set. Protected API endpoints will return 503 until configured.');
  } else if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    console.log('[KisanSetu Auth] Verifying ID tokens with FIREBASE_PROJECT_ID. Account deletion removes MongoDB data first and finishes in the browser.');
  }
  if (getConfiguredAdminEmails().length === 0) {
    console.warn('[KisanSetu Auth] WARNING: ADMIN_EMAILS is not set. Admin endpoints will return 503 until configured.');
  }

  console.log('[KisanSetu] Initializing database connection...');
  const dbStatus = await connectToDatabase();
  if (dbStatus.isConnected) {
    const cols = getCollections();
    if (cols) {
      try {
        await seedPluginsData(cols);
      } catch (seedErr) {
        console.warn('[KisanSetu Seed] Startup seed warning:', safeErrorLabel(seedErr));
      }
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[KisanSetu] Server running on port ${PORT} (env=${process.env.NODE_ENV || 'development'})`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('[KisanSetu] Fatal server boot error:', safeErrorLabel(err));
  });
}

export default app;
