import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const VERSION = 'v1';
const COST = 16_384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const KEY_LENGTH = 64;

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      KEY_LENGTH,
      { N: COST, r: BLOCK_SIZE, p: PARALLELIZATION },
      (error, derivedKey) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(derivedKey as Buffer);
      }
    );
  });
}

function encodeBuffer(value: Buffer): string {
  return value.toString('base64url');
}

function decodeBuffer(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derivedKey = await deriveKey(password, salt);

  return [
    'scrypt',
    VERSION,
    COST,
    BLOCK_SIZE,
    PARALLELIZATION,
    encodeBuffer(salt),
    encodeBuffer(derivedKey),
  ].join('$');
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  try {
    const [algorithm, version, cost, blockSize, parallelization, encodedSalt, encodedKey] =
      encodedHash.split('$');

    if (
      algorithm !== 'scrypt' ||
      version !== VERSION ||
      cost !== String(COST) ||
      blockSize !== String(BLOCK_SIZE) ||
      parallelization !== String(PARALLELIZATION) ||
      !encodedSalt ||
      !encodedKey
    ) {
      return false;
    }

    const salt = decodeBuffer(encodedSalt);
    const expectedKey = decodeBuffer(encodedKey);
    if (salt.length === 0 || expectedKey.length !== KEY_LENGTH) {
      return false;
    }

    const actualKey = await deriveKey(password, salt);

    return timingSafeEqual(actualKey, expectedKey);
  } catch {
    return false;
  }
}
