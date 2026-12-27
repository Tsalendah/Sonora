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
  md: 'h-12 w-12 rounded-lg',
  lg: 'h-16 w-16 rounded-lg',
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

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden bg-gradient-to-br from-zinc-800 via-zinc-900 to-zinc-950 border border-white/[0.06] flex items-center justify-center',
        SIZE_CLASSES[size],
        className
      )}
    >
      {showImage ? (
        // Using standard <img> for local blob URLs and dynamic user cover art
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Disc3 className={cn('text-zinc-600', ICON_CLASSES[size])} strokeWidth={1.5} />
      )}
    </div>
  );
}
