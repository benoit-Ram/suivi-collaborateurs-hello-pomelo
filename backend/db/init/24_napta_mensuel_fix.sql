-- Migration 24 : correction du util_rate des lignes Napta mensuelles
--
-- Lors de l'import des CSV Napta au format mensuel (Period = 2026-M01, colonne
-- Staffed days exprimée en jours staffés DANS LE MOIS), le parser initial
-- stockait util_rate = staffed_days / 5. Le code aval
-- (getSyntheticAssignments) lit ensuite avgUtil * 5 comme un nombre de
-- jours/semaine, ce qui multipliait les jours par ~21/5 ≈ 4.2 : un consultant
-- staffé 220 j/an apparaissait à ~930 j/an dans le Rapport, et le CA avec lui.
--
-- Correction : pour chaque ligne mensuelle, on divise par le vrai nombre de
-- jours ouvrés du mois (généralement 20-23) en appliquant le facteur
--   nouveau_util = ancien_util * 5 / workdays(mois)
-- équivalent à recalculer util_rate = staffed_days / workdays(mois).
--
-- Idempotent : filtré par motif Period '20##-M##' ; une seconde exécution
-- diviserait à nouveau par le même ratio (destructive). NE PAS RELANCER après
-- succès. Pour l'importer depuis zéro, re-uploader le CSV avec le backend
-- patché (migration de parser poussée dans le même commit).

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
