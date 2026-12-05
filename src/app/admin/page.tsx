import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { getAdminDashboardSummary } from '@/server/consultation/admin-consultation-service';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) {
    redirect('/admin/login');
  }

  const summary = await getAdminDashboardSummary();
  const totalConsults = Object.values(summary.byStatus).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <h1 className="text-xl font-black text-brand-navy">운영 대시보드 (A01)</h1>
          <p className="text-xs text-text-muted">
            상담 원문은 배정된 담당 세무사 외 역할에서 원천 격리됩니다.
          </p>
        </div>
        <span className="rounded bg-surface-soft px-2.5 py-1 text-xs font-bold text-brand-teal">
          MFA Verified · {admin.roles.join(', ')}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-4">
          <span className="text-xs text-text-muted">전체 상담</span>
          <strong className="mt-1 block text-2xl font-black tabular-nums text-brand-navy">
            {totalConsults}
          </strong>
        </div>
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-4">
          <span className="text-xs text-text-muted">미배정 상담</span>
          <strong className="mt-1 block text-2xl font-black tabular-nums text-brand-teal">
            {summary.unassignedCount}
          </strong>
        </div>
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-4">
          <span className="text-xs text-text-muted">공개 검수 대기</span>
          <strong className="mt-1 block text-2xl font-black tabular-nums text-status-pending-text">
            {summary.pendingPublicationsCount}
          </strong>
        </div>
        <div className="rounded-lg border border-border-subtle bg-surface-subtle p-4">
          <span className="text-xs text-text-muted">알림 실패·보류</span>
          <strong className="mt-1 block text-2xl font-black tabular-nums text-status-danger">
            {summary.failedNotificationsCount}
          </strong>
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle p-4">
        <h2 className="text-sm font-extrabold text-brand-navy">상태별 상담 현황</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:grid-cols-7">
          {['RECEIVED', 'ACCEPTED', 'IN_REVIEW', 'NEED_INFO', 'ANSWERED', 'CLOSED', 'CANCELLED'].map(
            (st) => (
              <div key={st} className="rounded border border-border-subtle bg-surface-subtle p-2.5">
                <span className="block font-mono text-[11px] text-text-muted">{st}</span>
                <strong className="mt-0.5 block text-lg font-black tabular-nums text-brand-navy">
                  {summary.byStatus[st] ?? 0}
                </strong>
              </div>
            ),
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            href="/admin/consultations"
            className="inline-flex min-h-10 items-center rounded-md bg-brand-teal px-4 text-xs font-bold text-white hover:bg-brand-teal-hover"
          >
            상담 업무 큐 열기 →
          </Link>
        </div>
      </div>
    </div>
  );
}
