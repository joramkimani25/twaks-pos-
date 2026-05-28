import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import type { CartLine } from '../types';
import { format } from 'date-fns';
import { getBranchLogo } from '../utils/branchBranding';
import {
  formatReceiptDocumentTitle,
  formatReceiptPaymentMethodsLabel,
  isInvoiceReceipt,
  printA4Html,
  printThermalHtml,
} from '../utils/thermalPrint';
import { useReceiptSettings } from '../hooks/useReceiptSettings';

interface Props {
  receipt: {
    id: string;
    receipt_no: string;
    total: number;
    change: number;
    outstanding_balance?: number;
    credit_amount?: number;
  };
  cart: CartLine[];
  paymentMethods?: string[];
  customer?: { name?: string; phone?: string };
  documentType?: 'sale' | 'quotation';
  onClose: () => void;
}

const SPECIAL_BRANCHES = new Set(['TTWO', 'TWAKAS', 'KABUCHOGEE']);

function normalizeBranchName(name: string): string {
  return name.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function formatReceiptBranchName(name?: string): string {
  const base = (name || 'T-WAKAS').trim();
  if (base.toUpperCase().includes('HARDWARE')) return base;
  return `${base} HARDWARE`;
}

function fmt(n: number) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2 });
}

function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildA4ReceiptHtml(opts: {
  logoSrc: string;
  branchName: string;
  branchLines: string[];
  footerMain?: string;
  footerPolicy?: string;
  footerTagline?: string;
  documentTitle: string;
  receiptNo: string;
  now: string;
  servedBy: string;
  paymentLabel: string;
  customerName?: string;
  customerPhone?: string;
  lines: Array<{ name: string; qty: number; unitPrice: number; amount: number; note?: string }>;
  subtotal: number;
  total: number;
  hasDiscount: boolean;
  change: number;
  previousBalance?: number;
  creditBalanceDue?: number;
  creditLabel?: string;
}) {
  const {
    logoSrc, branchName, branchLines, documentTitle, receiptNo, now, servedBy, paymentLabel,
    footerMain, footerPolicy, footerTagline,
    customerName, customerPhone, lines, subtotal, total, hasDiscount, change,
    previousBalance, creditBalanceDue, creditLabel,
  } = opts;

  const itemsRows = lines.map((l, i) => `
    <tr>
      <td>
        <div style="font-weight:700">${escHtml(l.name)}</div>
        ${l.note ? `<div class="muted">${escHtml(l.note)}</div>` : ''}
      </td>
      <td class="num">${Number(l.qty).toLocaleString()}</td>
      <td class="num">${fmt(l.unitPrice)}</td>
      <td class="num" style="font-weight:700">${fmt(l.amount)}</td>
    </tr>
  `).join('');

  return `
    <div class="a4-header">
      ${logoSrc ? `<img class="a4-logo" src="${escHtml(logoSrc)}" alt="" />` : ''}
      <div style="flex:1; min-width:0">
        <div class="a4-branch">${escHtml(branchName)}</div>
        ${branchLines.map(l => `<div class="muted">${escHtml(l)}</div>`).join('')}
      </div>
      <div style="text-align:right">
        <h1 class="a4-title">${escHtml(documentTitle)}</h1>
        <div class="muted">Receipt: <strong>${escHtml(receiptNo)}</strong></div>
      </div>
    </div>

    <div class="a4-meta">
      ${customerName ? `<div class="row"><span class="k">Customer</span><span class="v">${escHtml(customerName)}</span></div>` : ''}
      ${customerPhone ? `<div class="row"><span class="k">Phone</span><span class="v">${escHtml(customerPhone)}</span></div>` : ''}
      <div class="row"><span class="k">Date</span><span class="v">${escHtml(now)}</span></div>
      <div class="row"><span class="k">Served by</span><span class="v">${escHtml(servedBy)}</span></div>
      <div class="row"><span class="k">Payment</span><span class="v">${escHtml(paymentLabel)}</span></div>
    </div>

    <hr class="a4-hr" />

    <table class="a4-items">
      <thead>
        <tr>
          <th style="width:52%">Item</th>
          <th class="num" style="width:10%">Qty</th>
          <th class="num" style="width:18%">Unit price</th>
          <th class="num" style="width:20%">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRows || `<tr><td colspan="4" class="muted">No items.</td></tr>`}
      </tbody>
    </table>

    <div class="a4-totals">
      <div class="box">
        ${hasDiscount ? `<div class="line"><span>Subtotal</span><span>KES ${fmt(subtotal)}</span></div>` : ''}
        <div class="line grand"><span>Total</span><span>KES ${fmt(total)}</span></div>
        ${previousBalance != null && previousBalance >= 0.005 ? `<div class="line"><span>Previous balance</span><span>KES ${fmt(previousBalance)}</span></div>` : ''}
        ${creditBalanceDue != null && creditBalanceDue >= 0.005 ? `<div class="line grand"><span>${escHtml(creditLabel || 'Total credit owed')}</span><span>KES ${fmt(creditBalanceDue)}</span></div>` : ''}
        ${change > 0 ? `<div class="line"><span>Change</span><span>KES ${fmt(change)}</span></div>` : ''}
      </div>
    </div>

    <div class="a4-footer">
      <div class="a4-sign">Customer signature</div>
      <div class="a4-sign">Served by</div>
    </div>

    <div class="a4-footer-text">
      <div class="lead">${escHtml(footerMain || 'Thank you for your patronage!')}</div>
      <div class="sub">${escHtml(footerPolicy || 'Retain this receipt for exchanges or warranty claims.')}</div>
      <div class="sub">${escHtml('Goods sold are non-refundable unless agreed by management.')}</div>
      <div class="tag">— ${escHtml(branchName)} · ${escHtml(footerTagline || 'Quality you can trust')} —</div>
    </div>
  `;
}

