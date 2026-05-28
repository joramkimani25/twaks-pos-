import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User, Branch } from '../types';
import { authApi } from '../api/auth';

interface AuthContextType {
  token: string | null;
  user: User | null;
  branch: Branch | null;
  branches: Branch[];
  loading: boolean;
  login: (username: string, password: string) => Promise<Branch[]>;
  selectBranch: (branch: Branch) => Promise<void>;
  logout: () => void;
  isAdmin: boolean;
  isManager: boolean;
  canManageStock: boolean;
  canTransferStock: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token,    setToken]    = useState<string | null>(() => localStorage.getItem('pos_token'));
  const [user,     setUser]     = useState<User | null>(null);
  const [branch,   setBranch]   = useState<Branch | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading,  setLoading]  = useState(true);

  // Restore branch from storage
  useEffect(() => {
    const stored = localStorage.getItem('pos_branch');
    if (stored) {
      try { setBranch(JSON.parse(stored)); } catch { /* ignore */ }
    }
  }, []);

  // On mount: validate token
  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    authApi.me()
      .then(res => {
        setUser(res.user);
        setBranches(res.branches);
        if (res.user.branch_id) {
          const b = res.branches.find(x => x.id === res.user.branch_id);
          if (b) {
            setBranch(b);
            localStorage.setItem('pos_branch', JSON.stringify(b));
            localStorage.setItem('pos_branch_id', b.id);
          }
        }
      })
      .catch(() => {
        localStorage.removeItem('pos_token');
        localStorage.removeItem('pos_branch');
        localStorage.removeItem('pos_branch_id');
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [token]);

  const login = useCallback(async (username: string, password: string): Promise<Branch[]> => {
    const res = await authApi.login(username, password);
    localStorage.setItem('pos_token', res.token);
    setToken(res.token);
    setUser(res.user);
    setBranches(res.branches);
    return res.branches;
  }, []);

  const selectBranch = useCallback(async (b: Branch) => {
    await authApi.selectBranch(b.id);
    setBranch(b);
    setUser(u => u ? { ...u, branch_id: b.id } : u);
    localStorage.setItem('pos_branch',    JSON.stringify(b));
    localStorage.setItem('pos_branch_id', b.id);
  }, []);

  const logout = useCallback(() => {
    authApi.logout().catch(() => {});
    localStorage.removeItem('pos_token');
    localStorage.removeItem('pos_branch');
    localStorage.removeItem('pos_branch_id');
    setToken(null);
    setUser(null);
    setBranch(null);
    setBranches([]);
  }, []);

  const value: AuthContextType = {
    token,
    user,
    branch,
    branches,
    loading,
    login,
    selectBranch,
    logout,
    isAdmin:        user?.role === 'admin',
    isManager:      user?.role === 'admin' || user?.role === 'manager',
    canManageStock: ['admin', 'manager', 'stock_controller'].includes(user?.role ?? ''),
    canTransferStock: user?.role === 'admin' || user?.role === 'manager' || user?.role === 'super_cashier',
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
