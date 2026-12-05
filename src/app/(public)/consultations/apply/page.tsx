import React from 'react';
import Link from 'next/link';
import { getServerLocale } from '@/i18n/locale';
import { getActiveServerMember } from '@/server/auth/ssr-guards';
import {
  getCategoryLabel,
  getPublicService,
  listPublicServices,
} from '@/server/content/public-read-service';
import { MemberApplyFormClient } from './MemberApplyFormClient';

export const dynamic = 'force-dynamic';

export default async function ConsultationApplyPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; service?: string }>;
}) {
  const sp = await searchParams;
  const locale = await getServerLocale();
  const [member, services] = await Promise.all([
    getActiveServerMember(),
    listPublicServices(locale),
  ]);

  const category = sp.category?.toUpperCase() || '';
  const serviceCode = sp.service || '';
  const svc = serviceCode ? await getPublicService(serviceCode, locale) : null;

  const qs = new URLSearchParams();
  if (category) qs.set('category', category);
  if (serviceCode) qs.set('service', serviceCode);
  const currentPath = `/consultations/apply${qs.toString() ? `?${qs.toString()}` : ''}`;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6">
      <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
        HEYUM CONSULTATION
      </span>
      <h1 className="mt-2 text-3xl font-black text-brand-navy">
        {locale === 'en' ? 'Request a consultation' : '온라인 상담 신청'}
      </h1>

      {(category || svc) && (
        <div
          data-testid="selected-consult-context"
          className="mt-4 rounded-lg border-l-4 border-brand-teal bg-surface-soft p-4 text-sm text-brand-navy"
        >
          {category && (
            <p>
              <strong>{locale === 'en' ? 'Selected category' : '선택 세무 분야'}:</strong>{' '}
              {getCategoryLabel(category, locale)}
            </p>
          )}
          {svc && (
            <p className="mt-1">
              <strong>{locale === 'en' ? 'Selected service' : '선택 서비스'}:</strong> {svc.title}
            </p>
          )}
        </div>
      )}

      {!member ? (
        <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="rounded-xl border border-border-subtle bg-surface-page p-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? 'Member consultation' : '회원 상담 신청'}
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              {locale === 'en'
                ? 'Track consultation status, replies, and follow-up questions in My Page.'
                : '로그인 후 마이페이지에서 진행 상태, 전문가 답변, 후속 문의를 통합 관리합니다.'}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href={`/login?returnTo=${encodeURIComponent(currentPath)}`}
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
              >
                {locale === 'en' ? 'Sign in' : '로그인'}
              </Link>
              <Link
                href={`/register?returnTo=${encodeURIComponent(currentPath)}`}
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-5 text-sm font-bold text-brand-navy hover:border-brand-teal"
              >
                {locale === 'en' ? 'Sign up' : '회원가입'}
              </Link>
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-surface-page p-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? 'Guest private consultation' : '비회원 비밀 상담'}
            </h2>
            <p className="mt-2 text-sm text-text-muted">
              {locale === 'en'
                ? 'Verify email once to submit a private consultation and look up replies by consultation number.'
                : '회원가입 없이 이메일 6자리 인증만으로 비밀 상담을 신청하고 접수번호로 답변을 조회합니다.'}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                href={`/guest/apply${qs.toString() ? `?${qs.toString()}` : ''}`}
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-5 text-sm font-bold text-white hover:bg-brand-teal"
              >
                {locale === 'en' ? 'Apply as guest' : '비회원 상담 신청'}
              </Link>
              <Link
                href="/guest/lookup"
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-5 text-sm font-bold text-brand-navy hover:border-brand-teal"
              >
                {locale === 'en' ? 'Guest lookup' : '비회원 상담 조회'}
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <MemberApplyFormClient
          locale={locale}
          initialCategory={category || svc?.categoryCode || 'INCOME_TAX'}
          initialService={serviceCode}
          services={services.map((s) => ({
            code: s.code,
            title: s.title,
            categoryCode: s.categoryCode,
          }))}
        />
      )}
    </div>
  );
}
