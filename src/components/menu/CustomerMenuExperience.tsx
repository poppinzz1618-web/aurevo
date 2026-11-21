import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  MapPin,
  Search,
  ShoppingBag,
  UtensilsCrossed,
  WifiOff,
  X,
} from 'lucide-react';
import {
  subscribePublishedMenuBySlug,
  type CreateVerifiedOrderResponse,
  type MenuItem,
  type PublishedMenuPayload,
} from '../../lib/firebase';
import {
  addItemToCart,
  calculateCartSummary,
  setCartItemQuantity,
  type CartLineItem,
} from '../../lib/cart';
import {
  filterGroupedMenuSections,
  formatMoneyMinor,
  groupMenuItemsByCategory,
} from '../../lib/menu';
import { formatSlugAsTitle } from '../../lib/qr';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { PWAInstallButton } from '../pwa/PWAInstallButton';
import { AurevoLogo } from '../brand/AurevoLogo';
import { MenuDishCard } from './MenuDishCard';
import { DishDetailModal } from './DishDetailModal';
import { CustomerCheckoutSheet } from './CustomerCheckoutSheet';

export interface CustomerMenuExperienceProps {
  restaurantSlug: string;
  tableNumber: string | null;
}

/**
 * Full-screen mobile-first customer QR menu & ordering experience.
 * Implements SCAN -> SEE -> SELECT -> ORDER using exclusively AUREVO's
 * #071D35 Deep Navy, #00A58C Teal, and #FFFFFF palette.
 */
