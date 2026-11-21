import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Navbar } from './Navbar';
import { Footer } from './Footer';

export interface PublicLayoutProps {
  children: ReactNode;
}

export function PublicLayout({ children }: PublicLayoutProps) {
  const { pathname } = useLocation();
  const isDedicatedCustomerMenu = /^\/menu\/[^/]+/.test(pathname);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  if (isDedicatedCustomerMenu) {
    return (
      <div className="min-h-dvh bg-[#F7F9FB] text-[#071D35]">{children}</div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-white text-[#071D35]">
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}
