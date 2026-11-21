import QRCode from 'qrcode';
import { normalizeRestaurantSlug } from './firebase/paths';

export const CANONICAL_PRODUCTION_BASE_URL = 'https://aurevo-50fac.web.app';
export const QR_DISPLAY_SIZE_PX = 360;
export const QR_DOWNLOAD_SIZE_PX = 1024;
export const TABLE_NUMBER_REGEX = /^[a-zA-Z0-9_-]{1,24}$/;

export interface GenerateQrOptions {
  sizePx?: number;
  margin?: number;
}

/**
 * Reuses AUREVO's canonical customer menu URL path structure:
 * `/menu/{slug}` or `/menu/{slug}?table={encodedTableNumber}`.
 */
export function buildCustomerMenuPath(
  rawSlug: string,
  tableNumber?: string | null
): string {
  const cleanedSlug = normalizeRestaurantSlug(rawSlug);
  if (!cleanedSlug) {
    return '';
  }

  const trimmedTable = tableNumber?.trim() ?? '';
  return trimmedTable
    ? `/menu/${cleanedSlug}?table=${encodeURIComponent(trimmedTable)}`
    : `/menu/${cleanedSlug}`;
}

/**
 * Resolves a full scannable production URL on `https://aurevo-50fac.web.app`
 * from either an existing `qrPath` (e.g. `/menu/l-and-l-cake-launch?table=1`)
 * or a raw restaurant slug + table number.
 *
 * Intentionally ignores `window.location.origin` and preview hosts so mobile QR
 * scans never open Google AI Studio preview/auth-bridge or localhost URLs.
 */
export function buildCustomerMenuUrl(
  pathOrSlug: string,
  tableNumber?: string | null
): string {
  const trimmed = pathOrSlug.trim();
  if (!trimmed) {
    return '';
  }

  let menuPath = '';

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      menuPath = `${parsed.pathname}${parsed.search}`;
    } catch {
      return '';
    }
  } else if (trimmed.startsWith('/menu/')) {
    menuPath = trimmed;
  } else {
    menuPath = buildCustomerMenuPath(trimmed, tableNumber);
  }

  if (!menuPath) {
    return '';
  }

  const trimmedTable = tableNumber?.trim() ?? '';
  if (trimmedTable && !/[?&]table=/i.test(menuPath)) {
    const separator = menuPath.includes('?') ? '&' : '?';
    menuPath = `${menuPath}${separator}table=${encodeURIComponent(trimmedTable)}`;
  }

  const normalizedPath = menuPath.startsWith('/') ? menuPath : `/${menuPath}`;
  return `${CANONICAL_PRODUCTION_BASE_URL}${normalizedPath}`;
}

/**
 * Validates table numbers against the exact character/length constraint
 * enforced in `firestore.rules` (`^[a-zA-Z0-9_\-]+$`, 1-24 characters).
 */
export function isValidTableNumberInput(value: string): boolean {
  return TABLE_NUMBER_REGEX.test(value.trim());
}

/**
 * Formats a restaurant URL slug (e.g. `harbor-kitchen`) as a clean title fallback
 * when the Firestore restaurant profile has not yet been loaded.
 */
export function formatSlugAsTitle(rawSlug: string): string {
  const cleaned = normalizeRestaurantSlug(rawSlug);
  if (!cleaned) return 'Restaurant';
  return cleaned
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Produces a deterministic, filesystem-safe PNG download filename for a table QR code.
 */
export function buildQrDownloadFilename(
  restaurantNameOrSlug: string,
  tableNumber?: string | null
): string {
  const restaurantPart =
    normalizeRestaurantSlug(restaurantNameOrSlug) || 'aurevo-restaurant';
  const trimmedTable = tableNumber?.trim() ?? '';
  const tablePart = trimmedTable
    ? normalizeRestaurantSlug(trimmedTable.replace(/_/g, '-'))
    : '';

  return tablePart
    ? `${restaurantPart}-table-${tablePart}-qr.png`
    : `${restaurantPart}-menu-qr.png`;
}

/**
 * Generates a high-contrast, scannable PNG data URL directly in the browser
 * with zero external QR APIs or server dependencies.
 */
export async function generateQrPngDataUrl(
  targetUrl: string,
  options: GenerateQrOptions = {}
): Promise<string> {
  const trimmedUrl = targetUrl.trim();
  if (!trimmedUrl) {
    throw new Error('Cannot generate a QR code for an empty menu URL.');
  }

  const sizePx = options.sizePx ?? QR_DOWNLOAD_SIZE_PX;
  const margin = options.margin ?? 3;

  return QRCode.toDataURL(trimmedUrl, {
    width: sizePx,
    margin,
    errorCorrectionLevel: 'H',
    type: 'image/png',
    color: {
      dark: '#071D35',
      light: '#FFFFFF',
    },
  });
}
