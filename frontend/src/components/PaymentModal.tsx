import { useEffect, useState } from 'react';
import { X, Smartphone, Banknote, BookOpen, FileText, Building2, Split } from 'lucide-react';
import type { Payment } from '../types';
import { initiateStkPush } from '../api/paymentsGateway';
import toast from 'react-hot-toast';
import { salesApi, type CreditCustomer } from '../api/sales';
import SplitPaymentFields from './SplitPaymentFields';
import {
  createPaymentLineId,
  defaultPaymentLines,
  methodNeedsReference,
  paymentLinesToPayments,
  referencePlaceholder,
  sumPaymentLines,
  type PaymentLineInput,
  type SettlementMethod,
} from '../utils/paymentMethods';

type QuickMethod = SettlementMethod | 'credit' | 'quotation' | 'split';

interface Props {
  total: number;
  onConfirm: (
    payments: Payment[],
    customer: {
      name: string;
      phone: string;
      location?: string;
      idNumber?: string;
      outstandingBalance?: number;
    }
  ) => void;
  onClose: () => void;
  loading?: boolean;
  initialCustomer?: { name?: string; phone?: string };
  initialMethod?: QuickMethod;
}

const QUICK_METHODS = [
  { id: 'cash' as const, label: 'Cash', icon: Banknote },
  { id: 'mpesa' as const, label: 'M-Pesa', icon: Smartphone },
  { id: 'bank' as const, label: 'Bank', icon: Building2 },
  { id: 'credit' as const, label: 'Invoicing', icon: BookOpen },
  { id: 'quotation' as const, label: 'Quotation', icon: FileText },
];

