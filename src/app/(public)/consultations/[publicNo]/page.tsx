import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getServerLocale } from '@/i18n/locale';
import { getPublicConsultationByNo } from '@/server/publication/publication-service';

export const dynamic = 'force-dynamic';

export default async function PublicConsultationDetailPage({
  params,
}: {
  params: Promise<{ publicNo: string }>;
}) {
  const { publicNo } = await params;
  const locale = await getServerLocale();
  const item = await getPublicConsultationByNo(publicNo, locale);

  if (!item) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6">
      <Link
        href="/consultations"
        className="inline-flex min-h-11 items-center text-sm font-bold text-brand-teal hover:underline"
      >
        ← {locale === 'en' ? 'Back to consultation board' : '온라인 상담 목록으로'}
      </Link>

      {item.isFallbackLocale && (
        <div className="mt-4 rounded-lg border-l-4 border-brand-teal bg-surface-soft p-3 text-xs text-brand-navy">
          English editorial version is in review — displaying the approved Korean edition.
        </div>
      )}

      <article className="mt-4 rounded-xl border border-border-subtle bg-surface-page p-7">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-surface-soft px-3 py-1 font-bold text-brand-teal">
            {item.categoryTitle}
          </span>
          <span className="font-mono tabular-nums text-text-muted">{item.publicNo}</span>
          <span className="tabular-nums text-text-muted">{item.publishedAt.slice(0, 10)}</span>
        </div>

        <h1 className="mt-4 text-2xl font-black text-brand-navy md:text-3xl">{item.title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-text-muted">{item.summary}</p>

        <section className="mt-8 rounded-xl border border-border-subtle bg-surface-subtle p-6">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-teal">
            {locale === 'en' ? 'Question summary (Anonymized)' : '문의 요지 (비식별 검수본)'}
          </h2>
          <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed text-brand-navy">
            {item.questionSummary}
          </p>
        </section>

        <section className="mt-6 rounded-xl border border-border-subtle bg-surface-soft p-6">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-navy">
            {locale === 'en' ? 'Tax Accountant Review' : '세무사 검토 답변'}
          </h2>
          <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed text-brand-navy">
            {item.answerSummary}
          </p>
        </section>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border-subtle pt-6">
          <p className="text-xs text-text-muted">
            {locale === 'en'
              ? 'This summary is anonymized and reviewed. Individual tax obligations depend on specific facts.'
              : '본 공개 상담은 개인정보를 제거한 검수본이며, 실제 신고 적용은 개별 사실관계 검토가 필요합니다.'}
          </p>
          <Link
            href={`/consultations/apply?category=${encodeURIComponent(item.categoryCode)}`}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {locale === 'en' ? 'Request similar consultation' : '유사 세무 상담 신청'}
          </Link>
        </div>
      </article>
    </div>
  );
}
