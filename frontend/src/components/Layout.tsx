import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import clsx from 'clsx';
import Navbar from './Navbar';
import Sidebar from './Sidebar';
import MobileNavDrawer from './MobileNavDrawer';
import { useAuth } from '../context/AuthContext';
import { bottomBranchNav, visibleBranchNav } from '../config/branchNav';

export default function Layout() {
  const [drawer, setDrawer] = useState(false);
  const { user, logout } = useAuth();
  const visible = visibleBranchNav(user?.role);
  const bottomItems = bottomBranchNav(user?.role);
  const overflowItems = visible.filter(v => !v.bottomNav);

  return (
    <div className="flex min-h-[100dvh] h-[100dvh] bg-brand-bg overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <Navbar onOpenMenu={() => setDrawer(true)} />
        <main className="flex-1 overflow-auto p-4 lg:p-6 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-4 lg:pb-6">
          <Outlet />
        </main>
      </div>

      <MobileNavDrawer
        open={drawer}
        onClose={() => setDrawer(false)}
        items={visible}
        onLogout={logout}
        variant="dark"
      />

      {/* Mobile bottom navigation */}
      {bottomItems.length > 0 && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 px-0.5 pt-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex justify-around shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          {bottomItems.map(({ to, shortLabel, label, icon: Icon }) => (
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
                  <span className="truncate w-full text-center leading-tight">{shortLabel ?? label}</span>
                </>
              )}
            </NavLink>
          ))}
          {overflowItems.length > 0 && (
            <button
              type="button"
              onClick={() => setDrawer(true)}
              className="flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-lg text-[10px] font-medium min-w-0 flex-1 min-h-[52px] max-w-[4.5rem] text-gray-500"
              aria-label="More menu"
            >
              <MoreHorizontal size={20} className="text-gray-400" />
              <span className="truncate w-full text-center leading-tight">More</span>
            </button>
          )}
        </nav>
      )}
    </div>
  );
}
