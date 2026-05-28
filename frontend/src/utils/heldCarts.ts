import type { CartLine } from '../types';

export interface HeldCart {
  id: string;
  created_at: string;
  label?: string;
  cart: CartLine[];
  discount: number;
  quotation_mode: boolean;
  customer?: {
    name?: string;
    phone?: string;
  };
  source_quotation_id?: string | null;
  source_quotation_no?: string | null;
}

const STORAGE_PREFIX = 'pos.held_carts';

function storageKey(branchId: string, userId: string): string {
  return `${STORAGE_PREFIX}.${branchId || 'unknown'}.${userId || 'anonymous'}`;
}

export function listHeldCarts(branchId: string, userId: string): HeldCart[] {
  try {
    const raw = localStorage.getItem(storageKey(branchId, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((h: unknown): h is HeldCart =>
      !!h && typeof h === 'object' && Array.isArray((h as HeldCart).cart) && (h as HeldCart).cart.length > 0
    );
  } catch {
    return [];
  }
}

export function saveHeldCarts(branchId: string, userId: string, holds: HeldCart[]): void {
  try {
    localStorage.setItem(storageKey(branchId, userId), JSON.stringify(holds));
  } catch {
    // ignore quota errors
  }
}

export function addHeldCart(
  branchId: string,
  userId: string,
  hold: Omit<HeldCart, 'id' | 'created_at'> & { id?: string; created_at?: string },
): HeldCart {
  const id = hold.id || `hold-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const created_at = hold.created_at || new Date().toISOString();
  const entry: HeldCart = { ...hold, id, created_at };
  const existing = listHeldCarts(branchId, userId);
  saveHeldCarts(branchId, userId, [entry, ...existing]);
  return entry;
}

export function removeHeldCart(branchId: string, userId: string, id: string): void {
  const existing = listHeldCarts(branchId, userId);
  saveHeldCarts(branchId, userId, existing.filter(h => h.id !== id));
}

export function heldCartTotal(h: HeldCart): number {
  const subtotal = h.cart.reduce((s, l) => s + (Number(l.line_total) || 0), 0);
  return Math.max(0, subtotal - (Number(h.discount) || 0));
}

export function heldCartQuantity(h: HeldCart): number {
  return h.cart.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
}
