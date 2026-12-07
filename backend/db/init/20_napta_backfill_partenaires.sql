-- 20_napta_backfill_partenaires.sql
--
-- Backfill de napta_staffing.collaborateur_id pour les partenaires.
--
-- Contexte : l'import CSV Napta résout email → collaborateur_id au
-- moment de l'insertion. Toutes les lignes Napta importées AVANT que
-- les partenaires n'entrent en base (seed 18 et sync 19) portent
-- collaborateur_id = NULL, ce qui fait que `getSyntheticAssignments`
-- (ignorant les lignes sans match local) ne les remonte pas dans le
-- Rapport, et qu'ils n'apparaissent donc pas dans la vue Staffing
-- individuel.
--
-- Ce script recalcule l'id par email, pour toutes les lignes non
-- encore résolues. Idempotent : ne touche pas les lignes déjà matchées.
-- Traite aussi le cas particulier du domaine mal orthographié dans
-- Napta (`hello-hanckock.com` au lieu de `hello-hancock.com`).

-- 1) Match standard : même email, insensible à la casse.
UPDATE napta_staffing ns
SET collaborateur_id = c.id
FROM collaborateurs c
WHERE ns.collaborateur_id IS NULL
  AND ns.email IS NOT NULL
  AND lower(ns.email) = lower(c.email);

-- 2) Match du typo Napta sur Hancock : hanckock → hancock.
UPDATE napta_staffing ns
SET collaborateur_id = c.id
FROM collaborateurs c
WHERE ns.collaborateur_id IS NULL
  AND ns.email IS NOT NULL
  AND lower(c.email) = lower(replace(ns.email, 'hello-hanckock.com', 'hello-hancock.com'));

-- 3) Match de l'alias long Mariem Hancock, au cas où l'email en base
--    aurait encore l'ancien alias. La correction est déjà faite en seed
--    19, c'est un garde-fou.
UPDATE napta_staffing ns
SET collaborateur_id = c.id
FROM collaborateurs c
WHERE ns.collaborateur_id IS NULL
  AND lower(ns.email) = 'mariem@hello-hancock.com'
  AND lower(c.email) IN ('mariem@hello-hancock.com', 'mariem.a@hello-hancock.com');
