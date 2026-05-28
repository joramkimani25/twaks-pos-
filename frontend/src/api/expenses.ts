import { apiGetPaginated, apiPost } from './client';
import type { Expense, PaginatedResponse } from '../types';

export const expensesApi = {
  list(params?: {
    from?: string;
    to?: string;
    q?: string;
    page?: number;
    per_page?: number;
  }): Promise<PaginatedResponse<Expense>> {
    return apiGetPaginated<Expense>('/expenses', params);
  },

  create(data: {
    expense_date?: string;
    category: string;
    description: string;
    amount: number;
    payment_method?: 'cash' | 'mpesa' | 'bank' | 'credit' | 'other';
    reference_no?: string;
  }): Promise<Expense> {
    return apiPost<Expense>('/expenses', data);
  },
};
