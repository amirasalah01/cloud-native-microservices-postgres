-- =====================================================================
-- 01-init.sql : domaine "utilisateurs" (users-service)
-- Tables : roles, users
-- =====================================================================

-- Roles des utilisateurs
CREATE TABLE IF NOT EXISTS roles (
    id    SERIAL       PRIMARY KEY,
    name  VARCHAR(50)  NOT NULL UNIQUE
);

-- Utilisateurs : chaque utilisateur a un role
-- ON DELETE RESTRICT : on ne peut pas supprimer un role encore attribue
CREATE TABLE IF NOT EXISTS users (
    id          SERIAL        PRIMARY KEY,
    name        VARCHAR(100)  NOT NULL,
    email       VARCHAR(255)  NOT NULL UNIQUE,
    role_id     INTEGER       NOT NULL REFERENCES roles (id) ON DELETE RESTRICT,
    created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Jeu d'insertion
INSERT INTO roles (name) VALUES
    ('admin'),
    ('client')
ON CONFLICT (name) DO NOTHING;

INSERT INTO users (name, email, role_id) VALUES
    ('Amira Salah',   'amira@test.com', (SELECT id FROM roles WHERE name = 'admin')),
    ('Sami Ben Ali',  'sami@test.com',  (SELECT id FROM roles WHERE name = 'client')),
    ('Lina Trabelsi', 'lina@test.com',  (SELECT id FROM roles WHERE name = 'client'))
ON CONFLICT (email) DO NOTHING;
