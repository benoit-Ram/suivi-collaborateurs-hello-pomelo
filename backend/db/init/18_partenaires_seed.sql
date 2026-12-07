-- 18_partenaires_seed.sql — Intégration des partenaires (v23).
--
-- 1) Ajoute la colonne `type` sur collaborateurs (salarie | partenaire).
-- 2) Initialise la clé settings 'partner_domains' qui tient le mapping
--    domaine mail → id BU, utilisé par l'auth Google pour auto-provisionner
--    un partenaire à son premier login.
-- 3) Crée les 3 BU partenaires (Thor, Deadpool, Hancock) si absentes.
-- 4) Remplit le mapping partner_domains depuis business_units (pas d'UUID
--    codés en dur).
-- 5) Insère les 32 comptes partenaires actifs tirés de la liste Google
--    Workspace au 07/12/2026 (19 Deadpool, 10 Thor, 3 Hancock).
--
-- Entièrement idempotent : WHERE NOT EXISTS sur l'email pour chaque insert,
-- ON CONFLICT (nom) sur les BU, ON CONFLICT (key) sur settings. Les
-- noms courts du type "Amine A." sont rafraîchis depuis Google au
-- premier login du partenaire (voir backend/src/modules/auth/auth.service.ts).

ALTER TABLE collaborateurs
  ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'salarie';

INSERT INTO settings (key, value)
VALUES ('partner_domains', '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO business_units (nom, code, actif) VALUES
  ('Thor', 'THOR', true),
  ('Deadpool', 'DEADPOOL', true),
  ('Hancock', 'HANCOCK', true)
ON CONFLICT (nom) DO NOTHING;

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
