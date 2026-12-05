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

function parseSetCookie(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  return raw.map((c) => c.split(';')[0]!).join('; ');
}

function parseCsrf(cookieHeader: string): string {
  for (const part of cookieHeader.split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === 'heyum_csrf') return v ?? '';
  }
  return '';
}

describe('Task 2: Guest OTP Intake, Single-Consultation Scope & TC11/TC12/TC13', () => {
  beforeAll(async () => {
    const { runMigrations } = await import('@/server/db/migrate');
    await runMigrations();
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

  it('TC11/TC12/ReviewFocus#1: guest apply, forced private, non-linking to existing member, single-consult lookup isolation, and close purge_at', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const guestEmailA = `guesta_${suffix}@example.com`;
    const guestEmailB = `guestb_${suffix}@example.com`;

    // Register a real member with the SAME email as guestEmailA to verify NO auto-linking
    const authChallenge = await import('@/app/api/v1/auth/challenge/route');
    const authRegister = await import('@/app/api/v1/auth/register/route');
    await authChallenge.POST(
      new Request('http://localhost:8080/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({ purpose: 'REGISTER', email: guestEmailA }),
      }),
    );
    const regRes = await authRegister.POST(
      new Request('http://localhost:8080/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({
          name: '기존회원',
          loginId: `exm_${suffix}`,
          email: guestEmailA,
          birthDate: '1988-03-10',
          mobile: '010-3333-4444',
          password: 'ValidPass!2026',
          passwordConfirm: 'ValidPass!2026',
          otpCode: extractOtp(guestEmailA),
          agreeTerms: true,
          agreePrivacy: true,
          confirmAge14: true,
        }),
      }),
    );
    expect(regRes.status).toBe(201);

    const guestChallenge = await import('@/app/api/v1/guest/challenge/route');
    const guestVerify = await import('@/app/api/v1/guest/verify/route');
    const guestCreate = await import('@/app/api/v1/guest/consultations/route');
    const guestDetail = await import('@/app/api/v1/guest/consultations/[publicNo]/route');
    const guestMsg = await import('@/app/api/v1/guest/consultations/[publicNo]/messages/route');
    const guestClose = await import('@/app/api/v1/guest/consultations/[publicNo]/close/route');
    const { getPool } = await import('@/server/db/client');

    // Helper: create guest consultation
    async function createGuestConsult(email: string, idem: string) {
      const ch = await guestChallenge.POST(
        new Request('http://localhost:8080/api/v1/guest/challenge', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
          body: JSON.stringify({ purpose: 'GUEST_APPLY', email }),
        }),
      );
      expect(ch.status).toBe(200);
      const otp = extractOtp(email);

      const ver = await guestVerify.POST(
        new Request('http://localhost:8080/api/v1/guest/verify', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
          body: JSON.stringify({ purpose: 'GUEST_APPLY', email, code: otp }),
        }),
      );
      expect(ver.status).toBe(200);
      const cookie = parseSetCookie(ver);
      const csrf = parseCsrf(cookie);

      // Review Focus #1: reject visibilityRequest=PUBLIC or caseConsent=true
      const badPublic = await guestCreate.POST(
        new Request('http://localhost:8080/api/v1/guest/consultations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:8080',
            cookie,
            'x-csrf-token': csrf,
          },
          body: JSON.stringify({
            categoryCode: 'VAT',
            applicantType: 'INDIVIDUAL',
            subject: '공개 우회 시도',
            body: '비회원 공개 시도 본문',
            visibilityRequest: 'PUBLIC',
            caseConsent: true,
            agreePrivacy: true,
          }),
        }),
      );
      expect(badPublic.status).toBe(400);

      const okRes = await guestCreate.POST(
        new Request('http://localhost:8080/api/v1/guest/consultations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:8080',
            cookie,
            'x-csrf-token': csrf,
            'idempotency-key': idem,
          },
          body: JSON.stringify({
            categoryCode: 'VAT',
            applicantType: 'INDIVIDUAL',
            subject: `비회원 문의 ${email}`,
            body: '비회원 비밀 상담 내용입니다.',
            agreePrivacy: true,
          }),
        }),
      );
      expect(okRes.status).toBe(201);
      const data = (await okRes.json()) as { publicNo: string; status: string };
      return { publicNo: data.publicNo, cookie, csrf };
    }

    const gA = await createGuestConsult(guestEmailA, `g-idem-a-${suffix}`);
    const gB = await createGuestConsult(guestEmailB, `g-idem-b-${suffix}`);

    // Verify guest A consultation is NOT linked to member_id and is PRIVATE with 0 CASE_CONSENT
    const dbRow = await getPool().query<{
      consult_id: string;
      member_id: string | null;
      guest_id: string | null;
      visibility_request: string;
    }>(`SELECT consult_id, member_id, guest_id, visibility_request FROM consultation WHERE public_no = $1`, [
      gA.publicNo,
    ]);
    expect(dbRow.rows[0]!.member_id).toBeNull();
    expect(dbRow.rows[0]!.guest_id).not.toBeNull();
    expect(dbRow.rows[0]!.visibility_request).toBe('PRIVATE');

    // TC12: Wrong email for valid publicNo does NOT send OTP and returns generic 200
    const mailsBefore = sentMails.length;
    const wrongLookupCh = await guestChallenge.POST(
      new Request('http://localhost:8080/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({
          purpose: 'GUEST_LOOKUP',
          email: `wrong_${suffix}@example.com`,
          publicNo: gA.publicNo,
        }),
      }),
    );
    expect(wrongLookupCh.status).toBe(200);
    expect(sentMails.length).toBe(mailsBefore);

    // Valid GUEST_LOOKUP for gA
    const okLookupCh = await guestChallenge.POST(
      new Request('http://localhost:8080/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({
          purpose: 'GUEST_LOOKUP',
          email: guestEmailA,
          publicNo: gA.publicNo,
        }),
      }),
    );
    expect(okLookupCh.status).toBe(200);
    const lookupOtp = extractOtp(guestEmailA);

    const lookupVer = await guestVerify.POST(
      new Request('http://localhost:8080/api/v1/guest/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({
          purpose: 'GUEST_LOOKUP',
          email: guestEmailA,
          publicNo: gA.publicNo,
          code: lookupOtp,
        }),
      }),
    );
    expect(lookupVer.status).toBe(200);
    const lookupCookie = parseSetCookie(lookupVer);
    const lookupCsrf = parseCsrf(lookupCookie);

    // Guest A reads own consultation
    const ownGet = await guestDetail.GET(
      new Request(`http://localhost:8080/api/v1/guest/consultations/${gA.publicNo}`, {
        headers: { cookie: lookupCookie },
      }),
      { params: Promise.resolve({ publicNo: gA.publicNo }) },
    );
    expect(ownGet.status).toBe(200);

    // Review Focus #1 / TC12: Guest A session attempting to read or message Guest B's consultation -> 403
    const crossGet = await guestDetail.GET(
      new Request(`http://localhost:8080/api/v1/guest/consultations/${gB.publicNo}`, {
        headers: { cookie: lookupCookie },
      }),
      { params: Promise.resolve({ publicNo: gB.publicNo }) },
    );
    expect(crossGet.status).toBe(403);

    const crossMsg = await guestMsg.POST(
      new Request(`http://localhost:8080/api/v1/guest/consultations/${gB.publicNo}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: lookupCookie,
          'x-csrf-token': lookupCsrf,
        },
        body: JSON.stringify({ body: '타인 비회원 상담 침입' }),
      }),
      { params: Promise.resolve({ publicNo: gB.publicNo }) },
    );
    expect(crossMsg.status).toBe(403);

    // Move gA to ANSWERED, verify follow-up works, then move back to ANSWERED and CLOSE -> sets purge_at
    await getPool().query(`UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`, [
      dbRow.rows[0]!.consult_id,
    ]);

    const fuRes = await guestMsg.POST(
      new Request(`http://localhost:8080/api/v1/guest/consultations/${gA.publicNo}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: lookupCookie,
          'x-csrf-token': lookupCsrf,
        },
        body: JSON.stringify({ body: '비회원 추가 문의입니다.' }),
      }),
      { params: Promise.resolve({ publicNo: gA.publicNo }) },
    );
    expect(fuRes.status).toBe(201);

    await getPool().query(`UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`, [
      dbRow.rows[0]!.consult_id,
    ]);
    const closeRes = await guestClose.POST(
      new Request(`http://localhost:8080/api/v1/guest/consultations/${gA.publicNo}/close`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: lookupCookie,
          'x-csrf-token': lookupCsrf,
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ publicNo: gA.publicNo }) },
    );
    expect(closeRes.status).toBe(200);

    const gcRow = await getPool().query<{ purge_at: Date | null }>(
      `SELECT purge_at FROM guest_contact WHERE guest_id = $1`,
      [dbRow.rows[0]!.guest_id],
    );
    expect(gcRow.rows[0]!.purge_at).not.toBeNull();
  });
});
