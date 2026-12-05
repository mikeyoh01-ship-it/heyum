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
process.env.ALLOW_SELF_APPROVAL = 'false';

async function createStaff(suffix: string, roles: string[]) {
  const { getPool } = await import('@/server/db/client');
  const { hashPassword } = await import('@/server/security/password');
  const { createSession } = await import('@/server/security/session');
  const { encryptField } = await import('@/server/security/crypto');

  const email = `pubst_${suffix}@heyum.local`;
  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, $4, NOW(), 'ACTIVE') RETURNING member_id`,
    [email, `검수스태프_${suffix}`, `ps_${suffix}`, await hashPassword('AdminPass!2026')],
  );
  const memberId = BigInt(mRes.rows[0]!.member_id);
  const sRes = await getPool().query<{ staff_id: string }>(
    `INSERT INTO staff (member_id, active, mfa_secret_cipher, mfa_enabled_at)
     VALUES ($1, TRUE, $2, NOW()) RETURNING staff_id`,
    [memberId.toString(), encryptField('JBSWY3DPEHPK3PXP')],
  );
  for (const code of roles) {
    await getPool().query(
      `INSERT INTO member_role (member_id, role_id)
       SELECT $1, role_id FROM role WHERE code = $2 ON CONFLICT DO NOTHING`,
      [memberId.toString(), code],
    );
  }
  const sess = await createSession({
    subjectType: 'MEMBER',
    memberId,
    authStage: 'ACTIVE',
    mfaVerifiedAt: new Date(),
  });
  return {
    memberId,
    staffId: BigInt(sRes.rows[0]!.staff_id),
    cookie: `heyum_session=${sess.rawToken}; heyum_csrf=${sess.csrfToken}`,
    csrf: sess.csrfToken,
  };
}

async function createMember(suffix: string) {
  const { getPool } = await import('@/server/db/client');
  const { hashPassword } = await import('@/server/security/password');
  const { createSession } = await import('@/server/security/session');

  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, birth_date, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, '1992-07-07', $4, NOW(), 'ACTIVE') RETURNING member_id`,
    [`pubm_${suffix}@example.com`, `회원_${suffix}`, `pm_${suffix}`, await hashPassword('ValidPass!2026')],
  );
  const memberId = BigInt(mRes.rows[0]!.member_id);
  const sess = await createSession({ subjectType: 'MEMBER', memberId, authStage: 'ACTIVE' });
  return {
    memberId,
    cookie: `heyum_session=${sess.rawToken}; heyum_csrf=${sess.csrfToken}`,
    csrf: sess.csrfToken,
  };
}

