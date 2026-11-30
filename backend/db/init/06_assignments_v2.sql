-- Phase 3 — Assignments journaliers avec TJM/CJM.
-- La table assignments existe déjà avec (mission_id, collaborateur_id, taux_staffing,
-- tjm, date_debut, date_fin, jours_par_semaine, staffing_overrides jsonb).
--
-- On ajoute :
--  - cjm : coût journalier appliqué à CE staffing (override, sinon on retombe sur
--    collaborateurs.cjm_defaut à l'affichage)
--  - bureau_id : bureau géographique de l'exécution (utile pour les projets multi-sites)
--
-- Granularité fine : le détail journalier existe déjà dans time_entries(assignment_id,
-- date, temps_prevu, temps_reel) → exploité en Phase 5 (feuille de temps).

ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS cjm numeric;

ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS bureau_id uuid REFERENCES public.bureaux_geographiques(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_assignments_bureau_id ON public.assignments(bureau_id);
CREATE INDEX IF NOT EXISTS idx_assignments_period ON public.assignments(date_debut, date_fin);
