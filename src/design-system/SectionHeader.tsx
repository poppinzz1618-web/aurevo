import type { ReactNode } from 'react';

export interface SectionHeaderProps {
  /** Quiet unboxed editorial kicker (never wrapped in a pill or uppercase shout). */
  kicker?: string;
  title: string;
  description?: string;
  align?: 'left' | 'center';
  action?: ReactNode;
  className?: string;
}

export function SectionHeader({
  kicker,
  title,
  description,
  align = 'left',
  action,
  className = '',
}: SectionHeaderProps) {
  const alignClasses =
    align === 'center' ? 'mx-auto text-center items-center' : 'text-left items-start';

  return (
    <div
      className={`flex flex-col gap-3 ${
        action && align === 'left'
          ? 'md:flex-row md:items-end md:justify-between'
          : alignClasses
      } ${className}`}
    >
      <div className={`max-w-2xl space-y-2.5 ${align === 'center' ? 'mx-auto' : ''}`}>
        {kicker && (
          <p className="text-sm font-medium text-[#007E6B] tracking-normal">
            {kicker}
          </p>
        )}
        <h2 className="font-display text-2xl font-semibold tracking-tight text-[#071D35] sm:text-3xl [text-wrap:balance]">
          {title}
        </h2>
        {description && (
          <p className="text-[15px] leading-relaxed text-[#3D5268] sm:text-base">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0 pt-1 md:pt-0">{action}</div>}
    </div>
  );
}
