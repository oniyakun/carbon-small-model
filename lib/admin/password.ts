import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ["scrypt-v1", salt.toString("hex"), key.toString("hex")].join("$");
}

export async function verifyPassword(password: string, digest: string | null) {
  // Spend the same KDF work when the account does not exist.
  const match = /^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(digest ?? "");
  const salt = match ? Buffer.from(match[1], "hex") : randomBytes(16);
  const key = await derive(password, salt);
  const expected = match ? Buffer.from(match[2], "hex") : Buffer.alloc(64);
  return timingSafeEqual(key, expected) && !!match;
}
