import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  submitCustomerOrder,
  type CreateVerifiedOrderResponse,
} from '../../lib/firebase';
import {
  buildCustomerOrderNotesPayload,
  calculateCartSummary,
  createOrderIdempotencyKey,
  validateCheckoutContact,
  type CartLineItem,
} from '../../lib/cart';
import { formatMoneyMinor } from '../../lib/menu';
import { isValidTableNumberInput } from '../../lib/qr';

export type CheckoutStep = 'cart' | 'checkout' | 'confirmed';

export interface CustomerCheckoutSheetProps {
  open: boolean;
  restaurantId: string;
  restaurantName: string;
  currency: string;
  tableNumberFromQr: string | null;
  cart: CartLineItem[];
  onClose: () => void;
  onSetQuantity: (menuItemId: string, nextQuantity: number) => void;
  onOrderConfirmed: (response: CreateVerifiedOrderResponse) => void;
}

interface ConfirmedSnapshot {
  response: CreateVerifiedOrderResponse;
  tableNumber: string;
  customerName: string;
  customerPhone: string;
  items: CartLineItem[];
}

/**
 * Slide-over / mobile bottom-sheet Cart, Checkout, and Verified Order Confirmation flow.
 * Submits strictly through `createVerifiedOrder` (`submitCustomerOrder`).
 * Never fakes order confirmation and preserves cart items cleanly on backend errors.
 */
