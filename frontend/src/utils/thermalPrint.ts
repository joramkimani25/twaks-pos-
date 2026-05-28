import { format } from 'date-fns';
import type { ReceiptSettings } from '../api/backoffice';
import type { Branch } from '../types';
import type { Sale, SaleLine } from '../types';
import type { ShiftReport } from '../api/sales';

const SPECIAL_BRANCHES = new Set(['TTWO', 'TWAKAS', 'KABUCHOGEE']);

function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function fmtMoney(n: number): string {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2 });
}

function normalizeBranchName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function formatReceiptBranchName(name?: string): string {
  const base = (name || 'T-WAKAS').trim();
  if (base.toUpperCase().includes('HARDWARE')) return base;
  return `${base} HARDWARE`;
}

/** Display label for a payment method on printed receipts (unpaid credit → pending). */
export function formatReceiptPaymentMethodLabel(method: string): string {
  const m = String(method || '').toLowerCase();
  if (m === 'credit') return 'PENDING';
  if (m === 'mpesa' || m === 'm-pesa') return 'M-PESA';
  if (m === 'cheque' || m === 'check') return 'CHEQUE';
  if (m === 'bank' || m === 'bank_transfer') return 'BANK';
  if (!m) return 'CASH';
  return m.toUpperCase();
}

export function formatReceiptPaymentMethodsLabel(methods: string[]): string {
  const unique = Array.from(new Set(methods.map(m => String(m || '').toLowerCase()).filter(Boolean)));
  if (!unique.length) return 'CASH';
  return unique.map(formatReceiptPaymentMethodLabel).join(' / ');
}

export function formatReceiptDocumentTitle(
  documentType: 'sale' | 'quotation',
  paymentMethods: string[],
): string {
  if (documentType === 'quotation') return 'QUOTATION';
  const methods = paymentMethods.map(m => String(m || '').toLowerCase());
  if (methods.includes('credit')) return 'INVOICE RECEIPT';
  return 'CASH SALE RECEIPT';
}

export function isInvoiceReceipt(paymentMethods: string[]): boolean {
  return paymentMethods.some(m => String(m || '').toLowerCase() === 'credit');
}

/** HTML row for total credit balance due (invoice receipts). */
export function creditBalanceDueRowHtml(balance: number | null | undefined): string {
  const amount = Number(balance);
  if (!Number.isFinite(amount) || amount < 0.005) return '';
  return `<div class="rct-total-row rct-credit-due"><span>Credit balance due</span><span>KES ${fmtMoney(amount)}</span></div>`;
}

function lineDiscountAmount(line: SaleLine): number {
  return Number(
    line.line_discount_amount
    ?? line.discount_amount
    ?? (Number(line.quantity) * Number(line.unit_price) * (Number(line.discount_pct || 0) / 100))
  ) || 0;
}

