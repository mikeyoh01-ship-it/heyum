import { z } from 'zod';
import type { Locale } from '@/i18n/locale';
import { writeAuditLog } from '@/server/audit/audit-service';
import type { AdminContext } from '@/server/auth/guards';
import { getEnv } from '@/server/config/env';
import { assertActiveAccountantAssignment } from '@/server/consultation/admin-consultation-service';
import { safeRevalidateTag } from '@/server/consultation/consultation-service';
import { getCategoryLabel } from '@/server/content/public-read-service';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';

export const draftPublicationSchema = z.object({
  locale: z.enum(['ko', 'en']).optional().default('ko'),
  title: z.string().trim().min(2).max(200),
  summary: z.string().trim().min(2).max(500),
  questionSummary: z.string().trim().min(2).max(4000),
  answerSummary: z.string().trim().min(2).max(6000),
});

export const pubVersionSchema = z.object({
  version: z.number().int().positive(),
  locale: z.enum(['ko', 'en']).optional().default('ko'),
});

export interface PublicConsultationDetailDto {
  publicNo: string;
  categoryCode: string;
  categoryTitle: string;
  title: string;
  summary: string;
  questionSummary: string;
  answerSummary: string;
  publishedAt: string;
  locale: Locale;
  isFallbackLocale: boolean;
}

