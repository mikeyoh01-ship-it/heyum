'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { readCsrfCookie } from '@/lib/client-api';

export function AccountSettingsClient({
  locale,
  initialName,
}: {
  locale: 'ko' | 'en';
  initialName: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [mobile, setMobile] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [withdrawPassword, setWithdrawPassword] = useState('');
  const [confirmCancelActive, setConfirmCancelActive] = useState(false);
  const [withdrawErr, setWithdrawErr] = useState('');

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg('');
    setErr('');
    try {
      const payload: Record<string, string> = { currentPassword };
      if (name.trim()) payload.name = name.trim();
      if (mobile.trim()) payload.mobile = mobile.trim();

      const res = await fetch('/api/v1/me', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErr(data.message ?? '정보 수정에 실패했습니다.');
        return;
      }
      setMsg(locale === 'en' ? 'Profile updated.' : '회원 정보가 수정되었습니다.');
      setCurrentPassword('');
      router.refresh();
    } catch {
      setErr('네트워크 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setWithdrawErr('');
    try {
      const res = await fetch('/api/v1/me/withdrawal', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
        },
        body: JSON.stringify({
          currentPassword: withdrawPassword,
          confirmCancelActive,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setWithdrawErr(data.message ?? '회원 탈퇴에 실패했습니다.');
        return;
      }
      router.push('/');
      router.refresh();
    } catch {
      setWithdrawErr('네트워크 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
      <form
        onSubmit={saveProfile}
        className="space-y-4 rounded-xl border border-border-subtle bg-surface-page p-6"
      >
        <h2 className="text-lg font-extrabold text-brand-navy">
          {locale === 'en' ? 'Update account info' : '회원정보 수정'}
        </h2>
        {msg && <p className="rounded bg-surface-soft p-3 text-xs font-bold text-status-success">{msg}</p>}
        {err && <p className="rounded bg-status-danger-bg p-3 text-xs font-bold text-status-danger">{err}</p>}
        <div>
          <label htmlFor="profile-name" className="block text-xs font-bold text-brand-navy">
            {locale === 'en' ? 'Name' : '이름'}
          </label>
          <input
            id="profile-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="profile-mobile" className="block text-xs font-bold text-brand-navy">
            {locale === 'en' ? 'New mobile (optional)' : '새 휴대전화 (변경 시 입력)'}
          </label>
          <input
            id="profile-mobile"
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="010-1234-5678"
            className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="profile-pw" className="block text-xs font-bold text-brand-navy">
            {locale === 'en' ? 'Current password *' : '현재 비밀번호 확인 *'}
          </label>
          <input
            id="profile-pw"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle px-3 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-teal px-5 text-sm font-bold text-white hover:bg-brand-teal-hover"
        >
          {locale === 'en' ? 'Save changes' : '변경 저장'}
        </button>
      </form>

      <form
        onSubmit={handleWithdraw}
        className="space-y-4 rounded-xl border border-border-subtle bg-surface-page p-6"
      >
        <h2 className="text-lg font-extrabold text-status-danger">
          {locale === 'en' ? 'Account withdrawal' : '회원 탈퇴'}
        </h2>
        <p className="text-xs leading-relaxed text-text-muted">
          {locale === 'en'
            ? 'Withdrawal anonymizes personal info, deletes private messages & attachments, and withdraws public consultations.'
            : '탈퇴 시 개인정보가 가명 처리되며, 비공개 상담 원문·첨부파일은 파기되고 공개 상담은 즉시 비공개 전환됩니다.'}
        </p>
        {withdrawErr && (
          <p className="rounded bg-status-danger-bg p-3 text-xs font-bold text-status-danger">
            {withdrawErr}
          </p>
        )}
        <div>
          <label htmlFor="withdraw-pw" className="block text-xs font-bold text-brand-navy">
            {locale === 'en' ? 'Current password *' : '현재 비밀번호 확인 *'}
          </label>
          <input
            id="withdraw-pw"
            type="password"
            value={withdrawPassword}
            onChange={(e) => setWithdrawPassword(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-border-subtle px-3 text-sm"
          />
        </div>
        <label className="flex min-h-11 cursor-pointer items-start gap-2 text-xs text-brand-navy">
          <input
            type="checkbox"
            checked={confirmCancelActive}
            onChange={(e) => setConfirmCancelActive(e.target.checked)}
            className="mt-0.5 h-4 w-4"
          />
          <span>
            {locale === 'en'
              ? 'Automatically cancel any in-progress consultations upon withdrawal.'
              : '진행 중인 상담이 있을 경우 자동 취소 후 탈퇴하는 데 동의합니다.'}
          </span>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 items-center rounded-lg border border-status-danger px-5 text-sm font-bold text-status-danger hover:bg-status-danger-bg"
        >
          {locale === 'en' ? 'Withdraw account' : '회원 탈퇴 진행'}
        </button>
      </form>
    </div>
  );
}
