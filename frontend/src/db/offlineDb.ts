/**
 * Thin IndexedDB wrapper for offline POS support.
 *
 * Stores:
 *   pending_sales  – checkout payloads queued while offline
 *   products_cache – snapshot of all products per branch (for offline search)
 */

import type { CartLine, Payment, Product } from '../types';

const DB_NAME    = 'twakas_pos_v1';
const DB_VERSION = 1;

// ── Singleton connection ──────────────────────────────────────────────────────

let _db: IDBDatabase | null = null;

function getDb(): Promise<IDBDatabase> {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => { _db = req.result; resolve(_db!); };
    req.onupgradeneeded = e => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains('pending_sales')) {
        db.createObjectStore('pending_sales', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('products_cache')) {
        db.createObjectStore('products_cache', { keyPath: 'branch_id' });
      }
    };
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  return getDb().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror  = () => reject(req.error);
  }));
}

function idbGetAll<T>(store: string): Promise<T[]> {
  return getDb().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror  = () => reject(req.error);
  }));
}

function idbPut(store: string, value: unknown): Promise<void> {
  return getDb().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).put(value);
    req.onsuccess = () => resolve();
    req.onerror  = () => reject(req.error);
  }));
}

function idbDelete(store: string, key: string): Promise<void> {
  return getDb().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readwrite').objectStore(store).delete(key);
    req.onsuccess = () => resolve();
    req.onerror  = () => reject(req.error);
  }));
}

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PendingSalePayload {
  lines: CartLine[];
  payments: Payment[];
  is_quotation?: boolean;
  customer_name?: string;
  customer_phone?: string;
  customer_location?: string;
  customer_id_number?: string;
  discount_amount?: number;
}

export interface PendingSale {
  /** Local UUID — also the IndexedDB key */
  id: string;
  branch_id: string;
  payload: PendingSalePayload;
  /** Shown on the offline receipt */
  temp_receipt_no: string;
  created_at: string;
  /** Snapshot of cart for receipt display */
  cart: CartLine[];
  payment_methods: string[];
  customer?: { name?: string; phone?: string };
  /** Error message from last sync attempt */
  last_error?: string;
}

interface ProductsCacheEntry {
  branch_id: string;
  products: Product[];
  cached_at: number;
}

// ── Public API ────────────────────────────────────────────────────────────────

const PRODUCT_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 h

export const offlineDb = {
  // ── Pending sales ─────────────────────────────────────────────────────────

  async savePendingSale(sale: PendingSale): Promise<void> {
    await idbPut('pending_sales', sale);
  },

  async getPendingSales(): Promise<PendingSale[]> {
    return idbGetAll<PendingSale>('pending_sales');
  },

  async removePendingSale(id: string): Promise<void> {
    await idbDelete('pending_sales', id);
  },

  async updatePendingSaleError(id: string, err: string): Promise<void> {
    const sale = await idbGet<PendingSale>('pending_sales', id);
    if (sale) await idbPut('pending_sales', { ...sale, last_error: err });
  },

  // ── Products cache ────────────────────────────────────────────────────────

  async cacheProducts(branchId: string, products: Product[]): Promise<void> {
    await idbPut('products_cache', { branch_id: branchId, products, cached_at: Date.now() } satisfies ProductsCacheEntry);
  },

  async getCachedProducts(branchId: string): Promise<Product[] | null> {
    const entry = await idbGet<ProductsCacheEntry>('products_cache', branchId);
    if (!entry) return null;
    if (Date.now() - entry.cached_at > PRODUCT_CACHE_MAX_AGE_MS) return null;
    return entry.products;
  },
};
