import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../../services/api';

/**
 * Résumé "accueil" d'un collaborateur :
 *  - 3 cartes : jours facturés YTD, jours internes YTD, ratio facturé
 *  - Liste des missions staffées sur la semaine courante
 *
 * Source : napta_staffing (import CSV), filtré sur l'année courante.
 */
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

/** Semaine ISO au format `${year}-W${NN}` pour une date donnée. */
function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}

export default function AccueilSummary({ collabId }) {
  const [rows, setRows] = useState(null);
  const year = new Date().getFullYear();
  const currentWeek = useMemo(() => isoWeekKey(new Date()), []);

  useEffect(() => {
    if (!collabId) return;
    setRows(null);
    api.naptaGetStaffing(collabId, year)
      .then(setRows)
      .catch(() => setRows([]));
  }, [collabId, year]);

  const { facturesDays, internesDays, facturesCount, internesCount, weekRows } = useMemo(() => {
    if (!rows) return { facturesDays: 0, internesDays: 0, facturesCount: 0, internesCount: 0, weekRows: [] };
    // Agrégation YTD par projet, partagée entre « cette semaine » et stats globales.
    const projets = new Map();
    const currentWeekByProject = new Map();
    for (const r of rows) {
      const util = parseUtil(r.util_rate);
      if (util === 0) continue;
      const key = r.project || '(sans projet)';
      const intern = isInternal(r);
      if (!projets.has(key)) projets.set(key, { project: key, client: r.client, internal: intern, days: 0 });
      projets.get(key).days += util * 5;
      if (r.period === currentWeek) {
        const prev = currentWeekByProject.get(key) || { project: key, client: r.client, internal: intern, days: 0 };
        prev.days += util * 5;
        currentWeekByProject.set(key, prev);
      }
    }
    const all = Array.from(projets.values());
    const factures = all.filter(p => !p.internal);
    const internes = all.filter(p => p.internal);
    return {
      facturesDays: Math.round(factures.reduce((s, p) => s + p.days, 0) * 10) / 10,
      internesDays: Math.round(internes.reduce((s, p) => s + p.days, 0) * 10) / 10,
      facturesCount: factures.length,
      internesCount: internes.length,
      weekRows: Array.from(currentWeekByProject.values()).sort((a, b) => b.days - a.days),
    };
  }, [rows, currentWeek]);

  const totalDays = facturesDays + internesDays;
  const ratio = totalDays > 0 ? Math.round((facturesDays / totalDays) * 100) : 0;

  if (rows === null) {
    return <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>Chargement du staffing…</div>;
  }

  return (
    <div style={{ marginBottom: 24 }}>
      <div className="section-title" style={{ marginTop: 0 }}>🚀 Mes missions — {year}</div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 16 }}>
        <div className="card" style={{ textAlign: 'center', padding: 14, borderTop: '3px solid var(--green)' }}>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--text-success)' }}>{facturesDays}j</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>💼 Facturé ({facturesCount} projet{facturesCount > 1 ? 's' : ''})</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 14, borderTop: '3px solid var(--navy)' }}>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--navy)' }}>{internesDays}j</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>🏠 Interne ({internesCount} projet{internesCount > 1 ? 's' : ''})</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 14, borderTop: '3px solid var(--pink)' }}>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--pink)' }}>{ratio}%</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Ratio facturé</div>
        </div>
      </div>

      <div className="card" style={{ padding: 16 }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--pink)', marginBottom: 10, letterSpacing: '0.06em' }}>
          📅 Cette semaine ({currentWeek.split('-W')[1] ? `S${currentWeek.split('-W')[1]}` : currentWeek})
        </div>
        {weekRows.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--muted)', fontStyle: 'italic' }}>
            Aucune mission staffée cette semaine.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {weekRows.map(p => (
              <div key={p.project}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', background: p.internal ? 'var(--bg-highlight)' : 'var(--bg-success)', borderRadius: 8 }}>
                <span style={{ fontSize: '1rem' }}>{p.internal ? '🏠' : '💼'}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.project}</div>
                  {p.client && <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{p.client}</div>}
                </div>
                <div style={{ fontWeight: 700, color: p.internal ? 'var(--navy)' : 'var(--text-success)', fontSize: '0.92rem', fontVariantNumeric: 'tabular-nums' }}>
                  {p.days.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
