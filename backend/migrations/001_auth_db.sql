-- ============================================================
-- T-WAKAS HARDWARE POS – Auth Database Schema
-- Run against: twakas_auth
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Branches ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS branches (
    id         VARCHAR(50) PRIMARY KEY,
    name       VARCHAR(100) NOT NULL,
    address    VARCHAR(255),
    phone      VARCHAR(50),
    active     BOOLEAN      DEFAULT TRUE,
    created_at TIMESTAMPTZ  DEFAULT NOW()
);

INSERT INTO branches (id, name, active) VALUES
    ('kabucho_gee',     'KABUCHO GEE',     TRUE),
    ('t_wakas',         'T-WAKAS',         TRUE),
    ('t_two',           'T-TWO',           TRUE),
    ('hardwood_junior', 'HARDWOOD JUNIOR', TRUE)
ON CONFLICT (id) DO UPDATE SET active = EXCLUDED.active;

-- Hardwood uses standalone POS on :8070; hidden from main site (:8080) via POS_SITE filter
UPDATE branches SET active = TRUE WHERE id = 'hardwood_junior';

-- Roles ───────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS roles (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(50) UNIQUE NOT NULL,
    description TEXT
);

INSERT INTO roles (name, description) VALUES
    ('admin',            'Full system access'),
    ('manager',          'Branch manager'),
    ('cashier',          'POS operator'),
    ('super_cashier',    'Senior POS operator — no branch transfers'),
    ('stock_controller', 'Inventory management')
ON CONFLICT (name) DO NOTHING;

-- Users ───────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
    id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    username      VARCHAR(100) UNIQUE NOT NULL,
    email         VARCHAR(255),
    password_hash VARCHAR(255) NOT NULL,
    full_name     VARCHAR(255),
    role_id       INTEGER      REFERENCES roles(id),
    active        BOOLEAN      DEFAULT TRUE,
    created_at    TIMESTAMPTZ  DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  DEFAULT NOW()
);

-- User ↔ Branch mapping ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS user_branches (
    user_id   UUID        REFERENCES users(id)    ON DELETE CASCADE,
    branch_id VARCHAR(50) REFERENCES branches(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, branch_id)
);

-- Sessions (token auth) ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sessions (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    token      VARCHAR(128) UNIQUE NOT NULL,
    user_id    UUID         REFERENCES users(id) ON DELETE CASCADE,
    branch_id  VARCHAR(50),
    expires_at TIMESTAMPTZ  NOT NULL,
    created_at TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_token   ON sessions(token);
CREATE INDEX IF NOT EXISTS idx_sessions_user    ON sessions(user_id);

-- Audit log ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_events (
    id            BIGSERIAL    PRIMARY KEY,
    user_id       UUID,
    branch_id     VARCHAR(50),
    action        VARCHAR(100) NOT NULL,
    resource_type VARCHAR(100),
    resource_id   VARCHAR(255),
    details       JSONB,
    ip_address    VARCHAR(50),
    created_at    TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_user      ON audit_events(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_created   ON audit_events(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_action    ON audit_events(action);

-- Per-branch receipt print settings ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS branch_receipt_settings (
    branch_id       VARCHAR(50)  PRIMARY KEY REFERENCES branches(id) ON DELETE CASCADE,
    display_name    VARCHAR(255),
    address         VARCHAR(500),
    phone           VARCHAR(100),
    payment_info    VARCHAR(500),
    kra_pin         VARCHAR(50),
    logo_data_url   TEXT,
    footer_main     TEXT,
    footer_policy   TEXT,
    footer_note     TEXT,
    footer_tagline  VARCHAR(255),
    updated_at      TIMESTAMPTZ  DEFAULT NOW()
);
