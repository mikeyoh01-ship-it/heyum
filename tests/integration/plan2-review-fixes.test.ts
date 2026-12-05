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
process.env.S3_ENDPOINT = 'http://127.0.0.1:9000';
process.env.S3_REGION = 'us-east-1';
process.env.S3_BUCKET = 'heyum-private';
process.env.S3_ACCESS_KEY_ID = 'heyum_minio';
process.env.S3_SECRET_ACCESS_KEY = 'heyum_minio_secret_change_me';
process.env.S3_FORCE_PATH_STYLE = 'true';
process.env.CLAMAV_HOST = '127.0.0.1';
process.env.CLAMAV_PORT = '3310';
process.env.ALLOW_SELF_APPROVAL = 'false';

const sentMails: Array<{ to: string; subject: string; text: string }> = [];

async function createStaff(suffix: string, roles: string[]) {
  const { getPool } = await import('@/server/db/client');
  const { hashPassword } = await import('@/server/security/password');
  const { createSession } = await import('@/server/security/session');
  const { encryptField } = await import('@/server/security/crypto');

  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, $4, NOW(), 'ACTIVE') RETURNING member_id`,
    [`rfst_${suffix}@heyum.local`, `리뷰스태프_${suffix}`, `rf_${suffix}`, await hashPassword('AdminPass!2026')],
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

  const email = `rfm_${suffix}@example.com`;
  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, birth_date, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, '1990-04-04', $4, NOW(), 'ACTIVE') RETURNING member_id`,
    [email, `회원_${suffix}`, `rm_${suffix}`, await hashPassword('ValidPass!2026')],
  );
  const memberId = BigInt(mRes.rows[0]!.member_id);
  const sess = await createSession({ subjectType: 'MEMBER', memberId, authStage: 'ACTIVE' });
  return {
    memberId,
    email,
    password: 'ValidPass!2026',
    cookie: `heyum_session=${sess.rawToken}; heyum_csrf=${sess.csrfToken}`,
    csrf: sess.csrfToken,
  };
}

