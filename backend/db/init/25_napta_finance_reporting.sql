-- Migration 25 : support du nouveau format d'export Napta "finance_reporting"
--
-- Ce format donne directement, par ligne (user × projet × mois) :
--   - "Turnover planned"      : chiffre d'affaires prévisionnel du mois (€)
--   - "Workload planned (days)" : jours staffés prévus dans le mois
--   - "Daily fee planned"     : TJM prévisionnel
--
-- On garde util_rate pour la rétrocompat avec les anciens exports
-- (staffing_report / IAPI), mais ces trois colonnes deviennent la "golden
-- data" quand elles sont présentes : la somme de turnover_planned sur
-- l'année doit égaler le total officiel Napta (ex. 5 553 447 € pour 2026).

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
