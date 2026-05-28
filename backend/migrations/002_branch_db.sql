-- ============================================================
-- T-WAKAS HARDWARE POS – Branch Database Schema
-- Run against: each branch DB (kabucho_gee, t_wakas, t_two, hardwood_junior)
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Categories ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
    id          SERIAL       PRIMARY KEY,
    name        VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ  DEFAULT NOW()
);

-- Suppliers ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS suppliers (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name           VARCHAR(255) NOT NULL,
    contact_person VARCHAR(255),
    phone          VARCHAR(50),
    email          VARCHAR(255),
    address        TEXT,
    active         BOOLEAN      DEFAULT TRUE,
    created_at     TIMESTAMPTZ  DEFAULT NOW()
);

-- Products ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS products (
    id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    sku             VARCHAR(100)  UNIQUE,
    name            VARCHAR(500)  NOT NULL,
    description     TEXT,
    category_id     INTEGER       REFERENCES categories(id),
    unit            VARCHAR(50)   DEFAULT 'pcs',
    cost_price      NUMERIC(12,2) DEFAULT 0,
    selling_price   NUMERIC(12,2) DEFAULT 0,
    min_stock_level NUMERIC(12,2) DEFAULT 0,
    active          BOOLEAN       DEFAULT TRUE,
    created_at      TIMESTAMPTZ   DEFAULT NOW(),
    updated_at      TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_sku  ON products(sku);

-- Stock movements (source of truth for stock levels) ──────────────────────────
CREATE TABLE IF NOT EXISTS stock_movements (
    id             BIGSERIAL     PRIMARY KEY,
    product_id     UUID          REFERENCES products(id),
    movement_type  VARCHAR(50)   NOT NULL,  -- opening|purchase|sale|return|adjustment|transfer_in|transfer_out
    quantity       NUMERIC(12,2) NOT NULL,  -- positive = in, negative = out
    unit_cost      NUMERIC(12,2),
    reference_id   UUID,
    reference_type VARCHAR(50),
    notes          TEXT,
    user_id        UUID,
    created_at     TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sm_product ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_sm_created ON stock_movements(created_at);
CREATE INDEX IF NOT EXISTS idx_sm_type    ON stock_movements(movement_type);

-- Computed stock view ─────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW product_stock AS
    SELECT  p.id, p.sku, p.name, p.description,
            p.unit, p.cost_price, p.selling_price,
            p.min_stock_level, p.active, p.category_id,
            p.created_at, p.updated_at,
            COALESCE(SUM(sm.quantity), 0) AS on_hand
    FROM    products p
    LEFT    JOIN stock_movements sm ON sm.product_id = p.id
    GROUP   BY p.id;

-- Customers ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS customers (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name       VARCHAR(255) NOT NULL,
    phone      VARCHAR(50),
    location   VARCHAR(255),
    id_number  VARCHAR(100),
    email      VARCHAR(255),
    created_at TIMESTAMPTZ  DEFAULT NOW()
);

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS location VARCHAR(255);

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS id_number VARCHAR(100);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

-- Credit accounts (one account per customer) ----------------------------------
CREATE TABLE IF NOT EXISTS credit_accounts (
    id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id       UUID          UNIQUE NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    account_no        VARCHAR(50)   UNIQUE NOT NULL,
    credit_limit      NUMERIC(12,2) DEFAULT 0,
    payment_terms_days INTEGER      DEFAULT 30,
    status            VARCHAR(20)   DEFAULT 'active', -- active|suspended|closed
    notes             TEXT,
    created_at        TIMESTAMPTZ   DEFAULT NOW(),
    updated_at        TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_accounts_customer ON credit_accounts(customer_id);
CREATE INDEX IF NOT EXISTS idx_credit_accounts_status ON credit_accounts(status);

-- Sales ───────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sales (
    id              UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_no      VARCHAR(80)   UNIQUE NOT NULL,
    customer_id     UUID          REFERENCES customers(id),
    cashier_id      UUID          NOT NULL,
    subtotal        NUMERIC(12,2) DEFAULT 0,
    discount_amount NUMERIC(12,2) DEFAULT 0,
    tax_amount      NUMERIC(12,2) DEFAULT 0,
    total           NUMERIC(12,2) DEFAULT 0,
    notes           TEXT,
    status          VARCHAR(20)   DEFAULT 'completed',  -- completed|voided|refunded
    created_at      TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_receipt  ON sales(receipt_no);
CREATE INDEX IF NOT EXISTS idx_sales_created  ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_cashier  ON sales(cashier_id);
CREATE INDEX IF NOT EXISTS idx_sales_status   ON sales(status);

CREATE TABLE IF NOT EXISTS sale_lines (
    id           BIGSERIAL     PRIMARY KEY,
    sale_id      UUID          REFERENCES sales(id) ON DELETE CASCADE,
    product_id   UUID          REFERENCES products(id),
    product_name VARCHAR(500),
    quantity     NUMERIC(12,2) NOT NULL,
    unit_price   NUMERIC(12,2) NOT NULL,
    discount_pct NUMERIC(5,2)  DEFAULT 0,
    discount_amount NUMERIC(12,2) DEFAULT 0,
    line_note    TEXT,
    line_total   NUMERIC(12,2) NOT NULL
);

ALTER TABLE sale_lines
    ADD COLUMN IF NOT EXISTS line_note TEXT;

ALTER TABLE sale_lines
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_sl_sale ON sale_lines(sale_id);

-- Payments ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payments (
    id         UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id    UUID          REFERENCES sales(id) ON DELETE CASCADE,
    method     VARCHAR(50)   NOT NULL,  -- cash|mpesa|card|credit
    amount     NUMERIC(12,2) NOT NULL,
    reference  VARCHAR(255),
    created_at TIMESTAMPTZ   DEFAULT NOW()
);

-- Credit sales ledger (accounts receivable at branch level) ──────────────────
CREATE TABLE IF NOT EXISTS credit_sales (
    id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id        UUID          UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
    account_id     UUID          REFERENCES credit_accounts(id),
    customer_id    UUID          REFERENCES customers(id),
    customer_name  VARCHAR(255)  NOT NULL,
    customer_phone VARCHAR(50)   NOT NULL,
    credit_amount  NUMERIC(12,2) NOT NULL,
    paid_amount    NUMERIC(12,2) DEFAULT 0,
    due_date       DATE,
    status         VARCHAR(20)   DEFAULT 'open',   -- open|paid|voided
    paid_at        TIMESTAMPTZ,
    paid_by        UUID,
    paid_note      TEXT,
    created_at     TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_sales_status  ON credit_sales(status);
CREATE INDEX IF NOT EXISTS idx_credit_sales_created ON credit_sales(created_at);
CREATE INDEX IF NOT EXISTS idx_credit_sales_phone   ON credit_sales(customer_phone);
CREATE INDEX IF NOT EXISTS idx_credit_sales_customer_status ON credit_sales(customer_id, status);

ALTER TABLE credit_sales
    ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) DEFAULT 0;

ALTER TABLE credit_sales
    ADD COLUMN IF NOT EXISTS account_id UUID REFERENCES credit_accounts(id);

ALTER TABLE credit_sales
    ADD COLUMN IF NOT EXISTS due_date DATE;

UPDATE credit_sales
SET paid_amount = credit_amount
WHERE status = 'paid' AND COALESCE(paid_amount, 0) = 0;

-- Backfill credit ledger from existing sales/payments
INSERT INTO credit_sales (sale_id, customer_id, customer_name, customer_phone, credit_amount, status)
SELECT
    s.id,
    s.customer_id,
    COALESCE(c.name, 'Unknown Customer')  AS customer_name,
    COALESCE(c.phone, 'N/A')              AS customer_phone,
    SUM(py.amount)                         AS credit_amount,
    CASE
        WHEN s.status = 'voided' THEN 'voided'
        ELSE 'open'
    END AS status
FROM sales s
JOIN payments py ON py.sale_id = s.id
LEFT JOIN customers c ON c.id = s.customer_id
WHERE py.method = 'credit'
GROUP BY s.id, s.customer_id, c.name, c.phone, s.status
ON CONFLICT (sale_id) DO NOTHING;

-- Purchases / GRN ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchases (
    id           UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_no VARCHAR(100),
    supplier_id  UUID          REFERENCES suppliers(id),
    received_by  UUID          NOT NULL,
    payment_method VARCHAR(20) DEFAULT 'credit', -- credit|mpesa|bank
    subtotal     NUMERIC(12,2) DEFAULT 0,
    total        NUMERIC(12,2) DEFAULT 0,
    notes        TEXT,
    status       VARCHAR(20)   DEFAULT 'received',  -- draft|received|cancelled
    created_at   TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchases_created ON purchases(created_at);

ALTER TABLE purchases
    ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20) DEFAULT 'credit';

CREATE TABLE IF NOT EXISTS purchase_lines (
    id           BIGSERIAL     PRIMARY KEY,
    purchase_id  UUID          REFERENCES purchases(id) ON DELETE CASCADE,
    product_id   UUID          REFERENCES products(id),
    product_name VARCHAR(500),
    quantity     NUMERIC(12,2) NOT NULL,
    unit_cost    NUMERIC(12,2) NOT NULL,
    selling_price NUMERIC(12,2) DEFAULT 0,
    line_total   NUMERIC(12,2) NOT NULL
);

ALTER TABLE purchase_lines
    ADD COLUMN IF NOT EXISTS selling_price NUMERIC(12,2) DEFAULT 0;

-- Expenses ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS expenses (
    id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    expense_date   DATE          NOT NULL DEFAULT CURRENT_DATE,
    category       VARCHAR(100)  NOT NULL,
    description    TEXT          NOT NULL,
    amount         NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(20)   NOT NULL DEFAULT 'cash', -- cash|mpesa|bank|credit|other
    reference_no   VARCHAR(120),
    created_by     UUID          NOT NULL,
    created_at     TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);
CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at);

-- Stock Adjustments ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS stock_adjustments (
    id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_no VARCHAR(100),
    adjusted_by  UUID        NOT NULL,
    reason       VARCHAR(255),
    notes        TEXT,
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_adjustment_lines (
    id              BIGSERIAL     PRIMARY KEY,
    adjustment_id   UUID          REFERENCES stock_adjustments(id) ON DELETE CASCADE,
    product_id      UUID          REFERENCES products(id),
    quantity_change NUMERIC(12,2) NOT NULL,
    reason          TEXT
);

-- Stock Transfers (cross-branch transfer audit) ───────────────────────────────
CREATE TABLE IF NOT EXISTS stock_transfers (
    id                    BIGSERIAL    PRIMARY KEY,
    transfer_id           UUID         NOT NULL,
    from_branch           VARCHAR(50)  NOT NULL,
    to_branch             VARCHAR(50)  NOT NULL,
    requested_by_user_id  UUID,
    requested_by_name     VARCHAR(255),
    requested_by_role     VARCHAR(50),
    requested_by_branch   VARCHAR(50),
    created_by_id         UUID         NOT NULL,
    created_by_name       VARCHAR(255),
    created_by_role       VARCHAR(50),
    notes                 TEXT,
    lines                 INTEGER      NOT NULL DEFAULT 0,
    total_quantity        NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at            TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_transfers_created ON stock_transfers(created_at);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_transfer_id ON stock_transfers(transfer_id);

CREATE TABLE IF NOT EXISTS stock_transfer_lines (
    id            BIGSERIAL     PRIMARY KEY,
    transfer_id   UUID          NOT NULL,
    product_id    UUID,
    product_name  VARCHAR(500)  NOT NULL,
    sku           VARCHAR(100),
    unit          VARCHAR(20)   DEFAULT 'pcs',
    quantity      NUMERIC(12,2) NOT NULL,
    created_at    TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_transfer_lines_transfer ON stock_transfer_lines(transfer_id);
