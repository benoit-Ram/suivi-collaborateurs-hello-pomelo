-- Migration 23 : table equipes (dimension complémentaire de business_units)
--
-- La BU (business_units) représente l'équipe métier qui porte un projet
-- (Tech, Marketing, Data...) et sert aussi de rattachement partenaire quand
-- la BU est l'équipe tierce (Thor, Deadpool...). Ça fait deux usages dans la
-- même table, et une incohérence pour le Rapport : un partenaire staffé sur
-- un projet HP a sa mission rattachée à la BU HP du projet, mais on veut
-- parfois le filtrer par son équipe d'appartenance (Deadpool).
--
-- On ajoute donc une dimension indépendante `equipes`, portée uniquement par
-- le collaborateur (pas par la mission), qui classe TOUT LE MONDE par équipe
-- organisationnelle : IRONMAN (salariés HP staffables), Support (salariés HP
-- non staffables) et les équipes partenaires.
--
-- C'est la logique de l'ancienne colonne texte `bureau` (retirée), mais sur
-- une dimension métier plutôt que géographique.

CREATE TABLE IF NOT EXISTS public.equipes (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL UNIQUE,
  code text UNIQUE,
  actif boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Seed initial : IRONMAN (salariés HP staffables), Support (non staffables)
-- + les équipes partenaires actuelles.
INSERT INTO public.equipes (nom, code, actif) VALUES
  ('IRONMAN',   'IRONMAN',   true),
  ('Support',   'SUPPORT',   true),
  ('Thor',      'THOR',      true),
  ('Deadpool',  'DEADPOOL',  true),
  ('Hulk',      'HULK',      true),
  ('Hancock',   'HANCOCK',   true),
  ('Jonzz',     'JONZZ',     true),
  ('Freelance', 'FREELANCE', true)
ON CONFLICT (nom) DO NOTHING;

-- FK sur collaborateurs : nullable (à remplir progressivement)
ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS equipe_id uuid REFERENCES public.equipes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_collaborateurs_equipe_id ON public.collaborateurs(equipe_id);

-- Auto-assign partenaires : si leur BU a le même nom qu'une équipe (Thor,
-- Deadpool...), on copie l'équipe. Les salariés HP restent sans équipe,
-- l'admin les classera IRONMAN/Support via l'écran Collaborateurs.
UPDATE public.collaborateurs c
SET equipe_id = e.id
FROM public.equipes e, public.business_units bu
WHERE c.bu_id = bu.id
  AND lower(bu.nom) = lower(e.nom)
  AND c.type = 'partenaire'
  AND c.equipe_id IS NULL;
