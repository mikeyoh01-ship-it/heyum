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

async function createMember(suffix: string) {
  const challengeRoute = await import('@/app/api/v1/auth/challenge/route');
  const registerRoute = await import('@/app/api/v1/auth/register/route');
  const email = `file_${suffix}@example.com`;
  await challengeRoute.POST(
    new Request('http://localhost:8080/api/v1/auth/challenge', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
      body: JSON.stringify({ purpose: 'REGISTER', email }),
    }),
  );
  const regRes = await registerRoute.POST(
    new Request('http://localhost:8080/api/v1/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:8080' },
      body: JSON.stringify({
        name: `파일회원_${suffix}`,
        loginId: `fl_${suffix}`,
        email,
        birthDate: '1991-02-02',
        mobile: '010-5555-6666',
        password: 'ValidPass!2026',
        passwordConfirm: 'ValidPass!2026',
        otpCode: extractOtp(email),
        agreeTerms: true,
        agreePrivacy: true,
        confirmAge14: true,
      }),
    }),
  );
  expect(regRes.status).toBe(201);
  const cookie = parseSetCookie(regRes);
  const csrf = parseCsrf(cookie);
  return { email, cookie, csrf };
}

describe('Task 3: Private Files, Magic-Byte Check, ClamAV Scan & IDOR Download Protection (T01, T06)', () => {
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

  it('T01/T06: clean PDF upload/attach/download + audit log, EICAR quarantined & download denied, cross-user download denied', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const memberA = await createMember(`a_${suffix}`);
    const memberB = await createMember(`b_${suffix}`);

    const filesRoute = await import('@/app/api/v1/files/route');
    const fileDownloadRoute = await import('@/app/api/v1/files/[id]/route');
    const consultRoute = await import('@/app/api/v1/consultations/route');
    const { getPool } = await import('@/server/db/client');

    // 1. Upload clean PDF
    const cleanPdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const cleanForm = new FormData();
    cleanForm.append(
      'file',
      new File([cleanPdfBytes], 'tax-receipt.pdf', { type: 'application/pdf' }),
    );
    const upRes = await filesRoute.POST(
      new Request('http://localhost:8080/api/v1/files', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
        },
        body: cleanForm,
      }),
    );
    expect(upRes.status).toBe(201);
    const upData = (await upRes.json()) as { file: { fileId: string; scanStatus: string } };
    expect(upData.file.scanStatus).toBe('CLEAN');

    // Attach to Member A's consultation
    const cRes = await consultRoute.POST(
      new Request('http://localhost:8080/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
        },
        body: JSON.stringify({
          categoryCode: 'INCOME_TAX',
          applicantType: 'INDIVIDUAL',
          subject: '첨부파일 테스트 상담',
          body: '첨부파일 확인 부탁드립니다.',
          agreePrivacy: true,
          fileIds: [upData.file.fileId],
        }),
      }),
    );
    expect(cRes.status).toBe(201);

    // Owner downloads clean PDF
    const dlOk = await fileDownloadRoute.GET(
      new Request(`http://localhost:8080/api/v1/files/${upData.file.fileId}`, {
        headers: { cookie: memberA.cookie },
      }),
      { params: Promise.resolve({ id: upData.file.fileId }) },
    );
    expect(dlOk.status).toBe(200);
    expect(dlOk.headers.get('content-disposition')).toContain('attachment');
    expect(dlOk.headers.get('x-content-type-options')).toBe('nosniff');
    const dlBytes = Buffer.from(await dlOk.arrayBuffer());
    expect(dlBytes.equals(cleanPdfBytes)).toBe(true);

    const auditDl = await getPool().query(
      `SELECT 1 FROM audit_log WHERE action = 'FILE_DOWNLOADED' AND target_id = $1 AND result = 'SUCCESS'`,
      [upData.file.fileId],
    );
    expect(auditDl.rows.length).toBeGreaterThanOrEqual(1);

    // T01: Member B attempting to download Member A's file -> 403 + DENY audit log
    const dlDeny = await fileDownloadRoute.GET(
      new Request(`http://localhost:8080/api/v1/files/${upData.file.fileId}`, {
        headers: { cookie: memberB.cookie },
      }),
      { params: Promise.resolve({ id: upData.file.fileId }) },
    );
    expect(dlDeny.status).toBe(403);

    const auditDeny = await getPool().query(
      `SELECT 1 FROM audit_log WHERE action = 'FILE_DOWNLOAD_DENIED' AND target_id = $1 AND result = 'DENY'`,
      [upData.file.fileId],
    );
    expect(auditDeny.rows.length).toBeGreaterThanOrEqual(1);

    // T06: Upload EICAR disguised as PDF -> rejected & marked INFECTED
    const eicarPdf = Buffer.from(
      '%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n%%EOF',
    );
    const badForm = new FormData();
    badForm.append('file', new File([eicarPdf], 'virus.pdf', { type: 'application/pdf' }));
    const eicarRes = await filesRoute.POST(
      new Request('http://localhost:8080/api/v1/files', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:8080',
          cookie: memberA.cookie,
          'x-csrf-token': memberA.csrf,
        },
        body: badForm,
      }),
    );
    expect(eicarRes.status).toBe(422);

    // Verify INFECTED row in DB cannot be downloaded even by owner
    const infRow = await getPool().query<{ file_id: string }>(
      `SELECT file_id FROM file_asset WHERE scan_status = 'INFECTED' ORDER BY file_id DESC LIMIT 1`,
    );
    expect(infRow.rows.length).toBe(1);
    const dlInf = await fileDownloadRoute.GET(
      new Request(`http://localhost:8080/api/v1/files/${infRow.rows[0]!.file_id}`, {
        headers: { cookie: memberA.cookie },
      }),
      { params: Promise.resolve({ id: infRow.rows[0]!.file_id }) },
    );
    expect([403, 409]).toContain(dlInf.status);
  });
});
