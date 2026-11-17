import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, QrCode, ShieldCheck, Store } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AurevoLogo } from '../brand/AurevoLogo';
import { ButtonLink } from '../../design-system';

type PreviewTab = 'customer' | 'owner' | 'admin';

const PREVIEW_TABS: Array<{ id: PreviewTab; label: string; route: string }> = [
  { id: 'customer', label: 'Customer Menu', route: '/menu/:slug' },
  { id: 'owner', label: 'Owner Dashboard', route: '/owner' },
  { id: 'admin', label: 'Super Admin', route: '/admin' },
];

export function HeroSection() {
  const [activeTab, setActiveTab] = useState<PreviewTab>('customer');
  const shouldReduceMotion = useReducedMotion();

  return (
    <section className="relative border-b border-[#E2E8F0] bg-white">
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 sm:py-20 lg:py-24">
        <div className="grid items-stretch gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left column: Value proposition & single dominant primary CTA */}
          <div className="flex flex-col justify-between gap-10 lg:col-span-6">
            <div className="space-y-6">
              <div className="flex items-center gap-2 text-xs font-medium text-[#617488]">
                <span className="text-[#007E6B]">AUREVO</span>
                <span aria-hidden="true">·</span>
                <span>Restaurant Technology Simplified.</span>
              </div>

              <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-[-0.03em] text-[#071D35] [text-wrap:balance]">
                Multi-tenant restaurant infrastructure built for operational clarity.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-[#3D5268] sm:text-[17px]">
                AUREVO equips independent restaurants with isolated QR digital menus,
                owner operations dashboards, and centralized platform governance on one
                Firebase-ready React and TypeScript architecture.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <ButtonLink to="/owner/login" variant="primary" size="lg">
                  <span>Open Owner Portal</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
                <Link
                  to="/menu"
                  className="inline-flex min-h-[46px] items-center gap-1.5 px-2 text-sm font-medium text-[#071D35] underline decoration-[#CBD5E1] underline-offset-4 transition-colors hover:text-[#007E6B] hover:decoration-[#00A58C] whitespace-nowrap shrink-0"
                >
                  <span>Inspect Customer Menu Entry</span>
                </Link>
              </div>
            </div>

            {/* Quiet structural specification strip */}
            <dl className="grid grid-cols-1 gap-4 border-t border-[#E2E8F0] pt-6 sm:grid-cols-3 sm:gap-6">
              <div>
                <dt className="text-xs font-medium text-[#617488]">Tenancy Model</dt>
                <dd className="mt-1 font-display text-sm font-semibold text-[#071D35]">
                  Strict per-restaurant isolation
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#617488]">Core Surfaces</dt>
                <dd className="mt-1 font-display text-sm font-semibold text-[#071D35]">
                  Customer, Owner &amp; Super Admin
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#617488]">Cloud Foundation</dt>
                <dd className="mt-1 font-display text-sm font-semibold text-[#071D35]">
                  Firebase Auth &amp; Firestore
                </dd>
              </div>
            </dl>
          </div>

          {/* Right column: Interactive Interface Architecture Canvas */}
          <div className="flex flex-col lg:col-span-6">
            <div className="aurevo-grid-canvas flex h-full flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F7F9FB] p-4 sm:p-6">
              {/* Top interactive segmented controller */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div
                  role="tablist"
                  aria-label="Platform interface previews"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white p-1"
                >
                  {PREVIEW_TABS.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveTab(tab.id)}
                        className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                          selected
                            ? 'bg-[#071D35] text-white'
                            : 'text-[#3D5268] hover:text-[#071D35]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <span className="font-mono text-xs text-[#617488] tabular-nums">
                  {PREVIEW_TABS.find((t) => t.id === activeTab)?.route}
                </span>
              </div>

              {/* Dynamic architectural preview panel */}
              <div className="mt-4 flex-1 rounded-lg border border-[#E2E8F0] bg-white p-5">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="flex h-full flex-col justify-between gap-5"
                  >
                    {activeTab === 'customer' && <CustomerPreviewBlueprint />}
                    {activeTab === 'owner' && <OwnerPreviewBlueprint />}
                    {activeTab === 'admin' && <AdminPreviewBlueprint />}
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Transparent milestone boundary note */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#617488]">
                <span>Interface blueprint · Milestone 1 foundation</span>
                <Link
                  to={
                    activeTab === 'customer'
                      ? '/menu'
                      : activeTab === 'owner'
                        ? '/owner/login'
                        : '/admin/login'
                  }
                  className="font-medium text-[#007E6B] hover:text-[#071D35] transition-colors"
                >
                  Open entry point →
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function CustomerPreviewBlueprint() {
  return (
    <>
      <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
        <div className="space-y-0.5">
          <p className="font-display text-sm font-semibold text-[#071D35]">
            Public QR Digital Menu
          </p>
          <p className="font-mono text-xs text-[#617488]">
            /menu/&#123;restaurantSlug&#125;?table=08
          </p>
        </div>
        <QrCode className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-4 border-b border-[#E2E8F0] pb-2 text-xs font-medium">
          <span className="text-[#071D35] underline decoration-[#00A58C] decoration-2 underline-offset-8">
            Starters
          </span>
          <span className="text-[#617488]">Mains</span>
          <span className="text-[#617488]">Beverages</span>
          <span className="text-[#617488]">Desserts</span>
        </div>

        <div className="divide-y divide-[#E2E8F0]">
          {[
            {
              title: 'Category & Item Catalogue',
              detail: 'Food photography, descriptions, dietary labels, availability state',
              meta: 'Firestore read',
            },
            {
              title: 'Table Context & Cart State',
              detail: 'Table number binding, item quantities, special kitchen notes',
              meta: 'Client session',
            },
            {
              title: 'Direct Tenant Order Placement',
              detail: 'Writes validated order directly into isolated tenant order queue',
              meta: 'Tenant scoped',
            },
          ].map((row) => (
            <div key={row.title} className="flex items-start justify-between gap-4 py-3">
              <div>
                <p className="text-sm font-medium text-[#071D35]">{row.title}</p>
                <p className="mt-0.5 text-xs text-[#617488]">{row.detail}</p>
              </div>
              <span className="font-mono text-xs text-[#007E6B] whitespace-nowrap shrink-0">
                {row.meta}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-xs text-[#617488]">
        <span>No account required for diners</span>
        <AurevoLogo variant="mark" size="sm" />
      </div>
    </>
  );
}

function OwnerPreviewBlueprint() {
  return (
    <>
      <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
        <div className="space-y-0.5">
          <p className="font-display text-sm font-semibold text-[#071D35]">
            Restaurant Owner Workspace
          </p>
          <p className="font-mono text-xs text-[#617488]">
            claim: role == &apos;restaurant_owner&apos;
          </p>
        </div>
        <Store className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
      </div>

      <div className="divide-y divide-[#E2E8F0]">
        {[
          {
            module: 'Menu & Category Manager',
            scope: 'Create categories, upload food imagery, edit prices, toggle availability',
            path: 'menuItems/*',
          },
          {
            module: 'Live Table Order Queue',
            scope: 'Accept, prepare, serve, or cancel incoming dining room orders',
            path: 'orders/*',
          },
          {
            module: 'QR Code & Sales Reporting',
            scope: 'Generate per-table QR menus and inspect isolated revenue totals',
            path: 'tables/*',
          },
        ].map((item) => (
          <div key={item.module} className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="text-sm font-medium text-[#071D35]">{item.module}</p>
              <p className="mt-0.5 text-xs text-[#617488]">{item.scope}</p>
            </div>
            <span className="font-mono text-xs text-[#007E6B] whitespace-nowrap shrink-0">
              {item.path}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-xs text-[#617488]">
        <span>Bound strictly to single restaurantId</span>
        <span className="font-mono text-[#071D35]">Firebase Auth</span>
      </div>
    </>
  );
}

function AdminPreviewBlueprint() {
  return (
    <>
      <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
        <div className="space-y-0.5">
          <p className="font-display text-sm font-semibold text-[#071D35]">
            AUREVO Super Admin Console
          </p>
          <p className="font-mono text-xs text-[#617488]">
            claim: role == &apos;super_admin&apos;
          </p>
        </div>
        <ShieldCheck className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
      </div>

      <div className="divide-y divide-[#E2E8F0]">
        {[
          {
            module: 'Restaurant Approval & Provisioning',
            scope: 'Approve new tenants, assign unique URL slugs, manage suspension state',
            path: 'restaurants/*',
          },
          {
            module: 'Subscription & Billing Governance',
            scope: 'Manage starter, growth, and enterprise SaaS plans per restaurant',
            path: 'subscription/*',
          },
          {
            module: 'Platform Analytics & Support Queue',
            scope: 'Monitor platform-wide revenue health and resolve tenant tickets',
            path: 'supportTickets/*',
          },
        ].map((item) => (
          <div key={item.module} className="flex items-start justify-between gap-4 py-3">
            <div>
              <p className="text-sm font-medium text-[#071D35]">{item.module}</p>
              <p className="mt-0.5 text-xs text-[#617488]">{item.scope}</p>
            </div>
            <span className="font-mono text-xs text-[#007E6B] whitespace-nowrap shrink-0">
              {item.path}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-xs text-[#617488]">
        <span>Server-minted custom claims only</span>
        <span className="font-mono text-[#071D35]">RBAC Enforced</span>
      </div>
    </>
  );
}