/** Professional 80mm thermal receipt CSS — matches classic POS slip style. */
export const THERMAL_SLIP_PRINT_CSS = `  @page { margin: 2mm 3mm; size: 80mm auto; }
  html, body {
    margin: 0; padding: 0;
    background: #fff; color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 17px;
    line-height: 1.5;
    font-weight: 400;
    color: #000;
  }
  .thermal-slip {
    width: 80mm;
    max-width: 80mm;
    margin: 0 auto;
    padding: 6px 8px 0;
    color: #000 !important;
  }
  .thermal-slip * { color: #000 !important; visibility: visible !important; }

  /* ── Logo ── */
  .rct-logo {
    display: block;
    margin: 0 auto 10px;
    height: 92px; width: auto;
    max-width: 200px;
    object-fit: contain;
    filter: none !important;
  }

  /* ── Layout helpers ── */
  .rct-center { text-align: center; }
  .rct-mb1    { margin-bottom: 4px; }

  /* ── Store header ── */
  .rct-store-name {
    font-size: 22px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0 0 5px;
    line-height: 1.22;
  }
  .rct-sub {
    font-size: 15px;
    font-weight: 400;
    margin: 3px 0;
    line-height: 1.42;
  }

  /* ── Separators ── */
  .rct-rule       { border-top: 1px solid #000; margin: 4px 0; }
  .rct-rule-light { border-top: 1px solid #bbb; margin: 3px 0; }

  /* ── Receipt type title ── */
  .rct-title {
    font-size: 19px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: 6px 0 7px;
  }

  /* ── Meta rows ── */
  .rct-meta { font-size: 15px; line-height: 1.42; }
  .rct-row {
    display: flex;
    justify-content: space-between;
    margin: 2px 0;
  }
  .rct-row span:first-child { white-space: nowrap; padding-right: 4px; }
  .rct-row span:last-child  { text-align: right; font-weight: 400; }

  /* ── Items table ── */
  .rct-tbl-head,
  .rct-tbl-row {
    display: grid;
    grid-template-columns: 1fr 54px 32px 68px;
    gap: 5px;
    font-size: 15px;
    align-items: baseline;
  }
  .rct-tbl-head {
    font-weight: 600;
    padding: 5px 0 4px;
    font-size: 15px;
  }
  .rct-col-item  {
    text-align: left;
    word-break: break-word;
    overflow-wrap: anywhere;
    hyphens: auto;
  }
  .rct-col-price { text-align: right; font-variant-numeric: tabular-nums; }
  .rct-col-qty   { text-align: right; font-variant-numeric: tabular-nums; }
  .rct-col-amt   { text-align: right; font-variant-numeric: tabular-nums; }

  .rct-item-name {
    font-size: 17px;
    font-weight: 700;
    margin: 7px 0 4px;
    line-height: 1.48;
    word-break: break-word;
    overflow-wrap: anywhere;
    hyphens: auto;
    max-width: 100%;
  }
  .rct-tbl-row { margin-bottom: 4px; }
  .rct-bold { font-weight: 700; }
  .rct-disc-label { font-size: 14px; }
  .rct-note {
    font-size: 14px;
    font-style: italic;
    margin: 2px 0 4px 0;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  /* ── Totals ── */
  .rct-total-row {
    display: flex;
    justify-content: space-between;
    font-size: 16px;
    margin: 5px 0;
    font-variant-numeric: tabular-nums;
  }
  .rct-grand-total {
    font-size: 22px;
    font-weight: 700;
    margin: 7px 0 5px;
  }
  .rct-credit-due {
    font-size: 18px;
    font-weight: 700;
    margin: 8px 0 4px;
    border-top: 1px dashed #ccc;
    padding-top: 6px;
  }

  /* ── Footer ── */
  .rct-footer { margin-top: 5px; }
  .rct-footer-lead {
    font-size: 16px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    margin: 5px 0;
    line-height: 1.38;
  }
  .rct-footer-sub  { font-size: 14px; margin: 4px 0; line-height: 1.48; overflow-wrap: anywhere; }
  .rct-footer-tag  { font-size: 14px; font-weight: 600; margin: 6px 0 4px; line-height: 1.42; }
  .rct-footer-fine { font-size: 12px; color: #555; margin: 3px 0; }

  /* ── Cut guide + feed ── */
  .rct-cut {
    text-align: center;
    font-size: 10px;
    color: #888;
    margin-top: 8px;
    letter-spacing: 0.02em;
  }
  .rct-feed { display: block; height: 22mm; }

  .rct-copy-label {
    display: inline-block;
    margin: 4px 0 6px;
    padding: 2px 8px;
    font-size: 14px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border: 1px dashed #000;
  }
`;

/** A4 print CSS for admin/manager invoices & quotations. */
export const A4_PRINT_CSS = `
  @page { size: A4; margin: 12mm; }
  html, body { margin: 0; padding: 0; background: #fff; color: #111; }
  body {
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
    font-size: 12px;
    line-height: 1.35;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .a4-page { width: 100%; }
  .a4-header { display: flex; align-items: flex-start; gap: 12px; }
  .a4-logo { width: 86px; height: 86px; object-fit: contain; }
  .a4-title { margin: 0; font-size: 18px; letter-spacing: 0.02em; }
  .a4-branch { font-weight: 800; text-transform: uppercase; }
  .a4-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; margin-top: 10px; }
  .a4-meta .row { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px dashed #ddd; padding-bottom: 3px; }
  .a4-meta .k { color: #444; white-space: nowrap; }
  .a4-meta .v { font-weight: 600; text-align: right; overflow-wrap: anywhere; }
  .a4-hr { border: 0; border-top: 1px solid #ddd; margin: 12px 0; }
  table.a4-items { width: 100%; border-collapse: collapse; }
  table.a4-items th { text-align: left; font-size: 11px; color: #444; border-bottom: 1px solid #ccc; padding: 8px 6px; background: #fafafa; }
  table.a4-items td { padding: 8px 6px; border-bottom: 1px solid #eee; vertical-align: top; }
  table.a4-items th.num { text-align: right; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .muted { color: #666; font-size: 11px; }
  .a4-totals { margin-top: 10px; display: flex; justify-content: flex-end; }
  .a4-totals .box { min-width: 260px; border: 1px solid #ddd; border-radius: 10px; padding: 10px 12px; }
  .a4-totals .line { display: flex; justify-content: space-between; margin: 6px 0; }
  .a4-totals .grand { font-size: 14px; font-weight: 800; border-top: 1px solid #ddd; padding-top: 8px; margin-top: 8px; }
  .a4-footer { margin-top: 14px; display: flex; justify-content: space-between; gap: 10px; align-items: flex-end; }
  .a4-sign { flex: 1; border-top: 1px solid #999; padding-top: 6px; text-align: center; font-size: 11px; color: #444; }
  .a4-footer-text { margin-top: 10px; padding-top: 10px; border-top: 1px solid #ddd; font-size: 11px; color: #444; }
  .a4-footer-text .lead { font-weight: 800; text-transform: uppercase; letter-spacing: 0.02em; color: #111; }
  .a4-footer-text .sub { margin-top: 4px; color: #555; }
  .a4-footer-text .tag { margin-top: 8px; text-align: center; font-weight: 700; color: #111; }
`;

