import { Request, Response, NextFunction } from 'express';
import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import dotenv from 'dotenv';

dotenv.config();

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
  picture?: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
}

export class AuthConfigError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AuthConfigError';
    this.code = code;
  }
}

let firebaseApp: App | null = null;
let hasServiceAccount = false;

export function getConfiguredProjectId(): string | null {
  const value = process.env.FIREBASE_PROJECT_ID?.trim();
  return value ? value : null;
}

export function getConfiguredAdminEmails(): string[] {
  const raw = process.env.ADMIN_EMAILS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function safeAuthErrorLabel(err: unknown): string {
  if (!err || typeof err !== 'object') return 'unknown_error';
  const rec = err as { code?: unknown; name?: unknown };
  if (typeof rec.code === 'string' && rec.code.trim()) return rec.code.trim();
  if (typeof rec.name === 'string' && rec.name.trim()) return rec.name.trim();
  return 'unknown_error';
}

function getFirebaseAdminApp(): App {
  if (firebaseApp) return firebaseApp;

  const existingApps = getApps();
  if (existingApps.length > 0) {
    firebaseApp = existingApps[0];
    return firebaseApp;
  }

  const envProjectId = getConfiguredProjectId();
  const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();

  if (serviceAccountRaw) {
    let parsed: Record<string, unknown>;
    try {
      const result = JSON.parse(serviceAccountRaw);
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        throw new Error('Service account JSON must be an object');
      }
      parsed = result as Record<string, unknown>;
    } catch {
      console.error('[KisanSetu Auth] FIREBASE_SERVICE_ACCOUNT_JSON could not be parsed.');
      throw new AuthConfigError(
        'INVALID_SERVICE_ACCOUNT',
        'Authentication is not configured: FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON.'
      );
    }

    const saProjectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
    const projectId = envProjectId || saProjectId;
    if (!projectId) {
      throw new AuthConfigError(
        'MISSING_FIREBASE_PROJECT_ID',
        'Authentication is not configured: FIREBASE_PROJECT_ID is missing.'
      );
    }

    firebaseApp = initializeApp({
      credential: cert(parsed as Parameters<typeof cert>[0]),
      projectId,
    });
    hasServiceAccount = true;
    console.log('[KisanSetu Auth] Initialized firebase-admin with service account.');
    return firebaseApp;
  }

  if (!envProjectId) {
    throw new AuthConfigError(
      'MISSING_FIREBASE_PROJECT_ID',
      'Authentication is not configured: FIREBASE_PROJECT_ID is missing.'
    );
  }

  // Verify Firebase ID tokens using FIREBASE_PROJECT_ID (signature, expiry, audience, issuer).
  // Revoked-token checks stay inactive without a service account key (tracked as open in AUDIT.md).
  firebaseApp = initializeApp({ projectId: envProjectId });
  console.log(
    '[KisanSetu Auth] Verifying Firebase ID tokens with FIREBASE_PROJECT_ID.'
  );
  return firebaseApp;
}

export function isServiceAccountConfigured(): boolean {
  try {
    getFirebaseAdminApp();
    return hasServiceAccount;
  } catch {
    return false;
  }
}

export async function verifyBearerToken(authHeader: string | undefined): Promise<DecodedIdToken> {
  if (!authHeader || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    throw new Error('MISSING_TOKEN');
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new Error('MISSING_TOKEN');
  }

  const app = getFirebaseAdminApp();
  const auth = getAuth(app);
  // Always verifies RS256 signature, expiration, audience, and issuer via FIREBASE_PROJECT_ID.
  // Checks token revocation only when FIREBASE_SERVICE_ACCOUNT_JSON is configured.
  return auth.verifyIdToken(token, hasServiceAccount);
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded.uid || typeof decoded.uid !== 'string') {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Invalid authentication token.',
      });
    }

    req.authUser = {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : undefined,
      emailVerified: decoded.email_verified === true,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      picture: typeof decoded.picture === 'string' ? decoded.picture : undefined,
    };
    next();
  } catch (err: unknown) {
    if (err instanceof AuthConfigError) {
      return res.status(503).json({
        error: 'Auth not configured',
        message: err.message,
      });
    }

    const msg = err instanceof Error ? err.message : '';
    const errCode = (err as { code?: unknown })?.code;
    const code = typeof errCode === 'string' ? errCode : '';

    if (msg === 'MISSING_TOKEN') {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Please sign in to continue.',
      });
    }

    if (code === 'auth/id-token-revoked' || code === 'auth/user-disabled') {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Your sign-in session has been revoked. Please log in again.',
      });
    }

    if (
      hasServiceAccount &&
      (code === 'auth/insufficient-permission' ||
        code === 'app/invalid-credential' ||
        /default credentials|credential|service account/i.test(msg))
    ) {
      console.error('[KisanSetu Auth] Revocation check failed:', safeAuthErrorLabel(err));
      return res.status(503).json({
        error: 'Auth not configured',
        message: 'Server authentication credentials failed while checking revoked sessions.',
      });
    }

    return res.status(401).json({
      error: 'Unauthorized',
      message: 'Your sign-in session is invalid or expired. Please log in again.',
    });
  }
}

export function isAdminUser(user: AuthenticatedUser | undefined): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  const configured = getConfiguredAdminEmails();
  if (configured.length === 0) return false;
  return configured.includes(user.email.toLowerCase());
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'Please sign in to continue.',
    });
  }
  const configured = getConfiguredAdminEmails();
  if (configured.length === 0) {
    return res.status(503).json({
      error: 'Admin not configured',
      message: 'Admin access is not configured: ADMIN_EMAILS is missing.',
    });
  }
  if (!isAdminUser(req.authUser)) {
    return res.status(403).json({
      error: 'Forbidden',
      message: 'Admin access is required to perform this action.',
    });
  }
  next();
}

export async function tryDeleteAuthUser(uid: string): Promise<boolean> {
  if (!isServiceAccountConfigured()) return false;
  try {
    const app = getFirebaseAdminApp();
    await getAuth(app).deleteUser(uid);
    return true;
  } catch (err: unknown) {
    // Ignore if already deleted (makes retries safe/idempotent)
    const errCode = (err as { code?: string })?.code;
    if (errCode === 'auth/user-not-found') return true;
    console.warn('[KisanSetu Auth] Failed to delete Firebase Auth user server-side:', safeAuthErrorLabel(err));
    return false;
  }
}
