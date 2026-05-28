import { useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { Building2, ArrowRight, LogOut, LayoutDashboard } from 'lucide-react';
import type { Branch } from '../types';
import { getBranchLogo } from '../utils/branchBranding';
import { isHardwoodSite, siteTitle } from '../config/site';

const BRANCH_STYLES: Record<string, { bar: string; icon: string }> = {
  kabucho_gee:  { bar: 'border-l-4 border-l-blue-400',   icon: 'text-blue-500 bg-blue-50' },
  t_wakas:      { bar: 'border-l-4 border-l-brand-copper', icon: 'text-brand-copper bg-amber-50' },
  t_two:        { bar: 'border-l-4 border-l-emerald-500', icon: 'text-emerald-600 bg-emerald-50' },
  hardwood_junior: { bar: 'border-l-4 border-l-amber-400', icon: 'text-amber-600 bg-amber-50' },
  hardwood_jr:     { bar: 'border-l-4 border-l-amber-400', icon: 'text-amber-600 bg-amber-50' },
};

export default function BranchPickerPage() {
  const { branches, selectBranch, logout, user, isAdmin } = useAuth();
  const navigate = useNavigate();

  const handleSelect = async (b: Branch) => {
    try {
      await selectBranch(b);
      toast.success(`Switched to ${b.name}`);
      navigate('/pos');
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to select branch');
    }
  };

  useEffect(() => {
    if (branches.length === 1) {
      void handleSelect(branches[0]);
    }
  }, [branches.length]);

  return (
    <div className="min-h-screen bg-brand-bg flex items-center justify-center p-4">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[300px] bg-brand-copper/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-2xl">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center shadow-md border border-gray-100">
              <img
                src={isHardwoodSite ? '/hardwood%20junior%20logo.png' : '/logo.png'}
                alt="Logo"
                className="w-12 h-12 object-contain"
              />
            </div>
          </div>
          <h1 className="text-xl font-bold text-gray-900">
            {isHardwoodSite ? siteTitle : 'Select Branch'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Hello, <span className="text-gray-800 font-semibold">{user?.full_name || user?.username}</span>
            {' '}— choose a branch to continue
          </p>
        </div>

        {/* Branch grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {branches.map(b => {
            const style = BRANCH_STYLES[b.id] ?? { bar: 'border-l-4 border-l-gray-300', icon: 'text-gray-500 bg-gray-50' };
            return (
              <button
                key={b.id}
                onClick={() => handleSelect(b)}
                className={`group card p-5 text-left transition-all duration-200 hover:shadow-md hover:scale-[1.01] ${style.bar}`}
              >
                <div className="flex items-start justify-between">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center overflow-hidden ${style.icon}`}>
                    <img src={getBranchLogo(b)} alt={`${b.name} logo`} className="w-7 h-7 object-contain" />
                  </span>
                  <ArrowRight
                    size={16}
                    className="text-gray-300 group-hover:text-brand-copper group-hover:translate-x-1 transition-all"
                  />
                </div>
                <div className="mt-3">
                  <h3 className="text-base font-bold text-gray-800">{b.name}</h3>
                  {b.address && <p className="text-xs text-gray-500 mt-0.5 truncate">{b.address}</p>}
                  {b.phone   && <p className="text-xs text-gray-500">{b.phone}</p>}
                </div>
              </button>
            );
          })}
        </div>

        {branches.length === 0 && (
          <div className="text-center py-12 text-gray-500">
            <Building2 size={40} className="mx-auto mb-3 opacity-30" />
            <p>No branches assigned to your account.</p>
            <p className="text-sm mt-1">Please contact your administrator.</p>
          </div>
        )}

        <div className="mt-6 flex flex-col items-center gap-3">
          {isAdmin && !isHardwoodSite && (
            <Link
              to="/back-office/dashboard"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold
                         text-white bg-brand-copper hover:bg-brand-copper/90 shadow-md transition-colors"
            >
              <LayoutDashboard size={16} />
              Central back office
            </Link>
          )}
          <button
            onClick={logout}
            className="btn-ghost text-sm text-gray-500 hover:text-red-500"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
