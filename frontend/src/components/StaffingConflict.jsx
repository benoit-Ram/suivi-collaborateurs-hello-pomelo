import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';

/**
 * Affiche les missions sur lesquelles un collaborateur est staffé
 * pendant la période d'une demande de congé, pour permettre au
 * valideur d'anticiper un remplacement.
 */
export function StaffingConflict({ collabId, dateDebut, dateFin, compact }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, conflicts: [] });

  useEffect(() => {
    let cancelled = false;
    if (!collabId || !dateDebut || !dateFin) {
      setState({ loading: false, conflicts: [] });
      return;
    }
    api.getAssignments({ collaborateur_id: collabId })
      .then(all => {
        if (cancelled) return;
        const conflicts = (all || []).filter(a => {
          const aStart = a.date_debut;
          const aEnd = a.date_fin || '9999-12-31';
          return aStart <= dateFin && aEnd >= dateDebut;
        });
        setState({ loading: false, conflicts });
      })
      .catch(() => { if (!cancelled) setState({ loading: false, conflicts: [] }); });
    return () => { cancelled = true; };
  }, [collabId, dateDebut, dateFin]);

  if (state.loading) {
    return <div style={{ fontSize: '0.74rem', color: 'var(--muted)', marginTop: 8, fontStyle: 'italic' }}>
      ⏳ Vérification du staffing…
    </div>;
  }

  if (state.conflicts.length === 0) {
    return <div style={{
      marginTop: 8, padding: '6px 10px', fontSize: '0.74rem',
      background: 'var(--bg-success)', color: 'var(--text-success)',
      borderRadius: 6, fontWeight: 600, display: 'inline-block',
    }}>
      ✓ Aucun staffing prévu sur cette période
    </div>;
  }

  return (
    <div style={{
      marginTop: 8, padding: '8px 10px',
      background: 'var(--bg-warning)', color: 'var(--text-warning)',
      borderRadius: 8, fontSize: '0.78rem',
      border: '1px solid var(--border-warning, transparent)',
    }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        ⚠️ Staffé sur {state.conflicts.length} mission{state.conflicts.length > 1 ? 's' : ''} sur cette période · un remplacement peut être nécessaire
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {state.conflicts.map(a => {
          const mission = a.missions || {};
          const client = mission.clients?.nom;
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); if (mission.id) navigate('/admin/missions/' + mission.id); }}
                title="Ouvrir la fiche mission"
                style={{
                  background: 'transparent', border: 'none', padding: 0, cursor: mission.id ? 'pointer' : 'default',
                  color: 'inherit', fontFamily: 'inherit', fontSize: 'inherit', textAlign: 'left',
                  textDecoration: mission.id ? 'underline' : 'none', fontWeight: 700,
                }}
              >
                {mission.nom || 'Mission'}
              </button>
              {client && <span style={{ color: 'var(--muted)' }}> · {client}</span>}
              {!compact && <span style={{ color: 'var(--muted)' }}>
                {' · '}
                {a.date_debut} → {a.date_fin || '…'}
                {a.taux_staffing != null && ` · ${Number(a.taux_staffing)}%`}
                {a.jours_par_semaine != null && ` · ${Number(a.jours_par_semaine)}j/sem`}
                {a.role && ` · ${a.role}`}
              </span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
