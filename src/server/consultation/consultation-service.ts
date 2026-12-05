import crypto from 'node:crypto';
import { revalidateTag } from 'next/cache';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { writeAuditLog } from '@/server/audit/audit-service';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';
import { assertStatusTransition, type ConsultStatus } from '@/server/consultation/state-machine';

export const MAX_FILES_PER_MESSAGE = 5;
export const MAX_BYTES_PER_CONSULTATION = 50 * 1024 * 1024;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

export function normalizeIdempotencyKey(raw?: string | null): string | null {
  const trimmed = raw?.trim() || null;
  if (trimmed && trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new DomainError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      `Idempotency-Key는 최대 ${MAX_IDEMPOTENCY_KEY_LENGTH}자까지 허용됩니다.`,
    );
  }
  return trimmed;
}

export function safeRevalidateTag(tag: string): void {
  try {
    revalidateTag(tag, 'max');
  } catch {
    // Outside Next.js request context (e.g., Vitest integration tests)
  }
}

const PUBLIC_NO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generatePublicNo(now = new Date()): string {
  const year = now.getUTCFullYear();
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += PUBLIC_NO_ALPHABET[bytes[i]! % PUBLIC_NO_ALPHABET.length];
  }
  return `HY-${year}-${suffix}`;
}

export const createMemberConsultationSchema = z.object({
  categoryCode: z.string().trim().min(1).max(40),
  serviceCode: z.string().trim().min(1).max(40).optional().nullable(),
  applicantType: z.enum(['INDIVIDUAL', 'SOLE_PROPRIETOR', 'CORPORATION', 'OTHER']),
  subject: z.string().trim().min(1, '상담 제목을 입력해 주세요.').max(120, '제목은 120자 이하로 입력해 주세요.'),
  body: z.string().trim().min(1, '상담 내용을 입력해 주세요.').max(5000, '내용은 5000자 이하로 입력해 주세요.'),
  visibilityRequest: z.enum(['PRIVATE', 'PUBLIC']).optional().default('PRIVATE'),
  caseConsent: z.boolean().optional().default(false),
  agreePrivacy: z.literal(true, {
    errorMap: () => ({ message: '개인정보 수집·이용에 동의해 주세요.' }),
  }),
  fileIds: z.array(z.string().regex(/^\d+$/)).max(MAX_FILES_PER_MESSAGE).optional().default([]),
});

export const followUpMessageSchema = z.object({
  body: z.string().trim().min(1, '내용을 입력해 주세요.').max(5000, '내용은 5000자 이하로 입력해 주세요.'),
  fileIds: z.array(z.string().regex(/^\d+$/)).max(MAX_FILES_PER_MESSAGE).optional().default([]),
});

export const withdrawConsentSchema = z.object({
  purpose: z.enum(['PUBLIC_VISIBILITY', 'CASE_CONSENT', 'ALL']),
});

export async function findActivePolicyId(
  client: PoolClient,
  kind: 'TERMS' | 'MEMBER_PRIVACY' | 'GUEST_PRIVACY' | 'CASE_CONSENT',
  locale: 'ko' | 'en',
): Promise<string> {
  const res = await client.query<{ policy_id: string }>(
    `SELECT policy_id
     FROM policy_version
     WHERE kind = $1 AND status = 'ACTIVE' AND locale IN ($2, 'ko')
     ORDER BY CASE WHEN locale = $2 THEN 0 ELSE 1 END, effective_at DESC
     LIMIT 1`,
    [kind, locale],
  );
  if (!res.rows[0]) {
    throw new DomainError(500, 'POLICY_NOT_CONFIGURED', `활성화된 약관(${kind})이 없습니다.`);
  }
  return res.rows[0].policy_id;
}

