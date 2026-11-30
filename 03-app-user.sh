#!/bin/bash
# =====================================================================
# 03-app-user.sh : utilisateur PostgreSQL aux droits limites (module 6)
# Script .sh (et non .sql) pour lire le mot de passe dans les variables
# d'environnement (.env) au lieu de l'ecrire en clair dans le depot.
# Il est execute en dernier : toutes les tables existent deja.
# =====================================================================
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<EOSQL
CREATE ROLE ${APP_DB_USER} LOGIN PASSWORD '${APP_DB_PASSWORD}';

-- Connexion a la base et acces au schema, sans droit de creation
GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO ${APP_DB_USER};
GRANT USAGE ON SCHEMA public TO ${APP_DB_USER};
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- Lecture / ecriture sur les tables de l'application uniquement
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_DB_USER};

-- Droit USAGE sur les sequences (necessaire pour les id SERIAL)
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${APP_DB_USER};

-- Memes droits sur les tables et sequences creees plus tard par l'admin
ALTER DEFAULT PRIVILEGES FOR ROLE ${POSTGRES_USER} IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_DB_USER};
ALTER DEFAULT PRIVILEGES FOR ROLE ${POSTGRES_USER} IN SCHEMA public
    GRANT USAGE ON SEQUENCES TO ${APP_DB_USER};
EOSQL
