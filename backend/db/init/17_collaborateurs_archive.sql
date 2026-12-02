-- 17_collaborateurs_archive.sql
--
-- Archive des collaborateurs supprimés : avant chaque DELETE définitif,
-- on prend un snapshot des colonnes principales dans cette table, horodaté.
-- L'admin peut consulter la liste des anciens collaborateurs depuis
-- l'interface, sans que les FK de la table principale soient touchées
-- (les FK sont nettoyées / CASCADE comme avant).
--
-- Pas de FK ici : on garde un enregistrement indépendant qui survit même
-- si la BU, le manager ou le bureau d'origine sont ensuite renommés /
-- supprimés. Les ids d'origine sont conservés à titre indicatif.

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
