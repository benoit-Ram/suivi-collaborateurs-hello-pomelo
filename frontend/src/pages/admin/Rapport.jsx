import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Badge, Avatar, PartnerBadge, Modal } from '../../components/UI';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';
import { useAuth } from '../../services/AuthContext';

/**
 * Rapport admin — deux vues :
 *  - Staffing individuel (par consultant)
 *  - Suivi financier global (par projet/client/consultant)
 *
 * Toutes les vues partagent :
 *  - plage de dates (preset ou dates libres)
 *  - granularité temporelle (jour/semaine/mois/trimestre)
 *  - filtres référentiels (BU / Bureau / Catégorie)
 *  - mode d'agrégation (Projet / Client / Consultant)
 *  - sélection des colonnes KPI (TJM, CA, Coût, Marge, Jours prévus, Jours validés)
 *
 * Calculs :
 *  - Les buckets de temps partitionnent la plage choisie.
 *  - Jours prévus : issus des assignments (jours_par_semaine ou taux × 5).
 *  - Jours validés : issus des time_entries avec `valide_par_collab_at` non nul.
 *  - CA  = jours × tjm_mission (fallback mission.tjm puis 0)
 *  - Coût = jours × cjm_assignment (fallback collab.cjm_defaut puis 0)
 *  - Marge = CA − Coût
 */

// ─── CONSTANTES ────────────────────────────────────────────────────────────────

const VIEWS = [
  { key: 'staffing', label: 'Staffing individuel', hint: 'Qui est staffé, combien, où' },
  { key: 'finance', label: 'Suivi financier global', hint: 'CA, coûts, marge par projet/client' },
];

const GRANULARITES = [
  { key: 'day', label: 'Jour' },
  { key: 'week', label: 'Semaine' },
  { key: 'month', label: 'Mois' },
  { key: 'quarter', label: 'Trimestre' },
];

const MODES = [
  { key: 'client', label: 'Client', icon: '🏢' },
  { key: 'consultant', label: 'Consultant', icon: '👤' },
];

// Format monétaire compact pour les cellules de pivot (où la largeur est limitée).
// Les totaux au-dessus gardent le format long, plus lisible.
const fmtEur = (v) => {
  const n = Math.round(v);
  if (Math.abs(n) >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + ' k€';
  return n + ' €';
};
const fmtEurLong = (v) => Math.round(v).toLocaleString('fr-FR') + ' €';

// Jours validés et TJM moyen retirés : la data "validé par le collab" n'est
// pas encore fiable sur tout le périmètre, et le TJM moyen se recalcule
// facilement (CA / jours). Coût et Marge restent out jusqu'à ce que les
// lignes Napta portent un CJM.
const COLS = [
  { key: 'jours_prevus', label: 'Jours prévus', fmt: (v) => v.toFixed(1) + 'j', fmtTotal: (v) => v.toFixed(1) + 'j', default: true },
  { key: 'ca', label: 'CA', fmt: fmtEur, fmtTotal: fmtEurLong, default: true },
];

const PRESETS = [
  { key: 'this_week', label: 'Cette semaine', days: 0, span: 'week' },
  { key: 'this_month', label: 'Ce mois', span: 'month' },
  { key: 'this_quarter', label: 'Ce trimestre', span: 'quarter' },
  { key: 'ytd', label: 'Depuis janv.', span: 'ytd' },
  { key: 'this_year', label: 'Cette année', span: 'year' },
];

// ─── HELPERS DATE ──────────────────────────────────────────────────────────────

// Formatte une Date en YYYY-MM-DD en fuseau LOCAL. toISOString() convertit en
// UTC, ce qui recule la date d'un jour en France l'hiver (new Date(2026,0,1)
// à minuit local = 2025-12-31T23:00:00Z). Résultat : "Cette année" partait
// au 31/12/2025, year = 2025 côté fetch, et les partenaires 2026 disparaissaient.
function iso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function parseIso(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(d, n) { const r = new Date(d); r.setDate(d.getDate() + n); return r; }
function startOfWeek(d) { const r = new Date(d); r.setDate(d.getDate() - ((d.getDay() + 6) % 7)); r.setHours(0,0,0,0); return r; }
function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
function startOfQuarter(d) { return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1); }
function startOfYear(d) { return new Date(d.getFullYear(), 0, 1); }

function presetRange(preset) {
  const now = new Date(); now.setHours(0,0,0,0);
  switch (preset) {
    case 'this_week': return { from: iso(startOfWeek(now)), to: iso(addDays(startOfWeek(now), 6)) };
    case 'this_month': {
      const s = startOfMonth(now);
      const e = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { from: iso(s), to: iso(e) };
    }
    case 'this_quarter': {
      const s = startOfQuarter(now);
      const e = new Date(s.getFullYear(), s.getMonth() + 3, 0);
      return { from: iso(s), to: iso(e) };
    }
    case 'ytd': return { from: iso(startOfYear(now)), to: iso(now) };
    case 'this_year': return { from: iso(startOfYear(now)), to: iso(new Date(now.getFullYear(), 11, 31)) };
    default: return { from: iso(startOfMonth(now)), to: iso(now) };
  }
}

function buildBuckets(from, to, gran) {
  const buckets = [];
  let cursor = parseIso(from);
  const end = parseIso(to);
  if (gran === 'day') {
    while (cursor <= end) {
      buckets.push({ key: iso(cursor), label: iso(cursor).slice(5), start: iso(cursor), endIso: iso(cursor) });
      cursor = addDays(cursor, 1);
    }
  } else if (gran === 'week') {
    cursor = startOfWeek(cursor);
    while (cursor <= end) {
      const e = addDays(cursor, 6);
      const w = Math.ceil(((cursor - new Date(cursor.getFullYear(), 0, 1)) / 86400000 + 1) / 7);
      buckets.push({ key: `${cursor.getFullYear()}-W${String(w).padStart(2,'0')}`, label: `S${w}`, start: iso(cursor), endIso: iso(e > end ? end : e) });
      cursor = addDays(cursor, 7);
    }
  } else if (gran === 'month') {
    cursor = startOfMonth(cursor);
    while (cursor <= end) {
      const e = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
      buckets.push({ key: `${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,'0')}`, label: cursor.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }), start: iso(cursor), endIso: iso(e > end ? end : e) });
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
  } else if (gran === 'quarter') {
    cursor = startOfQuarter(cursor);
    while (cursor <= end) {
      const e = new Date(cursor.getFullYear(), cursor.getMonth() + 3, 0);
      const q = Math.floor(cursor.getMonth() / 3) + 1;
      buckets.push({ key: `${cursor.getFullYear()}-Q${q}`, label: `T${q} ${String(cursor.getFullYear()).slice(2)}`, start: iso(cursor), endIso: iso(e > end ? end : e) });
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 3, 1);
    }
  }
  return buckets;
}

