import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const TEST_DB_URL =
  process.env.DATABASE_URL ??
  'postgresql://heyum:heyum_dev_password_change_me@127.0.0.1:5433/heyum';

process.env.DATABASE_URL = TEST_DB_URL;

const EXPECTED_TABLES = [
  'member',
  'staff',
  'staff_recovery_code',
  'role',
  'member_role',
  'guest_contact',
  'auth_challenge',
  'auth_token',
  'user_session',
  'tax_category',
  'service',
  'consultation',
  'consult_message',
  'consult_assignment',
  'consult_status_history',
  'consult_publication',
  'policy_version',
  'consent_record',
  'content',
  'content_revision',
  'content_release',
  'case_study',
  'tax_schedule',
  'file_asset',
  'message_file',
  'notification_outbox',
  'audit_log',
];

describe('PostgreSQL 27-table schema constraints and idempotent seed', () => {
  beforeAll(async () => {
    const { runMigrations } = await import('@/server/db/migrate');
    await runMigrations();
  });

  afterAll(async () => {
    const { closePool } = await import('@/server/db/client');
    await closePool();
  });

  it('creates all 27 required domain tables', async () => {
    const { getPool } = await import('@/server/db/client');
    const res = await getPool().query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    );
    const names = new Set(res.rows.map((r) => r.tablename));
    for (const t of EXPECTED_TABLES) {
      expect(names.has(t), `missing table ${t}`).toBe(true);
    }
    expect(EXPECTED_TABLES.length).toBe(27);
  });

  it('enforces active member unique email/login_id while allowing re-registration after WITHDRAWN', async () => {
    const { getPool } = await import('@/server/db/client');
    const pool = getPool();
    const suffix = Date.now().toString(36);
    const email = `rejoin_${suffix}@example.com`;
    const loginId = `rejoin_${suffix}`;

    const ins1 = await pool.query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, status)
       VALUES ($1, 'Test User', $2, '1990-01-01', 'enc:1', '$argon2id$test', 'ACTIVE')
       RETURNING member_id`,
      [email, loginId],
    );
    const memberId1 = ins1.rows[0]!.member_id;

    // Duplicate ACTIVE email must fail
    await expect(
      pool.query(
        `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, status)
         VALUES ($1, 'Dup', $2, '1990-01-01', 'enc:2', '$argon2id$test', 'ACTIVE')`,
        [email, `${loginId}_other`],
      ),
    ).rejects.toThrow();

    // Case-insensitive duplicate ACTIVE login_id must fail
    await expect(
      pool.query(
        `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, status)
         VALUES ($1, 'Dup2', $2, '1990-01-01', 'enc:3', '$argon2id$test', 'ACTIVE')`,
        [`other_${suffix}@example.com`, loginId.toUpperCase()],
      ),
    ).rejects.toThrow();

    // Withdraw first member and clear PII -> re-registration with same email & login_id must succeed
    await pool.query(
      `UPDATE member SET status = 'WITHDRAWN', email_norm = NULL, login_id = NULL, birth_date = NULL, mobile_cipher = NULL, name = '탈퇴회원', withdrawn_at = NOW() WHERE member_id = $1`,
      [memberId1],
    );

    const ins2 = await pool.query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash, status)
       VALUES ($1, 'Rejoined User', $2, '1990-01-01', 'enc:4', '$argon2id$test', 'ACTIVE')
       RETURNING member_id`,
      [email, loginId],
    );
    expect(ins2.rows[0]!.member_id).not.toBe(memberId1);

    // Cleanup test rows
    await pool.query(`DELETE FROM member WHERE member_id IN ($1, $2)`, [memberId1, ins2.rows[0]!.member_id]);
  });

  it('enforces consultation XOR owner constraint and single active assignment partial unique index', async () => {
    const { getPool } = await import('@/server/db/client');
    const { runSeed } = await import('@/server/db/seed');
    await runSeed();

    const pool = getPool();
    const catRes = await pool.query<{ category_id: string }>(`SELECT category_id FROM tax_category LIMIT 1`);
    const categoryId = catRes.rows[0]!.category_id;
    const suffix = Date.now().toString(36);

    const mRes = await pool.query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash)
       VALUES ($1, 'Owner', $2, '1990-01-01', 'enc:m', '$argon2id$x') RETURNING member_id`,
      [`owner_${suffix}@example.com`, `owner_${suffix}`],
    );
    const memberId = mRes.rows[0]!.member_id;

    const gRes = await pool.query<{ guest_id: string }>(
      `INSERT INTO guest_contact (email_cipher, email_lookup_hmac, verified_at)
       VALUES ('enc:g', $1, NOW()) RETURNING guest_id`,
      [`hmac_${suffix}`],
    );
    const guestId = gRes.rows[0]!.guest_id;

    // Both NULL must fail
    await expect(
      pool.query(
        `INSERT INTO consultation (public_no, member_id, guest_id, category_id, applicant_type, subject)
         VALUES ($1, NULL, NULL, $2, 'INDIVIDUAL', 'Test')`,
        [`HY-NULL-${suffix}`, categoryId],
      ),
    ).rejects.toThrow();

    // Both NOT NULL must fail
    await expect(
      pool.query(
        `INSERT INTO consultation (public_no, member_id, guest_id, category_id, applicant_type, subject)
         VALUES ($1, $2, $3, $4, 'INDIVIDUAL', 'Test')`,
        [`HY-BOTH-${suffix}`, memberId, guestId, categoryId],
      ),
    ).rejects.toThrow();

    // Valid member consultation
    const cRes = await pool.query<{ consult_id: string }>(
      `INSERT INTO consultation (public_no, member_id, guest_id, category_id, applicant_type, subject)
       VALUES ($1, $2, NULL, $3, 'INDIVIDUAL', 'Valid') RETURNING consult_id`,
      [`HY-OK-${suffix}`, memberId, categoryId],
    );
    const consultId = cRes.rows[0]!.consult_id;

    // Create two staff accounts
    const s1m = await pool.query<{ member_id: string }>(
      `INSERT INTO member (email_norm, name, login_id, birth_date, mobile_cipher, password_hash)
       VALUES ($1, 'Staff1', $2, '1985-01-01', 'enc:s1', '$argon2id$x') RETURNING member_id`,
      [`s1_${suffix}@example.com`, `s1_${suffix}`],
    );
    const s1 = await pool.query<{ staff_id: string }>(
      `INSERT INTO staff (member_id, active) VALUES ($1, true) RETURNING staff_id`,
      [s1m.rows[0]!.member_id],
    );

    await pool.query(
      `INSERT INTO consult_assignment (consult_id, staff_id, assigned_by) VALUES ($1, $2, $3)`,
      [consultId, s1.rows[0]!.staff_id, s1m.rows[0]!.member_id],
    );

    // Second active assignment (ended_at IS NULL) must fail
    await expect(
      pool.query(
        `INSERT INTO consult_assignment (consult_id, staff_id, assigned_by) VALUES ($1, $2, $3)`,
        [consultId, s1.rows[0]!.staff_id, s1m.rows[0]!.member_id],
      ),
    ).rejects.toThrow();

    // Ending first assignment allows new assignment
    await pool.query(`UPDATE consult_assignment SET ended_at = NOW() WHERE consult_id = $1`, [consultId]);
    await pool.query(
      `INSERT INTO consult_assignment (consult_id, staff_id, assigned_by) VALUES ($1, $2, $3)`,
      [consultId, s1.rows[0]!.staff_id, s1m.rows[0]!.member_id],
    );

    // Cleanup
    await pool.query(`DELETE FROM consult_assignment WHERE consult_id = $1`, [consultId]);
    await pool.query(`DELETE FROM consultation WHERE consult_id = $1`, [consultId]);
    await pool.query(`DELETE FROM staff WHERE staff_id = $1`, [s1.rows[0]!.staff_id]);
    await pool.query(`DELETE FROM member WHERE member_id IN ($1, $2)`, [memberId, s1m.rows[0]!.member_id]);
    await pool.query(`DELETE FROM guest_contact WHERE guest_id = $1`, [guestId]);
  });

  it('enforces content_release composite FK and case_study consultation source CHECK', async () => {
    const { getPool } = await import('@/server/db/client');
    const pool = getPool();
    const suffix = Date.now().toString(36);

    const catRes = await pool.query<{ category_id: string }>(`SELECT category_id FROM tax_category LIMIT 1`);
    const categoryId = catRes.rows[0]!.category_id;

    const cRes = await pool.query<{ content_id: string }>(
      `INSERT INTO content (kind, code, status) VALUES ('CASE', $1, 'DRAFT') RETURNING content_id`,
      [`test-case-${suffix}`],
    );
    const contentId = cRes.rows[0]!.content_id;

    const revRes = await pool.query<{ revision_id: string }>(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json)
       VALUES ($1, 'ko', 1, 'Title', '{}'::jsonb) RETURNING revision_id`,
      [contentId],
    );
    const revId = revRes.rows[0]!.revision_id;

    // Mismatched locale ('en' release pointing to 'ko' revision) must fail composite FK
    await expect(
      pool.query(
        `INSERT INTO content_release (content_id, locale, revision_id) VALUES ($1, 'en', $2)`,
        [contentId, revId],
      ),
    ).rejects.toThrow();

    // case_study source_type='CONSULTATION' without consult_id/consent_id must fail
    await expect(
      pool.query(
        `INSERT INTO case_study (content_id, category_id, illustration_key, source_type)
         VALUES ($1, $2, 'income-tax', 'CONSULTATION')`,
        [contentId, categoryId],
      ),
    ).rejects.toThrow();

    await pool.query(`DELETE FROM content_revision WHERE revision_id = $1`, [revId]);
    await pool.query(`DELETE FROM content WHERE content_id = $1`, [contentId]);
  });

  it('runs seed idempotently twice with exact counts and zero prototype consultations', async () => {
    const { runSeed } = await import('@/server/db/seed');
    const { getPool } = await import('@/server/db/client');

    await runSeed();
    await runSeed();

    const pool = getPool();
    const count = async (sql: string) => Number((await pool.query<{ c: string }>(sql)).rows[0]!.c);

    expect(await count(`SELECT count(*) AS c FROM tax_category`)).toBe(8);
    expect(await count(`SELECT count(*) AS c FROM service`)).toBe(9);
    expect(await count(`SELECT count(*) AS c FROM role`)).toBe(6);
    expect(await count(`SELECT count(*) AS c FROM case_study WHERE source_type = 'EXAMPLE'`)).toBe(8);
    expect(await count(`SELECT count(*) AS c FROM content WHERE kind = 'GUIDE'`)).toBe(8);
    expect(await count(`SELECT count(*) AS c FROM content WHERE kind = 'SERVICE'`)).toBe(9);
    expect(await count(`SELECT count(*) AS c FROM policy_version WHERE status = 'ACTIVE'`)).toBeGreaterThanOrEqual(8);
    expect(
      await count(
        `SELECT count(*) AS c FROM consultation WHERE public_no LIKE 'SAMPLE%' OR subject LIKE '%sample%'`,
      ),
    ).toBe(0);
  });
});
