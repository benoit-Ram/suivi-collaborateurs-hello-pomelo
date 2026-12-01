-- 13_client_responsables.sql — Un client peut avoir un ou plusieurs responsables.
--
-- Lien m:n entre `clients` et `collaborateurs`. Pas d'is_primary pour l'instant :
-- tous les responsables ont le même droit (lecture du rapport filtré sur leurs
-- clients, voir les projets et équipes). La promotion d'un "lead responsable"
-- pourra se faire plus tard si besoin métier.

CREATE TABLE IF NOT EXISTS public.client_responsables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  collaborateur_id uuid NOT NULL REFERENCES public.collaborateurs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.collaborateurs(id) ON DELETE SET NULL,
  UNIQUE (client_id, collaborateur_id)
);

CREATE INDEX IF NOT EXISTS idx_client_responsables_client ON public.client_responsables(client_id);
CREATE INDEX IF NOT EXISTS idx_client_responsables_collab ON public.client_responsables(collaborateur_id);
