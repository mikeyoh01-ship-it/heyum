'use client';

import React, { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuthBrandHeader, ErrorSummary } from '@/components/forms/AuthFormParts';

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  for (const part of document.cookie.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

export default function AdminLoginPage() {
  const router = useRouter();
  const [stage, setStage] = useState<'login' | 'setup' | 'verify'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [setupInfo, setSetupInfo] = useState<{
    secret: string;
    otpauthUrl: string;
    recoveryCodes: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);
  const summaryRef = useRef<HTMLDivElement>(null);

  const fail = (field: string, message: string) => {
    setErrors([{ field, message }]);
    setTimeout(() => summaryRef.current?.focus(), 0);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/admin/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail('email', data.message || '관리자 로그인 실패');
        return;
      }
      if (data.authStage === 'PENDING_MFA_SETUP') {
        const csrf = readCookie('heyum_csrf');
        const setupRes = await fetch('/api/v1/admin/auth/mfa/setup', {
          method: 'POST',
          headers: { 'x-csrf-token': csrf },
        });
        const setupData = await setupRes.json();
        if (!setupRes.ok) {
          fail('email', setupData.message || 'MFA 초기 설정 실패');
          return;
        }
        setSetupInfo(setupData);
        setStage('setup');
      } else {
        setStage('verify');
      }
    } catch {
      fail('email', '네트워크 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setBusy(true);
    try {
      const csrf = readCookie('heyum_csrf');
      const res = await fetch('/api/v1/admin/auth/mfa/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ code: totpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        fail('totpCode', data.message || 'MFA 코드 검증 실패');
        return;
      }
      router.push('/admin');
      router.refresh();
    } catch {
      fail('totpCode', '네트워크 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <div className="rounded-xl border border-border-subtle bg-surface-page p-7">
        <AuthBrandHeader ko="세무회계 혜윰" en="HEYUM TAX & ACCOUNTING" />
        <h1 className="text-2xl font-black text-brand-navy">관리자 콘솔 로그인</h1>
        <p className="mt-1 text-sm text-text-muted">
          운영 권한 계정 및 TOTP 2단계 인증(MFA)이 필수입니다.
        </p>

        <div className="mt-4">
          <ErrorSummary errors={errors} summaryRef={summaryRef} />
        </div>

        {stage === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="field-email" className="mb-1.5 block text-sm font-bold">
                관리자 이메일 *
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
            <div>
              <label htmlFor="field-password" className="mb-1.5 block text-sm font-bold">
                비밀번호 *
              </label>
              <input
                id="field-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-navy px-5 text-sm font-bold text-white hover:bg-brand-teal disabled:opacity-50"
            >
              다음 (MFA 인증)
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyMfa} className="space-y-4">
            {stage === 'setup' && setupInfo && (
              <div className="space-y-3 rounded-lg border border-border-subtle bg-surface-subtle p-4 text-xs">
                <p className="font-bold text-brand-navy">최초 TOTP 인증기 등록</p>
                <p className="wrap-anywhere font-mono text-brand-teal">Secret: {setupInfo.secret}</p>
                <div>
                  <p className="font-bold text-brand-navy">1회용 복구 코드 (안전한 곳에 보관):</p>
                  <div className="mt-1 grid grid-cols-2 gap-1 font-mono">
                    {setupInfo.recoveryCodes.map((c) => (
                      <span key={c}>{c}</span>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="field-totpCode" className="mb-1.5 block text-sm font-bold">
                TOTP 6자리 코드 (또는 복구 코드) *
              </label>
              <input
                id="field-totpCode"
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="min-h-11 w-full rounded-md border border-border-strong px-3 text-base tabular-nums"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="min-h-11 w-full cursor-pointer rounded-lg bg-brand-navy px-5 text-sm font-bold text-white hover:bg-brand-teal disabled:opacity-50"
            >
              MFA 인증 완료
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
