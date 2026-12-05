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

const sentMails: Array<{ to: string; subject: string; text: string }> = [];

async function createStaffWithRoles(suffix: string, roles: string[]) {
  const { getPool } = await import('@/server/db/client');
  const { hashPassword } = await import('@/server/security/password');
  const { createSession } = await import('@/server/security/session');
  const { encryptField } = await import('@/server/security/crypto');

  const email = `staff_${suffix}@heyum.local`;
  const loginId = `st_${suffix}`;
  const pwHash = await hashPassword('AdminPass!2026');

  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, $4, NOW(), 'ACTIVE')
     RETURNING member_id`,
    [email, `관리자_${suffix}`, loginId, pwHash],
  );
  const memberId = BigInt(mRes.rows[0]!.member_id);

  const sRes = await getPool().query<{ staff_id: string }>(
    `INSERT INTO staff (member_id, active, mfa_secret_cipher, mfa_enabled_at)
     VALUES ($1, TRUE, $2, NOW())
     RETURNING staff_id`,
    [memberId.toString(), encryptField('JBSWY3DPEHPK3PXP')],
  );
  const staffId = BigInt(sRes.rows[0]!.staff_id);

  for (const code of roles) {
    await getPool().query(
      `INSERT INTO member_role (member_id, role_id)
       SELECT $1, role_id FROM role WHERE code = $2
       ON CONFLICT DO NOTHING`,
      [memberId.toString(), code],
    );
  }

  const sess = await createSession({
    subjectType: 'MEMBER',
    memberId,
    authStage: 'ACTIVE',
    mfaVerifiedAt: new Date(),
  });
  const cookie = `heyum_session=${sess.rawToken}; heyum_csrf=${sess.csrfToken}`;
  return { memberId, staffId, email, cookie, csrf: sess.csrfToken };
}

async function createMemberWithSession(suffix: string) {
  const { getPool } = await import('@/server/db/client');
  const { hashPassword } = await import('@/server/security/password');
  const { createSession } = await import('@/server/security/session');

  const email = `client_${suffix}@example.com`;
  const pwHash = await hashPassword('ValidPass!2026');
  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, birth_date, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, '1990-01-01', $4, NOW(), 'ACTIVE')
     RETURNING member_id`,
    [email, `의뢰인_${suffix}`, `cl_${suffix}`, pwHash],
  );
  const memberId = BigInt(mRes.rows[0]!.member_id);
  const sess = await createSession({
    subjectType: 'MEMBER',
    memberId,
    authStage: 'ACTIVE',
  });
  const cookie = `heyum_session=${sess.rawToken}; heyum_csrf=${sess.csrfToken}`;
  return { memberId, email, cookie, csrf: sess.csrfToken };
}

