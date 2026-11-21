import { useEffect, useState } from 'react';
import { Minus, Plus, Utensils, X } from 'lucide-react';
import type { MenuItem } from '../../lib/firebase';
import { CART_LIMITS } from '../../lib/cart';
import { formatMoneyMinor } from '../../lib/menu';

export interface DishDetailModalProps {
  item: MenuItem | null;
  currency: string;
  initialQuantity: number;
  initialNotes?: string;
  onClose: () => void;
  onConfirm: (item: MenuItem, quantity: number, notes: string) => void;
}

/**
 * Mobile bottom-sheet / desktop modal allowing guests to inspect full dish
 * photography, dietary details, quantity, and special kitchen notes.
 */
export function DishDetailModal({
  item,
  currency,
  initialQuantity,
  initialNotes = '',
  onClose,
  onConfirm,
}: DishDetailModalProps) {
  const [quantity, setQuantity] = useState(Math.max(1, initialQuantity));
  const [notes, setNotes] = useState(initialNotes);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    if (!item) return;
    setQuantity(initialQuantity > 0 ? initialQuantity : 1);
    setNotes(initialNotes);
    setImageFailed(false);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, initialQuantity, initialNotes, onClose]);

  if (!item) return null;

  const resolvedCurrency = item.currency || currency;
  const lineTotalFormatted = formatMoneyMinor(
    item.priceMinor * quantity,
    resolvedCurrency
  );
  const showImage = Boolean(item.imageUrl) && !imageFailed;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-detail-heading"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#071D35]/60 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white text-[#071D35] shadow-2xl sm:rounded-2xl">
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dish details"
          className="absolute right-3 top-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#071D35] shadow-sm transition-colors hover:bg-white cursor-pointer"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="overflow-y-auto">
          <div className="aspect-[16/10] w-full bg-[#F7F9FB]">
            {showImage ? (
              <img
                src={item.imageUrl!}
                alt={item.name}
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[#F7F9FB]">
                <Utensils
                  className="h-10 w-10 text-[#071D35]/30"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>

          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2
                  id="dish-detail-heading"
                  className="font-display text-xl font-semibold text-[#071D35]"
                >
                  {item.name}
                </h2>
                {item.dietaryTags.length > 0 && (
                  <p className="text-xs font-medium text-[#007E6B]">
                    {item.dietaryTags.join(' · ')}
                  </p>
                )}
              </div>
              <span className="shrink-0 font-display text-lg font-bold text-[#007E6B] tabular-nums">
                {formatMoneyMinor(item.priceMinor, resolvedCurrency)}
              </span>
            </div>

            {item.description && (
              <p className="text-sm leading-relaxed text-[#3D5268]">
                {item.description}
              </p>
            )}

            <div className="space-y-1.5 border-t border-[#E2E8F0] pt-4">
              <label
                htmlFor="dish-special-notes"
                className="block text-xs font-medium text-[#071D35]"
              >
                Special Request (Optional)
              </label>
              <textarea
                id="dish-special-notes"
                rows={2}
                maxLength={CART_LIMITS.maxItemNotesLength}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. No nuts, gift message, less sugar..."
                className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#071D35] placeholder:text-[#617488] focus:border-[#00A58C] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Fixed bottom action footer */}
        <div className="flex items-center justify-between gap-4 border-t border-[#E2E8F0] bg-[#F7F9FB] px-5 py-4">
          <div className="inline-flex h-12 items-center rounded-xl border border-[#CBD5E1] bg-white">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="flex h-12 w-12 items-center justify-center text-[#071D35] hover:bg-[#F7F9FB] rounded-l-xl cursor-pointer"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[32px] text-center font-mono text-sm font-semibold text-[#071D35] tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() =>
                setQuantity((q) =>
                  Math.min(CART_LIMITS.maxLineQuantity, q + 1)
                )
              }
              aria-label="Increase quantity"
              className="flex h-12 w-12 items-center justify-center text-[#071D35] hover:bg-[#F7F9FB] rounded-r-xl cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            disabled={!item.isAvailable}
            onClick={() => {
              onConfirm(item, quantity, notes);
              onClose();
            }}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#071D35] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0C2B4D] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <span>{initialQuantity > 0 ? 'Update Item' : 'Add to Order'}</span>
            <span className="text-[#00A58C] tabular-nums">
              · {lineTotalFormatted}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
