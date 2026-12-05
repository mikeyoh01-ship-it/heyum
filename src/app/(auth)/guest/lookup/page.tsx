import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { AuthBrandHeader } from '@/components/forms/AuthFormParts';

export const dynamic = 'force-dynamic';

export default async function GuestLookupPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);

  return (
    <div className="mx-auto max-w-xl px-4 py-12 md:px-6">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko={m.brand.ko} en={m.brand.en} />
        <h1 className="text-2xl font-black text-brand-navy">
          {locale === 'en' ? 'Guest consultation lookup' : '비회원 상담 조회'}
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          {locale === 'en'
            ? 'Consultation number + email OTP verification for single-consultation lookup activates in Plan 2.'
            : '접수번호와 이메일 6자리 일회용 인증번호를 통한 비회원 단건 조회 기능은 Plan 2에서 활성화됩니다.'}
        </p>
        <div className="mt-6 flex gap-3">
          <Link
            href="/login"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {m.nav.login}
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-5 text-sm font-bold text-brand-navy hover:border-brand-teal"
          >
            {m.nav.home}
          </Link>
        </div>
      </div>
    </div>
  );
}
