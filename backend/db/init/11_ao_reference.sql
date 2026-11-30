-- 11_ao_reference.sql — Ajoute la référence d'appel d'offres sur les projets.
--
-- Usage : sert à regrouper plusieurs projets `avant_vente` qui concernent
-- le même appel d'offres (l'AO). Un AO peut porter plusieurs lots/variantes
-- qui deviennent chacun un projet distinct en base.
-- Nullable : seuls les projets avant-vente l'utilisent en pratique.

ALTER TABLE public.missions
  ADD COLUMN IF NOT EXISTS ao_reference TEXT;

CREATE INDEX IF NOT EXISTS idx_missions_ao_reference ON public.missions(ao_reference)
  WHERE ao_reference IS NOT NULL;
