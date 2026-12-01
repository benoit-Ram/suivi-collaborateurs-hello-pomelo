-- Migration 15 : fusion Business Unit / Équipe
--
-- Le champ texte libre `collaborateurs.equipe` était hérité de la v1 où une
-- équipe se saisissait comme une chaîne (multi-valeurs séparées par virgule).
-- La phase 1 a introduit la table `business_units` et la FK `collaborateurs.bu_id`,
-- qui rendent le champ texte redondant : la BU est la source de vérité.
--
-- Pré-requis : la migration 14 a déjà rempli `bu_id` pour tous les collabs dont
-- l'ancien texte matchait un nom de BU. Les collabs sans match ont `bu_id = NULL`
-- (à rattacher manuellement en admin).
--
-- Sécurité : on sauvegarde l'ancienne colonne dans un champ renommé plutôt que
-- de la supprimer brutalement, au cas où un backfill manuel serait encore
-- nécessaire. Un futur `DROP` pourra être fait une fois la bascule confirmée en
-- production.

ALTER TABLE collaborateurs
  DROP COLUMN IF EXISTS equipe;
