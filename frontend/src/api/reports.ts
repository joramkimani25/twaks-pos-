import { apiGet } from './client';
import type { BusinessOverviewReport, SalesReport, StockReport } from '../types';

export const reportsApi = {
  sales(params?: { from?: string; to?: string; group_by?: 'day' | 'week' | 'month' }) {
    return apiGet<SalesReport>('/reports/sales', params as Record<string, string | number | boolean | undefined>);
  },

  topProducts(params?: { from?: string; to?: string; limit?: number }) {
    return apiGet<Array<{ product_id: string; product_name: string; qty_sold: number; revenue: number }>>(
      '/reports/top-products',
      params as Record<string, string | number | boolean | undefined>
    );
  },

  stock(params?: { category?: number }) {
    return apiGet<StockReport>('/reports/stock', params as Record<string, string | number | boolean | undefined>);
  },

  overview(params?: { from?: string; to?: string; group_by?: 'day' | 'week' | 'month' }) {
    return apiGet<BusinessOverviewReport>('/reports/overview', params as Record<string, string | number | boolean | undefined>);
  },
};