export async function attachVerifiedFilesToMessage(
  client: PoolClient,
  params: {
    consultId: string;
    messageId: string;
    fileIds: string[];
    ownerType: 'MEMBER' | 'GUEST' | 'STAFF';
    memberId?: bigint | null;
    guestId?: bigint | null;
  },
): Promise<void> {
  const uniqueIds = [...new Set(params.fileIds)];
  if (uniqueIds.length === 0) return;
  if (uniqueIds.length > MAX_FILES_PER_MESSAGE) {
    throw new DomainError(
      400,
      'FILE_COUNT_EXCEEDED',
      `메시지당 첨부파일은 최대 ${MAX_FILES_PER_MESSAGE}개까지 가능합니다.`,
    );
  }

  const existingBytesRes = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(fa.bytes), 0)::text AS total
     FROM message_file mf
     JOIN consult_message cm ON cm.message_id = mf.message_id
     JOIN file_asset fa ON fa.file_id = mf.file_id
     WHERE cm.consult_id = $1 AND fa.deleted_at IS NULL`,
    [params.consultId],
  );
  let totalBytes = Number(existingBytesRes.rows[0]?.total ?? '0');

  for (const fileId of uniqueIds) {
    const fRes = await client.query<{
      file_id: string;
      bytes: string;
      scan_status: string;
      uploaded_by_member_id: string | null;
      uploaded_by_guest_id: string | null;
      deleted_at: Date | null;
    }>(
      `SELECT file_id, bytes, scan_status, uploaded_by_member_id, uploaded_by_guest_id, deleted_at
       FROM file_asset WHERE file_id = $1 FOR UPDATE`,
      [fileId],
    );
    const f = fRes.rows[0];
    if (!f || f.deleted_at) {
      throw new DomainError(404, 'FILE_NOT_FOUND', '첨부파일을 찾을 수 없습니다.');
    }
    if (params.ownerType === 'MEMBER' && f.uploaded_by_member_id !== params.memberId?.toString()) {
      throw new DomainError(403, 'FORBIDDEN', '본인이 업로드한 파일만 첨부할 수 있습니다.');
    }
    if (params.ownerType === 'GUEST' && f.uploaded_by_guest_id !== params.guestId?.toString()) {
      throw new DomainError(403, 'FORBIDDEN', '본인이 업로드한 파일만 첨부할 수 있습니다.');
    }
    if (f.scan_status !== 'CLEAN') {
      throw new DomainError(409, 'FILE_NOT_CLEAN', '보안 검사를 통과한 파일만 첨부할 수 있습니다.');
    }
    const attachedElsewhere = await client.query(
      `SELECT 1
       FROM message_file mf
       JOIN consult_message cm ON cm.message_id = mf.message_id
       WHERE mf.file_id = $1 AND cm.consult_id <> $2
       LIMIT 1`,
      [fileId, params.consultId],
    );
    if (attachedElsewhere.rows.length > 0) {
      throw new DomainError(
        409,
        'FILE_ALREADY_ATTACHED',
        '이미 다른 상담에 첨부된 파일은 재사용할 수 없습니다.',
      );
    }
    totalBytes += Number(f.bytes);
    if (totalBytes > MAX_BYTES_PER_CONSULTATION) {
      throw new DomainError(
        400,
        'CONSULTATION_FILE_LIMIT_EXCEEDED',
        '상담당 첨부파일 총 용량은 50MB를 초과할 수 없습니다.',
      );
    }

    await client.query(
      `INSERT INTO message_file (message_id, file_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [params.messageId, fileId],
    );
  }
}

