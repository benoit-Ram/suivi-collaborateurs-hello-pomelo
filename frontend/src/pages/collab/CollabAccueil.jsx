import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../../services/AuthContext';
import { useData } from '../../services/DataContext';
import { Avatar, Badge, ProgressBar, EmptyState, FadeIn, Skeleton, fmtDate, calculateSolde, getAbsenceDays, STATUS_LABELS, STATUS_COLORS } from '../../components/UI';
import { getBuObjectives } from './utils/questions';
import ObjCard from './components/ObjCard';
import CongesTab from './components/CongesTab';
import ManagementTab from './components/ManagementTab';
import MissionsTab from './components/MissionsTab';
import EvaluationsTab from './components/EvaluationsTab';
import FeuilleTempsTab from './components/FeuilleTempsTab';
import AccueilSummary from './components/AccueilSummary';
import MyBu from './MyBu';
import Rapport from '../admin/Rapport';

// ── MAIN COMPONENT ──

export default function CollabAccueil() {
  const { user: authUser, collabs: authCollabs, isAdmin } = useAuth();
  const { showToast } = useData();
  const [searchParams, setSearchParams] = useSearchParams();
  const impersonateId = isAdmin ? (searchParams.get('impersonate') || null) : null;
  const [collabs, setCollabs] = useState([]);
  const [absences, setAbsences] = useState([]);
  const [settings, setSettings] = useState({});
  const [selectedId, setSelectedId] = useState('');
  const validTabs = ['accueil', 'activite', 'missions', 'feuille-temps', 'evaluations', 'ma-bu', 'rapport', 'objectifs', 'conges', 'management'];
  // Alias de compatibilité : les anciens liens ?tab=missions/feuille-temps continuent
  // d'ouvrir le bon onglet (nouvel onglet fusionné "Mon activité" avec la bonne sous-vue).
  const tabAliases = { 'missions': { tab: 'activite', sub: 'missions' }, 'feuille-temps': { tab: 'activite', sub: 'temps' } };
  const rawTab = searchParams.get('tab');
  const alias = tabAliases[rawTab];
  const resolvedTab = alias ? alias.tab : (validTabs.includes(rawTab) ? rawTab : 'accueil');
  const initialTab = resolvedTab;
  const initialSub = alias ? alias.sub : (searchParams.get('sub') || 'missions');
  const [tab, setTab] = useState(initialTab);
  const [activiteSub, setActiviteSub] = useState(initialSub);
  // Sync tab → URL (sans toucher impersonate ni autres params)
  const changeTab = (next) => {
    setTab(next);
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp, { replace: true });
  };
  // Sync URL → tab quand l'utilisateur navigue (deep-link externe)
  useEffect(() => {
    const urlTab = searchParams.get('tab');
    const al = tabAliases[urlTab];
    if (al) {
      if (al.tab !== tab) setTab(al.tab);
      if (al.sub !== activiteSub) setActiviteSub(al.sub);
      return;
    }
    if (urlTab && validTabs.includes(urlTab) && urlTab !== tab) setTab(urlTab);
    const urlSub = searchParams.get('sub');
    if (urlSub && urlSub !== activiteSub) setActiviteSub(urlSub);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [hasScope, setHasScope] = useState(false);

  // Détecte si l'utilisateur (ou l'impersonné) a un scope rapport
  // (owner / responsable client / BU). Ma BU est toujours visible.
  useEffect(() => {
    api.getRapportScope(impersonateId).then(sc => setHasScope(!!sc && (sc.is_admin || (sc.mission_ids && sc.mission_ids.length > 0)))).catch(() => setHasScope(false));
  }, [impersonateId]);
  useEffect(() => {
    const goHome = () => changeTab('accueil');
    window.addEventListener('collab-go-home', goHome);
    return () => window.removeEventListener('collab-go-home', goHome);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [loading, setLoading] = useState(true);
  const [teamPendingAbs, setTeamPendingAbs] = useState([]);
  const [staffingGlobal, setStaffingGlobal] = useState(null);
  const [isReferent, setIsReferent] = useState(false);

  // Expose changeTab (qui sync aussi l'URL) pour la navigation depuis notifications/layout
  useEffect(() => { window.__collabSetTab = changeTab; return () => { delete window.__collabSetTab; }; });

  // Expose data for notification system in CollabLayout
  useEffect(() => {
    const c2 = collabs.find(x=>x.id===selectedId);
    if (!c2) return;
    const objs2 = c2.objectifs||[];
    window.__collabNotifData = { absences, objectifs: objs2, solde: c2.solde_conges||0, teamPendingAbs, collabId: c2.id };
    window.dispatchEvent(new Event('collab-data-update'));
    return () => { delete window.__collabNotifData; };
  }, [absences, collabs, selectedId, teamPendingAbs]);

  useEffect(() => {
    if (!authUser) return;

    // Load collabs + settings in parallel
    Promise.all([
      authCollabs?.length ? Promise.resolve(authCollabs) : api.getCollaborateurs(),
      api.getSettings()
    ]).then(([data, s]) => {
      const allCollabs = data || [];
      setCollabs(allCollabs);
      const sm = {}; (s||[]).forEach(r => { sm[r.key] = r.value; }); setSettings(sm);

      // Auto-select from URL param (admin impersonate — admin only)
      const params = new URLSearchParams(window.location.search);
      const impId = params.get('impersonate');
      if (impId && authUser?.isAdmin && allCollabs.find(c=>c.id===impId)) {
        setSelectedId(impId);
        loadAbsences(impId);
        loadTeamPendingAbs(impId, allCollabs);
      } else if (authUser?.collabId) {
        setSelectedId(authUser.collabId);
        loadAbsences(authUser.collabId);
        loadTeamPendingAbs(authUser.collabId, allCollabs);
      }
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [authUser]);

  // Staffing moyen annuel : parcourt chaque semaine depuis le 1er janv (ou date_entree) et calcule le taux effectif
  useEffect(() => {
    if (!selectedId) return;
    const collab = collabs.find(x => x.id === selectedId);
    if (!collab) return;
    if (!collab.missions_access) { setStaffingGlobal(null); return; }
    Promise.all([api.getMissions(), api.getAbsences({collaborateur_id:selectedId})]).then(([missions, abs]) => {
      const now = new Date();
      const janFirst = new Date(now.getFullYear(), 0, 1);
      const startDate = collab.date_entree && new Date(collab.date_entree) > janFirst ? new Date(collab.date_entree) : janFirst;
      const myAbs = (abs||[]).filter(a=>a.statut==='approuve');

      // Iterate week by week from startDate to now
      const cursor = new Date(startDate);
      cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7));
      let totalStaffedDays = 0;
      let totalAvailableDays = 0;

      while (cursor <= now) {
        const wn = Math.ceil(((cursor - new Date(cursor.getFullYear(), 0, 1)) / 86400000 + 1) / 7);
        const weekKey = `${cursor.getFullYear()}-W${String(wn).padStart(2, '0')}`;
        const weekStart = cursor.toISOString().split('T')[0];
        const weekEnd = new Date(cursor.getTime() + 4 * 86400000).toISOString().split('T')[0];

        const absDays = getAbsenceDays(selectedId, weekStart, weekEnd, myAbs);
        const availDays = Math.max(0, 5 - absDays);

        let weekStaffedDays = 0;
        (missions || []).forEach(m => {
          if (m.date_debut && m.date_debut > weekEnd) return;
          if (m.date_fin && m.date_fin < weekStart) return;
          (m.assignments || []).forEach(a => {
            if (a.collaborateur_id !== selectedId) return;
            if (a.statut && a.statut !== 'actif') return;
            if (a.date_debut && a.date_debut > weekEnd) return;
            if (a.date_fin && a.date_fin < weekStart) return;
            const ov = a.staffing_overrides || {};
            const taux = ov[weekKey] !== undefined ? ov[weekKey] : (a.taux_staffing || 0);
            weekStaffedDays += taux / 100 * 5;
          });
        });

        totalStaffedDays += Math.min(weekStaffedDays, availDays);
        totalAvailableDays += availDays;
        cursor.setDate(cursor.getDate() + 7);
      }

      setStaffingGlobal(totalAvailableDays > 0 ? Math.round(totalStaffedDays / totalAvailableDays * 100) : 0);
    }).catch(e => console.error('Staffing calc error:', e));
  }, [selectedId, collabs]);

  // Check if referent of any mission
  useEffect(() => {
    if (!selectedId) return;
    api.getMissions().then(m => setIsReferent((m||[]).some(mi => mi.responsable_id === selectedId))).catch(e => console.error('Referent check error:', e));
  }, [selectedId]);

  // "À faire aujourd'hui" : compte des évaluations à remplir
  const [todoEvalCount, setTodoEvalCount] = useState(0);
  useEffect(() => {
    if (!selectedId) return;
    const year = new Date().getFullYear();
    api.naptaListEvaluations({ evaluator_id: selectedId, year })
      .then(rows => setTodoEvalCount((rows || []).filter(e => !e.submitted_at && !e.comment && !e.rating_qualite).length))
      .catch(() => setTodoEvalCount(0));
  }, [selectedId]);

  // If the active tab was disabled by admin (or doesn't apply to this collab), reset to accueil.
  // Hook must be called unconditionally — kept BEFORE any early return.
  const _activeCollab = collabs.find(x => x.id === selectedId);
  const _hasMissionsAccess = _activeCollab?.missions_access === true;
  const _isManagerEarly = (collabs || []).some(m => m.manager_id === selectedId);
  useEffect(() => {
    if (!_activeCollab || tab === 'accueil') return;
    // Tabs toujours visibles : missions (Napta), feuille de temps, evaluations, objectifs, conges
    const visible = new Set(['missions', 'feuille-temps', 'evaluations', 'objectifs', 'conges']);
    if (_isManagerEarly) visible.add('management');
    // Ma BU est toujours visible pour tout collab.
    visible.add('ma-bu');
    if (hasScope) visible.add('rapport');
    if (!visible.has(tab)) setTab('accueil');
  }, [tab, _activeCollab, _hasMissionsAccess, _isManagerEarly, hasScope]);

  if (loading) return <div style={{maxWidth:600,margin:'40px auto'}}><Skeleton lines={5} /></div>;

  /** Charge les absences d'un collaborateur */
  async function loadAbsences(cid) {
    try {
      const data = await api.getAbsences({ collaborateur_id: cid });
      setAbsences(data || []);
    } catch(e) {
      console.error('Erreur chargement absences:', e);
      setAbsences([]);
    }
  }

  /** Charge les demandes de congés en attente des membres de l'équipe du manager */
  async function loadTeamPendingAbs(managerId, allCollabs) {
    const myTeam = (allCollabs||collabs).filter(m => m.manager_id === managerId);
    if (!myTeam.length) { setTeamPendingAbs([]); return; }
    try {
      const allAbs = await api.getAbsences();
      const teamIds = myTeam.map(m => m.id);
      setTeamPendingAbs((allAbs||[]).filter(a => teamIds.includes(a.collaborateur_id) && a.statut === 'en_attente'));
    } catch(e) {
      console.error('Erreur chargement congés BU:', e);
      setTeamPendingAbs([]);
    }
  }

  const c = collabs.find(x => x.id === selectedId);
  if (!c) return <div style={{textAlign:'center',padding:48,color:'var(--muted)'}}>Collaborateur non trouvé.</div>;

  const objs = c.objectifs||[];
  const enCours = objs.filter(o => o.statut==='en-cours');
  const atteints = objs.filter(o => o.statut==='atteint');
  const manager = c.manager_id ? collabs.find(x=>x.id===c.manager_id) : null;
  const managerName = manager ? `${manager.prenom} ${manager.nom}` : '—';
  const myTeam = collabs.filter(m => m.manager_id === c.id);
  const { solde } = calculateSolde(c, absences, settings);

  const pendingCount = teamPendingAbs.length;
  const isManager = myTeam.length > 0;

  const hasMissionsAccess = c.missions_access === true;

  // Ordre : flux naturel de la journée d'un collab.
  // Missions (ce que je fais) → Évaluations (feedback) → Objectifs (suivi perso)
  // → Congés (RH perso). Management en dernier pour managers.
  // Les objectifs sont visibles pour tous les collabs : l'admin les écrit,
  // chacun les consulte depuis son espace et peut proposer une progression.
  // Ordre : du "moi" (missions, temps, objectifs, congés, évaluations) vers
  // l'orga (BU, équipe, rapport). L'accueil ouvre la navigation.
  const tabs = [];
  tabs.push(['accueil', '🏠 Accueil']);
  tabs.push(['activite', '🚀 Mon activité']);
  tabs.push(['objectifs', isManager ? '🎯 Mes objectifs' : '🎯 Objectifs']);
  tabs.push(['conges', isManager ? '🏖️ Mes congés' : '🏖️ Congés']);
  tabs.push(['evaluations', '⭐ Mes évaluations']);
  // Sous-titre contextuel sous la tab bar pour dire ce que l'onglet permet.
  const tabSubtitles = {
    accueil: `Ta vue du jour : annonces, actions à faire, solde de congés, prochaines absences, objectifs clefs.`,
    activite: `Tes projets de la semaine et le temps passé dessus. Deux facettes de la même activité.`,
    missions: `Les projets sur lesquels tu es staffé·e cette année, importés depuis Napta.`,
    'feuille-temps': `Déclare le temps passé par jour et par mission. À remplir chaque fin de semaine.`,
    evaluations: `Donne ton feedback aux personnes avec qui tu as travaillé. Le périmètre est défini par la direction.`,
    'ma-bu': `Le staffing et la santé de ta Business Unit. Visible par tous les membres de la BU.`,
    rapport: `Analyse transverse de la rentabilité, du staffing et des marges sur ton périmètre.`,
    objectifs: isManager
      ? `Tes objectifs individuels + les objectifs de ta BU. Tu peux proposer une progression ; ton manager valide.`
      : `Tes objectifs individuels + les objectifs de ta BU. Tu peux proposer une progression ; ton manager valide.`,
    conges: `Solde, demandes en cours, historique. Dépose une demande, elle part en validation chez ton manager.`,
    management: `Les personnes que tu manages : valider leurs congés, suivre leurs objectifs, préparer les reviews. Un badge indique le nombre de demandes en attente.`,
  };
  // Ma BU est maintenant visible pour tout le monde : chacun doit pouvoir
  // consulter le staffing de sa BU, même sans en être le directeur.
  tabs.push(['ma-bu', '🏢 Ma BU']);
  if (isManager) tabs.push(['management', pendingCount > 0 ? `👔 Mon équipe (${pendingCount})` : '👔 Mon équipe']);
  if (hasScope) tabs.push(['rapport', '📊 Rapport']);
  // (tab-visibility effect lives at the top of the component, before early returns)

  return (
    <div>
      {/* Profile card */}

      <div style={{display:'flex',alignItems:'center',gap:14,marginBottom:16,background:'var(--bg-highlight)',borderRadius:16,padding:'clamp(14px, 3vw, 24px)',border:'1.5px solid var(--border-highlight)',flexWrap:'wrap'}}>
        <div onClick={() => changeTab('accueil')} style={{cursor:'pointer'}} title="Revenir à l'accueil">
          <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={64} />
        </div>
        <div style={{flex:1,minWidth:0}}>
          <div onClick={() => changeTab('accueil')} style={{fontSize:'1.2rem',fontWeight:700,color:'var(--navy)',cursor:'pointer'}} title="Revenir à l'accueil">{c.prenom} {c.nom}</div>
          <div style={{fontSize:'0.85rem',color:'var(--muted)',marginTop:2}}>{c.poste}</div>
          {/* Status chips : état RH condensé, chaque chip cliquable vers l'onglet utile */}
          <CollabStatusChip
            c={c}
            solde={solde}
            staffingGlobal={staffingGlobal}
            isManager={isManager}
            pendingCount={pendingCount}
            onGoActivite={() => changeTab('activite')}
            onGoConges={() => changeTab('conges')}
            onGoEquipe={() => changeTab('management')}
          />
          {/* Compétences self-tag */}
          <div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:8}}>
            {(c.competences||[]).map(comp => (
              <span key={comp} style={{display:'inline-flex',alignItems:'center',gap:4,padding:'3px 8px',borderRadius:6,fontSize:'0.68rem',fontWeight:700,background:'var(--bg-info)',color:'var(--text-info)'}}>
                {comp}
                <button onClick={async()=>{
                  const next = (c.competences||[]).filter(x=>x!==comp);
                  try { await api.updateCollaborateur(c.id,{competences:next}); const data=await api.getCollaborateurs(); setCollabs(data||[]); } catch(e) { showToast('Erreur : '+e.message); }
                }} style={{background:'none',border:'none',cursor:'pointer',color:'var(--text-info)',fontSize:'0.7rem',padding:0,lineHeight:1}}>×</button>
              </span>
            ))}
            {(()=>{
              const available = (settings.competences_list||[]).filter(comp => !(c.competences||[]).includes(comp));
              if (available.length === 0) return null;
              return <select onChange={async(e)=>{
                const val = e.target.value; if (!val) return;
                const next = [...(c.competences||[]), val];
                try { await api.updateCollaborateur(c.id,{competences:next}); const data=await api.getCollaborateurs(); setCollabs(data||[]); } catch(err) { showToast('Erreur : '+err.message); }
                e.target.value = '';
              }} style={{padding:'2px 6px',borderRadius:6,fontSize:'0.68rem',border:'1px dashed var(--lavender)',background:'transparent',color:'var(--muted)',cursor:'pointer'}}>
                <option value="">+ Compétence</option>
                {available.sort().map(comp => <option key={comp} value={comp}>{comp}</option>)}
              </select>;
            })()}
          </div>
        </div>
      </div>

      <div className="tabs-scroll" style={{display:'flex',gap:6,marginBottom:10,background:'var(--offwhite)',padding:6,borderRadius:12,overflowX:'auto',WebkitOverflowScrolling:'touch'}}>
        {tabs.map(([k,l]) => (
          <button key={k} onClick={()=>{changeTab(k); if(k==='conges') loadAbsences(selectedId);}} style={{position:'relative',flex:'1 0 auto',padding:'10px 14px',borderRadius:10,border:'none',fontFamily:'inherit',fontSize:'0.78rem',fontWeight:700,cursor:'pointer',whiteSpace:'nowrap',background:tab===k?'var(--pink)':'transparent',color:tab===k?'white':'var(--muted)',border:tab===k?'none':'1.5px solid var(--lavender)',boxShadow:tab===k?'0 4px 14px rgba(255,50,133,0.3)':'none'}}>
            {l}
            {k==='missions' && <span style={{marginLeft:4,padding:'1px 5px',borderRadius:4,fontSize:'0.55rem',fontWeight:800,background:'#FDE68A',color:'#92400E',verticalAlign:'middle'}}>bêta</span>}
            {k==='management' && pendingCount > 0 && <span style={{position:'absolute',top:-4,right:-4,background:'var(--orange)',color:'white',borderRadius:'50%',width:20,height:20,display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:'0.65rem',fontWeight:800,boxShadow:'0 2px 6px rgba(249,115,22,0.4)'}}>{pendingCount}</span>}
          </button>
        ))}
      </div>

      {tabSubtitles[tab] && (
        <div style={{ fontSize: '0.78rem', color: 'var(--muted)', margin: '0 2px 14px 2px', lineHeight: 1.5 }}>
          {tabSubtitles[tab]}
        </div>
      )}

      {/* ACCUEIL */}
      {tab==='accueil' && <FadeIn><div>
        {/* Annonces ciblées (settings.announcements), filtrées par audience et période */}
        <CollabAnnouncements announcements={settings.announcements} collab={c} legacyMessage={settings.accueil_message} />


        <h3 style={{fontSize:'1.1rem',fontWeight:700,color:'var(--navy)',marginBottom:16}}>Bonjour {c.prenom} 👋</h3>

        {/* À FAIRE — bloc agrégé des actions du jour */}
        {(todoEvalCount > 0 || pendingCount > 0) && (
          <div className="card" style={{marginBottom:20, padding:'16px 18px', borderLeft:'4px solid var(--pink)'}}>
            <div style={{fontSize:'0.72rem',fontWeight:700,textTransform:'uppercase',color:'var(--pink)',marginBottom:10,letterSpacing:'0.06em'}}>À faire aujourd'hui</div>
            <div style={{display:'flex',flexDirection:'column',gap:8}}>
              {todoEvalCount > 0 && (
                <button
                  onClick={()=>changeTab('evaluations')}
                  style={{display:'flex',alignItems:'center',gap:12,padding:'10px 14px',background:'var(--bg-info)',borderRadius:10,cursor:'pointer',border:'none',textAlign:'left',fontFamily:'inherit',width:'100%'}}>
                  <span style={{fontSize:'1.2rem'}}>⭐</span>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:700,color:'var(--text-info)',fontSize:'0.88rem'}}>{todoEvalCount} évaluation{todoEvalCount>1?'s':''} à remplir</div>
                    <div style={{fontSize:'0.72rem',color:'var(--text-info)',opacity:0.75}}>Note les collaborateurs avec qui tu as travaillé cette année.</div>
                  </div>
                  <span style={{fontWeight:700,color:'var(--text-info)',fontSize:'0.82rem'}}>Commencer →</span>
                </button>
              )}
              {pendingCount > 0 && (
                <button
                  onClick={()=>changeTab('management')}
                  style={{display:'flex',alignItems:'center',gap:12,padding:'10px 14px',background:'var(--bg-warning)',borderRadius:10,cursor:'pointer',border:'none',textAlign:'left',fontFamily:'inherit',width:'100%'}}>
                  <span style={{fontSize:'1.2rem'}}>🔔</span>
                  <div style={{flex:1}}>
                    <div style={{fontWeight:700,color:'var(--text-warning)',fontSize:'0.88rem'}}>{pendingCount} demande{pendingCount>1?'s':''} de congés en attente</div>
                    <div style={{fontSize:'0.72rem',color:'var(--text-warning)',opacity:0.8}}>
                      {teamPendingAbs.slice(0,3).map(a => {
                        const m = collabs.find(x=>x.id===a.collaborateur_id);
                        return m ? `${m.prenom} ${m.nom}` : '';
                      }).filter(Boolean).join(', ')}{pendingCount > 3 ? ` et ${pendingCount-3} autre${pendingCount-3>1?'s':''}` : ''}
                    </div>
                  </div>
                  <span style={{fontWeight:700,color:'var(--text-warning)',fontSize:'0.82rem'}}>Valider →</span>
                </button>
              )}
            </div>
          </div>
        )}
        {/* Résumé missions Napta — stats YTD + missions de la semaine */}
        <AccueilSummary collabId={c.id} />

        <div className="mobile-grid-2" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))',gap:10,marginBottom:24}}>
          <div className="card" style={{textAlign:'center',padding:14}}><div style={{fontSize:'clamp(1.2rem,4vw,1.6rem)',fontWeight:700,color:'var(--pink)'}}>{enCours.length}</div><div style={{fontSize:'0.68rem',fontWeight:700,textTransform:'uppercase',color:'var(--muted)',marginTop:4}}>Obj. en cours</div></div>
          <div className="card" style={{textAlign:'center',padding:14}}><div style={{fontSize:'clamp(1.2rem,4vw,1.6rem)',fontWeight:700,color:'var(--green)'}}>{atteints.length}</div><div style={{fontSize:'0.68rem',fontWeight:700,textTransform:'uppercase',color:'var(--muted)',marginTop:4}}>Obj. atteints</div></div>
          <div className="card" style={{textAlign:'center',padding:14}}><div style={{fontSize:'clamp(1.2rem,4vw,1.6rem)',fontWeight:700,color:'var(--navy)'}}>{solde.toFixed(2)}j</div><div style={{fontSize:'0.68rem',fontWeight:700,textTransform:'uppercase',color:'var(--muted)',marginTop:4}}>Congés</div></div>
        </div>
        <div className="card">
          {/* Team objectives */}
          {(() => {
            const tObjs = c.bu_id ? getBuObjectives([c.bu_id], settings) : [];
            return tObjs.length > 0 && <>
              <div className="section-title" style={{marginTop:0}}>👥 Objectifs de BU</div>
              {tObjs.map((o,i) => <div key={i} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 0',borderBottom:'1px solid var(--lavender)'}}><div style={{flex:1,fontWeight:600,color:'var(--navy)',fontSize:'0.88rem'}}>{o.titre}</div><Badge type="blue">BU</Badge><span style={{fontWeight:700,fontSize:'0.82rem',color:'var(--blue)'}}>{o.progression||0}%</span></div>)}
            </>;
          })()}
          {/* Individual objectives */}
          {enCours.length > 0 && <>
            <div className="section-title" style={{marginTop: 12}}>🎯 Objectifs individuels</div>
            {enCours.slice(0,3).map(o => <div key={o.id} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 0',borderBottom:'1px solid var(--lavender)'}}><div style={{flex:1,fontWeight:600,color:'var(--navy)',fontSize:'0.88rem'}}>{o.titre}</div><span style={{fontWeight:700,fontSize:'0.82rem',color:'var(--pink)'}}>{o.progression||0}%</span></div>)}
          </>}
        </div>
      </div></FadeIn>}

      {/* OBJECTIFS */}
      {tab==='objectifs' && <FadeIn><div>
        {/* Team objectives */}
        {(() => {
          const teamObjs = c.bu_id ? getBuObjectives([c.bu_id], settings) : [];
          return teamObjs.length > 0 && <>
            <div className="section-title">Objectifs de BU</div>
            {teamObjs.map((o,i) => (
              <div key={i} className="card" style={{marginBottom:8,padding:14,borderLeft:'4px solid var(--blue)'}}>
                <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:6}}>
                  <span style={{fontWeight:700,color:'var(--navy)',flex:1}}>{o.titre}</span>
                  <Badge type="blue">BU</Badge>
                </div>
                <div style={{marginBottom:4}}>
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:'0.7rem',fontWeight:700,color:'var(--muted)',marginBottom:4}}><span>Progression</span><span>{o.progression||0}%</span></div>
                  <ProgressBar value={o.progression||0} color="linear-gradient(90deg, var(--skyblue), var(--blue))" />
                </div>
                {(o.dateDebut||o.dateFin) && <div style={{fontSize:'0.72rem',color:'var(--muted)'}}>📅 {fmtDate(o.dateDebut)} → {fmtDate(o.dateFin)}</div>}
              </div>
            ))}
          </>;
        })()}

        {/* Individual objectives */}
        {enCours.length > 0 && <><div className="section-title">Objectifs individuels en cours ({enCours.length})</div>{enCours.map((o,i)=><ObjCard key={o.id} o={o} i={i} collabId={c.id} managerId={c.manager_id} />)}</>}
        {atteints.length > 0 && <><div className="section-title" style={{marginTop:24}}>✅ Atteints ({atteints.length})</div>{atteints.map((o,i)=><ObjCard key={o.id} o={o} i={i} collabId={c.id} managerId={c.manager_id} />)}</>}
        {objs.length===0 && (!c.bu_id || getBuObjectives([c.bu_id], settings).length===0) && (
          <div className="card" style={{ padding: 24, textAlign: 'center' }}>
            <div style={{ fontSize: '2rem', marginBottom: 8 }}>🎯</div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)', marginBottom: 6 }}>Aucun objectif pour le moment</div>
            <div style={{ fontSize: '0.82rem', color: 'var(--muted)', maxWidth: 420, margin: '0 auto' }}>
              Tes objectifs individuels sont fixés avec ton manager lors des points réguliers. Tu pourras y proposer tes progressions, qui seront validées par lui.
            </div>
          </div>
        )}
      </div></FadeIn>}

      {/* ACTIVITÉ (fusion missions + feuille de temps avec sous-tabs) */}
      {tab==='activite' && <FadeIn><div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 14, padding: 4, background: 'var(--offwhite)', borderRadius: 10, maxWidth: 420 }}>
          {[['missions', '🚀 Mes missions'], ['temps', '⏱️ Feuille de temps']].map(([k, l]) => (
            <button key={k}
              onClick={() => {
                setActiviteSub(k);
                const sp = new URLSearchParams(searchParams);
                sp.set('tab', 'activite'); sp.set('sub', k);
                setSearchParams(sp, { replace: true });
              }}
              style={{
                flex: 1, padding: '8px 14px', borderRadius: 7, border: 'none', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 700,
                background: activiteSub === k ? 'var(--pink)' : 'transparent',
                color: activiteSub === k ? 'white' : 'var(--navy)',
              }}>
              {l}
            </button>
          ))}
        </div>
        {activiteSub === 'missions' && <MissionsTab collabId={c.id} isResponsable={false} collabs={collabs} />}
        {activiteSub === 'temps' && <FeuilleTempsTab currentCollab={c} />}
      </div></FadeIn>}

      {/* Anciens onglets séparés — accessibles via deep-link direct pour compat */}
      {tab==='missions' && <FadeIn><MissionsTab collabId={c.id} isResponsable={false} collabs={collabs} /></FadeIn>}
      {tab==='feuille-temps' && <FadeIn><FeuilleTempsTab currentCollab={c} /></FadeIn>}

      {/* ÉVALUATIONS (Phase 2) */}
      {tab==='evaluations' && <FadeIn><EvaluationsTab currentCollab={c} collabs={collabs} /></FadeIn>}

      {/* CONGÉS */}
      {tab==='conges' && <FadeIn><CongesTab c={c} absences={absences} solde={solde} settings={settings} onReload={() => loadAbsences(c.id)} api={api} /></FadeIn>}

      {/* MANAGEMENT */}
      {tab==='management' && <FadeIn><ManagementTab manager={c} team={myTeam} collabs={collabs} settings={settings} teamPendingAbs={teamPendingAbs} onAbsenceUpdate={()=>loadTeamPendingAbs(c.id)} /></FadeIn>}

      {/* MA BU — réservé aux directeurs de BU. La page MyBu lit elle-même l'impersonate dans les query params. */}
      {tab==='ma-bu' && <FadeIn><div style={{margin:'0 -12px'}}><MyBu /></div></FadeIn>}

      {/* RAPPORT — staffing et CA des projets scopés (owner, co-owner, directeur BU, responsable client). */}
      {tab==='rapport' && <FadeIn><div style={{margin:'0 -12px'}}><Rapport /></div></FadeIn>}
    </div>
  );
}


