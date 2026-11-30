-- Projets v2 — alignement sur les champs Napta.
-- Ajoute : projet_parent_id (hiérarchie), id_externe, enveloppe_jours_hommes,
-- frais, et étend les statuts possibles (Upsell, Avant-vente...).

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS projet_parent_id uuid REFERENCES public.missions(id) ON DELETE SET NULL;

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS id_externe text;

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS enveloppe_jours_hommes numeric;

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS frais numeric DEFAULT 0;

-- Les statuts Napta usuels — stockés tels quels en texte. On garde une colonne libre.
-- Valeurs usuelles : 'en_cours', 'termine', 'archive', 'upsell', 'avant_vente', 'perdu', 'standby'

CREATE INDEX IF NOT EXISTS idx_missions_projet_parent_id ON public.missions(projet_parent_id);
CREATE INDEX IF NOT EXISTS idx_missions_id_externe ON public.missions(id_externe);
