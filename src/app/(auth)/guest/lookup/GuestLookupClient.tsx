'use client';

import React, { useRef, useState } from 'react';
import { ErrorSummary } from '@/components/forms/AuthFormParts';
import {
  CONSULT_STATUS_META,
  createIdempotencyKey,
  formatBytes,
  readCsrfCookie,
} from '@/lib/client-api';

interface GuestDetail {
  publicNo: string;
  categoryCode: string;
  subject: string;
  status: string;
  createdAt: string;
  messages: Array<{
    messageId: string;
    type: string;
    body: string;
    createdAt: string;
    files: Array<{ fileId: string; originalName: string; bytes: number }>;
  }>;
}

export function GuestLookupClient({
  locale,
  initialPublicNo,
}: {
  locale: 'ko' | 'en';
  initialPublicNo: string;
}) {
  const summaryRef = useRef<HTMLDivElement>(null);
  const [publicNo, setPublicNo] = useState(initialPublicNo);
  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);
  const [detail, setDetail] = useState<GuestDetail | null>(null);
  const [followUp, setFollowUp] = useState('');

  async function requestOtp() {
    if (!publicNo.trim() || !email.trim()) {
      setErrors([{ field: 'publicNo', message: '접수번호와 이메일을 모두 입력해 주세요.' }]);
      return;
    }
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch('/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          purpose: 'GUEST_LOOKUP',
          publicNo: publicNo.trim().toUpperCase(),
          email: email.trim(),
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setErrors([{ field: 'email', message: d.message ?? '인증번호 요청에 실패했습니다.' }]);
      } else {
        setOtpSent(true);
      }
    } catch {
      setErrors([{ field: 'email', message: '네트워크 오류가 발생했습니다.' }]);
    } finally {
      setBusy(false);
    }
  }

  async function loadDetail(no: string) {
    const res = await fetch(`/api/v1/guest/consultations/${encodeURIComponent(no)}`);
    if (!res.ok) return false;
    const data = (await res.json()) as GuestDetail;
    setDetail(data);
    return true;
  }

  async function verifyLookup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const normNo = publicNo.trim().toUpperCase();
      const res = await fetch('/api/v1/guest/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          purpose: 'GUEST_LOOKUP',
          publicNo: normNo,
          email: email.trim(),
          code: otpCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'otpCode', message: data.message ?? '조회 인증에 실패했습니다.' }]);
        return;
      }
      await loadDetail(normNo);
    } catch {
      setErrors([{ field: 'otpCode', message: '네트워크 오류가 발생했습니다.' }]);
    } finally {
      setBusy(false);
    }
  }

  async function submitFollowUp(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !followUp.trim()) return;
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch(`/api/v1/guest/consultations/${encodeURIComponent(detail.publicNo)}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
          'idempotency-key': createIdempotencyKey(),
        },
        body: JSON.stringify({ body: followUp.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'followUp', message: data.message ?? '추가 문의 등록에 실패했습니다.' }]);
        return;
      }
      setFollowUp('');
      await loadDetail(detail.publicNo);
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(action: 'cancel' | 'close') {
    if (!detail) return;
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch(
        `/api/v1/guest/consultations/${encodeURIComponent(detail.publicNo)}/${action}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-csrf-token': readCsrfCookie() },
          body: JSON.stringify({}),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'action', message: data.message ?? '요청 처리에 실패했습니다.' }]);
        return;
      }
      await loadDetail(detail.publicNo);
    } finally {
      setBusy(false);
    }
  }

  if (detail) {
    const st = CONSULT_STATUS_META[detail.status] ?? CONSULT_STATUS_META.RECEIVED!;
    return (
      <div className="space-y-5" data-testid="guest-lookup-detail">
        <ErrorSummary errors={errors} summaryRef={summaryRef} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
          <div>
            <span className="font-mono text-xs text-text-muted">{detail.publicNo}</span>
            <h2 className="mt-1 text-xl font-black text-brand-navy">{detail.subject}</h2>
          </div>
          <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${st.badgeClass}`}>
            <span aria-hidden="true">{st.icon}</span> {locale === 'en' ? st.en : st.ko}
          </span>
        </div>

        <div className="space-y-3">
          {detail.messages.map((m) => (
            <div
              key={m.messageId}
              className={`rounded-lg border p-4 text-sm ${
                m.type === 'ANSWER_PUBLISHED'
                  ? 'border-brand-teal bg-surface-soft'
                  : 'border-border-subtle bg-surface-subtle'
              }`}
            >
              <div className="mb-2 flex items-center justify-between text-xs text-text-muted">
                <strong className="text-brand-navy">{m.type}</strong>
                <span className="tabular-nums">{m.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
              <p className="whitespace-pre-wrap leading-relaxed text-brand-navy">{m.body}</p>
              {m.files.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {m.files.map((f) => (
                    <a
                      key={f.fileId}
                      href={`/api/v1/files/${f.fileId}`}
                      className="inline-flex min-h-9 items-center rounded border border-border-subtle bg-surface-page px-3 text-xs font-bold text-brand-teal hover:underline"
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
          <form onSubmit={submitFollowUp} className="space-y-3 border-t border-border-subtle pt-4">
            <label htmlFor="field-followUp" className="block text-sm font-bold text-brand-navy">
              {locale === 'en' ? 'Add follow-up message' : '추가 문의 / 보완 내용'}
            </label>
            <textarea
              id="field-followUp"
              rows={3}
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
              className="w-full rounded-lg border border-border-subtle p-3 text-sm text-brand-navy"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
              >
                {locale === 'en' ? 'Send follow-up' : '추가 문의 등록'}
              </button>
              {['RECEIVED', 'ACCEPTED'].includes(detail.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAction('cancel')}
                  className="inline-flex min-h-11 items-center rounded-lg border border-status-danger px-4 text-sm font-bold text-status-danger"
                >
                  {locale === 'en' ? 'Cancel consultation' : '접수 취소'}
                </button>
              )}
              {detail.status === 'ANSWERED' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAction('close')}
                  className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-4 text-sm font-bold text-brand-navy"
                >
                  {locale === 'en' ? 'Close consultation' : '상담 종료'}
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={verifyLookup} noValidate className="space-y-4">
      <ErrorSummary errors={errors} summaryRef={summaryRef} />
      <div>
        <label htmlFor="field-publicNo" className="block text-sm font-bold text-brand-navy">
          {locale === 'en' ? 'Consultation number *' : '접수번호 *'}
        </label>
        <input
          id="field-publicNo"
          type="text"
          value={publicNo}
          onChange={(e) => setPublicNo(e.target.value)}
          placeholder="HY-2026-XXXXXXXX"
          className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle px-3.5 font-mono text-sm text-brand-navy"
        />
      </div>
      <div>
        <label htmlFor="field-email" className="block text-sm font-bold text-brand-navy">
          {locale === 'en' ? 'Email used at submission *' : '신청 시 사용한 이메일 *'}
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="field-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-11 flex-1 rounded-lg border border-border-subtle px-3.5 text-sm text-brand-navy"
          />
          <button
            type="button"
            disabled={busy}
            onClick={requestOtp}
            className="min-h-11 shrink-0 rounded-lg border border-brand-teal px-4 text-sm font-bold text-brand-teal hover:bg-surface-soft"
          >
            {otpSent ? (locale === 'en' ? 'Resend' : '재발송') : locale === 'en' ? 'Send OTP' : '인증번호 발송'}
          </button>
        </div>
      </div>

      {otpSent && (
        <div>
          <label htmlFor="field-otpCode" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? '6-digit verification code *' : '6자리 인증번호 *'}
          </label>
          <input
            id="field-otpCode"
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle px-3.5 font-mono text-sm tracking-widest text-brand-navy"
          />
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {locale === 'en' ? 'Verify & view consultation' : '인증 후 상담 조회'}
          </button>
        </div>
      )}
    </form>
  );
}
