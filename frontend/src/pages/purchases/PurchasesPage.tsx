import { useState, useEffect, useRef } from 'react';
import { purchasesApi } from '../../api/purchases';
import { inventoryApi } from '../../api/inventory';
import type { Purchase, Product, SupplierPaymentStatus } from '../../types';
import { Plus, Eye, RefreshCw, TruckIcon, FileText, Package, Banknote, Store } from 'lucide-react';
import toast from 'react-hot-toast';
import { addDays, format, parseISO, isValid } from 'date-fns';
import clsx from 'clsx';
import PageSearch from '../../components/PageSearch';
import { useAuth } from '../../context/AuthContext';
import SplitPaymentFields from '../../components/SplitPaymentFields';
import {
  defaultPaymentLines,
  formatMethodLabel,
  methodNeedsReference,
  paymentLinesToPayload,
  referencePlaceholder,
  sumPaymentLines,
  type PaymentLineInput,
  type SettlementMethod,
} from '../../utils/paymentMethods';

type GrnLine = {
  productId?: string;
  productName: string;
  unit: string;
  qty: number;
  onHand: number;
  unitCost: number;
  sellingPrice: number;
  /** No product_id — created in inventory when GRN is saved */
  isNew?: boolean;
};

const fmt = (n: number) => Number(n).toLocaleString(undefined, { minimumFractionDigits: 2 });

function paymentStatusBadge(status?: SupplierPaymentStatus) {
  switch (status) {
    case 'paid': return 'badge-green';
    case 'partial': return 'badge-yellow';
    case 'overdue': return 'badge-red';
    case 'unpaid': return 'badge-red';
    default: return 'badge-blue';
  }
}

function paymentStatusLabel(status?: SupplierPaymentStatus) {
  switch (status) {
    case 'paid': return 'Paid';
    case 'partial': return 'Partial';
    case 'overdue': return 'Overdue';
    case 'unpaid': return 'Unpaid';
    default: return '—';
  }
}

function formatDueDate(d?: string | null) {
  if (!d) return '—';
  const parsed = parseISO(d.length === 10 ? d : d.slice(0, 10));
  return isValid(parsed) ? format(parsed, 'dd/MM/yyyy') : d;
}

