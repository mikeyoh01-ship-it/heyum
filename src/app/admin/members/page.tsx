import React from 'react';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listAdminMembers } from '@/server/member/admin-member-service';
import { AdminActionButtons } from '../AdminActionButtons';

export const dynamic = 'force-dynamic';

export default async function AdminMembersPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');
  if (!admin.roles.some((r) => ['OPS_ADMIN', 'SYSTEM_ADMIN'].includes(r))) {
    return <p className="text-sm font-bold text-status-danger">회원 관리 권한이 없습니다.</p>;
  }

  const list = await listAdminMembers({ page: 1, size: 50 });

  return (
    <div className="space-y-4">
      <div className="border-b border-border-subtle pb-3">
        <h1 className="text-xl font-black text-brand-navy">회원 관리 (A06)</h1>
        <p className="text-xs text-text-muted">
          계정 정지 시 해당 회원의 모든 활성 세션이 즉시 무효화됩니다.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">ID</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">이름</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">아이디</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">이메일</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">상태</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">작업</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((m) => (
              <tr key={m.memberId} className="border-b border-border-subtle last:border-0">
                <td className="px-3 py-2.5 font-mono tabular-nums text-text-muted">#{m.memberId}</td>
                <td className="px-3 py-2.5 font-bold text-brand-navy">
                  {m.name} {m.isStaff && <span className="text-brand-teal">[STAFF]</span>}
                </td>
                <td className="px-3 py-2.5 font-mono">{m.loginId ?? '-'}</td>
                <td className="px-3 py-2.5">{m.email ?? '-'}</td>
                <td className="px-3 py-2.5 font-mono font-bold">{m.status}</td>
                <td className="px-3 py-2.5">
                  {m.status === 'ACTIVE' && !m.isStaff && (
                    <AdminActionButtons
                      actions={[
                        {
                          label: '정지',
                          url: `/api/v1/admin/members/${m.memberId}/status`,
                          method: 'PATCH',
                          payload: { status: 'SUSPENDED' },
                          danger: true,
                        },
                      ]}
                    />
                  )}
                  {m.status === 'SUSPENDED' && (
                    <AdminActionButtons
                      actions={[
                        {
                          label: '정상 복구',
                          url: `/api/v1/admin/members/${m.memberId}/status`,
                          method: 'PATCH',
                          payload: { status: 'ACTIVE' },
                        },
                      ]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