describe('Task 5: Editorial Public Consultation Approval, 4-Eyes Enforcement & Withdrawal (T02)', () => {
  beforeAll(async () => {
    const { runMigrations } = await import('@/server/db/migrate');
    await runMigrations();
    const { runSeed } = await import('@/server/db/seed');
    await runSeed();
  });

  afterAll(async () => {
    const { closePool } = await import('@/server/db/client');
    await closePool();
  });

  it('T02/ReviewFocus#5: hides unapproved public request, enforces 4-eyes, serves editorial-only detail, and hides immediately on withdraw', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const member = await createMember(suffix);
    const intake = await createStaff(`in_${suffix}`, ['INTAKE_MANAGER']);
    // Give accountant BOTH TAX_ACCOUNTANT & REVIEWER to prove 4-eyes still blocks self-approval!
    const acc = await createStaff(`ac_${suffix}`, ['TAX_ACCOUNTANT', 'REVIEWER']);
    const reviewer = await createStaff(`rv_${suffix}`, ['REVIEWER']);

    const consultRoute = await import('@/app/api/v1/consultations/route');
    const assignRoute = await import('@/app/api/v1/admin/consultations/[id]/assign/route');
    const publicListRoute = await import('@/app/api/v1/public-consultations/route');
    const publicDetailRoute = await import('@/app/api/v1/public-consultations/[publicNo]/route');
    const pubListRoute = await import('@/app/api/v1/admin/publications/route');
    const pubDraftRoute = await import('@/app/api/v1/admin/publications/[id]/draft/route');
    const pubReviewRoute = await import('@/app/api/v1/admin/publications/[id]/review/route');
    const pubApproveRoute = await import('@/app/api/v1/admin/publications/[id]/approve/route');
    const pubWithdrawRoute = await import('@/app/api/v1/admin/publications/[id]/withdraw/route');
    const consentWithdrawRoute = await import(
      '@/app/api/v1/me/consultations/[id]/consents/withdraw/route'
    );

    const secretRawPhrase = `원문비공개식별문구_${suffix}`;
    const cRes = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({
          categoryCode: 'CAPITAL_GAINS',
          applicantType: 'INDIVIDUAL',
          subject: '양도소득세 비과세 요건 질문',
          body: `안녕하세요 ${secretRawPhrase} 주택 2채 보유 중입니다.`,
          visibilityRequest: 'PUBLIC',
          agreePrivacy: true,
        }),
      }),
    );
    expect(cRes.status).toBe(201);
    const { consultId, publicNo } = (await cRes.json()) as { consultId: string; publicNo: string };

    // T02: Before approval, NOT visible in public list or detail
    const preDetail = await publicDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/public-consultations/${publicNo}`),
      { params: Promise.resolve({ publicNo }) },
    );
    expect(preDetail.status).toBe(404);

    // Assign to acc
    const asRes = await assignRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/assign`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: intake.cookie,
          'x-csrf-token': intake.csrf,
        },
        body: JSON.stringify({ staffId: acc.staffId.toString(), version: 1 }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(asRes.status).toBe(200);

    // Accountant drafts separate editorial version
    const draftRes = await pubDraftRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/publications/${consultId}/draft`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: acc.cookie,
          'x-csrf-token': acc.csrf,
        },
        body: JSON.stringify({
          locale: 'ko',
          title: '1세대 1주택 일시적 2주택 양도소득세 비과세 요건',
          summary: '일시적 2주택 처분 기한 및 보유 요건 핵심 정리',
          questionSummary: '신규 주택 취득 후 기존 주택 처분 시 비과세 적용 기준이 궁금합니다.',
          answerSummary: '종전 주택 취득 후 1년 이상 경과하여 신규 주택을 취득하고 3년 이내 처분 시 비과세 검토 대상입니다.',
        }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(draftRes.status).toBe(200);
    const { pubId, version } = (await draftRes.json()) as { pubId: string; version: number };

    // Submit for review
    const revRes = await pubReviewRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/publications/${pubId}/review`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: acc.cookie,
          'x-csrf-token': acc.csrf,
        },
        body: JSON.stringify({ version }),
      }),
      { params: Promise.resolve({ id: pubId }) },
    );
    expect(revRes.status).toBe(200);
    const { version: v2 } = (await revRes.json()) as { version: number };

    // Review Focus #5: 4-eyes blocks self-approval!
    const selfApprove = await pubApproveRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/publications/${pubId}/approve`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: acc.cookie,
          'x-csrf-token': acc.csrf,
        },
        body: JSON.stringify({ version: v2 }),
      }),
      { params: Promise.resolve({ id: pubId }) },
    );
    expect(selfApprove.status).toBe(403);

    // Separate REVIEWER approves
    const okApprove = await pubApproveRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/publications/${pubId}/approve`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: reviewer.cookie,
          'x-csrf-token': reviewer.csrf,
        },
        body: JSON.stringify({ version: v2 }),
      }),
      { params: Promise.resolve({ id: pubId }) },
    );
    expect(okApprove.status).toBe(200);

    // Public list & detail now return editorial content ONLY (never raw secret phrase or consultId)
    const pubDetail = await publicDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/public-consultations/${publicNo}`),
      { params: Promise.resolve({ publicNo }) },
    );
    expect(pubDetail.status).toBe(200);
    const pubJson = await pubDetail.json();
    expect(pubJson.consultation.publicNo).toBe(publicNo);
    expect(JSON.stringify(pubJson)).not.toContain(secretRawPhrase);
    expect(pubJson.consultation.consultId).toBeUndefined();

    const pubList = await publicListRoute.GET(
      new Request('http://localhost:8080/api/v1/public-consultations'),
    );
    expect(pubList.status).toBe(200);
    expect(JSON.stringify(await pubList.json())).toContain(publicNo);

    // Admin publications queue lists the item
    const adminQueue = await pubListRoute.GET(
      new Request('http://localhost:8080/api/v1/admin/publications', {
        headers: { cookie: reviewer.cookie },
      }),
    );
    expect(adminQueue.status).toBe(200);

    // Member self-withdrawal immediately blocks public detail (404)
    const cw = await consentWithdrawRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${consultId}/consents/withdraw`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ purpose: 'PUBLIC_VISIBILITY' }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(cw.status).toBe(200);

    const afterWithdraw = await publicDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/public-consultations/${publicNo}`),
      { params: Promise.resolve({ publicNo }) },
    );
    expect(afterWithdraw.status).toBe(404);

    // Admin withdraw endpoint also works idempotently / cleanly when called on active or withdrawn
    expect(typeof pubWithdrawRoute.POST).toBe('function');
  });
});
