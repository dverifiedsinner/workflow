import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let firebaseApiKey = '';
try {
  if (fs.existsSync(firebaseConfigPath)) {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseApiKey = parsed.apiKey || '';
  }
} catch {
  firebaseApiKey = '';
}

// Ephemeral fallback key if FLOW_CREDENTIAL_KEY is not configured in env
const runtimeEncryptionKey: Buffer = (() => {
  const envKey = process.env.FLOW_CREDENTIAL_KEY?.trim();
  if (envKey && /^[0-9a-fA-F]{64}$/.test(envKey)) {
    return Buffer.from(envKey, 'hex');
  }
  if (envKey && envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  return crypto.randomBytes(32);
})();

export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

interface CachedTokenEntry {
  user: AuthenticatedUser;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedTokenEntry>();

export async function verifyFirebaseIdToken(idToken: string): Promise<AuthenticatedUser | null> {
  if (!idToken || idToken.length < 40 || !firebaseApiKey) return null;
  const cacheKey = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; displayName?: string }>;
    };
    const u = data.users?.[0];
    if (!u?.localId || !u.email) return null;

    const authed: AuthenticatedUser = {
      uid: u.localId,
      email: u.email,
      emailVerified: Boolean(u.emailVerified),
      displayName: u.displayName,
    };

    tokenCache.set(cacheKey, { user: authed, expiresAt: Date.now() + 60_000 });
    if (tokenCache.size > 500) {
      const oldestKey = tokenCache.keys().next().value;
      if (oldestKey) tokenCache.delete(oldestKey);
    }
    return authed;
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const token = bearer || queryToken;

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in to FLOW.' });
    return;
  }

  const user = await verifyFirebaseIdToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
    return;
  }
  req.user = user;
  next();
}

export function encryptSecret(plaintext: string): { encryptedSecret: string; iv: string; authTag: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', runtimeEncryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encryptedSecret: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecret(encryptedSecret: string, ivBase64: string, authTagBase64: string): string {
  const iv = Buffer.from(ivBase64, 'base64');
  const authTag = Buffer.from(authTagBase64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', runtimeEncryptionKey, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedSecret, 'base64')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function resolveConfinedPath(baseDir: string, unsafeFileName: string): string {
  const cleanName = path.basename(unsafeFileName).replace(/[^a-zA-Z0-9._\-]/g, '_');
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(resolvedBase, cleanName);
  if (!resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path outside storage boundary.');
  }
  return resolved;
}

function isPrivateIpOrHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv4 private / link-local / cloud metadata ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

export function validateNavigationUrl(
  rawUrl: string,
  allowedDomains?: string[]
): { ok: true; normalizedUrl: string; isSandbox: boolean } | { ok: false; reason: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'URL cannot be empty.' };
  }

  // Allow shorthand relative path to the built-in University Sandbox Portal
  if (trimmed.startsWith('/sandbox-portal')) {
    return {
      ok: true,
      normalizedUrl: `http://127.0.0.1:3000${trimmed}`,
      isSandbox: true,
    };
  }

  let withProtocol = trimmed;
  if (!/^https?:\/\//i.test(withProtocol)) {
    withProtocol = `https://${withProtocol}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return { ok: false, reason: 'Malformed URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only HTTP and HTTPS websites are permitted.' };
  }

  // Allow the built-in Authorized University Sandbox Portal on local port 3000
  const isLocalSandboxHost =
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
    (parsed.port === '3000' || parsed.port === '') &&
    parsed.pathname.startsWith('/sandbox-portal');

  // Also allow APP_URL /sandbox-portal mapped to local 127.0.0.1:3000 so headless browser reaches it reliably
  const appUrlHost = (() => {
    try {
      return process.env.APP_URL ? new URL(process.env.APP_URL).hostname : '';
    } catch {
      return '';
    }
  })();

  if (isLocalSandboxHost || (appUrlHost && parsed.hostname === appUrlHost && parsed.pathname.startsWith('/sandbox-portal'))) {
    return {
      ok: true,
      normalizedUrl: `http://127.0.0.1:3000${parsed.pathname}${parsed.search}`,
      isSandbox: true,
    };
  }

  if (isPrivateIpOrHost(parsed.hostname)) {
    return { ok: false, reason: 'Access to private, loopback, or metadata network addresses is blocked.' };
  }

  if (allowedDomains && allowedDomains.length > 0) {
    const host = parsed.hostname.toLowerCase();
    const matched = allowedDomains.some((d) => {
      const clean = d.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
      return clean && (host === clean || host.endsWith(`.${clean}`));
    });
    if (!matched) {
      return {
        ok: false,
        reason: `Domain "${parsed.hostname}" is not in your authorized domains list. Update Settings to allow it.`,
      };
    }
  }

  return { ok: true, normalizedUrl: parsed.toString(), isSandbox: false };
}

export function sanitizeAuditText(input: string, secretsToMask: string[] = []): string {
  let out = input;
  for (const secret of secretsToMask) {
    if (secret && secret.length >= 3) {
      out = out.split(secret).join('••••••••');
    }
  }
  return out
    .replace(/(password|passwd|pwd|token|secret|api_?key)\s*[:=]\s*[^\s,;]+/gi, '$1: [REDACTED]')
    .slice(0, 1000);
}
