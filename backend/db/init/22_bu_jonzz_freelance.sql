-- ─────────────────────────────────────────────────────────────────
-- Complément BU partenaires : Jonzz + Freelance
-- Appliqué à chaud sur prod. Idempotent.
--
-- Vus dans l'export Napta 2026-12-07 mais absents du référentiel :
--   - Jonzz    : ancienne BU partenaire, encore 424 lignes de staffing
--                en 2026, domaine hello-jonzz.com
--   - Freelance: "fourre-tout" Napta pour les freelances individuels
--                (417 lignes 2026), pas de domaine dédié
--
-- NOT ajouté : Splash (ancienne BU Hello Pomelo) — à merger manuellement
--   avec les équipes salariés HP existantes via la fiche collaborateur.
-- ─────────────────────────────────────────────────────────────────

INSERT INTO business_units (nom, code, actif) VALUES
  ('Jonzz',     'JONZZ',     true),
  ('Freelance', 'FREELANCE', true)
ON CONFLICT (nom) DO NOTHING;

-- Ajoute hello-jonzz.com au mapping partner_domains (Freelance n'a pas de
-- domaine unique, donc pas d'entrée automatique : les comptes freelance
-- se créent au premier login Google avec leur domaine propre et sont
-- ensuite rattachés à la BU Freelance manuellement via la fiche admin).
UPDATE settings
SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object(
  'hello-jonzz.com', (SELECT id::text FROM business_units WHERE nom = 'Jonzz')
)
WHERE key = 'partner_domains';
