import { useState } from 'react';
import { Minus, Plus, Utensils } from 'lucide-react';
import type { MenuItem } from '../../lib/firebase';
import { formatMoneyMinor } from '../../lib/menu';

export interface MenuDishCardProps {
  item: MenuItem;
  currency: string;
  quantityInCart: number;
  onAdd: (item: MenuItem) => void;
  onIncrement: (item: MenuItem) => void;
  onDecrement: (item: MenuItem) => void;
  onOpenDetail: (item: MenuItem) => void;
}

/**
 * Premium mobile-first product card adhering strictly to AUREVO's
 * #071D35 Deep Navy, #00A58C Teal, and #FFFFFF palette.
 */
export function MenuDishCard({
  item,
  currency,
  quantityInCart,
  onAdd,
  onIncrement,
  onDecrement,
  onOpenDetail,
}: MenuDishCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const resolvedCurrency = item.currency || currency;
  const formattedPrice = formatMoneyMinor(item.priceMinor, resolvedCurrency);
  const showImage = Boolean(item.imageUrl) && !imageFailed;

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white transition-transform duration-150 hover:-translate-y-0.5">
      {/* Food Photography Surface */}
      <button
        type="button"
        onClick={() => onOpenDetail(item)}
        className="relative block aspect-[4/3] w-full overflow-hidden bg-[#F7F9FB] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00A58C]"
        aria-label={`View details for ${item.name}`}
      >
        {showImage ? (
          <img
            src={item.imageUrl!}
            alt={item.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#F7F9FB] px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#071D35]/8 text-[#071D35]">
              <Utensils className="h-5 w-5" aria-hidden="true" />
            </div>
            <span className="line-clamp-1 font-display text-xs font-medium text-[#3D5268]">
              {item.name}
            </span>
          </div>
        )}

        {!item.isAvailable && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#071D35]/55">
            <span className="rounded-md bg-white px-3 py-1 font-display text-xs font-semibold text-[#071D35]">
              Currently Sold Out
            </span>
          </div>
        )}
      </button>

      {/* Product Copy & Add/Quantity Controls */}
      <div className="flex flex-1 flex-col justify-between gap-4 p-4">
        <button
          type="button"
          onClick={() => onOpenDetail(item)}
          className="space-y-1.5 text-left cursor-pointer"
        >
          <h3 className="font-display text-base font-semibold leading-snug text-[#071D35]">
            {item.name}
          </h3>
          {item.description && (
            <p className="line-clamp-2 text-sm leading-relaxed text-[#3D5268]">
              {item.description}
            </p>
          )}
          {item.dietaryTags.length > 0 && (
            <p className="pt-0.5 text-xs font-medium text-[#617488]">
              {item.dietaryTags.join(' · ')}
            </p>
          )}
        </button>

        <div className="flex items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
          <span className="font-display text-base font-bold text-[#007E6B] tabular-nums">
            {formattedPrice}
          </span>

          {!item.isAvailable ? (
            <span className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E2E8F0] bg-[#F7F9FB] px-4 text-xs font-medium text-[#617488]">
              Unavailable
            </span>
          ) : quantityInCart <= 0 ? (
            <button
              type="button"
              onClick={() => onAdd(item)}
              aria-label={`Add ${item.name} to cart`}
              className="inline-flex min-h-[44px] min-w-[92px] items-center justify-center gap-1.5 rounded-xl bg-[#071D35] px-4 text-sm font-medium text-white transition-colors hover:bg-[#0C2B4D] active:scale-[0.98] cursor-pointer"
            >
              <Plus className="h-4 w-4 text-[#00A58C]" aria-hidden="true" />
              <span>Add</span>
            </button>
          ) : (
            <div
              className="inline-flex min-h-[44px] items-center rounded-xl border border-[#071D35] bg-[#071D35] text-white"
              role="group"
              aria-label={`Quantity controls for ${item.name}`}
            >
              <button
                type="button"
                onClick={() => onDecrement(item)}
                aria-label={`Decrease ${item.name} quantity`}
                className="flex h-11 w-11 items-center justify-center rounded-l-xl text-white transition-colors hover:bg-[#0C2B4D] cursor-pointer"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                className="min-w-[28px] text-center font-mono text-sm font-semibold text-[#00A58C] tabular-nums"
                aria-live="polite"
              >
                {quantityInCart}
              </span>
              <button
                type="button"
                onClick={() => onIncrement(item)}
                aria-label={`Increase ${item.name} quantity`}
                className="flex h-11 w-11 items-center justify-center rounded-r-xl text-white transition-colors hover:bg-[#0C2B4D] cursor-pointer"
              >
                <Plus className="h-4 w-4 text-[#00A58C]" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
