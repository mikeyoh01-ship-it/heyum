import React from 'react';
import Link from 'next/link';
import { getServerLocale } from '@/i18n/locale';
import { CONSULT_STATUS_META } from '@/lib/client-api';
import { getActiveServerMember } from '@/server/auth/ssr-guards';
import { listMemberConsultations } from '@/server/consultation/consultation-service';
import { getCategoryLabel } from '@/server/content/public-read-service';
import { AccountSettingsClient } from './AccountSettingsClient';

export const dynamic = 'force-dynamic';

export default async function MyPage() {
  const locale = await getServerLocale();
  const member = await getActiveServerMember();

  if (!member) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 md:px-6">
        <h1 className="text-3xl font-black text-brand-navy">
          {locale === 'en' ? 'My page' : '마이페이지'}
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          {locale === 'en'
            ? 'Sign in to view your consultations and account information.'
            : '나의 상담 내역과 계정 정보를 확인하려면 로그인해 주세요.'}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login?returnTo=/me"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {locale === 'en' ? 'Sign in' : '로그인'}
          </Link>
          <Link
            href="/guest/lookup"
            className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-5 text-sm font-bold text-brand-navy hover:border-brand-teal"
          >
            {locale === 'en' ? 'Guest consultation lookup' : '비회원 상담 조회'}
          </Link>
        </div>
      </div>
    );
  }

  const list = await listMemberConsultations(member.memberId, { page: 1, size: 50 });
  const pendingCount = list.items.filter((i) =>
    ['RECEIVED', 'ACCEPTED', 'IN_REVIEW', 'NEED_INFO'].includes(i.status),
  ).length;
  const answeredCount = list.items.filter((i) => i.status === 'ANSWERED').length;
  const closedCount = list.items.filter((i) => ['CLOSED', 'CANCELLED'].includes(i.status)).length;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6">
      <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">MY PAGE</span>
      <h1 className="mt-2 text-3xl font-black text-brand-navy">
        {locale === 'en' ? 'My page' : '마이페이지'}
      </h1>
      <p className="mt-2 text-sm text-text-muted" data-testid="mypage-member-info">
        {member.name} ({member.loginId}) · {member.email}
      </p>

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          [locale === 'en' ? 'Total' : '전체 상담', list.total],
          [locale === 'en' ? 'In Progress' : '진행 중', pendingCount],
          [locale === 'en' ? 'Answered' : '답변 완료', answeredCount],
          [locale === 'en' ? 'Closed' : '종료·취소', closedCount],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-border-subtle bg-surface-subtle p-5">
            <span className="text-xs text-text-muted">{label}</span>
            <strong className="mt-1 block text-3xl font-black tabular-nums text-brand-teal">
              {value}
            </strong>
          </div>
        ))}
      </div>

      <section className="mt-8 rounded-xl border border-border-subtle bg-surface-page p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-xl font-extrabold text-brand-navy">
            {locale === 'en' ? 'My consultations' : '나의 상담 내역'}
          </h2>
          <Link
            href="/consultations/apply"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-4 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {locale === 'en' ? 'New consultation +' : '새 상담 신청 +'}
          </Link>
        </div>

        {list.items.length === 0 ? (
          <div className="mt-6 rounded-lg bg-surface-subtle p-8 text-center text-sm text-text-muted">
            {locale === 'en' ? 'No consultations yet.' : '등록된 상담 내역이 없습니다.'}
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-surface-subtle text-xs text-brand-navy">
                <tr>
                  <th className="border-b border-border-subtle px-3 py-2.5 font-bold">
                    {locale === 'en' ? 'No.' : '접수번호'}
                  </th>
                  <th className="border-b border-border-subtle px-3 py-2.5 font-bold">
                    {locale === 'en' ? 'Category' : '세목'}
                  </th>
                  <th className="border-b border-border-subtle px-3 py-2.5 font-bold">
                    {locale === 'en' ? 'Subject' : '제목'}
                  </th>
                  <th className="border-b border-border-subtle px-3 py-2.5 font-bold">
                    {locale === 'en' ? 'Status' : '상태'}
                  </th>
                  <th className="border-b border-border-subtle px-3 py-2.5 font-bold">
                    {locale === 'en' ? 'Date' : '접수일'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((item) => {
                  const st = CONSULT_STATUS_META[item.status] ?? CONSULT_STATUS_META.RECEIVED!;
                  return (
                    <tr key={item.consultId} className="border-b border-border-subtle last:border-0 hover:bg-surface-subtle">
                      <td className="px-3 py-3 font-mono text-xs tabular-nums text-text-muted">
                        {item.publicNo}
                      </td>
                      <td className="px-3 py-3 text-xs font-bold text-brand-teal">
                        {getCategoryLabel(item.categoryCode, locale)}
                      </td>
                      <td className="px-3 py-3 font-bold text-brand-navy">
                        <Link
                          href={`/me/consultations/${item.consultId}`}
                          className="hover:text-brand-teal hover:underline"
                        >
                          {item.subject}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${st.badgeClass}`}>
                          <span aria-hidden="true">{st.icon}</span> {locale === 'en' ? st.en : st.ko}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs tabular-nums text-text-muted">
                        {item.createdAt.slice(0, 10)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AccountSettingsClient locale={locale} initialName={member.name} />
    </div>
  );
}
