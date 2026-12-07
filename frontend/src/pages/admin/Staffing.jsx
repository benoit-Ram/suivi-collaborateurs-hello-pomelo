import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';
import { PageHeader, Avatar, Badge, PartnerBadge, Modal, fmtDate } from '../../components/UI';

/**
 * Admin — Pilotage staffing ESN.
 *
 * Vue calendrier collabs × périodes à l'échelle de la boîte entière.
 * Agrège assignments natifs + Napta synthétique + absences, avec filtres
 * transverses (BU, bureau, poste, client, mission, statut), édition inline
 * cellule et modal d'ajout/modification en bloc.
 *
 * NB : complémentaire à /admin/missions (liste et fiche riche).
 */
export default function Staffing() {
  const { showToast } = useData();
  const navigate = useNavigate();
  const [collabs, setCollabs] = useState([]);
  const [projets, setProjets] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [synth, setSynth] = useState([]);
  const [absences, setAbsences] = useState([]);
  const [bus, setBus] = useState([]);
  const [bureaux, setBureaux] = useState([]);
  const [categories, setCategories] = useState([]);
  const [internCatId, setInternCatId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(new Date().getFullYear());
  const [gran, setGran] = useState('semaine');
  const [dayAnchor, setDayAnchor] = useState(() => firstOfMonth(new Date()));
  const [weekAnchor, setWeekAnchor] = useState(() => mondayOf(new Date()));
  const [viewMode, setViewMode] = useState('collab'); // 'collab' | 'projet'
  const [unit, setUnit] = useState(() => {
    try { return localStorage.getItem('hp_staffing_unit') === 'pct' ? 'pct' : 'jours'; } catch { return 'jours'; }
  });

  // Filtres
  const [filters, setFilters] = useState({ bu: '', bureau: '', poste: '', client: '', projet: '', statut: '' });
  const [search, setSearch] = useState('');

  // Modales
  const [cellEdit, setCellEdit] = useState(null); // { collab, period, existing[] }
  const [bulkEdit, setBulkEdit] = useState(null); // { collab?, projet?, mode:'create'|'edit', assignment? }
  const [detailCollab, setDetailCollab] = useState(null);
  const [detailProject, setDetailProject] = useState(null);
  const [materializing, setMaterializing] = useState(false);
  const [materializePlan, setMaterializePlan] = useState(null);
  const [showAvailable, setShowAvailable] = useState(false);

  const reload = () => {
    setLoading(true);
    Promise.all([
      api.getCollaborateurs().catch(() => []),
      api.listProjets({}).catch(() => []),
      api.getAssignments({}).catch(() => []),
      api.naptaSyntheticAssignments(year).catch(() => []),
      api.getAbsences({ statut: 'approuvee' }).catch(() => []),
      api.listBusinessUnits().catch(() => []),
      api.listBureaux().catch(() => []),
      api.listCategories().catch(() => []),
    ]).then(([c, p, a, s, abs, b, bg, cat]) => {
      setCollabs((c || []).filter(x => !x.date_sortie));
      setProjets(p || []);
      setAssignments(a || []);
      setSynth(s || []);
      setAbsences(abs || []);
      setBus(b || []);
      setBureaux(bg || []);
      setCategories(cat || []);
      const inter = (cat || []).find(x => x.nom === 'Projet interne');
      setInternCatId(inter ? inter.id : null);
    }).finally(() => setLoading(false));
  };

  useEffect(reload, [year]);

  const toggleUnit = () => {
    const next = unit === 'jours' ? 'pct' : 'jours';
    setUnit(next);
    try { localStorage.setItem('hp_staffing_unit', next); } catch { /* ignore */ }
  };

  const periods = useMemo(() => periodsFor(gran, year, dayAnchor, weekAnchor), [gran, year, dayAnchor, weekAnchor]);
  const nCols = periods.length;

  // Postes uniques pour le filtre
  const postes = useMemo(() => {
    const set = new Set();
    collabs.forEach(c => { if (c.poste) set.add(c.poste); });
    return Array.from(set).sort();
  }, [collabs]);

  // Clients uniques pour le filtre
  const clients = useMemo(() => {
    const set = new Set();
    projets.forEach(p => { const k = p.client_nom || p.client; if (k) set.add(k); });
    (synth || []).forEach(a => { const k = a.mission?.client; if (k) set.add(k); });
    return Array.from(set).sort();
  }, [projets, synth]);

  // Projets facturables (hors internes), indexés par nom pour matcher Napta
  const billableProjets = useMemo(
    () => (projets || []).filter(p => !internCatId || p.category_id !== internCatId),
    [projets, internCatId],
  );

  // Catalogue projets pour affichage (natif + Napta orphelin)
  const allProjectsMap = useMemo(() => {
    const m = new Map();
    billableProjets.forEach(p => m.set(p.id, p));
    (synth || []).forEach(a => {
      const mission = a.mission;
      if (!mission) return;
      const natif = billableProjets.find(p => (p.nom || '').toLowerCase() === (mission.nom || '').toLowerCase());
      if (natif) return;
      const pid = `napta:${mission.nom}`;
      if (!m.has(pid)) m.set(pid, { id: pid, nom: mission.nom, client: mission.client, bu_nom: mission.bu_nom, _napta: true });
    });
    return m;
  }, [billableProjets, synth]);

  // Filtrage des projets affichés (après filtres transverses sur le projet)
  const filteredProjets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Array.from(allProjectsMap.values()).filter(p => {
      if (filters.client && (p.client_nom || p.client) !== filters.client) return false;
      if (filters.projet && p.id !== filters.projet) return false;
      if (filters.statut && p.statut && p.statut !== filters.statut) return false;
      if (filters.bu && p.bu_id && p.bu_id !== filters.bu) return false;
      if (q && viewMode === 'projet') {
        const hay = `${p.nom || ''} ${p.client_nom || p.client || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.client_nom || a.client || '').localeCompare(b.client_nom || b.client || '') || (a.nom || '').localeCompare(b.nom || ''));
  }, [allProjectsMap, filters, search, viewMode]);

  const filteredProjetIds = useMemo(() => new Set(filteredProjets.map(p => p.id)), [filteredProjets]);

  // Set des collabs qui ont au moins un staffing (natif ou Napta) sur les
  // projets filtrés. Utilisé quand un filtre client/projet est actif pour
  // ne garder dans la grille que les collabs pertinents : on cherche à
  // éditer le staffing d'un projet ou d'un client précis, pas à scroller
  // un tableau vide.
  const collabsOnScope = useMemo(() => {
    if (!filters.client && !filters.projet) return null; // pas de restriction
    const set = new Set();
    (assignments || []).forEach(a => {
      if (filteredProjetIds.has(a.mission_id)) set.add(a.collaborateur_id);
    });
    (synth || []).forEach(a => {
      const mission = a.mission;
      if (!mission) return;
      const natif = billableProjets.find(p => (p.nom || '').toLowerCase() === (mission.nom || '').toLowerCase());
      const pid = natif ? natif.id : `napta:${mission.nom}`;
      if (filteredProjetIds.has(pid)) set.add(a.collaborateur_id);
    });
    return set;
  }, [filters.client, filters.projet, filteredProjetIds, assignments, synth, billableProjets]);

  // Agrégation globale du staffing par collab (TOUS projets confondus, pas
  // seulement ceux filtrés). Sert au calcul "qui est dispo" pour la liste
  // des collabs proposables quand on filtre sur un projet précis.
  const globalByCollab = useMemo(() => {
    const out = {};
    const add = (cid, k, j) => {
      if (!out[cid]) out[cid] = {};
      out[cid][k] = (out[cid][k] || 0) + j;
    };
    const nativeCouples = new Set((assignments || []).map(a => `${a.mission_id}::${a.collaborateur_id}`));
    (assignments || []).forEach(a => {
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => add(a.collaborateur_id, k, wd * dayFrac));
    });
    (synth || []).forEach(a => {
      const mission = a.mission;
      if (!mission) return;
      const natif = billableProjets.find(p => (p.nom || '').toLowerCase() === (mission.nom || '').toLowerCase());
      if (natif && nativeCouples.has(`${natif.id}::${a.collaborateur_id}`)) return;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => add(a.collaborateur_id, k, wd * dayFrac));
    });
    (absences || []).forEach(abs => {
      if (abs.statut && abs.statut !== 'approuvee') return;
      const overlap = overlapByPeriod(abs.date_debut, abs.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => add(abs.collaborateur_id, k, wd));
    });
    return out;
  }, [assignments, synth, absences, billableProjets, year, gran]);

  // Liste des collabs dispos à proposer quand on filtre sur un projet : non
  // déjà staffés sur ce scope, respectent les filtres BU/bureau/poste, et
  // ont un taux d'occupation globale < 80% sur la fenêtre affichée.
  const availableCollabs = useMemo(() => {
    if (!showAvailable || !filters.projet) return [];
    const totalCap = periods.reduce((s, p) => s + workDaysInPeriod(gran, p.key, year), 0);
    if (totalCap <= 0) return [];
    return collabs.filter(c => {
      if (collabsOnScope && collabsOnScope.has(c.id)) return false; // déjà staffé
      if (filters.bu && c.bu_id !== filters.bu) return false;
      if (filters.bureau && c.bureau !== filters.bureau) return false;
      if (filters.poste && c.poste !== filters.poste) return false;
      return true;
    }).map(c => {
      const map = globalByCollab[c.id] || {};
      const total = periods.reduce((s, p) => s + (map[p.key] || 0), 0);
      const pct = totalCap > 0 ? total / totalCap : 0;
      return { collab: c, total, pct };
    }).filter(r => r.pct < 0.8)
      .sort((a, b) => a.pct - b.pct);
  }, [showAvailable, filters, collabs, collabsOnScope, globalByCollab, periods, gran, year]);

  // Filtrage des collabs (BU / bureau / poste / search + restriction sur scope projet/client si actif)
  const filteredCollabs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return collabs.filter(c => {
      if (filters.bu && c.bu_id !== filters.bu) return false;
      if (filters.bureau && c.bureau !== filters.bureau && c.bureau !== filters.bureau_id) return false;
      if (filters.poste && c.poste !== filters.poste) return false;
      if (collabsOnScope && !collabsOnScope.has(c.id)) return false;
      if (q) {
        const hay = `${c.prenom} ${c.nom} ${c.poste || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
  }, [collabs, filters, search, collabsOnScope]);

  const filteredCollabIds = useMemo(() => new Set(filteredCollabs.map(c => c.id)), [filteredCollabs]);

  // Agrégation : {projetId: {collabId: {period: jours}}} + {collabId: {period: jours}}
  const agg = useMemo(() => {
    const out = { byProject: {}, byCollab: {}, byProjectCollab: {} }; // byProjectCollab[pid][cid] = [{assignment,source,...}]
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
      const projet = billableProjets.find(p => p.id === a.mission_id);
      if (!projet) return;
      if (!filteredProjetIds.has(projet.id)) return;
      if (!filteredCollabIds.has(a.collaborateur_id)) return;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        const j = wd * dayFrac;
        addByProject(projet.id, a.collaborateur_id, k, j);
        addByCollab(a.collaborateur_id, k, j);
      });
      const key = `${projet.id}::${a.collaborateur_id}`;
      if (!out.byProjectCollab[key]) out.byProjectCollab[key] = [];
      out.byProjectCollab[key].push({ source: 'native', assignment: a });
    });
    // Index des couples (mission_id, collaborateur_id) déjà matérialisés en natif.
    // Quand Napta a été matérialisé (via /admin/staffing bouton ou cron), un assignment
    // natif existe déjà pour ce couple : on ignore la synth correspondante pour éviter
    // le double comptage.
    const nativeCouples = new Set(
      (assignments || []).map(a => `${a.mission_id}::${a.collaborateur_id}`),
    );

    // Napta synthétique — uniquement pour les couples PAS encore matérialisés.
    (synth || []).forEach(a => {
      const mission = a.mission;
      if (!mission) return;
      const natif = billableProjets.find(p => (p.nom || '').toLowerCase() === (mission.nom || '').toLowerCase());
      const pid = natif ? natif.id : `napta:${mission.nom}`;
      // Déjà matérialisé en natif pour ce couple → l'assignment natif compte, on skip la synth.
      if (natif && nativeCouples.has(`${natif.id}::${a.collaborateur_id}`)) return;
      if (!filteredProjetIds.has(pid)) return;
      if (!filteredCollabIds.has(a.collaborateur_id)) return;
      const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
      const dayFrac = jpSem / 5;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        const j = wd * dayFrac;
        addByProject(pid, a.collaborateur_id, k, j);
        addByCollab(a.collaborateur_id, k, j);
      });
      const key = `${pid}::${a.collaborateur_id}`;
      if (!out.byProjectCollab[key]) out.byProjectCollab[key] = [];
      out.byProjectCollab[key].push({ source: 'napta', assignment: a });
    });
    // Congés approuvés — pseudo projet 'conges'
    (absences || []).forEach(abs => {
      if (!filteredCollabIds.has(abs.collaborateur_id)) return;
      if (abs.statut && abs.statut !== 'approuvee') return;
      const overlap = overlapByPeriod(abs.date_debut, abs.date_fin, year, gran);
      Object.entries(overlap).forEach(([k, wd]) => {
        addByProject('conges', abs.collaborateur_id, k, wd);
        addByCollab(abs.collaborateur_id, k, wd);
      });
    });
    return out;
  }, [assignments, synth, absences, billableProjets, filteredProjetIds, filteredCollabIds, year, gran]);

  // Totaux par projet
  const projectTotals = useMemo(() => {
    const out = {};
    Object.entries(agg.byProject).forEach(([pid, byCollab]) => {
      out[pid] = {};
      Object.values(byCollab).forEach(periodMap => {
        Object.entries(periodMap).forEach(([k, j]) => { out[pid][k] = (out[pid][k] || 0) + j; });
      });
    });
    return out;
  }, [agg]);

  // Totaux globaux par période + capacité
  const totalsByPeriod = useMemo(() => {
    const out = {};
    Object.values(agg.byCollab).forEach(map => {
      Object.entries(map).forEach(([k, j]) => { out[k] = (out[k] || 0) + j; });
    });
    return out;
  }, [agg]);

  const teamSize = filteredCollabs.length;
  const capacityFor = (periodKey) => teamSize * workDaysInPeriod(gran, periodKey, year);

  const totalStaff = periods.reduce((s, p) => s + (totalsByPeriod[p.key] || 0), 0);
  const totalCap = periods.reduce((s, p) => s + capacityFor(p.key), 0);
  const totalRatio = totalCap > 0 ? totalStaff / totalCap : 0;

  // Alertes
  const alerts = useMemo(() => {
    const totalCapForCollab = periods.reduce((s, p) => s + workDaysInPeriod(gran, p.key, year), 0);
    const under = [];
    const over = [];
    const onConges = [];
    filteredCollabs.forEach(c => {
      const map = agg.byCollab[c.id] || {};
      const total = periods.reduce((s, p) => s + (map[p.key] || 0), 0);
      const congesMap = (agg.byProject['conges'] || {})[c.id] || {};
      const conges = periods.reduce((s, p) => s + (congesMap[p.key] || 0), 0);
      const capHorsConges = Math.max(0, totalCapForCollab - conges);
      const staffHorsConges = Math.max(0, total - conges);
      const taux = capHorsConges > 0 ? staffHorsConges / capHorsConges : 0;
      if (conges > 0) onConges.push({ c, tot: conges });
      if (capHorsConges > 0 && taux < 0.6) under.push({ c, taux, staffHorsConges, capHorsConges });
      else if (taux > 1.2) over.push({ c, taux });
    });
    const projetsSansStaff = filteredProjets.filter(p => {
      if (p._napta) return false;
      if (p.statut !== 'en_cours') return false;
      const t = projectTotals[p.id] || {};
      const tot = periods.reduce((s, pd) => s + (t[pd.key] || 0), 0);
      return tot === 0;
    });
    return {
      under: under.sort((a, b) => a.taux - b.taux),
      over: over.sort((a, b) => b.taux - a.taux),
      onConges: onConges.sort((a, b) => b.tot - a.tot),
      projetsSansStaff,
    };
  }, [filteredCollabs, filteredProjets, agg, projectTotals, periods, gran, year]);

  const shiftWindow = (n) => {
    if (gran === 'jour') setDayAnchor(new Date(dayAnchor.getFullYear(), dayAnchor.getMonth() + n, 1));
    else if (gran === 'semaine') {
      const d = new Date(weekAnchor);
      d.setDate(d.getDate() + n * 7 * 4); // ±4 semaines
      setWeekAnchor(d);
    }
  };
  const resetWindow = () => {
    setDayAnchor(firstOfMonth(new Date()));
    setWeekAnchor(mondayOf(new Date()));
  };

  const windowLabel = useMemo(() => {
    if (gran === 'jour') return dayAnchor.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    if (gran === 'semaine') {
      const first = periods[0]?.key || '';
      const last = periods[periods.length - 1]?.key || '';
      return `${first} → ${last}`;
    }
    return String(year);
  }, [gran, dayAnchor, year, periods]);

  const resetFilters = () => { setFilters({ bu: '', bureau: '', poste: '', client: '', projet: '', statut: '' }); setSearch(''); };
  const hasFilters = Object.values(filters).some(v => v) || search.trim().length > 0;

  // Matérialisation Napta : convertit les lignes napta_staffing en missions +
  // assignments natifs éditables. Dry-run d'abord pour montrer le plan à l'admin.
  const previewMaterialize = async () => {
    setMaterializing(true);
    try {
      const plan = await api.naptaMaterialize(year, true);
      setMaterializePlan(plan);
    } catch (e) {
      showToast('⚠️ ' + (e.message || 'Erreur dry-run matérialisation'));
    } finally { setMaterializing(false); }
  };
  const applyMaterialize = async () => {
    setMaterializing(true);
    try {
      const res = await api.naptaMaterialize(year, false);
      showToast(`✓ ${res.missions_created} missions + ${res.assignments_created} assignments créés`);
      setMaterializePlan(null);
      reload();
    } catch (e) {
      showToast('⚠️ ' + (e.message || 'Erreur matérialisation'));
    } finally { setMaterializing(false); }
  };

  // Cell click handler : ouvre l'édition de cellule pour un couple collab × période
  const onCellClick = (collab, period) => {
    // Collecter tous les assignments natifs qui chevauchent cette période
    const matching = [];
    (assignments || []).forEach(a => {
      if (a.collaborateur_id !== collab.id) return;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      if (overlap[period.key] > 0) matching.push(a);
    });
    const naptaRows = [];
    (synth || []).forEach(a => {
      if (a.collaborateur_id !== collab.id) return;
      const overlap = overlapByPeriod(a.date_debut, a.date_fin, year, gran);
      if (overlap[period.key] > 0) naptaRows.push(a);
    });
    setCellEdit({ collab, period, native: matching, napta: naptaRows });
  };

  return (
    <div>
      <PageHeader
        title="Pilotage staffing"
        subtitle="Vue calendrier — tous collabs, tous projets. Édition cellule ou en bloc."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select value={year} onChange={e => setYear(Number(e.target.value))}
              style={{ padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.84rem' }}>
              {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>Année {y}</option>)}
            </select>
            <button className="btn btn-ghost" onClick={previewMaterialize} disabled={materializing}
              title="Convertir les lignes Napta en missions + assignments natifs éditables">
              🔁 Matérialiser Napta
            </button>
            <button className="btn btn-primary" onClick={() => setBulkEdit({ mode: 'create', preset: filters.projet ? { mission_id: filters.projet } : {} })}>
              ➕ Nouveau staffing
            </button>
          </div>
        }
      />

      {/* KPI condensés */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 }}>
        <Kpi label="Collabs affichés" value={filteredCollabs.length} />
        <Kpi label="Projets affichés" value={filteredProjets.length} />
        <Kpi label={`Taux staffing (${windowLabel})`}
             value={`${Math.round(totalRatio * 100)}%`}
             color={totalRatio >= 0.85 ? 'var(--text-success)' : totalRatio >= 0.6 ? 'var(--orange, #F59E0B)' : 'var(--text-danger)'}
             subtitle={`${totalStaff.toFixed(0)}j / ${totalCap}j`} />
        <Kpi label="À staffer" value={alerts.under.length} color="var(--text-danger)" />
      </div>

      {/* Filtres */}
      <div className="card" style={{ padding: 12, marginBottom: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          placeholder="🔍 Rechercher collab, projet…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ flex: '1 1 220px', minWidth: 180, padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.84rem' }}
        />
        <FilterSelect label="BU" value={filters.bu} onChange={v => setFilters(f => ({ ...f, bu: v }))}
          options={bus.map(b => ({ v: b.id, l: b.nom }))} />
        <FilterSelect label="Bureau" value={filters.bureau} onChange={v => setFilters(f => ({ ...f, bureau: v }))}
          options={bureaux.map(b => ({ v: b.nom, l: b.nom }))} />
        <FilterSelect label="Poste" value={filters.poste} onChange={v => setFilters(f => ({ ...f, poste: v }))}
          options={postes.map(p => ({ v: p, l: p }))} />
        <FilterSelect label="Client" value={filters.client}
          onChange={v => setFilters(f => ({ ...f, client: v, projet: '' }))}
          options={clients.map(c => ({ v: c, l: c }))} />
        <FilterSelect label="Projet" value={filters.projet}
          onChange={v => setFilters(f => ({ ...f, projet: v }))}
          options={Array.from(allProjectsMap.values())
            .filter(p => !filters.client || (p.client_nom || p.client) === filters.client)
            .sort((a, b) => ((a.client_nom || a.client || '') + a.nom).localeCompare((b.client_nom || b.client || '') + b.nom))
            .map(p => ({ v: p.id, l: filters.client ? p.nom : `${p.client_nom || p.client || '—'} · ${p.nom}` }))} />
        <FilterSelect label="Statut projet" value={filters.statut} onChange={v => setFilters(f => ({ ...f, statut: v }))}
          options={[['en_cours','En cours'],['avant_vente','Avant-vente'],['termine','Terminé'],['archive','Archivé']].map(([v,l]) => ({ v, l }))} />
        {hasFilters && (
          <button className="btn btn-ghost btn-sm" onClick={resetFilters} style={{ fontSize: '0.74rem' }}>
            ✕ Réinitialiser
          </button>
        )}
      </div>

      {/* Bandeau alertes */}
      {(alerts.under.length + alerts.over.length + alerts.onConges.length + alerts.projetsSansStaff.length) > 0 && (
        <AlertsBanner
          alerts={alerts}
          onClickCollab={(c) => setDetailCollab(c)}
          onClickProject={(p) => setDetailProject(p)}
        />
      )}

      {/* Toolbar granularité + vue + unité */}
      <div className="card" style={{ padding: 12, marginBottom: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 4, background: 'var(--offwhite)', padding: 4, borderRadius: 10 }}>
          {GRAN_OPTIONS.map(opt => (
            <button key={opt.key} onClick={() => setGran(opt.key)}
              style={{
                padding: '5px 10px', fontSize: '0.72rem', borderRadius: 7, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                background: gran === opt.key ? 'var(--pink)' : 'transparent',
                color: gran === opt.key ? 'white' : 'var(--muted)', fontWeight: 700,
              }}>{opt.label}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 4, background: 'var(--offwhite)', padding: 4, borderRadius: 10 }}>
          <button onClick={() => setViewMode('collab')}
            style={{ padding: '5px 10px', fontSize: '0.72rem', borderRadius: 7, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                     background: viewMode === 'collab' ? 'var(--pink)' : 'transparent',
                     color: viewMode === 'collab' ? 'white' : 'var(--muted)', fontWeight: 700 }}>👥 Par collab</button>
          <button onClick={() => setViewMode('projet')}
            style={{ padding: '5px 10px', fontSize: '0.72rem', borderRadius: 7, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                     background: viewMode === 'projet' ? 'var(--pink)' : 'transparent',
                     color: viewMode === 'projet' ? 'white' : 'var(--muted)', fontWeight: 700 }}>🎯 Par projet</button>
        </div>
        {(gran === 'jour' || gran === 'semaine') && (
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', background: 'var(--offwhite)', padding: 4, borderRadius: 10 }}>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={() => shiftWindow(-1)}>←</button>
            <span style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, color: 'var(--navy)', textTransform: 'capitalize' }}>{windowLabel}</span>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={resetWindow}>Aujourd'hui</button>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={() => shiftWindow(1)}>→</button>
          </div>
        )}
        <div style={{ flex: 1 }} />
        {filters.projet && viewMode === 'collab' && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 700, color: showAvailable ? 'var(--text-success)' : 'var(--navy)', cursor: 'pointer', padding: '5px 10px', borderRadius: 7, background: showAvailable ? 'var(--bg-success)' : 'var(--offwhite)' }}
                 title="Montrer les collabs non staffés sur ce projet mais ayant du bloc dispo sur la fenêtre">
            <input type="checkbox" checked={showAvailable} onChange={e => setShowAvailable(e.target.checked)}
                   style={{ margin: 0 }} />
            💡 Voir les collabs dispos
          </label>
        )}
        <button onClick={toggleUnit} className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }}>
          {unit === 'jours' ? '📊 Jours' : '% Capacité'} ⇄
        </button>
      </div>

      {loading ? (
        <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Chargement du staffing…</div>
      ) : (
        <StaffingTable
          viewMode={viewMode}
          periods={periods}
          collabs={filteredCollabs}
          availableCollabs={availableCollabs}
          projets={filteredProjets}
          agg={agg}
          projectTotals={projectTotals}
          totalsByPeriod={totalsByPeriod}
          capacityFor={capacityFor}
          workDays={(k) => workDaysInPeriod(gran, k, year)}
          unit={unit}
          onCellClick={onCellClick}
          onCollabClick={setDetailCollab}
          onProjectClick={setDetailProject}
          onStaffAvailable={(c) => setBulkEdit({ mode: 'create', preset: { collaborateur_id: c.id, mission_id: filters.projet } })}
        />
      )}

      {/* Modales */}
      {cellEdit && (
        <CellEditModal
          data={cellEdit}
          projets={billableProjets}
          scopeProjetId={filters.projet || null}
          onClose={() => setCellEdit(null)}
          onSaved={() => { setCellEdit(null); reload(); showToast('Staffing mis à jour'); }}
          onBulkAdd={(preset) => { setCellEdit(null); setBulkEdit({ mode: 'create', preset: { ...preset, ...(filters.projet ? { mission_id: filters.projet } : {}) } }); }}
          onBulkEdit={(a) => { setCellEdit(null); setBulkEdit({ mode: 'edit', assignment: a }); }}
          showToast={showToast}
        />
      )}

      {bulkEdit && (
        <BulkAssignmentModal
          data={bulkEdit}
          collabs={collabs}
          projets={billableProjets}
          onClose={() => setBulkEdit(null)}
          onSaved={() => { setBulkEdit(null); reload(); showToast('Staffing enregistré'); }}
          showToast={showToast}
        />
      )}

      {detailCollab && (
        <CollabMissionsModal
          collab={detailCollab}
          projets={filteredProjets}
          agg={agg}
          periods={periods}
          workDays={(k) => workDaysInPeriod(gran, k, year)}
          unit={unit}
          onClose={() => setDetailCollab(null)}
          onEditBlock={(a) => { setDetailCollab(null); setBulkEdit({ mode: 'edit', assignment: a }); }}
          onAddBlock={() => { setBulkEdit({ mode: 'create', preset: { collaborateur_id: detailCollab.id } }); setDetailCollab(null); }}
          onOpenFicheRH={() => { navigate(`/admin/collaborateurs/${detailCollab.id}`); }}
          assignments={assignments}
        />
      )}

      {materializePlan && (
        <Modal open onClose={() => setMaterializePlan(null)} title={`Matérialiser Napta — ${year}`}>
          <div style={{ fontSize: '0.85rem', color: 'var(--muted)', marginBottom: 12, lineHeight: 1.5 }}>
            Convertit les lignes Napta importées en <strong>missions + assignments natifs</strong> éditables.
            Après cette opération, l'admin peut modifier le staffing issu de Napta directement depuis cette page.
            Idempotent : relancer n'écrase pas les données déjà matérialisées.
          </div>
          <div style={{ padding: 14, background: 'var(--bg-info)', borderRadius: 10, color: 'var(--text-info)', marginBottom: 14 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>Plan</div>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: '0.86rem' }}>
              <li><strong>{materializePlan.missions_created}</strong> missions à créer <span style={{ color: 'var(--muted)' }}>({materializePlan.missions_existing} déjà en base)</span></li>
              <li><strong>{materializePlan.assignments_created}</strong> assignments à créer <span style={{ color: 'var(--muted)' }}>({materializePlan.assignments_existing} déjà en base)</span></li>
            </ul>
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={() => setMaterializePlan(null)} disabled={materializing}>Annuler</button>
            <button className="btn btn-primary" onClick={applyMaterialize} disabled={materializing || (materializePlan.missions_created + materializePlan.assignments_created === 0)}>
              {materializing ? 'Matérialisation…' : '✓ Appliquer'}
            </button>
          </div>
        </Modal>
      )}

      {detailProject && (
        <ProjectTeamModal
          project={detailProject}
          collabs={collabs}
          agg={agg}
          periods={periods}
          workDays={(k) => workDaysInPeriod(gran, k, year)}
          unit={unit}
          onClose={() => setDetailProject(null)}
          onEditBlock={(a) => { setDetailProject(null); setBulkEdit({ mode: 'edit', assignment: a }); }}
          onAddBlock={() => { setBulkEdit({ mode: 'create', preset: { mission_id: detailProject.id } }); setDetailProject(null); }}
          assignments={assignments}
        />
      )}
    </div>
  );
}

