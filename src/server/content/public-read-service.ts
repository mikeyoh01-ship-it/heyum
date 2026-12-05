import { getPool } from '@/server/db/client';
import type { Locale } from '@/i18n/locale';

export interface PublicCategoryDto {
  code: string;
  sortOrder: number;
  title: string;
}

export interface PublicServiceDto {
  code: string;
  categoryCode: string;
  groupCode: 'CORE' | 'INDUSTRY' | 'OTHER';
  sortOrder: number;
  title: string;
  short: string;
  summary: string;
  docs: string;
  topics: Array<{ title: string; body: string }>;
  photoId: number;
  altPhotoId: number;
  locale: Locale;
  isFallbackLocale: boolean;
}

export interface PublicGuideDto {
  code: string;
  categoryCode: string;
  title: string;
  summary: string;
  targets: string[];
  deadline: string;
  formula: string;
  deductions: string[];
  documents: string[];
  faqs: Array<[string, string]>;
  sourceUrl: string;
  effectiveDate: string | null;
  photoId: number;
  locale: Locale;
  isFallbackLocale: boolean;
}

export interface PublicCaseDto {
  id: string;
  code: string;
  categoryCode: string;
  categoryTitle: string;
  illustrationKey: string;
  displayOrder: number;
  featured: boolean;
  sourceType: 'EXAMPLE' | 'CONSULTATION';
  title: string;
  background: string;
  review: string;
  effectiveDate: string | null;
  locale: Locale;
  isFallbackLocale: boolean;
}

export interface PublicScheduleDto {
  id: string;
  categoryCode: string;
  categoryTitle: string;
  startDate: string | null;
  dueDate: string;
  title: string;
  target: string;
  note: string;
  sourceUrl: string;
  locale: Locale;
  isFallbackLocale: boolean;
}

export interface PublicConsultationSummaryDto {
  publicNo: string;
  categoryCode: string;
  title: string;
  summary: string;
  publishedAt: string;
  locale: Locale;
  isFallbackLocale: boolean;
}

export interface ActivePolicyDto {
  kind: string;
  locale: Locale;
  version: string;
  body: string;
  effectiveAt: string;
  isFallbackLocale: boolean;
}

const CATEGORY_LABELS: Record<string, { ko: string; en: string }> = {
  INCOME_TAX: { ko: '종합소득세', en: 'Individual income tax' },
  VAT: { ko: '부가가치세', en: 'Value-added tax (VAT)' },
  CORPORATE_TAX: { ko: '법인세', en: 'Corporate income tax' },
  CAPITAL_GAINS: { ko: '양도소득세', en: 'Capital gains tax' },
  INHERITANCE_GIFT: { ko: '상속·증여세', en: 'Inheritance and gift tax' },
  BUSINESS_TAX: { ko: '사업자 세무', en: 'Business tax management' },
  YEAR_END: { ko: '연말정산', en: 'Year-end tax settlement' },
  OTHER_TAX: { ko: '기타 세무', en: 'Other tax matters' },
};

export function getCategoryLabel(code: string, locale: Locale): string {
  return CATEGORY_LABELS[code]?.[locale] ?? code;
}

export async function listPublicCategories(locale: Locale): Promise<PublicCategoryDto[]> {
  const res = await getPool().query<{ code: string; sort_order: number }>(
    `SELECT code, sort_order FROM tax_category ORDER BY sort_order ASC`,
  );
  return res.rows.map((r) => ({
    code: r.code,
    sortOrder: r.sort_order,
    title: getCategoryLabel(r.code, locale),
  }));
}

