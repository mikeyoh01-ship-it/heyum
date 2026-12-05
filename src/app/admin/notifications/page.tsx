import React from 'react';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listNotifications } from '@/server/notification/outbox-worker';
import { AdminActionButtons } from '../AdminActionButtons';

export const dynamic = 'force-dynamic';

export default async function AdminNotificationsPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');
  if (!admin.roles.some((r) => ['OPS_ADMIN', 'SYSTEM_ADMIN'].includes(r))) {
    return <p className="text-sm font-bold text-status-danger">알림 관리 권한이 없습니다.</p>;
  }

  const list = await listNotifications({ page: 1, size: 50 });

  return (
    <div className="space-y-4">
      <div className="border-b border-border-subtle pb-3">
        <h1 className="text-xl font-black text-brand-navy">알림 Outbox 관리 (A07)</h1>
        <p className="text-xs text-text-muted">
          상담 원문·답변 본문은 알림 페이로드에 포함되지 않습니다.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">ID</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">이벤트</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">상태</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">시도</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">생성일시</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">작업</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((n) => (
              <tr key={n.eventId} className="border-b border-border-subtle last:border-0">
                <td className="px-3 py-2.5 font-mono text-text-muted">#{n.eventId}</td>
                <td className="px-3 py-2.5 font-bold text-brand-navy">{n.eventType}</td>
                <td className="px-3 py-2.5 font-mono font-bold text-brand-teal">{n.status}</td>
                <td className="px-3 py-2.5 tabular-nums">{n.attempts}</td>
                <td className="px-3 py-2.5 tabular-nums text-text-muted">
                  {n.createdAt.slice(0, 19).replace('T', ' ')}
                </td>
                <td className="px-3 py-2.5">
                  {['FAILED', 'DEAD'].includes(n.status) && (
                    <AdminActionButtons
                      actions={[
                        {
                          label: '재시도 예약',
                          url: `/api/v1/admin/notifications/${n.eventId}/retry`,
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
