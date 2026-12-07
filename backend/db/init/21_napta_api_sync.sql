-- ─────────────────────────────────────────────────────────────────
-- Napta : préparation du sync automatique via IAPI
-- Appliqué à chaud sur prod. Idempotent.
--
-- Ajoute :
--   1. napta_imports.source ('csv' | 'api') pour différencier les
--      imports manuels CSV des syncs auto IAPI.
--   2. Un index unique partiel sur napta_staffing permettant un upsert
--      stable par (napta_user_id, napta_project_id, period) lors du
--      sync : une même ligne existante est mise à jour plutôt que
--      dupliquée à chaque tick du cron.
-- ─────────────────────────────────────────────────────────────────

ALTER TABLE napta_imports
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'csv';

ALTER TABLE napta_imports
  ADD CONSTRAINT napta_imports_source_chk
  CHECK (source IN ('csv', 'api'));

-- Les lignes CSV historiques n'ont pas forcément napta_user_id + napta_project_id
-- renseignés (ex. Empty Staffing). L'index unique est donc partiel : il ne
-- couvre que les lignes qui ont les deux identifiants Napta, qui sont celles
-- que le sync IAPI va upsert.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_napta_staffing_sync
  ON napta_staffing (napta_user_id, napta_project_id, period)
  WHERE napta_user_id IS NOT NULL AND napta_project_id IS NOT NULL;
