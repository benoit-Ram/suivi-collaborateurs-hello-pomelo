/**
 * Récupère les objectifs de BU depuis les settings.
 *
 * Après la fusion BU/équipe, les objectifs sont indexés sous la clé
 * `team_objectifs_<bu_id>`. Les anciennes clés `team_objectifs_<nom_equipe>`
 * peuvent subsister pour compatibilité ; on accepte donc un id OU un libellé
 * en entrée. Chaque objectif est renvoyé avec un champ `bu` (libellé source).
 */
export function getBuObjectives(buKeys, settings, buIndex) {
  const out = [];
  (buKeys||[]).filter(Boolean).forEach(k => {
    const list = settings['team_objectifs_'+k] || [];
    const label = (buIndex && buIndex[k]?.nom) || k;
    list.forEach(o => {
      out.push({
        ...(typeof o==='string'?{titre:o,progression:0,dateDebut:'',dateFin:''}:o),
        bu: label,
      });
    });
  });
  return out;
}

// Alias historique conservé pour ne pas casser d'anciens imports.
export const getTeamObjectives = getBuObjectives;