export default function PurchasesPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading,   setLoading]   = useState(false);
  const [from,      setFrom]      = useState(format(new Date(), 'yyyy-MM-01'));
  const [to,        setTo]        = useState(format(new Date(), 'yyyy-MM-dd'));
  const [page,      setPage]      = useState(1);
  const [total,     setTotal]     = useState(0);
  const [showNew,   setShowNew]   = useState(false);
  const [selected,  setSelected]  = useState<Purchase | null>(null);
  const [search,    setSearch]    = useState('');
  const [payFilter, setPayFilter] = useState<'all' | 'unpaid' | 'overdue'>('all');

  const fetch = async () => {
    setLoading(true);
    try {
      const res = await purchasesApi.list({
        from,
        to,
        q: search.trim() || undefined,
        payment_status: payFilter === 'all' ? undefined : payFilter,
        page,
        per_page: 20,
      });
      setPurchases(res.data);
      setTotal(res.meta.total);
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetch(); }, [from, to, page, payFilter]);

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); fetch(); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const openDetail = async (p: Purchase) => {
    try { setSelected(await purchasesApi.get(p.id)); } catch { setSelected(p); }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div>
          <h1 className="text-lg md:text-xl font-bold text-gray-800">Purchases / GRN</h1>
          <p className="text-xs text-gray-500 mt-0.5">One GRN per supplier invoice — add all products from that receipt together</p>
        </div>
        <div className="page-header-actions">
          <button onClick={() => setShowNew(true)} className="btn-primary text-sm">
            <Plus size={14} /> New GRN (invoice)
          </button>
        </div>
      </div>

      <div className="card p-3 flex flex-wrap gap-3 items-end">
        <PageSearch
          value={search}
          onChange={setSearch}
          placeholder="Search reference, supplier, notes…"
          className="min-w-[12rem] w-full sm:max-w-xs"
        />
        <div>
          <label className="label">From</label>
          <input type="date" className="input text-sm" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} />
        </div>
        <div>
          <label className="label">To</label>
          <input type="date" className="input text-sm" value={to} onChange={e => { setTo(e.target.value); setPage(1); }} />
        </div>
        <div>
          <label className="label">Payment</label>
          <select
            className="input text-sm"
            value={payFilter}
            onChange={e => { setPayFilter(e.target.value as 'all' | 'unpaid' | 'overdue'); setPage(1); }}
          >
            <option value="all">All</option>
            <option value="unpaid">Unpaid / partial</option>
            <option value="overdue">Overdue</option>
          </select>
        </div>
        <button onClick={fetch} className="btn-ghost text-sm"><RefreshCw size={13} /></button>
        <span className="text-xs text-gray-500 self-center pb-2">{total} records</span>
      </div>

      <div className="card overflow-hidden">
        <div className="table-scroll">
        <table className="w-full text-sm min-w-[760px]">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Reference</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Date</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide hidden sm:table-cell">Supplier</th>
              <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Items</th>
              <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Total</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide hidden md:table-cell">Due</th>
              <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Supplier pay</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={8} className="text-center py-8">
                <div className="w-6 h-6 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin mx-auto" />
              </td></tr>
            ) : purchases.length === 0 ? (
              <tr><td colSpan={8} className="text-center py-8 text-gray-500">
                <TruckIcon size={32} className="mx-auto mb-2 opacity-30" />
                No purchases found
              </td></tr>
            ) : purchases.map(p => (
              <tr key={p.id} className="table-row-hover">
                <td className="px-4 py-3 font-mono text-xs text-gray-700 font-semibold">{p.reference_no}</td>
                <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                  {format(new Date(p.created_at), 'dd/MM/yyyy')}
                </td>
                <td className="px-4 py-3 text-gray-700 hidden sm:table-cell">{p.supplier_name || '—'}</td>
                <td className="px-4 py-3 text-center text-gray-600 tabular-nums">
                  {p.line_count ?? p.lines?.length ?? '—'}
                </td>
                <td className="px-4 py-3 text-right font-semibold text-brand-copper tabular-nums">
                  KES {fmt(p.total)}
                </td>
                <td className="px-4 py-3 text-xs text-gray-600 hidden md:table-cell whitespace-nowrap">
                  {p.supplier_payment_status === 'paid' ? '—' : formatDueDate(p.due_date)}
                </td>
                <td className="px-4 py-3 text-center">
                  <span className={paymentStatusBadge(p.supplier_payment_status)}>
                    {paymentStatusLabel(p.supplier_payment_status)}
                  </span>
                  {(p.outstanding_amount ?? 0) > 0.01 && (
                    <p className="text-[10px] text-red-600 mt-0.5 tabular-nums">
                      KES {fmt(p.outstanding_amount ?? 0)}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => openDetail(p)} className="btn-icon" title="View">
                    <Eye size={14} />
                  </button>
                </td>
              </tr>
            ))}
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

      {showNew && <NewGRNModal onClose={() => { setShowNew(false); fetch(); }} />}

      {selected && (
        <PurchaseDetailModal
          purchase={selected}
          onClose={() => setSelected(null)}
          onUpdated={async () => {
            await fetch();
            try {
              setSelected(await purchasesApi.get(selected.id));
            } catch {
              /* keep current */
            }
          }}
        />
      )}
    </div>
  );
}

