-- Supplier payment tracking on purchases (GRN)

ALTER TABLE purchases
    ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS due_date DATE,
    ADD COLUMN IF NOT EXISTS payment_terms_days INTEGER DEFAULT 30;

CREATE TABLE IF NOT EXISTS purchase_payments (
    id           BIGSERIAL     PRIMARY KEY,
    purchase_id  UUID          NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
    method       VARCHAR(20)   NOT NULL,
    amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    reference    VARCHAR(120),
    note         TEXT,
    paid_by      UUID,
    created_at   TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase ON purchase_payments(purchase_id);

-- GRNs already marked mpesa/bank were paid at receipt
UPDATE purchases
SET paid_amount = total
WHERE LOWER(COALESCE(payment_method, 'credit')) IN ('mpesa', 'bank', 'cash')
  AND COALESCE(paid_amount, 0) = 0;

-- Credit GRNs: default due 30 days from receipt if missing
UPDATE purchases
SET due_date = (created_at::date + INTERVAL '30 days')::date,
    payment_terms_days = COALESCE(NULLIF(payment_terms_days, 0), 30)
WHERE LOWER(COALESCE(payment_method, 'credit')) = 'credit'
  AND due_date IS NULL;
