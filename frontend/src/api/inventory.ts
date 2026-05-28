import { apiGet, apiGetPaginated, apiPost } from './client';
import type { Product, StockMovement, PaginatedResponse, TransferRequester, TransferLog } from '../types';

export interface AdjustmentLine {
  product_id: string;
  quantity_change: number;
  reason?: string;
}

export const inventoryApi = {
  list(params?: {
    q?: string;
    category?: number;
    low_stock?: boolean;
    page?: number;
    per_page?: number;
    /** Override session branch (admin / manager with branch access). */
    branch_id?: string;
  }): Promise<PaginatedResponse<Product>> {
    const { low_stock, ...rest } = params ?? {};
    return apiGetPaginated<Product>('/inventory', {
      ...rest,
      ...(low_stock !== undefined ? { low_stock: low_stock ? '1' : '0' } : {}),
    });
  },

  movements(params?: {
    product_id?: string;
    from?: string;
    to?: string;
    page?: number;
    per_page?: number;
  }): Promise<PaginatedResponse<StockMovement>> {
    return apiGetPaginated<StockMovement>('/inventory/movements', params);
  },

  adjust(data: { lines: AdjustmentLine[]; reason: string; notes?: string }) {
    return apiPost('/inventory/adjust', data);
  },

  importCsv(data: { csv_text: string; file_name?: string }) {
    return apiPost<{
      rows: number;
      created: number;
      updated: number;
      stock_adjusted: number;
      skipped: number;
      errors: string[];
    }>('/inventory/import', data);
  },

  transfer(data: {
    to_branch_id: string;
    requested_by_user_id?: string;
    notes?: string;
    lines: Array<{ product_id: string; quantity: number }>;
  }) {
    return apiPost<{
      transfer_id: string;
      from_branch: string;
      to_branch: string;
      lines: number;
    }>('/inventory/transfer', data);
  },

  pullTransfer(data: {
    from_branch_id: string;
    notes?: string;
    lines: Array<{ product_id: string; quantity: number }>;
  }) {
    return apiPost<{
      transfer_id: string;
      from_branch: string;
      to_branch: string;
      lines: number;
      lines_detail: Array<{
        dst_product_id: string;
        src_product_id: string;
        name: string;
        unit: string;
        selling_price: number;
        cost_price: number;
        quantity: number;
      }>;
    }>('/inventory/pull-transfer', data);
  },

  transferRequesters(branchId?: string) {
    return apiGet<TransferRequester[]>('/inventory/transfer-requesters', {
      branch_id: branchId,
    });
  },

  transferRecent(params?: { days?: number; limit?: number }) {
    return apiGet<{ transfers: TransferLog[]; days: number }>('/inventory/transfers/recent', params);
  },

  transferLogs(params?: {
    from?: string;
    to?: string;
    q?: string;
    direction?: 'all' | 'incoming' | 'outgoing';
    page?: number;
    per_page?: number;
  }): Promise<PaginatedResponse<TransferLog>> {
    return apiGetPaginated<TransferLog>('/inventory/transfers', params);
  },
};
