import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, otpauthUrl, totp, verifyTotp } from './totp.js';
import { SecretBox } from './secret-box.js';

// RFC 6238 appendix B (SHA-1 key "12345678901234567890").
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const VECTORS: Array<[number, string]> = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('totp', () => {
  it.each(VECTORS)('matches the RFC 6238 vector at t=%i', (t, code) => {
    expect(totp(RFC_SECRET, t * 1000, 8)).toBe(code);
  });

  it('round-trips base32', () => {
    const buf = Buffer.from('any bytes \u0000ÿ here');
    expect(base32Decode(base32Encode(buf))).toEqual(buf);
    expect(base32Encode(Buffer.from('12345678901234567890'))).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it('accepts the current code and one step of drift, and returns the step', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    const secret = base32Decode(RFC_SECRET);
    expect(verifyTotp(RFC_SECRET, hotp(secret, step), now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, hotp(secret, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, hotp(secret, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, hotp(secret, step + 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '12345', now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now)).toBeNull();
  });

  it('builds an otpauth URI', () => {
    expect(otpauthUrl('ABC', 'a@b.dev', 'Fruit Machine')).toBe(
      'otpauth://totp/Fruit%20Machine%3Aa%40b.dev?secret=ABC&issuer=Fruit+Machine&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('SecretBox', () => {
  it('seals and opens, and rejects tampering or the wrong key', () => {
    const box = new SecretBox(SecretBox.devKey());
    const sealed = box.seal('JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(box.open(sealed)).toBe('JBSWY3DPEHPK3PXP');
    const parts = sealed.split('.');
    parts[3] = Buffer.from('x').toString('base64url');
    expect(() => box.open(parts.join('.'))).toThrow();
    expect(() => new SecretBox(Buffer.alloc(32, 1).toString('base64')).open(sealed)).toThrow();
  });
});
