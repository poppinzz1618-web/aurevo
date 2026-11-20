import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, Info, QrCode, Search } from 'lucide-react';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import { Button, SectionHeader, Surface, TextInput } from '../design-system';
import {
  fetchPublishedMenuBySlug,
  getFirebaseConfigStatus,
  normalizeRestaurantSlug,
  submitCustomerOrder,
  tenantPaths,
  type PublishedMenuPayload,
} from '../lib/firebase';

const MENU_SCOPE_ITEMS = [
  { label: 'Unique Restaurant URL', detail: 'Canonical route /menu/:restaurantSlug resolved via restaurantSlugs index' },
  { label: 'Restaurant Branding', detail: 'Isolated restaurant name, logo, description, currency, and opening hours' },
  { label: 'Categories & Food Imagery', detail: 'Ordered food categories with descriptions, dietary metadata, and photos' },
  { label: 'Pricing & Availability', detail: 'Minor-unit currency formatting and real-time in-stock / sold-out controls' },
  { label: 'Shopping Cart & Table Context', detail: 'Table number parsed from QR link (?table=...) with item quantity review' },
  { label: 'Direct Order Placement', detail: 'Validated customer order write scoped exclusively to restaurants/{id}/orders' },
];

export function CustomerMenuEntryPage() {
  const { restaurantSlug } = useParams<{ restaurantSlug?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialTable = searchParams.get('table') ?? '';
  const [slugInput, setSlugInput] = useState(restaurantSlug ?? '');
  const [tableInput, setTableInput] = useState(initialTable);
  const [formError, setFormError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [menuData, setMenuData] = useState<PublishedMenuPayload | null>(null);
  const [notFoundSlug, setNotFoundSlug] = useState(false);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  const firebaseStatus = getFirebaseConfigStatus();
  const normalizedActiveSlug = restaurantSlug
    ? normalizeRestaurantSlug(restaurantSlug)
    : '';
  const activeTable = searchParams.get('table')?.trim() || null;

  useEffect(() => {
    setSlugInput(restaurantSlug ?? '');
    setTableInput(searchParams.get('table') ?? '');
  }, [restaurantSlug, searchParams]);

  useEffect(() => {
    if (!normalizedActiveSlug) {
      setMenuData(null);
      setCart({});
      setOrderFeedback(null);
      setLookupError(null);
      setNotFoundSlug(false);
      return;
    }

    let cancelled = false;
    async function loadRestaurantMenu() {
      setLoading(true);
      setLookupError(null);
      setNotFoundSlug(false);
      setMenuData(null);

      const result = await fetchPublishedMenuBySlug(normalizedActiveSlug);
      if (cancelled) return;

      setLoading(false);
      if (!result.ok) {
        setLookupError(result.error.message);
        return;
      }

      if (!result.data) {
        setNotFoundSlug(true);
        return;
      }

      setMenuData(result.data);
    }

    void loadRestaurantMenu();
    return () => {
      cancelled = true;
    };
  }, [normalizedActiveSlug]);

  async function handlePlaceOrder() {
    if (!menuData || !normalizedActiveSlug) return;
    const lines = Object.entries(cart).filter(([, quantity]) => quantity > 0);
    if (!lines.length) { setOrderFeedback('Add at least one item to your cart.'); return; }
    setPlacingOrder(true); setOrderFeedback(null);
    const result = await submitCustomerOrder({ restaurantId: menuData.restaurant.id, tableNumber: activeTable || 'Takeaway', items: lines.map(([menuItemId, quantity]) => ({ menuItemId, quantity })), idempotencyKey: crypto.randomUUID() });
    setPlacingOrder(false);
    if (!result.ok) { setOrderFeedback(result.error.message); return; }
    setOrderFeedback('Order ' + result.data.orderId + ' placed. Verified total: ' + new Intl.NumberFormat('en-IN',{style:'currency',currency:result.data.currency}).format(result.data.totalMinor/100));
    setCart({});
  }
  function handleRouteResolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = normalizeRestaurantSlug(slugInput);
    if (!cleaned) {
      setFormError('Enter a restaurant URL slug (letters, numbers, and hyphens).');
      return;
    }

    setFormError(null);
    const trimmedTable = tableInput.trim();
    const targetUrl = trimmedTable
      ? `/menu/${cleaned}?table=${encodeURIComponent(trimmedTable)}`
      : `/menu/${cleaned}`;
    navigate(targetUrl);
  }

  return (
    <div className="bg-white">
      <section className="border-b border-[#E2E8F0] bg-[#F7F9FB] py-12 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <SectionHeader
              kicker="Interface 01 · Customer Digital Menu"
              title={
                normalizedActiveSlug
                  ? `Menu Route: /menu/${normalizedActiveSlug}`
                  : 'Public restaurant QR menu entry point.'
              }
              description="Each restaurant on AUREVO publishes an isolated, mobile-first menu at its own canonical URL. Diners scan a table QR code to browse dishes and place orders with zero app downloads."
            />
            <div className="shrink-0">
              <AurevoLogo variant="horizontal" size="sm" />
            </div>
          </div>
        </div>
      </section>

      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <div className="grid items-start gap-8 lg:grid-cols-12">
            {/* Left: Interactive Route & Slug Resolver */}
            <div className="space-y-6 lg:col-span-5">
              <Surface tone="white" padding="lg">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
                  <h2 className="font-display text-lg font-semibold text-[#071D35]">
                    Test Restaurant Menu URL
                  </h2>
                  <QrCode className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
                </div>

                <form onSubmit={handleRouteResolve} className="mt-5 space-y-4" noValidate>
                  <TextInput
                    id="restaurant-slug"
                    label="Restaurant URL Slug"
                    placeholder="e.g. harbor-kitchen"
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
                    placeholder="e.g. 08"
                    value={tableInput}
                    onChange={(e) => setTableInput(e.target.value)}
                    hint="Passed via ?table= query parameter when scanning table QR codes"
                  />

                  <Button type="submit" variant="primary" size="md" fullWidth>
                    <Search className="h-4 w-4" aria-hidden="true" />
                    <span>Resolve Menu Route</span>
                  </Button>
                </form>

                {normalizedActiveSlug && (
                  <div className="mt-5 border-t border-[#E2E8F0] pt-4 text-xs text-[#3D5268] space-y-1.5">
                    <p className="font-medium text-[#071D35]">Active Route Context</p>
                    <p className="font-mono text-[#007E6B]">
                      Lookup Path: {tenantPaths.slugDoc(normalizedActiveSlug)}
                    </p>
                    <p className="font-mono text-[#617488]">
                      Table Context: {activeTable ? `Table ${activeTable}` : 'Not specified'}
                    </p>
                  </div>
                )}
              </Surface>

              <Surface tone="subtle" padding="md">
                <div className="flex items-start gap-3">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#007E6B]" aria-hidden="true" />
                  <div className="space-y-1 text-xs leading-relaxed text-[#3D5268]">
                    <p className="font-medium text-[#071D35]">
                      Firestore Status:{' '}
                      {firebaseStatus.isConfigured
                        ? 'Environment variables present'
                        : 'Awaiting Firebase project configuration'}
                    </p>
                    <p>
                      AUREVO never renders fabricated menu items as live backend records.
                      Once Firebase credentials are added in Milestone 2, this route queries
                      Cloud Firestore directly.
                    </p>
                    <p className="pt-1">
                      <Link
                        to="/architecture"
                        className="font-medium text-[#007E6B] underline underline-offset-4 hover:text-[#071D35]"
                      >
                        Review Firebase setup checklist
                      </Link>
                    </p>
                  </div>
                </div>
              </Surface>
            </div>

            {/* Right: Live Resolution Output or Structured Blueprint */}
            <div className="space-y-6 lg:col-span-7">
              {normalizedActiveSlug && (
                <Surface tone="white" padding="lg">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[#071D35]">
                        Tenant Menu Resolution
                      </h2>
                      <p className="mt-0.5 font-mono text-xs text-[#617488]">
                        /menu/{normalizedActiveSlug}
                        {activeTable ? `?table=${activeTable}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5">
                    {loading && (
                      <div className="space-y-3" aria-busy="true">
                        <div className="h-5 w-48 animate-pulse rounded bg-[#EFF3F7]" />
                        <div className="h-4 w-full animate-pulse rounded bg-[#EFF3F7]" />
                        <div className="h-4 w-3/4 animate-pulse rounded bg-[#EFF3F7]" />
                      </div>
                    )}

                    {!loading && lookupError && (
                      <div
                        role="status"
                        className="rounded-lg border border-[#E2E8F0] bg-[#F7F9FB] p-4 space-y-2"
                      >
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#071D35]">
                          <AlertCircle className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
                          <span>Cloud Firestore Lookup Not Connected</span>
                        </div>
                        <p className="text-sm leading-relaxed text-[#3D5268]">
                          {lookupError}
                        </p>
                        <p className="font-mono text-xs text-[#617488]">
                          Prepared query: getDoc({tenantPaths.slugDoc(normalizedActiveSlug)}) → restaurants/&#123;restaurantId&#125;/menuItems
                        </p>
                      </div>
                    )}

                    {!loading && notFoundSlug && (
                      <div className="rounded-lg border border-[#E2E8F0] bg-[#F7F9FB] p-4 space-y-1.5">
                        <p className="text-sm font-semibold text-[#071D35]">
                          No published restaurant found for &ldquo;{normalizedActiveSlug}&rdquo;
                        </p>
                        <p className="text-sm text-[#3D5268]">
                          Verify the QR link or ask the restaurant operator to confirm their
                          digital menu is published.
                        </p>
                      </div>
                    )}

                    {!loading && menuData && (
                      <div className="space-y-4">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#15803D]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Loaded live menu for {menuData.restaurant.name}</span>
                        </div>
                        <p className="text-sm text-[#3D5268]">{menuData.categories.length} visible categories · {menuData.items.length} menu items</p>
                        <div className="space-y-4 border-t border-[#E2E8F0] pt-4">
                          {menuData.categories.map((category) => <section key={category.id} className="space-y-2">
                            <h3 className="font-display text-base font-semibold text-[#071D35]">{category.name}</h3>
                            {menuData.items.filter((item) => item.categoryId === category.id).map((item) => <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] p-3">
                              <div className="min-w-0"><p className="text-sm font-semibold text-[#071D35]">{item.name}</p><p className="text-xs text-[#617488]">{item.description}</p><p className="mt-1 text-sm font-semibold text-[#007E6B]">{new Intl.NumberFormat("en-IN",{style:"currency",currency:item.currency}).format(item.priceMinor/100)}</p>{!item.isAvailable&&<p className="text-xs text-[#B45309]">Currently unavailable</p>}</div>
                              <div className="flex items-center gap-2"><button type="button" disabled={!cart[item.id]} onClick={()=>setCart(p=>({...p,[item.id]:Math.max(0,(p[item.id]??0)-1)}))} className="h-8 w-8 rounded-full border">−</button><span className="w-4 text-center text-sm">{cart[item.id]??0}</span><button type="button" disabled={!item.isAvailable} onClick={()=>setCart(p=>({...p,[item.id]:(p[item.id]??0)+1}))} className="h-8 w-8 rounded-full bg-[#071D35] text-white disabled:opacity-40">+</button></div>
                            </div>)}
                          </section>)}
                          <div className="rounded-lg bg-[#F7F9FB] p-4"><div className="flex items-center justify-between text-sm font-semibold"><span>Cart items</span><span>{Object.values(cart).reduce((a,b)=>a+b,0)}</span></div><button type="button" disabled={placingOrder||!Object.values(cart).some(q=>q>0)} onClick={()=>void handlePlaceOrder()} className="mt-3 w-full rounded-lg bg-[#071D35] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{placingOrder?"Placing secure order…":"Place order · Table " + (activeTable||"Takeaway")}</button>{orderFeedback&&<p role="status" className="mt-3 text-xs text-[#3D5268]">{orderFeedback}</p>}</div>
                        </div>
                      </div>
                    )}
                  </div>
                </Surface>
              )}

              <Surface tone="white" padding="lg">
                <div className="flex items-baseline justify-between border-b border-[#E2E8F0] pb-4">
                  <h2 className="font-display text-lg font-semibold text-[#071D35]">
                    Customer Menu Capability Blueprint
                  </h2>
                  <span className="font-mono text-xs text-[#617488]">
                    Milestone 2 Target
                  </span>
                </div>

                <dl className="mt-4 divide-y divide-[#E2E8F0]">
                  {MENU_SCOPE_ITEMS.map((item) => (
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
                    Are you managing a restaurant menu?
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
    </div>
  );
}