export async function createMemberConsultation(params: {
  memberId: bigint;
  locale: 'ko' | 'en';
  input: z.infer<typeof createMemberConsultationSchema>;
  idempotencyKey?: string | null;
  requestId: string;
  ipHash?: string | null;
}): Promise<{
  consultId: string;
  publicNo: string;
  status: ConsultStatus;
  idempotentReplay: boolean;
}> {
  const idemKey = normalizeIdempotencyKey(params.idempotencyKey);

  let result: {
    consultId: string;
    publicNo: string;
    status: ConsultStatus;
    idempotentReplay: boolean;
  };
  try {
    result = await withTransaction(async (client) => {
    if (idemKey) {
      const existing = await client.query<{
        consult_id: string;
        public_no: string;
        status: ConsultStatus;
        member_id: string | null;
      }>(
        `SELECT consult_id, public_no, status, member_id
         FROM consultation
         WHERE idempotency_key = $1
         LIMIT 1`,
        [idemKey],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].member_id !== params.memberId.toString()) {
          throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
        }
        return {
          consultId: existing.rows[0].consult_id,
          publicNo: existing.rows[0].public_no,
          status: existing.rows[0].status,
          idempotentReplay: true,
        };
      }
    }

    const catRes = await client.query<{ category_id: string; code: string }>(
      `SELECT category_id, code FROM tax_category WHERE code = $1 LIMIT 1`,
      [params.input.categoryCode.toUpperCase()],
    );
    if (!catRes.rows[0]) {
      throw new DomainError(400, 'INVALID_CATEGORY', '유효하지 않은 세목 분야입니다.');
    }

    let serviceId: string | null = null;
    if (params.input.serviceCode) {
      const svcRes = await client.query<{ service_id: string }>(
        `SELECT service_id FROM service WHERE code = $1 AND active = TRUE LIMIT 1`,
        [params.input.serviceCode],
      );
      if (!svcRes.rows[0]) {
        throw new DomainError(400, 'INVALID_SERVICE', '유효하지 않은 세무 서비스입니다.');
      }
      serviceId = svcRes.rows[0].service_id;
    }

    const privacyPolicyId = await findActivePolicyId(client, 'MEMBER_PRIVACY', params.locale);
    const casePolicyId = params.input.caseConsent
      ? await findActivePolicyId(client, 'CASE_CONSENT', params.locale)
      : null;

    const publicNo = generatePublicNo();

    const ins = await client.query<{ consult_id: string; public_no: string; status: ConsultStatus }>(
      `INSERT INTO consultation (
         public_no, member_id, category_id, service_id, applicant_type,
         subject, status, visibility_request, idempotency_key
       ) VALUES ($1, $2, $3, $4, $5, $6, 'RECEIVED', $7, $8)
       RETURNING consult_id, public_no, status`,
      [
        publicNo,
        params.memberId.toString(),
        catRes.rows[0].category_id,
        serviceId,
        params.input.applicantType,
        params.input.subject,
        params.input.visibilityRequest,
        idemKey,
      ],
    );
    const consultId = ins.rows[0]!.consult_id;

    const msgIns = await client.query<{ message_id: string }>(
      `INSERT INTO consult_message (consult_id, author_id, body, type)
       VALUES ($1, $2, $3, 'QUESTION')
       RETURNING message_id`,
      [consultId, params.memberId.toString(), params.input.body],
    );

    if (params.input.fileIds.length > 0) {
      await attachVerifiedFilesToMessage(client, {
        consultId,
        messageId: msgIns.rows[0]!.message_id,
        fileIds: params.input.fileIds,
        ownerType: 'MEMBER',
        memberId: params.memberId,
      });
    }

    await client.query(
      `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
       VALUES ($1, $2, NULL, 'RECEIVED', 'MEMBER_SUBMITTED')`,
      [consultId, params.memberId.toString()],
    );

    await client.query(
      `INSERT INTO consent_record (member_id, consult_id, policy_id, purpose, granted)
       VALUES ($1, $2, $3, 'MEMBER_PRIVACY', TRUE)`,
      [params.memberId.toString(), consultId, privacyPolicyId],
    );

    if (params.input.caseConsent && casePolicyId) {
      await client.query(
        `INSERT INTO consent_record (member_id, consult_id, policy_id, purpose, granted)
         VALUES ($1, $2, $3, 'CASE_CONSENT', TRUE)`,
        [params.memberId.toString(), consultId, casePolicyId],
      );
    }

    await client.query(
      `INSERT INTO notification_outbox (member_id, event_type, payload_json, dedupe_key)
       VALUES ($1, 'CONSULTATION_RECEIVED', $2::jsonb, $3)`,
      [
        params.memberId.toString(),
        JSON.stringify({
          publicNo,
          status: 'RECEIVED',
          categoryCode: catRes.rows[0].code,
        }),
        `consult-received:${publicNo}`,
      ],
    );

      return {
        consultId,
        publicNo,
        status: 'RECEIVED' as ConsultStatus,
        idempotentReplay: false,
      };
    });
  } catch (err) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === '23505' && idemKey) {
      const existing = await getPool().query<{
        consult_id: string;
        public_no: string;
        status: ConsultStatus;
        member_id: string | null;
      }>(
        `SELECT consult_id, public_no, status, member_id
         FROM consultation WHERE idempotency_key = $1 LIMIT 1`,
        [idemKey],
      );
      if (existing.rows[0] && existing.rows[0].member_id === params.memberId.toString()) {
        return {
          consultId: existing.rows[0].consult_id,
          publicNo: existing.rows[0].public_no,
          status: existing.rows[0].status,
          idempotentReplay: true,
        };
      }
      throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
    }
    throw err;
  }

  if (!result.idempotentReplay) {
    await writeAuditLog({
      actorType: 'MEMBER',
      actorId: params.memberId,
      action: 'CONSULTATION_CREATED',
      targetType: 'consultation',
      targetId: result.consultId,
      result: 'SUCCESS',
      requestId: params.requestId,
      ipHash: params.ipHash,
      metadata: { publicNo: result.publicNo, visibilityRequest: params.input.visibilityRequest },
    });
  }

  return result;
}

