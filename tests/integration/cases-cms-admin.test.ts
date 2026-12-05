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

  const mRes = await getPool().query<{ member_id: string }>(
    `INSERT INTO member (email_norm, name, login_id, password_hash, email_verified_at, status)
     VALUES ($1, $2, $3, $4, NOW(), 'ACTIVE') RETURNING member_id`,
    [`cmsst_${suffix}@heyum.local`, `CMS스태프_${suffix}`, `cs_${suffix}`, await hashPassword('AdminPass!2026')],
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
     VALUES ($1, $2, $3, '1991-09-09', $4, NOW(), 'ACTIVE') RETURNING member_id`,
    [`cmsm_${suffix}@example.com`, `회원_${suffix}`, `cm_${suffix}`, await hashPassword('ValidPass!2026')],
  );
  const memberId = BigInt(mRes.rows[0]!.member_id);
  const sess = await createSession({ subjectType: 'MEMBER', memberId, authStage: 'ACTIVE' });
  return {
    memberId,
    cookie: `heyum_session=${sess.rawToken}; heyum_csrf=${sess.csrfToken}`,
    csrf: sess.csrfToken,
  };
}

describe('Task 6: Case Study Conversion (T04, TC20), Bilingual CMS, Policy Activation & Member Admin (TC14)', () => {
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

  it('T04/TC20: enforces CASE_CONSENT on conversion, 4-eyes publish, public isolation, and immediate hide on member consent withdrawal', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const member = await createMember(`c_${suffix}`);
    const intake = await createStaff(`in_${suffix}`, ['INTAKE_MANAGER']);
    const acc = await createStaff(`ac_${suffix}`, ['TAX_ACCOUNTANT', 'REVIEWER']);
    const editor = await createStaff(`ed_${suffix}`, ['CONTENT_EDITOR']);
    const reviewer = await createStaff(`rv_${suffix}`, ['REVIEWER']);

    const consultRoute = await import('@/app/api/v1/consultations/route');
    const assignRoute = await import('@/app/api/v1/admin/consultations/[id]/assign/route');
    const adminCasesRoute = await import('@/app/api/v1/admin/cases/route');
    const caseReviewRoute = await import('@/app/api/v1/admin/cases/[id]/review/route');
    const casePublishRoute = await import('@/app/api/v1/admin/cases/[id]/publish/route');
    const publicCaseDetail = await import('@/app/api/v1/cases/[id]/route');
    const consentWithdrawRoute = await import(
      '@/app/api/v1/me/consultations/[id]/consents/withdraw/route'
    );
    const { getPool } = await import('@/server/db/client');

    // Consultation WITHOUT CASE_CONSENT
    const noConsentRes = await consultRoute.POST(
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
          applicantType: 'SOLE_PROPRIETOR',
          subject: '미동의 상담',
          body: '사례 미동의 원문',
          caseConsent: false,
          agreePrivacy: true,
        }),
      }),
    );
    const { consultId: noConsentId } = (await noConsentRes.json()) as { consultId: string };
    await assignRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/consultations/${noConsentId}/assign`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: intake.cookie,
          'x-csrf-token': intake.csrf,
        },
        body: JSON.stringify({ staffId: acc.staffId.toString(), version: 1 }),
      }),
      { params: Promise.resolve({ id: noConsentId }) },
    );
    await getPool().query(`UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`, [
      noConsentId,
    ]);

    const deniedConvert = await adminCasesRoute.POST(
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
          consultId: noConsentId,
          categoryCode: 'VAT',
          illustrationKey: 'VAT',
          locale: 'ko',
          title: '미동의 전환 시도',
          background: '배경',
          review: '검토',
        }),
      }),
    );
    expect([400, 403]).toContain(deniedConvert.status);

    // Consultation WITH CASE_CONSENT
    const rawSecret = `절대노출금지원문_${suffix}`;
    const withConsentRes = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({
          categoryCode: 'INHERITANCE_GIFT',
          applicantType: 'INDIVIDUAL',
          subject: '증여세 사례 동의 상담',
          body: `민감정보 ${rawSecret} 포함`,
          caseConsent: true,
          agreePrivacy: true,
        }),
      }),
    );
    const { consultId } = (await withConsentRes.json()) as { consultId: string };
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
    await getPool().query(`UPDATE consultation SET status = 'ANSWERED' WHERE consult_id = $1`, [
      consultId,
    ]);

    // CONTENT_EDITOR cannot convert a CONSULTATION case
    const editorDenied = await adminCasesRoute.POST(
      new Request('http://localhost:8080/api/v1/admin/cases', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: editor.cookie,
          'x-csrf-token': editor.csrf,
        },
        body: JSON.stringify({
          sourceType: 'CONSULTATION',
          consultId,
          categoryCode: 'INHERITANCE_GIFT',
          illustrationKey: 'INHERITANCE_GIFT',
          locale: 'ko',
          title: '편집자 전환 차단',
          background: '배경',
          review: '검토',
        }),
      }),
    );
    expect(editorDenied.status).toBe(403);

    // Assigned TAX_ACCOUNTANT drafts anonymized case
    const okCreate = await adminCasesRoute.POST(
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
          categoryCode: 'INHERITANCE_GIFT',
          illustrationKey: 'INHERITANCE_GIFT',
          locale: 'ko',
          title: '가족 간 현금 증여 공제 한도 검토 사례',
          background: '직계존속 증여 재산 공제 및 신고 기한 문의 사례입니다.',
          review: '10년 합산 공제 한도와 계좌 이체 증빙 확보 기준을 안내했습니다.',
        }),
      }),
    );
    expect(okCreate.status).toBe(201);
    const { caseId, version } = (await okCreate.json()) as { caseId: string; version: number };

    // Submit for review
    const revRes = await caseReviewRoute.POST(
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
    expect(revRes.status).toBe(200);
    const { version: v2 } = (await revRes.json()) as { version: number };

    // 4-eyes blocks self-publish
    const selfPub = await casePublishRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/cases/${caseId}/publish`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: acc.cookie,
          'x-csrf-token': acc.csrf,
        },
        body: JSON.stringify({ version: v2, locale: 'ko' }),
      }),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect(selfPub.status).toBe(403);

    // Separate REVIEWER publishes
    const okPub = await casePublishRoute.POST(
      new Request(`http://localhost:8080/api/v1/admin/cases/${caseId}/publish`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: reviewer.cookie,
          'x-csrf-token': reviewer.csrf,
        },
        body: JSON.stringify({ version: v2, locale: 'ko' }),
      }),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect(okPub.status).toBe(200);

    // Public detail visible without rawSecret or consultId
    const pubCase = await publicCaseDetail.GET(
      new Request(`http://localhost:8080/api/v1/cases/${caseId}`),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect(pubCase.status).toBe(200);
    const pubCaseJson = await pubCase.json();
    expect(JSON.stringify(pubCaseJson)).not.toContain(rawSecret);
    expect(pubCaseJson.item.consultId).toBeUndefined();

    // TC20/T04: Member withdraws CASE_CONSENT -> case immediately returns 404
    const cwRes = await consentWithdrawRoute.POST(
      new Request(`http://localhost:8080/api/v1/me/consultations/${consultId}/consents/withdraw`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: member.cookie,
          'x-csrf-token': member.csrf,
        },
        body: JSON.stringify({ purpose: 'CASE_CONSENT' }),
      }),
      { params: Promise.resolve({ id: consultId }) },
    );
    expect(cwRes.status).toBe(200);

    const afterWithdraw = await publicCaseDetail.GET(
      new Request(`http://localhost:8080/api/v1/cases/${caseId}`),
      { params: Promise.resolve({ id: caseId }) },
    );
    expect(afterWithdraw.status).toBe(404);
  });

  it('TC14: bilingual CMS revision publish, policy activation, and admin member suspension revoking session', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const targetMember = await createMember(`susp_${suffix}`);
    const editor = await createStaff(`ed2_${suffix}`, ['CONTENT_EDITOR']);
    const reviewer = await createStaff(`rv2_${suffix}`, ['REVIEWER']);
    const ops = await createStaff(`op2_${suffix}`, ['OPS_ADMIN']);

    const adminContentsRoute = await import('@/app/api/v1/admin/contents/route');
    const adminContentPatch = await import('@/app/api/v1/admin/contents/[id]/route');
    const adminContentPub = await import('@/app/api/v1/admin/contents/[id]/publish/route');
    const adminPoliciesRoute = await import('@/app/api/v1/admin/policies/route');
    const adminMembersRoute = await import('@/app/api/v1/admin/members/route');
    const adminMemberStatus = await import('@/app/api/v1/admin/members/[id]/status/route');
    const publicGuideDetail = await import('@/app/api/v1/guides/[code]/route');
    const publicPolicy = await import('@/app/api/v1/policies/[kind]/route');
    const meRoute = await import('@/app/api/v1/me/route');

    // Bilingual CMS: list contents, find guide-vat, create EN revision, verify not yet live until REVIEWER publishes
    const listRes = await adminContentsRoute.GET(
      new Request('http://localhost:8080/api/v1/admin/contents?kind=GUIDE', {
        headers: { cookie: editor.cookie },
      }),
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { items: Array<{ contentId: string; code: string }> };
    const vatGuide = listData.items.find((i) => i.code === 'guide-vat');
    expect(vatGuide).toBeDefined();

    const enTitle = `VAT Compliance Guide Rev_${suffix}`;
    const patchRes = await adminContentPatch.PATCH(
      new Request(`http://localhost:8080/api/v1/admin/contents/${vatGuide!.contentId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: editor.cookie,
          'x-csrf-token': editor.csrf,
        },
        body: JSON.stringify({
          locale: 'en',
          title: enTitle,
          bodyJson: { summary: 'Updated English VAT summary', targets: ['All VAT taxpayers'] },
        }),
      }),
      { params: Promise.resolve({ id: vatGuide!.contentId }) },
    );
    expect(patchRes.status).toBe(200);
    const { revisionId } = (await patchRes.json()) as { revisionId: string };

    // Before publish, public EN guide does not have enTitle
    const preGuide = await publicGuideDetail.GET(
      new Request('http://localhost:8080/api/v1/guides/vat?locale=en'),
      { params: Promise.resolve({ code: 'vat' }) },
    );
    expect((await preGuide.json()).item.title).not.toBe(enTitle);

    // REVIEWER publishes EN revision
    const pubGuideRes = await adminContentPub.POST(
      new Request(`http://localhost:8080/api/v1/admin/contents/${vatGuide!.contentId}/publish`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: reviewer.cookie,
          'x-csrf-token': reviewer.csrf,
        },
        body: JSON.stringify({ locale: 'en', revisionId }),
      }),
      { params: Promise.resolve({ id: vatGuide!.contentId }) },
    );
    expect(pubGuideRes.status).toBe(200);

    const postGuide = await publicGuideDetail.GET(
      new Request('http://localhost:8080/api/v1/guides/vat?locale=en'),
      { params: Promise.resolve({ code: 'vat' }) },
    );
    expect((await postGuide.json()).item.title).toBe(enTitle);

    // Policy activation
    const polVer = `v2.${suffix}`;
    const polRes = await adminPoliciesRoute.POST(
      new Request('http://localhost:8080/api/v1/admin/policies', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: ops.cookie,
          'x-csrf-token': ops.csrf,
        },
        body: JSON.stringify({
          kind: 'TERMS',
          locale: 'ko',
          version: polVer,
          body: '개정된 이용약관 전문입니다.',
          activate: true,
        }),
      }),
    );
    expect(polRes.status).toBe(201);

    const getPol = await publicPolicy.GET(
      new Request('http://localhost:8080/api/v1/policies/TERMS?locale=ko'),
      { params: Promise.resolve({ kind: 'TERMS' }) },
    );
    expect((await getPol.json()).policy.version).toBe(polVer);

    // Admin member list + suspend -> immediately revokes session
    const memList = await adminMembersRoute.GET(
      new Request('http://localhost:8080/api/v1/admin/members', {
        headers: { cookie: ops.cookie },
      }),
    );
    expect(memList.status).toBe(200);

    const suspRes = await adminMemberStatus.PATCH(
      new Request(`http://localhost:8080/api/v1/admin/members/${targetMember.memberId}/status`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: ops.cookie,
          'x-csrf-token': ops.csrf,
        },
        body: JSON.stringify({ status: 'SUSPENDED', reason: 'POLICY_VIOLATION' }),
      }),
      { params: Promise.resolve({ id: targetMember.memberId.toString() }) },
    );
    expect(suspRes.status).toBe(200);

    const afterSusp = await meRoute.GET(
      new Request('http://localhost:8080/api/v1/me', {
        headers: { cookie: targetMember.cookie },
      }),
    );
    expect(afterSusp.status).toBe(401);
  });
});