export default function Receipt({ receipt, cart, paymentMethods = [], customer, documentType = 'sale', onClose }: Props) {
  const { branch, user } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);
  const settings = useReceiptSettings(branch?.id);
  const canPrintA4 = user?.role === 'admin' || user?.role === 'manager';
  const [printMode, setPrintMode] = useState<'thermal' | 'a4'>(canPrintA4 ? 'a4' : 'thermal');

  const subtotal = cart.reduce((s, l) => s + l.line_total, 0);
  const now      = format(new Date(), 'dd/MM/yyyy HH:mm:ss');
  const servedBy = (user?.full_name || user?.username || 'Staff').trim();
  const isQuotation = documentType === 'quotation';
  const normalizedMethods = paymentMethods.map(m => String(m || '').toLowerCase()).filter(Boolean);
  const paymentLabel = isQuotation
    ? 'Quotation'
    : formatReceiptPaymentMethodsLabel(normalizedMethods);
  const isCreditReceipt = isInvoiceReceipt(normalizedMethods);
  const documentTitle = formatReceiptDocumentTitle(documentType, normalizedMethods);

  const hasCustomBranchHeader = !settings && branch?.name ? SPECIAL_BRANCHES.has(normalizeBranchName(branch.name)) : false;
  const logoSrc = settings?.logo_data_url || getBranchLogo(branch);
  const receiptBranchName = settings?.display_name
    ? (settings.display_name.toUpperCase().includes('HARDWARE') ? settings.display_name : `${settings.display_name} HARDWARE`)
    : formatReceiptBranchName(branch?.name);
  const hasDiscount = Math.abs(subtotal - receipt.total) > 0.005;
  const creditBalanceDue = isCreditReceipt ? receipt.outstanding_balance : undefined;
  const showCreditBalance = creditBalanceDue != null && creditBalanceDue >= 0.005;
  const creditAddedThisSale = isCreditReceipt
    ? (receipt.credit_amount != null ? Number(receipt.credit_amount) : receipt.total)
    : 0;
  const previousBalance = showCreditBalance
    ? Math.max(0, Number(creditBalanceDue) - creditAddedThisSale)
    : 0;
  const showPreviousBalance = showCreditBalance && previousBalance >= 0.005;

  const handlePrint = () => {
    const slip = printRef.current;
    if (!slip) return;

    const wantsA4 = printMode === 'a4' && canPrintA4;
    const ok = wantsA4
      ? printA4Html(
        buildA4ReceiptHtml({
          logoSrc,
          branchName: receiptBranchName,
          branchLines: settings
            ? [
              settings.address,
              settings.phone,
              settings.payment_info,
              settings.kra_pin ? `KRA PIN: ${settings.kra_pin}` : '',
            ].filter(Boolean) as string[]
            : [branch?.address, branch?.phone].filter(Boolean) as string[],
          footerMain: settings?.footer_main || undefined,
          footerPolicy: settings?.footer_policy || undefined,
          footerTagline: settings?.footer_tagline || undefined,
          documentTitle,
          receiptNo: receipt.receipt_no,
          now,
          servedBy,
          paymentLabel,
          customerName: isCreditReceipt ? customer?.name : undefined,
          customerPhone: isCreditReceipt ? customer?.phone : undefined,
          lines: cart.map(l => ({
            name: l.product_name,
            qty: Number(l.quantity || 0),
            unitPrice: Number(l.unit_price || 0),
            amount: Number(l.line_total || 0),
            note: (l.line_color?.trim() || l.line_note?.trim())
              ? `${l.line_color?.trim() ? `Color: ${l.line_color.trim()}` : ''}${l.line_color?.trim() && l.line_note?.trim() ? ' · ' : ''}${l.line_note?.trim() || ''}`.trim()
              : undefined,
          })),
          subtotal,
          total: receipt.total,
          hasDiscount,
          change: receipt.change,
          previousBalance: showPreviousBalance ? previousBalance : undefined,
          creditBalanceDue: showCreditBalance ? creditBalanceDue : undefined,
          creditLabel: showPreviousBalance ? 'Total credit owed' : 'Credit balance due',
        }),
        receipt.receipt_no,
      )
      : printThermalHtml(slip.innerHTML, receipt.receipt_no);

    if (!ok) toast.error('Allow popups to print receipts on the thermal printer');
  };

  const modal = (
    <div
      id="receipt-print-root"
      className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center bg-black/50 backdrop-blur-sm print:static print:inset-auto print:min-h-0 print:bg-white print:p-0 print:block print:overflow-visible"
    >
      <div className="card shadow-2xl w-full max-w-sm mx-auto flex flex-col max-h-[100dvh] sm:max-h-[min(100dvh-2rem,92dvh)] sm:my-4 rounded-t-2xl sm:rounded-xl overflow-hidden print:shadow-none print:border-0 print:rounded-none print:max-w-[80mm] print:w-[80mm] print:max-h-none print:overflow-visible">

        <div className="flex shrink-0 items-center justify-between px-5 py-4 border-b border-gray-100 print:hidden">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 bg-green-100 rounded-full flex items-center justify-center">
              <Check size={14} className="text-green-600" />
            </div>
            <h2 className="font-semibold text-gray-800 text-sm">
              {isQuotation ? 'Quotation Generated' : (isCreditReceipt ? 'Invoice Complete' : 'Sale Complete')}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors p-1">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain print:overflow-visible print:flex-none print:min-h-0">
          <div ref={printRef} className="rct-slip px-4 py-3 print:px-2 print:py-2">
            <div className="rct-center rct-mb1">
              <img src={logoSrc} alt="" className="rct-logo" />
            </div>

            <div className="rct-center rct-mb1">
              <p className="rct-store-name">{receiptBranchName}</p>
              {settings ? (
                <>
                  {settings.address      && <p className="rct-sub">{settings.address}</p>}
                  {settings.phone        && <p className="rct-sub">{settings.phone}</p>}
                  {settings.payment_info && <p className="rct-sub">{settings.payment_info}</p>}
                  {settings.kra_pin      && <p className="rct-sub">KRA PIN: {settings.kra_pin}</p>}
                </>
              ) : hasCustomBranchHeader ? (
                <>
                  <p className="rct-sub">Nakuru, Shabab Opposite Quickmart</p>
                  <p className="rct-sub">PayBill:516600  Account No:144074</p>
                  <p className="rct-sub">0711 144 074</p>
                  <p className="rct-sub">KRA PIN: P052295764P</p>
                </>
              ) : (
                <>
                  {branch?.address && <p className="rct-sub">{branch.address}</p>}
                  {branch?.phone   && <p className="rct-sub">{branch.phone}</p>}
                </>
              )}
            </div>

            <div className="rct-rule" />

            <p className="rct-center rct-title rct-mb1">
              {documentTitle}
            </p>

            <div className="rct-meta rct-mb1">
              {isCreditReceipt && customer?.name && (
                <div className="rct-row"><span>Customer Name</span><span>: {customer.name}</span></div>
              )}
              {isCreditReceipt && customer?.phone && (
                <div className="rct-row"><span>Phone</span><span>: {customer.phone}</span></div>
              )}
              <div className="rct-row"><span>Receipt No</span><span>: {receipt.receipt_no}</span></div>
              <div className="rct-row"><span>Date</span><span>: {now}</span></div>
              <div className="rct-row"><span>Served By</span><span>: {servedBy}</span></div>
              <div className="rct-row"><span>Payment</span><span>: {paymentLabel}</span></div>
            </div>

            <div className="rct-rule" />
            <div className="rct-tbl-head">
              <span className="rct-col-item">Item</span>
              <span className="rct-col-price">Price</span>
              <span className="rct-col-qty">Qty</span>
              <span className="rct-col-amt">Amount</span>
            </div>
            <div className="rct-rule" />

            {cart.map((l, i) => (
              <div key={l.product_id}>
                <p className="rct-item-name">{l.product_name}</p>
                <div className="rct-tbl-row">
                  <span className="rct-col-item" />
                  <span className="rct-col-price">{fmt(l.unit_price)}</span>
                  <span className="rct-col-qty">{Number(l.quantity).toLocaleString()}</span>
                  <span className="rct-col-amt rct-bold">{fmt(l.line_total)}</span>
                </div>
                {((l.line_discount_amount ?? 0) > 0 || l.discount_pct > 0) && (
                  <div className="rct-tbl-row">
                    <span className="rct-col-item rct-disc-label">Discount</span>
                    <span className="rct-col-price" />
                    <span className="rct-col-qty" />
                    <span className="rct-col-amt rct-disc-label">
                      -{fmt(l.line_discount_amount ?? (l.quantity * l.unit_price * (l.discount_pct / 100)))}
                    </span>
                  </div>
                )}
                {(l.line_color?.trim() || l.line_note) && (
                  <p className="rct-note">
                    {l.line_color?.trim() ? `Color: ${l.line_color.trim()}` : ''}
                    {l.line_color?.trim() && l.line_note?.trim() ? ' · ' : ''}
                    {l.line_note?.trim() && !l.line_note.trim().toLowerCase().startsWith('color:')
                      ? l.line_note.trim()
                      : ''}
                  </p>
                )}
                {i < cart.length - 1 && <div className="rct-rule-light" />}
              </div>
            ))}

            <div className="rct-rule" />

            {hasDiscount && (
              <div className="rct-total-row">
                <span>Subtotal</span>
                <span>KES {fmt(subtotal)}</span>
              </div>
            )}
            <div className="rct-total-row rct-grand-total">
              <span>TOTAL KES</span>
              <span>{fmt(receipt.total)}</span>
            </div>
            {showPreviousBalance && (
              <div className="rct-total-row">
                <span>Previous balance</span>
                <span>KES {fmt(previousBalance)}</span>
              </div>
            )}
            {showCreditBalance && (
              <div className="rct-total-row rct-credit-due">
                <span>{showPreviousBalance ? 'Total credit owed' : 'Credit balance due'}</span>
                <span>KES {fmt(creditBalanceDue!)}</span>
              </div>
            )}
            {receipt.change > 0 && (
              <div className="rct-total-row">
                <span>Change KES</span>
                <span>{fmt(receipt.change)}</span>
              </div>
            )}

            <div className="rct-rule" />

            <div className="rct-center rct-footer">
              <p className="rct-footer-lead">
                {isQuotation
                  ? 'QUOTATION — NOT A FINAL RECEIPT'
                  : (settings?.footer_main || 'Thank you for your patronage!')}
              </p>
              <p className="rct-footer-sub">
                {isQuotation
                  ? 'This document does not confirm payment.'
                  : (settings?.footer_policy || 'Retain this receipt for exchanges or warranty claims.')}
              </p>
              {!isQuotation && (
                <p className="rct-footer-sub">
                  {settings?.footer_note || 'Goods sold are non-refundable unless agreed by management.'}
                </p>
              )}
              <p className="rct-footer-tag">
                — {receiptBranchName} · {settings?.footer_tagline || 'Quality you can trust'} —
              </p>
              <p className="rct-footer-fine">{format(new Date(), 'yyyy')} · POS · {receipt.receipt_no}</p>
            </div>

            <div className="rct-cut">--------------------------------</div>
            <div className="rct-feed" aria-hidden />
          </div>
        </div>

        <div className="flex shrink-0 gap-2 px-5 pt-3 pb-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-gray-100 bg-white print:hidden">
          {canPrintA4 && (
            <div className="flex items-center rounded-lg border border-gray-200 bg-gray-50 p-0.5">
              <button
                type="button"
                onClick={() => setPrintMode('thermal')}
                className={`px-2.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                  printMode === 'thermal' ? 'bg-brand-copper text-white' : 'text-gray-600 hover:bg-white'
                }`}
                title="80mm thermal slip"
              >
                Thermal
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('a4')}
                className={`px-2.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                  printMode === 'a4' ? 'bg-brand-copper text-white' : 'text-gray-600 hover:bg-white'
                }`}
                title="A4 invoice / quotation"
              >
                A4
              </button>
            </div>
          )}
          <button type="button" onClick={handlePrint} className="btn-secondary flex-1 justify-center text-sm min-h-[44px]">
            <Printer size={14} /> Print ({printMode === 'a4' ? 'A4' : 'Thermal'})
          </button>
          <button type="button" onClick={onClose} className="btn-primary flex-1 justify-center text-sm min-h-[44px]">
            New Sale
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
