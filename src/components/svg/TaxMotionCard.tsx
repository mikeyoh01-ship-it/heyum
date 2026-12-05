'use client';

import React, { useRef } from 'react';
import { TAX_PALETTES, TaxIconPaths } from './TaxIcons';

export function TaxMotionVisual({ categoryCode }: { categoryCode: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [bg, ink, accent] = TAX_PALETTES[categoryCode] ?? TAX_PALETTES.INCOME_TAX!;

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const el = boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
    el.style.setProperty('--rx', `${(-y * 9).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(x * 11).toFixed(2)}deg`);
    el.style.setProperty('--dx', `${(x * 11).toFixed(2)}px`);
    el.style.setProperty('--dy', `${(y * 8).toFixed(2)}px`);
  };

  const handleLeave = () => {
    const el = boxRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--dx', '0px');
    el.style.setProperty('--dy', '0px');
  };

  return (
    <div
      ref={boxRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onPointerCancel={handleLeave}
      style={{ backgroundColor: bg }}
      className="relative h-28 w-full overflow-hidden rounded-lg [perspective:450px]"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 220 108"
        width={220}
        height={108}
        className="block h-full w-full transition-transform duration-200 ease-out motion-reduce:transition-none motion-reduce:transform-none"
        style={{
          transform: 'rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))',
        }}
      >
        <g
          className="transition-transform duration-200 ease-out motion-reduce:transform-none"
          style={{ transform: 'translate(var(--dx, 0px), var(--dy, 0px))' }}
        >
          <circle cx="110" cy="54" r="44" fill={accent} opacity="0.32" />
          <circle
            cx="110"
            cy="54"
            r="38"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.5"
            strokeDasharray="3 5"
          />
          <circle cx="52" cy="27" r="12" fill={accent} opacity="0.6" />
          <circle cx="168" cy="83" r="9" fill={accent} opacity="0.75" />
          <path
            d="M166 19v14m-7-7h14M47 75v12m-6-6h12"
            stroke={ink}
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.7"
          />
        </g>
        <g
          className="transition-transform duration-200 ease-out motion-reduce:transform-none"
          style={{
            transform: 'translate(calc(var(--dx, 0px) * -0.6), calc(var(--dy, 0px) * -0.6))',
          }}
        >
          <rect
            x="79"
            y="20"
            width="62"
            height="68"
            rx="14"
            fill={ink}
            opacity="0.12"
            transform="translate(4 5)"
          />
          <rect x="79" y="20" width="62" height="68" rx="14" fill="#ffffff" />
          <svg
            x="87"
            y="31"
            width="46"
            height="46"
            viewBox="0 0 42 42"
            fill="none"
            stroke={ink}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <TaxIconPaths categoryCode={categoryCode} />
          </svg>
        </g>
      </svg>
    </div>
  );
}