export default function PaymentModal({ total, onConfirm, onClose, loading, initialCustomer, initialMethod }: Props) {
  const [method, setMethod] = useState<QuickMethod>(initialMethod ?? 'cash');
  const [amountStr, setAmountStr] = useState(total.toFixed(2));
  const [reference, setReference] = useState('');
  const [paymentLines, setPaymentLines] = useState<PaymentLineInput[]>(() => defaultPaymentLines(total));
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerLocation, setCustomerLocation] = useState('');
  const [customerIdNumber, setCustomerIdNumber] = useState('');
  const [customerOutstanding, setCustomerOutstanding] = useState<number | undefined>(undefined);
  const [mpesaMode, setMpesaMode] = useState<'manual' | 'stk'>('manual');
  const [stkLoading, setStkLoading] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [customerResults, setCustomerResults] = useState<CreditCustomer[]>([]);

  const isSplit = method === 'split';
  const creditSale = method === 'credit';
  const quotationMode = method === 'quotation';
  const quickSettle = !isSplit && !creditSale && !quotationMode;

  const amount = parseFloat(amountStr) || 0;
  const change = quickSettle && method === 'cash' ? Math.max(0, amount - total) : 0;
  const splitPaid = sumPaymentLines(paymentLines);
  const nameOk = customerName.trim().length > 0;
  const phoneOk = customerPhone.trim().length > 0;
  const mpesaOk =
    method !== 'mpesa' ||
    mpesaMode === 'manual' ||
    (mpesaMode === 'stk' && reference.trim().length > 0);

  const canSubmit =
    !loading &&
    (quotationMode ||
      (creditSale && nameOk && phoneOk) ||
      (isSplit && splitPaid + 0.0001 >= total) ||
      (quickSettle && amount + 0.0001 >= total && mpesaOk));

  useEffect(() => {
    if (initialCustomer) {
      setCustomerName(initialCustomer.name ?? '');
      setCustomerPhone(initialCustomer.phone ?? '');
    }
  }, [initialCustomer]);

  useEffect(() => {
    setAmountStr(total.toFixed(2));
    if (!isSplit) {
      setPaymentLines(defaultPaymentLines(total));
    }
  }, [total]);

  useEffect(() => {
    if (!creditSale) {
      setCustomerResults([]);
      setSearchQ('');
      setCustomerOutstanding(undefined);
    }
  }, [creditSale]);

  useEffect(() => {
    if (!creditSale) return;
    const q = searchQ.trim();
    if (q.length < 2) {
      setCustomerResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        setCustomerResults(await salesApi.searchCreditCustomers(q, 10));
      } catch {
        setCustomerResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [searchQ, creditSale]);

  const pickMethod = (id: QuickMethod) => {
    setMethod(id);
    if (id !== 'split' && id !== 'credit' && id !== 'quotation') {
      setAmountStr(total.toFixed(2));
      setReference('');
    }
    if (id === 'split') {
      setPaymentLines(defaultPaymentLines(total));
    }
  };

  const sendStk = async () => {
    const phone = customerPhone.trim();
    if (phone.length < 9) {
      toast.error('Enter customer phone for STK');
      return;
    }
    setStkLoading(true);
    try {
      const res = await initiateStkPush(phone, total);
      const ref = res.reference?.trim();
      if (ref) setReference(ref);
      toast.success(res.mock ? 'Stub reference generated' : (res.message || 'STK initiated'));
    } catch (e: unknown) {
      toast.error((e as Error).message);
    } finally {
      setStkLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    let payments: Payment[];
    if (quotationMode) {
      payments = [{ id: createPaymentLineId(), method: 'quotation', amount: 0 }];
    } else if (creditSale) {
      payments = [{ id: createPaymentLineId(), method: 'credit', amount: total }];
    } else if (isSplit) {
      payments = paymentLinesToPayments(paymentLines);
      if (!payments.length) {
        toast.error('Add at least one payment line');
        return;
      }
    } else {
      const finalAmount = amount;
      payments = [{
        id: createPaymentLineId(),
        method: method as Payment['method'],
        amount: finalAmount,
        reference: reference.trim() || undefined,
      }];
    }

    onConfirm(payments, {
      name: customerName.trim(),
      phone: customerPhone.trim(),
      location: customerLocation.trim() || undefined,
      idNumber: customerIdNumber.trim() || undefined,
      outstandingBalance: customerOutstanding,
    });
  };

  const selectCreditCustomer = (c: CreditCustomer) => {
    setCustomerName(c.name ?? '');
    setCustomerPhone(c.phone ?? '');
    setCustomerLocation(c.location ?? '');
    setCustomerIdNumber(c.id_number ?? '');
    setCustomerOutstanding(
      c.outstanding_balance != null ? Number(c.outstanding_balance) : undefined
    );
    setSearchQ(c.name ?? c.phone ?? '');
    setCustomerResults([]);
    toast.success('Customer loaded');
  };

  const settleMethod = quickSettle ? (method as SettlementMethod) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl max-h-[92dvh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
          <h2 className="font-semibold text-gray-800">Payment</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="bg-brand-navy rounded-xl p-4 text-center">
            <p className="text-xs text-gray-400 mb-1">Amount Due</p>
            <p className="text-3xl font-extrabold text-brand-copper">
              KES {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </p>
          </div>

          <div>
            <label className="label">Payment Method</label>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_METHODS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => pickMethod(id)}
                  className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border text-xs font-medium transition-all ${
                    method === id
                      ? 'bg-brand-copper/10 border-brand-copper text-brand-copper shadow-sm'
                      : 'border-gray-200 text-gray-500 hover:border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <Icon size={18} />
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => pickMethod('split')}
              className={`mt-2 w-full flex items-center justify-center gap-2 p-3 rounded-lg border text-xs font-semibold transition-all ${
                isSplit
                  ? 'bg-brand-navy border-brand-navy text-white'
                  : 'border-dashed border-gray-300 text-gray-600 hover:border-brand-copper hover:text-brand-copper'
              }`}
            >
              <Split size={16} />
              Split payment (cash + M-Pesa + bank/cheque)
            </button>
          </div>

          {isSplit && (
            <div className="rounded-xl border-2 border-brand-copper/30 bg-gray-50/80 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-700">Split payment breakdown</p>
                <button
                  type="button"
                  className="text-[11px] text-gray-500 hover:text-gray-800"
                  onClick={() => pickMethod('cash')}
                >
                  ← Quick pay
                </button>
              </div>
              <SplitPaymentFields
                total={total}
                lines={paymentLines}
                onChange={setPaymentLines}
                disabled={loading}
              />
            </div>
          )}

          {quickSettle && (
            <>
              <div>
                <label className="label">Amount Received</label>
                <input
                  type="number"
                  step="0.01"
                  min={total}
                  value={amountStr}
                  onChange={e => setAmountStr(e.target.value)}
                  className="input text-lg font-bold text-center"
                  required
                />
              </div>

              {settleMethod === 'cash' && change > 0 && (
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 flex justify-between items-center">
                  <span className="text-sm text-gray-600 font-medium">Change</span>
                  <span className="text-lg font-bold text-green-700">
                    KES {change.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}

              {settleMethod === 'mpesa' && (
                <div className="space-y-3">
                  <div className="flex rounded-lg border border-gray-200 p-0.5 bg-gray-50">
                    <button
                      type="button"
                      onClick={() => setMpesaMode('manual')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-md ${
                        mpesaMode === 'manual' ? 'bg-white shadow text-brand-copper' : 'text-gray-500'
                      }`}
                    >
                      Manual code
                    </button>
                    <button
                      type="button"
                      onClick={() => setMpesaMode('stk')}
                      className={`flex-1 py-2 text-xs font-semibold rounded-md ${
                        mpesaMode === 'stk' ? 'bg-white shadow text-brand-copper' : 'text-gray-500'
                      }`}
                    >
                      STK push
                    </button>
                  </div>
                  {mpesaMode === 'stk' ? (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={stkLoading || loading}
                        onClick={sendStk}
                        className="btn-primary w-full justify-center py-2.5 text-sm"
                      >
                        {stkLoading ? 'Sending…' : `Send STK for KES ${total.toFixed(2)}`}
                      </button>
                      <input
                        type="text"
                        className="input font-mono text-sm"
                        placeholder="M-Pesa reference after payment"
                        value={reference}
                        onChange={e => setReference(e.target.value)}
                      />
                    </div>
                  ) : (
                    <input
                      type="text"
                      className="input font-mono text-sm"
                      placeholder={referencePlaceholder('mpesa')}
                      value={reference}
                      onChange={e => setReference(e.target.value)}
                    />
                  )}
                </div>
              )}

              {settleMethod && settleMethod !== 'cash' && settleMethod !== 'mpesa' && methodNeedsReference(settleMethod) && (
                <div>
                  <label className="label">{settleMethod === 'bank' ? 'Bank reference' : 'Reference'}</label>
                  <input
                    type="text"
                    className="input font-mono text-sm"
                    placeholder={referencePlaceholder(settleMethod)}
                    value={reference}
                    onChange={e => setReference(e.target.value)}
                  />
                </div>
              )}
            </>
          )}

          {creditSale && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
              <p>
                Full amount <strong>KES {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong> will be invoiced on credit.
              </p>
              {customerOutstanding != null && customerOutstanding > 0 && (
                <p>
                  Current balance due: <strong>KES {customerOutstanding.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
                  {' '}(after this invoice:{' '}
                  <strong>KES {(customerOutstanding + total).toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>)
                </p>
              )}
            </div>
          )}

          {quotationMode && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
              Quotation only — no stock deduction or payment.
            </div>
          )}

          <div className="pt-2 border-t border-gray-100">
            <p className="text-xs text-gray-500 font-medium mb-2">
              Customer
              {creditSale ? (
                <span className="text-red-600 font-semibold"> * required for invoicing</span>
              ) : (
                <span className="text-gray-400 font-normal"> (optional)</span>
              )}
            </p>
            {creditSale && (
              <div className="mb-2">
                <label className="label">Search existing customer</label>
                <input
                  type="text"
                  className="input text-sm"
                  placeholder="Name / phone / ID"
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                />
                {searching && <p className="text-[11px] text-gray-400 mt-1">Searching…</p>}
                {!searching && customerResults.length > 0 && (
                  <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-gray-200 bg-white">
                    {customerResults.map(c => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => selectCreditCustomer(c)}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-gray-50 border-b last:border-0"
                      >
                        <p className="font-semibold">{c.name}</p>
                        <p className="text-gray-500">
                          {c.phone}
                          {(c.outstanding_balance ?? 0) > 0 && (
                            <> · Due KES {Number(c.outstanding_balance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</>
                          )}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                className="input text-sm"
                placeholder={creditSale ? 'Full name *' : 'Name'}
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                required={creditSale}
              />
              <input
                type="tel"
                className="input text-sm"
                placeholder={creditSale ? 'Phone *' : 'Phone'}
                value={customerPhone}
                onChange={e => setCustomerPhone(e.target.value)}
                required={creditSale}
              />
            </div>
            {creditSale && (
              <div className="grid grid-cols-2 gap-2 mt-2">
                <input className="input text-sm" placeholder="Location" value={customerLocation} onChange={e => setCustomerLocation(e.target.value)} />
                <input className="input text-sm" placeholder="ID number" value={customerIdNumber} onChange={e => setCustomerIdNumber(e.target.value)} />
              </div>
            )}
          </div>

          <button type="submit" disabled={!canSubmit} className="btn-primary w-full justify-center py-3 text-base shrink-0">
            {loading ? 'Processing…' : quotationMode ? 'Generate Quotation' : creditSale ? 'Confirm Invoice' : 'Confirm Payment'}
          </button>
        </form>
      </div>
    </div>
  );
}
