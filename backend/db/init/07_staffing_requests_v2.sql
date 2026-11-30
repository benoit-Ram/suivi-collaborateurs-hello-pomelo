-- Phase 4 — Demandes de staffing (poste ou personne).
-- La table staffing_requests existe déjà. On l'étend pour distinguer :
--  - type = 'poste'   → besoin d'un profil (métier), personne_cible = NULL
--  - type = 'personne' → suggestion d'un collab précis (collaborateur_id setté)

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS type text DEFAULT 'personne';

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS metier_demande text;   -- ex: "Développeur backend" si type=poste

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS skills_demandes jsonb DEFAULT '[]'::jsonb;

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS taux_demande numeric DEFAULT 100;

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS traite_par uuid REFERENCES public.collaborateurs(id);

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS traite_at timestamptz;

ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS assignment_cree_id uuid REFERENCES public.assignments(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_staffing_requests_type ON public.staffing_requests(type);
