# Migrations base de données

Liste des migrations SQL à appliquer manuellement en prod (DigitalOcean
Managed PostgreSQL). Les fichiers sources sont dans `backend/db/init/` et
sont rejoués en entier sur un stack neuf (init container Docker) ; en prod
existante, on applique uniquement le DDL indiqué ci-dessous via `psql` sur
le droplet.

## À exécuter en prod

Depuis le droplet `hp-suivi-collaborateurs`, lancer `psql` connecté à la
Managed DB (le backend a déjà les credentials via `DATABASE_URL`) :

```bash
docker exec -i --user root hp-backend sh -c 'apk add --no-cache postgresql17-client >/dev/null 2>&1; psql "$DATABASE_URL"' <<'EOF'
-- coller ici le SQL de la migration à appliquer
EOF
```

## Migration v28 — Dernière connexion par collaborateur

Ajoute une colonne `last_login_at timestamptz` à `collaborateurs`. Mise à
jour à chaque login Google OAuth réussi (`auth.service.ts`). Permet à
l'admin de voir dans l'onglet Collaborateurs qui s'est connecté récemment
et qui ne s'est jamais connecté (utile pour l'onboarding et le nettoyage).

```sql
ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

COMMENT ON COLUMN public.collaborateurs.last_login_at IS
  'Date/heure du dernier login Google OAuth reussi. NULL = jamais connecte.';
```

Après la migration : rien à faire. La prochaine connexion de chaque
collaborateur remplira progressivement la colonne. Avant la première
connexion, tous apparaissent en "Jamais" dans l'UI.

## Migration v27 — Support du format Napta "finance_reporting" (golden data prévisionnelle)

Ajoute trois colonnes à `napta_staffing` pour accueillir la vraie donnée
prévisionnelle Napta : `turnover_planned` (CA €), `workload_planned_days`
(jours) et `daily_fee_planned` (TJM €). Le parser détecte automatiquement
le format via la présence de "Turnover planned" en en-tête du CSV. Pour les
anciens exports (staffing_report, IAPI), ces colonnes restent NULL et le
calcul retombe sur util_rate × daily_fee comme avant. Avec cette data,
le total CA 2026 du Rapport doit matcher à l'euro près le total officiel
Napta (ex. 5 553 447,33 € pour 2026).

```sql
ALTER TABLE public.napta_staffing
  ADD COLUMN IF NOT EXISTS turnover_planned       numeric(12, 2),
  ADD COLUMN IF NOT EXISTS workload_planned_days  numeric(6, 2),
  ADD COLUMN IF NOT EXISTS daily_fee_planned      numeric(10, 2);

COMMENT ON COLUMN public.napta_staffing.turnover_planned IS
  'CA prévisionnel de la ligne (€). Présent uniquement quand la ligne vient de l''export finance_reporting.';
COMMENT ON COLUMN public.napta_staffing.workload_planned_days IS
  'Jours prévus de staffing sur la période (généralement un mois). Golden data du format finance_reporting.';
COMMENT ON COLUMN public.napta_staffing.daily_fee_planned IS
  'TJM prévisionnel de la ligne. Peut différer de daily_fee (réel/facturé) selon l''export.';
```

Après la migration : réimporter le CSV `finance_reporting` dans Paramètres →
Napta. Les anciens imports ne sont pas enrichis rétroactivement (relancer
l'import si on veut la golden data pour un historique antérieur).

## Migration v26 — Correction util_rate CSV mensuel Napta

À appliquer UNE SEULE FOIS pour corriger la data CSV déjà importée au format
mensuel (Period = `2026-M01`). Le parser initial stockait
`util_rate = staffed_days / 5` en supposant une granularité hebdo, ce qui
multipliait les jours par ~4.2 dans le Rapport. Fix : recalculer chaque
util_rate mensuel en divisant par le vrai nombre de jours ouvrés du mois.

**Destructive si relancée** (diviserait à nouveau). À ne lancer qu'une seule
fois après le déploiement du parser patché.

```sql
UPDATE public.napta_staffing s
SET util_rate = s.util_rate * 5.0 / wd.workdays
FROM (
  SELECT id,
    (SELECT COUNT(*)::int
     FROM generate_series(
       date_trunc('month', period_start_date)::date,
       (date_trunc('month', period_start_date) + interval '1 month - 1 day')::date,
       '1 day'::interval
     ) d
     WHERE EXTRACT(dow FROM d) NOT IN (0, 6)) AS workdays
  FROM public.napta_staffing
  WHERE period ~ '^[0-9]{4}-M[0-9]{2}$'
    AND util_rate IS NOT NULL
    AND period_start_date IS NOT NULL
) wd
WHERE s.id = wd.id
  AND wd.workdays > 0;
```

## Migration v25 — Table equipes (IRONMAN, Support, partenaires)

Dimension collab indépendante de la BU : classe les collaborateurs par
équipe organisationnelle (IRONMAN pour les salariés HP staffables, Support
pour les non staffables, et les équipes partenaires). Portée uniquement
par `collaborateurs.equipe_id`. Auto-assigne les partenaires dont la BU
porte le même nom qu'une équipe (Thor, Deadpool, Hulk, Hancock, Jonzz,
Freelance). Les salariés HP restent sans équipe, à classer via l'écran
Collaborateurs.