function workDays(fromIso, toIso) {
  // Jours ouvrés simples (exclut sam/dim). Les fériés sont ignorés pour rester lisible.
  const start = parseIso(fromIso);
  const end = parseIso(toIso);
  let count = 0;
  for (let c = new Date(start); c <= end; c = addDays(c, 1)) {
    const d = c.getDay();
    if (d !== 0 && d !== 6) count++;
  }
  return count;
}

// Jours ouvrés d'un mois entier (YYYY-MM) : sert à normaliser les overrides
// mensuels Napta quand le bucket du Rapport ne couvre qu'une partie du mois.
function workDaysOfMonth(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return 0;
  const last = new Date(y, m, 0).getDate();
  let count = 0;
  for (let d = 1; d <= last; d++) {
    const dow = new Date(y, m - 1, d).getDay();
    if (dow !== 0 && dow !== 6) count++;
  }
  return count;
}

// Fenêtre d'intersection entre un mois YYYY-MM et un intervalle [fromIso, toIso].
// Retourne null si pas d'intersection, sinon { from, to } en YYYY-MM-DD local.
function clampMonthToRange(monthKey, fromIso, toIso) {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return null;
  const monthStart = iso(new Date(y, m - 1, 1));
  const monthEnd = iso(new Date(y, m, 0));
  const from = monthStart > fromIso ? monthStart : fromIso;
  const to = monthEnd < toIso ? monthEnd : toIso;
  return from <= to ? { from, to } : null;
}

// ─── CALCUL DU RAPPORT ─────────────────────────────────────────────────────────

/**
 * Agrège les données en arbre hiérarchique selon le mode choisi :
 *  - mode client     : client → projets → consultants
 *  - mode consultant : consultant → projets
 *
 * Chaque row porte ses propres cells (par bucket) et totaux, agrégés depuis
 * ses enfants. L'UI gère le drill-down (expand/collapse) sur row.children.
 *
 * Retourne { rows: [root rows], totals, mode }.
 */
