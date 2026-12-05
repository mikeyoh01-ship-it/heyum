import { getPool } from '@/server/db/client';
import {
  getSessionFromServerCookies,
  type ActiveSession,
} from '@/server/security/session';
import type { RoleCode } from './guards';

export interface SsrMemberSummary {
  memberId: bigint;
  name: string;
  email: string;
  loginId: string;
  locale: 'ko' | 'en';
}

export interface SsrAdminSummary extends SsrMemberSummary {
  staffId: bigint;
  roles: RoleCode[];
}

export async function resolveActiveMemberFromSession(
  session: ActiveSession | null,
): Promise<SsrMemberSummary | null> {
  if (
    !session ||
    session.subjectType !== 'MEMBER' ||
    !session.memberId ||
    session.authStage !== 'ACTIVE'
  ) {
    return null;
  }

  const res = await getPool().query<{
    member_id: string;
    name: string;
    email_norm: string | null;
    login_id: string | null;
    status: string;
    locale: 'ko' | 'en';
  }>(
    `SELECT member_id, name, email_norm, login_id, status, locale
     FROM member WHERE member_id = $1 LIMIT 1`,
    [session.memberId.toString()],
  );
  const row = res.rows[0];
  if (!row || row.status !== 'ACTIVE' || !row.email_norm || !row.login_id) {
    return null;
  }

  return {
    memberId: BigInt(row.member_id),
    name: row.name,
    email: row.email_norm,
    loginId: row.login_id,
    locale: row.locale,
  };
}

export async function resolveActiveAdminFromSession(
  session: ActiveSession | null,
): Promise<SsrAdminSummary | null> {
  if (!session || !session.mfaVerifiedAt) {
    return null;
  }
  const member = await resolveActiveMemberFromSession(session);
  if (!member) return null;

  const staffRes = await getPool().query<{ staff_id: string; active: boolean }>(
    `SELECT staff_id, active FROM staff WHERE member_id = $1 LIMIT 1`,
    [member.memberId.toString()],
  );
  const staffRow = staffRes.rows[0];
  if (!staffRow || !staffRow.active) {
    return null;
  }

  const roleRes = await getPool().query<{ code: RoleCode }>(
    `SELECT r.code
     FROM member_role mr
     JOIN role r ON r.role_id = mr.role_id
     WHERE mr.member_id = $1`,
    [member.memberId.toString()],
  );
  const roles = roleRes.rows.map((r) => r.code);
  if (roles.length === 0) {
    return null;
  }

  return {
    ...member,
    staffId: BigInt(staffRow.staff_id),
    roles,
  };
}

export async function getActiveServerMember(): Promise<SsrMemberSummary | null> {
  const session = await getSessionFromServerCookies();
  return resolveActiveMemberFromSession(session);
}

export async function getActiveServerAdmin(): Promise<SsrAdminSummary | null> {
  const session = await getSessionFromServerCookies();
  return resolveActiveAdminFromSession(session);
}
