import { useEffect, useState } from 'react';
import { apiGet } from '../api/client';
import type { ReceiptSettings } from '../api/backoffice';

const cache = new Map<string, ReceiptSettings>();

export function useReceiptSettings(branchId: string | null | undefined): ReceiptSettings | null {
  const key = branchId?.toLowerCase() ?? '';
  const [settings, setSettings] = useState<ReceiptSettings | null>(cache.get(key) ?? null);

  useEffect(() => {
    if (!key) return;
    if (cache.has(key)) {
      setSettings(cache.get(key)!);
      return;
    }
    let disposed = false;
    apiGet<ReceiptSettings>('/receipt-settings')
      .then(data => {
        if (disposed) return;
        cache.set(key, data);
        setSettings(data);
      })
      .catch(() => {
        // non-fatal – fall back to branch defaults
      });
    return () => { disposed = true; };
  }, [key]);

  return settings;
}

/** Call this to force-refresh after saving new receipt settings. */
export function invalidateReceiptSettingsCache(branchId?: string): void {
  if (branchId) {
    cache.delete(branchId.toLowerCase());
  } else {
    cache.clear();
  }
}
