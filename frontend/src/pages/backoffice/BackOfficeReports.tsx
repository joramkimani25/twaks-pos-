import { useEffect, useMemo, useState } from 'react';
import {
  backofficeApi,
  defaultReportRange,
  type BoCreditReport,
  type BoExpenseReport,
  type BoPaymentReport,
  type BoPnlReport,
} from '../../api/backoffice';
import toast from 'react-hot-toast';
import clsx from 'clsx';

function money(n: number) {
  const x = Number(n);
  const safe = Number.isFinite(x) ? x : 0;
  return `KES ${safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type Tab = 'mpesa' | 'credit' | 'credits' | 'pnl' | 'expenses';
type CreditView = 'customers' | 'entries';

export default function BackOfficeReports() {
  const [tab, setTab] = useState<Tab>('mpesa');
  const [range, setRange] = useState(defaultReportRange);
  const [branchId, setBranchId] = useState('all');
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [pay, setPay] = useState<BoPaymentReport | null>(null);
  const [pnl, setPnl] = useState<BoPnlReport | null>(null);
  const [credits, setCredits] = useState<BoCreditReport | null>(null);
  const [expenses, setExpenses] = useState<BoExpenseReport | null>(null);
  const [creditView, setCreditView] = useState<CreditView>('customers');
  const [creditStatus, setCreditStatus] = useState<'all' | 'open' | 'paid' | 'voided'>('open');
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    backofficeApi.meta().then(m => setBranches(m.branches)).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        if (tab === 'pnl') {
          const r = await backofficeApi.pnlReport({ ...range, branch_id: branchId });
          if (!cancelled) setPnl(r);
        } else if (tab === 'expenses') {
          const r = await backofficeApi.expensesReport({ ...range, branch_id: branchId });
          if (!cancelled) setExpenses(r);
        } else if (tab === 'credits') {
          const r = await backofficeApi.credits({
            ...range,
            branch_id: branchId,
            status: creditStatus,
          });
          if (!cancelled) setCredits(r);
        } else {
          const r = await backofficeApi.paymentReport({
            ...range,
            branch_id: branchId,
            method: tab,
          });
          if (!cancelled) setPay(r);
        }
      } catch (e: unknown) {
        if (!cancelled) toast.error((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [tab, range.from, range.to, branchId, creditStatus, refreshKey]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'mpesa', label: 'M-Pesa' },
    { id: 'credit', label: 'Credit' },
    { id: 'credits', label: 'Credits Ledger' },
    { id: 'pnl', label: 'P & L' },
    { id: 'expenses', label: 'Expenses' },
  ];

  async function markPaid(id: string, itemBranchId: string) {
    if (!window.confirm('Mark this credit as paid?')) return;
    setMarkingId(id);
    try {
      await backofficeApi.markCreditPaid(id, itemBranchId);
      toast.success('Credit marked as paid');
      setRefreshKey(k => k + 1);
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setMarkingId(null);
    }
  }

  const creditCustomers = useMemo(() => {
    if (!credits) return [];
    const rows = new Map<string, {
      branch_id: string;
      branch_name: string;
      customer_name: string;
      customer_phone: string;
      total_credit: number;
      paid_credit: number;
      outstanding: number;
      open_invoices: number;
      total_invoices: number;
      last_activity: string;
    }>();

    for (const item of credits.credits) {
      const key = `${item.branch_id}::${(item.customer_phone || '').trim().toLowerCase()}::${(item.customer_name || '').trim().toLowerCase()}`;
      const amount = Number(item.credit_amount || 0);
      const existing = rows.get(key) ?? {
        branch_id: item.branch_id,
        branch_name: item.branch_name,
        customer_name: item.customer_name,
        customer_phone: item.customer_phone,
        total_credit: 0,
        paid_credit: 0,
        outstanding: 0,
        open_invoices: 0,
        total_invoices: 0,
        last_activity: item.created_at,
      };

      existing.total_credit += amount;
      existing.total_invoices += 1;
      if (item.status === 'open') {
        existing.outstanding += amount;
        existing.open_invoices += 1;
      } else if (item.status === 'paid') {
        existing.paid_credit += amount;
      }
      if (new Date(item.created_at).getTime() > new Date(existing.last_activity).getTime()) {
        existing.last_activity = item.created_at;
      }
      rows.set(key, existing);
    }

    return Array.from(rows.values()).sort((a, b) => {
      if (b.outstanding !== a.outstanding) return b.outstanding - a.outstanding;
      return new Date(b.last_activity).getTime() - new Date(a.last_activity).getTime();
    });
  }, [credits]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-gray-900">Reports</h1>
        <p className="text-sm text-gray-500 mt-0.5">Payment breakdown and estimated profit by branch</p>
      </div>

      <div className="tabs-scroll flex gap-2 flex-wrap max-w-full">
        {tabs.map(x => (
          <button
            key={x.id}
            type="button"
            onClick={() => setTab(x.id)}
            className={clsx(
              'px-4 py-2 rounded-xl text-sm font-medium transition-colors border',
              tab === x.id
                ? 'bg-brand-copper text-white border-brand-copper shadow-sm'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
            )}
          >
            {x.label}
          </button>
        ))}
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
            <select className="input" value={branchId} onChange={e => setBranchId(e.target.value)}>
              <option value="all">All branches</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="w-10 h-10 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin" />
        </div>
      ) : tab !== 'pnl' && pay ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="card p-4">
              <p className="text-xs text-gray-500">Total ({pay.method})</p>
              <p className="text-xl font-bold text-gray-900 mt-1">{money(pay.totals.amount)}</p>
              <p className="text-xs text-gray-400">{pay.totals.count} payments</p>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-2 border-b border-gray-100 bg-gray-50 text-xs font-semibold text-gray-600">
              By branch
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                    <th className="px-4 py-2">Branch</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                    <th className="px-4 py-2 text-right">Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pay.by_branch.map(b => (
                    <tr key={b.branch_id}>
                      <td className="px-4 py-2">{b.branch_name}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{money(b.amount)}</td>
                      <td className="px-4 py-2 text-right">{b.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="px-4 py-2 border-b border-gray-100 bg-gray-50 text-xs font-semibold text-gray-600">
              Recent payments (merged)
            </div>
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-sm min-w-[520px]">
                <thead className="sticky top-0 bg-white shadow-sm">
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                    <th className="px-4 py-2">When</th>
                    <th className="px-4 py-2">Branch</th>
                    <th className="px-4 py-2">Receipt</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                    <th className="px-4 py-2">Reference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pay.payments.map(p => (
                    <tr key={`${p.branch_id}-${p.id}`} className="hover:bg-gray-50/80">
                      <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-600">
                        {new Date(p.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-2 text-xs">{p.branch_name}</td>
                      <td className="px-4 py-2 font-mono text-xs">{p.receipt_no}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{money(Number(p.amount))}</td>
                      <td className="px-4 py-2 text-xs">{p.reference || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab === 'credits' && credits ? (
        <div className="space-y-4">
          <div className="card p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="label text-xs">Credit status</label>
              <select
                className="input"
                value={creditStatus}
                onChange={e => setCreditStatus(e.target.value as 'all' | 'open' | 'paid' | 'voided')}
              >
                <option value="open">Open</option>
                <option value="all">All</option>
                <option value="paid">Paid</option>
                <option value="voided">Voided</option>
              </select>
            </div>
            <div>
              <label className="label text-xs">View</label>
              <select
                className="input"
                value={creditView}
                onChange={e => setCreditView(e.target.value as CreditView)}
              >
                <option value="customers">Credit customers</option>
                <option value="entries">Invoice entries</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4 border-l-4 border-l-amber-500">
              <p className="text-xs text-gray-500">Open credit amount</p>
              <p className="text-lg font-bold text-gray-900">{money(credits.totals.open_amount)}</p>
              <p className="text-[11px] text-gray-400 mt-1">{credits.totals.open_count} open records</p>
            </div>
            <div className="card p-4 border-l-4 border-l-emerald-600">
              <p className="text-xs text-gray-500">Paid credit amount</p>
              <p className="text-lg font-bold text-gray-900">{money(credits.totals.paid_amount)}</p>
              <p className="text-[11px] text-gray-400 mt-1">{credits.totals.paid_count} paid records</p>
            </div>
          </div>

          {creditView === 'customers' ? (
            <div className="card overflow-hidden">
              <div className="table-scroll max-h-[560px] overflow-y-auto">
                <table className="w-full text-sm min-w-[920px]">
                  <thead className="sticky top-0 bg-white shadow-sm">
                    <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                      <th className="px-4 py-2">Branch</th>
                      <th className="px-4 py-2">Customer</th>
                      <th className="px-4 py-2">Phone</th>
                      <th className="px-4 py-2 text-right">Outstanding</th>
                      <th className="px-4 py-2 text-right">Open invoices</th>
                      <th className="px-4 py-2 text-right">Total credit</th>
                      <th className="px-4 py-2 text-right">Paid</th>
                      <th className="px-4 py-2 text-right">Last activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {creditCustomers.map(c => (
                      <tr key={`${c.branch_id}-${c.customer_phone}-${c.customer_name}`} className="hover:bg-gray-50/80">
                        <td className="px-4 py-2 text-xs">{c.branch_name}</td>
                        <td className="px-4 py-2 font-medium text-gray-900">{c.customer_name}</td>
                        <td className="px-4 py-2 font-mono text-xs">{c.customer_phone || '—'}</td>
                        <td className="px-4 py-2 text-right tabular-nums font-semibold text-amber-700">{money(c.outstanding)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{c.open_invoices}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(c.total_credit)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(c.paid_credit)}</td>
                        <td className="px-4 py-2 text-right text-xs text-gray-600 whitespace-nowrap">{new Date(c.last_activity).toLocaleString()}</td>
                      </tr>
                    ))}
                    {creditCustomers.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-6 text-center text-gray-500">No credit customers found</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <>
              <div className="md:hidden space-y-2">
                {credits.credits.map(item => (
                  <div key={`${item.branch_id}-${item.id}-m`} className="card p-4 space-y-2">
                    <div className="flex justify-between gap-2">
                      <p className="font-mono text-xs font-semibold text-gray-800">{item.receipt_no}</p>
                      <span className={clsx(
                        'px-2 py-0.5 rounded-full text-[11px] font-semibold',
                        item.status === 'open' && 'bg-amber-100 text-amber-800',
                        item.status === 'paid' && 'bg-emerald-100 text-emerald-700',
                        item.status === 'voided' && 'bg-gray-100 text-gray-600'
                      )}>{item.status}</span>
                    </div>
                    <p className="text-sm text-gray-800">{item.customer_name}</p>
                    <p className="text-xs text-gray-500">{item.branch_name} · {new Date(item.created_at).toLocaleString()}</p>
                    <p className="text-sm font-bold text-gray-900">{money(Number(item.credit_amount))}</p>
                    {item.status === 'open' && (
                      <button
                        type="button"
                        className="btn-primary text-sm w-full justify-center min-h-[44px]"
                        onClick={() => markPaid(item.id, item.branch_id)}
                        disabled={markingId === item.id}
                      >
                        {markingId === item.id ? 'Saving…' : 'Mark paid'}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="card overflow-hidden hidden md:block">
                <div className="table-scroll max-h-[520px] overflow-y-auto">
                  <table className="w-full text-sm min-w-[900px]">
                    <thead className="sticky top-0 bg-white shadow-sm">
                      <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                        <th className="px-4 py-2">When</th>
                        <th className="px-4 py-2">Branch</th>
                        <th className="px-4 py-2">Receipt</th>
                        <th className="px-4 py-2">Customer</th>
                        <th className="px-4 py-2">Phone</th>
                        <th className="px-4 py-2 text-right">Amount</th>
                        <th className="px-4 py-2">Status</th>
                        <th className="px-4 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {credits.credits.map(item => (
                        <tr key={`${item.branch_id}-${item.id}`} className="hover:bg-gray-50/80">
                          <td className="px-4 py-2 whitespace-nowrap text-xs text-gray-600">
                            {new Date(item.created_at).toLocaleString()}
                          </td>
                          <td className="px-4 py-2 text-xs">{item.branch_name}</td>
                          <td className="px-4 py-2 font-mono text-xs">{item.receipt_no}</td>
                          <td className="px-4 py-2">{item.customer_name}</td>
                          <td className="px-4 py-2 font-mono text-xs">{item.customer_phone}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{money(Number(item.credit_amount))}</td>
                          <td className="px-4 py-2">
                            <span
                              className={clsx(
                                'px-2 py-1 rounded-full text-[11px] font-semibold',
                                item.status === 'open' && 'bg-amber-100 text-amber-800',
                                item.status === 'paid' && 'bg-emerald-100 text-emerald-700',
                                item.status === 'voided' && 'bg-gray-100 text-gray-600'
                              )}
                            >
                              {item.status}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-right">
                            {item.status === 'open' ? (
                              <button
                                type="button"
                                className="btn-primary text-xs px-3 py-1.5"
                                onClick={() => markPaid(item.id, item.branch_id)}
                                disabled={markingId === item.id}
                              >
                                {markingId === item.id ? 'Saving…' : 'Mark paid'}
                              </button>
                            ) : (
                              <span className="text-xs text-gray-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      ) : tab === 'expenses' && expenses ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4 border-l-4 border-l-red-500">
              <p className="text-xs text-gray-500">Total expenses</p>
              <p className="text-lg font-bold text-gray-900">{money(expenses.totals.amount)}</p>
              <p className="text-[11px] text-gray-400 mt-1">{expenses.totals.count} entries</p>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="card overflow-hidden">
              <div className="px-4 py-2 border-b border-gray-100 bg-gray-50 text-xs font-semibold text-gray-600">
                By branch
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[420px]">
                  <thead>
                    <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                      <th className="px-4 py-2">Branch</th>
                      <th className="px-4 py-2 text-right">Amount</th>
                      <th className="px-4 py-2 text-right">Count</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {expenses.by_branch.map(b => (
                      <tr key={b.branch_id}>
                        <td className="px-4 py-2">{b.branch_name}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(b.amount)}</td>
                        <td className="px-4 py-2 text-right">{b.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card overflow-hidden">
              <div className="px-4 py-2 border-b border-gray-100 bg-gray-50 text-xs font-semibold text-gray-600">
                By category
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[420px]">
                  <thead>
                    <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                      <th className="px-4 py-2">Category</th>
                      <th className="px-4 py-2 text-right">Amount</th>
                      <th className="px-4 py-2 text-right">Count</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {expenses.by_category.map(c => (
                      <tr key={c.category}>
                        <td className="px-4 py-2">{c.category}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(c.total)}</td>
                        <td className="px-4 py-2 text-right">{c.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : tab === 'pnl' && pnl ? (
        <div className="space-y-4">
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Net sales are summed from completed receipts (<span className="font-semibold">sales.total</span>). Estimated COGS
            uses qty × current <span className="font-semibold">cost_price</span> per line (missing products still count revenue;
            COGS for those lines is 0 unless cost is set).
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4">
              <p className="text-xs text-gray-500">Net sales (receipts)</p>
              <p className="text-lg font-bold text-gray-900">{money(pnl.totals.net_sales ?? 0)}</p>
              <p className="text-[11px] text-gray-400 mt-1">
                Lines subtotal {money(pnl.totals.revenue_lines ?? 0)}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-gray-500">Est. COGS</p>
              <p className="text-lg font-bold text-gray-900">{money(pnl.totals.estimated_cogs)}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-gray-500">Purchases (received)</p>
              <p className="text-lg font-bold text-gray-900">{money(pnl.totals.purchase_total)}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-gray-500">Operating expenses</p>
              <p className="text-lg font-bold text-gray-900">{money(pnl.totals.expense_total ?? 0)}</p>
            </div>
            <div className="card p-4 border-l-4 border-l-brand-copper">
              <p className="text-xs text-gray-500">Net profit (est.)</p>
              <p className="text-lg font-bold text-brand-copper">
                {money(
                  pnl.totals.net_profit_est ??
                    (
                      (pnl.totals.gross_profit_est ??
                        Number(pnl.totals.net_sales ?? 0) - Number(pnl.totals.estimated_cogs ?? 0)
                      ) - Number(pnl.totals.expense_total ?? 0)
                    )
                )}
              </p>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead>
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3 text-right">Net sales</th>
                    <th className="px-4 py-3 text-right hidden md:table-cell">Lines subtotal</th>
                    <th className="px-4 py-3 text-right">Est. COGS</th>
                    <th className="px-4 py-3 text-right hidden sm:table-cell">Expenses</th>
                    <th className="px-4 py-3 text-right">Net profit</th>
                    <th className="px-4 py-3 text-right hidden sm:table-cell">Purchases</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pnl.by_branch.map(b => (
                    <tr key={b.branch_id}>
                      <td className="px-4 py-3 font-medium">{b.branch_name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{money(b.net_sales ?? 0)}</td>
                      <td className="px-4 py-3 text-right tabular-nums hidden md:table-cell">{money(b.revenue_lines)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{money(b.estimated_cogs)}</td>
                      <td className="px-4 py-3 text-right tabular-nums hidden sm:table-cell">{money(b.expense_total ?? 0)}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">{money(b.net_profit_est ?? (Number(b.gross_profit_est) - Number(b.expense_total ?? 0)))}</td>
                      <td className="px-4 py-3 text-right tabular-nums hidden sm:table-cell">{money(b.purchase_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
