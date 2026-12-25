import { BarChart3, Bell, Bike, Boxes, CalendarDays, ChefHat, ClipboardList, CreditCard, History, LayoutDashboard, LayoutGrid, MonitorPlay, Plug, Settings, ShoppingBag, UserCog, Users, UtensilsCrossed, Wallet } from 'lucide-react';

/** One list drives the menu, the route guards and the home page. `any` lists the permissions that open a page. */
export const NAV = [
  { group: 'Service', items: [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, any: ['view_dashboard'] },
    { to: '/pos', label: 'New order', icon: ShoppingBag, any: ['create_order'] },
    { to: '/tables', label: 'Tables', icon: LayoutGrid, any: ['view_tables'] },
    { to: '/reservations', label: 'Reservations', icon: CalendarDays, any: ['view_tables'] },
    { to: '/orders', label: 'Orders', icon: ClipboardList, any: ['view_orders', 'view_billing'] },
    { to: '/billing', label: 'Billing', icon: CreditCard, any: ['view_billing'] },
    { to: '/online-orders', label: 'Online orders', icon: Bike, any: ['view_online_orders'] },
    { to: '/cash', label: 'Cash drawer', icon: Wallet, any: ['manage_cash'] },
  ] },
  { group: 'Kitchen', items: [
    { to: '/kds', label: 'Kitchen display', icon: MonitorPlay, any: ['view_kitchen'] },
    { to: '/kitchen', label: 'Kitchen tickets', icon: ChefHat, any: ['view_kitchen'] },
  ] },
  { group: 'Manage', items: [
    { to: '/admin/menu', label: 'Menu', icon: UtensilsCrossed, any: ['manage_menu'] },
    { to: '/admin/inventory', label: 'Inventory', icon: Boxes, any: ['view_inventory', 'manage_inventory'] },
    { to: '/customers', label: 'Customers', icon: Users, any: ['view_customers'] },
    { to: '/admin/staff', label: 'Staff', icon: UserCog, any: ['manage_users'] },
    { to: '/admin/reports', label: 'Reports', icon: BarChart3, any: ['view_reports'] },
    { to: '/admin/aggregators', label: 'Integrations', icon: Plug, any: ['manage_aggregators'] },
    { to: '/admin/audit', label: 'Activity log', icon: History, any: ['view_audit'] },
    { to: '/admin/settings', label: 'Settings', icon: Settings, any: ['manage_settings'] },
  ] },
];
export const BELL = Bell;
export const homeFor = (can) => NAV.flatMap((g) => g.items).find((i) => can(...i.any))?.to || '/profile';
