import { getPool } from '@/server/db/client';
import { assertCsrfValid, CsrfError } from '@/server/security/csrf';
import { getSessionFromRequest, type ActiveSession } from '@/server/security/session';

export type RoleCode =
  | 'INTAKE_MANAGER'
  | 'TAX_ACCOUNTANT'
  | 'REVIEWER'
  | 'CONTENT_EDITOR'
  | 'OPS_ADMIN'
  | 'SYSTEM_ADMIN';

export class AuthGuardError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AuthGuardError';
    this.status = status;
    this.code = code;
  }
}

export interface MemberContext {
  session: ActiveSession;
  memberId: bigint;
  email: string;
  name: string;
  loginId: string;
  locale: 'ko' | 'en';
}

export interface AdminContext extends MemberContext {
  staffId: bigint;
  roles: RoleCode[];
}

export function assertNoRoleConflict(roles: RoleCode[]): void {
  const set = new Set(roles);
  if (set.has('SYSTEM_ADMIN') && set.has('TAX_ACCOUNTANT')) {
    throw new AuthGuardError(
      400,
      'ROLE_CONFLICT',
      'SYSTEM_ADMIN과 TAX_ACCOUNTANT 역할은 동시에 부여할 수 없습니다.',
    );
  }
}

export async function requireMemberSession(
  request: Request,
  options?: { skipCsrf?: boolean },
): Promise<MemberContext> {
  const session = await getSessionFromRequest(request);
  if (!session || session.subjectType !== 'MEMBER' || !session.memberId || session.authStage !== 'ACTIVE') {
    throw new AuthGuardError(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  }

  if (!options?.skipCsrf) {
    try {
      assertCsrfValid(request, session);
    } catch (err) {
      if (err instanceof CsrfError) {
        throw new AuthGuardError(403, 'CSRF_INVALID', '보안 토큰 검증에 실패했습니다.');
      }
      throw err;
    }
  }

  const res = await getPool().query<{
    member_id: string;
    email_norm: string | null;
    name: string;
    login_id: string | null;
    status: string;
    locale: 'ko' | 'en';
  }>(
    `SELECT member_id, email_norm, name, login_id, status, locale
     FROM member WHERE member_id = $1 LIMIT 1`,
    [session.memberId.toString()],
  );

  const row = res.rows[0];
  if (!row || row.status !== 'ACTIVE' || !row.email_norm || !row.login_id) {
    throw new AuthGuardError(401, 'UNAUTHORIZED', '유효한 회원 계정이 아닙니다.');
  }

  return {
    session,
    memberId: BigInt(row.member_id),
    email: row.email_norm,
    name: row.name,
    loginId: row.login_id,
    locale: row.locale,
  };
}

export async function requirePendingOrActiveAdminSession(
  request: Request,
  options?: { skipCsrf?: boolean },
): Promise<{ session: ActiveSession; memberId: bigint; staffId: bigint; email: string; roles: RoleCode[] }> {
  const session = await getSessionFromRequest(request);
  if (!session || session.subjectType !== 'MEMBER' || !session.memberId) {
    throw new AuthGuardError(401, 'UNAUTHORIZED', '관리자 인증이 필요합니다.');
  }

  if (!options?.skipCsrf) {
    try {
      assertCsrfValid(request, session);
    } catch (err) {
      if (err instanceof CsrfError) {
        throw new AuthGuardError(403, 'CSRF_INVALID', '보안 토큰 검증에 실패했습니다.');
      }
      throw err;
    }
  }

  const res = await getPool().query<{
    staff_id: string;
    active: boolean;
    email_norm: string | null;
    status: string;
  }>(
    `SELECT s.staff_id, s.active, m.email_norm, m.status
     FROM staff s
     JOIN member m ON m.member_id = s.member_id
     WHERE s.member_id = $1 LIMIT 1`,
    [session.memberId.toString()],
  );
  const row = res.rows[0];
  if (!row || !row.active || row.status !== 'ACTIVE' || !row.email_norm) {
    throw new AuthGuardError(403, 'FORBIDDEN', '활성화된 관리자 계정이 아닙니다.');
  }

  const roleRes = await getPool().query<{ code: RoleCode }>(
    `SELECT r.code
     FROM member_role mr
     JOIN role r ON r.role_id = mr.role_id
     WHERE mr.member_id = $1`,
    [session.memberId.toString()],
  );

  return {
    session,
    memberId: session.memberId,
    staffId: BigInt(row.staff_id),
    email: row.email_norm,
    roles: roleRes.rows.map((r) => r.code),
  };
}

export async function requireAdminSession(
  request: Request,
  allowedRoles: RoleCode[],
  options?: { skipCsrf?: boolean },
): Promise<AdminContext> {
  const base = await requirePendingOrActiveAdminSession(request, options);

  if (base.session.authStage !== 'ACTIVE' || !base.session.mfaVerifiedAt) {
    throw new AuthGuardError(403, 'MFA_REQUIRED', '관리자 2단계 인증(MFA)이 필요합니다.');
  }

  const hasRole = base.roles.some((r) => allowedRoles.includes(r));
  if (!hasRole) {
    throw new AuthGuardError(403, 'FORBIDDEN', '해당 작업에 대한 권한이 없습니다.');
  }

  const mRes = await getPool().query<{ name: string; login_id: string; locale: 'ko' | 'en' }>(
    `SELECT name, login_id, locale FROM member WHERE member_id = $1`,
    [base.memberId.toString()],
  );

  return {
    session: base.session,
    memberId: base.memberId,
    staffId: base.staffId,
    email: base.email,
    name: mRes.rows[0]!.name,
    loginId: mRes.rows[0]!.login_id,
    locale: mRes.rows[0]!.locale,
    roles: base.roles,
  };
}
