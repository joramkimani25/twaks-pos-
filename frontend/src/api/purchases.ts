import { apiGetPaginated, apiGet, apiPost } from './client';
import type { Purchase, PaginatedResponse, PurchasePayment } from '../types';

export interface PurchaseLine {
  product_id?: string;
  product_name?: string;
  unit?: string;
  quantity: number;
  unit_cost?: number;
  selling_price?: number;
}

export const purchasesApi = {
  list(params?: {
    from?: string;
    to?: string;
    q?: string;
    payment_status?: 'unpaid' | 'overdue';
    page?: number;
    per_page?: number;
  }): Promise<PaginatedResponse<Purchase>> {
    return apiGetPaginated<Purchase>('/purchases', params);
  },

  get(id: string) {
    return apiGet<Purchase>(`/purchases/${id}`);
  },

  create(data: {
    lines: PurchaseLine[];
    payment_method: 'credit' | 'cash' | 'mpesa' | 'bank';
    supplier_name?: string;
    supplier_phone?: string;
    reference_no?: string;
    notes?: string;
    payment_terms_days?: number;
    due_date?: string;
    payment_reference?: string;
    /** Target branch for this GRN (defaults to user's current branch). */
    branch_id?: string;
  }) {
    return apiPost('/purchases', data);
  },

  pay(
    id: string,
    payload: {
      payments?: Array<{ method: string; amount: number; reference?: string }>;
      method?: string;
      amount?: number;
      reference?: string;
      note?: string;
    },
  ) {
    return apiPost<{
      paid_amount: number;
      outstanding_amount: number;
      supplier_payment_status: string;
    }>(`/purchases/${id}/pay`, payload);
  },
};

export type { PurchasePayment };
