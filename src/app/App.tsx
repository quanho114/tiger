import { useEffect, useLayoutEffect, Suspense, lazy } from 'react';
import type { FC } from 'react';
import { adminSession, isAdminPath } from '@/shared/lib/supabase';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { MobileBottomNav } from '@/app/layout/MobileBottomNav';
import { Header } from '@/app/layout/Header';
import { CustomerDisplay } from '@/app/layout/CustomerDisplay';
import { Footer } from '@/app/layout/Footer';
import { CartDrawer } from '@/features/ordering/checkout/CartDrawer';
import { StickyCartBar } from '@/features/cart/components/StickyCartBar';
import { ContactHub } from '@/features/concierge/components/ContactHub';
import { useCart } from '@/features/cart';
import { AuthProvider } from '@/features/auth';
import { CustomerProviders } from '@/app/providers';
import { HomePage } from '@/features/restaurant/HomePage';
import { MenuPage } from '@/features/catalog/MenuPage';
import { ReservationPage } from '@/features/reservations/ReservationPage';
import { LocationPage } from '@/features/restaurant/LocationPage';
import { TableResolvePage } from '@/features/table-session';
import { LoginPage, AuthCallbackPage } from '@/features/auth';
import { AdminLoading } from '@/features/admin/components/AdminLoading';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';

// Protected Customer Account Routes (lazy loaded for bundle efficiency)
import { CustomerRouteGuard } from '@/features/account/CustomerRouteGuard';
const AccountLayout = lazy(() => import('@/features/account/AccountLayout').then((m) => ({ default: m.AccountLayout })));
const AccountOverviewPage = lazy(() => import('@/features/account/AccountOverviewPage').then((m) => ({ default: m.AccountOverviewPage })));
const AccountOrdersPage = lazy(() => import('@/features/account/AccountOrdersPage').then((m) => ({ default: m.AccountOrdersPage })));
const AccountReservationsPage = lazy(() => import('@/features/account/AccountReservationsPage').then((m) => ({ default: m.AccountReservationsPage })));
const AccountAddressesPage = lazy(() => import('@/features/account/AccountAddressesPage').then((m) => ({ default: m.AccountAddressesPage })));
const AccountFavoritesPage = lazy(() => import('@/features/account/AccountFavoritesPage').then((m) => ({ default: m.AccountFavoritesPage })));
const AccountProfilePage = lazy(() => import('@/features/account/AccountProfilePage').then((m) => ({ default: m.AccountProfilePage })));

