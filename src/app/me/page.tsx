import React from 'react';
import Link from 'next/link';
import { getServerLocale } from '@/i18n/locale';
import { getPool } from '@/server/db/client';
import { getSessionFromServerCookies } from '@/server/security/session';

export const dynamic = 'force-dynamic';

export default async function MyPage() {
  const locale = await getServerLocale();
  const session = await getSessionFromServerCookies();

  if (!session || session.subjectType !== 'MEMBER' || !session.memberId || session.authStage !== 'ACTIVE') {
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

  const mRes = await getPool().query<{ name: string; email_norm: string; login_id: string }>(
    `SELECT name, email_norm, login_id FROM member WHERE member_id = $1 LIMIT 1`,
    [session.memberId.toString()],
  );
  const member = mRes.rows[0];

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6">
      <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">MY PAGE</span>
      <h1 className="mt-2 text-3xl font-black text-brand-navy">
        {locale === 'en' ? 'My page' : '마이페이지'}
      </h1>
      {member && (
        <p className="mt-2 text-sm text-text-muted" data-testid="mypage-member-info">
          {member.name} ({member.login_id}) · {member.email_norm}
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {[
          [locale === 'en' ? 'Total' : '전체 상담', 0],
          [locale === 'en' ? 'Pending' : '답변 대기', 0],
          [locale === 'en' ? 'Answered' : '답변 완료', 0],
          [locale === 'en' ? 'Closed' : '상담 종료', 0],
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
        <div className="mt-6 rounded-lg bg-surface-subtle p-8 text-center text-sm text-text-muted">
          {locale === 'en' ? 'No consultations yet.' : '등록된 상담 내역이 없습니다.'}
        </div>
      </section>
    </div>
  );
}
