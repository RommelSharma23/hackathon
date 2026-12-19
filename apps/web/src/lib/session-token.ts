/**
 * Signed session cookie value: "<userId>.<expiryMs>.<signature>". Uses Web Crypto only, so the
 * same code runs in the middleware (edge) and in server actions (node).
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

export async function signSession(userId: string, secret: string): Promise<string> {
  const payload = `${userId}.${Date.now() + SESSION_DAYS * 86_400_000}`;
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(payload));
  return `${payload}.${toB64Url(sig)}`;
}

/** The user id inside a valid, unexpired token, otherwise null. */
export async function readSession(token: string | undefined, secret: string): Promise<string | null> {
  if (!token) return null;
  const [userId, exp, sig] = token.split('.');
  if (!userId || !exp || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64Url(sig), enc.encode(`${userId}.${exp}`));
    if (!ok || Number(exp) < Date.now()) return null;
    return userId;
  } catch {
    return null;
  }
}

/**
 * on:     APP_PASSWORD is set, so everyone must sign in.
 * off:    not set, in development only, so local work stays frictionless.
 * broken: not set in production. Nobody can sign in, which is safer than leaving the app open.
 */
export function authMode(): 'on' | 'off' | 'broken' {
  if (process.env.APP_PASSWORD) return 'on';
  return process.env.NODE_ENV === 'production' ? 'broken' : 'off';
}

/** Changing the password invalidates every session. */
export const sessionSecret = () => `mailpilot:${process.env.AUTH_SECRET ?? ''}:${process.env.APP_PASSWORD ?? ''}`;
