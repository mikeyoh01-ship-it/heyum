import React from 'react';
import Link from 'next/link';
import { AuthBrandHeader } from '@/components/forms/AuthFormParts';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { GuestLookupClient } from './GuestLookupClient';

export const dynamic = 'force-dynamic';

export default async function GuestLookupPage({
  searchParams,
}: {
  searchParams: Promise<{ publicNo?: string }>;
}) {
  const sp = await searchParams;
  const locale = await getServerLocale();
  const m = getMessages(locale);

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 md:px-6">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko={m.brand.ko} en={m.brand.en} />
        <h1 className="text-2xl font-black text-brand-navy">
          {locale === 'en' ? 'Guest consultation lookup' : '비회원 상담 조회'}
        </h1>
        <p className="mt-1.5 mb-5 text-sm text-text-muted">
          {locale === 'en'
            ? 'Enter your consultation number and email to verify and view your single private consultation.'
            : '접수번호와 신청 시 사용한 이메일로 인증하면 해당 1건의 비밀 상담만 안전하게 조회합니다.'}
        </p>

        <GuestLookupClient locale={locale} initialPublicNo={sp.publicNo ?? ''} />

        <div className="mt-6 flex flex-wrap gap-3 border-t border-border-subtle pt-5 text-xs">
          <Link href="/guest/apply" className="font-bold text-brand-teal hover:underline">
            {locale === 'en' ? 'New guest consultation' : '비회원 새 상담 신청'}
          </Link>
          <span className="text-text-muted">·</span>
          <Link href="/login" className="font-bold text-brand-navy hover:underline">
            {m.nav.login}
          </Link>
        </div>
      </div>
    </div>
  );
}