export function CustomerMenuExperience({
  restaurantSlug,
  tableNumber,
}: CustomerMenuExperienceProps) {
  const { isOnline } = usePWAInstall();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [menuData, setMenuData] = useState<PublishedMenuPayload | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [cart, setCart] = useState<CartLineItem[]>([]);
  const [selectedDish, setSelectedDish] = useState<MenuItem | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    setMenuData(null);
    setLogoFailed(false);
    setActiveCategoryId('all');

    const unsubscribe = subscribePublishedMenuBySlug(
      restaurantSlug,
      (payload) => {
        setLoading(false);
        setLoadError(null);
        if (!payload) {
          setNotFound(true);
          setMenuData(null);
          return;
        }
        setNotFound(false);
        setMenuData(payload);
      },
      (error) => {
        setLoading(false);
        setLoadError(error.message);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [restaurantSlug]);

  const restaurant = menuData?.restaurant ?? null;
  const currency = restaurant?.currency ?? 'USD';
  const restaurantName =
    restaurant?.name?.trim() || formatSlugAsTitle(restaurantSlug);

  const groupedSections = useMemo(() => {
    if (!menuData) return [];
    return groupMenuItemsByCategory(menuData.categories, menuData.items);
  }, [menuData]);

  const visibleSections = useMemo(
    () => filterGroupedMenuSections(groupedSections, searchQuery),
    [groupedSections, searchQuery]
  );

  const cartQtyByItemId = useMemo(() => {
    const map = new Map<string, CartLineItem>();
    for (const entry of cart) {
      map.set(entry.menuItemId, entry);
    }
    return map;
  }, [cart]);

  const cartSummary = useMemo(
    () => calculateCartSummary(cart, currency),
    [cart, currency]
  );

  function handleQuickAdd(item: MenuItem) {
    setCart((prev) => addItemToCart(prev, item, 1));
  }

  function handleIncrement(item: MenuItem) {
    const existing = cartQtyByItemId.get(item.id);
    const nextQty = (existing?.quantity ?? 0) + 1;
    if (!existing) {
      setCart((prev) => addItemToCart(prev, item, 1));
    } else {
      setCart((prev) => setCartItemQuantity(prev, item.id, nextQty));
    }
  }

  function handleDecrement(item: MenuItem) {
    const existing = cartQtyByItemId.get(item.id);
    if (!existing) return;
    setCart((prev) => setCartItemQuantity(prev, item.id, existing.quantity - 1));
  }

  function handleSetCartQuantity(menuItemId: string, nextQuantity: number) {
    setCart((prev) => setCartItemQuantity(prev, menuItemId, nextQuantity));
  }

  function handleDishModalConfirm(
    item: MenuItem,
    quantity: number,
    notes: string
  ) {
    setCart((prev) => {
      const existing = prev.find((entry) => entry.menuItemId === item.id);
      if (!existing) {
        return addItemToCart(prev, item, quantity, notes);
      }
      const diff = quantity - existing.quantity;
      if (diff !== 0) {
        const updatedQty = setCartItemQuantity(prev, item.id, quantity);
        return updatedQty.map((entry) =>
          entry.menuItemId === item.id
            ? { ...entry, notes: notes.trim() || undefined }
            : entry
        );
      }
      return prev.map((entry) =>
        entry.menuItemId === item.id
          ? { ...entry, notes: notes.trim() || undefined }
          : entry
      );
    });
  }

  function handleCategorySelect(categoryId: string) {
    setActiveCategoryId(categoryId);
    if (categoryId === 'all') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const targetNode = sectionRefs.current.get(categoryId);
    if (targetNode) {
      targetNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function handleOrderConfirmed(_response: CreateVerifiedOrderResponse) {
    setCart([]);
  }

  const selectedCartItem = selectedDish
    ? cartQtyByItemId.get(selectedDish.id)
    : undefined;

  return (
    <div className="min-h-dvh bg-[#F7F9FB] text-[#071D35] pb-28">
      {/* Compact Sticky App Header Bar (#071D35 Deep Navy) */}
      <header className="sticky top-0 z-30 bg-[#071D35] text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {restaurant?.logoUrl && !logoFailed ? (
              <img
                src={restaurant.logoUrl}
                alt={restaurantName}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-9 w-9 shrink-0 rounded-lg border border-white/15 bg-white object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#00A58C] font-display text-sm font-bold text-[#071D35]">
                {restaurantName.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold leading-tight text-white sm:text-base">
                {restaurantName}
              </p>
              <p className="truncate text-[11px] font-medium text-[#00A58C] tabular-nums">
                {tableNumber ? `Table ${tableNumber}` : 'Digital Table Menu'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="navy-bar" />
            {cartSummary.totalUnits > 0 && (
              <button
                type="button"
                onClick={() => setCheckoutOpen(true)}
                aria-label={`Open cart with ${cartSummary.totalUnits} items`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#00A58C] px-3 text-xs font-semibold text-[#071D35] transition-colors hover:bg-[#00b89c] cursor-pointer"
              >
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="tabular-nums">{cartSummary.totalUnits}</span>
              </button>
            )}
          </div>
        </div>

        {/* Sticky Horizontal Scrollable Category Bar */}
        {!loading && groupedSections.length > 0 && (
          <nav
            aria-label="Menu Categories"
            className="border-t border-white/10 bg-white text-[#071D35]"
          >
            <div className="mx-auto flex max-w-6xl items-center gap-2 overflow-x-auto px-4 py-2 sm:px-6">
              <button
                type="button"
                onClick={() => handleCategorySelect('all')}
                className={`min-h-[40px] whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                  activeCategoryId === 'all'
                    ? 'bg-[#071D35] text-white'
                    : 'bg-[#F7F9FB] text-[#3D5268] hover:bg-[#EFF3F7] hover:text-[#071D35]'
                }`}
              >
                All Menu
              </button>

              {groupedSections.map((section) => {
                const isActive = activeCategoryId === section.category.id;
                return (
                  <button
                    key={section.category.id}
                    type="button"
                    onClick={() => handleCategorySelect(section.category.id)}
                    className={`min-h-[40px] whitespace-nowrap shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#071D35] text-white ring-1 ring-[#00A58C]'
                        : 'bg-[#F7F9FB] text-[#3D5268] hover:bg-[#EFF3F7] hover:text-[#071D35]'
                    }`}
                  >
                    {section.category.name}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Non-intrusive offline status indicator */}
      {!isOnline && (
        <div className="bg-[#071D35] px-4 py-2 text-center text-xs font-medium text-white border-t border-white/10">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5 text-[#00A58C]" aria-hidden="true" />
            <span>You appear offline. Cached menu views remain accessible.</span>
          </span>
        </div>
      )}

      {/* Main Content Area */}
      <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-7">
        {/* Loading Skeleton */}
        {loading && (
          <div className="space-y-6" aria-busy="true">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-3">
              <div className="h-6 w-48 animate-pulse rounded bg-[#EFF3F7]" />
              <div className="h-4 w-72 animate-pulse rounded bg-[#EFF3F7]" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white"
                >
                  <div className="aspect-[4/3] w-full animate-pulse bg-[#EFF3F7]" />
                  <div className="p-4 space-y-2.5">
                    <div className="h-5 w-3/4 animate-pulse rounded bg-[#EFF3F7]" />
                    <div className="h-4 w-full animate-pulse rounded bg-[#EFF3F7]" />
                    <div className="h-9 w-24 animate-pulse rounded bg-[#EFF3F7]" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Unavailable / Not Found / Unconnected State */}
        {!loading && (loadError || notFound) && (
          <div className="mx-auto max-w-lg rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center space-y-4 sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F7F9FB] text-[#071D35]">
              {loadError ? (
                <AlertCircle className="h-6 w-6 text-[#B45309]" aria-hidden="true" />
              ) : (
                <UtensilsCrossed className="h-6 w-6 text-[#071D35]" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-lg font-semibold text-[#071D35]">
                {loadError
                  ? 'Menu Temporarily Unavailable'
                  : `Menu Not Found for "${restaurantSlug}"`}
              </h1>
              <p className="text-sm leading-relaxed text-[#3D5268]">
                {loadError
                  ? loadError
                  : 'This digital menu is either unpublished or the QR code link needs verification.'}
              </p>
            </div>
            <div className="pt-2">
              <Link
                to="/menu"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#071D35] px-5 text-sm font-medium text-white hover:bg-[#0C2B4D] transition-colors"
              >
                <span>Open Menu Finder</span>
                <ArrowRight className="h-4 w-4 text-[#00A58C]" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {/* Live Restaurant Menu Content */}
        {!loading && menuData && restaurant && (
          <div className="space-y-6">
            {/* Restaurant Identity & Table Context Card */}
            <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#007E6B]">
                    <span>
                      {tableNumber
                        ? `Ordering for Table ${tableNumber}`
                        : 'Counter & Table Menu'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {menuData.items.length} menu items
                    </span>
                  </div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-[#071D35] sm:text-3xl">
                    {restaurant.name}
                  </h1>
                  {restaurant.description && (
                    <p className="max-w-2xl text-sm leading-relaxed text-[#3D5268]">
                      {restaurant.description}
                    </p>
                  )}
                  {(restaurant.openingHours || restaurant.address) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-[#617488]">
                      {restaurant.openingHours && (
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-[#007E6B]" aria-hidden="true" />
                          <span>{restaurant.openingHours}</span>
                        </span>
                      )}
                      {restaurant.address && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-[#007E6B]" aria-hidden="true" />
                          <span>{restaurant.address}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Dish Search Bar */}
                <div className="relative w-full sm:w-72 shrink-0">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#617488]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes..."
                    aria-label="Search menu dishes"
                    className="h-11 w-full rounded-xl border border-[#CBD5E1] bg-[#F7F9FB] pl-10 pr-9 text-sm text-[#071D35] placeholder:text-[#617488] focus:border-[#00A58C] focus:bg-white focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[#617488] hover:text-[#071D35] cursor-pointer"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Empty Menu or Search Results */}
            {visibleSections.length === 0 ? (
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center space-y-2">
                <p className="font-display text-base font-semibold text-[#071D35]">
                  {searchQuery.trim()
                    ? `No dishes match "${searchQuery.trim()}"`
                    : 'No menu items are currently published'}
                </p>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mt-2 inline-flex min-h-[40px] items-center rounded-lg border border-[#CBD5E1] bg-white px-4 text-xs font-medium text-[#071D35] hover:bg-[#F7F9FB] cursor-pointer"
                  >
                    Clear search filter
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-8">
                {visibleSections.map((section) => (
                  <section
                    key={section.category.id}
                    id={`category-${section.category.id}`}
                    ref={(node) => {
                      if (node) {
                        sectionRefs.current.set(section.category.id, node);
                      } else {
                        sectionRefs.current.delete(section.category.id);
                      }
                    }}
                    className="scroll-mt-[124px] space-y-4"
                  >
                    <div className="flex items-baseline justify-between gap-4 border-b border-[#E2E8F0] pb-2.5">
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#071D35] sm:text-xl">
                          {section.category.name}
                        </h2>
                        {section.category.description && (
                          <p className="mt-0.5 text-xs text-[#617488]">
                            {section.category.description}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-xs text-[#617488] tabular-nums">
                        {section.items.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {section.items.map((item) => (
                        <MenuDishCard
                          key={item.id}
                          item={item}
                          currency={currency}
                          quantityInCart={
                            cartQtyByItemId.get(item.id)?.quantity ?? 0
                          }
                          onAdd={handleQuickAdd}
                          onIncrement={handleIncrement}
                          onDecrement={handleDecrement}
                          onOpenDetail={setSelectedDish}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {/* Minimal Powered-by AUREVO Signature */}
            <div className="flex items-center justify-center pt-4 pb-2 opacity-75">
              <AurevoLogo variant="horizontal" size="sm" />
            </div>
          </div>
        )}
      </main>

      {/* Sticky Bottom Cart Bar (compact thumb-zone bar) */}
      {cartSummary.totalUnits > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E2E8F0] bg-white/95 px-4 py-3 backdrop-blur-md">
          <div className="mx-auto max-w-6xl">
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="flex h-12 w-full items-center justify-between gap-4 rounded-xl bg-[#071D35] px-4 text-white shadow-lg transition-colors hover:bg-[#0C2B4D] active:scale-[0.99] cursor-pointer sm:px-5"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-7 min-w-[28px] items-center justify-center rounded-md bg-[#00A58C] px-2 font-mono text-xs font-bold text-[#071D35] tabular-nums">
                  {cartSummary.totalUnits}
                </span>
                <span className="font-display text-sm font-semibold">
                  View Cart &amp; Order
                </span>
              </div>
              <span className="font-display text-sm font-bold text-[#00A58C] tabular-nums">
                {formatMoneyMinor(cartSummary.totalMinor, cartSummary.currency)} →
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Dish Detail & Customization Modal */}
      <DishDetailModal
        item={selectedDish}
        currency={currency}
        initialQuantity={selectedCartItem?.quantity ?? 0}
        initialNotes={selectedCartItem?.notes ?? ''}
        onClose={() => setSelectedDish(null)}
        onConfirm={handleDishModalConfirm}
      />

      {/* Cart Review, Contact Capture & Verified Checkout Sheet */}
      {restaurant && (
        <CustomerCheckoutSheet
          open={checkoutOpen}
          restaurantId={restaurant.id}
          restaurantName={restaurant.name}
          currency={currency}
          tableNumberFromQr={tableNumber}
          cart={cart}
          onClose={() => setCheckoutOpen(false)}
          onSetQuantity={handleSetCartQuantity}
          onOrderConfirmed={handleOrderConfirmed}
        />
      )}
    </div>
  );
}
