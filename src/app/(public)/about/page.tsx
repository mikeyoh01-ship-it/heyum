import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';

export const dynamic = 'force-dynamic';

export default async function AboutPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6">
      <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
        {m.brand.en}
      </span>
      <h1 className="mt-2 text-3xl font-black text-brand-navy">{m.nav.about}</h1>
      <p className="mt-2 text-sm text-text-muted">{m.brand.tagline}</p>

      <div className="mt-6 space-y-5 rounded-xl border border-border-subtle bg-surface-page p-6">
        <div>
          <h2 className="text-xl font-extrabold text-brand-navy">{m.brand.ko}</h2>
          <p className="mt-2 text-sm leading-relaxed text-brand-navy">
            {locale === 'en'
              ? 'Heyum Tax & Accounting connects individuals and businesses with structured online tax consultation, industry bookkeeping, and verified tax guidance.'
              : '세무회계 혜윰은 개인과 사업자의 세무 고민을 체계적인 온라인 상담과 업종별 기장·검토 서비스로 연결합니다.'}
          </p>
        </div>

        <div className="border-t border-border-subtle pt-4">
          <h3 className="text-base font-bold text-brand-navy">
            {locale === 'en' ? 'Office address' : '사무소 주소'}
          </h3>
          <p className="mt-1 text-sm text-brand-navy">{m.brand.address}</p>
          <p className="mt-2 text-xs text-text-muted">
            {locale === 'en'
              ? 'Lead accountant credentials and direct contact details will be published after official verification.'
              : '대표 세무사 경력·자격 및 공식 연락처는 검증 완료 후 게시됩니다.'}
          </p>
        </div>

        <div className="pt-2">
          <Link
            href="/consultations/apply"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {m.home.heroPrimaryCta}
          </Link>
        </div>
      </div>
    </div>
  );
}
