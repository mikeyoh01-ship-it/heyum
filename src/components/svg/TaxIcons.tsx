import React from 'react';

export const TAX_CATEGORY_ORDER = [
  'INCOME_TAX',
  'VAT',
  'CORPORATE_TAX',
  'CAPITAL_GAINS',
  'INHERITANCE_GIFT',
  'BUSINESS_TAX',
  'YEAR_END',
  'OTHER_TAX',
] as const;

export const TAX_PALETTES: Record<string, [string, string, string]> = {
  INCOME_TAX: ['#e1f0ed', '#287a76', '#8fc7b9'],
  VAT: ['#e6eff8', '#346b9b', '#9bbbe0'],
  CORPORATE_TAX: ['#e9eaf6', '#5b6196', '#b2b5de'],
  CAPITAL_GAINS: ['#f3e9db', '#996d3d', '#dbb783'],
  INHERITANCE_GIFT: ['#f4e5e9', '#a35473', '#dfa3b8'],
  BUSINESS_TAX: ['#e8efdf', '#5f8245', '#b3ce91'],
  YEAR_END: ['#e2edf2', '#367b91', '#94c7d7'],
  OTHER_TAX: ['#ece8f3', '#756394', '#c2afd9'],
};

export function TaxIconPaths({ categoryCode }: { categoryCode: string }) {
  switch (categoryCode) {
    case 'INCOME_TAX':
      return (
        <>
          <rect x="5" y="10" width="32" height="24" rx="4" />
          <path d="M5 17h32M27 25h5" />
        </>
      );
    case 'VAT':
      return (
        <path d="M9 5h24v32l-6-4-6 4-6-4-6 4zM14 13h14M14 20h14M14 27h8" />
      );
    case 'CORPORATE_TAX':
      return (
        <path d="M7 37V12l15-7v32M22 17h15v20M12 18h5M12 25h5M27 23h5M27 30h5" />
      );
    case 'CAPITAL_GAINS':
      return (
        <path d="M4 20L21 5l17 15M9 17v20h24V17M17 37V25h8v12" />
      );
    case 'INHERITANCE_GIFT':
      return (
        <>
          <rect x="5" y="15" width="32" height="22" rx="2" />
          <path d="M21 15v22M5 23h32M21 15c-18 0-13-17-4-8l4 8c18 0 13-17 4-8z" />
        </>
      );
    case 'BUSINESS_TAX':
      return (
        <path d="M6 17l4-11h22l4 11M6 17v20h30V17M6 17h30M15 37V26h12v11" />
      );
    case 'YEAR_END':
      return (
        <>
          <rect x="8" y="4" width="26" height="34" rx="3" />
          <path d="M13 10h16v7H13zM13 24h3M20 24h3M27 24h3M13 31h3M20 31h3M27 31h3" />
        </>
      );
    default:
      return (
        <path d="M21 5v32M7 12h28M10 12L4 26h12zM32 12l-6 14h12zM12 37h18" />
      );
  }
}

export function TaxIcon({
  categoryCode,
  size = 40,
  className = '',
}: {
  categoryCode: string;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 42 42"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <TaxIconPaths categoryCode={categoryCode} />
    </svg>
  );
}
