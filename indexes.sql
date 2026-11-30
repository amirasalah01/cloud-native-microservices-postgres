-- =====================================================================
-- 04-indexes.sql : index du module 8
-- PostgreSQL n'indexe PAS automatiquement les cles etrangeres.
-- users.email est deja indexe par sa contrainte UNIQUE (users_email_key) :
-- un second index serait inutile.
-- =====================================================================

-- Index sur les cles etrangeres (jointures, filtres, verification ON DELETE)
CREATE INDEX IF NOT EXISTS idx_users_role_id        ON users (role_id);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products (category_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_id       ON orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_product_id    ON orders (product_id);

-- Index pour le tri de GET /orders (ORDER BY order_date DESC, id DESC)
CREATE INDEX IF NOT EXISTS idx_orders_order_date    ON orders (order_date DESC, id DESC);
