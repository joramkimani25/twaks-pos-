import { useEffect, useState } from 'react';
import { backofficeApi } from '../../api/backoffice';
import { Smartphone, CheckCircle2, AlertCircle } from 'lucide-react';

export default function BackOfficeMegapay() {
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    backofficeApi.meta()
      .then(m => setConfigured(m.integrations.megapay_configured))
      .catch(() => setConfigured(false));
  }, []);

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-gray-900 flex items-center gap-2">
          <Smartphone className="text-brand-copper" />
          M-Pesa STK (Megapay)
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          POS checkout can send an STK push and fill the payment reference when your gateway is connected.
        </p>
      </div>

      <div className="card p-5 space-y-3">
        <p className="text-sm font-semibold text-gray-800">Backend status</p>
        {configured === null ? (
          <p className="text-sm text-gray-500">Checking…</p>
        ) : configured ? (
          <div className="flex items-start gap-2 text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
            <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
            <span>
              Megapay-related environment variables are present on the server. Finish the HTTP integration in{' '}
              <code className="text-xs bg-white/80 px-1 rounded">backend/routes/payments_gateway.php</code>{' '}
              and test from the POS payment screen.
            </span>
          </div>
        ) : (
          <div className="flex items-start gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <span>
              Credentials not detected — the API returns a mock reference so you can still exercise the POS flow locally.
            </span>
          </div>
        )}
      </div>

      <div className="card p-5 space-y-3">
        <p className="text-sm font-semibold text-gray-800">Environment variables</p>
        <p className="text-xs text-gray-500">
          Copy these into <code className="font-mono bg-gray-100 px-1 rounded">backend/.env</code> when Megapay issues credentials:
        </p>
        <pre className="text-[11px] md:text-xs font-mono bg-gray-900 text-gray-100 p-4 rounded-xl overflow-x-auto leading-relaxed">
{`MEGAPAY_CONSUMER_KEY=
MEGAPAY_CONSUMER_SECRET=
MEGAPAY_SHORTCODE=
MEGAPAY_PASSKEY=`}
        </pre>
        <p className="text-xs text-gray-600">
          Production flow: obtain OAuth token, initiate STK push, store{' '}
          <code className="font-mono bg-gray-100 px-1 rounded text-[11px]">CheckoutRequestID</code>, confirm via callback or status poll,
          then map the confirmed transaction id to the M-Pesa reference shown on the POS receipt.
        </p>
      </div>
    </div>
  );
}
