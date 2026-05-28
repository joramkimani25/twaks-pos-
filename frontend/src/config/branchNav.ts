import type { LucideIcon } from 'lucide-react';
import {
  ShoppingCart,
  Package,
  TruckIcon,
  BarChart2,
  LayoutDashboard,
  HandCoins,
  ReceiptText,
  Logs,
  Users,
  ClipboardList,
} from 'lucide-react';
import type { Role } from '../types';
import { isHardwoodSite } from './site';

export interface BranchNavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  roles: Role[];
  /** Show in mobile bottom bar (max ~5 slots) */
  bottomNav?: boolean;
}

export const branchNavItems: BranchNavItem[] = [
  { to: '/pos', label: 'POS', shortLabel: 'POS', icon: ShoppingCart, roles: ['admin', 'manager', 'cashier', 'super_cashier'], bottomNav: true },
  { to: '/sales', label: 'Sales', shortLabel: 'Sales', icon: BarChart2, roles: ['admin', 'manager', 'cashier', 'super_cashier'], bottomNav: true },
  { to: '/sales-report', label: 'Sales Report', shortLabel: 'Report', icon: ClipboardList, roles: ['admin', 'manager', 'cashier', 'super_cashier'] },
  { to: '/credits', label: 'Credit', shortLabel: 'Credit', icon: HandCoins, roles: ['admin', 'manager', 'cashier', 'super_cashier'] },
  { to: '/expenses', label: 'Expenses', shortLabel: 'Expenses', icon: ReceiptText, roles: ['admin', 'manager', 'cashier', 'super_cashier'] },
  { to: '/inventory', label: 'Inventory', shortLabel: 'Stock', icon: Package, roles: ['admin', 'manager', 'stock_controller', 'cashier', 'super_cashier'], bottomNav: true },
  { to: '/transfer-logs', label: 'Transfer History', shortLabel: 'Transfers', icon: Logs, roles: ['admin', 'manager', 'stock_controller', 'super_cashier', 'cashier'] },
  { to: '/purchases', label: 'Purchases', shortLabel: 'Buy', icon: TruckIcon, roles: ['admin', 'manager', 'stock_controller'], bottomNav: true },
  { to: '/reports', label: 'Reports', shortLabel: 'Reports', icon: BarChart2, roles: ['admin', 'manager'], bottomNav: true },
  { to: '/branch-users', label: 'Users', shortLabel: 'Users', icon: Users, roles: ['admin', 'manager'] },
  { to: '/back-office/dashboard', label: 'Back office', shortLabel: 'Office', icon: LayoutDashboard, roles: ['admin'] },
];

const hardwoodHiddenPaths = new Set(['/transfer-logs', '/back-office/dashboard']);

export function visibleBranchNav(role: string | undefined): BranchNavItem[] {
  return branchNavItems.filter(n => {
    if (!n.roles.includes((role ?? '') as Role)) return false;
    if (isHardwoodSite && hardwoodHiddenPaths.has(n.to)) return false;
    return true;
  });
}

export function bottomBranchNav(role: string | undefined): BranchNavItem[] {
  return visibleBranchNav(role).filter(n => n.bottomNav);
}
