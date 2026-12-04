/** Credits are BIGINT in Postgres and plain numbers in JSON. Refuse to silently lose precision. */
export function toCredits(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`credit value ${value} exceeds the safe integer range`);
  return n;
}
