# Cloud-native microservices avec PostgreSQL

Application conteneurisée en **microservices**, conçue selon les principes **cloud-native** : conteneurs, configuration externalisée, services sans état, scalabilité horizontale et observabilité. Elle est déployée en local avec **Docker Compose**, et aussi avec **Terraform**.

> Mini-projet du module *Technologies de développement et SGBD pour les applications Cloud*, EPI Digital School (Cloud et Réseaux).
> Réalisé par **Amira Salah**.

```mermaid
flowchart LR
    C[Client<br/>Postman / navigateur] -->|":8080"| G[API Gateway NGINX<br/>rate limit 100 req/min]
    A[Administrateur] -->|":3001"| GF[Grafana]
    subgraph NET[Réseau interne Docker Compose]
        G -->|/users| U1[users-service-1]
        G --> U2[users-service-2]
        G --> U3[users-service-3]
        G -->|/products · /orders| P[products-service]
        U1 & U2 & U3 --> DB[(PostgreSQL 16)]
        P -->|app_user| DB
        U1 & U2 & U3 -.cache.-> R[(Redis · TTL 60 s)]
        PR[Prometheus] -.scrape /metrics.-> U1 & U2 & U3
        GF --> PR
    end
    style G fill:#F8BBD0,stroke:#AD1457
    style DB fill:#FCE4EC,stroke:#AD1457
    style R fill:#FCE4EC,stroke:#AD1457
```

## Fonctionnalités

| Domaine | Ce qui est mis en place |
|---|---|
| **Microservices** | `users-service` (utilisateurs, rôles) et `products-service` (produits, catégories, commandes) en Node.js / Express |
| **API Gateway** | NGINX : point d'entrée unique sur le port **8080**, routage `/users`, `/products` et `/orders` |
| **Scalabilité** | 3 instances de `users-service`, réparties en round-robin par NGINX (`upstream` + DNS interne de Docker) |
| **Cache** | Redis : cache de `GET /users`, TTL de 60 s, invalidation après chaque POST et DELETE (**−55 %** sur le temps de réponse) |
| **Observabilité** | Prometheus (découverte DNS des instances) et un dashboard Grafana provisionné : requêtes/s, latence, taux d'erreurs, disponibilité |
| **Sécurité** | Secrets dans `.env`, utilisateur PostgreSQL aux droits limités, validation stricte des entrées, logs de sécurité, rate limiting (429), CORS restrictif |
| **Base de données** | PostgreSQL 16, modèle normalisé en **3NF** (roles, users, categories, products, orders), clés étrangères RESTRICT / CASCADE |
| **Optimisation SQL** | 100 000 commandes, index sur les clés étrangères, pagination, `EXPLAIN ANALYZE` : requête **143 fois plus rapide** |
| **Infrastructure as Code** | Terraform avec le provider `kreuzwerker/docker` (réseau, volume, PostgreSQL, microservices) |

## Stack technique

`Node.js` · `Express` · `PostgreSQL 16` · `Docker` · `Docker Compose` · `NGINX` · `Redis` · `Prometheus` · `Grafana` · `Terraform`

## Démarrage rapide

Prérequis : Docker Desktop, avec les ports 8080 et 3001 libres.

```bash
git clone https://github.com/amirasalah01/cloud-native-microservices-postgres.git
cd cloud-native-microservices-postgres
cp .env.example .env          # puis remplacer les mots de passe "changeme"
docker compose up -d --build
```

| Service | URL |
|---|---|
| API (via la gateway) | http://localhost:8080/users · /products · /orders |
| Grafana | http://localhost:3001 (dashboard « Users Service - Monitoring ») |

## Exemples d'appels

```bash
# Créer un utilisateur (rôle "client" par défaut)
curl -X POST http://localhost:8080/users -H "Content-Type: application/json" \
     -d '{"name":"Amira","email":"amira@example.com"}'

# Liste paginée, avec le nom du rôle
curl "http://localhost:8080/users?page=1&limit=5"

# Créer une commande, puis lister les commandes avec les noms de l'utilisateur et du produit
curl -X POST http://localhost:8080/orders -H "Content-Type: application/json" \
     -d '{"user_id":1,"product_id":2,"quantity":2}'
curl "http://localhost:8080/orders?page=1&limit=5"
```

| Route | Codes de retour |
|---|---|
| `POST /users` | 201 · 400 (données invalides) · 409 (email existant) |
| `GET /users/:id` | 200 · 404 |
| `DELETE /users/:id` | 204 · 404 (les commandes de l'utilisateur sont supprimées en CASCADE) |
| `DELETE /products/:id` | 204 · 404 · 409 (produit déjà commandé : RESTRICT) |
| Toutes les routes | 429 au-delà de 100 requêtes par minute et par IP |

## Modèle de données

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

## Résultats

| Mesure | Résultat |
|---|---|
| Répartition sur 30 requêtes (3 instances) | 10 / 10 / 10 |
| `GET /users` sans cache / avec cache Redis | 21,30 ms → 9,57 ms |
| `GET /orders` (100 000 commandes) sans index / avec index | 69,83 ms → 0,49 ms |
| Rate limiter (150 requêtes) | 101 × 200, 49 × 429 |

## Déploiement avec Terraform (optionnel)

```bash
docker compose down
cd terraform
cp terraform.tfvars.example terraform.tfvars   # renseigner les mots de passe
terraform init
terraform apply
terraform destroy
```

## Structure

```
├── docker-compose.yml          orchestration des 9 conteneurs
├── .env.example                modèle de configuration (le .env n'est pas versionné)
├── init.sql / products.sql / orders.sql / indexes.sql
├── 03-app-user.sh              utilisateur PostgreSQL aux droits limités
├── users-service/              microservice Users (Dockerfile, app.js)
├── products-service/           microservice Products + commandes
├── nginx/gateway.conf          API Gateway (load balancing, rate limiting)
├── prometheus/prometheus.yml
├── grafana/provisioning/       source de données + dashboard
├── sql/module8/                génération de données et EXPLAIN ANALYZE
├── terraform/main.tf           infrastructure as code
└── docs/                       conception, sécurité, optimisation SQL
```

## Auteure

**Amira Salah**, élève ingénieure en Cloud Computing et Réseaux
[LinkedIn](https://www.linkedin.com/in/amira-salah-940086265) · [Portfolio](https://amirasalah01.github.io)