describe('Task 4: Admin Consultation Ops, RBAC Projection, Assignment Revocation, Optimistic Locking & Outbox Worker (T01, T03, T05)', () => {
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

  it('T01/T03/T05: RBAC isolation, assignment revocation, draft vs publish, 409 version conflict, outbox email without raw body, and MFA reset', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const client = await createMemberWithSession(suffix);
    const intake = await createStaffWithRoles(`in_${suffix}`, ['INTAKE_MANAGER']);
    const accA = await createStaffWithRoles(`aa_${suffix}`, ['TAX_ACCOUNTANT']);
    const accB = await createStaffWithRoles(`ab_${suffix}`, ['TAX_ACCOUNTANT']);
    const ops = await createStaffWithRoles(`op_${suffix}`, ['OPS_ADMIN']);
    const sys = await createStaffWithRoles(`sy_${suffix}`, ['SYSTEM_ADMIN']);

    const filesRoute = await import('@/app/api/v1/files/route');
    const fileDownloadRoute = await import('@/app/api/v1/files/[id]/route');
    const consultRoute = await import('@/app/api/v1/consultations/route');
    const meDetailRoute = await import('@/app/api/v1/me/consultations/[id]/route');

    const adminListRoute = await import('@/app/api/v1/admin/consultations/route');
    const adminDetailRoute = await import('@/app/api/v1/admin/consultations/[id]/route');
    const adminAssignRoute = await import('@/app/api/v1/admin/consultations/[id]/assign/route');
    const adminAnswersRoute = await import('@/app/api/v1/admin/consultations/[id]/answers/route');
    const adminStatusRoute = await import('@/app/api/v1/admin/consultations/[id]/status/route');
    const adminStaffRoute = await import('@/app/api/v1/admin/staff/route');
    const adminMfaResetRoute = await import('@/app/api/v1/admin/staff/[id]/mfa-reset/route');
    const { processPendingNotifications } = await import('@/server/notification/outbox-worker');

    // Client uploads PDF and creates consultation
    const pdfForm = new FormData();
    pdfForm.append(
      'file',
      new File([Buffer.from('%PDF-1.4\nsecret-tax-doc\n%%EOF')], 'doc.pdf', {
        type: 'application/pdf',
      }),
    );
    const upRes = await filesRoute.POST(
      new Request('http://localhost:8080/api/v1/files', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:8080',
          cookie: client.cookie,
          'x-csrf-token': client.csrf,
        },
        body: pdfForm,
      }),
    );
    expect(upRes.status).toBe(201);
    const { file } = (await upRes.json()) as { file: { fileId: string } };

    const rawSecretBody = `극비세무원문_${suffix}`;
    const cRes = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: client.cookie,
          'x-csrf-token': client.csrf,
        },
        body: JSON.stringify({
          categoryCode: 'CORPORATE_TAX',
          applicantType: 'CORPORATION',
          subject: '법인세 세무조정 문의',
          body: rawSecretBody,
          agreePrivacy: true,
          fileIds: [file.fileId],
        }),
      }),
    );
    expect(cRes.status).toBe(201);
    const { consultId, publicNo } = (await cRes.json()) as { consultId: string; publicNo: string };

    // RBAC: INTAKE_MANAGER sees metadata only (ZERO raw body!)
    const inDetail = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: intake.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(inDetail.status).toBe(200);
    const inJson = await inDetail.json();
    expect(JSON.stringify(inJson)).not.toContain(rawSecretBody);
    expect(inJson.messages).toEqual([]);

    // RBAC: OPS_ADMIN sees metadata only (zero raw body); SYSTEM_ADMIN blocked (403)
    const opsDetail = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: ops.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(opsDetail.status).toBe(200);
    const opsJson = await opsDetail.json();
    expect(JSON.stringify(opsJson)).not.toContain(rawSecretBody);
    expect(opsJson.messages).toEqual([]);

    const sysDetail = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: sys.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(sysDetail.status).toBe(403);

    // INTAKE_MANAGER lists assignable staff & assigns to Accountant A
    const staffList = await adminStaffRoute.GET(
      new Request('http://localhost:8080/api/v1/admin/staff', {
        headers: { cookie: intake.cookie },
      }),
    );
    expect(staffList.status).toBe(200);

    const assignA = await adminAssignRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/assign`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: intake.cookie,
          'x-csrf-token': intake.csrf,
        },
        body: JSON.stringify({ staffId: accA.staffId.toString(), version: inJson.version }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(assignA.status).toBe(200);
    const assignAData = (await assignA.json()) as { version: number; status: string };

    // T05: Stale version returns 409 CONFLICT
    const staleAssign = await adminAssignRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/assign`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: intake.cookie,
          'x-csrf-token': intake.csrf,
        },
        body: JSON.stringify({ staffId: accB.staffId.toString(), version: inJson.version }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(staleAssign.status).toBe(409);

    // Accountant A reads raw body & downloads private attachment -> 200
    const accADetail = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: accA.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(accADetail.status).toBe(200);
    expect(JSON.stringify(await accADetail.json())).toContain(rawSecretBody);

    const accAFile = await fileDownloadRoute.GET(
      new Request(`http://localhost:8080/api/v1/files/${file.fileId}`, {
        headers: { cookie: accA.cookie },
      }),
      { params: Promise.resolve({ id: file.fileId }) },
    );
    expect(accAFile.status).toBe(200);

    // Reassign to Accountant B -> Accountant A immediately revoked! (Review Focus #2)
    const assignB = await adminAssignRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/assign`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: intake.cookie,
          'x-csrf-token': intake.csrf,
        },
        body: JSON.stringify({ staffId: accB.staffId.toString(), version: assignAData.version }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(assignB.status).toBe(200);
    const assignBData = (await assignB.json()) as { version: number };

    const accARevokedDetail = await adminDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}`, {
        headers: { cookie: accA.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(accARevokedDetail.status).toBe(403);

    const accARevokedFile = await fileDownloadRoute.GET(
      new Request(`http://localhost:8080/api/v1/files/${file.fileId}`, {
        headers: { cookie: accA.cookie },
      }),
      { params: Promise.resolve({ id: file.fileId }) },
    );
    expect(accARevokedFile.status).toBe(403);

    // Accountant B moves ACCEPTED -> IN_REVIEW
    const toReview = await adminStatusRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/status`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: accB.cookie,
          'x-csrf-token': accB.csrf,
        },
        body: JSON.stringify({ status: 'IN_REVIEW', version: assignBData.version }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(toReview.status).toBe(200);
    const revData = (await toReview.json()) as { version: number };

    // Accountant B saves DRAFT -> hidden from client!
    const draftBody = `초안비밀답변_${suffix}`;
    const draftRes = await adminAnswersRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/answers`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: accB.cookie,
          'x-csrf-token': accB.csrf,
        },
        body: JSON.stringify({ mode: 'DRAFT', body: draftBody, version: revData.version }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(draftRes.status).toBe(200);
    const draftJson = (await draftRes.json()) as { version: number };

    const clientBeforePub = await meDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/me/consultations/${consultId}`, {
        headers: { cookie: client.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(JSON.stringify(await clientBeforePub.json())).not.toContain(draftBody);

    // Accountant B publishes answer -> client sees it + outbox worker emails without raw body (T03)
    const publishedBody = `공식발행답변_${suffix}`;
    const pubRes = await adminAnswersRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${consultId}/answers`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: accB.cookie,
          'x-csrf-token': accB.csrf,
        },
        body: JSON.stringify({ mode: 'PUBLISH', body: publishedBody, version: draftJson.version }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(pubRes.status).toBe(200);

    const clientAfterPub = await meDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/me/consultations/${consultId}`, {
        headers: { cookie: client.cookie },
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    const clientAfterJson = await clientAfterPub.json();
    expect(clientAfterJson.status).toBe('ANSWERED');
    expect(JSON.stringify(clientAfterJson)).toContain(publishedBody);

    // Run Outbox worker & verify email sent to client contains publicNo and ZERO raw body
    const mailsBeforeWorker = sentMails.length;
    await processPendingNotifications(50);
    const newMails = sentMails.slice(mailsBeforeWorker);
    const answerMail = newMails.find(
      (m) => m.to.toLowerCase() === client.email.toLowerCase() && m.text.includes(publicNo),
    );
    expect(answerMail).toBeDefined();
    expect(answerMail!.text).not.toContain(rawSecretBody);
    expect(answerMail!.text).not.toContain(publishedBody);

    // Verify list endpoint for Accountant B shows assigned consultation
    const accBList = await adminListRoute.GET(
      new Request('http://localhost:8080/api/v1/admin/consultations', {
        headers: { cookie: accB.cookie },
      }),
    );
    expect(accBList.status).toBe(200);

    // SYSTEM_ADMIN resets accA MFA -> accA's session immediately revoked
    const mfaResetDeny = await adminMfaResetRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/staff/${accA.staffId}/mfa-reset`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: intake.cookie,
          'x-csrf-token': intake.csrf,
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: accA.staffId.toString() }) },
    );
    expect(mfaResetDeny.status).toBe(403);

    const mfaResetOk = await adminMfaResetRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/staff/${accA.staffId}/mfa-reset`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: sys.cookie,
          'x-csrf-token': sys.csrf,
        },
        body: JSON.stringify({ reason: 'DEVICE_LOST' }),
      }),
      { params: Promise.resolve({ id: accA.staffId.toString() }) },
    );
    expect(mfaResetOk.status).toBe(200);

    const accAAfterReset = await adminListRoute.GET(
      new Request('http://localhost:8080/api/v1/admin/consultations', {
        headers: { cookie: accA.cookie },
      }),
    );
    expect(accAAfterReset.status).toBe(401);
  });
});
