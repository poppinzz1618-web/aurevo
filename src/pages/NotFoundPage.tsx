import { AurevoLogo } from '../components/brand/AurevoLogo';
import { ButtonLink } from '../design-system';

export function NotFoundPage() {
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className="mx-auto flex max-w-xl flex-col items-center px-5 text-center sm:px-8">
        <AurevoLogo variant="mark" size="lg" />
        <p className="mt-6 font-mono text-xs font-medium text-[#007E6B]">404 · Route Not Found</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#071D35]">
          This page does not exist on AUREVO.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#3D5268]">
          The requested route may have moved or requires a valid restaurant menu slug.
          Return to the platform overview or choose an entry portal below.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <ButtonLink to="/" variant="primary" size="md">
            Return Home
          </ButtonLink>
          <ButtonLink to="/menu" variant="secondary" size="md">
            Customer Menu Entry
          </ButtonLink>
          <ButtonLink to="/owner/login" variant="secondary" size="md">
            Owner Portal
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
