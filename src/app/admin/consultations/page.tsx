import React from 'react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CONSULT_STATUS_META } from '@/lib/client-api';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listAdminConsultations } from '@/server/consultation/admin-consultation-service';
import { getCategoryLabel } from '@/server/content/public-read-service';

export const dynamic = 'force-dynamic';

export default async function AdminConsultationsPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');

  let list;
  try {
    list = await listAdminConsultations(
      {
        ...admin,
        session: {
          sessionId: BigInt(0),
          subjectType: 'MEMBER',
          memberId: admin.memberId,
          guestId: null,
          scopeConsultId: null,
          authStage: 'ACTIVE',
          mfaVerifiedAt: new Date(),
          csrfSecret: '',
          expiresAt: new Date(),
        },
      },
      { page: 1, size: 50 },
    );
  } catch {
    return (
      <div className="rounded-lg border border-status-danger bg-status-danger-bg p-4 text-sm font-bold text-status-danger">
        상담 업무 큐 조회 권한이 없습니다.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-border-subtle pb-3">
        <div>
          <h1 className="text-xl font-black text-brand-navy">상담 관리 (A02)</h1>
          <p className="text-xs text-text-muted">
            접수/배정/검토/답변 큐 · 담당 세무사는 활성 배정된 상담만 표시됩니다.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">접수번호</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">구분</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">세목</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">제목</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">상태</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">담당 세무사</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">접수일</th>
            </tr>
          </thead>
          <tbody>
            {list.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-text-muted">
                  조회된 상담이 없습니다.
                </td>
              </tr>
            ) : (
              list.items.map((row) => {
                const st = CONSULT_STATUS_META[row.status] ?? CONSULT_STATUS_META.RECEIVED!;
                return (
                  <tr key={row.consultId} className="border-b border-border-subtle last:border-0 hover:bg-surface-subtle">
                    <td className="px-3 py-2.5 font-mono tabular-nums text-text-muted">
                      {row.publicNo}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-brand-navy">
                      {row.ownerType === 'GUEST' ? '비회원' : '회원'}
                    </td>
                    <td className="px-3 py-2.5 text-brand-teal">
                      {getCategoryLabel(row.categoryCode, 'ko')}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-brand-navy">
                      <Link
                        href={`/admin/consultations/${row.consultId}`}
                        className="hover:text-brand-teal hover:underline"
                      >
                        {row.subject}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold ${st.badgeClass}`}>
                        {st.icon} {st.ko}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-brand-navy">
                      {row.assignedStaffName ?? '미배정'}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-text-muted">
                      {row.createdAt.slice(0, 10)}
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
