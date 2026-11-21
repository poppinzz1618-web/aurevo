import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export interface PWAInstallButtonProps {
  /** Compact variant blends smoothly into the #071D35 Deep Navy mobile app top bar */
  variant?: 'navy-bar' | 'light';
}

/**
 * Optional, non-blocking Add to Home Screen control.
 * Never gates browsing after scanning a QR code; suppresses itself when
 * already running in standalone mode.
 */
export function PWAInstallButton({
  variant = 'navy-bar',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClass =
    variant === 'navy-bar'
      ? 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15 whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#071D35] transition-colors hover:bg-[#F7F9FB] whitespace-nowrap shrink-0 cursor-pointer';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={buttonClass}
      >
        <Download className="h-3.5 w-3.5 text-[#00A58C]" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={buttonClass}
        >
          <Share className="h-3.5 w-3.5 text-[#00A58C]" aria-hidden="true" />
          <span>Add App</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#071D35]/60 p-4 backdrop-blur-[2px] sm:items-center"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-6 text-[#071D35] shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#007E6B]">
                    Optional Quick Access
                  </p>
                  <h3
                    id="ios-install-title"
                    className="mt-1 font-display text-lg font-semibold text-[#071D35]"
                  >
                    Add Menu App to Home Screen
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close installation guide"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#617488] hover:bg-[#F7F9FB] hover:text-[#071D35] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#3D5268]">
                <li>
                  1. Tap the <strong>Share</strong> icon in your Safari toolbar.
                </li>
                <li>
                  2. Scroll down and select{' '}
                  <strong>Add to Home Screen</strong>.
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#071D35] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0C2B4D] cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
