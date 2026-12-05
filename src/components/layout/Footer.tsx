import React from 'react';
import Link from 'next/link';
import type { Messages } from '@/i18n/dictionary';

export function Footer({ messages }: { messages: Messages }) {
  return (
    <footer className="mt-16 border-t border-border-subtle bg-surface-subtle py-10 text-sm text-text-muted">
      <div className="mx-auto max-w-6xl space-y-4 px-4 md:px-6">
        <div className="flex flex-wrap gap-4">
          <Link href="/policies/TERMS" className="font-bold text-brand-teal hover:underline">
            {messages.nav.termsAndPrivacy}
          </Link>
          <Link href="/guest/lookup" className="font-bold text-brand-teal hover:underline">
            {messages.nav.guestLookup}
          </Link>
          <Link href="/admin/login" className="font-bold text-brand-teal hover:underline">
            {messages.nav.adminConsole}
          </Link>
        </div>

        <div className="pt-2">
          <strong className="block text-lg font-black text-brand-navy">{messages.brand.ko}</strong>
          <small className="block text-[11px] font-bold tracking-[0.14em] text-brand-teal">
            {messages.brand.en}
          </small>
        </div>

        <p>{messages.brand.address}</p>
        <p>{messages.brand.tagline}</p>
        <p className="text-xs">{messages.brand.copyright}</p>
      </div>
    </footer>
  );
}
