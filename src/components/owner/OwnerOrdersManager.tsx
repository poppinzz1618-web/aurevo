import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Surface } from '../../design-system';
import {
  ALLOWED_ORDER_STATUS_TRANSITIONS,
  subscribeTenantOrders,
  updateTenantOrderStatus,
  type MenuCategory,
  type MenuItem,
  type Order,
  type OrderStatus,
} from '../../lib/firebase';
import { parseCustomerInfoFromOrderNotes } from '../../lib/cart';
import { formatMoneyMinor } from '../../lib/menu';
import { loadOwnerWorkspace, modifyOwnerOrderItems } from '../../lib/firebase/owner';
import { ReportsAnalyticsPanel } from './ReportsAnalyticsPanel';

export interface OwnerOrdersManagerProps {
  restaurantId: string;
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  cancelled: 'Cancelled',
};

const ACTION_BUTTON_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirm Order',
  preparing: 'Start Preparing',
  ready: 'Mark Ready',
  served: 'Mark Served',
  cancelled: 'Cancel',
};

function formatOrderTimestamp(ts: Order['createdAt']): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  try {
    return ts.toDate().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Just now';
  }
}

/**
 * Real-time incoming order manager for authenticated Restaurant Owners.
 * Reads `restaurants/{restaurantId}/orders` and applies strict Firestore-rules-compliant
 * status transitions (`pending -> confirmed -> preparing -> ready -> served`).
 */
