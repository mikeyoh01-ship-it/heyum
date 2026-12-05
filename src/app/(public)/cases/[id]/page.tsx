import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { getPublicCase } from '@/server/content/public-read-service';
import { CaseIllustration } from '@/components/svg/CaseIllustration';

export const dynamic = 'force-dynamic';

export default async function CaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const item = await getPublicCase(id, locale);
  if (!item) notFound();

  const applyHref = `/consultations/apply?category=${encodeURIComponent(item.categoryCode)}`;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6">
      <Link href="/cases" className="mb-4 inline-flex min-h-11 items-center text-sm font-bold text-brand-teal hover:underline">
        {locale === 'en' ? '← Case studies' : '← 사례 목록'}
      </Link>

      {item.isFallbackLocale && (
        <div className="mb-4 rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-sm text-text-muted">
          {m.common.fallbackNotice}
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="text-xs font-extrabold text-brand-teal">{item.categoryTitle}</span>
        {item.sourceType === 'EXAMPLE' && (
          <span className="rounded-full bg-surface-soft px-2.5 py-0.5 text-xs font-semibold text-brand-navy">
            {m.common.exampleBadge}
          </span>
        )}
      </div>

      <h1 className="mt-2 text-3xl font-black text-brand-navy">{item.title}</h1>
      <p className="mt-2 text-xs text-text-muted">
        {item.effectiveDate ?? '2026-11-30'}
      </p>

      <div className="my-6 h-52 overflow-hidden rounded-2xl md:h-64">
        <CaseIllustration illustrationKey={item.illustrationKey} />
      </div>

      <section className="mt-6">
        <h2 className="text-lg font-extrabold text-brand-navy">
          {locale === 'en' ? 'Background' : '상담 배경'}
        </h2>
        <div className="mt-2 whitespace-pre-wrap rounded-xl bg-surface-subtle p-5 text-sm leading-relaxed text-brand-navy">
          {item.background}
        </div>
      </section>

      <section className="mt-6">
        <h2 className="text-lg font-extrabold text-brand-navy">
          {locale === 'en' ? 'Review notes' : '검토 의견'}
        </h2>
        <div className="mt-2 whitespace-pre-wrap rounded-xl border-l-4 border-brand-teal bg-surface-soft p-5 text-sm leading-relaxed text-brand-navy">
          {item.review}
        </div>
      </section>

      <p className="mt-6 rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-xs text-text-muted">
        {m.common.disclaimer}
      </p>

      <div className="mt-6">
        <Link
          href={applyHref}
          data-testid="case-apply-cta"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
        >
          {m.common.applyRelated}
        </Link>
      </div>
    </div>
  );
}
