import { useEffect, useRef, useState } from 'react';
import { backofficeApi, type ReceiptSettings } from '../../api/backoffice';
import { invalidateReceiptSettingsCache } from '../../hooks/useReceiptSettings';
import toast from 'react-hot-toast';
import { Upload, Save, RefreshCw, ImageOff } from 'lucide-react';

const FIELD_LABELS: Record<string, string> = {
  display_name: 'Branch Display Name',
  address: 'Address',
  phone: 'Phone / Tel',
  payment_info: 'Payment Info (e.g. PayBill details)',
  kra_pin: 'KRA PIN',
  footer_main: 'Footer Main Message',
  footer_policy: 'Footer Policy Line',
  footer_note: 'Footer Note',
  footer_tagline: 'Footer Tagline',
};

const TEXT_FIELDS = Object.keys(FIELD_LABELS) as Array<keyof typeof FIELD_LABELS>;

const PLACEHOLDERS: Partial<Record<keyof ReceiptSettings, string>> = {
  display_name: 'e.g. T-WAKAS HARDWARE',
};

type FormState = Omit<ReceiptSettings, 'branch_id' | 'updated_at'>;

// ── Per-branch hardcoded defaults (mirrors the current receipt logic) ──────────
const SPECIAL_BRANCH_IDS = new Set(['kabucho_gee', 't_wakas', 't_two']);

function branchDisplayName(branchId: string, branchName?: string): string {
  if (branchName) {
    const upper = branchName.toUpperCase();
    return upper.includes('HARDWARE') ? branchName : `${branchName} HARDWARE`;
  }
  return branchId.replace(/_/g, ' ').toUpperCase() + ' HARDWARE';
}

function getBranchDefaults(branchId: string, branchName?: string): FormState {
  const isSpecial = SPECIAL_BRANCH_IDS.has(branchId);
  return {
    display_name: branchDisplayName(branchId, branchName),
    address: isSpecial ? 'Nakuru, Shabab Opposite Quickmart' : '',
    phone: isSpecial ? '0711 144 074' : '',
    payment_info: isSpecial ? 'PayBill:516600 Account No:144074' : '',
    kra_pin: isSpecial ? 'P052295764P' : '',
    logo_data_url: null,
    footer_main: 'Thank you for your patronage!',
    footer_policy: 'Retain this receipt for exchanges or warranty claims.',
    footer_note: 'Goods sold are non-refundable unless agreed by management.',
    footer_tagline: 'Quality you can trust',
  };
}

/** Merge saved DB settings over branch defaults — saved value wins, null falls back to default. */
function settingsToForm(s: ReceiptSettings, branchId: string, branchName?: string): FormState {
  const defaults = getBranchDefaults(branchId, branchName);
  return {
    display_name:   s.display_name   ?? defaults.display_name,
    address:        s.address        ?? defaults.address,
    phone:          s.phone          ?? defaults.phone,
    payment_info:   s.payment_info   ?? defaults.payment_info,
    kra_pin:        s.kra_pin        ?? defaults.kra_pin,
    logo_data_url:  s.logo_data_url  ?? null,
    footer_main:    s.footer_main    ?? defaults.footer_main,
    footer_policy:  s.footer_policy  ?? defaults.footer_policy,
    footer_note:    s.footer_note    ?? defaults.footer_note,
    footer_tagline: s.footer_tagline ?? defaults.footer_tagline,
  };
}

