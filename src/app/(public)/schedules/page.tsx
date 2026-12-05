import React from 'react';
import { getServerLocale } from '@/i18n/locale';
import { listPublicSchedules } from '@/server/content/public-read-service';

export const dynamic = 'force-dynamic';

export default async function SchedulesPage() {
  const locale = await getServerLocale();
  const schedules = await listPublicSchedules(locale);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 md:px-6">
      <span className="text-xs font-extrabold tracking-[0.16em] text-brand-teal">
        HEYUM TAX CALENDAR
      </span>
      <h1 className="mt-2 text-3xl font-black text-brand-navy">
        {locale === 'en' ? 'Tax calendar' : '세무 일정'}
      </h1>
      <p className="mt-2 text-sm text-text-muted">
        {locale === 'en'
          ? 'Approved statutory filing schedules with official National Tax Service references.'
          : '게시 승인된 주요 세목별 신고·납부 일정과 공식 출처 안내입니다.'}
      </p>

      <div className="mt-6 rounded-lg border-l-4 border-brand-teal bg-surface-subtle p-4 text-xs text-text-muted">
        {locale === 'en'
          ? 'Deadlines vary by tax period, taxpayer type, and public holidays. Always verify with the National Tax Service.'
          : '세목별 신고 기한은 과세기간, 사업자 유형, 공휴일 등으로 달라질 수 있어 공식 국세청·홈택스 공지를 함께 확인하세요.'}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        {schedules.map((s) => (
          <article key={s.id} className="rounded-xl border border-border-subtle bg-surface-page p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-brand-teal">{s.categoryTitle}</span>
              <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-bold tabular-nums text-brand-navy">
                {s.dueDate}
              </span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-brand-navy">{s.title}</h2>
            <p className="mt-1 text-sm text-text-muted">{s.target}</p>
            <p className="mt-2 text-xs text-text-muted">{s.note}</p>
            <a
              href={s.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-11 items-center text-xs font-bold text-brand-teal hover:underline"
            >
              {locale === 'en' ? 'Official NTS source ↗' : '국세청 공식 근거 확인 ↗'}
            </a>
          </article>
        ))}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <a
          href="https://www.nts.go.kr/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
        >
          {locale === 'en' ? 'National Tax Service ↗' : '국세청 세무 일정 확인 ↗'}
        </a>
        <a
          href="https://www.hometax.go.kr/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-5 text-sm font-bold text-brand-navy hover:border-brand-teal"
        >
          {locale === 'en' ? 'HomeTax ↗' : '홈택스 ↗'}
        </a>
      </div>
    </div>
  );
}
