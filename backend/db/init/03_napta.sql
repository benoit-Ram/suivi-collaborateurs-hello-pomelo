-- ─────────────────────────────────────────────────────────────────
-- Napta staffing import + project evaluations
-- Feature : "Mon staffing" (vue hebdo Napta) + éval croisée projet
-- Appliqué à chaud sur prod après la migration DO initiale.
-- ─────────────────────────────────────────────────────────────────

-- 1. Tracking des imports CSV Napta (1 fichier = 1 import_id)
CREATE TABLE IF NOT EXISTS napta_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL,
  year int NOT NULL,
  rows_count int NOT NULL DEFAULT 0,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  uploaded_by text,
  notes text
);
CREATE INDEX IF NOT EXISTS idx_napta_imports_year ON napta_imports(year DESC, uploaded_at DESC);

-- 2. Lignes brutes du CSV (1 ligne = 1 collab × 1 semaine × 1 staffing)
--    Les "Empty Staffing" (pas de projet) sont conservées pour le calcul de dispo.
CREATE TABLE IF NOT EXISTS napta_staffing (
  id bigserial PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES napta_imports(id) ON DELETE CASCADE,

  -- User (collab)
  napta_user_id text,
  email text,
  first_name text,
  last_name text,
  position text,

  -- Project (null si Empty Staffing)
  napta_project_id text,
  project text,
  client text,
  project_status text,
  project_category text,
  business_unit_project text,

  -- Staffing assignment
  assignment_title text,
  staffing_start_date date,
  staffing_end_date date,
  daily_fee numeric,
  staffing_type text,            -- "Real" ou NULL (Empty Staffing)

  -- Period (toujours renseigné)
  period text NOT NULL,          -- "2026-W01"
  period_start_date date NOT NULL,
  util_rate numeric,             -- 0..1+ (peut dépasser 1 = sur-staffing)

  -- Lien vers collab local (nullable : match par email)
  collaborateur_id uuid REFERENCES collaborateurs(id) ON DELETE SET NULL,

  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_napta_staffing_collab_period ON napta_staffing(collaborateur_id, period);
CREATE INDEX IF NOT EXISTS idx_napta_staffing_email_period ON napta_staffing(email, period);
CREATE INDEX IF NOT EXISTS idx_napta_staffing_import ON napta_staffing(import_id);
CREATE INDEX IF NOT EXISTS idx_napta_staffing_project ON napta_staffing(project) WHERE project IS NOT NULL;

-- 3. Directeur de Business Unit — défaut d'évaluateur si BU match
CREATE TABLE IF NOT EXISTS bu_directors (
  business_unit text PRIMARY KEY,
  director_id uuid NOT NULL REFERENCES collaborateurs(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Override admin : qui est manager d'un projet spécifique (écrase le défaut BU)
CREATE TABLE IF NOT EXISTS project_managers (
  project_name text PRIMARY KEY,
  manager_id uuid NOT NULL REFERENCES collaborateurs(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

-- 5. Évaluations de projet (Phase 2)
CREATE TABLE IF NOT EXISTS project_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaborateur_id uuid NOT NULL REFERENCES collaborateurs(id) ON DELETE CASCADE,
  project text NOT NULL,
  year int NOT NULL,
  evaluator_id uuid REFERENCES collaborateurs(id) ON DELETE SET NULL,
  days_staffed numeric NOT NULL,       -- snapshot au moment où l'éval est créée
  rating_qualite int,                  -- 1..5
  rating_autonomie int,                -- 1..5
  rating_communication int,            -- 1..5
  rating_delais int,                   -- 1..5
  comment text,
  status text NOT NULL DEFAULT 'pending',  -- 'pending' | 'done'
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  UNIQUE (collaborateur_id, project, year)
);
CREATE INDEX IF NOT EXISTS idx_project_eval_collab ON project_evaluations(collaborateur_id, year);
CREATE INDEX IF NOT EXISTS idx_project_eval_evaluator ON project_evaluations(evaluator_id, status);
