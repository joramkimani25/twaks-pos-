import { useAuth } from '../context/AuthContext';
import { useOffline } from '../context/OfflineContext';
import { useNavigate, Link } from 'react-router-dom';
import { Building2, ChevronDown, LayoutDashboard, Menu, WifiOff, RefreshCw } from 'lucide-react';
import InstallAppButton from './InstallAppButton';
import TransferNotificationsBell from './TransferNotificationsBell';
import { getBranchLogo } from '../utils/branchBranding';

interface Props {
  onOpenMenu?: () => void;
}

export default function Navbar({ onOpenMenu }: Props) {
  const { user, branch, isAdmin } = useAuth();
  const { isOnline, pendingCount, isSyncing, syncNow } = useOffline();
  const navigate = useNavigate();
  const logoSrc = getBranchLogo(branch);

  return (
    <header className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 bg-white border-b border-gray-200 shadow-sm pt-[env(safe-area-inset-top)] min-h-[calc(3.5rem+env(safe-area-inset-top))]">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenMenu}
          className="md:hidden p-2.5 min-h-[44px] min-w-[44px] rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 flex items-center justify-center shrink-0"
          aria-label="Open menu"
        >
          <Menu size={22} />
        </button>
        <div className="flex items-center gap-2 min-w-0 md:hidden">
          <img src={logoSrc} alt="" className="w-7 h-7 object-contain shrink-0" />
          <span className="text-sm font-bold text-brand-copper truncate">T-WAKAS POS</span>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Offline / pending sync indicator */}
        {(!isOnline || pendingCount > 0) && (
          <button
            type="button"
            onClick={() => { if (isOnline && pendingCount > 0) void syncNow(); }}
            title={
              !isOnline
                ? 'You are offline'
                : `${pendingCount} sale${pendingCount > 1 ? 's' : ''} pending sync — click to sync now`
            }
            className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold min-h-[36px] transition-colors ${
              !isOnline
                ? 'bg-red-100 text-red-700 border border-red-200 cursor-default'
                : 'bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 cursor-pointer'
            }`}
          >
            {isSyncing
              ? <RefreshCw size={13} className="animate-spin" />
              : <WifiOff size={13} />}
            <span className="hidden sm:inline">
              {!isOnline ? 'Offline' : `${pendingCount} pending`}
            </span>
            {pendingCount > 0 && (
              <span className="bg-amber-600 text-white text-[10px] rounded-full px-1.5 py-0.5 leading-none font-bold">
                {pendingCount}
              </span>
            )}
          </button>
        )}
        <InstallAppButton compact />
        <TransferNotificationsBell />
        {isAdmin && (
          <Link
            to="/back-office/dashboard"
            className="flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg text-xs font-semibold min-h-[44px]
                       text-brand-copper bg-brand-copper/10 border border-brand-copper/25 hover:bg-brand-copper/15"
          >
            <LayoutDashboard size={16} />
            <span className="hidden sm:inline">Back office</span>
          </Link>
        )}
        {branch && (
          <button
            onClick={() => navigate('/branch')}
            className="flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg bg-brand-copper/10 max-w-[9rem] sm:max-w-[12rem]
                       hover:bg-brand-copper/20 text-sm text-brand-copper transition-colors border border-brand-copper/20 min-h-[44px] min-w-0"
            title={branch.name}
          >
            <Building2 size={14} className="shrink-0" />
            <span className="font-semibold truncate">{branch.name}</span>
            <ChevronDown size={13} className="text-brand-copper/60 shrink-0" />
          </button>
        )}

        <div className="text-right hidden sm:block">
          <p className="text-xs font-semibold text-gray-800 truncate max-w-[8rem]">{user?.full_name || user?.username}</p>
          <p className="text-[10px] text-gray-500 capitalize">{user?.role?.replace('_', ' ')}</p>
        </div>
        <div className="w-9 h-9 rounded-full bg-brand-copper flex items-center justify-center text-white text-sm font-bold shadow-sm shrink-0">
          {(user?.full_name || user?.username || '?')[0].toUpperCase()}
        </div>
      </div>
    </header>
  );
}
