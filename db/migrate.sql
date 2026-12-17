ALTER TABLE users
    ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255),
    ADD COLUMN IF NOT EXISTS role VARCHAR(20) DEFAULT 'customer',
    ADD COLUMN IF NOT EXISTS is_available BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'users' AND column_name = 'password'
    ) THEN
        UPDATE users
        SET password_hash = password
        WHERE password_hash IS NULL AND password IS NOT NULL;
    END IF;
END $$;

ALTER TABLE tickets
    ADD COLUMN IF NOT EXISTS category VARCHAR(50) DEFAULT 'General',
    ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS assigned_to INT REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS customer_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS customer_email VARCHAR(150),
    ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(20),
    ADD COLUMN IF NOT EXISTS ticket_ref VARCHAR(30) UNIQUE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'tickets' AND column_name = 'email'
    ) THEN
        UPDATE tickets t
        SET customer_email = COALESCE(t.customer_email, t.email),
            created_by = COALESCE(t.created_by, u.id)
        FROM users u
        WHERE LOWER(u.email) = LOWER(t.email);
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'tickets' AND column_name = 'name'
    ) THEN
        UPDATE tickets
        SET customer_name = COALESCE(customer_name, name)
        WHERE name IS NOT NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'tickets' AND column_name = 'phone'
    ) THEN
        UPDATE tickets
        SET customer_phone = COALESCE(customer_phone, phone)
        WHERE phone IS NOT NULL;
    END IF;
END $$;

ALTER TABLE tickets
    ADD COLUMN IF NOT EXISTS product_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS product_category VARCHAR(100),
    ADD COLUMN IF NOT EXISTS product_brand VARCHAR(100),
    ADD COLUMN IF NOT EXISTS product_model VARCHAR(100),
    ADD COLUMN IF NOT EXISTS serial_number VARCHAR(100),
    ADD COLUMN IF NOT EXISTS purchase_date DATE,
    ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS purchase_source VARCHAR(100),
    ADD COLUMN IF NOT EXISTS store_or_website VARCHAR(150),
    ADD COLUMN IF NOT EXISTS warranty_status VARCHAR(30)
        CHECK (warranty_status IN ('In Warranty', 'Out of Warranty', 'Extended Warranty', 'Unknown')),
    ADD COLUMN IF NOT EXISTS warranty_expiry DATE,
    ADD COLUMN IF NOT EXISTS invoice_url TEXT,
    ADD COLUMN IF NOT EXISTS issue_category VARCHAR(100),
    ADD COLUMN IF NOT EXISTS problem_start_date DATE,
    ADD COLUMN IF NOT EXISTS problem_image_url TEXT,
    ADD COLUMN IF NOT EXISTS admin_remarks TEXT,
    ADD COLUMN IF NOT EXISTS resolution_description TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

UPDATE tickets
SET ticket_ref = 'TKT-' || TO_CHAR(COALESCE(created_at, NOW()), 'YYYYMMDD') || '-' || LPAD(id::TEXT, 4, '0')
WHERE ticket_ref IS NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_created_by ON tickets(created_by);
CREATE INDEX IF NOT EXISTS idx_tickets_ticket_ref ON tickets(ticket_ref);
CREATE INDEX IF NOT EXISTS idx_tickets_resolved_at ON tickets(resolved_at) WHERE status = 'Resolved';