describe('Plan 2 Final Review Regression Suite (C1-C5, I1-I7)', () => {
  beforeAll(async () => {
    const { runMigrations } = await import('@/server/db/migrate');
    await runMigrations();
    const { runSeed } = await import('@/server/db/seed');
    await runSeed();
    const { setMailProviderForTest } = await import('@/server/adapters/mail');
    setMailProviderForTest({
      async sendMail(msg) {
        await new Promise((r) => setTimeout(r, 80));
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

  it('C1: concurrent outbox workers do NOT double-send the same pending notification', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const member = await createMember(`c1_${suffix}`);
    const { getPool } = await import('@/server/db/client');
    const { processPendingNotifications } = await import('@/server/notification/outbox-worker');

    // Clear unrelated pending rows first so test focuses on our event
    await getPool().query(`UPDATE notification_outbox SET status = 'SENT' WHERE status IN ('PENDING', 'FAILED')`);

    const dedupeKey = `c1-race-${suffix}`;
    const publicNo = `HY-2026-C1${suffix.slice(-6).toUpperCase()}`;
    await getPool().query(
      `INSERT INTO notification_outbox (member_id, event_type, payload_json, dedupe_key)
       VALUES ($1, 'CONSULTATION_ANSWERED', $2::jsonb, $3)`,
      [member.memberId.toString(), JSON.stringify({ publicNo, status: 'ANSWERED' }), dedupeKey],
    );

    const before = sentMails.length;
    await Promise.all([processPendingNotifications(10), processPendingNotifications(10)]);
    const matching = sentMails
      .slice(before)
      .filter((m) => m.to.toLowerCase() === member.email.toLowerCase() && m.text.includes(publicNo));
    expect(matching.length).toBe(1);
  });

  it('C2/C3/I4: blocks CMS publish on CASE/PUBLIC_CONSULT, blocks reviewer reset of WITHDRAWN case & ANSWER_DRAFT leak, blocks editor PATCH on consultation case', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const member = await createMember(`c23_${suffix}`);
    const intake = await createStaff(`in_${suffix}`, ['INTAKE_MANAGER']);
    const acc = await createStaff(`ac_${suffix}`, ['TAX_ACCOUNTANT']);
    const editor = await createStaff(`ed_${suffix}`, ['CONTENT_EDITOR']);
    const reviewer = await createStaff(`rv_${suffix}`, ['REVIEWER']);
    const ops = await createStaff(`op_${suffix}`, ['OPS_ADMIN']);

    const consultRoute = await import('@/app/api/v1/consultations/route');
    const assignRoute = await import('@/app/api/v1/admin/consultations/[id]/assign/route');
    const adminDetailRoute = await import('@/app/api/v1/admin/consultations/[id]/route');
    const adminCasesRoute = await import('@/app/api/v1/admin/cases/route');
    const adminCasePatch = await import('@/app/api/v1/admin/cases/[id]/route');
    const adminCaseReview = await import('@/app/api/v1/admin/cases/[id]/review/route');
    const adminContentPub = await import('@/app/api/v1/admin/contents/[id]/publish/route');
    const { getPool } = await import('@/server/db/client');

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
          categoryCode: 'VAT',
          applicantType: 'INDIVIDUAL',
          subject: '권한 검증 테스트',
          body: '상담 원문',
          caseConsent: true,
          agreePrivacy: true,
        }),
      }),
    );
    const { consultId } = (await cRes.json()) as { consultId: string };

    // I5: OPS_ADMIN can read metadata-only detail (200, empty messages) for assignment
    const opsDetail = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: ops.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(opsDetail.status).toBe(200);
    const opsJson = await opsDetail.json();
    expect(opsJson.messages).toEqual([]);
    expect(opsJson.rawAccessLevel).toBe('METADATA_ONLY');

    await assignRoute.POST(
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

    // Insert ANSWER_DRAFT and mark ANSWERED
    await getPool().query(
      `INSERT INTO consult_message (consult_id, body, type) VALUES ($1, '미발행초안SECRET', 'ANSWER_DRAFT')`,
      [consultId],
    );
    await getPool().query(`UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`, [
      consultId,
    ]);

    // Accountant creates DRAFT case
    const caseRes = await adminCasesRoute.POST(
      new Request('http://localhost:8080/api/v1/admin/cases', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: acc.cookie,
          'x-csrf-token': acc.csrf,
        },
        body: JSON.stringify({
          sourceType: 'CONSULTATION',
          consultId,
          categoryCode: 'VAT',
          illustrationKey: 'VAT',
          locale: 'ko',
          title: '초안 사례',
          background: '배경',
          review: '검토',
        }),
      }),
    );
    expect(caseRes.status).toBe(201);
    const { caseId, contentId, version } = (await caseRes.json()) as {
      caseId: string;
      contentId: string;
      version: number;
    };

    // I4: While case is still DRAFT (not REVIEWING), REVIEWER cannot inspect raw consultation
    const earlyRev = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: reviewer.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(earlyRev.status).toBe(403);

    // C3: CONTENT_EDITOR cannot PATCH consultation-derived case
    const edPatch = await adminCasePatch.PATCH(
      new Request(`http://localhost:8080/api/v1/admin/cases/${caseId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: editor.cookie,
          'x-csrf-token': editor.csrf,
        },
        body: JSON.stringify({
          locale: 'ko',
          title: '무단수정',
          background: '무단배경',
          review: '무단검토',
          version,
        }),
      }),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect(edPatch.status).toBe(403);

    // C2: REVIEWER cannot bypass case workflow via /api/v1/admin/contents/[contentId]/publish
    const cmsBypass = await adminContentPub.POST(
      new Request(`http://localhost:8080/api/v1/admin/contents/${contentId}/publish`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: reviewer.cookie,
          'x-csrf-token': reviewer.csrf,
        },
        body: JSON.stringify({ locale: 'ko' }),
      }),
      { params: Promise.resolve({ id: contentId }) },
    );
    expect([403, 404]).toContain(cmsBypass.status);

    // Accountant submits case to REVIEWING -> REVIEWER can view raw consultation, but NEVER ANSWER_DRAFT! (I4)
    const revSubmit = await adminCaseReview.POST(
      new Request(`http://localhost:8080/api/v1/admin/cases/${caseId}/review`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: acc.cookie,
          'x-csrf-token': acc.csrf,
        },
        body: JSON.stringify({ version }),
      }),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect(revSubmit.status).toBe(200);

    const revInspect = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: reviewer.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(revInspect.status).toBe(200);
    const revJson = await revInspect.json();
    expect(JSON.stringify(revJson)).not.toContain('미발행초안SECRET');

    // C3: Once WITHDRAWN, REVIEWER cannot reset case back to REVIEWING
    await getPool().query(`UPDATE content SET status = 'WITHDRAWN' WHERE content_id = $1`, [
      contentId,
    ]);
    const resetTry = await adminCaseReview.POST(
      new Request(`http://localhost:8080/api/v1/admin/cases/${caseId}/review`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: reviewer.cookie,
          'x-csrf-token': reviewer.csrf,
        },
        body: JSON.stringify({ version: version + 1 }),
      }),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect([403, 409]).toContain(resetTry.status);
  });

  it('C4/C5/I1/I2/I3: blocks cross-consultation file reuse, atomic guest session bind, overlong Idempotency-Key 400, withdrawal resets visibility_request, and no GUEST_LOOKUP cooldown oracle', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const member = await createMember(`c45_${suffix}`);
    const filesRoute = await import('@/app/api/v1/files/route');
    const consultRoute = await import('@/app/api/v1/consultations/route');
    const withdrawalRoute = await import('@/app/api/v1/me/withdrawal/route');
    const guestChallenge = await import('@/app/api/v1/guest/challenge/route');
    const guestVerify = await import('@/app/api/v1/guest/verify/route');
    const guestCreate = await import('@/app/api/v1/guest/consultations/route');
    const { getPool } = await import('@/server/db/client');

    // I1: Overlong Idempotency-Key returns 400 (not 500)
    const longKeyRes = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
          'idempotency-key': 'x'.repeat(200),
        },
        body: JSON.stringify({
          categoryCode: 'VAT',
          applicantType: 'INDIVIDUAL',
          subject: '키 길이 검증',
          body: '본문',
          agreePrivacy: true,
        }),
      }),
    );
    expect(longKeyRes.status).toBe(400);

    // C4: Upload 1 file, attach to consult 1, attempting to attach SAME file to consult 2 returns 409!
    const fd = new FormData();
    fd.append('file', new File([Buffer.from('%PDF-1.4\n%%EOF')], 'one.pdf', { type: 'application/pdf' }));
    const up = await filesRoute.POST(
      new Request('http://localhost:8080/api/v1/files', {
        method: 'POST',
        headers: { origin: 'http://localhost:8080', cookie: member.cookie, 'x-csrf-token': member.csrf },
        body: fd,
      }),
    );
    const { file } = (await up.json()) as { file: { fileId: string } };

    const c1 = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({
          categoryCode: 'VAT',
          applicantType: 'INDIVIDUAL',
          subject: '파일 1번 상담',
          body: '본문 1',
          visibilityRequest: 'PUBLIC',
          agreePrivacy: true,
          fileIds: [file.fileId],
        }),
      }),
    );
    expect(c1.status).toBe(201);
    const { consultId: c1Id } = (await c1.json()) as { consultId: string };

    const c2Reuse = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({
          categoryCode: 'VAT',
          applicantType: 'INDIVIDUAL',
          subject: '파일 재사용 시도',
          body: '본문 2',
          agreePrivacy: true,
          fileIds: [file.fileId],
        }),
      }),
    );
    expect(c2Reuse.status).toBe(409);

    // I2: Member withdrawal resets visibility_request to PRIVATE
    const wRes = await withdrawalRoute.POST(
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
    expect(wRes.status).toBe(200);
    const visRow = await getPool().query<{ visibility_request: string }>(
      `SELECT visibility_request FROM consultation WHERE consult_id = $1`,
      [c1Id],
    );
    expect(visRow.rows[0]!.visibility_request).toBe('PRIVATE');

    // C5 & I3: Guest concurrent create allows ONLY 1 consultation, and GUEST_LOOKUP immediate repeat does NOT leak 429 oracle
    const gEmail = `raceg_${suffix}@example.com`;
    await guestChallenge.POST(
      new Request('http://localhost:8080/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({ purpose: 'GUEST_APPLY', email: gEmail }),
      }),
    );
    const otpMatch = [...sentMails]
      .reverse()
      .find((m) => m.to.toLowerCase() === gEmail.toLowerCase())
      ?.text.match(/\b(\d{6})\b/);
    const gVer = await guestVerify.POST(
      new Request('http://localhost:8080/api/v1/guest/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({ purpose: 'GUEST_APPLY', email: gEmail, code: otpMatch![1]! }),
      }),
    );
    const gCookie = (gVer.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]!).join('; ');
    const gCsrf = gCookie
      .split(';')
      .map((p) => p.trim().split('='))
      .find(([k]) => k === 'heyum_csrf')?.[1] ?? '';

    const [r1, r2] = await Promise.all([
      guestCreate.POST(
        new Request('http://localhost:8080/api/v1/guest/consultations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:8080',
            cookie: gCookie,
            'x-csrf-token': gCsrf,
          },
          body: JSON.stringify({
            categoryCode: 'VAT',
            applicantType: 'INDIVIDUAL',
            subject: '동시 1',
            body: '본문 1',
            agreePrivacy: true,
          }),
        }),
      ),
      guestCreate.POST(
        new Request('http://localhost:8080/api/v1/guest/consultations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:8080',
            cookie: gCookie,
            'x-csrf-token': gCsrf,
          },
          body: JSON.stringify({
            categoryCode: 'VAT',
            applicantType: 'INDIVIDUAL',
            subject: '동시 2',
            body: '본문 2',
            agreePrivacy: true,
          }),
        }),
      ),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const okBody = (r1.status === 201 ? await r1.json() : await r2.json()) as { publicNo: string };

    // I3: Calling GUEST_LOOKUP twice within 60s returns 200 both times (no 429 oracle revealing existence)
    const l1 = await guestChallenge.POST(
      new Request('http://localhost:8080/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({ purpose: 'GUEST_LOOKUP', email: gEmail, publicNo: okBody.publicNo }),
      }),
    );
    const l2 = await guestChallenge.POST(
      new Request('http://localhost:8080/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
        body: JSON.stringify({ purpose: 'GUEST_LOOKUP', email: gEmail, publicNo: okBody.publicNo }),
      }),
    );
    expect(l1.status).toBe(200);
    expect(l2.status).toBe(200);
  });
});
