import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useGet } from './lib/data';
import { useAuth } from './lib/session';
import { homeFor, NAV } from './lib/nav';
import Shell from './layout/Shell';
import { Boundary, Denied, Splash } from './components/ui';
import Login from './pages/auth/Login';

const page = (load) => lazy(load);
const Setup = page(() => import('./pages/auth/Setup'));
const Forgot = page(() => import('./pages/auth/Forgot'));
const Reset = page(() => import('./pages/auth/Reset'));
const NewPassword = page(() => import('./pages/auth/NewPassword'));
const Dashboard = page(() => import('./pages/Dashboard'));
const Pos = page(() => import('./pages/pos/Pos'));
const Tables = page(() => import('./pages/Tables'));
const Reservations = page(() => import('./pages/Reservations'));
const Orders = page(() => import('./pages/Orders'));
const Billing = page(() => import('./pages/Billing'));
const OnlineOrders = page(() => import('./pages/OnlineOrders'));
const Cash = page(() => import('./pages/Cash'));
const Kds = page(() => import('./pages/Kds'));
const Kitchen = page(() => import('./pages/Kitchen'));
const Customers = page(() => import('./pages/Customers'));
const Notices = page(() => import('./pages/Notices'));
const Profile = page(() => import('./pages/Profile'));
const Menu = page(() => import('./pages/admin/Menu'));
const Inventory = page(() => import('./pages/admin/Inventory'));
const Staff = page(() => import('./pages/admin/Staff'));
const Reports = page(() => import('./pages/admin/Reports'));
const Integrations = page(() => import('./pages/admin/Integrations'));
const MenuSync = page(() => import('./pages/admin/MenuSync'));
const Audit = page(() => import('./pages/admin/Audit'));
const Settings = page(() => import('./pages/admin/Settings'));

const RULES = NAV.flatMap((g) => g.items);

function Private() {
  const { user, loading } = useAuth();
  const at = useLocation();
  const settings = useGet(user && !user.mustChangePassword ? '/settings' : null, undefined, { staleTime: 60000 });
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: at.pathname + at.search }} />;
  if (user.mustChangePassword) return <Suspense fallback={<Splash />}><NewPassword /></Suspense>;
  if (settings.isPending) return <Splash />; // the time zone and business day come from here
  return <Outlet />;
}
/** Hides pages the role cannot use. The server checks every request again. */
function Guard({ to, children }) {
  const { can } = useAuth();
  const rule = RULES.find((r) => r.to === to);
  return can(...rule.any) ? <Boundary key={to}>{children}</Boundary> : <Denied />;
}
function Home() {
  const { can } = useAuth();
  return <Navigate to={homeFor(can)} replace />;
}
const guarded = (to, node) => <Guard to={to}>{node}</Guard>;

export default function App() {
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/setup" element={<Setup />} />
        <Route path="/forgot-password" element={<Forgot />} />
        <Route path="/reset-password" element={<Reset />} />
        <Route element={<Private />}>
          <Route path="/kds" element={guarded('/kds', <Kds />)} />
          <Route element={<Shell />}>
            <Route path="/" element={<Home />} />
            <Route path="/dashboard" element={guarded('/dashboard', <Dashboard />)} />
            <Route path="/pos" element={guarded('/pos', <Pos />)} />
            {/* Addresses from the original app keep working. */}
            <Route path="/order-entry" element={<Navigate to="/pos" replace />} />
            <Route path="/order-entry/:tableId" element={guarded('/pos', <Pos />)} />
            <Route path="/tables" element={guarded('/tables', <Tables />)} />
            <Route path="/reservations" element={guarded('/reservations', <Reservations />)} />
            <Route path="/orders" element={guarded('/orders', <Orders />)} />
            <Route path="/orders/:id" element={guarded('/orders', <Orders />)} />
            <Route path="/billing" element={guarded('/billing', <Billing />)} />
            <Route path="/billing/:id" element={guarded('/billing', <Billing />)} />
            <Route path="/online-orders" element={guarded('/online-orders', <OnlineOrders />)} />
            <Route path="/cash" element={guarded('/cash', <Cash />)} />
            <Route path="/kitchen" element={guarded('/kitchen', <Kitchen />)} />
            <Route path="/customers" element={guarded('/customers', <Customers />)} />
            <Route path="/admin/menu" element={guarded('/admin/menu', <Menu />)} />
            <Route path="/admin/inventory" element={guarded('/admin/inventory', <Inventory />)} />
            <Route path="/admin/staff" element={guarded('/admin/staff', <Staff />)} />
            <Route path="/admin/reports" element={guarded('/admin/reports', <Reports />)} />
            <Route path="/admin/aggregators" element={guarded('/admin/aggregators', <Integrations />)} />
            <Route path="/admin/menu-sync/:platform" element={guarded('/admin/aggregators', <MenuSync />)} />
            <Route path="/admin/audit" element={guarded('/admin/audit', <Audit />)} />
            <Route path="/admin/settings" element={guarded('/admin/settings', <Settings />)} />
            <Route path="/notifications" element={<Notices />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="*" element={<Home />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
