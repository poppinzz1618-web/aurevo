import { useEffect } from 'react';
import { Printer, X } from 'lucide-react';
import { AurevoLogo } from '../brand/AurevoLogo';
import { Button } from '../../design-system';

export interface PrintableTableQrTarget {
  restaurantName: string;
  tableNumber: string;
  tableLabel?: string;
  menuUrl: string;
  qrPath: string;
  qrDataUrl: string;
}

export interface TableQrPrintModalProps {
  target: PrintableTableQrTarget | null;
  onClose: () => void;
}

/**
 * Accessible preview + clean `@media print` card for Table QR printing.
 * Avoids `window.open` / popups and prints only restaurant name, table number,
 * scannable QR image, and menu URL.
 */
export function TableQrPrintModal({ target, onClose }: TableQrPrintModalProps) {
  useEffect(() => {
    if (!target) {
      document.body.classList.remove('aurevo-qr-printing');
      return;
    }

    document.body.classList.add('aurevo-qr-printing');

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.classList.remove('aurevo-qr-printing');
    };
  }, [target, onClose]);

  if (!target) {
    return null;
  }

  const displayTableHeading = target.tableNumber.trim()
    ? `Table ${target.tableNumber.trim()}`
    : 'Digital Menu';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-qr-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#071D35]/60 p-4 backdrop-blur-[2px] print:static print:inset-auto print:bg-transparent print:p-0"
    >
      <div className="w-full max-w-[460px] rounded-xl border border-[#E2E8F0] bg-white shadow-xl print:max-w-none print:border-0 print:shadow-none">
        {/* Screen-only modal controls */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5 print:hidden">
          <p className="font-display text-sm font-semibold text-[#071D35]">
            Print Table QR Card
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#617488] transition-colors hover:bg-[#F7F9FB] hover:text-[#071D35] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Clean Printable Table Card (isolated on paper via .aurevo-qr-print-sheet) */}
        <div className="aurevo-qr-print-sheet p-6 sm:p-8">
          <div className="mx-auto flex w-full max-w-[360px] flex-col items-center rounded-xl border border-[#CBD5E1] bg-white p-6 text-center">
            <div className="w-full border-b border-[#E2E8F0] pb-4">
              <p className="text-xs font-medium text-[#007E6B] tracking-wide">
                Scan to view menu &amp; order
              </p>
              <h2
                id="print-qr-heading"
                className="mt-1.5 font-display text-xl font-semibold text-[#071D35]"
              >
                {target.restaurantName}
              </h2>
              <p className="mt-1 font-display text-2xl font-bold tracking-tight text-[#071D35] tabular-nums">
                {displayTableHeading}
              </p>
              {target.tableLabel &&
                target.tableLabel.trim().toLowerCase() !==
                  displayTableHeading.toLowerCase() && (
                  <p className="mt-0.5 text-xs text-[#617488]">{target.tableLabel}</p>
                )}
            </div>

            <div className="my-5 rounded-lg border border-[#E2E8F0] bg-white p-3">
              <img
                src={target.qrDataUrl}
                alt={`Scannable QR code for ${target.restaurantName} ${displayTableHeading}`}
                className="h-56 w-56 object-contain"
              />
            </div>

            <div className="w-full border-t border-[#E2E8F0] pt-3.5 space-y-2">
              <p className="break-all font-mono text-[11px] text-[#3D5268]">
                {target.menuUrl}
              </p>
              <div className="flex items-center justify-center pt-1">
                <AurevoLogo variant="horizontal" size="sm" />
              </div>
            </div>
          </div>
        </div>

        {/* Screen-only footer actions */}
        <div className="flex items-center justify-end gap-3 border-t border-[#E2E8F0] bg-[#F7F9FB] px-5 py-3.5 rounded-b-xl print:hidden">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Print QR</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
