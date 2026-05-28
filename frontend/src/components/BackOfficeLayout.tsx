import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  BarChart2,
  Package,
  Users,
  Smartphone,
  ClipboardList,
  Menu,
  X,
  ArrowLeft,
  LogOut,
  Settings,
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../context/AuthContext';
import InstallAppButton from './InstallAppButton';

const links = [
  { to: '/back-office/dashboard',  label: 'Overview',    icon: LayoutDashboard },
  { to: '/back-office/reports',     label: 'Reports',     icon: BarChart2 },
  { to: '/back-office/inventory',   label: 'Inventory',   icon: Package },
  { to: '/back-office/users',       label: 'Users',       icon: Users },
  { to: '/back-office/logs',        label: 'Logs',        icon: ClipboardList },
  { to: '/back-office/megapay',     label: 'M-Pesa STK',  icon: Smartphone },
  { to: '/back-office/receipt-settings', label: 'Receipt Settings', icon: Settings },
] as const;

export default function BackOfficeLayout() {
  const [drawer, setDrawer] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const NavItems = ({ mobile = false }: { mobile?: boolean }) => (
    <>
      {links.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          onClick={() => mobile && setDrawer(false)}
          className={({ isActive }) =>
            clsx(
              'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors',
              isActive
                ? 'bg-brand-copper text-white shadow-md'
                : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
            )
          }
        >
          <Icon size={18} />
          {label}
        </NavLink>
      ))}
    </>
  );

  return (
    <div className="min-h-[100dvh] bg-brand-bg flex flex-col md:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-60 shrink-0 flex-col bg-white border-r border-gray-200 shadow-sm">
        <div className="p-4 border-b border-gray-100">
          <p className="text-[10px] font-bold uppercase tracking-wider text-brand-copper">Central</p>
          <h1 className="text-lg font-bold text-gray-900 leading-tight">Back office</h1>
          <p className="text-xs text-gray-500 mt-0.5">All branches</p>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          <NavItems />
        </nav>
        <div className="p-3 border-t border-gray-100 space-y-2">
          <button
            type="button"
            onClick={() => navigate('/branch')}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-xs font-medium text-gray-600 hover:bg-gray-50 border border-gray-200"
          >
            <ArrowLeft size={14} />
            Branch POS
          </button>
          <div className="px-2 pt-1">
            <p className="text-xs font-semibold text-gray-800 truncate">{user?.full_name || user?.username}</p>
            <p className="text-[10px] text-gray-500 capitalize">{user?.role?.replace('_', ' ')}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-xs text-gray-500 hover:bg-red-50 hover:text-red-600 transition-colors"
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile header */}
      <header className="md:hidden sticky top-0 z-40 flex items-center justify-between gap-2 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] bg-white border-b border-gray-200 shadow-sm">
        <div className="min-w-0">
          <p className="text-[10px] font-bold text-brand-copper uppercase tracking-wide">Back office</p>
          <p className="text-sm font-semibold text-gray-900 truncate">All branches</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <InstallAppButton compact />
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setDrawer(true)}
            className="p-2 min-h-[44px] min-w-[44px] rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 flex items-center justify-center"
          >
            <Menu size={22} />
          </button>
        </div>
      </header>

      {/* Mobile drawer */}
      {drawer && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <button
            type="button"
            className="flex-1 bg-black/40 backdrop-blur-sm"
            aria-label="Close menu"
            onClick={() => setDrawer(false)}
          />
          <div className="w-[min(88vw,280px)] bg-white h-full shadow-xl flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-100">
              <span className="font-semibold text-gray-900">Menu</span>
              <button type="button" onClick={() => setDrawer(false)} className="p-2 rounded-lg hover:bg-gray-100">
                <X size={20} />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-auto">
              <NavItems mobile />
            </nav>
            <div className="p-3 border-t border-gray-100 space-y-2">
              <button
                type="button"
                onClick={() => { setDrawer(false); navigate('/branch'); }}
                className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-xs font-medium text-gray-600 bg-gray-50"
              >
                <ArrowLeft size={14} />
                Branch POS
              </button>
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-xs text-red-600 hover:bg-red-50"
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 min-w-0 overflow-auto">
        <div className="max-w-6xl mx-auto p-4 md:p-8 pb-24 md:pb-8">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 px-0.5 pt-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex justify-around shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
        {[links[0], links[1], links[2], links[4]].map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              clsx(
                'flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-lg text-[10px] font-medium min-w-0 flex-1 min-h-[52px] max-w-[4.5rem]',
                isActive ? 'text-brand-copper' : 'text-gray-500'
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={20} className={isActive ? 'text-brand-copper' : 'text-gray-400'} />
                <span className="truncate w-full text-center leading-tight">{label === 'Overview' ? 'Home' : label}</span>
              </>
            )}
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setDrawer(true)}
          className="flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-lg text-[10px] font-medium min-w-0 flex-1 min-h-[52px] max-w-[4.5rem] text-gray-500"
          aria-label="More menu"
        >
          <Menu size={20} className="text-gray-400" />
          <span className="truncate w-full text-center leading-tight">More</span>
        </button>
      </nav>
    </div>
  );
}
