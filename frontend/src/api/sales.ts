import { apiGetPaginated, apiGet, apiPost, apiPut } from './client';
import type { Sale, CartLine, Payment, PaginatedResponse } from '../types';

export interface CheckoutPayload {
  lines: CartLine[];
  payments: Payment[];
  is_quotation?: boolean;
  from_quotation_id?: string;
  customer_name?: string;
  customer_phone?: string;
  customer_location?: string;
  customer_id_number?: string;
  discount_amount?: number;
  tax_amount?: number;
  notes?: string;
}

export interface CreditCustomer {
  id: string;
  name: string;
  phone?: string;
  location?: string;
  id_number?: string;
  last_credit_at?: string;
  outstanding_balance?: number;
}

export interface CreditCustomerSummary extends CreditCustomer {
  account_no?: string;
  credit_limit?: number;
  payment_terms_days?: number;
  account_status?: 'active' | 'suspended' | 'closed';
  account_notes?: string | null;
  open_invoices: number;
  outstanding_balance: number;
  next_due_date?: string;
}

export interface CreditCustomerInvoice {
  id: string;
  sale_id: string;
  receipt_no: string;
  created_at: string;
  credit_amount: number;
  paid_amount: number;
  outstanding_amount: number;
  due_date?: string;
  status: 'open' | 'paid';
}

export interface ShiftReportPaymentBucket {
  method: string;
  label: string;
  transaction_count: number;
  amount: number;
}

export interface ShiftReportTransaction {
  receipt_no: string;
  created_at: string;
  total: number;
  payment_methods: string[];
}

export interface ShiftReport {
  date: string;
  branch_id: string;
  branch_name: string;
  cashier_id: string | null;
  cashier_name: string | null;
  scope: 'mine' | 'branch';
  transaction_count: number;
  sales_total: number;
  payments: ShiftReportPaymentBucket[];
  transactions: ShiftReportTransaction[];
  generated_at: string;
}

export interface CreditStatementEntry {
  event_time: string;
  event_type: 'credit' | 'payment';
  receipt_no: string;
  sale_id: string;
  amount: number;
  method?: string | null;
  reference?: string | null;
  reason?: string | null;
  status?: 'open' | 'paid' | 'voided';
}

export interface ShiftCashier {
  cashier_id: string;
  cashier_name: string;
  role?: string | null;
  transaction_count: number;
  sales_total: number;
}

export const salesApi = {
  shiftReport(params?: { date?: string; scope?: 'mine' | 'branch'; cashier_id?: string }) {
    return apiGet<ShiftReport>('/sales/shift-report', params);
  },

  shiftCashiers(params?: { date?: string }) {
    return apiGet<{ date: string; cashiers: ShiftCashier[] }>('/sales/shift-cashiers', params);
  },

  list(params?: {
    from?: string;
    to?: string;
    q?: string;
    page?: number;
    per_page?: number;
  }): Promise<PaginatedResponse<Sale>> {
    return apiGetPaginated<Sale>('/sales', params);
  },

  get(id: string) {
    return apiGet<Sale>(`/sales/${id}`);
  },

  create(data: CheckoutPayload) {
    return apiPost<{
      id: string;
      receipt_no: string;
      total: number;
      change: number;
      document_type?: 'sale' | 'quotation';
      outstanding_balance?: number;
      credit_amount?: number;
    }>('/sales', data);
  },

  searchCreditCustomers(query: string, limit = 15) {
    return apiGet<CreditCustomer[]>('/sales/credit-customers', { q: query, limit });
  },

  creditCustomers(params?: { q?: string; page?: number; per_page?: number }): Promise<PaginatedResponse<CreditCustomerSummary>> {
    return apiGetPaginated<CreditCustomerSummary>('/sales/credits/customers', params);
  },

  createCreditCustomer(payload: {
    name: string;
    phone?: string;
    location?: string;
    id_number?: string;
    credit_limit?: number;
    credit_amount?: number;
    payment_terms_days?: number;
    notes?: string;
  }) {
    return apiPost<CreditCustomerSummary>('/sales/credits/customers', payload);
  },

  updateCreditCustomer(
    customerId: string,
    payload: {
      name: string;
      phone?: string;
      location?: string;
      id_number?: string;
      credit_limit?: number;
      payment_terms_days?: number;
      status?: 'active' | 'suspended' | 'closed';
      notes?: string;
    },
  ) {
    return apiPut<CreditCustomerSummary>(`/sales/credits/customer/${customerId}`, payload);
  },

  creditCustomerDetail(id: string) {
    return apiGet<{ customer: CreditCustomer; invoices: CreditCustomerInvoice[]; statement: CreditStatementEntry[] }>(`/sales/credits/customer/${id}`);
  },

  saveCreditAccount(
    customerId: string,
    payload: { credit_limit: number; payment_terms_days: number; status?: 'active' | 'suspended' | 'closed'; notes?: string }
  ) {
    return apiPost<{ account_no: string }>(`/sales/credits/customer/${customerId}/account`, payload);
  },

  addCreditToCustomer(
    customerId: string,
    payload: { amount: number; reason: string },
  ) {
    return apiPost<{
      sale_id: string;
      receipt_no: string;
      credit_amount: number;
      reason: string;
      due_date: string;
      outstanding_balance: number;
    }>(`/sales/credits/customer/${customerId}/add-credit`, {
      credit_amount: payload.amount,
      reason: payload.reason,
    });
  },

  creditCustomerPay(
    id: string,
    payload: {
      amount?: number;
      payments?: Array<{ method: string; amount: number; reference?: string }>;
      method?: string;
      reference?: string;
      note?: string;
    },
  ) {
    return apiPost<{ applied_amount: number; unapplied_amount: number; allocations: Array<{ sale_id: string; amount: number; method?: string }> }>(
      `/sales/credits/customer/${id}/pay`,
      payload,
    );
  },

  void(id: string) {
    return apiPost(`/sales/${id}/void`);
  },

  markPaid(
    id: string,
    payload: {
      payments?: Array<{ method: string; amount: number; reference?: string }>;
      method?: string;
      reference?: string;
      note?: string;
    },
  ) {
    return apiPost(`/sales/${id}/mark-paid`, payload);
  },
};
