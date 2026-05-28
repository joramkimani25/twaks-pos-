import { apiGetPaginated, apiGet, apiPost, apiPut, apiDelete } from './client';
import type { Product, Category, PaginatedResponse } from '../types';

export const productsApi = {
  list(params?: {
    q?: string;
    category?: number;
    page?: number;
    per_page?: number;
    active?: boolean;
  }): Promise<PaginatedResponse<Product>> {
    // Send active as 1/0 so PHP can compare with === '1' reliably
    const { active, ...rest } = params ?? {};
    return apiGetPaginated<Product>('/products', {
      ...rest,
      ...(active !== undefined ? { active: active ? '1' : '0' } : {}),
    });
  },

  get(id: string) {
    return apiGet<Product>(`/products/${id}`);
  },

  create(data: Partial<Product> & { category_name?: string }) {
    return apiPost('/products', data);
  },

  update(id: string, data: Partial<Product> & { category_name?: string; on_hand?: number }) {
    return apiPut(`/products/${id}`, data);
  },

  delete(id: string) {
    return apiDelete(`/products/${id}`);
  },

  categories() {
    return apiGet<Category[]>('/products/categories');
  },
};
