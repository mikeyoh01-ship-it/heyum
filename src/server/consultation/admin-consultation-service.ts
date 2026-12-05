import { z } from 'zod';
import { writeAuditLog } from '@/server/audit/audit-service';
import type { AdminContext } from '@/server/auth/guards';
import { getEnv } from '@/server/config/env';
import { assertStatusTransition, type ConsultStatus } from '@/server/consultation/state-machine';
import { getPool, withTransaction } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';
import { revokeAllMemberSessions } from '@/server/security/session';

export const assignConsultationSchema = z.object({
  staffId: z.string().regex(/^\d+$/),
  version: z.number().int().positive(),
});

export const adminAnswerSchema = z.object({
  mode: z.enum(['DRAFT', 'PUBLISH']),
  body: z.string().trim().min(1, '답변 내용을 입력해 주세요.').max(10000),
  version: z.number().int().positive(),
});

export const adminRequestInfoSchema = z.object({
  body: z.string().trim().min(1, '추가 자료 요청 안내를 입력해 주세요.').max(3000),
  version: z.number().int().positive(),
});

export const adminStatusSchema = z.object({
  status: z.enum(['ACCEPTED', 'IN_REVIEW', 'NEED_INFO', 'ANSWERED', 'CLOSED', 'CANCELLED']),
  version: z.number().int().positive(),
  reason: z.string().trim().max(300).optional(),
});

