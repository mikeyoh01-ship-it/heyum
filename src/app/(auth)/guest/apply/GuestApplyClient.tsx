'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { ErrorSummary } from '@/components/forms/AuthFormParts';
import {
  APPLICANT_TYPE_OPTIONS,
  createIdempotencyKey,
  formatBytes,
  readCsrfCookie,
  TAX_CATEGORY_OPTIONS,
} from '@/lib/client-api';

export function GuestApplyClient({
  locale,
  initialCategory,
}: {
  locale: 'ko' | 'en';
  initialCategory: string;
}) {
  const summaryRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<'EMAIL' | 'FORM' | 'DONE'>('EMAIL');

  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);

  const [categoryCode, setCategoryCode] = useState(
    TAX_CATEGORY_OPTIONS.some((c) => c.code === initialCategory) ? initialCategory : 'INCOME_TAX',
  );
  const [applicantType, setApplicantType] = useState<'INDIVIDUAL' | 'SOLE_PROPRIETOR' | 'CORPORATION' | 'OTHER'>('INDIVIDUAL');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [files, setFiles] = useState<Array<{ fileId: string; originalName: string; bytes: number }>>([]);
  const [createdPublicNo, setCreatedPublicNo] = useState('');

  async function sendOtp() {
    if (!email.trim()) {
      setErrors([{ field: 'email', message: '이메일 주소를 입력해 주세요.' }]);
      return;
    }
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch('/api/v1/guest/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'GUEST_APPLY', email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'email', message: data.message ?? '인증번호 발송에 실패했습니다.' }]);
      } else {
        setOtpSent(true);
      }
    } catch {
      setErrors([{ field: 'email', message: '네트워크 오류가 발생했습니다.' }]);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch('/api/v1/guest/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'GUEST_APPLY', email: email.trim(), code: otpCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'otpCode', message: data.message ?? '인증번호 확인에 실패했습니다.' }]);
      } else {
        setStep('FORM');
      }
    } catch {
      setErrors([{ field: 'otpCode', message: '네트워크 오류가 발생했습니다.' }]);
    } finally {
      setBusy(false);
    }
  }

  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    setErrors([]);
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
        setErrors([{ field: 'files', message: data.message ?? '파일 업로드에 실패했습니다.' }]);
      } else {
        setFiles((prev) => [
          ...prev,
          { fileId: data.file.fileId, originalName: data.file.originalName, bytes: data.file.bytes },
        ]);
      }
    } catch {
      setErrors([{ field: 'files', message: '네트워크 오류로 업로드에 실패했습니다.' }]);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function submitConsultation(e: React.FormEvent) {
    e.preventDefault();
    const errs: Array<{ field: string; message: string }> = [];
    if (!subject.trim()) errs.push({ field: 'subject', message: '상담 제목을 입력해 주세요.' });
    if (!body.trim()) errs.push({ field: 'body', message: '상담 내용을 입력해 주세요.' });
    if (!agreePrivacy) errs.push({ field: 'agreePrivacy', message: '비회원 개인정보 수집·이용에 동의해 주세요.' });
    if (errs.length > 0) {
      setErrors(errs);
      setTimeout(() => summaryRef.current?.focus(), 0);
      return;
    }

    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch('/api/v1/guest/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
          'idempotency-key': createIdempotencyKey(),
        },
        body: JSON.stringify({
          categoryCode,
          applicantType,
          subject: subject.trim(),
          body: body.trim(),
          agreePrivacy: true,
          fileIds: files.map((f) => f.fileId),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'form', message: data.message ?? '비회원 상담 접수에 실패했습니다.' }]);
        return;
      }
      setCreatedPublicNo(data.publicNo);
      setStep('DONE');
    } catch {
      setErrors([{ field: 'form', message: '네트워크 오류가 발생했습니다.' }]);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'DONE') {
    return (
      <div className="space-y-4 rounded-xl border border-brand-teal bg-surface-soft p-6" data-testid="guest-apply-done">
        <h2 className="text-xl font-black text-brand-navy">
          {locale === 'en' ? 'Private consultation received' : '비회원 비밀 상담이 접수되었습니다'}
        </h2>
        <p className="text-sm text-brand-navy">
          {locale === 'en' ? 'Consultation number:' : '접수번호:'}{' '}
          <strong className="font-mono text-lg text-brand-teal" data-testid="guest-public-no">
            {createdPublicNo}
          </strong>
        </p>
        <p className="text-xs text-text-muted">
          {locale === 'en'
            ? 'Save this consultation number. You will need both this number and your email to look up replies.'
            : '접수번호를 반드시 보관해 주세요. 답변 확인 및 추가 문의는 접수번호와 이메일 인증으로 조회합니다.'}
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href={`/guest/lookup?publicNo=${encodeURIComponent(createdPublicNo)}`}
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
          >
            {locale === 'en' ? 'Go to guest lookup' : '비회원 상담 조회로 이동'}
          </Link>
        </div>
      </div>
    );
  }

  if (step === 'EMAIL') {
    return (
      <form onSubmit={verifyOtp} noValidate className="space-y-4">
        <ErrorSummary errors={errors} summaryRef={summaryRef} />
        <p className="rounded-lg bg-surface-soft p-3 text-xs text-brand-navy">
          {locale === 'en'
            ? 'Guest consultations are strictly private and never published or converted into case studies.'
            : '비회원 상담은 비밀 상담으로만 접수되며 공개 게시 및 사례 전환이 불가합니다.'}
        </p>
        <div>
          <label htmlFor="field-email" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Email address *' : '이메일 주소 *'}
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="field-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-11 flex-1 rounded-lg border border-border-subtle px-3.5 text-sm text-brand-navy"
              placeholder="name@example.com"
            />
            <button
              type="button"
              disabled={busy}
              onClick={sendOtp}
              className="min-h-11 shrink-0 rounded-lg border border-brand-teal px-4 text-sm font-bold text-brand-teal hover:bg-surface-soft disabled:opacity-60"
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
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-60"
            >
              {locale === 'en' ? 'Verify email & continue' : '이메일 인증 확인'}
            </button>
          </div>
        )}
      </form>
    );
  }

  return (
    <form onSubmit={submitConsultation} noValidate className="space-y-4">
      <ErrorSummary errors={errors} summaryRef={summaryRef} />
      <p className="rounded-lg bg-surface-soft p-3 text-xs font-bold text-brand-teal">
        ✓ {email} ({locale === 'en' ? 'Private consultation only' : '이메일 인증 완료 · 비밀 상담 전용'})
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="field-category" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Tax category *' : '세무 분야 *'}
          </label>
          <select
            id="field-category"
            value={categoryCode}
            onChange={(e) => setCategoryCode(e.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface-page px-3 text-sm text-brand-navy"
          >
            {TAX_CATEGORY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {locale === 'en' ? c.en : c.ko}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="field-applicant" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Applicant type *' : '신청자 구분 *'}
          </label>
          <select
            id="field-applicant"
            value={applicantType}
            onChange={(e) =>
              setApplicantType(
                e.target.value as 'INDIVIDUAL' | 'SOLE_PROPRIETOR' | 'CORPORATION' | 'OTHER',
              )
            }
            className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface-page px-3 text-sm text-brand-navy"
          >
            {APPLICANT_TYPE_OPTIONS.map((a) => (
              <option key={a.code} value={a.code}>
                {locale === 'en' ? a.en : a.ko}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="field-subject" className="block text-sm font-bold text-brand-navy">
          {locale === 'en' ? 'Subject *' : '상담 제목 *'}
        </label>
        <input
          id="field-subject"
          type="text"
          maxLength={120}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle px-3.5 text-sm text-brand-navy"
        />
      </div>

      <div>
        <label htmlFor="field-body" className="block text-sm font-bold text-brand-navy">
          {locale === 'en' ? 'Details *' : '상담 내용 *'}
        </label>
        <textarea
          id="field-body"
          rows={6}
          maxLength={5000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-border-subtle p-3.5 text-sm text-brand-navy"
        />
      </div>

      <div>
        <label htmlFor="field-files" className="block text-sm font-bold text-brand-navy">
          {locale === 'en' ? 'Private attachment (optional)' : '비공개 첨부파일 (선택)'}
        </label>
        <input
          id="field-files"
          type="file"
          disabled={busy}
          onChange={uploadFile}
          className="mt-1.5 block min-h-11 w-full rounded-lg border border-border-subtle bg-surface-subtle p-2 text-sm"
        />
        {files.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs">
            {files.map((f) => (
              <li key={f.fileId}>
                ✓ {f.originalName} ({formatBytes(f.bytes)})
              </li>
            ))}
          </ul>
        )}
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-sm font-bold text-brand-navy">
        <input
          id="field-agreePrivacy"
          type="checkbox"
          checked={agreePrivacy}
          onChange={(e) => setAgreePrivacy(e.target.checked)}
          className="mt-1 h-4 w-4"
        />
        <span>
          {locale === 'en'
            ? '[Required] I agree to guest consultation personal data handling (auto-purged 90 days after closure).'
            : '[필수] 비회원 상담 개인정보 수집·이용에 동의합니다. (종료 후 90일 경과 시 파기)'}
        </span>
      </label>

      <button
        type="submit"
        disabled={busy}
        aria-busy={busy}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-60"
      >
        {busy ? (locale === 'en' ? 'Submitting...' : '접수 중...') : locale === 'en' ? 'Submit private consultation' : '비회원 비밀 상담 접수'}
      </button>
    </form>
  );
}
