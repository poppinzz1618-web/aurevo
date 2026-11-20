import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import { Button, Surface, TextInput } from '../design-system';
import {
  getFirebaseConfigStatus,
  signInWithRole,
  type AuthSession,
} from '../lib/firebase';

const ADMIN_GOVERNANCE_AREAS = [
  {
    title: 'Restaurant Approval & Directory',
    detail: 'Review newly registered tenants, assign unique URL slugs, and manage active or suspended status.',
  },
  {
    title: 'Subscription & Plan Lifecycle',
    detail: 'Configure Starter, Growth, and Enterprise SaaS entitlements per restaurant tenant.',
  },
  {
    title: 'Platform Revenue Analytics',
    detail: 'Track aggregated SaaS subscription performance across regions and currencies.',
  },
  {
    title: 'Global Settings & Support Queue',
    detail: 'Maintain onboarding policies, default currencies, and restaurant support tickets.',
  },
];

export function SuperAdminLoginPage() {
  const navigate = useNavigate();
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

  const firebaseStatus = getFirebaseConfigStatus();

  function validateForm(): boolean {
    const errors: { email?: string; password?: string } = {};
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      errors.email = 'Enter a valid AUREVO administrator email address.';
    }
    if (password.length < 8) {
      errors.password = 'Administrator password must be at least 8 characters.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthFeedback(null);
    if (!validateForm()) return;

    setSubmitting(true);
    const result = await signInWithRole(email, password, 'super_admin');
    setSubmitting(false);

    if (!result.ok) {
      setAuthFeedback({
        tone: result.error.code === 'FIREBASE_NOT_CONFIGURED' ? 'info' : 'error',
        title:
          result.error.code === 'FIREBASE_NOT_CONFIGURED'
            ? 'Firebase Authentication Not Configured'
            : 'Super Admin Verification Failed',
        detail: result.error.message,
      });
      return;
    }

    setSession(result.data);
    setAuthFeedback({
      tone: 'success',
      title: 'Super Admin Session Verified',
      detail: 'Server-minted super_admin custom claim confirmed. Opening the governance console…',
    });
    navigate('/admin/dashboard', { replace: true });
  }

  return (
    <section className="bg-white py-12 sm:py-16 lg:py-20">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="grid items-start gap-10 lg:grid-cols-12">
          {/* Left: Restricted Super Admin Sign-In */}
          <Surface tone="white" padding="lg" className="lg:col-span-6">
            <div className="space-y-6">
              <div className="flex flex-col items-start gap-4 border-b border-[#E2E8F0] pb-6">
                <AurevoLogo variant="full" size="sm" />
                <div>
                  <p className="text-xs font-medium text-[#007E6B]">
                    Interface 03 · AUREVO Super Admin
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-semibold text-[#071D35]">
                    Platform governance sign in
                  </h1>
                  <p className="mt-1 text-sm text-[#3D5268]">
                    Restricted entry point for authorized AUREVO operators. Self-registration
                    is disabled; accounts require a server-minted{' '}
                    <code className="font-mono text-xs text-[#071D35]">super_admin</code>{' '}
                    claim.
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
                        Firebase Auth &amp; Admin SDK Setup Required
                      </p>
                      <p>
                        No demo admin credentials or mock bypasses exist in this codebase.
                        Configure Firebase Authentication in{' '}
                        <code className="font-mono text-[#071D35]">.env.local</code> and
                        assign the <code className="font-mono text-[#071D35]">super_admin</code>{' '}
                        custom claim via server-side Admin SDK.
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
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  label="Administrator Email"
                  placeholder="admin@aurevo.io"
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
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  label="Administrator Password"
                  placeholder="Enter administrator password"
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

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={submitting}
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {submitting ? 'Verifying Admin Claim...' : 'Authenticate Super Admin'}
                  </span>
                </Button>
              </form>

              {session && (
                <div className="border-t border-[#E2E8F0] pt-4 font-mono text-xs text-[#3D5268]">
                  Verified Super Admin UID: {session.uid}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-5 text-xs text-[#617488]">
                <Link to="/owner/login" className="hover:text-[#071D35] transition-colors">
                  ← Restaurant Owner Login
                </Link>
                <Link to="/architecture" className="hover:text-[#071D35] transition-colors">
                  Inspect RBAC Rules
                </Link>
              </div>
            </div>
          </Surface>

          {/* Right: Super Admin Governance Scope */}
          <div className="space-y-6 lg:col-span-6">
            <Surface tone="subtle" padding="lg">
              <div className="space-y-5">
                <div className="border-b border-[#E2E8F0] pb-4">
                  <p className="text-xs font-medium text-[#007E6B]">
                    Central Platform Control Plane
                  </p>
                  <h2 className="mt-1 font-display text-xl font-semibold text-[#071D35]">
                    Super Admin Governance Scope
                  </h2>
                </div>

                <dl className="divide-y divide-[#E2E8F0]">
                  {ADMIN_GOVERNANCE_AREAS.map((area) => (
                    <div key={area.title} className="py-4">
                      <dt className="font-display text-sm font-semibold text-[#071D35]">
                        {area.title}
                      </dt>
                      <dd className="mt-1 text-sm leading-relaxed text-[#3D5268]">
                        {area.detail}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Surface>

            <Surface tone="white" padding="md">
              <div className="space-y-2 text-xs leading-relaxed text-[#3D5268]">
                <p className="font-display text-sm font-semibold text-[#071D35]">
                  Security Claim Enforcement
                </p>
                <p>
                  In <code className="font-mono text-[#071D35]">firestore.rules</code>,
                  listing the root <code className="font-mono text-[#071D35]">restaurants</code>{' '}
                  collection, approving accounts, editing subscription entitlements, and
                  writing <code className="font-mono text-[#071D35]">platformSettings</code>{' '}
                  all require{' '}
                  <code className="font-mono text-[#007E6B]">
                    request.auth.token.role == &apos;super_admin&apos;
                  </code>
                  .
                </p>
              </div>
            </Surface>
          </div>
        </div>
      </div>
    </section>
  );
}