```sql
CREATE TABLE IF NOT EXISTS public.equipes (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL UNIQUE,
  code text UNIQUE,
  actif boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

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

ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS equipe_id uuid REFERENCES public.equipes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_collaborateurs_equipe_id ON public.collaborateurs(equipe_id);

UPDATE public.collaborateurs c
SET equipe_id = e.id
FROM public.equipes e, public.business_units bu
WHERE c.bu_id = bu.id
  AND lower(bu.nom) = lower(e.nom)
  AND c.type = 'partenaire'
  AND c.equipe_id IS NULL;
```

## Migration v24 — Sync Napta IAPI (prépare l'auto-sync)

À appliquer en prod (DO Managed) avant d'activer `NAPTA_SYNC_ENABLED=true`.
Idempotent, n'altère pas les données CSV existantes.

```sql
ALTER TABLE napta_imports
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'csv';

ALTER TABLE napta_imports
  ADD CONSTRAINT napta_imports_source_chk
  CHECK (source IN ('csv', 'api'));

-- Index unique partiel : upsert stable (user, project, period) pour le sync IAPI.
-- Partiel car les anciennes lignes CSV "Empty Staffing" n'ont pas ces IDs.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_napta_staffing_sync
  ON napta_staffing (napta_user_id, napta_project_id, period)
  WHERE napta_user_id IS NOT NULL AND napta_project_id IS NOT NULL;
```

Variables d'environnement backend à ajouter dans Infisical :

```
NAPTA_API_BASE_URL=https://api.napta.io/integration/v1
NAPTA_OAUTH_URL=https://login.napta.io/oauth/token
NAPTA_CLIENT_ID=<client_id IAPI>                  # secret Infisical
NAPTA_CLIENT_SECRET=<client_secret IAPI>          # secret Infisical
NAPTA_SYNC_ENABLED=false                          # mettre true quand tout est validé
NAPTA_API_TIMEOUT_MS=15000                        # optionnel
NAPTA_API_PAGE_SIZE=500                           # optionnel (max 500 côté IAPI)
```

L'auth IAPI est OAuth2 client_credentials : le backend obtient un
access_token via `POST ${NAPTA_OAUTH_URL}` avec `audience=integration`,
le cache 2h, et l'envoie en `Authorization: Bearer <token>` sur chaque
appel. Les credentials sont à demander à Napta par retour de l'email de
migration si pas déjà disponibles.

Le cron `napta-sync-daily` tourne à 2h du matin Europe/Paris, mais reste
désactivé tant que `NAPTA_SYNC_ENABLED` n'est pas `true`. Un déclenchement
manuel admin est possible via `POST /api/napta/sync { start, end, dry_run }`.


```sql
-- Ajouter les colonnes date_debut et date_fin à la table objectifs
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS date_debut date;
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS date_fin date;

-- Ajouter bureau et equipe à la table collaborateurs
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS bureau text;
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS equipe text;
```

## Migration v1.5 — Colonnes manquantes

```sql
-- Type de contrat et type de poste (si pas encore créés)
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS contrat text;
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS type_poste text;
```

## Migration v2 — Nouvelles fonctionnalités

```sql
-- Progression des objectifs (0-100%)
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS progression integer DEFAULT 0;

-- Notes RH libres et fin de période d'essai sur les collaborateurs
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS notes text;
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS date_fin_essai date;
```

> **Note :** Les entretiens annuels utilisent la table `points_suivi` existante avec le champ `type`
> valorisé à `'annuel'`, `'semestriel'`, `'fin_pe'` ou `'professionnel'` (au lieu de `'mensuel'`).

