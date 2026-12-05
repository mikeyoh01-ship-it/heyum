import { z } from 'zod';
import { writeAuditLog } from '@/server/audit/audit-service';
import type { AdminContext } from '@/server/auth/guards';
import { getPool } from '@/server/db/client';
import { DomainError } from '@/server/http/domain-error';
import { revokeAllMemberSessions } from '@/server/security/session';

export const updateMemberStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().max(200).optional(),
});

export async function listAdminMembers(params?: {
  status?: string;
  q?: string;
  page?: number;
  size?: number;
}) {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.min(50, Math.max(1, params?.size ?? 20));
  const offset = (page - 1) * size;
  const statusFilter = params?.status?.trim().toUpperCase() || null;
  const q = params?.q?.trim() ? `%${params.q.trim().toLowerCase()}%` : null;

  const res = await getPool().query<{
    member_id: string;
    name: string;
    login_id: string | null;
    email_norm: string | null;
    status: string;
    locale: string;
    is_staff: boolean;
    created_at: Date;
    withdrawn_at: Date | null;
  }>(
    `SELECT m.member_id, m.name, m.login_id, m.email_norm, m.status, m.locale,
            (s.staff_id IS NOT NULL) AS is_staff, m.created_at, m.withdrawn_at
     FROM member m
     LEFT JOIN staff s ON s.member_id = m.member_id
     WHERE ($1::text IS NULL OR m.status = $1)
       AND ($2::text IS NULL OR LOWER(m.name) LIKE $2 OR LOWER(COALESCE(m.login_id, '')) LIKE $2 OR LOWER(COALESCE(m.email_norm, '')) LIKE $2)
     ORDER BY m.created_at DESC
     LIMIT $3 OFFSET $4`,
    [statusFilter, q, size, offset],
  );

  return {
    page,
    size,
    items: res.rows.map((r) => ({
      memberId: r.member_id,
      name: r.name,
      loginId: r.login_id,
      email: r.email_norm,
      status: r.status,
      locale: r.locale,
      isStaff: r.is_staff,
      createdAt: new Date(r.created_at).toISOString(),
      withdrawnAt: r.withdrawn_at ? new Date(r.withdrawn_at).toISOString() : null,
    })),
  };
}

export async function updateAdminMemberStatus(params: {
  adminCtx: AdminContext;
  targetMemberId: string;
  status: 'ACTIVE' | 'SUSPENDED';
  reason?: string;
  requestId: string;
  ipHash?: string | null;
}) {
  if (!/^\d+$/.test(params.targetMemberId)) {
    throw new DomainError(404, 'MEMBER_NOT_FOUND', '회원을 찾을 수 없습니다.');
  }

  const cur = await getPool().query<{ status: string }>(
    `SELECT status FROM member WHERE member_id = $1 LIMIT 1`,
    [params.targetMemberId],
  );
  if (!cur.rows[0]) {
    throw new DomainError(404, 'MEMBER_NOT_FOUND', '회원을 찾을 수 없습니다.');
  }
  if (cur.rows[0].status === 'WITHDRAWN') {
    throw new DomainError(409, 'MEMBER_WITHDRAWN', '이미 탈퇴한 회원의 상태는 변경할 수 없습니다.');
  }

  await getPool().query(
    `UPDATE member SET status = $1, updated_at = NOW() WHERE member_id = $2`,
    [params.status, params.targetMemberId],
  );

  if (params.status === 'SUSPENDED') {
    await revokeAllMemberSessions(BigInt(params.targetMemberId));
  }

  await writeAuditLog({
    actorType: 'ADMIN',
    actorId: params.adminCtx.memberId,
    action: 'ADMIN_MEMBER_STATUS_UPDATED',
    targetType: 'member',
    targetId: params.targetMemberId,
    result: 'SUCCESS',
    requestId: params.requestId,
    ipHash: params.ipHash,
    metadata: { status: params.status, reason: params.reason ?? 'ADMIN_ACTION' },
  });

  return { memberId: params.targetMemberId, status: params.status };
}
