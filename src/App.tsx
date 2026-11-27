import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PublicLayout } from './components/layout/PublicLayout';
import { LandingPage } from './pages/LandingPage';
import { CustomerMenuEntryPage } from './pages/CustomerMenuEntryPage';
import { OwnerLoginPage } from './pages/OwnerLoginPage';
import { OwnerRegistrationPage } from './pages/OwnerRegistrationPage';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage';
import { SuperAdminLoginPage } from './pages/SuperAdminLoginPage';
import { SuperAdminDashboardPage } from './pages/SuperAdminDashboardPage';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { ArchitecturePage } from './pages/ArchitecturePage';
import { NotFoundPage } from './pages/NotFoundPage';

export default function App() {
  return (
    <BrowserRouter>
      <PublicLayout>
        <Routes>
          <Route path="/" element={<LandingPage />} />

          {/* Interface 01: Public Customer Digital Menu Entry Points */}
          <Route path="/menu" element={<CustomerMenuEntryPage />} />
          <Route path="/menu/:restaurantSlug" element={<CustomerMenuEntryPage />} />

          {/* Interface 02: Restaurant Owner Portal Entry Points */}
          <Route path="/owner" element={<Navigate to="/owner/login" replace />} />
          <Route path="/owner/login" element={<OwnerLoginPage />} />
          <Route path="/owner/register" element={<OwnerRegistrationPage />} />
          <Route path="/owner/dashboard" element={<OwnerDashboardPage />} />

          {/* Interface 03: AUREVO Super Admin Entry Points */}
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/login" element={<SuperAdminLoginPage />} />
          <Route path="/admin/dashboard" element={<SuperAdminDashboardPage />} />

          {/* Milestone 1 Foundation Reference Pages */}
          <Route path="/design-system" element={<DesignSystemPage />} />
          <Route path="/architecture" element={<ArchitecturePage />} />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </PublicLayout>
    </BrowserRouter>
  );
}