## Migration v3 — Un seul point mensuel par collaborateur

```sql
-- Empêcher les doublons : un seul point mensuel par collaborateur par mois
CREATE UNIQUE INDEX IF NOT EXISTS unique_point_mensuel_par_mois
  ON points_suivi (collaborateur_id, mois)
  WHERE type = 'mensuel';
```

## Migration v4 — Congés & Absences

```sql
-- Table des absences
CREATE TABLE IF NOT EXISTS absences (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  collaborateur_id uuid REFERENCES collaborateurs(id) ON DELETE CASCADE,
  type text NOT NULL,
  date_debut date NOT NULL,
  date_fin date NOT NULL,
  statut text DEFAULT 'en_attente',
  commentaire text,
  created_at timestamptz DEFAULT now()
);

-- Solde et acquisition de congés sur les collaborateurs
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS solde_conges numeric DEFAULT 0;
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS acquisition_conges numeric DEFAULT 2.08;

-- Valideur de congés (par défaut le manager si non renseigné)
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS valideur_conges_id uuid REFERENCES collaborateurs(id);

-- Motif de refus des absences
ALTER TABLE absences ADD COLUMN IF NOT EXISTS motif_refus text;

-- Photo de profil (récupérée automatiquement depuis Google)
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS photo_url text;

-- Index unique sur settings.key pour upsert
CREATE UNIQUE INDEX IF NOT EXISTS settings_key_unique ON settings(key);
```

## Migration v5 — Demandes de modification d'objectifs

```sql
CREATE TABLE IF NOT EXISTS objectif_requests (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  objectif_id uuid REFERENCES objectifs(id) ON DELETE CASCADE,
  collaborateur_id uuid REFERENCES collaborateurs(id) ON DELETE CASCADE,
  manager_id uuid REFERENCES collaborateurs(id),
  type text NOT NULL,
  data jsonb,
  statut text DEFAULT 'en_attente',
  motif text,
  motif_refus text,
  created_at timestamptz DEFAULT now()
);

-- Récurrence des objectifs (hebdo, mensuel)
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS recurrence text;

-- Historique des modifications d'objectifs
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS historique jsonb DEFAULT '[]';

-- Demi-journées de congé
ALTER TABLE absences ADD COLUMN IF NOT EXISTS demi_journee text;

-- Journal d'activité
CREATE TABLE IF NOT EXISTS activity_log (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  action text NOT NULL,
  auteur text,
  cible text,
  details text,
  created_at timestamptz DEFAULT now()
);
```

## Migration v6 — Rôles Admin

```sql
-- Colonne admin sur les collaborateurs
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS is_admin boolean DEFAULT false;

-- Super admin
UPDATE collaborateurs SET is_admin = true WHERE email = 'benoit@hello-pomelo.com';
```

## Migration v7 — Audit trail absences

```sql
-- Qui a approuvé/refusé et quand
ALTER TABLE absences ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE absences ADD COLUMN IF NOT EXISTS approved_at timestamptz;
```

## Migration v8 — Annulation congés + compteurs RTT + cycle

```sql
-- Commentaire d'annulation de congé
ALTER TABLE absences ADD COLUMN IF NOT EXISTS commentaire_annulation text;

-- Compteur RTT séparé (jours)
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS solde_rtt numeric DEFAULT 0;

-- Cycle de congés (date de début du cycle, optionnel)
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS cycle_conges_debut date;
```

## Migration v9 — Missions & Staffing

```sql
-- Missions (projets clients)
CREATE TABLE IF NOT EXISTS missions (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL,
  client text NOT NULL,
  description text,
  categorie text,
  statut text DEFAULT 'en_cours',
  date_debut date,
  date_fin date,
  tjm numeric,
  budget_vendu numeric,
  methode_facturation text,
  responsable_id uuid REFERENCES collaborateurs(id),
  created_at timestamptz DEFAULT now()
);

-- Affectations (collaborateur ↔ mission)
CREATE TABLE IF NOT EXISTS assignments (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  mission_id uuid REFERENCES missions(id) ON DELETE CASCADE,
  collaborateur_id uuid REFERENCES collaborateurs(id) ON DELETE CASCADE,
  role text,
  taux_staffing numeric DEFAULT 100,
  tjm numeric,
  date_debut date,
  date_fin date,
  statut text DEFAULT 'actif',
  created_at timestamptz DEFAULT now()
);

-- Feuilles de temps
CREATE TABLE IF NOT EXISTS time_entries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  assignment_id uuid REFERENCES assignments(id) ON DELETE CASCADE,
  collaborateur_id uuid REFERENCES collaborateurs(id),
  date date NOT NULL,
  temps_prevu numeric DEFAULT 1,
  temps_reel numeric,
  commentaire text,
  statut text DEFAULT 'planifie',
  created_at timestamptz DEFAULT now(),
  UNIQUE(assignment_id, date)
);
```