export function OwnerOrdersManager({ restaurantId }: OwnerOrdersManagerProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeView, setActiveView] = useState<'orders' | 'reports'>('orders');
  const [reportCatalog, setReportCatalog] = useState<{ categories: MenuCategory[]; menuItems: MenuItem[]; currency: string } | null>(null);
  const [reportCatalogError, setReportCatalogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed'>(
    'active'
  );
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editQuantities, setEditQuantities] = useState<Record<string, string>>({});
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    setLoading(true);
    setLoadError(null);

    const unsubscribe = subscribeTenantOrders(
      restaurantId,
      (incomingOrders) => {
        setLoading(false);
        setLoadError(null);
        setOrders(incomingOrders);
      },
      (error) => {
        setLoading(false);
        setLoadError(error.message);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [restaurantId]);

  useEffect(() => {
    let mounted = true;
    setReportCatalog(null);
    setReportCatalogError(null);
    void loadOwnerWorkspace(restaurantId).then((workspace) => {
      if (!mounted) return;
      setReportCatalog({ categories: workspace.categories, menuItems: workspace.items, currency: workspace.restaurant.currency });
    }).catch((error) => {
      if (mounted) setReportCatalogError(error instanceof Error ? error.message : 'Unable to load report catalogue.');
    });
    return () => { mounted = false; };
  }, [restaurantId]);

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const isDone = order.status === 'served' || order.status === 'cancelled';
      return statusFilter === 'active' ? !isDone : isDone;
    });
  }, [orders, statusFilter]);

  const activeCount = useMemo(
    () =>
      orders.filter(
        (order) => order.status !== 'served' && order.status !== 'cancelled'
      ).length,
    [orders]
  );

  async function handleSaveItems(order: Order) {
    setUpdateError(null);
    const items = order.items.map((line) => ({ menuItemId: line.menuItemId, quantity: Number(editQuantities[line.menuItemId] ?? line.quantity) }));
    if (items.some((line) => !Number.isInteger(line.quantity) || line.quantity < 0 || line.quantity > 99)) { setUpdateError('Enter a valid remaining quantity for every item.'); return; }
    if (items.every((line, index) => line.quantity === order.items[index].quantity)) { setUpdateError('No item quantity changes were made.'); return; }
    if (cancelReason.trim().length < 3) { setUpdateError('Enter a cancellation reason (at least 3 characters).'); return; }
    setUpdatingOrderId(order.id);
    try {
      await modifyOwnerOrderItems(restaurantId, order.id, items, cancelReason.trim());
      setEditingOrderId(null); setEditQuantities({}); setCancelReason('');
    } catch (error) { setUpdateError(error instanceof Error ? error.message : 'Unable to update order items.'); }
    finally { setUpdatingOrderId(null); }
  }

  async function handleStatusTransition(
    order: Order,
    nextStatus: OrderStatus
  ) {
    setUpdateError(null);
    setUpdatingOrderId(order.id);
    const result = await updateTenantOrderStatus(
      restaurantId,
      order.id,
      order.status,
      nextStatus
    );
    setUpdatingOrderId(null);

    if (!result.ok) {
      setUpdateError(result.error.message);
    }
  }

  return (
    <Surface tone="white" padding="lg">
      <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[#007E6B]">
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            <span>Live Order Management</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-[#071D35]">
            Incoming Customer Orders
          </h2>
          <p className="text-sm text-[#3D5268]">
            Verified table orders appear in real time scoped strictly to your
            restaurant tenant.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          <div className="flex items-center gap-1 rounded-lg bg-[#F7F9FB] p-1 border border-[#E2E8F0]">
            <button type="button" onClick={() => setActiveView('orders')} className={`min-h-[38px] rounded-md px-3 text-xs font-semibold ${activeView === 'orders' ? 'bg-[#071D35] text-white' : 'text-[#3D5268] hover:text-[#071D35]'}`}>Orders</button>
            <button type="button" onClick={() => setActiveView('reports')} className={`min-h-[38px] rounded-md px-3 text-xs font-semibold ${activeView === 'reports' ? 'bg-[#071D35] text-white' : 'text-[#3D5268] hover:text-[#071D35]'}`}>Reports</button>
          </div>
          {activeView === 'orders' && <div className="flex items-center gap-1 rounded-lg bg-[#F7F9FB] p-1 border border-[#E2E8F0]">
            <button type="button" onClick={() => setStatusFilter('active')} className={`min-h-[38px] rounded-md px-3 text-xs font-semibold tabular-nums ${statusFilter === 'active' ? 'bg-[#071D35] text-white' : 'text-[#3D5268] hover:text-[#071D35]'}`}>Active ({activeCount})</button>
            <button type="button" onClick={() => setStatusFilter('completed')} className={`min-h-[38px] rounded-md px-3 text-xs font-semibold tabular-nums ${statusFilter === 'completed' ? 'bg-[#071D35] text-white' : 'text-[#3D5268] hover:text-[#071D35]'}`}>Completed ({orders.length - activeCount})</button>
          </div>}
        </div>
      </div>

      {updateError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs text-[#7F1D1D]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
          <span>{updateError}</span>
        </div>
      )}

      {activeView === 'reports' ? (
        <div className="mt-5">
          {!reportCatalog && !reportCatalogError && <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-sm text-[#617488]">Loading report categories and menu items…</div>}
          {reportCatalogError && <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-sm text-[#7F1D1D]">{reportCatalogError}</div>}
          {reportCatalog && <ReportsAnalyticsPanel orders={orders} categories={reportCatalog.categories} menuItems={reportCatalog.menuItems} currency={reportCatalog.currency} />}
        </div>
      ) : (
      <div className="mt-5 space-y-4">
        {loading && (
          <div className="space-y-3" aria-busy="true">
            <div className="h-36 w-full animate-pulse rounded-xl bg-[#EFF3F7]" />
            <div className="h-36 w-full animate-pulse rounded-xl bg-[#EFF3F7]" />
          </div>
        )}

        {!loading && loadError && (
          <div
            role="alert"
            className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-sm text-[#7F1D1D]"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="font-semibold">Unable to Load Incoming Orders</p>
                <p className="text-xs">{loadError}</p>
              </div>
            </div>
          </div>
        )}

        {!loading && !loadError && filteredOrders.length === 0 && (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F7F9FB] p-8 text-center space-y-2">
            <p className="font-display text-sm font-semibold text-[#071D35]">
              {statusFilter === 'active'
                ? 'No active table orders right now'
                : 'No completed orders yet'}
            </p>
            <p className="mx-auto max-w-md text-xs leading-relaxed text-[#617488]">
              When diners scan a table QR code and submit an order through the
              verified backend endpoint, it appears here automatically.
            </p>
          </div>
        )}

        {!loading &&
          !loadError &&
          filteredOrders.map((order) => {
            const customerInfo = parseCustomerInfoFromOrderNotes(
              order.customerNotes
            );
            const allowedTransitions =
              ALLOWED_ORDER_STATUS_TRANSITIONS[order.status] ?? [];
            const isUpdating = updatingOrderId === order.id;

            return (
              <article
                key={order.id}
                className="rounded-xl border border-[#E2E8F0] bg-[#F7F9FB] p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-display text-base font-bold text-[#071D35] tabular-nums">
                        Table {order.tableNumber}
                      </span>
                      <span aria-hidden="true" className="text-[#CBD5E1]">
                        ·
                      </span>
                      <span className="font-semibold text-[#007E6B]">
                        {STATUS_LABELS[order.status] ?? order.status}
                      </span>
                      <span aria-hidden="true" className="text-[#CBD5E1]">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#617488] tabular-nums">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{formatOrderTimestamp(order.createdAt)}</span>
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[#617488]">
                      Order ID: {order.id}
                    </p>
                  </div>

                  <div className="text-right">
                    <p className="font-display text-lg font-bold text-[#071D35] tabular-nums">
                      {formatMoneyMinor(order.totalMinor, order.currency)}
                    </p>
                    {order.pricingVerified && (
                      <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[#007E6B]">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Server-Verified Total</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Customer Contact Details */}
                {(customerInfo.customerName ||
                  customerInfo.customerPhone ||
                  customerInfo.notes) && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs text-[#3D5268]">
                    {customerInfo.customerName && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#071D35]">
                        <User className="h-3.5 w-3.5 text-[#007E6B]" aria-hidden="true" />
                        <span>{customerInfo.customerName}</span>
                      </span>
                    )}
                    {customerInfo.customerPhone && (
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Phone className="h-3.5 w-3.5 text-[#007E6B]" aria-hidden="true" />
                        <span>{customerInfo.customerPhone}</span>
                      </span>
                    )}
                    {customerInfo.notes && (
                      <span className="text-[#617488]">
                        Notes: {customerInfo.notes}
                      </span>
                    )}
                  </div>
                )}

                {/* Ordered Items & Quantities */}
                <ul className="divide-y divide-[#E2E8F0] rounded-lg border border-[#E2E8F0] bg-white px-3.5">
                  {order.items.map((line, index) => (
                    <li
                      key={`${line.menuItemId}-${index}`}
                      className="flex items-start justify-between gap-4 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <p className="font-medium text-[#071D35] tabular-nums">
                          <span className="font-mono font-semibold text-[#007E6B]">
                            {line.quantity}×
                          </span>{' '}
                          {line.name}
                        </p>
                        {line.notes && (
                          <p className="text-[#617488]">Note: {line.notes}</p>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[#071D35] tabular-nums">
                        {formatMoneyMinor(
                          line.unitPriceMinor * line.quantity,
                          order.currency
                        )}
                      </span>
                    </li>
                  ))}
                </ul>

                {['pending', 'confirmed'].includes(order.status) && !order.billId && (
                  <div className="space-y-3">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => {
                          setUpdateError(null);
                          setEditingOrderId(editingOrderId === order.id ? null : order.id);
                          setEditQuantities(Object.fromEntries(order.items.map((line) => [line.menuItemId, String(line.quantity)])));
                          setCancelReason('');
                        }}
                        className="min-h-[40px] rounded-lg border border-[#007E6B] bg-white px-3.5 text-xs font-semibold text-[#007E6B] disabled:opacity-50"
                      >{editingOrderId === order.id ? 'Close item editor' : 'Edit items'}</button>
                    </div>
                    {editingOrderId === order.id && (
                      <div className="rounded-lg border border-[#B7E4D6] bg-white p-3.5 space-y-3">
                        <div>
                          <p className="text-sm font-semibold text-[#071D35]">Edit ordered quantities</p>
                          <p className="mt-1 text-xs text-[#617488]">Reduce a quantity or enter 0 to cancel that item. Increasing quantities is not allowed.</p>
                        </div>
                        {order.items.map((line, index) => (
                          <label key={line.menuItemId + '-' + index} className="flex items-center justify-between gap-3 text-xs">
                            <span className="font-medium text-[#071D35]">{line.name} <span className="text-[#617488]">(ordered {line.quantity})</span></span>
                            <input aria-label={'Remaining quantity for ' + line.name} type="number" min="0" max={line.quantity} inputMode="numeric" className="w-20 rounded-lg border border-[#D7E0E8] px-2 py-2 text-center text-sm" value={editQuantities[line.menuItemId] ?? String(line.quantity)} onChange={(event) => setEditQuantities((current) => ({ ...current, [line.menuItemId]: event.target.value }))} />
                          </label>
                        ))}
                        <input required minLength={3} maxLength={200} className="w-full rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm" placeholder="Reason for item cancellation" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} />
                        <div className="flex flex-wrap gap-2">
                          <button type="button" disabled={isUpdating || cancelReason.trim().length < 3} onClick={() => void handleSaveItems(order)} className="min-h-[40px] rounded-lg bg-[#071D35] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{isUpdating ? 'Saving…' : 'Save changes'}</button>
                          <button type="button" disabled={isUpdating} onClick={() => setEditingOrderId(null)} className="min-h-[40px] rounded-lg border px-4 py-2 text-xs font-semibold text-[#3D5268]">Discard</button>
                        </div>
                        <p className="text-[11px] text-[#617488]">Editing is locked once preparation starts or billing begins. Changes update the order total and cancellation report.</p>
                      </div>
                    )}
                  </div>
                )}

                {/* Valid Operational Status Transition Controls */}
                {allowedTransitions.length > 0 && (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {allowedTransitions.map((nextStatus) => {
                      const isCancel = nextStatus === 'cancelled';
                      return (
                        <button
                          key={nextStatus}
                          type="button"
                          disabled={isUpdating}
                          onClick={() =>
                            void handleStatusTransition(order, nextStatus)
                          }
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer ${
                            isCancel
                              ? 'border border-[#FCA5A5] bg-white text-[#B91C1C] hover:bg-[#FEF2F2]'
                              : 'bg-[#071D35] text-white hover:bg-[#0C2B4D]'
                          }`}
                        >
                          {!isCancel && (
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-[#00A58C]"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {isUpdating
                              ? 'Updating...'
                              : ACTION_BUTTON_LABELS[nextStatus]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
      </div>
      )}
    </Surface>
  );
}