export function CustomerCheckoutSheet({
  open,
  restaurantId,
  restaurantName,
  currency,
  tableNumberFromQr,
  cart,
  onClose,
  onSetQuantity,
  onOrderConfirmed,
}: CustomerCheckoutSheetProps) {
  const [step, setStep] = useState<CheckoutStep>('cart');
  const [manualTable, setManualTable] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [specialNotes, setSpecialNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    tableNumber?: string;
    customerName?: string;
    customerPhone?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    createOrderIdempotencyKey()
  );
  const [confirmedOrder, setConfirmedOrder] =
    useState<ConfirmedSnapshot | null>(null);

  const summary = calculateCartSummary(cart, currency);
  const resolvedTableNumber = (tableNumberFromQr ?? manualTable).trim();

  useEffect(() => {
    if (!open) return;
    if (cart.length === 0 && step !== 'confirmed') {
      setStep('cart');
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, cart.length, step, submitting, onClose]);

  // Reset idempotency key when cart composition changes so updated carts get a fresh lock.
  useEffect(() => {
    setIdempotencyKey(createOrderIdempotencyKey());
  }, [cart]);

  if (!open) return null;

  async function handlePlaceOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors: {
      tableNumber?: string;
      customerName?: string;
      customerPhone?: string;
    } = {
      ...validateCheckoutContact({ customerName, customerPhone }),
    };

    if (!isValidTableNumberInput(resolvedTableNumber)) {
      nextErrors.tableNumber =
        'Enter your table number (1–24 letters, numbers, hyphens, or underscores).';
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || cart.length === 0) {
      return;
    }

    const orderNotes = buildCustomerOrderNotesPayload({
      customerName,
      customerPhone,
      specialNotes,
    });

    const snapshotItems = [...cart];
    setSubmitting(true);
    const result = await submitCustomerOrder({
      restaurantId,
      tableNumber: resolvedTableNumber,
      items: snapshotItems.map((entry) => ({
        menuItemId: entry.menuItemId,
        quantity: entry.quantity,
        ...(entry.notes ? { notes: entry.notes } : {}),
      })),
      customerNotes: orderNotes,
      idempotencyKey,
    });
    setSubmitting(false);

    if (!result.ok) {
      // Preserve cart completely so user can retry without losing items
      setSubmitError(result.error.message);
      return;
    }

    setConfirmedOrder({
      response: result.data,
      tableNumber: resolvedTableNumber,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      items: snapshotItems,
    });
    setStep('confirmed');
    setIdempotencyKey(createOrderIdempotencyKey());
    onOrderConfirmed(result.data);
  }

  function handleDoneAfterConfirm() {
    setConfirmedOrder(null);
    setStep('cart');
    setSpecialNotes('');
    setSubmitError(null);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-sheet-heading"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#071D35]/60 backdrop-blur-[2px] sm:items-center sm:justify-end sm:p-0"
    >
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white text-[#071D35] shadow-2xl sm:h-full sm:max-h-none sm:max-w-md sm:rounded-none sm:rounded-l-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#071D35] px-5 py-4 text-white">
          <div className="flex items-center gap-3 min-w-0">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => {
                  setSubmitError(null);
                  setStep('cart');
                }}
                disabled={submitting}
                aria-label="Back to cart"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#00A58C] truncate">
                {restaurantName}
                {resolvedTableNumber ? ` · Table ${resolvedTableNumber}` : ''}
              </p>
              <h2
                id="checkout-sheet-heading"
                className="font-display text-base font-semibold text-white"
              >
                {step === 'cart'
                  ? 'Your Order Cart'
                  : step === 'checkout'
                    ? 'Confirm & Place Order'
                    : 'Order Confirmed'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={
              step === 'confirmed' ? handleDoneAfterConfirm : onClose
            }
            disabled={submitting}
            aria-label="Close order drawer"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {step === 'cart' && (
            <>
              {cart.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F7F9FB] text-[#071D35]">
                    <ShoppingBag className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#071D35]">
                    Your cart is empty
                  </h3>
                  <p className="max-w-xs text-sm text-[#617488]">
                    Browse dishes on the menu and tap Add to begin your table order.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#E2E8F0]">
                  {cart.map((item) => (
                    <li
                      key={item.menuItemId}
                      className="flex items-start justify-between gap-3 py-4 first:pt-0"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-display text-sm font-semibold text-[#071D35]">
                          {item.name}
                        </p>
                        <p className="text-xs font-medium text-[#007E6B] tabular-nums">
                          {formatMoneyMinor(
                            item.priceMinor * item.quantity,
                            item.currency || currency
                          )}{' '}
                          <span className="text-[#617488] font-normal">
                            ({formatMoneyMinor(item.priceMinor, item.currency || currency)} each)
                          </span>
                        </p>
                        {item.notes && (
                          <p className="text-xs text-[#617488]">
                            Note: {item.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex h-10 items-center rounded-lg border border-[#CBD5E1] bg-white">
                          <button
                            type="button"
                            onClick={() =>
                              onSetQuantity(item.menuItemId, item.quantity - 1)
                            }
                            aria-label={
                              item.quantity === 1
                                ? `Remove ${item.name}`
                                : `Decrease ${item.name} quantity`
                            }
                            className="flex h-10 w-10 items-center justify-center text-[#071D35] hover:bg-[#F7F9FB] rounded-l-lg cursor-pointer"
                          >
                            {item.quantity === 1 ? (
                              <Trash2
                                className="h-3.5 w-3.5 text-[#B91C1C]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                          <span className="min-w-[24px] text-center font-mono text-xs font-semibold text-[#071D35] tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onSetQuantity(item.menuItemId, item.quantity + 1)
                            }
                            aria-label={`Increase ${item.name} quantity`}
                            className="flex h-10 w-10 items-center justify-center text-[#071D35] hover:bg-[#F7F9FB] rounded-r-lg cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {step === 'checkout' && (
            <form
              id="customer-checkout-form"
              onSubmit={handlePlaceOrder}
              className="space-y-5"
              noValidate
            >
              {/* Table Verification Box */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FB] p-4">
                {tableNumberFromQr ? (
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-[#617488]">
                        Dining Table
                      </p>
                      <p className="font-display text-base font-bold text-[#071D35] tabular-nums">
                        Table {tableNumberFromQr}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-medium text-[#007E6B]">
                      Attached from QR
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="checkout-table-number"
                      className="block text-xs font-medium text-[#071D35]"
                    >
                      Table Number *
                    </label>
                    <input
                      id="checkout-table-number"
                      type="text"
                      value={manualTable}
                      onChange={(e) => {
                        setManualTable(e.target.value);
                        if (fieldErrors.tableNumber) {
                          setFieldErrors((p) => ({ ...p, tableNumber: undefined }));
                        }
                      }}
                      placeholder="e.g. 1 or Patio-2"
                      className="h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#071D35] focus:border-[#00A58C] focus:outline-none"
                    />
                    {fieldErrors.tableNumber && (
                      <p className="text-xs text-[#B91C1C]">
                        {fieldErrors.tableNumber}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Contact Fields */}
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="checkout-customer-name"
                    className="block text-xs font-medium text-[#071D35]"
                  >
                    Your Name *
                  </label>
                  <input
                    id="checkout-customer-name"
                    type="text"
                    autoComplete="name"
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      if (fieldErrors.customerName) {
                        setFieldErrors((p) => ({
                          ...p,
                          customerName: undefined,
                        }));
                      }
                    }}
                    placeholder="Full name"
                    className="h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#071D35] placeholder:text-[#617488] focus:border-[#00A58C] focus:outline-none"
                  />
                  {fieldErrors.customerName && (
                    <p className="text-xs text-[#B91C1C]">
                      {fieldErrors.customerName}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="checkout-customer-phone"
                    className="block text-xs font-medium text-[#071D35]"
                  >
                    Phone Number *
                  </label>
                  <input
                    id="checkout-customer-phone"
                    type="tel"
                    autoComplete="tel"
                    value={customerPhone}
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      if (fieldErrors.customerPhone) {
                        setFieldErrors((p) => ({
                          ...p,
                          customerPhone: undefined,
                        }));
                      }
                    }}
                    placeholder="+1 555 234 5678"
                    className="h-11 w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-sm text-[#071D35] placeholder:text-[#617488] focus:border-[#00A58C] focus:outline-none"
                  />
                  {fieldErrors.customerPhone && (
                    <p className="text-xs text-[#B91C1C]">
                      {fieldErrors.customerPhone}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="checkout-special-notes"
                    className="block text-xs font-medium text-[#071D35]"
                  >
                    Order Notes (Optional)
                  </label>
                  <textarea
                    id="checkout-special-notes"
                    rows={2}
                    maxLength={240}
                    value={specialNotes}
                    onChange={(e) => setSpecialNotes(e.target.value)}
                    placeholder="Allergies, cutlery request, or serving timing..."
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2.5 text-sm text-[#071D35] placeholder:text-[#617488] focus:border-[#00A58C] focus:outline-none"
                  />
                </div>
              </div>

              {/* Order Summary Recap */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FB] p-4 space-y-2.5">
                <p className="font-display text-xs font-semibold text-[#071D35]">
                  Order Summary ({summary.totalUnits}{' '}
                  {summary.totalUnits === 1 ? 'item' : 'items'})
                </p>
                <ul className="space-y-1.5 text-xs text-[#3D5268]">
                  {cart.map((item) => (
                    <li
                      key={item.menuItemId}
                      className="flex items-baseline justify-between gap-2"
                    >
                      <span className="truncate">
                        {item.quantity}× {item.name}
                      </span>
                      <span className="shrink-0 font-mono text-[#071D35] tabular-nums">
                        {formatMoneyMinor(
                          item.priceMinor * item.quantity,
                          item.currency || currency
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-xs leading-relaxed text-[#7F1D1D]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Order Could Not Be Placed
                      </p>
                      <p>{submitError}</p>
                      <p className="font-medium text-[#071D35]">
                        Your cart items have been preserved safely.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </form>
          )}

          {step === 'confirmed' && confirmedOrder && (
            <div className="space-y-6 py-2">
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#ECF8F5] text-[#007E6B]">
                  <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                </div>
                <h3 className="font-display text-xl font-bold text-[#071D35]">
                  Order Received by Kitchen
                </h3>
                <p className="text-sm text-[#3D5268]">
                  Thank you, {confirmedOrder.customerName}. Your order for{' '}
                  <strong>Table {confirmedOrder.tableNumber}</strong> has been
                  verified and sent to {restaurantName}.
                </p>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FB] p-4 space-y-3 text-sm">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5 text-xs">
                  <span className="text-[#617488]">Verified Order ID</span>
                  <span className="font-mono font-semibold text-[#071D35]">
                    {confirmedOrder.response.orderId}
                  </span>
                </div>

                <ul className="space-y-2">
                  {confirmedOrder.items.map((item) => (
                    <li
                      key={item.menuItemId}
                      className="flex items-baseline justify-between gap-2 text-xs text-[#3D5268]"
                    >
                      <span>
                        {item.quantity}× {item.name}
                      </span>
                      <span className="font-mono text-[#071D35] tabular-nums">
                        {formatMoneyMinor(
                          item.priceMinor * item.quantity,
                          confirmedOrder.response.currency
                        )}
                      </span>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 font-display text-base font-bold text-[#071D35] tabular-nums">
                  <span>Verified Total</span>
                  <span className="text-[#007E6B]">
                    {formatMoneyMinor(
                      confirmedOrder.response.totalMinor,
                      confirmedOrder.response.currency
                    )}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer CTA */}
        <div className="border-t border-[#E2E8F0] bg-[#F7F9FB] p-5">
          {step === 'cart' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#3D5268]">Subtotal</span>
                <span className="font-display text-lg font-bold text-[#071D35] tabular-nums">
                  {formatMoneyMinor(summary.totalMinor, summary.currency)}
                </span>
              </div>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  setSubmitError(null);
                  setStep('checkout');
                }}
                className="flex h-12 w-full items-center justify-center rounded-xl bg-[#071D35] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0C2B4D] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                Proceed to Checkout
              </button>
            </div>
          )}

          {step === 'checkout' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-[#3D5268]">Order Total</span>
                <span className="font-display text-lg font-bold text-[#007E6B] tabular-nums">
                  {formatMoneyMinor(summary.totalMinor, summary.currency)}
                </span>
              </div>
              <button
                type="submit"
                form="customer-checkout-form"
                disabled={submitting || cart.length === 0}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#071D35] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0C2B4D] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin text-[#00A58C]"
                      aria-hidden="true"
                    />
                    <span>Verifying &amp; Sending Order...</span>
                  </>
                ) : (
                  <span>
                    Place Order ·{' '}
                    {formatMoneyMinor(summary.totalMinor, summary.currency)}
                  </span>
                )}
              </button>
            </div>
          )}

          {step === 'confirmed' && (
            <button
              type="button"
              onClick={handleDoneAfterConfirm}
              className="flex h-12 w-full items-center justify-center rounded-xl bg-[#071D35] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0C2B4D] cursor-pointer"
            >
              Back to Menu
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
