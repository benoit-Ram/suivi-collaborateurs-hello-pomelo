import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, Avatar, Badge, StatCard, EmptyState, Modal, fmtDate } from '../../components/UI';
import { api } from '../../services/api';
import { useAuth } from '../../services/AuthContext';
import { useData } from '../../services/DataContext';
import StaffingModifyModal from '../../components/StaffingModifyModal';

/**
 * Onglet "Ma BU" accessible à tout collaborateur rattaché à une BU.
 * Vue unique simplifiée :
 *   - KPI compacts
 *   - Granularité : semaine / mois / trimestre / année
 *   - Vue par projet (regroupée par client) ou par collaborateur
 *   - Drilldown : client → projets → modal équipe + staffing individuel
 *   - Switch Jours ⇄ % (localStorage hp_staffing_unit)
 *   - Finances (CA, TJM, budget) et bouton "Modifier staffing" réservés au
 *     directeur de la BU.
 */
export default function MyBu() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAdmin, user } = useAuth();
  const { showToast } = useData();
  const impersonateId = isAdmin ? searchParams.get('impersonate') : null;
  const [data, setData] = useState(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [modifyMission, setModifyMission] = useState(null);
  const [allCollabs, setAllCollabs] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [showMyReq, setShowMyReq] = useState(false);
  const [myReqReload, setMyReqReload] = useState(0);
  const demandeurId = impersonateId || user?.sub || null;

  useEffect(() => {
    setLoading(true);
    setNotFound(false);
    api.getMyBu(year, impersonateId)
      .then(d => { if (d) setData(d); else setNotFound(true); })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [year, impersonateId]);

  useEffect(() => {
    api.getCollaborateurs().then(setAllCollabs).catch(() => setAllCollabs([]));
  }, []);

  useEffect(() => {
    if (!demandeurId) return;
    api.getStaffingRequests({ demandeur_id: demandeurId })
      .then(rows => setMyRequests(rows || []))
      .catch(() => setMyRequests([]));
  }, [demandeurId, myReqReload]);

  const pendingReq = myRequests.filter(r => r.statut === 'en_attente').length;

  const openModify = async (projetId) => {
    try {
      const mission = await api.getMission(projetId);
      setModifyMission(mission);
    } catch (e) {
      showToast('Erreur : ' + (e?.message || 'Impossible de charger la mission'));
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: 24 }}>
        <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Chargement…</div>
      </div>
    );
  }
  if (notFound || !data) {
    return (
      <div style={{ maxWidth: 900, margin: '0 auto', padding: 24 }}>
        <EmptyState
          icon="🏢"
          text="Tu n'es rattaché à aucune Business Unit. Demande à l'admin de te rattacher à une BU pour voir cet onglet."
        />
      </div>
    );
  }

  const { bu, team, projets, kpi, is_director: isDirector } = data;
  const years = [2024, 2025, 2026, 2027];

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: 24, paddingBottom: 48 }}>
      <PageHeader
        title={bu.nom}
        subtitle={isDirector ? `Direction de BU · ${bu.directeur_nom}` : `Business Unit · Directeur : ${bu.directeur_nom}`}
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              onClick={() => setShowMyReq(true)}
              className="btn btn-ghost btn-sm"
              style={{ position: 'relative', fontSize: '0.78rem' }}
              title="Voir mes demandes de staffing et leur statut"
            >
              📥 Mes demandes
              {pendingReq > 0 && (
                <span style={{
                  marginLeft: 6, minWidth: 18, padding: '1px 6px', borderRadius: 99,
                  background: 'var(--orange, #F59E0B)', color: 'white',
                  fontSize: '0.64rem', fontWeight: 800,
                }}>{pendingReq}</span>
              )}
            </button>
            <select value={year} onChange={e => setYear(Number(e.target.value))}
              style={{ padding: '7px 12px', border: '1.5px solid var(--grey-200)', borderRadius: 8, background: 'var(--white)', color: 'var(--blue-900)', fontFamily: "'Fustat', sans-serif", fontSize: '0.88rem' }}>
              {years.map(y => <option key={y} value={y}>Année {y}</option>)}
            </select>
          </div>
        }
      />

      {/* KPI compacts */}
      <div className="mobile-grid-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 24 }}>
        <StatCard value={kpi.effectif} label="Effectif" color="pink-500" />
        <StatCard value={kpi.projets_actifs} label="Projets actifs" color="pink-500" />
        <StatCard value={`${kpi.jours_prevus.toLocaleString('fr-FR')}j`} label={`Jours prévus ${kpi.year}`} color="pink-500" />
        {isDirector && <StatCard value={`${(kpi.ca_total/1000).toFixed(0)}k€`} label="CA piloté" color="pink-500" />}
      </div>

      {!isDirector && (
        <div style={{ padding: '10px 14px', background: 'var(--grey-50)', color: 'var(--muted)', borderRadius: 10, marginBottom: 16, fontSize: '0.76rem' }}>
          🔒 Les données financières (TJM, budget, CA) sont réservées au directeur de la BU.
        </div>
      )}

      {/* Tableau principal — drilldown + granularité + vue */}
      <BuStaffingTable
        bu={bu}
        team={team}
        allCollabs={allCollabs}
        projets={projets}
        year={year}
        isDirector={isDirector}
        onModify={openModify}
      />

      <StaffingModifyModal
        open={!!modifyMission}
        onClose={() => setModifyMission(null)}
        mission={modifyMission}
        collabs={allCollabs}
        demandeurId={demandeurId}
        onSubmitted={() => { setMyReqReload(n => n + 1); showToast('Demande envoyée à l\'admin'); }}
      />

      {showMyReq && (
        <MyRequestsModal
          requests={myRequests}
          onClose={() => setShowMyReq(false)}
          onReload={() => setMyReqReload(n => n + 1)}
        />
      )}
    </div>
  );
}

// ─── CALCULS PÉRIODES ─────────────────────────────────────────────────

const GRAN_OPTIONS = [
  { key: 'jour', label: 'Jour' },
  { key: 'semaine', label: 'Semaine' },
  { key: 'mois', label: 'Mois' },
  { key: 'trimestre', label: 'Trimestre' },
  { key: 'annee', label: 'Année' },
];

/** Lundi de la semaine qui contient `date` (ou aujourd'hui). */
function mondayOf(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1 - day);
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** `YYYY-MM-DD` pour la granularité journalière. */
function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 1er du mois contenant `date`. */
function firstOfMonth(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Jeudi de la semaine ISO d'une date (ISO 8601 : semaine = jeudi inclus). */
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return { year: d.getUTCFullYear(), week: weekNum };
}

