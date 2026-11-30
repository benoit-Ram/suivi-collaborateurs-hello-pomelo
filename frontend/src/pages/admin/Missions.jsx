import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader, Modal } from '../../components/UI';
import { useData } from '../../services/DataContext';

/**
 * Admin — Missions (vue Napta).
 *
 * Source : table napta_staffing (imports CSV Napta par l'admin dans Settings).
 * À terme, cette table sera la source unique côté app (Napta sera déprécié).
 *
 * Fonctionnalités :
 * - Liste agrégée des projets avec total jours + nb collabs
 * - Pour chaque projet, détail des collabs staffés avec jours cumulés
 * - Édition inline des lignes de staffing (modifier jours, supprimer, réassigner)
 *
 * NB: l'ancienne page admin (missions app, assignments, suivi financier, timeline)
 * est conservée dans Missions.legacy.jsx.
 */
export default function Missions() {
  const { collabs, showToast } = useData();
  const [year, setYear] = useState(2026);
  const [availableYears, setAvailableYears] = useState([2026]);
  const [projects, setProjects] = useState(null);
  const [expanded, setExpanded] = useState(null);
  const [filter, setFilter] = useState('');
  const [editRow, setEditRow] = useState(null);

  const loadProjects = () => {
    setProjects(null);
    api.naptaGetProjects(year).then(setProjects).catch(() => setProjects([]));
  };

  useEffect(() => {
    api.naptaGetYears()
      .then(ys => {
        if (ys?.length) {
          setAvailableYears(ys);
          if (!ys.includes(year)) setYear(ys[0]);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => { loadProjects(); }, [year]);

  const filtered = useMemo(() => {
    if (!projects) return null;
    const f = filter.trim().toLowerCase();
    if (!f) return projects;
    return projects.filter(p =>
      (p.project || '').toLowerCase().includes(f) ||
      (p.client || '').toLowerCase().includes(f) ||
      (p.business_unit_project || '').toLowerCase().includes(f) ||
      p.collabs.some(c => `${c.prenom} ${c.nom}`.toLowerCase().includes(f))
    );
  }, [projects, filter]);

  const totals = useMemo(() => {
    if (!projects) return { projects: 0, days: 0, collabs: 0 };
    const allCollabs = new Set();
    let days = 0;
    for (const p of projects) {
      days += p.totalDays;
      for (const c of p.collabs) allCollabs.add(c.id);
    }
    return { projects: projects.length, days: Math.round(days * 10) / 10, collabs: allCollabs.size };
  }, [projects]);

  return (
    <div>
      <PageHeader title="Missions" subtitle="Staffing projets (données Napta)" />

      {/* Barre d'outils */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14, background: 'var(--offwhite)', padding: 12, borderRadius: 12 }}>
        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>Année :</label>
        <select value={year} onChange={e => setYear(parseInt(e.target.value, 10))} style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}>
          {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <input
          type="text"
          placeholder="🔍 Rechercher projet, client, BU, collaborateur..."
          value={filter}
          onChange={e => setFilter(e.target.value)}
          style={{ flex: 1, minWidth: 220, padding: '8px 12px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}
        />
      </div>

      {/* Stats */}
      {projects !== null && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
          <div className="card" style={{ textAlign: 'center', padding: 14 }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--navy)' }}>{totals.projects}</div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Projets</div>
          </div>
          <div className="card" style={{ textAlign: 'center', padding: 14 }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--pink)' }}>{totals.collabs}</div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Collaborateurs staffés</div>
          </div>
          <div className="card" style={{ textAlign: 'center', padding: 14 }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--green)' }}>{totals.days}j</div>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginTop: 4 }}>Jours staffés total</div>
          </div>
        </div>
      )}

      {/* Liste projets */}
      {projects === null && (
        <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>
      )}
      {projects !== null && projects.length === 0 && (
        <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>
          Aucune donnée Napta pour {year}. Uploade un rapport CSV depuis <strong>Paramètres → Staffing Napta</strong>.
        </div>
      )}
      {filtered && filtered.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filtered.map(p => (
            <div key={p.project} className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div
                onClick={() => setExpanded(expanded === p.project ? null : p.project)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', cursor: 'pointer', background: expanded === p.project ? 'var(--bg-highlight)' : 'transparent' }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)' }}>{p.project}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 2 }}>
                    {p.client && <>🏢 {p.client}</>}
                    {p.business_unit_project && <> · 🏷️ {p.business_unit_project}</>}
                    {p.project_category && <> · 📁 {p.project_category}</>}
                  </div>
                </div>
                <div style={{ textAlign: 'right', fontSize: '0.82rem', color: 'var(--navy)', fontWeight: 700 }}>
                  <div>{p.totalDays}j</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)', fontWeight: 600 }}>{p.collabs.length} collab{p.collabs.length > 1 ? 's' : ''}</div>
                </div>
                <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>{expanded === p.project ? '▼' : '▶'}</div>
              </div>
              {expanded === p.project && (
                <div style={{ borderTop: '1px solid var(--border)', padding: '12px 18px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: 'var(--navy)' }}>
                        <th style={{ padding: '6px 8px', fontSize: '0.72rem', textTransform: 'uppercase' }}>Collaborateur</th>
                        <th style={{ padding: '6px 8px', fontSize: '0.72rem', textTransform: 'uppercase' }}>Poste</th>
                        <th style={{ padding: '6px 8px', fontSize: '0.72rem', textTransform: 'uppercase', textAlign: 'right' }}>Jours cumulés</th>
                        <th style={{ padding: '6px 8px', fontSize: '0.72rem', textTransform: 'uppercase', textAlign: 'right' }}>Statut éval</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.collabs.map(c => (
                        <tr key={c.id} style={{ borderTop: '1px solid var(--border)' }}>
                          <td style={{ padding: '8px', fontWeight: 600 }}>{c.prenom} {c.nom}</td>
                          <td style={{ padding: '8px', color: 'var(--muted)' }}>{c.poste || '—'}</td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700, color: c.days > 5 ? 'var(--text-success)' : 'var(--navy)' }}>
                            {c.days}j
                          </td>
                          <td style={{ padding: '8px', textAlign: 'right', fontSize: '0.78rem' }}>
                            {c.days > 5
                              ? <span style={{ padding: '2px 8px', borderRadius: 4, background: 'var(--bg-success)', color: 'var(--text-success)', fontWeight: 700 }}>éval. éligible</span>
                              : <span style={{ color: 'var(--muted)' }}>&lt;5j</span>
                            }
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 10, fontStyle: 'italic' }}>
                    💡 L'édition fine des lignes hebdo (jours par semaine, réassignation) arrivera avec la Phase 2 (éval croisée).
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
