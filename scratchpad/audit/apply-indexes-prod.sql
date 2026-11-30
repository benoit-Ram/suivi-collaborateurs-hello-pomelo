-- Apply des 18 indexes manquants sur la Managed DB prod.
-- CONCURRENTLY = pas de lock exclusif table, donc l'app continue à servir.
--
-- Contraintes psql :
--   - CREATE INDEX CONCURRENTLY ne peut PAS tourner dans un BEGIN/COMMIT.
--     Ne JAMAIS wrapper ce fichier dans une transaction explicite.
--   - En cas d'échec (collision de nom, data invalide), l'index reste en état
--     INVALID : le repérer avec `SELECT * FROM pg_indexes WHERE indexname = ...`
--     puis `REINDEX INDEX CONCURRENTLY <name>` ou `DROP INDEX <name>` + relancer.
--   - IF NOT EXISTS : si un index au même nom existe déjà (même invalid), l'instruction
--     est no-op. Vérifier l'état avec la query de validation en bas de fichier.
--
-- Exécution (depuis droplet avec psql installé) :
--   export DATABASE_URL="postgres://hp_app:...@...:25060/hp_app?sslmode=require"
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apply-indexes-prod.sql
--
-- Durée attendue : < 30s au total (tables < 10k lignes aujourd'hui).

-- ─── collaborateurs ─────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_collaborateurs_manager_id ON public.collaborateurs(manager_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_collaborateurs_valideur_conges_id ON public.collaborateurs(valideur_conges_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_collaborateurs_email_lower ON public.collaborateurs(lower(email));

-- ─── clients ────────────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_clients_referent_id ON public.clients(referent_id);

-- ─── missions ───────────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_missions_client_id ON public.missions(client_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_missions_responsable_id ON public.missions(responsable_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_missions_statut ON public.missions(statut);

-- ─── objectifs ──────────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_objectifs_collaborateur_id ON public.objectifs(collaborateur_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_objectifs_parent_id ON public.objectifs(parent_id);

-- ─── points_suivi ───────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_points_suivi_collaborateur_id ON public.points_suivi(collaborateur_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_points_suivi_mois ON public.points_suivi(mois);

-- ─── absences ───────────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_absences_collaborateur_id ON public.absences(collaborateur_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_absences_statut ON public.absences(statut);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_absences_dates ON public.absences(date_debut, date_fin);

-- ─── objectif_requests ──────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_objectif_requests_objectif_id ON public.objectif_requests(objectif_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_objectif_requests_collaborateur_id ON public.objectif_requests(collaborateur_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_objectif_requests_statut ON public.objectif_requests(statut);

-- ─── activity_log ───────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_activity_log_created_at ON public.activity_log(created_at DESC);

-- ─── assignments ────────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_assignments_mission_id ON public.assignments(mission_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_assignments_collaborateur_id ON public.assignments(collaborateur_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_assignments_statut ON public.assignments(statut);

-- ─── time_entries ───────────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_time_entries_collaborateur_date ON public.time_entries(collaborateur_id, date);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_time_entries_date ON public.time_entries(date);

-- ─── staffing_requests ──────────────────────────────────────────
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_staffing_requests_mission_id ON public.staffing_requests(mission_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_staffing_requests_collaborateur_id ON public.staffing_requests(collaborateur_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_staffing_requests_statut ON public.staffing_requests(statut);

-- ─── Validation finale ──────────────────────────────────────────
-- Tous les indexes doivent être valides (indisvalid = true).
-- Un index INVALID doit être DROP + recréé (il n'est pas utilisé par le planner).
SELECT
  schemaname,
  tablename,
  indexname,
  CASE WHEN indisvalid THEN 'OK' ELSE 'INVALID — à recréer' END AS etat
FROM pg_indexes i
JOIN pg_class c ON c.relname = i.indexname
JOIN pg_index ix ON ix.indexrelid = c.oid
WHERE i.schemaname = 'public'
  AND i.indexname LIKE 'idx_%'
ORDER BY tablename, indexname;
