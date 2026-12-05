'use client';

import React, { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorSummary } from '@/components/forms/AuthFormParts';
import {
  APPLICANT_TYPE_OPTIONS,
  createIdempotencyKey,
  formatBytes,
  readCsrfCookie,
  TAX_CATEGORY_OPTIONS,
} from '@/lib/client-api';

interface UploadedFile {
  fileId: string;
  originalName: string;
  bytes: number;
}

export function MemberApplyFormClient({
  locale,
  initialCategory,
  initialService,
  services,
}: {
  locale: 'ko' | 'en';
  initialCategory: string;
  initialService: string;
  services: Array<{ code: string; title: string; categoryCode: string }>;
}) {
  const router = useRouter();
  const summaryRef = useRef<HTMLDivElement>(null);

  const [categoryCode, setCategoryCode] = useState(
    TAX_CATEGORY_OPTIONS.some((c) => c.code === initialCategory) ? initialCategory : 'INCOME_TAX',
  );
  const [serviceCode, setServiceCode] = useState(initialService);
  const [applicantType, setApplicantType] = useState<'INDIVIDUAL' | 'SOLE_PROPRIETOR' | 'CORPORATION' | 'OTHER'>('INDIVIDUAL');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [visibilityRequest, setVisibilityRequest] = useState<'PRIVATE' | 'PUBLIC'>('PRIVATE');
  const [caseConsent, setCaseConsent] = useState(false);
  const [agreePrivacy, setAgreePrivacy] = useState(false);

  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Array<{ field: string; message: string }>>([]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (!selected) return;
    if (files.length >= 5) {
      setErrors([{ field: 'files', message: '첨부파일은 메시지당 최대 5개까지 가능합니다.' }]);
      return;
    }
    setUploading(true);
    setErrors([]);
    try {
      const fd = new FormData();
      fd.append('file', selected);
      const res = await fetch('/api/v1/files', {
        method: 'POST',
        headers: { 'x-csrf-token': readCsrfCookie() },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'files', message: data.message ?? '파일 업로드에 실패했습니다.' }]);
        summaryRef.current?.focus();
      } else {
        setFiles((prev) => [
          ...prev,
          {
            fileId: data.file.fileId,
            originalName: data.file.originalName,
            bytes: data.file.bytes,
          },
        ]);
      }
    } catch {
      setErrors([{ field: 'files', message: '네트워크 오류로 파일 업로드에 실패했습니다.' }]);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: Array<{ field: string; message: string }> = [];
    if (!subject.trim()) nextErrors.push({ field: 'subject', message: '상담 제목을 입력해 주세요.' });
    if (!body.trim()) nextErrors.push({ field: 'body', message: '상담 내용을 입력해 주세요.' });
    if (!agreePrivacy) {
      nextErrors.push({ field: 'agreePrivacy', message: '개인정보 수집·이용에 동의해 주세요.' });
    }
    if (nextErrors.length > 0) {
      setErrors(nextErrors);
      setTimeout(() => summaryRef.current?.focus(), 0);
      return;
    }

    setSubmitting(true);
    setErrors([]);
    try {
      const res = await fetch('/api/v1/consultations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': readCsrfCookie(),
          'idempotency-key': createIdempotencyKey(),
        },
        body: JSON.stringify({
          categoryCode,
          serviceCode: serviceCode || null,
          applicantType,
          subject: subject.trim(),
          body: body.trim(),
          visibilityRequest,
          caseConsent,
          agreePrivacy: true,
          fileIds: files.map((f) => f.fileId),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrors([{ field: 'form', message: data.message ?? '상담 접수에 실패했습니다.' }]);
        setTimeout(() => summaryRef.current?.focus(), 0);
        return;
      }
      router.push(`/me/consultations/${data.consultId}`);
      router.refresh();
    } catch {
      setErrors([{ field: 'form', message: '네트워크 오류가 발생했습니다. 다시 시도해 주세요.' }]);
      setTimeout(() => summaryRef.current?.focus(), 0);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-6 space-y-6 rounded-xl border border-border-subtle bg-surface-page p-6 md:p-8"
    >
      <ErrorSummary errors={errors} summaryRef={summaryRef} />

      <div className="rounded-lg border-l-4 border-status-pending-text bg-status-pending-bg p-4 text-xs leading-relaxed text-brand-navy">
        {locale === 'en'
          ? 'Security notice: Do not enter Resident Registration Numbers or full bank account numbers in the inquiry text.'
          : '보안 안내: 주민등록번호, 계좌번호 등 고유식별·금융정보는 본문에 기재하지 마세요.'}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
          <label htmlFor="field-service" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Service (optional)' : '관련 서비스 (선택)'}
          </label>
          <select
            id="field-service"
            value={serviceCode}
            onChange={(e) => setServiceCode(e.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle bg-surface-page px-3 text-sm text-brand-navy"
          >
            <option value="">{locale === 'en' ? 'Not specified' : '선택 안 함'}</option>
            {services.map((s) => (
              <option key={s.code} value={s.code}>
                {s.title}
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
        <div className="flex items-center justify-between">
          <label htmlFor="field-subject" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Subject *' : '상담 제목 *'}
          </label>
          <span className="text-xs tabular-nums text-text-muted">{subject.length} / 120</span>
        </div>
        <input
          id="field-subject"
          type="text"
          maxLength={120}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder={locale === 'en' ? 'Brief summary of your tax inquiry' : '상담 핵심 주제를 입력해 주세요'}
          className="mt-1.5 min-h-11 w-full rounded-lg border border-border-subtle px-3.5 text-sm text-brand-navy"
        />
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label htmlFor="field-body" className="block text-sm font-bold text-brand-navy">
            {locale === 'en' ? 'Consultation details *' : '상담 내용 *'}
          </label>
          <span className="text-xs tabular-nums text-text-muted">{body.length} / 5000</span>
        </div>
        <textarea
          id="field-body"
          rows={7}
          maxLength={5000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            locale === 'en'
              ? 'Describe facts, dates, and questions clearly.'
              : '사실관계, 거래 시기, 궁금하신 세무 사항을 구체적으로 작성해 주세요.'
          }
          className="mt-1.5 w-full rounded-lg border border-border-subtle p-3.5 text-sm leading-relaxed text-brand-navy"
        />
      </div>

      <div>
        <label htmlFor="field-files" className="block text-sm font-bold text-brand-navy">
          {locale === 'en'
            ? 'Private attachments (PDF, JPG, PNG, XLSX, DOCX, HWPX · max 10MB each)'
            : '비공개 증빙 첨부 (PDF, JPG, PNG, XLSX, DOCX, HWPX · 파일당 최대 10MB, 최대 5개)'}
        </label>
        <input
          id="field-files"
          type="file"
          disabled={uploading}
          onChange={handleFileSelect}
          className="mt-1.5 block min-h-11 w-full rounded-lg border border-border-subtle bg-surface-subtle p-2 text-sm text-brand-navy"
        />
        {uploading && (
          <p className="mt-1 text-xs font-bold text-brand-teal">
            {locale === 'en' ? 'Scanning & uploading securely...' : '악성코드 검사 및 비공개 저장소 업로드 중...'}
          </p>
        )}
        {files.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {files.map((f) => (
              <li
                key={f.fileId}
                className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-subtle px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-brand-navy">
                  ✓ {f.originalName} ({formatBytes(f.bytes)})
                </span>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((x) => x.fileId !== f.fileId))}
                  className="ml-3 font-bold text-status-danger hover:underline"
                >
                  {locale === 'en' ? 'Remove' : '삭제'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset className="space-y-3 rounded-xl border border-border-subtle bg-surface-subtle p-4">
        <legend className="px-1 text-xs font-extrabold text-brand-navy">
          {locale === 'en' ? 'Visibility & Consent Options' : '공개 설정 및 동의'}
        </legend>

        <div className="flex flex-wrap gap-4">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-brand-navy">
            <input
              type="radio"
              name="visibilityRequest"
              checked={visibilityRequest === 'PRIVATE'}
              onChange={() => setVisibilityRequest('PRIVATE')}
            />
            {locale === 'en' ? 'Private (default)' : '비밀 상담 (기본)'}
          </label>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-brand-navy">
            <input
              type="radio"
              name="visibilityRequest"
              checked={visibilityRequest === 'PUBLIC'}
              onChange={() => setVisibilityRequest('PUBLIC')}
            />
            {locale === 'en'
              ? 'Request public summary (only after editorial review & approval)'
              : '공개 희망 (담당자 비식별 검수·승인 후 별도 원고만 게시)'}
          </label>
        </div>

        <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-sm text-brand-navy">
          <input
            id="field-caseConsent"
            type="checkbox"
            checked={caseConsent}
            onChange={(e) => setCaseConsent(e.target.checked)}
            className="mt-1 h-4 w-4"
          />
          <span>
            {locale === 'en'
              ? '[Optional] Allow anonymized consultation case study publication (withdrawable anytime in My Page)'
              : '[선택] 개인·사업자 식별정보를 제거한 상담사례 활용 동의 (마이페이지에서 언제든 철회 가능)'}
          </span>
        </label>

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
              ? '[Required] I agree to personal information collection for tax consultation.'
              : '[필수] 세무 상담 처리를 위한 개인정보 수집·이용에 동의합니다.'}
          </span>
        </label>
      </fieldset>

      <button
        type="submit"
        disabled={submitting || uploading}
        aria-busy={submitting}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-brand-teal px-6 text-sm font-bold text-white hover:bg-brand-teal-hover disabled:opacity-60"
      >
        {submitting
          ? locale === 'en'
            ? 'Submitting...'
            : '상담 접수 중...'
          : locale === 'en'
            ? 'Submit consultation'
            : '온라인 상담 접수'}
      </button>
    </form>
  );
}