export interface MemberConsultationSummaryDto {
  consultId: string;
  publicNo: string;
  categoryCode: string;
  serviceCode: string | null;
  applicantType: string;
  subject: string;
  status: ConsultStatus;
  visibilityRequest: 'PRIVATE' | 'PUBLIC';
  publicationStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function listMemberConsultations(
  memberId: bigint,
  params?: { page?: number; size?: number; status?: string },
): Promise<{ items: MemberConsultationSummaryDto[]; total: number; page: number; size: number }> {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 20));
  const offset = (page - 1) * size;
  const statusFilter = params?.status?.trim().toUpperCase() || null;

  const countRes = await getPool().query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt
     FROM consultation
     WHERE member_id = $1 AND ($2::text IS NULL OR status = $2)`,
    [memberId.toString(), statusFilter],
  );
  const total = Number(countRes.rows[0]?.cnt ?? '0');

  const res = await getPool().query<{
    consult_id: string;
    public_no: string;
    category_code: string;
    service_code: string | null;
    applicant_type: string;
    subject: string;
    status: ConsultStatus;
    visibility_request: 'PRIVATE' | 'PUBLIC';
    pub_status: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT c.consult_id, c.public_no, tc.code AS category_code, s.code AS service_code,
            c.applicant_type, c.subject, c.status, c.visibility_request,
            cp.status AS pub_status, c.created_at, c.updated_at
     FROM consultation c
     JOIN tax_category tc ON tc.category_id = c.category_id
     LEFT JOIN service s ON s.service_id = c.service_id
     LEFT JOIN consult_publication cp ON cp.consult_id = c.consult_id
     WHERE c.member_id = $1 AND ($2::text IS NULL OR c.status = $2)
     ORDER BY c.created_at DESC
     LIMIT $3 OFFSET $4`,
    [memberId.toString(), statusFilter, size, offset],
  );

  return {
    total,
    page,
    size,
    items: res.rows.map((r) => ({
      consultId: r.consult_id,
      publicNo: r.public_no,
      categoryCode: r.category_code,
      serviceCode: r.service_code,
      applicantType: r.applicant_type,
      subject: r.subject,
      status: r.status,
      visibilityRequest: r.visibility_request,
      publicationStatus: r.pub_status,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  };
}

export interface ConsultationMessageDto {
  messageId: string;
  type: 'QUESTION' | 'FOLLOW_UP' | 'ANSWER_PUBLISHED' | 'INFO_REQUEST' | 'SYSTEM';
  body: string;
  publishedAt: string | null;
  createdAt: string;
  files: Array<{
    fileId: string;
    originalName: string;
    mime: string;
    bytes: number;
    scanStatus: string;
  }>;
}

export interface MemberConsultationDetailDto extends MemberConsultationSummaryDto {
  version: number;
  caseConsentGranted: boolean;
  messages: ConsultationMessageDto[];
}

export async function assertMemberOwnsConsultation(
  memberId: bigint,
  consultId: string,
  requestId: string,
  ipHash?: string | null,
): Promise<{
  consult_id: string;
  public_no: string;
  member_id: string | null;
  status: ConsultStatus;
  version: number;
  category_code: string;
  service_code: string | null;
  applicant_type: string;
  subject: string;
  visibility_request: 'PRIVATE' | 'PUBLIC';
  pub_status: string | null;
  created_at: Date;
  updated_at: Date;
}> {
  if (!/^\d+$/.test(consultId)) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담 내역을 찾을 수 없습니다.');
  }

  const res = await getPool().query<{
    consult_id: string;
    public_no: string;
    member_id: string | null;
    status: ConsultStatus;
    version: number;
    category_code: string;
    service_code: string | null;
    applicant_type: string;
    subject: string;
    visibility_request: 'PRIVATE' | 'PUBLIC';
    pub_status: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT c.consult_id, c.public_no, c.member_id, c.status, c.version,
            tc.code AS category_code, s.code AS service_code,
            c.applicant_type, c.subject, c.visibility_request,
            cp.status AS pub_status, c.created_at, c.updated_at
     FROM consultation c
     JOIN tax_category tc ON tc.category_id = c.category_id
     LEFT JOIN service s ON s.service_id = c.service_id
     LEFT JOIN consult_publication cp ON cp.consult_id = c.consult_id
     WHERE c.consult_id = $1
     LIMIT 1`,
    [consultId],
  );

  const row = res.rows[0];
  if (!row) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담 내역을 찾을 수 없습니다.');
  }

  if (row.member_id !== memberId.toString()) {
    await writeAuditLog({
      actorType: 'MEMBER',
      actorId: memberId,
      action: 'CONSULTATION_IDOR_DENIED',
      targetType: 'consultation',
      targetId: consultId,
      result: 'DENY',
      requestId,
      ipHash,
    });
    throw new DomainError(403, 'FORBIDDEN', '접근 권한이 없는 상담입니다.');
  }

  return row;
}

export async function loadClientVisibleMessages(consultId: string): Promise<ConsultationMessageDto[]> {
  const msgRes = await getPool().query<{
    message_id: string;
    type: 'QUESTION' | 'FOLLOW_UP' | 'ANSWER_PUBLISHED' | 'INFO_REQUEST' | 'SYSTEM';
    body: string | null;
    published_at: Date | null;
    created_at: Date;
  }>(
    `SELECT message_id, type, body, published_at, created_at
     FROM consult_message
     WHERE consult_id = $1 AND type <> 'ANSWER_DRAFT'
     ORDER BY created_at ASC, message_id ASC`,
    [consultId],
  );

  const fileRes = await getPool().query<{
    message_id: string;
    file_id: string;
    original_name: string;
    mime: string;
    bytes: string;
    scan_status: string;
  }>(
    `SELECT mf.message_id, fa.file_id, fa.original_name, fa.mime, fa.bytes::text AS bytes, fa.scan_status
     FROM message_file mf
     JOIN consult_message cm ON cm.message_id = mf.message_id
     JOIN file_asset fa ON fa.file_id = mf.file_id
     WHERE cm.consult_id = $1 AND cm.type <> 'ANSWER_DRAFT' AND fa.deleted_at IS NULL
     ORDER BY fa.file_id ASC`,
    [consultId],
  );

  const filesByMsg = new Map<string, ConsultationMessageDto['files']>();
  for (const f of fileRes.rows) {
    const arr = filesByMsg.get(f.message_id) ?? [];
    arr.push({
      fileId: f.file_id,
      originalName: f.original_name,
      mime: f.mime,
      bytes: Number(f.bytes),
      scanStatus: f.scan_status,
    });
    filesByMsg.set(f.message_id, arr);
  }

  return msgRes.rows.map((m) => ({
    messageId: m.message_id,
    type: m.type,
    body: m.body ?? '',
    publishedAt: m.published_at ? new Date(m.published_at).toISOString() : null,
    createdAt: new Date(m.created_at).toISOString(),
    files: filesByMsg.get(m.message_id) ?? [],
  }));
}

export async function getMemberConsultationDetail(
  memberId: bigint,
  consultId: string,
  requestId: string,
  ipHash?: string | null,
): Promise<MemberConsultationDetailDto> {
  const row = await assertMemberOwnsConsultation(memberId, consultId, requestId, ipHash);
  const messages = await loadClientVisibleMessages(row.consult_id);

  const consentRes = await getPool().query<{ granted: boolean }>(
    `SELECT granted FROM consent_record
     WHERE consult_id = $1 AND purpose = 'CASE_CONSENT'
     ORDER BY recorded_at DESC, consent_id DESC
     LIMIT 1`,
    [row.consult_id],
  );

  return {
    consultId: row.consult_id,
    publicNo: row.public_no,
    categoryCode: row.category_code,
    serviceCode: row.service_code,
    applicantType: row.applicant_type,
    subject: row.subject,
    status: row.status,
    visibilityRequest: row.visibility_request,
    publicationStatus: row.pub_status,
    version: row.version,
    caseConsentGranted: Boolean(consentRes.rows[0]?.granted),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    messages,
  };
}

export async function addMemberFollowUp(params: {
  memberId: bigint;
  consultId: string;
  body: string;
  fileIds?: string[];
  idempotencyKey?: string | null;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ messageId: string; status: ConsultStatus; idempotentReplay: boolean }> {
  await assertMemberOwnsConsultation(params.memberId, params.consultId, params.requestId, params.ipHash);
  const idemKey = normalizeIdempotencyKey(params.idempotencyKey);

  try {
    return await withTransaction(async (client) => {
    if (idemKey) {
      const existing = await client.query<{
        message_id: string;
        consult_id: string;
        author_id: string | null;
      }>(
        `SELECT message_id, consult_id, author_id
         FROM consult_message WHERE idempotency_key = $1 LIMIT 1`,
        [idemKey],
      );
      if (existing.rows[0]) {
        if (
          existing.rows[0].consult_id !== params.consultId ||
          existing.rows[0].author_id !== params.memberId.toString()
        ) {
          throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
        }
        const curStatus = await client.query<{ status: ConsultStatus }>(
          `SELECT status FROM consultation WHERE consult_id = $1`,
          [params.consultId],
        );
        return {
          messageId: existing.rows[0].message_id,
          status: curStatus.rows[0]!.status,
          idempotentReplay: true,
        };
      }
    }

    const cRes = await client.query<{ status: ConsultStatus; member_id: string | null }>(
      `SELECT status, member_id FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const cur = cRes.rows[0];
    if (!cur || cur.member_id !== params.memberId.toString()) {
      throw new DomainError(403, 'FORBIDDEN', '접근 권한이 없는 상담입니다.');
    }

    if (cur.status === 'CLOSED' || cur.status === 'CANCELLED') {
      throw new DomainError(
        409,
        'CONSULTATION_CLOSED',
        '종료되거나 취소된 상담에는 추가 문의를 등록할 수 없습니다.',
      );
    }

    const msgIns = await client.query<{ message_id: string }>(
      `INSERT INTO consult_message (consult_id, author_id, body, type, idempotency_key)
       VALUES ($1, $2, $3, 'FOLLOW_UP', $4)
       RETURNING message_id`,
      [params.consultId, params.memberId.toString(), params.body, idemKey],
    );

    if (params.fileIds && params.fileIds.length > 0) {
      await attachVerifiedFilesToMessage(client, {
        consultId: params.consultId,
        messageId: msgIns.rows[0]!.message_id,
        fileIds: params.fileIds,
        ownerType: 'MEMBER',
        memberId: params.memberId,
      });
    }

    let nextStatus: ConsultStatus = cur.status;
    if (cur.status === 'NEED_INFO' || cur.status === 'ANSWERED') {
      assertStatusTransition(cur.status, 'IN_REVIEW', 'MEMBER');
      nextStatus = 'IN_REVIEW';
      await client.query(
        `UPDATE consultation SET status = 'IN_REVIEW', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1`,
        [params.consultId],
      );
      await client.query(
        `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
         VALUES ($1, $2, $3, 'IN_REVIEW', 'MEMBER_FOLLOW_UP')`,
        [params.consultId, params.memberId.toString(), cur.status],
      );
    } else {
      await client.query(`UPDATE consultation SET updated_at = NOW() WHERE consult_id = $1`, [
        params.consultId,
      ]);
    }

      return {
        messageId: msgIns.rows[0]!.message_id,
        status: nextStatus,
        idempotentReplay: false,
      };
    });
  } catch (err) {
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === '23505' && idemKey) {
      const existing = await getPool().query<{
        message_id: string;
        consult_id: string;
        author_id: string | null;
      }>(
        `SELECT message_id, consult_id, author_id
         FROM consult_message WHERE idempotency_key = $1 LIMIT 1`,
        [idemKey],
      );
      if (
        existing.rows[0] &&
        existing.rows[0].consult_id === params.consultId &&
        existing.rows[0].author_id === params.memberId.toString()
      ) {
        const curStatus = await getPool().query<{ status: ConsultStatus }>(
          `SELECT status FROM consultation WHERE consult_id = $1`,
          [params.consultId],
        );
        return {
          messageId: existing.rows[0].message_id,
          status: curStatus.rows[0]!.status,
          idempotentReplay: true,
        };
      }
      throw new DomainError(409, 'IDEMPOTENCY_CONFLICT', '이미 사용된 요청 키입니다.');
    }
    throw err;
  }
}

