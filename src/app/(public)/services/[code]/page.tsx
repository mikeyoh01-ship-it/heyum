import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { getPublicService } from '@/server/content/public-read-service';
import { ServicePhoto } from '@/components/ui/ServicePhoto';

export const dynamic = 'force-dynamic';

export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const svc = await getPublicService(code, locale);
  if (!svc) notFound();

  const applyHref = `/consultations/apply?category=${encodeURIComponent(svc.categoryCode)}&service=${encodeURIComponent(svc.code)}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <Link href="/services" className="mb-4 inline-flex min-h-11 items-center text-sm font-bold text-brand-teal hover:underline">
        {locale === 'en' ? '← All tax services' : '← 전체 세무 서비스'}
      </Link>

      {svc.isFallbackLocale && (
        <div className="mb-4 rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-sm text-text-muted">
          {m.common.fallbackNotice}
        </div>
      )}

      <div className="grid grid-cols-1 items-center gap-6 rounded-2xl bg-surface-soft p-6 md:grid-cols-[1.2fr_1fr] md:p-8">
        <div>
          <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
            HEYUM TAX SERVICE
          </span>
          <h1 className="mt-2 text-3xl font-black text-brand-navy">{svc.title}</h1>
          <p className="mt-3 text-base leading-relaxed text-text-muted">{svc.summary}</p>
          <div className="mt-5">
            <Link
              href={applyHref}
              data-testid="service-apply-cta"
              className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
            >
              {locale === 'en' ? 'Request consultation →' : '이 서비스 상담 신청 →'}
            </Link>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl bg-brand-mint">
          <ServicePhoto
            photoId={svc.photoId}
            altPhotoId={svc.altPhotoId}
            alt={svc.title}
            fallbackText={m.common.photoUnavailable}
            className="h-56 w-full object-cover"
          />
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 items-start gap-6 md:grid-cols-[1.35fr_0.95fr]">
        <article className="rounded-xl border border-border-subtle bg-surface-page p-6">
          <h2 className="text-xl font-extrabold text-brand-navy">
            {locale === 'en' ? 'Key tax management tasks' : '주요 세무관리 업무'}
          </h2>
          <div className="mt-4 divide-y divide-border-subtle">
            {svc.topics.map((t, idx) => (
              <div key={t.title} className="flex gap-4 py-4">
                <span className="h-fit rounded-lg bg-surface-soft px-2.5 py-1 text-xs font-extrabold text-brand-teal">
                  0{idx + 1}
                </span>
                <div>
                  <h3 className="text-base font-bold text-brand-navy">{t.title}</h3>
                  <p className="mt-1 text-sm text-text-muted">{t.body}</p>
                </div>
              </div>
            ))}
          </div>

          <h2 className="mt-6 text-xl font-extrabold text-brand-navy">
            {locale === 'en' ? 'Documents for consultation' : '상담 시 준비자료'}
          </h2>
          <p className="mt-2 text-sm text-brand-navy">{svc.docs}</p>
          <p className="mt-4 rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-xs text-text-muted">
            {m.common.disclaimer}
          </p>
        </article>

        <aside className="rounded-xl border border-border-subtle bg-surface-subtle p-6">
          <span className="text-xs font-extrabold tracking-wider text-brand-teal">
            {m.brand.ko} · {svc.title}
          </span>
          <h3 className="mt-2 text-lg font-bold text-brand-navy">
            {locale === 'en' ? 'Tailored tax support for your business' : '업종과 상황에 맞춘 맞춤형 세무 지원'}
          </h3>
          <p className="mt-2 text-sm text-text-muted">
            {locale === 'en'
              ? 'Check the core points and request an online consultation directly.'
              : '해당 서비스의 핵심 포인트를 확인하고 온라인 상담을 바로 신청해 보세요.'}
          </p>
          <Link
            href={applyHref}
            className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-4 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {locale === 'en' ? 'Quick consultation' : '빠른 상담 신청'}
          </Link>
        </aside>
      </div>
    </div>
  );
}
