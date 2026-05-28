import { useEffect, useState } from 'react';
import { backofficeApi, type BoBulkImportResult } from '../../api/backoffice';
import toast from 'react-hot-toast';
import { Upload } from 'lucide-react';

export default function BackOfficeInventory() {
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [allBranches, setAllBranches] = useState(true);
  const [csvText, setCsvText] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<BoBulkImportResult | null>(null);

  const [oneName, setOneName] = useState('');
  const [oneSku, setOneSku] = useState('');
  const [oneSell, setOneSell] = useState('');
  const [oneCost, setOneCost] = useState('');
  const [oneQty, setOneQty] = useState('');
  const [oneUnit, setOneUnit] = useState('pcs');
  const [oneCat, setOneCat] = useState('');

  useEffect(() => {
    backofficeApi.meta().then(m => {
      setBranches(m.branches);
      const init: Record<string, boolean> = {};
      m.branches.forEach(b => { init[b.id] = false; });
      setSelected(init);
    }).catch(() => {});
  }, []);

  const branchPayload = (): string[] => {
    if (allBranches) return ['all'];
    const ids = Object.entries(selected).filter(([, v]) => v).map(([k]) => k);
    if (!ids.length) {
      toast.error('Select at least one branch or choose All branches');
      throw new Error('no branches');
    }
    return ids;
  };

  const runImport = async (rows: Record<string, unknown>[]): Promise<boolean> => {
    let ids: string[];
    try {
      ids = branchPayload();
    } catch {
      return false;
    }
    if (!rows.length) {
      toast.error('Nothing to import');
      return false;
    }
    setBusy(true);
    try {
      const res = await backofficeApi.bulkImport({ branch_ids: ids, rows });
      setLastResult(res);
      toast.success('Import completed');
      return true;
    } catch (e: unknown) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCsvImport = () => {
    const text = csvText.trim();
    if (!text) {
      toast.error('Paste CSV text or choose a file');
      return;
    }
    let ids: string[];
    try {
      ids = branchPayload();
    } catch {
      return;
    }
    setBusy(true);
    backofficeApi.bulkImport({ branch_ids: ids, csv_text: text })
      .then(res => {
        setLastResult(res);
        toast.success('Import completed');
      })
      .catch(e => toast.error((e as Error).message))
      .finally(() => setBusy(false));
  };

  const handleFile = (f: File | null) => {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(typeof reader.result === 'string' ? reader.result : '');
      toast.success(`Loaded ${f.name}`);
    };
    reader.readAsText(f);
  };

  const submitOne = async () => {
    const sell = parseFloat(oneSell);
    const qty = parseFloat(oneQty || '0');
    if (!oneName.trim()) {
      toast.error('Product name required');
      return;
    }
    if (!(sell > 0) && !(parseFloat(oneCost) > 0)) {
      toast.error('Selling price or cost required');
      return;
    }
    const row: Record<string, unknown> = {
      name: oneName.trim(),
      sku: oneSku.trim(),
      selling_price: sell,
      cost_price: parseFloat(oneCost) || 0,
      quantity: qty,
      unit: oneUnit.trim() || 'pcs',
      category: oneCat.trim(),
    };
    const ok = await runImport([row]);
    if (ok) {
      setOneName('');
      setOneSku('');
      setOneSell('');
      setOneCost('');
      setOneQty('');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-gray-900">Inventory import</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Bulk CSV or single rows — applies to one branch, several, or all. Rows match existing items by SKU; otherwise new products are created.
        </p>
      </div>

      <div className="card p-4 md:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-gray-800">Target branches</h2>
        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            checked={allBranches}
            onChange={e => setAllBranches(e.target.checked)}
            className="rounded border-gray-300 text-brand-copper focus:ring-brand-copper"
          />
          All branches
        </label>
        {!allBranches && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
            {branches.map(b => (
              <label key={b.id} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected[b.id] ?? false}
                  onChange={e => setSelected(s => ({ ...s, [b.id]: e.target.checked }))}
                  className="rounded border-gray-300 text-brand-copper focus:ring-brand-copper"
                />
                {b.name}
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="card p-4 md:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Upload size={18} className="text-brand-copper" />
          <h2 className="text-sm font-semibold text-gray-800">CSV (paste or file)</h2>
        </div>
        <p className="text-xs text-gray-500">
          Header row required. Columns: <span className="font-mono">name</span>,{' '}
          <span className="font-mono">sku</span>,{' '}
          <span className="font-mono">selling_price</span>,{' '}
          <span className="font-mono">cost_price</span>,{' '}
          <span className="font-mono">quantity</span>,{' '}
          <span className="font-mono">unit</span>,{' '}
          <span className="font-mono">category</span>
          (aliases: price → selling_price, qty → quantity).
        </p>
        <input
          type="file"
          accept=".csv,.txt,text/csv"
          className="text-sm"
          onChange={e => handleFile(e.target.files?.[0] ?? null)}
        />
        <textarea
          className="input font-mono text-xs min-h-[200px] md:min-h-[280px]"
          placeholder="name,sku,selling_price,cost_price,quantity,unit,category"
          value={csvText}
          onChange={e => setCsvText(e.target.value)}
        />
        <button type="button" className="btn-primary" disabled={busy} onClick={handleCsvImport}>
          {busy ? 'Importing…' : 'Run CSV import'}
        </button>
      </div>

      <div className="card p-4 md:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-gray-800">Add one product</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="label text-xs">Name *</label>
            <input className="input" value={oneName} onChange={e => setOneName(e.target.value)} />
          </div>
          <div>
            <label className="label text-xs">SKU</label>
            <input className="input font-mono text-sm" value={oneSku} onChange={e => setOneSku(e.target.value)} placeholder="Optional — match existing" />
          </div>
          <div>
            <label className="label text-xs">Selling price</label>
            <input type="number" step="0.01" className="input" value={oneSell} onChange={e => setOneSell(e.target.value)} />
          </div>
          <div>
            <label className="label text-xs">Cost price</label>
            <input type="number" step="0.01" className="input" value={oneCost} onChange={e => setOneCost(e.target.value)} />
          </div>
          <div>
            <label className="label text-xs">Quantity to add</label>
            <input type="number" step="0.01" className="input" value={oneQty} onChange={e => setOneQty(e.target.value)} />
          </div>
          <div>
            <label className="label text-xs">Unit</label>
            <input className="input" value={oneUnit} onChange={e => setOneUnit(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className="label text-xs">Category</label>
            <input className="input" value={oneCat} onChange={e => setOneCat(e.target.value)} placeholder="Imported if empty" />
          </div>
        </div>
        <button type="button" className="btn-primary" disabled={busy} onClick={submitOne}>
          Add to selected branches
        </button>
      </div>

      {lastResult && (
        <div className="card p-4 border border-gray-200 bg-gray-50">
          <h3 className="text-sm font-semibold text-gray-800 mb-2">Last run</h3>
          <ul className="text-xs text-gray-700 space-y-2 font-mono">
            {Object.entries(lastResult.branches).map(([bid, r]) => (
              <li key={bid}>
                <span className="font-semibold text-gray-900">{bid}</span>: created {r.products_created}, updated{' '}
                {r.products_updated}, stock movements {r.stock_lines_added}, rows {r.rows_processed}
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500 mt-3">{lastResult.note}</p>
        </div>
      )}
    </div>
  );
}
