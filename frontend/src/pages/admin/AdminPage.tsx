import { useState, useEffect, useMemo } from 'react';
import { adminApi, type AdminUser } from '../../api/admin';
import type { Branch } from '../../types';
import { Users, Plus, RefreshCw, Edit2, ToggleLeft, ToggleRight, Shield, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import PageSearch from '../../components/PageSearch';

export default function AdminPage() {
  const { isAdmin } = useAuth();
  const [users,    setUsers]    = useState<AdminUser[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading,  setLoading]  = useState(false);
  const [showNew,  setShowNew]  = useState(false);
  const [editing,  setEditing]  = useState<AdminUser | null>(null);
  const [search,   setSearch]   = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [u, b] = await Promise.all([adminApi.users(), adminApi.branches()]);
      setUsers(u);
      setBranches(b);
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(u =>
      u.username.toLowerCase().includes(q) ||
      (u.full_name || '').toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q) ||
      (Array.isArray(u.branches) ? u.branches.join(' ') : '').toLowerCase().includes(q)
    );
  }, [users, search]);

  const toggleActive = async (user: AdminUser) => {
    try {
      await adminApi.updateUser(user.id, { active: !user.active });
      toast.success(user.active ? 'User deactivated' : 'User activated');
      loadData();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    }
  };

  const deleteUser = async (user: AdminUser) => {
    const label = user.full_name || user.username;
    if (!window.confirm(`Delete user "${label}"?`)) return;
    try {
      await adminApi.deleteUser(user.id);
      toast.success('User deleted');
      loadData();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-gray-600">
        <Shield size={40} className="mb-3 opacity-30" />
        <p>Admin access required</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="page-header">
        <h1 className="text-xl md:text-2xl font-bold text-gray-800">User Management</h1>
        <div className="page-header-actions">
          <button onClick={loadData} className="btn-ghost text-sm"><RefreshCw size={13} /></button>
          <button onClick={() => setShowNew(true)} className="btn-primary text-sm">
            <Plus size={14} /> Add User
          </button>
        </div>
      </div>

      <div className="card p-3 flex flex-wrap items-center gap-3">
        <PageSearch
          value={search}
          onChange={setSearch}
          placeholder="Search name, username, role, branch…"
          className="min-w-[12rem] flex-1 max-w-md"
        />
        <span className="text-xs text-gray-500">{filteredUsers.length} user(s)</span>
      </div>

      <div className="card overflow-hidden">
        <div className="table-scroll">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="text-left px-4 py-3 text-xs text-gray-500">User</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 hidden sm:table-cell">Role</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 hidden md:table-cell">Branches</th>
              <th className="text-center px-4 py-3 text-xs text-gray-500">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={5} className="text-center py-10">
                <div className="w-6 h-6 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin mx-auto" />
              </td></tr>
            ) : filteredUsers.length === 0 ? (
              <tr><td colSpan={5} className="text-center py-10 text-gray-600">
                <Users size={32} className="mx-auto mb-2 opacity-30" />
                No users
              </td></tr>
            ) : filteredUsers.map(u => (
              <tr key={u.id} className="table-row-hover">
                <td className="px-4 py-3">
                  <div>
                    <p className="text-gray-800 font-semibold">{u.full_name || u.username}</p>
                    <p className="text-gray-500 text-xs">@{u.username}</p>
                    <span className={`badge mt-1 sm:hidden ${u.role === 'admin' ? 'badge-copper' : u.role === 'manager' ? 'badge-blue' : 'badge-green'}`}>
                      {u.role}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3 hidden sm:table-cell">
                  <span className={`badge ${u.role === 'admin' ? 'badge-copper' : u.role === 'manager' ? 'badge-blue' : 'badge-green'}`}>
                    {u.role}
                  </span>
                </td>
                <td className="px-4 py-3 hidden md:table-cell text-xs text-gray-500">
                  {Array.isArray(u.branches) ? u.branches.join(', ') : '—'}
                </td>
                <td className="px-4 py-3 text-center">
                  <button onClick={() => toggleActive(u)} className="inline-flex items-center gap-1 text-xs">
                    {u.active
                      ? <><ToggleRight size={16} className="text-green-600" /><span className="text-green-600 font-medium">Active</span></>
                      : <><ToggleLeft  size={16} className="text-gray-400"  /><span className="text-gray-400">Inactive</span></>
                    }
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button onClick={() => setEditing(u)} className="btn-icon" title="Edit user">
                      <Edit2 size={14} />
                    </button>
                    <button
                      onClick={() => deleteUser(u)}
                      className="btn-icon text-red-600"
                      title="Delete user"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {showNew && <UserModal branches={branches} onClose={() => { setShowNew(false); loadData(); }} />}
      {editing  && <UserModal user={editing} branches={branches} onClose={() => { setEditing(null); loadData(); }} />}
    </div>
  );
}

// ── User Modal ────────────────────────────────────────────────────────────────
function UserModal({ user, branches, onClose }: { user?: AdminUser; branches: Branch[]; onClose: () => void }) {
  const [form, setForm] = useState({
    username:  user?.username  || '',
    full_name: user?.full_name || '',
    email:     user?.email     || '',
    role:      user?.role      || 'cashier',
    password:  '',
    branches:  Array.isArray(user?.branches) ? user.branches : [] as string[],
  });
  const [loading, setLoading] = useState(false);
  const isEdit = !!user;

  const toggleBranch = (id: string) => {
    setForm(f => ({
      ...f,
      branches: f.branches.includes(id)
        ? f.branches.filter(b => b !== id)
        : [...f.branches, id],
    }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (isEdit) {
        await adminApi.updateUser(user.id, { full_name: form.full_name, email: form.email, role: form.role, branches: form.branches, ...(form.password ? { password: form.password } : {}) });
        toast.success('User updated');
      } else {
        await adminApi.createUser({ username: form.username, password: form.password, full_name: form.full_name, email: form.email, role: form.role, branches: form.branches });
        toast.success('User created');
      }
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">{isEdit ? 'Edit User' : 'Add User'}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>
        <form onSubmit={submit} className="p-4 space-y-3">
          {!isEdit && (
            <div><label className="label">Username *</label><input required className="input text-sm" value={form.username} onChange={e => setForm(f => ({ ...f, username: e.target.value }))} /></div>
          )}
          <div><label className="label">Full Name</label><input className="input text-sm" value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} /></div>
          <div><label className="label">Email</label><input type="email" className="input text-sm" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></div>
          <div>
            <label className="label">Password {isEdit && '(leave blank to keep current)'}</label>
            <input type="password" className="input text-sm" placeholder={isEdit ? 'New password…' : 'Minimum 6 chars'} required={!isEdit} value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} />
          </div>
          <div>
            <label className="label">Role</label>
            <select className="input text-sm" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as import('../../types').Role }))}>
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="cashier">Cashier</option>
              <option value="super_cashier">Super Cashier</option>
              <option value="stock_controller">Stock Controller</option>
            </select>
          </div>
          <div>
            <label className="label">Branch Access</label>
            <div className="space-y-1.5">
              {branches.map(b => (
                <label key={b.id} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-brand-copper"
                    checked={form.branches.includes(b.id)}
                    onChange={() => toggleBranch(b.id)}
                  />
                  {b.name}
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1 justify-center text-sm">
              {loading ? '…' : isEdit ? 'Update' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
