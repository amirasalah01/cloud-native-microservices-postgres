-- =====================================================================
-- Module 8 - Etape 1 : generation d'un volume de donnees suffisant
-- 5 000 utilisateurs, 100 produits, 100 000 commandes (generate_series)
-- =====================================================================

-- 5 000 utilisateurs (role client)
INSERT INTO users (name, email, role_id)
SELECT 'Client ' || g,
       'client' || g || '@test.com',
       (SELECT id FROM roles WHERE name = 'client')
FROM generate_series(1, 5000) AS g
ON CONFLICT (email) DO NOTHING;

-- 100 produits repartis dans les categories
INSERT INTO products (name, price, category_id)
SELECT 'Produit ' || g,
       round((random() * 500 + 1)::numeric, 2),
       c.ids[1 + (g % array_length(c.ids, 1))]
FROM generate_series(1, 100) AS g,
     (SELECT array_agg(id ORDER BY id) AS ids FROM categories) AS c
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Produit 1');

-- 100 000 commandes reparties aleatoirement sur l'annee ecoulee
INSERT INTO orders (user_id, product_id, quantity, order_date)
SELECT u.ids[1 + floor(random() * array_length(u.ids, 1))::int],
       p.ids[1 + floor(random() * array_length(p.ids, 1))::int],
       1 + floor(random() * 5)::int,
       now() - random() * interval '365 days'
FROM generate_series(1, 100000) AS g,
     (SELECT array_agg(id) AS ids FROM users)    AS u,
     (SELECT array_agg(id) AS ids FROM products) AS p
WHERE (SELECT count(*) FROM orders) < 100000;

-- Mise a jour des statistiques pour l'optimiseur
ANALYZE;

SELECT 'users' AS table_name, count(*) AS nb_lignes FROM users
UNION ALL SELECT 'products', count(*) FROM products
UNION ALL SELECT 'orders',   count(*) FROM orders;
