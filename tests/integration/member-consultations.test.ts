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

async function registerAndLoginMember(suffix: string) {
  const challengeRoute = await import('@/app/api/v1/auth/challenge/route');
  const registerRoute = await import('@/app/api/v1/auth/register/route');
  const email = `mcons_${suffix}@example.com`;
  const loginId = `mcons_${suffix}`;
  const password = 'ValidPass!2026';

  await challengeRoute.POST(
    new Request('http://localhost:8080/api/v1/auth/challenge', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
      body: JSON.stringify({ purpose: 'REGISTER', email }),
    }),
  );
  const otpCode = extractOtp(email);

  const regRes = await registerRoute.POST(
    new Request('http://localhost:8080/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
      body: JSON.stringify({
        name: `회원_${suffix}`,
        loginId,
        email,
        birthDate: '1990-05-15',
        mobile: '010-2222-3333',
        password,
        passwordConfirm: password,
        otpCode,
        agreeTerms: true,
        agreePrivacy: true,
        confirmAge14: true,
      }),
    }),
  );
  expect(regRes.status).toBe(201);
  const cookie = parseSetCookie(regRes);
  const csrf = parseCsrf(cookie);
  const regBody = (await regRes.json()) as { member: { id: string } };
  return { memberId: regBody.member.id, email, loginId, password, cookie, csrf };
}

