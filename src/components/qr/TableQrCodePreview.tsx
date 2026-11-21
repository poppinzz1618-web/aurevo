import { useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Download, Printer } from 'lucide-react';
import { Button } from '../../design-system';
import {
  buildCustomerMenuUrl,
  buildQrDownloadFilename,
  generateQrPngDataUrl,
  QR_DOWNLOAD_SIZE_PX,
} from '../../lib/qr';
import type { PrintableTableQrTarget } from './TableQrPrintModal';

export interface TableQrCodePreviewProps {
  restaurantName: string;
  restaurantSlug?: string;
  tableNumber?: string | null;
  tableLabel?: string;
  seatCapacity?: number;
  qrPath: string;
  onPrint?: (target: PrintableTableQrTarget) => void;
}

/**
 * Generates an independent, client-side scannable QR code directly beside a
 * table's canonical customer menu URL, with high-resolution PNG download and
 * clean print-sheet actions.
 */
export function TableQrCodePreview({
  restaurantName,
  restaurantSlug,
  tableNumber,
  tableLabel,
  seatCapacity,
  qrPath,
  onPrint,
}: TableQrCodePreviewProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const cleanedTableNumber = tableNumber?.trim() ?? '';
  const fullMenuUrl = buildCustomerMenuUrl(qrPath, cleanedTableNumber);
  const downloadFilename = buildQrDownloadFilename(
    restaurantSlug || restaurantName,
    cleanedTableNumber || null
  );

  useEffect(() => {
    if (!fullMenuUrl) {
      setQrDataUrl('');
      setQrError('A valid customer menu URL is required to render this QR code.');
      return;
    }

    let cancelled = false;
    setQrError(null);

    generateQrPngDataUrl(fullMenuUrl, { sizePx: QR_DOWNLOAD_SIZE_PX })
      .then((dataUrl) => {
        if (!cancelled) {
          setQrDataUrl(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError('Unable to generate QR image for this URL.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [fullMenuUrl]);

  function handleDownloadQr() {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = downloadFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handlePrintQr() {
    if (!qrDataUrl || !onPrint) return;
    onPrint({
      restaurantName,
      tableNumber: cleanedTableNumber,
      tableLabel,
      menuUrl: fullMenuUrl,
      qrPath,
      qrDataUrl,
    });
  }

  async function handleCopyUrl() {
    if (!fullMenuUrl || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(fullMenuUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard write may be blocked in restricted contexts; ignore silently.
    }
  }

  const displayTitle = cleanedTableNumber
    ? `Table ${cleanedTableNumber}`
    : 'Restaurant Menu QR';

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#F7F9FB] p-4 sm:p-5">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Table Metadata & Exact Customer Menu URL */}
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="font-display text-base font-semibold text-[#071D35] tabular-nums">
                {displayTitle}
              </h3>
              {tableLabel &&
                tableLabel.trim().toLowerCase() !== displayTitle.toLowerCase() && (
                  <span className="text-xs text-[#617488]">· {tableLabel}</span>
                )}
              {typeof seatCapacity === 'number' && seatCapacity > 0 && (
                <span className="text-xs text-[#617488] tabular-nums">
                  · {seatCapacity} {seatCapacity === 1 ? 'seat' : 'seats'}
                </span>
              )}
            </div>
            <p className="text-xs text-[#617488]">
              Scanning opens this exact customer menu route
              {cleanedTableNumber ? ` with ?table=${cleanedTableNumber}` : ''}.
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-[#3D5268]">
              Customer Menu URL
            </p>
            <div className="flex items-center gap-2 rounded-md border border-[#E2E8F0] bg-white px-3 py-2">
              <code className="min-w-0 flex-1 break-all font-mono text-xs text-[#007E6B]">
                {fullMenuUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyUrl}
                aria-label={`Copy menu URL for ${displayTitle}`}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-[#617488] transition-colors hover:bg-[#F7F9FB] hover:text-[#071D35] cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
            <p className="font-mono text-[11px] text-[#617488]">
              Path: {qrPath}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download QR</span>
            </Button>

            {onPrint && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handlePrintQr}
                disabled={!qrDataUrl}
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Print QR</span>
              </Button>
            )}
          </div>
        </div>

        {/* Right: Scannable QR Image Rendered Directly Beside the Table URL */}
        <div className="flex shrink-0 flex-col items-center justify-center sm:pl-2">
          <div className="flex h-36 w-36 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white p-2.5">
            {qrError ? (
              <div className="flex flex-col items-center gap-1.5 px-2 text-center text-xs text-[#B91C1C]">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{qrError}</span>
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for ${restaurantName} ${displayTitle}`}
                className="h-full w-full object-contain"
              />
            ) : (
              <div
                aria-label="Generating QR code"
                className="h-full w-full animate-pulse rounded bg-[#EFF3F7]"
              />
            )}
          </div>
          <span className="mt-1.5 font-mono text-[11px] text-[#617488] tabular-nums">
            1024×1024 PNG
          </span>
        </div>
      </div>
    </div>
  );
}
