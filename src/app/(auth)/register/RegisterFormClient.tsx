'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { sanitizeReturnTo } from '@/i18n/safe-redirect';
import { AuthBrandHeader, ErrorSummary } from '@/components/forms/AuthFormParts';

export function RegisterFormClient({
  brandKo,
  brandEn,
  locale,
  termsBody,
  privacyBody,
}: {
  brandKo: string;
  brandEn: string;
  locale: 'ko' | 'en';
  termsBody: string;
  privacyBody: string;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const returnTo = sanitizeReturnTo(sp.get('returnTo'), '/me');

  const [name, setName] = useState('');
  const [loginId, setLoginId] = useState('');
  const [email, setEmail] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);
  const [confirmAge14, setConfirmAge14] = useState(false);

  const [busyOtp, setBusyOtp] = useState(false);
  const [busySubmit, setBusySubmit] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);
  const summaryRef = useRef<HTMLDivElement>(null);

  const focusErrors = (list: Array<{ field: string; message: string }>) => {
    setErrors(list);
    setTimeout(() => summaryRef.current?.focus(), 0);
  };

  const handleSendOtp = async () => {
    setErrors([]);
    if (!email.trim()) {
      focusErrors([{ field: 'email', message: locale === 'en' ? 'Enter your email first.' : '이메일을 먼저 입력해 주세요.' }]);
      return;
    }
    setBusyOtp(true);
    try {
      const res = await fetch('/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ purpose: 'REGISTER', email }),
      });
      const data = await res.json();
      if (!res.ok) {
        focusErrors([{ field: 'email', message: data.message || '인증번호 발송에 실패했습니다.' }]);
        return;
      }
      setOtpSent(true);
    } catch {
      focusErrors([{ field: 'email', message: locale === 'en' ? 'Network error. Please retry.' : '네트워크 오류가 발생했습니다. 다시 시도해 주세요.' }]);
    } finally {
      setBusyOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    const clientErrors: Array<{ field: string; message: string }> = [];
    if (!agreeTerms) clientErrors.push({ field: 'agreeTerms', message: locale === 'en' ? 'Agree to Terms of Service.' : '이용약관에 동의해 주세요.' });
    if (!agreePrivacy) clientErrors.push({ field: 'agreePrivacy', message: locale === 'en' ? 'Agree to Personal Data Collection & Use.' : '개인정보 수집·이용에 동의해 주세요.' });
    if (!confirmAge14) clientErrors.push({ field: 'confirmAge14', message: locale === 'en' ? 'Confirm age 14 or older.' : '만 14세 이상 여부를 확인해 주세요.' });
    if (clientErrors.length > 0) {
      focusErrors(clientErrors);
      return;
    }
    setBusySubmit(true);
    try {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          loginId,
          email,
          birthDate,
          mobile,
          password,
          passwordConfirm,
          otpCode,
          agreeTerms,
          agreePrivacy,
          confirmAge14,
          locale,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const list =
          Array.isArray(data.fieldErrors) && data.fieldErrors.length > 0
            ? data.fieldErrors.map((f: { field: string; message?: string }) => ({
                field: f.field,
                message: f.message || data.message,
              }))
            : [{ field: 'email', message: data.message || '회원가입 정보를 확인해 주세요.' }];
        focusErrors(list);
        return;
      }
      router.push(returnTo);
      router.refresh();
    } catch {
      focusErrors([{ field: 'email', message: locale === 'en' ? 'Network error. Please retry.' : '네트워크 오류가 발생했습니다. 다시 시도해 주세요.' }]);
    } finally {
      setBusySubmit(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko={brandKo} en={brandEn} />
        <h1 className="text-2xl font-black text-brand-navy">
          {locale === 'en' ? 'Sign up' : '회원가입'}
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          {locale === 'en'
            ? 'Complete the 6 required fields, accept terms, and verify your email.'
            : '필수 6개 항목과 약관 동의, 이메일 인증을 완료하면 가입됩니다.'}
        </p>

        <div className="mt-5">
          <ErrorSummary errors={errors} summaryRef={summaryRef} />
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="field-name" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? 'Name' : '이름'} *
              </label>
              <input
                id="field-name"
                name="name"
                required
                maxLength={50}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>

            <div>
              <label htmlFor="field-loginId" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? 'User ID (4–30 chars)' : '아이디 (4~30자 영문·숫자·밑줄)'} *
              </label>
              <input
                id="field-loginId"
                name="loginId"
                required
                pattern="[A-Za-z0-9_]{4,30}"
                autoComplete="username"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>
          </div>

          <div>
            <label htmlFor="field-email" className="mb-1.5 block text-sm font-bold text-brand-navy">
              {locale === 'en' ? 'Email' : '이메일'} *
            </label>
            <div className="flex gap-2">
              <input
                id="field-email"
                name="email"
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-border-strong px-3 text-base"
              />
              <button
                type="button"
                onClick={handleSendOtp}
                disabled={busyOtp}
                aria-busy={busyOtp}
                className="min-h-11 shrink-0 cursor-pointer rounded-md border border-brand-teal bg-surface-soft px-4 text-xs font-bold text-brand-teal hover:bg-brand-mint disabled:opacity-50"
              >
                {busyOtp
                  ? locale === 'en' ? 'Sending...' : '발송 중...'
                  : locale === 'en' ? 'Send code' : '인증번호 발송'}
              </button>
            </div>
            {otpSent && (
              <p className="mt-1.5 text-xs font-semibold text-status-success">
                {locale === 'en'
                  ? 'Verification code sent (valid 5 minutes).'
                  : '인증번호를 발송했습니다. 이메일을 확인해 6자리를 입력하세요 (5분 유효).'}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="field-otpCode" className="mb-1.5 block text-sm font-bold text-brand-navy">
              {locale === 'en' ? 'Email verification code (6 digits)' : '이메일 인증번호 (6자리)'} *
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
              className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base tracking-widest tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="field-birthDate" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? 'Date of birth (age 14+)' : '생년월일 (만 14세 이상)'} *
              </label>
              <input
                id="field-birthDate"
                name="birthDate"
                type="date"
                required
                min="1900-01-01"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>

            <div>
              <label htmlFor="field-mobile" className="mb-1.5 block text-sm font-bold text-brand-navy">
                {locale === 'en' ? 'Mobile phone number' : '휴대전화 번호'} *
              </label>
              <input
                id="field-mobile"
                name="mobile"
                type="tel"
                required
                maxLength={20}
                autoComplete="tel"
                placeholder="010-0000-0000"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>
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
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-border-strong px-3 text-base"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="min-h-11 cursor-pointer rounded-md border border-border-subtle px-3 text-xs font-semibold text-brand-navy"
              >
                {showPw ? (locale === 'en' ? 'Hide' : '숨김') : (locale === 'en' ? 'Show' : '보기')}
              </button>
            </div>
            <p className="mt-1 text-xs text-text-muted">
              {locale === 'en'
                ? '12–128 chars with uppercase, lowercase, digit, and ASCII special character.'
                : '12~128자, 영문 대문자·소문자·숫자·특수문자를 각각 1개 이상 포함해야 합니다.'}
            </p>
          </div>

          <div>
            <label htmlFor="field-passwordConfirm" className="mb-1.5 block text-sm font-bold text-brand-navy">
              {locale === 'en' ? 'Confirm password' : '비밀번호 확인'} *
            </label>
            <input
              id="field-passwordConfirm"
              name="passwordConfirm"
              type={showPw ? 'text' : 'password'}
              required
              maxLength={128}
              autoComplete="new-password"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
            />
          </div>

          <details className="rounded-lg border border-border-subtle p-4 text-xs text-text-muted">
            <summary className="cursor-pointer font-bold text-brand-navy">
              {locale === 'en' ? 'Read terms and personal data consent' : '약관 및 개인정보 수집·이용 동의 내용 보기'}
            </summary>
            <div className="mt-3 space-y-3 whitespace-pre-wrap">
              <div>
                <strong className="text-brand-navy">{locale === 'en' ? 'Terms' : '이용약관'}</strong>
                <p className="mt-1">{termsBody}</p>
              </div>
              <div>
                <strong className="text-brand-navy">
                  {locale === 'en' ? 'Member personal data consent' : '회원 개인정보 수집·이용 동의'}
                </strong>
                <p className="mt-1">{privacyBody}</p>
              </div>
            </div>
          </details>

          <div className="space-y-2 pt-1 text-sm">
            <label htmlFor="field-agreeTerms" className="flex min-h-11 cursor-pointer items-center gap-2.5">
              <input
                id="field-agreeTerms"
                type="checkbox"
                checked={agreeTerms}
                onChange={(e) => setAgreeTerms(e.target.checked)}
                aria-invalid={errors.some((err) => err.field === 'agreeTerms')}
                required
                className="size-4 accent-brand-teal"
              />
              <span>{locale === 'en' ? '[Required] Agree to Terms of Service' : '[필수] 이용약관 동의'}</span>
            </label>
            <label htmlFor="field-agreePrivacy" className="flex min-h-11 cursor-pointer items-center gap-2.5">
              <input
                id="field-agreePrivacy"
                type="checkbox"
                checked={agreePrivacy}
                onChange={(e) => setAgreePrivacy(e.target.checked)}
                aria-invalid={errors.some((err) => err.field === 'agreePrivacy')}
                required
                className="size-4 accent-brand-teal"
              />
              <span>
                {locale === 'en'
                  ? '[Required] Agree to Personal Data Collection & Use'
                  : '[필수] 개인정보 수집·이용 동의'}
              </span>
            </label>
            <label htmlFor="field-confirmAge14" className="flex min-h-11 cursor-pointer items-center gap-2.5">
              <input
                id="field-confirmAge14"
                type="checkbox"
                checked={confirmAge14}
                onChange={(e) => setConfirmAge14(e.target.checked)}
                aria-invalid={errors.some((err) => err.field === 'confirmAge14')}
                required
                className="size-4 accent-brand-teal"
              />
              <span>{locale === 'en' ? 'I am at least 14 years old.' : '만 14세 이상입니다.'}</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={busySubmit}
            aria-busy={busySubmit}
            className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-50"
          >
            {busySubmit
              ? locale === 'en' ? 'Registering...' : '가입 처리 중...'
              : locale === 'en' ? 'Complete sign up' : '회원가입 완료'}
          </button>
        </form>

        <div className="mt-6 border-t border-border-subtle pt-4 text-xs font-bold text-brand-teal">
          <Link href={`/login?returnTo=${encodeURIComponent(returnTo)}`} className="hover:underline">
            {locale === 'en' ? 'Already have an account? Sign in' : '이미 계정이 있으신가요? 로그인'}
          </Link>
        </div>
      </div>
    </div>
  );
}
