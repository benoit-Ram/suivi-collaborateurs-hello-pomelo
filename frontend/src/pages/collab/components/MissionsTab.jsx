import React, { useEffect, useState } from 'react';
import { api } from '../../../services/api';
import { StaffingTimeline } from '../../../components/StaffingTimeline';

/**
 * MissionsTab — vue Napta des missions/staffing.
 *
 * Source : table napta_staffing (imports CSV Napta par l'admin).
 * À terme, cette source remplacera entièrement Napta → édition admin possible.
 *
 * Fonctionnalités :
 * - Collab : vue de ses propres missions (projets staffés + timeline hebdo)
 * - Dropdown pour voir les missions d'un autre collab
 * - Sélecteur d'année
 *
 * Props: collabId (uuid du collab courant), collabs (liste complète pour le dropdown)
 *
 * NB: l'ancien système (temps entries, assignments, missions app) est conservé
 * dans MissionsTab.legacy.jsx pour référence.
 */
export default function MissionsTab({ collabId, collabs }) {
  const [targetId, setTargetId] = useState(collabId);
  const [year, setYear] = useState(2026);
  const [availableYears, setAvailableYears] = useState([2026]);

  useEffect(() => {
    setTargetId(collabId);
  }, [collabId]);

  useEffect(() => {
    api.naptaGetYears()
      .then(ys => {
        if (ys?.length) {
          setAvailableYears(ys);
          setYear(ys[0]);
        }
      })
      .catch(() => {/* pas d'import encore */});
  }, []);

  const currentCollab = collabs?.find(c => c.id === collabId);
  const target = collabs?.find(c => c.id === targetId) || currentCollab;
  const isSelf = targetId === collabId;

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center', background: 'var(--offwhite)', padding: 12, borderRadius: 12 }}>
        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>Voir les missions de :</label>
        <select
          value={targetId}
          onChange={e => setTargetId(e.target.value)}
          style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit', minWidth: 200 }}
        >
          {currentCollab && <option value={currentCollab.id}>👤 Moi ({currentCollab.prenom} {currentCollab.nom})</option>}
          <optgroup label="Autres collaborateurs">
            {(collabs || [])
              .filter(c => c.id !== collabId)
              .sort((a, b) => (a.nom || '').localeCompare(b.nom || ''))
              .map(c => (
                <option key={c.id} value={c.id}>{c.prenom} {c.nom}{c.poste ? ` — ${c.poste}` : ''}</option>
              ))
            }
          </optgroup>
        </select>

        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginLeft: 8 }}>Année :</label>
        <select
          value={year}
          onChange={e => setYear(parseInt(e.target.value, 10))}
          style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}
        >
          {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <h3 style={{ margin: '4px 0 12px', fontSize: '1rem', color: 'var(--navy)' }}>
        🚀 {isSelf ? 'Mes missions' : `Missions de ${target?.prenom} ${target?.nom}`} — {year}
      </h3>

      <StaffingTimeline
        collabId={targetId}
        year={year}
        collabLabel={target ? `${target.prenom} ${target.nom}` : ''}
      />
    </div>
  );
}
