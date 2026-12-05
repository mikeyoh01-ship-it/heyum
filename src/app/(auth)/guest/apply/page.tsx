import React from 'react';
import { AuthBrandHeader } from '@/components/forms/AuthFormParts';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { GuestApplyClient } from './GuestApplyClient';

export const dynamic = 'force-dynamic';

export default async function GuestApplyPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const sp = await searchParams;
  const locale = await getServerLocale();
  const m = getMessages(locale);

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 md:px-6">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko={m.brand.ko} en={m.brand.en} />
        <h1 className="mb-4 text-2xl font-black text-brand-navy">
          {locale === 'en' ? 'Guest private consultation' : '비회원 비밀 상담 신청'}
        </h1>
        <GuestApplyClient locale={locale} initialCategory={sp.category?.toUpperCase() || 'INCOME_TAX'} />
      </div>
    </div>
  );
}