export async function getAdminDashboardSummary() {
  const [statusCounts, unassigned, pendingPubs, failedNotifs] = await Promise.all([
    getPool().query<{ status: string; cnt: string }>(
      `SELECT status, COUNT(*)::text AS cnt FROM consultation GROUP BY status`,
    ),
    getPool().query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM consultation c
       LEFT JOIN consult_assignment ca ON ca.consult_id = c.consult_id AND ca.ended_at IS NULL
       WHERE c.status IN ('RECEIVED', 'ACCEPTED') AND ca.assignment_id IS NULL`,
    ),
    getPool().query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM consult_publication WHERE status IN ('REQUESTED', 'REVIEWING')`,
    ),
    getPool().query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM notification_outbox WHERE status IN ('FAILED', 'DEAD')`,
    ),
  ]);

  const byStatus: Record<string, number> = {};
  for (const r of statusCounts.rows) {
    byStatus[r.status] = Number(r.cnt);
  }

  return {
    byStatus,
    unassignedCount: Number(unassigned.rows[0]?.cnt ?? '0'),
    pendingPublicationsCount: Number(pendingPubs.rows[0]?.cnt ?? '0'),
    failedNotificationsCount: Number(failedNotifs.rows[0]?.cnt ?? '0'),
  };
}

export async function listAssignableStaff() {
  const res = await getPool().query<{
    staff_id: string;
    member_id: string;
    name: string;
    email_norm: string;
    roles: string[];
  }>(
    `SELECT s.staff_id, s.member_id, m.name, m.email_norm,
            ARRAY_AGG(r.code ORDER BY r.code) AS roles
     FROM staff s
     JOIN member m ON m.member_id = s.member_id
     JOIN member_role mr ON mr.member_id = s.member_id
     JOIN role r ON r.role_id = mr.role_id
     WHERE s.active = TRUE AND m.status = 'ACTIVE'
     GROUP BY s.staff_id, s.member_id, m.name, m.email_norm
     ORDER BY s.staff_id ASC`,
  );

  return res.rows.map((r) => ({
    staffId: r.staff_id,
    memberId: r.member_id,
    name: r.name,
    email: r.email_norm,
    roles: r.roles,
  }));
}

export async function resetStaffMfa(params: {
  adminCtx: AdminContext;
  targetStaffId: string;
  reason?: string;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ staffId: string; mfaReset: true }> {
  if (!/^\d+$/.test(params.targetStaffId)) {
    throw new DomainError(404, 'STAFF_NOT_FOUND', '대상 관리자를 찾을 수 없습니다.');
  }

  const targetMemberId = await withTransaction(async (client) => {
    const sRes = await client.query<{ staff_id: string; member_id: string }>(
      `SELECT staff_id, member_id FROM staff WHERE staff_id = $1 FOR UPDATE`,
      [params.targetStaffId],
    );
    if (!sRes.rows[0]) {
      throw new DomainError(404, 'STAFF_NOT_FOUND', '대상 관리자를 찾을 수 없습니다.');
    }

    await client.query(
      `UPDATE staff SET mfa_secret_cipher = NULL, mfa_enabled_at = NULL, updated_at = NOW()
       WHERE staff_id = $1`,
      [params.targetStaffId],
    );
    await client.query(`DELETE FROM staff_recovery_code WHERE staff_id = $1`, [
      params.targetStaffId,
    ]);

    return BigInt(sRes.rows[0].member_id);
  });

  await revokeAllMemberSessions(targetMemberId);

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'STAFF_MFA_RESET',
    targetType: 'staff',
    targetId: params.targetStaffId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { reason: params.reason ?? 'ADMIN_RESET' },
  });

  return { staffId: params.targetStaffId, mfaReset: true };
}

export async function listAdminConsultations(
  adminCtx: AdminContext,
  params?: { page?: number; size?: number; status?: string; category?: string },
) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 20));
  const offset = (page - 1) * size;
  const statusFilter = params?.status?.trim().toUpperCase() || null;
  const categoryFilter = params?.category?.trim().toUpperCase() || null;

  const canSeeAllQueue = adminCtx.roles.some((r) =>
    ['INTAKE_MANAGER', 'OPS_ADMIN', 'REVIEWER'].includes(r),
  );
  const isAccountantOnly = !canSeeAllQueue && adminCtx.roles.includes('TAX_ACCOUNTANT');

  if (!canSeeAllQueue && !isAccountantOnly) {
    throw new DomainError(403, 'FORBIDDEN', '상담 목록 조회 권한이 없습니다.');
  }

  const whereAssigned = isAccountantOnly ? 'AND ca.staff_id = $4' : '';
  const queryParams: unknown[] = isAccountantOnly
    ? [statusFilter, categoryFilter, size, adminCtx.staffId.toString(), offset]
    : [statusFilter, categoryFilter, size, offset];

  const rowsRes = await getPool().query<{
    consult_id: string;
    public_no: string;
    category_code: string;
    service_code: string | null;
    applicant_type: string;
    owner_type: 'MEMBER' | 'GUEST';
    subject: string;
    status: ConsultStatus;
    visibility_request: 'PRIVATE' | 'PUBLIC';
    version: number;
    assigned_staff_id: string | null;
    assigned_staff_name: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT c.consult_id, c.public_no, tc.code AS category_code, s.code AS service_code,
            c.applicant_type,
            CASE WHEN c.member_id IS NOT NULL THEN 'MEMBER' ELSE 'GUEST' END AS owner_type,
            c.subject, c.status, c.visibility_request, c.version,
            ca.staff_id AS assigned_staff_id, sm.name AS assigned_staff_name,
            c.created_at, c.updated_at
     FROM consultation c
     JOIN tax_category tc ON tc.category_id = c.category_id
     LEFT JOIN service s ON s.service_id = c.service_id
     LEFT JOIN consult_assignment ca ON ca.consult_id = c.consult_id AND ca.ended_at IS NULL
     LEFT JOIN staff st ON st.staff_id = ca.staff_id
     LEFT JOIN member sm ON sm.member_id = st.member_id
     WHERE ($1::text IS NULL OR c.status = $1)
       AND ($2::text IS NULL OR tc.code = $2)
       ${whereAssigned}
     ORDER BY c.created_at DESC
     LIMIT $3 OFFSET $${isAccountantOnly ? 5 : 4}`,
    queryParams,
  );

  return {
    page,
    size,
    items: rowsRes.rows.map((r) => ({
      consultId: r.consult_id,
      publicNo: r.public_no,
      categoryCode: r.category_code,
      serviceCode: r.service_code,
      applicantType: r.applicant_type,
      ownerType: r.owner_type,
      subject: r.subject,
      status: r.status,
      visibilityRequest: r.visibility_request,
      version: r.version,
      assignedStaffId: r.assigned_staff_id,
      assignedStaffName: r.assigned_staff_name,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  };
}

export async function assertActiveAccountantAssignment(
  staffId: bigint,
  consultId: string,
  requestId: string,
  memberId: bigint,
  ipHash?: string | null,
): Promise<void> {
  const res = await getPool().query(
    `SELECT 1 FROM consult_assignment
     WHERE consult_id = $1 AND staff_id = $2 AND ended_at IS NULL
     LIMIT 1`,
    [consultId, staffId.toString()],
  );
  if (res.rows.length === 0) {
    await writeAuditLog({
      actorType: 'ADMIN',
      actorId: memberId,
      action: 'ADMIN_CONSULTATION_ACCESS_DENIED',
      targetType: 'consultation',
      targetId: consultId,
      result: 'DENY',
      requestId,
      ipHash,
    });
    throw new DomainError(403, 'FORBIDDEN', '현재 배정된 담당 세무사만 이 상담의 원문에 접근할 수 있습니다.');
  }
}

export async function getAdminConsultationDetail(params: {
  adminCtx: AdminContext;
  consultId: string;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.consultId)) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
  }

  const roles = new Set(params.adminCtx.roles);
  const isAccountant = roles.has('TAX_ACCOUNTANT');
  const isIntakeOrOps = roles.has('INTAKE_MANAGER') || roles.has('OPS_ADMIN');
  const isReviewer = roles.has('REVIEWER');

  if (!isAccountant && !isIntakeOrOps && !isReviewer) {
    await writeAuditLog({
      actorType: 'ADMIN',
      actorId: params.adminCtx.memberId,
      action: 'ADMIN_CONSULTATION_ACCESS_DENIED',
      targetType: 'consultation',
      targetId: params.consultId,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    throw new DomainError(403, 'FORBIDDEN', '상담 상세 열람 권한이 없습니다.');
  }

  const cRes = await getPool().query<{
    consult_id: string;
    public_no: string;
    category_code: string;
    service_code: string | null;
    applicant_type: string;
    owner_type: 'MEMBER' | 'GUEST';
    subject: string;
    status: ConsultStatus;
    visibility_request: 'PRIVATE' | 'PUBLIC';
    version: number;
    assigned_staff_id: string | null;
    assigned_staff_name: string | null;
    pub_status: string | null;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT c.consult_id, c.public_no, tc.code AS category_code, s.code AS service_code,
            c.applicant_type,
            CASE WHEN c.member_id IS NOT NULL THEN 'MEMBER' ELSE 'GUEST' END AS owner_type,
            c.subject, c.status, c.visibility_request, c.version,
            ca.staff_id AS assigned_staff_id, sm.name AS assigned_staff_name,
            cp.status AS pub_status, c.created_at, c.updated_at
     FROM consultation c
     JOIN tax_category tc ON tc.category_id = c.category_id
     LEFT JOIN service s ON s.service_id = c.service_id
     LEFT JOIN consult_assignment ca ON ca.consult_id = c.consult_id AND ca.ended_at IS NULL
     LEFT JOIN staff st ON st.staff_id = ca.staff_id
     LEFT JOIN member sm ON sm.member_id = st.member_id
     LEFT JOIN consult_publication cp ON cp.consult_id = c.consult_id
     WHERE c.consult_id = $1
     LIMIT 1`,
    [params.consultId],
  );
  const row = cRes.rows[0];
  if (!row) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
  }

  const isActivelyAssignedAccountant =
    isAccountant && row.assigned_staff_id === params.adminCtx.staffId.toString();

  // Reviewer can inspect ONLY when publication/case is actively in REVIEWING state (never DRAFT/REQUESTED)
  let reviewerAllowedRaw = false;
  if (isReviewer && !isActivelyAssignedAccountant) {
    const revCheck = await getPool().query(
      `SELECT 1 FROM consult_publication WHERE consult_id = $1 AND status = 'REVIEWING'
       UNION
       SELECT 1 FROM case_study cs JOIN content ct ON ct.content_id = cs.content_id
       WHERE cs.consult_id = $1 AND ct.status = 'REVIEWING'
       LIMIT 1`,
      [params.consultId],
    );
    reviewerAllowedRaw = revCheck.rows.length > 0;
  }

  // If caller is ONLY TAX_ACCOUNTANT (not INTAKE_MANAGER/OPS_ADMIN) and not actively assigned -> 403!
  if (!isActivelyAssignedAccountant && !isIntakeOrOps && !reviewerAllowedRaw) {
    await writeAuditLog({
      actorType: 'ADMIN',
      actorId: params.adminCtx.memberId,
      action: 'ADMIN_CONSULTATION_ACCESS_DENIED',
      targetType: 'consultation',
      targetId: params.consultId,
      result: 'DENY',
      requestId: params.requestId,
      ipHash: params.ipHash,
    });
    throw new DomainError(403, 'FORBIDDEN', '배정되지 않았거나 권한이 회수된 상담입니다.');
  }

  const canReadRaw = isActivelyAssignedAccountant || reviewerAllowedRaw;

  let messages: Array<{
    messageId: string;
    type: string;
    body: string;
    publishedAt: string | null;
    createdAt: string;
    files: Array<{ fileId: string; originalName: string; mime: string; bytes: number; scanStatus: string }>;
  }> = [];

  if (canReadRaw) {
    // REVIEWER (REVIEW_ONLY) must NEVER see unpublished ANSWER_DRAFT messages
    const msgFilter = isActivelyAssignedAccountant ? '' : `AND type <> 'ANSWER_DRAFT'`;
    const msgRes = await getPool().query<{
      message_id: string;
      type: string;
      body: string | null;
      published_at: Date | null;
      created_at: Date;
    }>(
      `SELECT message_id, type, body, published_at, created_at
       FROM consult_message
       WHERE consult_id = $1 ${msgFilter}
       ORDER BY created_at ASC, message_id ASC`,
      [params.consultId],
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
       WHERE cm.consult_id = $1 AND fa.deleted_at IS NULL
       ORDER BY fa.file_id ASC`,
      [params.consultId],
    );

    const filesByMsg = new Map<string, (typeof messages)[number]['files']>();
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

    messages = msgRes.rows.map((m) => ({
      messageId: m.message_id,
      type: m.type,
      body: m.body ?? '',
      publishedAt: m.published_at ? new Date(m.published_at).toISOString() : null,
      createdAt: new Date(m.created_at).toISOString(),
      files: isActivelyAssignedAccountant ? filesByMsg.get(m.message_id) ?? [] : [],
    }));
  }

  const caseConsentRes = await getPool().query<{ granted: boolean }>(
    `SELECT granted FROM consent_record
     WHERE consult_id = $1 AND purpose = 'CASE_CONSENT'
     ORDER BY recorded_at DESC, consent_id DESC
     LIMIT 1`,
    [params.consultId],
  );

  return {
    consultId: row.consult_id,
    publicNo: row.public_no,
    categoryCode: row.category_code,
    serviceCode: row.service_code,
    applicantType: row.applicant_type,
    ownerType: row.owner_type,
    subject: row.subject,
    status: row.status,
    visibilityRequest: row.visibility_request,
    publicationStatus: row.pub_status,
    caseConsentGranted: Boolean(caseConsentRes.rows[0]?.granted),
    version: row.version,
    assignedStaffId: row.assigned_staff_id,
    assignedStaffName: row.assigned_staff_name,
    rawAccessLevel: (isActivelyAssignedAccountant
      ? 'FULL'
      : reviewerAllowedRaw
        ? 'REVIEW_ONLY'
        : 'METADATA_ONLY') as 'FULL' | 'REVIEW_ONLY' | 'METADATA_ONLY',
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    messages,
  };
}

export async function assignConsultation(params: {
  adminCtx: AdminContext;
  consultId: string;
  targetStaffId: string;
  expectedVersion: number;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ consultId: string; assignedStaffId: string; status: ConsultStatus; version: number }> {
  if (!/^\d+$/.test(params.consultId)) {
    throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
  }

  const out = await withTransaction(async (client) => {
    const staffCheck = await client.query<{ staff_id: string }>(
      `SELECT s.staff_id
       FROM staff s
       JOIN member m ON m.member_id = s.member_id
       JOIN member_role mr ON mr.member_id = s.member_id
       JOIN role r ON r.role_id = mr.role_id
       WHERE s.staff_id = $1 AND s.active = TRUE AND m.status = 'ACTIVE' AND r.code = 'TAX_ACCOUNTANT'
       LIMIT 1`,
      [params.targetStaffId],
    );
    if (!staffCheck.rows[0]) {
      throw new DomainError(400, 'INVALID_ASSIGNEE', '배정 가능한 활성 담당 세무사가 아닙니다.');
    }

    const cRes = await client.query<{ status: ConsultStatus; version: number }>(
      `SELECT status, version FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const cur = cRes.rows[0];
    if (!cur) {
      throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
    }
    if (cur.version !== params.expectedVersion) {
      throw new DomainError(
        409,
        'VERSION_CONFLICT',
        '다른 관리자가 먼저 변경했습니다. 새로고침 후 다시 시도해 주세요.',
      );
    }
    if (cur.status === 'CLOSED' || cur.status === 'CANCELLED') {
      throw new DomainError(409, 'CONSULTATION_CLOSED', '종료되거나 취소된 상담은 배정할 수 없습니다.');
    }

    // End prior active assignment (revokes previous accountant's access immediately!)
    await client.query(
      `UPDATE consult_assignment SET ended_at = NOW()
       WHERE consult_id = $1 AND ended_at IS NULL`,
      [params.consultId],
    );

    await client.query(
      `INSERT INTO consult_assignment (consult_id, staff_id, assigned_by)
       VALUES ($1, $2, $3)`,
      [params.consultId, params.targetStaffId, params.adminCtx.memberId.toString()],
    );

    let nextStatus: ConsultStatus = cur.status;
    if (cur.status === 'RECEIVED') {
      assertStatusTransition('RECEIVED', 'ACCEPTED', 'STAFF');
      nextStatus = 'ACCEPTED';
      await client.query(
        `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
         VALUES ($1, $2, 'RECEIVED', 'ACCEPTED', 'STAFF_ASSIGNED')`,
        [params.consultId, params.adminCtx.memberId.toString()],
      );
    }

    const upd = await client.query<{ version: number }>(
      `UPDATE consultation
       SET status = $1, version = version + 1, updated_at = NOW()
       WHERE consult_id = $2 AND version = $3
       RETURNING version`,
      [nextStatus, params.consultId, params.expectedVersion],
    );
    if (!upd.rows[0]) {
      throw new DomainError(409, 'VERSION_CONFLICT', '동시 수정 충돌이 발생했습니다.');
    }

    return {
      consultId: params.consultId,
      assignedStaffId: params.targetStaffId,
      status: nextStatus,
      version: upd.rows[0].version,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CONSULTATION_ASSIGNED',
    targetType: 'consultation',
    targetId: params.consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { assignedStaffId: params.targetStaffId },
  });

  return out;
}

export async function saveOrPublishAnswer(params: {
  adminCtx: AdminContext;
  consultId: string;
  input: z.infer<typeof adminAnswerSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ messageId: string; mode: 'DRAFT' | 'PUBLISH'; status: ConsultStatus; version: number }> {
  await assertActiveAccountantAssignment(
    params.adminCtx.staffId,
    params.consultId,
    params.requestId,
    params.adminCtx.memberId,
    params.ipHash,
  );

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{
      public_no: string;
      member_id: string | null;
      guest_id: string | null;
      status: ConsultStatus;
      version: number;
    }>(
      `SELECT public_no, member_id, guest_id, status, version
       FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const cur = cRes.rows[0];
    if (!cur) {
      throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
    }
    if (cur.version !== params.input.version) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }

    if (params.input.mode === 'DRAFT') {
      if (cur.status === 'CLOSED' || cur.status === 'CANCELLED') {
        throw new DomainError(409, 'CONSULTATION_CLOSED', '종료되거나 취소된 상담입니다.');
      }

      const existingDraft = await client.query<{ message_id: string }>(
        `SELECT message_id FROM consult_message
         WHERE consult_id = $1 AND type = 'ANSWER_DRAFT'
         ORDER BY message_id DESC LIMIT 1`,
        [params.consultId],
      );

      let messageId: string;
      if (existingDraft.rows[0]) {
        await client.query(
          `UPDATE consult_message SET body = $1, author_id = $2, updated_at = NOW()
           WHERE message_id = $3`,
          [params.input.body, params.adminCtx.memberId.toString(), existingDraft.rows[0].message_id],
        );
        messageId = existingDraft.rows[0].message_id;
      } else {
        const ins = await client.query<{ message_id: string }>(
          `INSERT INTO consult_message (consult_id, author_id, body, type)
           VALUES ($1, $2, $3, 'ANSWER_DRAFT')
           RETURNING message_id`,
          [params.consultId, params.adminCtx.memberId.toString(), params.input.body],
        );
        messageId = ins.rows[0]!.message_id;
      }

      const upd = await client.query<{ version: number }>(
        `UPDATE consultation SET version = version + 1, updated_at = NOW()
         WHERE consult_id = $1 AND version = $2 RETURNING version`,
        [params.consultId, params.input.version],
      );
      return {
        messageId,
        mode: 'DRAFT' as const,
        status: cur.status,
        version: upd.rows[0]!.version,
      };
    }

    // PUBLISH mode
    assertStatusTransition(cur.status, 'ANSWERED', 'STAFF');

    const existingDraft = await client.query<{ message_id: string }>(
      `SELECT message_id FROM consult_message
       WHERE consult_id = $1 AND type = 'ANSWER_DRAFT'
       ORDER BY message_id DESC LIMIT 1`,
      [params.consultId],
    );

    let messageId: string;
    if (existingDraft.rows[0]) {
      await client.query(
        `UPDATE consult_message
         SET body = $1, author_id = $2, type = 'ANSWER_PUBLISHED', published_at = NOW(), updated_at = NOW()
         WHERE message_id = $3`,
        [params.input.body, params.adminCtx.memberId.toString(), existingDraft.rows[0].message_id],
      );
      messageId = existingDraft.rows[0].message_id;
    } else {
      const ins = await client.query<{ message_id: string }>(
        `INSERT INTO consult_message (consult_id, author_id, body, type, published_at)
         VALUES ($1, $2, $3, 'ANSWER_PUBLISHED', NOW())
         RETURNING message_id`,
        [params.consultId, params.adminCtx.memberId.toString(), params.input.body],
      );
      messageId = ins.rows[0]!.message_id;
    }

    const upd = await client.query<{ version: number }>(
      `UPDATE consultation
       SET status = 'ANSWERED', version = version + 1, updated_at = NOW()
       WHERE consult_id = $1 AND version = $2
       RETURNING version`,
      [params.consultId, params.input.version],
    );
    const nextVersion = upd.rows[0]!.version;

    await client.query(
      `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
       VALUES ($1, $2, $3, 'ANSWERED', 'ANSWER_PUBLISHED')`,
      [params.consultId, params.adminCtx.memberId.toString(), cur.status],
    );

    // Outbox notification without raw consultation or answer body
    await client.query(
      `INSERT INTO notification_outbox (member_id, guest_id, event_type, payload_json, dedupe_key)
       VALUES ($1, $2, 'CONSULTATION_ANSWERED', $3::jsonb, $4)`,
      [
        cur.member_id,
        cur.guest_id,
        JSON.stringify({ publicNo: cur.public_no, status: 'ANSWERED' }),
        `consult-answered:${cur.public_no}:v${nextVersion}`,
      ],
    );

    return {
      messageId,
      mode: 'PUBLISH' as const,
      status: 'ANSWERED' as ConsultStatus,
      version: nextVersion,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: params.input.mode === 'PUBLISH' ? 'ANSWER_PUBLISHED' : 'ANSWER_DRAFT_SAVED',
    targetType: 'consultation',
    targetId: params.consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return out;
}

export async function requestConsultationInfo(params: {
  adminCtx: AdminContext;
  consultId: string;
  input: z.infer<typeof adminRequestInfoSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ messageId: string; status: ConsultStatus; version: number }> {
  await assertActiveAccountantAssignment(
    params.adminCtx.staffId,
    params.consultId,
    params.requestId,
    params.adminCtx.memberId,
    params.ipHash,
  );

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{
      public_no: string;
      member_id: string | null;
      guest_id: string | null;
      status: ConsultStatus;
      version: number;
    }>(
      `SELECT public_no, member_id, guest_id, status, version
       FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const cur = cRes.rows[0];
    if (!cur) {
      throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
    }
    if (cur.version !== params.input.version) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }

    assertStatusTransition(cur.status, 'NEED_INFO', 'STAFF');

    const msg = await client.query<{ message_id: string }>(
      `INSERT INTO consult_message (consult_id, author_id, body, type, published_at)
       VALUES ($1, $2, $3, 'INFO_REQUEST', NOW())
       RETURNING message_id`,
      [params.consultId, params.adminCtx.memberId.toString(), params.input.body],
    );

    const upd = await client.query<{ version: number }>(
      `UPDATE consultation SET status = 'NEED_INFO', version = version + 1, updated_at = NOW()
       WHERE consult_id = $1 AND version = $2 RETURNING version`,
      [params.consultId, params.input.version],
    );
    const nextVersion = upd.rows[0]!.version;

    await client.query(
      `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
       VALUES ($1, $2, $3, 'NEED_INFO', 'STAFF_REQUESTED_INFO')`,
      [params.consultId, params.adminCtx.memberId.toString(), cur.status],
    );

    await client.query(
      `INSERT INTO notification_outbox (member_id, guest_id, event_type, payload_json, dedupe_key)
       VALUES ($1, $2, 'CONSULTATION_NEED_INFO', $3::jsonb, $4)`,
      [
        cur.member_id,
        cur.guest_id,
        JSON.stringify({ publicNo: cur.public_no, status: 'NEED_INFO' }),
        `consult-need-info:${cur.public_no}:v${nextVersion}`,
      ],
    );

    return {
      messageId: msg.rows[0]!.message_id,
      status: 'NEED_INFO' as ConsultStatus,
      version: nextVersion,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CONSULTATION_INFO_REQUESTED',
    targetType: 'consultation',
    targetId: params.consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
  });

  return out;
}

export async function updateAdminConsultationStatus(params: {
  adminCtx: AdminContext;
  consultId: string;
  input: z.infer<typeof adminStatusSchema>;
  requestId: string;
  ipHash?: string | null;
}): Promise<{ consultId: string; status: ConsultStatus; version: number }> {
  const roles = new Set(params.adminCtx.roles);
  const needsAccountant = ['IN_REVIEW', 'NEED_INFO', 'ANSWERED'].includes(params.input.status);
  if (needsAccountant) {
    if (!roles.has('TAX_ACCOUNTANT')) {
      throw new DomainError(403, 'FORBIDDEN', '배정된 담당 세무사만 변경할 수 있는 상태입니다.');
    }
    await assertActiveAccountantAssignment(
      params.adminCtx.staffId,
      params.consultId,
      params.requestId,
      params.adminCtx.memberId,
      params.ipHash,
    );
  } else if (params.input.status === 'CLOSED') {
    const canCloseOps = roles.has('OPS_ADMIN');
    if (!canCloseOps) {
      await assertActiveAccountantAssignment(
        params.adminCtx.staffId,
        params.consultId,
        params.requestId,
        params.adminCtx.memberId,
        params.ipHash,
      );
    }
  } else {
    // ACCEPTED / CANCELLED
    if (!roles.has('INTAKE_MANAGER') && !roles.has('OPS_ADMIN')) {
      throw new DomainError(403, 'FORBIDDEN', '접수/운영 관리자만 변경할 수 있는 상태입니다.');
    }
  }

  const retentionDays = getEnv().GUEST_RETENTION_DAYS;

  const out = await withTransaction(async (client) => {
    const cRes = await client.query<{
      status: ConsultStatus;
      version: number;
      guest_id: string | null;
    }>(
      `SELECT status, version, guest_id FROM consultation WHERE consult_id = $1 FOR UPDATE`,
      [params.consultId],
    );
    const cur = cRes.rows[0];
    if (!cur) {
      throw new DomainError(404, 'CONSULTATION_NOT_FOUND', '상담을 찾을 수 없습니다.');
    }
    if (cur.version !== params.input.version) {
      throw new DomainError(409, 'VERSION_CONFLICT', '다른 변경이 먼저 반영되었습니다.');
    }

    assertStatusTransition(cur.status, params.input.status, 'STAFF');

    let nextVersion: number;
    if (params.input.status === 'CLOSED') {
      const upd = await client.query<{ version: number }>(
        `UPDATE consultation
         SET status = 'CLOSED', version = version + 1, closed_at = NOW(), updated_at = NOW()
         WHERE consult_id = $1 AND version = $2 RETURNING version`,
        [params.consultId, params.input.version],
      );
      nextVersion = upd.rows[0]!.version;
    } else {
      const upd = await client.query<{ version: number }>(
        `UPDATE consultation
         SET status = $1, version = version + 1, updated_at = NOW()
         WHERE consult_id = $2 AND version = $3 RETURNING version`,
        [params.input.status, params.consultId, params.input.version],
      );
      nextVersion = upd.rows[0]!.version;
    }

    if (cur.guest_id && (params.input.status === 'CLOSED' || params.input.status === 'CANCELLED')) {
      await client.query(
        `UPDATE guest_contact
         SET purge_at = NOW() + ($2::int || ' days')::interval, updated_at = NOW()
         WHERE guest_id = $1 AND purge_at IS NULL`,
        [cur.guest_id, retentionDays],
      );
    }

    await client.query(
      `INSERT INTO consult_status_history (consult_id, actor_id, from_status, to_status, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        params.consultId,
        params.adminCtx.memberId.toString(),
        cur.status,
        params.input.status,
        params.input.reason ?? 'ADMIN_STATUS_UPDATE',
      ],
    );

    return {
      consultId: params.consultId,
      status: params.input.status,
      version: nextVersion,
    };
  });

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'CONSULTATION_STATUS_UPDATED',
    targetType: 'consultation',
    targetId: params.consultId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { status: params.input.status },
  });

  return out;
}
