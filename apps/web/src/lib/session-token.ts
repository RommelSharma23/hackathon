/**
 * Signed session cookie: "<userId>.<expiryMs>.<fingerprint>.<signature>". Web Crypto only, so
 * the same code runs in the middleware (edge) and in server actions (node).
 *
 * The fingerprint is a short hash of the user's current password hash. The middleware only
 * checks the signature; the server also compares the fingerprint, so changing or resetting a
 * password signs that user out everywhere.
 */
const enc = new TextEncoder();

const toB64Url = (buf: ArrayBuffer) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64Url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

const hmacKey = (secret: string) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export const SESSION_COOKIE = 'mp_session';
export const SESSION_DAYS = 7;

export async function signSession(userId: string, fingerprint: string, secret: string): Promise<string> {
  const payload = `${userId}.${Date.now() + SESSION_DAYS * 86_400_000}.${fingerprint}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(payload));
  return `${payload}.${toB64Url(sig)}`;
}

/** Who a valid, unexpired token belongs to, otherwise null. */
export async function readSession(token: string | undefined, secret: string): Promise<{ userId: string; fingerprint: string } | null> {
  if (!token) return null;
  const [userId, exp, fingerprint, sig] = token.split('.');
  if (!userId || !exp || !fingerprint || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64Url(sig), enc.encode(`${userId}.${exp}.${fingerprint}`));
    if (!ok || Number(exp) < Date.now()) return null;
    return { userId, fingerprint };
  } catch {
    return null;
  }
}

/**
 * on:  everyone signs in. The default, in every environment.
 * off: only in development, with AUTH_DISABLED=1. Ignored in production, so it cannot be left on by mistake.
 */
export function authMode(): 'on' | 'off' {
  return process.env.AUTH_DISABLED === '1' && process.env.NODE_ENV !== 'production' ? 'off' : 'on';
}

/** Signing key. AUTH_SECRET if set, otherwise derived from the server's own database key. */
export const sessionSecret = () => `mailpilot:${process.env.AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || ''}`;