describe('Task 1: Member Consultations, Idempotency, IDOR, Consent Withdrawal & Member Profile/Withdrawal', () => {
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

  it('T05/TC13/T01: idempotent create & follow-up, optional caseConsent, draft isolation, closed block, and cross-member IDOR denial', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const memberA = await registerAndLoginMember(`a_${suffix}`);
    const memberB = await registerAndLoginMember(`b_${suffix}`);

    const consultRoute = await import('@/app/api/v1/consultations/route');
    const meConsultsRoute = await import('@/app/api/v1/me/consultations/route');
    const meDetailRoute = await import('@/app/api/v1/me/consultations/[id]/route');
    const meMsgsRoute = await import('@/app/api/v1/me/consultations/[id]/messages/route');
    const meCancelRoute = await import('@/app/api/v1/me/consultations/[id]/cancel/route');
    const meCloseRoute = await import('@/app/api/v1/me/consultations/[id]/close/route');
    const { getPool } = await import('@/server/db/client');

    const idemKey = `idem-create-${suffix}`;
    const createPayload = {
      categoryCode: 'INCOME_TAX',
      serviceCode: 'bookkeeping',
      applicantType: 'INDIVIDUAL',
      subject: '종합소득세 신고 문의',
      body: '프리랜서 소득 신고 서류 문의드립니다.',
      visibilityRequest: 'PRIVATE',
      caseConsent: false,
      agreePrivacy: true,
    };

    // TC13: succeeds without caseConsent
    const res1 = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
          'idempotency-key': idemKey,
        },
        body: JSON.stringify(createPayload),
      }),
    );
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as {
      consultId: string;
      publicNo: string;
      status: string;
      idempotentReplay: boolean;
    };
    expect(body1.status).toBe('RECEIVED');
    expect(body1.publicNo).toMatch(/^HY-\d{4}-[A-Z0-9]{8}$/);
    expect(body1.idempotentReplay).toBe(false);

    // T05: same Idempotency-Key returns same consultation without creating duplicate
    const res2 = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
          'idempotency-key': idemKey,
        },
        body: JSON.stringify(createPayload),
      }),
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as {
      consultId: string;
      publicNo: string;
      idempotentReplay: boolean;
    };
    expect(body2.consultId).toBe(body1.consultId);
    expect(body2.publicNo).toBe(body1.publicNo);
    expect(body2.idempotentReplay).toBe(true);

    // Verify notification outbox entry created in same TX without raw body
    const outbox = await getPool().query<{ event_type: string; payload_json: Record<string, unknown> }>(
      `SELECT event_type, payload_json FROM notification_outbox WHERE dedupe_key = $1`,
      [`consult-received:${body1.publicNo}`],
    );
    expect(outbox.rows.length).toBe(1);
    expect(JSON.stringify(outbox.rows[0]!.payload_json)).not.toContain('프리랜서');

    // Member A lists own consultations
    const listRes = await meConsultsRoute.GET(
      new Request('http://localhost:8080/api/v1/me/consultations', {
        headers: { cookie: memberA.cookie },
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { items: Array<{ consultId: string }> };
    expect(listJson.items.some((i) => i.consultId === body1.consultId)).toBe(true);

    // Insert ANSWER_DRAFT and ANSWER_PUBLISHED directly to verify draft isolation
    await getPool().query(
      `INSERT INTO consult_message (consult_id, body, type) VALUES ($1, '비밀 초안 텍스트', 'ANSWER_DRAFT')`,
      [body1.consultId],
    );
    await getPool().query(
      `INSERT INTO consult_message (consult_id, body, type, published_at) VALUES ($1, '발행된 답변 텍스트', 'ANSWER_PUBLISHED', NOW())`,
      [body1.consultId],
    );
    await getPool().query(
      `UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`,
      [body1.consultId],
    );

    const detailRes = await meDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}`, {
        headers: { cookie: memberA.cookie },
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect(detailRes.status).toBe(200);
    const detailJson = (await detailRes.json()) as {
      messages: Array<{ type: string; body: string }>;
    };
    expect(detailJson.messages.some((m) => m.type === 'ANSWER_DRAFT')).toBe(false);
    expect(JSON.stringify(detailJson.messages)).not.toContain('비밀 초안 텍스트');
    expect(detailJson.messages.some((m) => m.type === 'ANSWER_PUBLISHED')).toBe(true);

    // T01: Member B IDOR checks
    const bDetail = await meDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}`, {
        headers: { cookie: memberB.cookie },
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect([403, 404]).toContain(bDetail.status);

    const bMsg = await meMsgsRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberB.cookie,
          'x-csrf-token': memberB.csrf,
        },
        body: JSON.stringify({ body: '타인 무단 침입' }),
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect([403, 404]).toContain(bMsg.status);

    const bCancel = await meCancelRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}/cancel`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberB.cookie,
          'x-csrf-token': memberB.csrf,
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect([403, 404]).toContain(bCancel.status);

    // Member A follow-up from ANSWERED -> IN_REVIEW with Idempotency-Key
    const msgIdem = `msg-idem-${suffix}`;
    const fu1 = await meMsgsRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
          'idempotency-key': msgIdem,
        },
        body: JSON.stringify({ body: '추가 질문드립니다.' }),
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect(fu1.status).toBe(201);
    const fu1Json = (await fu1.json()) as { messageId: string; status: string };
    expect(fu1Json.status).toBe('IN_REVIEW');

    const fu2 = await meMsgsRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
          'idempotency-key': msgIdem,
        },
        body: JSON.stringify({ body: '추가 질문드립니다.' }),
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect(fu2.status).toBe(200);
    const fu2Json = (await fu2.json()) as { messageId: string };
    expect(fu2Json.messageId).toBe(fu1Json.messageId);

    // Move back to ANSWERED, then CLOSE, then verify follow-up is blocked (409)
    await getPool().query(`UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`, [
      body1.consultId,
    ]);
    const closeRes = await meCloseRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}/close`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect(closeRes.status).toBe(200);

    const closedFu = await meMsgsRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${body1.consultId}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
        },
        body: JSON.stringify({ body: '종료 후 질문 시도' }),
      }),
      { params: Promise.resolve({ id: body1.consultId }) },
    );
    expect(closedFu.status).toBe(409);
  });

  it('TC15: profile PATCH re-auth, email change, consent withdrawal, and member withdrawal PII cleanup', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const member = await registerAndLoginMember(`prof_${suffix}`);
    const meRoute = await import('@/app/api/v1/me/route');
    const emailReqRoute = await import('@/app/api/v1/me/email-change/request/route');
    const emailConfirmRoute = await import('@/app/api/v1/me/email-change/confirm/route');
    const withdrawalRoute = await import('@/app/api/v1/me/withdrawal/route');
    const consultRoute = await import('@/app/api/v1/consultations/route');
    const consentWithdrawRoute = await import(
      '@/app/api/v1/me/consultations/[id]/consents/withdraw/route'
    );
    const { getPool } = await import('@/server/db/client');

    // Wrong current password rejected
    const badPatch = await meRoute.PATCH(
      new Request('http://localhost:8080/api/v1/me', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ currentPassword: 'WrongPassword!1', name: '변경불가' }),
      }),
    );
    expect(badPatch.status).toBe(401);

    // Valid PATCH /me
    const okPatch = await meRoute.PATCH(
      new Request('http://localhost:8080/api/v1/me', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({
          currentPassword: member.password,
          name: '수정된이름',
          mobile: '010-9999-8888',
        }),
      }),
    );
    expect(okPatch.status).toBe(200);

    // Email change flow
    const newEmail = `changed_${suffix}@example.com`;
    const reqRes = await emailReqRoute.POST(
      new Request('http://localhost:8080/api/v1/me/email-change/request', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ currentPassword: member.password, newEmail }),
      }),
    );
    expect(reqRes.status).toBe(200);
    const otp = extractOtp(newEmail);

    const confRes = await emailConfirmRoute.POST(
      new Request('http://localhost:8080/api/v1/me/email-change/confirm', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ newEmail, otpCode: otp }),
      }),
    );
    expect(confRes.status).toBe(200);

    // Create an active consultation with PUBLIC + CASE_CONSENT
    const cRes = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
          'idempotency-key': `w-idem-${suffix}`,
        },
        body: JSON.stringify({
          categoryCode: 'VAT',
          applicantType: 'SOLE_PROPRIETOR',
          subject: '부가세 탈퇴 테스트',
          body: '민감 상담 원문 내용입니다.',
          visibilityRequest: 'PUBLIC',
          caseConsent: true,
          agreePrivacy: true,
        }),
      }),
    );
    expect(cRes.status).toBe(201);
    const cData = (await cRes.json()) as { consultId: string };

    // Withdraw consent explicitly
    const cwRes = await consentWithdrawRoute.POST(
      new Request(
        `http://localhost:8080/api/v1/me/consultations/${cData.consultId}/consents/withdraw`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:8080',
            cookie: member.cookie,
            'x-csrf-token': member.csrf,
          },
          body: JSON.stringify({ purpose: 'CASE_CONSENT' }),
        },
      ),
      { params: Promise.resolve({ id: cData.consultId }) },
    );
    expect(cwRes.status).toBe(200);

    // Withdrawal without confirmCancelActive rejected while active consultation exists
    const wReject = await withdrawalRoute.POST(
      new Request('http://localhost:8080/api/v1/me/withdrawal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ currentPassword: member.password, confirmCancelActive: false }),
      }),
    );
    expect(wReject.status).toBe(409);

    // Withdrawal with confirmCancelActive succeeds
    const wOk = await withdrawalRoute.POST(
      new Request('http://localhost:8080/api/v1/me/withdrawal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ currentPassword: member.password, confirmCancelActive: true }),
      }),
    );
    expect(wOk.status).toBe(200);

    // Verify member PII wiped, consultation cancelled, message redacted, session revoked
    const mRow = await getPool().query<{
      status: string;
      email_norm: string | null;
      login_id: string | null;
      birth_date: string | null;
      mobile_cipher: string | null;
    }>(`SELECT status, email_norm, login_id, birth_date, mobile_cipher FROM member WHERE member_id = $1`, [
      member.memberId,
    ]);
    expect(mRow.rows[0]!.status).toBe('WITHDRAWN');
    expect(mRow.rows[0]!.email_norm).toBeNull();
    expect(mRow.rows[0]!.login_id).toBeNull();
    expect(mRow.rows[0]!.birth_date).toBeNull();
    expect(mRow.rows[0]!.mobile_cipher).toBeNull();

    const msgRow = await getPool().query<{ body: string | null }>(
      `SELECT body FROM consult_message WHERE consult_id = $1`,
      [cData.consultId],
    );
    expect(msgRow.rows[0]!.body).toBeNull();

    const afterMe = await meRoute.GET(
      new Request('http://localhost:8080/api/v1/me', {
        headers: { cookie: member.cookie },
      }),
    );
    expect(afterMe.status).toBe(401);
  });
});
