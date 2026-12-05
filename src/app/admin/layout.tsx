import React from 'react';
import Link from 'next/link';
import { getActiveServerAdmin } from '@/server/auth/ssr-guards';
import type { RoleCode } from '@/server/auth/guards';

export const dynamic = 'force-dynamic';

interface NavItem {
  href: string;
  code: string;
  label: string;
  roles: RoleCode[];
}

const ADMIN_NAV: NavItem[] = [
  {
    href: '/admin',
    code: 'A01',
    label: '대시보드',
    roles: ['INTAKE_MANAGER', 'TAX_ACCOUNTANT', 'REVIEWER', 'CONTENT_EDITOR', 'OPS_ADMIN', 'SYSTEM_ADMIN'],
  },
  {
    href: '/admin/consultations',
    code: 'A02',
    label: '상담 관리',
    roles: ['INTAKE_MANAGER', 'TAX_ACCOUNTANT', 'REVIEWER', 'OPS_ADMIN'],
  },
  {
    href: '/admin/publications',
    code: 'A03',
    label: '공개 검수',
    roles: ['REVIEWER', 'TAX_ACCOUNTANT', 'OPS_ADMIN'],
  },
  {
    href: '/admin/cases',
    code: 'A04',
    label: '상담사례',
    roles: ['TAX_ACCOUNTANT', 'CONTENT_EDITOR', 'REVIEWER', 'OPS_ADMIN'],
  },
  {
    href: '/admin/contents',
    code: 'A05',
    label: '콘텐츠 CMS',
    roles: ['CONTENT_EDITOR', 'REVIEWER', 'OPS_ADMIN'],
  },
  {
    href: '/admin/members',
    code: 'A06',
    label: '회원 관리',
    roles: ['OPS_ADMIN', 'SYSTEM_ADMIN'],
  },
  {
    href: '/admin/notifications',
    code: 'A07',
    label: '알림 관리',
    roles: ['OPS_ADMIN', 'SYSTEM_ADMIN'],
  },
  {
    href: '/admin/audit',
    code: 'A08',
    label: '감사로그',
    roles: ['SYSTEM_ADMIN', 'OPS_ADMIN'],
  },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getActiveServerAdmin();
  if (!admin) {
    return <>{children}</>;
  }

  const visibleNav = ADMIN_NAV.filter((item) =>
    item.roles.some((r) => admin.roles.includes(r)),
  );

  return (
    <div className="mx-auto flex max-w-[1680px] flex-col md:flex-row" data-testid="admin-app-shell">
      <aside
        aria-label="관리자 콘솔 메뉴"
        className="w-full shrink-0 border-b border-border-subtle bg-surface-subtle md:w-56 md:border-r md:border-b-0"
      >
        <div className="border-b border-border-subtle px-4 py-3">
          <span className="block text-[11px] font-extrabold tracking-widest text-brand-teal">
            ADMIN CONSOLE
          </span>
          <strong className="mt-0.5 block text-sm font-black text-brand-navy">
            {admin.name}
          </strong>
          <span className="mt-0.5 block text-[11px] text-text-muted">
            MFA Verified · {admin.roles.join(', ')}
          </span>
        </div>
        <nav className="flex flex-row gap-1 overflow-x-auto p-2 md:flex-col">
          {visibleNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="flex min-h-10 shrink-0 items-center gap-2 rounded-md px-3 text-xs font-bold text-brand-navy hover:bg-surface-soft hover:text-brand-teal"
            >
              <span className="font-mono text-[10px] text-text-muted">{item.code}</span>
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 flex-1 bg-surface-page p-4 md:p-6">{children}</div>
    </div>
  );
}
