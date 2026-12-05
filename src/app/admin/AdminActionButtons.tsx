'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { readCsrfCookie } from '@/lib/client-api';

export function AdminActionButtons({
  actions,
}: {
  actions: Array<{
    label: string;
    url: string;
    method?: 'POST' | 'PATCH';
    payload?: Record<string, unknown>;
    danger?: boolean;
    disabled?: boolean;
    title?: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function run(action: (typeof actions)[number]) {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(action.url, {
        method: action.method ?? 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
        },
        body: JSON.stringify(action.payload ?? {}),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.message ?? '요청 처리 실패');
        return;
      }
      router.refresh();
    } catch {
      setErr('네트워크 오류');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {actions.map((a) => (
        <button
          key={a.label}
          type="button"
          disabled={busy || a.disabled}
          title={a.title}
          onClick={() => run(a)}
          className={`min-h-8 rounded px-2.5 text-[11px] font-bold disabled:opacity-50 ${
            a.danger
              ? 'border border-status-danger text-status-danger hover:bg-status-danger-bg'
              : 'bg-brand-teal text-white hover:bg-brand-teal-hover'
          }`}
        >
          {a.label}
        </button>
      ))}
      {err && <span className="text-[11px] font-bold text-status-danger">{err}</span>}
    </div>
  );
}
