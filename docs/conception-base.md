# Module 7 — Conception de la base de données

## MCD


- Un **RÔLE** est attribué à 0 ou plusieurs utilisateurs ; un **UTILISATEUR** a exactement 1 rôle.
- Un **UTILISATEUR** passe 0 ou plusieurs commandes ; une **COMMANDE** est passée par exactement 1 utilisateur.
- Une **COMMANDE** concerne exactement 1 produit ; un **PRODUIT** figure dans 0 ou plusieurs commandes.
- Un **PRODUIT** appartient à exactement 1 catégorie ; une **CATÉGORIE** contient 0 ou plusieurs produits.

## MLD

```mermaid
erDiagram
    ROLES ||--o{ USERS : "attribue (RESTRICT)"
    USERS ||--o{ ORDERS : "passe (CASCADE)"
    PRODUCTS ||--o{ ORDERS : "concerne (RESTRICT)"
    CATEGORIES ||--o{ PRODUCTS : "contient (RESTRICT)"
    ROLES { int id PK
            varchar name UK }
    USERS { int id PK
            varchar name
            varchar email UK
            int role_id FK
            timestamp created_at }
    CATEGORIES { int id PK
                 varchar name UK }
    PRODUCTS { int id PK
               varchar name
               numeric price "CHECK > 0"
               int category_id FK
               timestamp created_at }
    ORDERS { int id PK
             int user_id FK
             int product_id FK
             int quantity "CHECK > 0"
             timestamp order_date }
```

Les clés primaires sont soulignées et les clés étrangères précédées de `#`.

- **roles** (<u>id</u>, name)
- **users** (<u>id</u>, name, email, #role_id, created_at)
- **categories** (<u>id</u>, name)
- **products** (<u>id</u>, name, price, #category_id, created_at)
- **orders** (<u>id</u>, #user_id, #product_id, quantity, order_date)

Le MLD correspond exactement aux scripts `init.sql` (roles, users), `products.sql` (categories, products) et `orders.sql` (orders).

## Comportement à la suppression

| Clé étrangère | Choix | Justification |
|---|---|---|
| users.role_id → roles.id | **RESTRICT** | Un rôle encore attribué ne doit pas disparaître : sinon, des utilisateurs se retrouveraient sans rôle. Il faut d'abord réaffecter ces utilisateurs. |
| products.category_id → categories.id | **RESTRICT** | Supprimer une catégorie ne doit pas effacer tout un catalogue par accident. |
| orders.user_id → users.id | **CASCADE** | Quand un compte utilisateur est supprimé, ses commandes, qui sont des données personnelles, sont supprimées avec lui (droit à l'effacement). L'API `DELETE /users/:id` reste simple et ne bloque pas. |
| orders.product_id → products.id | **RESTRICT** | Un produit déjà commandé ne peut pas être supprimé : l'historique des commandes reste cohérent. L'API renvoie alors **409 Conflict**. |

## Normalisation : la base est en 3NF

Rappel des formes normales :
- **1NF** : chaque attribut est atomique et il existe une clé primaire.
- **2NF** : la base est en 1NF, et chaque attribut non clé dépend de toute la clé.
- **3NF** : la base est en 2NF, et aucun attribut non clé ne dépend d'un autre attribut non clé (pas de dépendance transitive).

Comme toutes les clés primaires sont **simples** (`id`), la 2NF est automatiquement respectée dès que la 1NF l'est.

| Table | 1NF | 2NF | 3NF |
|---|---|---|---|
| **roles** (id, name) | Attributs atomiques, clé `id` | Clé simple | Un seul attribut non clé : aucune dépendance transitive possible |
| **users** (id, name, email, role_id, created_at) | Attributs atomiques, clé `id` | Clé simple | name, email, role_id et created_at dépendent uniquement de `id`. Le **nom du rôle n'est pas stocké** dans users : il est dans `roles` et obtenu par jointure. Il n'y a donc pas de dépendance id → role_id → nom du rôle. |
| **categories** (id, name) | Attributs atomiques, clé `id` | Clé simple | Un seul attribut non clé |
| **products** (id, name, price, category_id, created_at) | Attributs atomiques, clé `id` | Clé simple | Le **nom de la catégorie n'est pas stocké** dans products, seulement `category_id`. Tous les attributs dépendent uniquement de `id`. |
| **orders** (id, user_id, product_id, quantity, order_date) | Attributs atomiques, clé `id` | Clé simple | La commande ne stocke **ni le nom de l'utilisateur, ni le nom ou le prix du produit** : seulement les clés étrangères. quantity et order_date dépendent uniquement de `id`. |

Les noms (rôle, catégorie, utilisateur, produit) affichés par l'API sont obtenus **par jointure**, jamais dupliqués. Aucune donnée n'est redondante, et la base est donc en **troisième forme normale**.
