-- =====================================================================
-- Module 8 : EXPLAIN ANALYZE (execute AVANT puis APRES creation des index)
-- =====================================================================

-- Requete A : commandes d'un utilisateur (filtre sur la cle etrangere orders.user_id)
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, o.product_id, o.quantity, o.order_date
FROM orders o
WHERE o.user_id = 42;

-- Requete B : GET /orders de products-service
-- (jointures + tri par date + pagination LIMIT / OFFSET, projection ciblee)
EXPLAIN (ANALYZE, BUFFERS)
SELECT o.id, u.name AS user_name, p.name AS product_name, o.quantity, o.order_date
FROM orders o
JOIN users u    ON u.id = o.user_id
JOIN products p ON p.id = o.product_id
ORDER BY o.order_date DESC, o.id DESC
LIMIT 20 OFFSET 0;