export async function listPublicServices(locale: Locale): Promise<PublicServiceDto[]> {
  const res = await getPool().query<{
    service_code: string;
    category_code: string;
    group_code: 'CORE' | 'INDUSTRY' | 'OTHER';
    sort_order: number;
    rev_locale: Locale;
    title: string;
    body_json: Record<string, unknown>;
  }>(
    `SELECT s.code AS service_code, tc.code AS category_code, s.group_code, s.sort_order,
            COALESCE(r_req.locale, r_ko.locale) AS rev_locale,
            COALESCE(r_req.title, r_ko.title) AS title,
            COALESCE(r_req.body_json, r_ko.body_json) AS body_json
     FROM service s
     JOIN tax_category tc ON tc.category_id = s.category_id
     JOIN content c ON c.code = 'service-' || s.code AND c.kind = 'SERVICE' AND c.status = 'PUBLISHED'
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $1
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     WHERE s.active = TRUE AND COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
     ORDER BY s.sort_order ASC`,
    [locale],
  );

  return res.rows.map((r) => {
    const b = r.body_json;
    return {
      code: r.service_code,
      categoryCode: r.category_code,
      groupCode: r.group_code,
      sortOrder: r.sort_order,
      title: r.title,
      short: String(b.short ?? ''),
      summary: String(b.summary ?? ''),
      docs: String(b.docs ?? ''),
      topics: Array.isArray(b.topics) ? (b.topics as Array<{ title: string; body: string }>) : [],
      photoId: Number(b.photoId ?? 8292887),
      altPhotoId: Number(b.altPhotoId ?? 7289719),
      locale: r.rev_locale,
      isFallbackLocale: r.rev_locale !== locale,
    };
  });
}

export async function getPublicService(code: string, locale: Locale): Promise<PublicServiceDto | null> {
  const all = await listPublicServices(locale);
  return all.find((s) => s.code === code) ?? null;
}

export async function listPublicGuides(locale: Locale): Promise<PublicGuideDto[]> {
  const res = await getPool().query<{
    category_code: string;
    rev_locale: Locale;
    title: string;
    body_json: Record<string, unknown>;
    source_url: string | null;
    effective_date: string | null;
  }>(
    `SELECT tc.code AS category_code,
            COALESCE(r_req.locale, r_ko.locale) AS rev_locale,
            COALESCE(r_req.title, r_ko.title) AS title,
            COALESCE(r_req.body_json, r_ko.body_json) AS body_json,
            COALESCE(r_req.source_url, r_ko.source_url) AS source_url,
            TO_CHAR(COALESCE(r_req.effective_date, r_ko.effective_date), 'YYYY-MM-DD') AS effective_date
     FROM tax_category tc
     JOIN content c ON c.code = 'guide-' || LOWER(tc.code) AND c.kind = 'GUIDE' AND c.status = 'PUBLISHED'
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $1
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     WHERE COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
     ORDER BY tc.sort_order ASC`,
    [locale],
  );

  return res.rows.map((r) => {
    const b = r.body_json;
    return {
      code: r.category_code.toLowerCase(),
      categoryCode: r.category_code,
      title: r.title,
      summary: String(b.summary ?? ''),
      targets: Array.isArray(b.targets) ? (b.targets as string[]) : [],
      deadline: String(b.deadline ?? ''),
      formula: String(b.formula ?? ''),
      deductions: Array.isArray(b.deductions) ? (b.deductions as string[]) : [],
      documents: Array.isArray(b.documents) ? (b.documents as string[]) : [],
      faqs: Array.isArray(b.faqs) ? (b.faqs as Array<[string, string]>) : [],
      sourceUrl: r.source_url ?? 'https://www.nts.go.kr/',
      effectiveDate: r.effective_date,
      photoId: Number(b.photoId ?? 8296970),
      locale: r.rev_locale,
      isFallbackLocale: r.rev_locale !== locale,
    };
  });
}

export async function getPublicGuide(code: string, locale: Locale): Promise<PublicGuideDto | null> {
  const norm = code.trim().toLowerCase();
  const all = await listPublicGuides(locale);
  return all.find((g) => g.code === norm || g.categoryCode.toLowerCase() === norm) ?? null;
}

