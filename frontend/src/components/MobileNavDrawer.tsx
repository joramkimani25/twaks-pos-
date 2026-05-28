import { useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { X, LogOut } from 'lucide-react';
import clsx from 'clsx';
import type { BranchNavItem } from '../config/branchNav';
import { useAuth } from '../context/AuthContext';
import { getBranchLogo } from '../utils/branchBranding';
import { useReceiptSettings } from '../hooks/useReceiptSettings';

interface Props {
  open: boolean;
  onClose: () => void;
  items: BranchNavItem[];
  onLogout: () => void;
  variant?: 'dark' | 'light';
}

export default function MobileNavDrawer({ open, onClose, items, onLogout, variant = 'light' }: Props) {
  const { branch } = useAuth();
  const settings   = useReceiptSettings(branch?.id);
  const logoSrc    = settings?.logo_data_url || getBranchLogo(branch);
  const branchName = settings?.display_name || branch?.name || 'T-WAKAS';

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isDark = variant === 'dark';

  return (
    <div className="md:hidden fixed inset-0 z-50 flex">
      <button
        type="button"
        className="flex-1 bg-black/40 backdrop-blur-sm"
        aria-label="Close menu"
        onClick={onClose}
      />
      <div className={clsx(
        'w-[min(88vw,300px)] h-full shadow-xl flex flex-col',
        isDark ? 'bg-brand-navy' : 'bg-white'
      )}>
        <div className={clsx(
          'flex items-center gap-3 px-4 py-4 border-b',
          isDark ? 'border-brand-light/20' : 'border-gray-100'
        )}>
          <img
            src={logoSrc}
            alt={branchName}
            className="h-10 w-auto max-w-[80px] object-contain shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className={clsx(
              'text-xs font-bold uppercase tracking-wide truncate leading-tight',
              isDark ? 'text-brand-copper' : 'text-brand-copper'
            )}>
              {branchName}
            </p>
            <p className={clsx('text-[10px] uppercase tracking-widest', isDark ? 'text-gray-400' : 'text-gray-400')}>
              HARDWARE
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={clsx(
              'p-2.5 min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center shrink-0',
              isDark ? 'hover:bg-brand-light/30 text-gray-300' : 'hover:bg-gray-100 text-gray-700'
            )}
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-auto">
          {items.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium min-h-[44px] transition-colors',
                  isDark
                    ? isActive
                      ? 'bg-brand-copper/20 text-brand-copper'
                      : 'text-gray-400 hover:bg-brand-light/30 hover:text-gray-200'
                    : isActive
                      ? 'bg-brand-copper text-white shadow-md'
                      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                )
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className={clsx('p-3 border-t', isDark ? 'border-brand-light/20' : 'border-gray-100')}>
          <button
            type="button"
            onClick={() => { onLogout(); onClose(); }}
            className={clsx(
              'flex items-center gap-2 w-full px-3 py-3 rounded-xl text-sm min-h-[44px] transition-colors',
              isDark
                ? 'text-gray-400 hover:bg-red-900/30 hover:text-red-400'
                : 'text-red-600 hover:bg-red-50'
            )}
          >
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
