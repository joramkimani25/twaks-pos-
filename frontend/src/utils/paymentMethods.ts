import type { Payment } from '../types';

/** Methods used to settle money (not invoicing). */
export type SettlementMethod = 'cash' | 'mpesa' | 'cheque' | 'bank';

export type CheckoutMethod = SettlementMethod | 'credit' | 'quotation';

export interface PaymentLineInput {
  id: string;
  method: SettlementMethod;
  amount: string;
  reference: string;
}

export const SETTLEMENT_METHODS: { id: SettlementMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'mpesa', label: 'M-Pesa' },
  { id: 'cheque', label: 'Cheque' },
  { id: 'bank', label: 'Bank Transfer' },
];

export function createPaymentLineId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `pl-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function defaultPaymentLines(total: number): PaymentLineInput[] {
  return [{
    id: createPaymentLineId(),
    method: 'cash',
    amount: total > 0 ? total.toFixed(2) : '',
    reference: '',
  }];
}

export function sumPaymentLines(lines: PaymentLineInput[]): number {
  return lines.reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);
}

export function paymentLinesToPayload(lines: PaymentLineInput[]): Array<{ method: SettlementMethod; amount: number; reference?: string }> {
  return lines
    .map(l => ({
      method: l.method,
      amount: Math.round((parseFloat(l.amount) || 0) * 100) / 100,
      reference: l.reference.trim() || undefined,
    }))
    .filter(l => l.amount > 0);
}

export function paymentLinesToPayments(lines: PaymentLineInput[]): Payment[] {
  return paymentLinesToPayload(lines).map(l => ({
    id: createPaymentLineId(),
    method: l.method as Payment['method'],
    amount: l.amount,
    reference: l.reference,
  }));
}

export function methodNeedsReference(method: SettlementMethod): boolean {
  return method === 'mpesa' || method === 'cheque' || method === 'bank';
}

export function referencePlaceholder(method: SettlementMethod): string {
  switch (method) {
    case 'mpesa': return 'M-Pesa code e.g. QAD12345XY';
    case 'cheque': return 'Cheque number';
    case 'bank': return 'Bank ref / transaction ID';
    default: return 'Reference (optional)';
  }
}

export function formatMethodLabel(method: string): string {
  const m = method.toLowerCase();
  if (m === 'mpesa' || m === 'm-pesa') return 'M-Pesa';
  if (m === 'cheque' || m === 'check') return 'Cheque';
  if (m === 'bank' || m === 'bank_transfer') return 'Bank';
  if (m === 'credit') return 'Invoice (Credit)';
  if (m === 'cash') return 'Cash';
  return m.toUpperCase();
}
