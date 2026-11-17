/**
 * Authoritative AUREVO Brand Identity Configuration.
 *
 * Replace the paths in `assets` when final transparent PNG or SVG vector
 * files are ready. All navigation bars, login screens, landing page sections,
 * QR menu headers, and dashboards consume this single source of truth.
 */
export const AUREVO_BRAND = {
  name: 'AUREVO',
  legalName: 'AUREVO Technologies',
  tagline: 'Restaurant Technology Simplified.',
  industry: 'Restaurant Technology SaaS',
  colors: {
    deepNavy: '#071D35',
    deepNavyHover: '#0C2B4D',
    teal: '#00A58C',
    tealAccessible: '#007E6B',
    tealTint: '#ECF8F5',
    white: '#FFFFFF',
    surfaceSubtle: '#F7F9FB',
    borderHairline: '#E2E8F0',
    inkSecondary: '#3D5268',
    inkMuted: '#617488',
  },
  assets: {
    /**
     * Approved authoritative AUREVO master logo asset.
     * Keep this path replaceable for future transparent PNG / SVG updates.
     */
    primaryLogoUrl:
      '/assets/aistudio/file_000000000ccc8211bdfcf22e690a16ec_44cfc9bb.png',
    /**
     * Optional future dedicated vector/PNG variants.
     * When null, AurevoLogo automatically frames the exact authoritative
     * primaryLogoUrl without redrawing or reinterpreting the artwork.
     */
    horizontalLogoUrl: null as string | null,
    markOnlyUrl: null as string | null,
    wordmarkOnlyUrl: null as string | null,
    inverseLogoUrl: null as string | null,
  },
} as const;

export type AurevoBrandConfig = typeof AUREVO_BRAND;
