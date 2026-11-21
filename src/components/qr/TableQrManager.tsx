import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Plus,
  QrCode,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Button, Surface, TextInput } from '../../design-system';
import {
  createTenantTable,
  fetchTenantRestaurantAndTables,
  type DiningTable,
  type RestaurantProfile,
} from '../../lib/firebase';
import {
  buildCustomerMenuPath,
  formatSlugAsTitle,
  isValidTableNumberInput,
} from '../../lib/qr';
import { TableQrCodePreview } from './TableQrCodePreview';
import {
  TableQrPrintModal,
  type PrintableTableQrTarget,
} from './TableQrPrintModal';

export interface TableQrManagerProps {
  restaurantId: string;
}

function compareTablesNaturally(a: DiningTable, b: DiningTable): number {
  return a.tableNumber.localeCompare(b.tableNumber, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Multi-table QR management panel for authenticated restaurant owners.
 * Preserves existing table creation, table numbers, and `/menu/{slug}?table=`
 * URL bindings while generating independent scannable QR codes per table.
 */
export function TableQrManager({ restaurantId }: TableQrManagerProps) {
  const [restaurant, setRestaurant] = useState<RestaurantProfile | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [tableNumberInput, setTableNumberInput] = useState('');
  const [tableLabelInput, setTableLabelInput] = useState('');
  const [seatCapacityInput, setSeatCapacityInput] = useState('4');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [printTarget, setPrintTarget] = useState<PrintableTableQrTarget | null>(
    null
  );

  async function loadWorkspaceData(activeRef?: { cancelled: boolean }) {
    setLoading(true);
    setLoadError(null);

    const result = await fetchTenantRestaurantAndTables(restaurantId);
    if (activeRef?.cancelled) return;

    setLoading(false);
    if (!result.ok) {
      setLoadError(result.error.message);
      return;
    }

    setRestaurant(result.data.restaurant);
    setTables([...result.data.tables].sort(compareTablesNaturally));
  }

  useEffect(() => {
    const activeRef = { cancelled: false };
    void loadWorkspaceData(activeRef);
    return () => {
      activeRef.cancelled = true;
    };
  }, [restaurantId]);

  const restaurantSlug = restaurant?.slug?.trim() || restaurantId;
  const restaurantName =
    restaurant?.name?.trim() || formatSlugAsTitle(restaurantSlug);

  const filteredTables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tables;
    return tables.filter(
      (table) =>
        table.tableNumber.toLowerCase().includes(q) ||
        table.label.toLowerCase().includes(q) ||
        table.qrPath.toLowerCase().includes(q)
    );
  }, [tables, searchQuery]);

  async function handleAddTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    const trimmedNumber = tableNumberInput.trim();
    if (!isValidTableNumberInput(trimmedNumber)) {
      setCreateError(
        'Enter a table number using 1–24 letters, numbers, hyphens, or underscores.'
      );
      return;
    }

    const duplicate = tables.some(
      (entry) =>
        entry.tableNumber.trim().toLowerCase() === trimmedNumber.toLowerCase()
    );
    if (duplicate) {
      setCreateError(`Table ${trimmedNumber} already exists.`);
      return;
    }

    const parsedSeats = Number.parseInt(seatCapacityInput.trim(), 10);
    if (!Number.isInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 100) {
      setCreateError('Seat capacity must be a whole number between 1 and 100.');
      return;
    }

    setCreating(true);
    const result = await createTenantTable({
      restaurantId,
      restaurantSlug,
      tableNumber: trimmedNumber,
      label: tableLabelInput.trim() || `Table ${trimmedNumber}`,
      seatCapacity: parsedSeats,
    });
    setCreating(false);

    if (!result.ok) {
      setCreateError(result.error.message);
      return;
    }

    setTables((prev) =>
      [...prev, result.data].sort(compareTablesNaturally)
    );
    setTableNumberInput('');
    setTableLabelInput('');
    setSeatCapacityInput('4');
  }

  function handlePrintRequest(target: PrintableTableQrTarget) {
    setPrintTarget(target);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      });
    });
  }

  return (
    <div className="space-y-6">
      <Surface tone="white" padding="lg">
        <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-[#007E6B]">
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>Table &amp; QR Module</span>
            </div>
            <h2 className="font-display text-xl font-semibold text-[#071D35]">
              {restaurantName} · Table QR Codes
            </h2>
            <p className="text-sm text-[#3D5268]">
              Generate, download, and print scannable QR codes mapped to each
              table&apos;s customer menu URL ({`/menu/${restaurantSlug}?table=...`}).
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xs text-[#617488] tabular-nums">
              {tables.length} {tables.length === 1 ? 'table' : 'tables'}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void loadWorkspaceData()}
              disabled={loading}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {/* Create New Table Form (preserves exact existing Firestore schema & URL format) */}
        <form
          onSubmit={handleAddTable}
          className="mt-5 grid items-end gap-4 border-b border-[#E2E8F0] pb-6 sm:grid-cols-12"
          noValidate
        >
          <div className="sm:col-span-3">
            <TextInput
              id="owner-new-table-number"
              label="Table Number"
              placeholder="e.g. 08 or A1"
              value={tableNumberInput}
              onChange={(e) => {
                setTableNumberInput(e.target.value);
                if (createError) setCreateError(null);
              }}
            />
          </div>

          <div className="sm:col-span-4">
            <TextInput
              id="owner-new-table-label"
              label="Area / Label (Optional)"
              placeholder="e.g. Patio Booth"
              value={tableLabelInput}
              onChange={(e) => setTableLabelInput(e.target.value)}
            />
          </div>

          <div className="sm:col-span-2">
            <TextInput
              id="owner-new-table-seats"
              type="number"
              min={1}
              max={100}
              label="Seats"
              value={seatCapacityInput}
              onChange={(e) => setSeatCapacityInput(e.target.value)}
            />
          </div>

          <div className="sm:col-span-3">
            <Button
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              disabled={creating}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{creating ? 'Adding Table...' : 'Add Table'}</span>
            </Button>
          </div>

          {createError && (
            <div
              role="alert"
              className="sm:col-span-12 flex items-center gap-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#7F1D1D]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
              <span>{createError}</span>
            </div>
          )}
        </form>

        {/* Search & Filter Bar */}
        {tables.length > 0 && (
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#617488]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter tables by number or label..."
                aria-label="Filter tables"
                className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white pl-9 pr-3 text-sm text-[#071D35] placeholder:text-[#617488] focus:border-[#00A58C] focus:outline-none"
              />
            </div>
            <p className="text-xs text-[#617488] tabular-nums">
              Showing {filteredTables.length} of {tables.length} tables
            </p>
          </div>
        )}

        {/* Loading, Error, Empty, and Multi-Table QR List States */}
        <div className="mt-5 space-y-4">
          {loading && (
            <div className="space-y-3" aria-busy="true">
              <div className="h-40 w-full animate-pulse rounded-lg bg-[#EFF3F7]" />
              <div className="h-40 w-full animate-pulse rounded-lg bg-[#EFF3F7]" />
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
                  <p className="font-semibold">Unable to Load Dining Tables</p>
                  <p className="text-xs">{loadError}</p>
                </div>
              </div>
            </div>
          )}

          {!loading && !loadError && tables.length === 0 && (
            <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F7F9FB] p-8 text-center space-y-2">
              <p className="font-display text-sm font-semibold text-[#071D35]">
                No tables configured yet for {restaurantName}
              </p>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-[#617488]">
                Add a table above to bind its existing menu route (
                <code className="font-mono text-[#007E6B]">
                  {buildCustomerMenuPath(restaurantSlug, '01')}
                </code>
                ) and generate a downloadable, print-ready QR code.
              </p>
            </div>
          )}

          {!loading &&
            !loadError &&
            tables.length > 0 &&
            filteredTables.length === 0 && (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F7F9FB] p-6 text-center text-sm text-[#617488]">
                No tables match &ldquo;{searchQuery.trim()}&rdquo;.
              </div>
            )}

          {!loading &&
            !loadError &&
            filteredTables.map((table) => (
              <TableQrCodePreview
                key={table.id}
                restaurantName={restaurantName}
                restaurantSlug={restaurantSlug}
                tableNumber={table.tableNumber}
                tableLabel={table.label}
                seatCapacity={table.seatCapacity}
                qrPath={
                  table.qrPath ||
                  buildCustomerMenuPath(restaurantSlug, table.tableNumber)
                }
                onPrint={handlePrintRequest}
              />
            ))}
        </div>
      </Surface>

      <TableQrPrintModal
        target={printTarget}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
}
