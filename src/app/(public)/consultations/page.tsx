import React from 'react';
import Link from 'next/link';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { listPublicConsultations } from '@/server/content/public-read-service';

export const dynamic = 'force-dynamic';

export default async function ConsultationsPage() {
  const locale = await getServerLocale();
  const m = getMessages(locale);
  const items = await listPublicConsultations(locale, 30);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
            HEYUM CONSULTATION
          </span>
          <h1 className="mt-2 text-3xl font-black text-brand-navy">
            {locale === 'en' ? 'Online consultation board' : '온라인 상담 게시판'}
          </h1>
          <p className="mt-2 text-sm text-text-muted">
            {locale === 'en'
              ? 'Private consultations are never shown here. Only reviewed and approved public summaries appear.'
              : '비밀 상담 원문과 첨부는 공개되지 않으며, 검수·승인된 공개 원고만 표시됩니다.'}
          </p>
        </div>
        <Link
          href="/consultations/apply"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
        >
          {locale === 'en' ? 'Request consultation +' : '상담 신청 +'}
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-border-subtle bg-surface-subtle p-10 text-center text-sm text-text-muted">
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
              {items.map((item) => (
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
    </div>
  );
}