// Protected Admin Routes (lazy loaded for bundle efficiency)
import { AdminRouteGuard } from '@/features/admin/auth/AdminRouteGuard';
const AdminLoginPage = lazy(() => import('@/features/admin/auth/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage })));
const AdminLayout = lazy(() => import('@/features/admin/layout/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const AdminDashboardPage = lazy(() => import('@/features/admin/dashboard/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const AdminOrdersPage = lazy(() => import('@/features/admin/orders/AdminOrdersPage').then((m) => ({ default: m.AdminOrdersPage })));
const AdminTablesPage = lazy(() => import('@/features/admin/tables/AdminTablesPage').then((m) => ({ default: m.AdminTablesPage })));
const AdminReservationsPage = lazy(() => import('@/features/admin/reservations/AdminReservationsPage').then((m) => ({ default: m.AdminReservationsPage })));
const AdminInvoicesPage = lazy(() => import('@/features/admin/invoices/AdminInvoicesPage').then((m) => ({ default: m.AdminInvoicesPage })));
const AdminMenuPage = lazy(() => import('@/features/admin/menu/AdminMenuPage').then((m) => ({ default: m.AdminMenuPage })));
const AdminMenuIntelligencePage = lazy(() => import('@/features/admin/menu-intelligence/MenuIntelligencePage').then((m) => ({ default: m.AdminMenuIntelligencePage })));
const AdminReportsPage = lazy(() => import('@/features/admin/reports/AdminReportsPage').then((m) => ({ default: m.AdminReportsPage })));
const AdminAccountsPage = lazy(() => import('@/features/admin/accounts/AdminAccountsPage').then((m) => ({ default: m.AdminAccountsPage })));
const AdminSettingsPage = lazy(() => import('@/features/admin/settings/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })));

const RouteFallback: FC = () => (
  <AdminLoading variant="screen" label="Đang tải trang quản trị..." />
);

/** Reset before paint; instant avoids inheriting the global smooth-scroll rule. */
const ScrollToTop: FC = () => {
  const { pathname, search } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, search]);
  return null;
};

const PublicShell: FC = () => {
  const navigate = useNavigate();
  const { cartItems, add, updateQty, remove, clear, isCartOpen, setCartOpen } = useCart();
  const { key: navigationKey, pathname } = useLocation();
  const isCartScreen = pathname === '/cart';
  const isMenuScreen = /^\/(menu|thuc-don)\/*$/.test(pathname);
  const isAccountScreen = pathname === '/account' || pathname.startsWith('/account/');
  const isLoginScreen = pathname === '/login';
  const isReservationScreen = /^\/reservations?\/*$/i.test(pathname);
  const isMobileScreen = isMenuScreen || isAccountScreen || isLoginScreen;
  const showBottomNav = !pathname.startsWith('/auth/');
  const screenTitle = isMenuScreen ? 'Thực đơn' : isLoginScreen ? 'Đăng nhập' : 'Tài khoản';
  const isAuthPage = /^\/(login|auth\/callback)\/*$/i.test(pathname);

  // The shell persists across routes, but its cart overlay must not persist across navigation.
  useEffect(() => {
    setCartOpen(false);
  }, [navigationKey, setCartOpen]);

  return (
    <div className={`${showBottomNav ? 'pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0' : ''} min-h-screen bg-[#fbf9f6] text-[#000000] font-body selection:bg-[#ffc400] selection:text-[#234386] relative`}>
      <div className={isMobileScreen || isCartScreen || isReservationScreen ? 'hidden md:block' : undefined}><Header /></div>
      {isMobileScreen && (
        <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center border-b border-[#234386]/8 bg-[#fffdf9]/95 px-5 backdrop-blur-md md:hidden">
          <span className={isMenuScreen
            ? "font-['Fraunces',serif] text-[25px] font-bold leading-tight tracking-[-0.035em] text-[#294936]"
            : 'text-xl font-semibold tracking-tight text-[#234386]'}>{screenTitle}</span>
        </header>
      )}

      <main>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/cart" element={<CartDrawer presentation="page" isOpen onClose={() => navigate('/menu')} cartItems={cartItems} onUpdateQuantity={updateQty} onRemoveItem={remove} onRestoreItem={item => add(item.dish, item.note, item.quantity)} onClearCart={clear} />} />
            <Route path="/menu" element={<MenuPage />} />
            <Route path="/thuc-don" element={<MenuPage />} />
            <Route path="/table/:token" element={<TableResolvePage />} />
            <Route path="/reservation" element={<ReservationPage />} />
            <Route path="/reservations" element={<ReservationPage />} />
            <Route path="/location" element={<LocationPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/auth/callback" element={<AuthCallbackPage />} />
            {/* Protected Customer Account Routes */}
            <Route
              path="/account"
              element={
                <CustomerRouteGuard>
                  <Suspense fallback={<RouteFallback />}>
                    <AccountLayout />
                  </Suspense>
                </CustomerRouteGuard>
              }
            >
              <Route index element={<AccountOverviewPage />} />
              <Route path="orders" element={<AccountOrdersPage />} />
              <Route path="reservations" element={<AccountReservationsPage />} />
              <Route path="addresses" element={<AccountAddressesPage />} />
              <Route path="favorites" element={<AccountFavoritesPage />} />
              <Route path="profile" element={<Suspense fallback={<RouteFallback />}><AccountProfilePage /></Suspense>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
      </main>

      {!isAuthPage && !isReservationScreen && !/^\/location\/*$/.test(pathname) && <div className={isMobileScreen || isCartScreen ? 'hidden md:block' : undefined}><Footer compact={pathname === '/'} /></div>}

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setCartOpen(false)}
        cartItems={cartItems}
        onUpdateQuantity={updateQty}
        onRemoveItem={remove} onRestoreItem={item => add(item.dish, item.note, item.quantity)}
        onClearCart={clear}
      />

      {showBottomNav && <MobileBottomNav />}
      {!isAuthPage && !isCartScreen && (
        <>
          <div className="hidden md:block"><StickyCartBar /></div>
          {/* The booking page has its own tiger and a bottom action, so only the closed chat launcher steps aside. */}
          <div className={`max-md:[&>aside]:bottom-[calc(5rem+env(safe-area-inset-bottom))] ${isReservationScreen ? '[&_button[aria-label="Mở_Tiger_Concierge"]]:hidden' : ''}`}>
            <ContactHub />
          </div>
        </>
      )}
    </div>
  );
};

const AppRoutes: FC = () => {
  const { pathname } = useLocation();
  const switchArea = isAdminPath(pathname) !== adminSession;
  useLayoutEffect(() => {
    if (switchArea) window.location.reload();
  }, [switchArea]);
  if (switchArea) return null;

  return (
    <>
      <ScrollToTop />
      <Routes>
        {/* Admin Login Route (No Public Shell, No Guard) */}
        <Route
          path="/admin/login"
          element={
            <ErrorBoundary fallbackTitle="Lỗi trang Đăng nhập Quản trị">
              <Suspense fallback={<RouteFallback />}>
                <AdminLoginPage />
              </Suspense>
            </ErrorBoundary>
          }
        />

        {/* Protected Admin Routes (Isolated Layout, No Public Shell) */}
        <Route
          path="/admin"
          element={
            <ErrorBoundary fallbackTitle="Lỗi Hệ thống Quản trị">
              <AdminRouteGuard>
                <Suspense fallback={<RouteFallback />}>
                  <AdminLayout />
                </Suspense>
              </AdminRouteGuard>
            </ErrorBoundary>
          }
        >
          <Route index element={<AdminDashboardPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="reservations" element={<AdminReservationsPage />} />
          <Route path="tables" element={<AdminTablesPage />} />
          <Route path="invoices" element={<AdminInvoicesPage />} />
          <Route path="menu" element={<AdminMenuPage />} />
          <Route path="menu-intelligence" element={<AdminMenuIntelligencePage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="accounts" element={<AdminAccountsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
        </Route>

        <Route path="/admin/*" element={<Navigate to="/admin" replace />} />

        {/* Public Customer Shell & Routes */}
        <Route path="/*" element={<CustomerProviders><PublicShell /></CustomerProviders>} />
      </Routes>
    </>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <CustomerDisplay>
        <AuthProvider area={adminSession ? 'admin' : 'customer'}>
          <AppRoutes />
        </AuthProvider>
      </CustomerDisplay>
    </BrowserRouter>
  );
}