export interface SaleCopySlipOptions {
  sale: Sale;
  branch?: Branch | null;
  settings?: ReceiptSettings | null;
  logoSrc: string;
  servedBy?: string;
}

/** Build sale/quotation copy slip HTML using the same rct-* layout as POS receipts. */
export function buildSaleCopySlipHtml(opts: SaleCopySlipOptions): string {
  const { sale, branch, settings, logoSrc, servedBy } = opts;
  const lines = sale.lines ?? [];
  const payments = sale.payments ?? [];
  const isQuotation = sale.status === 'quotation';
  const branchName = branch?.name || '';
  const hasCustomBranchHeader = !settings && branchName
    ? SPECIAL_BRANCHES.has(normalizeBranchName(branchName))
    : false;
  const receiptBranchName = settings?.display_name
    ? (settings.display_name.toUpperCase().includes('HARDWARE')
      ? settings.display_name
      : `${settings.display_name} HARDWARE`)
    : formatReceiptBranchName(branch?.name);
  const normalizedMethods = payments.map(p => String(p.method || '').toLowerCase()).filter(Boolean);
  const fallbackMethods = normalizedMethods.length
    ? normalizedMethods
    : [String(sale.primary_payment_method || sale.payment_methods?.[0] || 'cash').toLowerCase()];
  const paymentLabel = isQuotation
    ? 'Quotation'
    : formatReceiptPaymentMethodsLabel(fallbackMethods);
  const isCreditReceipt = isInvoiceReceipt(fallbackMethods);
  const documentTitle = formatReceiptDocumentTitle(isQuotation ? 'quotation' : 'sale', fallbackMethods);
  const subtotal = lines.length
    ? lines.reduce((s, l) => s + Number(l.line_total || 0), 0)
    : Number(sale.subtotal || sale.total || 0);
  const total = Number(sale.total || 0);
  const hasDiscount = Math.abs(subtotal - total) > 0.005 || Number(sale.discount_amount || 0) > 0;
  const now = format(new Date(sale.created_at), 'dd/MM/yyyy HH:mm:ss');

  const headerExtra = settings
    ? [
      settings.address && `<p class="rct-sub">${escHtml(settings.address)}</p>`,
      settings.phone && `<p class="rct-sub">${escHtml(settings.phone)}</p>`,
      settings.payment_info && `<p class="rct-sub">${escHtml(settings.payment_info)}</p>`,
      settings.kra_pin && `<p class="rct-sub">KRA PIN: ${escHtml(settings.kra_pin)}</p>`,
    ].filter(Boolean).join('')
    : hasCustomBranchHeader
      ? `
          <p class="rct-sub">Nakuru, Shabab Opposite Quickmart</p>
          <p class="rct-sub">PayBill:516600  Account No:144074</p>
          <p class="rct-sub">0711 144 074</p>
          <p class="rct-sub">KRA PIN: P052295764P</p>
        `
      : [
        branch?.address && `<p class="rct-sub">${escHtml(branch.address)}</p>`,
        branch?.phone && `<p class="rct-sub">${escHtml(branch.phone)}</p>`,
      ].filter(Boolean).join('');

  const itemRows = lines.map((l, i) => {
    const disc = lineDiscountAmount(l);
    const discRow = disc > 0
      ? `<div class="rct-tbl-row">
          <span class="rct-col-item rct-disc-label">Discount</span>
          <span class="rct-col-price"></span>
          <span class="rct-col-qty"></span>
          <span class="rct-col-amt rct-disc-label">-${fmtMoney(disc)}</span>
        </div>`
      : '';
    const noteRow = l.line_note ? `<p class="rct-note">Note: ${escHtml(l.line_note)}</p>` : '';
    const sep = i < lines.length - 1 ? '<div class="rct-rule-light"></div>' : '';
    return `
      <div>
        <p class="rct-item-name">${escHtml(l.product_name)}</p>
        <div class="rct-tbl-row">
          <span class="rct-col-item"></span>
          <span class="rct-col-price">${fmtMoney(Number(l.unit_price))}</span>
          <span class="rct-col-qty">${Number(l.quantity).toLocaleString()}</span>
          <span class="rct-col-amt rct-bold">${fmtMoney(Number(l.line_total))}</span>
        </div>
        ${discRow}
        ${noteRow}
        ${sep}
      </div>
    `;
  }).join('');

  const paySummary = payments.length
    ? payments.map(p => `${formatReceiptPaymentMethodLabel(String(p.method))} KES ${fmtMoney(Number(p.amount))}`).join(', ')
    : '—';

  return `
    <div class="rct-center rct-mb1">
      <img src="${escHtml(logoSrc)}" alt="" class="rct-logo" />
    </div>
    <div class="rct-center rct-mb1">
      <p class="rct-store-name">${escHtml(receiptBranchName)}</p>
      <p class="rct-copy-label">COPY OF ORIGINAL</p>
      ${headerExtra}
    </div>
    <div class="rct-rule"></div>
    <p class="rct-center rct-title rct-mb1">${escHtml(documentTitle)}</p>
    <div class="rct-meta rct-mb1">
      ${isCreditReceipt && sale.customer_name ? `<div class="rct-row"><span>Customer Name</span><span>: ${escHtml(sale.customer_name)}</span></div>` : ''}
      ${isCreditReceipt && sale.customer_phone ? `<div class="rct-row"><span>Phone</span><span>: ${escHtml(sale.customer_phone)}</span></div>` : ''}
      ${!isCreditReceipt && sale.customer_name ? `<div class="rct-row"><span>Customer</span><span>: ${escHtml(sale.customer_name)}</span></div>` : ''}
      ${!isCreditReceipt && sale.customer_phone ? `<div class="rct-row"><span>Phone</span><span>: ${escHtml(sale.customer_phone)}</span></div>` : ''}
      <div class="rct-row"><span>Receipt No</span><span>: ${escHtml(sale.receipt_no)}</span></div>
      <div class="rct-row"><span>Date</span><span>: ${escHtml(now)}</span></div>
      ${servedBy ? `<div class="rct-row"><span>Served By</span><span>: ${escHtml(servedBy)}</span></div>` : ''}
      <div class="rct-row"><span>Payment</span><span>: ${escHtml(paymentLabel)}</span></div>
      <div class="rct-row"><span>Status</span><span>: ${escHtml(sale.payment_status || sale.status)}</span></div>
    </div>
    <div class="rct-rule"></div>
    <div class="rct-tbl-head">
      <span class="rct-col-item">Item</span>
      <span class="rct-col-price">Price</span>
      <span class="rct-col-qty">Qty</span>
      <span class="rct-col-amt">Amount</span>
    </div>
    <div class="rct-rule"></div>
    ${itemRows || '<p class="rct-note">No item lines on this copy.</p>'}
    <div class="rct-rule"></div>
    ${hasDiscount ? `<div class="rct-total-row"><span>Subtotal</span><span>KES ${fmtMoney(subtotal)}</span></div>` : ''}
    <div class="rct-total-row rct-grand-total"><span>TOTAL KES</span><span>${fmtMoney(total)}</span></div>
    ${creditBalanceDueRowHtml(
      isCreditReceipt
        ? (sale.customer_outstanding_balance ?? sale.outstanding_amount)
        : undefined
    )}
    <div class="rct-rule"></div>
    <p class="rct-meta">Payments: ${escHtml(paySummary)}</p>
    <div class="rct-center rct-footer">
      <p class="rct-footer-lead">${escHtml(settings?.footer_main || 'Thank you for your patronage!')}</p>
      <p class="rct-footer-sub">${escHtml(settings?.footer_policy || 'Retain this receipt for exchanges or warranty claims.')}</p>
      <p class="rct-footer-sub">Reprint copy from Sales History.</p>
      <p class="rct-footer-tag">— ${escHtml(receiptBranchName)} · ${escHtml(settings?.footer_tagline || 'Quality you can trust')} —</p>
      <p class="rct-footer-fine">${format(new Date(), 'yyyy')} · POS · ${escHtml(sale.receipt_no)}</p>
    </div>
    <div class="rct-cut">--------------------------------</div>
    <div class="rct-feed" aria-hidden="true"></div>
  `;
}

