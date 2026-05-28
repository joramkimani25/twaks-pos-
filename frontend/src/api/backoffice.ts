import { apiGet, apiPost } from './client';

export interface ReceiptSettings {
  branch_id: string;
  display_name?: string | null;
  address?: string | null;
  phone?: string | null;
  payment_info?: string | null;
  kra_pin?: string | null;
  logo_data_url?: string | null;
  footer_main?: string | null;
  footer_policy?: string | null;
  footer_note?: string | null;
  footer_tagline?: string | null;
  updated_at?: string | null;
}

export interface BoBranchRef {
  id: string;
  name: string;
}

export interface BoMeta {
  branches: BoBranchRef[];
  integrations: { megapay_configured: boolean };
}

export interface BoDashboardTotals {
  sales_total: number;
  completed_sales: number;
  mpesa_total: number;
  credit_total: number;
  purchase_total: number;
  expense_total: number;
  revenue_lines: number;
  estimated_cogs: number;
  gross_profit_est?: number;
  net_profit_est?: number;
}

export interface BoDashboardBranchRow extends BoDashboardTotals {
  branch_id: string;
  branch_name: string;
}

export interface BoDashboard {
  period: { from: string; to: string };
  branch_id: string;
  by_branch: BoDashboardBranchRow[];
  totals: BoDashboardTotals;
}

export interface BoPaymentReport {
  method: string;
  period: { from: string; to: string };
  branch_id: string;
  totals: { amount: number; count: number };
  by_branch: { branch_id: string; branch_name: string; amount: number; count: number }[];
  payments: {
    id: string;
    amount: number;
    reference: string | null;
    created_at: string;
    receipt_no: string;
    sale_total: number;
    branch_id: string;
    branch_name: string;
  }[];
}

export interface BoPnlReport {
  period: { from: string; to: string };
  branch_id: string;
  by_branch: {
    branch_id: string;
    branch_name: string;
    /** Sum of completed sale totals (what receipts show). */
    net_sales: number;
    /** Sum of line totals before receipt-level discount/tax. */
    revenue_lines: number;
    estimated_cogs: number;
    gross_profit_est: number;
    purchase_total: number;
    expense_total: number;
    net_profit_est: number;
    note: string;
  }[];
  totals: {
    net_sales: number;
    revenue_lines: number;
    estimated_cogs: number;
    purchase_total: number;
    expense_total: number;
    gross_profit_est?: number;
    net_profit_est?: number;
  };
}

export interface BoExpenseReport {
  period: { from: string; to: string };
  branch_id: string;
  totals: { amount: number; count: number };
  by_branch: { branch_id: string; branch_name: string; amount: number; count: number }[];
  by_category: { category: string; total: number; count: number }[];
}

export interface BoCreditItem {
  id: string;
  sale_id: string;
  receipt_no: string;
  customer_name: string;
  customer_phone: string;
  credit_amount: number;
  status: 'open' | 'paid' | 'voided';
  created_at: string;
  paid_at?: string | null;
  paid_note?: string | null;
  branch_id: string;
  branch_name: string;
}

export interface BoCreditReport {
  period: { from: string; to: string };
  branch_id: string;
  status: 'all' | 'open' | 'paid' | 'voided';
  totals: {
    open_amount: number;
    paid_amount: number;
    open_count: number;
    paid_count: number;
  };
  credits: BoCreditItem[];
}

export interface BoBulkImportBody {
  branch_ids: string[];
  rows?: Record<string, unknown>[];
  csv_text?: string;
}

export interface BoBulkImportResult {
  branches: Record<
    string,
    {
      products_created: number;
      products_updated: number;
      stock_lines_added: number;
      rows_processed: number;
    }
  >;
  note: string;
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function defaultReportRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 30);
  return { from: isoDate(from), to: isoDate(to) };
}

export const backofficeApi = {
  meta(): Promise<BoMeta> {
    return apiGet<BoMeta>('/backoffice/meta');
  },

  dashboard(params: { from: string; to: string; branch_id?: string }): Promise<BoDashboard> {
    return apiGet<BoDashboard>('/backoffice/dashboard', {
      from: params.from,
      to: params.to,
      branch_id: params.branch_id ?? 'all',
    });
  },

  paymentReport(params: {
    from: string;
    to: string;
    method: 'mpesa' | 'credit';
    branch_id?: string;
  }): Promise<BoPaymentReport> {
    return apiGet<BoPaymentReport>('/backoffice/reports/payments', {
      from: params.from,
      to: params.to,
      method: params.method,
      branch_id: params.branch_id ?? 'all',
    });
  },

  pnlReport(params: { from: string; to: string; branch_id?: string }): Promise<BoPnlReport> {
    return apiGet<BoPnlReport>('/backoffice/reports/pnl', {
      from: params.from,
      to: params.to,
      branch_id: params.branch_id ?? 'all',
    });
  },

  expensesReport(params: { from: string; to: string; branch_id?: string }): Promise<BoExpenseReport> {
    return apiGet<BoExpenseReport>('/backoffice/reports/expenses', {
      from: params.from,
      to: params.to,
      branch_id: params.branch_id ?? 'all',
    });
  },

  credits(params: {
    from: string;
    to: string;
    branch_id?: string;
    status?: 'all' | 'open' | 'paid' | 'voided';
  }): Promise<BoCreditReport> {
    return apiGet<BoCreditReport>('/backoffice/credits', {
      from: params.from,
      to: params.to,
      branch_id: params.branch_id ?? 'all',
      status: params.status ?? 'open',
    });
  },

  markCreditPaid(creditId: string, branchId: string, note?: string): Promise<null> {
    return apiPost<null>(`/backoffice/credits/${creditId}/mark-paid`, {
      branch_id: branchId,
      note: note?.trim() || undefined,
    });
  },

  bulkImport(body: BoBulkImportBody): Promise<BoBulkImportResult> {
    return apiPost<BoBulkImportResult>('/backoffice/inventory/bulk-import', body);
  },

  receiptSettingsAll(): Promise<Record<string, ReceiptSettings>> {
    return apiGet<Record<string, ReceiptSettings>>('/backoffice/receipt-settings');
  },

  receiptSettingsGet(branchId: string): Promise<ReceiptSettings> {
    return apiGet<ReceiptSettings>(`/backoffice/receipt-settings/${branchId}`);
  },

  receiptSettingsSave(branchId: string, data: Partial<Omit<ReceiptSettings, 'branch_id' | 'updated_at'>>): Promise<null> {
    return apiPost<null>(`/backoffice/receipt-settings/${branchId}`, data);
  },
};
