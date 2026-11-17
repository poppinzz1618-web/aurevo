import { useState } from 'react';
import { AUREVO_BRAND } from '../../config/brand';

export type AurevoLogoVariant = 'horizontal' | 'full' | 'mark' | 'wordmark';
export type AurevoLogoSize = 'sm' | 'md' | 'lg' | 'xl';
export type AurevoLogoSurface = 'light' | 'dark';

export interface AurevoLogoProps {
  /**
   * - `horizontal`: Official geometric A symbol paired side-by-side with the official AUREVO™ wordmark (ideal for navigation bars and portal headers).
   * - `full`: Authoritative stacked lockup preserving symbol, AUREVO™ wordmark, and "Restaurant Technology Simplified." tagline.
   * - `mark`: Official geometric A symbol only (for compact icons, QR badges, mobile markers).
   * - `wordmark`: Official AUREVO™ logotype only.
   */
  variant?: AurevoLogoVariant;
  size?: AurevoLogoSize;
  surface?: AurevoLogoSurface;
  className?: string;
  /** Optional override to test or swap an external transparent PNG / SVG asset directly. */
  customAssetUrl?: string;
}

const HORIZONTAL_SIZES: Record<AurevoLogoSize, { mark: string; wordmark: string; gap: string }> = {
  sm: { mark: 'h-6', wordmark: 'h-3.5', gap: 'gap-2' },
  md: { mark: 'h-8', wordmark: 'h-[18px]', gap: 'gap-2.5' },
  lg: { mark: 'h-10', wordmark: 'h-6', gap: 'gap-3' },
  xl: { mark: 'h-12', wordmark: 'h-7', gap: 'gap-3.5' },
};

const FULL_SIZES: Record<AurevoLogoSize, string> = {
  sm: 'w-36',
  md: 'w-48',
  lg: 'w-60',
  xl: 'w-72',
};

const MARK_SIZES: Record<AurevoLogoSize, string> = {
  sm: 'h-6',
  md: 'h-8',
  lg: 'h-11',
  xl: 'h-14',
};

const WORDMARK_SIZES: Record<AurevoLogoSize, string> = {
  sm: 'h-3.5',
  md: 'h-4',
  lg: 'h-6',
  xl: 'h-7',
};

/**
 * Official AUREVO Brand Identity Component.
 *
 * Renders the approved authoritative AUREVO logo asset configured in
 * `src/config/brand.ts` without redrawing, distorting, or altering brand
 * proportions or palette. Asset URLs remain centrally replaceable for
 * dedicated transparent PNG or SVG vector files.
 */
