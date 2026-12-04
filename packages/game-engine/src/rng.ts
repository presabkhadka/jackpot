import { randomInt } from 'node:crypto';
import type { RandomInt } from './engine.js';

/** CSPRNG-backed RandomInt (Node's crypto.randomInt, which avoids modulo bias). */
export const cryptoRandomInt: RandomInt = (maxExclusive) => randomInt(maxExclusive);

/**
 * Deterministic PRNG (mulberry32) for tests and reproducible simulations ONLY.
 * Never use this to decide real outcomes.
 */
export function seededRandomInt(seed: number): RandomInt {
  let a = seed >>> 0;
  return (maxExclusive) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(u * maxExclusive);
  };
}
