import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { AurevoLogo } from '../brand/AurevoLogo';
import { ButtonLink, Surface } from '../../design-system';

const ENTRY_POINTS = [
  {
    index: '01',
    name: 'Customer Digital Menu',
    route: '/menu',
    audience: 'Dining room guests via QR scan or direct restaurant link',
    cta: 'Open Menu Entry',
  },
  {
    index: '02',
    name: 'Restaurant Owner Portal',
    route: '/owner/login',
    audience: 'Independent restaurant operators managing menus, QR codes, and orders',
    cta: 'Open Owner Login',
  },
  {
    index: '03',
    name: 'AUREVO Super Admin',
    route: '/admin/login',
    audience: 'Platform administrators governing tenant approvals and subscriptions',
    cta: 'Open Admin Login',
  },
] as const;

export function BrandAndPortalsSection() {
  return (
    <section className="bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          {/* Official Brand Anchor Panel */}
          <Surface
            tone="subtle"
            padding="lg"
            className="flex flex-col justify-between gap-8 lg:col-span-5"
          >
            <div className="space-y-6">
              <p className="text-sm font-medium text-[#007E6B]">
                Official Brand System
              </p>
              <div className="rounded-lg border border-[#E2E8F0] bg-white p-6 flex items-center justify-center">
                <AurevoLogo variant="full" size="md" />
              </div>
              <p className="text-sm leading-relaxed text-[#3D5268]">
                Consistent Deep Navy (#071D35), Teal (#00A58C), and crisp White (#FFFFFF)
                tokens govern every landing view, login screen, QR menu, and dashboard.
              </p>
            </div>

            <div>
              <ButtonLink to="/design-system" variant="secondary" size="sm">
                Explore Design System
              </ButtonLink>
            </div>
          </Surface>

          {/* Direct Entry Point Directory */}
          <div className="flex flex-col justify-between gap-6 lg:col-span-7">
            <div className="space-y-2">
              <p className="text-sm font-medium text-[#007E6B]">Portal Entry Points</p>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#071D35] sm:text-3xl [text-wrap:balance]">
                Navigate directly to each isolated AUREVO interface.
              </h2>
            </div>

            <div className="divide-y divide-[#E2E8F0] border-y border-[#E2E8F0]">
              {ENTRY_POINTS.map((portal) => (
                <Link
                  key={portal.route}
                  to={portal.route}
                  className="group flex flex-col gap-3 py-5 transition-colors hover:bg-[#F7F9FB]/80 sm:flex-row sm:items-center sm:justify-between sm:px-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-[#617488] tabular-nums">
                        {portal.index}
                      </span>
                      <span className="font-display text-base font-semibold text-[#071D35] group-hover:text-[#007E6B] transition-colors">
                        {portal.name}
                      </span>
                      <span className="font-mono text-xs text-[#617488]">
                        {portal.route}
                      </span>
                    </div>
                    <p className="pl-7 text-sm text-[#3D5268]">{portal.audience}</p>
                  </div>

                  <span className="inline-flex items-center gap-1.5 pl-7 text-sm font-medium text-[#071D35] whitespace-nowrap shrink-0 sm:pl-0 group-hover:text-[#007E6B] transition-colors">
                    <span>{portal.cta}</span>
                    <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
