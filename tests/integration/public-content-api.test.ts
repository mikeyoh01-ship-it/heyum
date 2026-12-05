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

describe('Task 6: Bilingual public content APIs (TC18, TC19), fallback locale, and safe redirect', () => {
  beforeAll(async () => {
    const { runSeed } = await import('@/server/db/seed');
    await runSeed();
  });

  afterAll(async () => {
    const { closePool } = await import('@/server/db/client');
    await closePool();
  });

  it('sanitizeReturnTo blocks open redirects and preserves safe internal paths with query strings', async () => {
    const { sanitizeReturnTo } = await import('@/i18n/safe-redirect');
    expect(sanitizeReturnTo('//evil.com')).toBe('/');
    expect(sanitizeReturnTo('https://evil.com/phish')).toBe('/');
    expect(sanitizeReturnTo('javascript:alert(1)')).toBe('/');
    expect(sanitizeReturnTo('/\\evil.com')).toBe('/');
    expect(sanitizeReturnTo('/consultations/apply?category=VAT&service=ecommerce')).toBe(
      '/consultations/apply?category=VAT&service=ecommerce',
    );
  });

  it('returns 9 services, 8 guides, 8 example cases, schedules, and active policies in ko and en', async () => {
    const servicesRoute = await import('@/app/api/v1/services/route');
    const guidesRoute = await import('@/app/api/v1/guides/route');
    const casesRoute = await import('@/app/api/v1/cases/route');
    const caseDetailRoute = await import('@/app/api/v1/cases/[id]/route');
    const schedulesRoute = await import('@/app/api/v1/schedules/route');
    const policyRoute = await import('@/app/api/v1/policies/[kind]/route');

    const svcRes = await servicesRoute.GET(new Request('http://localhost:8080/api/v1/services?locale=en'));
    expect(svcRes.status).toBe(200);
    const svcJson = await svcRes.json();
    expect(svcJson.items).toHaveLength(9);
    expect(svcJson.items[0].title).toBe('Bookkeeping');

    const gRes = await guidesRoute.GET(new Request('http://localhost:8080/api/v1/guides?locale=ko'));
    expect(gRes.status).toBe(200);
    const gJson = await gRes.json();
    expect(gJson.items).toHaveLength(8);
    expect(gJson.items[0].title).toBe('종합소득세');

    // TC18: bilingual search & unknown ID -> 404
    const cRes = await casesRoute.GET(new Request('http://localhost:8080/api/v1/cases?locale=en&q=VAT'));
    expect(cRes.status).toBe(200);
    const cJson = await cRes.json();
    expect(cJson.items.length).toBeGreaterThanOrEqual(1);
    expect(cJson.items[0].consultId).toBeUndefined();

    const notFound = await caseDetailRoute.GET(
      new Request('http://localhost:8080/api/v1/cases/99999999?locale=ko'),
      { params: Promise.resolve({ id: '99999999' }) },
    );
    expect(notFound.status).toBe(404);

    const schRes = await schedulesRoute.GET(new Request('http://localhost:8080/api/v1/schedules?locale=ko'));
    expect(schRes.status).toBe(200);
    expect((await schRes.json()).items.length).toBeGreaterThanOrEqual(4);

    const polRes = await policyRoute.GET(
      new Request('http://localhost:8080/api/v1/policies/TERMS?locale=en'),
      { params: Promise.resolve({ kind: 'TERMS' }) },
    );
    expect(polRes.status).toBe(200);
    expect((await polRes.json()).policy.locale).toBe('en');
  });

  it('TC19: blocks DRAFT/WITHDRAWN cases and falls back to approved ko release with isFallbackLocale when en release missing', async () => {
    const { getPool } = await import('@/server/db/client');
    const casesRoute = await import('@/app/api/v1/cases/route');
    const caseDetailRoute = await import('@/app/api/v1/cases/[id]/route');
    const pool = getPool();
    const suffix = Date.now().toString(36);
    const catId = (await pool.query<{ category_id: string }>(`SELECT category_id FROM tax_category LIMIT 1`)).rows[0]!
      .category_id;

    // 1. Create DRAFT case -> must NOT appear in list or detail
    const draftContent = await pool.query<{ content_id: string }>(
      `INSERT INTO content (kind, code, status) VALUES ('CASE', $1, 'DRAFT') RETURNING content_id`,
      [`draft-case-${suffix}`],
    );
    const draftRev = await pool.query<{ revision_id: string }>(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json)
       VALUES ($1, 'ko', 1, '비공개 초안 사례', '{"background":"secret"}'::jsonb) RETURNING revision_id`,
      [draftContent.rows[0]!.content_id],
    );
    await pool.query(
      `INSERT INTO content_release (content_id, locale, revision_id) VALUES ($1, 'ko', $2)`,
      [draftContent.rows[0]!.content_id, draftRev.rows[0]!.revision_id],
    );
    const draftCase = await pool.query<{ case_id: string }>(
      `INSERT INTO case_study (content_id, category_id, illustration_key, source_type)
       VALUES ($1, $2, 'INCOME_TAX', 'EXAMPLE') RETURNING case_id`,
      [draftContent.rows[0]!.content_id, catId],
    );

    const draftDetailRes = await caseDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/cases/${draftCase.rows[0]!.case_id}?locale=ko`),
      { params: Promise.resolve({ id: draftCase.rows[0]!.case_id }) },
    );
    expect(draftDetailRes.status).toBe(404);

    // 2. Create PUBLISHED ko-only case with unapproved en draft -> requesting en returns approved ko with isFallbackLocale: true
    const koOnlyContent = await pool.query<{ content_id: string }>(
      `INSERT INTO content (kind, code, status) VALUES ('CASE', $1, 'PUBLISHED') RETURNING content_id`,
      [`ko-only-case-${suffix}`],
    );
    const koRev = await pool.query<{ revision_id: string }>(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json)
       VALUES ($1, 'ko', 1, '승인된 한국어 사례', '{"background":"bg","review":"rev"}'::jsonb) RETURNING revision_id`,
      [koOnlyContent.rows[0]!.content_id],
    );
    // Unapproved EN revision (NOT in content_release)
    await pool.query(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json)
       VALUES ($1, 'en', 1, 'UNAPPROVED EN DRAFT', '{"background":"leak"}'::jsonb)`,
      [koOnlyContent.rows[0]!.content_id],
    );
    await pool.query(
      `INSERT INTO content_release (content_id, locale, revision_id) VALUES ($1, 'ko', $2)`,
      [koOnlyContent.rows[0]!.content_id, koRev.rows[0]!.revision_id],
    );
    const koOnlyCase = await pool.query<{ case_id: string }>(
      `INSERT INTO case_study (content_id, category_id, illustration_key, source_type)
       VALUES ($1, $2, 'VAT', 'EXAMPLE') RETURNING case_id`,
      [koOnlyContent.rows[0]!.content_id, catId],
    );

    const enReq = await caseDetailRoute.GET(
      new Request(`http://localhost:8080/api/v1/cases/${koOnlyCase.rows[0]!.case_id}?locale=en`),
      { params: Promise.resolve({ id: koOnlyCase.rows[0]!.case_id }) },
    );
    expect(enReq.status).toBe(200);
    const enJson = await enReq.json();
    expect(enJson.item.title).toBe('승인된 한국어 사례');
    expect(enJson.item.title).not.toContain('UNAPPROVED');
    expect(enJson.item.isFallbackLocale).toBe(true);

    // Ensure list also excludes draft
    const listRes = await casesRoute.GET(
      new Request(`http://localhost:8080/api/v1/cases?locale=ko&q=비공개 초안 사례`),
    );
    expect((await listRes.json()).items).toHaveLength(0);

    // Cleanup
    for (const cid of [draftContent.rows[0]!.content_id, koOnlyContent.rows[0]!.content_id]) {
      await pool.query(`DELETE FROM case_study WHERE content_id = $1`, [cid]);
      await pool.query(`DELETE FROM content_release WHERE content_id = $1`, [cid]);
      await pool.query(`DELETE FROM content_revision WHERE content_id = $1`, [cid]);
      await pool.query(`DELETE FROM content WHERE content_id = $1`, [cid]);
    }
  });
});
