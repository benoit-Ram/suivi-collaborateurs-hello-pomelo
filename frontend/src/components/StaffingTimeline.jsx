import { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';

// Classification facturé vs interne. Les projets "Hello Pomelo - Interne"
// (Avant-vente, Autres projets, Formation, Recrutement, RH-Management, etc.)
// sont groupés à part pour isoler le staffing commercial du support interne.
function isInternal(row) {
  const c = (row.client || '').toLowerCase();
  const cat = (row.project_category || '').toLowerCase();
  const bu = (row.business_unit_project || '').toLowerCase();
  return c.includes('interne') || cat.includes('interne') || bu.includes('interne');
}

function parseUtil(v) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : 0;
}

function utilToColor(util) {
  // 0 = vide ; 0-50% = jaune pâle ; 50-80% = vert clair ; 80-120% = vert foncé ; >120% = orange (sur-staffing)
  if (util <= 0) return { bg: 'transparent', color: 'var(--muted)' };
  if (util < 0.5) return { bg: '#FEF3C7', color: '#92400E' };
  if (util < 0.8) return { bg: '#D1FAE5', color: '#065F46' };
  if (util <= 1.2) return { bg: '#A7F3D0', color: '#064E3B' };
  return { bg: '#FDBA74', color: '#7C2D12' };
}

function weekRange(year) {
  // Retourne W01..W52 (ou W53 si l'année en a une)
  // Approche simple : W01 → W53. Les semaines sans data seront vides dans la matrice.
  return Array.from({ length: 53 }, (_, i) => `${year}-W${String(i + 1).padStart(2, '0')}`);
}

/**
 * StaffingTimeline — matrice projets × semaines (Napta).
 *
 * - Lignes : projets groupés par facturé puis interne, triés par jours décroissants
 * - Colonnes : semaines W01..W53 de l'année
 * - Cellules : % util. coloré ; vide = pas de staffing cette semaine
 * - Scrollable horizontalement (sticky 1ère colonne projet)
 */
