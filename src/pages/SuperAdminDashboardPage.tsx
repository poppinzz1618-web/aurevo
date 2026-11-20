import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, Building2, CreditCard, LifeBuoy, LogOut, Settings2,
  ShieldCheck, Store, Users, UtensilsCrossed, Wallet,
} from 'lucide-react';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import { signOutSession, subscribeToAuthSession, type AuthSession } from '../lib/firebase';

const modules = [
  { title: 'Restaurant Directory', detail: 'Review restaurant tenants, assign URL slugs, and manage account status.', icon: Store, status: 'Foundation ready' },
  { title: 'Restaurant Approvals', detail: 'Review onboarding submissions and approve eligible restaurant accounts.', icon: Building2, status: 'Awaiting tenant workflow' },
  { title: 'Subscriptions & Plans', detail: 'Configure Starter, Growth, and Enterprise plan entitlements.', icon: CreditCard, status: 'Awaiting billing setup' },
  { title: 'Platform Analytics', detail: 'Monitor platform adoption, subscriptions, and revenue performance.', icon: Activity, status: 'Awaiting live data' },
  { title: 'Support Queue', detail: 'Review restaurant support requests and operational escalations.', icon: LifeBuoy, status: 'Awaiting ticket workflow' },
  { title: 'Global Settings', detail: 'Manage platform-wide defaults, policies, and configuration.', icon: Settings2, status: 'Foundation ready' },
];

export function SuperAdminDashboardPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    return subscribeToAuthSession((nextSession) => {
      if (!nextSession || nextSession.role !== 'super_admin') {
        setSession(null);
        setChecking(false);
        navigate('/admin/login', { replace: true });
        return;
      }
      setSession(nextSession);
      setChecking(false);
    });
  }, [navigate]);

  async function handleSignOut() {
    await signOutSession();
    navigate('/admin/login', { replace: true });
  }

  if (checking || !session) {
    return (
      <section className="min-h-[65vh] bg-[#F5F8FA] px-5 py-16">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-[#007E6B]" />
          <h1 className="mt-4 text-xl font-semibold text-[#071D35]">Verifying administrator access</h1>
          <p className="mt-2 text-sm text-[#617488]">Checking the Firebase session and server-assigned role.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="min-h-screen bg-[#F5F8FA]">
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-8 lg:py-10">
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex items-center gap-4">
            <AurevoLogo variant="full" size="sm" />
            <div className="hidden border-l border-[#E2E8F0] pl-4 sm:block">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#007E6B]">Central Control Plane</p>
              <p className="text-sm font-semibold text-[#071D35]">Super Admin Console</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-[#071D35]">{session.email ?? 'Administrator'}</p>
              <p className="text-xs text-[#007E6B]">Verified Super Admin</p>
            </div>
            <button onClick={handleSignOut} className="inline-flex items-center gap-2 rounded-lg border border-[#D7E0E8] px-3 py-2 text-sm font-semibold text-[#071D35] hover:bg-[#F5F8FA]">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </header>

        <div className="mt-8 grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)]">
          <aside className="h-fit rounded-2xl bg-[#071D35] p-5 text-white">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#71D9C7]">Navigation</p>
            <nav className="mt-4 space-y-1">
              <a href="#overview" className="flex items-center gap-3 rounded-lg bg-white/10 px-3 py-3 text-sm font-medium"><Activity className="h-4 w-4" /> Overview</a>
              <a href="#restaurants" className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-white/80 hover:bg-white/10"><UtensilsCrossed className="h-4 w-4" /> Restaurants</a>
              <a href="#subscriptions" className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-white/80 hover:bg-white/10"><Wallet className="h-4 w-4" /> Subscriptions</a>
              <a href="#support" className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-white/80 hover:bg-white/10"><LifeBuoy className="h-4 w-4" /> Support</a>
              <a href="#settings" className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-white/80 hover:bg-white/10"><Settings2 className="h-4 w-4" /> Settings</a>
            </nav>
            <div className="mt-8 rounded-xl border border-white/15 bg-white/5 p-4">
              <ShieldCheck className="h-5 w-5 text-[#71D9C7]" />
              <p className="mt-2 text-sm font-semibold">Access secured</p>
              <p className="mt-1 text-xs leading-relaxed text-white/65">Role is verified from the Firebase ID token. Client-side profile data is not used for authorization.</p>
            </div>
          </aside>

          <main id="overview" className="min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#007E6B]">Platform governance</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#071D35] sm:text-3xl">Welcome to AUREVO</h1>
                <p className="mt-2 text-sm text-[#617488]">Your central workspace for restaurant technology operations.</p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-[#A7E5D8] bg-[#EAFBF6] px-3 py-2 text-xs font-semibold text-[#007E6B]"><span className="h-2 w-2 rounded-full bg-[#00A58C]" /> Secure session active</span>
            </div>

            <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { label: 'Restaurant tenants', value: '—', note: 'Live directory not connected', icon: Store },
                { label: 'Pending approvals', value: '—', note: 'Approval workflow not connected', icon: Users },
                { label: 'Active subscriptions', value: '—', note: 'Billing data not connected', icon: CreditCard },
                { label: 'Platform revenue', value: '—', note: 'Analytics data not connected', icon: Wallet },
              ].map((item) => (
                <article key={item.label} className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium text-[#617488]">{item.label}</p>
                    <item.icon className="h-5 w-5 text-[#007E6B]" />
                  </div>
                  <p className="mt-4 text-3xl font-bold text-[#071D35]">{item.value}</p>
                  <p className="mt-1 text-xs text-[#8A9AAA]">{item.note}</p>
                </article>
              ))}
            </div>

            <div className="mt-9 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#071D35]">Platform modules</h2>
                <p className="mt-1 text-sm text-[#617488]">Core governance areas and their current integration state.</p>
              </div>
              <span className="hidden rounded-lg bg-white px-3 py-2 text-xs text-[#617488] sm:inline-flex">Milestone 1 · Admin foundation</span>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {modules.map((module) => (
                <article id={module.title === 'Restaurant Directory' ? 'restaurants' : module.title === 'Subscriptions & Plans' ? 'subscriptions' : module.title === 'Support Queue' ? 'support' : module.title === 'Global Settings' ? 'settings' : undefined} key={module.title} className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EAFBF6] text-[#007E6B]"><module.icon className="h-5 w-5" /></div>
                  <h3 className="mt-4 font-semibold text-[#071D35]">{module.title}</h3>
                  <p className="mt-2 min-h-12 text-sm leading-relaxed text-[#617488]">{module.detail}</p>
                  <div className="mt-4 border-t border-[#EEF2F5] pt-3">
                    <span className="text-xs font-semibold text-[#007E6B]">{module.status}</span>
                  </div>
                </article>
              ))}
            </div>
            <p className="mt-6 rounded-xl border border-[#D8E5ED] bg-white p-4 text-xs leading-relaxed text-[#617488]">
              Data integrity note: metrics are intentionally shown as unavailable until their Firestore collections and workflows are connected. No sample tenant counts or revenue figures are fabricated.
            </p>
          </main>
        </div>
      </div>
    </section>
  );
}