## Migration v10 — Clients + restructuration missions

```sql
-- Table clients
CREATE TABLE IF NOT EXISTS clients (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  nom text NOT NULL,
  description text,
  secteur text,
  contact_nom text,
  contact_email text,
  actif boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- Ajouter client_id FK sur missions (remplace le champ texte 'client')
ALTER TABLE missions ADD COLUMN IF NOT EXISTS client_id uuid REFERENCES clients(id);

-- Migrer les données existantes : créer un client pour chaque valeur unique de 'client'
INSERT INTO clients (nom)
SELECT DISTINCT client FROM missions WHERE client IS NOT NULL AND client != ''
ON CONFLICT DO NOTHING;

-- Mettre à jour client_id
UPDATE missions SET client_id = c.id FROM clients c WHERE missions.client = c.nom AND missions.client_id IS NULL;

-- Granularité fine des affectations
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS jours_par_semaine numeric DEFAULT 5;
```

## Migration v11 — Enrichissement clients

```sql
-- Renommer nom → raison_sociale (conceptuellement, on garde 'nom' en base pour compatibilité)
ALTER TABLE clients ADD COLUMN IF NOT EXISTS siren text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS tva_intra text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS adresse text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS code_postal text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS ville text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS referent_id uuid REFERENCES collaborateurs(id);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_signature_nom text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_signature_email text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_signature_tel text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_facturation_nom text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_facturation_email text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_facturation_tel text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS siret text;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS categorie_entreprise text;

-- Lien proposition commerciale sur les missions
ALTER TABLE missions ADD COLUMN IF NOT EXISTS lien_propale text;
```

## Migration v12 — Staffing overrides par période

```sql
-- Overrides de staffing par semaine (JSONB: {"2026-W14": 50, "2026-W15": 100})
-- Le taux_staffing reste le défaut ; les overrides le remplacent pour des semaines spécifiques
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS staffing_overrides jsonb DEFAULT '{}';
```

## Migration v13 — Compétences collaborateurs

```sql
-- Compétences des collaborateurs (array de strings, ex: ["React", "Node.js", "DevOps"])
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS competences jsonb DEFAULT '[]';
```

La liste des compétences disponibles est gérée dans `settings` avec la clé `competences_list` (array JSON).

## Migration v14 — Notes sur les assignments

```sql
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS notes text;
```

## Migration v16 — Accès missions par collaborateur

```sql
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS missions_access boolean DEFAULT false;
```

## Migration v17 — Date de référence du solde congés

```sql
-- Date à laquelle un admin a défini manuellement le solde_conges.
-- Si renseignée, le calcul "acquis" et "pris" démarre à partir de cette date
-- (solde_conges représente alors le solde réel à cette date).
-- Sinon, fallback sur date_entree (comportement historique).
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS solde_reference_date date;
```

## Migration v18 — Objectifs récurrents (template + instances)

```sql
-- Un objectif avec recurrence='hebdo' ou 'mensuel' est un TEMPLATE.
-- Un cron crée des INSTANCES (parent_id = id du template, periode = 'W16-2026' ou 'M04-2026').
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES objectifs(id) ON DELETE SET NULL;
ALTER TABLE objectifs ADD COLUMN IF NOT EXISTS periode text;

-- Empêche deux instances pour la même période sur le même template
CREATE UNIQUE INDEX IF NOT EXISTS uniq_objectif_parent_periode
  ON objectifs (parent_id, periode)
  WHERE parent_id IS NOT NULL AND periode IS NOT NULL;
```

## Migration v19 — Groupe d'entretien (staffable / support)

```sql
-- Groupe utilisé pour filtrer les questions d'entretien mensuel.
-- Valeurs attendues : 'staffable' | 'support' | NULL (les deux groupes).
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS groupe_entretien text;
```

## Migration v20 — Toggles d'accès Objectifs + Entretiens RH

