import React from 'react';
import type { Metadata } from 'next';
import './globals.css';
import { getMessages } from '@/i18n/dictionary';
import { getServerLocale } from '@/i18n/locale';
import { listPublicServices } from '@/server/content/public-read-service';
import { getPool } from '@/server/db/client';
import { getSessionFromServerCookies } from '@/server/security/session';
import { SingleRowHeader } from '@/components/layout/SingleRowHeader';
import { Footer } from '@/components/layout/Footer';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '세무회계 혜윰 | HEYUM TAX & ACCOUNTING',
  description: '개인부터 사업자까지 온라인 세무상담, 업종별 세무 기장, 세무정보 및 상담사례를 제공하는 세무회계 혜윰입니다.',
};

async function getCurrentMemberSummary(): Promise<{ name: string; loginId: string } | null> {
  try {
    const session = await getSessionFromServerCookies();
    if (!session || session.subjectType !== 'MEMBER' || !session.memberId || session.authStage !== 'ACTIVE') {
      return null;
    }
    const res = await getPool().query<{ name: string; login_id: string | null; status: string }>(
      `SELECT name, login_id, status FROM member WHERE member_id = $1 LIMIT 1`,
      [session.memberId.toString()],
    );
    const row = res.rows[0];
    if (!row || row.status !== 'ACTIVE' || !row.login_id) return null;
    return { name: row.name, loginId: row.login_id };
  } catch {
    return null;
  }
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getServerLocale();
  const messages = getMessages(locale);
  const [services, member] = await Promise.all([
    listPublicServices(locale).catch(() => []),
    getCurrentMemberSummary(),
  ]);

  return (
    <html lang={locale}>
      <body className="min-h-dvh bg-surface-page text-brand-navy antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-brand-navy focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white"
        >
          {messages.nav.skipToContent}
        </a>
        <SingleRowHeader locale={locale} messages={messages} services={services} member={member} />
        <main id="main-content" className="min-h-[62vh]">
          {children}
        </main>
        <Footer messages={messages} />
      </body>
    </html>
  );
}
