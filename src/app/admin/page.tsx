import React from 'react';
import { redirect } from 'next/navigation';
import { getPool } from '@/server/db/client';
import { getSessionFromServerCookies } from '@/server/security/session';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  const session = await getSessionFromServerCookies();
  if (!session || session.subjectType !== 'MEMBER' || !session.memberId || session.authStage !== 'ACTIVE' || !session.mfaVerifiedAt) {
    redirect('/admin/login');
  }

  const roleRes = await getPool().query<{ code: string }>(
    `SELECT r.code FROM member_role mr JOIN role r ON r.role_id = mr.role_id WHERE mr.member_id = $1`,
    [session.memberId.toString()],
  );
  const roles = roleRes.rows.map((r) => r.code);
  if (roles.length === 0) {
    redirect('/admin/login');
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
        <div>
          <span className="text-xs font-extrabold tracking-wider text-brand-teal">ADMIN CONSOLE</span>
          <h1 className="text-2xl font-black text-brand-navy">운영 대시보드 (A01)</h1>
        </div>
        <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-bold text-brand-teal">
          MFA Verified · Roles: {roles.join(', ')}
        </span>
      </div>
      <p className="mt-6 rounded-lg border border-border-subtle bg-surface-subtle p-5 text-sm text-text-muted">
        관리자 MFA 및 RBAC 인증이 정상 완료되었습니다. 상담 배정·답변·공개 검수·사례 전환·CMS 관리 화면은 Plan 2에서 활성화됩니다.
      </p>
    </div>
  );
}
