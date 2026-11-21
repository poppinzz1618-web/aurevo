import { Link } from 'react-router-dom';
import { AUREVO_BRAND } from '../../config/brand';
import { AurevoLogo } from '../brand/AurevoLogo';

const FOOTER_COLUMNS = [
  {
    heading: 'Entry Portals',
    links: [
      { label: 'Customer Digital Menu', to: '/menu' },
      { label: 'Restaurant Owner Portal', to: '/owner/login' },
      { label: 'AUREVO Super Admin', to: '/admin/login' },
    ],
  },
  {
    heading: 'Platform Foundation',
    links: [
      { label: 'Platform Overview', to: '/' },
      { label: 'Firebase Architecture', to: '/architecture' },
      { label: 'Design System & Brand', to: '/design-system' },
    ],
  },
  {
    heading: 'Tenant Capabilities',
    links: [
      { label: 'Isolated Tenant Menus', to: '/menu' },
      { label: 'Owner Operations Entry', to: '/owner/login' },
      { label: 'Multi-Tenant Security Model', to: '/architecture' },
    ],
  },
] as const;

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-[#E2E8F0] bg-[#F7F9FB] print:hidden">
      <div className="mx-auto max-w-[1200px] px-5 py-14 sm:px-8 sm:py-16">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-8">
          <div className="space-y-4 lg:col-span-5">
            <Link
              to="/"
              className="inline-block rounded-md focus-visible:outline-2 focus-visible:outline-[#00A58C]"
              aria-label={AUREVO_BRAND.name}
            >
              <AurevoLogo variant="full" size="sm" />
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-[#3D5268]">
              Multi-tenant restaurant technology infrastructure unifying digital QR menus,
              independent restaurant dashboards, and centralized SaaS governance.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading} className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-[#071D35]">
                  {col.heading}
                </h3>
                <ul className="space-y-2.5">
                  {col.links.map((item) => (
                    <li key={item.label}>
                      <Link
                        to={item.to}
                        className="text-sm text-[#3D5268] transition-colors hover:text-[#071D35]"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-[#E2E8F0] pt-6 text-xs text-[#617488] sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} {AUREVO_BRAND.name}. {AUREVO_BRAND.tagline}
          </p>
          <p className="flex items-center gap-2">
            <span>Multi-Tenant SaaS Architecture</span>
            <span aria-hidden="true">·</span>
            <span>React + TypeScript + Firebase Ready</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
