import React, { useEffect, useState } from 'react';
import { api } from '../../../services/api';
import { StaffingTimeline } from '../../../components/StaffingTimeline';

/**
 * MissionsTab , vue Napta des missions/staffing du collab courant uniquement.
 *
 * Source : table napta_staffing (imports CSV Napta par l'admin).
 *
 * Fonctionnalités :
 * - Vue des missions du collab lui-même (pas d'accès à celles des autres)
 * - Sélecteur d'année
 *
 * Props: collabId (uuid du collab courant)
 */
export default function MissionsTab({ collabId }) {
  const [year, setYear] = useState(2026);
  const [availableYears, setAvailableYears] = useState([2026]);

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

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center', background: 'var(--offwhite)', padding: 12, borderRadius: 12 }}>
        <label htmlFor="missions-year" style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>Année :</label>
        <select
          id="missions-year"
          value={year}
          onChange={e => setYear(parseInt(e.target.value, 10))}
          style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}
        >
          {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <h3 style={{ margin: '4px 0 12px', fontSize: '1rem', color: 'var(--navy)' }}>
        🚀 Mes missions , {year}
      </h3>

      <StaffingTimeline
        collabId={collabId}
        year={year}
        collabLabel=""
      />
    </div>
  );
}
