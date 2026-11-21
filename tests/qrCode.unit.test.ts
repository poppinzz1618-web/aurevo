import { afterEach, describe, expect, it } from 'vitest';
import {
  CANONICAL_PRODUCTION_BASE_URL,
  QR_DOWNLOAD_SIZE_PX,
  buildCustomerMenuPath,
  buildCustomerMenuUrl,
  buildQrDownloadFilename,
  formatSlugAsTitle,
  generateQrPngDataUrl,
  isValidTableNumberInput,
} from '../src/lib/qr';

function extractPngDimensions(dataUrl: string): { width: number; height: number } {
  const prefix = 'data:image/png;base64,';
  expect(dataUrl.startsWith(prefix)).toBe(true);
  const buffer = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  // PNG signature is 8 bytes, followed by IHDR chunk length (4), 'IHDR' (4), width (4 BE), height (4 BE)
  expect(buffer.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

describe('AUREVO Table & QR URL + PNG Generation', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('defines the canonical Firebase Hosting production base URL', () => {
    expect(CANONICAL_PRODUCTION_BASE_URL).toBe('https://aurevo-50fac.web.app');
  });

  it('preserves canonical /menu/:slug and ?table= query parameter formatting', () => {
    expect(buildCustomerMenuPath('l-and-l-cake-launch', '1')).toBe(
      '/menu/l-and-l-cake-launch?table=1'
    );
    expect(buildCustomerMenuPath(' Harbor Kitchen ', '08')).toBe(
      '/menu/harbor-kitchen?table=08'
    );
    expect(buildCustomerMenuPath('harbor-kitchen', 'A-12')).toBe(
      '/menu/harbor-kitchen?table=A-12'
    );
    expect(buildCustomerMenuPath('harbor-kitchen', '   ')).toBe(
      '/menu/harbor-kitchen'
    );
    expect(buildCustomerMenuPath('   ', '01')).toBe('');
  });

  it('always builds production aurevo-50fac.web.app URLs even when running in AI Studio Preview or localhost', () => {
    (globalThis as { window?: unknown }).window = {
      location: {
        origin:
          'https://ais-pre-aszsohcvmfwe7k7gvdsu5c-660679994734.asia-southeast1.run.app',
      },
    };

    expect(
      buildCustomerMenuUrl('/menu/l-and-l-cake-launch?table=1')
    ).toBe('https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=1');

    expect(
      buildCustomerMenuUrl('l-and-l-cake-launch', '1')
    ).toBe('https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=1');

    expect(
      buildCustomerMenuUrl('l-and-l-cake-launch', '12')
    ).toBe('https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=12');

    // Localhost preview window origin must also be ignored
    (globalThis as { window?: unknown }).window = {
      location: { origin: 'http://localhost:3000' },
    };

    expect(
      buildCustomerMenuUrl('/menu/l-and-l-cake-launch', '4')
    ).toBe('https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=4');

    // Rewrites any leaked preview/auth-bridge full URLs back to production domain
    expect(
      buildCustomerMenuUrl(
        'https://ais-dev-aszsohcvmfwe7k7gvdsu5c-660679994734.asia-southeast1.run.app/menu/l-and-l-cake-launch?table=1'
      )
    ).toBe('https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=1');
  });

  it('validates table numbers strictly matching firestore.rules constraints', () => {
    expect(isValidTableNumberInput('1')).toBe(true);
    expect(isValidTableNumberInput('08')).toBe(true);
    expect(isValidTableNumberInput('Patio_1')).toBe(true);
    expect(isValidTableNumberInput('VIP-12')).toBe(true);
    expect(isValidTableNumberInput('')).toBe(false);
    expect(isValidTableNumberInput('Table 1')).toBe(false);
    expect(isValidTableNumberInput('a/b')).toBe(false);
    expect(isValidTableNumberInput('1234567890123456789012345')).toBe(false);
  });

  it('generates distinct high-resolution PNG QR codes for multiple tables independently', async () => {
    const urlTable1 = buildCustomerMenuUrl(
      buildCustomerMenuPath('l-and-l-cake-launch', '1')
    );
    const urlTable8 = buildCustomerMenuUrl(
      buildCustomerMenuPath('l-and-l-cake-launch', '8')
    );

    expect(urlTable1).toBe(
      'https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=1'
    );
    expect(urlTable8).toBe(
      'https://aurevo-50fac.web.app/menu/l-and-l-cake-launch?table=8'
    );

    const [qrTable1, qrTable8] = await Promise.all([
      generateQrPngDataUrl(urlTable1),
      generateQrPngDataUrl(urlTable8),
    ]);

    const dims1 = extractPngDimensions(qrTable1);
    const dims8 = extractPngDimensions(qrTable8);

    expect(dims1).toEqual({
      width: QR_DOWNLOAD_SIZE_PX,
      height: QR_DOWNLOAD_SIZE_PX,
    });
    expect(dims8).toEqual({
      width: QR_DOWNLOAD_SIZE_PX,
      height: QR_DOWNLOAD_SIZE_PX,
    });
    expect(qrTable1).not.toBe(qrTable8);
  });

  it('produces clean filenames and readable slug titles', () => {
    expect(buildQrDownloadFilename('Harbor Kitchen', '08')).toBe(
      'harbor-kitchen-table-08-qr.png'
    );
    expect(buildQrDownloadFilename('Harbor Kitchen', null)).toBe(
      'harbor-kitchen-menu-qr.png'
    );
    expect(formatSlugAsTitle('harbor-kitchen')).toBe('Harbor Kitchen');
  });
});
