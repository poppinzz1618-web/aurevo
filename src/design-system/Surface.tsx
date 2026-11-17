import type { HTMLAttributes, ReactNode } from 'react';

export type SurfaceTone = 'white' | 'subtle' | 'navy';

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  tone?: SurfaceTone;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: ReactNode;
}

const TONE_CLASSES: Record<SurfaceTone, string> = {
  white: 'bg-white border border-[#E2E8F0] text-[#071D35]',
  subtle: 'bg-[#F7F9FB] border border-[#E2E8F0] text-[#071D35]',
  navy: 'bg-[#071D35] border border-[#183452] text-white',
};

const PADDING_CLASSES = {
  none: '',
  sm: 'p-4 sm:p-5',
  md: 'p-6 sm:p-7',
  lg: 'p-7 sm:p-9',
};

/**
 * Single-elevation structural container using crisp 1px hairline borders.
 */
export function Surface({
  tone = 'white',
  padding = 'md',
  className = '',
  children,
  ...rest
}: SurfaceProps) {
  return (
    <div
      className={`rounded-xl ${TONE_CLASSES[tone]} ${PADDING_CLASSES[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
