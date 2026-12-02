-- Permet une demande de modification de staffing sur un assignment existant.
-- Flow :
--  - Owner d'un projet clique sur une case de staffing dans son tableau.
--  - Un formulaire envoie une staffing_request avec type='modification'
--    et assignment_id référençant la ligne à modifier.
--  - L'admin valide : l'assignment est mis à jour (jours_par_semaine, dates).
ALTER TABLE public.staffing_requests
  ADD COLUMN IF NOT EXISTS assignment_id uuid REFERENCES public.assignments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_staffing_requests_assignment_id ON public.staffing_requests(assignment_id);