export function AurevoLogo({
  variant = 'horizontal',
  size = 'md',
  surface = 'light',
  className = '',
  customAssetUrl,
}: AurevoLogoProps) {
  const [assetFailed, setAssetFailed] = useState(false);

  const primarySrc = customAssetUrl ?? AUREVO_BRAND.assets.primaryLogoUrl;
  const darkPlateClass =
    surface === 'dark' && !AUREVO_BRAND.assets.inverseLogoUrl
      ? 'inline-flex items-center rounded-lg bg-white px-3 py-1.5'
      : 'inline-flex items-center';

  if (assetFailed) {
    return (
      <span
        className={`inline-flex items-center gap-2 font-display font-bold tracking-tight whitespace-nowrap shrink-0 ${
          surface === 'dark' ? 'text-white' : 'text-[#071D35]'
        } ${className}`}
        aria-label={`${AUREVO_BRAND.name} — ${AUREVO_BRAND.tagline}`}
      >
        <span>{AUREVO_BRAND.name}</span>
      </span>
    );
  }

  // Dedicated inverse / horizontal / mark / wordmark file overrides when supplied in config
  if (surface === 'dark' && AUREVO_BRAND.assets.inverseLogoUrl && !customAssetUrl) {
    return (
      <span className={`inline-flex items-center shrink-0 ${className}`}>
        <img
          src={AUREVO_BRAND.assets.inverseLogoUrl}
          alt={`${AUREVO_BRAND.name} — ${AUREVO_BRAND.tagline}`}
          referrerPolicy="no-referrer"
          onError={() => setAssetFailed(true)}
          className={
            variant === 'full'
              ? `${FULL_SIZES[size]} h-auto object-contain`
              : `${MARK_SIZES[size]} w-auto object-contain`
          }
        />
      </span>
    );
  }

  if (variant === 'horizontal') {
    if (AUREVO_BRAND.assets.horizontalLogoUrl && !customAssetUrl) {
      return (
        <span className={`${darkPlateClass} shrink-0 ${className}`}>
          <img
            src={AUREVO_BRAND.assets.horizontalLogoUrl}
            alt={AUREVO_BRAND.name}
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
            className={`${HORIZONTAL_SIZES[size].mark} w-auto object-contain`}
          />
        </span>
      );
    }

    const scale = HORIZONTAL_SIZES[size];
    return (
      <span
        className={`${darkPlateClass} ${scale.gap} shrink-0 whitespace-nowrap ${className}`}
        aria-label={AUREVO_BRAND.name}
      >
        <span className={`aurevo-logo-frame aurevo-logo-frame-mark ${scale.mark}`}>
          <img
            src={primarySrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
          />
        </span>
        <span className={`aurevo-logo-frame aurevo-logo-frame-wordmark ${scale.wordmark}`}>
          <img
            src={primarySrc}
            alt={AUREVO_BRAND.name}
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
          />
        </span>
      </span>
    );
  }

  if (variant === 'mark') {
    if (AUREVO_BRAND.assets.markOnlyUrl && !customAssetUrl) {
      return (
        <span className={`${darkPlateClass} shrink-0 ${className}`}>
          <img
            src={AUREVO_BRAND.assets.markOnlyUrl}
            alt={AUREVO_BRAND.name}
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
            className={`${MARK_SIZES[size]} w-auto object-contain`}
          />
        </span>
      );
    }

    return (
      <span className={`${darkPlateClass} shrink-0 ${className}`}>
        <span className={`aurevo-logo-frame aurevo-logo-frame-mark ${MARK_SIZES[size]}`}>
          <img
            src={primarySrc}
            alt={AUREVO_BRAND.name}
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
          />
        </span>
      </span>
    );
  }

  if (variant === 'wordmark') {
    if (AUREVO_BRAND.assets.wordmarkOnlyUrl && !customAssetUrl) {
      return (
        <span className={`${darkPlateClass} shrink-0 ${className}`}>
          <img
            src={AUREVO_BRAND.assets.wordmarkOnlyUrl}
            alt={AUREVO_BRAND.name}
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
            className={`${WORDMARK_SIZES[size]} w-auto object-contain`}
          />
        </span>
      );
    }

    return (
      <span className={`${darkPlateClass} shrink-0 ${className}`}>
        <span
          className={`aurevo-logo-frame aurevo-logo-frame-wordmark ${WORDMARK_SIZES[size]}`}
        >
          <img
            src={primarySrc}
            alt={AUREVO_BRAND.name}
            referrerPolicy="no-referrer"
            onError={() => setAssetFailed(true)}
          />
        </span>
      </span>
    );
  }

  // Default: `full` authoritative stacked lockup (emblem + wordmark + tagline)
  return (
    <span className={`${darkPlateClass} shrink-0 ${className}`}>
      <span className={`aurevo-logo-frame aurevo-logo-frame-full ${FULL_SIZES[size]}`}>
        <img
          src={primarySrc}
          alt={`${AUREVO_BRAND.name} — ${AUREVO_BRAND.tagline}`}
          referrerPolicy="no-referrer"
          onError={() => setAssetFailed(true)}
        />
      </span>
    </span>
  );
}
