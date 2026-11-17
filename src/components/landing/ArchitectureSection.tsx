import { ArrowRight } from 'lucide-react';
import { ButtonLink, SectionHeader, Surface } from '../../design-system';

const TENANT_SCHEMA_ROWS = [
  {
    collection: 'restaurantSlugs/{slug}',
    scope: 'Public get · Super Admin write',
    purpose: 'Maps unique menu URLs to restaurantId without exposing tenant lists',
  },
  {
    collection: 'restaurants/{restaurantId}',
    scope: 'Published get · Owner profile edit',
    purpose: 'Isolated restaurant identity, currency, hours, and approval status',
  },
  {
    collection: 'restaurants/{id}/categories/*',
    scope: 'Published read · Owner write',
    purpose: 'Ordered food and beverage groupings scoped to one restaurant',
  },
  {
    collection: 'restaurants/{id}/menuItems/*',
    scope: 'Published read · Owner write',
    purpose: 'Pricing in minor units, descriptions, imagery, and availability state',
  },
  {
    collection: 'restaurants/{id}/orders/*',
    scope: 'Validated create · Owner read/manage',
    purpose: 'Table-bound orders isolated strictly from every other restaurant',
  },
  {
    collection: 'restaurants/{id}/subscription/*',
    scope: 'Owner read · Super Admin write',
    purpose: 'SaaS plan entitlements and billing status, never publicly readable',
  },
];

export function ArchitectureSection() {
  return (
    <section className="border-b border-[#E2E8F0] bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="grid items-start gap-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-5">
            <SectionHeader
              kicker="Multi-Tenant Isolation"
              title="Every restaurant operates inside a strictly bounded data perimeter."
              description="AUREVO is architected from day one for Cloud Firestore security rules and Firebase Authentication custom claims so restaurant records never cross tenant boundaries."
            />

            <dl className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
              <div className="py-4">
                <dt className="font-display text-sm font-semibold text-[#071D35]">
                  Zero Shared Mutable Tables
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-[#3D5268]">
                  Categories, menu items, QR table records, orders, and subscriptions live
                  under <code className="font-mono text-xs text-[#071D35]">restaurants/&#123;restaurantId&#125;</code>.
                </dd>
              </div>
              <div className="py-4">
                <dt className="font-display text-sm font-semibold text-[#071D35]">
                  Server-Minted Role Claims
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-[#3D5268]">
                  Owner and Super Admin permissions are enforced via Firebase Auth token
                  claims rather than client-editable flags.
                </dd>
              </div>
              <div className="py-4">
                <dt className="font-display text-sm font-semibold text-[#071D35]">
                  Free-Tier Compatible Setup
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-[#3D5268]">
                  Firebase Hosting, Auth, Firestore, and local Emulator Suite work cleanly
                  on the Spark plan throughout development.
                </dd>
              </div>
            </dl>

            <div className="pt-1">
              <ButtonLink to="/architecture" variant="secondary" size="md">
                <span>Inspect Firebase Blueprint</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            </div>
          </div>

          <div className="lg:col-span-7">
            <Surface tone="subtle" padding="none" className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-white px-5 py-4">
                <span className="font-display text-sm font-semibold text-[#071D35]">
                  Cloud Firestore Multi-Tenant Collection Blueprint
                </span>
                <span className="font-mono text-xs text-[#617488]">
                  firestore.rules
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] bg-[#F7F9FB] text-xs font-medium text-[#617488]">
                      <th className="px-5 py-3 font-medium">Document Path</th>
                      <th className="px-5 py-3 font-medium">Access Boundary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] bg-white">
                    {TENANT_SCHEMA_ROWS.map((row) => (
                      <tr key={row.collection} className="align-top transition-colors hover:bg-[#F7F9FB]/70">
                        <td className="px-5 py-3.5">
                          <p className="font-mono text-xs font-medium text-[#071D35]">
                            {row.collection}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-[#617488]">
                            {row.purpose}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs text-[#007E6B] whitespace-nowrap">
                          {row.scope}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Surface>
          </div>
        </div>
      </div>
    </section>
  );
}