function computeReport({ mode, buckets, assignments, timeEntries, missions, collabs, filters }) {
  const missionById = Object.fromEntries((missions || []).map(m => [m.id, m]));
  const collabById = Object.fromEntries((collabs || []).map(c => [c.id, c]));
  const teByAssignment = {};
  (timeEntries || []).forEach(te => {
    if (!teByAssignment[te.assignment_id]) teByAssignment[te.assignment_id] = [];
    teByAssignment[te.assignment_id].push(te);
  });
  const buSet = new Set(filters.bu_ids || []);
  const catSet = new Set(filters.category_ids || []);
  const equipeSet = new Set(filters.equipe_ids || []);

  // Hiérarchie selon le mode : chaque niveau fournit {key, label, extra} depuis l'assignment.
  const hierarchy = mode === 'client'
    ? [
        (a, m) => ({ key: 'c:' + (m.client_id || m.client || 'na'), label: m.client_nom || m.client || '—', extra: null, icon: '🏢' }),
        (a, m) => ({ key: 'p:' + m.id, label: m.nom, extra: m.category_nom || null, icon: '🎯' }),
        (a, m, c) => ({ key: 'u:' + c.id, label: `${c.prenom} ${c.nom}`, extra: c.poste || null, icon: '👤', isPartner: c.type === 'partenaire' }),
      ]
    : [
        (a, m, c) => ({ key: 'u:' + c.id, label: `${c.prenom} ${c.nom}`, extra: c.poste || null, icon: '👤', isPartner: c.type === 'partenaire' }),
        (a, m) => ({ key: 'p:' + m.id, label: m.nom, extra: m.client_nom || m.client || null, icon: '🎯' }),
      ];

  function newRow(meta, depth) {
    const cells = {};
    buckets.forEach(b => { cells[b.key] = { jours_prevus: 0, jours_valides: 0, ca: 0, cout: 0, marge: 0, _ca_days: 0, _tjm_sum: 0 }; });
    return {
      ...meta,
      depth,
      sources: new Set(),
      cells,
      totals: { jours_prevus: 0, jours_valides: 0, ca: 0, cout: 0, marge: 0, _ca_days: 0, _tjm_sum: 0 },
      children: new Map(),
    };
  }

  function addToRow(row, bucketKey, patch) {
    const c = row.cells[bucketKey];
    c.jours_prevus += patch.jours_prevus;
    c.ca += patch.ca;
    c.cout += patch.cout;
    c.marge = c.ca - c.cout;
    if (patch._ca_days > 0) { c._ca_days += patch._ca_days; c._tjm_sum += patch._tjm_sum; }
    row.totals.jours_prevus += patch.jours_prevus;
    row.totals.ca += patch.ca;
    row.totals.cout += patch.cout;
    row.totals.marge = row.totals.ca - row.totals.cout;
    if (patch._ca_days > 0) { row.totals._ca_days += patch._ca_days; row.totals._tjm_sum += patch._tjm_sum; }
  }

  function addValides(row, bucketKey, d) {
    row.cells[bucketKey].jours_valides += d;
    row.totals.jours_valides += d;
  }

  const rootMap = new Map();
  const grandTotals = { jours_prevus: 0, jours_valides: 0, ca: 0, cout: 0, marge: 0, _ca_days: 0, _tjm_sum: 0 };

  (assignments || []).forEach(a => {
    const m = missionById[a.mission_id];
    const c = collabById[a.collaborateur_id];
    if (!m || !c) return;
    // Filtre BU : sur la BU métier du projet (missions synthétiques Napta ou
    // missions natives). Pour filtrer par équipe d'appartenance du consultant
    // (IRONMAN, Support, équipes partenaires), utiliser le filtre Équipe.
    if (buSet.size > 0 && !buSet.has(m.bu_id)) return;
    if (catSet.size > 0 && !catSet.has(m.category_id)) return;
    if (equipeSet.size > 0 && !equipeSet.has(c.equipe_id)) return;

    const tjm = Number(a.tjm || m.tjm || 0);
    const cjm = Number(a.cjm || c.cjm_defaut || 0);
    const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));

    // Construit le chemin de la hiérarchie pour cet assignment
    const path = hierarchy.map(fn => fn(a, m, c));

    // Descend / crée les rows à chaque niveau
    let parentMap = rootMap;
    const nodes = [];
    path.forEach((meta, depth) => {
      if (!parentMap.has(meta.key)) parentMap.set(meta.key, newRow(meta, depth));
      const node = parentMap.get(meta.key);
      node.sources.add(a.source || 'native');
      nodes.push(node);
      parentMap = node.children;
    });

    // Pré-extrait les overrides mensuels Napta (clés YYYY-MM, objet
    // { days, ca, tjm }). Ces overrides sont la "golden data" du format
    // finance_reporting : quand ils existent, on consomme leurs CA/jours
    // directement plutôt que de refaire util_rate × wd × tjm (évite les
    // approximations de la moyenne annuelle).
    const monthlyOv = {};
    if (a.staffing_overrides && typeof a.staffing_overrides === 'object') {
      for (const [k, v] of Object.entries(a.staffing_overrides)) {
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(k) && v && typeof v === 'object') {
          monthlyOv[k] = v;
        }
      }
    }
    const hasMonthlyOv = Object.keys(monthlyOv).length > 0;

    // Pour chaque bucket, ajoute la contribution à tous les niveaux + grand total
    buckets.forEach(b => {
      const aStart = a.date_debut || b.start;
      const aEnd = a.date_fin || b.endIso;
      const from = aStart > b.start ? aStart : b.start;
      const to = aEnd < b.endIso ? aEnd : b.endIso;
      if (from > to) return;
      const wd = workDays(from, to);

      let effDays = 0;
      let effCa = 0;
      let effTjmSumDays = 0;
      let effTjmSumVal = 0;

      // 1) Override hebdo historique (format A, Util. rate par semaine)
      let usedWeekly = false;
      if (a.staffing_overrides && typeof a.staffing_overrides === 'object' && b.key.startsWith(from.slice(0, 4) + '-W')) {
        const ov = a.staffing_overrides[b.key];
        if (typeof ov === 'number') {
          effDays = wd * (ov / 100);
          effCa = effDays * tjm;
          if (tjm > 0) { effTjmSumDays = effDays; effTjmSumVal = tjm * effDays; }
          usedWeekly = true;
        }
      }

      // 2) Overrides mensuels (format finance_reporting). On prorate chaque
      //    mois sur l'intersection bucket × mois. Quand le bucket couvre le
      //    mois entier, le prorata vaut 1 et on garde le CA exact Napta.
      if (!usedWeekly && hasMonthlyOv) {
        for (const [monthKey, v] of Object.entries(monthlyOv)) {
          const clamp = clampMonthToRange(monthKey, from, to);
          if (!clamp) continue;
          const wdMonth = workDaysOfMonth(monthKey);
          if (wdMonth <= 0) continue;
          const wdInter = workDays(clamp.from, clamp.to);
          const ratio = wdInter / wdMonth;
          const days = Number(v.days || 0) * ratio;
          const ca = Number(v.ca || 0) * ratio;
          effDays += days;
          effCa += ca;
          const rowTjm = v.tjm != null ? Number(v.tjm) : tjm;
          if (rowTjm > 0 && days > 0) {
            effTjmSumDays += days;
            effTjmSumVal += rowTjm * days;
          }
        }
      }

      // 3) Fallback historique (ni semaine ni mois golden) : approxime par
      //    la moyenne stockée sur l'assignment.
      if (!usedWeekly && !hasMonthlyOv) {
        effDays = wd * (jpSem / 5);
        effCa = effDays * tjm;
        if (tjm > 0) { effTjmSumDays = effDays; effTjmSumVal = tjm * effDays; }
      }

      if (effDays === 0 && effCa === 0) return;

      const patch = {
        jours_prevus: effDays,
        ca: effCa,
        cout: effDays * cjm,
        _ca_days: effTjmSumDays,
        _tjm_sum: effTjmSumVal,
      };
      nodes.forEach(n => addToRow(n, b.key, patch));
      // grand totals
      grandTotals.jours_prevus += patch.jours_prevus;
      grandTotals.ca += patch.ca;
      grandTotals.cout += patch.cout;
      grandTotals.marge = grandTotals.ca - grandTotals.cout;
      if (patch._ca_days > 0) { grandTotals._ca_days += patch._ca_days; grandTotals._tjm_sum += patch._tjm_sum; }
    });

    // Jours validés depuis time_entries, ajoutés à tous les niveaux
    const tes = teByAssignment[a.id] || [];
    tes.forEach(te => {
      if (!te.valide_par_collab_at || !te.date) return;
      const bucket = buckets.find(b => te.date >= b.start && te.date <= b.endIso);
      if (!bucket) return;
      const d = Number(te.jours_reel || 0);
      nodes.forEach(n => addValides(n, bucket.key, d));
      grandTotals.jours_valides += d;
    });
  });

  // Finalise : convertit les Map children en array trié + calcule TJM moyen
  function finalize(row) {
    row.totals.tjm = row.totals._ca_days > 0 ? row.totals._tjm_sum / row.totals._ca_days : 0;
    Object.values(row.cells).forEach(c => { c.tjm = c._ca_days > 0 ? c._tjm_sum / c._ca_days : 0; });
    const kids = [...row.children.values()].map(finalize).sort((a, b) => b.totals.ca - a.totals.ca || a.label.localeCompare(b.label));
    row.children = kids;
    return row;
  }
  const rows = [...rootMap.values()].map(finalize).sort((a, b) => b.totals.ca - a.totals.ca || a.label.localeCompare(b.label));
  grandTotals.tjm = grandTotals._ca_days > 0 ? grandTotals._tjm_sum / grandTotals._ca_days : 0;

  return { rows, totals: grandTotals, mode };
}

// ─── COMPOSANT ─────────────────────────────────────────────────────────────────

// ─── BOUTONS COMPACTS DE LA TOOLBAR ────────────────────────────────────────────

// Label de section (petit, muted, aligné)
function Label({ children }) {
  return (
    <span style={{ fontSize: '0.64rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted)' }}>
      {children}
    </span>
  );
}

// Chip pour preset ou choix colonne : pilule bord lavande, remplie en rose actif
function Chip({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      padding: '3px 9px', borderRadius: 14,
      border: '1px solid ' + (active ? 'var(--pink)' : 'var(--lavender)'),
      background: active ? 'var(--pink)' : 'var(--white)',
      color: active ? '#fff' : 'var(--navy)',
      fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
    }}>{children}</button>
  );
}

// Groupe segmenté compact (granularité / mode)
function Segment({ children }) {
  return <div style={{ display: 'inline-flex', gap: 1, padding: 1, background: 'var(--offwhite)', borderRadius: 6 }}>{children}</div>;
}
function SegBtn({ active, disabled, onClick, children }) {
  return (
    <button disabled={disabled} onClick={onClick} style={{
      padding: '3px 9px', borderRadius: 5, border: 'none',
      background: active ? 'var(--pink)' : 'transparent',
      color: active ? '#fff' : 'var(--navy)',
      fontSize: '0.68rem', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.3 : 1,
      fontFamily: 'inherit', whiteSpace: 'nowrap',
    }}>{children}</button>
  );
}

