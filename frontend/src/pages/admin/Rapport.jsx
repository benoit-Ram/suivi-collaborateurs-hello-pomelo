import React, { useEffect, useMemo, useState } from 'react';
import { PageHeader, Badge, Avatar } from '../../components/UI';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';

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
  { key: 'projet', label: 'Projet', icon: '🎯' },
  { key: 'client', label: 'Client', icon: '🏢' },
  { key: 'consultant', label: 'Consultant', icon: '👤' },
];

const COLS = [
  { key: 'jours_prevus', label: 'Jours prévus', fmt: (v) => v.toFixed(1) + 'j', default: true },
  { key: 'jours_valides', label: 'Jours validés', fmt: (v) => v.toFixed(1) + 'j', default: true },
  { key: 'tjm', label: 'TJM moyen', fmt: (v) => Math.round(v) + '€', default: false },
  { key: 'ca', label: 'CA', fmt: (v) => Math.round(v).toLocaleString('fr-FR') + ' €', default: true },
  { key: 'cout', label: 'Coût', fmt: (v) => Math.round(v).toLocaleString('fr-FR') + ' €', default: false },
  { key: 'marge', label: 'Marge', fmt: (v) => Math.round(v).toLocaleString('fr-FR') + ' €', default: true },
];

const PRESETS = [
  { key: 'this_week', label: 'Cette semaine', days: 0, span: 'week' },
  { key: 'this_month', label: 'Ce mois', span: 'month' },
  { key: 'this_quarter', label: 'Ce trimestre', span: 'quarter' },
  { key: 'ytd', label: 'Depuis janv.', span: 'ytd' },
  { key: 'this_year', label: 'Cette année', span: 'year' },
];

// ─── HELPERS DATE ──────────────────────────────────────────────────────────────

function iso(d) { return d.toISOString().split('T')[0]; }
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

// ─── CALCUL DU RAPPORT ─────────────────────────────────────────────────────────

