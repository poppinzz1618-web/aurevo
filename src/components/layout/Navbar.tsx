import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { AurevoLogo } from '../brand/AurevoLogo';
import { ButtonLink } from '../../design-system';

const NAV_ITEMS = [
  { label: 'Overview', to: '/' },
  { label: 'Customer Menu', to: '/menu' },
  { label: 'Architecture', to: '/architecture' },
  { label: 'Design System', to: '/design-system' },
  { label: 'Super Admin', to: '/admin/login' },
] as const;

/**
 * Primary Top Navigation Bar
 *
 * Strictly enforces the 3-zone single-row contract:
 * Zone 1: Authoritative AUREVO horizontal brand mark
 * Zone 2: Five concise single-line text links
 * Zone 3: Single primary action button
 */
export function Navbar() {
  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isRouteActive = (to: string) => {
    if (to === '/') return pathname === '/';
    return pathname === to || pathname.startsWith(`${to}/`);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm print:hidden">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-5 sm:px-8">
        {/* Zone 1: Clean single-line brand lockup */}
        <Link
          to="/"
          onClick={() => setMobileMenuOpen(false)}
          className="inline-flex items-center shrink-0 rounded-md py-1 focus-visible:outline-2 focus-visible:outline-[#00A58C]"
          aria-label="AUREVO Home"
        >
          <AurevoLogo variant="horizontal" size="md" />
        </Link>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden lg:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const active = isRouteActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 ${
                  active
                    ? 'text-[#071D35] after:absolute after:inset-x-0 after:-bottom-[19px] after:h-[2px] after:bg-[#00A58C]'
                    : 'text-[#3D5268] hover:text-[#071D35]'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA + mobile drawer trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <ButtonLink
            to="/owner/login"
            variant="primary"
            size="sm"
            className="hidden sm:inline-flex"
          >
            Owner Portal
          </ButtonLink>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#071D35] transition-colors hover:bg-[#F7F9FB] lg:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Responsive mobile drawer */}
      {mobileMenuOpen && (
        <div
          id="mobile-navigation-drawer"
          className="border-t border-[#E2E8F0] bg-white px-5 py-4 lg:hidden"
        >
          <nav aria-label="Mobile Navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isRouteActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-h-[44px] items-center justify-between rounded-lg px-3 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#ECF8F5] text-[#071D35]'
                      : 'text-[#3D5268] hover:bg-[#F7F9FB] hover:text-[#071D35]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <span className="text-xs font-medium text-[#007E6B]">Current</span>
                  )}
                </Link>
              );
            })}
            <div className="mt-3 border-t border-[#E2E8F0] pt-3">
              <ButtonLink
                to="/owner/login"
                variant="primary"
                size="md"
                fullWidth
                onClick={() => setMobileMenuOpen(false)}
              >
                Owner Portal
              </ButtonLink>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
