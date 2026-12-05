import React from 'react';
import Link from 'next/link';
import { getServerLocale } from '@/i18n/locale';
import { getActivePolicy } from '@/server/content/public-read-service';

export const dynamic = 'force-dynamic';

const KINDS = [
  { kind: 'TERMS', ko: '이용약관', en: 'Terms of service' },
  { kind: 'MEMBER_PRIVACY', ko: '회원 개인정보 동의', en: 'Member privacy consent' },
  { kind: 'GUEST_PRIVACY', ko: '비회원 개인정보 동의', en: 'Guest privacy consent' },
  { kind: 'CASE_CONSENT', ko: '사례 활용 선택 동의', en: 'Optional case consent' },
] as const;

export default async function PolicyPage({
  params,
}: {
  params: Promise<{ kind: string }>;
}) {
  const { kind } = await params;
  const locale = await getServerLocale();
  const activeKind = kind.toUpperCase();
  const policy = await getActivePolicy(activeKind, locale);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 md:px-6">
      <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
        HEYUM POLICY
      </span>
      <h1 className="mt-2 text-3xl font-black text-brand-navy">
        {locale === 'en' ? 'Terms & privacy consent' : '이용약관 및 개인정보 수집·이용 동의'}
      </h1>

      <div className="mt-6 flex flex-wrap gap-2">
        {KINDS.map((k) => (
          <Link
            key={k.kind}
            href={`/policies/${k.kind}`}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-xs font-bold ${
              activeKind === k.kind
                ? 'border-brand-teal bg-brand-teal text-white'
                : 'border-border-subtle bg-surface-page text-brand-navy hover:border-brand-teal'
            }`}
          >
            {locale === 'en' ? k.en : k.ko}
          </Link>
        ))}
      </div>

      {policy ? (
        <article className="mt-6 rounded-xl border border-border-subtle bg-surface-page p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3 text-xs text-text-muted">
            <span>Version: {policy.version}</span>
            <span>Effective: {policy.effectiveAt.slice(0, 10)}</span>
          </div>
          <div className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-brand-navy">
            {policy.body}
          </div>
        </article>
      ) : (
        <div className="mt-6 rounded-xl border border-border-subtle bg-surface-subtle p-8 text-center text-sm text-text-muted">
          {locale === 'en' ? 'Policy not found.' : '요청한 약관 문서를 찾을 수 없습니다.'}
        </div>
      )}
    </div>
  );
}
