import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { AUREVO_BRAND } from '../config/brand';
import { AurevoLogo } from '../components/brand/AurevoLogo';
import {
  AUREVO_COLOR_TOKENS,
  AUREVO_SPACING_SCALE,
  AUREVO_TYPOGRAPHY_TOKENS,
  Button,
  SectionHeader,
  Surface,
  TextInput,
} from '../design-system';

export function DesignSystemPage() {
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [sampleInput, setSampleInput] = useState('harbor-kitchen');
  const [showErrorPreview, setShowErrorPreview] = useState(false);

  async function handleCopyHex(hex: string) {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      window.setTimeout(() => {
        setCopiedHex((prev) => (prev === hex ? null : prev));
      }, 1500);
    } catch {
      setCopiedHex(hex);
    }
  }

  return (
    <div className="bg-white">
      <section className="border-b border-[#E2E8F0] bg-[#F7F9FB] py-12 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHeader
            kicker="AUREVO Design System · Milestone 1"
            title="Official brand identity, color tokens, and interface primitives."
            description="A disciplined light-first SaaS system anchored in Deep Navy (#071D35), Teal (#00A58C), and Pure White (#FFFFFF) across web, QR menu, and dashboard screens."
          />
        </div>
      </section>

      {/* Section 1: Authoritative Brand Component */}
      <section className="border-b border-[#E2E8F0] py-14 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8 space-y-8">
          <SectionHeader
            kicker="01. Brand Identity Component"
            title="Authoritative AUREVO logo variants and replaceable asset contract."
            description="Every surface imports AurevoLogo, referencing the single centralized configuration in src/config/brand.ts so future transparent PNG or vector SVG files drop in cleanly across the entire platform."
          />

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            <Surface tone="white" padding="md" className="flex flex-col justify-between gap-6">
              <div className="flex min-h-[124px] items-center justify-center rounded-lg bg-[#F7F9FB] p-4">
                <AurevoLogo variant="full" size="sm" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-sm font-semibold text-[#071D35]">
                  Full Lockup
                </p>
                <p className="font-mono text-xs text-[#617488]">
                  variant=&quot;full&quot; · Hero, login &amp; footer
                </p>
              </div>
            </Surface>

            <Surface tone="white" padding="md" className="flex flex-col justify-between gap-6">
              <div className="flex min-h-[124px] items-center justify-center rounded-lg bg-[#F7F9FB] p-4">
                <AurevoLogo variant="horizontal" size="md" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-sm font-semibold text-[#071D35]">
                  Horizontal Lockup
                </p>
                <p className="font-mono text-xs text-[#617488]">
                  variant=&quot;horizontal&quot; · Top navigation
                </p>
              </div>
            </Surface>

            <Surface tone="white" padding="md" className="flex flex-col justify-between gap-6">
              <div className="flex min-h-[124px] items-center justify-center rounded-lg bg-[#F7F9FB] p-4">
                <AurevoLogo variant="mark" size="lg" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-sm font-semibold text-[#071D35]">
                  Geometric A Mark
                </p>
                <p className="font-mono text-xs text-[#617488]">
                  variant=&quot;mark&quot; · Compact &amp; QR menus
                </p>
              </div>
            </Surface>

            <Surface tone="navy" padding="md" className="flex flex-col justify-between gap-6">
              <div className="flex min-h-[124px] items-center justify-center rounded-lg bg-[#0C2B4D] p-4">
                <AurevoLogo variant="horizontal" size="sm" surface="dark" />
              </div>
              <div className="space-y-1">
                <p className="font-display text-sm font-semibold text-white">
                  Dark Surface Plate
                </p>
                <p className="font-mono text-xs text-[#94A3B8]">
                  surface=&quot;dark&quot; · Contrast preserved
                </p>
              </div>
            </Surface>
          </div>

          <Surface tone="subtle" padding="md">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs">
              <span className="font-medium text-[#071D35]">
                Active Master Asset Path ({AUREVO_BRAND.tagline})
              </span>
              <code className="font-mono text-[#007E6B] break-all">
                {AUREVO_BRAND.assets.primaryLogoUrl}
              </code>
            </div>
          </Surface>
        </div>
      </section>

      {/* Section 2: Color Palette */}
      <section className="border-b border-[#E2E8F0] py-14 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8 space-y-8">
          <SectionHeader
            kicker="02. Color Palette"
            title="60-30-10 visual hierarchy with verified WCAG AA contrast."
            description="Click any color swatch below to copy its hex value. Small teal text automatically steps to #007E6B on white surfaces to satisfy WCAG AA 4.5:1 contrast."
          />

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {AUREVO_COLOR_TOKENS.map((swatch) => (
              <Surface key={swatch.hex} tone="white" padding="none" className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleCopyHex(swatch.hex)}
                  className={`flex h-24 w-full items-end justify-between p-4 text-left transition-opacity hover:opacity-95 cursor-pointer ${swatch.swatchClass} ${
                    swatch.darkText ? 'text-[#071D35]' : 'text-white'
                  }`}
                >
                  <span className="font-mono text-xs font-medium">{swatch.hex}</span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium">
                    {copiedHex === swatch.hex ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </span>
                </button>
                <div className="p-4 space-y-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-display text-sm font-semibold text-[#071D35]">
                      {swatch.name}
                    </p>
                    <span className="font-mono text-[11px] text-[#617488]">
                      {swatch.contrastNote}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#3D5268]">{swatch.role}</p>
                </div>
              </Surface>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Typography & Interactive Primitives */}
      <section className="py-14 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8 space-y-14">
          <div className="space-y-8">
            <SectionHeader
              kicker="03. Typography & Spacing"
              title="Plus Jakarta Sans display paired with DM Sans body and JetBrains Mono data."
            />

            <Surface tone="white" padding="none">
              <div className="divide-y divide-[#E2E8F0]">
                {AUREVO_TYPOGRAPHY_TOKENS.map((item) => (
                  <div
                    key={item.role}
                    className="grid gap-4 p-6 lg:grid-cols-12 lg:items-center"
                  >
                    <div className="space-y-1 lg:col-span-4">
                      <p className="font-display text-sm font-semibold text-[#071D35]">
                        {item.role}
                      </p>
                      <p className="font-mono text-xs text-[#617488]">
                        {item.family} · {item.weight}
                      </p>
                      <p className="font-mono text-xs text-[#617488]">{item.size}</p>
                    </div>
                    <div className="lg:col-span-8">
                      <p
                        className={
                          item.role === 'Display Headline'
                            ? 'font-display text-2xl font-bold tracking-tight text-[#071D35]'
                            : item.role === 'Section Heading'
                              ? 'font-display text-xl font-semibold tracking-tight text-[#071D35]'
                              : item.role === 'Data & Technical Paths'
                                ? 'font-mono text-xs text-[#007E6B] tabular-nums'
                                : 'text-[15px] leading-relaxed text-[#3D5268]'
                        }
                      >
                        {item.sample}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          </div>

          {/* Interactive Component Spec */}
          <div className="grid gap-8 lg:grid-cols-12">
            <Surface tone="white" padding="lg" className="space-y-6 lg:col-span-7">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h3 className="font-display text-lg font-semibold text-[#071D35]">
                  Core Interactive Controls
                </h3>
                <p className="mt-1 text-sm text-[#617488]">
                  Single-line button primitives and accessible validated inputs used across
                  all portals.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary">Primary Navy Action</Button>
                <Button variant="accent">Accessible Teal Action</Button>
                <Button variant="secondary">Secondary Outline</Button>
                <Button variant="ghost">Ghost Control</Button>
              </div>

              <div className="border-t border-[#E2E8F0] pt-5 space-y-4">
                <TextInput
                  id="ds-sample-slug"
                  label="Interactive Input Preview"
                  value={sampleInput}
                  onChange={(e) => setSampleInput(e.target.value)}
                  hint="Focus ring uses official AUREVO Teal (#00A58C)."
                  error={
                    showErrorPreview
                      ? 'Validation messages always pair an explicit icon with descriptive text.'
                      : undefined
                  }
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowErrorPreview((prev) => !prev)}
                >
                  {showErrorPreview ? 'Clear Error State' : 'Preview Validation Error State'}
                </Button>
              </div>
            </Surface>

            <Surface tone="subtle" padding="lg" className="space-y-5 lg:col-span-5">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h3 className="font-display text-lg font-semibold text-[#071D35]">
                  Spatial Scale
                </h3>
                <p className="mt-1 text-sm text-[#617488]">
                  Outer container padding always equals or exceeds child spacing.
                </p>
              </div>

              <dl className="divide-y divide-[#E2E8F0]">
                {AUREVO_SPACING_SCALE.map((step) => (
                  <div
                    key={step.token}
                    className="flex items-baseline justify-between gap-4 py-3 text-sm"
                  >
                    <dt className="font-mono text-xs font-medium text-[#071D35] tabular-nums">
                      {step.token} ({step.px})
                    </dt>
                    <dd className="text-right text-xs text-[#617488]">{step.usage}</dd>
                  </div>
                ))}
              </dl>
            </Surface>
          </div>
        </div>
      </section>
    </div>
  );
}
