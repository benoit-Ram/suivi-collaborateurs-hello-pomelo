import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../../services/api';

/**
 * Feuille de temps — Phase 5 UI.
 *
 * Inspirée de Napta : grille projets × jours ouvrés d'une semaine.
 * Pour chaque cellule : prévisionnel (gris) + réel éditable.
 * Statut par ligne : à compléter / enregistré / en attente / approuvé.
 *
 * Source :
 *  - assignments (collab × projet × plage) pour le prévisionnel
 *  - time_entries (assignment_id × date) pour le réel
 */
const DAYS = [
  { key: 'mon', label: 'LUNDI', offset: 0 },
  { key: 'tue', label: 'MARDI', offset: 1 },
  { key: 'wed', label: 'MERCREDI', offset: 2 },
  { key: 'thu', label: 'JEUDI', offset: 3 },
  { key: 'fri', label: 'VENDREDI', offset: 4 },
];

// Retourne le lundi de la semaine qui contient la date
function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1 - day);
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function weekNumber(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

function iso(date) {
  return date.toISOString().split('T')[0];
}

function fmtDay(d) {
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

export default function FeuilleTempsTab({ currentCollab }) {
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date()));
  const [assignments, setAssignments] = useState(null);
  const [entries, setEntries] = useState({}); // key = assignment_id + '-' + date, value = time_entry row
  const [saving, setSaving] = useState(false);

  const weekDates = useMemo(() => DAYS.map(d => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + d.offset);
    return { ...d, date, iso: iso(date) };
  }), [weekStart]);

  const weekLabel = `S${weekNumber(weekStart)} du ${fmtDay(weekStart)} au ${fmtDay(weekDates[4].date)}`;

  const load = async () => {
    if (!currentCollab?.id) return;
    setAssignments(null);
    try {
      const all = await api.getAssignments({ collaborateur_id: currentCollab.id });
      // Garde ceux qui recouvrent la semaine
      const weekEnd = weekDates[4].iso;
      const active = (all || []).filter(a => {
        const d0 = a.date_debut || '0000-01-01';
        const d1 = a.date_fin || '9999-12-31';
        return d0 <= weekEnd && d1 >= weekStart.toISOString().split('T')[0];
      });
      setAssignments(active);

      // Charge les time_entries pour cette semaine
      const te = await api.getTimeEntries({
        collaborateur_id: currentCollab.id,
        date_from: weekStart.toISOString().split('T')[0],
        date_to: weekEnd,
      }).catch(() => []);
      const map = {};
      for (const e of (te || [])) {
        map[`${e.assignment_id}-${e.date?.split?.('T')?.[0] || e.date}`] = e;
      }
      setEntries(map);
    } catch (e) {
      console.error('FeuilleTemps load error', e);
      setAssignments([]);
    }
  };
  useEffect(() => { load(); }, [currentCollab?.id, weekStart.toISOString()]);

  const previsionnel = (assignment, dateIso) => {
    // Prévisionnel jour = (jours_par_semaine / 5) * 7h  (standard 7h/jour ouvré)
    const jps = Number(assignment.jours_par_semaine) || (Number(assignment.taux_staffing) || 100) / 100 * 5;
    return (jps / 5) * 7;
  };

  const setEntryValue = (assignmentId, dateIso, hours) => {
    const key = `${assignmentId}-${dateIso}`;
    const existing = entries[key] || { assignment_id: assignmentId, collaborateur_id: currentCollab.id, date: dateIso };
    const next = { ...existing, temps_reel: hours === '' ? null : Number(hours), statut: 'enregistre' };
    setEntries({ ...entries, [key]: next });
  };

  const saveWeek = async () => {
    setSaving(true);
    try {
      for (const a of assignments) {
        for (const d of weekDates) {
          const key = `${a.id}-${d.iso}`;
          const row = entries[key];
          if (!row) continue;
          if (row.id) {
            await api.updateTimeEntry(row.id, { temps_reel: row.temps_reel, statut: row.statut });
          } else if (row.temps_reel != null) {
            await api.createTimeEntry({
              assignment_id: a.id,
              collaborateur_id: currentCollab.id,
              date: d.iso,
              temps_prevu: previsionnel(a, d.iso),
              temps_reel: row.temps_reel,
              statut: 'enregistre',
            });
          }
        }
      }
      await load();
    } catch (e) {
      alert('Erreur sauvegarde: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  };

  const validateWeek = async () => {
    setSaving(true);
    try {
      for (const a of assignments) {
        for (const d of weekDates) {
          const key = `${a.id}-${d.iso}`;
          const row = entries[key];
          if (!row || !row.id) continue;
          await api.validateTimeEntry(row.id);
        }
      }
      await load();
    } catch (e) {
      alert('Erreur validation: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  };

  const shiftWeek = (weeks) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + weeks * 7);
    setWeekStart(startOfWeek(d));
  };

  if (!currentCollab) return null;

  const totalPrev = (assignments || []).reduce((s, a) => s + weekDates.reduce((t, d) => t + previsionnel(a, d.iso), 0), 0);
  const totalReel = Object.values(entries).reduce((s, e) => s + (Number(e.temps_reel) || 0), 0);

  return (
    <div>
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 16, padding: 12, background: 'var(--offwhite)', borderRadius: 12 }}>
        <div>
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--navy)' }}>{weekLabel}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 2 }}>
            Prévu : <strong>{totalPrev.toFixed(1)}h</strong> · Déclaré : <strong>{totalReel.toFixed(1)}h</strong>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(-1)}>← Semaine</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setWeekStart(startOfWeek(new Date()))}>Cette semaine</button>
          <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(1)}>Semaine →</button>
        </div>
      </div>

      {assignments === null ? (
        <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>
      ) : assignments.length === 0 ? (
        <div className="card" style={{ padding: '28px 24px', borderLeft: '4px solid var(--blue)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <div style={{ fontSize: '1.8rem' }}>⏱️</div>
            <div style={{ flex: 1 }}>
              <div style={{ color: 'var(--navy)', fontWeight: 700, fontSize: '0.95rem', marginBottom: 6 }}>Pas encore de staffing dans l'application</div>
              <div style={{ color: 'var(--muted)', fontSize: '0.85rem', marginBottom: 12, lineHeight: 1.5 }}>
                Tes missions sont pour le moment gérées dans Napta. Cette feuille de temps s'activera dès que les assignments auront migré dans l'app.
                D'ici là, saisis ton temps directement dans Napta.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a href="https://app.napta.io" target="_blank" rel="noreferrer" className="btn btn-primary btn-sm" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  Ouvrir Napta ↗
                </a>
                <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(-1)}>← Semaine précédente</button>
                <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(1)}>Semaine suivante →</button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.82rem', minWidth: 700 }}>
                <thead>
                  <tr style={{ background: 'var(--offwhite)' }}>
                    <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--navy)', minWidth: 200, borderRight: '2px solid var(--border)', position: 'sticky', left: 0, background: 'var(--offwhite)', zIndex: 2 }}>Projet</th>
                    {weekDates.map(d => (
                      <th key={d.key} style={{ padding: '8px 4px', textAlign: 'center', color: 'var(--navy)', minWidth: 85 }}>
                        <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', fontWeight: 700 }}>{d.label}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 2 }}>{fmtDay(d.date)}</div>
                      </th>
                    ))}
                    <th style={{ padding: '10px 8px', textAlign: 'center', color: 'var(--navy)', minWidth: 60 }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.map(a => {
                    const projetNom = a.missions?.nom || 'Projet';
                    const client = a.missions?.clients?.nom || a.missions?.client || '';
                    let rowTotal = 0;
                    return (
                      <tr key={a.id} style={{ borderTop: '1px solid var(--border)' }}>
                        <td style={{ padding: '10px 12px', borderRight: '2px solid var(--border)', position: 'sticky', left: 0, background: 'white', zIndex: 1 }}>
                          <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{projetNom}</div>
                          {client && <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>{client}</div>}
                          <div style={{ fontSize: '0.68rem', color: 'var(--muted)', marginTop: 2 }}>
                            {Number(a.jours_par_semaine)}j/sem · {Number(a.taux_staffing)}%
                          </div>
                        </td>
                        {weekDates.map(d => {
                          const key = `${a.id}-${d.iso}`;
                          const entry = entries[key];
                          const prev = previsionnel(a, d.iso);
                          const reel = entry?.temps_reel ?? '';
                          if (typeof reel === 'number') rowTotal += reel;
                          return (
                            <td key={d.key} style={{ padding: 4, textAlign: 'center', borderLeft: '1px solid var(--border)' }}>
                              <div style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>{prev.toFixed(1)}h</div>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="12"
                                value={reel}
                                onChange={e => setEntryValue(a.id, d.iso, e.target.value)}
                                placeholder={prev.toFixed(1)}
                                style={{
                                  width: '100%',
                                  padding: '4px 6px',
                                  textAlign: 'center',
                                  fontSize: '0.85rem',
                                  fontWeight: 700,
                                  border: entry?.statut === 'valide' ? '1.5px solid var(--green)' : '1.5px solid var(--lavender)',
                                  background: entry?.statut === 'valide' ? 'var(--bg-success)' : entry?.statut === 'enregistre' ? 'var(--bg-highlight)' : 'white',
                                  borderRadius: 6,
                                  color: 'var(--navy)',
                                }}
                                disabled={entry?.statut === 'valide'}
                              />
                            </td>
                          );
                        })}
                        <td style={{ padding: '10px 8px', textAlign: 'center', fontWeight: 700, color: 'var(--navy)' }}>{rowTotal.toFixed(1)}h</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Légende */}
          <div style={{ display: 'flex', gap: 14, marginTop: 10, fontSize: '0.72rem', color: 'var(--muted)', flexWrap: 'wrap' }}>
            <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'white', border: '1px solid var(--lavender)', borderRadius: 2, marginRight: 4 }} /> À compléter</span>
            <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--bg-highlight)', borderRadius: 2, marginRight: 4 }} /> Enregistré</span>
            <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--bg-success)', borderRadius: 2, marginRight: 4 }} /> Validé</span>
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
            <button className="btn btn-ghost" onClick={saveWeek} disabled={saving}>{saving ? '...' : '💾 Enregistrer'}</button>
            <button className="btn btn-primary" onClick={validateWeek} disabled={saving}>✓ Valider la semaine</button>
          </div>
        </>
      )}
    </div>
  );
}