export function StaffingTimeline({ collabId, year = 2026, collabLabel }) {
  const [rows, setRows] = useState(null);  // null = loading, [] = empty
  const [error, setError] = useState(null);
  // Jours par défaut (0,5 = demi-journée), toggle local pour repasser en %.
  const [unit, setUnit] = useState(() => {
    try { return localStorage.getItem('hp_staffing_unit') === 'pct' ? 'pct' : 'jours'; } catch { return 'jours'; }
  });
  const toggleUnit = () => {
    const next = unit === 'jours' ? 'pct' : 'jours';
    setUnit(next);
    try { localStorage.setItem('hp_staffing_unit', next); } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!collabId) return;
    setRows(null);
    setError(null);
    api.naptaGetStaffing(collabId, year)
      .then(setRows)
      .catch(e => setError(e?.message || 'Erreur de chargement'));
  }, [collabId, year]);

  // Organise les data : project → { isInternal, meta, weeksMap: Map(period → util), totalDays }
  const { facturesList, internesList, stats, weeks } = useMemo(() => {
    if (!rows) return { facturesList: [], internesList: [], stats: null, weeks: [] };
    const byProject = new Map();
    for (const r of rows) {
      const util = parseUtil(r.util_rate);
      if (util === 0) continue;
      if (!r.project) continue;
      const key = r.project;
      if (!byProject.has(key)) {
        byProject.set(key, {
          project: key,
          client: r.client,
          category: r.project_category,
          bu: r.business_unit_project,
          internal: isInternal(r),
          weeksMap: new Map(),
          totalDays: 0,
        });
      }
      const p = byProject.get(key);
      const prev = p.weeksMap.get(r.period) || 0;
      p.weeksMap.set(r.period, prev + util);
      p.totalDays += util * 5;
    }
    const all = Array.from(byProject.values()).sort((a, b) => b.totalDays - a.totalDays);
    const facturesList = all.filter(p => !p.internal);
    const internesList = all.filter(p => p.internal);

    const stats = {
      facturesDays: Math.round(facturesList.reduce((s, p) => s + p.totalDays, 0) * 10) / 10,
      internesDays: Math.round(internesList.reduce((s, p) => s + p.totalDays, 0) * 10) / 10,
      facturesCount: facturesList.length,
      internesCount: internesList.length,
    };

    // Sous-ensemble de semaines réellement utilisées (évite 53 colonnes vides si année partielle)
    const usedWeeks = new Set();
    for (const p of byProject.values()) for (const k of p.weeksMap.keys()) usedWeeks.add(k);
    const weeks = weekRange(year).filter(w => usedWeeks.has(w));

    return { facturesList, internesList, stats, weeks };
  }, [rows, year]);

  if (error) return (
    <div className="card" style={{ padding: 16, textAlign: 'center' }}>
      <div style={{ color: 'var(--text-danger)', fontSize: '0.9rem' }}>⚠️ {error}</div>
    </div>
  );

  if (rows === null) return (
    <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>
      Chargement...
    </div>
  );

  if (rows.length === 0 || (facturesList.length === 0 && internesList.length === 0)) return (
    <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>
      Aucun staffing projet pour {collabLabel || 'ce collaborateur'} en {year}.
    </div>
  );

  const totalDays = (stats.facturesDays || 0) + (stats.internesDays || 0);
  const facturesRatio = totalDays > 0 ? Math.round((stats.facturesDays / totalDays) * 100) : 0;

  return (
    <div>
      {/* Stats facturé / interne */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
        <div className="card" style={{ textAlign: 'center', padding: 14, borderTop: '3px solid var(--green)' }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-success)' }}>{stats.facturesDays}j</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>💼 Facturé ({stats.facturesCount} projets)</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 14, borderTop: '3px solid var(--navy)' }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--navy)' }}>{stats.internesDays}j</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>🏠 Interne ({stats.internesCount} projets)</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 14, borderTop: '3px solid var(--pink)' }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--pink)' }}>{facturesRatio}%</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Ratio facturé</div>
        </div>
      </div>

      {/* Matrice projets × semaines */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '10px 14px', background: 'var(--header-dark)', color: 'var(--on-header-dark)', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>Matrice staffing {year} — {weeks.length} semaines actives</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button onClick={toggleUnit} style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'none', background: 'rgba(255,255,255,0.15)', color: 'white', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit', minHeight: 28 }} title="Basculer jours ↔ %">
              {unit === 'jours' ? '📊 Jours' : '% Taux'} ⇄
            </button>
            <span style={{ fontSize: '0.7rem', opacity: 0.8, textTransform: 'none', fontWeight: 600, display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center' }}><span style={{ display: 'inline-block', width: 10, height: 10, background: '#FEF3C7', marginRight: 4, borderRadius: 2 }} />&lt;50%</span>
              <span style={{ display: 'inline-flex', alignItems: 'center' }}><span style={{ display: 'inline-block', width: 10, height: 10, background: '#D1FAE5', marginRight: 4, borderRadius: 2 }} />50-80%</span>
              <span style={{ display: 'inline-flex', alignItems: 'center' }}><span style={{ display: 'inline-block', width: 10, height: 10, background: '#A7F3D0', marginRight: 4, borderRadius: 2 }} />80-120%</span>
              <span style={{ display: 'inline-flex', alignItems: 'center' }}><span style={{ display: 'inline-block', width: 10, height: 10, background: '#FDBA74', marginRight: 4, borderRadius: 2 }} />&gt;120%</span>
            </span>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.75rem', minWidth: '100%' }}>
            <thead>
              <tr style={{ background: 'var(--offwhite)' }}>
                <th style={{ padding: '8px 10px', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--offwhite)', zIndex: 2, minWidth: 220, borderRight: '2px solid var(--border)', color: 'var(--navy)' }}>
                  Projet
                </th>
                <th style={{ padding: '8px 10px', textAlign: 'right', color: 'var(--navy)', minWidth: 60 }}>Total</th>
                {weeks.map(w => (
                  <th key={w} style={{ padding: '6px 2px', textAlign: 'center', color: 'var(--muted)', fontWeight: 700, minWidth: 34 }}>
                    {w.split('-W')[1]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {facturesList.length > 0 && (
                <>
                  <tr>
                    <td colSpan={weeks.length + 2} style={{ padding: '10px 10px 6px', background: 'var(--bg-success)', color: 'var(--text-success)', fontWeight: 700, fontSize: '0.78rem', position: 'sticky', left: 0, borderTop: '1px solid var(--border)' }}>
                      💼 FACTURÉ — {stats.facturesDays}j sur {stats.facturesCount} projet{stats.facturesCount > 1 ? 's' : ''}
                    </td>
                  </tr>
                  {facturesList.map(p => <MatrixRow key={p.project} p={p} weeks={weeks} unit={unit} />)}
                </>
              )}
              {internesList.length > 0 && (
                <>
                  <tr>
                    <td colSpan={weeks.length + 2} style={{ padding: '12px 10px 6px', background: 'var(--bg-highlight)', color: 'var(--navy)', fontWeight: 700, fontSize: '0.78rem', position: 'sticky', left: 0, borderTop: '1px solid var(--border)' }}>
                      🏠 INTERNE — {stats.internesDays}j sur {stats.internesCount} projet{stats.internesCount > 1 ? 's' : ''}
                    </td>
                  </tr>
                  {internesList.map(p => <MatrixRow key={p.project} p={p} weeks={weeks} unit={unit} />)}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function MatrixRow({ p, weeks, unit = 'jours' }) {
  const totalDaysRounded = Math.round(p.totalDays * 100) / 100;
  // util est un ratio 0..1 (Napta). Jours/semaine = util * 5.
  const fmtCell = (util) => {
    if (util <= 0) return '';
    if (unit === 'jours') {
      const j = util * 5;
      // 2 décimales, mais on supprime les zéros inutiles (0,50 → 0,5 ; 1,00 → 1).
      return j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
    }
    return Math.round(util * 100);
  };
  return (
    <tr style={{ borderTop: '1px solid var(--border)' }}>
      <td style={{ padding: '8px 10px', position: 'sticky', left: 0, background: 'var(--white)', borderRight: '2px solid var(--border)', zIndex: 1 }}>
        <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.82rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 240 }} title={p.project}>
          {p.project}
        </div>
        {p.client && <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>{p.client}</div>}
      </td>
      <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700, color: 'var(--navy)', fontSize: '0.82rem' }}>
        {totalDaysRounded.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j
      </td>
      {weeks.map(w => {
        const util = p.weeksMap.get(w) || 0;
        const { bg, color } = utilToColor(util);
        const val = fmtCell(util);
        const pct = util > 0 ? Math.round(util * 100) : null;
        return (
          <td
            key={w}
            style={{ padding: '4px 2px', textAlign: 'center', background: bg, color, borderLeft: '1px solid var(--border)', fontWeight: 700, fontSize: '0.68rem' }}
            title={`${w} — ${pct !== null ? `${pct}% (${(util * 5).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j/sem)` : 'vide'}`}
          >
            {val}
          </td>
        );
      })}
    </tr>
  );
}
