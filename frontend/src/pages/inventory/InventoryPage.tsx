import { useRef, useState, useEffect } from 'react';
import { inventoryApi } from '../../api/inventory';
import { productsApi } from '../../api/products';
import type { Product } from '../../types';
import { Plus, AlertTriangle, RefreshCw, Edit2, Package, Trash2, FileSpreadsheet } from 'lucide-react';
import PageSearch from '../../components/PageSearch';
import toast from 'react-hot-toast';
import clsx from 'clsx';
import { useAuth } from '../../context/AuthContext';

const TRANSFER_ALLOWED_BRANCHES = new Set(['kabucho_gee', 't_wakas', 't_two']);
const ADD_PRODUCT_DENIED_MSG = 'To add products, contact your manager or supervisor.';

export default function InventoryPage() {
  const { isManager, canManageStock, canTransferStock, branches, branch } = useAuth();
  const canOpenTransfer = canTransferStock && !!branch?.id && TRANSFER_ALLOWED_BRANCHES.has(branch.id);
  const [products,    setProducts]    = useState<Product[]>([]);
  const [loading,     setLoading]     = useState(false);
  const [query,       setQuery]       = useState('');
  const [lowOnly,     setLowOnly]     = useState(false);
  const [page,        setPage]        = useState(1);
  const [total,       setTotal]       = useState(0);
  const [showAdj,     setShowAdj]     = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showNew,     setShowNew]     = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const [deletingSelectedBusy, setDeletingSelectedBusy] = useState(false);
  const [deleteProgress, setDeleteProgress] = useState<{ total: number; done: number; ok: number; failed: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await inventoryApi.list({ q: query, low_stock: lowOnly, page, per_page: 50 });
      setProducts(res.data);
      setTotal(res.meta.total);
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [query, lowOnly, page]);
  useEffect(() => { setSelectedIds([]); }, [products]);

  // Margin as percentage: (sell - buy) / buy × 100
  const margin = (p: Product) => {
    const cost = Number(p.cost_price);
    const sell = Number(p.selling_price);
    if (!cost || cost <= 0) return null;
    return ((sell - cost) / cost * 100);
  };

  const COL_SPAN = 10;
  const allFilteredSelected = total > 0 && selectedIds.length >= total;

  const toggleSelectOne = (id: string, checked: boolean) => {
    setSelectedIds(prev => checked ? [...new Set([...prev, id])] : prev.filter(x => x !== id));
  };

  const toggleSelectAllFiltered = async (checked: boolean) => {
    if (!checked) {
      setSelectedIds([]);
      return;
    }

    setSelectingAll(true);
    try {
      const allIds: string[] = [];
      let p = 1;
      while (true) {
        const res = await inventoryApi.list({ q: query, low_stock: lowOnly, page: p, per_page: 200 });
        allIds.push(...res.data.map(item => item.id));
        if (p >= res.meta.pages || res.data.length === 0) break;
        p += 1;
      }
      setSelectedIds(Array.from(new Set(allIds)));
      toast.success(`Selected ${allIds.length} product(s)`);
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to select all products');
    } finally {
      setSelectingAll(false);
    }
  };

  const deleteProduct = async (product: Product) => {
    if (!window.confirm(`Delete product "${product.name}"?`)) return;
    try {
      await productsApi.delete(product.id);
      toast.success('Product deleted');
      load();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    }
  };

  const deleteSelected = async () => {
    if (!selectedIds.length || deletingSelectedBusy) return;
    if (!window.confirm(`Delete ${selectedIds.length} selected product(s)?`)) return;

    setDeletingSelectedBusy(true);
    setDeleteProgress({ total: selectedIds.length, done: 0, ok: 0, failed: 0 });

    let ok = 0;
    let failed = 0;
    const idsToDelete = [...selectedIds];
    for (let i = 0; i < idsToDelete.length; i += 1) {
      const id = idsToDelete[i];
      try {
        await productsApi.delete(id);
        ok += 1;
      } catch {
        failed += 1;
      }
      setDeleteProgress({
        total: idsToDelete.length,
        done: i + 1,
        ok,
        failed,
      });
    }

    try {
      if (ok > 0 && failed === 0) {
        toast.success(`Deleted ${ok} product(s)`);
      } else if (ok > 0 && failed > 0) {
        toast.success(`Deleted ${ok} product(s), ${failed} failed`);
      } else {
        toast.error('No selected products were deleted');
      }
      setSelectedIds([]);
      await load();
    } finally {
      setDeletingSelectedBusy(false);
      setDeleteProgress(null);
    }
  };

  const escCsv = (value: unknown): string => {
    const text = value == null ? '' : String(value);
    if (text.includes('"') || text.includes(',') || text.includes('\n')) {
      return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
  };

  const exportInventoryExcel = async () => {
    setExporting(true);
    try {
      const all: Product[] = [];
      let p = 1;
      while (true) {
        const res = await inventoryApi.list({ q: query, low_stock: lowOnly, page: p, per_page: 100 });
        all.push(...res.data);
        if (p >= res.meta.pages || res.data.length === 0) break;
        p += 1;
      }
      if (all.length === 0) {
        toast.error('No inventory records to export');
        return;
      }

      const headers = [
        'SKU',
        'Product',
        'Category',
        'Unit',
        'On Hand',
        'Min Stock',
        'Buy Price',
        'Sell Price',
        'Stock Status',
      ];
      const rows = all.map(item => {
        const out = item.on_hand <= 0;
        const low = !out && item.on_hand <= item.min_stock_level;
        const status = out ? 'Out' : low ? 'Low' : 'OK';
        return [
          item.sku,
          item.name,
          item.category ?? '',
          item.unit,
          item.on_hand,
          item.min_stock_level,
          Number(item.cost_price).toFixed(2),
          Number(item.selling_price).toFixed(2),
          status,
        ];
      });

      const csv = [headers, ...rows].map(r => r.map(escCsv).join(',')).join('\r\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `inventory-${stamp}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Inventory export downloaded (Excel-ready CSV)');
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to export inventory');
    } finally {
      setExporting(false);
    }
  };

  const openAddProduct = () => {
    if (!canManageStock) {
      toast.error(ADD_PRODUCT_DENIED_MSG);
      return;
    }
    setShowNew(true);
  };

  const importInventoryCsv = async (file: File) => {
    if (!canManageStock) return;
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    if (!isCsv) {
      toast.error('Please upload CSV file. From Excel use: Save As -> CSV.');
      return;
    }

    setUploading(true);
    try {
      const csvText = await file.text();
      const lines = csvText.split(/\r\n|\r|\n/).filter(Boolean);
      const header = lines.length > 0 ? lines[0].split(',').map(h => h.trim().toLowerCase()) : [];
      const firstData = lines.length > 1 ? lines[1].split(',').map(v => v.trim()) : [];
      const skuIdx = header.findIndex(h => h === 'sku');
      const productIdx = header.findIndex(h => h === 'product' || h === 'product name' || h === 'product_name' || h === 'item');
      const firstSku = skuIdx >= 0 ? (firstData[skuIdx] ?? '').replace(/^"|"$/g, '') : '';
      const firstProduct = productIdx >= 0 ? (firstData[productIdx] ?? '').replace(/^"|"$/g, '') : '';

      const res = await inventoryApi.importCsv({ csv_text: csvText, file_name: file.name });
      toast.success(
        `Import done. Rows: ${res.rows}, Created: ${res.created}, Updated: ${res.updated}, Stock synced: ${res.stock_adjusted}, Skipped: ${res.skipped}`
      );
      if (res.errors?.length) {
        toast.error(`Some rows were skipped. First issue: ${res.errors[0]}`);
      }
      // Make imported items immediately visible in UI.
      setLowOnly(false);
      setPage(1);
      if (firstSku) setQuery(firstSku);
      else if (firstProduct) setQuery(firstProduct);
      else await load();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to import inventory CSV');
    } finally {
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="page-header">
        <h1 className="text-lg md:text-xl font-bold text-gray-800">Inventory</h1>
        <div className="page-header-actions">
          <button onClick={exportInventoryExcel} disabled={exporting} className="btn-secondary text-sm">
            <FileSpreadsheet size={14} />
            {exporting ? 'Exporting…' : 'Export Excel'}
          </button>
          {canManageStock && (
            <>
              <input
                ref={uploadInputRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) void importInventoryCsv(file);
                }}
              />
              <button
                onClick={() => uploadInputRef.current?.click()}
                disabled={uploading}
                className="btn-secondary text-sm"
                title="Upload inventory CSV from Excel"
              >
                <FileSpreadsheet size={14} />
                {uploading ? 'Uploading…' : 'Upload Excel/CSV'}
              </button>
            </>
          )}
          {isManager && (
            <button
              onClick={deleteSelected}
              disabled={!selectedIds.length || deletingSelectedBusy || selectingAll}
              className="btn-ghost text-sm text-red-600 hover:text-red-700 disabled:text-gray-300 disabled:pointer-events-none"
            >
              <Trash2 size={14} /> Delete Selected ({selectedIds.length})
            </button>
          )}
          <button onClick={() => setShowAdj(true)} className="btn-secondary text-sm">
            <Edit2 size={14} /> Adjust Stock
          </button>
          {canOpenTransfer && (
            <button onClick={() => setShowTransfer(true)} className="btn-secondary text-sm">
              <RefreshCw size={14} /> Transfer Stock
            </button>
          )}
          <button
            type="button"
            onClick={openAddProduct}
            className="btn-primary text-sm"
            title={canManageStock ? undefined : ADD_PRODUCT_DENIED_MSG}
          >
            <Plus size={14} /> Add Product
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-3 flex flex-wrap gap-3 items-center">
        <PageSearch
          value={query}
          onChange={v => { setQuery(v); setPage(1); }}
          placeholder="Search products…"
          className="min-w-[12rem] flex-1 max-w-md"
        />
        <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={e => { setLowOnly(e.target.checked); setPage(1); }}
            className="accent-brand-copper"
          />
          <AlertTriangle size={13} className="text-yellow-500" />
          Low stock only
        </label>
        <button onClick={load} className="btn-ghost text-sm">
          <RefreshCw size={13} />
        </button>
        <span className="text-xs text-gray-500 font-medium">{total} items</span>
        {selectingAll && <span className="text-xs text-brand-copper font-medium">Selecting all products...</span>}
        {uploading && <span className="text-xs text-brand-copper font-medium">Importing inventory file...</span>}
        {deleteProgress && (
          <span className="text-xs text-red-600 font-medium">
            Deleting {deleteProgress.done}/{deleteProgress.total} (ok: {deleteProgress.ok}, failed: {deleteProgress.failed})
          </span>
        )}
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="table-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
              <th className="text-center px-2 py-3 w-8">
                {isManager ? (
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={e => { void toggleSelectAllFiltered(e.target.checked); }}
                    disabled={selectingAll || deletingSelectedBusy || loading}
                    className="accent-brand-copper"
                    title="Select all filtered products"
                  />
                ) : null}
              </th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Product</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide hidden lg:table-cell">SKU</th>
                <th className="text-left px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide hidden md:table-cell">Category</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Buy Price</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Sell Price</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide hidden sm:table-cell">Margin</th>
                <th className="text-right px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">On Hand</th>
                <th className="text-center px-4 py-3 text-xs text-gray-500 font-medium uppercase tracking-wide">Status</th>
                <th className="px-3 py-3 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan={COL_SPAN} className="text-center py-12">
                  <div className="w-6 h-6 border-2 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin mx-auto" />
                </td></tr>
              ) : products.length === 0 ? (
                <tr><td colSpan={COL_SPAN} className="text-center py-12 text-gray-500">
                  <Package size={32} className="mx-auto mb-2 opacity-30" />
                  <p>No products found</p>
                </td></tr>
              ) : products.map(p => {
                const m       = margin(p);
                const outStock = p.on_hand <= 0;
                const lowStock = !outStock && p.on_hand <= p.min_stock_level;
                return (
                  <tr key={p.id} className="hover:bg-gray-50/80 transition-colors group">
                    <td className="px-2 py-3 text-center">
                      {isManager ? (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(p.id)}
                          onChange={e => toggleSelectOne(p.id, e.target.checked)}
                          disabled={deletingSelectedBusy}
                          className="accent-brand-copper"
                        />
                      ) : null}
                    </td>
                    {/* Product */}
                    <td className="px-4 py-3">
                      <p className="text-gray-800 font-medium leading-tight">{p.name}</p>
                      <p className="text-[11px] text-gray-400 mt-0.5 md:hidden">{p.category || ''}</p>
                    </td>

                    {/* SKU */}
                    <td className="px-4 py-3 text-gray-400 font-mono text-xs hidden lg:table-cell">{p.sku}</td>

                    {/* Category */}
                    <td className="px-4 py-3 text-gray-500 text-xs hidden md:table-cell">{p.category || '—'}</td>

                    {/* Buy Price */}
                    <td className="px-4 py-3 text-right">
                      {Number(p.cost_price) > 0 ? (
                        <span className="text-gray-600 text-sm">
                          KES {Number(p.cost_price).toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-gray-300 text-xs">—</span>
                      )}
                    </td>

                    {/* Sell Price */}
                    <td className="px-4 py-3 text-right">
                      <span className="font-bold text-brand-copper">
                        KES {Number(p.selling_price).toLocaleString()}
                      </span>
                    </td>

                    {/* Margin */}
                    <td className="px-4 py-3 text-right hidden sm:table-cell">
                      {m !== null ? (
                        <span className={clsx(
                          'text-xs font-semibold px-1.5 py-0.5 rounded',
                          m >= 30 ? 'bg-green-100 text-green-700' :
                          m >= 10 ? 'bg-blue-100 text-blue-700' :
                          m >= 0  ? 'bg-yellow-100 text-yellow-700' :
                                    'bg-red-100 text-red-600'
                        )}>
                          {m >= 0 ? '+' : ''}{m.toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-gray-300 text-xs">—</span>
                      )}
                    </td>

                    {/* On Hand */}
                    <td className={clsx(
                      'px-4 py-3 text-right font-bold text-sm',
                      outStock ? 'text-red-600' :
                      lowStock ? 'text-yellow-700' : 'text-green-700'
                    )}>
                      {Number(p.on_hand)} <span className="font-normal text-gray-400 text-xs">{p.unit}</span>
                    </td>

                    {/* Status */}
                    <td className="px-4 py-3 text-center">
                      {outStock
                        ? <span className="badge-red">Out</span>
                        : lowStock
                          ? <span className="badge-yellow">Low</span>
                          : <span className="badge-green">OK</span>
                      }
                    </td>

                    {/* Edit button */}
                    <td className="px-3 py-3 text-center">
                      <div className="inline-flex items-center gap-1">
                        {canManageStock && (
                          <button
                            type="button"
                            onClick={() => setEditProduct(p)}
                            title="Edit product"
                            className="btn-ghost py-1 px-1.5 text-gray-500 hover:text-brand-copper"
                          >
                            <Edit2 size={14} />
                          </button>
                        )}
                        {isManager && (
                          <button
                            onClick={() => deleteProduct(p)}
                            title="Delete product"
                            className="btn-ghost py-1 px-1.5 text-red-600 hover:text-red-700"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {total > 50 && (
          <div className="flex justify-center gap-2 px-4 py-3 border-t border-gray-100">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="btn-secondary text-xs py-1.5">Prev</button>
            <span className="text-xs text-gray-500 self-center">Page {page} of {Math.ceil(total / 50)}</span>
            <button disabled={page * 50 >= total} onClick={() => setPage(p => p + 1)} className="btn-secondary text-xs py-1.5">Next</button>
          </div>
        )}
      </div>

      {showAdj    && <AdjustModal     onClose={() => { setShowAdj(false);     load(); }} />}
      {showTransfer && (
        <TransferStockModal
          onClose={() => { setShowTransfer(false); load(); }}
          branches={branches}
          currentBranchId={branch?.id || ''}
        />
      )}
      {showNew    && <NewProductModal  onClose={() => { setShowNew(false);     load(); }} />}
      {editProduct && <EditProductModal product={editProduct} onClose={() => { setEditProduct(null); load(); }} />}
    </div>
  );
}

// ── Edit Product Modal ────────────────────────────────────────────────────────
function EditProductModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const [form, setForm] = useState({
    name: product.name,
    sku: product.sku || '',
    unit: product.unit || 'pcs',
    description: product.description || '',
    category_name: product.category || '',
    cost_price: String(product.cost_price ?? ''),
    selling_price: String(product.selling_price ?? ''),
    min_stock_level: String(product.min_stock_level ?? '0'),
    on_hand: String(product.on_hand ?? '0'),
    active: product.active !== false,
  });
  const [loading, setLoading] = useState(false);

  const cost = parseFloat(form.cost_price) || 0;
  const sell = parseFloat(form.selling_price) || 0;
  const marginPct = cost > 0 && sell > 0 ? ((sell - cost) / cost * 100) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) { toast.error('Product name is required'); return; }
    if (sell <= 0) { toast.error('Selling price must be greater than 0'); return; }
    if (cost > 0 && sell < cost) {
      toast.error('Sell price cannot be below buy price');
      return;
    }

    setLoading(true);
    try {
      await productsApi.update(product.id, {
        name,
        sku: form.sku.trim(),
        description: form.description.trim(),
        unit: form.unit.trim() || 'pcs',
        category_name: form.category_name.trim(),
        cost_price: cost,
        selling_price: sell,
        min_stock_level: parseFloat(form.min_stock_level) || 0,
        on_hand: parseFloat(form.on_hand) || 0,
        active: form.active,
      });
      toast.success('Product updated');
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const f = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }));

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto">
      <div className="card w-full max-w-md shadow-2xl my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-gray-800 text-sm">Edit Product</h2>
            <p className="text-xs text-gray-500 mt-0.5 font-mono">{product.sku}</p>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>

        <form onSubmit={submit} className="p-4 space-y-3 max-h-[min(80vh,calc(100dvh-4rem))] overflow-y-auto">
          <div>
            <label className="label">Product Name *</label>
            <input className="input text-sm" required value={form.name} onChange={f('name')} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">SKU</label>
              <input className="input text-sm font-mono" value={form.sku} onChange={f('sku')} />
            </div>
            <div>
              <label className="label">Unit</label>
              <input className="input text-sm" placeholder="pcs" value={form.unit} onChange={f('unit')} />
            </div>
          </div>

          <div>
            <label className="label">Description</label>
            <textarea className="input text-sm min-h-[60px] resize-y" placeholder="Optional" value={form.description} onChange={f('description')} />
          </div>

          <div>
            <label className="label">Category</label>
            <input className="input text-sm" placeholder="e.g. Pipes" value={form.category_name} onChange={f('category_name')} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">Buy Price (Cost)</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
                <input type="number" step="0.01" min="0" className="input text-sm pl-10" value={form.cost_price} onChange={f('cost_price')} />
              </div>
            </div>
            <div>
              <label className="label">Sell Price *</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
                <input type="number" step="0.01" min="0.01" required className="input text-sm pl-10 font-semibold" value={form.selling_price} onChange={f('selling_price')} />
              </div>
            </div>
          </div>

          {marginPct !== null && (
            <div className={clsx(
              'rounded-lg px-3 py-2 flex justify-between text-xs font-medium',
              marginPct >= 0 ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-600 border border-red-200'
            )}>
              <span>Margin</span>
              <span>{marginPct >= 0 ? '+' : ''}{marginPct.toFixed(1)}%</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">On Hand (Stock)</label>
              <div className="relative">
                <input type="number" step="0.01" min="0" className="input text-sm pr-12" value={form.on_hand} onChange={f('on_hand')} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">{form.unit || 'pcs'}</span>
              </div>
            </div>
            <div>
              <label className="label">Min Stock Alert</label>
              <input type="number" min="0" step="1" className="input text-sm" value={form.min_stock_level} onChange={f('min_stock_level')} />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.active}
              onChange={e => setForm(prev => ({ ...prev, active: e.target.checked }))}
              className="accent-brand-copper"
            />
            Active (visible on POS when stocked)
          </label>

          <div className="flex gap-2 pt-1 border-t border-gray-100">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1 justify-center text-sm">
              {loading ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Adjust Stock Modal ────────────────────────────────────────────────────────
function AdjustModal({ onClose }: { onClose: () => void }) {
  const [search,  setSearch]  = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [lines,   setLines]   = useState<Array<{ product: Product; qty: number }>>([]);
  const [reason,  setReason]  = useState('');
  const [loading, setLoading] = useState(false);

  const doSearch = async (q: string) => {
    if (!q) { setResults([]); return; }
    const res = await inventoryApi.list({ q, per_page: 10 });
    setResults(res.data);
  };

  useEffect(() => {
    const t = setTimeout(() => doSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const addLine = (p: Product) => {
    if (lines.find(l => l.product.id === p.id)) return;
    setLines(prev => [...prev, { product: p, qty: 0 }]);
    setSearch('');
    setResults([]);
  };

  const submit = async () => {
    const nonZero = lines.filter(l => l.qty !== 0);
    if (!nonZero.length) { toast.error('No adjustments entered'); return; }
    if (!reason)         { toast.error('Reason is required'); return; }
    setLoading(true);
    try {
      await inventoryApi.adjust({
        lines: nonZero.map(l => ({ product_id: l.product.id, quantity_change: l.qty })),
        reason,
      });
      toast.success('Adjustment saved');
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-lg shadow-2xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">Stock Adjustment</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div>
            <label className="label">Reason *</label>
            <input className="input text-sm" placeholder="e.g. Physical count correction" value={reason} onChange={e => setReason(e.target.value)} />
          </div>
          <div className="relative">
            <input className="input text-sm" placeholder="Search product to adjust…" value={search} onChange={e => setSearch(e.target.value)} />
            {results.length > 0 && (
              <div className="absolute top-full left-0 right-0 z-10 bg-white border border-gray-200 rounded-lg shadow-xl mt-1 max-h-40 overflow-y-auto">
                {results.map(p => (
                  <button key={p.id} onClick={() => addLine(p)} className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between">
                    <span className="text-gray-800">{p.name}</span>
                    <span className="text-gray-500 text-xs">{p.on_hand} {p.unit} in stock</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {lines.map((l, i) => (
            <div key={l.product.id} className="bg-gray-50 border border-gray-100 rounded-lg p-3">
              <div className="flex justify-between items-center mb-2">
                <p className="text-sm text-gray-800 font-medium">{l.product.name}</p>
                <span className="text-xs text-gray-500 bg-white border border-gray-200 rounded px-1.5 py-0.5">
                  {l.product.on_hand} {l.product.unit}
                </span>
              </div>
              <div className="flex gap-2 items-center">
                <div className="flex-1 relative">
                  <input
                    type="number"
                    className="input text-sm text-center"
                    placeholder="Qty change (+ or −)"
                    value={l.qty || ''}
                    onChange={e => setLines(prev => prev.map((x, j) => j === i ? { ...x, qty: Number(e.target.value) } : x))}
                  />
                </div>
                {l.qty !== 0 && (
                  <span className={clsx(
                    'text-xs font-medium px-2 py-1 rounded',
                    l.qty > 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
                  )}>
                    {l.qty > 0 ? '+' : ''}{l.qty}
                  </span>
                )}
                <button onClick={() => setLines(prev => prev.filter((_, j) => j !== i))} className="text-gray-300 hover:text-red-500 text-lg leading-none">×</button>
              </div>
            </div>
          ))}
          {lines.length === 0 && (
            <p className="text-center text-sm text-gray-400 py-4">Search for a product above to add it</p>
          )}
        </div>
        <div className="p-4 border-t border-gray-100 flex gap-2">
          <button onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
          <button onClick={submit} disabled={loading} className="btn-primary flex-1 justify-center text-sm">
            {loading ? '…' : 'Save Adjustment'}
          </button>
        </div>
      </div>
    </div>
  );
}

function TransferStockModal({
  onClose,
  branches,
  currentBranchId,
}: {
  onClose: () => void;
  branches: Array<{ id: string; name: string }>;
  currentBranchId: string;
}) {
  const [toBranchId, setToBranchId] = useState('');
  const [requestedByUserId, setRequestedByUserId] = useState('');
  const [requestersLoading, setRequestersLoading] = useState(false);
  const [requesters, setRequesters] = useState<Array<{ id: string; full_name: string; username: string; role: string }>>([]);
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [nextQty, setNextQty] = useState(1);
  const [results, setResults] = useState<Product[]>([]);
  const [lines, setLines] = useState<Array<{ product: Product; qty: number }>>([]);
  const [loading, setLoading] = useState(false);

  const sourceBranchAllowed = TRANSFER_ALLOWED_BRANCHES.has(currentBranchId);
  const targetBranches = branches.filter(
    b => b.id !== currentBranchId
      && TRANSFER_ALLOWED_BRANCHES.has(b.id)
      && sourceBranchAllowed
  );

  useEffect(() => {
    if (!search) { setResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await inventoryApi.list({ q: search, per_page: 12 });
        setResults(res.data);
      } catch {
        setResults([]);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!toBranchId) {
      setRequesters([]);
      setRequestedByUserId('');
      return;
    }
    let disposed = false;
    const run = async () => {
      setRequestersLoading(true);
      try {
        const items = await inventoryApi.transferRequesters(toBranchId);
        if (disposed) return;
        setRequesters(items);
        setRequestedByUserId(prev => (prev && items.some(x => x.id === prev)) ? prev : '');
      } catch (err: unknown) {
        if (disposed) return;
        setRequesters([]);
        setRequestedByUserId('');
        toast.error((err as Error).message || 'Failed to load requesters');
      } finally {
        if (!disposed) setRequestersLoading(false);
      }
    };
    void run();
    return () => { disposed = true; };
  }, [toBranchId]);

  const addLine = (product: Product, qtyInput?: number) => {
    if (lines.some(l => l.product.id === product.id)) return;
    const desired = Number.isFinite(qtyInput ?? nextQty) ? Number(qtyInput ?? nextQty) : 1;
    const qty = Math.min(product.on_hand, Math.max(0.01, desired));
    if (desired > product.on_hand) {
      toast.error(`Only ${product.on_hand} ${product.unit} available for ${product.name}`);
    }
    setLines(prev => [...prev, { product, qty }]);
    setSearch('');
    setResults([]);
    setNextQty(1);
  };

  const submit = async () => {
    if (!toBranchId) { toast.error('Select destination branch'); return; }
    if (!requestedByUserId) { toast.error('Select who requested this transfer'); return; }
    const valid = lines.filter(l => l.qty > 0);
    if (!valid.length) { toast.error('Add at least one product and quantity'); return; }
    setLoading(true);
    try {
      const res = await inventoryApi.transfer({
        to_branch_id: toBranchId,
        requested_by_user_id: requestedByUserId,
        notes: notes.trim() || undefined,
        lines: valid.map(l => ({ product_id: l.product.id, quantity: l.qty })),
      });
      toast.success(`Transfer completed (${res.lines} line${res.lines === 1 ? '' : 's'})`);
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Transfer failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-2xl shadow-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">Transfer Stock Between Branches</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!sourceBranchAllowed && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Transfers are only allowed between KABUCHO GEE, T-WAKAS, and T-TWO.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div>
              <label className="label">Destination Branch *</label>
              <select className="input text-sm" value={toBranchId} onChange={e => setToBranchId(e.target.value)} disabled={!sourceBranchAllowed}>
                <option value="">Select branch...</option>
                {targetBranches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Requested By *</label>
              <select
                className="input text-sm"
                value={requestedByUserId}
                onChange={e => setRequestedByUserId(e.target.value)}
                disabled={!toBranchId || requestersLoading || !sourceBranchAllowed}
              >
                <option value="">
                  {!toBranchId
                    ? 'Select destination first...'
                    : requestersLoading
                      ? 'Loading users...'
                      : 'Select requester...'}
                </option>
                {requesters.map(u => (
                  <option key={u.id} value={u.id}>
                    {(u.full_name || u.username)} ({u.role.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="label">Note</label>
              <input className="input text-sm" placeholder="Optional transfer note" value={notes} onChange={e => setNotes(e.target.value)} />
            </div>
          </div>

          <div className="relative">
            <div className="grid grid-cols-[1fr_130px] gap-2">
              <input className="input text-sm" placeholder="Search product to transfer..." value={search} onChange={e => setSearch(e.target.value)} />
              <input
                type="number"
                min="0.01"
                step="0.01"
                className="input text-sm text-center"
                value={nextQty}
                onChange={e => setNextQty(Number(e.target.value))}
                placeholder="Qty"
                title="Transfer quantity"
              />
            </div>
            {results.length > 0 && (
              <div className="absolute top-full left-0 right-0 z-10 bg-white border border-gray-200 rounded-lg shadow-xl mt-1 max-h-44 overflow-y-auto">
                {results.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addLine(p, nextQty)}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between"
                  >
                    <span className="text-gray-800">{p.name}</span>
                    <span className="text-gray-500">On Hand: {p.on_hand} {p.unit}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {lines.length > 0 ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left py-1.5 text-gray-500 font-medium">Product</th>
                  <th className="text-center py-1.5 text-gray-500 font-medium">Available</th>
                  <th className="text-center py-1.5 text-gray-500 font-medium">Transfer Qty</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lines.map((l, i) => (
                  <tr key={l.product.id}>
                    <td className="py-1.5 text-gray-800 font-medium">{l.product.name}</td>
                    <td className="py-1.5 text-center text-gray-600">{l.product.on_hand} {l.product.unit}</td>
                    <td className="py-1.5 px-1">
                      <input
                        type="number"
                        min="0.01"
                        max={l.product.on_hand}
                        step="0.01"
                        className="input text-xs text-center w-24 mx-auto"
                        value={l.qty}
                        onChange={e => setLines(prev => prev.map((x, j) => j === i ? { ...x, qty: Number(e.target.value) } : x))}
                      />
                    </td>
                    <td className="py-1.5 pl-2 text-right">
                      <button type="button" onClick={() => setLines(prev => prev.filter((_, j) => j !== i))} className="text-red-400 hover:text-red-600">×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-center text-sm text-gray-400 py-3">Search and add products to transfer.</p>
          )}
        </div>
        <div className="p-4 border-t border-gray-100 flex gap-2">
          <button onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
          <button
            onClick={submit}
            disabled={loading || !lines.length || !toBranchId || !requestedByUserId || !sourceBranchAllowed}
            className="btn-primary flex-1 justify-center text-sm"
          >
            {loading ? 'Transferring...' : 'Transfer Stock'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── New Product Modal ─────────────────────────────────────────────────────────
function NewProductModal({ onClose }: { onClose: () => void }) {
  const { canManageStock } = useAuth();
  const [form, setForm] = useState({
    name: '', sku: '', unit: 'pcs',
    selling_price: '', cost_price: '',
    category_name: '', min_stock_level: '0', on_hand: '0',
  });
  const [loading, setLoading] = useState(false);

  const cost   = parseFloat(form.cost_price)   || 0;
  const sell   = parseFloat(form.selling_price) || 0;
  const margin = cost > 0 && sell > 0 ? ((sell - cost) / cost * 100) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageStock) {
      toast.error(ADD_PRODUCT_DENIED_MSG);
      return;
    }
    setLoading(true);
    try {
      await productsApi.create({
        ...form,
        selling_price:   Number(form.selling_price),
        cost_price:      Number(form.cost_price),
        min_stock_level: Number(form.min_stock_level),
        on_hand:         Number(form.on_hand),
      });
      toast.success('Product created');
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const f = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="card w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-800 text-sm">Add Product</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-lg">&times;</button>
        </div>
        <form onSubmit={submit} className="p-4 space-y-3">
          <div>
            <label className="label">Product Name *</label>
            <input className="input text-sm" required placeholder="e.g. PVC Pipe 4 inch" value={form.name} onChange={f('name')} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label">SKU</label><input className="input text-sm" placeholder="Auto-generated" value={form.sku} onChange={f('sku')} /></div>
            <div><label className="label">Unit</label><input className="input text-sm" placeholder="pcs / kg / m…" value={form.unit} onChange={f('unit')} /></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">Buy Price (Cost)</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
                <input type="number" step="0.01" min="0" className="input text-sm pl-10" placeholder="0.00" value={form.cost_price} onChange={f('cost_price')} />
              </div>
            </div>
            <div>
              <label className="label">Sell Price *</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">KES</span>
                <input type="number" step="0.01" min="0.01" required className="input text-sm pl-10 font-semibold" placeholder="0.00" value={form.selling_price} onChange={f('selling_price')} />
              </div>
            </div>
          </div>

          {/* Live margin preview */}
          {margin !== null && (
            <div className={clsx(
              'rounded-lg px-3 py-2 flex justify-between text-xs font-medium',
              margin >= 0 ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-600 border border-red-200'
            )}>
              <span>Margin preview</span>
              <span>{margin >= 0 ? '+' : ''}{margin.toFixed(1)}% &nbsp;(KES {(sell - cost).toLocaleString(undefined, { minimumFractionDigits: 2 })} profit)</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div><label className="label">Category</label><input className="input text-sm" placeholder="e.g. Pipes" value={form.category_name} onChange={f('category_name')} /></div>
            <div><label className="label">Min Stock Alert</label><input type="number" min="0" className="input text-sm" value={form.min_stock_level} onChange={f('min_stock_level')} /></div>
          </div>
          <div>
            <label className="label">On Hand (Opening Stock)</label>
            <div className="relative">
              <input
                type="number"
                step="0.01"
                className="input text-sm pr-12"
                value={form.on_hand}
                onChange={f('on_hand')}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs">
                {form.unit || 'pcs'}
              </span>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary flex-1 justify-center text-sm">Cancel</button>
            <button type="submit" disabled={loading} className="btn-primary flex-1 justify-center text-sm">
              {loading ? '…' : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
