import { ArrowRight } from 'lucide-react';
import { ButtonLink, SectionHeader, Surface } from '../../design-system';

const CUSTOMER_CAPABILITIES = [
  'Unique public URL per restaurant (/menu/:slug)',
  'Restaurant branding, logo, and opening hours',
  'Structured food categories with imagery and descriptions',
  'Real-time pricing and item availability indicators',
  'Table number context, cart management, and order submission',
];

const OWNER_CAPABILITIES = [
  'Tenant-isolated Firebase Authentication login',
  'Restaurant profile, currency, and publishing controls',
  'Category, menu item, pricing, and image upload management',
  'Instant availability toggles and live incoming order queue',
  'Per-table QR code generator and sales reporting',
];

const ADMIN_CAPABILITIES = [
  {
    title: 'Tenant Lifecycle',
    description: 'Approve onboarding restaurants, verify domains, and control tenant activation.',
  },
  {
    title: 'Subscriptions',
    description: 'Assign SaaS tiers, track billing statuses, and govern feature entitlements.',
  },
  {
    title: 'Revenue Overview',
    description: 'Aggregate platform subscription health without leaking private diner PII.',
  },
  {
    title: 'Support Operations',
    description: 'Track restaurant support requests and maintain global platform settings.',
  },
];

export function InterfacesBentoSection() {
  return (
    <section
      id="interfaces"
      className="border-b border-[#E2E8F0] bg-[#F7F9FB] py-20 sm:py-24"
    >
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <SectionHeader
          kicker="Platform Architecture"
          title="Three dedicated interfaces engineered for distinct roles."
          description="Rather than overloading a single screen, AUREVO separates diner ordering, restaurant management, and SaaS governance into isolated entry points."
        />

        {/* Asymmetric bento layout: 7/5 top split + 12-col architectural base */}
        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          {/* 01. Customer Digital Menu (7 columns) */}
          <Surface tone="white" padding="lg" className="flex flex-col justify-between gap-8 lg:col-span-7">
            <div className="space-y-5">
              <div className="flex items-baseline justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                <h3 className="font-display text-xl font-semibold text-[#071D35]">
                  01. Customer Digital Menu
                </h3>
                <span className="font-mono text-xs text-[#617488] whitespace-nowrap shrink-0">
                  Public · /menu/:slug
                </span>
              </div>

              <p className="text-[15px] leading-relaxed text-[#3D5268]">
                A fast, mobile-first ordering interface accessed directly by scanning a
                table QR code. Diners browse live menu categories, check item availability,
                and send orders straight to the restaurant kitchen without downloading an app.
              </p>

              <ul className="grid gap-2.5 border-t border-[#E2E8F0] pt-5 sm:grid-cols-2">
                {CUSTOMER_CAPABILITIES.map((capability) => (
                  <li
                    key={capability}
                    className="flex items-start gap-2.5 text-sm text-[#071D35]"
                  >
                    <span
                      className="mt-2 h-1.5 w-1.5 shrink-0 bg-[#00A58C]"
                      aria-hidden="true"
                    />
                    <span>{capability}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-5">
              <span className="text-xs text-[#617488]">
                Mobile-first responsive web experience
              </span>
              <ButtonLink to="/menu" variant="secondary" size="sm">
                <span>Open Customer Entry</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </ButtonLink>
            </div>
          </Surface>

          {/* 02. Restaurant Owner Dashboard (5 columns) */}
          <Surface tone="white" padding="lg" className="flex flex-col justify-between gap-8 lg:col-span-5">
            <div className="space-y-5">
              <div className="flex items-baseline justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                <h3 className="font-display text-xl font-semibold text-[#071D35]">
                  02. Restaurant Owner Dashboard
                </h3>
                <span className="font-mono text-xs text-[#617488] whitespace-nowrap shrink-0">
                  Tenant · /owner/login
                </span>
              </div>

              <p className="text-[15px] leading-relaxed text-[#3D5268]">
                A dedicated command workspace for each independent restaurant to maintain
                its profile, adjust menu pricing in seconds, fulfill incoming orders, and
                export table QR codes.
              </p>

              <ul className="space-y-2.5 border-t border-[#E2E8F0] pt-5">
                {OWNER_CAPABILITIES.map((capability) => (
                  <li
                    key={capability}
                    className="flex items-start gap-2.5 text-sm text-[#071D35]"
                  >
                    <span
                      className="mt-2 h-1.5 w-1.5 shrink-0 bg-[#00A58C]"
                      aria-hidden="true"
                    />
                    <span>{capability}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-5">
              <span className="text-xs text-[#617488]">
                Scoped strictly to one restaurant account
              </span>
              <ButtonLink to="/owner/login" variant="primary" size="sm">
                <span>Owner Sign In</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </ButtonLink>
            </div>
          </Surface>

          {/* 03. AUREVO Super Admin (12 columns full-width governance strip) */}
          <Surface tone="white" padding="lg" className="lg:col-span-12">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
              <div className="max-w-xl space-y-2.5">
                <div className="flex items-center gap-3 text-xs text-[#617488]">
                  <span className="font-mono text-[#007E6B]">/admin/login</span>
                  <span aria-hidden="true">·</span>
                  <span>Elevated Platform RBAC</span>
                </div>
                <h3 className="font-display text-xl font-semibold text-[#071D35]">
                  03. AUREVO Super Admin
                </h3>
                <p className="text-[15px] leading-relaxed text-[#3D5268]">
                  Centralized SaaS operations console for approving independent restaurant
                  tenants, managing subscriptions, reviewing platform analytics, and
                  resolving customer support tickets.
                </p>
              </div>

              <div className="shrink-0">
                <ButtonLink to="/admin/login" variant="secondary" size="md">
                  <span>Open Super Admin Entry</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
              </div>
            </div>

            <div className="mt-8 grid gap-6 border-t border-[#E2E8F0] pt-6 sm:grid-cols-2 lg:grid-cols-4">
              {ADMIN_CAPABILITIES.map((item) => (
                <div key={item.title} className="space-y-1.5">
                  <h4 className="font-display text-sm font-semibold text-[#071D35]">
                    {item.title}
                  </h4>
                  <p className="text-sm leading-relaxed text-[#617488]">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </Surface>
        </div>
      </div>
    </section>
  );
}
