-- =====================================================================
-- Module 8 - Etape 2 : index existants (pg_indexes)
-- On verifie que users.email est deja indexe par sa contrainte UNIQUE.
-- =====================================================================
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;
