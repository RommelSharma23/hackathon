import 'server-only';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { UserError } from './upload-csv';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const MIN_PASSWORD = 10;

/** Throws a UserError a person can act on. */
export function checkPasswordRules(pw: string) {
  if (pw.length < MIN_PASSWORD) throw new UserError(`Use a password of at least ${MIN_PASSWORD} characters.`);
  if (pw.length > 200) throw new UserError('That password is too long.');
  if (/^\s|\s$/.test(pw)) throw new UserError('The password cannot start or end with a space.');
}

/** "scrypt$<salt>$<hash>", both base64. */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, saltB64, hashB64] = stored.split('$');
  if (kind !== 'scrypt' || !saltB64 || !hashB64) return false;
  const want = Buffer.from(hashB64, 'base64');
  const got = await scrypt(pw, Buffer.from(saltB64, 'base64'), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Burns the same time as a real check, so an unknown account looks like a wrong password. */
export async function fakeVerify(pw: string) {
  await verifyPassword(pw, 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64'));
}
