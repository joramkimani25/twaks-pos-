import { useEffect, useState } from 'react';
import { adminApi, type AuditEvent } from '../../api/admin';
import { format } from 'date-fns';
import { RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import PageSearch from '../../components/PageSearch';

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function asString(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function parseDetails(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Keep empty object if details is plain text.
    }
  }
  return {};
}

function prettyMethod(method?: string): string {
  if (!method) return 'unknown method';
  if (method === 'mpesa') return 'M-Pesa';
  if (method === 'cash') return 'cash';
  if (method === 'credit') return 'credit';
  return method;
}

function toLabel(key: string): string {
  return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatDetails(row: AuditEvent): string {
  const details = parseDetails(row.details);
  const username = typeof details.username === 'string' ? details.username : undefined;
  const method = typeof details.method === 'string' ? details.method : undefined;
  const total = typeof details.total === 'number' ? details.total : undefined;
  const receipt = typeof details.receipt === 'string' ? details.receipt : undefined;
  const lines = typeof details.lines === 'number' ? details.lines : undefined;
  const mode = typeof details.mode === 'string' ? details.mode : undefined;

  switch (row.action) {
    case 'mark_credit_paid':
      return `Payment changed from credit to ${prettyMethod(method)}.`;
    case 'create_user':
      return username ? `Created user "${username}".` : 'Created a new user.';
    case 'update_user':
      return 'Updated user account details.';
    case 'delete_user':
      return 'Deleted user account permanently.';
    case 'create_product':
      return 'Created a new product.';
    case 'update_product': {
      const changedFields = Object.keys(details).filter(k => k !== 'id' && k !== 'product_id');
      if (changedFields.length > 0) {
        return `Updated product fields: ${changedFields.map(toLabel).join(', ')}.`;
      }
      return 'Updated product details.';
    }
    case 'delete_product':
      return mode === 'hard_delete' ? 'Deleted product permanently.' : 'Deleted product.';
    case 'create_sale':
      return `Created sale${receipt ? ` (${receipt})` : ''}${total != null ? ` for ${total}` : ''}.`;
    case 'void_sale':
      return 'Voided sale.';
    case 'stock_adjustment':
      return lines != null ? `Posted stock adjustment with ${lines} line(s).` : 'Posted stock adjustment.';
    case 'create_purchase':
      return total != null ? `Created purchase for ${total}.` : 'Created purchase.';
    case 'login':
      return 'Logged in to the system.';
    case 'select_branch':
      return 'Selected branch context.';
    default: {
      const entries = Object.entries(details);
      if (entries.length === 0) return 'Activity recorded.';
      return entries
        .map(([k, v]) => `${toLabel(k)}: ${typeof v === 'string' ? v : asString(v)}`)
        .join(' | ');
    }
  }
}

export default function BackOfficeLogs() {
  const [from, setFrom] = useState(isoDate(new Date()));
  const [to, setTo] = useState(isoDate(new Date()));
  const [page, setPage] = useState(1);
  const [perPage] = useState(50);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<AuditEvent[]>([]);
  const [search, setSearch] = useState('');
  const [meta, setMeta] = useState<{ total: number; page: number; per_page: number; pages: number }>({
    total: 0,
    page: 1,
    per_page: 50,
    pages: 0,
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminApi.audit({ from, to, q: search.trim() || undefined, page, per_page: perPage });
      setRows(res.data);
      setMeta(res.meta);
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const t = window.setInterval(load, 30000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, page, perPage]);

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); void load(); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">Activity logs</h1>
          <p className="text-sm text-gray-500 mt-0.5">Audit trail for all operations performed during the day.</p>
        </div>
        <button onClick={load} className="btn-ghost text-sm">
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      <div className="card p-4 flex flex-wrap items-end gap-3">
        <PageSearch
          value={search}
          onChange={setSearch}
          placeholder="Search user, action, details…"
          className="min-w-[12rem] w-full sm:max-w-xs"
        />
        <div>
          <label className="label text-xs">From</label>
          <input type="date" className="input" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} />
        </div>
        <div>
          <label className="label text-xs">To</label>
          <input type="date" className="input" value={to} onChange={e => { setTo(e.target.value); setPage(1); }} />
        </div>
        <div className="text-xs text-gray-500 pb-1">
          {meta.total} event{meta.total === 1 ? '' : 's'}
        </div>
      </div>


      <div className="md:hidden space-y-2">
        {loading ? (
          <div className="card p-8 text-center text-gray-500">Loading logs…</div>
        ) : rows.length === 0 ? (
          <div className="card p-8 text-center text-gray-500">No activity logs found for this range.</div>
        ) : rows.map(r => (
          <div key={r.id} className="card p-4 space-y-2">
            <div className="flex justify-between gap-2">
              <p className="text-xs text-gray-500">{format(new Date(r.created_at), 'dd/MM/yyyy HH:mm:ss')}</p>
              <p className="text-xs font-semibold text-brand-copper">{r.action}</p>
            </div>
            <p className="text-sm font-semibold text-gray-800">{r.full_name || r.username || 'System'}</p>
            <p className="text-xs text-gray-600">{formatDetails(r)}</p>
            <p className="text-[11px] text-gray-400">{r.branch_id ? `Branch: ${r.branch_id}` : ''}{r.ip_address ? ` · ${r.ip_address}` : ''}</p>
          </div>
        ))}
      </div>

      {meta.pages > 1 && (
        <div className="md:hidden flex justify-center gap-2">
          <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary text-xs py-1.5 min-h-[44px]">
            Prev
          </button>
          <span className="text-xs text-gray-500 self-center">
            Page {meta.page} of {meta.pages}
          </span>
          <button disabled={page >= meta.pages} onClick={() => setPage(p => p + 1)} className="btn-secondary text-xs py-1.5 min-h-[44px]">
            Next
          </button>
        </div>
      )}

      <div className="card overflow-hidden hidden md:block">
        <div className="table-scroll max-h-[70vh] overflow-y-auto">
          <table className="w-full text-sm min-w-[980px]">
            <thead className="sticky top-0 bg-white border-b border-gray-200">
              <tr className="text-left text-xs text-gray-500">
                <th className="px-4 py-2">Time</th>
                <th className="px-4 py-2">User</th>
                <th className="px-4 py-2">Action</th>
                <th className="px-4 py-2">Resource</th>
                <th className="px-4 py-2">Branch</th>
                <th className="px-4 py-2">Details</th>
                <th className="px-4 py-2">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={7} className="text-center py-10 text-gray-500">Loading logs…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="text-center py-10 text-gray-500">No activity logs found for this range.</td></tr>
              ) : rows.map(r => (
                <tr key={r.id} className="hover:bg-gray-50/80">
                  <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-600">
                    {format(new Date(r.created_at), 'dd/MM/yyyy HH:mm:ss')}
                  </td>
                  <td className="px-4 py-2">
                    <div className="text-xs">
                      <p className="font-semibold text-gray-800">{r.full_name || r.username || 'System'}</p>
                      <p className="text-gray-500">{r.username ? `@${r.username}` : ''}</p>
                    </div>
                  </td>
                  <td className="px-4 py-2 text-xs font-semibold text-brand-copper whitespace-nowrap">{r.action}</td>
                  <td className="px-4 py-2 text-xs text-gray-700 whitespace-nowrap">
                    {(r.resource_type || '—')}{r.resource_id ? `:${r.resource_id}` : ''}
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-700 whitespace-nowrap">{r.branch_id || '—'}</td>
                  <td className="px-4 py-2 text-xs text-gray-600 max-w-[420px] truncate" title={asString(r.details)}>
                    {formatDetails(r)}
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-500 whitespace-nowrap">{r.ip_address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {meta.pages > 1 && (
          <div className="flex justify-center gap-2 px-4 py-3 border-t border-gray-100">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary text-xs py-1.5">
              Prev
            </button>
            <span className="text-xs text-gray-500 self-center">
              Page {meta.page} of {meta.pages}
            </span>
            <button disabled={page >= meta.pages} onClick={() => setPage(p => p + 1)} className="btn-secondary text-xs py-1.5">
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
