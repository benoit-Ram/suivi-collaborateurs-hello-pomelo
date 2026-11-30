import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../../services/api';
import { Badge } from '../../../components/UI';

/**
 * EvaluationsTab — évaluations croisées projets Napta.
 *
 * Source : table project_evaluations (générée depuis napta_staffing : tout
 * couple (collab × projet) avec >5 jours cumulés est éligible).
 *
 * UI :
 * - Sous-onglet "Reçues" (défaut) : les évals que les managers projets m'ont écrites
 * - Sous-onglet "À faire" (si je suis évaluateur sur au moins un collab) :
 *   la liste de mes collabs à évaluer sur mes projets managés
 *
 * NB: endpoints backend arrivent en Phase 2 — pour l'instant, placeholder
 * explicite si pas de données.
 */
export default function EvaluationsTab({ currentCollab, collabs }) {
  const [subTab, setSubTab] = useState('received');
  const [year, setYear] = useState(2026);
  const [availableYears, setAvailableYears] = useState([2026]);
  const [received, setReceived] = useState(null);     // null = loading, [] = empty
  const [todo, setTodo] = useState(null);

  useEffect(() => {
    api.naptaGetYears()
      .then(ys => { if (ys?.length) { setAvailableYears(ys); setYear(ys[0]); } })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentCollab?.id) return;
    setReceived(null);
    setTodo(null);
    Promise.resolve(api.naptaListEvaluations?.({ collab_id: currentCollab.id, year }) || [])
      .then(data => setReceived(Array.isArray(data) ? data : []))
      .catch(() => setReceived([]));
    Promise.resolve(api.naptaListEvaluations?.({ evaluator_id: currentCollab.id, year }) || [])
      .then(data => setTodo(Array.isArray(data) ? data : []))
      .catch(() => setTodo([]));
  }, [currentCollab?.id, year]);

  const pendingCount = (todo || []).filter(e => e.status === 'pending').length;
  const receivedCount = (received || []).length;

  return (
    <div>
      {/* Toolbar : année + sous-onglets */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14, background: 'var(--offwhite)', padding: 12, borderRadius: 12 }}>
        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>Année :</label>
        <select value={year} onChange={e => setYear(parseInt(e.target.value, 10))} style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}>
          {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <div className="tabs-scroll" style={{ display: 'flex', gap: 6, marginBottom: 20, background: 'var(--offwhite)', padding: 6, borderRadius: 10 }}>
        <button
          onClick={() => setSubTab('received')}
          style={{ flex: '1 0 auto', padding: '10px 14px', borderRadius: 8, border: 'none', fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', background: subTab === 'received' ? 'var(--pink)' : 'transparent', color: subTab === 'received' ? 'white' : 'var(--muted)' }}
        >
          📨 Reçues {receivedCount > 0 && <span style={{ marginLeft: 4, fontSize: '0.72rem', opacity: 0.8 }}>({receivedCount})</span>}
        </button>
        <button
          onClick={() => setSubTab('todo')}
          style={{ position: 'relative', flex: '1 0 auto', padding: '10px 14px', borderRadius: 8, border: 'none', fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', background: subTab === 'todo' ? 'var(--pink)' : 'transparent', color: subTab === 'todo' ? 'white' : 'var(--muted)' }}
        >
          📝 À faire {pendingCount > 0 && <span style={{ position: 'absolute', top: -4, right: -4, background: 'var(--orange)', color: 'white', borderRadius: '50%', width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.65rem', fontWeight: 800 }}>{pendingCount}</span>}
        </button>
      </div>

      {subTab === 'received' && <ReceivedList items={received} year={year} />}
      {subTab === 'todo' && <TodoList items={todo} collabs={collabs} />}
    </div>
  );
}

function ReceivedList({ items, year }) {
  if (items === null) {
    return <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>;
  }
  if (items.length === 0) {
    return (
      <div className="card" style={{ padding: 20, textAlign: 'center' }}>
        <div style={{ fontSize: '2rem', marginBottom: 8 }}>📨</div>
        <div style={{ color: 'var(--navy)', fontWeight: 700, marginBottom: 4 }}>Aucune évaluation reçue pour {year}</div>
        <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          Vous recevrez une évaluation par projet où vous avez cumulé plus de 5 jours de staffing.
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.map(ev => <EvaluationCard key={ev.id} ev={ev} mode="received" />)}
    </div>
  );
}

function TodoList({ items, collabs }) {
  if (items === null) {
    return <div className="card" style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>;
  }
  if (items.length === 0) {
    return (
      <div className="card" style={{ padding: 20, textAlign: 'center' }}>
        <div style={{ fontSize: '2rem', marginBottom: 8 }}>✅</div>
        <div style={{ color: 'var(--navy)', fontWeight: 700, marginBottom: 4 }}>Rien à évaluer</div>
        <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          Vous recevrez une liste d'évaluations à remplir dès que vous serez désigné manager sur un projet où un collab aura été staffé plus de 5 jours.
        </div>
      </div>
    );
  }
  const pending = items.filter(e => e.status === 'pending');
  const done = items.filter(e => e.status !== 'pending');
  return (
    <div>
      {pending.length > 0 && <>
        <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--navy)', marginBottom: 8 }}>À faire ({pending.length})</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 20 }}>
          {pending.map(ev => <EvaluationCard key={ev.id} ev={ev} mode="todo" collabs={collabs} />)}
        </div>
      </>}
      {done.length > 0 && <>
        <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--navy)', marginBottom: 8 }}>Faites ({done.length})</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {done.map(ev => <EvaluationCard key={ev.id} ev={ev} mode="todo" collabs={collabs} />)}
        </div>
      </>}
    </div>
  );
}

function EvaluationCard({ ev, mode, collabs }) {
  const target = collabs?.find(c => c.id === ev.collaborateur_id);
  const targetLabel = target ? `${target.prenom} ${target.nom}` : (ev.target_name || '—');
  const isPending = ev.status === 'pending';
  return (
    <div className="card" style={{ padding: 16, borderLeft: `4px solid ${isPending ? 'var(--orange)' : 'var(--green)'}` }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.95rem' }}>{ev.project}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 2 }}>
            {mode === 'received' ? 'Évalué par ' : 'À évaluer : '}
            <strong style={{ color: 'var(--navy)' }}>{mode === 'received' ? (ev.evaluator_name || '—') : targetLabel}</strong>
            {' · '}{ev.days_staffed}j cumulés
          </div>
        </div>
        <Badge type={isPending ? 'orange' : 'green'}>{isPending ? 'En attente' : 'Faite'}</Badge>
      </div>
      {ev.status === 'done' && (
        <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
          <RatingPill label="Qualité" value={ev.rating_qualite} />
          <RatingPill label="Autonomie" value={ev.rating_autonomie} />
          <RatingPill label="Com." value={ev.rating_communication} />
          <RatingPill label="Délais" value={ev.rating_delais} />
        </div>
      )}
      {ev.comment && <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'var(--offwhite)', fontSize: '0.82rem', color: 'var(--navy)', fontStyle: 'italic' }}>« {ev.comment} »</div>}
      {isPending && mode === 'todo' && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: 'var(--muted)', fontStyle: 'italic' }}>
          Formulaire d'évaluation à venir (Phase 2 — endpoints backend en cours).
        </div>
      )}
    </div>
  );
}

function RatingPill({ label, value }) {
  const v = Number(value) || 0;
  const color = v >= 4 ? 'var(--text-success)' : v >= 3 ? 'var(--navy)' : 'var(--text-warning)';
  return (
    <div style={{ textAlign: 'center', padding: '6px 4px', background: 'var(--offwhite)', borderRadius: 6 }}>
      <div style={{ fontSize: '1.1rem', fontWeight: 700, color }}>{v || '—'}</div>
      <div style={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)' }}>{label}</div>
    </div>
  );
}