// ─── CONSTANTES & HELPERS CALENDRIER ───────────────────────────────────

const GRAN_OPTIONS = [
  { key: 'jour', label: 'Jour' },
  { key: 'semaine', label: 'Semaine' },
  { key: 'mois', label: 'Mois' },
  { key: 'trimestre', label: 'Trimestre' },
];

function mondayOf(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1 - day);
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function firstOfMonth(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return { year: d.getUTCFullYear(), week: weekNum };
}

/** Pour semaine : fenêtre glissante de 10 semaines autour de weekAnchor. */
function periodsFor(gran, year, dayAnchor, weekAnchor) {
  if (gran === 'jour') {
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
  if (gran === 'semaine') {
    const start = weekAnchor || mondayOf(new Date());
    const base = new Date(start);
    base.setDate(base.getDate() - 7 * 2); // -2 semaines
    const out = [];
    for (let i = 0; i < 10; i++) {
      const w = new Date(base);
      w.setDate(w.getDate() + i * 7);
      const { year: wy, week } = isoWeek(w);
      const end = new Date(w); end.setDate(end.getDate() + 4);
      const label = `W${String(week).padStart(2,'0')}`;
      const sub = `${String(w.getDate()).padStart(2,'0')}/${String(w.getMonth()+1).padStart(2,'0')}`;
      out.push({ key: `${wy}-W${String(week).padStart(2,'0')}`, label, sub, start: w, end });
    }
    return out;
  }
  if (gran === 'trimestre') return ['T1','T2','T3','T4'].map(t => ({ key: t, label: t }));
  if (gran === 'mois') {
    return Array.from({ length: 12 }, (_, i) => ({
      key: `${year}-${String(i+1).padStart(2,'0')}`,
      label: new Date(year, i, 1).toLocaleDateString('fr-FR', { month: 'short' }),
    }));
  }
  return [];
}

function periodKeyFor(gran, date, year) {
  if (gran === 'jour') return dayKey(date);
  if (gran === 'trimestre') {
    if (date.getFullYear() !== year) return null;
    return `T${Math.floor(date.getMonth() / 3) + 1}`;
  }
  if (gran === 'mois') {
    if (date.getFullYear() !== year) return null;
    return `${year}-${String(date.getMonth()+1).padStart(2,'0')}`;
  }
  // semaine : clé universelle year-W##
  const { year: wy, week } = isoWeek(date);
  return `${wy}-W${String(week).padStart(2,'0')}`;
}

function workDaysInPeriod(gran, periodKey, year) {
  if (gran === 'jour') return 1;
  let from, to;
  if (gran === 'trimestre') {
    const q = Number(periodKey.slice(1)) - 1;
    from = new Date(year, q*3, 1); to = new Date(year, q*3+3, 0);
  } else if (gran === 'mois') {
    const [, m] = periodKey.split('-').map(Number);
    from = new Date(year, m-1, 1); to = new Date(year, m, 0);
  } else {
    // semaine
    const [yStr, wStr] = periodKey.split('-W');
    const w = Number(wStr);
    const y = Number(yStr);
    const jan4 = new Date(y, 0, 4);
    const jan4Day = (jan4.getDay() + 6) % 7;
    const mondayW1 = new Date(y, 0, 4 - jan4Day);
    from = new Date(mondayW1); from.setDate(from.getDate() + (w-1)*7);
    to = new Date(from); to.setDate(to.getDate() + 6);
  }
  let c = 0;
  for (let d = new Date(from); d <= to; d.setDate(d.getDate()+1)) {
    const g = d.getDay(); if (g !== 0 && g !== 6) c++;
  }
  return c;
}

/** Jours ouvrés chevauchés par période pour un intervalle [date_debut, date_fin]. */
function overlapByPeriod(dateDebut, dateFin, year, gran) {
  const out = {};
  const scopeStart = gran === 'semaine' || gran === 'jour'
    ? new Date(year - 1, 0, 1)  // élargit un peu pour semaines glissantes
    : new Date(year, 0, 1);
  const scopeEnd = gran === 'semaine' || gran === 'jour'
    ? new Date(year + 1, 11, 31)
    : new Date(year, 11, 31);
  const start = dateDebut ? new Date(dateDebut) : scopeStart;
  const end = dateFin ? new Date(dateFin) : scopeEnd;
  const effStart = start > scopeStart ? start : scopeStart;
  const effEnd = end < scopeEnd ? end : scopeEnd;
  if (effStart > effEnd) return out;
  for (let d = new Date(effStart); d <= effEnd; d.setDate(d.getDate()+1)) {
    const g = d.getDay(); if (g === 0 || g === 6) continue;
    const k = periodKeyFor(gran, d, year);
    if (!k) continue;
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

// ─── COMPOSANTS ───────────────────────────────────────────────────────

function Kpi({ label, value, color, subtitle }) {
  return (
    <div className="card" style={{ padding: 12 }}>
      <div style={{ fontSize: '1.5rem', fontWeight: 700, color: color || 'var(--navy)', lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>{label}</div>
      {subtitle && <div style={{ fontSize: '0.74rem', color: 'var(--muted)', marginTop: 2 }}>{subtitle}</div>}
    </div>
  );
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ padding: '7px 10px', fontSize: '0.82rem', borderRadius: 8, border: '1.5px solid var(--lavender)', background: value ? 'var(--bg-accent)' : 'var(--white)', color: 'var(--navy)', fontWeight: value ? 700 : 400 }}>
      <option value="">— {label} —</option>
      {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}

function AlertsBanner({ alerts, onClickCollab, onClickProject }) {
  const { under, over, onConges, projetsSansStaff } = alerts;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8, marginBottom: 14 }}>
      {under.length > 0 && (
        <AlertBox icon="🚨" title={`À staffer · ${under.length}`} color="var(--text-warning)" bg="var(--bg-warning)">
          {under.slice(0, 6).map(({ c, taux }) => (
            <Chip key={c.id} onClick={() => onClickCollab(c)} c={c}
              right={<span style={{ background: taux < 0.3 ? 'var(--text-danger)' : 'var(--orange, #F59E0B)', color: 'white', borderRadius: 99, padding: '0 6px', fontSize: '0.66rem', fontWeight: 800 }}>{Math.round(taux*100)}%</span>}
            />
          ))}
          {under.length > 6 && <span style={{ fontSize: '0.72rem', color: 'var(--muted)', alignSelf: 'center' }}>+ {under.length - 6}</span>}
        </AlertBox>
      )}
      {over.length > 0 && (
        <AlertBox icon="🔥" title={`Sur-staffés · ${over.length}`} color="var(--text-danger)" bg="var(--bg-danger)">
          {over.slice(0, 6).map(({ c, taux }) => (
            <Chip key={c.id} onClick={() => onClickCollab(c)} c={c}
              right={<span style={{ background: 'var(--text-danger)', color: 'white', borderRadius: 99, padding: '0 6px', fontSize: '0.66rem', fontWeight: 800 }}>{Math.round(taux*100)}%</span>}
            />
          ))}
          {over.length > 6 && <span style={{ fontSize: '0.72rem', color: 'var(--muted)', alignSelf: 'center' }}>+ {over.length - 6}</span>}
        </AlertBox>
      )}
      {onConges.length > 0 && (
        <AlertBox icon="🏖️" title={`En congés · ${onConges.length}`} color="var(--text-info)" bg="var(--bg-info)">
          {onConges.slice(0, 6).map(({ c, tot }) => (
            <Chip key={c.id} onClick={() => onClickCollab(c)} c={c}
              right={<span style={{ background: 'var(--text-info)', color: 'white', borderRadius: 99, padding: '0 6px', fontSize: '0.66rem', fontWeight: 800 }}>{tot.toFixed(1).replace('.0','').replace('.',',')}j</span>}
            />
          ))}
          {onConges.length > 6 && <span style={{ fontSize: '0.72rem', color: 'var(--muted)', alignSelf: 'center' }}>+ {onConges.length - 6}</span>}
        </AlertBox>
      )}
      {projetsSansStaff.length > 0 && (
        <AlertBox icon="📭" title={`Projets sans staff · ${projetsSansStaff.length}`} color="var(--muted)" bg="var(--grey-50)">
          {projetsSansStaff.slice(0, 5).map(p => (
            <button key={p.id} onClick={() => onClickProject(p)}
              style={{ display: 'inline-flex', alignItems: 'center', padding: '4px 10px', borderRadius: 999, background: 'var(--white)', border: 'none', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, color: 'var(--navy)', fontFamily: 'inherit' }}>
              {p.nom}
            </button>
          ))}
          {projetsSansStaff.length > 5 && <span style={{ fontSize: '0.72rem', color: 'var(--muted)', alignSelf: 'center' }}>+ {projetsSansStaff.length - 5}</span>}
        </AlertBox>
      )}
    </div>
  );
}

function AlertBox({ icon, title, color, bg, children }) {
  return (
    <div style={{ padding: 10, borderRadius: 10, background: bg, borderLeft: `4px solid ${color}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <span style={{ fontSize: '1rem' }}>{icon}</span>
        <span style={{ fontWeight: 700, color, fontSize: '0.8rem' }}>{title}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{children}</div>
    </div>
  );
}

function Chip({ c, right, onClick }) {
  return (
    <button onClick={onClick}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px 3px 4px', borderRadius: 999, background: 'var(--white)', border: 'none', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700, color: 'var(--navy)', fontFamily: 'inherit', boxShadow: '0 1px 2px rgba(0,0,0,0.06)' }}>
      <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={16} />
      {c.prenom} {c.nom?.charAt(0) || ''}.
      {right}
    </button>
  );
}

// ─── TABLEAU PRINCIPAL ───────────────────────────────────────────────

function StaffingTable({ viewMode, periods, collabs, availableCollabs = [], projets, agg, projectTotals, totalsByPeriod, capacityFor, workDays, unit, onCellClick, onCollabClick, onProjectClick, onStaffAvailable }) {
  const nCols = periods.length;

  const fmtVal = (j, periodKey) => {
    if (!j || j <= 0) return '—';
    if (unit === 'pct') {
      const cap = workDays(periodKey);
      return cap > 0 ? `${Math.round((j / cap) * 100)}%` : '—';
    }
    return j.toFixed(1).replace(/\.0$/, '').replace('.', ',');
  };
  const colorFor = (j, periodKey) => {
    if (!j || j <= 0) return { bg: 'transparent', c: 'var(--grey-300)' };
    const cap = workDays(periodKey);
    const pct = cap > 0 ? j / cap : 0;
    if (pct < 0.5) return { bg: 'var(--warning-50)', c: 'var(--warning-700)' };
    if (pct <= 1.2) return { bg: 'var(--success-50)', c: 'var(--success-700)' };
    return { bg: 'var(--bg-danger)', c: 'var(--text-danger)' };
  };

  // Regroupement par client en mode projet
  const clientGroups = useMemo(() => {
    if (viewMode !== 'projet') return [];
    const map = new Map();
    projets.forEach(p => {
      const key = p.client_nom || p.client || '(sans client)';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [viewMode, projets]);

  const sumRow = (map) => periods.reduce((s, p) => s + (map?.[p.key] || 0), 0);

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ overflowX: 'auto', maxHeight: 'calc(100vh - 340px)' }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem', minWidth: 760 }}>
          <thead style={{ position: 'sticky', top: 0, zIndex: 3 }}>
            <tr>
              <th style={thSticky}>{viewMode === 'collab' ? 'Consultant' : 'Client / Projet'}</th>
              {periods.map(p => (
                <th key={p.key} style={thPeriod}>
                  {p.sub && <div style={{ fontSize: '0.56rem', color: 'var(--muted)', fontWeight: 400 }}>{p.sub}</div>}
                  {p.label}
                </th>
              ))}
              <th style={thTotal}>Total</th>
            </tr>
            <tr style={{ background: 'var(--bg-highlight)' }}>
              <td style={{ ...tdSticky, background: 'var(--bg-highlight)', fontWeight: 700, color: 'var(--navy)', fontSize: '0.72rem', textTransform: 'uppercase' }}>Total</td>
              {periods.map(p => {
                const j = totalsByPeriod[p.key] || 0;
                const cap = capacityFor(p.key);
                const pct = cap > 0 ? j / cap : 0;
                const col = pct >= 0.85 ? 'var(--text-success)' : pct >= 0.6 ? 'var(--orange, #F59E0B)' : pct > 0 ? 'var(--text-danger)' : 'var(--grey-300)';
                return (
                  <td key={p.key} style={{ ...tdCell, background: 'var(--bg-highlight)' }}>
                    <div style={{ color: col, fontWeight: 700, fontSize: '0.72rem' }} title={`${j.toFixed(1)}j sur ${cap}j`}>
                      {unit === 'pct' ? `${Math.round(pct*100)}%` : `${j.toFixed(0)}/${cap}`}
                    </div>
                  </td>
                );
              })}
              <td style={{ ...tdTotal, background: 'var(--bg-highlight)' }}>{periods.reduce((s, p) => s + (totalsByPeriod[p.key] || 0), 0).toFixed(0)}j</td>
            </tr>
          </thead>
          <tbody>
            {viewMode === 'collab' ? (
              <>
                {collabs.length === 0 && availableCollabs.length === 0 && (
                  <tr><td colSpan={nCols + 2} style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun collab pour ces filtres.</td></tr>
                )}
                {collabs.map(c => {
                  const map = agg.byCollab[c.id] || {};
                  const tot = sumRow(map);
                  return (
                    <tr key={c.id}>
                      <td style={tdSticky}
                          onClick={() => onCollabClick(c)}
                          onMouseOver={e => e.currentTarget.style.background = 'var(--hover-row, #F6F5F3)'}
                          onMouseOut={e => e.currentTarget.style.background = 'var(--white)'}
                          >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                          <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={26} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.84rem', display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
                              <span>{c.prenom} {c.nom}</span>
                              <PartnerBadge collab={c} />
                            </div>
                            {c.poste && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{c.poste}</div>}
                          </div>
                        </div>
                      </td>
                      {periods.map(p => {
                        const j = map[p.key] || 0;
                        const { bg, c: col } = colorFor(j, p.key);
                        return (
                          <td key={p.key} style={tdCell}
                              onClick={() => onCellClick(c, p)}
                              title="Clic : éditer cette cellule">
                            <div style={{ background: bg, color: col, borderRadius: 6, padding: '3px 0', fontWeight: 500, cursor: 'pointer' }}>
                              {fmtVal(j, p.key)}
                            </div>
                          </td>
                        );
                      })}
                      <td style={tdTotal}>{tot.toFixed(0)}j</td>
                    </tr>
                  );
                })}
                {availableCollabs.length > 0 && (
                  <>
                    <tr style={{ background: 'var(--bg-success)' }}>
                      <td colSpan={nCols + 2} style={{ padding: '8px 14px', fontWeight: 700, color: 'var(--text-success)', fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.06em', borderTop: '2px solid var(--text-success)' }}>
                        💡 Collabs dispos sur la fenêtre (non staffés sur ce projet) · {availableCollabs.length}
                      </td>
                    </tr>
                    {availableCollabs.map(({ collab: c, pct }) => {
                      const map = agg.byCollab[c.id] || {};
                      const tot = sumRow(map);
                      return (
                        <tr key={'avail-' + c.id} style={{ background: 'rgba(16, 185, 129, 0.04)' }}>
                          <td style={{ ...tdSticky, background: 'rgba(16, 185, 129, 0.04)' }}
                              onClick={() => onCollabClick(c)}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                              <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={26} />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                                  {c.prenom} {c.nom}
                                  <span style={{ padding: '1px 6px', borderRadius: 99, fontSize: '0.62rem', fontWeight: 800, background: 'var(--text-success)', color: 'white' }}>
                                    {Math.round(pct * 100)}% occupé
                                  </span>
                                </div>
                                {c.poste && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{c.poste}</div>}
                              </div>
                              <button
                                onClick={(e) => { e.stopPropagation(); onStaffAvailable && onStaffAvailable(c); }}
                                className="btn btn-primary btn-sm"
                                style={{ fontSize: '0.7rem', padding: '3px 10px' }}
                                title="Staffer ce collab sur le projet filtré">
                                ➕ Staffer
                              </button>
                            </div>
                          </td>
                          {periods.map(p => {
                            const j = map[p.key] || 0;
                            const cap = workDays(p.key);
                            const periodPct = cap > 0 ? j / cap : 0;
                            const dispo = cap - j;
                            const bgCell = periodPct < 0.5 ? 'rgba(16, 185, 129, 0.15)' : 'transparent';
                            return (
                              <td key={p.key} style={{ ...tdCell, background: bgCell }}
                                  onClick={() => onCellClick(c, p)}
                                  title={`Dispo : ${Math.max(0, dispo).toFixed(1)}j sur ${cap}j. Clic : staffer`}>
                                <div style={{ color: periodPct < 0.5 ? 'var(--text-success)' : 'var(--grey-300)', fontWeight: 500, cursor: 'pointer' }}>
                                  {j > 0 ? fmtVal(j, p.key) : '○'}
                                </div>
                              </td>
                            );
                          })}
                          <td style={tdTotal}>{tot.toFixed(0)}j</td>
                        </tr>
                      );
                    })}
                  </>
                )}
              </>
            ) : (
              /* Vue par projet (groupée par client) */
              clientGroups.length === 0 ? (
                <tr><td colSpan={nCols + 2} style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun projet pour ces filtres.</td></tr>
              ) : clientGroups.map(([client, list]) => (
                <React.Fragment key={client}>
                  <tr style={{ background: 'var(--grey-50)' }}>
                    <td style={{ ...tdSticky, background: 'var(--grey-50)', fontWeight: 700, color: 'var(--navy)' }}>🏢 {client} <span style={{ fontSize: '0.68rem', color: 'var(--muted)', fontWeight: 500 }}>({list.length})</span></td>
                    <td colSpan={nCols + 1} />
                  </tr>
                  {list.map(p => {
                    const t = projectTotals[p.id] || {};
                    const projTot = sumRow(t);
                    return (
                      <tr key={p.id}>
                        <td style={tdSticky}
                            onClick={() => onProjectClick(p)}
                            onMouseOver={e => e.currentTarget.style.background = 'var(--hover-row, #F6F5F3)'}
                            onMouseOut={e => e.currentTarget.style.background = 'var(--white)'}
                            >
                          <div style={{ paddingLeft: 12, cursor: 'pointer' }}>
                            <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.82rem' }}>
                              {p.nom} {p._napta && <span style={{ fontSize: '0.62rem', color: 'var(--muted)' }}>(Napta)</span>}
                            </div>
                            {p.statut && (
                              <Badge type={p.statut === 'en_cours' ? 'green' : p.statut === 'avant_vente' ? 'orange' : p.statut === 'termine' ? 'navy' : 'gray'}>
                                {p.statut.replace('_','-')}
                              </Badge>
                            )}
                          </div>
                        </td>
                        {periods.map(pd => {
                          const j = t[pd.key] || 0;
                          const { bg, c: col } = colorFor(j, pd.key);
                          return (
                            <td key={pd.key} style={tdCell}
                                onClick={() => onProjectClick(p)}
                                title="Clic : équipe & édition sur ce projet">
                              <div style={{ background: bg, color: col, borderRadius: 6, padding: '3px 0', fontWeight: 500, cursor: 'pointer' }}>
                                {fmtVal(j, pd.key)}
                              </div>
                            </td>
                          );
                        })}
                        <td style={tdTotal}>{projTot.toFixed(0)}j</td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '8px 14px', fontSize: '0.7rem', color: 'var(--muted)', borderTop: '1px solid var(--grey-100)' }}>
        {viewMode === 'collab' ? 'Clic sur une cellule → éditer. Clic sur un nom → détail missions.' : 'Clic sur une ligne ou une cellule → équipe & édition.'}
      </div>
    </div>
  );
}

// ─── MODALE ÉDITION CELLULE ───────────────────────────────────────────

function CellEditModal({ data, projets, onClose, onSaved, onBulkAdd, onBulkEdit, showToast }) {
  const { collab, period, native, napta } = data;
  const [loading, setLoading] = useState(false);

  const remove = async (a) => {
    if (!confirm(`Supprimer le staffing de ${collab.prenom} ${collab.nom} sur ${a.missions?.nom || 'ce projet'} (${a.date_debut} → ${a.date_fin}) ?`)) return;
    setLoading(true);
    try { await api.deleteAssignment(a.id); onSaved(); }
    catch (e) { showToast('⚠️ ' + (e.message || 'Erreur suppression')); setLoading(false); }
  };

  return (
    <Modal open onClose={onClose} title={`${collab.prenom} ${collab.nom} · ${period.label}${period.sub ? ' (' + period.sub + ')' : ''}`}>
      <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 12 }}>
        Édition du staffing sur cette période. Les lignes natives sont modifiables ; les lignes Napta sont lecture seule (créer un assignment natif par-dessus pour override).
      </div>

      {native.length === 0 && napta.length === 0 && (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', background: 'var(--offwhite)', borderRadius: 10 }}>
          Aucun staffing sur cette cellule.
        </div>
      )}

      {native.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--navy)', marginBottom: 6 }}>
            Natifs ({native.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {native.map(a => {
              const projet = projets.find(p => p.id === a.mission_id);
              return (
                <div key={a.id} className="card" style={{ padding: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.85rem' }}>{projet?.nom || 'Projet'}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                      {a.date_debut} → {a.date_fin || '…'} · {Number(a.jours_par_semaine || 0).toFixed(1).replace(/\.0$/,'')}j/sem
                      {a.role && ` · ${a.role}`}
                    </div>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => onBulkEdit(a)} disabled={loading}>✏️ Modifier</button>
                  <button type="button" aria-label="Retirer le staffing" className="btn btn-danger btn-sm" onClick={() => remove(a)} disabled={loading}>🗑</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {napta.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
            Napta — lecture seule ({napta.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {napta.map((a, i) => (
              <div key={i} style={{ padding: 10, background: 'var(--offwhite)', borderRadius: 8, fontSize: '0.82rem' }}>
                <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{a.mission?.nom || 'Projet Napta'}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                  {a.date_debut} → {a.date_fin} · {Number(a.jours_par_semaine || 0).toFixed(1).replace(/\.0$/,'')}j/sem
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center', marginTop: 16, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={() => onBulkAdd({ collaborateur_id: collab.id })}>
          ➕ Ajouter un staffing
        </button>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}

// ─── MODALE AJOUT / MODIF EN BLOC ─────────────────────────────────────

function BulkAssignmentModal({ data, collabs, projets, onClose, onSaved, showToast }) {
  const isEdit = data.mode === 'edit';
  const existing = data.assignment;
  const preset = data.preset || {};
  const [form, setForm] = useState({
    mission_id: existing?.mission_id || preset.mission_id || '',
    collaborateur_id: existing?.collaborateur_id || preset.collaborateur_id || '',
    date_debut: existing?.date_debut || preset.date_debut || '',
    date_fin: existing?.date_fin || preset.date_fin || '',
    jours_par_semaine: existing?.jours_par_semaine ?? 5,
    taux_staffing: existing?.taux_staffing ?? 100,
    role: existing?.role || '',
    notes: existing?.notes || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const setJps = (v) => {
    const n = Math.max(0, Math.min(5, Number(v) || 0));
    setForm(f => ({ ...f, jours_par_semaine: n, taux_staffing: Math.round(n / 5 * 100) }));
  };
  const setTaux = (v) => {
    const n = Math.max(0, Math.min(100, Number(v) || 0));
    setForm(f => ({ ...f, taux_staffing: n, jours_par_semaine: Math.round((n / 100 * 5) * 10) / 10 }));
  };

  const submit = async (e) => {
    e?.preventDefault?.();
    setError(null);
    if (!form.mission_id) return setError('Projet requis');
    if (!form.collaborateur_id) return setError('Collaborateur requis');
    if (!form.date_debut) return setError('Date de début requise');
    setSaving(true);
    try {
      const body = {
        mission_id: form.mission_id,
        collaborateur_id: form.collaborateur_id,
        date_debut: form.date_debut,
        date_fin: form.date_fin || null,
        jours_par_semaine: Number(form.jours_par_semaine) || 0,
        taux_staffing: Number(form.taux_staffing) || 0,
        role: form.role || null,
        notes: form.notes || null,
      };
      if (isEdit) await api.updateAssignment(existing.id, body);
      else await api.createAssignment(body);
      onSaved();
    } catch (e) {
      setError(e.message || 'Erreur');
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    if (!confirm('Supprimer cet assignment ?')) return;
    setSaving(true);
    try { await api.deleteAssignment(existing.id); onSaved(); }
    catch (e) { setError(e.message || 'Erreur'); setSaving(false); }
  };

  return (
    <Modal open onClose={onClose} title={isEdit ? 'Modifier un staffing' : 'Nouveau staffing'}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="form-field">
          <label>Collaborateur *</label>
          <select value={form.collaborateur_id} onChange={e => setForm(f => ({ ...f, collaborateur_id: e.target.value }))} required>
            <option value="">— choisir —</option>
            {[...collabs].sort((a,b)=> (a.nom||'').localeCompare(b.nom||'')).map(c => (
              <option key={c.id} value={c.id}>{c.prenom} {c.nom} {c.poste ? `· ${c.poste}` : ''}</option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>Projet *</label>
          <select value={form.mission_id} onChange={e => setForm(f => ({ ...f, mission_id: e.target.value }))} required>
            <option value="">— choisir —</option>
            {[...projets].sort((a,b)=> ((a.client_nom||a.client||'')+a.nom).localeCompare((b.client_nom||b.client||'')+b.nom)).map(p => (
              <option key={p.id} value={p.id}>{p.client_nom || p.client || '—'} · {p.nom}</option>
            ))}
          </select>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="form-field">
            <label>Date début *</label>
            <input type="date" value={form.date_debut} onChange={e => setForm(f => ({ ...f, date_debut: e.target.value }))} required />
          </div>
          <div className="form-field">
            <label>Date fin</label>
            <input type="date" value={form.date_fin || ''} onChange={e => setForm(f => ({ ...f, date_fin: e.target.value }))} />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="form-field">
            <label>Jours / semaine</label>
            <input type="number" min="0" max="5" step="0.5" value={form.jours_par_semaine} onChange={e => setJps(e.target.value)} />
          </div>
          <div className="form-field">
            <label>% staffing</label>
            <input type="number" min="0" max="100" step="5" value={form.taux_staffing} onChange={e => setTaux(e.target.value)} />
          </div>
        </div>
        <div className="form-field">
          <label>Rôle (optionnel)</label>
          <input type="text" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} placeholder="ex. Lead dev, PM…" />
        </div>
        <div className="form-field">
          <label>Notes (optionnel)</label>
          <textarea rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>

        {error && <div style={{ padding: 8, background: 'var(--bg-danger)', color: 'var(--text-danger)', borderRadius: 6, fontSize: '0.82rem' }}>⚠ {error}</div>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', marginTop: 8 }}>
          <div>
            {isEdit && <button type="button" className="btn btn-danger" onClick={remove} disabled={saving}>🗑 Supprimer</button>}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>Annuler</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? '…' : (isEdit ? '✓ Enregistrer' : '➕ Créer')}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

// ─── MODALE DÉTAIL COLLAB (missions sur la fenêtre) ──────────────────

function CollabMissionsModal({ collab, projets, agg, periods, workDays, unit, onClose, onEditBlock, onAddBlock, onOpenFicheRH, assignments }) {
  const fmtVal = (j, k) => {
    if (!j) return '—';
    if (unit === 'pct') { const cap = workDays(k); return cap > 0 ? `${Math.round((j/cap)*100)}%` : '—'; }
    return j.toFixed(1).replace(/\.0$/, '').replace('.', ',');
  };
  const rows = [];
  projets.forEach(p => {
    const map = (agg.byProject[p.id] || {})[collab.id] || {};
    const total = periods.reduce((s, pd) => s + (map[pd.key] || 0), 0);
    if (total > 0) rows.push({ p, map, total });
  });
  const congesMap = (agg.byProject['conges'] || {})[collab.id] || {};
  const congesTotal = periods.reduce((s, p) => s + (congesMap[p.key] || 0), 0);
  rows.sort((a, b) => b.total - a.total);

  const ownNative = (assignments || []).filter(a => a.collaborateur_id === collab.id);

  return (
    <Modal open onClose={onClose} title={`${collab.prenom} ${collab.nom}`} wide>
      <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 12 }}>
        {collab.poste || '—'}{collab.bureau ? ` · ${collab.bureau}` : ''}
      </div>

      <div style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary btn-sm" onClick={onAddBlock}>➕ Ajouter un staffing à ce collab</button>
        {onOpenFicheRH && (
          <button className="btn btn-ghost btn-sm" onClick={onOpenFicheRH} title="Ouvrir sa fiche RH complète">
            👤 Voir sa fiche complète
          </button>
        )}
      </div>

      {rows.length === 0 && congesTotal === 0 ? (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun staffing sur la fenêtre.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem' }}>
            <thead>
              <tr>
                <th style={thSticky}>Projet</th>
                {periods.map(p => <th key={p.key} style={thPeriod}>{p.label}</th>)}
                <th style={thTotal}>Total</th>
                <th style={{ ...thTotal, borderLeft: 'none', minWidth: 110 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, map, total }) => {
                const nativeAssign = ownNative.find(a => a.mission_id === p.id);
                return (
                  <tr key={p.id}>
                    <td style={tdSticky}>
                      <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{p.nom}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>{p.client_nom || p.client || '—'}{p._napta && <span> · Napta</span>}</div>
                    </td>
                    {periods.map(pd => <td key={pd.key} style={tdCell}>{fmtVal(map[pd.key] || 0, pd.key)}</td>)}
                    <td style={tdTotal}>{total.toFixed(1).replace(/\.0$/,'')}j</td>
                    <td style={{ ...tdTotal, borderLeft: 'none', fontWeight: 400 }}>
                      {nativeAssign ? (
                        <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.7rem' }} onClick={() => onEditBlock(nativeAssign)}>✏️ Modifier</button>
                      ) : <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>Napta</span>}
                    </td>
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
                  <td style={{ ...tdTotal, background: 'var(--bg-info)' }}>{congesTotal.toFixed(1).replace(/\.0$/,'')}j</td>
                  <td style={{ ...tdTotal, background: 'var(--bg-info)', borderLeft: 'none' }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

// ─── MODALE DÉTAIL PROJET (équipe sur la fenêtre + édition) ──────────

function ProjectTeamModal({ project, collabs, agg, periods, workDays, unit, onClose, onEditBlock, onAddBlock, assignments }) {
  const fmtVal = (j, k) => {
    if (!j) return '—';
    if (unit === 'pct') { const cap = workDays(k); return cap > 0 ? `${Math.round((j/cap)*100)}%` : '—'; }
    return j.toFixed(1).replace(/\.0$/, '').replace('.', ',');
  };
  const byCollab = agg.byProject[project.id] || {};
  const rows = Object.entries(byCollab).map(([cid, map]) => {
    const c = collabs.find(x => x.id === cid);
    const total = periods.reduce((s, p) => s + (map[p.key] || 0), 0);
    return { c, cid, map, total };
  }).filter(r => r.total > 0).sort((a, b) => b.total - a.total);

  const projectAssignments = (assignments || []).filter(a => a.mission_id === project.id);

  return (
    <Modal open onClose={onClose} title={project.nom} wide>
      <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 12 }}>
        Client : <strong style={{ color: 'var(--navy)' }}>{project.client_nom || project.client || '—'}</strong>
        {project.statut && <> · <Badge type={project.statut === 'en_cours' ? 'green' : project.statut === 'avant_vente' ? 'orange' : 'navy'}>{project.statut.replace('_','-')}</Badge></>}
      </div>

      {!project._napta && (
        <div style={{ marginBottom: 12 }}>
          <button className="btn btn-primary btn-sm" onClick={onAddBlock}>➕ Staffer un collab sur ce projet</button>
        </div>
      )}

      {rows.length === 0 ? (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucune équipe staffée sur la fenêtre.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem' }}>
            <thead>
              <tr>
                <th style={thSticky}>Collaborateur</th>
                {periods.map(p => <th key={p.key} style={thPeriod}>{p.label}</th>)}
                <th style={thTotal}>Total</th>
                <th style={{ ...thTotal, borderLeft: 'none', minWidth: 110 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, cid, map, total }) => {
                const nativeAssign = projectAssignments.find(a => a.collaborateur_id === cid);
                return (
                  <tr key={cid}>
                    <td style={tdSticky}>
                      {c ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={24} />
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{c.prenom} {c.nom}</div>
                            {c.poste && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{c.poste}</div>}
                          </div>
                        </div>
                      ) : <span style={{ color: 'var(--muted)' }}>Collab inconnu</span>}
                    </td>
                    {periods.map(p => <td key={p.key} style={tdCell}>{fmtVal(map[p.key] || 0, p.key)}</td>)}
                    <td style={tdTotal}>{total.toFixed(1).replace(/\.0$/,'')}j</td>
                    <td style={{ ...tdTotal, borderLeft: 'none', fontWeight: 400 }}>
                      {nativeAssign ? (
                        <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.7rem' }} onClick={() => onEditBlock(nativeAssign)}>✏️ Modifier</button>
                      ) : <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>Napta</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

// ─── STYLES TABLEAU ──────────────────────────────────────────────────

const thSticky = {
  padding: '10px 14px', textAlign: 'left', position: 'sticky', left: 0,
  background: 'var(--grey-50)', zIndex: 2, minWidth: 220,
  borderBottom: '2px solid var(--grey-100)', fontSize: '0.74rem', textTransform: 'uppercase',
  letterSpacing: '0.04em', color: 'var(--grey-600)',
};
const thPeriod = {
  padding: '8px 6px', textAlign: 'center', color: 'var(--grey-600)', fontSize: '0.62rem',
  textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '2px solid var(--grey-100)',
  background: 'var(--grey-50)', minWidth: 54,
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
