import React from 'react';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getServerLocale } from '@/i18n/locale';
import { CONSULT_STATUS_META } from '@/lib/client-api';
import { getActiveServerMember } from '@/server/auth/ssr-guards';
import { getMemberConsultationDetail } from '@/server/consultation/consultation-service';
import { getCategoryLabel } from '@/server/content/public-read-service';
import { MemberConsultDetailClient } from './MemberConsultDetailClient';

export const dynamic = 'force-dynamic';

export default async function MemberConsultationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const locale = await getServerLocale();
  const member = await getActiveServerMember();
  if (!member) {
    redirect(`/login?returnTo=${encodeURIComponent(`/me/consultations/${id}`)}`);
  }

  let detail;
  try {
    detail = await getMemberConsultationDetail(member.memberId, id, 'ssr-detail');
  } catch {
    notFound();
  }

  const st = CONSULT_STATUS_META[detail.status] ?? CONSULT_STATUS_META.RECEIVED!;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6">
      <Link
        href="/me"
        className="inline-flex min-h-11 items-center text-sm font-bold text-brand-teal hover:underline"
      >
        ← {locale === 'en' ? 'Back to My Page' : '마이페이지로 돌아가기'}
      </Link>

      <div className="mt-4 rounded-xl border border-border-subtle bg-surface-page p-6">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono tabular-nums text-text-muted" data-testid="member-consult-public-no">
                {detail.publicNo}
              </span>
              <span className="rounded-full bg-surface-soft px-2.5 py-0.5 font-bold text-brand-teal">
                {getCategoryLabel(detail.categoryCode, locale)}
              </span>
              <span className="text-text-muted">
                {detail.visibilityRequest === 'PUBLIC'
                  ? locale === 'en'
                    ? 'Public requested'
                    : '공개 희망'
                  : locale === 'en'
                    ? 'Private'
                    : '비밀 상담'}
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-black text-brand-navy">{detail.subject}</h1>
          </div>

          <span
            data-testid="member-consult-status"
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${st.badgeClass}`}
          >
            <span aria-hidden="true">{st.icon}</span> {locale === 'en' ? st.en : st.ko}
          </span>
        </div>

        <MemberConsultDetailClient locale={locale} detail={detail} />
      </div>
    </div>
  );
}
