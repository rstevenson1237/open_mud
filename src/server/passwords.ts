// Passwords are kept only as scrypt hashes, with the settings that OWASP
// recommends: 32 MiB of memory and three passes for each.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const COST = 2 ** 15;
const BLOCK_SIZE = 8;
const PASSES = 3;
const HASH_BYTES = 32;
const SALT_BYTES = 16;
const MAX_MEMORY = 64 * 1024 * 1024;
/** Each hash takes much memory and time, so few run at once and few may wait. */
const MOST_AT_ONCE = 2;
const MOST_WAITING = 50;

export class BusyError extends Error {}

let running = 0;
const waiting: (() => void)[] = [];

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, COST, BLOCK_SIZE, PASSES);
  return ["scrypt", COST, BLOCK_SIZE, PASSES, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function isPassword(password: string, stored: string): Promise<boolean> {
  const [, cost, blockSize, passes, salt = "", hash = ""] = stored.split("$");
  const expected = Buffer.from(hash, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"), Number(cost), Number(blockSize), Number(passes));
  return timingSafeEqual(actual, expected);
}

async function derive(password: string, salt: Buffer, cost: number, blockSize: number, passes: number): Promise<Buffer> {
  await takeTurn();
  try {
    return await new Promise((resolve, reject) => {
      // The same letters can be typed as different bytes on different devices.
      scrypt(password.normalize("NFKC"), salt, HASH_BYTES, { N: cost, r: blockSize, p: passes, maxmem: MAX_MEMORY }, (error, hash) => (error ? reject(error) : resolve(hash)));
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

function takeTurn(): Promise<void> | void {
  if (running < MOST_AT_ONCE) {
    running += 1;
    return;
  }
  if (waiting.length >= MOST_WAITING) throw new BusyError("The server is busy. Try again in a minute.");
  return new Promise((resolve) => { waiting.push(resolve); });
}
