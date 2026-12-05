import crypto from 'node:crypto';
import { z } from 'zod';
import { writeAuditLog } from '@/server/audit/audit-service';
import type { AdminContext } from '@/server/auth/guards';
import { getEnv } from '@/server/config/env';
import { assertActiveAccountantAssignment } from '@/server/consultation/admin-consultation-service';
import { safeRevalidateTag } from '@/server/consultation/consultation-service';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';

export const ALLOWED_ILLUSTRATION_KEYS = [
  'INCOME_TAX',
  'VAT',
  'CORPORATE_TAX',
  'CAPITAL_GAINS',
  'INHERITANCE_GIFT',
  'BUSINESS_TAX',
  'YEAR_END',
  'OTHER_TAX',
] as const;

export const createAdminCaseSchema = z
  .object({
    sourceType: z.enum(['EXAMPLE', 'CONSULTATION']),
    consultId: z.string().regex(/^\d+$/).optional().nullable(),
    categoryCode: z.enum(ALLOWED_ILLUSTRATION_KEYS),
    illustrationKey: z.enum(ALLOWED_ILLUSTRATION_KEYS),
    displayOrder: z.number().int().min(0).max(9999).optional().default(0),
    featured: z.boolean().optional().default(false),
    locale: z.enum(['ko', 'en']).optional().default('ko'),
    title: z.string().trim().min(2).max(200),
    background: z.string().trim().min(2).max(4000),
    review: z.string().trim().min(2).max(6000),
  })
  .superRefine((data, ctx) => {
    if (data.sourceType === 'CONSULTATION' && !data.consultId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['consultId'],
        message: '상담 기반 사례는 대상 상담 ID가 필요합니다.',
      });
    }
  });

export const updateAdminCaseSchema = z.object({
  locale: z.enum(['ko', 'en']).optional().default('ko'),
  title: z.string().trim().min(2).max(200),
  background: z.string().trim().min(2).max(4000),
  review: z.string().trim().min(2).max(6000),
  displayOrder: z.number().int().min(0).max(9999).optional(),
  featured: z.boolean().optional(),
  version: z.number().int().positive(),
});

export const caseVersionSchema = z.object({
  version: z.number().int().positive(),
  locale: z.enum(['ko', 'en']).optional().default('ko'),
});