export async function listPublicCases(params: {
  locale: Locale;
  category?: string;
  q?: string;
  page?: number;
  size?: number;
}): Promise<{ items: PublicCaseDto[]; total: number; page: number; size: number }> {
  const page = Math.max(1, params.page ?? 1);
  const size = Math.min(50, Math.max(1, params.size ?? 20));
  const category = params.category?.trim().toUpperCase() || null;
  const q = params.q?.trim() || null;

  const res = await getPool().query<{
    case_id: string;
    code: string;
    category_code: string;
    illustration_key: string;
    display_order: number;
    featured_yn: boolean;
    source_type: 'EXAMPLE' | 'CONSULTATION';
    rev_locale: Locale;
    title: string;
    body_json: Record<string, unknown>;
    effective_date: string | null;
    search_text: string;
  }>(
    `SELECT cs.case_id, c.code, tc.code AS category_code, cs.illustration_key,
            cs.display_order, cs.featured_yn, cs.source_type,
            COALESCE(r_req.locale, r_ko.locale) AS rev_locale,
            COALESCE(r_req.title, r_ko.title) AS title,
            COALESCE(r_req.body_json, r_ko.body_json) AS body_json,
            TO_CHAR(COALESCE(r_req.effective_date, r_ko.effective_date), 'YYYY-MM-DD') AS effective_date,
            CONCAT_WS(' ',
              COALESCE(r_ko.title, ''), COALESCE(r_ko.body_json->>'background', ''), COALESCE(r_ko.body_json->>'review', ''),
              COALESCE(r_en.title, ''), COALESCE(r_en.body_json->>'background', ''), COALESCE(r_en.body_json->>'review', '')
            ) AS search_text
     FROM case_study cs
     JOIN content c ON c.content_id = cs.content_id AND c.kind = 'CASE' AND c.status = 'PUBLISHED'
     JOIN tax_category tc ON tc.category_id = cs.category_id
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $1
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     LEFT JOIN content_release rel_en ON rel_en.content_id = c.content_id AND rel_en.locale = 'en'
     LEFT JOIN content_revision r_en ON r_en.revision_id = rel_en.revision_id
     WHERE COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
       AND ($2::text IS NULL OR tc.code = $2)
     ORDER BY cs.display_order ASC, cs.case_id ASC`,
    [params.locale, category],
  );

  let filtered = res.rows;
  if (q) {
    const qLower = q.toLowerCase();
    filtered = filtered.filter((r) => {
      const catKo = getCategoryLabel(r.category_code, 'ko').toLowerCase();
      const catEn = getCategoryLabel(r.category_code, 'en').toLowerCase();
      return (
        r.search_text.toLowerCase().includes(qLower) ||
        catKo.includes(qLower) ||
        catEn.includes(qLower)
      );
    });
  }

  const total = filtered.length;
  const sliced = filtered.slice((page - 1) * size, page * size);

  return {
    total,
    page,
    size,
    items: sliced.map((r) => ({
      id: r.case_id,
      code: r.code,
      categoryCode: r.category_code,
      categoryTitle: getCategoryLabel(r.category_code, params.locale),
      illustrationKey: r.illustration_key,
      displayOrder: r.display_order,
      featured: r.featured_yn,
      sourceType: r.source_type,
      title: r.title,
      background: String(r.body_json.background ?? ''),
      review: String(r.body_json.review ?? ''),
      effectiveDate: r.effective_date,
      locale: r.rev_locale,
      isFallbackLocale: r.rev_locale !== params.locale,
    })),
  };
}

export async function getPublicCase(id: string, locale: Locale): Promise<PublicCaseDto | null> {
  if (!/^\d+$/.test(id)) return null;
  const res = await getPool().query<{
    case_id: string;
    code: string;
    category_code: string;
    illustration_key: string;
    display_order: number;
    featured_yn: boolean;
    source_type: 'EXAMPLE' | 'CONSULTATION';
    rev_locale: Locale;
    title: string;
    body_json: Record<string, unknown>;
    effective_date: string | null;
  }>(
    `SELECT cs.case_id, c.code, tc.code AS category_code, cs.illustration_key,
            cs.display_order, cs.featured_yn, cs.source_type,
            COALESCE(r_req.locale, r_ko.locale) AS rev_locale,
            COALESCE(r_req.title, r_ko.title) AS title,
            COALESCE(r_req.body_json, r_ko.body_json) AS body_json,
            TO_CHAR(COALESCE(r_req.effective_date, r_ko.effective_date), 'YYYY-MM-DD') AS effective_date
     FROM case_study cs
     JOIN content c ON c.content_id = cs.content_id AND c.kind = 'CASE' AND c.status = 'PUBLISHED'
     JOIN tax_category tc ON tc.category_id = cs.category_id
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $1
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     WHERE cs.case_id = $2 AND COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
     LIMIT 1`,
    [locale, id],
  );

  const r = res.rows[0];
  if (!r) return null;

  return {
    id: r.case_id,
    code: r.code,
    categoryCode: r.category_code,
    categoryTitle: getCategoryLabel(r.category_code, locale),
    illustrationKey: r.illustration_key,
    displayOrder: r.display_order,
    featured: r.featured_yn,
    sourceType: r.source_type,
    title: r.title,
    background: String(r.body_json.background ?? ''),
    review: String(r.body_json.review ?? ''),
    effectiveDate: r.effective_date,
    locale: r.rev_locale,
    isFallbackLocale: r.rev_locale !== locale,
  };
}