export default function BackOfficeReceiptSettings() {
  const [allSettings, setAllSettings] = useState<Record<string, ReceiptSettings>>({});
  const [branchNames, setBranchNames] = useState<Record<string, string>>({});
  const [branches, setBranches] = useState<string[]>([]);
  const [activeBranch, setActiveBranch] = useState<string>('');
  const [form, setForm] = useState<FormState>({ display_name: '', address: '', phone: '', payment_info: '', kra_pin: '', logo_data_url: null, footer_main: '', footer_policy: '', footer_note: '', footer_tagline: '' });
  const [loadingAll, setLoadingAll] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAll = async () => {
    setLoadingAll(true);
    try {
      const [data, meta] = await Promise.all([
        backofficeApi.receiptSettingsAll(),
        backofficeApi.meta(),
      ]);

      const names: Record<string, string> = {};
      meta.branches.forEach(b => { names[b.id] = b.name; });
      setBranchNames(names);

      setAllSettings(data);
      const keys = Object.keys(data);
      setBranches(keys);

      if (keys.length > 0) {
        const first = activeBranch && keys.includes(activeBranch) ? activeBranch : keys[0];
        setActiveBranch(first);
        const s = settingsToForm(data[first], first, names[first]);
        setForm(s);
        setLogoPreview(s.logo_data_url ?? null);
      }
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to load receipt settings');
    } finally {
      setLoadingAll(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const switchBranch = (branchId: string) => {
    setActiveBranch(branchId);
    const s = settingsToForm(allSettings[branchId] ?? { branch_id: branchId }, branchId, branchNames[branchId]);
    setForm(s);
    setLogoPreview(s.logo_data_url ?? null);
  };

  const handleLogoFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, GIF, WebP)');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      toast.error('Logo must be under 3 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      const dataUrl = e.target?.result as string;
      setLogoPreview(dataUrl);
      setForm(prev => ({ ...prev, logo_data_url: dataUrl }));
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setLogoPreview(null);
    setForm(prev => ({ ...prev, logo_data_url: null }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const save = async () => {
    if (!activeBranch) return;
    setSaving(true);
    try {
      const payload: Partial<FormState> = {};
      for (const key of TEXT_FIELDS) {
        const k = key as keyof FormState;
        payload[k] = (form[k] as string) || null as never;
      }
      payload.logo_data_url = form.logo_data_url ?? null;

      await backofficeApi.receiptSettingsSave(activeBranch, payload);
      invalidateReceiptSettingsCache(activeBranch);

      const updated = { ...allSettings[activeBranch], ...payload, branch_id: activeBranch } as ReceiptSettings;
      setAllSettings(prev => ({ ...prev, [activeBranch]: updated }));
      toast.success('Receipt settings saved');
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const branchLabel = (id: string) => branchNames[id] || id.replace(/_/g, ' ').toUpperCase();

  if (loadingAll) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-4 border-brand-copper/30 border-t-brand-copper rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Receipt Settings</h1>
          <p className="text-sm text-gray-500 mt-0.5">Configure header and footer for each branch's printed receipts.</p>
        </div>
        <button onClick={loadAll} disabled={loadingAll} className="btn-ghost text-sm flex items-center gap-1.5">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {/* Branch tabs */}
      <div className="flex gap-1 flex-wrap border-b border-gray-200 pb-0">
        {branches.map(b => (
          <button
            key={b}
            type="button"
            onClick={() => switchBranch(b)}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg border-b-2 transition-colors ${
              activeBranch === b
                ? 'border-brand-copper text-brand-copper bg-orange-50'
                : 'border-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50'
            }`}
          >
            {branchLabel(b)}
          </button>
        ))}
      </div>

      {activeBranch && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ── Form ── */}
          <div className="lg:col-span-2 space-y-6">

            {/* Logo */}
            <div className="card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-gray-800">Receipt Logo</h2>
              <div className="flex items-start gap-4 flex-wrap">
                <div className="w-32 h-32 border-2 border-dashed border-gray-300 rounded-xl flex items-center justify-center bg-gray-50 shrink-0 overflow-hidden">
                  {logoPreview ? (
                    <img src={logoPreview} alt="Logo preview" className="w-full h-full object-contain p-1" />
                  ) : (
                    <ImageOff size={32} className="text-gray-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <p className="text-xs text-gray-500">Upload a PNG, JPG, or WebP logo. Recommended: transparent background, at least 300×150 px. Max 3 MB.</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleLogoFile(f); }}
                  />
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-secondary text-sm"
                    >
                      <Upload size={14} /> Upload Logo
                    </button>
                    {logoPreview && (
                      <button
                        type="button"
                        onClick={removeLogo}
                        className="btn-ghost text-sm text-red-500 hover:text-red-700"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Header fields */}
            <div className="card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-gray-800">Header Information</h2>
              {(['display_name', 'address', 'phone', 'payment_info', 'kra_pin'] as const).map(field => (
                <div key={field}>
                  <label className="label">{FIELD_LABELS[field]}</label>
                  <input
                    className="input text-sm"
                    placeholder={PLACEHOLDERS[field] ?? ''}
                    value={(form[field] as string) ?? ''}
                    onChange={e => setForm(prev => ({ ...prev, [field]: e.target.value }))}
                  />
                </div>
              ))}
            </div>

            {/* Footer fields */}
            <div className="card p-5 space-y-4">
              <h2 className="text-sm font-semibold text-gray-800">Footer Text</h2>
              {(['footer_main', 'footer_policy', 'footer_note', 'footer_tagline'] as const).map(field => (
                <div key={field}>
                  <label className="label">{FIELD_LABELS[field]}</label>
                  <input
                    className="input text-sm"
                    placeholder={PLACEHOLDERS[field] ?? ''}
                    value={(form[field] as string) ?? ''}
                    onChange={e => setForm(prev => ({ ...prev, [field]: e.target.value }))}
                  />
                  {field === 'footer_tagline' && (
                    <p className="text-[11px] text-gray-400 mt-1">Displayed as "— {'{tagline}'} —" at the bottom of the receipt.</p>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="btn-primary w-full justify-center"
            >
              {saving ? (
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : <Save size={15} />}
              {saving ? 'Saving…' : `Save Settings for ${branchLabel(activeBranch)}`}
            </button>
          </div>

          {/* ── Live Preview ── */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-gray-700">Receipt Preview</h2>
            <div className="border border-gray-200 rounded-xl bg-white shadow-sm p-4 font-mono text-[11px] leading-tight text-gray-900 max-w-[320px]">
              {/* Logo */}
              {logoPreview ? (
                <div className="text-center mb-2">
                  <img src={logoPreview} alt="Logo" className="h-16 w-auto mx-auto object-contain" />
                </div>
              ) : (
                <div className="text-center mb-2 text-gray-300 text-xs">[No logo]</div>
              )}
              {/* Header */}
              <div className="text-center mb-1 space-y-0.5">
                <p className="font-bold text-sm uppercase tracking-wide">
                  {form.display_name || branchLabel(activeBranch)} HARDWARE
                </p>
                {form.address && <p className="text-[10px] text-gray-600">{form.address}</p>}
                {form.phone && <p className="text-[10px] text-gray-600">{form.phone}</p>}
                {form.payment_info && <p className="text-[10px] text-gray-600">{form.payment_info}</p>}
                {form.kra_pin && <p className="text-[10px] text-gray-600">KRA PIN: {form.kra_pin}</p>}
              </div>
              <hr className="border-gray-400 my-1.5" />
              <p className="text-center font-bold text-[11px] uppercase tracking-wide mb-1">CASH SALE RECEIPT</p>
              <div className="text-[10px] space-y-0.5 mb-1.5">
                <div className="flex justify-between"><span>Receipt No</span><span>RCT-0001</span></div>
                <div className="flex justify-between"><span>Date</span><span>18/05/2026 12:00:00</span></div>
                <div className="flex justify-between"><span>Served By</span><span>Staff</span></div>
                <div className="flex justify-between"><span>Payment</span><span>CASH</span></div>
              </div>
              <hr className="border-gray-400 my-1.5" />
              <div className="text-[10px] grid grid-cols-4 gap-1 font-semibold mb-0.5">
                <span>Item</span><span className="text-right">Price</span><span className="text-right">Qty</span><span className="text-right">Amt</span>
              </div>
              <hr className="border-gray-300 my-1" />
              <div className="text-[10px]">
                <p className="font-semibold">Sample Product</p>
                <div className="grid grid-cols-4 gap-1">
                  <span></span><span className="text-right">500.00</span><span className="text-right">2</span><span className="text-right font-bold">1,000.00</span>
                </div>
              </div>
              <hr className="border-gray-400 my-1.5" />
              <div className="flex justify-between font-bold text-sm">
                <span>TOTAL KES</span><span>1,000.00</span>
              </div>
              <hr className="border-gray-400 my-1.5" />
              <div className="text-center text-[10px] space-y-0.5 mt-1">
                <p className="font-bold uppercase">{form.footer_main || 'Thank you for your patronage!'}</p>
                {form.footer_policy && <p className="text-gray-600">{form.footer_policy}</p>}
                {form.footer_note && <p className="text-gray-600">{form.footer_note}</p>}
                <p className="font-semibold">— {form.footer_tagline || 'Quality you can trust'} —</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
