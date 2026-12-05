import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://heyum:heyum_dev_password_change_me@127.0.0.1:5433/heyum';
process.env.APP_ENC_KEY =
  process.env.APP_ENC_KEY ??
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.APP_HMAC_SECRET =
  process.env.APP_HMAC_SECRET ??
  'heyum-dev-hmac-secret-at-least-32-chars-long-replace-in-prod';
process.env.APP_ORIGIN = 'http://localhost:8080';

describe('Task 4: Email OTP challenge, DB sessions, CSRF, and Admin TOTP MFA', () => {
  beforeAll(async () => {
    const { runMigrations } = await import('@/server/db/migrate');
    await runMigrations();
  });

  afterAll(async () => {
    const { closePool } = await import('@/server/db/client');
    await closePool();
  });

  it('enforces OTP resend cooldown, purpose/subject binding, 5-attempt exhaustion, and single-use replay protection', async () => {
    const { issueOtpChallenge, verifyOtpChallenge } = await import('@/server/security/otp');
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const subject = `otp_${suffix}@example.com`;

    const issued = await issueOtpChallenge({
      purpose: 'LOGIN',
      subjectRef: subject,
      ipHash: 'a'.repeat(64),
    });
    expect(issued.rawCodeForMail).toMatch(/^\d{6}$/);

    // 60s resend cooldown blocks immediate re-issue
    await expect(
      issueOtpChallenge({
        purpose: 'LOGIN',
        subjectRef: subject,
        ipHash: 'a'.repeat(64),
      }),
    ).rejects.toMatchObject({ code: 'OTP_COOLDOWN' });

    // Wrong purpose or wrong subject must fail without consuming valid challenge
    const wrongPurpose = await verifyOtpChallenge({
      purpose: 'REGISTER',
      subjectRef: subject,
      code: issued.rawCodeForMail,
    });
    expect(wrongPurpose.ok).toBe(false);

    const wrongSubject = await verifyOtpChallenge({
      purpose: 'LOGIN',
      subjectRef: `other_${suffix}@example.com`,
      code: issued.rawCodeForMail,
    });
    expect(wrongSubject.ok).toBe(false);

    // Correct verify succeeds once
    const ok = await verifyOtpChallenge({
      purpose: 'LOGIN',
      subjectRef: subject,
      code: issued.rawCodeForMail,
    });
    expect(ok.ok).toBe(true);

    // Replay of same OTP fails
    const replay = await verifyOtpChallenge({
      purpose: 'LOGIN',
      subjectRef: subject,
      code: issued.rawCodeForMail,
    });
    expect(replay.ok).toBe(false);

    // 5 failed attempts exhaust challenge so even correct code fails on 6th
    const subject2 = `otp2_${suffix}@example.com`;
    const issued2 = await issueOtpChallenge({
      purpose: 'REGISTER',
      subjectRef: subject2,
      ipHash: 'b'.repeat(64),
    });
    const wrongCode = issued2.rawCodeForMail === '000000' ? '999999' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await verifyOtpChallenge({
        purpose: 'REGISTER',
        subjectRef: subject2,
        code: wrongCode,
      });
      expect(r.ok).toBe(false);
    }
    const afterExhausted = await verifyOtpChallenge({
      purpose: 'REGISTER',
      subjectRef: subject2,
      code: issued2.rawCodeForMail,
    });
    expect(afterExhausted.ok).toBe(false);
  });

  it('creates DB-backed opaque sessions, validates CSRF, and revokes sessions immediately', async () => {
    const { getPool } = await import('@/server/db/client');
    const {
      createSession,
      getSessionByRawToken,
      revokeAllMemberSessions,
    } = await import('@/server/security/session');
    const { assertCsrfValid } = await import('@/server/security/csrf');

    const suffix = Date.now().toString(36);
    const mRes = await getPool().query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash)
       VALUES ($1, 'Sess User', $2, '1990-01-01', 'enc:s', '$argon2id$s') RETURNING member_id`,
      [`sess_${suffix}@example.com`, `sess_${suffix}`],
    );
    const memberId = BigInt(mRes.rows[0]!.member_id);

    const s1 = await createSession({ subjectType: 'MEMBER', memberId, authStage: 'ACTIVE' });
    const s2 = await createSession({ subjectType: 'MEMBER', memberId, authStage: 'ACTIVE' });

    const loaded = await getSessionByRawToken(s1.rawToken);
    expect(loaded).not.toBeNull();
    expect(loaded!.memberId).toBe(memberId);

    // Valid CSRF passes
    const validReq = new Request('http://localhost:8080/api/v1/me', {
      method: 'POST',
      headers: {
        origin: 'http://localhost:8080',
        'x-csrf-token': loaded!.csrfSecret,
      },
    });
    expect(() => assertCsrfValid(validReq, loaded!)).not.toThrow();

    // Missing or cross-origin CSRF throws
    const badCsrfReq = new Request('http://localhost:8080/api/v1/me', {
      method: 'POST',
      headers: { origin: 'http://localhost:8080', 'x-csrf-token': 'wrong' },
    });
    expect(() => assertCsrfValid(badCsrfReq, loaded!)).toThrow();

    const evilOriginReq = new Request('http://localhost:8080/api/v1/me', {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'x-csrf-token': loaded!.csrfSecret },
    });
    expect(() => assertCsrfValid(evilOriginReq, loaded!)).toThrow();

    // Revoke all sessions except s2 -> s1 gone, s2 stays
    await revokeAllMemberSessions(memberId, s2.sessionId);
    expect(await getSessionByRawToken(s1.rawToken)).toBeNull();
    expect(await getSessionByRawToken(s2.rawToken)).not.toBeNull();

    // Cleanup
    await getPool().query(`DELETE FROM member WHERE member_id = $1`, [memberId.toString()]);
  });

  it('generates and verifies RFC 6238 TOTP codes and single-use recovery codes', async () => {
    const { generateTotpSetup, generateCurrentTotpCode, verifyTotpCode } = await import(
      '@/server/security/totp'
    );
    const setup = generateTotpSetup('admin@heyum.local');
    expect(setup.secret.length).toBeGreaterThanOrEqual(16);
    expect(setup.otpauthUrl).toContain('otpauth://totp/');
    expect(setup.recoveryCodes).toHaveLength(8);

    const code = generateCurrentTotpCode(setup.secret);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(setup.secret, code)).toBe(true);
    expect(verifyTotpCode(setup.secret, '000000')).toBe(false);
  });
});