/**
 * Agrège les données par (bucket × dimension) selon mode.
 * Retourne { rows: [{ key, label, extra, cells: { [bucketKey]: {kpi…} }, totals: {kpi…} }], totals: {kpi…} }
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
  const bureauSet = new Set(filters.bureau_ids || []);
  const catSet = new Set(filters.category_ids || []);

  const byKey = new Map();
  const grandTotals = { jours_prevus: 0, jours_valides: 0, ca: 0, cout: 0, marge: 0, _ca_days: 0, _tjm_sum: 0 };

  function emptyCells() {
    const o = {};
    buckets.forEach(b => { o[b.key] = { jours_prevus: 0, jours_valides: 0, ca: 0, cout: 0, marge: 0, _ca_days: 0, _tjm_sum: 0 }; });
    return o;
  }

  (assignments || []).forEach(a => {
    const m = missionById[a.mission_id];
    const c = collabById[a.collaborateur_id];
    if (!m || !c) return;
    // Filtres transverses (BU / Bureau / Catégorie) — multi-select, vide = tous
    if (buSet.size > 0 && !buSet.has(m.bu_id)) return;
    if (bureauSet.size > 0 && !bureauSet.has(m.bureau_id)) return;
    if (catSet.size > 0 && !catSet.has(m.category_id)) return;

    const tjm = Number(a.tjm || m.tjm || 0);
    const cjm = Number(a.cjm || c.cjm_defaut || 0);
    const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));

    // Détermine la clé selon le mode
    let key, label, extra = null;
    if (mode === 'projet') { key = m.id; label = m.nom; extra = m.client || m.client_nom || ''; }
    else if (mode === 'client') { key = m.client_id || m.client || 'na'; label = m.client_nom || m.client || '—'; }
    else { key = c.id; label = `${c.prenom} ${c.nom}`; extra = c.poste || ''; }

    if (!byKey.has(key)) byKey.set(key, { key, label, extra, cells: emptyCells(), totals: { jours_prevus: 0, jours_valides: 0, ca: 0, cout: 0, marge: 0, _ca_days: 0, _tjm_sum: 0 } });
    const row = byKey.get(key);

    // Pour chaque bucket, calcule l'overlap avec la plage de l'assignment
    buckets.forEach(b => {
      const aStart = a.date_debut || b.start;
      const aEnd = a.date_fin || b.endIso;
      const from = aStart > b.start ? aStart : b.start;
      const to = aEnd < b.endIso ? aEnd : b.endIso;
      if (from > to) return;
      const wd = workDays(from, to);
      const days = wd * (jpSem / 5);

      // Overrides par semaine : si définis sur ce bucket, on remplace la densité
      let effDays = days;
      if (a.staffing_overrides && typeof a.staffing_overrides === 'object' && b.key.startsWith(from.slice(0, 4) + '-W')) {
        const ov = a.staffing_overrides[b.key];
        if (ov !== undefined) effDays = wd * (Number(ov) / 100 * 5 / 5);
      }

      const cell = row.cells[b.key];
      cell.jours_prevus += effDays;
      cell.ca += effDays * tjm;
      cell.cout += effDays * cjm;
      cell.marge = cell.ca - cell.cout;
      if (tjm > 0) { cell._ca_days += effDays; cell._tjm_sum += tjm * effDays; }

      row.totals.jours_prevus += effDays;
      row.totals.ca += effDays * tjm;
      row.totals.cout += effDays * cjm;
      row.totals.marge = row.totals.ca - row.totals.cout;
      if (tjm > 0) { row.totals._ca_days += effDays; row.totals._tjm_sum += tjm * effDays; }

      grandTotals.jours_prevus += effDays;
      grandTotals.ca += effDays * tjm;
      grandTotals.cout += effDays * cjm;
      grandTotals.marge = grandTotals.ca - grandTotals.cout;
      if (tjm > 0) { grandTotals._ca_days += effDays; grandTotals._tjm_sum += tjm * effDays; }
    });

    // Jours validés depuis time_entries
    const tes = teByAssignment[a.id] || [];
    tes.forEach(te => {
      if (!te.valide_par_collab_at || !te.date) return;
      const bucket = buckets.find(b => te.date >= b.start && te.date <= b.endIso);
      if (!bucket) return;
      const d = Number(te.jours_reel || 0);
      row.cells[bucket.key].jours_valides += d;
      row.totals.jours_valides += d;
      grandTotals.jours_valides += d;
    });
  });

  // Calcul TJM moyen pondéré
  const rows = [...byKey.values()].map(r => {
    const t = r.totals;
    t.tjm = t._ca_days > 0 ? t._tjm_sum / t._ca_days : 0;
    Object.values(r.cells).forEach(c => { c.tjm = c._ca_days > 0 ? c._tjm_sum / c._ca_days : 0; });
    return r;
  }).sort((a, b) => b.totals.ca - a.totals.ca || a.label.localeCompare(b.label));

  grandTotals.tjm = grandTotals._ca_days > 0 ? grandTotals._tjm_sum / grandTotals._ca_days : 0;

  return { rows, totals: grandTotals };
}

// ─── COMPOSANT ─────────────────────────────────────────────────────────────────

export default function Rapport() {
  const { collabs } = useData();
  const [view, setView] = useState('staffing');
  const [preset, setPreset] = useState('this_month');
  const [range, setRange] = useState(presetRange('this_month'));
  const [gran, setGran] = useState('month');
  const [mode, setMode] = useState('projet');
  const [filters, setFilters] = useState({ bu_ids: [], bureau_ids: [], category_ids: [] });
  const [selectedCols, setSelectedCols] = useState(() => new Set(COLS.filter(c => c.default).map(c => c.key)));

  const [bus, setBus] = useState([]);
  const [bureaux, setBureaux] = useState([]);
  const [categories, setCategories] = useState([]);
  const [missions, setMissions] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [timeEntries, setTimeEntries] = useState([]);
  const [loading, setLoading] = useState(false);

  // Vue "Staffing individuel" force le mode consultant.
  useEffect(() => {
    if (view === 'staffing' && mode !== 'consultant') setMode('consultant');
  }, [view]);

  useEffect(() => {
    Promise.all([
      api.listBusinessUnits().catch(() => []),
      api.listBureaux().catch(() => []),
      api.listCategories().catch(() => []),
    ]).then(([b, bg, c]) => { setBus(b); setBureaux(bg); setCategories(c); });
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.getMissions().catch(() => []),
      api.getAssignments().catch(() => []),
      api.getTimeEntries({ date_from: range.from, date_to: range.to }).catch(() => []),
    ]).then(([m, a, te]) => {
      setMissions(m);
      // Garde les assignments qui recouvrent la plage sélectionnée
      const filtered = (a || []).filter(x => {
        const d0 = x.date_debut || '0000-01-01';
        const d1 = x.date_fin || '9999-12-31';
        return d0 <= range.to && d1 >= range.from;
      });
      setAssignments(filtered);
      setTimeEntries(te || []);
    }).finally(() => setLoading(false));
  }, [range.from, range.to]);

  const buckets = useMemo(() => buildBuckets(range.from, range.to, gran), [range.from, range.to, gran]);

  const report = useMemo(() => {
    if (!missions || !assignments) return null;
    return computeReport({ mode, buckets, assignments, timeEntries, missions, collabs, filters });
  }, [mode, buckets, assignments, timeEntries, missions, collabs, filters]);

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

      {/* Toolbar filtres */}
      <div className="card" style={{ padding: 16, marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Row 1 : plage de dates */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', minWidth: 80 }}>Période</span>
          {PRESETS.map(p => (
            <button key={p.key} onClick={() => applyPreset(p.key)}
              style={{
                padding: '5px 12px', borderRadius: 16, border: '1.5px solid var(--lavender)', background: preset === p.key ? 'var(--pink)' : 'var(--white)',
                color: preset === p.key ? 'white' : 'var(--navy)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              }}>{p.label}</button>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
            <input type="date" value={range.from} onChange={e => { setPreset(''); setRange(r => ({ ...r, from: e.target.value })); }}
              style={{ padding: '5px 8px', border: '1.5px solid var(--lavender)', borderRadius: 6, fontFamily: 'inherit', fontSize: '0.78rem' }} />
            <span style={{ color: 'var(--muted)' }}>→</span>
            <input type="date" value={range.to} onChange={e => { setPreset(''); setRange(r => ({ ...r, to: e.target.value })); }}
              style={{ padding: '5px 8px', border: '1.5px solid var(--lavender)', borderRadius: 6, fontFamily: 'inherit', fontSize: '0.78rem' }} />
          </div>
        </div>

        {/* Row 2 : granularité + mode */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', minWidth: 80 }}>Granularité</span>
            <div style={{ display: 'flex', gap: 2, padding: 2, background: 'var(--offwhite)', borderRadius: 8 }}>
              {GRANULARITES.map(g => (
                <button key={g.key} onClick={() => setGran(g.key)}
                  style={{
                    padding: '5px 12px', borderRadius: 6, border: 'none', background: gran === g.key ? 'var(--pink)' : 'transparent',
                    color: gran === g.key ? 'white' : 'var(--navy)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                  }}>{g.label}</button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', minWidth: 80 }}>Grouper par</span>
            <div style={{ display: 'flex', gap: 2, padding: 2, background: 'var(--offwhite)', borderRadius: 8 }}>
              {MODES.filter(m => view === 'finance' || m.key === 'consultant').map(m => (
                <button key={m.key} onClick={() => setMode(m.key)} disabled={view === 'staffing' && m.key !== 'consultant'}
                  style={{
                    padding: '5px 12px', borderRadius: 6, border: 'none', background: mode === m.key ? 'var(--pink)' : 'transparent',
                    color: mode === m.key ? 'white' : 'var(--navy)', fontSize: '0.72rem', fontWeight: 700,
                    cursor: view === 'staffing' && m.key !== 'consultant' ? 'not-allowed' : 'pointer',
                    opacity: view === 'staffing' && m.key !== 'consultant' ? 0.3 : 1, fontFamily: 'inherit',
                  }}>{m.icon} {m.label}</button>
              ))}
              {view === 'finance' && MODES.filter(m => m.key !== 'projet' && m.key !== 'client' && m.key !== 'consultant').map(m => null)}
            </div>
          </div>
        </div>

        {/* Row 3 : filtres référentiels (multi-select, vide = tous) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', minWidth: 80 }}>Filtres</span>
          <MultiSelectFilter label="BU" selected={filters.bu_ids} onChange={v => setFilters(f => ({ ...f, bu_ids: v }))} options={bus.map(b => ({ v: b.id, l: b.nom }))} />
          <MultiSelectFilter label="Bureau" selected={filters.bureau_ids} onChange={v => setFilters(f => ({ ...f, bureau_ids: v }))} options={bureaux.map(b => ({ v: b.id, l: b.nom }))} />
          <MultiSelectFilter label="Catégorie" selected={filters.category_ids} onChange={v => setFilters(f => ({ ...f, category_ids: v }))} options={categories.map(c => ({ v: c.id, l: c.nom }))} />
          {(filters.bu_ids.length > 0 || filters.bureau_ids.length > 0 || filters.category_ids.length > 0) && (
            <button onClick={() => setFilters({ bu_ids: [], bureau_ids: [], category_ids: [] })}
              style={{ padding: '5px 10px', border: 'none', background: 'var(--bg-info)', color: 'var(--text-info)', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>× Tout afficher</button>
          )}
        </div>

        {/* Row 4 : colonnes */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', minWidth: 80 }}>Colonnes</span>
          {COLS.map(col => {
            const active = selectedCols.has(col.key);
            return (
              <button key={col.key} onClick={() => toggleCol(col.key)}
                style={{
                  padding: '5px 12px', borderRadius: 16, border: '1.5px solid var(--lavender)',
                  background: active ? 'var(--navy)' : 'var(--white)', color: active ? 'white' : 'var(--navy)',
                  fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                }}>{active ? '✓ ' : ''}{col.label}</button>
            );
          })}
        </div>
      </div>

      {/* Totaux */}
      {report && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 16 }}>
          {[...selectedCols].map(k => {
            const col = COLS.find(c => c.key === k);
            return (
              <div key={k} className="card" style={{ padding: 14, borderLeft: '3px solid var(--pink)' }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.06em' }}>Total {col.label}</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--navy)', marginTop: 4 }}>{col.fmt(report.totals[k] || 0)}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tableau */}
      {loading && (!report || report.rows.length === 0) ? (
        <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Chargement…</div>
      ) : !hasData ? (
        <EmptyStateWithImport year={new Date(range.from).getFullYear()} onImported={() => { setRange(r => ({ ...r })); }} />
      ) : (
        <ReportTable report={report} buckets={buckets} selectedCols={selectedCols} mode={mode} />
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
 * Empty state qui propose d'importer les data Napta en missions + assignments natifs.
 * Une fois importé, les lignes deviennent éditables dans la fiche projet et visibles ici.
 */
function EmptyStateWithImport({ year, onImported }) {
  const [plan, setPlan] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState(null);
  const [done, setDone] = React.useState(null);

  const preview = async () => {
    setLoading(true); setErr(null);
    try {
      const p = await api.naptaMaterialize(year, true);
      setPlan(p);
    } catch (e) { setErr(e?.message || 'Erreur'); }
    finally { setLoading(false); }
  };
  const apply = async () => {
    setLoading(true); setErr(null);
    try {
      const p = await api.naptaMaterialize(year, false);
      setDone(p);
      onImported?.();
    } catch (e) { setErr(e?.message || 'Erreur'); }
    finally { setLoading(false); }
  };

  return (
    <div className="card" style={{ padding: 24, borderLeft: '4px solid var(--blue)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
        <div style={{ fontSize: '1.8rem' }}>📊</div>
        <div style={{ flex: 1 }}>
          <div style={{ color: 'var(--navy)', fontWeight: 700, fontSize: '1rem', marginBottom: 6 }}>Aucune donnée native pour cette période</div>
          <div style={{ color: 'var(--muted)', fontSize: '0.88rem', marginBottom: 14, lineHeight: 1.5 }}>
            Les rapports s'appuient sur les <strong>assignments</strong> et <strong>time_entries</strong> natifs de l'app.
            La data Napta importée en CSV reste dans <code>napta_staffing</code>, mais n'est pas lue par ce module.
            Tu peux la matérialiser en missions + assignments natifs — ils deviennent alors modifiables dans la fiche projet
            et les nouveaux assignments peuvent être ajoutés manuellement.
          </div>

          {!plan && !done && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" onClick={preview} disabled={loading}>
                {loading ? 'Analyse…' : `🔍 Prévisualiser l'import Napta ${year}`}
              </button>
              <a href="https://app.napta.io" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none' }}>
                Ouvrir Napta ↗
              </a>
            </div>
          )}

          {plan && !done && (
            <div style={{ marginTop: 6 }}>
              <div style={{ padding: 14, background: 'var(--bg-info)', borderRadius: 10, fontSize: '0.85rem', color: 'var(--text-info)', marginBottom: 12 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Plan d'import pour {plan.year} :</div>
                <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
                  <li><strong>{plan.missions_created}</strong> missions à créer · <strong>{plan.missions_existing}</strong> déjà présentes</li>
                  <li><strong>{plan.assignments_created}</strong> assignments à créer · <strong>{plan.assignments_existing}</strong> déjà présents</li>
                </ul>
                <div style={{ marginTop: 10, fontSize: '0.78rem', opacity: 0.85 }}>
                  Idempotent : relancer l'opération ne duplique rien. Les missions créées sont rangées en catégorie <em>Projet clients</em>.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary btn-sm" onClick={apply} disabled={loading}>
                  {loading ? 'Import…' : '✓ Confirmer l\'import'}
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setPlan(null)}>Annuler</button>
              </div>
            </div>
          )}

          {done && (
            <div style={{ padding: 14, background: 'var(--bg-good, #E6F7F0)', borderRadius: 10, fontSize: '0.88rem', color: 'var(--good, #0E9F6E)' }}>
              ✓ Import terminé : <strong>{done.missions_created}</strong> missions et <strong>{done.assignments_created}</strong> assignments créés.
              Les données apparaîtront dans le rapport au prochain chargement.
            </div>
          )}

          {err && <div style={{ color: 'var(--text-danger)', fontSize: '0.82rem', marginTop: 10 }}>⚠️ {err}</div>}
        </div>
      </div>
    </div>
  );
}

function ReportTable({ report, buckets, selectedCols, mode }) {
  const colList = [...selectedCols].map(k => COLS.find(c => c.key === k));
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem' }}>
          <thead>
            <tr style={{ background: 'var(--offwhite)' }}>
              <th style={{ padding: '10px 14px', textAlign: 'left', color: 'var(--navy)', position: 'sticky', left: 0, background: 'var(--offwhite)', zIndex: 2, minWidth: 220, borderBottom: '2px solid var(--lavender)' }}>
                {mode === 'consultant' ? 'Consultant' : mode === 'client' ? 'Client' : 'Projet'}
              </th>
              {buckets.map(b => (
                <th key={b.key} colSpan={colList.length} style={{ padding: '8px 6px', textAlign: 'center', color: 'var(--navy)', borderBottom: '2px solid var(--lavender)', borderLeft: '1px dashed var(--lavender)' }}>
                  <div style={{ fontWeight: 700, fontSize: '0.72rem' }}>{b.label}</div>
                </th>
              ))}
              <th colSpan={colList.length} style={{ padding: '8px 6px', textAlign: 'center', color: 'var(--navy)', borderBottom: '2px solid var(--lavender)', borderLeft: '2px solid var(--navy)', background: 'var(--white)' }}>
                <div style={{ fontWeight: 800, fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Total</div>
              </th>
            </tr>
            <tr style={{ background: 'var(--white)' }}>
              <th style={{ padding: '6px 14px', position: 'sticky', left: 0, background: 'var(--white)', zIndex: 2, borderBottom: '1px solid var(--lavender)' }} />
              {buckets.map(b => colList.map(c => (
                <th key={b.key + c.key} style={{ padding: '4px 6px', color: 'var(--muted)', fontSize: '0.64rem', textTransform: 'uppercase', fontWeight: 700, borderBottom: '1px solid var(--lavender)', borderLeft: colList.indexOf(c) === 0 ? '1px dashed var(--lavender)' : 'none' }}>
                  {c.label}
                </th>
              )))}
              {colList.map((c, i) => (
                <th key={'tot-' + c.key} style={{ padding: '4px 6px', color: 'var(--muted)', fontSize: '0.64rem', textTransform: 'uppercase', fontWeight: 700, borderBottom: '1px solid var(--lavender)', borderLeft: i === 0 ? '2px solid var(--navy)' : 'none' }}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map(r => (
              <tr key={r.key}>
                <td style={{ padding: '8px 14px', position: 'sticky', left: 0, background: 'var(--white)', boxShadow: '1px 0 0 var(--lavender)' }}>
                  <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.82rem' }}>{r.label}</div>
                  {r.extra && <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>{r.extra}</div>}
                </td>
                {buckets.map(b => colList.map((c, i) => {
                  const v = r.cells[b.key][c.key] || 0;
                  const isEmpty = v === 0;
                  return (
                    <td key={b.key + c.key} style={{
                      padding: '8px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums',
                      color: isEmpty ? 'var(--muted)' : (c.key === 'marge' && v < 0 ? 'var(--text-danger)' : 'var(--navy)'),
                      opacity: isEmpty ? 0.3 : 1,
                      borderLeft: i === 0 ? '1px dashed var(--lavender)' : 'none', borderBottom: '1px solid var(--rule, var(--offwhite))',
                    }}>
                      {isEmpty ? '—' : c.fmt(v)}
                    </td>
                  );
                }))}
                {colList.map((c, i) => {
                  const v = r.totals[c.key] || 0;
                  return (
                    <td key={'rt-' + c.key} style={{
                      padding: '8px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700,
                      color: c.key === 'marge' && v < 0 ? 'var(--text-danger)' : 'var(--navy)',
                      background: 'var(--offwhite)',
                      borderLeft: i === 0 ? '2px solid var(--navy)' : 'none', borderBottom: '1px solid var(--rule, var(--offwhite))',
                    }}>
                      {c.fmt(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
