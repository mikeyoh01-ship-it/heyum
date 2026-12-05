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

describe('Final review regression tests (Critical #2, Important #4, #5, #6, #7, #9)', () => {
  beforeAll(async () => {
    const { runSeed } = await import('@/server/db/seed');
    await runSeed();
  });

  afterAll(async () => {
    const { closePool } = await import('@/server/db/client');
    await closePool();
  });

  it('#2: instrumentation register() fails fast on missing/weak env in nodejs runtime', async () => {
    const prevRuntime = process.env.NEXT_RUNTIME;
    const prevKey = process.env.APP_ENC_KEY;
    const prevPhase = process.env.NEXT_PHASE;
    try {
      process.env.NEXT_RUNTIME = 'nodejs';
      process.env.NEXT_PHASE = '';
      process.env.APP_ENC_KEY = 'bad';
      const inst = await import('@/instrumentation');
      expect(() => inst.register()).toThrow();
    } finally {
      process.env.NEXT_RUNTIME = prevRuntime;
      process.env.APP_ENC_KEY = prevKey;
      process.env.NEXT_PHASE = prevPhase;
    }
  });

  it('#5: getClientIpHash prefers authoritative x-real-ip over spoofable leftmost x-forwarded-for', async () => {
    const { getClientIpHash } = await import('@/server/auth/member-auth-service');
    const r1 = new Request('http://localhost:8080/api/v1/auth/login', {
      headers: { 'x-forwarded-for': '1.1.1.1, 10.0.0.5', 'x-real-ip': '203.0.113.10' },
    });
    const r2 = new Request('http://localhost:8080/api/v1/auth/login', {
      headers: { 'x-forwarded-for': '2.2.2.2, 10.0.0.5', 'x-real-ip': '203.0.113.10' },
    });
    expect(getClientIpHash(r1)).toBe(getClientIpHash(r2));
  });

  it('#6: malformed Origin throws CsrfError (403) and POST /api/v1/locale enforces CSRF for signed-in members', async () => {
    const { assertCsrfValid, CsrfError } = await import('@/server/security/csrf');
    const { createSession } = await import('@/server/security/session');
    const { getPool } = await import('@/server/db/client');
    const localeRoute = await import('@/app/api/v1/locale/route');

    const fakeSession = {
      sessionId: 1n,
      subjectType: 'MEMBER' as const,
      memberId: 1n,
      guestId: null,
      scopeConsultId: null,
      authStage: 'ACTIVE' as const,
      mfaVerifiedAt: null,
      csrfSecret: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
    };

    const nullOriginReq = new Request('http://localhost:8080/api/v1/me', {
      method: 'POST',
      headers: { origin: 'null', 'x-csrf-token': fakeSession.csrfSecret },
    });
    expect(() => assertCsrfValid(nullOriginReq, fakeSession)).toThrow(CsrfError);

    // Create active member + session
    const suffix = Date.now().toString(36);
    const mRes = await getPool().query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash)
       VALUES ($1, 'LocaleUser', $2, '1990-01-01', 'enc', '$argon2id$x') RETURNING member_id`,
      [`loc_${suffix}@example.com`, `loc_${suffix}`],
    );
    const memberId = BigInt(mRes.rows[0]!.member_id);
    const sess = await createSession({ subjectType: 'MEMBER', memberId, authStage: 'ACTIVE' });

    const noCsrf = await localeRoute.POST(
      new Request('http://localhost:8080/api/v1/locale', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `heyum_session=${sess.rawToken}`,
        },
        body: JSON.stringify({ locale: 'en' }),
      }),
    );
    expect(noCsrf.status).toBe(403);

    const withCsrf = await localeRoute.POST(
      new Request('http://localhost:8080/api/v1/locale', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: `heyum_session=${sess.rawToken}`,
          'x-csrf-token': sess.csrfToken,
        },
        body: JSON.stringify({ locale: 'en' }),
      }),
    );
    expect(withCsrf.status).toBe(200);

    await getPool().query(`DELETE FROM member WHERE member_id = $1`, [memberId.toString()]);
  });

  it('#4: server SSR guards reject SUSPENDED member and inactive staff even with valid session', async () => {
    const { getPool } = await import('@/server/db/client');
    const { createSession } = await import('@/server/security/session');
    const { resolveActiveMemberFromSession, resolveActiveAdminFromSession } = await import(
      '@/server/auth/ssr-guards'
    );

    const suffix = Date.now().toString(36);
    const mRes = await getPool().query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, status)
       VALUES ($1, 'SuspUser', $2, '1990-01-01', 'enc', '$argon2id$x', 'SUSPENDED') RETURNING member_id`,
      [`susp_${suffix}@example.com`, `susp_${suffix}`],
    );
    const memberId = BigInt(mRes.rows[0]!.member_id);
    const s = await createSession({
      subjectType: 'MEMBER',
      memberId,
      authStage: 'ACTIVE',
      mfaVerifiedAt: new Date(),
    });
    const sessionObj = {
      sessionId: s.sessionId,
      subjectType: 'MEMBER' as const,
      memberId,
      guestId: null,
      scopeConsultId: null,
      authStage: 'ACTIVE' as const,
      mfaVerifiedAt: new Date(),
      csrfSecret: s.csrfToken,
      expiresAt: s.expiresAt,
    };

    expect(await resolveActiveMemberFromSession(sessionObj)).toBeNull();

    // Active member with inactive staff row must be rejected by admin guard
    await getPool().query(`UPDATE member SET status = 'ACTIVE' WHERE member_id = $1`, [memberId.toString()]);
    await getPool().query(`INSERT INTO staff (member_id, active) VALUES ($1, FALSE)`, [memberId.toString()]);
    const roleId = (await getPool().query<{ role_id: string }>(`SELECT role_id FROM role WHERE code = 'SYSTEM_ADMIN'`)).rows[0]!.role_id;
    await getPool().query(`INSERT INTO member_role (member_id, role_id) VALUES ($1, $2)`, [memberId.toString(), roleId]);

    expect(await resolveActiveAdminFromSession(sessionObj)).toBeNull();

    await getPool().query(`DELETE FROM staff WHERE member_id = $1`, [memberId.toString()]);
    await getPool().query(`DELETE FROM member WHERE member_id = $1`, [memberId.toString()]);
  });

  it('#7 & #9: duplicate loginId does not burn OTP, WITHDRAWN re-registration works, and TC09 rejects bad mobile/password', async () => {
    const { getPool } = await import('@/server/db/client');
    const { setMailProviderForTest } = await import('@/server/adapters/mail');
    const challengeRoute = await import('@/app/api/v1/auth/challenge/route');
    const registerRoute = await import('@/app/api/v1/auth/register/route');

    const mails: Array<{ to: string; text: string }> = [];
    setMailProviderForTest({
      async sendMail(msg) {
        mails.push({ to: msg.to, text: msg.text });
        return { messageId: 'm1' };
      },
    });

    try {
      const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const existingLogin = `taken_${suffix}`;
      const existingEmail = `taken_${suffix}@example.com`;
      await getPool().query(
        `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash)
         VALUES ($1, 'Taken', $2, '1990-01-01', 'enc', '$argon2id$x')`,
        [existingEmail, existingLogin],
      );

      // Invalid mobile & weak/mismatched password rejected (TC09)
      const badMobile = await registerRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: '홍길동',
            loginId: `free_${suffix}`,
            email: `free_${suffix}@example.com`,
            birthDate: '1990-01-01',
            mobile: 'not-a-phone',
            password: 'ValidPass!2026',
            passwordConfirm: 'ValidPass!2026',
            otpCode: '123456',
            agreeTerms: true,
            agreePrivacy: true,
            confirmAge14: true,
          }),
        }),
      );
      expect(badMobile.status).toBe(400);

      const mismatchPw = await registerRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: '홍길동',
            loginId: `free_${suffix}`,
            email: `free_${suffix}@example.com`,
            birthDate: '1990-01-01',
            mobile: '010-1234-5678',
            password: 'ValidPass!2026',
            passwordConfirm: 'DifferentPass!2026',
            otpCode: '123456',
            agreeTerms: true,
            agreePrivacy: true,
            confirmAge14: true,
          }),
        }),
      );
      expect(mismatchPw.status).toBe(400);

      // Issue OTP for new email
      const newEmail = `retry_${suffix}@example.com`;
      await challengeRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/challenge', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ purpose: 'REGISTER', email: newEmail }),
        }),
      );
      const otp = mails.find((m) => m.to === newEmail)!.text.match(/\b(\d{6})\b/)![1]!;

      // Attempt 1 with duplicate loginId (case-insensitive) -> 409
      const dupRes = await registerRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: '재시도회원',
            loginId: existingLogin.toUpperCase(),
            email: newEmail,
            birthDate: '1990-01-01',
            mobile: '010-1234-5678',
            password: 'ValidPass!2026',
            passwordConfirm: 'ValidPass!2026',
            otpCode: otp,
            agreeTerms: true,
            agreePrivacy: true,
            confirmAge14: true,
          }),
        }),
      );
      expect(dupRes.status).toBe(409);

      // Attempt 2 with free loginId and SAME OTP must succeed (OTP was not burned on 409)
      const okRes = await registerRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: '재시도회원',
            loginId: `free_${suffix}`,
            email: newEmail,
            birthDate: '1990-01-01',
            mobile: '010-1234-5678',
            password: 'ValidPass!2026',
            passwordConfirm: 'ValidPass!2026',
            otpCode: otp,
            agreeTerms: true,
            agreePrivacy: true,
            confirmAge14: true,
          }),
        }),
      );
      expect(okRes.status).toBe(201);
      const created = await okRes.json();

      // Verify consent_record persisted (TERMS + MEMBER_PRIVACY)
      const consents = await getPool().query<{ purpose: string }>(
        `SELECT purpose FROM consent_record WHERE member_id = $1`,
        [created.member.id],
      );
      expect(consents.rows.map((r) => r.purpose).sort()).toEqual(['MEMBER_PRIVACY', 'TERMS']);

      // Withdraw & re-register with same email & loginId via API
      await getPool().query(
        `UPDATE member SET status = 'WITHDRAWN', email_norm = NULL, login_id = NULL, birth_date = NULL, mobile_cipher = NULL, name = '탈퇴회원', withdrawn_at = NOW() WHERE member_id = $1`,
        [created.member.id],
      );
      // Clear cooldown row to allow immediate OTP reissue for test
      await getPool().query(`DELETE FROM auth_challenge WHERE subject_ref = $1`, [newEmail]);
      await challengeRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/challenge', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ purpose: 'REGISTER', email: newEmail }),
        }),
      );
      const otp2 = [...mails].reverse().find((m) => m.to === newEmail)!.text.match(/\b(\d{6})\b/)![1]!;
      const rejoinRes = await registerRoute.POST(
        new Request('http://localhost:8080/api/v1/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: '재가입회원',
            loginId: `free_${suffix}`,
            email: newEmail,
            birthDate: '1990-01-01',
            mobile: '010-1234-5678',
            password: 'ValidPass!2026',
            passwordConfirm: 'ValidPass!2026',
            otpCode: otp2,
            agreeTerms: true,
            agreePrivacy: true,
            confirmAge14: true,
          }),
        }),
      );
      expect(rejoinRes.status).toBe(201);
    } finally {
      setMailProviderForTest(null);
    }
  });
});
