-- Phase Napta — Postes à staffer sur un projet + type d'action sur staffing_requests.

-- Postes = rôles ouverts dans un projet (ex: "1 dev backend 40j", "1 PM 20j").
-- Chaque poste pourra ensuite être pourvu via une staffing_request.
CREATE TABLE IF NOT EXISTS public.projet_postes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.missions(id) ON DELETE CASCADE,
  nom_poste text NOT NULL,              -- "Dev backend senior", "PM projet", ...
  metier text,                          -- catégorie (dev, design, pm, ...)
  nb_jours numeric,                     -- enveloppe jours-hommes pour ce poste
  nb_personnes integer DEFAULT 1,       -- combien de personnes à affecter
  skills jsonb DEFAULT '[]'::jsonb,
  statut text NOT NULL DEFAULT 'a_pourvoir',  -- 'a_pourvoir' | 'pourvu' | 'archive'
  date_debut date,
  date_fin date,
  taux_demande numeric DEFAULT 100,
  created_at timestamptz DEFAULT now(),
  created_by uuid REFERENCES public.collaborateurs(id)
);

CREATE INDEX IF NOT EXISTS idx_projet_postes_mission ON public.projet_postes(mission_id);
CREATE INDEX IF NOT EXISTS idx_projet_postes_statut ON public.projet_postes(statut);

-- Staffing requests — distinguer création / modification / suppression d'un staffing.
ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS action text DEFAULT 'creation';  -- 'creation' | 'modification' | 'suppression'

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS assignment_cible_id uuid REFERENCES public.assignments(id) ON DELETE SET NULL;

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS poste_id uuid REFERENCES public.projet_postes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_staffing_requests_action ON public.staffing_requests(action);
