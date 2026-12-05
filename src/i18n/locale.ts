import { cookies } from 'next/headers';

export type Locale = 'ko' | 'en';
export const LOCALE_COOKIE_NAME = 'heyum_locale';

export function parseLocale(input: string | null | undefined): Locale {
  return input === 'en' ? 'en' : 'ko';
}

export async function getServerLocale(): Promise<Locale> {
  const store = await cookies();
  return parseLocale(store.get(LOCALE_COOKIE_NAME)?.value);
}