function absolutizeImageSrc(html: string): string {
  const origin = window.location.origin;
  return html.replace(
    /(<img\b[^>]*\bsrc=["'])(\/[^"']*)(["'])/gi,
    (_, pre, path, post) => `${pre}${origin}${path}${post}`,
  );
}

export interface ShiftReportSlipOptions {
  report: ShiftReport;
  branch?: Branch | null;
  settings?: ReceiptSettings | null;
  logoSrc: string;
}

/** End-of-shift thermal summary for cashiers. */
export function buildShiftReportSlipHtml(opts: ShiftReportSlipOptions): string {
  const { report, branch, settings, logoSrc } = opts;
  const branchName = branch?.name || report.branch_name || '';
  const hasCustomBranchHeader = !settings && branchName
    ? SPECIAL_BRANCHES.has(normalizeBranchName(branchName))
    : false;
  const receiptBranchName = settings?.display_name
    ? (settings.display_name.toUpperCase().includes('HARDWARE')
      ? settings.display_name
      : `${settings.display_name} HARDWARE`)
    : formatReceiptBranchName(branch?.name || report.branch_name);

  const headerExtra = settings
    ? [
      settings.address && `<p class="rct-sub">${escHtml(settings.address)}</p>`,
      settings.phone && `<p class="rct-sub">${escHtml(settings.phone)}</p>`,
    ].filter(Boolean).join('')
    : hasCustomBranchHeader
      ? `
          <p class="rct-sub">Nakuru, Shabab Opposite Quickmart</p>
          <p class="rct-sub">0711 144 074</p>
        `
      : [
        branch?.address && `<p class="rct-sub">${escHtml(branch.address)}</p>`,
        branch?.phone && `<p class="rct-sub">${escHtml(branch.phone)}</p>`,
      ].filter(Boolean).join('');

  const reportDate = format(new Date(report.date + 'T12:00:00'), 'dd/MM/yyyy');
  const printedAt = format(new Date(report.generated_at || Date.now()), 'dd/MM/yyyy HH:mm');
  const cashierLabel = report.scope === 'branch'
    ? 'All cashiers'
    : (report.cashier_name || 'Cashier');

  const maxTxRows = 80;
  const txRows = report.transactions.slice(0, maxTxRows);
  const txOverflow = report.transactions.length - txRows.length;

  const txTable = txRows.map((tx, i) => {
    const methods = (tx.payment_methods?.length
      ? tx.payment_methods
      : ['cash']
    ).map(m => formatReceiptPaymentMethodLabel(m)).join('/');
    const time = format(new Date(tx.created_at), 'HH:mm');
    return `<div class="rct-tbl-row rct-shift-row">
      <span class="rct-col-item">${i + 1}. ${escHtml(tx.receipt_no)}</span>
      <span class="rct-col-qty">${time}</span>
      <span class="rct-col-amt">${fmtMoney(tx.total)}</span>
    </div>
    <p class="rct-note rct-shift-pay">${escHtml(methods)}</p>`;
  }).join('<div class="rct-rule-light"></div>');

  const payRows = report.payments.map(p => `
    <div class="rct-tbl-row rct-shift-sum-row">
      <span class="rct-col-item">${escHtml(p.label)}</span>
      <span class="rct-col-qty">${p.transaction_count} tx</span>
      <span class="rct-col-amt">${fmtMoney(p.amount)}</span>
    </div>`).join('');

  return `
    ${logoSrc ? `<img class="rct-logo" src="${escHtml(logoSrc)}" alt="" />` : ''}
    <div class="rct-center">
      <h1 class="rct-store-name">${escHtml(receiptBranchName)}</h1>
      ${headerExtra}
      <p class="rct-copy-label">Shift Sales Report</p>
    </div>
    <div class="rct-rule"></div>
    <div class="rct-meta-block">
      <div class="rct-row"><span>Date</span><span>: ${reportDate}</span></div>
      <div class="rct-row"><span>Cashier</span><span>: ${escHtml(cashierLabel)}</span></div>
      <div class="rct-row"><span>Printed</span><span>: ${printedAt}</span></div>
    </div>
    <div class="rct-rule"></div>
    <p class="rct-center rct-grand-total">TRANSACTIONS: ${report.transaction_count}</p>
    <p class="rct-center rct-sub">Total sales KES ${fmtMoney(report.sales_total)}</p>
    <div class="rct-rule"></div>
    <p class="rct-meta rct-center" style="font-weight:700;margin:6px 0">TRANSACTION DETAIL</p>
    <div class="rct-tbl-head rct-shift-head">
      <span class="rct-col-item">Receipt</span>
      <span class="rct-col-qty">Time</span>
      <span class="rct-col-amt">Amount</span>
    </div>
    <div class="rct-rule"></div>
    ${txTable || '<p class="rct-note rct-center">No sales for this date.</p>'}
    ${txOverflow > 0 ? `<p class="rct-note rct-center">… and ${txOverflow} more transaction(s)</p>` : ''}
    <div class="rct-rule"></div>
    <p class="rct-meta rct-center" style="font-weight:700;margin:6px 0">PAYMENT SUMMARY</p>
    <div class="rct-tbl-head rct-shift-head">
      <span class="rct-col-item">Method</span>
      <span class="rct-col-qty">Txns</span>
      <span class="rct-col-amt">Amount</span>
    </div>
    <div class="rct-rule"></div>
    ${payRows || '<p class="rct-note rct-center">No payments recorded.</p>'}
    <div class="rct-rule"></div>
    <div class="rct-total-row rct-grand-total">
      <span>GRAND TOTAL</span>
      <span>KES ${fmtMoney(report.sales_total)}</span>
    </div>
    <div class="rct-center rct-footer">
      <p class="rct-footer-lead">${escHtml(settings?.footer_main || 'End of shift report')}</p>
      <p class="rct-footer-sub">Retain for reconciliation.</p>
      <p class="rct-footer-tag">— ${escHtml(receiptBranchName)} —</p>
    </div>
    <div class="rct-cut">--------------------------------</div>
    <div class="rct-feed" aria-hidden="true"></div>
  `;
}

