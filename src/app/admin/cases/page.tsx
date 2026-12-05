import React from 'react';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listAdminCases } from '@/server/cases/admin-case-service';
import { AdminActionButtons } from '../AdminActionButtons';

export const dynamic = 'force-dynamic';

export default async function AdminCasesPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');
  if (!admin.roles.some((r) => ['TAX_ACCOUNTANT', 'CONTENT_EDITOR', 'REVIEWER', 'OPS_ADMIN'].includes(r))) {
    return <p className="text-sm font-bold text-status-danger">상담사례 관리 권한이 없습니다.</p>;
  }

  const list = await listAdminCases({ page: 1, size: 50 });
  const isReviewer = admin.roles.includes('REVIEWER');
  const canSubmitCase =
    admin.roles.includes('TAX_ACCOUNTANT') || admin.roles.includes('CONTENT_EDITOR');
  const canWithdraw = isReviewer || admin.roles.includes('OPS_ADMIN');

  return (
    <div className="space-y-4">
      <div className="border-b border-border-subtle pb-3">
        <h1 className="text-xl font-black text-brand-navy">상담사례 관리 (A04)</h1>
        <p className="text-xs text-text-muted">
          예시 사례(EXAMPLE) 및 동의 기반 익명화 상담사례(CONSULTATION) 검수·게시·철회.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">코드</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">출처</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">세목</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">제목</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">상태</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">작업</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((item) => {
              const isSelf = item.latestCreatedBy === admin.memberId.toString();
              const actions = [];
              if (item.status === 'DRAFT' && canSubmitCase) {
                actions.push({
                  label: '검수 요청',
                  url: `/api/v1/admin/cases/${item.caseId}/review`,
                  payload: { version: item.version },
                });
              }
              if (item.status === 'REVIEWING' && isReviewer) {
                actions.push({
                  label: isSelf ? '본인 작성' : '승인·게시',
                  url: `/api/v1/admin/cases/${item.caseId}/publish`,
                  payload: { version: item.version, locale: 'ko' },
                  disabled: isSelf,
                });
              }
              if (item.status === 'PUBLISHED' && canWithdraw) {
                actions.push({
                  label: '게시 철회',
                  url: `/api/v1/admin/cases/${item.caseId}/withdraw`,
                  danger: true,
                });
              }

              return (
                <tr key={item.caseId} className="border-b border-border-subtle last:border-0">
                  <td className="px-3 py-2.5 font-mono text-text-muted">{item.code}</td>
                  <td className="px-3 py-2.5 font-bold">{item.sourceType}</td>
                  <td className="px-3 py-2.5 text-brand-teal">{item.categoryCode}</td>
                  <td className="px-3 py-2.5 font-bold text-brand-navy">{item.latestTitle ?? '-'}</td>
                  <td className="px-3 py-2.5 font-mono font-bold text-brand-navy">{item.status}</td>
                  <td className="px-3 py-2.5">
                    <AdminActionButtons actions={actions} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
