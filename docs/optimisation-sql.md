# Module 8 — Optimisation SQL

## 1. Volume de données

`sql/module8/01-generate-data.sql` génère, avec `generate_series`, **5 000 utilisateurs**, **100 produits** et **100 000 commandes** réparties sur l'année écoulée. Un `ANALYZE` met ensuite à jour les statistiques de l'optimiseur.

## 2. Index (`indexes.sql`)

PostgreSQL crée automatiquement un index pour chaque **clé primaire** et chaque contrainte **UNIQUE**, mais **pas pour les clés étrangères**. On ajoute donc :

| Index | Utilité |
|---|---|
| idx_users_role_id (users.role_id) | jointure users ↔ roles, vérification du RESTRICT à la suppression d'un rôle |
| idx_products_category_id (products.category_id) | jointure products ↔ categories, RESTRICT |
| idx_orders_user_id (orders.user_id) | commandes d'un utilisateur, ON DELETE CASCADE (sans cet index, chaque suppression d'utilisateur parcourt les 100 000 commandes) |
| idx_orders_product_id (orders.product_id) | vérification du RESTRICT lors d'un DELETE /products |
| idx_orders_order_date (order_date DESC, id DESC) | tri de GET /orders, lu directement dans l'ordre de l'index |

**users.email** : `pg_indexes` montre l'index `users_email_key` (`CREATE UNIQUE INDEX ... (email)`), créé automatiquement par la contrainte `UNIQUE`. Un second index sur `email` serait **inutile** : il occuperait de l'espace, ralentirait chaque INSERT et chaque UPDATE (deux index à maintenir), et l'optimiseur n'en utiliserait qu'un seul.

## 3. Requêtes optimisées des microservices

| Requête | Optimisation |
|---|---|
| GET /users | **Pagination** `LIMIT $1 OFFSET $2` (`?page=&limit=`, 100 lignes au maximum) au lieu de renvoyer toute la table |
| GET /users, GET /products | **Tri sur une colonne indexée** : `ORDER BY u.id DESC` et `ORDER BY p.id` (clé primaire) |
| GET /orders | Tri `ORDER BY order_date DESC, id DESC`, couvert par `idx_orders_order_date`, et pagination |
| Toutes les routes | **Projection ciblée** : seules les colonnes utiles sont lues, jamais `SELECT *` |

## 4. EXPLAIN ANALYZE avant / après index

Mesures faites sur PostgreSQL 16 avec 100 003 commandes (`sql/module8/03-explain.sql`, exécuté avant puis après `indexes.sql`).

**Requête A : commandes d'un utilisateur** (`WHERE user_id = 42`)

| | Plan | Temps d'exécution |
|---|---|---|
| Avant | `Seq Scan on orders` : les 100 003 commandes sont lues, puis presque toutes écartées par le filtre | — |
| Après | `Bitmap Index Scan on idx_orders_user_id` : seuls 19 blocs sont lus | 0,257 ms |

**Requête B : GET /orders** (jointures + `ORDER BY order_date DESC, id DESC LIMIT 20`)

| | Plan | Coût estimé | Temps d'exécution |
|---|---|---|---|
| Avant | `Seq Scan` sur les commandes, `Hash Join`, puis `Sort` sur 100 003 lignes | plusieurs milliers | 69,83 ms |
| Après | `Index Scan using idx_orders_order_date`, arrêt après 20 lignes, `Nested Loop` + `Index Scan` sur les clés primaires | 3,29 | 0,488 ms |

Sans index, PostgreSQL doit joindre et trier **toutes** les commandes pour n'en garder que 20. Avec l'index, les commandes sont déjà lues dans l'ordre de la date : la requête s'arrête dès la 20ᵉ ligne. Le temps est environ **143 fois plus court**, et cet écart grandit avec le volume de données.

**Effet de l'OFFSET** : `GET /orders?page=1&limit=20` prend 7,67 ms, mais `page=4000` prend 96,28 ms, parce que PostgreSQL doit lire puis jeter 79 980 lignes.

## 5. Deux pistes d'amélioration supplémentaires

1. **Pagination par curseur (keyset pagination).** `OFFSET n` oblige PostgreSQL à lire puis jeter n lignes : la page 4000 de GET /orders met 96 ms contre 7,7 ms pour la page 1, même avec l'index. Avec `WHERE (order_date, id) < ($dernière_date, $dernier_id) ORDER BY order_date DESC, id DESC LIMIT 20`, chaque page est lue directement dans l'index, avec un temps constant quelle que soit sa position.
2. **Mutualiser les connexions (PgBouncer) et séparer lecture et écriture.** Chaque instance ouvre son propre pool : avec 3 instances de users-service et products-service, le nombre de connexions augmente vite, et chaque connexion PostgreSQL consomme un processus et de la mémoire. Un pooler comme PgBouncer, en mode transaction, partage un petit nombre de connexions réelles. Pour aller plus loin, on peut envoyer les lectures (GET) vers une **réplique en lecture** (réplication en streaming) et garder les écritures sur le serveur principal.
