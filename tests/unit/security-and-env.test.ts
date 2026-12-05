import { describe, expect, it } from 'vitest';

describe('Task 3: env validation, password policy, crypto, rate-limit, audit redaction', () => {
  it('parseEnv fails fast on missing or weak APP_ENC_KEY and APP_HMAC_SECRET', async () => {
    const { parseEnv } = await import('@/server/config/env');
    expect(() => parseEnv({})).toThrow();
    expect(() =>
      parseEnv({
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/heyum',
        APP_ENC_KEY: 'too-short',
        APP_HMAC_SECRET: 'short',
      }),
    ).toThrow();

    const ok = parseEnv({
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/heyum',
      APP_ENC_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      APP_HMAC_SECRET: 'a-very-strong-hmac-secret-at-least-32-chars',
    });
    expect(ok.GUEST_RETENTION_DAYS).toBe(90);
    expect(ok.ALLOW_SELF_APPROVAL).toBe(false);
  });

  it('validatePasswordPolicy enforces 12-128 chars and all 4 ASCII character classes', async () => {
    const { validatePasswordPolicy } = await import('@/server/security/password');
    expect(validatePasswordPolicy('Short1!a').ok).toBe(false);
    expect(validatePasswordPolicy(`${'Aa1!'.repeat(33)}`).ok).toBe(false); // 132 chars
    expect(validatePasswordPolicy('lowercase1234!').ok).toBe(false); // no upper
    expect(validatePasswordPolicy('UPPERCASE1234!').ok).toBe(false); // no lower
    expect(validatePasswordPolicy('NoDigitsHere!!').ok).toBe(false); // no digit
    expect(validatePasswordPolicy('NoSpecial12345').ok).toBe(false); // no special
    expect(validatePasswordPolicy('SpaceOnly 1234A').ok).toBe(false); // space is not special
    expect(validatePasswordPolicy('ValidPass!2026').ok).toBe(true);
  });

  it('hashPassword uses Argon2id with unique salt per call and verifies accurately', async () => {
    const { hashPassword, verifyPassword } = await import('@/server/security/password');
    const h1 = await hashPassword('ValidPass!2026');
    const h2 = await hashPassword('ValidPass!2026');
    expect(h1.startsWith('$argon2id$')).toBe(true);
    expect(h2.startsWith('$argon2id$')).toBe(true);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword(h1, 'ValidPass!2026')).toBe(true);
    expect(await verifyPassword(h1, 'WrongPass!2026')).toBe(false);
  });

  it('AES-256-GCM field encryption uses unique IV, round-trips, and rejects tampering', async () => {
    process.env.DATABASE_URL = 'postgresql://u:p@127.0.0.1:5433/heyum';
    process.env.APP_ENC_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.APP_HMAC_SECRET = 'heyum-test-hmac-secret-at-least-32-chars-long';

    const { encryptField, decryptField, hmacSha256, timingSafeEqualHex } = await import(
      '@/server/security/crypto'
    );
    const c1 = encryptField('010-1234-5678');
    const c2 = encryptField('010-1234-5678');
    expect(c1).not.toBe(c2);
    expect(decryptField(c1)).toBe('010-1234-5678');
    expect(decryptField(c2)).toBe('010-1234-5678');

    const tampered = `${c1.slice(0, -2)}ff`;
    expect(() => decryptField(tampered)).toThrow();

    const mac1 = hmacSha256('OTP:LOGIN', '123456');
    const mac2 = hmacSha256('OTP:REGISTER', '123456');
    expect(mac1).toHaveLength(64);
    expect(mac1).not.toBe(mac2);
    expect(timingSafeEqualHex(mac1, mac1)).toBe(true);
    expect(timingSafeEqualHex(mac1, mac2)).toBe(false);
  });

  it('sanitizeAuditMetadata strips sensitive fields while keeping safe IDs', async () => {
    const { sanitizeAuditMetadata } = await import('@/server/audit/audit-service');
    const clean = sanitizeAuditMetadata({
      password: 'secret',
      otpCode: '123456',
      consultBody: 'sensitive tax info',
      mobile: '010-1111-2222',
      email: 'user@example.com',
      token: 'abc',
      publicNo: 'HY-2026-TEST',
      status: 'RECEIVED',
    });
    expect(clean).toEqual({ publicNo: 'HY-2026-TEST', status: 'RECEIVED' });
  });

  it('rate limiter enforces limit per window and returns retryAfterSec', async () => {
    const { createRateLimiter } = await import('@/server/security/rate-limit');
    const rl = createRateLimiter();
    expect(rl.checkAndConsume('k1', 2, 60_000).allowed).toBe(true);
    expect(rl.checkAndConsume('k1', 2, 60_000).allowed).toBe(true);
    const third = rl.checkAndConsume('k1', 2, 60_000);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });
});