```sql
-- Permet à l'admin d'activer/désactiver les modules Objectifs et Entretiens RH
-- pour un collab donné, comme pour `missions_access`.
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS objectifs_access boolean DEFAULT true;
ALTER TABLE collaborateurs ADD COLUMN IF NOT EXISTS entretiens_access boolean DEFAULT true;
UPDATE collaborateurs SET objectifs_access = true WHERE objectifs_access IS NULL;
UPDATE collaborateurs SET entretiens_access = true WHERE entretiens_access IS NULL;
```

> ⚠️ Les défauts ont été inversés en v21 — voir ci-dessous. Les rows existantes
> sont conservées (admin a piloté à la main).

## Migration v21 — Défauts modules à FALSE (déploiement congés-only)

```sql
-- Pour le déploiement initial à 120 users, on n'expose que le module Congés.
-- Admin réactive Objectifs / Entretiens / Missions par collab via /admin/collaborateurs.
ALTER TABLE collaborateurs ALTER COLUMN objectifs_access SET DEFAULT false;
ALTER TABLE collaborateurs ALTER COLUMN entretiens_access SET DEFAULT false;
ALTER TABLE collaborateurs ALTER COLUMN missions_access SET DEFAULT false;
```

Côté settings, les questions `questions_manager` / `questions_collab` acceptent un champ optionnel
`groupes: ['staffable'] | ['support'] | ['staffable','support']`. Absence du champ = visible par tous.

## Migration v23 — Intégration des partenaires

À appliquer avec le déploiement du backend v23+. Ajoute une typologie
collaborateur (salarié vs. partenaire) pour que l'auth Google puisse
auto-provisionner un partenaire depuis son domaine mail, et que le
portail collab restreigne ses onglets.

```sql
ALTER TABLE collaborateurs
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'salarie';

-- Un domaine mail → une BU. Clé settings 'partner_domains' qui tient
-- un objet JSON { 'hello-thor.com': '<uuid BU Thor>', ... }. L'admin
-- la configure dans Paramètres → Partenaires.
INSERT INTO settings (key, value)
VALUES ('partner_domains', '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;
```

### Seed v23.1 — BU partenaires + mapping domaines + import initial

Crée les 3 BU partenaires (Thor, Deadpool, Hancock), remplit
`partner_domains` avec leurs domaines mail, et insère les comptes
actifs tirés de la liste Google Workspace (32 partenaires au
07/12/2026 : 19 Deadpool, 10 Thor, 3 Hancock). Script idempotent :
chaque `INSERT` est gardé par `WHERE NOT EXISTS`, et `ON CONFLICT`
protège les BU et la clé settings. Les noms courts (ex. "Amine A.")
seront rafraîchis depuis Google au premier login (voir `auth.service.ts`).