export async function getPublicConsultationByNo(
  publicNo: string,
  locale: Locale,
): Promise<PublicConsultationDetailDto | null> {
  const normNo = publicNo.trim().toUpperCase();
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
     LEFT JOIN content_release rel_req ON rel_req.content_id = c.content_id AND rel_req.locale = $2
     LEFT JOIN content_revision r_req ON r_req.revision_id = rel_req.revision_id
     LEFT JOIN content_release rel_ko ON rel_ko.content_id = c.content_id AND rel_ko.locale = 'ko'
     LEFT JOIN content_revision r_ko ON r_ko.revision_id = rel_ko.revision_id
     WHERE con.public_no = $1
       AND cp.status = 'PUBLISHED'
       AND con.visibility_request = 'PUBLIC'
       AND COALESCE(r_req.revision_id, r_ko.revision_id) IS NOT NULL
     LIMIT 1`,
    [normNo, locale],
  );

  const r = res.rows[0];
  if (!r) return null;

  return {
    publicNo: r.public_no,
    categoryCode: r.category_code,
    categoryTitle: getCategoryLabel(r.category_code, locale),
    title: r.title,
    summary: String(r.body_json.summary ?? ''),
    questionSummary: String(r.body_json.questionSummary ?? ''),
    answerSummary: String(r.body_json.answerSummary ?? ''),
    publishedAt: new Date(r.published_at).toISOString(),
    locale: r.rev_locale,
    isFallbackLocale: r.rev_locale !== locale,
  };
}

export async function listAdminPublications(params?: { status?: string; page?: number; size?: number }) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 20));
  const offset = (page - 1) * size;
  const statusFilter = params?.status?.trim().toUpperCase() || null;

  const res = await getPool().query<{
    pub_id: string;
    consult_id: string;
    public_no: string;
    category_code: string;
    status: string;
    version: number;
    latest_title: string | null;
    latest_body: Record<string, unknown> | null;
    latest_created_by: string | null;
    latest_locale: string | null;
    approved_at: Date | null;
    updated_at: Date;
  }>(
    `SELECT cp.pub_id, cp.consult_id, c.public_no, tc.code AS category_code,
            cp.status, cp.version,
            rev.title AS latest_title, rev.body_json AS latest_body,
            rev.created_by AS latest_created_by, rev.locale AS latest_locale,
            cp.approved_at, cp.updated_at
     FROM consult_publication cp
     JOIN consultation c ON c.consult_id = cp.consult_id
     JOIN tax_category tc ON tc.category_id = c.category_id
     LEFT JOIN LATERAL (
       SELECT title, body_json, created_by, locale
       FROM content_revision
       WHERE content_id = cp.content_id
       ORDER BY revision_id DESC
       LIMIT 1
     ) rev ON TRUE
     WHERE ($1::text IS NULL OR cp.status = $1)
     ORDER BY cp.updated_at DESC
     LIMIT $2 OFFSET $3`,
    [statusFilter, size, offset],
  );

  return {
    page,
    size,
    items: res.rows.map((r) => ({
      pubId: r.pub_id,
      consultId: r.consult_id,
      publicNo: r.public_no,
      categoryCode: r.category_code,
      status: r.status,
      version: r.version,
      latestTitle: r.latest_title,
      latestSummary: r.latest_body ? String(r.latest_body.summary ?? '') : null,
      latestQuestionSummary: r.latest_body ? String(r.latest_body.questionSummary ?? '') : null,
      latestAnswerSummary: r.latest_body ? String(r.latest_body.answerSummary ?? '') : null,
      latestCreatedBy: r.latest_created_by,
      latestLocale: r.latest_locale,
      approvedAt: r.approved_at ? new Date(r.approved_at).toISOString() : null,
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  };
}

export async function draftPublicationEditorial(params: {
  adminCtx: AdminContext;
  consultId: string;
  input: z.infer<typeof draftPublicationSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ pubId: string; revisionId: string; status: string; version: number }> {
  if (!/^\d+$/.test(params.consultId)) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
  }

  await assertActiveAccountantAssignment(
    params.adminCtx.staffId,
    params.consultId,
    params.requestId,
    params.adminCtx.memberId,
    params.ipHash,
  );

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{
      consult_id: string;
      public_no: string;
      member_id: string | null;
      guest_id: string | null;
      visibility_request: string;
    }>(
      `SELECT consult_id, public_no, member_id, guest_id, visibility_request
       FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const con = cRes.rows[0];
    if (!con) {
      throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
    }
    if (con.guest_id !== null || !con.member_id) {
      throw new DomainError(400, 'GUEST_PUBLICATION_FORBIDDEN', '비회원 상담은 공개 전환할 수 없습니다.');
    }
    if (con.visibility_request !== 'PUBLIC') {
      throw new DomainError(400, 'PUBLIC_CONSENT_REQUIRED', '공개 희망 요청이 없는 상담입니다.');
    }

    let pubId: string;
    let contentId: string;
    let nextVersion: number;

    const existingPub = await client.query<{
      pub_id: string;
      content_id: string;
      version: number;
    }>(
      `SELECT pub_id, content_id, version FROM consult_publication WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );

    if (existingPub.rows[0]) {
      pubId = existingPub.rows[0].pub_id;
      contentId = existingPub.rows[0].content_id;
      const upd = await client.query<{ version: number }>(
        `UPDATE consult_publication
         SET status = 'REQUESTED', version = version + 1, updated_at = NOW()
         WHERE pub_id = $1 RETURNING version`,
        [pubId],
      );
      nextVersion = upd.rows[0]!.version;
    } else {
      const contentIns = await client.query<{ content_id: string }>(
        `INSERT INTO content (kind, code, status, owner_id)
         VALUES ('PUBLIC_CONSULT', $1, 'DRAFT', $2)
         RETURNING content_id`,
        [`pub-${con.public_no.toLowerCase()}`, params.adminCtx.memberId.toString()],
      );
      contentId = contentIns.rows[0]!.content_id;

      const pubIns = await client.query<{ pub_id: string; version: number }>(
        `INSERT INTO consult_publication (consult_id, content_id, status)
         VALUES ($1, $2, 'REQUESTED')
         RETURNING pub_id, version`,
        [params.consultId, contentId],
      );
      pubId = pubIns.rows[0]!.pub_id;
      nextVersion = pubIns.rows[0]!.version;
    }

    const maxRev = await client.query<{ max_no: number }>(
      `SELECT COALESCE(MAX(rev_no), 0)::int AS max_no
       FROM content_revision WHERE content_id = $1 AND locale = $2`,
      [contentId, params.input.locale],
    );
    const revNo = (maxRev.rows[0]?.max_no ?? 0) + 1;

    const revIns = await client.query<{ revision_id: string }>(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       RETURNING revision_id`,
      [
        contentId,
        params.input.locale,
        revNo,
        params.input.title,
        JSON.stringify({
          summary: params.input.summary,
          questionSummary: params.input.questionSummary,
          answerSummary: params.input.answerSummary,
        }),
        params.adminCtx.memberId.toString(),
      ],
    );

    return {
      pubId,
      revisionId: revIns.rows[0]!.revision_id,
      status: 'REQUESTED',
      version: nextVersion,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'PUBLICATION_DRAFT_SAVED',
    targetType: 'consult_publication',
    targetId: out.pubId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return out;
}

export async function submitPublicationForReview(params: {
  adminCtx: AdminContext;
  pubId: string;
  expectedVersion: number;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ pubId: string; status: 'REVIEWING'; version: number }> {
  if (!/^\d+$/.test(params.pubId)) {
    throw new DomainError(404, 'PUBLICATION_NOT_FOUND', '공개 검수 항목을 찾을 수 없습니다.');
  }

  const out = await withTransaction(async (client) => {
    const res = await client.query<{
      pub_id: string;
      consult_id: string;
      content_id: string;
      version: number;
      status: string;
      visibility_request: string;
    }>(
      `SELECT cp.pub_id, cp.consult_id, cp.content_id, cp.version, cp.status, c.visibility_request
       FROM consult_publication cp
       JOIN consultation c ON c.consult_id = cp.consult_id
       WHERE cp.pub_id = $1 FOR UPDATE`,
      [params.pubId],
    );
    const cur = res.rows[0];
    if (!cur) {
      throw new DomainError(404, 'PUBLICATION_NOT_FOUND', '공개 검수 항목을 찾을 수 없습니다.');
    }
    if (cur.status !== 'REQUESTED') {
      throw new DomainError(
        409,
        'INVALID_PUBLICATION_STATE',
        '초안 작성(REQUESTED) 상태에서만 검수 요청할 수 있습니다.',
      );
    }
    if (cur.visibility_request !== 'PUBLIC') {
      throw new DomainError(409, 'PUBLIC_CONSENT_WITHDRAWN', '의뢰인의 공개 요청이 철회되었습니다.');
    }
    await assertActiveAccountantAssignment(
      params.adminCtx.staffId,
      cur.consult_id,
      params.requestId,
      params.adminCtx.memberId,
      params.ipHash,
    );
    if (cur.version !== params.expectedVersion) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }

    const upd = await client.query<{ version: number }>(
      `UPDATE consult_publication
       SET status = 'REVIEWING', version = version + 1, updated_at = NOW()
       WHERE pub_id = $1 AND version = $2 RETURNING version`,
      [params.pubId, params.expectedVersion],
    );
    await client.query(
      `UPDATE content SET status = 'REVIEWING', version = version + 1, updated_at = NOW()
       WHERE content_id = $1`,
      [cur.content_id],
    );

    return { pubId: params.pubId, status: 'REVIEWING' as const, version: upd.rows[0]!.version };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'PUBLICATION_SUBMITTED_FOR_REVIEW',
    targetType: 'consult_publication',
    targetId: params.pubId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return out;
}

export async function approvePublication(params: {
  adminCtx: AdminContext;
  pubId: string;
  expectedVersion: number;
  locale: 'ko' | 'en';
  requestId: string;
  ipHash?: string | null;
}): Promise<{ pubId: string; status: 'PUBLISHED'; version: number }> {
  if (!/^\d+$/.test(params.pubId)) {
    throw new DomainError(404, 'PUBLICATION_NOT_FOUND', '공개 검수 항목을 찾을 수 없습니다.');
  }

  const allowSelfApproval = getEnv().ALLOW_SELF_APPROVAL;

  const out = await withTransaction(async (client) => {
    const res = await client.query<{
      pub_id: string;
      consult_id: string;
      content_id: string;
      status: string;
      version: number;
      visibility_request: string;
    }>(
      `SELECT cp.pub_id, cp.consult_id, cp.content_id, cp.status, cp.version, c.visibility_request
       FROM consult_publication cp
       JOIN consultation c ON c.consult_id = cp.consult_id
       WHERE cp.pub_id = $1 FOR UPDATE`,
      [params.pubId],
    );
    const cur = res.rows[0];
    if (!cur) {
      throw new DomainError(404, 'PUBLICATION_NOT_FOUND', '공개 검수 항목을 찾을 수 없습니다.');
    }
    if (cur.version !== params.expectedVersion) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }
    if (cur.visibility_request !== 'PUBLIC') {
      throw new DomainError(409, 'PUBLIC_CONSENT_WITHDRAWN', '의뢰인의 공개 요청이 철회되었습니다.');
    }
    if (cur.status !== 'REVIEWING') {
      throw new DomainError(409, 'INVALID_PUBLICATION_STATE', '검수 요청 상태에서만 승인할 수 있습니다.');
    }

    const revRes = await client.query<{ revision_id: string; created_by: string | null }>(
      `SELECT revision_id, created_by
       FROM content_revision
       WHERE content_id = $1 AND locale = $2
       ORDER BY rev_no DESC LIMIT 1`,
      [cur.content_id, params.locale],
    );
    const rev = revRes.rows[0];
    if (!rev) {
      throw new DomainError(400, 'NO_REVISION_FOUND', '승인할 검수 원고가 없습니다.');
    }

    // 4-eyes enforcement
    const isSelf = rev.created_by === params.adminCtx.memberId.toString();
    if (isSelf && !allowSelfApproval) {
      throw new DomainError(
        403,
        'SELF_APPROVAL_FORBIDDEN',
        '작성자와 승인자는 서로 다른 계정이어야 합니다 (4-eyes 정책).',
      );
    }

    await client.query(
      `UPDATE content_revision
       SET reviewed_by = $1, reviewed_at = NOW()
       WHERE revision_id = $2`,
      [params.adminCtx.memberId.toString(), rev.revision_id],
    );

    await client.query(
      `INSERT INTO content_release (content_id, locale, revision_id, published_by, published_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (content_id, locale)
       DO UPDATE SET revision_id = EXCLUDED.revision_id,
                     published_by = EXCLUDED.published_by,
                     published_at = NOW()`,
      [cur.content_id, params.locale, rev.revision_id, params.adminCtx.memberId.toString()],
    );

    await client.query(
      `UPDATE content SET status = 'PUBLISHED', version = version + 1, updated_at = NOW()
       WHERE content_id = $1`,
      [cur.content_id],
    );

    const upd = await client.query<{ version: number }>(
      `UPDATE consult_publication
       SET status = 'PUBLISHED',
           approved_revision_id = $1,
           approved_by = $2,
           approved_at = NOW(),
           version = version + 1,
           updated_at = NOW()
       WHERE pub_id = $3 AND version = $4
       RETURNING version`,
      [rev.revision_id, params.adminCtx.memberId.toString(), params.pubId, params.expectedVersion],
    );

    return {
      pubId: params.pubId,
      status: 'PUBLISHED' as const,
      version: upd.rows[0]!.version,
      selfApprovalOverride: isSelf,
    };
  });

  safeRevalidateTag('public-consultations');

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'PUBLICATION_APPROVED',
    targetType: 'consult_publication',
    targetId: params.pubId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { locale: params.locale, selfApprovalOverride: out.selfApprovalOverride },
  });

  return { pubId: out.pubId, status: out.status, version: out.version };
}

export async function withdrawPublication(params: {
  adminCtx: AdminContext;
  pubId: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ pubId: string; status: 'WITHDRAWN' }> {
  if (!/^\d+$/.test(params.pubId)) {
    throw new DomainError(404, 'PUBLICATION_NOT_FOUND', '공개 검수 항목을 찾을 수 없습니다.');
  }

  await withTransaction(async (client) => {
    const res = await client.query<{ content_id: string }>(
      `UPDATE consult_publication
       SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
       WHERE pub_id = $1
       RETURNING content_id`,
      [params.pubId],
    );
    if (!res.rows[0]) {
      throw new DomainError(404, 'PUBLICATION_NOT_FOUND', '공개 검수 항목을 찾을 수 없습니다.');
    }
    await client.query(
      `UPDATE content SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
       WHERE content_id = $1`,
      [res.rows[0].content_id],
    );
  });

  safeRevalidateTag('public-consultations');

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'PUBLICATION_WITHDRAWN',
    targetType: 'consult_publication',
    targetId: params.pubId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return { pubId: params.pubId, status: 'WITHDRAWN' };
}
