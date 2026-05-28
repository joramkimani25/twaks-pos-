import { Plus, Trash2 } from 'lucide-react';
import {
  SETTLEMENT_METHODS,
  createPaymentLineId,
  methodNeedsReference,
  referencePlaceholder,
  sumPaymentLines,
  type PaymentLineInput,
  type SettlementMethod,
} from '../utils/paymentMethods';

interface Props {
  total: number;
  lines: PaymentLineInput[];
  onChange: (lines: PaymentLineInput[]) => void;
  /** When true, paid sum must equal total exactly (credit settlement). */
  exactTotal?: boolean;
  disabled?: boolean;
}

export default function SplitPaymentFields({ total, lines, onChange, exactTotal = false, disabled }: Props) {
  const paid = sumPaymentLines(lines);
  const remaining = Math.max(0, total - paid);
  const overpay = Math.max(0, paid - total);
  const isBalanced = exactTotal ? Math.abs(paid - total) < 0.02 : paid + 0.0001 >= total;

  const updateLine = (id: string, patch: Partial<PaymentLineInput>) => {
    onChange(lines.map(l => (l.id === id ? { ...l, ...patch } : l)));
  };

  const addLine = (method: SettlementMethod = 'cash') => {
    const addAmount = exactTotal ? Math.max(0, remaining) : (remaining > 0 ? remaining : 0);
    onChange([
      ...lines,
      {
        id: createPaymentLineId(),
        method,
        amount: addAmount > 0 ? addAmount.toFixed(2) : '',
        reference: '',
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (lines.length <= 1) return;
    onChange(lines.filter(l => l.id !== id));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label className="label mb-0">Payment breakdown</label>
        <button
          type="button"
          disabled={disabled}
          onClick={() => addLine('cash')}
          className="text-xs font-semibold text-brand-copper flex items-center gap-1 hover:underline disabled:opacity-50"
        >
          <Plus size={14} /> Add line
        </button>
      </div>

      <div className="space-y-2">
        {lines.map((line, idx) => (
          <div key={line.id} className="rounded-lg border border-gray-200 bg-gray-50/80 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-gray-400 w-5">{idx + 1}</span>
              <select
                className="input text-sm flex-1 py-2"
                value={line.method}
                disabled={disabled}
                onChange={e => updateLine(line.id, { method: e.target.value as SettlementMethod })}
              >
                {SETTLEMENT_METHODS.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                step="0.01"
                className="input text-sm w-28 py-2 font-semibold"
                placeholder="Amount"
                value={line.amount}
                disabled={disabled}
                onChange={e => updateLine(line.id, { amount: e.target.value })}
              />
              {lines.length > 1 && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeLine(line.id)}
                  className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                  aria-label="Remove line"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            {methodNeedsReference(line.method) && (
              <input
                type="text"
                className="input text-sm font-mono"
                placeholder={referencePlaceholder(line.method)}
                value={line.reference}
                disabled={disabled}
                onChange={e => updateLine(line.id, { reference: e.target.value })}
              />
            )}
          </div>
        ))}
      </div>

      <div className={`rounded-lg px-3 py-2 text-sm flex flex-wrap justify-between gap-2 ${
        isBalanced ? 'bg-green-50 border border-green-200 text-green-800' : 'bg-amber-50 border border-amber-200 text-amber-900'
      }`}>
        <span>Paid: <strong>KES {paid.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong></span>
        {exactTotal ? (
          <span>Due: <strong>KES {total.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong></span>
        ) : remaining > 0.01 ? (
          <span>Remaining: <strong>KES {remaining.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong></span>
        ) : overpay > 0.01 ? (
          <span>Change: <strong>KES {overpay.toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong></span>
        ) : (
          <span className="font-medium">Balanced</span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SETTLEMENT_METHODS.map(m => (
          <button
            key={m.id}
            type="button"
            disabled={disabled}
            onClick={() => addLine(m.id)}
            className="text-[11px] px-2 py-1 rounded-md border border-gray-200 bg-white text-gray-600 hover:border-brand-copper hover:text-brand-copper"
          >
            + {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}
