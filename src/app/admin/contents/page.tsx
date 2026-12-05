import React from 'react';
import { redirect } from 'next/navigation';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import { listAdminContents } from '@/server/content/admin-cms-service';

export const dynamic = 'force-dynamic';

export default async function AdminContentsPage() {
  const admin = await getActiveServerAdmin();
  if (!admin) redirect('/admin/login');
  if (!admin.roles.some((r) => ['CONTENT_EDITOR', 'REVIEWER', 'OPS_ADMIN'].includes(r))) {
    return <p className="text-sm font-bold text-status-danger">콘텐츠 CMS 권한이 없습니다.</p>;
  }

  const list = await listAdminContents({ page: 1, size: 50 });

  return (
    <div className="space-y-4">
      <div className="border-b border-border-subtle pb-3">
        <h1 className="text-xl font-black text-brand-navy">콘텐츠 CMS (A05)</h1>
        <p className="text-xs text-text-muted">
          세무정보·서비스·세무일정·약관의 한영 승인본(`content_release`) 현황.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-surface-subtle text-brand-navy">
            <tr>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">유형</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">코드</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">국문 제목</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">영문 제목</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">상태</th>
              <th className="border-b border-border-subtle px-3 py-2.5 font-bold">버전</th>
            </tr>
          </thead>
          <tbody>
            {list.items.map((item) => (
              <tr key={item.contentId} className="border-b border-border-subtle last:border-0">
                <td className="px-3 py-2.5 font-mono font-bold text-brand-teal">{item.kind}</td>
                <td className="px-3 py-2.5 font-mono text-text-muted">{item.code}</td>
                <td className="px-3 py-2.5 font-bold text-brand-navy">{item.koTitle ?? '-'}</td>
                <td className="px-3 py-2.5 text-brand-navy">{item.enTitle ?? '미작성'}</td>
                <td className="px-3 py-2.5 font-mono">{item.status}</td>
                <td className="px-3 py-2.5 tabular-nums">v{item.version}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
