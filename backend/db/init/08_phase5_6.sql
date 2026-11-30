-- Phase 5 — Feuille de temps : extension time_entries pour validation collab.
-- time_entries existe déjà (assignment_id, date, temps_prevu, temps_reel, statut).
-- On ajoute la trace de validation.
ALTER TABLE public.time_entries
  ADD COLUMN IF NOT EXISTS valide_par_collab_at timestamptz;

ALTER TABLE public.time_entries
  ADD COLUMN IF NOT EXISTS valide_par_collab_id uuid REFERENCES public.collaborateurs(id);

CREATE INDEX IF NOT EXISTS idx_time_entries_statut ON public.time_entries(statut);

-- Phase 6 — Workflow changement propriétaire projet.
-- Owner courant soumet une demande de transfert → admin valide/refuse.
CREATE TABLE IF NOT EXISTS public.projet_proprietaire_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mission_id uuid NOT NULL REFERENCES public.missions(id) ON DELETE CASCADE,
  demandeur_id uuid NOT NULL REFERENCES public.collaborateurs(id),
  nouveau_owner_id uuid NOT NULL REFERENCES public.collaborateurs(id),
  raison text,
  statut text NOT NULL DEFAULT 'en_attente',
  motif_refus text,
  traite_par uuid REFERENCES public.collaborateurs(id),
  traite_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pp_requests_mission ON public.projet_proprietaire_requests(mission_id);
CREATE INDEX IF NOT EXISTS idx_pp_requests_statut ON public.projet_proprietaire_requests(statut);