/** Liste exhaustive des périodes pour la granularité et l'année. */
function periodsFor(gran, year, dayAnchor) {
  if (gran === 'jour') {
    // Tous les jours ouvrés du mois ancré
    const anchor = dayAnchor || firstOfMonth(new Date());
    const yr = anchor.getFullYear();
    const mo = anchor.getMonth();
    const last = new Date(yr, mo + 1, 0).getDate();
    const out = [];
    for (let day = 1; day <= last; day++) {
      const d = new Date(yr, mo, day);
      const g = d.getDay();
      if (g === 0 || g === 6) continue;
      const key = dayKey(d);
      const label = `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}`;
      const sub = d.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
      out.push({ key, label, sub });
    }
    return out;
  }
  if (gran === 'annee') return [{ key: String(year), label: String(year) }];
  if (gran === 'trimestre') return ['T1','T2','T3','T4'].map(t => ({ key: t, label: t }));
  if (gran === 'mois') {
    return Array.from({ length: 12 }, (_, i) => {
      const k = `${year}-${String(i+1).padStart(2,'0')}`;
      const label = new Date(year, i, 1).toLocaleDateString('fr-FR', { month: 'short' });
      return { key: k, label };
    });
  }
  // semaine : 52 ou 53
  const last = new Date(year, 11, 28);
  const weeks = isoWeek(last).week;
  return Array.from({ length: weeks }, (_, i) => {
    const w = i + 1;
    return { key: `${year}-W${String(w).padStart(2,'0')}`, label: `W${String(w).padStart(2,'0')}` };
  });
}

/** Clé de période pour une date, selon granularité. Null si hors fenêtre. */
function periodKeyFor(gran, date, year) {
  if (gran === 'jour') return dayKey(date);
  if (date.getFullYear() !== year) return null;
  if (gran === 'annee') return String(year);
  if (gran === 'trimestre') return `T${Math.floor(date.getMonth() / 3) + 1}`;
  if (gran === 'mois') return `${year}-${String(date.getMonth()+1).padStart(2,'0')}`;
  const { year: wy, week } = isoWeek(date);
  if (wy !== year) return null;
  return `${year}-W${String(week).padStart(2,'0')}`;
}

/** Jours ouvrés d'une période (pour calculer le %). */
function workDaysInPeriod(gran, periodKey, year) {
  if (gran === 'jour') return 1;
  let from, to;
  if (gran === 'annee') { from = new Date(year, 0, 1); to = new Date(year, 11, 31); }
  else if (gran === 'trimestre') {
    const q = Number(periodKey.slice(1)) - 1;
    from = new Date(year, q*3, 1);
    to = new Date(year, q*3+3, 0);
  } else if (gran === 'mois') {
    const [, m] = periodKey.split('-').map(Number);
    from = new Date(year, m-1, 1);
    to = new Date(year, m, 0);
  } else {
    // semaine ISO : lundi → dimanche
    const w = Number(periodKey.split('-W')[1]);
    const jan4 = new Date(year, 0, 4);
    const jan4Day = (jan4.getDay() + 6) % 7;
    const mondayW1 = new Date(year, 0, 4 - jan4Day);
    from = new Date(mondayW1); from.setDate(from.getDate() + (w-1)*7);
    to = new Date(from); to.setDate(to.getDate() + 6);
  }
  let c = 0;
  for (let d = new Date(from); d <= to; d.setDate(d.getDate()+1)) {
    const g = d.getDay(); if (g !== 0 && g !== 6) c++;
  }
  return c;
}

