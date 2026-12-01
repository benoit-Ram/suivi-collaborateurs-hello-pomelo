-- 14_collab_bu_id.sql — Rattachement structuré des collabs à une BU.
--
-- Avant : l'appartenance BU était uniquement un champ texte libre `equipe`
-- (multi-valeurs séparées par virgule), impossible à joindre proprement avec
-- business_units. Résultat : le dashboard "Répartition par BU" affichait les
-- vieilles valeurs texte (Software, Logiciel métier…), pas les 11 BU seedées.
--
-- Après : colonne bu_id uuid référencant business_units(id). Backfill par
-- matching ILIKE sur bu.nom contenu dans n'importe quelle valeur du texte
-- equipe. Le champ equipe est conservé pour les équipes transverses
-- (compétences, projets), c'est juste la BU qui devient structurée.

ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS bu_id uuid REFERENCES public.business_units(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_collaborateurs_bu_id ON public.collaborateurs(bu_id);

-- Backfill : pour chaque collab sans bu_id, on cherche une BU dont le nom
-- apparaît (insensible à la casse) dans la liste equipe. Le premier match gagne.
UPDATE public.collaborateurs c
SET bu_id = bu.id
FROM public.business_units bu
WHERE c.bu_id IS NULL
  AND c.equipe IS NOT NULL
  AND c.equipe ILIKE '%' || bu.nom || '%';
