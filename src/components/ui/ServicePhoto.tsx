'use client';

import React, { useState } from 'react';

export function ServicePhoto({
  photoId,
  altPhotoId,
  alt,
  fallbackText,
  className = 'h-48 w-full object-cover',
  priority = false,
}: {
  photoId: number;
  altPhotoId?: number;
  alt: string;
  fallbackText: string;
  className?: string;
  priority?: boolean;
}) {
  const [stage, setStage] = useState<'primary' | 'alt' | 'fallback'>('primary');

  if (stage === 'fallback') {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center bg-linear-to-br from-brand-mint to-surface-subtle p-4 text-center text-sm font-semibold text-brand-teal ${className}`}
      >
        {fallbackText}
      </div>
    );
  }

  const activeId = stage === 'primary' ? photoId : (altPhotoId ?? photoId);
  const src = `https://images.pexels.com/photos/${activeId}/pexels-photo-${activeId}.jpeg?auto=compress&cs=tinysrgb&w=900`;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        if (stage === 'primary' && altPhotoId) {
          setStage('alt');
        } else {
          setStage('fallback');
        }
      }}
    />
  );
}
