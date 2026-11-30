-- Phase 2 — Projets avec propriétaires multiples.
-- On étend la table `missions` existante (nom technique legacy) avec les FK vers les
-- référentiels créés en Phase 1 (bu_id, category_id, bureau_id).
-- Nouvelle table `mission_proprietaires` pour la relation 1..N entre un projet et
-- ses propriétaires (celui qui peut faire des demandes de staffing dessus).
--
-- Compat legacy : missions.responsable_id reste utilisé pour le propriétaire
-- principal (= is_primary=true dans mission_proprietaires). On migrera plus tard
-- quand toutes les vues parleront de proprietaires.

-- ═══════════════════════════════════════════════════════════════
-- 1. Missions : FK vers Business Unit, Catégorie, Bureau géographique
-- ═══════════════════════════════════════════════════════════════
ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS bu_id uuid REFERENCES public.business_units(id) ON DELETE SET NULL;

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.project_categories(id) ON DELETE SET NULL;

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS bureau_id uuid REFERENCES public.bureaux_geographiques(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_missions_bu_id ON public.missions(bu_id);
CREATE INDEX IF NOT EXISTS idx_missions_category_id ON public.missions(category_id);
CREATE INDEX IF NOT EXISTS idx_missions_bureau_id ON public.missions(bureau_id);

-- ═══════════════════════════════════════════════════════════════
-- 2. Propriétaires multiples par projet
-- ═══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.mission_proprietaires (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.missions(id) ON DELETE CASCADE,
  collaborateur_id uuid NOT NULL REFERENCES public.collaborateurs(id) ON DELETE CASCADE,
  is_primary boolean DEFAULT false,     -- propriétaire principal (1 par projet max)
  created_at timestamptz DEFAULT now(),
  created_by uuid REFERENCES public.collaborateurs(id),
  UNIQUE(mission_id, collaborateur_id)
);

CREATE INDEX IF NOT EXISTS idx_mission_proprietaires_mission ON public.mission_proprietaires(mission_id);
CREATE INDEX IF NOT EXISTS idx_mission_proprietaires_collab ON public.mission_proprietaires(collaborateur_id);

-- Un seul owner principal par mission
CREATE UNIQUE INDEX IF NOT EXISTS unique_mission_primary_owner
  ON public.mission_proprietaires(mission_id)
  WHERE is_primary = true;

-- ═══════════════════════════════════════════════════════════════
-- 3. Backfill : missions.responsable_id -> mission_proprietaires(is_primary=true)
-- ═══════════════════════════════════════════════════════════════
-- Pour chaque mission ayant un responsable_id, créer la ligne de propriétaire
-- principal correspondante (idempotent via ON CONFLICT).
INSERT INTO public.mission_proprietaires (mission_id, collaborateur_id, is_primary, created_by)
SELECT id, responsable_id, true, responsable_id
FROM public.missions
WHERE responsable_id IS NOT NULL
ON CONFLICT (mission_id, collaborateur_id) DO NOTHING;