export async function listAdminCases(params?: { status?: string; page?: number; size?: number }) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 20));
  const offset = (page - 1) * size;
  const statusFilter = params?.status?.trim().toUpperCase() || null;

  const res = await getPool().query<{
    case_id: string;
    content_id: string;
    code: string;
    category_code: string;
    illustration_key: string;
    source_type: 'EXAMPLE' | 'CONSULTATION';
    status: string;
    version: number;
    display_order: number;
    featured_yn: boolean;
    latest_title: string | null;
    latest_created_by: string | null;
    updated_at: Date;
  }>(
    `SELECT cs.case_id, c.content_id, c.code, tc.code AS category_code, cs.illustration_key,
            cs.source_type, c.status, c.version, cs.display_order, cs.featured_yn,
            rev.title AS latest_title, rev.created_by AS latest_created_by, c.updated_at
     FROM case_study cs
     JOIN content c ON c.content_id = cs.content_id
     JOIN tax_category tc ON tc.category_id = cs.category_id
     LEFT JOIN LATERAL (
       SELECT title, created_by FROM content_revision
       WHERE content_id = c.content_id
       ORDER BY revision_id DESC LIMIT 1
     ) rev ON TRUE
     WHERE ($1::text IS NULL OR c.status = $1)
     ORDER BY cs.display_order ASC, cs.case_id DESC
     LIMIT $2 OFFSET $3`,
    [statusFilter, size, offset],
  );

  return {
    page,
    size,
    items: res.rows.map((r) => ({
      caseId: r.case_id,
      contentId: r.content_id,
      code: r.code,
      categoryCode: r.category_code,
      illustrationKey: r.illustration_key,
      sourceType: r.source_type,
      status: r.status,
      version: r.version,
      displayOrder: r.display_order,
      featured: r.featured_yn,
      latestTitle: r.latest_title,
      latestCreatedBy: r.latest_created_by,
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  };
}

export async function createAdminCase(params: {
  adminCtx: AdminContext;
  input: z.infer<typeof createAdminCaseSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ caseId: string; contentId: string; status: 'DRAFT'; version: number }> {
  const roles = new Set(params.adminCtx.roles);

  if (params.input.sourceType === 'CONSULTATION') {
    if (!roles.has('TAX_ACCOUNTANT')) {
      throw new DomainError(403, 'FORBIDDEN', '상담 기반 사례 초안은 배정된 담당 세무사만 작성할 수 있습니다.');
    }
    await assertActiveAccountantAssignment(
      params.adminCtx.staffId,
      params.input.consultId!,
      params.requestId,
      params.adminCtx.memberId,
      params.ipHash,
    );
  } else if (!roles.has('CONTENT_EDITOR') && !roles.has('TAX_ACCOUNTANT')) {
    throw new DomainError(403, 'FORBIDDEN', '사례 작성 권한이 없습니다.');
  }

  const out = await withTransaction(async (client) => {
    const catRes = await client.query<{ category_id: string }>(
      `SELECT category_id FROM tax_category WHERE code = $1 LIMIT 1`,
      [params.input.categoryCode],
    );
    if (!catRes.rows[0]) {
      throw new DomainError(400, 'INVALID_CATEGORY', '유효하지 않은 세목 분야입니다.');
    }

    let consentId: string | null = null;
    let consultId: string | null = null;

    if (params.input.sourceType === 'CONSULTATION') {
      consultId = params.input.consultId!;
      const cRes = await client.query<{ member_id: string | null; guest_id: string | null; status: string }>(
        `SELECT member_id, guest_id, status FROM consultation WHERE consult_id = $1 FOR UPDATE`,
        [consultId],
      );
      const con = cRes.rows[0];
      if (!con) {
        throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
      }
      if (con.guest_id !== null || !con.member_id) {
        throw new DomainError(400, 'GUEST_CASE_FORBIDDEN', '비회원 상담은 사례로 전환할 수 없습니다.');
      }
      if (!['ANSWERED', 'CLOSED'].includes(con.status)) {
        throw new DomainError(409, 'CONSULTATION_NOT_ANSWERED', '답변 완료된 상담만 사례로 전환할 수 있습니다.');
      }

      const consentRes = await client.query<{ consent_id: string; granted: boolean }>(
        `SELECT consent_id, granted FROM consent_record
         WHERE consult_id = $1 AND purpose = 'CASE_CONSENT'
         ORDER BY recorded_at DESC, consent_id DESC
         LIMIT 1`,
        [consultId],
      );
      if (!consentRes.rows[0] || !consentRes.rows[0].granted) {
        throw new DomainError(
          403,
          'CASE_CONSENT_REQUIRED',
          '의뢰인의 익명화 사례 활용 동의(CASE_CONSENT)가 없습니다.',
        );
      }
      consentId = consentRes.rows[0].consent_id;
    }

    const code = `case-${params.input.categoryCode.toLowerCase()}-${crypto.randomBytes(4).toString('hex')}`;
    const contentIns = await client.query<{ content_id: string; version: number }>(
      `INSERT INTO content (kind, code, status, owner_id)
       VALUES ('CASE', $1, 'DRAFT', $2)
       RETURNING content_id, version`,
      [code, params.adminCtx.memberId.toString()],
    );
    const contentId = contentIns.rows[0]!.content_id;

    await client.query(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json, effective_date, created_by)
       VALUES ($1, $2, 1, $3, $4::jsonb, CURRENT_DATE, $5)`,
      [
        contentId,
        params.input.locale,
        params.input.title,
        JSON.stringify({
          background: params.input.background,
          review: params.input.review,
        }),
        params.adminCtx.memberId.toString(),
      ],
    );

    const caseIns = await client.query<{ case_id: string }>(
      `INSERT INTO case_study (
         consult_id, content_id, consent_id, category_id, illustration_key,
         display_order, featured_yn, source_type
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING case_id`,
      [
        consultId,
        contentId,
        consentId,
        catRes.rows[0].category_id,
        params.input.illustrationKey,
        params.input.displayOrder,
        params.input.featured,
        params.input.sourceType,
      ],
    );

    return {
      caseId: caseIns.rows[0]!.case_id,
      contentId,
      status: 'DRAFT' as const,
      version: contentIns.rows[0]!.version,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CASE_DRAFT_CREATED',
    targetType: 'case_study',
    targetId: out.caseId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { sourceType: params.input.sourceType },
  });

  return out;
}

export async function updateAdminCase(params: {
  adminCtx: AdminContext;
  caseId: string;
  input: z.infer<typeof updateAdminCaseSchema>;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.caseId)) {
    throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
  }

  return withTransaction(async (client) => {
    const csRes = await client.query<{
      case_id: string;
      content_id: string;
      consult_id: string | null;
      source_type: string;
      status: string;
      version: number;
    }>(
      `SELECT cs.case_id, cs.content_id, cs.consult_id, cs.source_type, c.status, c.version
       FROM case_study cs
       JOIN content c ON c.content_id = cs.content_id
       WHERE cs.case_id = $1 FOR UPDATE`,
      [params.caseId],
    );
    const cur = csRes.rows[0];
    if (!cur) {
      throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
    }
    if (cur.source_type === 'CONSULTATION') {
      if (!params.adminCtx.roles.includes('TAX_ACCOUNTANT') || !cur.consult_id) {
        throw new DomainError(
          403,
          'FORBIDDEN',
          '상담 기반 사례는 배정된 담당 세무사만 수정할 수 있습니다.',
        );
      }
      await assertActiveAccountantAssignment(
        params.adminCtx.staffId,
        cur.consult_id,
        params.requestId,
        params.adminCtx.memberId,
        params.ipHash,
      );
    }
    if (cur.status === 'WITHDRAWN') {
      throw new DomainError(409, 'CASE_WITHDRAWN', '철회된 사례는 수정할 수 없습니다.');
    }
    if (cur.version !== params.input.version) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }

    const maxRev = await client.query<{ max_no: number }>(
      `SELECT COALESCE(MAX(rev_no), 0)::int AS max_no
       FROM content_revision WHERE content_id = $1 AND locale = $2`,
      [cur.content_id, params.input.locale],
    );
    await client.query(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json, effective_date, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, CURRENT_DATE, $6)`,
      [
        cur.content_id,
        params.input.locale,
        (maxRev.rows[0]?.max_no ?? 0) + 1,
        params.input.title,
        JSON.stringify({ background: params.input.background, review: params.input.review }),
        params.adminCtx.memberId.toString(),
      ],
    );

    if (params.input.displayOrder !== undefined || params.input.featured !== undefined) {
      await client.query(
        `UPDATE case_study
         SET display_order = COALESCE($1, display_order),
             featured_yn = COALESCE($2, featured_yn),
             updated_at = NOW()
         WHERE case_id = $3`,
        [params.input.displayOrder ?? null, params.input.featured ?? null, params.caseId],
      );
    }

    const upd = await client.query<{ version: number }>(
      `UPDATE content SET version = version + 1, updated_at = NOW()
       WHERE content_id = $1 AND version = $2 RETURNING version`,
      [cur.content_id, params.input.version],
    );

    return { caseId: params.caseId, version: upd.rows[0]!.version };
  });
}

export async function submitCaseForReview(params: {
  adminCtx: AdminContext;
  caseId: string;
  expectedVersion: number;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.caseId)) {
    throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
  }

  return withTransaction(async (client) => {
    const res = await client.query<{
      content_id: string;
      consult_id: string | null;
      source_type: string;
      status: string;
      version: number;
    }>(
      `SELECT cs.content_id, cs.consult_id, cs.source_type, c.status, c.version
       FROM case_study cs
       JOIN content c ON c.content_id = cs.content_id
       WHERE cs.case_id = $1 FOR UPDATE`,
      [params.caseId],
    );
    const cur = res.rows[0];
    if (!cur) throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
    if (cur.status !== 'DRAFT') {
      throw new DomainError(409, 'INVALID_CASE_STATE', '초안(DRAFT) 상태의 사례만 검수 요청할 수 있습니다.');
    }
    if (cur.source_type === 'CONSULTATION') {
      if (!params.adminCtx.roles.includes('TAX_ACCOUNTANT') || !cur.consult_id) {
        throw new DomainError(403, 'FORBIDDEN', '상담 기반 사례는 배정된 담당 세무사만 검수 요청할 수 있습니다.');
      }
      await assertActiveAccountantAssignment(
        params.adminCtx.staffId,
        cur.consult_id,
        params.requestId,
        params.adminCtx.memberId,
        params.ipHash,
      );
      const consentRes = await client.query<{ granted: boolean }>(
        `SELECT granted FROM consent_record
         WHERE consult_id = $1 AND purpose = 'CASE_CONSENT'
         ORDER BY recorded_at DESC, consent_id DESC LIMIT 1`,
        [cur.consult_id],
      );
      if (!consentRes.rows[0]?.granted) {
        throw new DomainError(409, 'CASE_CONSENT_WITHDRAWN', '의뢰인의 사례 활용 동의가 철회되었습니다.');
      }
    }
    if (cur.version !== params.expectedVersion) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }

    const upd = await client.query<{ version: number }>(
      `UPDATE content SET status = 'REVIEWING', version = version + 1, updated_at = NOW()
       WHERE content_id = $1 AND version = $2 RETURNING version`,
      [cur.content_id, params.expectedVersion],
    );
    return { caseId: params.caseId, status: 'REVIEWING' as const, version: upd.rows[0]!.version };
  });
}

export async function publishAdminCase(params: {
  adminCtx: AdminContext;
  caseId: string;
  expectedVersion: number;
  locale: 'ko' | 'en';
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.caseId)) {
    throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
  }
  const allowSelfApproval = getEnv().ALLOW_SELF_APPROVAL;

  const out = await withTransaction(async (client) => {
    const res = await client.query<{
      content_id: string;
      consult_id: string | null;
      source_type: string;
      status: string;
      version: number;
    }>(
      `SELECT cs.content_id, cs.consult_id, cs.source_type, c.status, c.version
       FROM case_study cs
       JOIN content c ON c.content_id = cs.content_id
       WHERE cs.case_id = $1 FOR UPDATE`,
      [params.caseId],
    );
    const cur = res.rows[0];
    if (!cur) throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
    if (cur.version !== params.expectedVersion) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }
    if (cur.status !== 'REVIEWING') {
      throw new DomainError(409, 'INVALID_CASE_STATE', '검수 요청 상태의 사례만 게시할 수 있습니다.');
    }

    if (cur.source_type === 'CONSULTATION' && cur.consult_id) {
      // Lock consultation row to serialize cleanly with member consent withdrawal
      await client.query(`SELECT consult_id FROM consultation WHERE consult_id = $1 FOR UPDATE`, [
        cur.consult_id,
      ]);
      const consentRes = await client.query<{ granted: boolean }>(
        `SELECT granted FROM consent_record
         WHERE consult_id = $1 AND purpose = 'CASE_CONSENT'
         ORDER BY recorded_at DESC, consent_id DESC LIMIT 1`,
        [cur.consult_id],
      );
      if (!consentRes.rows[0]?.granted) {
        throw new DomainError(409, 'CASE_CONSENT_WITHDRAWN', '의뢰인의 사례 활용 동의가 철회되었습니다.');
      }
    }

    const revRes = await client.query<{ revision_id: string; created_by: string | null }>(
      `SELECT revision_id, created_by FROM content_revision
       WHERE content_id = $1 AND locale = $2
       ORDER BY rev_no DESC LIMIT 1`,
      [cur.content_id, params.locale],
    );
    const rev = revRes.rows[0];
    if (!rev) {
      throw new DomainError(400, 'NO_REVISION_FOUND', '게시할 원고 버전이 없습니다.');
    }

    const isSelf = rev.created_by === params.adminCtx.memberId.toString();
    if (isSelf && !allowSelfApproval) {
      throw new DomainError(
        403,
        'SELF_APPROVAL_FORBIDDEN',
        '작성자와 승인자는 서로 다른 계정이어야 합니다 (4-eyes 정책).',
      );
    }

    await client.query(
      `UPDATE content_revision SET reviewed_by = $1, reviewed_at = NOW() WHERE revision_id = $2`,
      [params.adminCtx.memberId.toString(), rev.revision_id],
    );

    await client.query(
      `INSERT INTO content_release (content_id, locale, revision_id, published_by, published_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (content_id, locale)
       DO UPDATE SET revision_id = EXCLUDED.revision_id, published_by = EXCLUDED.published_by, published_at = NOW()`,
      [cur.content_id, params.locale, rev.revision_id, params.adminCtx.memberId.toString()],
    );

    const upd = await client.query<{ version: number }>(
      `UPDATE content SET status = 'PUBLISHED', version = version + 1, updated_at = NOW()
       WHERE content_id = $1 AND version = $2 RETURNING version`,
      [cur.content_id, params.expectedVersion],
    );

    return {
      caseId: params.caseId,
      status: 'PUBLISHED' as const,
      version: upd.rows[0]!.version,
      selfApprovalOverride: isSelf,
    };
  });

  safeRevalidateTag('cases');

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CASE_PUBLISHED',
    targetType: 'case_study',
    targetId: params.caseId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { locale: params.locale, selfApprovalOverride: out.selfApprovalOverride },
  });

  return { caseId: out.caseId, status: out.status, version: out.version };
}

export async function withdrawAdminCase(params: {
  adminCtx: AdminContext;
  caseId: string;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.caseId)) {
    throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
  }

  await withTransaction(async (client) => {
    const res = await client.query<{ content_id: string }>(
      `SELECT content_id FROM case_study WHERE case_id = $1 FOR UPDATE`,
      [params.caseId],
    );
    if (!res.rows[0]) throw new DomainError(404, 'CASE_NOT_FOUND', '상담사례를 찾을 수 없습니다.');
    await client.query(
      `UPDATE content SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
       WHERE content_id = $1`,
      [res.rows[0].content_id],
    );
  });

  safeRevalidateTag('cases');

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CASE_WITHDRAWN',
    targetType: 'case_study',
    targetId: params.caseId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return { caseId: params.caseId, status: 'WITHDRAWN' as const };
}
