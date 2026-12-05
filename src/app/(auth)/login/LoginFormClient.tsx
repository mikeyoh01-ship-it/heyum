'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { sanitizeReturnTo } from '@/i18n/safe-redirect';
import { AuthBrandHeader, ErrorSummary } from '@/components/forms/AuthFormParts';

export function LoginFormClient({
  brandKo,
  brandEn,
  locale,
}: {
  brandKo: string;
  brandEn: string;
  locale: 'ko' | 'en';
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const returnTo = sanitizeReturnTo(sp.get('returnTo'), '/me');

  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);
  const summaryRef = useRef<HTMLDivElement>(null);

  const reportError = (field: string, message: string) => {
    setErrors([{ field, message }]);
    setTimeout(() => summaryRef.current?.focus(), 0);
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    if (!email.trim() || !password) {
      reportError('email', locale === 'en' ? 'Enter email and password.' : '이메일과 비밀번호를 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        reportError('email', data.message || '로그인 정보를 확인해 주세요.');
        return;
      }
      setStep('otp');
    } catch {
      reportError('email', locale === 'en' ? 'Network error. Please retry.' : '네트워크 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    if (!/^\d{6}$/.test(otpCode)) {
      reportError('otpCode', locale === 'en' ? 'Enter the 6-digit code.' : '6자리 인증번호를 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'LOGIN', email, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        reportError('otpCode', data.message || '인증번호를 확인해 주세요.');
        return;
      }
      router.push(returnTo);
      router.refresh();
    } catch {
      reportError('otpCode', locale === 'en' ? 'Network error. Please retry.' : '네트워크 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko={brandKo} en={brandEn} />
        <h1 className="text-2xl font-black text-brand-navy">
          {locale === 'en' ? 'Sign in' : '로그인'}
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          {locale === 'en'
            ? 'Verify password, then enter the 6-digit code sent to your email.'
            : '이메일·비밀번호 확인 후 이메일로 발송된 6자리 인증번호를 입력하세요.'}
        </p>

        <div className="mt-5">
          <ErrorSummary errors={errors} summaryRef={summaryRef} />
        </div>

        {step === 'credentials' ? (
          <form onSubmit={handleCredentialsSubmit} className="space-y-4">
            <div>
              <label htmlFor="field-email" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? 'Email' : '이메일'} *
              </label>
              <input
                id="field-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base text-brand-navy"
              />
            </div>

            <div>
              <label htmlFor="field-password" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? 'Password' : '비밀번호'} *
              </label>
              <div className="flex gap-2">
                <input
                  id="field-password"
                  name="password"
                  type={showPw ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-11 min-w-0 flex-1 rounded-md border border-border-strong px-3 text-base text-brand-navy"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="min-h-11 cursor-pointer rounded-md border border-border-subtle px-3 text-xs font-semibold text-brand-navy"
                >
                  {showPw ? (locale === 'en' ? 'Hide' : '숨김') : (locale === 'en' ? 'Show' : '보기')}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-50"
            >
              {busy
                ? locale === 'en' ? 'Sending code...' : '인증번호 발송 중...'
                : locale === 'en' ? 'Continue with email code' : '이메일 인증번호 받기'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleOtpSubmit} className="space-y-4">
            <p className="rounded-lg bg-surface-soft p-3 text-xs text-brand-navy">
              {locale === 'en'
                ? `A 6-digit verification code has been sent to ${email}.`
                : `${email} 주소로 6자리 인증번호를 발송했습니다. (5분 유효)`}
            </p>
            <div>
              <label htmlFor="field-otpCode" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? '6-digit verification code' : '이메일 인증번호 (6자리)'} *
              </label>
              <input
                id="field-otpCode"
                name="otpCode"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base tracking-widest tabular-nums text-brand-navy"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-50"
            >
              {busy
                ? locale === 'en' ? 'Verifying...' : '인증 중...'
                : locale === 'en' ? 'Verify & sign in' : '인증 완료 및 로그인'}
            </button>
          </form>
        )}

        <div className="mt-6 flex flex-wrap gap-4 border-t border-border-subtle pt-4 text-xs font-bold text-brand-teal">
          <Link href={`/register?returnTo=${encodeURIComponent(returnTo)}`} className="hover:underline">
            {locale === 'en' ? 'Sign up' : '회원가입'}
          </Link>
          <Link href="/password-reset" className="hover:underline">
            {locale === 'en' ? 'Reset password' : '비밀번호 재설정'}
          </Link>
          <Link href="/guest/lookup" className="hover:underline">
            {locale === 'en' ? 'Guest lookup' : '비회원 상담 조회'}
          </Link>
        </div>
      </div>
    </div>
  );
}
