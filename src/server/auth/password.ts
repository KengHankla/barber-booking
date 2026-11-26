import { hash, verify, type Options } from '@node-rs/argon2';

/**
 * Password hashing with argon2id (ADR-0006). Parameters follow the OWASP minimum for argon2id
 * (m=19 MiB, t=2, p=1). Parameters are stored in the hash string, so they can be raised later
 * without breaking existing hashes.
 */

// `Algorithm` is a const enum in the package typings, which isolatedModules cannot inline.
const ARGON2ID = 2 as Options['algorithm'];

const OPTIONS: Options = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

/** False for a wrong password or a malformed stored hash. */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(storedHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Runs a real verification against a throwaway hash and returns false. Login calls this when the
 * email is unknown so the response time does not reveal whether an account exists.
 */
export async function verifyAgainstDummy(password: string): Promise<boolean> {
  dummyHash ??= hashPassword('dummy-password-for-timing-equalisation');
  await verifyPassword(await dummyHash, password);
  return false;
}
