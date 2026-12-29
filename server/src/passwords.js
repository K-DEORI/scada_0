import bcrypt from 'bcryptjs';
import { hash, verify, Algorithm } from '@node-rs/argon2';

export const ARGON2_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

const ARGON2ID_PREFIX = `$argon2id$v=19$m=${ARGON2_OPTIONS.memoryCost},t=${ARGON2_OPTIONS.timeCost},p=${ARGON2_OPTIONS.parallelism}$`;
const BCRYPT_RE = /^\$2[aby]\$\d{2}\$/;

export const hashPassword = (password) => hash(password, ARGON2_OPTIONS);

export async function verifyPassword(storedHash, password) {
  if (typeof storedHash !== 'string' || typeof password !== 'string') return false;
  try {
    if (storedHash.startsWith('$argon2')) return await verify(storedHash, password);
    if (BCRYPT_RE.test(storedHash)) return await bcrypt.compare(password, storedHash);
  } catch {
    return false;
  }
  return false;
}

export const needsRehash = (storedHash) =>
  typeof storedHash !== 'string' || !storedHash.startsWith(ARGON2ID_PREFIX);
