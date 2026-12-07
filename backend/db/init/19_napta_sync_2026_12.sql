-- 19_napta_sync_2026_12.sql — Sync depuis l'export Napta finance du 07/12/2026
--
-- Ce script, idempotent, complète la base avec ce que l'export Napta apporte
-- et que la seule liste Workspace n'avait pas :
--
--  1) BU Hulk (domaine dynamics-pomelo.com) + mapping settings.
--  2) Ajout de 8 partenaires Hulk nouveaux.
--  3) Ajout de 5 partenaires Deadpool/Hancock nouveaux (présents dans Napta,
--     absents de la Workspace Google à la date du 07/12).
--  4) Correction de l'email Mariem Hancock (mariem.a → mariem, l'alias que
--     Napta et l'adresse de login effective utilisent).
--  5) Mise à jour du `poste` des partenaires existants avec la valeur Napta
--     (Team Lead, Tech Lead, Consultant… au lieu de "Partenaire" générique).
--  6) Import dans `collaborateurs_archive` des anciens collaborateurs Pomelo
--     présents dans Napta mais plus actifs dans la Workspace (bilan histo).
--     Les comptes techniques génériques (RDV, TMA Agentique, Monitoring TMA,
--     DevOps TMA, Externe Pomelo) sont volontairement ignorés.
--
-- Rejoue possible sans risque : WHERE NOT EXISTS + ON CONFLICT partout.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) BU Hulk + mapping domaine → BU
-- ─────────────────────────────────────────────────────────────────────────────
INSERT INTO business_units (nom, code, actif) VALUES ('Hulk', 'HULK', true)
ON CONFLICT (nom) DO NOTHING;

