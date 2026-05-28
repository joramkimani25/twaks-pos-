import { useEffect, useMemo, useState } from 'react';
import { reportsApi } from '../../api/reports';
import type { BusinessOverviewReport } from '../../types';
import {
  BarChart2,
  CalendarDays,
  DollarSign,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  TruckIcon,
} from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import PageSearch from '../../components/PageSearch';

type ReportTab = 'all' | 'pnl' | 'sales' | 'purchases' | 'expenses' | 'products';

export default function ReportsPage() {
  const [from, setFrom] = useState(format(new Date(), 'yyyy-MM-01'));
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [groupBy, setGroupBy] = useState<'day' | 'week' | 'month'>('day');
  const [tab, setTab] = useState<ReportTab>('all');
  const [data, setData] = useState<BusinessOverviewReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [productSearch, setProductSearch] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setData(await reportsApi.overview({ from, to, group_by: groupBy }));
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [from, to, groupBy]);

  const filteredTopProducts = useMemo(() => {
    if (!data) return [];
    const q = productSearch.trim().toLowerCase();
    if (!q) return data.top_products;
    return data.top_products.filter(p =>
      p.product_name.toLowerCase().includes(q) ||
      String(p.product_id).toLowerCase().includes(q)
    );
  }, [data, productSearch]);

  const formatted = useMemo(() => {
    if (!data) return null;
    const currency = (n: number) => `KES ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return {
      sales: currency(data.summary.sales_total),
      purchases: currency(data.summary.purchase_total),
      expenses: currency(data.summary.expense_total),
      cogs: currency(data.summary.estimated_cogs),
      gross: currency(data.summary.gross_profit),
      net: currency(data.summary.net_profit),
      avgSale: currency(data.sales.summary.avg_sale_value),
      discounts: currency(data.sales.summary.total_discounts),
      tax: currency(data.sales.summary.total_tax),
    };
  }, [data]);

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div>
          <h1 className="text-lg md:text-xl font-bold text-gray-800">Business Reports</h1>
          <p className="text-xs text-gray-500 mt-0.5">Professional consolidated report: P&L, sales, purchases, expenses and product performance.</p>
        </div>
        <div className="page-header-actions">
          <button onClick={() => window.print()} className="btn-secondary text-sm">Print Report</button>
          <button onClick={load} className="btn-ghost text-sm"><RefreshCw size={13} /></button>
        </div>
      </div>

      <div className="card p-3 flex flex-wrap gap-3 items-end">
        <PageSearch
          value={productSearch}
          onChange={setProductSearch}
          placeholder="Search products in report…"
          className="min-w-[12rem] w-full sm:max-w-xs"
        />
        <div><label className="label">From</label><input type="date" className="input text-sm" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input text-sm" value={to} onChange={e => setTo(e.target.value)} /></div>
        <div>
          <label className="label">Group Sales By</label>
          <select className="input text-sm" value={groupBy} onChange={e => setGroupBy(e.target.value as 'day' | 'week' | 'month')}>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
          </select>
        </div>
      </div>

      <div className="tabs-scroll flex gap-1 bg-white border border-gray-200 rounded-lg p-1 w-fit max-w-full shadow-sm">
        {([
          ['all', 'All', BarChart2],
          ['pnl', 'P&L', DollarSign],
          ['sales', 'Sales', ShoppingBag],
          ['purchases', 'Purchases', TruckIcon],
          ['expenses', 'Expenses', ReceiptText],
          ['products', 'Products', TrendingUp],
        ] as Array<[ReportTab, string, React.ElementType]>).map(([value, label, Icon]) => (
          <button
            key={value}
            onClick={() => setTab(value)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              tab === value ? 'bg-brand-copper text-white shadow-sm' : 'text-gray-500 hover:text-gray-800 hover:bg-gray-50'
            }`}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-8 h-8 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin" />
        </div>
      ) : !data || !formatted ? (
        <div className="card p-6 text-sm text-gray-500">No report data for this period.</div>
      ) : (
        <div className="space-y-4">
          <div className="card p-4 border-l-4 border-l-brand-copper">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="font-semibold text-gray-800">Consolidated Business Report</h2>
                <p className="text-xs text-gray-500 mt-1">
                  Period: {data.period.from} to {data.period.to} | Grouped by {data.period.group_by}
                </p>
              </div>
              <div className="text-xs text-gray-500 flex items-center gap-1.5">
                <CalendarDays size={13} /> Generated on {format(new Date(), 'dd/MM/yyyy HH:mm')}
              </div>
            </div>
          </div>

          {(tab === 'all' || tab === 'pnl') && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard icon={ShoppingBag} label="Net Sales" value={formatted.sales} color="blue" />
            <StatCard icon={TruckIcon} label="Purchases" value={formatted.purchases} color="yellow" />
            <StatCard icon={ReceiptText} label="Expenses" value={formatted.expenses} color="red" />
            <StatCard icon={DollarSign} label="Estimated COGS" value={formatted.cogs} color="copper" />
            <StatCard icon={TrendingUp} label="Gross Profit" value={formatted.gross} color="green" />
            <StatCard icon={data.summary.net_profit >= 0 ? TrendingUp : TrendingDown} label="Net Profit / Loss" value={formatted.net} color={data.summary.net_profit >= 0 ? 'green' : 'red'} />
            <StatCard icon={BarChart2} label="Sales Transactions" value={Number(data.sales.summary.total_transactions || 0).toLocaleString()} color="blue" />
            <StatCard icon={BarChart2} label="Expense Ratio" value={`${Number(data.summary.expense_ratio_pct || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`} color="yellow" />
            </div>
          )}

          {(tab === 'all' || tab === 'pnl') && (
            <div className="card p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Profit & Loss Summary</h3>
            <div className="table-scroll">
              <table className="w-full text-sm min-w-[420px]">
                <tbody className="divide-y divide-gray-100">
                  <tr><td className="py-2 text-gray-600">Sales Revenue</td><td className="py-2 text-right font-semibold text-gray-800">{formatted.sales}</td></tr>
                  <tr><td className="py-2 text-gray-600">Estimated Cost of Goods Sold (COGS)</td><td className="py-2 text-right font-semibold text-gray-800">{formatted.cogs}</td></tr>
                  <tr><td className="py-2 text-gray-700 font-semibold">Gross Profit</td><td className="py-2 text-right font-bold text-green-700">{formatted.gross}</td></tr>
                  <tr><td className="py-2 text-gray-600">Operating Expenses</td><td className="py-2 text-right font-semibold text-red-600">{formatted.expenses}</td></tr>
                  <tr><td className="py-2 text-gray-800 font-bold">Net Profit / Loss</td><td className={`py-2 text-right font-bold ${data.summary.net_profit >= 0 ? 'text-green-700' : 'text-red-700'}`}>{formatted.net}</td></tr>
                </tbody>
              </table>
            </div>
            </div>
          )}

          {(tab === 'all' || tab === 'sales') && (
            <div className="grid lg:grid-cols-2 gap-4">
              <BreakdownCard title="Sales by Payment Method" rows={data.sales.by_payment.map(r => ({ label: r.method, count: r.count, total: r.total }))} />
              <div className="card p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Sales Totals</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-gray-600">Transactions</span><span className="font-semibold text-gray-800">{Number(data.sales.summary.total_transactions || 0).toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-600">Average Sale</span><span className="font-semibold text-gray-800">{formatted.avgSale}</span></div>
                  <div className="flex justify-between"><span className="text-gray-600">Discounts</span><span className="font-semibold text-gray-800">{formatted.discounts}</span></div>
                  <div className="flex justify-between"><span className="text-gray-600">Tax</span><span className="font-semibold text-gray-800">{formatted.tax}</span></div>
                </div>
              </div>
            </div>
          )}

          {(tab === 'all' || tab === 'sales') && (
            <div className="card p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Sales Trend ({data.period.group_by})</h3>
            <div className="table-scroll">
              <table className="w-full text-sm min-w-[500px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left py-2 px-2 text-xs text-gray-500 font-medium uppercase">Period</th>
                    <th className="text-right py-2 px-2 text-xs text-gray-500 font-medium uppercase">Transactions</th>
                    <th className="text-right py-2 px-2 text-xs text-gray-500 font-medium uppercase">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {data.sales.by_period.map(r => (
                    <tr key={r.period} className="table-row-hover">
                      <td className="py-2 px-2 text-gray-700">{r.period}</td>
                      <td className="py-2 px-2 text-right text-gray-700">{Number(r.transactions).toLocaleString()}</td>
                      <td className="py-2 px-2 text-right font-semibold text-brand-copper">
                        KES {Number(r.revenue).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                  {data.sales.by_period.length === 0 && <tr><td colSpan={3} className="py-4 text-center text-gray-500">No sales trend data</td></tr>}
                </tbody>
              </table>
            </div>
            </div>
          )}

          {(tab === 'all' || tab === 'purchases') && (
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="card p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Purchase Totals</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-gray-600">Total Orders</span><span className="font-semibold text-gray-800">{Number(data.purchases.summary.total_orders || 0).toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-600">Total Spent</span><span className="font-semibold text-gray-800">{formatted.purchases}</span></div>
                </div>
              </div>
              <BreakdownCard title="Purchases by Method" rows={data.purchases.by_method.map(r => ({ label: r.method, count: r.count, total: r.total }))} />
            </div>
          )}

          {(tab === 'all' || tab === 'expenses') && (
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="card p-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Expense Totals</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-gray-600">Total Entries</span><span className="font-semibold text-gray-800">{Number(data.expenses.summary.total_expenses || 0).toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-gray-600">Total Expenses</span><span className="font-semibold text-gray-800">{formatted.expenses}</span></div>
                </div>
              </div>
              <BreakdownCard title="Expenses by Category" rows={data.expenses.by_category.map(r => ({ label: r.category, count: r.count, total: r.total }))} />
              <BreakdownCard title="Expenses by Payment Method" rows={data.expenses.by_method.map(r => ({ label: r.method, count: r.count, total: r.total }))} />
            </div>
          )}

          {(tab === 'all' || tab === 'products') && (
            <div className="card p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Top Products by Revenue</h3>
            <div className="table-scroll">
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left py-2 px-2 text-xs text-gray-500 font-medium uppercase">#</th>
                    <th className="text-left py-2 px-2 text-xs text-gray-500 font-medium uppercase">Product</th>
                    <th className="text-right py-2 px-2 text-xs text-gray-500 font-medium uppercase">Qty Sold</th>
                    <th className="text-right py-2 px-2 text-xs text-gray-500 font-medium uppercase">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredTopProducts.map((p, i) => (
                    <tr key={`${p.product_id}-${i}`} className="table-row-hover">
                      <td className="py-2 px-2 text-gray-400 font-semibold">{i + 1}</td>
                      <td className="py-2 px-2 text-gray-800 font-medium">{p.product_name}</td>
                      <td className="py-2 px-2 text-right text-gray-700">{Number(p.qty_sold).toLocaleString()}</td>
                      <td className="py-2 px-2 text-right font-semibold text-brand-copper">
                        KES {Number(p.revenue).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                  {filteredTopProducts.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-gray-500">{productSearch.trim() ? 'No matching products' : 'No product data'}</td></tr>}
                </tbody>
              </table>
            </div>
            </div>
          )}

          {(tab === 'all' || tab === 'pnl') && (
            <div className="card p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-2">Report Notes</h3>
            <ul className="text-xs text-gray-500 space-y-1 list-disc pl-4">
              <li>Net Sales uses completed sales totals within selected period.</li>
              <li>Estimated COGS uses sold quantity multiplied by current product cost price.</li>
              <li>Net Profit/Loss = Gross Profit - Expenses.</li>
              <li>Purchases are shown separately as cash outflow tracking.</li>
            </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, color }: { icon: React.ElementType; label: string; value: string; color: string }) {
  const colors: Record<string, string> = {
    copper: 'border-l-4 border-l-brand-copper',
    blue:   'border-l-4 border-l-blue-400',
    green:  'border-l-4 border-l-green-500',
    yellow: 'border-l-4 border-l-yellow-400',
    red:    'border-l-4 border-l-red-400',
  };
  const iconColors: Record<string, string> = {
    copper: 'text-brand-copper bg-brand-copper/10',
    blue:   'text-blue-500 bg-blue-50',
    green:  'text-green-600 bg-green-50',
    yellow: 'text-yellow-600 bg-yellow-50',
    red:    'text-red-500 bg-red-50',
  };
  return (
    <div className={`card p-4 ${colors[color]}`}>
      <div className="flex items-center gap-2 mb-2">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${iconColors[color]}`}>
          <Icon size={14} />
        </span>
        <span className="text-xs text-gray-500 font-medium">{label}</span>
      </div>
      <p className="text-xl font-bold text-gray-800">{value}</p>
    </div>
  );
}

function BreakdownCard({ title, rows }: { title: string; rows: Array<{ label: string; count: number; total: number }> }) {
  return (
    <div className="card p-4">
      <h3 className="text-sm font-semibold text-gray-700 mb-3">{title}</h3>
      <div className="space-y-2">
        {rows.map(r => (
          <div key={`${title}-${r.label}`} className="flex justify-between items-center py-1.5 border-b border-gray-50 last:border-0">
            <span className="text-sm text-gray-700 capitalize font-medium">{r.label || 'N/A'}</span>
            <div className="text-right">
              <p className="text-sm font-bold text-brand-copper">
                KES {Number(r.total).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
              <p className="text-xs text-gray-500">{Number(r.count).toLocaleString()} records</p>
            </div>
          </div>
        ))}
        {rows.length === 0 && <p className="text-gray-500 text-sm text-center">No data</p>}
      </div>
    </div>
  );
}
