'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  createIdempotencyKey,
  formatBytes,
  readCsrfCookie,
} from '@/lib/client-api';
import type { MemberConsultationDetailDto } from '@/server/consultation/consultation-service';

export function MemberConsultDetailClient({
  locale,
  detail,
}: {
  locale: 'ko' | 'en';
  detail: MemberConsultationDetailDto;
}) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Array<{ fileId: string; originalName: string; bytes: number }>>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');

  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', f);
      const res = await fetch('/api/v1/files', {
        method: 'POST',
        headers: { 'x-csrf-token': readCsrfCookie() },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.message ?? '파일 업로드에 실패했습니다.');
      } else {
        setFiles((prev) => [
          ...prev,
          { fileId: data.file.fileId, originalName: data.file.originalName, bytes: data.file.bytes },
        ]);
      }
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function sendFollowUp(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const res = await fetch(`/api/v1/me/consultations/${detail.consultId}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
          'idempotency-key': createIdempotencyKey(),
        },
        body: JSON.stringify({ body: body.trim(), fileIds: files.map((f) => f.fileId) }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.message ?? '추가 문의 등록에 실패했습니다.');
        return;
      }
      setBody('');
      setFiles([]);
      setNotice(locale === 'en' ? 'Follow-up submitted.' : '추가 문의가 등록되었습니다.');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function runAction(path: string, payload?: Record<string, unknown>, okText?: string) {
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
        },
        body: JSON.stringify(payload ?? {}),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.message ?? '요청 처리에 실패했습니다.');
        return;
      }
      if (okText) setNotice(okText);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {notice && <p className="rounded-lg bg-surface-soft p-3 text-sm font-bold text-status-success">{notice}</p>}
      {err && <p className="rounded-lg bg-status-danger-bg p-3 text-sm font-bold text-status-danger">{err}</p>}

      <div className="space-y-4" data-testid="member-consultation-messages">
        {detail.messages.map((m) => (
          <div
            key={m.messageId}
            className={`rounded-xl border p-5 ${
              m.type === 'ANSWER_PUBLISHED'
                ? 'border-brand-teal bg-surface-soft'
                : m.type === 'INFO_REQUEST'
                  ? 'border-status-pending-text bg-status-pending-bg'
                  : 'border-border-subtle bg-surface-subtle'
            }`}
          >
            <div className="mb-2 flex items-center justify-between text-xs text-text-muted">
              <strong className="text-brand-navy">
                {m.type === 'ANSWER_PUBLISHED'
                  ? locale === 'en'
                    ? 'Tax Accountant Answer'
                    : '담당 세무사 답변'
                  : m.type === 'INFO_REQUEST'
                    ? locale === 'en'
                      ? 'Additional Documents Requested'
                      : '추가 자료 요청'
                    : locale === 'en'
                      ? 'My Inquiry'
                      : '나의 문의'}
              </strong>
              <span className="tabular-nums">{m.createdAt.slice(0, 16).replace('T', ' ')}</span>
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-brand-navy">{m.body}</p>
            {m.files.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {m.files.map((f) => (
                  <a
                    key={f.fileId}
                    href={`/api/v1/files/${f.fileId}`}
                    className="inline-flex min-h-10 items-center rounded-lg border border-border-subtle bg-surface-page px-3 text-xs font-bold text-brand-teal hover:underline"
                  >
                    ↓ {f.originalName} ({formatBytes(f.bytes)})
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {detail.status !== 'CLOSED' && detail.status !== 'CANCELLED' && (
        <form
          onSubmit={sendFollowUp}
          className="space-y-3 rounded-xl border border-border-subtle bg-surface-page p-5"
        >
          <label htmlFor="member-followup" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Add follow-up or documents' : '추가 문의 / 보완 자료 제출'}
          </label>
          <textarea
            id="member-followup"
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full rounded-lg border border-border-subtle p-3 text-sm text-brand-navy"
          />
          <input
            type="file"
            disabled={busy}
            onChange={uploadFile}
            className="block min-h-11 w-full rounded-lg border border-border-subtle bg-surface-subtle p-2 text-xs"
          />
          {files.length > 0 && (
            <ul className="space-y-1 text-xs">
              {files.map((f) => (
                <li key={f.fileId}>
                  ✓ {f.originalName} ({formatBytes(f.bytes)})
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
            >
              {locale === 'en' ? 'Submit follow-up' : '추가 문의 등록'}
            </button>
            {['RECEIVED', 'ACCEPTED'].includes(detail.status) && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    `/api/v1/me/consultations/${detail.consultId}/cancel`,
                    {},
                    '상담 접수가 취소되었습니다.',
                  )
                }
                className="inline-flex min-h-11 items-center rounded-lg border border-status-danger px-4 text-sm font-bold text-status-danger"
              >
                {locale === 'en' ? 'Cancel' : '접수 취소'}
              </button>
            )}
            {detail.status === 'ANSWERED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    `/api/v1/me/consultations/${detail.consultId}/close`,
                    {},
                    '상담이 종료되었습니다.',
                  )
                }
                className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-4 text-sm font-bold text-brand-navy"
              >
                {locale === 'en' ? 'Close consultation' : '상담 종료'}
              </button>
            )}
          </div>
        </form>
      )}

      {(detail.visibilityRequest === 'PUBLIC' || detail.caseConsentGranted) && (
        <div className="rounded-xl border border-border-subtle bg-surface-subtle p-5">
          <h2 className="text-sm font-extrabold text-brand-navy">
            {locale === 'en' ? 'Public & Case Consent Control' : '공개·사례 활용 동의 철회'}
          </h2>
          <p className="mt-1 text-xs text-text-muted">
            {locale === 'en'
              ? 'Withdrawing consent immediately unpublishes any linked public summary or anonymized case study.'
              : '동의를 철회하면 연결된 공개 상담 또는 상담사례가 즉시 비공개 처리됩니다.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {detail.visibilityRequest === 'PUBLIC' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    `/api/v1/me/consultations/${detail.consultId}/consents/withdraw`,
                    { purpose: 'PUBLIC_VISIBILITY' },
                    '공개 요청이 철회되어 즉시 비공개 전환되었습니다.',
                  )
                }
                className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface-page px-4 text-xs font-bold text-brand-navy"
              >
                {locale === 'en' ? 'Withdraw public visibility' : '공개 희망 철회'}
              </button>
            )}
            {detail.caseConsentGranted && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    `/api/v1/me/consultations/${detail.consultId}/consents/withdraw`,
                    { purpose: 'CASE_CONSENT' },
                    '상담사례 활용 동의가 철회되었습니다.',
                  )
                }
                className="inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface-page px-4 text-xs font-bold text-brand-navy"
              >
                {locale === 'en' ? 'Withdraw case study consent' : '사례 활용 동의 철회'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
