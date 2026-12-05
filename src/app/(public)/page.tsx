import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import {
  listPublicCases,
  listPublicCategories,
  listPublicConsultations,
} from '@/server/content/public-read-service';
import { CaseIllustration } from '@/components/svg/CaseIllustration';
import { TaxIcon } from '@/components/svg/TaxIcons';
import { ServicePhoto } from '@/components/ui/ServicePhoto';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);

  const [categories, casesData, publicConsults] = await Promise.all([
    listPublicCategories(locale),
    listPublicCases({ locale, size: 8 }),
    listPublicConsultations(locale, 5),
  ]);

  const featuredCases = casesData.items.filter((c) => c.featured).slice(0, 3);
  const homeCases = featuredCases.length > 0 ? featuredCases : casesData.items.slice(0, 3);

  return (
    <div>
      {/* Hero */}
      <section className="overflow-hidden bg-surface-soft">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-9 px-4 py-12 md:grid-cols-[1.1fr_1fr] md:px-6 md:py-16">
          <div>
            <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
              {m.home.eyebrow}
            </span>
            <h1 className="mt-3 text-balance text-3xl font-black leading-tight tracking-tight text-brand-navy md:text-5xl">
              {m.home.heroTitleLine1}
              <br />
              {m.home.heroTitleLine2}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-text-muted">
              {m.home.heroDesc}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/consultations/apply"
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-brand-teal-hover"
              >
                {m.home.heroPrimaryCta}
              </Link>
              <Link
                href="/cases"
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle bg-surface-page px-5 py-3 text-sm font-bold text-brand-navy transition-colors hover:border-brand-teal"
              >
                {m.home.heroSecondaryCta}
              </Link>
            </div>
            <form
              action="/cases"
              method="GET"
              className="mt-6 flex max-w-xl rounded-lg border border-border-subtle bg-surface-page p-1.5"
            >
              <label htmlFor="home-search-q" className="sr-only">
                {m.home.searchPlaceholder}
              </label>
              <input
                id="home-search-q"
                name="q"
                type="search"
                placeholder={m.home.searchPlaceholder}
                className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-base text-brand-navy placeholder:text-text-muted focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-11 cursor-pointer rounded-md bg-brand-teal px-4 text-sm font-bold text-white transition-colors hover:bg-brand-teal-hover"
              >
                {m.home.searchButton}
              </button>
            </form>
          </div>

          <figure className="m-0 min-w-0">
            <div className="overflow-hidden rounded-xl bg-brand-mint">
              <ServicePhoto
                photoId={7658322}
                altPhotoId={8292887}
                alt={m.home.heroPhotoAlt}
                fallbackText={m.common.photoUnavailable}
                className="h-64 w-full object-cover md:h-92"
                priority
              />
            </div>
            <figcaption className="mt-2 text-right text-xs text-text-muted">
              {m.home.heroPhotoCaption}
            </figcaption>
          </figure>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 md:px-6">
        {/* 8 Tax Categories */}
        <section className="border-b border-border-subtle py-12">
          <div className="mb-6">
            <h2 className="text-2xl font-extrabold tracking-tight text-brand-navy">
              {m.home.categoriesHeading}
            </h2>
            <p className="mt-1 text-sm text-text-muted">{m.home.categoriesSub}</p>
          </div>
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
            {categories.map((cat) => (
              <Link
                key={cat.code}
                href={`/guides/${cat.code.toLowerCase()}`}
                className="group rounded-xl border border-border-subtle bg-surface-page p-5 transition-colors hover:border-brand-teal"
              >
                <TaxIcon categoryCode={cat.code} size={40} className="mb-3 text-brand-teal" />
                <strong className="block text-base font-bold text-brand-navy">{cat.title}</strong>
                <span className="mt-1 block text-xs text-text-muted group-hover:text-brand-teal">
                  {m.home.categoriesLink}
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Recent Approved Public Consultations */}
        <section className="border-b border-border-subtle py-12">
          <div className="mb-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-brand-navy">
                {m.home.recentHeading}
              </h2>
              <p className="mt-1 text-sm text-text-muted">{m.home.recentSub}</p>
            </div>
            <Link href="/consultations" className="text-sm font-bold text-brand-teal hover:underline">
              {m.home.viewAll}
            </Link>
          </div>

          {publicConsults.length === 0 ? (
            <div className="rounded-xl border border-border-subtle bg-surface-subtle p-8 text-center text-sm text-text-muted">
              {m.common.emptyPublicConsults}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border-subtle">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-surface-subtle text-brand-navy">
                  <tr>
                    <th className="border-b border-border-subtle px-4 py-3 font-bold">No.</th>
                    <th className="border-b border-border-subtle px-4 py-3 font-bold">Title</th>
                    <th className="border-b border-border-subtle px-4 py-3 font-bold">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {publicConsults.map((item) => (
                    <tr key={item.publicNo} className="border-b border-border-subtle last:border-0">
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                        {item.publicNo}
                      </td>
                      <td className="px-4 py-3 font-bold text-brand-navy">{item.title}</td>
                      <td className="px-4 py-3 tabular-nums text-text-muted">
                        {item.publishedAt.slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Featured Case Studies */}
        <section className="border-b border-border-subtle py-12">
          <div className="mb-6 flex items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-brand-navy">
                {m.home.casesHeading}
              </h2>
              <p className="mt-1 text-sm text-text-muted">{m.home.casesSub}</p>
            </div>
            <Link href="/cases" className="text-sm font-bold text-brand-teal hover:underline">
              {m.home.viewAll}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {homeCases.map((c) => (
              <Link
                key={c.id}
                href={`/cases/${c.id}`}
                className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-page transition-all hover:-translate-y-0.5 hover:border-brand-teal hover:shadow-md motion-reduce:transform-none"
              >
                <div className="h-40 w-full overflow-hidden">
                  <CaseIllustration illustrationKey={c.illustrationKey} />
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-brand-teal">{c.categoryTitle}</span>
                    {c.sourceType === 'EXAMPLE' && (
                      <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-semibold text-brand-navy">
                        {m.common.exampleBadge}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-2 text-base font-bold text-brand-navy">{c.title}</h3>
                  <p className="mt-2 line-clamp-2 text-sm text-text-muted">{c.background}</p>
                  <span className="mt-auto pt-4 text-xs font-bold text-brand-teal">
                    {m.home.viewCase}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Guides & Calendar quick cards */}
        <section className="grid grid-cols-1 gap-5 py-12 md:grid-cols-2">
          <div className="rounded-xl border border-border-subtle bg-surface-page p-6">
            <h2 className="text-xl font-extrabold text-brand-navy">{m.home.guidesCardTitle}</h2>
            <p className="mt-2 text-sm text-text-muted">{m.home.guidesCardDesc}</p>
            <Link
              href="/guides"
              className="mt-4 inline-flex min-h-11 items-center text-sm font-bold text-brand-teal hover:underline"
            >
              {m.home.guidesCardCta}
            </Link>
          </div>
          <div className="rounded-xl border border-border-subtle bg-surface-page p-6">
            <h2 className="text-xl font-extrabold text-brand-navy">{m.home.schedulesCardTitle}</h2>
            <p className="mt-2 text-sm text-text-muted">{m.home.schedulesCardDesc}</p>
            <Link
              href="/schedules"
              className="mt-4 inline-flex min-h-11 items-center text-sm font-bold text-brand-teal hover:underline"
            >
              {m.home.schedulesCardCta}
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
