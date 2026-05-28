import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Plus, RefreshCw, ReceiptText } from 'lucide-react';
import toast from 'react-hot-toast';
import { expensesApi } from '../../api/expenses';
import type { Expense } from '../../types';
import PageSearch from '../../components/PageSearch';

const PAYMENT_METHODS: Array<'cash' | 'mpesa' | 'bank' | 'credit' | 'other'> = [
  'cash',
  'mpesa',
  'bank',
  'credit',
  'other',
];

export default function ExpensesPage() {
  const [items, setItems] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [from, setFrom] = useState(format(new Date(), 'yyyy-MM-01'));
  const [to, setTo] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  const [expenseDate, setExpenseDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [category, setCategory] = useState('General');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mpesa' | 'bank' | 'credit' | 'other'>('cash');
  const [referenceNo, setReferenceNo] = useState('');

  const totalPages = useMemo(() => Math.max(1, Math.ceil(total / 20)), [total]);

  const fetchExpenses = async () => {
    setLoading(true);
    try {
      const res = await expensesApi.list({ from, to, q: q.trim() || undefined, page, per_page: 20 });
      setItems(res.data);
      setTotal(res.meta.total);
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchExpenses(); }, [from, to, page]);

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); fetchExpenses(); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) { toast.error('Description is required'); return; }
    if (amount <= 0) { toast.error('Amount must be greater than zero'); return; }

    setSubmitting(true);
    try {
      await expensesApi.create({
        expense_date: expenseDate,
        category: category.trim() || 'General',
        description: description.trim(),
        amount,
        payment_method: paymentMethod,
        reference_no: referenceNo.trim() || undefined,
      });
      toast.success('Expense recorded');
      setDescription('');
      setAmount(0);
      setReferenceNo('');
      await fetchExpenses();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <h1 className="text-lg md:text-xl font-bold text-gray-800">Expenses</h1>
      </div>

      <form onSubmit={submit} className="card p-3 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-2">
          <div>
            <label className="label">Date</label>
            <input type="date" className="input text-sm" value={expenseDate} onChange={e => setExpenseDate(e.target.value)} />
          </div>
          <div>
            <label className="label">Category</label>
            <input className="input text-sm" value={category} onChange={e => setCategory(e.target.value)} placeholder="General" />
          </div>
          <div className="md:col-span-2">
            <label className="label">Description</label>
            <input className="input text-sm" value={description} onChange={e => setDescription(e.target.value)} placeholder="What was paid for?" />
          </div>
          <div>
            <label className="label">Amount</label>
            <input type="number" min="0.01" step="0.01" className="input text-sm" value={amount || ''} onChange={e => setAmount(Number(e.target.value))} />
          </div>
          <div>
            <label className="label">Method</label>
            <select className="input text-sm" value={paymentMethod} onChange={e => setPaymentMethod(e.target.value as 'cash' | 'mpesa' | 'bank' | 'credit' | 'other')}>
              {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m.toUpperCase()}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
          <div>
            <label className="label">Reference</label>
            <input className="input text-sm" value={referenceNo} onChange={e => setReferenceNo(e.target.value)} placeholder="Optional" />
          </div>
          <div className="md:col-span-3 flex justify-end">
            <button type="submit" className="btn-primary text-sm" disabled={submitting}>
              <Plus size={14} /> {submitting ? 'Saving...' : 'Add Expense'}
            </button>
          </div>
        </div>
      </form>

      <div className="card p-3 flex flex-wrap gap-3 items-end">
        <div>
          <label className="label">From</label>
          <input type="date" className="input text-sm" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" className="input text-sm" value={to} onChange={e => { setTo(e.target.value); setPage(1); }} />
        </div>
        <PageSearch
          value={q}
          onChange={setQ}
          placeholder="Category, description, reference…"
          className="min-w-[12rem] w-full sm:max-w-xs"
        />
        <button onClick={fetchExpenses} className="btn-ghost text-sm"><RefreshCw size={13} /></button>
        <span className="text-xs text-gray-500">{total} records</span>
      </div>

      <div className="card overflow-hidden">
        <div className="table-scroll">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Date</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Category</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Description</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Method</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Reference</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={6} className="text-center py-8">
                  <div className="w-6 h-6 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin mx-auto" />
                </td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-8 text-gray-500">
                  <ReceiptText size={30} className="mx-auto mb-2 opacity-30" />
                  No expenses found
                </td></tr>
              ) : items.map(e => (
                <tr key={e.id} className="table-row-hover">
                  <td className="px-4 py-3 text-xs text-gray-700 whitespace-nowrap">{format(new Date(e.expense_date), 'dd/MM/yyyy')}</td>
                  <td className="px-4 py-3 text-gray-700">{e.category}</td>
                  <td className="px-4 py-3 text-gray-700">{e.description}</td>
                  <td className="px-4 py-3"><span className="badge-blue">{e.payment_method.toUpperCase()}</span></td>
                  <td className="px-4 py-3 text-gray-600">{e.reference_no || '—'}</td>
                  <td className="px-4 py-3 text-right font-semibold text-gray-800">{e.amount.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > 20 && (
          <div className="flex justify-center gap-2 px-4 py-3 border-t border-gray-100">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary text-xs py-1.5">Prev</button>
            <span className="text-xs text-gray-500 self-center">Page {page} of {totalPages}</span>
            <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="btn-secondary text-xs py-1.5">Next</button>
          </div>
        )}
      </div>
    </div>
  );
}
