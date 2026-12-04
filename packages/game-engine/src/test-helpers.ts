import type { RandomInt } from './engine.js';

/** RandomInt that returns the given values in order (and asserts nothing is left unused by the caller). */
export function scriptedRng(values: number[]): RandomInt & { remaining: () => number } {
  const queue = [...values];
  const fn = ((max: number) => {
    const v = queue.shift();
    if (v === undefined) throw new Error('scriptedRng exhausted');
    if (v >= max) throw new Error(`scripted value ${v} >= max ${max}`);
    return v;
  }) as RandomInt & { remaining: () => number };
  fn.remaining = () => queue.length;
  return fn;
}
