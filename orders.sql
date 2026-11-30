-- =====================================================================
-- 03-orders.sql : domaine "commandes" (gere par products-service)
-- Table : orders (relie un utilisateur et un produit)
-- =====================================================================

-- ON DELETE CASCADE  sur user_id    : si un compte utilisateur est supprime,
--                                     ses commandes sont supprimees avec lui
--                                     (droit a l'effacement des donnees personnelles).
-- ON DELETE RESTRICT sur product_id : un produit deja commande ne peut pas etre
--                                     supprime, pour garder un historique coherent.
CREATE TABLE IF NOT EXISTS orders (
    id          SERIAL     PRIMARY KEY,
    user_id     INTEGER    NOT NULL REFERENCES users (id)    ON DELETE CASCADE,
    product_id  INTEGER    NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
    quantity    INTEGER    NOT NULL CHECK (quantity > 0),
    order_date  TIMESTAMP  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Jeu d'insertion
INSERT INTO orders (user_id, product_id, quantity)
SELECT u.id, p.id, v.quantity
FROM (VALUES
    ('sami@test.com', 'Ordinateur portable', 1),
    ('sami@test.com', 'Souris sans fil',     2),
    ('lina@test.com', 'Casque audio',        1),
    ('lina@test.com', 'Ordinateur portable', 1)
) AS v (email, product, quantity)
JOIN users u    ON u.email = v.email
JOIN products p ON p.name  = v.product
WHERE NOT EXISTS (SELECT 1 FROM orders);