/** Open a minimal window and print thermal HTML. */
export function printThermalHtml(slipHtml: string, title: string): boolean {
  const w = window.open('', '_blank', 'width=420,height=720');
  if (!w) return false;

  const doc = w.document;
  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, '')}</title>
  <style>${THERMAL_SLIP_PRINT_CSS}</style>
</head>
<body>
  <div class="thermal-slip">${absolutizeImageSrc(slipHtml)}</div>
</body>
</html>`);
  doc.close();

  const runPrint = () => {
    w.focus();
    w.print();
    w.addEventListener('afterprint', () => w.close(), { once: true });
    setTimeout(() => { if (!w.closed) w.close(); }, 60_000);
  };

  const imgs = Array.from(w.document.images);
  if (!imgs.length) { runPrint(); return true; }

  let pending = imgs.length;
  const done = () => { if (--pending <= 0) runPrint(); };
  imgs.forEach(img => {
    if (img.complete) done();
    else {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    }
  });

  return true;
}

/** Print a single-page A4 HTML document (admin/manager). */
export function printA4Html(html: string, title: string): boolean {
  const w = window.open('', '_blank', 'width=920,height=720');
  if (!w) return false;

  const doc = w.document;
  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, '')}</title>
  <style>${A4_PRINT_CSS}</style>
</head>
<body>
  <div class="a4-page">${absolutizeImageSrc(html)}</div>
</body>
</html>`);
  doc.close();

  const runPrint = () => {
    w.focus();
    w.print();
    w.addEventListener('afterprint', () => w.close(), { once: true });
    setTimeout(() => { if (!w.closed) w.close(); }, 60_000);
  };

  const imgs = Array.from(w.document.images);
  if (!imgs.length) { runPrint(); return true; }

  let pending = imgs.length;
  const done = () => { if (--pending <= 0) runPrint(); };
  imgs.forEach(img => {
    if (img.complete) done();
    else {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    }
  });

  return true;
}
