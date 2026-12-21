ALTER TABLE orders ADD COLUMN IF NOT EXISTS warranty_until timestamptz;
ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES orders(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS support_order_idx ON support_tickets(order_id);
