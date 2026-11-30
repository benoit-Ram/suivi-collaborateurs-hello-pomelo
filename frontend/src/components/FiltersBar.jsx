import React, { useEffect, useState } from 'react';
import { api } from '../services/api';

/**
 * Phase 7 — Composant de filtres transverses.
 *
 * Expose un set standard de filtres (BU, Bureau, Catégorie projet) partagés
 * entre les pages admin (missions, projets, collabs, dashboard).
 *
 * Props :
 *  - value : { bu_id, bureau_id, category_id } (contrôlé)
 *  - onChange : (next) => void
 *  - show : optionnel array ['bu', 'bureau', 'category', 'search']
 *  - search : valeur libre texte (optionnel)
 *  - onSearchChange : (val) => void
 */
export function FiltersBar({ value = {}, onChange, show = ['bu', 'bureau', 'category'], search, onSearchChange, extra }) {
  const [options, setOptions] = useState({ bus: [], bureaux: [], categories: [] });

  useEffect(() => {
    Promise.all([
      show.includes('bu') ? api.listBusinessUnits().catch(() => []) : [],
      show.includes('bureau') ? api.listBureaux().catch(() => []) : [],
      show.includes('category') ? api.listCategories().catch(() => []) : [],
    ]).then(([b, bg, c]) => setOptions({ bus: b, bureaux: bg, categories: c }));
  }, []);

  const set = (k, v) => onChange({ ...value, [k]: v });

  return (
    <div style={{
      display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center',
      background: 'var(--offwhite)', padding: 12, borderRadius: 12, marginBottom: 14,
    }}>
      {typeof search === 'string' && onSearchChange && (
        <input
          placeholder="🔍 Rechercher..."
          value={search}
          onChange={e => onSearchChange(e.target.value)}
          style={{ flex: '1 1 180px', padding: '7px 10px', fontSize: '0.85rem', borderRadius: 8, border: '1.5px solid var(--lavender)' }}
        />
      )}
      {show.includes('bu') && (
        <Sel label="BU" value={value.bu_id || ''} onChange={v => set('bu_id', v)}
             options={options.bus.map(x => ({ v: x.id, l: x.nom }))} />
      )}
      {show.includes('bureau') && (
        <Sel label="Bureau" value={value.bureau_id || ''} onChange={v => set('bureau_id', v)}
             options={options.bureaux.map(x => ({ v: x.id, l: x.nom }))} />
      )}
      {show.includes('category') && (
        <Sel label="Catégorie" value={value.category_id || ''} onChange={v => set('category_id', v)}
             options={options.categories.map(x => ({ v: x.id, l: x.nom }))} />
      )}
      {extra}
      {(value.bu_id || value.bureau_id || value.category_id) && (
        <button
          onClick={() => onChange({})}
          style={{
            padding: '7px 12px', border: 'none', borderRadius: 8, cursor: 'pointer',
            background: 'transparent', color: 'var(--text-danger)', fontFamily: 'inherit',
            fontSize: '0.78rem', fontWeight: 700,
          }}
        >✕ Reset</button>
      )}
    </div>
  );
}

function Sel({ label, value, onChange, options }) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      style={{ padding: '7px 10px', fontSize: '0.82rem', borderRadius: 8, border: '1.5px solid var(--lavender)' }}
    >
      <option value="">— {label} —</option>
      {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}
