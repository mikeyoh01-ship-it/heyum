import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { getPublicGuide, listPublicGuides } from '@/server/content/public-read-service';
import { ServicePhoto } from '@/components/ui/ServicePhoto';

export const dynamic = 'force-dynamic';

export default async function GuideDetailPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const locale = await getServerLocale();
  const m = getMessages(locale);

  const [guides, guide] = await Promise.all([
    listPublicGuides(locale),
    getPublicGuide(code, locale),
  ]);
  if (!guide) notFound();

  const applyHref = `/consultations/apply?category=${encodeURIComponent(guide.categoryCode)}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <nav aria-label="Breadcrumb" className="mb-5 text-xs text-text-muted">
        <Link href="/" className="font-bold text-brand-teal hover:underline">
          {m.nav.home}
        </Link>{' '}
        /{' '}
        <Link href="/guides" className="font-bold text-brand-teal hover:underline">
          {m.nav.guides}
        </Link>{' '}
        / <span>{guide.title}</span>
      </nav>

      <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="rounded-xl border border-border-subtle bg-surface-page p-4 md:sticky md:top-24">
          <h2 className="mb-3 px-2 text-sm font-extrabold text-brand-navy">{m.nav.guides}</h2>
          <ul className="flex gap-1 overflow-x-auto md:flex-col">
            {guides.map((g) => (
              <li key={g.code} className="shrink-0">
                <Link
                  href={`/guides/${g.code}`}
                  aria-current={g.code === guide.code ? 'page' : undefined}
                  className={`flex min-h-11 items-center justify-between rounded-md px-3 text-sm ${
                    g.code === guide.code
                      ? 'bg-brand-mint font-bold text-brand-teal'
                      : 'text-brand-navy hover:bg-surface-subtle'
                  }`}
                >
                  <span>{g.title}</span>
                  <span aria-hidden="true" className="hidden md:inline">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>

        <article className="min-w-0 space-y-6">
          {guide.isFallbackLocale && (
            <div className="rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-sm text-text-muted">
              {m.common.fallbackNotice}
            </div>
          )}

          <div className="grid grid-cols-1 items-center gap-6 rounded-2xl bg-surface-soft p-6 md:grid-cols-[1fr_260px]">
            <div>
              <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
                HEYUM TAX GUIDE
              </span>
              <h1 className="mt-2 text-3xl font-black text-brand-navy">{guide.title}</h1>
              <p className="mt-3 text-sm leading-relaxed text-brand-navy">{guide.summary}</p>
            </div>
            <div className="overflow-hidden rounded-xl bg-brand-mint">
              <ServicePhoto
                photoId={guide.photoId}
                alt={guide.title}
                fallbackText={m.common.photoUnavailable}
                className="h-44 w-full object-cover"
              />
            </div>
          </div>

          <div className="rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-xs text-text-muted">
            {locale === 'en'
              ? `General Korean tax guidance (reference date: ${guide.effectiveDate ?? '2026-11-28'}). Applicability varies by tax year and individual facts.`
              : `일반적인 한국 세무 안내 · 기준일 ${guide.effectiveDate ?? '2026-11-28'}. 실제 적용은 귀속연도·법령 개정·개별 요건에 따라 달라집니다.`}
          </div>

          <section className="border-b border-border-subtle pb-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? '01. Who needs to file' : '01. 과세·신고 대상'}
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-brand-navy">
              {guide.targets.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>

          <section className="border-b border-border-subtle pb-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? '02. Filing and payment' : '02. 신고·납부 시기'}
            </h2>
            <p className="mt-3 rounded-lg border-l-4 border-brand-teal bg-surface-soft p-4 text-sm text-brand-navy">
              {guide.deadline}
            </p>
          </section>

          <section className="border-b border-border-subtle pb-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? '03. Calculation process' : '03. 계산 및 처리 구조'}
            </h2>
            <p className="mt-3 rounded-lg border-l-4 border-brand-teal bg-surface-soft p-4 text-sm text-brand-navy">
              {guide.formula}
            </p>
          </section>

          <section className="border-b border-border-subtle pb-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? '04. Deductions and review' : '04. 공제 및 주요 검토사항'}
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-brand-navy">
              {guide.deductions.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </section>

          <section className="border-b border-border-subtle pb-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? '05. Supporting documents' : '05. 상담·신고 준비 서류'}
            </h2>
            <div className="mt-3 divide-y divide-border-subtle">
              {guide.documents.map((doc) => (
                <label key={doc} className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
                  <input type="checkbox" className="size-4 accent-brand-teal" />
                  <span>{doc}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="border-b border-border-subtle pb-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? '06. FAQ' : '06. 자주 묻는 질문'}
            </h2>
            <div className="mt-3 space-y-2">
              {guide.faqs.map(([q, a]) => (
                <details key={q} className="rounded-lg border border-border-subtle p-4">
                  <summary className="cursor-pointer font-bold text-brand-navy">{q}</summary>
                  <p className="mt-2 text-sm text-text-muted">{a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="flex flex-wrap gap-3">
            <a
              href={guide.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-4 text-sm font-bold text-brand-navy hover:border-brand-teal"
            >
              {locale === 'en' ? 'Official guidance ↗' : '공식 안내 ↗'}
            </a>
            <a
              href="https://www.hometax.go.kr/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-4 text-sm font-bold text-brand-navy hover:border-brand-teal"
            >
              {locale === 'en' ? 'HomeTax ↗' : '홈택스 ↗'}
            </a>
          </section>

          <div className="rounded-xl bg-surface-soft p-6">
            <h2 className="text-xl font-extrabold text-brand-navy">
              {locale === 'en' ? 'Need advice for your circumstances?' : '개별 상황에 맞는 상담이 필요하신가요?'}
            </h2>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href={applyHref}
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
              >
                {guide.title} {locale === 'en' ? 'Consultation →' : '상담 신청 →'}
              </Link>
              <Link
                href={`/cases?category=${encodeURIComponent(guide.categoryCode)}`}
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface-page px-5 text-sm font-bold text-brand-navy hover:border-brand-teal"
              >
                {locale === 'en' ? 'Related cases' : '관련 상담사례'}
              </Link>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}
