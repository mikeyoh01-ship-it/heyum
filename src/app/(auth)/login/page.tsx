import React, { Suspense } from 'react';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { LoginFormClient } from './LoginFormClient';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);

  return (
    <Suspense>
      <LoginFormClient brandKo={m.brand.ko} brandEn={m.brand.en} locale={locale} />
    </Suspense>
  );
}
