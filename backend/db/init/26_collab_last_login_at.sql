-- Migration v26 : suivi de la derniere connexion par collaborateur.
-- Permet a l'admin de voir dans l'onglet Collaborateurs qui s'est connecte recemment
-- et qui ne s'est jamais connecte a l'application (utile a l'onboarding et au nettoyage).
-- Le champ est mis a jour a chaque login reussi dans auth.service.ts.

ALTER TABLE public.collaborateurs
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

COMMENT ON COLUMN public.collaborateurs.last_login_at IS
  'Date/heure du dernier login Google OAuth reussi. NULL = jamais connecte.';
