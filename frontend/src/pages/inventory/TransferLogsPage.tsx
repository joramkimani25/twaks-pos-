import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ArrowDownLeft, ArrowUpRight, Eye, RefreshCw, X } from 'lucide-react';
import clsx from 'clsx';
import PageSearch from '../../components/PageSearch';
import toast from 'react-hot-toast';
import { inventoryApi } from '../../api/inventory';
import type { TransferLog, TransferDirection } from '../../types';
import { useAuth } from '../../context/AuthContext';

type DirectionFilter = 'all' | 'incoming' | 'outgoing';

const BRANCH_LABELS: Record<string, string> = {
  kabucho_gee: 'Kabucho Gee',
  t_wakas: 'T-Wakas',
  t_two: 'T-Two',
  hardwood_junior: 'Hardwood Junior',
};

function directionBadge(dir?: TransferDirection) {
  if (dir === 'incoming') return { label: 'Stock in', className: 'badge-green' };
  if (dir === 'outgoing') return { label: 'Stock out', className: 'badge-yellow' };
  return { label: 'Transfer', className: 'badge-blue' };
}

export default function TransferLogsPage() {
  const { branch, branches } = useAuth();
  const [rows, setRows] = useState<TransferLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState(format(new Date(), 'yyyy-MM-01'));
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState<DirectionFilter>('all');
  const [detail, setDetail] = useState<TransferLog | null>(null);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    branches.forEach(b => map.set(b.id, b.name));
    Object.entries(BRANCH_LABELS).forEach(([k, v]) => map.set(k, v));
    return map;
  }, [branches]);

  const branchLabel = (id: string) => branchNameById.get(id) ?? id;

  const load = async () => {
    setLoading(true);
    try {
      const res = await inventoryApi.transferLogs({
        from,
        to,
        q: search.trim() || undefined,
        direction: direction === 'all' ? undefined : direction,
        page,
        per_page: 20,
      });
      setRows(res.data);
      setTotal(res.meta.total);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load transfers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [from, to, page, direction]);

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); void load(); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const openDetail = async (row: TransferLog) => {
    if ((row.items?.length ?? 0) > 0) {
      setDetail(row);
      return;
    }
    try {
      const full = await inventoryApi.transferLogs({
        from,
        to,
        q: row.transfer_id,
        direction: direction === 'all' ? undefined : direction,
        page: 1,
        per_page: 5,
      });
      const hit = full.data.find(t => t.transfer_id === row.transfer_id) ?? row;
      setDetail(hit);
    } catch {
      setDetail(row);
    }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div>
          <h1 className="text-lg md:text-xl font-bold text-gray-800">Branch transfer history</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Stock moved in or out of <strong>{branch?.name ?? 'this branch'}</strong>
          </p>
        </div>
        <div className="page-header-actions">
          <button onClick={load} className="btn-ghost text-sm">
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      <div className="card p-4 flex flex-wrap gap-3 items-end">
        <PageSearch
          value={search}
          onChange={setSearch}
          placeholder="Search transfer ID, product, staff…"
          className="min-w-[12rem] w-full sm:max-w-xs"
        />
        <div>
          <label className="label">Direction</label>
          <select
            className="input text-sm"
            value={direction}
            onChange={e => { setDirection(e.target.value as DirectionFilter); setPage(1); }}
          >
            <option value="all">All (in + out)</option>
            <option value="incoming">Incoming only</option>
            <option value="outgoing">Outgoing only</option>
          </select>
        </div>
        <div>
          <label className="label">From</label>
          <input type="date" className="input text-sm" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" className="input text-sm" value={to} onChange={e => { setTo(e.target.value); setPage(1); }} />
        </div>
        <div className="text-xs text-gray-500 self-center pb-2">{total} transfers</div>
      </div>

      <div className="card overflow-hidden">
        <div className="table-scroll">
          <table className="w-full text-sm min-w-[900px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Date</th>
                <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Type</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">From → To</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Products</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Requested by</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Qty</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-gray-500">Loading…</td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-gray-500">No transfers for this branch in this period</td>
                </tr>
              ) : rows.map(row => {
                const badge = directionBadge(row.direction);
                return (
                  <tr key={`${row.transfer_id}-${row.created_at}`} className="table-row-hover">
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-gray-600">
                      {format(new Date(row.created_at), 'dd/MM/yyyy HH:mm')}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={clsx('inline-flex items-center gap-1', badge.className)}>
                        {row.direction === 'incoming' && <ArrowDownLeft size={12} />}
                        {row.direction === 'outgoing' && <ArrowUpRight size={12} />}
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-700 text-xs">
                      <span className="font-medium">{branchLabel(row.from_branch)}</span>
                      <span className="text-gray-400 mx-1">→</span>
                      <span className="font-medium">{branchLabel(row.to_branch)}</span>
                      <p className="font-mono text-[10px] text-gray-400 mt-0.5">{row.transfer_id.slice(0, 8)}…</p>
                    </td>
                    <td className="px-4 py-3 text-gray-700 align-top max-w-[200px]">
                      {(row.items?.length ?? 0) > 0 ? (
                        <ul className="space-y-0.5 text-xs">
                          {row.items!.slice(0, 2).map((item, idx) => (
                            <li key={`${row.transfer_id}-${item.product_id ?? idx}`} className="truncate">
                              {item.product_name}
                              <span className="text-gray-500"> · {Number(item.quantity).toLocaleString()}</span>
                            </li>
                          ))}
                          {(row.items!.length > 2) && (
                            <li className="text-gray-400">+{row.items!.length - 2} more</li>
                          )}
                        </ul>
                      ) : (
                        <span className="text-xs text-gray-400">{row.lines} line(s)</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-700 text-xs">
                      {row.requested_by_name || '—'}
                      {row.requested_by_role && (
                        <span className="text-gray-400 block">{row.requested_by_role.replace('_', ' ')}</span>
                      )}
                      <span className="text-gray-400 block">By {row.created_by_name || '—'}</span>
                    </td>
                    <td className="px-4 py-3 text-right text-gray-700 tabular-nums">
                      {Number(row.total_quantity).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => void openDetail(row)} className="btn-icon" title="Details">
                        <Eye size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {total > 20 && (
          <div className="flex justify-center gap-2 px-4 py-3 border-t border-gray-100">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary text-xs py-1.5">Prev</button>
            <span className="text-xs text-gray-500 self-center">Page {page}</span>
            <button disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)} className="btn-secondary text-xs py-1.5">Next</button>
          </div>
        )}
      </div>

      {detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="card w-full max-w-lg shadow-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white">
              <div>
                <h2 className="font-semibold text-gray-800 text-sm">Transfer details</h2>
                <p className="text-xs font-mono text-gray-500">{detail.transfer_id}</p>
              </div>
              <button type="button" onClick={() => setDetail(null)} className="text-gray-400 hover:text-gray-700">
                <X size={20} />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm">
              <div className="flex flex-wrap gap-2">
                <span className={directionBadge(detail.direction).className}>
                  {directionBadge(detail.direction).label}
                </span>
                <span className="text-xs text-gray-600 self-center">
                  {format(new Date(detail.created_at), 'dd/MM/yyyy HH:mm')}
                </span>
              </div>
              <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-xs space-y-1">
                <p><span className="text-gray-500">From:</span> <strong>{branchLabel(detail.from_branch)}</strong></p>
                <p><span className="text-gray-500">To:</span> <strong>{branchLabel(detail.to_branch)}</strong></p>
                <p><span className="text-gray-500">Requested by:</span> {detail.requested_by_name || '—'}
                  {detail.requested_by_role ? ` (${detail.requested_by_role.replace('_', ' ')})` : ''}
                </p>
                <p><span className="text-gray-500">Processed by:</span> {detail.created_by_name || '—'}
                  {detail.created_by_role ? ` (${detail.created_by_role.replace('_', ' ')})` : ''}
                </p>
                {detail.notes && <p><span className="text-gray-500">Notes:</span> {detail.notes}</p>}
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-700 mb-2">Products ({detail.lines} lines)</p>
                <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
                  {(detail.items ?? []).map((item, idx) => (
                    <li key={`${detail.transfer_id}-d-${idx}`} className="px-3 py-2 flex justify-between gap-2 text-xs">
                      <span className="text-gray-800 font-medium">{item.product_name}</span>
                      <span className="text-gray-600 tabular-nums shrink-0">
                        {Number(item.quantity).toLocaleString()} {item.unit || 'pcs'}
                      </span>
                    </li>
                  ))}
                  {(detail.items?.length ?? 0) === 0 && (
                    <li className="px-3 py-4 text-center text-gray-400 text-xs">No line details stored</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
