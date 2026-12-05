import React, { Suspense } from 'react';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { getActivePolicy } from '@/server/content/public-read-service';
import { RegisterFormClient } from './RegisterFormClient';

export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const [terms, privacy] = await Promise.all([
    getActivePolicy('TERMS', locale),
    getActivePolicy('MEMBER_PRIVACY', locale),
  ]);

  return (
    <Suspense>
      <RegisterFormClient
        brandKo={m.brand.ko}
        brandEn={m.brand.en}
        locale={locale}
        termsBody={terms?.body ?? ''}
        privacyBody={privacy?.body ?? ''}
      />
    </Suspense>
  );
}
