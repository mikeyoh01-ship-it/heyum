import { z } from 'zod';
import { writeAuditLog } from '@/server/audit/audit-service';
import type { AdminContext } from '@/server/auth/guards';
import { getEnv } from '@/server/config/env';
import { safeRevalidateTag } from '@/server/consultation/consultation-service';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';

export const createContentSchema = z.object({
  kind: z.enum(['GUIDE', 'SERVICE', 'FAQ', 'ABOUT', 'SCHEDULE']),
  code: z.string().trim().min(2).max(100).regex(/^[a-z0-9_-]+$/),
  locale: z.enum(['ko', 'en']).optional().default('ko'),
  title: z.string().trim().min(2).max(255),
  bodyJson: z.record(z.string(), z.unknown()),
  sourceUrl: z.string().trim().url().optional().nullable(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

export const addRevisionSchema = z.object({
  locale: z.enum(['ko', 'en']),
  title: z.string().trim().min(2).max(255),
  bodyJson: z.record(z.string(), z.unknown()),
  sourceUrl: z.string().trim().url().optional().nullable(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

export const publishContentSchema = z.object({
  locale: z.enum(['ko', 'en']),
  revisionId: z.string().regex(/^\d+$/).optional(),
});

export const createPolicySchema = z.object({
  kind: z.enum(['TERMS', 'MEMBER_PRIVACY', 'GUEST_PRIVACY', 'CASE_CONSENT']),
  locale: z.enum(['ko', 'en']).optional().default('ko'),
  version: z.string().trim().min(1).max(40),
  body: z.string().trim().min(10).max(50000),
  effectiveAt: z.string().datetime().optional(),
  activate: z.boolean().optional().default(true),
});

export async function listAdminContents(params?: { kind?: string; page?: number; size?: number }) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 30));
  const offset = (page - 1) * size;
  const kindFilter = params?.kind?.trim().toUpperCase() || null;

  const res = await getPool().query<{
    content_id: string;
    kind: string;
    code: string;
    status: string;
    version: number;
    ko_title: string | null;
    en_title: string | null;
    updated_at: Date;
  }>(
    `SELECT c.content_id, c.kind, c.code, c.status, c.version,
            (SELECT title FROM content_revision WHERE content_id = c.content_id AND locale = 'ko' ORDER BY rev_no DESC LIMIT 1) AS ko_title,
            (SELECT title FROM content_revision WHERE content_id = c.content_id AND locale = 'en' ORDER BY rev_no DESC LIMIT 1) AS en_title,
            c.updated_at
     FROM content c
     WHERE c.kind IN ('GUIDE', 'SERVICE', 'FAQ', 'ABOUT', 'SCHEDULE')
       AND ($1::text IS NULL OR c.kind = $1)
     ORDER BY c.kind ASC, c.code ASC
     LIMIT $2 OFFSET $3`,
    [kindFilter, size, offset],
  );

  return {
    page,
    size,
    items: res.rows.map((r) => ({
      contentId: r.content_id,
      kind: r.kind,
      code: r.code,
      status: r.status,
      version: r.version,
      koTitle: r.ko_title,
      enTitle: r.en_title,
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  };
}

export async function createAdminContent(params: {
  adminCtx: AdminContext;
  input: z.infer<typeof createContentSchema>;
  requestId: string;
  ipHash?: string | null;
}) {
  const out = await withTransaction(async (client) => {
    const cIns = await client.query<{ content_id: string }>(
      `INSERT INTO content (kind, code, status, owner_id)
       VALUES ($1, $2, 'DRAFT', $3) RETURNING content_id`,
      [params.input.kind, params.input.code, params.adminCtx.memberId.toString()],
    );
    const contentId = cIns.rows[0]!.content_id;

    const revIns = await client.query<{ revision_id: string }>(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json, source_url, effective_date, created_by)
       VALUES ($1, $2, 1, $3, $4::jsonb, $5, $6, $7) RETURNING revision_id`,
      [
        contentId,
        params.input.locale,
        params.input.title,
        JSON.stringify(params.input.bodyJson),
        params.input.sourceUrl ?? null,
        params.input.effectiveDate ?? null,
        params.adminCtx.memberId.toString(),
      ],
    );

    return { contentId, revisionId: revIns.rows[0]!.revision_id };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CMS_CONTENT_CREATED',
    targetType: 'content',
    targetId: out.contentId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return out;
}

export async function addContentRevision(params: {
  adminCtx: AdminContext;
  contentId: string;
  input: z.infer<typeof addRevisionSchema>;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.contentId)) {
    throw new DomainError(404, 'CONTENT_NOT_FOUND', '콘텐츠를 찾을 수 없습니다.');
  }

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{ kind: string }>(
      `SELECT kind FROM content WHERE content_id = $1 FOR UPDATE`,
      [params.contentId],
    );
    if (!cRes.rows[0] || ['PUBLIC_CONSULT', 'CASE'].includes(cRes.rows[0].kind)) {
      throw new DomainError(404, 'CONTENT_NOT_FOUND', '편집 가능한 CMS 콘텐츠가 아닙니다.');
    }

    const maxRev = await client.query<{ max_no: number }>(
      `SELECT COALESCE(MAX(rev_no), 0)::int AS max_no
       FROM content_revision WHERE content_id = $1 AND locale = $2`,
      [params.contentId, params.input.locale],
    );
    const nextRevNo = (maxRev.rows[0]?.max_no ?? 0) + 1;

    const revIns = await client.query<{ revision_id: string }>(
      `INSERT INTO content_revision (content_id, locale, rev_no, title, body_json, source_url, effective_date, created_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) RETURNING revision_id`,
      [
        params.contentId,
        params.input.locale,
        nextRevNo,
        params.input.title,
        JSON.stringify(params.input.bodyJson),
        params.input.sourceUrl ?? null,
        params.input.effectiveDate ?? null,
        params.adminCtx.memberId.toString(),
      ],
    );

    await client.query(`UPDATE content SET version = version + 1, updated_at = NOW() WHERE content_id = $1`, [
      params.contentId,
    ]);

    return {
      contentId: params.contentId,
      revisionId: revIns.rows[0]!.revision_id,
      revNo: nextRevNo,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CMS_REVISION_CREATED',
    targetType: 'content',
    targetId: params.contentId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { locale: params.input.locale, revNo: out.revNo },
  });

  return out;
}

export async function publishContentRevision(params: {
  adminCtx: AdminContext;
  contentId: string;
  locale: 'ko' | 'en';
  revisionId?: string;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.contentId)) {
    throw new DomainError(404, 'CONTENT_NOT_FOUND', '콘텐츠를 찾을 수 없습니다.');
  }
  const allowSelfApproval = getEnv().ALLOW_SELF_APPROVAL;

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{ kind: string }>(
      `SELECT kind FROM content WHERE content_id = $1 FOR UPDATE`,
      [params.contentId],
    );
    if (!cRes.rows[0] || ['PUBLIC_CONSULT', 'CASE'].includes(cRes.rows[0].kind)) {
      throw new DomainError(
        403,
        'CMS_PUBLISH_FORBIDDEN',
        '공개 상담 및 상담사례는 전용 검수·승인 API를 통해서만 게시할 수 있습니다.',
      );
    }

    const revRes = params.revisionId
      ? await client.query<{ revision_id: string; created_by: string | null }>(
          `SELECT revision_id, created_by FROM content_revision
           WHERE revision_id = $1 AND content_id = $2 AND locale = $3 LIMIT 1`,
          [params.revisionId, params.contentId, params.locale],
        )
      : await client.query<{ revision_id: string; created_by: string | null }>(
          `SELECT revision_id, created_by FROM content_revision
           WHERE content_id = $1 AND locale = $2 ORDER BY rev_no DESC LIMIT 1`,
          [params.contentId, params.locale],
        );

    const rev = revRes.rows[0];
    if (!rev) {
      throw new DomainError(404, 'REVISION_NOT_FOUND', '게시할 원고 버전을 찾을 수 없습니다.');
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
      [params.contentId, params.locale, rev.revision_id, params.adminCtx.memberId.toString()],
    );

    await client.query(
      `UPDATE content SET status = 'PUBLISHED', version = version + 1, updated_at = NOW()
       WHERE content_id = $1`,
      [params.contentId],
    );

    return {
      contentId: params.contentId,
      locale: params.locale,
      revisionId: rev.revision_id,
      selfApprovalOverride: isSelf,
    };
  });

  safeRevalidateTag('guides');
  safeRevalidateTag('services');
  safeRevalidateTag('schedules');

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CMS_CONTENT_PUBLISHED',
    targetType: 'content',
    targetId: params.contentId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: {
      locale: params.locale,
      revisionId: out.revisionId,
      selfApprovalOverride: out.selfApprovalOverride,
    },
  });

  return { contentId: out.contentId, locale: out.locale, revisionId: out.revisionId };
}

export async function createAdminPolicy(params: {
  adminCtx: AdminContext;
  input: z.infer<typeof createPolicySchema>;
  requestId: string;
  ipHash?: string | null;
}) {
  const out = await withTransaction(async (client) => {
    if (params.input.activate) {
      await client.query(
        `UPDATE policy_version SET status = 'RETIRED'
         WHERE kind = $1 AND locale = $2 AND status = 'ACTIVE'`,
        [params.input.kind, params.input.locale],
      );
    }

    const ins = await client.query<{ policy_id: string; status: string }>(
      `INSERT INTO policy_version (kind, locale, version, body, effective_at, status)
       VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), $6)
       RETURNING policy_id, status`,
      [
        params.input.kind,
        params.input.locale,
        params.input.version,
        params.input.body,
        params.input.effectiveAt ?? null,
        params.input.activate ? 'ACTIVE' : 'DRAFT',
      ],
    );

    return {
      policyId: ins.rows[0]!.policy_id,
      kind: params.input.kind,
      locale: params.input.locale,
      version: params.input.version,
      status: ins.rows[0]!.status,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'POLICY_VERSION_CREATED',
    targetType: 'policy_version',
    targetId: out.policyId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { kind: out.kind, version: out.version, status: out.status },
  });

  return out;
}
