import { useState } from 'react';
import { X, CheckCircle2 } from 'lucide-react';
import type { Sale } from '../types';
import SplitPaymentFields from './SplitPaymentFields';
import { defaultPaymentLines, paymentLinesToPayload, sumPaymentLines, type PaymentLineInput } from '../utils/paymentMethods';

interface Props {
  sale: Sale;
  onConfirm: (payload: { payments: Array<{ method: string; amount: number; reference?: string }> }) => void;
  onClose: () => void;
  loading?: boolean;
}

export default function MarkPaidModal({ sale, onConfirm, onClose, loading }: Props) {
  const outstanding = Number(sale.outstanding_amount ?? sale.total ?? 0);
  const [lines, setLines] = useState<PaymentLineInput[]>(() => defaultPaymentLines(outstanding));
  const paid = sumPaymentLines(lines);
  const balanced = Math.abs(paid - outstanding) < 0.02;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!balanced) return;
    onConfirm({ payments: paymentLinesToPayload(lines) });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full sm:max-w-md shadow-2xl rounded-t-2xl sm:rounded-xl max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
          <div>
            <h2 className="font-semibold text-gray-800 text-sm">Mark as paid</h2>
            <p className="text-xs text-gray-500 mt-0.5 font-mono">{sale.receipt_no}</p>
          </div>
          <button type="button" onClick={onClose} className="btn-icon text-gray-500" aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4 overflow-y-auto">
          <p className="text-sm text-gray-600">
            Outstanding:{' '}
            <strong className="text-brand-copper">
              KES {outstanding.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </strong>
          </p>
          <SplitPaymentFields
            total={outstanding}
            lines={lines}
            onChange={setLines}
            exactTotal
            disabled={loading}
          />
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center min-h-[44px]">
              Cancel
            </button>
            <button type="submit" disabled={loading || !balanced} className="btn-primary flex-1 justify-center min-h-[44px]">
              <CheckCircle2 size={16} />
              {loading ? 'Saving…' : 'Confirm paid'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
