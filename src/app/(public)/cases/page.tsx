import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { listPublicCases, listPublicCategories } from '@/server/content/public-read-service';
import { CaseIllustration } from '@/components/svg/CaseIllustration';

export const dynamic = 'force-dynamic';

export default async function CasesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const activeCategory = sp.category?.toUpperCase() || '';
  const query = sp.q?.trim() || '';

  const [categories, casesData] = await Promise.all([
    listPublicCategories(locale),
    listPublicCases({
      locale,
      category: activeCategory || undefined,
      q: query || undefined,
      size: 50,
    }),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <div className="mb-6">
        <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
          HEYUM CASE ARCHIVE
        </span>
        <h1 className="mt-2 text-3xl font-black text-brand-navy">
          {locale === 'en' ? 'Case study archive' : '상담 사례 아카이브'}
        </h1>
        <p className="mt-2 text-sm text-text-muted">
          {locale === 'en'
            ? 'Anonymized examples by tax category; default entries are fictional illustrations pending professional review.'
            : '분야별 익명화 사례 · 등록된 기본 사례는 가상 예시이며 운영 게시 전 세무사 검수를 거칩니다.'}
        </p>
      </div>

      <form action="/cases" method="GET" className="mb-5 flex max-w-xl rounded-lg border border-border-subtle bg-surface-page p-1.5">
        {activeCategory && <input type="hidden" name="category" value={activeCategory} />}
        <label htmlFor="cases-search-q" className="sr-only">
          {m.home.searchPlaceholder}
        </label>
        <input
          id="cases-search-q"
          name="q"
          type="search"
          defaultValue={query}
          placeholder={m.home.searchPlaceholder}
          className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-base text-brand-navy focus:outline-none"
        />
        <button
          type="submit"
          className="min-h-11 cursor-pointer rounded-md bg-brand-teal px-4 text-sm font-bold text-white hover:bg-brand-teal-hover"
        >
          {m.common.search}
        </button>
      </form>

      <div className="mb-7 flex flex-wrap gap-2">
        <Link
          href={query ? `/cases?q=${encodeURIComponent(query)}` : '/cases'}
          className={`inline-flex min-h-11 items-center rounded-full border px-4 text-xs font-bold transition-colors ${
            !activeCategory
              ? 'border-brand-teal bg-brand-teal text-white'
              : 'border-border-subtle bg-surface-page text-brand-navy hover:border-brand-teal'
          }`}
        >
          {m.common.all}
        </Link>
        {categories.map((cat) => {
          const href = query
            ? `/cases?category=${encodeURIComponent(cat.code)}&q=${encodeURIComponent(query)}`
            : `/cases?category=${encodeURIComponent(cat.code)}`;
          return (
            <Link
              key={cat.code}
              href={href}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 text-xs font-bold transition-colors ${
                activeCategory === cat.code
                  ? 'border-brand-teal bg-brand-teal text-white'
                  : 'border-border-subtle bg-surface-page text-brand-navy hover:border-brand-teal'
              }`}
            >
              {cat.title}
            </Link>
          );
        })}
      </div>

      {casesData.items.length === 0 ? (
        <div className="rounded-xl border border-border-subtle bg-surface-subtle p-10 text-center text-sm text-text-muted">
          {m.common.emptyCases}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {casesData.items.map((item) => (
            <Link
              key={item.id}
              href={`/cases/${item.id}`}
              data-testid={`case-card-${item.categoryCode}`}
              className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-page transition-all hover:-translate-y-0.5 hover:border-brand-teal hover:shadow-md motion-reduce:transform-none"
            >
              <div className="h-40 w-full overflow-hidden">
                <CaseIllustration illustrationKey={item.illustrationKey} />
              </div>
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-brand-teal">{item.categoryTitle}</span>
                  {item.sourceType === 'EXAMPLE' && (
                    <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-semibold text-brand-navy">
                      {m.common.exampleBadge}
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-base font-bold text-brand-navy wrap-anywhere">
                  {item.title}
                </h2>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-text-muted">
                  {item.background}
                </p>
                <span className="mt-auto pt-4 text-xs font-bold text-brand-teal">
                  {m.home.viewCase}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
