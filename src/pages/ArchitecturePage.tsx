import { useState } from 'react';
import { AlertCircle, CheckCircle2, Database, ShieldCheck } from 'lucide-react';
import { SectionHeader, Surface, TextInput } from '../design-system';
import {
  getFirebaseConfigStatus,
  normalizeRestaurantSlug,
  tenantPaths,
} from '../lib/firebase';

export function ArchitecturePage() {
  const [sampleRestaurantId, setSampleRestaurantId] = useState('rest_01j9a7k2');
  const [sampleSlug, setSampleSlug] = useState('harbor-kitchen');

  const configStatus = getFirebaseConfigStatus();
  const safeTenantId = sampleRestaurantId.trim() || 'rest_01j9a7k2';
  const safeSlug = normalizeRestaurantSlug(sampleSlug) || 'harbor-kitchen';

  const generatedPaths = [
    {
      label: 'Public URL Slug Index',
      path: tenantPaths.slugDoc(safeSlug),
      rule: 'Public get · Super Admin write',
    },
    {
      label: 'Restaurant Profile Root',
      path: tenantPaths.restaurantDoc(safeTenantId),
      rule: 'Published get · Bound Owner profile edit',
    },
    {
      label: 'Menu Categories Subcollection',
      path: tenantPaths.categoriesCollection(safeTenantId),
      rule: 'Published read · Bound Owner CRUD',
    },
    {
      label: 'Menu Items Subcollection',
      path: tenantPaths.menuItemsCollection(safeTenantId),
      rule: 'Published read · Bound Owner CRUD',
    },
    {
      label: 'Dining Tables & QR Bindings',
      path: tenantPaths.tablesCollection(safeTenantId),
      rule: 'Published get · Bound Owner manage',
    },
    {
      label: 'Tenant Orders Queue',
      path: tenantPaths.ordersCollection(safeTenantId),
      rule: 'Validated create · Bound Owner read/update',
    },
    {
      label: 'SaaS Subscription Document',
      path: tenantPaths.subscriptionDoc(safeTenantId),
      rule: 'Bound Owner read · Super Admin write',
    },
  ];

  return (
    <div className="bg-white">
      <section className="border-b border-[#E2E8F0] bg-[#F7F9FB] py-12 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHeader
            kicker="Firebase Integration Architecture · Milestone 1"
            title="Multi-tenant Firestore topology, security rules, and environment readiness."
            description="All Firebase SDK bindings, collection path builders, RBAC claim checks, and Hosting rewrites are prepared in code with zero hardcoded credentials."
          />
        </div>
      </section>

      <section className="py-14 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8 space-y-12">
          {/* Live Environment Variable Readiness Table */}
          <Surface tone="white" padding="none" className="overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-[#E2E8F0] px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#071D35]">
                  Firebase Environment Configuration Check
                </h2>
              </div>
              <span className="font-mono text-xs text-[#617488]">
                {configStatus.isConfigured
                  ? 'All required variables present'
                  : `${configStatus.missingRequiredKeys.length} required variables missing in .env.local`}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F7F9FB] text-xs font-medium text-[#617488]">
                    <th className="px-6 py-3 font-medium">Environment Variable</th>
                    <th className="px-6 py-3 font-medium">Purpose</th>
                    <th className="px-6 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {configStatus.envChecks.map((check) => (
                    <tr key={check.envKey} className="hover:bg-[#F7F9FB]/60">
                      <td className="px-6 py-3.5 font-mono text-xs font-medium text-[#071D35] whitespace-nowrap">
                        {check.envKey}
                      </td>
                      <td className="px-6 py-3.5 text-xs text-[#3D5268]">
                        {check.description}
                      </td>
                      <td className="px-6 py-3.5 text-xs whitespace-nowrap">
                        {check.present ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#15803D]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Configured</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#B45309]">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{check.required ? 'Required (unset)' : 'Optional (unset)'}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>

          {/* Interactive Tenant Path Isolation Simulator */}
          <div className="grid gap-8 lg:grid-cols-12">
            <Surface tone="subtle" padding="lg" className="space-y-5 lg:col-span-5">
              <div className="flex items-center gap-2.5 border-b border-[#E2E8F0] pb-4">
                <Database className="h-5 w-5 text-[#00A58C]" aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-[#071D35]">
                  Tenant Path Builder Inspector
                </h2>
              </div>

              <p className="text-sm leading-relaxed text-[#3D5268]">
                Test how <code className="font-mono text-xs text-[#071D35]">src/lib/firebase/paths.ts</code>{' '}
                generates strictly isolated Firestore paths for any independent restaurant
                tenant.
              </p>

              <div className="space-y-4">
                <TextInput
                  id="inspector-tenant-id"
                  label="Sample Restaurant ID"
                  value={sampleRestaurantId}
                  onChange={(e) => setSampleRestaurantId(e.target.value)}
                />
                <TextInput
                  id="inspector-slug"
                  label="Sample Public Menu Slug"
                  value={sampleSlug}
                  onChange={(e) => setSampleSlug(e.target.value)}
                  hint={`Canonical route: /menu/${safeSlug}`}
                />
              </div>
            </Surface>

            <Surface tone="white" padding="none" className="overflow-hidden lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
                <h3 className="font-display text-base font-semibold text-[#071D35]">
                  Resolved Firestore Document Perimeter
                </h3>
                <span className="font-mono text-xs text-[#617488]">
                  src/lib/firebase/paths.ts
                </span>
              </div>

              <div className="divide-y divide-[#E2E8F0]">
                {generatedPaths.map((entry) => (
                  <div
                    key={entry.label}
                    className="flex flex-col gap-1 px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-xs font-medium text-[#617488]">{entry.label}</p>
                      <p className="mt-0.5 font-mono text-xs font-medium text-[#071D35] break-all">
                        {entry.path}
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[#007E6B] whitespace-nowrap shrink-0">
                      {entry.rule}
                    </span>
                  </div>
                ))}
              </div>
            </Surface>
          </div>
        </div>
      </section>
    </div>
  );
}