UPDATE settings
SET value = value || jsonb_build_object(
  'dynamics-pomelo.com', (SELECT id::text FROM business_units WHERE nom = 'Hulk')
)
WHERE key = 'partner_domains';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) 3) Ajout des 13 nouveaux partenaires (Hulk + Deadpool/Hancock)
--        poste repris de Napta, bu_id résolue par le nom
-- ─────────────────────────────────────────────────────────────────────────────
WITH bu AS (
  SELECT nom, id FROM business_units WHERE nom IN ('Thor','Deadpool','Hancock','Hulk')
),
input(prenom, nom, email, poste, bu_nom) AS (
  VALUES
    -- Hulk
    ('Aymen',   'B.',  'aymen@dynamics-pomelo.com',   'Team Lead',                      'Hulk'),
    ('Aziz',    'M.',  'aziz@dynamics-pomelo.com',    'Développeur',                    'Hulk'),
    ('Ghaith',  'L.',  'ghaith@dynamics-pomelo.com',  'Développeur',                    'Hulk'),
    ('Haroun',  'S.',  'haroun@dynamics-pomelo.com',  'Développeur',                    'Hulk'),
    ('Islem',   'BF',  'islem@dynamics-pomelo.com',   'Consultant fonctionnel Finance', 'Hulk'),
    ('Mohamed', 'H.',  'mohamed@dynamics-pomelo.com', 'Tech Lead',                      'Hulk'),
    ('Ramzi',   'H.',  'ramzi@dynamics-pomelo.com',   'Consultant fonctionnel Ops',     'Hulk'),
    ('Yemna',   'D.',  'yemna@dynamics-pomelo.com',   'Consultant fonctionnel Finance', 'Hulk'),
    -- Deadpool, nouveaux depuis Napta
    ('Ahmed',   'R.',  'ahmed.r@hello-deadpool.com',  'Développeur',                    'Deadpool'),
    ('Ameni',   'A.',  'ameni@hello-deadpool.com',    'Développeur',                    'Deadpool'),
    ('Mohamed', 'F.',  'mohamedfa@hello-deadpool.com','Développeur',                    'Deadpool'),
    -- Hancock, nouveaux depuis Napta
    ('Hash',     'A.', 'hash@hello-hancock.com',      'Team Lead',                      'Hancock'),
    ('Niantsoa', 'A.', 'niantsoa@hello-hancock.com',  'Développeur',                    'Hancock')
)
INSERT INTO collaborateurs (prenom, nom, email, poste, type, bu_id)
SELECT i.prenom, i.nom, i.email, i.poste, 'partenaire', bu.id
FROM input i
JOIN bu ON bu.nom = i.bu_nom
WHERE NOT EXISTS (
  SELECT 1 FROM collaborateurs c WHERE lower(c.email) = lower(i.email)
);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) Correction email Mariem Hancock : la sheet Workspace avait l'alias long
--    mariem.a@…, mais Napta et l'adresse de connexion effective utilisent le
--    court mariem@…
-- ─────────────────────────────────────────────────────────────────────────────
UPDATE collaborateurs
SET email = 'mariem@hello-hancock.com'
WHERE lower(email) = 'mariem.a@hello-hancock.com'
  AND NOT EXISTS (
    SELECT 1 FROM collaborateurs c2
    WHERE lower(c2.email) = 'mariem@hello-hancock.com'
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 5) Enrichissement `poste` partenaires existants depuis Napta.
--    On n'écrase que si le poste stocké est encore "Partenaire" (import initial).
-- ─────────────────────────────────────────────────────────────────────────────
WITH napta(email, poste) AS (
  VALUES
    ('ali@hello-deadpool.com',       'Développeur'),
    ('amine@hello-deadpool.com',     'Team Lead'),
    ('amine.m@hello-deadpool.com',   'Team Lead'),
    ('amine.y@hello-deadpool.com',   'Développeur'),
    ('asma@hello-deadpool.com',      'Développeur'),
    ('dhiaa.c@hello-deadpool.com',   'Développeur'),
    ('emna.e@hello-deadpool.com',    'Développeur'),
    ('farouk@hello-deadpool.com',    'Développeur'),
    ('khaled.b@hello-deadpool.com',  'Développeur'),
    ('mariem.m@hello-deadpool.com',  'Développeur'),
    ('melek@hello-deadpool.com',     'Développeur'),
    ('omar@hello-deadpool.com',      'Team Lead'),
    ('slim.m@hello-deadpool.com',    'Développeur'),
    ('taieb@hello-deadpool.com',     'Team Lead'),
    ('wael@hello-deadpool.com',      'Développeur'),
    ('wael.c@hello-deadpool.com',    'Développeur'),
    ('wissem@hello-deadpool.com',    'Développeur'),
    ('aurel@hello-thor.com',         'Développeur'),
    ('damaris@hello-thor.com',       'Développeur'),
    ('flaviu@hello-thor.com',        'Développeur'),
    ('gabriel@hello-thor.com',       'Développeur'),
    ('marius@hello-thor.com',        'Développeur'),
    ('norbert@hello-thor.com',       'Développeur'),
    ('radu@hello-thor.com',          'Tech Lead'),
    ('samuel@hello-thor.com',        'Développeur'),
    ('sefora@hello-thor.com',        'Développeur'),
    ('sergiu@hello-thor.com',        'Développeur'),
    ('fares.g@hello-hancock.com',    'Team Lead'),
    ('hachem.b@hello-hancock.com',   'Développeur'),
    ('mariem@hello-hancock.com',     'Développeur')
)
UPDATE collaborateurs c
SET poste = n.poste
FROM napta n
WHERE lower(c.email) = lower(n.email)
  AND c.type = 'partenaire'
  AND (c.poste = 'Partenaire' OR c.poste IS NULL OR c.poste = '');

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) Import des anciens collaborateurs Pomelo dans collaborateurs_archive.
--    Filtre : on skippe ceux déjà dans collaborateurs (actifs), ceux déjà
--    archivés (sur l'email), et les comptes techniques.
--    La table peut ne pas encore exister (migration 17 jamais rejouée en
--    prod) ; on la crée au besoin avec le même schéma que db/init/17.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.collaborateurs_archive (
  archive_id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  original_id         uuid NOT NULL,
  prenom              text,
  nom                 text,
  email               text,
  poste               text,
  bureau              text,
  bu_id               uuid,
  bu_nom              text,
  manager_id          uuid,
  manager_nom         text,
  date_entree         date,
  date_sortie         date,
  photo_url           text,
  archived_at         timestamptz NOT NULL DEFAULT now(),
  archived_by         uuid,
  archived_by_nom     text,
  payload             jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collaborateurs_archive_archived_at
  ON public.collaborateurs_archive (archived_at DESC);
CREATE INDEX IF NOT EXISTS idx_collaborateurs_archive_original_id
  ON public.collaborateurs_archive (original_id);
CREATE INDEX IF NOT EXISTS idx_collaborateurs_archive_email
  ON public.collaborateurs_archive (lower(email));
WITH input(prenom, nom, email, poste) AS (
  VALUES
    ('Alexandra','W.',          'alexandra@hello-pomelo.com',         'Consultant'),
    ('Anthony',  'C.',           'anthony.caron@hello-pomelo.com',    'Consultant'),
    ('Armance',  'G.',           'armance@hello-pomelo.com',          'Consultant'),
    ('Clara',    'T.',           'clara@hello-pomelo.com',            'Consultant'),
    ('David',    'G.',           'david.gosset@hello-pomelo.com',     'Consultant'),
    ('Eric',     'D.',           'eric@hello-pomelo.com',             'Consultant'),
    ('Erwann',   'Nobime',       'erwann.nobime@hello-pomelo.com',    'Consultant'),
    ('François', 'DB.',          'francois@hello-pomelo.com',         'Ingénieur DevOps'),
    ('Isabella', 'P.',           'isabella.piazzon@hello-pomelo.com', 'Consultant'),
    ('Jacques',  'D.',           'jacques.d@hello-pomelo.com',        'Consultant'),
    ('Julien',   'D.',           'julien@hello-pomelo.com',           'Consultant'),
    ('Loan',     'B.',           'loan.bernable@hello-pomelo.com',    'Consultant'),
    ('Louna',    'P.',           'louna.p@hello-pomelo.com',          'Consultant'),
    ('Marion',   'D.',           'marion.d@hello-pomelo.com',         'Consultant'),
    ('Maxime',   'Descos',       'maxime.descos@hello-pomelo.com',    'Consultant'),
    ('Nicolas',  'Freelance',    'nicolas@hello-pomelo.com',          'Freelance'),
    ('Raphaëlle','L.',           'raphaelle@hello-pomelo.com',        'Consultant'),
    ('Ryadh',    'Bengana',      'ryadh.bengana@hello-pomelo.com',    'Consultant'),
    ('Sasha',    'G.',           'sasha@hello-pomelo.com',            'Consultant'),
    ('Shaïma',   'S. (studio)',  'shaima@studio-splash.fr',           'Consultant'),
    ('Violette', 'B.',           'violette@hello-pomelo.com',         'Consultant')
)
INSERT INTO collaborateurs_archive
  (original_id, prenom, nom, email, poste, archived_by_nom, payload)
SELECT
  gen_random_uuid(), i.prenom, i.nom, i.email, i.poste,
  'Import Napta 2026-12-07',
  jsonb_build_object(
    'prenom', i.prenom, 'nom', i.nom, 'email', i.email, 'poste', i.poste,
    'source', 'napta_finance_export_2026_12_07'
  )
FROM input i
WHERE NOT EXISTS (
  SELECT 1 FROM collaborateurs c WHERE lower(c.email) = lower(i.email)
)
AND NOT EXISTS (
  SELECT 1 FROM collaborateurs_archive a WHERE lower(a.email) = lower(i.email)
);
