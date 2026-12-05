'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { Messages } from '@/i18n/dictionary';
import type { Locale } from '@/i18n/locale';
import type { PublicServiceDto } from '@/server/content/public-read-service';
import { TaxIcon } from '@/components/svg/TaxIcons';
import { ServicePhoto } from '@/components/ui/ServicePhoto';

export interface HeaderProps {
  locale: Locale;
  messages: Messages;
  services: PublicServiceDto[];
  member: { name: string; loginId: string } | null;
}

const SERVICE_ICON_MAP: Record<string, string> = {
  bookkeeping: 'VAT',
  ecommerce: 'INCOME_TAX',
  academy: 'CORPORATE_TAX',
  restaurant: 'BUSINESS_TAX',
  startup: 'CORPORATE_TAX',
  creator: 'OTHER_TAX',
  consulting: 'OTHER_TAX',
  'correction-claim': 'VAT',
  'tax-calculator': 'YEAR_END',
};

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  for (const part of document.cookie.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

export function SingleRowHeader({ locale, messages, services, member }: HeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [megaOpenPath, setMegaOpenPath] = useState<string | null>(null);
  const megaOpen = megaOpenPath === pathname;
  const setMegaOpen = (open: boolean | ((prev: boolean) => boolean)) => {
    setMegaOpenPath((prev) => {
      const currentlyOpen = prev === pathname;
      const next = typeof open === 'function' ? open(currentlyOpen) : open;
      return next ? pathname : null;
    });
  };
  const [loggingOut, setLoggingOut] = useState(false);
  const megaTriggerRef = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!megaOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMegaOpenPath(null);
        megaTriggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMegaOpenPath(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [megaOpen]);

  const switchLocale = async (nextLocale: Locale) => {
    if (nextLocale === locale) return;
    try {
      const csrf = readCookie('heyum_csrf');
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (csrf) headers['x-csrf-token'] = csrf;
      await fetch('/api/v1/locale', {
        method: 'POST',
        headers,
        body: JSON.stringify({ locale: nextLocale }),
      });
      router.refresh();
    } catch {
      // Ignore transient network errors on locale toggle
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      const csrf = readCookie('heyum_csrf');
      await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: { 'x-csrf-token': csrf },
      });
      router.push('/');
      router.refresh();
    } catch {
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const coreService = services.find((s) => s.groupCode === 'CORE') ?? services[0];
  const industryServices = services.filter((s) => s.groupCode === 'INDUSTRY');
  const otherServices = services.filter((s) => s.groupCode === 'OTHER');

  const linkClass = (active: boolean) =>
    `shrink-0 whitespace-nowrap px-1 py-2.5 text-sm font-bold transition-colors ${
      active
        ? 'border-b-2 border-brand-teal text-brand-teal'
        : 'text-brand-navy hover:text-brand-teal'
    }`;

  return (
    <header ref={headerRef} className="sticky top-0 z-40 border-b border-border-subtle bg-surface-page">
      <div className="mx-auto flex min-h-20 w-full max-w-[1680px] flex-nowrap items-center gap-3 overflow-x-auto px-4 md:px-6">
        <Link
          href="/"
          aria-label={messages.brand.homeAria}
          className="flex shrink-0 flex-col leading-tight whitespace-nowrap text-left text-brand-navy"
        >
          <span className="text-xl font-black tracking-tight md:text-2xl">{messages.brand.ko}</span>
          <span className="mt-0.5 text-[10px] font-bold tracking-[0.16em] text-brand-teal">
            {messages.brand.en}
          </span>
        </Link>

        <nav
          aria-label="Global Navigation"
          data-testid="global-nav"
          className="flex min-w-max shrink-0 flex-nowrap items-center gap-4 whitespace-nowrap px-1 lg:min-w-0 lg:flex-1 lg:overflow-x-auto"
        >
          <Link href="/" className={linkClass(pathname === '/')}>
            {messages.nav.home}
          </Link>

          <button
            ref={megaTriggerRef}
            type="button"
            aria-haspopup="true"
            aria-expanded={megaOpen}
            aria-controls="heyum-megamenu"
            data-testid="megamenu-trigger"
            onClick={() => setMegaOpen((v) => !v)}
            className={`${linkClass(pathname.startsWith('/services') || megaOpen)} cursor-pointer`}
          >
            {messages.nav.services} ▾
          </button>

          <Link href="/guides" className={linkClass(pathname.startsWith('/guides'))}>
            {messages.nav.guides}
          </Link>
          <Link href="/consultations" className={linkClass(pathname.startsWith('/consultations'))}>
            {messages.nav.consultations}
          </Link>
          <Link href="/cases" className={linkClass(pathname.startsWith('/cases'))}>
            {messages.nav.cases}
          </Link>
          <Link href="/schedules" className={linkClass(pathname.startsWith('/schedules'))}>
            {messages.nav.schedules}
          </Link>
          <Link href="/about" className={linkClass(pathname.startsWith('/about'))}>
            {messages.nav.about}
          </Link>
          <Link href="/me" className={linkClass(pathname.startsWith('/me'))}>
            {messages.nav.myPage}
          </Link>
        </nav>

        <div className="flex shrink-0 flex-nowrap items-center gap-2 whitespace-nowrap">
          {member ? (
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-busy={loggingOut}
              className="min-h-11 cursor-pointer rounded-md border border-border-subtle px-3 text-xs font-semibold text-brand-navy hover:border-brand-teal disabled:opacity-50"
            >
              {messages.nav.logout}
            </button>
          ) : (
            <>
              <Link
                href="/login"
                className="flex min-h-11 items-center rounded-md border border-border-subtle px-3 text-xs font-semibold text-brand-navy hover:border-brand-teal"
              >
                {messages.nav.login}
              </Link>
              <Link
                href="/register"
                className="flex min-h-11 items-center rounded-md border border-border-subtle px-3 text-xs font-semibold text-brand-navy hover:border-brand-teal"
              >
                {messages.nav.register}
              </Link>
            </>
          )}

          <div className="flex items-center gap-1" role="group" aria-label="Language switch">
            <button
              type="button"
              data-testid="lang-ko"
              onClick={() => switchLocale('ko')}
              aria-pressed={locale === 'ko'}
              className={`min-h-11 cursor-pointer rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                locale === 'ko'
                  ? 'border-brand-teal bg-brand-teal text-white'
                  : 'border-border-subtle bg-surface-page text-brand-navy hover:border-brand-teal'
              }`}
            >
              한글
            </button>
            <button
              type="button"
              data-testid="lang-en"
              onClick={() => switchLocale('en')}
              aria-pressed={locale === 'en'}
              className={`min-h-11 cursor-pointer rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                locale === 'en'
                  ? 'border-brand-teal bg-brand-teal text-white'
                  : 'border-border-subtle bg-surface-page text-brand-navy hover:border-brand-teal'
              }`}
            >
              English
            </button>
          </div>

          <Link
            href="/consultations/apply"
            className="flex min-h-11 items-center rounded-lg bg-brand-teal px-3.5 text-xs font-bold text-white transition-colors hover:bg-brand-teal-hover"
          >
            {messages.nav.applyCta}
          </Link>
        </div>
      </div>

      {megaOpen && (
        <div
          id="heyum-megamenu"
          data-testid="megamenu-panel"
          role="region"
          aria-label={messages.nav.services}
          className="absolute inset-x-0 top-full z-50 max-h-[75vh] overflow-y-auto rounded-b-2xl border-t border-border-subtle bg-surface-page shadow-xl"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-6 py-6 md:grid-cols-3">
            {coreService && (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-xl bg-surface-soft">
                  <ServicePhoto
                    photoId={coreService.photoId}
                    altPhotoId={coreService.altPhotoId}
                    alt={coreService.title}
                    fallbackText={messages.common.photoUnavailable}
                    className="h-44 w-full object-cover"
                  />
                </div>
                <Link
                  href={`/services/${coreService.code}`}
                  onClick={() => setMegaOpen(false)}
                  className="flex items-center gap-3 rounded-lg p-3 hover:bg-surface-soft"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-soft text-brand-teal">
                    <TaxIcon categoryCode={SERVICE_ICON_MAP[coreService.code] ?? 'VAT'} size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm font-bold text-brand-navy">{coreService.title}</strong>
                    <span className="block text-xs text-text-muted">{coreService.short}</span>
                  </span>
                  <span aria-hidden="true" className="text-text-muted">›</span>
                </Link>
                <Link
                  href="/services"
                  onClick={() => setMegaOpen(false)}
                  className="flex min-h-11 items-center justify-center rounded-lg border border-border-subtle px-4 text-sm font-bold text-brand-teal hover:border-brand-teal"
                >
                  {messages.nav.allServices}
                </Link>
              </div>
            )}

            <div className="space-y-1 md:border-l md:border-border-subtle md:pl-6">
              <p className="mb-2 text-xs font-extrabold tracking-wider text-text-muted">
                {messages.nav.industryBookkeeping}
              </p>
              {industryServices.map((svc) => (
                <Link
                  key={svc.code}
                  href={`/services/${svc.code}`}
                  onClick={() => setMegaOpen(false)}
                  className="flex items-center gap-3 rounded-lg p-2.5 transition-colors hover:bg-surface-soft"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-soft text-brand-teal">
                    <TaxIcon categoryCode={SERVICE_ICON_MAP[svc.code] ?? 'BUSINESS_TAX'} size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm font-bold text-brand-navy">{svc.title}</strong>
                    <span className="block truncate text-xs text-text-muted">{svc.short}</span>
                  </span>
                  <span aria-hidden="true" className="text-text-muted">›</span>
                </Link>
              ))}
            </div>

            <div className="space-y-1 md:border-l md:border-border-subtle md:pl-6">
              <p className="mb-2 text-xs font-extrabold tracking-wider text-text-muted">
                {messages.nav.otherServices}
              </p>
              {otherServices.map((svc) => (
                <Link
                  key={svc.code}
                  href={`/services/${svc.code}`}
                  onClick={() => setMegaOpen(false)}
                  className="flex items-center gap-3 rounded-lg p-2.5 transition-colors hover:bg-surface-soft"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-soft text-brand-teal">
                    <TaxIcon categoryCode={SERVICE_ICON_MAP[svc.code] ?? 'OTHER_TAX'} size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm font-bold text-brand-navy">{svc.title}</strong>
                    <span className="block truncate text-xs text-text-muted">{svc.short}</span>
                  </span>
                  <span aria-hidden="true" className="text-text-muted">›</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
