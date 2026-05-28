import { useEffect, useState } from 'react';
import { backofficeApi, defaultReportRange, type BoDashboard } from '../../api/backoffice';
import toast from 'react-hot-toast';
import { RefreshCw } from 'lucide-react';

function money(n: number) {
  const x = Number(n);
  const safe = Number.isFinite(x) ? x : 0;
  return `KES ${safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function BackOfficeDashboard() {
  const [range, setRange] = useState(defaultReportRange);
  const [branchId, setBranchId] = useState('all');
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<BoDashboard | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [meta, dash] = await Promise.all([
        backofficeApi.meta(),
        backofficeApi.dashboard({ ...range, branch_id: branchId }),
      ]);
      setBranches(meta.branches);
      setData(dash);
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on filter change
  }, [range.from, range.to, branchId]);

  const t = data?.totals;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-gray-900">Overview</h1>
          <p className="text-sm text-gray-500 mt-0.5">Sales, purchases, expenses and profitability across branches</p>
        </div>
        <button type="button" onClick={load} className="btn-ghost self-start sm:self-auto text-sm" disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="card p-4 flex flex-col lg:flex-row lg:flex-wrap gap-4">
        <div className="flex flex-wrap gap-3 items-end">
          <div>
            <label className="label text-xs">From</label>
            <input
              type="date"
              className="input"
              value={range.from}
              onChange={e => setRange(r => ({ ...r, from: e.target.value }))}
            />
          </div>
          <div>
            <label className="label text-xs">To</label>
            <input
              type="date"
              className="input"
              value={range.to}
              onChange={e => setRange(r => ({ ...r, to: e.target.value }))}
            />
          </div>
          <div className="min-w-[160px]">
            <label className="label text-xs">Branch</label>
            <select
              className="input"
              value={branchId}
              onChange={e => setBranchId(e.target.value)}
            >
              <option value="all">All branches</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin" />
        </div>
      ) : t ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 md:gap-4">
            <div className="card p-4 border-l-4 border-l-brand-copper">
              <p className="text-xs text-gray-500 font-medium">Sales (completed)</p>
              <p className="text-lg md:text-xl font-bold text-gray-900 mt-1">{money(t.sales_total)}</p>
              <p className="text-[11px] text-gray-400 mt-1">{t.completed_sales} receipts</p>
            </div>
            <div className="card p-4 border-l-4 border-l-green-500">
              <p className="text-xs text-gray-500 font-medium">M-Pesa</p>
              <p className="text-lg md:text-xl font-bold text-gray-900 mt-1">{money(t.mpesa_total)}</p>
            </div>
            <div className="card p-4 border-l-4 border-l-amber-500">
              <p className="text-xs text-gray-500 font-medium">Credit</p>
              <p className="text-lg md:text-xl font-bold text-gray-900 mt-1">{money(t.credit_total)}</p>
            </div>
            <div className="card p-4 border-l-4 border-l-red-500">
              <p className="text-xs text-gray-500 font-medium">Expenses</p>
              <p className="text-lg md:text-xl font-bold text-gray-900 mt-1">{money(t.expense_total)}</p>
            </div>
            <div className="card p-4 border-l-4 border-l-emerald-600">
              <p className="text-xs text-gray-500 font-medium">Net profit (est.)</p>
              <p className="text-lg md:text-xl font-bold text-gray-900 mt-1">
                {money(
                  t.net_profit_est ??
                  ((t.gross_profit_est ?? Number(t.sales_total) - Number(t.estimated_cogs ?? 0)) - Number(t.expense_total ?? 0))
                )}
              </p>
              <p className="text-[11px] text-gray-400 mt-1">Gross profit − expenses</p>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50">
              <h2 className="text-sm font-semibold text-gray-800">By branch</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs text-gray-500">
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3 text-right">Sales</th>
                    <th className="px-4 py-3 text-right hidden sm:table-cell">M-Pesa</th>
                    <th className="px-4 py-3 text-right hidden sm:table-cell">Credit</th>
                    <th className="px-4 py-3 text-right hidden sm:table-cell">Expenses</th>
                    <th className="px-4 py-3 text-right">Net profit (est.)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data!.by_branch.map(row => (
                    <tr key={row.branch_id} className="hover:bg-gray-50/80">
                      <td className="px-4 py-3 font-medium text-gray-900">{row.branch_name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{money(row.sales_total)}</td>
                      <td className="px-4 py-3 text-right tabular-nums hidden sm:table-cell">{money(row.mpesa_total)}</td>
                      <td className="px-4 py-3 text-right tabular-nums hidden sm:table-cell">{money(row.credit_total)}</td>
                      <td className="px-4 py-3 text-right tabular-nums hidden sm:table-cell">{money(row.expense_total ?? 0)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {money(
                          row.net_profit_est ??
                          ((row.gross_profit_est ?? Number(row.sales_total) - Number(row.estimated_cogs)) - Number(row.expense_total ?? 0))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
