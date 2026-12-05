'use client';

import React, { useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AuthBrandHeader, ErrorSummary } from '@/components/forms/AuthFormParts';

export function PasswordResetClient({
  brandKo,
  brandEn,
  locale,
}: {
  brandKo: string;
  brandEn: string;
  locale: 'ko' | 'en';
}) {
  const sp = useSearchParams();
  const tokenParam = sp.get('token') ?? '';

  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);
  const summaryRef = useRef<HTMLDivElement>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/password-reset/request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        const list = Array.isArray(data.fieldErrors) && data.fieldErrors.length > 0
          ? data.fieldErrors.map((f: { field: string; message?: string }) => ({ field: f.field, message: f.message || data.message }))
          : [{ field: 'email', message: data.message }];
        setErrors(list);
        setTimeout(() => summaryRef.current?.focus(), 0);
        return;
      }
      setMessage(data.message);
    } catch {
      setErrors([{ field: 'email', message: locale === 'en' ? 'Network error. Please retry.' : '네트워크 오류가 발생했습니다.' }]);
      setTimeout(() => summaryRef.current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: tokenParam, newPassword, newPasswordConfirm }),
      });
      const data = await res.json();
      if (!res.ok) {
        const list = Array.isArray(data.fieldErrors) && data.fieldErrors.length > 0
          ? data.fieldErrors.map((f: { field: string; message?: string }) => ({ field: f.field, message: f.message || data.message }))
          : [{ field: 'newPassword', message: data.message }];
        setErrors(list);
        setTimeout(() => summaryRef.current?.focus(), 0);
        return;
      }
      setMessage(
        locale === 'en'
          ? 'Password updated. All previous sessions have been revoked.'
          : '비밀번호가 변경되었으며 기존 세션이 모두 만료되었습니다. 다시 로그인해 주세요.',
      );
    } catch {
      setErrors([{ field: 'newPassword', message: locale === 'en' ? 'Network error. Please retry.' : '네트워크 오류가 발생했습니다.' }]);
      setTimeout(() => summaryRef.current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko={brandKo} en={brandEn} />
        <h1 className="text-2xl font-black text-brand-navy">
          {locale === 'en' ? 'Reset password' : '비밀번호 재설정'}
        </h1>
        <div className="mt-4">
          <ErrorSummary errors={errors} summaryRef={summaryRef} />
        </div>
        {message && (
          <p className="mb-4 rounded-lg bg-status-success-bg p-3 text-sm text-status-success">
            {message}
          </p>
        )}

        {!tokenParam ? (
          <form onSubmit={handleRequest} className="space-y-4">
            <div>
              <label htmlFor="field-email" className="mb-1.5 block text-sm font-bold">
                {locale === 'en' ? 'Registered email' : '가입 이메일'} *
              </label>
              <input
                id="field-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-50"
            >
              {locale === 'en' ? 'Send reset link' : '재설정 링크 발송'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div>
              <label htmlFor="field-newPassword" className="mb-1.5 block text-sm font-bold">
                {locale === 'en' ? 'New password' : '새 비밀번호'} *
              </label>
              <input
                id="field-newPassword"
                type="password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>
            <div>
              <label htmlFor="field-newPasswordConfirm" className="mb-1.5 block text-sm font-bold">
                {locale === 'en' ? 'Confirm new password' : '새 비밀번호 확인'} *
              </label>
              <input
                id="field-newPasswordConfirm"
                type="password"
                required
                maxLength={128}
                autoComplete="new-password"
                value={newPasswordConfirm}
                onChange={(e) => setNewPasswordConfirm(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-50"
            >
              {locale === 'en' ? 'Update password' : '비밀번호 변경'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
