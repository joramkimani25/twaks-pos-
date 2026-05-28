// ── Auth ─────────────────────────────────────────────────────────────────────

export type Role = 'admin' | 'manager' | 'cashier' | 'super_cashier' | 'stock_controller';

export interface User {
  id: string;
  username: string;
  full_name: string;
  email: string;
  role: Role;
  branch_id?: string;
}

export interface Branch {
  id: string;
  name: string;
  address?: string;
  phone?: string;
}

export interface AuthState {
  token: string | null;
  user: User | null;
  branch: Branch | null;
  branches: Branch[];
}

// ── Products ─────────────────────────────────────────────────────────────────

export interface Product {
  id: string;
  sku: string;
  name: string;
  description?: string;
  unit: string;
  cost_price: number;
  selling_price: number;
  min_stock_level: number;
  on_hand: number;
  active: boolean;
  category?: string;
  category_id?: number;
  /** Set only when fetched from /pos/products (multi-branch list) */
  branch_id?: string;
  branch_name?: string;
  is_current_branch?: boolean;
}

export interface Category {
  id: number;
  name: string;
}

// ── Sales ─────────────────────────────────────────────────────────────────────

export interface CartLine {
  /** Unique row in cart (same product can appear multiple times, e.g. different colors). */
  line_id: string;
  product_id: string;
  product_name: string;
  unit: string;
  unit_price: number;
  /** Quotation line — quantity not limited by on-hand stock */
  quote_line?: boolean;
  /** Cost per unit (POS display only; not sent to backend as part of sale validation) */
  unit_cost?: number;
  quantity: number;
  discount_pct: number;
  line_discount_amount?: number;
  /** Variant color for this cart row (printed as Color: … on receipt). */
  line_color?: string;
  line_note?: string;
  line_total: number;
}

export interface Sale {
  id: string;
  receipt_no: string;
  customer_name?: string;
  customer_phone?: string;
  cashier_id: string;
  served_by?: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total: number;
  status: 'completed' | 'voided' | 'refunded' | 'quotation' | 'converted';
  payment_status?: 'paid' | 'waiting_payment' | 'partially_paid' | 'voided' | 'quotation';
  payment_methods?: string[];
  primary_payment_method?: string;
  credit_amount?: number;
  paid_amount?: number;
  outstanding_amount?: number;
  /** Total open credit balance for this customer (all invoices). */
  customer_outstanding_balance?: number;
  paid_at?: string | null;
  created_at: string;
  lines?: SaleLine[];
  payments?: Payment[];
}

export interface SaleLine {
  id: number;
  product_id: string;
  product_name: string;
  sku?: string;
  quantity: number;
  unit_price: number;
  discount_pct: number;
  discount_amount?: number;
  line_discount_amount?: number;
  line_note?: string;
  line_total: number;
}

export interface Payment {
  id: string;
  method: 'cash' | 'mpesa' | 'cheque' | 'bank' | 'credit' | 'quotation';
  amount: number;
  reference?: string;
}

export interface SettlementPaymentPayload {
  method: 'cash' | 'mpesa' | 'cheque' | 'bank';
  amount: number;
  reference?: string;
}

// ── Inventory ─────────────────────────────────────────────────────────────────

export interface StockMovement {
  id: number;
  product_id: string;
  product_name: string;
  sku?: string;
  movement_type: string;
  quantity: number;
  unit_cost?: number;
  notes?: string;
  created_at: string;
}

export interface TransferRequester {
  id: string;
  username: string;
  full_name: string;
  role: Exclude<Role, 'admin'>;
  branch_id: string;
}

export interface TransferLogLine {
  product_id?: string | null;
  product_name: string;
  sku?: string | null;
  unit?: string;
  quantity: number;
}

export type TransferDirection = 'incoming' | 'outgoing' | 'internal';

