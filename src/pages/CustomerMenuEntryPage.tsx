import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Info, QrCode, Search } from 'lucide-react';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import { CustomerMenuExperience } from '../components/menu/CustomerMenuExperience';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import { TableQrCodePreview } from '../components/qr/TableQrCodePreview';
import {
  TableQrPrintModal,
  type PrintableTableQrTarget,
} from '../components/qr/TableQrPrintModal';
import { Button, SectionHeader, Surface, TextInput } from '../design-system';
import { getFirebaseConfigStatus, normalizeRestaurantSlug } from '../lib/firebase';
import { buildCustomerMenuPath, formatSlugAsTitle } from '../lib/qr';

const MENU_FEATURES = [
  {
    label: 'Canonical QR Routing',
    detail: 'Instant mobile menu launch at /menu/{restaurantSlug}?table={number}',
  },
  {
    label: 'Visual Product Cards',
    detail: 'Dish photography, descriptions, dietary metadata, and live stock status',
  },
  {
    label: 'Live Category Navigation',
    detail: 'Smooth horizontal category bar with real-time dish search',
  },
  {
    label: 'Verified Table Ordering',
    detail: 'Automatic table binding, contact details, and server-verified totals',
  },
];

export function CustomerMenuEntryPage() {
  const { restaurantSlug } = useParams<{ restaurantSlug?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const normalizedActiveSlug = restaurantSlug
    ? normalizeRestaurantSlug(restaurantSlug)
    : '';
  const activeTable = searchParams.get('table')?.trim() || null;

  const [slugInput, setSlugInput] = useState('');
  const [tableInput, setTableInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<PrintableTableQrTarget | null>(
    null
  );

  // When a diner scans a table QR code (/menu/:restaurantSlug?table=...),
  // launch the dedicated full-screen mobile ordering application immediately.
  if (normalizedActiveSlug) {
    return (
      <CustomerMenuExperience
        restaurantSlug={normalizedActiveSlug}
        tableNumber={activeTable}
      />
    );
  }

  const firebaseStatus = getFirebaseConfigStatus();
  const previewSlug = normalizeRestaurantSlug(slugInput);
  const previewPath = previewSlug
    ? buildCustomerMenuPath(previewSlug, tableInput)
    : '';

  function handleRouteResolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = normalizeRestaurantSlug(slugInput);
    if (!cleaned) {
      setFormError(
        'Enter a restaurant URL slug (letters, numbers, and hyphens).'
      );
      return;
    }

    setFormError(null);
    navigate(buildCustomerMenuPath(cleaned, tableInput));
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
    <div className="bg-white">
      <section className="border-b border-[#E2E8F0] bg-[#F7F9FB] py-12 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <SectionHeader
              kicker="Interface 01 · Customer Digital Menu"
              title="Open a restaurant QR menu & ordering experience."
              description="Each restaurant on AUREVO publishes an isolated, mobile-first ordering app at /menu/{slug}. Diners scan their table QR code to browse dishes and order with zero app downloads."
            />
            <div className="flex items-center gap-3 shrink-0">
              <PWAInstallButton variant="light" />
              <AurevoLogo variant="horizontal" size="sm" />
            </div>
          </div>
        </div>
      </section>

      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="grid items-start gap-8 lg:grid-cols-12">
            {/* Left: Menu Route Launcher */}
            <div className="space-y-6 lg:col-span-5">
              <Surface tone="white" padding="lg">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
                  <h2 className="font-display text-lg font-semibold text-[#071D35]">
                    Launch Restaurant Menu
                  </h2>
                  <QrCode className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
                </div>

                <form
                  onSubmit={handleRouteResolve}
                  className="mt-5 space-y-4"
                  noValidate
                >
                  <TextInput
                    id="restaurant-slug"
                    label="Restaurant URL Slug"
                    placeholder="e.g. l-and-l-cake-launch"
                    value={slugInput}
                    onChange={(e) => {
                      setSlugInput(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    error={formError ?? undefined}
                    hint="Normalized automatically into /menu/{slug}"
                  />

                  <TextInput
                    id="table-number"
                    label="Table Number (Optional QR Parameter)"
                    placeholder="e.g. 1"
                    value={tableInput}
                    onChange={(e) => setTableInput(e.target.value)}
                    hint="Attached via ?table= query parameter for table ordering"
                  />

                  <Button type="submit" variant="primary" size="md" fullWidth>
                    <Search className="h-4 w-4" aria-hidden="true" />
                    <span>Open Digital Menu App</span>
                  </Button>
                </form>
              </Surface>

              <Surface tone="subtle" padding="md">
                <div className="flex items-start gap-3">
                  <Info
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#007E6B]"
                    aria-hidden="true"
                  />
                  <div className="space-y-1 text-xs leading-relaxed text-[#3D5268]">
                    <p className="font-medium text-[#071D35]">
                      Firestore Status:{' '}
                      {firebaseStatus.isConfigured
                        ? 'Connected cleanly via environment configuration'
                        : 'Awaiting Firebase project configuration'}
                    </p>
                    <p>
                      Customer menu routes load live categories, items, and
                      availability directly from Cloud Firestore.
                    </p>
                  </div>
                </div>
              </Surface>
            </div>

            {/* Right: Live QR Preview + Capabilities */}
            <div className="space-y-6 lg:col-span-7">
              {previewSlug && previewPath && (
                <Surface tone="white" padding="lg">
                  <div className="border-b border-[#E2E8F0] pb-4">
                    <h2 className="font-display text-lg font-semibold text-[#071D35]">
                      Table QR Code Preview
                    </h2>
                    <p className="mt-0.5 text-xs text-[#617488]">
                      Scans directly to the canonical AUREVO production domain.
                    </p>
                  </div>
                  <div className="mt-5">
                    <TableQrCodePreview
                      restaurantName={formatSlugAsTitle(previewSlug)}
                      restaurantSlug={previewSlug}
                      tableNumber={tableInput.trim() || null}
                      qrPath={previewPath}
                      onPrint={handlePrintRequest}
                    />
                  </div>
                </Surface>
              )}

              <Surface tone="white" padding="lg">
                <div className="flex items-baseline justify-between border-b border-[#E2E8F0] pb-4">
                  <h2 className="font-display text-lg font-semibold text-[#071D35]">
                    Digital Ordering Capabilities
                  </h2>
                  <span className="font-mono text-xs text-[#007E6B]">
                    SCAN → SEE → SELECT → ORDER
                  </span>
                </div>

                <dl className="mt-4 divide-y divide-[#E2E8F0]">
                  {MENU_FEATURES.map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                    >
                      <dt className="text-sm font-medium text-[#071D35] whitespace-nowrap shrink-0">
                        {item.label}
                      </dt>
                      <dd className="text-sm text-[#617488] sm:text-right">
                        {item.detail}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2E8F0] pt-5 text-sm">
                  <span className="text-[#617488]">
                    Managing a restaurant menu or table QR codes?
                  </span>
                  <Link
                    to="/owner/login"
                    className="inline-flex items-center gap-1.5 font-medium text-[#071D35] hover:text-[#007E6B] transition-colors"
                  >
                    <span>Go to Restaurant Owner Portal</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </Surface>
            </div>
          </div>
        </div>
      </section>

      <TableQrPrintModal
        target={printTarget}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
}
