import { useState } from 'react';
import { ArrowDownToLine, Package } from 'lucide-react';
import toast from 'react-hot-toast';
import { inventoryApi } from '../api/inventory';
import type { CartLine, Product } from '../types';
import { createCartLineFromProduct } from '../utils/cartLines';
import { useAuth } from '../context/AuthContext';

const BRANCH_DISPLAY: Record<string, string> = {
  kabucho_gee: 'Kabucho Gee',
  t_wakas:     'T-Wakas',
  t_two:       'T-Two',
};

interface Props {
  product: Product;
  onClose: () => void;
  /** Called with the cart line to add after a successful transfer */
  onTransferred: (line: CartLine) => void;
}

export default function CrossBranchTransferModal({ product, onClose, onTransferred }: Props) {
  const { branch } = useAuth();
  const [qty,     setQty]     = useState(1);
  const [loading, setLoading] = useState(false);

  const fromBranchId   = product.branch_id ?? '';
  const fromBranchName = product.branch_name ?? BRANCH_DISPLAY[fromBranchId] ?? fromBranchId;
  const toBranchName   = BRANCH_DISPLAY[branch?.id?.toLowerCase() ?? ''] ?? branch?.name ?? 'your branch';
  const maxQty         = Math.floor(product.on_hand);

  const submit = async () => {
    if (qty <= 0)      { toast.error('Quantity must be greater than 0'); return; }
    if (qty > maxQty)  { toast.error(`Only ${product.on_hand} ${product.unit} available at ${fromBranchName}`); return; }
    setLoading(true);
    try {
      const res = await inventoryApi.pullTransfer({
        from_branch_id: fromBranchId,
        lines: [{ product_id: product.id, quantity: qty }],
        notes: `POS request from ${toBranchName}`,
      });

      const detail = res.lines_detail?.[0];
      const dstId  = detail?.dst_product_id ?? product.id;
      const price  = detail?.selling_price  ?? Number(product.selling_price);
      const unit   = detail?.unit           ?? product.unit;

      const cartLine: CartLine = createCartLineFromProduct(
        { ...product, id: dstId, unit, selling_price: price, cost_price: detail?.cost_price ?? product.cost_price },
        {
          quantity: qty,
          line_total: price * qty,
        }
      );

      toast.success(
        `${qty} ${unit} of "${product.name}" added to cart from ${fromBranchName}`,
        { duration: 4000 }
      );
      onTransferred(cartLine);
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Transfer failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="card w-full max-w-sm shadow-2xl">

        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2 mb-1">
            <div className="w-7 h-7 bg-blue-100 rounded-full flex items-center justify-center shrink-0">
              <ArrowDownToLine size={14} className="text-blue-600" />
            </div>
            <h2 className="font-semibold text-gray-800 text-sm">Request Transfer</h2>
          </div>
          <p className="text-xs text-gray-500 pl-9">
            This item is at <strong>{fromBranchName}</strong>. Transfer stock to <strong>{toBranchName}</strong> first.
          </p>
        </div>

        <div className="p-5 space-y-4">
          {/* Product info */}
          <div className="flex items-start gap-3 bg-gray-50 rounded-xl p-3">
            <div className="w-8 h-8 bg-white rounded-lg border border-gray-200 flex items-center justify-center shrink-0">
              <Package size={15} className="text-gray-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800 leading-tight">{product.name}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Available at {fromBranchName}: <span className="font-semibold text-green-700">{product.on_hand} {product.unit}</span>
              </p>
              <p className="text-xs text-gray-500">
                Sell price: <span className="font-semibold text-brand-copper">KES {Number(product.selling_price).toLocaleString()}</span>
              </p>
            </div>
          </div>

          {/* Quantity */}
          <div>
            <label className="label">How many do you need? *</label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQty(q => Math.max(1, q - 1))}
                className="w-10 h-10 rounded-lg border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-50 text-lg font-bold shrink-0"
              >−</button>
              <input
                type="number"
                min={1}
                max={maxQty}
                step={1}
                className="input text-center text-lg font-bold flex-1"
                value={qty}
                onChange={e => setQty(Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))}
              />
              <button
                type="button"
                onClick={() => setQty(q => Math.min(maxQty, q + 1))}
                className="w-10 h-10 rounded-lg border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-50 text-lg font-bold shrink-0"
              >+</button>
            </div>
            <p className="text-xs text-gray-400 mt-1 text-center">Max: {maxQty} {product.unit}</p>
          </div>

          {/* Transfer summary */}
          <div className="bg-blue-50 rounded-xl p-3 text-xs text-blue-800 space-y-1">
            <div className="flex justify-between"><span>From:</span><span className="font-semibold">{fromBranchName}</span></div>
            <div className="flex justify-between"><span>To:</span><span className="font-semibold">{toBranchName}</span></div>
            <div className="flex justify-between"><span>Quantity:</span><span className="font-semibold">{qty} {product.unit}</span></div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-2 px-5 pb-5">
          <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={loading || qty <= 0 || qty > maxQty}
            className="btn-primary flex-1 justify-center text-sm"
          >
            {loading
              ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              : <ArrowDownToLine size={14} />}
            {loading ? 'Transferring…' : `Transfer ${qty} ${product.unit}`}
          </button>
        </div>
      </div>
    </div>
  );
}
