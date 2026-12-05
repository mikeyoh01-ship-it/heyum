import React, { Suspense } from 'react';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { PasswordResetClient } from './PasswordResetClient';

export const dynamic = 'force-dynamic';

export default async function PasswordResetPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);

  return (
    <Suspense>
      <PasswordResetClient brandKo={m.brand.ko} brandEn={m.brand.en} locale={locale} />
    </Suspense>
  );
}
