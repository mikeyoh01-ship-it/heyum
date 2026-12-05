import React from 'react';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listAuditLogs } from '@/server/notification/outbox-worker';

export const dynamic = 'force-dynamic';

export default async function AdminAuditPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');
  if (!admin.roles.some((r) => ['SYSTEM_ADMIN', 'OPS_ADMIN'].includes(r))) {
    return <p className="text-sm font-bold text-status-danger">감사로그 열람 권한이 없습니다.</p>;
  }

  const list = await listAuditLogs({ page: 1, size: 50 });

  return (
    <div className="space-y-4">
      <div className="border-b border-border-subtle pb-3">
        <h1 className="text-xl font-black text-brand-navy">감사로그 (A08)</h1>
        <p className="text-xs text-text-muted">
          민감 정보·비밀번호·OTP·상담 원문은 자동 마스킹/제거됩니다.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">시각</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">행위자</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">액션</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">대상</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">결과</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((log) => (
              <tr key={log.auditId} className="border-b border-border-subtle last:border-0">
                <td className="px-3 py-2 tabular-nums text-text-muted">
                  {log.createdAt.slice(0, 19).replace('T', ' ')}
                </td>
                <td className="px-3 py-2 font-mono">
                  {log.actorType}
                  {log.actorId ? `#${log.actorId}` : ''}
                </td>
                <td className="px-3 py-2 font-mono font-bold text-brand-navy">{log.action}</td>
                <td className="px-3 py-2 font-mono text-text-muted">
                  {log.targetType}
                  {log.targetId ? `:${log.targetId}` : ''}
                </td>
                <td
                  className={`px-3 py-2 font-mono font-bold ${
                    log.result === 'DENY'
                      ? 'text-status-danger'
                      : log.result === 'SUCCESS'
                        ? 'text-status-success'
                        : 'text-status-pending-text'
                  }`}
                >
                  {log.result}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