function PurchaseDetailModal({
  purchase,
  onClose,
  onUpdated,
}: {
  purchase: Purchase;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}) {
  const outstanding = Number(purchase.outstanding_amount ?? Math.max(0, purchase.total - (purchase.paid_amount ?? 0)));
  const canPay = outstanding > 0.01;
  const [paying, setPaying] = useState(false);
  const [payNote, setPayNote] = useState('');
  const [paymentLines, setPaymentLines] = useState<PaymentLineInput[]>(() => defaultPaymentLines(outstanding));

  useEffect(() => {
    if (outstanding > 0) setPaymentLines(defaultPaymentLines(outstanding));
  }, [purchase.id, outstanding]);

  const submitPay = async (e: React.FormEvent) => {
    e.preventDefault();
    const payments = paymentLinesToPayload(paymentLines);
    if (!payments.length) {
      toast.error('Add at least one payment line');
      return;
    }
    for (const p of payments) {
      if (methodNeedsReference(p.method as SettlementMethod) && !p.reference?.trim()) {
        toast.error(`Reference required for ${formatMethodLabel(p.method)}`);
        return;
      }
    }
    setPaying(true);
    try {
      await purchasesApi.pay(purchase.id, { payments, note: payNote || undefined });
      toast.success('Supplier payment recorded');
      setPayNote('');
      await onUpdated();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Payment failed');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
          <div>
            <h2 className="font-semibold text-gray-800 text-sm">{purchase.reference_no}</h2>
            {purchase.supplier_name && <p className="text-xs text-gray-500">{purchase.supplier_name}</p>}
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>
        <div className="p-5 space-y-4">
          <div className={clsx(
            'rounded-lg border p-3',
            canPay ? 'border-red-200 bg-red-50' : 'border-green-200 bg-green-50',
          )}>
            <div className="flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <p className="text-gray-600">GRN total</p>
                <p className="text-lg font-bold text-brand-copper">KES {fmt(purchase.total)}</p>
              </div>
              <div>
                <p className="text-gray-600">Paid</p>
                <p className="text-lg font-bold text-gray-800">KES {fmt(purchase.paid_amount ?? 0)}</p>
              </div>
              {canPay && (
                <div>
                  <p className="text-gray-600">Still owed</p>
                  <p className="text-lg font-bold text-red-700">KES {fmt(outstanding)}</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              <span className={paymentStatusBadge(purchase.supplier_payment_status)}>
                {paymentStatusLabel(purchase.supplier_payment_status)}
              </span>
              {purchase.payment_method && (
                <span className="badge-blue">{formatMethodLabel(purchase.payment_method)}</span>
              )}
              {canPay && purchase.due_date && (
                <span className="text-xs text-gray-700">
                  Pay by <strong>{formatDueDate(purchase.due_date)}</strong>
                  {purchase.supplier_payment_status === 'overdue' && (
                    <span className="text-red-600 font-semibold ml-1">(overdue)</span>
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 text-xs text-gray-600">
            <div>Received: <span className="text-gray-800 font-medium">{format(new Date(purchase.created_at), 'dd/MM/yyyy HH:mm')}</span></div>
            {purchase.payment_terms_days ? (
              <div>Terms: <span className="text-gray-800">{purchase.payment_terms_days} days</span></div>
            ) : null}
          </div>

          {purchase.payments && purchase.payments.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-700 mb-2">Payment history</p>
              <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
                {purchase.payments.map(py => (
                  <div key={py.id} className="px-3 py-2 text-xs flex justify-between gap-2">
                    <div>
                      <span className="font-medium text-gray-800">{formatMethodLabel(py.method)}</span>
                      {py.reference && <span className="text-gray-500 font-mono ml-2">{py.reference}</span>}
                      <p className="text-gray-400">{format(new Date(py.created_at), 'dd/MM/yyyy HH:mm')}</p>
                    </div>
                    <span className="font-semibold tabular-nums">KES {fmt(py.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {purchase.lines && (
            <div className="table-scroll">
              <table className="w-full text-xs min-w-[520px]">
                <thead><tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left py-1.5 px-2 text-gray-500 font-medium">Product</th>
                  <th className="text-right py-1.5 px-2 text-gray-500 font-medium">Qty</th>
                  <th className="text-right py-1.5 px-2 text-gray-500 font-medium">Line Total</th>
                </tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {purchase.lines.map(l => (
                    <tr key={l.id}>
                      <td className="py-1.5 px-2 text-gray-800">{l.product_name}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{l.quantity}</td>
                      <td className="py-1.5 px-2 text-right font-semibold tabular-nums">{fmt(l.line_total ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canPay && (
            <form onSubmit={submitPay} className="rounded-lg border border-amber-200 bg-amber-50/80 p-3 space-y-3">
              <p className="text-sm font-semibold text-amber-900 flex items-center gap-2">
                <Banknote size={16} />
                Pay supplier
              </p>
              <SplitPaymentFields
                total={outstanding}
                lines={paymentLines}
                onChange={setPaymentLines}
                disabled={paying}
              />
              <div>
                <label className="label">Note (optional)</label>
                <input className="input text-sm" value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="e.g. Part payment for March stock" />
              </div>
              <button type="submit" disabled={paying} className="btn-primary w-full justify-center text-sm">
                {paying ? 'Recording…' : 'Record payment'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function NewGRNModal({ onClose }: { onClose: () => void }) {
  const { branch, branches } = useAuth();
  const [branchId, setBranchId]   = useState<string>(branch?.id ?? '');
  const [supplier, setSupplier]   = useState('');
  const [refNo, setRefNo]         = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'credit' | 'cash' | 'mpesa' | 'bank'>('credit');
  const [paymentTermsDays, setPaymentTermsDays] = useState(30);
  const [paymentReference, setPaymentReference] = useState('');
  const [lines, setLines]         = useState<GrnLine[]>([]);
  const [search, setSearch]       = useState('');
  const [results, setResults]     = useState<Product[]>([]);
  const [loading, setLoading]     = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const branchLabel = branches.find(b => b.id === branchId)?.name
    ?? branch?.name
    ?? branchId;
  const isDifferentBranch = branch?.id && branchId && branchId !== branch.id;

  useEffect(() => {
    const t = setTimeout(async () => {
      if (!search.trim()) { setResults([]); return; }
      try {
        const res = await inventoryApi.list({
          q: search,
          per_page: 10,
          branch_id: isDifferentBranch ? branchId : undefined,
        });
        setResults(res.data);
      } catch (err: unknown) {
        toast.error((err as Error).message || 'Could not search inventory');
        setResults([]);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [search, branchId, isDifferentBranch]);

  useEffect(() => {
    setLines(prev => {
      if (!prev.length) return prev;
      toast('Branch changed — line items cleared', { icon: 'ℹ️' });
      return [];
    });
    setResults([]);
    setSearch('');
  }, [branchId]);

  const focusSearch = () => {
    setTimeout(() => searchRef.current?.focus(), 50);
  };

  const addLine = (p: Product) => {
    const idx = lines.findIndex(l => l.productId === p.id);
    if (idx >= 0) {
      setLines(prev => prev.map((l, i) => (i === idx ? { ...l, qty: l.qty + 1 } : l)));
      toast.success(`${p.name} — quantity increased`);
    } else {
      setLines(prev => [...prev, {
        productId: p.id,
        productName: p.name,
        unit: p.unit || 'pcs',
        qty: 1,
        onHand: Number(p.on_hand) || 0,
        unitCost: Number(p.cost_price) || 0,
        sellingPrice: Number(p.selling_price) || 0,
      }]);
      toast.success(`Added ${p.name} — add more items from same invoice`);
    }
    setSearch('');
    setResults([]);
    focusSearch();
  };

  const addCustomLine = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const idx = lines.findIndex(l => !l.productId && l.productName.toLowerCase() === trimmed.toLowerCase());
    if (idx >= 0) {
      setLines(prev => prev.map((l, i) => (i === idx ? { ...l, qty: l.qty + 1 } : l)));
      toast.success(`${trimmed} — quantity increased`);
    } else {
      setLines(prev => [...prev, {
        productName: trimmed,
        unit: 'pcs',
        qty: 1,
        onHand: 0,
        unitCost: 0,
        sellingPrice: 0,
        isNew: true,
      }]);
      toast.success(`${trimmed} added — will go to inventory when you save this GRN`);
    }
    setSearch('');
    setResults([]);
    focusSearch();
  };

  const updateLine = (index: number, patch: Partial<GrnLine>) => {
    setLines(prev => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  };

  const grnSubtotal = lines.reduce((s, l) => s + l.qty * (l.unitCost || 0), 0);
  const searchTrimmed = search.trim();
  const exactMatch = searchTrimmed
    ? results.find(r => r.name.toLowerCase() === searchTrimmed.toLowerCase())
    : undefined;
  const showAddNew = searchTrimmed.length >= 2 && !exactMatch;
  const newLineCount = lines.filter(l => !l.productId).length;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lines.length) { toast.error('Add at least one line'); return; }

    for (const l of lines) {
      if (l.qty <= 0) { toast.error(`Invalid quantity for ${l.productName}`); return; }
      if (l.unitCost <= 0) { toast.error(`Buy price required for ${l.productName}`); return; }
      if (l.sellingPrice <= 0) { toast.error(`Sell price required for ${l.productName}`); return; }
      if (l.sellingPrice < l.unitCost) { toast.error(`Sell price below buy price for ${l.productName}`); return; }
    }

    if ((paymentMethod === 'mpesa' || paymentMethod === 'bank') && !paymentReference.trim()) {
      toast.error(`Enter ${paymentMethod === 'mpesa' ? 'M-Pesa' : 'bank'} reference`);
      return;
    }

    setLoading(true);
    try {
      await purchasesApi.create({
        payment_method: paymentMethod,
        branch_id: isDifferentBranch ? branchId : undefined,
        supplier_name: supplier || undefined,
        reference_no:  refNo    || undefined,
        payment_terms_days: paymentMethod === 'credit' ? paymentTermsDays : undefined,
        payment_reference: (paymentMethod === 'mpesa' || paymentMethod === 'bank') ? paymentReference.trim() : undefined,
        lines: lines.map(l => ({
          product_id: l.productId,
          product_name: l.productName,
          unit: l.unit,
          quantity: l.qty,
          unit_cost: l.unitCost,
          selling_price: l.sellingPrice,
        })),
      });
      toast.success(
        isDifferentBranch
          ? `GRN saved to ${branchLabel} — stock updated there`
          : 'GRN saved — stock and prices updated in inventory'
      );
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto">
      <div className="card w-full max-w-3xl shadow-2xl max-h-[90vh] flex flex-col my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0 bg-white">
          <div>
            <h2 className="font-semibold text-gray-800 text-sm flex items-center gap-2">
              <FileText size={16} className="text-brand-copper" />
              Receive supplier invoice (GRN)
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">Enter invoice once, then add every product from that receipt</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>
        <form onSubmit={submit} className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
          <div className="rounded-xl border border-gray-200 bg-gray-50/80 p-3 space-y-2">
            <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide">1. Invoice details</p>
            {branches.length > 1 && (
              <div>
                <label className="label flex items-center gap-1.5">
                  <Store size={12} className="text-brand-copper" />
                  Receive into branch *
                </label>
                <select
                  className="input text-sm"
                  value={branchId}
                  onChange={e => setBranchId(e.target.value)}
                >
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name}{b.id === branch?.id ? ' (current)' : ''}
                    </option>
                  ))}
                </select>
                {isDifferentBranch ? (
                  <p className="text-[11px] text-amber-700 mt-1">
                    Stock & prices will update on <strong>{branchLabel}</strong> — not your current branch.
                  </p>
                ) : (
                  <p className="text-[11px] text-gray-500 mt-1">Choose another branch to receive stock there instead.</p>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="label">Supplier</label>
                <input className="input text-sm" placeholder="Supplier name" value={supplier} onChange={e => setSupplier(e.target.value)} />
              </div>
              <div>
                <label className="label">Supplier invoice no.</label>
                <input className="input text-sm font-mono" placeholder="e.g. INV-2024-001" value={refNo} onChange={e => setRefNo(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="label">Supplier payment</label>
                <select
                  className="input text-sm"
                  value={paymentMethod}
                  onChange={e => setPaymentMethod(e.target.value as 'credit' | 'cash' | 'mpesa' | 'bank')}
                >
                  <option value="credit">On credit (pay later)</option>
                  <option value="cash">Paid cash now</option>
                  <option value="mpesa">Paid M-Pesa now</option>
                  <option value="bank">Paid bank now</option>
                </select>
              </div>
              {paymentMethod === 'credit' ? (
                <div>
                  <label className="label">Pay within (days)</label>
                  <input
                    type="number"
                    min={1}
                    className="input text-sm"
                    value={paymentTermsDays}
                    onChange={e => setPaymentTermsDays(Math.max(1, Number(e.target.value) || 30))}
                  />
                  <p className="text-[10px] text-gray-500 mt-1">
                    Due by <strong>{format(addDays(new Date(), paymentTermsDays), 'dd/MM/yyyy')}</strong>
                  </p>
                </div>
              ) : (paymentMethod === 'mpesa' || paymentMethod === 'bank') ? (
                <div>
                  <label className="label">{paymentMethod === 'mpesa' ? 'M-Pesa' : 'Bank'} reference *</label>
                  <input
                    className="input text-sm font-mono"
                    required
                    value={paymentReference}
                    onChange={e => setPaymentReference(e.target.value)}
                    placeholder={referencePlaceholder(paymentMethod)}
                  />
                </div>
              ) : (
                <p className="text-xs text-gray-500 self-end pb-2">Marked as paid when GRN is saved.</p>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-700 uppercase tracking-wide flex items-center gap-1.5">
              <Package size={14} />
              2. Products on this invoice
              {lines.length > 0 && (
                <span className="badge-blue normal-case">{lines.length} item{lines.length !== 1 ? 's' : ''}</span>
              )}
            </p>
            <div className="relative flex gap-2">
              <input
                ref={searchRef}
                className="input text-sm flex-1 min-w-0"
                placeholder="Search product — or add a new one not in inventory…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (exactMatch) addLine(exactMatch);
                  else if (showAddNew) addCustomLine(searchTrimmed);
                  else if (results[0]) addLine(results[0]);
                }}
                autoFocus
              />
              {showAddNew && (
                <button
                  type="button"
                  onClick={() => addCustomLine(searchTrimmed)}
                  className="btn-primary shrink-0 text-xs px-3 py-2 flex items-center gap-1.5"
                  title={`Add "${searchTrimmed}" to this GRN and inventory`}
                >
                  <Plus size={15} />
                  Add
                </button>
              )}
              {results.length > 0 && (
                <div className="absolute top-full left-0 right-0 z-10 bg-white border border-gray-200 rounded-lg shadow-xl mt-1 max-h-48 overflow-y-auto">
                  {results.map(p => (
                    <button key={p.id} type="button" onClick={() => addLine(p)} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 border-b border-gray-50 last:border-0">
                      <div className="flex justify-between gap-2">
                        <span className="text-gray-800 font-medium">{p.name}</span>
                        <span className="text-gray-500 shrink-0 text-xs">
                          Stock: {p.on_hand} {p.unit}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-400 mt-0.5">
                        Buy KES {fmt(p.cost_price)} · Sell KES {fmt(p.selling_price)}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {showAddNew && (
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                <strong>&quot;{searchTrimmed}&quot;</strong> is not in inventory. Tap <strong>Add</strong> (or press Enter) — it will be created and stocked when you save this GRN.
              </p>
            )}

          {lines.length === 0 && (
            <div className="rounded-lg border-2 border-dashed border-gray-200 py-8 px-4 text-center text-sm text-gray-500">
              <Package size={28} className="mx-auto mb-2 opacity-40" />
              <p>Search and add each product from the supplier invoice.</p>
              <p className="text-xs mt-1 text-gray-400">Example: nails, cement, and paint on one receipt = one GRN with 3 lines.</p>
            </div>
          )}

          {lines.length > 0 && (
            <>
            <div className="table-scroll border border-gray-200 rounded-lg">
            <table className="w-full text-xs min-w-[640px]">
              <thead><tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left py-2 px-2 text-gray-500 font-medium">Product</th>
                <th className="text-right py-2 px-2 text-gray-500 font-medium">On Hand</th>
                <th className="text-center py-2 px-2 text-gray-500 font-medium w-16">Unit</th>
                <th className="text-center py-2 px-2 text-gray-500 font-medium w-20">Qty</th>
                <th className="text-right py-2 px-2 text-gray-500 font-medium w-24">Buy (KES)</th>
                <th className="text-right py-2 px-2 text-gray-500 font-medium w-24">Sell (KES)</th>
                <th className="text-right py-2 px-2 text-gray-500 font-medium w-24">Line Total</th>
                <th className="w-8" />
              </tr></thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((l, i) => {
                  const lineTotal = l.qty * (l.unitCost || 0);
                  const margin = l.unitCost > 0 && l.sellingPrice > 0
                    ? ((l.sellingPrice - l.unitCost) / l.unitCost) * 100
                    : null;
                  return (
                    <tr key={`${l.productId ?? 'new'}-${l.productName}-${i}`}>
                      <td className="py-2 px-2 text-gray-800 font-medium">
                        {l.productId ? (
                          <div>
                            <span>{l.productName}</span>
                            {margin !== null && (
                              <span className={clsx(
                                'block text-[10px] font-normal mt-0.5',
                                margin >= 0 ? 'text-green-600' : 'text-red-600'
                              )}>
                                Margin {margin >= 0 ? '+' : ''}{margin.toFixed(1)}%
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <input
                              className="input text-xs"
                              value={l.productName}
                              onChange={e => updateLine(i, { productName: e.target.value })}
                            />
                            <span className="badge-copper normal-case text-[10px]">New — added to inventory on save</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right text-gray-600 tabular-nums whitespace-nowrap">
                        {l.onHand} {l.unit}
                        {l.qty > 0 && (
                          <span className="block text-[10px] text-gray-400">
                            → {l.onHand + l.qty}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-1">
                        <input
                          className="input text-xs text-center w-full"
                          value={l.unit}
                          onChange={e => updateLine(i, { unit: e.target.value })}
                        />
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          className="input text-xs text-center w-full"
                          value={l.qty}
                          onChange={e => updateLine(i, { qty: Number(e.target.value) })}
                        />
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className="input text-xs text-right w-full"
                          value={l.unitCost}
                          onChange={e => updateLine(i, { unitCost: Number(e.target.value) })}
                        />
                      </td>
                      <td className="py-2 px-1">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className={clsx(
                            'input text-xs text-right w-full font-semibold',
                            l.sellingPrice > 0 && l.sellingPrice < l.unitCost && 'border-red-400'
                          )}
                          value={l.sellingPrice}
                          onChange={e => updateLine(i, { sellingPrice: Number(e.target.value) })}
                        />
                      </td>
                      <td className="py-2 px-2 text-right font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                        {fmt(lineTotal)}
                      </td>
                      <td className="py-2 pl-1 pr-2">
                        <button type="button" onClick={() => setLines(prev => prev.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600">×</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50 border-t border-gray-200">
                  <td colSpan={6} className="py-2 px-2 text-right text-xs font-semibold text-gray-600">GRN subtotal (cost)</td>
                  <td className="py-2 px-2 text-right text-sm font-bold text-brand-copper tabular-nums">KES {fmt(grnSubtotal)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            </div>

            <button
              type="button"
              onClick={focusSearch}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-dashed border-brand-copper/40 text-sm font-medium text-brand-copper hover:bg-brand-copper/5"
            >
              <Plus size={16} />
              Add another product to this invoice
            </button>
            </>
          )}
          </div>

          <div className="sticky bottom-0 bg-white border-t border-gray-100 pt-3 -mx-4 px-4 pb-1 flex flex-col sm:flex-row gap-2 shrink-0">
            <div className="flex-1 text-xs text-gray-600 self-center">
              {lines.length > 0 ? (
                <>
                  <strong>{lines.length}</strong> product line{lines.length !== 1 ? 's' : ''}
                  {newLineCount > 0 && (
                    <> · <strong className="text-amber-700">{newLineCount} new</strong> in inventory on save</>
                  )}
                  {' '}· Invoice total{' '}
                  <strong className="text-brand-copper">KES {fmt(grnSubtotal)}</strong>
                </>
              ) : (
                'Search inventory or add a new product, then save the GRN'
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="btn-secondary flex-1 sm:flex-none justify-center text-sm px-4">Cancel</button>
              <button type="submit" disabled={loading || !lines.length} className="btn-primary flex-1 sm:flex-none justify-center text-sm px-6">
                {loading ? 'Saving…' : `Save GRN (${lines.length} item${lines.length !== 1 ? 's' : ''})`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
