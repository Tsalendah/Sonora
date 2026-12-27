'use client';

import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CoverArtProps {
  src?: string;
  alt: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CoverArtProps['size']>, string> = {
  xs: 'h-9 w-9 rounded-md',
  sm: 'h-10 w-10 rounded-md',
  md: 'h-12 w-12 rounded-md',
  lg: 'h-16 w-16 rounded-lg',
};

const SIZE_PX: Record<NonNullable<CoverArtProps['size']>, number> = {
  xs: 36,
  sm: 40,
  md: 48,
  lg: 64,
};

const ICON_CLASSES: Record<NonNullable<CoverArtProps['size']>, string> = {
  xs: 'h-4 w-4',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-6 w-6',
};

export function CoverArt({ src, alt, size = 'sm', className }: CoverArtProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  const px = SIZE_PX[size];

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden bg-[#1a1916] border border-[rgba(243,239,230,0.09)] flex items-center justify-center',
        SIZE_CLASSES[size],
        className
      )}
    >
      {showImage ? (
        // Local blob URLs and user-selected artwork cannot use Next.js image optimization.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          width={px}
          height={px}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Disc3 className={cn('text-[#9e978c]', ICON_CLASSES[size])} strokeWidth={1.5} aria-hidden="true" />
      )}
    </div>
  );
}
