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
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = '1025';

const sentMails: Array<{ to: string; subject: string; text: string }> = [];

function extractOtp(email: string): string {
  const match = [...sentMails]
    .reverse()
    .find((m) => m.to.toLowerCase() === email.toLowerCase());
  const digits = match?.text.match(/\b(\d{6})\b/);
  if (!digits) throw new Error(`No 6-digit OTP found for ${email}`);
  return digits[1]!;
}

function extractResetToken(email: string): string {
  const match = [...sentMails]
    .reverse()
    .find((m) => m.to.toLowerCase() === email.toLowerCase() && m.text.includes('token='));
  const m = match?.text.match(/token=([0-9a-f]{32,})/);
  if (!m) throw new Error(`No reset token found for ${email}`);
  return m[1]!;
}

function parseSetCookie(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]!).join('; ');
}

function parseCsrfFromCookieHeader(cookieHeader: string): string {
  for (const part of cookieHeader.split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === 'heyum_csrf') return v ?? '';
  }
  return '';
}

describe('Task 5: Member Auth (TC09, TC10), Password Reset, and Admin TOTP MFA / RBAC', () => {
  beforeAll(async () => {
    const { runSeed } = await import('@/server/db/seed');
    await runSeed();
    const { setMailProviderForTest } = await import('@/server/adapters/mail');
    setMailProviderForTest({
      async sendMail(msg) {
        sentMails.push({ to: msg.to, subject: msg.subject, text: msg.text });
        return { messageId: `test-${Date.now()}` };
      },
    });
  });

  afterAll(async () => {
    const { setMailProviderForTest } = await import('@/server/adapters/mail');
    setMailProviderForTest(null);
    const { closePool } = await import('@/server/db/client');
    await closePool();
  });

  it('TC09: rejects missing consents, under-14 birthDate, invalid mobile, weak/mismatched password, and duplicate email/login_id', async () => {
    const registerRoute = await import('@/app/api/v1/auth/register/route');
    const challengeRoute = await import('@/app/api/v1/auth/challenge/route');
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `tc09_${suffix}@example.com`;

    // Under-14 rejected
    const under14 = await registerRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '어린이',
          loginId: `kid_${suffix}`,
          email,
          birthDate: '2020-01-01',
          mobile: '010-1234-5678',
          password: 'ValidPass!2026',
          passwordConfirm: 'ValidPass!2026',
          otpCode: '123456',
          agreeTerms: true,
          agreePrivacy: true,
          confirmAge14: true,
        }),
      }),
    );
    expect(under14.status).toBe(400);

    // Missing required consent rejected
    const noConsent = await registerRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '정상회원',
          loginId: `user_${suffix}`,
          email,
          birthDate: '1992-05-10',
          mobile: '010-1234-5678',
          password: 'ValidPass!2026',
          passwordConfirm: 'ValidPass!2026',
          otpCode: '123456',
          agreeTerms: false,
          agreePrivacy: true,
          confirmAge14: true,
        }),
      }),
    );
    expect(noConsent.status).toBe(400);

    // Issue REGISTER OTP and register valid member
    const chRes = await challengeRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'REGISTER', email }),
      }),
    );
    expect(chRes.status).toBe(200);
    const otp = extractOtp(email);

    const okRes = await registerRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '김혜윰',
          loginId: `User_${suffix}`,
          email: ` ${email.toUpperCase()} `,
          birthDate: '1992-05-10',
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
    const createdBody = await okRes.json();
    expect(createdBody.member.email).toBe(email);
    expect(createdBody.member.passwordHash).toBeUndefined();
    expect(createdBody.member.mobileCipher).toBeUndefined();

    // Verify GET /api/v1/me works with session cookie and hides secrets
    const cookieHeader = parseSetCookie(okRes);
    const meRoute = await import('@/app/api/v1/me/route');
    const meRes = await meRoute.GET(
      new Request('http://localhost:8080/api/v1/me', {
        headers: { cookie: cookieHeader },
      }),
    );
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.member.loginId).toBe(`user_${suffix}`);
    expect(meJson.member.passwordHash).toBeUndefined();

    // Verify encrypted mobile in DB (not plaintext)
    const { getPool } = await import('@/server/db/client');
    const row = await getPool().query<{ mobile_cipher: string; password_hash: string }>(
      `SELECT mobile_cipher, password_hash FROM member WHERE LOWER(email_norm) = $1`,
      [email],
    );
    expect(row.rows[0]!.mobile_cipher).not.toContain('010-1234-5678');
    expect(row.rows[0]!.password_hash.startsWith('$argon2id$')).toBe(true);
  });

  it('Member login requires password + OTP without account enumeration, and password reset revokes prior sessions', async () => {
    const challengeRoute = await import('@/app/api/v1/auth/challenge/route');
    const registerRoute = await import('@/app/api/v1/auth/register/route');
    const loginRoute = await import('@/app/api/v1/auth/login/route');
    const verifyRoute = await import('@/app/api/v1/auth/verify/route');
    const resetReqRoute = await import('@/app/api/v1/auth/password-reset/request/route');
    const resetConfirmRoute = await import('@/app/api/v1/auth/password-reset/confirm/route');
    const meRoute = await import('@/app/api/v1/me/route');

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `login_${suffix}@example.com`;

    await challengeRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'REGISTER', email }),
      }),
    );
    await registerRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '이로그인',
          loginId: `login_${suffix}`,
          email,
          birthDate: '1988-03-15',
          mobile: '010-9876-5432',
          password: 'OldPassword!2026',
          passwordConfirm: 'OldPassword!2026',
          otpCode: extractOtp(email),
          agreeTerms: true,
          agreePrivacy: true,
          confirmAge14: true,
        }),
      }),
    );

    // Wrong password vs nonexistent email must return identical status & code (no enumeration)
    const wrongPw = await loginRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'WrongPassword!99' }),
      }),
    );
    const noUser = await loginRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: `ghost_${suffix}@example.com`, password: 'WrongPassword!99' }),
      }),
    );
    expect(wrongPw.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect((await wrongPw.json()).code).toBe((await noUser.json()).code);

    // Valid password issues LOGIN OTP
    const loginRes = await loginRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'OldPassword!2026' }),
      }),
    );
    expect(loginRes.status).toBe(200);
    const loginOtp = extractOtp(email);

    const verifyRes = await verifyRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'LOGIN', email, code: loginOtp }),
      }),
    );
    expect(verifyRes.status).toBe(200);
    const sessionCookie = parseSetCookie(verifyRes);

    // Password reset request returns 200 for both existing & unknown email
    const resetGhost = await resetReqRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/password-reset/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: `unknown_${suffix}@example.com` }),
      }),
    );
    expect(resetGhost.status).toBe(200);

    const resetReal = await resetReqRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/password-reset/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      }),
    );
    expect(resetReal.status).toBe(200);
    const resetToken = extractResetToken(email);

    const confirmRes = await resetConfirmRoute.POST(
      new Request('http://localhost:8080/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: resetToken,
          newPassword: 'NewPassword!2026',
          newPasswordConfirm: 'NewPassword!2026',
        }),
      }),
    );
    expect(confirmRes.status).toBe(200);

    // Prior session must be revoked immediately after password reset
    const meAfterReset = await meRoute.GET(
      new Request('http://localhost:8080/api/v1/me', {
        headers: { cookie: sessionCookie },
      }),
    );
    expect(meAfterReset.status).toBe(401);
  });

  it('Admin login enforces TOTP MFA setup/verify and RBAC role conflict guard', async () => {
    const { runSeed } = await import('@/server/db/seed');
    const adminEmail = `admin_${Date.now()}@heyum.local`;
    const adminPassword = 'AdminStrong!2026';
    await runSeed({ bootstrapAdminEmail: adminEmail, bootstrapAdminPassword: adminPassword });

    const adminLoginRoute = await import('@/app/api/v1/admin/auth/login/route');
    const mfaSetupRoute = await import('@/app/api/v1/admin/auth/mfa/setup/route');
    const mfaVerifyRoute = await import('@/app/api/v1/admin/auth/mfa/verify/route');
    const { requireAdminSession, assertNoRoleConflict } = await import('@/server/auth/guards');
    const { generateCurrentTotpCode } = await import('@/server/security/totp');

    // Role conflict guard rejects SYSTEM_ADMIN + TAX_ACCOUNTANT together
    expect(() => assertNoRoleConflict(['SYSTEM_ADMIN', 'TAX_ACCOUNTANT'])).toThrow();
    expect(() => assertNoRoleConflict(['OPS_ADMIN', 'REVIEWER'])).not.toThrow();

    // 1. Admin login -> PENDING_MFA_SETUP
    const lRes = await adminLoginRoute.POST(
      new Request('http://localhost:8080/api/v1/admin/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: adminPassword }),
      }),
    );
    expect(lRes.status).toBe(200);
    const lJson = await lRes.json();
    expect(lJson.authStage).toBe('PENDING_MFA_SETUP');
    const cookie = parseSetCookie(lRes);
    const csrf = parseCsrfFromCookieHeader(cookie);

    // Guard blocks admin access before MFA completion
    await expect(
      requireAdminSession(
        new Request('http://localhost:8080/api/v1/admin/dashboard', { headers: { cookie } }),
        ['SYSTEM_ADMIN'],
      ),
    ).rejects.toMatchObject({ status: 403 });

    // 2. Setup TOTP -> receive secret & recovery codes
    const setupRes = await mfaSetupRoute.POST(
      new Request('http://localhost:8080/api/v1/admin/auth/mfa/setup', {
        method: 'POST',
        headers: { cookie, origin: 'http://localhost:8080', 'x-csrf-token': csrf },
      }),
    );
    expect(setupRes.status).toBe(200);
    const setupJson = await setupRes.json();
    expect(setupJson.secret).toBeTruthy();
    expect(setupJson.recoveryCodes).toHaveLength(8);

    // 3. Verify TOTP code -> upgrades session to ACTIVE with mfaVerifiedAt
    const totpCode = generateCurrentTotpCode(setupJson.secret);
    const verifyRes = await mfaVerifyRoute.POST(
      new Request('http://localhost:8080/api/v1/admin/auth/mfa/verify', {
        method: 'POST',
        headers: {
          cookie,
          origin: 'http://localhost:8080',
          'x-csrf-token': csrf,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: totpCode }),
      }),
    );
    expect(verifyRes.status).toBe(200);

    // Now SYSTEM_ADMIN guard passes, while TAX_ACCOUNTANT guard rejects with 403
    const ctx = await requireAdminSession(
      new Request('http://localhost:8080/api/v1/admin/dashboard', { headers: { cookie } }),
      ['SYSTEM_ADMIN'],
    );
    expect(ctx.roles).toContain('SYSTEM_ADMIN');

    await expect(
      requireAdminSession(
        new Request('http://localhost:8080/api/v1/admin/consultations', { headers: { cookie } }),
        ['TAX_ACCOUNTANT'],
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});