export interface TransferLog {
  transfer_id: string;
  created_at: string;
  direction?: TransferDirection;
  from_branch: string;
  to_branch: string;
  requested_by_user_id?: string | null;
  requested_by_name?: string | null;
  requested_by_role?: string | null;
  requested_by_branch?: string | null;
  created_by_id: string;
  created_by_name?: string | null;
  created_by_role?: string | null;
  notes?: string | null;
  lines: number;
  total_quantity: number;
  items?: TransferLogLine[];
}

// ── Purchases ─────────────────────────────────────────────────────────────────

export type SupplierPaymentStatus = 'paid' | 'partial' | 'unpaid' | 'overdue';

export interface PurchasePayment {
  id: number;
  method: string;
  amount: number;
  reference?: string | null;
  note?: string | null;
  created_at: string;
}

export interface Purchase {
  id: string;
  reference_no: string;
  supplier_name?: string;
  payment_method?: 'credit' | 'cash' | 'mpesa' | 'bank';
  total: number;
  paid_amount?: number;
  outstanding_amount?: number;
  supplier_payment_status?: SupplierPaymentStatus;
  due_date?: string | null;
  payment_terms_days?: number | null;
  status: string;
  created_at: string;
  line_count?: number;
  lines?: PurchaseLine[];
  payments?: PurchasePayment[];
}

export interface PurchaseLine {
  id: number;
  product_id?: string;
  product_name: string;
  sku?: string;
  quantity: number;
  unit_cost?: number;
  selling_price?: number;
  line_total?: number;
  on_hand?: number;
  current_cost_price?: number;
  current_selling_price?: number;
}

// ── Expenses ──────────────────────────────────────────────────────────────────

export interface Expense {
  id: string;
  expense_date: string;
  category: string;
  description: string;
  amount: number;
  payment_method: 'cash' | 'mpesa' | 'bank' | 'credit' | 'other';
  reference_no?: string | null;
  created_by: string;
  created_at: string;
}

// ── Reports ───────────────────────────────────────────────────────────────────

export interface SalesReport {
  period: { from: string; to: string };
  summary: {
    total_transactions: number;
    total_revenue: number;
    total_discounts: number;
    avg_sale_value: number;
  };
  by_period: Array<{ period: string; transactions: number; revenue: number }>;
  by_payment: Array<{ method: string; count: number; total: number }>;
}

export interface StockReport {
  summary: {
    total_products: number;
    stock_value_cost: number;
    stock_value_retail: number;
    out_of_stock: number;
    low_stock: number;
  };
  by_category: Array<{
    category: string;
    products: number;
    total_qty: number;
    retail_value: number;
  }>;
}

export interface OverviewBreakdownRow {
  method?: string;
  category?: string;
  count: number;
  total: number;
}

export interface OverviewPeriodRow {
  period: string;
  transactions: number;
  revenue: number;
}

export interface OverviewTopProduct {
  product_id: string;
  product_name: string;
  qty_sold: number;
  revenue: number;
}

export interface BusinessOverviewReport {
  period: {
    from: string;
    to: string;
    group_by: 'day' | 'week' | 'month' | string;
  };
  summary: {
    sales_total: number;
    purchase_total: number;
    expense_total: number;
    estimated_cogs: number;
    gross_profit: number;
    net_profit: number;
    expense_ratio_pct: number;
  };
  sales: {
    summary: {
      total_transactions: number;
      total_revenue: number;
      total_discounts: number;
      total_tax: number;
      avg_sale_value: number;
    };
    by_period: OverviewPeriodRow[];
    by_payment: Array<{ method: string; count: number; total: number }>;
  };
  purchases: {
    summary: { total_orders: number; total_spent: number };
    by_method: Array<{ method: string; count: number; total: number }>;
  };
  expenses: {
    summary: { total_expenses: number; total_amount: number };
    by_category: Array<{ category: string; count: number; total: number }>;
    by_method: Array<{ method: string; count: number; total: number }>;
  };
  top_products: OverviewTopProduct[];
}

// ── API ───────────────────────────────────────────────────────────────────────

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: unknown;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  meta: {
    total: number;
    page: number;
    per_page: number;
    pages: number;
  };
}
