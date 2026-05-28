import React, { createContext, useContext, useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { offlineDb } from '../db/offlineDb';
import { salesApi } from '../api/sales';

interface OfflineContextType {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  syncNow: () => Promise<void>;
  refreshPendingCount: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextType>({
  isOnline: navigator.onLine,
  pendingCount: 0,
  isSyncing: false,
  syncNow: async () => {},
  refreshPendingCount: async () => {},
});

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const [isOnline,     setIsOnline]     = useState(navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing,    setIsSyncing]    = useState(false);
  const syncingRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    try {
      const sales = await offlineDb.getPendingSales();
      setPendingCount(sales.length);
    } catch { /* IndexedDB not available */ }
  }, []);

  // Load pending count on mount
  useEffect(() => { void refreshPendingCount(); }, [refreshPendingCount]);

  const syncNow = useCallback(async () => {
    if (syncingRef.current || !navigator.onLine) return;
    let sales;
    try { sales = await offlineDb.getPendingSales(); } catch { return; }
    if (!sales.length) return;

    syncingRef.current = true;
    setIsSyncing(true);

    let synced = 0;
    let failed = 0;

    for (const sale of sales) {
      try {
        await salesApi.create(sale.payload);
        await offlineDb.removePendingSale(sale.id);
        synced++;
      } catch (err: unknown) {
        failed++;
        const msg = (err as Error).message || 'Sync error';
        await offlineDb.updatePendingSaleError(sale.id, msg).catch(() => {});
      }
    }

    syncingRef.current = false;
    setIsSyncing(false);
    await refreshPendingCount();

    if (synced > 0) {
      toast.success(`Synced ${synced} offline sale${synced > 1 ? 's' : ''} ✓`);
    }
    if (failed > 0) {
      toast.error(`${failed} sale${failed > 1 ? 's' : ''} failed to sync — will retry`);
    }
  }, [refreshPendingCount]);

  // Listen to browser online/offline events
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      toast('Back online — syncing…', { icon: '🌐', duration: 2000 });
      void syncNow();
    };
    const onOffline = () => {
      setIsOnline(false);
      toast('You are offline — sales will be queued', { icon: '📴', duration: 3500 });
    };
    window.addEventListener('online',  onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online',  onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncNow]);

  // Retry sync every 30 s while there are pending sales and we're online
  useEffect(() => {
    const id = setInterval(() => {
      if (navigator.onLine && pendingCount > 0 && !syncingRef.current) {
        void syncNow();
      }
    }, 30_000);
    return () => clearInterval(id);
  }, [pendingCount, syncNow]);

  return (
    <OfflineContext.Provider value={{ isOnline, pendingCount, isSyncing, syncNow, refreshPendingCount }}>
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline(): OfflineContextType {
  return useContext(OfflineContext);
}
