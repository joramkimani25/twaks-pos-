/**
 * Quick stock transfer modal — accessible from POS.
 * Cashiers can transfer between KABUCHO GEE, T-WAKAS and T-TWO
 * without selecting a requester. All transfers are logged.
 */
import { useEffect, useState } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { inventoryApi } from '../api/inventory';
import { productsApi } from '../api/products';
import type { Product } from '../types';
import { useAuth } from '../context/AuthContext';

const ALLOWED_IDS  = new Set(['kabucho_gee', 't_wakas', 't_two']);
const BRANCH_NAMES: Record<string, string> = {
  kabucho_gee: 'Kabucho Gee',
  t_wakas:     'T-Wakas',
  t_two:       'T-Two',
};

interface Line { product: Product; qty: number }

interface Props {
  onClose: () => void;
}

export default function QuickTransferModal({ onClose }: Props) {
  const { branch, branches } = useAuth();
  const currentId = branch?.id?.toLowerCase() ?? '';

  const targetBranches = branches.filter(
    b => ALLOWED_IDS.has(b.id.toLowerCase()) && b.id.toLowerCase() !== currentId
  );

  const [toBranchId, setToBranchId] = useState(targetBranches[0]?.id ?? '');
  const [search,     setSearch]     = useState('');
  const [results,    setResults]    = useState<Product[]>([]);
  const [nextQty,    setNextQty]    = useState(1);
  const [lines,      setLines]      = useState<Line[]>([]);
  const [notes,      setNotes]      = useState('');
  const [loading,    setLoading]    = useState(false);

  // Source branch must be one of the 3 allowed
  const sourceAllowed = ALLOWED_IDS.has(currentId);

  useEffect(() => {
    if (!search) { setResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await productsApi.list({ q: search, per_page: 12, active: true });
        setResults(res.data.filter(p => p.on_hand > 0));
      } catch { setResults([]); }
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const addLine = (product: Product) => {
    if (lines.some(l => l.product.id === product.id)) {
      toast.error(`${product.name} already in list`);
      return;
    }
    const qty = Math.min(product.on_hand, Math.max(0.01, nextQty));
    if (nextQty > product.on_hand) {
      toast.error(`Only ${product.on_hand} ${product.unit} available`);
    }
    setLines(prev => [...prev, { product, qty }]);
    setSearch('');
    setResults([]);
    setNextQty(1);
  };

  const submit = async () => {
    if (!toBranchId)    { toast.error('Select destination branch'); return; }
    if (!lines.length)  { toast.error('Add at least one product'); return; }
    if (!sourceAllowed) { toast.error('Transfers not allowed from this branch'); return; }
    setLoading(true);
    try {
      const res = await inventoryApi.transfer({
        to_branch_id: toBranchId,
        notes: notes.trim() || undefined,
        lines: lines.map(l => ({ product_id: l.product.id, quantity: l.qty })),
      });
      toast.success(`Transfer sent — ${res.lines} item${res.lines === 1 ? '' : 's'} to ${BRANCH_NAMES[toBranchId] ?? toBranchId}`);
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Transfer failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-xl shadow-2xl max-h-[85vh] flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <ArrowRightLeft size={16} className="text-brand-copper" />
            <h2 className="font-semibold text-gray-800 text-sm">Transfer Stock</h2>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!sourceAllowed && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2 text-sm">
              Transfers are only available between Kabucho Gee, T-Wakas and T-Two.
            </div>
          )}

          {/* Destination + note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="label">Send to branch *</label>
              <select
                className="input text-sm"
                value={toBranchId}
                onChange={e => setToBranchId(e.target.value)}
                disabled={!sourceAllowed}
              >
                {targetBranches.length === 0
                  ? <option value="">No branches available</option>
                  : targetBranches.map(b => (
                    <option key={b.id} value={b.id}>{BRANCH_NAMES[b.id.toLowerCase()] ?? b.name}</option>
                  ))}
              </select>
            </div>
            <div>
              <label className="label">Note (optional)</label>
              <input
                className="input text-sm"
                placeholder="e.g. Urgent request"
                value={notes}
                onChange={e => setNotes(e.target.value)}
              />
            </div>
          </div>

          {/* Product search */}
          <div className="relative">
            <div className="grid grid-cols-[1fr_120px] gap-2">
              <input
                className="input text-sm"
                placeholder="Search product to transfer…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                disabled={!sourceAllowed}
              />
              <input
                type="number"
                min="0.01"
                step="0.01"
                className="input text-sm text-center"
                value={nextQty}
                onChange={e => setNextQty(Number(e.target.value))}
                title="Quantity"
                placeholder="Qty"
              />
            </div>
            {results.length > 0 && (
              <div className="absolute top-full left-0 right-0 z-10 bg-white border border-gray-200 rounded-lg shadow-xl mt-1 max-h-44 overflow-y-auto">
                {results.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addLine(p)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between"
                  >
                    <span className="text-gray-800">{p.name}</span>
                    <span className="text-gray-500 text-xs">On Hand: {p.on_hand} {p.unit}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Lines table */}
          {lines.length > 0 ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left py-1.5 px-1 text-gray-500 font-medium">Product</th>
                  <th className="text-center py-1.5 text-gray-500 font-medium">Available</th>
                  <th className="text-center py-1.5 text-gray-500 font-medium">Qty</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((l, i) => (
                  <tr key={l.product.id}>
                    <td className="py-1.5 px-1 text-gray-800 font-medium">{l.product.name}</td>
                    <td className="py-1.5 text-center text-gray-500">{l.product.on_hand} {l.product.unit}</td>
                    <td className="py-1.5 px-1">
                      <input
                        type="number"
                        min="0.01"
                        max={l.product.on_hand}
                        step="0.01"
                        className="input text-xs text-center w-20 mx-auto"
                        value={l.qty}
                        onChange={e => setLines(prev =>
                          prev.map((x, j) => j === i ? { ...x, qty: Number(e.target.value) } : x)
                        )}
                      />
                    </td>
                    <td className="py-1.5 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => setLines(prev => prev.filter((_, j) => j !== i))}
                        className="text-red-400 hover:text-red-600"
                      >
                        <X size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-center text-sm text-gray-400 py-3">
              Search for a product above and add it to the transfer list.
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-gray-100 flex gap-2">
          <button onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
          <button
            onClick={submit}
            disabled={loading || !lines.length || !toBranchId || !sourceAllowed}
            className="btn-primary flex-1 justify-center text-sm"
          >
            {loading
              ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              : <ArrowRightLeft size={14} />}
            {loading ? 'Transferring…' : `Transfer to ${BRANCH_NAMES[toBranchId] ?? toBranchId}`}
          </button>
        </div>
      </div>
    </div>
  );
}