export async function listPublicSchedules(locale: Locale): Promise<PublicScheduleDto[]> {
  const res = await getPool().query<{
    schedule_id: string;
    category_code: string;
    start_date: string | null;
    due_date: string;
    source_url: string;
    rev_locale: Locale;
    title: string;
    body_json: Record<string, unknown>;
  }>(
    `SELECT ts.schedule_id, tc.code AS category_code,
            TO_CHAR(ts.start_date, 'YYYY-MM-DD') AS start_date,
            TO_CHAR(ts.due_date, 'YYYY-MM-DD') AS due_date,
            ts.source_url,
            COALESCE(r_req.locale, r_ko.locale) AS rev_locale,
            COALESCE(r_req.title, r_ko.title) AS title,
            COALESCE(r_req.body_json, r_ko.body_json) AS body_json
     FROM tax_schedule ts
     JOIN tax_category tc ON tc.category_id = ts.category_id
     JOIN content c ON c.content_id = ts.content_id AND c.kind = 'SCHEDULE' AND c.status = 'PUBLISHED'
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $1
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     WHERE COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
     ORDER BY ts.due_date ASC`,
    [locale],
  );

  return res.rows.map((r) => ({
    id: r.schedule_id,
    categoryCode: r.category_code,
    categoryTitle: getCategoryLabel(r.category_code, locale),
    startDate: r.start_date,
    dueDate: r.due_date,
    title: r.title,
    target: String(r.body_json.target ?? ''),
    note: String(r.body_json.note ?? ''),
    sourceUrl: r.source_url,
    locale: r.rev_locale,
    isFallbackLocale: r.rev_locale !== locale,
  }));
}

export async function listPublicConsultations(
  locale: Locale,
  limit = 20,
): Promise<PublicConsultationSummaryDto[]> {
  const capped = Math.min(50, Math.max(1, limit));
  const res = await getPool().query<{
    public_no: string;
    category_code: string;
    rev_locale: Locale;
    title: string;
    body_json: Record<string, unknown>;
    published_at: Date;
  }>(
    `SELECT con.public_no, tc.code AS category_code,
            COALESCE(r_req.locale, r_ko.locale) AS rev_locale,
            COALESCE(r_req.title, r_ko.title) AS title,
            COALESCE(r_req.body_json, r_ko.body_json) AS body_json,
            COALESCE(rel_req.published_at, rel_ko.published_at) AS published_at
     FROM consult_publication cp
     JOIN consultation con ON con.consult_id = cp.consult_id
     JOIN tax_category tc ON tc.category_id = con.category_id
     JOIN content c ON c.content_id = cp.content_id AND c.kind = 'PUBLIC_CONSULT' AND c.status = 'PUBLISHED'
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $1
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     WHERE cp.status = 'PUBLISHED' AND COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
     ORDER BY COALESCE(rel_req.published_at, rel_ko.published_at) DESC
     LIMIT $2`,
    [locale, capped],
  );

  return res.rows.map((r) => ({
    publicNo: r.public_no,
    categoryCode: r.category_code,
    title: r.title,
    summary: String(r.body_json.summary ?? ''),
    publishedAt: new Date(r.published_at).toISOString(),
    locale: r.rev_locale,
    isFallbackLocale: r.rev_locale !== locale,
  }));
}

export async function getActivePolicy(
  kind: string,
  locale: Locale,
): Promise<ActivePolicyDto | null> {
  const normKind = kind.trim().toUpperCase();
  const res = await getPool().query<{
    kind: string;
    locale: Locale;
    version: string;
    body: string;
    effective_at: Date;
  }>(
    `SELECT kind, locale, version, body, effective_at
     FROM policy_version
     WHERE kind = $1 AND status = 'ACTIVE' AND locale IN ($2, 'ko')
     ORDER BY CASE WHEN locale = $2 THEN 0 ELSE 1 END, effective_at DESC
     LIMIT 1`,
    [normKind, locale],
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    kind: r.kind,
    locale: r.locale,
    version: r.version,
    body: r.body,
    effectiveAt: new Date(r.effective_at).toISOString(),
    isFallbackLocale: r.locale !== locale,
  };
}
