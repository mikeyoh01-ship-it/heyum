import React from 'react';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listAdminPublications } from '@/server/publication/publication-service';
import { AdminActionButtons } from '../AdminActionButtons';

export const dynamic = 'force-dynamic';

export default async function AdminPublicationsPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');
  if (!admin.roles.some((r) => ['REVIEWER', 'TAX_ACCOUNTANT', 'OPS_ADMIN'].includes(r))) {
    return <p className="text-sm font-bold text-status-danger">공개 검수 권한이 없습니다.</p>;
  }

  const list = await listAdminPublications({ page: 1, size: 50 });
  const isReviewer = admin.roles.includes('REVIEWER');
  const isAccountant = admin.roles.includes('TAX_ACCOUNTANT');
  const canWithdraw = isReviewer || admin.roles.includes('OPS_ADMIN');

  return (
    <div className="space-y-4">
      <div className="border-b border-border-subtle pb-3">
        <h1 className="text-xl font-black text-brand-navy">공개 상담 검수 (A03)</h1>
        <p className="text-xs text-text-muted">
          4-eyes 원칙: 작성자와 승인자가 동일하면 승인이 차단됩니다.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">접수번호</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">검수본 제목 및 미리보기</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">상태</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">작성자 ID</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">작업</th>
            </tr>
          </thead>
          <tbody>
            {list.items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                  검수 대기 중인 공개 상담이 없습니다.
                </td>
              </tr>
            ) : (
              list.items.map((item) => {
                const isSelf = item.latestCreatedBy === admin.memberId.toString();
                const actions = [];
                if (item.status === 'REQUESTED' && isAccountant) {
                  actions.push({
                    label: '검수 요청',
                    url: `/api/v1/admin/publications/${item.pubId}/review`,
                    payload: { version: item.version },
                  });
                }
                if (item.status === 'REVIEWING' && isReviewer) {
                  actions.push({
                    label: isSelf ? '본인 작성 (승인불가)' : '승인·게시',
                    url: `/api/v1/admin/publications/${item.pubId}/approve`,
                    payload: { version: item.version, locale: item.latestLocale ?? 'ko' },
                    disabled: isSelf,
                  });
                }
                if (item.status === 'PUBLISHED' && canWithdraw) {
                  actions.push({
                    label: '공개 철회',
                    url: `/api/v1/admin/publications/${item.pubId}/withdraw`,
                    danger: true,
                  });
                }

                return (
                  <tr key={item.pubId} className="border-b border-border-subtle last:border-0">
                    <td className="px-3 py-2.5 font-mono text-text-muted">{item.publicNo}</td>
                    <td className="px-3 py-2.5">
                      <strong className="block font-bold text-brand-navy">
                        {item.latestTitle ?? '(초안 없음)'}
                      </strong>
                      {item.latestSummary && (
                        <details className="mt-1 text-[11px] text-text-muted">
                          <summary className="cursor-pointer font-bold text-brand-teal">
                            검수본 내용 미리보기
                          </summary>
                          <div className="mt-1.5 space-y-1 rounded bg-surface-subtle p-2 text-brand-navy">
                            <p><strong>요약:</strong> {item.latestSummary}</p>
                            <p><strong>질문 요지:</strong> {item.latestQuestionSummary}</p>
                            <p><strong>검토 답변:</strong> {item.latestAnswerSummary}</p>
                          </div>
                        </details>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-bold text-brand-teal">{item.status}</td>
                    <td className="px-3 py-2.5 tabular-nums text-text-muted">
                      #{item.latestCreatedBy ?? '-'}
                    </td>
                    <td className="px-3 py-2.5">
                      <AdminActionButtons actions={actions} />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
