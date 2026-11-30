/** Récupère les objectifs d'équipe depuis les settings pour les équipes données */
export function getTeamObjectives(equipes, settings) {
  const teamObjs = [];
  (equipes||[]).forEach(eq => {
    (settings['team_objectifs_'+eq]||[]).forEach(o => {
      teamObjs.push({...(typeof o==='string'?{titre:o,progression:0,dateDebut:'',dateFin:''}:o), equipe:eq});
    });
  });
  return teamObjs;
}