// ── ANNONCES COLLAB ──
// Affiche les annonces de settings.announcements qui ciblent ce collab et sont actives.
// `legacyMessage` (settings.accueil_message) assure la rétro-compat tant que des admins ne sont pas passés à la nouvelle rubrique.
const TONE_STYLES = {
  info:    { bg: 'var(--bg-info)',    text: 'var(--text-info)',    icon: '📣' },
  success: { bg: 'var(--bg-success)', text: 'var(--text-success)', icon: '🎉' },
  warning: { bg: 'var(--bg-warning)', text: 'var(--text-warning)', icon: '⚠️' },
  danger:  { bg: 'var(--bg-danger)',  text: 'var(--text-danger)',  icon: '🚨' },
};

function announcementMatches(ann, collab) {
  const t = new Date().toISOString().slice(0,10);
  if (ann.date_debut && t < ann.date_debut) return false;
  if (ann.date_fin && t > ann.date_fin) return false;
  const a = ann.audience || { type: 'all' };
  if (a.type === 'all') return true;
  if (a.type === 'bu') return (a.bu_ids || []).includes(collab?.bu_id);
  if (a.type === 'collabs') return (a.collab_ids || []).includes(collab?.id);
  return false;
}

function CollabAnnouncements({ announcements, collab, legacyMessage }) {
  const list = Array.isArray(announcements) ? announcements.filter(a => announcementMatches(a, collab)) : [];
  const legacy = (!list.length && legacyMessage && String(legacyMessage).trim())
    ? [{ id: 'legacy', contenu: legacyMessage, ton: 'info' }]
    : [];
  const all = [...list, ...legacy];
  if (!all.length) return null;
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12, marginBottom:20 }}>
      {all.map(ann => {
        const tone = TONE_STYLES[ann.ton] || TONE_STYLES.info;
        return (
          <div key={ann.id} className="card" style={{ padding:'14px 18px', background: tone.bg, color: tone.text, borderLeft:`4px solid ${tone.text}` }}>
            <div style={{ fontSize:'0.72rem', fontWeight:700, textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:6, opacity:0.8 }}>
              {tone.icon} {ann.titre || 'Annonce'}
            </div>
            <div style={{ fontSize:'0.9rem', whiteSpace:'pre-wrap', lineHeight:1.5 }}>{ann.contenu}</div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Status-chip en tête de portail : condense l'état RH du collab connecté.
 * Chaque chip cliquable renvoie vers l'onglet correspondant, pour éviter
 * à l'utilisateur de chercher où regarder.
 */
function CollabStatusChip({ c, solde, staffingGlobal, isManager, pendingCount, onGoActivite, onGoConges, onGoEquipe }) {
  const today = new Date();
  const peDate = c.date_fin_essai ? new Date(c.date_fin_essai) : null;
  const peDaysLeft = peDate ? Math.round((peDate - today) / 86400000) : null;
  const pePending = peDaysLeft != null && peDaysLeft >= 0 && peDaysLeft <= 90;

  const staffColor = staffingGlobal == null ? 'var(--muted)'
    : staffingGlobal > 100 ? 'var(--text-danger)'
    : staffingGlobal >= 80 ? 'var(--text-success)'
    : staffingGlobal >= 40 ? 'var(--navy)'
    : 'var(--text-warning)';

  const chipStyle = (bg, color, clickable) => ({
    padding: '3px 8px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 700,
    background: bg, color,
    border: 'none', fontFamily: 'inherit',
    cursor: clickable ? 'pointer' : 'default',
  });

  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
      <span style={chipStyle('var(--bg-success)', 'var(--text-success)', false)}>● Actif</span>
      {pePending && (
        <span style={chipStyle('var(--bg-warning)', 'var(--text-warning)', false)} title={`Fin de période d'essai dans ${peDaysLeft}j`}>
          ⏰ PE → {fmtDate(c.date_fin_essai)}
        </span>
      )}
      {staffingGlobal != null && (
        <button type="button" onClick={onGoActivite} style={chipStyle('var(--offwhite)', staffColor, true)} title="Voir mes missions et ma feuille de temps">
          🚀 {staffingGlobal}% staffé cette année
        </button>
      )}
      <button type="button" onClick={onGoConges} style={chipStyle('var(--offwhite)', 'var(--navy)', true)} title="Voir mes congés">
        🏖️ Solde {solde}j
      </button>
      {isManager && pendingCount > 0 && (
        <button type="button" onClick={onGoEquipe} style={chipStyle('var(--bg-warning)', 'var(--text-warning)', true)} title="Demandes de congé en attente dans mon équipe">
          ⏳ {pendingCount} à valider
        </button>
      )}
    </div>
  );
}
