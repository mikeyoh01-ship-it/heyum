import React from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { CONSULT_STATUS_META } from '@/lib/client-api';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import {
  getAdminConsultationDetail,
  listAssignableStaff,
} from '@/server/consultation/admin-consultation-service';
import { AdminConsultWorkspaceClient } from './AdminConsultWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function AdminConsultationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');

  let detail;
  try {
    detail = await getAdminConsultationDetail({
      adminCtx: {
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
      consultId: id,
      requestId: 'ssr-admin-detail',
    });
  } catch {
    notFound();
  }

  const canAssign =
    admin.roles.includes('INTAKE_MANAGER') || admin.roles.includes('OPS_ADMIN');
  const accountants = canAssign
    ? (await listAssignableStaff())
        .filter((s) => s.roles.includes('TAX_ACCOUNTANT'))
        .map((s) => ({ staffId: s.staffId, name: s.name, email: s.email }))
    : [];

  const st = CONSULT_STATUS_META[detail.status] ?? CONSULT_STATUS_META.RECEIVED!;

  return (
    <div className="space-y-4">
      <Link href="/admin/consultations" className="text-xs font-bold text-brand-teal hover:underline">
        ← 상담 목록으로
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <span className="font-mono text-xs text-text-muted">
            {detail.publicNo} · v{detail.version} · {detail.ownerType === 'GUEST' ? '비회원 비밀' : detail.visibilityRequest}
          </span>
          <h1 className="mt-1 text-xl font-black text-brand-navy">{detail.subject}</h1>
        </div>
        <span className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-bold ${st.badgeClass}`}>
          {st.icon} {st.ko}
        </span>
      </div>

      <AdminConsultWorkspaceClient
        detail={detail}
        roles={admin.roles}
        accountants={accountants}
      />
    </div>
  );
}