export async function transitionMemberOwnConsultation(params: {
  memberId: bigint;
  consultId: string;
  targetStatus: 'CANCELLED' | 'CLOSED';
  reason?: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ consultId: string; status: ConsultStatus }> {
  await assertMemberOwnsConsultation(params.memberId, params.consultId, params.requestId, params.ipHash);

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{ status: ConsultStatus; member_id: string | null }>(
      `SELECT status, member_id FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const cur = cRes.rows[0];
    if (!cur || cur.member_id !== params.memberId.toString()) {
      throw new DomainError(403, 'FORBIDDEN', '접근 권한이 없는 상담입니다.');
    }

    assertStatusTransition(cur.status, params.targetStatus, 'MEMBER');

    if (params.targetStatus === 'CLOSED') {
      await client.query(
        `UPDATE consultation
         SET status = 'CLOSED', version = version + 1, closed_at = NOW(), updated_at = NOW()
         WHERE consult_id = $1`,
        [params.consultId],
      );
    } else {
      await client.query(
        `UPDATE consultation
         SET status = 'CANCELLED', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1`,
        [params.consultId],
      );
    }

    await client.query(
      `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        params.consultId,
        params.memberId.toString(),
        cur.status,
        params.targetStatus,
        params.reason ?? (params.targetStatus === 'CANCELLED' ? 'MEMBER_CANCELLED' : 'MEMBER_CLOSED'),
      ],
    );

    return { consultId: params.consultId, status: params.targetStatus };
  });

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: params.memberId,
    action: `CONSULTATION_${params.targetStatus}`,
    targetType: 'consultation',
    targetId: params.consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return out;
}

