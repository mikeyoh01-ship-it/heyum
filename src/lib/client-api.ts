export function readCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  for (const part of document.cookie.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'heyum_csrf') {
      return decodeURIComponent(rest.join('='));
    }
  }
  return '';
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const CONSULT_STATUS_META: Record<
  string,
  { ko: string; en: string; badgeClass: string; icon: string }
> = {
  RECEIVED: {
    ko: '접수 완료',
    en: 'Received',
    badgeClass: 'bg-status-pending-bg text-status-pending-text border border-border-subtle',
    icon: '●',
  },
  ACCEPTED: {
    ko: '담당 배정',
    en: 'Assigned',
    badgeClass: 'bg-surface-soft text-brand-teal border border-border-subtle',
    icon: '◆',
  },
  IN_REVIEW: {
    ko: '검토 중',
    en: 'In Review',
    badgeClass: 'bg-surface-soft text-brand-navy border border-brand-teal',
    icon: '◐',
  },
  NEED_INFO: {
    ko: '자료 보완 요청',
    en: 'Info Needed',
    badgeClass: 'bg-status-danger-bg text-status-danger border border-status-danger',
    icon: '!',
  },
  ANSWERED: {
    ko: '답변 완료',
    en: 'Answered',
    badgeClass: 'bg-surface-soft text-status-success border border-status-success',
    icon: '✓',
  },
  CLOSED: {
    ko: '상담 종료',
    en: 'Closed',
    badgeClass: 'bg-surface-subtle text-text-muted border border-border-subtle',
    icon: '■',
  },
  CANCELLED: {
    ko: '접수 취소',
    en: 'Cancelled',
    badgeClass: 'bg-surface-subtle text-text-muted border border-border-subtle',
    icon: '✕',
  },
};

export const TAX_CATEGORY_OPTIONS = [
  { code: 'INCOME_TAX', ko: '종합소득세', en: 'Individual income tax' },
  { code: 'VAT', ko: '부가가치세', en: 'Value-added tax (VAT)' },
  { code: 'CORPORATE_TAX', ko: '법인세', en: 'Corporate income tax' },
  { code: 'CAPITAL_GAINS', ko: '양도소득세', en: 'Capital gains tax' },
  { code: 'INHERITANCE_GIFT', ko: '상속·증여세', en: 'Inheritance and gift tax' },
  { code: 'BUSINESS_TAX', ko: '사업자 세무', en: 'Business tax management' },
  { code: 'YEAR_END', ko: '연말정산', en: 'Year-end tax settlement' },
  { code: 'OTHER_TAX', ko: '기타 세무', en: 'Other tax matters' },
] as const;

export const APPLICANT_TYPE_OPTIONS = [
  { code: 'INDIVIDUAL', ko: '개인', en: 'Individual' },
  { code: 'SOLE_PROPRIETOR', ko: '개인사업자', en: 'Sole proprietor' },
  { code: 'CORPORATION', ko: '법인사업자', en: 'Corporation' },
  { code: 'OTHER', ko: '기타', en: 'Other' },
] as const;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
