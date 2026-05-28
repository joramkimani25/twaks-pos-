import { NavLink } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import clsx from 'clsx';
import { visibleBranchNav } from '../config/branchNav';
import { getBranchLogo } from '../utils/branchBranding';
import { useReceiptSettings } from '../hooks/useReceiptSettings';

function formatBranchLabel(name?: string | null): { line1: string; line2: string } {
  const raw = (name || '').trim().toUpperCase();
  if (!raw) return { line1: 'T-WAKAS', line2: 'HARDWARE' };
  if (raw.includes('HARDWARE')) {
    const idx = raw.indexOf('HARDWARE');
    const line1 = raw.slice(0, idx).trim() || raw;
    return { line1: line1 || raw, line2: idx > 0 ? 'HARDWARE' : '' };
  }
  return { line1: raw, line2: 'HARDWARE' };
}

export default function Sidebar() {
  const { user, branch, logout } = useAuth();
  const settings = useReceiptSettings(branch?.id);
  const visible = visibleBranchNav(user?.role);

  const logoSrc = settings?.logo_data_url || getBranchLogo(branch);
  const { line1, line2 } = formatBranchLabel(settings?.display_name || branch?.name);

  return (
    <aside className="hidden md:flex w-56 flex-col bg-brand-navy border-r border-brand-light/20 shrink-0">
      {/* Branch logo + name */}
      <div className="flex flex-col items-center gap-2 px-4 py-5 border-b border-brand-light/20">
        <img
          src={logoSrc}
          alt={line1}
          className="h-14 w-auto max-w-[160px] object-contain"
        />
        <div className="text-center leading-tight">
          <p className="text-xs font-bold text-brand-copper uppercase tracking-wide">{line1}</p>
          {line2 && <p className="text-[10px] text-gray-400 uppercase tracking-widest">{line2}</p>}
        </div>
      </div>

      <nav className="flex-1 py-4 px-2 space-y-0.5 overflow-y-auto">
        {visible.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors min-h-[44px]',
                isActive
                  ? 'bg-brand-copper/20 text-brand-copper'
                  : 'text-gray-400 hover:bg-brand-light/30 hover:text-gray-200'
              )
            }
          >
            <Icon size={17} />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="p-3 border-t border-brand-light/20">
        <div className="px-2 mb-2">
          <p className="text-xs font-semibold text-gray-200 truncate">{user?.full_name || user?.username}</p>
          <p className="text-[10px] text-gray-500 capitalize">{user?.role?.replace('_', ' ')}</p>
        </div>
        <button
          onClick={logout}
          className="flex items-center gap-2 w-full px-3 py-2.5 rounded-lg text-xs text-gray-400 min-h-[44px]
                     hover:bg-red-900/30 hover:text-red-400 transition-colors"
        >
          <LogOut size={14} />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
