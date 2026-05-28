import { useEffect, useState } from 'react';
import { salesApi, type CreditCustomerSummary, type CreditCustomerInvoice, type CreditStatementEntry } from '../../api/sales';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { Plus, Banknote, Pencil } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getBranchLogo } from '../../utils/branchBranding';
import PageSearch from '../../components/PageSearch';
import SplitPaymentFields from '../../components/SplitPaymentFields';
import { defaultPaymentLines, paymentLinesToPayload, sumPaymentLines, type PaymentLineInput } from '../../utils/paymentMethods';

export default function CreditsPage() {
  const { branch, isManager, isAdmin } = useAuth();
  const canAddCredit = isManager || isAdmin;
  const canEditCustomer = isManager || isAdmin;
  const [items, setItems] = useState<CreditCustomerSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<CreditCustomerSummary | null>(null);
  const [detailRows, setDetailRows] = useState<CreditCustomerInvoice[]>([]);
  const [statementRows, setStatementRows] = useState<CreditStatementEntry[]>([]);
  const [paying, setPaying] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [editCustomer, setEditCustomer] = useState<CreditCustomerSummary | null>(null);

  const fetchCustomers = async () => {
    setLoading(true);
    try {
      const res = await salesApi.creditCustomers({ q: query || undefined, page, per_page: 20 });
      setItems(res.data);
      setTotal(res.meta.total);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load credit customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchCustomers(); }, [page]);
  useEffect(() => {
    const t = setTimeout(() => { setPage(1); fetchCustomers(); }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const openCustomer = async (row: CreditCustomerSummary) => {
    setSelected(row);
    try {
      const detail = await salesApi.creditCustomerDetail(row.id);
      setDetailRows(detail.invoices);
      setStatementRows(detail.statement ?? []);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load customer credit detail');
      setDetailRows([]);
      setStatementRows([]);
    }
  };

  const onPaid = async () => {
    await fetchCustomers();
    if (selected) {
      await openCustomer(selected);
    }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <h1 className="text-lg md:text-xl font-bold text-gray-800">Credit Customers</h1>
        <div className="page-header-actions">
          <button onClick={fetchCustomers} className="btn-ghost text-sm">Refresh</button>
          <button onClick={() => setShowAdd(true)} className="btn-primary text-sm">
            <Plus size={14} /> Add Customer
          </button>
        </div>
      </div>

      <div className="card p-3 flex flex-wrap items-center gap-3">
        <PageSearch
          value={query}
          onChange={setQuery}
          placeholder="Search customer name, phone, or ID…"
          className="min-w-[12rem] flex-1"
        />
        <span className="text-xs text-gray-500 whitespace-nowrap">{total} customer(s)</span>
      </div>

      <div className="card overflow-hidden">
        <div className="table-scroll">
          <table className="w-full text-sm min-w-[800px]">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Customer</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Phone</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Location</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">ID Number</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Account</th>
                <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Open Invoices</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Next Due</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Outstanding</th>
                <th className="px-4 py-3 w-20" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={9} className="text-center py-8 text-gray-500">Loading…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={9} className="text-center py-8 text-gray-500">No credit customers found</td></tr>
              ) : items.map(row => (
                <tr key={row.id} className="hover:bg-gray-50/80">
                  <td className="px-4 py-3 font-semibold text-gray-800">{row.name}</td>
                  <td className="px-4 py-3 text-gray-600">{row.phone || '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{row.location || '—'}</td>
                  <td className="px-4 py-3 text-gray-600">{row.id_number || '—'}</td>
                  <td className="px-4 py-3 text-gray-700">
                    <div className="font-mono text-xs">{row.account_no || 'Not created'}</div>
                    <div className="text-[10px] text-gray-500">
                      Terms: {row.payment_terms_days || 30}d • Limit: KES {Number(row.credit_limit || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center text-gray-700">{row.open_invoices}</td>
                  <td className="px-4 py-3 text-gray-600">{row.next_due_date ? format(new Date(row.next_due_date), 'dd/MM/yyyy') : '—'}</td>
                  <td className="px-4 py-3 text-right font-bold text-red-700">
                    KES {Number(row.outstanding_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      {canEditCustomer && (
                        <button
                          type="button"
                          onClick={() => setEditCustomer(row)}
                          className="btn-ghost text-xs px-2"
                          title="Edit customer"
                        >
                          <Pencil size={14} />
                        </button>
                      )}
                      <button type="button" onClick={() => openCustomer(row)} className="btn-secondary text-xs">View</button>
                    </div>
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

      {showAdd && (
        <AddCreditCustomerModal
          onClose={() => setShowAdd(false)}
          onCreated={async (created) => {
            setShowAdd(false);
            await fetchCustomers();
            await openCustomer(created);
          }}
        />
      )}

      {editCustomer && (
        <EditCreditCustomerModal
          customer={editCustomer}
          onClose={() => setEditCustomer(null)}
          onSaved={async (updated) => {
            setEditCustomer(null);
            await fetchCustomers();
            if (selected?.id === updated.id) {
              setSelected(updated);
              await openCustomer(updated);
            }
          }}
        />
      )}

      {selected && (
        <CreditCustomerModal
          customer={selected}
          invoices={detailRows}
          statement={statementRows}
          paying={paying}
          setPaying={setPaying}
          onClose={() => setSelected(null)}
          onPaid={onPaid}
          branchId={branch?.id}
          branchName={branch?.name}
          canAddCredit={canAddCredit}
          canEditCustomer={canEditCustomer}
          onEdit={() => setEditCustomer(selected)}
        />
      )}
    </div>
  );
}

function AddCreditCustomerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (customer: CreditCustomerSummary) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [creditLimit, setCreditLimit] = useState(0);
  const [creditAmount, setCreditAmount] = useState(0);
  const [termsDays, setTermsDays] = useState(30);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { toast.error('Customer name is required'); return; }
    if (creditLimit > 0 && creditAmount > creditLimit) {
      toast.error('Credit amount cannot exceed credit limit');
      return;
    }

    setSaving(true);
    try {
      const created = await salesApi.createCreditCustomer({
        name: name.trim(),
        phone: phone.trim() || undefined,
        location: location.trim() || undefined,
        id_number: idNumber.trim() || undefined,
        credit_limit: Math.max(0, creditLimit),
        credit_amount: Math.max(0, creditAmount),
        payment_terms_days: Math.max(1, termsDays),
        notes: notes.trim() || undefined,
      });
      toast.success('Credit customer added');
      await onCreated(created);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to add credit customer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">Add Credit Customer</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="label">Full Name *</label>
            <input className="input text-sm" required value={name} onChange={e => setName(e.target.value)} placeholder="Customer name" />
          </div>
          <div>
            <label className="label">Phone</label>
            <input className="input text-sm" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Optional — e.g. 0712345678" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Location</label>
              <input className="input text-sm" value={location} onChange={e => setLocation(e.target.value)} placeholder="Optional" />
            </div>
            <div>
              <label className="label">ID Number</label>
              <input className="input text-sm" value={idNumber} onChange={e => setIdNumber(e.target.value)} placeholder="Optional" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Credit Limit (KES)</label>
              <input type="number" min={0} step="0.01" className="input text-sm" value={creditLimit} onChange={e => setCreditLimit(Number(e.target.value))} />
            </div>
            <div>
              <label className="label">Credit Amount (KES)</label>
              <input type="number" min={0} step="0.01" className="input text-sm" value={creditAmount} onChange={e => setCreditAmount(Number(e.target.value))} placeholder="Opening balance" />
              <p className="text-[10px] text-gray-500 mt-1">Initial invoice / amount owed (optional)</p>
            </div>
          </div>
          <div>
            <label className="label">Payment Terms (days)</label>
            <input type="number" min={1} step={1} className="input text-sm w-full sm:w-40" value={termsDays} onChange={e => setTermsDays(Number(e.target.value))} />
          </div>
          <div>
            <label className="label">Notes</label>
            <input className="input text-sm" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" />
          </div>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center text-sm">
              {saving ? 'Saving…' : 'Add Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function EditCreditCustomerModal({
  customer,
  onClose,
  onSaved,
}: {
  customer: CreditCustomerSummary;
  onClose: () => void;
  onSaved: (customer: CreditCustomerSummary) => Promise<void>;
}) {
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone || '');
  const [location, setLocation] = useState(customer.location || '');
  const [idNumber, setIdNumber] = useState(customer.id_number || '');
  const [creditLimit, setCreditLimit] = useState(Number(customer.credit_limit || 0));
  const [termsDays, setTermsDays] = useState(Number(customer.payment_terms_days || 30));
  const [status, setStatus] = useState<'active' | 'suspended' | 'closed'>(customer.account_status || 'active');
  const [notes, setNotes] = useState(customer.account_notes || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void salesApi.creditCustomerDetail(customer.id).then(detail => {
      if (cancelled) return;
      const c = detail.customer as CreditCustomerSummary & { account_notes?: string | null };
      if (c.account_notes) setNotes(c.account_notes);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [customer.id]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Customer name is required');
      return;
    }
    setSaving(true);
    try {
      const updated = await salesApi.updateCreditCustomer(customer.id, {
        name: name.trim(),
        phone: phone.trim() || undefined,
        location: location.trim() || undefined,
        id_number: idNumber.trim() || undefined,
        credit_limit: Math.max(0, creditLimit),
        payment_terms_days: Math.max(1, termsDays),
        status,
        notes: notes.trim() || undefined,
      });
      toast.success('Credit customer updated');
      await onSaved(updated);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to update customer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white">
          <h2 className="font-semibold text-gray-800 text-sm">Edit Credit Customer</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="label">Full Name *</label>
            <input className="input text-sm" required value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Phone</label>
            <input className="input text-sm" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Optional" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Location</label>
              <input className="input text-sm" value={location} onChange={e => setLocation(e.target.value)} />
            </div>
            <div>
              <label className="label">ID Number</label>
              <input className="input text-sm" value={idNumber} onChange={e => setIdNumber(e.target.value)} />
            </div>
          </div>
          {customer.account_no && (
            <p className="text-xs text-gray-500 font-mono">Account: {customer.account_no}</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Credit Limit (KES)</label>
              <input type="number" min={0} step="0.01" className="input text-sm" value={creditLimit} onChange={e => setCreditLimit(Number(e.target.value))} />
            </div>
            <div>
              <label className="label">Payment Terms (days)</label>
              <input type="number" min={1} step={1} className="input text-sm" value={termsDays} onChange={e => setTermsDays(Number(e.target.value))} />
            </div>
          </div>
          <div>
            <label className="label">Account Status</label>
            <select className="input text-sm" value={status} onChange={e => setStatus(e.target.value as 'active' | 'suspended' | 'closed')}>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="closed">Closed</option>
            </select>
          </div>
          <div>
            <label className="label">Notes</label>
            <input className="input text-sm" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" />
          </div>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center text-sm">
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CreditCustomerModal({
  customer,
  invoices,
  statement,
  paying,
  setPaying,
  onClose,
  onPaid,
  branchId,
  branchName,
  canAddCredit,
  canEditCustomer,
  onEdit,
}: {
  customer: CreditCustomerSummary;
  invoices: CreditCustomerInvoice[];
  statement: CreditStatementEntry[];
  paying: boolean;
  setPaying: (value: boolean) => void;
  onClose: () => void;
  onPaid: () => Promise<void>;
  branchId?: string;
  branchName?: string;
  canAddCredit?: boolean;
  canEditCustomer?: boolean;
  onEdit?: () => void;
}) {
  const [note, setNote] = useState('');
  const [addCreditAmount, setAddCreditAmount] = useState(0);
  const [addCreditReason, setAddCreditReason] = useState('');
  const [addingCredit, setAddingCredit] = useState(false);
  const [paymentLines, setPaymentLines] = useState<PaymentLineInput[]>(() => defaultPaymentLines(0));

  const outstanding = invoices
    .filter(i => i.status === 'open')
    .reduce((sum, i) => sum + Number(i.outstanding_amount || 0), 0);

  useEffect(() => {
    if (outstanding > 0) {
      setPaymentLines(defaultPaymentLines(outstanding));
    }
  }, [customer.id, outstanding]);

  const payTotal = sumPaymentLines(paymentLines);

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const payments = paymentLinesToPayload(paymentLines);
    if (!payments.length) {
      toast.error('Add at least one payment line');
      return;
    }
    setPaying(true);
    try {
      const res = await salesApi.creditCustomerPay(customer.id, {
        payments,
        note: note || undefined,
      });
      toast.success(`Applied KES ${Number(res.applied_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}`);
      setPaymentLines(defaultPaymentLines(outstanding));
      setNote('');
      await onPaid();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to apply payment');
    } finally {
      setPaying(false);
    }
  };

  const submitAddCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addCreditAmount <= 0) {
      toast.error('Enter a credit amount greater than zero');
      return;
    }
    if (!addCreditReason.trim()) {
      toast.error('Reason is required for the statement');
      return;
    }
    setAddingCredit(true);
    try {
      const res = await salesApi.addCreditToCustomer(customer.id, {
        amount: addCreditAmount,
        reason: addCreditReason.trim(),
      });
      toast.success(`Credit KES ${Number(res.credit_amount).toLocaleString()} added — ${res.receipt_no}`);
      setAddCreditAmount(0);
      setAddCreditReason('');
      await onPaid();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to add credit');
    } finally {
      setAddingCredit(false);
    }
  };

  const escHtml = (value: unknown): string =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');

  const printStatement = () => {
    const logoUrl = `${window.location.origin}${getBranchLogo({ id: branchId, name: branchName })}`;
    let running = 0;
    const rows = statement.map((ev, idx) => {
      const amt = Number(ev.amount || 0);
      const isCredit = ev.event_type === 'credit';
      running += isCredit ? amt : -amt;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${escHtml(format(new Date(ev.event_time), 'dd/MM/yyyy HH:mm'))}</td>
          <td>${escHtml(isCredit ? 'Credit Issued' : 'Payment')}</td>
          <td>${escHtml(ev.receipt_no)}</td>
          <td>${escHtml(isCredit ? (ev.reason || '—') : `${(ev.method || '').toUpperCase()}${ev.reference ? ` • ${ev.reference}` : ''}`)}</td>
          <td style="text-align:right;">${isCredit ? `KES ${Number(amt).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : '—'}</td>
          <td style="text-align:right;">${!isCredit ? `KES ${Number(amt).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : '—'}</td>
          <td style="text-align:right;font-weight:700;">KES ${running.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
        </tr>
      `;
    }).join('');

    const w = window.open('', '_blank', 'width=1100,height=800');
    if (!w) {
      toast.error('Allow popups to print statement');
      return;
    }
    w.document.open();
    w.document.write(`
      <html>
      <head>
        <title>Credit Statement - ${escHtml(customer.name)}</title>
        <style>
          @page { margin: 14mm; }
          body { font-family: Arial, sans-serif; color: #111; font-size: 12px; }
          .head { display:flex; gap:12px; align-items:center; border-bottom:2px solid #d4a35f; padding-bottom:10px; margin-bottom:12px; }
          .head img { width:60px; height:60px; object-fit:contain; }
          .title { margin:0; font-size:20px; font-weight:700; }
          .sub { margin:2px 0; color:#444; font-size:11px; }
          .meta { margin: 8px 0 12px; padding:10px; background:#f7f7f7; border:1px solid #e5e5e5; }
          .meta p { margin: 2px 0; font-size: 11px; }
          table { width:100%; border-collapse:collapse; }
          th, td { border:1px solid #ddd; padding:6px; font-size:11px; }
          th { background:#f3f3f3; text-transform:uppercase; font-size:10px; }
          .footer { margin-top: 10px; border-top:1px solid #ddd; padding-top:6px; color:#555; font-size:10px; display:flex; justify-content:space-between; }
        </style>
      </head>
      <body>
        <div class="head">
          <img src="${logoUrl}" alt="logo" />
          <div>
            <h1 class="title">T-WAKAS HARDWARE</h1>
            <p class="sub">Customer Credit Statement</p>
            <p class="sub">Branch: ${escHtml(branchName || '—')}</p>
          </div>
        </div>

        <div class="meta">
          <p><strong>Customer:</strong> ${escHtml(customer.name)}</p>
          <p><strong>Phone:</strong> ${escHtml(customer.phone || '—')}</p>
          <p><strong>Account No:</strong> ${escHtml(customer.account_no || '—')}</p>
          <p><strong>Generated:</strong> ${escHtml(format(new Date(), 'dd/MM/yyyy HH:mm'))}</p>
        </div>

        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Date</th>
              <th>Type</th>
              <th>Receipt</th>
              <th>Reason / Method</th>
              <th>Credit</th>
              <th>Payment</th>
              <th>Running Balance</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="8" style="text-align:center;">No statement entries</td></tr>'}
          </tbody>
        </table>

        <div class="footer">
          <span>System generated statement</span>
          <span>T-WAKAS HARDWARE POS</span>
        </div>
      </body>
      </html>
    `);
    w.document.close();
    w.focus();
    w.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-3xl max-h-[85vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-gray-800 text-sm truncate">{customer.name}</h2>
            <p className="text-xs text-gray-500 truncate">
              {customer.phone || 'No phone'}
              {customer.location ? ` • ${customer.location}` : ''}
              {customer.account_status && customer.account_status !== 'active' ? (
                <span className="ml-1 capitalize">({customer.account_status})</span>
              ) : null}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {canEditCustomer && onEdit && (
              <button type="button" onClick={onEdit} className="btn-secondary text-xs gap-1">
                <Pencil size={13} /> Edit
              </button>
            )}
            <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg px-1">&times;</button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-lg border border-red-200 bg-red-50 p-3">
            <p className="text-xs text-gray-600">Outstanding balance</p>
            <p className="text-xl font-bold text-red-700">KES {outstanding.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
            <p className="text-xs text-gray-500 mb-1">Credit account</p>
            <p className="font-mono text-xs text-gray-600">{customer.account_no || '—'}</p>
            <p className="text-gray-700 mt-1">
              Limit: <strong>KES {Number(customer.credit_limit || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
              {' · '}Terms: <strong>{customer.payment_terms_days || 30} days</strong>
            </p>
            {canEditCustomer && onEdit && (
              <button type="button" onClick={onEdit} className="text-xs text-brand-copper font-semibold mt-2 hover:underline">
                Edit customer details
              </button>
            )}
          </div>

          {canAddCredit && (
            <form onSubmit={submitAddCredit} className="rounded-lg border border-amber-200 bg-amber-50/80 p-3 space-y-3">
              <p className="text-sm font-semibold text-amber-900 flex items-center gap-2">
                <Banknote size={16} />
                Add credit (manager / admin)
              </p>
              <p className="text-xs text-amber-800">Increases customer balance and appears on the statement with your reason.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Credit amount (KES) *</label>
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    required
                    className="input text-sm"
                    value={addCreditAmount || ''}
                    onChange={e => setAddCreditAmount(Number(e.target.value))}
                    placeholder="e.g. 5000"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="label">Reason *</label>
                  <input
                    className="input text-sm"
                    required
                    value={addCreditReason}
                    onChange={e => setAddCreditReason(e.target.value)}
                    placeholder="e.g. Goods taken on credit, price adjustment…"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={addingCredit}
                className="btn-primary justify-center text-sm bg-amber-700 hover:bg-amber-800 border-amber-700"
              >
                {addingCredit ? 'Adding…' : 'Add credit to account'}
              </button>
            </form>
          )}

          <form onSubmit={submitPayment} className="space-y-3">
            <p className="text-sm text-gray-600">
              Outstanding balance:{' '}
              <strong className="text-red-700">
                KES {outstanding.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </strong>
            </p>
            <SplitPaymentFields
              total={outstanding}
              lines={paymentLines}
              onChange={setPaymentLines}
              disabled={paying}
            />
            <div>
              <label className="label">Note</label>
              <input value={note} onChange={e => setNote(e.target.value)} className="input text-sm" placeholder="Optional note" />
            </div>
            <button type="submit" disabled={paying || payTotal <= 0} className="btn-primary justify-center text-sm min-h-[42px] w-full md:w-auto">
              {paying ? 'Applying…' : `Apply payment (KES ${payTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })})`}
            </button>
          </form>

          <div className="table-scroll">
            <table className="w-full text-xs min-w-[620px]">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left px-3 py-2">Receipt</th>
                  <th className="text-left px-3 py-2">Date</th>
                  <th className="text-right px-3 py-2">Credit</th>
                  <th className="text-right px-3 py-2">Paid</th>
                  <th className="text-right px-3 py-2">Outstanding</th>
                    <th className="text-left px-3 py-2">Due Date</th>
                  <th className="text-center px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {invoices.length === 0 ? (
                    <tr><td colSpan={7} className="text-center py-6 text-gray-500">No credit invoices</td></tr>
                ) : invoices.map(inv => (
                  <tr key={inv.id}>
                    <td className="px-3 py-2 font-mono">{inv.receipt_no}</td>
                    <td className="px-3 py-2 text-gray-600">{format(new Date(inv.created_at), 'dd/MM/yyyy HH:mm')}</td>
                    <td className="px-3 py-2 text-right">{Number(inv.credit_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    <td className="px-3 py-2 text-right text-green-700">{Number(inv.paid_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    <td className="px-3 py-2 text-right font-semibold text-red-700">{Number(inv.outstanding_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                      <td className="px-3 py-2 text-gray-600">{inv.due_date ? format(new Date(inv.due_date), 'dd/MM/yyyy') : '—'}</td>
                    <td className="px-3 py-2 text-center">
                      <span className={inv.status === 'paid' ? 'badge-green' : 'badge-yellow'}>{inv.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-gray-800">Statement (Credits and Payments)</h3>
              <button type="button" onClick={printStatement} className="btn-secondary text-xs">
                Print Statement
              </button>
            </div>
            <div className="table-scroll">
              <table className="w-full text-xs min-w-[760px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-left px-3 py-2">Type</th>
                    <th className="text-left px-3 py-2">Receipt</th>
                    <th className="text-left px-3 py-2">Reason / Method</th>
                    <th className="text-right px-3 py-2">Credit</th>
                    <th className="text-right px-3 py-2">Payment</th>
                    <th className="text-right px-3 py-2">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {statement.length === 0 ? (
                    <tr><td colSpan={7} className="text-center py-6 text-gray-500">No statement entries</td></tr>
                  ) : (() => {
                    let running = 0;
                    return statement.map((ev, idx) => {
                      const amt = Number(ev.amount || 0);
                      const isCredit = ev.event_type === 'credit';
                      running += isCredit ? amt : -amt;
                      return (
                        <tr key={`${ev.sale_id}-${ev.event_type}-${idx}`}>
                          <td className="px-3 py-2 text-gray-600">{format(new Date(ev.event_time), 'dd/MM/yyyy HH:mm')}</td>
                          <td className="px-3 py-2">
                            <span className={isCredit ? 'badge-yellow' : 'badge-green'}>
                              {isCredit ? 'Credit Issued' : 'Payment'}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono">{ev.receipt_no}</td>
                          <td className="px-3 py-2 text-gray-600 max-w-[200px]">
                            {isCredit
                              ? (ev.reason || '—')
                              : `${(ev.method || '').toUpperCase()}${ev.reference ? ` • ${ev.reference}` : ''}`}
                          </td>
                          <td className="px-3 py-2 text-right text-amber-700">{isCredit ? Number(amt).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '—'}</td>
                          <td className="px-3 py-2 text-right text-green-700">{!isCredit ? Number(amt).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '—'}</td>
                          <td className="px-3 py-2 text-right font-semibold text-red-700">{running.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
