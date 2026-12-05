import React from 'react';
import { TAX_PALETTES } from './TaxIcons';

const PAPER = '#fffdf8';
const NAVY = '#234454';
const GOLD = '#d9ac68';

function SvgDoc({ x, y, ink, accent }: { x: number; y: number; ink: string; accent: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="92" height="116" rx="7" fill={PAPER} />
      <rect x="13" y="17" width="46" height="7" rx="3" fill={ink} />
      <path d="M13 39h64M13 53h50M13 67h60M13 81h36" stroke={accent} strokeWidth="5" strokeLinecap="round" />
      <path d="m60 94 7 7 13-16" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

function SvgCoin({ x, y, r = 23 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill={GOLD} />
      <circle r={r - 5} fill="none" stroke="#fff4d9" strokeWidth="2" />
      <path
        d="M-10 -7l5 15 5-13 5 13 5-15M-13 -1h26"
        fill="none"
        stroke="#785a32"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </g>
  );
}

function SvgPerson({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle cx="0" cy="0" r="20" fill="#d5a788" />
      <path d="M-20 -3c-6-30 40-30 40 0-10-12-27-14-40 0" fill={NAVY} />
      <path d="M-39 75V48Q-37 25 0 25Q37 25 39 48V75" fill={color} />
    </g>
  );
}

function SvgCalc({ x, y, bg }: { x: number; y: number; bg: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="64" height="94" rx="9" fill={NAVY} />
      <rect x="9" y="10" width="46" height="18" rx="3" fill={bg} />
      {Array.from({ length: 12 }, (_, k) => (
        <rect
          key={k}
          x={9 + (k % 3) * 16}
          y={36 + Math.floor(k / 3) * 13}
          width="12"
          height="9"
          rx="2"
          fill={k === 11 ? GOLD : PAPER}
        />
      ))}
    </g>
  );
}

export function CaseIllustration({
  illustrationKey,
  className = 'block h-full w-full',
}: {
  illustrationKey: string;
  className?: string;
}) {
  const [bg, ink, accent] = TAX_PALETTES[illustrationKey] ?? TAX_PALETTES.INCOME_TAX!;

  let scene: React.ReactNode;
  switch (illustrationKey) {
    case 'INCOME_TAX':
      scene = (
        <>
          <SvgPerson x={126} y={79} color={ink} />
          <rect x="72" y="151" width="335" height="12" rx="6" fill={NAVY} />
          <rect x="146" y="104" width="98" height="49" rx="5" fill={PAPER} />
          <circle cx="196" cy="128" r="5" fill={accent} />
          <SvgDoc x={262} y={36} ink={ink} accent={accent} />
          <SvgCoin x={372} y={127} />
        </>
      );
      break;
    case 'VAT':
      scene = (
        <>
          <SvgDoc x={106} y={36} ink={ink} accent={accent} />
          <g transform="translate(220 50)">
            <rect width="111" height="93" rx="9" fill={PAPER} />
            <path d="M18 72h76M20 72V18" stroke={accent} strokeWidth="3" />
            <path d="m25 61 20-17 20 9 23-30" stroke={ink} strokeWidth="5" fill="none" />
          </g>
          <SvgCalc x={318} y={80} bg={bg} />
        </>
      );
      break;
    case 'CORPORATE_TAX':
      scene = (
        <>
          <g transform="translate(85 28)">
            <rect width="107" height="134" rx="7" fill={ink} />
            {Array.from({ length: 12 }, (_, k) => (
              <rect
                key={k}
                x={13 + (k % 3) * 29}
                y={14 + Math.floor(k / 3) * 28}
                width="18"
                height="17"
                rx="2"
                fill={PAPER}
              />
            ))}
          </g>
          <SvgDoc x={223} y={39} ink={ink} accent={accent} />
          <SvgCoin x={355} y={137} />
        </>
      );
      break;
    case 'CAPITAL_GAINS':
      scene = (
        <>
          <g transform="translate(100 32)">
            <path d="M0 46 62 0l62 46" fill={ink} stroke={ink} strokeWidth="8" strokeLinejoin="round" />
            <rect x="12" y="45" width="100" height="78" rx="3" fill={PAPER} />
            <rect x="51" y="79" width="25" height="44" rx="3" fill={accent} />
            <rect x="25" y="59" width="22" height="22" rx="3" fill={accent} />
            <rect x="80" y="59" width="20" height="22" rx="3" fill={accent} />
          </g>
          <SvgDoc x={257} y={39} ink={ink} accent={accent} />
          <g transform="translate(359 120) rotate(-22)">
            <circle r="19" fill="none" stroke={GOLD} strokeWidth="8" />
            <path d="M19 0h48v11h-14v-8" fill="none" stroke={GOLD} strokeWidth="8" strokeLinejoin="round" />
          </g>
        </>
      );
      break;
    case 'INHERITANCE_GIFT':
      scene = (
        <>
          <SvgPerson x={106} y={74} color={ink} />
          <SvgPerson x={182} y={79} color={accent} />
          <g transform="translate(249 64)">
            <rect x="0" y="24" width="96" height="76" rx="5" fill={PAPER} />
            <rect x="-5" y="17" width="106" height="22" rx="5" fill={GOLD} />
            <path d="M48 20v80" stroke={GOLD} strokeWidth="14" />
            <path d="M48 19C-4 14 15-25 48 19C83-25 100 14 48 19" fill="none" stroke={ink} strokeWidth="5" />
          </g>
          <SvgCoin x={380} y={132} r={18} />
        </>
      );
      break;
    case 'BUSINESS_TAX':
      scene = (
        <>
          <g transform="translate(78 37)">
            <rect x="12" y="43" width="148" height="90" rx="4" fill={PAPER} />
            <path d="M0 43 14 0h144l14 43Z" fill={ink} />
            <path d="M33 0 25 43M69 0 65 43M105 0l4 43M140 0l9 43" stroke={PAPER} strokeWidth="12" />
            <rect x="29" y="63" width="60" height="42" fill={accent} />
            <rect x="105" y="62" width="30" height="71" fill={accent} />
          </g>
          <SvgDoc x={280} y={40} ink={ink} accent={accent} />
        </>
      );
      break;
    case 'YEAR_END':
      scene = (
        <>
          <SvgDoc x={110} y={32} ink={ink} accent={accent} />
          <SvgCalc x={244} y={63} bg={bg} />
          <SvgCoin x={342} y={115} r={28} />
          <path d="M330 44h58m-29-12v24" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        </>
      );
      break;
    default:
      scene = (
        <>
          <SvgDoc x={103} y={33} ink={ink} accent={accent} />
          <g transform="translate(280 94)" stroke={ink} strokeWidth="6" fill="none" strokeLinecap="round">
            <path d="M0-55v114M-65-40H65M-45-40l-27 51h54zM45-40 18 11h54zM-28 59h56" />
          </g>
          <SvgCoin x={385} y={134} r={19} />
        </>
      );
  }

  return (
    <svg
      className={className}
      viewBox="0 0 480 200"
      width={480}
      height={200}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
    >
      <rect width="480" height="200" fill={bg} />
      <circle cx="405" cy="16" r="110" fill={accent} opacity="0.28" />
      <circle cx="38" cy="176" r="70" fill={accent} opacity="0.22" />
      <ellipse cx="240" cy="174" rx="174" ry="11" fill={ink} opacity="0.09" />
      <path d="M48 45v14m-7-7h14M421 115v14m-7-7h14" stroke={ink} strokeWidth="2" opacity="0.5" strokeLinecap="round" />
      {scene}
    </svg>
  );
}
