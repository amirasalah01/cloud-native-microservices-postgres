-- =====================================================================
-- 02-products.sql : domaine "catalogue" (products-service)
-- Tables : categories, products
-- =====================================================================

-- Categories de produits
CREATE TABLE IF NOT EXISTS categories (
    id    SERIAL        PRIMARY KEY,
    name  VARCHAR(100)  NOT NULL UNIQUE
);

-- Produits : chaque produit a une categorie
-- ON DELETE RESTRICT : on ne peut pas supprimer une categorie qui contient des produits
CREATE TABLE IF NOT EXISTS products (
    id           SERIAL         PRIMARY KEY,
    name         VARCHAR(100)   NOT NULL,
    price        NUMERIC(10,2)  NOT NULL CHECK (price > 0),
    category_id  INTEGER        NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
    created_at   TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Jeu d'insertion
INSERT INTO categories (name) VALUES
    ('Informatique'),
    ('Accessoires'),
    ('Audio')
ON CONFLICT (name) DO NOTHING;

INSERT INTO products (name, price, category_id)
SELECT v.name, v.price, c.id
FROM (VALUES
    (1, 'Ordinateur portable', 1299.00, 'Informatique'),
    (2, 'Ecran 27 pouces',      249.00, 'Informatique'),
    (3, 'Clavier mecanique',     89.90, 'Accessoires'),
    (4, 'Souris sans fil',       29.50, 'Accessoires'),
    (5, 'Casque audio',         149.00, 'Audio')
) AS v (ord, name, price, category)
JOIN categories c ON c.name = v.category
WHERE NOT EXISTS (SELECT 1 FROM products)
ORDER BY v.ord;