export async function withdrawMemberConsultationConsent(params: {
  memberId: bigint;
  locale: 'ko' | 'en';
  consultId: string;
  purpose: 'PUBLIC_VISIBILITY' | 'CASE_CONSENT' | 'ALL';
  requestId: string;
  ipHash?: string | null;
}): Promise<{ withdrawnPurposes: string[] }> {
  await assertMemberOwnsConsultation(params.memberId, params.consultId, params.requestId, params.ipHash);

  const withdrawnPurposes: string[] = [];

  await withTransaction(async (client) => {
    // Lock consultation row to serialize cleanly with publication approval / case publishing
    await client.query(`SELECT consult_id FROM consultation WHERE consult_id = $1 FOR UPDATE`, [
      params.consultId,
    ]);
    const withdrawPublic = params.purpose === 'PUBLIC_VISIBILITY' || params.purpose === 'ALL';
    const withdrawCase = params.purpose === 'CASE_CONSENT' || params.purpose === 'ALL';

    if (withdrawPublic) {
      const privacyPolicyId = await findActivePolicyId(client, 'MEMBER_PRIVACY', params.locale);
      await client.query(
        `INSERT INTO consent_record (member_id, consult_id, policy_id, purpose, granted)
         VALUES ($1, $2, $3, 'PUBLIC_VISIBILITY', FALSE)`,
        [params.memberId.toString(), params.consultId, privacyPolicyId],
      );
      await client.query(
        `UPDATE consultation
         SET visibility_request = 'PRIVATE', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1`,
        [params.consultId],
      );
      const pubRes = await client.query<{ content_id: string }>(
        `UPDATE consult_publication
         SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
         WHERE consult_id = $1
         RETURNING content_id`,
        [params.consultId],
      );
      for (const p of pubRes.rows) {
        await client.query(
          `UPDATE content SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
           WHERE content_id = $1`,
          [p.content_id],
        );
      }
      withdrawnPurposes.push('PUBLIC_VISIBILITY');
    }

    if (withdrawCase) {
      const casePolicyId = await findActivePolicyId(client, 'CASE_CONSENT', params.locale);
      await client.query(
        `INSERT INTO consent_record (member_id, consult_id, policy_id, purpose, granted)
         VALUES ($1, $2, $3, 'CASE_CONSENT', FALSE)`,
        [params.memberId.toString(), params.consultId, casePolicyId],
      );
      const caseRes = await client.query<{ content_id: string }>(
        `SELECT content_id FROM case_study WHERE consult_id = $1`,
        [params.consultId],
      );
      for (const cs of caseRes.rows) {
        await client.query(
          `UPDATE content SET status = 'WITHDRAWN', version = version + 1, updated_at = NOW()
           WHERE content_id = $1`,
          [cs.content_id],
        );
      }
      withdrawnPurposes.push('CASE_CONSENT');
    }
  });

  safeRevalidateTag('public-consultations');
  safeRevalidateTag('cases');

  await writeAuditLog({
    actorType: 'MEMBER',
    actorId: params.memberId,
    action: 'CONSENT_WITHDRAWN',
    targetType: 'consultation',
    targetId: params.consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { withdrawnPurposes },
  });

  return { withdrawnPurposes };
}
