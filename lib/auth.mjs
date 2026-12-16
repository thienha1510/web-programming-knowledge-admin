import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const parameters = {
  scrypt: { N: 2 ** 17, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
  'scrypt-v2': { N: 2 ** 15, r: 8, p: 3, maxmem: 48 * 1024 * 1024 },
};
const hashFormat = /^(scrypt|scrypt-v2):([0-9a-f]{32}):([0-9a-f]{128})$/;
const dummy = 'scrypt-v2:' + '0'.repeat(32) + ':' + '0'.repeat(128);
export const day = 86_400_000;

export function validPassword(value) {
  return typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value) <= 256;
}

export function normalizeUsername(username) {
  return typeof username === 'string' ? username.trim().toLowerCase() : '';
}

export function validUsername(username) {
  return /^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username);
}

export const validHash = value => typeof value === 'string' && hashFormat.test(value);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 64, parameters['scrypt-v2']);
  return 'scrypt-v2:' + salt.toString('hex') + ':' + hash.toString('hex');
}

export async function verifyPassword(password, stored) {
  const [, scheme, salt, hash] = hashFormat.exec(stored ?? dummy);
  const actual = await derive(password, Buffer.from(salt, 'hex'), 64, parameters[scheme]);
  return timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = value => createHash('sha256').update(value).digest('hex');

export function readToken(headers, name) {
  const value = headers.get('cookie')?.split(';').map(part => part.trim()).find(part =>
    part.startsWith(name + '='))?.slice(name.length + 1);
  return /^[\w-]{43}$/.test(value ?? '') ? value : null;
}

export function sessionCookie(name, token, maxAge, secure) {
  return name + '=' + token + '; Max-Age=' + Math.floor(maxAge / 1000) +
    '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
}
