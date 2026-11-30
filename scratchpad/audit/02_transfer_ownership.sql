-- Transfert d'ownership des objets publics vers hp_app (user applicatif).
-- À lancer UNE FOIS avec la connection string doadmin.
--
-- Pourquoi : les tables créées au bootstrap par doadmin lui appartiennent,
-- ce qui empêche hp_app de les modifier (CREATE INDEX, ALTER TABLE, etc.).
-- Après ce transfert, hp_app est owner complet de son schéma — c'est le flow
-- standard : doadmin crée la DB + user, hp_app gère ses propres migrations.
--
-- Exécution (depuis la machine Benoit) :
--   $DOADMIN_URL = "<DATABASE_URL doadmin depuis scratchpad\secrets\db.env>"
--   Get-Content "02_transfer_ownership.sql" | ssh -i ~\.ssh\deploy_do root@209.38.250.87 `
--     "docker exec -u root -i hp-backend sh -c 'psql `"$DOADMIN_URL`" -v ON_ERROR_STOP=1 -f -'"

-- Schema ownership
ALTER SCHEMA public OWNER TO hp_app;

-- Tables (ordre sans importance, pas de dépendance d'ownership)
ALTER TABLE public.collaborateurs      OWNER TO hp_app;
ALTER TABLE public.clients             OWNER TO hp_app;
ALTER TABLE public.missions            OWNER TO hp_app;
ALTER TABLE public.objectifs           OWNER TO hp_app;
ALTER TABLE public.points_suivi        OWNER TO hp_app;
ALTER TABLE public.absences            OWNER TO hp_app;
ALTER TABLE public.objectif_requests   OWNER TO hp_app;
ALTER TABLE public.activity_log        OWNER TO hp_app;
ALTER TABLE public.assignments         OWNER TO hp_app;
ALTER TABLE public.time_entries        OWNER TO hp_app;
ALTER TABLE public.staffing_requests   OWNER TO hp_app;
ALTER TABLE public.settings            OWNER TO hp_app;

-- Les indexes suivent automatiquement l'ownership de leur table.
-- Les contraintes (FK, UNIQUE, PRIMARY KEY) idem.

-- Default privileges : tout futur objet créé par doadmin reste accessible à hp_app.
-- (Sans ça, si doadmin crée une table plus tard, hp_app ne pourrait pas y toucher.)
ALTER DEFAULT PRIVILEGES FOR ROLE doadmin IN SCHEMA public
  GRANT ALL ON TABLES TO hp_app;
ALTER DEFAULT PRIVILEGES FOR ROLE doadmin IN SCHEMA public
  GRANT ALL ON SEQUENCES TO hp_app;

-- Validation : lister les owners des tables publiques — tous doivent être hp_app.
SELECT schemaname, tablename, tableowner
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
