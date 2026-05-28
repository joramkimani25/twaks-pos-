import type { CartLine, Product } from '../types';
import { createPaymentLineId } from './paymentMethods';

export function createCartLineId(): string {
  return createPaymentLineId();
}

export function hasCartLineColor(line: CartLine): boolean {
  return !!(line.line_color?.trim());
}

/** Receipt / API line_note from color + free-text note. */
export function formatLineNoteForSale(line: CartLine): string | undefined {
  const color = line.line_color?.trim();
  const note = line.line_note?.trim();
  const parts: string[] = [];
  if (color) parts.push(`Color: ${color}`);
  if (note) {
    const lower = note.toLowerCase();
    if (!lower.startsWith('color:')) parts.push(note);
  }
  return parts.length ? parts.join(' · ') : undefined;
}

export function parseColorFromLineNote(note?: string | null): string {
  if (!note) return '';
  const trimmed = note.trim();
  const match = trimmed.match(/^Color:\s*(.+?)(?:\s*·\s*|$)/i);
  if (match) return match[1].trim();
  if (/^Color:/i.test(trimmed)) return trimmed.replace(/^Color:\s*/i, '').trim();
  return '';
}

export function noteWithoutColorPrefix(note?: string | null): string {
  if (!note) return '';
  const trimmed = note.trim();
  if (!/^Color:/i.test(trimmed)) return trimmed;
  const rest = trimmed.replace(/^Color:\s*[^·]+(?:\s*·\s*)?/i, '').trim();
  return rest;
}

export function createCartLineFromProduct(
  product: Product,
  overrides?: Partial<CartLine>
): CartLine {
  const unitPrice = overrides?.unit_price ?? product.selling_price;
  const qty = overrides?.quantity ?? 1;
  const discount = overrides?.line_discount_amount ?? 0;
  return {
    line_id: createCartLineId(),
    product_id: product.id,
    product_name: product.name,
    unit: product.unit,
    unit_price: unitPrice,
    unit_cost: Number(product.cost_price) > 0 ? Number(product.cost_price) : undefined,
    quantity: qty,
    discount_pct: 0,
    line_discount_amount: discount,
    line_color: '',
    line_note: '',
    line_total: Math.max(0, qty * unitPrice - discount),
    ...overrides,
  };
}
