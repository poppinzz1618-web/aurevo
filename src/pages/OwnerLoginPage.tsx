import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  Lock,
  LogOut,
} from 'lucide-react';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import { OwnerOrdersManager } from '../components/owner/OwnerOrdersManager';
import { TableQrManager } from '../components/qr/TableQrManager';
import { Button, Surface, TextInput } from '../design-system';
import {
  getFirebaseConfigStatus,
  requestPasswordReset,
  signInWithRole,
  signOutSession,
  subscribeToAuthSession,
  type AuthSession,
} from '../lib/firebase';

const OWNER_MODULES = [
  {
    name: 'Restaurant Profile & Branding',
    scope: 'Manage identity, opening hours, currency, and menu publication state.',
  },
  {
    name: 'Categories & Menu Catalogue',
    scope: 'Organize dishes, upload food imagery, update prices, and toggle availability.',
  },
  {
    name: 'Table QR Code Generation',
    scope: 'Generate unique per-table QR links mapped to /menu/{restaurantSlug}.',
  },
  {
    name: 'Live Orders & Sales Reports',
    scope: 'Track incoming table orders and inspect strictly isolated tenant revenue.',
  },
];

export function OwnerLoginPage() {
  const navigate = useNavigate();
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<{
    tone: 'error' | 'info' | 'success';
    title: string;
    detail: string;
  } | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'orders' | 'tables'>('orders');

  const firebaseStatus = getFirebaseConfigStatus();

  useEffect(() => {
    return subscribeToAuthSession((nextSession) => {
      if (
        nextSession &&
        nextSession.role === 'restaurant_owner' &&
        nextSession.restaurantId
      ) {
        setSession(nextSession);
        navigate('/owner/dashboard', { replace: true });
      } else {
        setSession(null);
      }
      setAuthReady(true);
    });
  }, [navigate]);

  async function handleSignOut() {
    await signOutSession();
    setSession(null);
    setAuthFeedback(null);
  }

  function validateForm(): boolean {
    const errors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Enter a valid restaurant account email address.';
    }
    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthFeedback(null);
    if (!validateForm()) return;

    setSubmitting(true);
    const result = await signInWithRole(email, password, 'restaurant_owner');
    setSubmitting(false);

    if (!result.ok) {
      setAuthFeedback({
        tone: result.error.code === 'FIREBASE_NOT_CONFIGURED' ? 'info' : 'error',
        title:
          result.error.code === 'FIREBASE_NOT_CONFIGURED'
            ? 'Firebase Authentication Not Connected Yet'
            : 'Unable to Sign In',
        detail: result.error.message,
      });
      return;
    }

    setSession(result.data);
    navigate('/owner/dashboard', { replace: true });
    setAuthFeedback({
      tone: 'success',
      title: 'Authenticated as Restaurant Owner',
      detail: `Verified tenant claim for restaurant ${result.data.restaurantId ?? 'unassigned'}.`,
    });
  }

  async function handleResetPassword() {
    setAuthFeedback(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFieldErrors((prev) => ({
        ...prev,
        email: 'Enter your restaurant account email first to request a reset link.',
      }));
      return;
    }

    setSubmitting(true);
    const result = await requestPasswordReset(trimmedEmail);
    setSubmitting(false);

    if (!result.ok) {
      setAuthFeedback({
        tone: result.error.code === 'FIREBASE_NOT_CONFIGURED' ? 'info' : 'error',
        title:
          result.error.code === 'FIREBASE_NOT_CONFIGURED'
            ? 'Firebase Configuration Required'
            : 'Password Reset Failed',
        detail: result.error.message,
      });
      return;
    }

    setAuthFeedback({
      tone: 'success',
      title: 'Password Reset Sent',
      detail: `If an account exists for ${result.data.sentTo}, a reset email has been dispatched.`,
    });
  }

  if (!authReady || session) {
    return (
      <section className="min-h-[60vh] bg-[#F7F9FB] px-5 py-16">
        <div className="mx-auto max-w-xl rounded-xl border border-[#E2E8F0] bg-white p-6 text-center shadow-sm">
          <p className="font-semibold text-[#071D35]">{session ? 'Opening your restaurant workspace…' : 'Checking your secure sign-in session…'}</p>
          <p className="mt-2 text-sm text-[#617488]">You only need to sign in again after you sign out or your session expires.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="bg-[#F7F9FB] py-12 sm:py-16 lg:py-20">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          {/* Left: Official Owner Authentication Surface */}
          <Surface tone="white" padding="lg" className="lg:col-span-6">
            <div className="space-y-6">
              <div className="flex flex-col items-start gap-4 border-b border-[#E2E8F0] pb-6">
                <AurevoLogo variant="full" size="sm" />
                <div>
                  <p className="text-xs font-medium text-[#007E6B]">
                    Interface 02 · Restaurant Owner Portal
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-semibold text-[#071D35]">
                    Sign in to your restaurant workspace
                  </h1>
                  <p className="mt-1 text-sm text-[#3D5268]">
                    Access your isolated menu catalogue, QR codes, live orders, and sales
                    reports.
                  </p>
                </div>
              </div>

              {!firebaseStatus.isConfigured && (
                <div
                  role="status"
                  className="rounded-lg border border-[#E2E8F0] bg-[#F7F9FB] p-4"
                >
                  <div className="flex items-start gap-3">
                    <Info
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#007E6B]"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 text-xs leading-relaxed text-[#3D5268]">
                      <p className="font-semibold text-[#071D35]">
                        Milestone 1 Authentication Boundary
                      </p>
                      <p>
                        Firebase Auth is wired cleanly via modular SDK services, with zero
                        simulated login bypasses. Add your{' '}
                        <code className="font-mono text-[#071D35]">VITE_FIREBASE_*</code>{' '}
                        keys to <code className="font-mono text-[#071D35]">.env.local</code>{' '}
                        to enable live restaurant sign-in.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {authFeedback && (
                <div
                  role="alert"
                  className={`rounded-lg border p-4 text-sm ${
                    authFeedback.tone === 'error'
                      ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#7F1D1D]'
                      : authFeedback.tone === 'success'
                        ? 'border-[#86EFAC] bg-[#F0FDF4] text-[#14532D]'
                        : 'border-[#CBD5E1] bg-[#F7F9FB] text-[#071D35]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {authFeedback.tone === 'success' ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                    ) : authFeedback.tone === 'error' ? (
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                    ) : (
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#007E6B]" aria-hidden="true" />
                    )}
                    <div className="space-y-1">
                      <p className="font-semibold">{authFeedback.title}</p>
                      <p className="text-xs leading-relaxed opacity-90">
                        {authFeedback.detail}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <TextInput
                  id="owner-email"
                  type="email"
                  autoComplete="email"
                  label="Work Email"
                  placeholder="owner@restaurant.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  error={fieldErrors.email}
                />

                <TextInput
                  id="owner-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  label="Password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  error={fieldErrors.password}
                  trailingAction={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#617488] hover:text-[#071D35] cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  }
                />

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={handleResetPassword}
                    disabled={submitting}
                    className="text-xs font-medium text-[#007E6B] hover:text-[#071D35] transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#617488]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tenant-isolated auth</span>
                  </span>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                >
                  {submitting ? 'Verifying Credentials...' : 'Sign In to Owner Portal'}
                </Button>
              </form>

              {session && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
                  <span className="text-xs text-[#3D5268] font-mono">
                    UID: {session.uid} · Tenant: {session.restaurantId ?? 'pending'}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSignOut()}
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign Out</span>
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-5 text-xs text-[#617488]">
                <Link to="/menu" className="hover:text-[#071D35] transition-colors">
                  Customer Menu Entry
                </Link>
                <Link to="/admin/login" className="hover:text-[#071D35] transition-colors">
                  AUREVO Super Admin Login →
                </Link>
              </div>
            </div>
          </Surface>

          {/* Right: Owner Tenant Isolation & Workspace Architecture */}
          <Surface tone="navy" padding="lg" className="flex flex-col justify-between gap-8 lg:col-span-6">
            <div className="space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#00A58C] tracking-wide">
                  Tenant Operations Architecture
                </p>
                <h2 className="font-display text-2xl font-semibold text-white tracking-tight [text-wrap:balance]">
                  Built for independent restaurants running at international standards.
                </h2>
                <p className="text-sm leading-relaxed text-[#CBD5E1]">
                  Every verified owner account is strictly bound to a single{' '}
                  <code className="font-mono text-xs text-white">restaurantId</code> custom
                  claim enforced directly in Cloud Firestore security rules.
                </p>
              </div>

              <dl className="divide-y divide-white/10 border-y border-white/10">
                {OWNER_MODULES.map((mod) => (
                  <div key={mod.name} className="py-4">
                    <dt className="font-display text-sm font-semibold text-white">
                      {mod.name}
                    </dt>
                    <dd className="mt-1 text-sm leading-relaxed text-[#CBD5E1]">
                      {mod.scope}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#94A3B8]">
              <span className="font-mono">
                Scope: restaurants/&#123;restaurantId&#125;/*
              </span>
              <Link
                to="/architecture"
                className="font-medium text-[#00A58C] hover:text-white transition-colors"
              >
                View security rules →
              </Link>
            </div>
          </Surface>
        </div>

        {session?.restaurantId && (
          <div className="mt-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Owner Workspace Sections"
                className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === 'orders'}
                  onClick={() => setWorkspaceTab('orders')}
                  className={`min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors cursor-pointer ${
                    workspaceTab === 'orders'
                      ? 'bg-[#071D35] text-white'
                      : 'text-[#3D5268] hover:text-[#071D35]'
                  }`}
                >
                  Live Orders
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceTab === 'tables'}
                  onClick={() => setWorkspaceTab('tables')}
                  className={`min-h-[40px] rounded-lg px-4 text-xs font-semibold transition-colors cursor-pointer ${
                    workspaceTab === 'tables'
                      ? 'bg-[#071D35] text-white'
                      : 'text-[#3D5268] hover:text-[#071D35]'
                  }`}
                >
                  Table &amp; QR Codes
                </button>
              </div>
            </div>

            {workspaceTab === 'orders' ? (
              <OwnerOrdersManager restaurantId={session.restaurantId} />
            ) : (
              <TableQrManager restaurantId={session.restaurantId} />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
