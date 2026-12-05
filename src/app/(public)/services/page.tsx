import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { listPublicServices } from '@/server/content/public-read-service';
import { ServicePhoto } from '@/components/ui/ServicePhoto';

export const dynamic = 'force-dynamic';

export default async function ServicesPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const services = await listPublicServices(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <div className="mb-10 grid grid-cols-1 items-center gap-6 rounded-2xl border border-border-subtle bg-surface-soft p-6 md:grid-cols-[1.1fr_0.9fr] md:p-8">
        <div>
          <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
            HEYUM TAX SERVICE
          </span>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-brand-navy">
            {locale === 'en' ? 'HEYUM Tax Consultation' : '세무회계 혜윰 세무서비스'}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-text-muted">
            {locale === 'en'
              ? 'Explore bookkeeping by industry, tax consulting, correction-claim reviews and practical tax services.'
              : '업종별 세무 기장과 컨설팅, 경정청구 상담, 세액 계산 준비 안내까지 실제 업무에 맞는 세무서비스를 확인해 보세요.'}
          </p>
          <div className="mt-5">
            <Link
              href="/consultations/apply"
              className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
            >
              {m.home.heroPrimaryCta} →
            </Link>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl bg-brand-mint">
          <ServicePhoto
            photoId={8292887}
            altPhotoId={7289719}
            alt={m.nav.services}
            fallbackText={m.common.photoUnavailable}
            className="h-56 w-full object-cover"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {services.map((svc, idx) => (
          <Link
            key={svc.code}
            href={`/services/${svc.code}`}
            data-testid={`service-card-${svc.code}`}
            className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-page transition-all hover:-translate-y-0.5 hover:border-brand-teal hover:shadow-md motion-reduce:transform-none"
          >
            <div className="h-48 w-full overflow-hidden bg-surface-soft">
              <ServicePhoto
                photoId={svc.photoId}
                altPhotoId={svc.altPhotoId}
                alt={svc.title}
                fallbackText={m.common.photoUnavailable}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex flex-1 flex-col p-5">
              <span className="text-xs font-extrabold tracking-wider text-brand-teal">
                0{idx + 1} / TAX SERVICE
              </span>
              <h2 className="mt-1.5 text-lg font-bold text-brand-navy">{svc.title}</h2>
              <p className="mt-2 flex-1 text-sm text-text-muted">{svc.summary}</p>
              <span className="mt-4 text-xs font-bold text-brand-teal">
                {locale === 'en' ? 'Learn more →' : '상세보기 →'}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
