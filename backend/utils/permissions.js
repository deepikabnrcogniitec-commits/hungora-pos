const P = {
  VIEW_DASHBOARD: 'view_dashboard',
  VIEW_TABLES: 'view_tables',
  MANAGE_TABLES: 'manage_tables',
  MANAGE_FLOORS: 'manage_floors',
  VIEW_ORDERS: 'view_orders',
  CREATE_ORDER: 'create_order',
  EDIT_ORDER: 'edit_order',
  CANCEL_ORDER: 'cancel_order',
  VIEW_BILLING: 'view_billing',
  PROCESS_PAYMENT: 'process_payment',
  APPLY_DISCOUNT: 'apply_discount',
  APPROVE_DISCOUNT: 'approve_discount',
  PROCESS_REFUND: 'process_refund',
  MANAGE_CASH: 'manage_cash',
  VIEW_KITCHEN: 'view_kitchen',
  UPDATE_KITCHEN_STATUS: 'update_kitchen_status',
  MANAGE_KITCHEN: 'manage_kitchen',
  VIEW_ONLINE_ORDERS: 'view_online_orders',
  ACCEPT_ONLINE_ORDERS: 'accept_online_orders',
  VIEW_REPORTS: 'view_reports',
  EXPORT_REPORTS: 'export_reports',
  MANAGE_MENU: 'manage_menu',
  MANAGE_COUPONS: 'manage_coupons',
  VIEW_INVENTORY: 'view_inventory',
  MANAGE_INVENTORY: 'manage_inventory',
  MANAGE_PURCHASES: 'manage_purchases',
  VIEW_CUSTOMERS: 'view_customers',
  MANAGE_CUSTOMERS: 'manage_customers',
  MANAGE_USERS: 'manage_users',
  MANAGE_ROLES: 'manage_roles',
  VIEW_AUDIT: 'view_audit',
  MANAGE_SETTINGS: 'manage_settings',
  MANAGE_BRANCHES: 'manage_branches',
  MANAGE_AGGREGATORS: 'manage_aggregators',
  VIEW_AGGREGATOR_STATS: 'view_aggregator_stats',
  MANAGE_RESTAURANTS: 'manage_restaurants',
};

const ROLES = {
  SUPER_ADMIN: 'super_admin',
  RESTAURANT_ADMIN: 'restaurant_admin',
  MANAGER: 'manager',
  CASHIER: 'cashier',
  WAITER: 'waiter',
  KITCHEN_MANAGER: 'kitchen_manager',
  KITCHEN_STAFF: 'kitchen_staff',
  INVENTORY_MANAGER: 'inventory_manager',
};

// A user can only manage accounts whose role ranks below their own
// (restaurant admins may also manage each other).
const RANK = {
  super_admin: 100, restaurant_admin: 80, manager: 60, kitchen_manager: 40, inventory_manager: 40, cashier: 30, waiter: 20, kitchen_staff: 10,
};

const all = Object.values(P);
const without = (...drop) => all.filter((p) => !drop.includes(p));

const DEFAULT_ROLE_PERMISSIONS = {
  super_admin: all,
  restaurant_admin: without(P.MANAGE_RESTAURANTS),
  manager: without(P.MANAGE_RESTAURANTS, P.MANAGE_BRANCHES, P.MANAGE_ROLES, P.MANAGE_AGGREGATORS, P.MANAGE_SETTINGS),
  cashier: [
    P.VIEW_DASHBOARD, P.VIEW_TABLES, P.MANAGE_TABLES, P.VIEW_ORDERS, P.CREATE_ORDER, P.EDIT_ORDER, P.VIEW_BILLING, P.PROCESS_PAYMENT,
    P.APPLY_DISCOUNT, P.MANAGE_CASH, P.VIEW_KITCHEN, P.VIEW_ONLINE_ORDERS, P.ACCEPT_ONLINE_ORDERS, P.VIEW_CUSTOMERS, P.MANAGE_CUSTOMERS,
  ],
  // The original app let waiters take payment, so that stays on by default.
  waiter: [
    P.VIEW_DASHBOARD, P.VIEW_TABLES, P.MANAGE_TABLES, P.VIEW_ORDERS, P.CREATE_ORDER, P.EDIT_ORDER, P.VIEW_BILLING, P.PROCESS_PAYMENT,
    P.VIEW_KITCHEN, P.VIEW_CUSTOMERS,
  ],
  kitchen_manager: [P.VIEW_DASHBOARD, P.VIEW_KITCHEN, P.UPDATE_KITCHEN_STATUS, P.MANAGE_KITCHEN, P.VIEW_ORDERS, P.VIEW_INVENTORY],
  kitchen_staff: [P.VIEW_KITCHEN, P.UPDATE_KITCHEN_STATUS],
  inventory_manager: [P.VIEW_DASHBOARD, P.VIEW_INVENTORY, P.MANAGE_INVENTORY, P.MANAGE_PURCHASES],
};

const canManageRole = (actorRole, targetRole) =>
  RANK[actorRole] > RANK[targetRole] || (actorRole === targetRole && RANK[actorRole] >= 80);

module.exports = { PERMISSIONS: P, ROLES, RANK, DEFAULT_ROLE_PERMISSIONS, canManageRole };
