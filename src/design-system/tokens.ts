/**
 * AUREVO Design System Tokens
 *
 * Follows a strict 60-30-10 color allocation:
 * - 60% Dominant Neutral Canvas (#FFFFFF / #F7F9FB)
 * - 30% Structural Surfaces & Typography (#071D35 / #3D5268 / #E2E8F0)
 * - 10% Accent Budget (#00A58C / #007E6B accessible text pair)
 */

export interface ColorTokenSpec {
  name: string;
  token: string;
  hex: string;
  role: string;
  contrastNote: string;
  swatchClass: string;
  darkText: boolean;
}

export const AUREVO_COLOR_TOKENS: ColorTokenSpec[] = [
  {
    name: 'Deep Navy',
    token: '--color-aurevo-navy',
    hex: '#071D35',
    role: 'Primary typography, authoritative actions, and anchor surfaces',
    contrastNote: '16.4:1 on White (AAA)',
    swatchClass: 'bg-[#071D35]',
    darkText: false,
  },
  {
    name: 'AUREVO Teal',
    token: '--color-aurevo-teal',
    hex: '#00A58C',
    role: 'Official brand accent, focus rings, active rules, and iconography',
    contrastNote: '3.18:1 on White (AA Large / UI)',
    swatchClass: 'bg-[#00A58C]',
    darkText: false,
  },
  {
    name: 'Teal Accessible',
    token: '--color-aurevo-teal-accessible',
    hex: '#007E6B',
    role: 'Small accent text links, accessible buttons, and inline highlights',
    contrastNote: '5.05:1 on White (AA Body)',
    swatchClass: 'bg-[#007E6B]',
    darkText: false,
  },
  {
    name: 'Pure White',
    token: '--color-aurevo-white',
    hex: '#FFFFFF',
    role: 'Primary application canvas and card surfaces',
    contrastNote: 'Base canvas surface',
    swatchClass: 'bg-white border border-[#E2E8F0]',
    darkText: true,
  },
  {
    name: 'Cool Alabaster',
    token: '--color-surface-subtle',
    hex: '#F7F9FB',
    role: 'Alternating editorial band and secondary panel surface',
    contrastNote: '< 3% luminance delta from canvas',
    swatchClass: 'bg-[#F7F9FB] border border-[#E2E8F0]',
    darkText: true,
  },
  {
    name: 'Hairline Slate',
    token: '--color-border-hairline',
    hex: '#E2E8F0',
    role: 'Single-elevation 1px dividers and container boundaries',
    contrastNote: 'Subtle cool structural boundary',
    swatchClass: 'bg-[#E2E8F0]',
    darkText: true,
  },
];

export const AUREVO_TYPOGRAPHY_TOKENS = [
  {
    role: 'Display Headline',
    family: 'Plus Jakarta Sans',
    weight: '700 Bold',
    size: 'clamp(2.25rem, 4vw, 3.5rem)',
    tracking: '-0.025em',
    sample: 'Multi-tenant restaurant infrastructure built for clarity.',
  },
  {
    role: 'Section Heading',
    family: 'Plus Jakarta Sans',
    weight: '600 SemiBold',
    size: '1.75rem – 2.25rem',
    tracking: '-0.02em',
    sample: 'Three isolated interfaces on one unified platform.',
  },
  {
    role: 'Body Copy',
    family: 'DM Sans',
    weight: '400 Regular / 500 Medium',
    size: '0.9375rem – 1rem (15px–16px)',
    tracking: '0em',
    sample:
      'Every independent restaurant operates with isolated menu catalogues, table QR codes, orders, and subscription settings.',
  },
  {
    role: 'Data & Technical Paths',
    family: 'JetBrains Mono',
    weight: '400 Regular / 500 Medium',
    size: '0.8125rem (13px · tabular-nums)',
    tracking: '0em',
    sample: '/restaurants/{restaurantId}/orders/{orderId} · 14:28:04 UTC',
  },
] as const;

export const AUREVO_SPACING_SCALE = [
  { token: 'xs', px: '8px', usage: 'Tight inline icon-to-label alignment' },
  { token: 'sm', px: '16px', usage: 'Minimum card padding and control spacing' },
  { token: 'md', px: '24px', usage: 'Standard card inner padding and form groups' },
  { token: 'lg', px: '32px', usage: 'Grid gutters and architectural panel separation' },
  { token: 'xl', px: '64px', usage: 'Compact vertical section rhythm' },
  { token: '2xl', px: '96px', usage: 'Primary editorial section breathing room' },
] as const;