```sql
-- 1) BU
INSERT INTO business_units (nom, code, actif) VALUES
  ('Thor', 'THOR', true),
  ('Deadpool', 'DEADPOOL', true),
  ('Hancock', 'HANCOCK', true)
ON CONFLICT (nom) DO NOTHING;

-- 2) Mapping domaine → BU (JSONB { "domaine": "<uuid BU>" }).
--    Construit depuis business_units pour ne pas coder en dur les UUID.
UPDATE settings
SET value = (
  SELECT jsonb_object_agg(d.domain, bu.id::text)
  FROM (VALUES
    ('hello-thor.com', 'Thor'),
    ('hello-deadpool.com', 'Deadpool'),
    ('hello-hancock.com', 'Hancock')
  ) AS d(domain, bu_nom)
  JOIN business_units bu ON bu.nom = d.bu_nom
)
WHERE key = 'partner_domains';

-- 3) Import des partenaires actifs. `poste` = 'Partenaire', `type` = 'partenaire',
--    `bu_id` résolue par sous-requête. Chaque ligne protégée par un email unique.
WITH bu AS (
  SELECT nom, id FROM business_units WHERE nom IN ('Thor','Deadpool','Hancock')
),
input(prenom, nom, email, bu_nom) AS (
  VALUES
    -- Deadpool
    ('Ali',    'M.',  'ali@hello-deadpool.com',       'Deadpool'),
    ('Amine',  'A.',  'amine@hello-deadpool.com',     'Deadpool'),
    ('Amine',  'M.',  'amine.m@hello-deadpool.com',   'Deadpool'),
    ('Amine',  'Y.',  'amine.y@hello-deadpool.com',   'Deadpool'),
    ('Asma',   'Z.',  'asma@hello-deadpool.com',      'Deadpool'),
    ('Dhiaa',  'C.',  'dhiaa.c@hello-deadpool.com',   'Deadpool'),
    ('Emna',   'E.',  'emna.e@hello-deadpool.com',    'Deadpool'),
    ('Fahmi',  'E.',  'fahmi@hello-deadpool.com',     'Deadpool'),
    ('Farouk', 'G.',  'farouk@hello-deadpool.com',    'Deadpool'),
    ('Imen',   'K.',  'imen@hello-deadpool.com',      'Deadpool'),
    ('Khaled', 'B.',  'khaled.b@hello-deadpool.com',  'Deadpool'),
    ('Mariem', 'M.',  'mariem.m@hello-deadpool.com',  'Deadpool'),
    ('Melek',  'K.',  'melek@hello-deadpool.com',     'Deadpool'),
    ('Omar',   'OHA.','omar@hello-deadpool.com',      'Deadpool'),
    ('Slim',   'M.',  'slim.m@hello-deadpool.com',    'Deadpool'),
    ('Taieb',  'F.',  'taieb@hello-deadpool.com',     'Deadpool'),
    ('Wael',   'BD',  'wael@hello-deadpool.com',      'Deadpool'),
    ('Wael',   'C.',  'wael.c@hello-deadpool.com',    'Deadpool'),
    ('Wissem', 'C.',  'wissem@hello-deadpool.com',    'Deadpool'),
    -- Thor
    ('Aurel',   'K.', 'aurel@hello-thor.com',   'Thor'),
    ('Damaris', 'I.', 'damaris@hello-thor.com', 'Thor'),
    ('Flaviu',  'S.', 'flaviu@hello-thor.com',  'Thor'),
    ('Gabriel', 'G.', 'gabriel@hello-thor.com', 'Thor'),
    ('Marius',  'R.', 'marius@hello-thor.com',  'Thor'),
    ('Norbert', 'B.', 'norbert@hello-thor.com', 'Thor'),
    ('Radu',    'C.', 'radu@hello-thor.com',    'Thor'),
    ('Samuel',  'B.', 'samuel@hello-thor.com',  'Thor'),
    ('Sefora',  'G.', 'sefora@hello-thor.com',  'Thor'),
    ('Sergiu',  'A.', 'sergiu@hello-thor.com',  'Thor'),
    -- Hancock
    ('Fares',  'G.', 'fares.g@hello-hancock.com',  'Hancock'),
    ('Hachem', 'B.', 'hachem.b@hello-hancock.com', 'Hancock'),
    ('Mariem', 'A.', 'mariem.a@hello-hancock.com', 'Hancock')
)
INSERT INTO collaborateurs (prenom, nom, email, poste, type, bu_id)
SELECT i.prenom, i.nom, i.email, 'Partenaire', 'partenaire', bu.id
FROM input i
JOIN bu ON bu.nom = i.bu_nom
WHERE NOT EXISTS (
  SELECT 1 FROM collaborateurs c WHERE lower(c.email) = lower(i.email)
);
```

## Migration v22 — Simplification des objectifs

À appliquer après le déploiement du backend v22+ (les colonnes et la
table ne sont plus lues par l'app).

```sql
-- Les objectifs n'ont plus de progression ni de récurrence.
-- Le statut (en-cours, atteint, non-atteint, en-attente) suffit.
-- L'index d'unicité sur (parent_id, periode) part avec les colonnes.
DROP INDEX IF EXISTS uniq_objectif_parent_periode;
ALTER TABLE objectifs DROP COLUMN IF EXISTS progression;
ALTER TABLE objectifs DROP COLUMN IF EXISTS recurrence;
ALTER TABLE objectifs DROP COLUMN IF EXISTS parent_id;
ALTER TABLE objectifs DROP COLUMN IF EXISTS periode;

-- La table objectif_requests portait les propositions de progression
-- validées par le manager. Le workflow disparaît en même temps.
DROP TABLE IF EXISTS objectif_requests;
```

## Migration v15 — Demandes de staffing

```sql
CREATE TABLE IF NOT EXISTS staffing_requests (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  mission_id uuid REFERENCES missions(id) ON DELETE CASCADE,
  collaborateur_id uuid REFERENCES collaborateurs(id) ON DELETE CASCADE,
  demandeur_id uuid REFERENCES collaborateurs(id),
  role text,
  jours_par_semaine numeric DEFAULT 5,
  date_debut date,
  date_fin date,
  motif text,
  statut text DEFAULT 'en_attente',
  motif_refus text,
  created_at timestamptz DEFAULT now()
);
```
