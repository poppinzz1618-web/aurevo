import { HeroSection } from '../components/landing/HeroSection';
import { InterfacesBentoSection } from '../components/landing/InterfacesBentoSection';
import { ArchitectureSection } from '../components/landing/ArchitectureSection';
import { BrandAndPortalsSection } from '../components/landing/BrandAndPortalsSection';

export function LandingPage() {
  return (
    <>
      <HeroSection />
      <InterfacesBentoSection />
      <ArchitectureSection />
      <BrandAndPortalsSection />
    </>
  );
}
