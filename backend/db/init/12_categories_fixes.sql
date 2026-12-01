-- 12_categories_fixes.sql — Fige les catégories de projet à 3 valeurs non modifiables.
--
-- Nouvelles catégories (figées en code, non modifiables depuis l'admin) :
--   1. "Projet clients"  — projets à facturer
--   2. "Appel d'offre"   — doit porter un nom de prospect via `ao_reference`
--   3. "Projet interne"  — descriptif seul, pas de variables de prix
--
-- Mapping des anciennes valeurs :
--   Conseil / Build / Run / Formation → Projet clients
--   Interne                           → Projet interne
--   Toute autre valeur                → Projet clients (plus fréquent)
--
-- Les 3 lignes cibles sont (ré)insérées avec des couleurs sémantiques
-- avant le remap, puis les anciennes lignes orphelines sont supprimées.

-- 1. Garantir la présence des 3 catégories cibles.
INSERT INTO public.project_categories (nom, couleur) VALUES
  ('Projet clients', '#059669'),
  ('Appel d''offre', '#D97706'),
  ('Projet interne', '#6B7280')
ON CONFLICT (nom) DO UPDATE SET couleur = EXCLUDED.couleur;

-- 2. Remapper les missions qui pointent encore sur une ancienne catégorie.
WITH target AS (
  SELECT
    (SELECT id FROM public.project_categories WHERE nom = 'Projet clients') AS pc_clients,
    (SELECT id FROM public.project_categories WHERE nom = 'Appel d''offre') AS pc_ao,
    (SELECT id FROM public.project_categories WHERE nom = 'Projet interne') AS pc_interne
)
UPDATE public.missions m
SET category_id = CASE
  WHEN pc.nom = 'Interne' THEN target.pc_interne
  ELSE target.pc_clients
END
FROM public.project_categories pc, target
WHERE m.category_id = pc.id
  AND pc.nom NOT IN ('Projet clients', 'Appel d''offre', 'Projet interne');

-- 3. Supprimer les anciennes catégories, désormais orphelines.
DELETE FROM public.project_categories
WHERE nom NOT IN ('Projet clients', 'Appel d''offre', 'Projet interne');
