import React from 'react';

export function AuthBrandHeader({
  ko,
  en,
}: {
  ko: string;
  en: string;
}) {
  return (
    <div className="mb-6 text-center" data-testid="auth-brand">
      <strong className="block text-2xl font-black tracking-tight text-brand-navy">{ko}</strong>
      <small className="mt-1 block text-[11px] font-bold tracking-[0.16em] text-brand-teal">
        {en}
      </small>
    </div>
  );
}

export function ErrorSummary({
  errors,
  summaryRef,
}: {
  errors: Array<{ field: string; message: string }>;
  summaryRef: React.RefObject<HTMLDivElement | null>;
}) {
  if (errors.length === 0) return null;
  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      role="alert"
      aria-live="assertive"
      className="mb-5 rounded-lg border-l-4 border-status-danger bg-status-danger-bg p-4 text-sm text-status-danger"
    >
      <p className="font-bold">입력 항목을 확인해 주세요.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {errors.map((e, i) => (
          <li key={`${e.field}-${i}`}>
            <a href={`#field-${e.field}`} className="underline">
              {e.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
