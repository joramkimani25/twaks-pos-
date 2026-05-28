import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { CalendarDays, Printer, RefreshCw, Receipt, Banknote, Smartphone, FileText, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { salesApi, type ShiftReport, type ShiftCashier } from '../../api/sales';
import { useAuth } from '../../context/AuthContext';
import { useReceiptSettings } from '../../hooks/useReceiptSettings';
import { getBranchLogo } from '../../utils/branchBranding';
import { buildShiftReportSlipHtml, formatReceiptPaymentMethodLabel, printThermalHtml } from '../../utils/thermalPrint';

function currency(n: number) {
  return `KES ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const METHOD_ICONS: Record<string, typeof Banknote> = {
  cash: Banknote,
  mpesa: Smartphone,
  cheque: FileText,
  bank: FileText,
  credit: FileText,
};

type ReportScope = 'mine' | 'branch' | 'cashier';

export default function SalesReportPage() {
  const { branch, user } = useAuth();
  const receiptSettings = useReceiptSettings(branch?.id);
  const canPickScope = user?.role === 'admin' || user?.role === 'manager';
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [scope, setScope] = useState<ReportScope>('mine');
  const [cashierId, setCashierId] = useState<string>('');
  const [cashiers, setCashiers] = useState<ShiftCashier[]>([]);
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params: { date: string; scope?: 'mine' | 'branch'; cashier_id?: string } = { date };
      if (!canPickScope) {
        params.scope = 'mine';
      } else if (scope === 'cashier' && cashierId) {
        params.cashier_id = cashierId;
      } else if (scope === 'mine') {
        params.scope = 'mine';
      } else {
        params.scope = 'branch';
      }
      setReport(await salesApi.shiftReport(params));
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load sales report');
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [date, scope, cashierId, canPickScope]);

  useEffect(() => {
    if (!canPickScope) return;
    let cancelled = false;
    salesApi.shiftCashiers({ date })
      .then(res => { if (!cancelled) setCashiers(res.cashiers); })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCashiers([]);
        toast.error((err as Error).message || 'Could not load cashier list');
      });
    return () => { cancelled = true; };
  }, [date, canPickScope]);

  useEffect(() => {
    if (scope !== 'cashier' || !cashiers.length) return;
    if (!cashiers.find(c => c.cashier_id === cashierId)) {
      setCashierId(cashiers[0].cashier_id);
    }
  }, [scope, cashiers, cashierId]);

  useEffect(() => {
    if (scope === 'cashier' && !cashierId) return;
    load();
  }, [load, scope, cashierId]);

  const printShiftReport = () => {
    if (!report) return;
    const logoSrc = receiptSettings?.logo_data_url || getBranchLogo(branch);
    const html = buildShiftReportSlipHtml({
      report,
      branch,
      settings: receiptSettings,
      logoSrc,
    });
    if (!printThermalHtml(html, `Shift Report ${report.date}`)) {
      toast.error('Allow pop-ups to print the shift report');
    }
  };

  const isToday = date === format(new Date(), 'yyyy-MM-dd');
  const selectedCashier = cashiers.find(c => c.cashier_id === cashierId);
  let scopeLabel: string;
  if (report?.scope === 'branch') {
    scopeLabel = 'All cashiers at this branch';
  } else if (scope === 'cashier') {
    scopeLabel = `Sales by · ${report?.cashier_name || selectedCashier?.cashier_name || 'cashier'}`;
  } else {
    scopeLabel = `Your sales · ${report?.cashier_name || user?.full_name || user?.username}`;
  }

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="page-header">
        <div>
          <h1 className="text-lg md:text-xl font-bold text-gray-800">Sales Report</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            End-of-shift summary — transactions and payment breakdown for thermal printing.
          </p>
        </div>
        <div className="page-header-actions flex-wrap gap-2">
          {canPickScope && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm">
                <button
                  type="button"
                  onClick={() => setScope('mine')}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    scope === 'mine'
                      ? 'bg-brand-copper text-white font-medium'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  My sales
                </button>
                <button
                  type="button"
                  onClick={() => setScope('branch')}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    scope === 'branch'
                      ? 'bg-brand-copper text-white font-medium'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  All cashiers
                </button>
                <button
                  type="button"
                  onClick={() => setScope('cashier')}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    scope === 'cashier'
                      ? 'bg-brand-copper text-white font-medium'
                      : 'text-gray-600 hover:bg-gray-50'
                  }`}
                  title="Filter the report by a specific cashier"
                >
                  By cashier
                </button>
              </div>
              {scope === 'cashier' && (
                <label className="flex items-center gap-2 text-sm text-gray-600 bg-white border border-gray-200 rounded-lg px-3 py-2">
                  <Users size={14} className="text-gray-400 shrink-0" />
                  <select
                    className="bg-transparent outline-none max-w-[180px]"
                    value={cashierId}
                    onChange={e => setCashierId(e.target.value)}
                    disabled={!cashiers.length}
                  >
                    {!cashiers.length && <option value="">No cashiers with sales</option>}
                    {cashiers.map(c => (
                      <option key={c.cashier_id} value={c.cashier_id}>
                        {c.cashier_name} · {c.transaction_count} tx · {currency(c.sales_total)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-gray-600 bg-white border border-gray-200 rounded-lg px-3 py-2">
            <CalendarDays size={14} className="text-gray-400 shrink-0" />
            <input
              type="date"
              className="bg-transparent outline-none"
              value={date}
              max={format(new Date(), 'yyyy-MM-dd')}
              onChange={e => setDate(e.target.value)}
            />
          </label>
          <button type="button" onClick={load} className="btn-ghost text-sm" disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={printShiftReport}
            disabled={!report || loading}
            className="btn-primary text-sm gap-1.5"
          >
            <Printer size={14} />
            Print shift receipt
          </button>
        </div>
      </div>

      {report && (
        <p className="text-xs text-gray-500">
          {scopeLabel}
          {isToday ? ' · Today' : ` · ${format(new Date(date + 'T12:00:00'), 'dd MMM yyyy')}`}
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="card p-4 col-span-2 sm:col-span-1">
          <p className="text-xs text-gray-500 uppercase tracking-wide">Transactions</p>
          <p className="text-2xl font-bold text-gray-900 mt-1">{report?.transaction_count ?? '—'}</p>
        </div>
        <div className="card p-4 col-span-2 sm:col-span-2">
          <p className="text-xs text-gray-500 uppercase tracking-wide">Total sales</p>
          <p className="text-2xl font-bold text-brand-copper mt-1">
            {report ? currency(report.sales_total) : '—'}
          </p>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100">
          <h2 className="text-sm font-semibold text-gray-800">Payment summary</h2>
        </div>
        {loading && !report ? (
          <p className="p-6 text-sm text-gray-500 text-center">Loading…</p>
        ) : !report?.payments.length ? (
          <p className="p-6 text-sm text-gray-500 text-center">No sales recorded for this date.</p>
        ) : (
          <div className="divide-y divide-gray-50">
            {report.payments.map(p => {
              const Icon = METHOD_ICONS[p.method] ?? Receipt;
              return (
                <div key={p.method} className="flex items-center justify-between px-4 py-3 gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-lg bg-brand-bg flex items-center justify-center shrink-0">
                      <Icon size={16} className="text-brand-copper" />
                    </span>
                    <div>
                      <p className="text-sm font-medium text-gray-800">{p.label}</p>
                      <p className="text-xs text-gray-500">{p.transaction_count} transaction{p.transaction_count !== 1 ? 's' : ''}</p>
                    </div>
                  </div>
                  <p className="text-sm font-semibold text-gray-900 shrink-0">{currency(p.amount)}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-800">Transactions</h2>
          <span className="text-xs text-gray-500">{report?.transactions.length ?? 0} listed</span>
        </div>
        {loading && !report ? (
          <p className="p-6 text-sm text-gray-500 text-center">Loading…</p>
        ) : !report?.transactions.length ? (
          <p className="p-6 text-sm text-gray-500 text-center">No transactions for this date.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                  <th className="px-4 py-2 font-medium">#</th>
                  <th className="px-4 py-2 font-medium">Receipt</th>
                  <th className="px-4 py-2 font-medium">Time</th>
                  <th className="px-4 py-2 font-medium">Payment</th>
                  <th className="px-4 py-2 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {report.transactions.map((tx, i) => (
                  <tr key={`${tx.receipt_no}-${i}`} className="border-b border-gray-50 last:border-0">
                    <td className="px-4 py-2.5 text-gray-400">{i + 1}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-gray-800">{tx.receipt_no}</td>
                    <td className="px-4 py-2.5 text-gray-600 whitespace-nowrap">
                      {format(new Date(tx.created_at), 'HH:mm')}
                    </td>
                    <td className="px-4 py-2.5 text-gray-600">
                      {(tx.payment_methods?.length ? tx.payment_methods : ['cash'])
                        .map(m => formatReceiptPaymentMethodLabel(m))
                        .join(' / ')}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium text-gray-900">
                      {currency(tx.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs text-gray-400 text-center pb-4">
        Use <strong>Print shift receipt</strong> at end of shift for your 80mm thermal printer.
      </p>
    </div>
  );
}