/** Pour un intervalle [dateDebut..dateFin], pour chaque période retourne le nb de jours ouvrés chevauchés. */
function overlapByPeriod(dateDebut, dateFin, year, gran) {
  const out = {};
  const yStart = new Date(year, 0, 1);
  const yEnd = new Date(year, 11, 31);
  const start = dateDebut ? new Date(dateDebut) : yStart;
  const end = dateFin ? new Date(dateFin) : yEnd;
  const effStart = start > yStart ? start : yStart;
  const effEnd = end < yEnd ? end : yEnd;
  if (effStart > effEnd) return out;
  for (let d = new Date(effStart); d <= effEnd; d.setDate(d.getDate()+1)) {
    const g = d.getDay(); if (g === 0 || g === 6) continue;
    const k = periodKeyFor(gran, d, year);
    if (!k) continue;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

// ─── TABLEAU PRINCIPAL ────────────────────────────────────────────────

function BuStaffingTable({ bu, team, allCollabs = [], projets, year, isDirector, onModify }) {
  const [assignments, setAssignments] = useState([]);
  const [synth, setSynth] = useState([]);
  const [absences, setAbsences] = useState([]);
  const [internCatId, setInternCatId] = useState(null);
  const [gran, setGran] = useState('jour');
  const [dayAnchor, setDayAnchor] = useState(() => firstOfMonth(new Date()));
  const [viewMode, setViewMode] = useState('projet'); // 'projet' | 'collab'
  const [unit, setUnit] = useState(() => {
    try { return localStorage.getItem('hp_staffing_unit') === 'pct' ? 'pct' : 'jours'; } catch { return 'jours'; }
  });
  const toggleUnit = () => {
    const next = unit === 'jours' ? 'pct' : 'jours';
    setUnit(next);
    try { localStorage.setItem('hp_staffing_unit', next); } catch { /* ignore */ }
  };
  const [expandedClient, setExpandedClient] = useState(null); // nom client
  const [detailProject, setDetailProject] = useState(null); // {id,nom,client}
  const [detailCollab, setDetailCollab] = useState(null); // collab object

  useEffect(() => {
    Promise.all([
      api.getAssignments().catch(() => []),
      api.naptaSyntheticAssignments(year).catch(() => []),
      api.listCategories().catch(() => []),
      api.getAbsences({ statut: 'approuvee' }).catch(() => []),
    ]).then(([a, s, cats, abs]) => {
      setAssignments(a || []);
      setSynth(s || []);
      setAbsences(abs || []);
      const inter = (cats || []).find(c => c.nom === 'Projet interne');
      setInternCatId(inter ? inter.id : null);
    });
  }, [year]);

  const periods = useMemo(() => periodsFor(gran, year, dayAnchor), [gran, year, dayAnchor]);
  const billableProjets = useMemo(
    () => (projets || []).filter(p => !internCatId || p.category_id !== internCatId),
    [projets, internCatId],
  );
  const missionIds = useMemo(() => new Set(billableProjets.map(p => p.id)), [billableProjets]);
  const teamIds = useMemo(() => new Set((team || []).map(c => c.id)), [team]);

  // Agrégations : {projectId: {collabId: {periodKey: jours}}}
  const agg = useMemo(() => {
    const out = { byProject: {}, byCollab: {} };
    const addByProject = (pid, cid, k, j) => {
      if (!out.byProject[pid]) out.byProject[pid] = {};
      if (!out.byProject[pid][cid]) out.byProject[pid][cid] = {};
      out.byProject[pid][cid][k] = (out.byProject[pid][cid][k] || 0) + j;
    };
    const addByCollab = (cid, k, j) => {
      if (!out.byCollab[cid]) out.byCollab[cid] = {};
      out.byCollab[cid][k] = (out.byCollab[cid][k] || 0) + j;
    };
    // Assignments natifs
    (assignments || []).forEach(a => {
      if (!missionIds.has(a.mission_id)) return;
      if (!teamIds.has(a.collaborateur_id)) return;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        const j = wd * dayFrac;
        addByProject(a.mission_id, a.collaborateur_id, k, j);
        addByCollab(a.collaborateur_id, k, j);
      });
    });
    // Congés approuvés — pseudo-projet 'conges' (compte dans l'occupation)
    (absences || []).forEach(abs => {
      if (!teamIds.has(abs.collaborateur_id)) return;
      if (abs.statut && abs.statut !== 'approuvee') return;
      const overlap = overlapByPeriod(abs.date_debut, abs.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        addByProject('conges', abs.collaborateur_id, k, wd);
        addByCollab(abs.collaborateur_id, k, wd);
      });
    });
    // Napta synthétique : matché par bu_nom OU bu_id, projet par nom (pas d'id natif)
    (synth || []).forEach(a => {
      if (!teamIds.has(a.collaborateur_id)) return;
      const mission = a.mission;
      const matchBu = mission && (mission.bu_id === bu.id || (mission.bu_nom || '').toLowerCase() === (bu.nom || '').toLowerCase());
      if (!matchBu) return;
      // On tente de rattacher au projet natif par nom
      const natif = billableProjets.find(p => (p.nom || '').toLowerCase() === (mission.nom || '').toLowerCase());
      const pid = natif ? natif.id : `napta:${mission.nom}`;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        const j = wd * dayFrac;
        addByProject(pid, a.collaborateur_id, k, j);
        addByCollab(a.collaborateur_id, k, j);
      });
    });
    return out;
  }, [assignments, synth, absences, missionIds, teamIds, gran, year, bu, billableProjets]);

  // Totaux par projet et par période
  const projectTotals = useMemo(() => {
    const out = {};
    Object.entries(agg.byProject).forEach(([pid, byCollab]) => {
      out[pid] = {};
      Object.values(byCollab).forEach(periodMap => {
        Object.entries(periodMap).forEach(([k, j]) => {
          out[pid][k] = (out[pid][k] || 0) + j;
        });
      });
    });
    return out;
  }, [agg]);

  // Regroupement par client
  const clientGroups = useMemo(() => {
    const groups = new Map();
    billableProjets.forEach(p => {
      const client = p.client || '(sans client)';
      if (!groups.has(client)) groups.set(client, []);
      groups.get(client).push(p);
    });
    // On ajoute les projets Napta qui n'ont pas de pendant natif
    Object.keys(agg.byProject).forEach(pid => {
      if (pid.startsWith('napta:')) {
        const nom = pid.slice(6);
        // trouve un client via synth
        const s = (synth || []).find(a => a.mission?.nom?.toLowerCase() === nom.toLowerCase());
        const client = s?.mission?.client || '(Napta)';
        if (!groups.has(client)) groups.set(client, []);
        groups.get(client).push({ id: pid, nom, client, _napta: true });
      }
    });
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [billableProjets, agg, synth]);

  // Sommes d'une map {period: jours} filtrée sur les périodes affichées
  const sumPeriods = (map) => periods.reduce((s, p) => s + (map?.[p.key] || 0), 0);

  // Format cellule
  const fmtVal = (j, periodKey) => {
    if (!j || j <= 0) return '—';
    if (unit === 'pct') {
      const cap = workDaysInPeriod(gran, periodKey, year);
      return cap > 0 ? `${Math.round((j / cap) * 100)}%` : '—';
    }
    return j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
  };
  const colorFor = (j, periodKey) => {
    if (!j || j <= 0) return { bg: 'transparent', c: 'var(--grey-300)' };
    const cap = workDaysInPeriod(gran, periodKey, year);
    const pct = cap > 0 ? j / cap : 0;
    if (pct < 0.5) return { bg: 'var(--warning-50)', c: 'var(--warning-700)' };
    if (pct <= 1.2) return { bg: 'var(--success-50)', c: 'var(--success-700)' };
    return { bg: 'var(--bg-info)', c: 'var(--text-info)' };
  };

  // Agrégation ÉLARGIE pour le modal projet : inclut les collabs hors BU.
  // Permet au owner/affilié d'un projet de voir toute l'équipe staffée dessus.
  const projectFullTeam = useMemo(() => {
    const out = {}; // { pid: { collabId: { periodKey: jours } } }
    const add = (pid, cid, k, j) => {
      if (!out[pid]) out[pid] = {};
      if (!out[pid][cid]) out[pid][cid] = {};
      out[pid][cid][k] = (out[pid][cid][k] || 0) + j;
    };
    (assignments || []).forEach(a => {
      if (!missionIds.has(a.mission_id)) return;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        add(a.mission_id, a.collaborateur_id, k, wd * dayFrac);
      });
    });
    (synth || []).forEach(a => {
      const mission = a.mission;
      const matchBu = mission && (mission.bu_id === bu.id || (mission.bu_nom || '').toLowerCase() === (bu.nom || '').toLowerCase());
      if (!matchBu) return;
      const natif = billableProjets.find(p => (p.nom || '').toLowerCase() === (mission.nom || '').toLowerCase());
      const pid = natif ? natif.id : `napta:${mission.nom}`;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        add(pid, a.collaborateur_id, k, wd * dayFrac);
      });
    });
    return out;
  }, [assignments, synth, missionIds, gran, year, bu, billableProjets]);

  // Totaux BU par période (tout projet + congés confondus) et capacité
  const buTotals = useMemo(() => {
    const out = {};
    Object.values(agg.byCollab).forEach(map => {
      Object.entries(map).forEach(([k, j]) => { out[k] = (out[k] || 0) + j; });
    });
    return out;
  }, [agg]);

  const teamSize = (team || []).length;
  const capacityFor = (periodKey) => teamSize * workDaysInPeriod(gran, periodKey, year);

  const totalBuStaff = sumPeriods(buTotals);
  const totalBuCap = periods.reduce((s, p) => s + capacityFor(p.key), 0);
  const totalBuRatio = totalBuCap > 0 ? totalBuStaff / totalBuCap : 0;

  // Format cellule total : "4,2 / 7" en jours, "60%" en pct
  const fmtTotalCell = (j, periodKey) => {
    const cap = capacityFor(periodKey);
    if (cap <= 0) return '—';
    if (unit === 'pct') return `${Math.round((j / cap) * 100)}%`;
    const n = (j || 0).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
    const d = cap.toFixed(0);
    return `${n}/${d}`;
  };

  // Congés — pseudo projet qu'on affiche en bas du tableau (hors clientGroups)
  const congesTotals = projectTotals['conges'] || {};
  const congesTotal = sumPeriods(congesTotals);

  // Détection des collabs sous-staffés et en congés sur la fenêtre affichée.
  // Sous-staffé = (staffing projets hors congés) / (capacité - congés) < 70%.
  // On exclut les congés du calcul : un collab en congés total la semaine n'est
  // pas « sous-staffé », il est simplement indispo.
  const understaffed = useMemo(() => {
    const totalCap = periods.reduce((s, p) => s + workDaysInPeriod(gran, p.key, year), 0);
    if (totalCap <= 0) return [];
    return (team || []).map(c => {
      const map = agg.byCollab[c.id] || {};
      const total = sumPeriods(map);
      const congesMap = (agg.byProject['conges'] || {})[c.id] || {};
      const conges = sumPeriods(congesMap);
      const capHorsConges = Math.max(0, totalCap - conges);
      const staffHorsConges = Math.max(0, total - conges);
      const taux = capHorsConges > 0 ? staffHorsConges / capHorsConges : 1;
      return { collab: c, staffHorsConges, conges, capHorsConges, taux };
    }).filter(r => r.capHorsConges > 0 && r.taux < 0.7)
      .sort((a, b) => a.taux - b.taux);
  }, [team, agg, periods, gran, year]);

  const onConges = useMemo(() => {
    return (team || []).map(c => {
      const congesMap = (agg.byProject['conges'] || {})[c.id] || {};
      const tot = sumPeriods(congesMap);
      const totalCap = periods.reduce((s, p) => s + workDaysInPeriod(gran, p.key, year), 0);
      return tot > 0 ? { c, tot, pctIndispo: totalCap > 0 ? tot / totalCap : 0 } : null;
    }).filter(Boolean).sort((a, b) => b.tot - a.tot);
  }, [team, agg, periods, gran, year]);

  // Vue par projet ou par collab
  const nCols = periods.length;

  const shiftMonths = (n) => {
    const d = new Date(dayAnchor.getFullYear(), dayAnchor.getMonth() + n, 1);
    setDayAnchor(d);
  };
  const monthLabel = dayAnchor.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  return (
    <div className="card" style={{ padding: 16 }}>
      {/* Bandeau d'alerte : sous-staffés + en congés sur la fenêtre affichée */}
      {(understaffed.length > 0 || onConges.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 10, marginBottom: 14 }}>
          {understaffed.length > 0 && (
            <div style={{
              padding: 12, borderRadius: 10,
              background: 'var(--bg-warning)', borderLeft: '4px solid var(--border-warning)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <span style={{ fontSize: '1rem' }}>🚨</span>
                <span style={{ fontWeight: 700, color: 'var(--text-warning)', fontSize: '0.84rem' }}>
                  À staffer sur la fenêtre affichée · {understaffed.length}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {understaffed.slice(0, 8).map(r => (
                  <button key={r.collab.id} onClick={() => setDetailCollab(r.collab)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      padding: '4px 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                      background: 'var(--white)', color: 'var(--text-warning)', fontSize: '0.74rem', fontWeight: 700,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
                    }}
                    title={`${r.staffHorsConges.toFixed(1)}j staffés sur ${r.capHorsConges.toFixed(0)}j dispo (hors congés)`}>
                    <Avatar prenom={r.collab.prenom} nom={r.collab.nom} photoUrl={r.collab.photo_url} size={18} />
                    {r.collab.prenom} {r.collab.nom.charAt(0)}.
                    <span style={{
                      padding: '0 6px', borderRadius: 99, fontSize: '0.68rem', fontWeight: 800,
                      background: r.taux < 0.3 ? 'var(--text-danger)' : 'var(--orange, #F59E0B)',
                      color: 'white',
                    }}>{Math.round(r.taux * 100)}%</span>
                  </button>
                ))}
                {understaffed.length > 8 && (
                  <span style={{ fontSize: '0.72rem', color: 'var(--muted)', alignSelf: 'center' }}>
                    + {understaffed.length - 8}
                  </span>
                )}
              </div>
            </div>
          )}
          {onConges.length > 0 && (
            <div style={{
              padding: 12, borderRadius: 10,
              background: 'var(--bg-info)', borderLeft: '4px solid var(--border-info, var(--text-info))',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <span style={{ fontSize: '1rem' }}>🏖️</span>
                <span style={{ fontWeight: 700, color: 'var(--text-info)', fontSize: '0.84rem' }}>
                  En congés sur la période · {onConges.length}
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {onConges.slice(0, 8).map(({ c, tot, pctIndispo }) => (
                  <button key={c.id} onClick={() => setDetailCollab(c)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      padding: '4px 10px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                      background: 'var(--white)', color: 'var(--text-info)', fontSize: '0.74rem', fontWeight: 700,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
                    }}
                    title={`${tot.toFixed(1)}j de congés sur la fenêtre`}>
                    <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={18} />
                    {c.prenom} {c.nom.charAt(0)}.
                    <span style={{
                      padding: '0 6px', borderRadius: 99, fontSize: '0.68rem', fontWeight: 800,
                      background: 'var(--text-info)', color: 'white',
                    }}>{tot.toFixed(1).replace('.0', '').replace('.', ',')}j</span>
                  </button>
                ))}
                {onConges.length > 8 && (
                  <span style={{ fontSize: '0.72rem', color: 'var(--muted)', alignSelf: 'center' }}>
                    + {onConges.length - 8}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Contrôles */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 4, background: 'var(--offwhite)', padding: 4, borderRadius: 10 }}>
          {GRAN_OPTIONS.map(opt => (
            <button key={opt.key} onClick={() => setGran(opt.key)}
              className="btn"
              style={{
                padding: '5px 10px', fontSize: '0.72rem', borderRadius: 7, border: 'none', cursor: 'pointer',
                background: gran === opt.key ? 'var(--pink)' : 'transparent',
                color: gran === opt.key ? 'white' : 'var(--muted)',
                fontWeight: 700,
              }}>{opt.label}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 4, background: 'var(--offwhite)', padding: 4, borderRadius: 10 }}>
          <button onClick={() => setViewMode('projet')}
            style={{
              padding: '5px 10px', fontSize: '0.72rem', borderRadius: 7, border: 'none', cursor: 'pointer',
              background: viewMode === 'projet' ? 'var(--navy)' : 'transparent',
              color: viewMode === 'projet' ? 'white' : 'var(--muted)',
              fontWeight: 700,
            }}>🎯 Par projet</button>
          <button onClick={() => setViewMode('collab')}
            style={{
              padding: '5px 10px', fontSize: '0.72rem', borderRadius: 7, border: 'none', cursor: 'pointer',
              background: viewMode === 'collab' ? 'var(--navy)' : 'transparent',
              color: viewMode === 'collab' ? 'white' : 'var(--muted)',
              fontWeight: 700,
            }}>👥 Par collab</button>
        </div>
        {gran === 'jour' && (
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', background: 'var(--offwhite)', padding: 4, borderRadius: 10 }}>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={() => shiftMonths(-1)} title="Mois précédent">← Mois</button>
            <span style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, color: 'var(--navy)', textTransform: 'capitalize' }}>{monthLabel}</span>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={() => setDayAnchor(firstOfMonth(new Date()))} title="Mois en cours">Mois courant</button>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={() => shiftMonths(1)} title="Mois suivant">Mois →</button>
          </div>
        )}
        <div style={{ flex: 1 }} />
        {/* Total BU sur la fenêtre affichée */}
        <div style={{ padding: '4px 10px', background: 'var(--bg-accent)', borderRadius: 10, fontSize: '0.74rem', color: 'var(--navy)', fontWeight: 700 }}
          title="Staffing total de la BU (projets + congés) sur la fenêtre affichée">
          {unit === 'pct'
            ? `Taux BU ${Math.round(totalBuRatio * 100)}%`
            : <>
                {totalBuStaff.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j <span style={{ fontWeight: 400, color: 'var(--muted)' }}>/ {totalBuCap}j</span>
                <span style={{ marginLeft: 6, color: totalBuRatio >= 0.9 ? 'var(--text-success)' : totalBuRatio >= 0.6 ? 'var(--text-warning)' : 'var(--text-danger)' }}>({Math.round(totalBuRatio * 100)}%)</span>
              </>
          }
        </div>
        <button onClick={toggleUnit} className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} title="Basculer jours ↔ %">
          {unit === 'jours' ? '📊 Jours' : '% Capacité'} ⇄
        </button>
      </div>

      {viewMode === 'projet' ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem', minWidth: 760 }}>
            <thead>
              <tr>
                <th style={thStyle(1)}>Client / Projet</th>
                {periods.map(p => (
                  <th key={p.key} style={thPeriod}>
                    {p.sub && <div style={{ fontSize: '0.56rem', color: 'var(--muted)', fontWeight: 400 }}>{p.sub}</div>}
                    {p.label}
                  </th>
                ))}
                <th style={thTotal}>Total</th>
              </tr>
              {/* Ligne TOTAL BU : staffing / capacité par période */}
              <tr style={{ background: 'var(--bg-highlight)' }}>
                <td style={{ ...tdSticky, background: 'var(--bg-highlight)', fontWeight: 700, color: 'var(--navy)', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total BU
                </td>
                {periods.map(p => {
                  const j = buTotals[p.key] || 0;
                  const cap = capacityFor(p.key);
                  const pct = cap > 0 ? j / cap : 0;
                  const color = pct >= 0.9 ? 'var(--text-success)' : pct >= 0.6 ? 'var(--text-warning)' : pct > 0 ? 'var(--text-danger)' : 'var(--grey-300)';
                  return (
                    <td key={p.key} style={{ ...tdCell, background: 'var(--bg-highlight)' }}>
                      <div style={{ color, fontWeight: 700, fontSize: '0.72rem' }} title={`${j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j sur ${cap}j`}>
                        {fmtTotalCell(j, p.key)}
                      </div>
                    </td>
                  );
                })}
                <td style={{ ...tdTotal, background: 'var(--bg-highlight)' }}>{totalBuStaff.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
              </tr>
            </thead>
            <tbody>
              {clientGroups.length === 0 && (
                <tr><td colSpan={nCols + 2} style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun projet facturable rattaché à cette BU.</td></tr>
              )}
              {/* Ligne Congés — pseudo projet, apparaît en premier dans la vue projet */}
              {congesTotal > 0 && (
                <tr style={{ background: 'var(--bg-info)' }}>
                  <td style={{ ...tdSticky, background: 'var(--bg-info)', fontWeight: 700, color: 'var(--text-info)' }}>
                    🏖️ Congés approuvés
                    <span style={{ marginLeft: 8, fontSize: '0.68rem', color: 'var(--muted)', fontWeight: 500 }}>(équipe)</span>
                  </td>
                  {periods.map(p => {
                    const j = congesTotals[p.key] || 0;
                    return (
                      <td key={p.key} style={{ ...tdCell, background: 'var(--bg-info)' }}>
                        <div style={{ color: 'var(--text-info)', fontWeight: 700 }}>
                          {j > 0 ? fmtVal(j, p.key) : '—'}
                        </div>
                      </td>
                    );
                  })}
                  <td style={{ ...tdTotal, background: 'var(--bg-info)' }}>{congesTotal.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
                </tr>
              )}
              {clientGroups.map(([client, clientProjects]) => {
                const expanded = expandedClient === client;
                // somme client = somme projets
                const clientTotals = {};
                clientProjects.forEach(p => {
                  const t = projectTotals[p.id] || {};
                  Object.entries(t).forEach(([k, j]) => { clientTotals[k] = (clientTotals[k] || 0) + j; });
                });
                const total = sumPeriods(clientTotals);
                return (
                  <React.Fragment key={client}>
                    <tr
                      onClick={() => setExpandedClient(expanded ? null : client)}
                      style={{ cursor: 'pointer', background: expanded ? 'var(--bg-highlight)' : 'var(--grey-50)' }}
                    >
                      <td style={{ ...tdSticky, fontWeight: 700, color: 'var(--navy)' }}>
                        <span style={{ display: 'inline-block', width: 14 }}>{expanded ? '▾' : '▸'}</span>
                        {client}
                        <span style={{ marginLeft: 8, fontSize: '0.68rem', color: 'var(--muted)', fontWeight: 500 }}>
                          ({clientProjects.length} projet{clientProjects.length > 1 ? 's' : ''})
                        </span>
                      </td>
                      {periods.map(p => {
                        const j = clientTotals[p.key] || 0;
                        const { bg, c } = colorFor(j, p.key);
                        return (
                          <td key={p.key} style={tdCell}>
                            <div style={{ background: bg, color: c, borderRadius: 6, padding: '3px 0', fontWeight: 700 }}>
                              {fmtVal(j, p.key)}
                            </div>
                          </td>
                        );
                      })}
                      <td style={tdTotal}>{total.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
                    </tr>
                    {expanded && clientProjects.map(p => {
                      const t = projectTotals[p.id] || {};
                      const projTotal = sumPeriods(t);
                      const isNapta = p._napta;
                      return (
                        <tr key={p.id}
                          onClick={() => !isNapta && setDetailProject(p)}
                          style={{ cursor: isNapta ? 'default' : 'pointer' }}
                        >
                          <td style={{ ...tdSticky, paddingLeft: 28 }}>
                            <div style={{ fontSize: '0.82rem', color: 'var(--blue-900)' }}>
                              {p.nom}
                              {isNapta && <span style={{ marginLeft: 6, fontSize: '0.62rem', color: 'var(--muted)', fontWeight: 500 }}>(Napta)</span>}
                              {p.statut && (
                                <Badge type={p.statut === 'en_cours' ? 'green' : p.statut === 'avant_vente' ? 'orange' : p.statut === 'termine' ? 'navy' : 'gray'}>
                                  {p.statut.replace('_','-')}
                                </Badge>
                              )}
                            </div>
                            {isDirector && !isNapta && (
                              <div style={{ marginTop: 4, display: 'flex', gap: 10, fontSize: '0.68rem', color: 'var(--muted)' }}>
                                {p.tjm && <span>TJM {Math.round(Number(p.tjm))}€</span>}
                                {p.budget_vendu && <span>Budget {Math.round(Number(p.budget_vendu)/1000)}k€</span>}
                                <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.66rem', padding: '2px 6px' }}
                                  onClick={(e) => { e.stopPropagation(); onModify(p.id); }}>✏️ Modifier staffing</button>
                              </div>
                            )}
                          </td>
                          {periods.map(pd => {
                            const j = t[pd.key] || 0;
                            const { bg, c } = colorFor(j, pd.key);
                            return (
                              <td key={pd.key} style={tdCell}>
                                <div style={{ background: bg, color: c, borderRadius: 6, padding: '3px 0', fontWeight: 500 }}>
                                  {fmtVal(j, pd.key)}
                                </div>
                              </td>
                            );
                          })}
                          <td style={tdTotal}>{projTotal.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        /* Vue par collaborateur */
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem', minWidth: 760 }}>
            <thead>
              <tr>
                <th style={thStyle(1)}>Consultant</th>
                {periods.map(p => (
                  <th key={p.key} style={thPeriod}>
                    {p.sub && <div style={{ fontSize: '0.56rem', color: 'var(--muted)', fontWeight: 400 }}>{p.sub}</div>}
                    {p.label}
                  </th>
                ))}
                <th style={thTotal}>Total</th>
              </tr>
              {/* Ligne TOTAL BU : staffing / capacité par période */}
              <tr style={{ background: 'var(--bg-highlight)' }}>
                <td style={{ ...tdSticky, background: 'var(--bg-highlight)', fontWeight: 700, color: 'var(--navy)', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total BU
                </td>
                {periods.map(p => {
                  const j = buTotals[p.key] || 0;
                  const cap = capacityFor(p.key);
                  const pct = cap > 0 ? j / cap : 0;
                  const color = pct >= 0.9 ? 'var(--text-success)' : pct >= 0.6 ? 'var(--text-warning)' : pct > 0 ? 'var(--text-danger)' : 'var(--grey-300)';
                  return (
                    <td key={p.key} style={{ ...tdCell, background: 'var(--bg-highlight)' }}>
                      <div style={{ color, fontWeight: 700, fontSize: '0.72rem' }} title={`${j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j sur ${cap}j`}>
                        {fmtTotalCell(j, p.key)}
                      </div>
                    </td>
                  );
                })}
                <td style={{ ...tdTotal, background: 'var(--bg-highlight)' }}>{totalBuStaff.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
              </tr>
            </thead>
            <tbody>
              {team.length === 0 && (
                <tr><td colSpan={nCols + 2} style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun collaborateur rattaché.</td></tr>
              )}
              {team.map(c => {
                const map = agg.byCollab[c.id] || {};
                const tot = sumPeriods(map);
                return (
                  <tr key={c.id} onClick={() => setDetailCollab(c)} style={{ cursor: 'pointer' }}>
                    <td style={tdSticky}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={28} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.82rem' }}>{c.prenom} {c.nom}</div>
                          {c.poste && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{c.poste}</div>}
                        </div>
                      </div>
                    </td>
                    {periods.map(p => {
                      const j = map[p.key] || 0;
                      const { bg, c: col } = colorFor(j, p.key);
                      return (
                        <td key={p.key} style={tdCell}>
                          <div style={{ background: bg, color: col, borderRadius: 6, padding: '3px 0', fontWeight: 500 }}>
                            {fmtVal(j, p.key)}
                          </div>
                        </td>
                      );
                    })}
                    <td style={tdTotal}>{tot.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Légende */}
      <div style={{ display: 'flex', gap: 14, marginTop: 10, fontSize: '0.68rem', color: 'var(--muted)', flexWrap: 'wrap' }}>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--warning-50)', borderRadius: 3, marginRight: 4, verticalAlign: 'middle' }} /> &lt; 50%</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--success-50)', borderRadius: 3, marginRight: 4, verticalAlign: 'middle' }} /> 50 – 120%</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--bg-info)', borderRadius: 3, marginRight: 4, verticalAlign: 'middle' }} /> Sur-staffing</span>
        <span style={{ marginLeft: 'auto', fontStyle: 'italic' }}>
          {viewMode === 'projet'
            ? 'Clique sur un client pour voir les projets, puis sur un projet pour l\'équipe.'
            : 'Agrégé sur tous les projets facturables de la BU.'}
        </span>
      </div>

      {detailCollab && (
        <CollabDetailModal
          collab={detailCollab}
          clientGroups={clientGroups}
          projectTotals={projectTotals}
          agg={agg}
          periods={periods}
          workDaysInPeriod={(k) => workDaysInPeriod(gran, k, year)}
          unit={unit}
          onClose={() => setDetailCollab(null)}
          onOpenProject={(p) => { setDetailCollab(null); setDetailProject(p); }}
        />
      )}

      {detailProject && (
        <ProjectDetailModal
          project={detailProject}
          byProject={projectFullTeam[detailProject.id] || agg.byProject[detailProject.id] || {}}
          team={team}
          allCollabs={allCollabs}
          buNom={bu.nom}
          periods={periods}
          workDaysInPeriod={(k) => workDaysInPeriod(gran, k, year)}
          unit={unit}
          isDirector={isDirector}
          onClose={() => setDetailProject(null)}
          onModify={onModify}
        />
      )}
    </div>
  );
}

const thStyle = (minW) => ({
  padding: '10px 14px', textAlign: 'left', position: 'sticky', left: 0,
  background: 'var(--grey-50)', zIndex: 2, minWidth: 180 * minW,
  borderBottom: '2px solid var(--grey-100)', fontSize: '0.74rem', textTransform: 'uppercase',
  letterSpacing: '0.04em', color: 'var(--grey-600)',
});
const thPeriod = {
  padding: '8px 6px', textAlign: 'center', color: 'var(--grey-600)', fontSize: '0.62rem',
  textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '2px solid var(--grey-100)',
  background: 'var(--grey-50)', minWidth: 48,
};
const thTotal = {
  padding: '8px 10px', textAlign: 'right', color: 'var(--blue-900)',
  borderBottom: '2px solid var(--grey-100)', background: 'var(--grey-50)',
  borderLeft: '2px solid var(--blue-900)', minWidth: 68, fontSize: '0.68rem',
  textTransform: 'uppercase', letterSpacing: '0.06em',
};
const tdSticky = {
  padding: '8px 14px', position: 'sticky', left: 0,
  background: 'var(--white)', boxShadow: '1px 0 0 var(--grey-100)',
  borderBottom: '1px solid var(--grey-100)',
};
const tdCell = {
  padding: '4px 4px', textAlign: 'center', borderBottom: '1px solid var(--grey-100)',
  fontVariantNumeric: 'tabular-nums', fontSize: '0.74rem',
};
const tdTotal = {
  padding: '8px 10px', textAlign: 'right', fontWeight: 500, fontVariantNumeric: 'tabular-nums',
  color: 'var(--blue-900)', borderLeft: '2px solid var(--blue-900)',
  borderBottom: '1px solid var(--grey-100)', background: 'var(--grey-50)', fontSize: '0.78rem',
};

// ─── MODAL DÉTAIL PROJET ─────────────────────────────────────────────

function ProjectDetailModal({ project, byProject, team, allCollabs = [], buNom, periods, workDaysInPeriod, unit, isDirector, onClose, onModify }) {
  const fmtVal = (j, periodKey) => {
    if (!j || j <= 0) return '—';
    if (unit === 'pct') {
      const cap = workDaysInPeriod(periodKey);
      return cap > 0 ? `${Math.round((j / cap) * 100)}%` : '—';
    }
    return j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
  };
  // Pour chaque collab ayant du staffing sur ce projet, somme + ligne.
  // On résout d'abord sur `team` (BU du collab connecté), sinon sur allCollabs
  // (collabs hors BU). Un flag `external` = pas dans la team de la BU.
  const teamById = React.useMemo(() => new Map((team || []).map(c => [c.id, c])), [team]);
  const allById = React.useMemo(() => new Map((allCollabs || []).map(c => [c.id, c])), [allCollabs]);

  const collabIds = Object.keys(byProject);
  const rows = collabIds.map(cid => {
    const inBu = teamById.get(cid);
    const c = inBu || allById.get(cid) || null;
    const external = !inBu;
    const map = byProject[cid] || {};
    const total = periods.reduce((s, p) => s + (map[p.key] || 0), 0);
    return { c, cid, map, total, external };
  }).filter(r => r.total > 0).sort((a, b) => b.total - a.total);
  const totalProject = rows.reduce((s, r) => s + r.total, 0);
  const externesCount = rows.filter(r => r.external).length;

  return (
    <Modal open onClose={onClose} title={`${project.nom}`} wide>
      <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 16 }}>
        Client : <strong style={{ color: 'var(--blue-900)' }}>{project.client || '—'}</strong>
        {project.date_debut && <> · {fmtDate(project.date_debut)} → {project.date_fin ? fmtDate(project.date_fin) : '…'}</>}
        {isDirector && project.tjm && <> · TJM {Math.round(Number(project.tjm))}€</>}
        {externesCount > 0 && (
          <> · <span style={{ color: 'var(--text-info)', fontWeight: 700 }}>👤 {externesCount} hors BU {buNom || ''}</span></>
        )}
      </div>

      {isDirector && (
        <div style={{ marginBottom: 14 }}>
          <button className="btn btn-primary btn-sm" onClick={() => { onModify(project.id); onClose(); }}>
            ✏️ Proposer une modification de staffing
          </button>
        </div>
      )}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem' }}>
          <thead>
            <tr>
              <th style={thStyle(1)}>Consultant</th>
              {periods.map(p => <th key={p.key} style={thPeriod}>{p.label}</th>)}
              <th style={thTotal}>Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={periods.length + 2} style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>Aucun collaborateur staffé.</td></tr>
            )}
            {rows.map(({ c, cid, map, total, external }) => (
              <tr key={cid}>
                <td style={tdSticky}>
                  {c ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={28} />
                      <div>
                        <div style={{ fontWeight: 500, color: 'var(--blue-900)' }}>
                          {c.prenom} {c.nom}
                          {external && (
                            <span style={{ marginLeft: 6, fontSize: '0.62rem', fontWeight: 700, color: 'var(--text-info)', background: 'var(--bg-info)', padding: '1px 6px', borderRadius: 999 }}
                              title={`Collaborateur rattaché à une autre BU${c.bu_nom ? ` : ${c.bu_nom}` : ''}`}>
                              Hors BU{c.bu_nom ? ` · ${c.bu_nom}` : ''}
                            </span>
                          )}
                        </div>
                        {c.poste && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{c.poste}</div>}
                      </div>
                    </div>
                  ) : <span style={{ color: 'var(--muted)' }}>Collab inconnu</span>}
                </td>
                {periods.map(p => {
                  const j = map[p.key] || 0;
                  return (
                    <td key={p.key} style={tdCell}>
                      {fmtVal(j, p.key)}
                    </td>
                  );
                })}
                <td style={tdTotal}>{total.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
              </tr>
            ))}
            {rows.length > 0 && (
              <tr style={{ fontWeight: 700, background: 'var(--grey-50)' }}>
                <td style={{ ...tdSticky, fontWeight: 700 }}>Total projet</td>
                {periods.map(p => {
                  const j = rows.reduce((s, r) => s + (r.map[p.key] || 0), 0);
                  return <td key={p.key} style={tdCell}>{fmtVal(j, p.key)}</td>;
                })}
                <td style={tdTotal}>{totalProject.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// ─── MODAL DÉTAIL COLLAB ─────────────────────────────────────────────
// Clic sur une ligne en vue "par collab" → détail des missions sur la fenêtre.
function CollabDetailModal({ collab, clientGroups, projectTotals, agg, periods, workDaysInPeriod, unit, onClose, onOpenProject }) {
  const fmtVal = (j, periodKey) => {
    if (!j || j <= 0) return '—';
    if (unit === 'pct') {
      const cap = workDaysInPeriod(periodKey);
      return cap > 0 ? `${Math.round((j / cap) * 100)}%` : '—';
    }
    return j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
  };

  // Liste des projets sur lesquels ce collab a du staffing dans la fenêtre
  const rows = [];
  for (const [client, projs] of clientGroups) {
    for (const p of projs) {
      const byCollab = agg.byProject[p.id] || {};
      const map = byCollab[collab.id] || {};
      const total = periods.reduce((s, pd) => s + (map[pd.key] || 0), 0);
      if (total > 0) rows.push({ client, project: p, map, total });
    }
  }
  // Congés pseudo-projet
  const congesMap = (agg.byProject['conges'] || {})[collab.id] || {};
  const congesTotal = periods.reduce((s, p) => s + (congesMap[p.key] || 0), 0);

  rows.sort((a, b) => b.total - a.total);

  const totalProj = rows.reduce((s, r) => s + r.total, 0);
  const totalAll = totalProj + congesTotal;
  const totalCap = periods.reduce((s, p) => s + workDaysInPeriod(p.key), 0);

  return (
    <Modal open onClose={onClose} title={`${collab.prenom} ${collab.nom}`} wide>
      <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 12 }}>
        {collab.poste || '—'}
        {collab.bu_nom && <> · {collab.bu_nom}</>}
        <span style={{ marginLeft: 10, padding: '3px 10px', background: 'var(--bg-accent)', color: 'var(--navy)', borderRadius: 999, fontWeight: 700, fontSize: '0.74rem' }}>
          {totalAll.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j / {totalCap}j
          {' '}({totalCap > 0 ? Math.round(totalAll / totalCap * 100) : 0}%)
        </span>
      </div>

      {rows.length === 0 && congesTotal === 0 ? (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucune mission sur la fenêtre affichée.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem' }}>
            <thead>
              <tr>
                <th style={thStyle(1)}>Client / Projet</th>
                {periods.map(p => (
                  <th key={p.key} style={thPeriod}>
                    {p.sub && <div style={{ fontSize: '0.56rem', color: 'var(--muted)', fontWeight: 400 }}>{p.sub}</div>}
                    {p.label}
                  </th>
                ))}
                <th style={thTotal}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ client, project, map, total }) => {
                const isNapta = project._napta;
                return (
                  <tr key={project.id}
                    onClick={() => !isNapta && onOpenProject(project)}
                    style={{ cursor: isNapta ? 'default' : 'pointer' }}>
                    <td style={tdSticky}>
                      <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.84rem' }}>{project.nom}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                        {client}
                        {isNapta && <span style={{ marginLeft: 6, fontWeight: 500 }}>(Napta)</span>}
                      </div>
                    </td>
                    {periods.map(p => (
                      <td key={p.key} style={tdCell}>{fmtVal(map[p.key] || 0, p.key)}</td>
                    ))}
                    <td style={tdTotal}>{total.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
                  </tr>
                );
              })}
              {congesTotal > 0 && (
                <tr style={{ background: 'var(--bg-info)' }}>
                  <td style={{ ...tdSticky, background: 'var(--bg-info)', fontWeight: 700, color: 'var(--text-info)' }}>🏖️ Congés</td>
                  {periods.map(p => (
                    <td key={p.key} style={{ ...tdCell, background: 'var(--bg-info)' }}>
                      <span style={{ color: 'var(--text-info)', fontWeight: 700 }}>{fmtVal(congesMap[p.key] || 0, p.key)}</span>
                    </td>
                  ))}
                  <td style={{ ...tdTotal, background: 'var(--bg-info)' }}>{congesTotal.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
                </tr>
              )}
              <tr style={{ fontWeight: 700, background: 'var(--grey-50)' }}>
                <td style={{ ...tdSticky, fontWeight: 700 }}>Total</td>
                {periods.map(p => {
                  const j = rows.reduce((s, r) => s + (r.map[p.key] || 0), 0) + (congesMap[p.key] || 0);
                  return <td key={p.key} style={tdCell}>{fmtVal(j, p.key)}</td>;
                })}
                <td style={tdTotal}>{totalAll.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div style={{ fontSize: '0.74rem', color: 'var(--muted)', marginTop: 10, fontStyle: 'italic' }}>
        Clique sur un projet pour voir toute l'équipe staffée dessus.
      </div>
    </Modal>
  );
}

// ─── MODAL MES DEMANDES DE STAFFING ──────────────────────────────────
// Suivi par le demandeur du statut de ses propres demandes (en attente / acceptée / rejetée).
function MyRequestsModal({ requests, onClose, onReload }) {
  const [filter, setFilter] = React.useState('en_attente');
  const counts = React.useMemo(() => {
    const c = { all: requests.length, en_attente: 0, approuve: 0, refuse: 0, annule: 0 };
    requests.forEach(r => { if (c[r.statut] !== undefined) c[r.statut] += 1; });
    return c;
  }, [requests]);
  const shown = filter === 'all' ? requests : requests.filter(r => r.statut === filter);
  const ordered = [...shown].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

  const tabs = [
    ['en_attente', 'En attente', counts.en_attente, 'var(--orange, #F59E0B)'],
    ['approuve', 'Acceptées', counts.approuve, 'var(--text-success)'],
    ['refuse', 'Refusées', counts.refuse, 'var(--text-danger)'],
    ['all', 'Toutes', counts.all, 'var(--muted)'],
  ];

  const fmtJ = (j) => (j == null || j === '' ? '—' : Number(j).toFixed(2).replace(/\.?0+$/, '').replace('.', ','));
  const statusMeta = (s) => s === 'en_attente'
    ? { label: 'En attente', bg: 'var(--bg-warning)', c: 'var(--text-warning)' }
    : s === 'approuve'
      ? { label: 'Acceptée', bg: 'var(--bg-success)', c: 'var(--text-success)' }
      : s === 'refuse'
        ? { label: 'Refusée', bg: 'var(--bg-danger)', c: 'var(--text-danger)' }
        : { label: s || '—', bg: 'var(--grey-50)', c: 'var(--muted)' };

  return (
    <Modal open onClose={onClose} title="Mes demandes de staffing" wide>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        {tabs.map(([v, l, n, col]) => {
          const active = filter === v;
          return (
            <button key={v} onClick={() => setFilter(v)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '6px 11px', borderRadius: 8, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                background: active ? 'var(--navy)' : 'var(--offwhite)',
                color: active ? 'white' : 'var(--navy)',
                fontWeight: 700, fontSize: '0.76rem',
              }}>
              {l}
              <span style={{
                minWidth: 18, padding: '1px 6px', borderRadius: 10, fontSize: '0.64rem', fontWeight: 800,
                background: active ? 'rgba(255,255,255,0.22)' : col, color: 'white',
              }}>{n}</span>
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button className="btn btn-ghost btn-sm" onClick={onReload} style={{ fontSize: '0.72rem' }} title="Recharger">↻ Rafraîchir</button>
      </div>

      {ordered.length === 0 ? (
        <div style={{ padding: 30, textAlign: 'center' }}>
          <div style={{ fontSize: '2rem', marginBottom: 6 }}>📭</div>
          <div style={{ color: 'var(--navy)', fontWeight: 700 }}>Aucune demande {filter !== 'all' ? `(${filter.replace('_', ' ')})` : ''}</div>
          <div style={{ color: 'var(--muted)', fontSize: '0.82rem', marginTop: 4 }}>
            Les demandes créées via « ✏️ Modifier staffing » apparaissent ici avec leur statut.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '60vh', overflowY: 'auto' }}>
          {ordered.map(r => {
            const st = statusMeta(r.statut);
            const m = r.missions;
            const collab = r.collaborateurs;
            const isPoste = r.type === 'poste';
            const isModif = r.type === 'modification';
            const cible = r.assignment_cible;
            return (
              <div key={r.id} className="card" style={{ padding: 12, borderLeft: `4px solid ${st.c}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 2, flexWrap: 'wrap' }}>
                      <Badge type={isModif ? 'orange' : isPoste ? 'navy' : 'pink'}>
                        {isModif ? '✏️ Modif' : isPoste ? '💼 Poste' : '👤 Personne'}
                      </Badge>
                      <span style={{
                        background: st.bg, color: st.c, padding: '2px 10px', borderRadius: 999,
                        fontWeight: 700, fontSize: '0.72rem',
                      }}>{st.label}</span>
                    </div>
                    <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--navy)' }}>
                      {m?.nom || 'Projet'}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
                      {m?.clients?.nom || m?.client || '—'}
                    </div>
                    <div style={{ marginTop: 8, fontSize: '0.8rem' }}>
                      {isPoste ? (
                        <>🎯 <strong>{r.metier_demande || r.role || 'Poste'}</strong></>
                      ) : collab ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Avatar prenom={collab.prenom} nom={collab.nom} photoUrl={collab.photo_url} size={20} />
                          <strong>{collab.prenom} {collab.nom}</strong>
                        </span>
                      ) : null}
                      <div style={{ color: 'var(--muted)', marginTop: 3, fontSize: '0.76rem' }}>
                        📅 {r.date_debut || '?'} → {r.date_fin || '…'}
                        {r.jours_par_semaine ? ` · ${fmtJ(r.jours_par_semaine)}j/sem` : ''}
                        {r.taux_demande ? ` · ${Number(r.taux_demande)}%` : ''}
                      </div>
                      {isModif && cible && (
                        <div style={{ marginTop: 6, padding: 8, background: 'var(--offwhite)', borderRadius: 6, fontSize: '0.74rem' }}>
                          <strong style={{ color: 'var(--navy)' }}>Avant → après :</strong>{' '}
                          {fmtJ(cible.jours_par_semaine)}j/sem → <strong style={{ color: 'var(--pink)' }}>{fmtJ(r.jours_par_semaine)}j/sem</strong>
                        </div>
                      )}
                      {r.motif && (
                        <div style={{ marginTop: 6, fontSize: '0.76rem', fontStyle: 'italic', color: 'var(--muted)' }}>
                          « {r.motif} »
                        </div>
                      )}
                      {r.statut === 'refuse' && r.motif_refus && (
                        <div style={{ marginTop: 6, padding: 8, background: 'var(--bg-danger)', color: 'var(--text-danger)', borderRadius: 6, fontSize: '0.76rem' }}>
                          ❌ <strong>Refus :</strong> {r.motif_refus}
                        </div>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--muted)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.created_at && <>Envoyée le<br />{fmtDate(String(r.created_at).slice(0, 10))}</>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
