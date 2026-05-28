import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { salesApi } from '../../api/sales';
import type { Sale } from '../../types';
import { Eye, XCircle, RefreshCw, Printer, CheckCircle2, FileText, FileType2, ShoppingCart } from 'lucide-react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import MarkPaidModal from '../../components/MarkPaidModal';
import { useAuth } from '../../context/AuthContext';
import { getBranchLogo } from '../../utils/branchBranding';
import PageSearch from '../../components/PageSearch';
import { buildSaleCopySlipHtml, printThermalHtml } from '../../utils/thermalPrint';
import { useReceiptSettings } from '../../hooks/useReceiptSettings';

const SPECIAL_BRANCHES = new Set(['TTWO', 'TWAKAS', 'KABUCHOGEE']);

function normalizeBranchName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function formatReceiptBranchName(name?: string): string {
  const base = (name || 'T-WAKAS').trim();
  if (base.toUpperCase().includes('HARDWARE')) return base;
  return `${base} HARDWARE`;
}

export default function SalesHistoryPage() {
  const navigate = useNavigate();
  const { branch } = useAuth();
  const receiptSettings = useReceiptSettings(branch?.id);
  const [sales,    setSales]   = useState<Sale[]>([]);
  const [loading,  setLoading] = useState(false);
  const [from,     setFrom]    = useState(format(new Date(), 'yyyy-MM-01'));
  const [to,       setTo]      = useState(format(new Date(), 'yyyy-MM-dd'));
  const [search,   setSearch]  = useState('');
  const [page,     setPage]    = useState(1);
  const [total,    setTotal]   = useState(0);
  const [selected, setSelected]= useState<Sale | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingWord, setExportingWord] = useState(false);
  const [markPaidSale, setMarkPaidSale] = useState<Sale | null>(null);
  const [markPaidLoading, setMarkPaidLoading] = useState(false);

  const fetchSales = async () => {
    setLoading(true);
    try {
      const res = await salesApi.list({ from, to, q: search.trim() || undefined, page, per_page: 20 });
      setSales(res.data);
      setTotal(res.meta.total);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load sales');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchSales(); }, [from, to, page]);

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); fetchSales(); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const voidSale = async (id: string) => {
    if (!confirm('Are you sure you want to void this sale? Stock will be restored.')) return;
    try {
      await salesApi.void(id);
      toast.success('Sale voided');
      fetchSales();
      setSelected(null);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to void sale');
    }
  };

  const submitMarkPaid = async (payload: { payments: Array<{ method: string; amount: number; reference?: string }> }) => {
    if (!markPaidSale) return;
    setMarkPaidLoading(true);
    try {
      await salesApi.markPaid(markPaidSale.id, payload);
      toast.success('Payment marked as paid');
      setMarkPaidSale(null);
      fetchSales();
      if (selected?.id === markPaidSale.id) {
        const detail = await salesApi.get(markPaidSale.id);
        setSelected(detail);
      }
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to mark paid');
    } finally {
      setMarkPaidLoading(false);
    }
  };

  const printCopy = async (sale: Sale) => {
    let detail = sale;
    if (!sale.lines?.length) {
      try {
        detail = await salesApi.get(sale.id);
      } catch {
        // use list row as-is
      }
    }
    const logoPath = getBranchLogo(branch);
    const logoSrc = receiptSettings?.logo_data_url
      || (logoPath.startsWith('http') ? logoPath : `${window.location.origin}${logoPath}`);
    const html = buildSaleCopySlipHtml({
      sale: detail,
      branch,
      settings: receiptSettings,
      logoSrc,
      servedBy: detail.served_by,
    });
    const ok = printThermalHtml(html, `${detail.receipt_no} - Copy`);
    if (!ok) toast.error('Allow popups to print receipt copy');
  };

  const approveQuotation = (sale: Sale) => {
    navigate('/pos', { state: { loadQuotationId: sale.id } });
  };

  const openDetail = async (sale: Sale) => {
    try {
      const detail = await salesApi.get(sale.id);
      setSelected(detail);
    } catch { setSelected(sale); }
  };

  const getAllSalesForRange = async (): Promise<Sale[]> => {
    const all: Sale[] = [];
    let p = 1;
    while (true) {
      const res = await salesApi.list({ from, to, page: p, per_page: 100 });
      all.push(...res.data);
      if (p >= res.meta.pages || res.data.length === 0) break;
      p += 1;
    }
    return all;
  };

  const escHtml = (value: unknown): string =>
    String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');

  const buildSalesExportHtml = (records: Sale[], type: 'PDF' | 'WORD'): string => {
    const logoUrl = `${window.location.origin}${getBranchLogo(branch)}`;
    const rows = records.map((s, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escHtml(s.receipt_no)}</td>
        <td>${escHtml(format(new Date(s.created_at), 'dd/MM/yyyy HH:mm'))}</td>
        <td>${escHtml(s.customer_name || 'Walk-in')}</td>
        <td>${escHtml((s.primary_payment_method || (s.payment_methods?.[0] ?? '—')).toUpperCase())}</td>
        <td>${escHtml(s.payment_status || 'paid')}</td>
        <td style="text-align:right;">KES ${Number(s.total).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
      </tr>
    `).join('');
    const grandTotal = records.reduce((sum, s) => sum + Number(s.total || 0), 0);
    const generated = format(new Date(), 'dd/MM/yyyy HH:mm');
    return `
      <html>
      <head>
        <meta charset="utf-8" />
        <title>T-WAKAS Sales Report ${escHtml(from)} to ${escHtml(to)}</title>
        <style>
          @page { margin: 18mm; }
          body { font-family: Arial, sans-serif; font-size: 12px; color: #111; }
          .letterhead { border-bottom: 2px solid #c27d2f; padding-bottom: 8px; margin-bottom: 12px; display: flex; gap: 12px; align-items: center; }
          .letterhead-logo { width: 58px; height: 58px; object-fit: contain; flex-shrink: 0; }
          .letterhead-text { flex: 1; }
          .title { font-size: 18px; margin: 0; font-weight: 700; letter-spacing: 0.2px; }
          .sub { margin: 2px 0 0; color: #555; font-size: 11px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th, td { border: 1px solid #ddd; padding: 6px; font-size: 11px; }
          th { background: #f6f6f6; text-transform: uppercase; font-size: 10px; letter-spacing: 0.3px; }
          tfoot td { font-weight: 700; }
          .footer { margin-top: 16px; border-top: 1px solid #ddd; padding-top: 8px; font-size: 10px; color: #666; display:flex; justify-content:space-between; }
        </style>
      </head>
      <body>
        <div class="letterhead">
          <img src="${logoUrl}" class="letterhead-logo" alt="T-WAKAS logo" />
          <div class="letterhead-text">
            <h1 class="title">T-WAKAS HARDWARE POS</h1>
            <p class="sub">Official Sales Report (${type})</p>
            <p class="sub">Period: ${escHtml(from)} to ${escHtml(to)}</p>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Receipt</th>
              <th>Date</th>
              <th>Customer</th>
              <th>Payment Type</th>
              <th>Payment Status</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="7" style="text-align:center;">No sales found</td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="6">Grand Total</td>
              <td style="text-align:right;">KES ${grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
            </tr>
          </tfoot>
        </table>
        <div class="footer">
          <span>Generated: ${escHtml(generated)}</span>
          <span>T-WAKAS HARDWARE POS - Controlled Report</span>
        </div>
      </body>
      </html>
    `;
  };

  const exportSalesPdf = async () => {
    setExportingPdf(true);
    try {
      const records = await getAllSalesForRange();
      const html = buildSalesExportHtml(records, 'PDF');
      const w = window.open('', '_blank', 'width=1100,height=800');
      if (!w) {
        toast.error('Allow popups to export PDF');
        return;
      }
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      // Browser print dialog allows saving this fixed report as PDF.
      w.print();
      toast.success('PDF layout opened. Choose "Save as PDF" in print dialog.');
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to prepare PDF export');
    } finally {
      setExportingPdf(false);
    }
  };

  const exportSalesWord = async () => {
    setExportingWord(true);
    try {
      const records = await getAllSalesForRange();
      const html = buildSalesExportHtml(records, 'WORD');
      const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const stamp = new Date().toISOString().slice(0, 10);
      a.download = `sales-report-${from}-to-${to}-${stamp}.doc`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Word report downloaded');
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to export Word');
    } finally {
      setExportingWord(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <h1 className="text-lg md:text-xl font-bold text-gray-800">Sales History</h1>
        <div className="page-header-actions">
          <button onClick={exportSalesPdf} disabled={exportingPdf || exportingWord} className="btn-secondary text-sm">
            <FileType2 size={14} />
            {exportingPdf ? 'Preparing…' : 'Export PDF'}
          </button>
          <button onClick={exportSalesWord} disabled={exportingPdf || exportingWord} className="btn-secondary text-sm">
            <FileText size={14} />
            {exportingWord ? 'Preparing…' : 'Export Word'}
          </button>
          <button onClick={fetchSales} className="btn-ghost text-sm">
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 flex flex-wrap gap-3 items-end">
        <PageSearch
          value={search}
          onChange={setSearch}
          placeholder="Search receipt, customer, phone…"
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
        <div className="text-xs text-gray-500 self-center">{total} records</div>
      </div>

      {/* Table */}
      {/* Mobile cards */}
      <div className="md:hidden space-y-2">
        {loading ? (
          <div className="card p-8 text-center text-gray-500">Loading…</div>
        ) : sales.length === 0 ? (
          <div className="card p-8 text-center text-gray-500">No sales found</div>
        ) : sales.map(s => (
          <div key={s.id} className="card p-4 space-y-2">
            <div className="flex justify-between items-start gap-2">
              <div>
                <p className="font-mono text-xs font-bold text-gray-800">{s.receipt_no}</p>
                <p className="text-xs text-gray-500">{format(new Date(s.created_at), 'dd/MM/yyyy HH:mm')}</p>
              </div>
              <p className="font-bold text-brand-copper text-sm">KES {Number(s.total).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
            </div>
            <p className="text-sm text-gray-700">{s.customer_name || 'Walk-in'}</p>
            <p className="text-xs text-gray-500">Served by: {s.served_by || '—'}</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="badge-blue">{(s.primary_payment_method || (s.payment_methods?.[0] ?? '—')).toUpperCase()}</span>
                <span className={
                  s.status === 'quotation' ? 'badge-blue' :
                  s.status === 'converted' ? 'badge-copper' :
                  s.payment_status === 'waiting_payment' || s.payment_status === 'partially_paid' ? 'badge-yellow' :
                  s.status === 'voided' ? 'badge-red' : 'badge-green'
                }>
                {s.status === 'quotation' ? 'quotation' : (s.payment_status || s.status)}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={() => openDetail(s)} className="btn-secondary text-xs min-h-[44px] flex-1 justify-center"><Eye size={14} /> View</button>
              {s.status === 'quotation' && (
                <button onClick={() => approveQuotation(s)} className="btn-primary text-xs min-h-[44px] flex-1 justify-center">
                  <ShoppingCart size={14} /> Sell
                </button>
              )}
              {(s.payment_status === 'paid' || (!s.payment_status && s.status === 'completed')) && (
                <button onClick={() => printCopy(s)} className="btn-secondary text-xs min-h-[44px] flex-1 justify-center"><Printer size={14} /> Copy</button>
              )}
              {s.payment_status === 'waiting_payment' && (
                <button onClick={() => setMarkPaidSale(s)} className="btn-primary text-xs min-h-[44px] flex-1 justify-center"><CheckCircle2 size={14} /> Pay</button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden hidden md:block">
        <div className="table-scroll">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Receipt No</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Date & Time</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Customer</th>
              <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Served By</th>
              <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Payment Type</th>
              <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Total</th>
              <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Status</th>
              <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Payment</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={9} className="text-center py-8 text-gray-600">
                <div className="w-6 h-6 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin mx-auto" />
              </td></tr>
            ) : (sales ?? []).length === 0 ? (
              <tr><td colSpan={9} className="text-center py-8 text-gray-600">No sales found</td></tr>
            ) : (sales ?? []).map(s => (
              <tr key={s.id} className="table-row-hover">
                <td className="px-4 py-3 font-mono text-xs text-gray-700 font-semibold">{s.receipt_no}</td>
                <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                  {format(new Date(s.created_at), 'dd/MM/yyyy HH:mm')}
                </td>
                <td className="px-4 py-3 text-gray-700">{s.customer_name || '—'}</td>
                <td className="px-4 py-3 text-gray-700">{s.served_by || '—'}</td>
                <td className="px-4 py-3 text-center">
                  <span className="badge-blue">{(s.primary_payment_method || (s.payment_methods?.[0] ?? '—')).toUpperCase()}</span>
                </td>
                <td className="px-4 py-3 text-right font-semibold text-brand-copper">
                  KES {Number(s.total).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </td>
                <td className="px-4 py-3 text-center">
                  <span className={
                    s.status === 'completed' ? 'badge-green' :
                    s.status === 'quotation' ? 'badge-blue' :
                    s.status === 'converted' ? 'badge-copper' :
                    s.status === 'voided'    ? 'badge-red'   : 'badge-yellow'
                  }>
                    {s.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-center">
                  <span className={
                    s.payment_status === 'waiting_payment' || s.payment_status === 'partially_paid' ? 'badge-yellow' :
                    s.payment_status === 'voided' ? 'badge-red' : 'badge-green'
                  }>
                    {s.payment_status || 'paid'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1 justify-end">
                    <button onClick={() => openDetail(s)} className="btn-icon" title="View">
                      <Eye size={14} />
                    </button>
                    {(s.payment_status === 'paid' || (!s.payment_status && s.status === 'completed')) && (
                      <button onClick={() => printCopy(s)} className="btn-icon" title="Print receipt copy">
                        <Printer size={14} />
                      </button>
                    )}
                    {s.status === 'quotation' && (
                      <button onClick={() => approveQuotation(s)} className="btn-icon text-brand-copper" title="Load to POS and sell">
                        <ShoppingCart size={14} />
                      </button>
                    )}
                    {s.payment_status === 'waiting_payment' && (
                      <button onClick={() => setMarkPaidSale(s)} className="btn-icon text-green-600" title="Mark paid">
                        <CheckCircle2 size={12} />
                      </button>
                    )}
                    {s.status === 'completed' && (
                      <button onClick={() => voidSale(s.id)} className="btn-icon text-red-500" title="Void">
                        <XCircle size={14} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        {/* Pagination */}
        {total > 20 && (
          <div className="flex justify-center gap-2 px-4 py-3 border-t border-gray-100">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary text-xs py-1.5">Prev</button>
            <span className="text-xs text-gray-500 self-center">Page {page}</span>
            <button disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)} className="btn-secondary text-xs py-1.5">Next</button>
          </div>
        )}
      </div>

      {/* Detail modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="card w-full max-w-lg shadow-2xl max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white">
              <h2 className="font-semibold text-gray-800 text-sm">{selected.receipt_no}</h2>
              <button onClick={() => setSelected(null)}><XCircle size={18} className="text-gray-400 hover:text-gray-600" /></button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-gray-500">Date: </span><span className="text-gray-800 font-medium">{format(new Date(selected.created_at), 'dd/MM/yyyy HH:mm')}</span></div>
                <div><span className="text-gray-500">Status: </span><span className={selected.status === 'completed' ? 'text-green-600 font-semibold' : 'text-red-600 font-semibold'}>{selected.status}</span></div>
                <div><span className="text-gray-500">Payment Type: </span><span className="text-gray-800 font-semibold">{(selected.primary_payment_method || (selected.payment_methods?.[0] ?? '—')).toUpperCase()}</span></div>
                <div><span className="text-gray-500">Payment Status: </span><span className={selected.payment_status === 'waiting_payment' || selected.payment_status === 'partially_paid' ? 'text-amber-700 font-semibold' : 'text-green-700 font-semibold'}>{selected.payment_status || 'paid'}</span></div>
                {selected.credit_amount != null && (
                  <>
                    <div><span className="text-gray-500">Credit Amount: </span><span className="text-gray-800 font-semibold">KES {Number(selected.credit_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
                    <div><span className="text-gray-500">Paid Amount: </span><span className="text-green-700 font-semibold">KES {Number(selected.paid_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
                    <div><span className="text-gray-500">Outstanding: </span><span className="text-red-700 font-semibold">KES {Number(selected.outstanding_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
                  </>
                )}
                {selected.customer_name && <div><span className="text-gray-500">Customer: </span><span className="text-gray-800">{selected.customer_name}</span></div>}
                {selected.customer_phone && <div><span className="text-gray-500">Phone: </span><span className="text-gray-800">{selected.customer_phone}</span></div>}
                <div><span className="text-gray-500">Served By: </span><span className="text-gray-800">{selected.served_by || '—'}</span></div>
              </div>
              {selected.lines && (
                <div className="table-scroll -mx-1">
                <table className="w-full text-xs min-w-[320px]">
                  <thead><tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left py-1.5 text-gray-500 font-medium">Item</th>
                    <th className="text-right py-1.5 text-gray-500 font-medium">Qty</th>
                    <th className="text-right py-1.5 text-gray-500 font-medium">Price</th>
                    <th className="text-right py-1.5 text-gray-500 font-medium">Total</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {selected.lines.map(l => (
                      <tr key={l.id}>
                        <td className="py-1.5 text-gray-800">
                          <div>{l.product_name}</div>
                          {Number((l.discount_amount ?? l.line_discount_amount ?? (Number(l.quantity) * Number(l.unit_price) * (Number(l.discount_pct || 0) / 100))) || 0) > 0 && (
                            <div className="text-[10px] text-blue-600">
                              Discount: KES {Number(l.discount_amount ?? l.line_discount_amount ?? (Number(l.quantity) * Number(l.unit_price) * (Number(l.discount_pct || 0) / 100))).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </div>
                          )}
                          {l.line_note && (
                            <div className="text-[10px] text-gray-500 italic">Note: {l.line_note}</div>
                          )}
                        </td>
                        <td className="py-1.5 text-right text-gray-600">{l.quantity}</td>
                        <td className="py-1.5 text-right text-gray-600">{Number(l.unit_price).toLocaleString()}</td>
                        <td className="py-1.5 text-right text-brand-copper font-semibold">{Number(l.line_total).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
              <div className="pt-2 border-t border-gray-200 flex justify-between font-bold text-sm">
                <span className="text-gray-800">TOTAL</span>
                <span className="text-brand-copper">KES {Number(selected.total).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
              {selected.payments && selected.payments.length > 0 && (
                <div className="text-xs text-gray-500">
                  Payments: {selected.payments.map(p => `${p.method} KES ${Number(p.amount).toLocaleString()}`).join(', ')}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                {selected.status === 'quotation' && (
                  <button
                    onClick={() => { approveQuotation(selected); setSelected(null); }}
                    className="btn-primary text-xs min-h-[44px]"
                  >
                    <ShoppingCart size={12} /> Approve &amp; sell on POS
                  </button>
                )}
                {(selected.payment_status === 'paid' || (!selected.payment_status && selected.status === 'completed')) && (
                  <button onClick={() => printCopy(selected)} className="btn-secondary text-xs">
                    <Printer size={12} /> Print copy
                  </button>
                )}
                {selected.payment_status === 'waiting_payment' && (
                  <button onClick={() => setMarkPaidSale(selected)} className="btn-primary text-xs min-h-[44px]">
                    <CheckCircle2 size={12} /> Mark paid
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {markPaidSale && (
        <MarkPaidModal
          sale={markPaidSale}
          loading={markPaidLoading}
          onClose={() => setMarkPaidSale(null)}
          onConfirm={submitMarkPaid}
        />
      )}
    </div>
  );
}
