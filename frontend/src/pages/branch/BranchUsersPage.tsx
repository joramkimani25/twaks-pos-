import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Plus, RefreshCw, Edit2, UserCheck, UserX, Eye, EyeOff } from 'lucide-react';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { branchUsersApi, type BranchUser } from '../../api/branchUsers';
import { useAuth } from '../../context/AuthContext';
import PageSearch from '../../components/PageSearch';

// ── Helpers ───────────────────────────────────────────────────────────────────

const ROLE_LABELS: Record<string, string> = {
  cashier:          'Cashier',
  super_cashier:    'Super Cashier',
  stock_controller: 'Stock Controller',
  manager:          'Manager',
};

type BranchStaffRole = 'cashier' | 'super_cashier' | 'stock_controller' | 'manager';

function roleOptionsForEditor(isAdmin: boolean): { value: BranchStaffRole; label: string }[] {
  const base = [
    { value: 'cashier' as const, label: 'Cashier' },
    { value: 'super_cashier' as const, label: 'Super Cashier' },
    { value: 'stock_controller' as const, label: 'Stock Controller' },
  ];
  return isAdmin ? [...base, { value: 'manager' as const, label: 'Manager' }] : base;
}

// ── Create modal ──────────────────────────────────────────────────────────────

function CreateUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { isAdmin } = useAuth();
  const [form, setForm] = useState({
    username: '', password: '', confirm: '',
    full_name: '', email: '',
    role: 'cashier' as 'cashier' | 'super_cashier' | 'stock_controller',
  });
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const f = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirm) { toast.error('Passwords do not match'); return; }
    if (form.password.length < 6) { toast.error('Password must be at least 6 characters'); return; }
    setLoading(true);
    try {
      await branchUsersApi.create({
        username:  form.username.trim(),
        password:  form.password,
        full_name: form.full_name.trim() || undefined,
        email:     form.email.trim()     || undefined,
        role:      form.role,
      });
      toast.success('User created');
      onCreated();
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to create user');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">Add User to Branch</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="label">Full Name</label>
              <input className="input text-sm" placeholder="e.g. John Doe" value={form.full_name} onChange={f('full_name')} />
            </div>
            <div>
              <label className="label">Username *</label>
              <input className="input text-sm" required placeholder="e.g. john_doe" value={form.username} onChange={f('username')} />
            </div>
            <div>
              <label className="label">Role *</label>
              <select className="input text-sm" value={form.role} onChange={f('role')}>
                <option value="cashier">Cashier</option>
                <option value="super_cashier">Super Cashier</option>
                <option value="stock_controller">Stock Controller</option>
                {isAdmin && <option value="manager">Manager</option>}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Email (optional)</label>
            <input type="email" className="input text-sm" placeholder="email@example.com" value={form.email} onChange={f('email')} />
          </div>

          <div>
            <label className="label">Password *</label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                required
                minLength={6}
                className="input text-sm pr-10"
                placeholder="Min. 6 characters"
                value={form.password}
                onChange={f('password')}
              />
              <button type="button" onClick={() => setShowPass(s => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <div>
            <label className="label">Confirm Password *</label>
            <input
              type={showPass ? 'text' : 'password'}
              required
              className="input text-sm"
              placeholder="Repeat password"
              value={form.confirm}
              onChange={f('confirm')}
            />
          </div>

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1 justify-center text-sm">
              {loading ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Plus size={14} />}
              {loading ? 'Creating…' : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Edit modal ────────────────────────────────────────────────────────────────

function EditUserModal({ user, onClose, onSaved }: { user: BranchUser; onClose: () => void; onSaved: () => void }) {
  const { isAdmin } = useAuth();
  const canChangeRole = isAdmin || user.role !== 'manager';
  const roleOptions = roleOptionsForEditor(isAdmin);
  const [form, setForm] = useState({
    full_name: user.full_name ?? '',
    email:     user.email ?? '',
    role:      user.role as BranchStaffRole,
    password:  '',
    confirm:   '',
    active:    user.active,
  });
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const f = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password && form.password !== form.confirm) { toast.error('Passwords do not match'); return; }
    if (form.password && form.password.length < 6) { toast.error('Password must be at least 6 characters'); return; }
    setLoading(true);
    try {
      await branchUsersApi.update(user.id, {
        full_name: form.full_name.trim() || undefined,
        email:     form.email.trim()     || undefined,
        role:      canChangeRole && form.role !== user.role ? form.role : undefined,
        password:  form.password         || undefined,
        active:    form.active,
      });
      toast.success('User updated');
      onSaved();
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to update user');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-800 text-sm">Edit User</h2>
            <p className="text-xs text-gray-500 mt-0.5">@{user.username} · {ROLE_LABELS[user.role] ?? user.role}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="label">Full Name</label>
            <input className="input text-sm" value={form.full_name} onChange={f('full_name')} />
          </div>
          <div>
            <label className="label">Email</label>
            <input type="email" className="input text-sm" value={form.email} onChange={f('email')} />
          </div>

          {canChangeRole ? (
            <div>
              <label className="label">Role</label>
              <select
                className="input text-sm"
                value={form.role}
                onChange={e => setForm(prev => ({ ...prev, role: e.target.value as BranchStaffRole }))}
              >
                {roleOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
              <p className="text-[11px] text-gray-500 mt-1">
                {isAdmin ? 'Change role for this branch user' : 'Managers can assign cashier, super cashier, or stock controller'}
              </p>
            </div>
          ) : (
            <div>
              <label className="label">Role</label>
              <p className="text-sm text-gray-700 py-2 px-3 rounded-lg bg-gray-50 border border-gray-200">
                {ROLE_LABELS[user.role] ?? user.role}
              </p>
            </div>
          )}

          <div>
            <label className="label">New Password <span className="text-gray-400 font-normal">(leave blank to keep current)</span></label>
            <div className="relative">
              <input
                type={showPass ? 'text' : 'password'}
                className="input text-sm pr-10"
                placeholder="New password…"
                value={form.password}
                onChange={f('password')}
              />
              <button type="button" onClick={() => setShowPass(s => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                {showPass ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {form.password && (
            <div>
              <label className="label">Confirm New Password</label>
              <input
                type={showPass ? 'text' : 'password'}
                className="input text-sm"
                value={form.confirm}
                onChange={f('confirm')}
              />
            </div>
          )}

          <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-lg border border-gray-200 hover:bg-gray-50">
            <input
              type="checkbox"
              className="accent-brand-copper w-4 h-4"
              checked={form.active}
              onChange={f('active')}
            />
            <div>
              <p className="text-sm font-medium text-gray-800">Account active</p>
              <p className="text-xs text-gray-500">Inactive users cannot log in</p>
            </div>
          </label>

          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1 justify-center text-sm">
              {loading ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Edit2 size={14} />}
              {loading ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function BranchUsersPage() {
  const { branch, user: currentUser, isAdmin } = useAuth();
  const [users,       setUsers]       = useState<BranchUser[]>([]);
  const [loading,     setLoading]     = useState(false);
  const [showCreate,  setShowCreate]  = useState(false);
  const [editUser,    setEditUser]    = useState<BranchUser | null>(null);
  const [search,      setSearch]      = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const data = await branchUsersApi.list();
      setUsers(data);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(u =>
      u.username.toLowerCase().includes(q) ||
      (u.full_name || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  }, [users, search]);

  const quickToggle = async (user: BranchUser) => {
    try {
      await branchUsersApi.update(user.id, { active: !user.active });
      toast.success(user.active ? 'User deactivated' : 'User activated');
      await load();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to update user');
    }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div>
          <h1 className="text-lg md:text-xl font-bold text-gray-800">Branch Users</h1>
          <p className="text-xs text-gray-500 mt-0.5">{branch?.name} — manage cashiers and staff</p>
        </div>
        <div className="page-header-actions">
          <button onClick={load} className="btn-ghost text-sm">
            <RefreshCw size={14} />
          </button>
          <button onClick={() => setShowCreate(true)} className="btn-primary text-sm">
            <Plus size={14} /> Add User
          </button>
        </div>
      </div>

      <div className="card p-3 flex flex-wrap items-center gap-3">
        <PageSearch
          value={search}
          onChange={setSearch}
          placeholder="Search name, username, email, role…"
          className="min-w-[12rem] flex-1 max-w-md"
        />
        <span className="text-xs text-gray-500">{filteredUsers.length} user(s)</span>
      </div>

      <div className="card overflow-hidden">
        <div className="table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Name</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Username</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Role</th>
                <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Status</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide hidden md:table-cell">Created</th>
                <th className="px-4 py-3 w-24" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="text-center py-10">
                    <div className="w-6 h-6 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin mx-auto" />
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-gray-400 text-sm">
                    No users yet — click "Add User" to create one.
                  </td>
                </tr>
              ) : filteredUsers.map(u => (
                <tr key={u.id} className="table-row-hover">
                  <td className="px-4 py-3 font-medium text-gray-800">
                    {u.full_name || <span className="text-gray-400">—</span>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-600">@{u.username}</td>
                  <td className="px-4 py-3">
                    <span className={clsx(
                      'inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold',
                      u.role === 'manager'          ? 'bg-purple-100 text-purple-700' :
                      u.role === 'stock_controller' ? 'bg-blue-100 text-blue-700'    :
                      u.role === 'super_cashier'    ? 'bg-amber-100 text-amber-800'  :
                                                      'bg-green-100 text-green-700'
                    )}>
                      {ROLE_LABELS[u.role] ?? u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={u.active ? 'badge-green' : 'badge-red'}>
                      {u.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 hidden md:table-cell">
                    {format(new Date(u.created_at), 'dd/MM/yyyy')}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1 justify-end">
                      {((isAdmin || u.role !== 'manager') && u.id !== currentUser?.id) && (
                      <button
                        onClick={() => setEditUser(u)}
                        title="Edit"
                        className="btn-icon"
                      >
                        <Edit2 size={14} />
                      </button>
                      )}
                      <button
                        onClick={() => quickToggle(u)}
                        title={u.active ? 'Deactivate' : 'Activate'}
                        className={clsx('btn-icon', u.active ? 'text-red-500 hover:text-red-700' : 'text-green-600 hover:text-green-800')}
                      >
                        {u.active ? <UserX size={14} /> : <UserCheck size={14} />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && (
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onCreated={load}
        />
      )}
      {editUser && (
        <EditUserModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}
