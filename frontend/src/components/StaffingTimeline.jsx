import { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';

// Convertit util_rate (0.5) + jours ouvrés d'une semaine (5) → jours staffés
// Napta : 1 semaine standard = 5 jours ouvrés. util_rate peut dépasser 1 (sur-staffing).
function utilToDays(util) {
  const n = typeof util === 'string' ? parseFloat(util) : util;
  return Number.isFinite(n) ? n * 5 : 0;
}

function fmtWeek(period) {
  // "2026-W01" → "W01"
  return period?.split('-W')[1] ? `W${period.split('-W')[1]}` : period;
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

/**
 * StaffingTimeline — affiche le staffing hebdo d'un collab pour une année donnée.
 * props :
 *   collabId (uuid)
 *   year (int, défaut 2026)
 *   collabLabel (string, optionnel — nom du collab pour le titre)
 */
export function StaffingTimeline({ collabId, year = 2026, collabLabel }) {
  const [rows, setRows] = useState(null);  // null = loading, [] = empty
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!collabId) return;
    setRows(null);
    setError(null);
    api.naptaGetStaffing(collabId, year)
      .then(setRows)
      .catch(e => setError(e?.message || 'Erreur de chargement'));
  }, [collabId, year]);

  // Regroupe par semaine, puis liste les staffings de la semaine
  const { byWeek, stats } = useMemo(() => {
    if (!rows) return { byWeek: new Map(), stats: null };
    const byWeek = new Map();  // period → { startDate, items: [{project, client, util, days}] }
    const projectDays = new Map();  // project → days total
    let totalDays = 0;
    for (const r of rows) {
      const util = r.util_rate;
      const utilN = typeof util === 'string' ? parseFloat(util) : util;
      if (!Number.isFinite(utilN) || utilN === 0) continue;
      if (!r.project) continue;  // Empty staffing = pas de projet
      const days = utilN * 5;
      totalDays += days;
      projectDays.set(r.project, (projectDays.get(r.project) || 0) + days);
      if (!byWeek.has(r.period)) byWeek.set(r.period, { startDate: r.period_start_date, items: [] });
      byWeek.get(r.period).items.push({
        project: r.project,
        client: r.client,
        assignmentTitle: r.assignment_title,
        util: utilN,
        days,
      });
    }
    const stats = {
      totalDays: Math.round(totalDays * 10) / 10,
      projectCount: projectDays.size,
      avgUtil: byWeek.size ? Math.round(totalDays / byWeek.size / 5 * 100) : 0,
      projectDays: Array.from(projectDays.entries()).sort((a, b) => b[1] - a[1]),
    };
    return { byWeek, stats };
  }, [rows]);

  if (error) return (
    <div className="card" style={{ padding: 16, textAlign: 'center' }}>
      <div style={{ color: 'var(--text-danger)', fontSize: '0.9rem' }}>
        ⚠️ {error === 'Request failed with status code 404' || /404/.test(error)
          ? `Aucune donnée Napta importée pour ${year}. Un admin doit uploader le CSV dans Paramètres.`
          : error}
      </div>
    </div>
  );

  if (rows === null) return (
    <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>
      Chargement...
    </div>
  );

  if (rows.length === 0 || stats.totalDays === 0) return (
    <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>
      Aucun staffing projet pour {collabLabel || 'ce collaborateur'} en {year}.
    </div>
  );

  const weeksSorted = Array.from(byWeek.keys()).sort();

  return (
    <div>
      {/* Résumé */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
        <div className="card" style={{ textAlign: 'center', padding: 14 }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--navy)' }}>{stats.totalDays}j</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Jours staffés</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 14 }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--pink)' }}>{stats.projectCount}</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Projets</div>
        </div>
        <div className="card" style={{ textAlign: 'center', padding: 14 }}>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--green)' }}>{stats.avgUtil}%</div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Taux moyen</div>
        </div>
      </div>

      {/* Détail par projet (cumul) */}
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', textTransform: 'uppercase', marginBottom: 10 }}>Cumul par projet</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {stats.projectDays.map(([project, days]) => (
            <div key={project} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
              <div style={{ flex: 1, color: 'var(--navy)', fontWeight: 600 }}>{project}</div>
              <div style={{ color: days > 5 ? 'var(--text-success)' : 'var(--muted)', fontWeight: 700 }}>
                {Math.round(days * 10) / 10}j
                {days > 5 && <span style={{ fontSize: '0.7rem', marginLeft: 6, padding: '1px 6px', borderRadius: 4, background: 'var(--bg-success)', color: 'var(--text-success)' }}>éval. éligible</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Timeline hebdo */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '10px 14px', background: 'var(--navy)', color: 'white', fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase' }}>
          Timeline hebdo {year} ({weeksSorted.length} semaines avec staffing)
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
            <thead>
              <tr style={{ background: 'var(--offwhite)', color: 'var(--navy)' }}>
                <th style={{ padding: '8px 12px', textAlign: 'left', width: 70 }}>Semaine</th>
                <th style={{ padding: '8px 12px', textAlign: 'left', width: 90 }}>Date</th>
                <th style={{ padding: '8px 12px', textAlign: 'left' }}>Projets</th>
                <th style={{ padding: '8px 12px', textAlign: 'right', width: 80 }}>Util.</th>
                <th style={{ padding: '8px 12px', textAlign: 'right', width: 80 }}>Jours</th>
              </tr>
            </thead>
            <tbody>
              {weeksSorted.map(period => {
                const w = byWeek.get(period);
                const totalUtil = w.items.reduce((s, i) => s + i.util, 0);
                const totalDays = w.items.reduce((s, i) => s + i.days, 0);
                const pct = Math.round(totalUtil * 100);
                const color = pct >= 100 ? 'var(--text-success)' : pct >= 50 ? 'var(--navy)' : 'var(--text-warning)';
                return (
                  <tr key={period} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 700, color: 'var(--navy)' }}>{fmtWeek(period)}</td>
                    <td style={{ padding: '10px 12px', color: 'var(--muted)' }}>{fmtDate(w.startDate)}</td>
                    <td style={{ padding: '10px 12px' }}>
                      {w.items.map((it, i) => (
                        <div key={i} style={{ marginBottom: i < w.items.length - 1 ? 4 : 0 }}>
                          <span style={{ fontWeight: 600, color: 'var(--navy)' }}>{it.project}</span>
                          {it.client && <span style={{ color: 'var(--muted)', fontSize: '0.78rem' }}> · {it.client}</span>}
                          <span style={{ fontSize: '0.78rem', marginLeft: 8, color: 'var(--muted)' }}>({Math.round(it.util * 100)}%)</span>
                        </div>
                      ))}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color }}>{pct}%</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: 'var(--navy)' }}>{Math.round(totalDays * 10) / 10}j</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