const inputDate = { padding: '3px 6px', border: '1px solid var(--lavender)', borderRadius: 5, fontFamily: 'inherit', fontSize: '0.72rem' };

export default function Rapport() {
  const { collabs } = useData();
  const { isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
  const impersonateId = isAdmin ? searchParams.get('impersonate') : null;
  const [scope, setScope] = useState(null); // {is_admin, mission_ids|null, client_ids|null}
  const [view, setView] = useState('staffing');
  const [manageClient, setManageClient] = useState(null); // {id, nom} pour modal responsables
  const [preset, setPreset] = useState('this_month');
  const [range, setRange] = useState(presetRange('this_month'));
  const [gran, setGran] = useState('month');
  const [mode, setMode] = useState('client');
  const [filters, setFilters] = useState({ bu_ids: [], category_ids: [], equipe_ids: [] });
  const [selectedCols, setSelectedCols] = useState(() => new Set(COLS.filter(c => c.default).map(c => c.key)));

  const [bus, setBus] = useState([]);
  const [categories, setCategories] = useState([]);
  const [equipes, setEquipes] = useState([]);
  const [missions, setMissions] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [timeEntries, setTimeEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  // Collabs virtuels Napta : users présents dans Napta non matchés à un collab
  // local. Mergés avec `collabs` pour que leur CA remonte dans le Rapport et
  // que le total égale le total Napta.
  const [virtualCollabs, setVirtualCollabs] = useState([]);
  // Ligne secondaire (filtres + colonnes) repliable pour alléger la vue
  // par défaut. Rouvre quand un filtre est actif pour qu'il reste visible.
  const [showMore, setShowMore] = useState(false);
  const hasAnyFilter = filters.bu_ids.length > 0 || filters.equipe_ids.length > 0 || filters.category_ids.length > 0;

  // Vue "Staffing individuel" force le mode consultant.
  useEffect(() => {
    if (view === 'staffing' && mode !== 'consultant') setMode('consultant');
  }, [view]);

  useEffect(() => {
    Promise.all([
      api.listBusinessUnits().catch(() => []),
      api.listCategories().catch(() => []),
      api.listEquipes().catch(() => []),
      api.getRapportScope(impersonateId).catch(() => ({ is_admin: !!isAdmin && !impersonateId, mission_ids: null, client_ids: null })),
    ]).then(([b, c, e, sc]) => { setBus(b); setCategories(c); setEquipes(e); setScope(sc); });
  }, [isAdmin, impersonateId]);

  useEffect(() => {
    setLoading(true);
    const year = new Date(range.from).getFullYear();
    Promise.all([
      api.getMissions().catch(() => []),
      api.getAssignments().catch(() => []),
      api.getTimeEntries({ date_from: range.from, date_to: range.to }).catch(() => []),
      api.naptaSyntheticAssignments(year).catch(() => []),
    ]).then(([m, a, te, synth]) => {
      // Fusionne les missions natives et les missions synthétiques Napta.
      // Les synthétiques ont des ids préfixés "napta:" donc pas de collision.
      const nativeMissions = (m || []).map(x => ({ ...x, source: 'native' }));
      const synthMissions = [];
      const seen = new Set(nativeMissions.map(x => x.id));
      (synth || []).forEach(s => {
        if (s.mission && !seen.has(s.mission.id)) { synthMissions.push(s.mission); seen.add(s.mission.id); }
      });
      setMissions([...nativeMissions, ...synthMissions]);

      // Set des missions synth Napta, identifiées par napta_project_id (quand
      // présent) ou par nom en fallback. Sert à filtrer les assignments
      // natifs matérialisés depuis Napta (cron materializeToNative) pour
      // éviter qu'ils ne doublonnent les synth : le natif matérialisé prend
      // le MAX util_rate (pas la moyenne), donc son CA est gonflé, et sans
      // ce filtre on additionne deux fois le même staffing.
      const synthNaptaIds = new Set(
        synthMissions.map(sm => sm.napta_project_id).filter(Boolean),
      );
      const synthNoms = new Set(
        synthMissions.map(sm => (sm.nom || '').toLowerCase().trim()).filter(Boolean),
      );
      const missionById = Object.fromEntries(nativeMissions.map(nm => [nm.id, nm]));

      // Garde les assignments natifs qui recouvrent la plage, en excluant
      // ceux dont la mission matche une mission synth Napta (doublon).
      const nativeAssignments = (a || []).filter(x => {
        const d0 = x.date_debut || '0000-01-01';
        const d1 = x.date_fin || '9999-12-31';
        if (!(d0 <= range.to && d1 >= range.from)) return false;
        const mi = missionById[x.mission_id];
        if (!mi) return true;
        if (mi.id_externe && synthNaptaIds.has(mi.id_externe)) return false;
        if (mi.nom && synthNoms.has(mi.nom.toLowerCase().trim())) return false;
        return true;
      }).map(x => ({ ...x, source: 'native' }));
      // Les synthétiques Napta recouvrant la plage (déjà filtrés par année côté backend)
      const synthAssignments = (synth || []).filter(x => {
        const d0 = x.date_debut || '0000-01-01';
        const d1 = x.date_fin || '9999-12-31';
        return d0 <= range.to && d1 >= range.from;
      });
      // Collabs virtuels portés par les assignments synth (users Napta non
      // matchés à un collab local). Dédup par id.
      const virt = new Map();
      synthAssignments.forEach(sa => {
        if (sa.collab_virtuel && sa.collab_virtuel.id && !virt.has(sa.collab_virtuel.id)) {
          virt.set(sa.collab_virtuel.id, sa.collab_virtuel);
        }
      });
      setVirtualCollabs(Array.from(virt.values()));
      setAssignments([...nativeAssignments, ...synthAssignments]);
      setTimeEntries(te || []);
    }).finally(() => setLoading(false));
  }, [range.from, range.to]);

  const buckets = useMemo(() => buildBuckets(range.from, range.to, gran), [range.from, range.to, gran]);

  const scopedAssignments = useMemo(() => {
    if (!assignments) return null;
    if (!scope || scope.is_admin) return assignments;
    const allowed = new Set(scope.mission_ids || []);
    return assignments.filter(a => allowed.has(a.mission_id));
  }, [assignments, scope]);

  // Collabs disponibles pour computeReport : les collabs locaux + les virtuels
  // Napta. Les virtuels n'ont ni bu_id ni equipe_id, ils échapperont donc aux
  // filtres BU/Équipe/Catégorie actifs (c'est voulu : si on filtre on ne les
  // voit pas, mais quand aucun filtre n'est actif le total du Rapport colle
  // avec Napta).
  const allCollabs = useMemo(() => {
    if (!virtualCollabs.length) return collabs;
    const seen = new Set((collabs || []).map(c => c.id));
    return [...(collabs || []), ...virtualCollabs.filter(v => !seen.has(v.id))];
  }, [collabs, virtualCollabs]);

  const report = useMemo(() => {
    if (!missions || !scopedAssignments) return null;
    return computeReport({ mode, buckets, assignments: scopedAssignments, timeEntries, missions, collabs: allCollabs, filters });
  }, [mode, buckets, scopedAssignments, timeEntries, missions, allCollabs, filters]);

  const applyPreset = (key) => { setPreset(key); setRange(presetRange(key)); };

  const toggleCol = (key) => {
    const next = new Set(selectedCols);
    if (next.has(key)) next.delete(key); else next.add(key);
    setSelectedCols(next);
  };

  const exportCsv = () => {
    if (!report) return;
    const header = [mode === 'consultant' ? 'Consultant' : mode === 'client' ? 'Client' : 'Projet',
      ...buckets.flatMap(b => [...selectedCols].map(c => `${COLS.find(x => x.key === c).label} ${b.label}`)),
      ...[...selectedCols].map(c => `Total ${COLS.find(x => x.key === c).label}`)
    ].join(';');
    const lines = [header];
    report.rows.forEach(r => {
      const cells = buckets.flatMap(b => [...selectedCols].map(c => (r.cells[b.key][c] || 0).toFixed(2).replace('.', ',')));
      const totals = [...selectedCols].map(c => (r.totals[c] || 0).toFixed(2).replace('.', ','));
      lines.push([`"${r.label}"`, ...cells, ...totals].join(';'));
    });
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `rapport-${view}-${range.from}-${range.to}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 200);
  };

  const hasData = report && report.rows.length > 0;

  return (
    <div>
      <PageHeader
        title="Rapport"
        subtitle="Staffing et finances — filtres, granularité et colonnes personnalisables"
        actions={<button className="btn btn-ghost" onClick={exportCsv} disabled={!hasData}>📥 Export CSV</button>}
      />

      {/* Switch de vue */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
        {VIEWS.map(v => (
          <button
            key={v.key}
            onClick={() => setView(v.key)}
            style={{
              flex: 1, padding: '14px 18px', borderRadius: 12, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
              background: view === v.key ? 'var(--pink)' : 'var(--white)',
              color: view === v.key ? 'white' : 'var(--navy)',
              boxShadow: view === v.key ? '0 8px 24px rgba(255,50,133,0.25)' : 'var(--shadow-sm)',
              textAlign: 'left', border: view === v.key ? 'none' : '1.5px solid var(--lavender)',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{v.key === 'staffing' ? '👥 ' : '💰 '}{v.label}</div>
            <div style={{ fontSize: '0.72rem', opacity: view === v.key ? 0.85 : 0.6, marginTop: 2 }}>{v.hint}</div>
          </button>
        ))}
      </div>

      {/* Toolbar filtres : ligne principale toujours visible (période +
          granularité + mode), seconde ligne (filtres + colonnes) repliable. */}
      <div className="card" style={{ padding: 10, marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {/* Ligne principale : tout sur une seule ligne qui wrap si trop étroit */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Label>Période</Label>
          {PRESETS.map(p => <Chip key={p.key} active={preset === p.key} onClick={() => applyPreset(p.key)}>{p.label}</Chip>)}
          <input type="date" value={range.from} onChange={e => { setPreset(''); setRange(r => ({ ...r, from: e.target.value })); }} style={inputDate} />
          <span style={{ color: 'var(--muted)', fontSize: '0.7rem' }}>→</span>
          <input type="date" value={range.to} onChange={e => { setPreset(''); setRange(r => ({ ...r, to: e.target.value })); }} style={inputDate} />

          <span style={{ width: 1, height: 18, background: 'var(--lavender)', margin: '0 4px' }} />

          <Label>Granu.</Label>
          <Segment>
            {GRANULARITES.map(g => <SegBtn key={g.key} active={gran === g.key} onClick={() => setGran(g.key)}>{g.label}</SegBtn>)}
          </Segment>

          <Label>Groupe</Label>
          <Segment>
            {MODES.map(m => (
              <SegBtn key={m.key} active={mode === m.key}
                disabled={view === 'staffing' && m.key !== 'consultant'}
                onClick={() => setMode(m.key)}>{m.icon} {m.label}</SegBtn>
            ))}
          </Segment>

          <button onClick={() => setShowMore(v => !v)}
            style={{
              marginLeft: 'auto', padding: '4px 10px', borderRadius: 6, border: '1px solid var(--lavender)',
              background: (showMore || hasAnyFilter) ? 'var(--bg-info)' : 'var(--white)',
              color: 'var(--navy)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              display: 'inline-flex', alignItems: 'center', gap: 4,
            }}
            title={showMore ? 'Masquer filtres et colonnes' : 'Afficher filtres et colonnes'}>
            {showMore ? '▴' : '▾'} Filtres{hasAnyFilter ? ` · ${filters.bu_ids.length + filters.equipe_ids.length + filters.category_ids.length}` : ''}
          </button>
        </div>

        {showMore && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid var(--lavender)' }}>
            <Label>Filtres</Label>
            <MultiSelectFilter label="BU" selected={filters.bu_ids} onChange={v => setFilters(f => ({ ...f, bu_ids: v }))} options={bus.map(b => ({ v: b.id, l: b.nom }))} />
            <MultiSelectFilter label="Équipe" selected={filters.equipe_ids} onChange={v => setFilters(f => ({ ...f, equipe_ids: v }))} options={equipes.map(e => ({ v: e.id, l: e.nom }))} />
            <MultiSelectFilter label="Cat." selected={filters.category_ids} onChange={v => setFilters(f => ({ ...f, category_ids: v }))} options={categories.map(c => ({ v: c.id, l: c.nom }))} />
            {hasAnyFilter && (
              <button onClick={() => setFilters({ bu_ids: [], category_ids: [], equipe_ids: [] })}
                style={{ padding: '4px 8px', border: 'none', background: 'var(--bg-info)', color: 'var(--text-info)', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>× Reset</button>
            )}
            <span style={{ width: 1, height: 18, background: 'var(--lavender)', margin: '0 4px' }} />
            <Label>Colonnes</Label>
            {COLS.map(col => <Chip key={col.key} active={selectedCols.has(col.key)} onClick={() => toggleCol(col.key)}>{selectedCols.has(col.key) ? '✓ ' : ''}{col.label}</Chip>)}
          </div>
        )}
      </div>

      {/* Totaux : cartes compactes */}
      {report && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginBottom: 12 }}>
          {[...selectedCols].map(k => {
            const col = COLS.find(c => c.key === k);
            return (
              <div key={k} className="card" style={{ padding: 10, borderLeft: '3px solid var(--pink)' }}>
                <div style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.05em' }}>Total {col.label}</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--navy)', marginTop: 2, whiteSpace: 'nowrap' }}>{(col.fmtTotal || col.fmt)(report.totals[k] || 0)}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tableau */}
      {loading && (!report || report.rows.length === 0) ? (
        <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Chargement…</div>
      ) : !hasData ? (
        <EmptyStateWithImport year={new Date(range.from).getFullYear()} />
      ) : (
        <ReportTable report={report} buckets={buckets} selectedCols={selectedCols} mode={mode} isAdmin={isAdmin}
          onManageClient={(id, nom) => setManageClient({ id, nom })} />
      )}

      {manageClient && (
        <ClientResponsablesModal client={manageClient} collabs={collabs} onClose={() => setManageClient(null)} />
      )}
    </div>
  );
}

/**
 * Multi-select avec popover. Convention : `selected` vide ⇒ "Tous" (aucun filtre).
 * L'utilisateur peut décocher, et un bouton "Tout" bascule entre tout coché et tout vidé.
 */
function MultiSelectFilter({ label, selected, onChange, options }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const allSelected = selected.length === 0; // vide = tous
  const summary = allSelected
    ? `Tous (${options.length})`
    : selected.length === 1
      ? (options.find(o => o.v === selected[0])?.l || '1')
      : `${selected.length} sélectionné${selected.length > 1 ? 's' : ''}`;

  const toggleOne = (v) => {
    // Si vide = tous, cliquer sur un seul = garder uniquement celui-là ? Non :
    // on part du principe "tous" et on bascule via la case à cocher.
    const base = allSelected ? options.map(o => o.v) : selected;
    const next = base.includes(v) ? base.filter(x => x !== v) : [...base, v];
    // Si on finit par tout avoir, on remet à vide (= tous) pour simplifier l'état.
    onChange(next.length === options.length ? [] : next);
  };
  const selectAll = () => onChange([]);
  const selectNone = () => onChange(['__none__']); // sentinel qui ne matche rien → aucune ligne

  const hasFilter = !allSelected && !(selected.length === 1 && selected[0] === '__none__');

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{
          padding: '5px 12px', fontSize: '0.78rem', borderRadius: 6,
          border: '1.5px solid ' + (hasFilter ? 'var(--pink)' : 'var(--lavender)'),
          background: 'var(--white)', color: 'var(--navy)', cursor: 'pointer', fontFamily: 'inherit',
          display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 130,
        }}>
        <span style={{ color: 'var(--muted)', fontSize: '0.68rem', textTransform: 'uppercase', fontWeight: 700 }}>{label}</span>
        <span style={{ flex: 1, textAlign: 'left', fontWeight: 600 }}>{summary}</span>
        <span style={{ color: 'var(--muted)' }}>▾</span>
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, minWidth: 220,
          background: 'var(--white)', border: '1.5px solid var(--lavender)', borderRadius: 10,
          boxShadow: '0 12px 32px rgba(5,5,109,0.15)', padding: 6, zIndex: 50, maxHeight: 320, overflowY: 'auto',
        }}>
          <div style={{ display: 'flex', gap: 4, padding: '4px 6px', borderBottom: '1px solid var(--lavender)', marginBottom: 4 }}>
            <button onClick={selectAll} style={{ flex: 1, padding: '4px 8px', border: 'none', background: allSelected ? 'var(--bg-info)' : 'transparent', color: 'var(--navy)', borderRadius: 4, fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Tout cocher</button>
            <button onClick={selectNone} style={{ flex: 1, padding: '4px 8px', border: 'none', background: 'transparent', color: 'var(--muted)', borderRadius: 4, fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Tout décocher</button>
          </div>
          {options.length === 0 && <div style={{ padding: 10, fontSize: '0.78rem', color: 'var(--muted)', fontStyle: 'italic' }}>Aucune valeur disponible</div>}
          {options.map(o => {
            const checked = allSelected ? true : selected.includes(o.v);
            return (
              <label key={o.v} style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 6,
                cursor: 'pointer', fontSize: '0.82rem', color: 'var(--navy)',
                background: checked && !allSelected ? 'var(--bg-info)' : 'transparent',
              }}>
                <input type="checkbox" checked={checked} onChange={() => toggleOne(o.v)} style={{ accentColor: 'var(--pink)' }} />
                <span style={{ flex: 1 }}>{o.l}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Empty state — vu uniquement quand ni la data Napta ni les tables natives
 * ne retournent de ligne sur la période. Donne les bonnes pistes.
 */
/**
 * Modal de gestion des responsables d'un client. Un client peut en avoir
 * un ou plusieurs ; un responsable voit le rapport filtré sur ses clients.
 */
function ClientResponsablesModal({ client, collabs, onClose }) {
  const [items, setItems] = useState(null);
  const [adding, setAdding] = useState('');
  const [err, setErr] = useState(null);

  const load = () => api.listClientResponsables(client.id).then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, [client.id]);

  const add = async () => {
    if (!adding) return;
    setErr(null);
    try { await api.addClientResponsable(client.id, adding); setAdding(''); load(); }
    catch (e) { setErr(e?.message || 'Erreur'); }
  };
  const remove = async (pairingId) => {
    setErr(null);
    try { await api.removeClientResponsable(client.id, pairingId); load(); }
    catch (e) { setErr(e?.message || 'Erreur'); }
  };

  const existingIds = new Set((items || []).map(r => r.collaborateur_id));
  const available = (collabs || []).filter(c => !existingIds.has(c.id)).sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));

  return (
    <Modal open onClose={onClose} title={`Responsables · ${client.nom}`}>
      <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 12 }}>
        Chaque responsable verra automatiquement le rapport filtré sur les projets de ce client.
      </div>

      {items === null ? (
        <div style={{ color: 'var(--muted)', fontSize: '0.82rem' }}>Chargement…</div>
      ) : items.length === 0 ? (
        <div style={{ padding: 12, background: 'var(--bg-warning)', borderRadius: 8, fontSize: '0.82rem', color: 'var(--text-warning)', marginBottom: 12 }}>
          ⚠️ Aucun responsable désigné. Ajoute au moins une personne pour que ce client ait un référent côté app.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
          {items.map(r => (
            <div key={r.pairing_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--offwhite)', borderRadius: 8 }}>
              <Avatar prenom={r.prenom} nom={r.nom} photoUrl={r.photo_url} size={30} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.88rem' }}>{r.prenom} {r.nom}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{r.poste || '—'}{r.email ? ` · ${r.email}` : ''}</div>
              </div>
              <button className="btn btn-danger btn-sm" onClick={() => remove(r.pairing_id)}>Retirer</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
        <div style={{ flex: 1 }}>
          <label style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--navy)', display: 'block', marginBottom: 4 }}>Ajouter un responsable</label>
          <select value={adding} onChange={e => setAdding(e.target.value)} style={{ width: '100%', padding: '8px 10px', border: '1.5px solid var(--lavender)', borderRadius: 8, fontFamily: 'inherit' }}>
            <option value="">— Choisir un collaborateur —</option>
            {available.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}{c.poste ? ` · ${c.poste}` : ''}</option>)}
          </select>
        </div>
        <button className="btn btn-primary" onClick={add} disabled={!adding}>+ Ajouter</button>
      </div>
      {err && <div style={{ color: 'var(--text-danger)', fontSize: '0.82rem', marginTop: 10 }}>⚠️ {err}</div>}

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}

function EmptyStateWithImport({ year }) {
  return (
    <div className="card" style={{ padding: 24, borderLeft: '4px solid var(--blue)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
        <div style={{ fontSize: '1.8rem' }}>📊</div>
        <div style={{ flex: 1 }}>
          <div style={{ color: 'var(--navy)', fontWeight: 700, fontSize: '1rem', marginBottom: 6 }}>Aucune donnée pour cette période et ces filtres</div>
          <div style={{ color: 'var(--muted)', fontSize: '0.88rem', marginBottom: 14, lineHeight: 1.5 }}>
            Le rapport combine la data Napta importée (<code>napta_staffing</code>) et les assignments créés dans l'app.
            Si tu vois cet écran : soit les imports Napta ne couvrent pas {year}, soit les filtres sont trop restrictifs.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a href="/admin/settings" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none' }}>📥 Importer un CSV Napta</a>
            <a href="/admin/missions" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none' }}>+ Créer une mission</a>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReportTable({ report, buckets, selectedCols, mode, isAdmin, onManageClient }) {
  const colList = [...selectedCols].map(k => COLS.find(c => c.key === k));
  // Niveaux dynamiques selon le mode
  const levels = mode === 'client' ? ['Client', 'Projet', 'Consultant'] : ['Consultant', 'Projet'];
  const [expanded, setExpanded] = React.useState(() => new Set()); // keys ouvertes
  const toggle = (k) => {
    const next = new Set(expanded);
    if (next.has(k)) next.delete(k); else next.add(k);
    setExpanded(next);
  };

  // Tri par colonne : clé "bucket:<bucketKey>:<colKey>" ou "total:<colKey>".
  // Défaut : total CA descendant. Clic re-trie à tous les niveaux de la
  // hiérarchie. Second clic sur la même colonne inverse le sens.
  const [sort, setSort] = React.useState({ scope: 'total', bucketKey: null, colKey: 'ca', dir: 'desc' });
  const toggleSort = (scope, bucketKey, colKey) => {
    setSort(s => (s.scope === scope && s.bucketKey === bucketKey && s.colKey === colKey)
      ? { ...s, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      : { scope, bucketKey, colKey, dir: 'desc' });
  };
  const sortedRows = React.useMemo(() => {
    const getValue = (row) => {
      if (sort.scope === 'total') return Number(row.totals?.[sort.colKey] || 0);
      const cell = row.cells?.[sort.bucketKey];
      return Number(cell?.[sort.colKey] || 0);
    };
    const sign = sort.dir === 'asc' ? 1 : -1;
    const sortRec = (rows) => [...rows].sort((a, b) => {
      const d = (getValue(a) - getValue(b)) * sign;
      return d !== 0 ? d : (a.label || '').localeCompare(b.label || '');
    }).map(r => r.children && r.children.length ? { ...r, children: sortRec(r.children) } : r);
    return sortRec(report.rows);
  }, [report.rows, sort]);

  const sortIndicator = (scope, bucketKey, colKey) => (
    sort.scope === scope && sort.bucketKey === bucketKey && sort.colKey === colKey
      ? (sort.dir === 'asc' ? ' ▲' : ' ▼')
      : ''
  );

  // Rendu récursif des rows avec indentation
  const renderRow = (r, parentKey = '') => {
    const uniqueKey = parentKey + '>' + r.key;
    const isOpen = expanded.has(uniqueKey);
    const hasKids = r.children && r.children.length > 0;
    const indent = r.depth * 18;
    const bg = r.depth === 0 ? 'var(--white)' : r.depth === 1 ? 'var(--offwhite)' : 'var(--white)';
    return (
      <React.Fragment key={uniqueKey}>
        <tr>
          <td style={{
            padding: '8px 10px 8px ' + (10 + indent) + 'px',
            position: 'sticky', left: 0, background: bg,
            boxShadow: '1px 0 0 var(--lavender)',
            borderBottom: '1px solid var(--rule, var(--offwhite))',
            cursor: hasKids ? 'pointer' : 'default',
            userSelect: 'none',
          }} onClick={() => hasKids && toggle(uniqueKey)}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {hasKids ? (
                <span style={{ fontSize: '0.7rem', color: 'var(--muted)', width: 12, transform: isOpen ? 'rotate(90deg)' : 'rotate(0)', transition: 'transform 0.1s' }}>▶</span>
              ) : (
                <span style={{ width: 12 }} />
              )}
              <span style={{ fontSize: '0.78rem' }}>{r.icon}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{
                  fontWeight: r.depth === 0 ? 700 : 600,
                  color: 'var(--navy)',
                  fontSize: r.depth === 0 ? '0.84rem' : '0.78rem',
                  display: 'flex', alignItems: 'center', gap: 6,
                }}>
                  {r.label}
                  {r.isPartner && (
                    <PartnerBadge collab={{ type: 'partenaire' }} />
                  )}
                  {r.sources && r.sources.has('napta') && !r.sources.has('native') && (
                    <span style={{ fontSize: '0.56rem', fontWeight: 800, letterSpacing: '0.05em', padding: '2px 5px', borderRadius: 4, background: 'var(--bg-info)', color: 'var(--text-info)', textTransform: 'uppercase' }}>Napta</span>
                  )}
                  {r.sources && r.sources.has('napta') && r.sources.has('native') && (
                    <span style={{ fontSize: '0.56rem', fontWeight: 800, letterSpacing: '0.05em', padding: '2px 5px', borderRadius: 4, background: 'var(--bg-warning)', color: 'var(--text-warning)', textTransform: 'uppercase' }}>Mixte</span>
                  )}
                  {hasKids && (
                    <span style={{ fontSize: '0.6rem', color: 'var(--muted)', fontWeight: 600 }}>· {r.children.length} {levels[r.depth + 1]?.toLowerCase() || 'enfant'}{r.children.length > 1 ? 's' : ''}</span>
                  )}
                  {(() => {
                    if (!isAdmin || mode !== 'client' || r.depth !== 0 || !onManageClient) return null;
                    const id = r.key.replace(/^c:/, '');
                    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                    if (!uuidRe.test(id)) return null;
                    return (
                      <button
                        onClick={(e) => { e.stopPropagation(); onManageClient(id, r.label); }}
                        title="Gérer les responsables du client"
                        style={{ marginLeft: 4, padding: '2px 6px', border: '1px solid var(--lavender)', background: 'var(--white)', color: 'var(--muted)', borderRadius: 4, fontSize: '0.62rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                        👥 Responsables
                      </button>
                    );
                  })()}
                </div>
                {r.extra && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{r.extra}</div>}
              </div>
            </div>
          </td>
          {colList.map((c, i) => {
            const v = r.totals[c.key] || 0;
            const isLast = i === colList.length - 1;
            return (
              <td key={'rt-' + c.key} style={{
                padding: '8px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                fontWeight: r.depth === 0 ? 700 : 600,
                color: c.key === 'marge' && v < 0 ? 'var(--text-danger)' : 'var(--navy)',
                background: r.depth === 0 ? 'var(--offwhite)' : bg,
                borderLeft: i === 0 ? '2px solid var(--navy)' : 'none',
                borderRight: isLast ? '2px solid var(--navy)' : 'none',
                borderBottom: '1px solid var(--rule, var(--offwhite))',
                fontSize: r.depth === 0 ? '0.78rem' : '0.74rem',
              }}>
                {(c.fmtTotal || c.fmt)(v)}
              </td>
            );
          })}
          {buckets.map(b => colList.map((c, i) => {
            const v = r.cells[b.key][c.key] || 0;
            const isEmpty = v === 0;
            return (
              <td key={b.key + c.key} style={{
                padding: '8px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                background: bg,
                color: isEmpty ? 'var(--muted)' : (c.key === 'marge' && v < 0 ? 'var(--text-danger)' : 'var(--navy)'),
                opacity: isEmpty ? 0.3 : 1,
                borderLeft: i === 0 ? '1px dashed var(--lavender)' : 'none',
                borderBottom: '1px solid var(--rule, var(--offwhite))',
                fontSize: r.depth === 0 ? '0.78rem' : '0.74rem',
              }}>
                {isEmpty ? '—' : c.fmt(v)}
              </td>
            );
          }))}
        </tr>
        {isOpen && hasKids && r.children.map(ch => renderRow(ch, uniqueKey))}
      </React.Fragment>
    );
  };

  const expandAll = () => {
    const all = new Set();
    const walk = (rows, prefix) => rows.forEach(r => {
      const k = prefix + '>' + r.key;
      if (r.children?.length) { all.add(k); walk(r.children, k); }
    });
    walk(report.rows, '');
    setExpanded(all);
  };
  const collapseAll = () => setExpanded(new Set());

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: 'var(--offwhite)', borderBottom: '1px solid var(--lavender)' }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--muted)', flex: 1 }}>
          Hiérarchie : {levels.join(' → ')}
        </div>
        <button onClick={expandAll} className="btn btn-ghost btn-sm">Tout déplier</button>
        <button onClick={collapseAll} className="btn btn-ghost btn-sm">Tout replier</button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem' }}>
          <thead>
            <tr style={{ background: 'var(--offwhite)' }}>
              <th style={{ padding: '10px 14px', textAlign: 'left', color: 'var(--navy)', position: 'sticky', left: 0, background: 'var(--offwhite)', zIndex: 2, minWidth: 260, borderBottom: '2px solid var(--lavender)' }}>
                {levels[0]}
              </th>
              <th colSpan={colList.length} style={{ padding: '6px 4px', textAlign: 'center', color: 'var(--navy)', borderBottom: '2px solid var(--lavender)', borderLeft: '2px solid var(--navy)', borderRight: '2px solid var(--navy)', background: 'var(--white)' }}>
                <div style={{ fontWeight: 800, fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Total</div>
              </th>
              {buckets.map(b => (
                <th key={b.key} colSpan={colList.length} style={{ padding: '6px 4px', textAlign: 'center', color: 'var(--navy)', borderBottom: '2px solid var(--lavender)', borderLeft: '1px dashed var(--lavender)' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.66rem' }}>{b.label}</div>
                </th>
              ))}
            </tr>
            <tr style={{ background: 'var(--white)' }}>
              <th style={{ padding: '6px 14px', position: 'sticky', left: 0, background: 'var(--white)', zIndex: 2, borderBottom: '1px solid var(--lavender)' }} />
              {colList.map((c, i) => {
                const active = sort.scope === 'total' && sort.colKey === c.key;
                return (
                  <th key={'tot-' + c.key}
                    onClick={() => toggleSort('total', null, c.key)}
                    title={`Trier par total ${c.label}`}
                    style={{ padding: '4px 6px', color: active ? 'var(--pink)' : 'var(--muted)', fontSize: '0.64rem', textTransform: 'uppercase', fontWeight: 700, borderBottom: '1px solid var(--lavender)', borderLeft: i === 0 ? '2px solid var(--navy)' : 'none', borderRight: i === colList.length - 1 ? '2px solid var(--navy)' : 'none', cursor: 'pointer', userSelect: 'none' }}>
                    {c.label}{sortIndicator('total', null, c.key)}
                  </th>
                );
              })}
              {buckets.map(b => colList.map(c => {
                const active = sort.scope === 'bucket' && sort.bucketKey === b.key && sort.colKey === c.key;
                return (
                  <th key={b.key + c.key}
                    onClick={() => toggleSort('bucket', b.key, c.key)}
                    title={`Trier par ${c.label} de ${b.label}`}
                    style={{ padding: '4px 6px', color: active ? 'var(--pink)' : 'var(--muted)', fontSize: '0.64rem', textTransform: 'uppercase', fontWeight: 700, borderBottom: '1px solid var(--lavender)', borderLeft: colList.indexOf(c) === 0 ? '1px dashed var(--lavender)' : 'none', cursor: 'pointer', userSelect: 'none' }}>
                    {c.label}{sortIndicator('bucket', b.key, c.key)}
                  </th>
                );
              }))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map(r => renderRow(r))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
