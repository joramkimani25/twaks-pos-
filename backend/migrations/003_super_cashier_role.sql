-- Super cashier: POS operator with cashier-tier access (no cross-branch transfers).
INSERT INTO roles (name, description) VALUES
    ('super_cashier', 'Senior POS operator — sales & quotations, no branch transfers')
ON CONFLICT (name) DO NOTHING;
