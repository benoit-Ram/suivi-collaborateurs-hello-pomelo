-- Phase 1 — Référentiels pour remplacer progressivement Napta.
-- Idempotent (CREATE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS).

-- ═══════════════════════════════════════════════════════════════
-- 1. BUREAUX GÉOGRAPHIQUES
-- ═══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.bureaux_geographiques (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL UNIQUE,         -- "Paris", "Lyon", "Lille"...
  code text UNIQUE,                 -- code court optionnel (PAR, LYO)
  pays text DEFAULT 'France',
  actif boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ═══════════════════════════════════════════════════════════════
-- 2. CATÉGORIES DE PROJET
-- ═══════════════════════════════════════════════════════════════
CREATE TABLE IF NOT EXISTS public.project_categories (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL UNIQUE,         -- "Conseil", "Build", "Run", "Formation"...
  couleur text,                     -- hex pour badges UI (#RRGGBB)
  actif boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ═══════════════════════════════════════════════════════════════
-- 3. BUSINESS UNITS (promu de string libre à référentiel)
-- ═══════════════════════════════════════════════════════════════
-- Historiquement : collaborateurs.equipe (text) et bu_directors.business_unit (PK text).
-- On ajoute une table maître sans casser l'existant ; les anciennes colonnes text
-- restent la clé fonctionnelle, cette table apporte des métadonnées (directeur, actif…).
CREATE TABLE IF NOT EXISTS public.business_units (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL UNIQUE,         -- "BU Tech", "BU Design"... (doit matcher collaborateurs.equipe)
  code text UNIQUE,
  directeur_id uuid REFERENCES public.collaborateurs(id) ON DELETE SET NULL,
  actif boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- ═══════════════════════════════════════════════════════════════
-- 4. COLLABORATEURS : bureau_id + cjm_defaut
-- ═══════════════════════════════════════════════════════════════
-- bureau (text) existe déjà et reste utilisé. bureau_id vient le remplacer
-- progressivement (nullable le temps de la migration de données).
ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS bureau_id uuid REFERENCES public.bureaux_geographiques(id) ON DELETE SET NULL;

ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS cjm_defaut numeric;   -- coût journalier moyen par défaut

CREATE INDEX IF NOT EXISTS idx_collaborateurs_bureau_id ON public.collaborateurs(bureau_id);

-- ═══════════════════════════════════════════════════════════════
-- 5. SEED initial — bureaux et catégories usuels
-- ═══════════════════════════════════════════════════════════════
INSERT INTO public.bureaux_geographiques (nom, code) VALUES
  ('Paris', 'PAR'),
  ('Lyon', 'LYO'),
  ('Lille', 'LIL'),
  ('Remote', 'RMT')
ON CONFLICT (nom) DO NOTHING;

INSERT INTO public.project_categories (nom, couleur) VALUES
  ('Conseil', '#4F46E5'),
  ('Build', '#059669'),
  ('Run', '#D97706'),
  ('Formation', '#DB2777'),
  ('Interne', '#6B7280')
ON CONFLICT (nom) DO NOTHING;
