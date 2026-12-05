import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { listPublicGuides } from '@/server/content/public-read-service';
import { TaxMotionVisual } from '@/components/svg/TaxMotionCard';

export const dynamic = 'force-dynamic';

export default async function GuidesPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const guides = await listPublicGuides(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <div className="mb-8">
        <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
          HEYUM TAX GUIDE
        </span>
        <h1 className="mt-2 text-3xl font-black text-brand-navy">{m.nav.guides}</h1>
        <p className="mt-2 text-sm text-text-muted">
          {locale === 'en'
            ? 'Explore filing eligibility, calculation methods and required records by tax category.'
            : '세목별 신고 대상과 계산 방법, 준비자료를 자세히 확인하세요.'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {guides.map((g) => (
          <Link
            key={g.code}
            href={`/guides/${g.code}`}
            className="group flex flex-col rounded-xl border border-border-subtle bg-surface-page p-4 transition-all hover:border-brand-teal hover:shadow-md"
          >
            <TaxMotionVisual categoryCode={g.categoryCode} />
            <h2 className="mt-3 text-base font-bold text-brand-navy">{g.title}</h2>
            <p className="mt-1.5 line-clamp-3 flex-1 text-xs leading-relaxed text-text-muted">
              {g.summary}
            </p>
            <span className="mt-3 text-xs font-bold text-brand-teal">
              {locale === 'en' ? 'View guide →' : '상세정보 보기 →'}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
