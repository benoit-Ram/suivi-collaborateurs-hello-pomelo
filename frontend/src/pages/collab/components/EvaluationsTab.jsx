import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../../services/api';
import { Badge, Modal } from '../../../components/UI';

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
  const [editing, setEditing] = useState(null);       // évaluation en cours d'édition (modal)

  useEffect(() => {
    api.naptaGetYears()
      .then(ys => { if (ys?.length) { setAvailableYears(ys); setYear(ys[0]); } })
      .catch(() => {});
  }, []);

  const reload = () => {
    if (!currentCollab?.id) return;
    setReceived(null);
    setTodo(null);
    api.naptaListEvaluations({ collab_id: currentCollab.id, year })
      .then(data => setReceived(Array.isArray(data) ? data : []))
      .catch(() => setReceived([]));
    api.naptaListEvaluations({ evaluator_id: currentCollab.id, year })
      .then(data => setTodo(Array.isArray(data) ? data : []))
      .catch(() => setTodo([]));
  };
  useEffect(reload, [currentCollab?.id, year]);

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
      {subTab === 'todo' && <TodoList items={todo} collabs={collabs} onEdit={setEditing} />}

      {editing && <EvalFormModal ev={editing} collabs={collabs} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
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

function TodoList({ items, collabs, onEdit }) {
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
          {pending.map(ev => <EvaluationCard key={ev.id} ev={ev} mode="todo" collabs={collabs} onEdit={onEdit} />)}
        </div>
      </>}
      {done.length > 0 && <>
        <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--navy)', marginBottom: 8 }}>Faites ({done.length})</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {done.map(ev => <EvaluationCard key={ev.id} ev={ev} mode="todo" collabs={collabs} onEdit={onEdit} />)}
        </div>
      </>}
    </div>
  );
}

function EvaluationCard({ ev, mode, collabs, onEdit }) {
  const target = collabs?.find(c => c.id === ev.collaborateur_id);
  const targetLabel = target ? `${target.prenom} ${target.nom}` : (ev.target_name || '—');
  const isPending = ev.status === 'pending';
  const clickable = mode === 'todo' && onEdit;
  return (
    <div
      className="card"
      style={{ padding: 16, borderLeft: `4px solid ${isPending ? 'var(--orange)' : 'var(--green)'}`, cursor: clickable ? 'pointer' : 'default' }}
      onClick={clickable ? () => onEdit(ev) : undefined}
    >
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
        <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(72px, 1fr))', gap: 8 }}>
          <RatingPill label="Qualité" value={ev.rating_qualite} />
          <RatingPill label="Autonomie" value={ev.rating_autonomie} />
          <RatingPill label="Com." value={ev.rating_communication} />
          <RatingPill label="Délais" value={ev.rating_delais} />
        </div>
      )}
      {ev.comment && <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'var(--offwhite)', fontSize: '0.82rem', color: 'var(--navy)', fontStyle: 'italic' }}>« {ev.comment} »</div>}
      {isPending && mode === 'todo' && (
        <div style={{ marginTop: 10, fontSize: '0.78rem', color: 'var(--pink)', fontWeight: 700 }}>
          Cliquer pour évaluer →
        </div>
      )}
    </div>
  );
}

const CRITERES = [
  { key: 'rating_qualite', label: 'Qualité technique', hint: 'Livrable, maîtrise, rigueur' },
  { key: 'rating_autonomie', label: 'Autonomie', hint: 'Capacité à avancer sans supervision' },
  { key: 'rating_communication', label: 'Communication', hint: 'Clarté, écoute, collaboration' },
  { key: 'rating_delais', label: 'Respect des délais', hint: 'Engagements, estimations, timing' },
];

function EvalFormModal({ ev, collabs, onClose, onSaved }) {
  const target = collabs?.find(c => c.id === ev.collaborateur_id);
  const targetLabel = target ? `${target.prenom} ${target.nom}` : (ev.target_name || '—');
  const [form, setForm] = useState({
    rating_qualite: ev.rating_qualite || 0,
    rating_autonomie: ev.rating_autonomie || 0,
    rating_communication: ev.rating_communication || 0,
    rating_delais: ev.rating_delais || 0,
    comment: ev.comment || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const allRated = CRITERES.every(c => form[c.key] >= 1 && form[c.key] <= 4);
  const extremes = CRITERES.filter(c => form[c.key] === 1 || form[c.key] === 4);
  const commentRequired = extremes.length > 0;
  const commentOk = !commentRequired || (form.comment && form.comment.trim().length >= 10);
  const canValidate = allRated && commentOk;

  const save = async () => {
    // Si au moins une note extrême (1 ou 4), le commentaire doit être justifié
    if (commentRequired && !commentOk) {
      setError(`Un commentaire d'au moins 10 caractères est requis pour justifier une note extrême (${extremes.map(c => `${c.label} = ${form[c.key]}`).join(', ')}).`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.naptaUpdateEvaluation(ev.id, form);
      onSaved();
    } catch (e) {
      setError(e?.message || 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Évaluation : ${targetLabel}`}>
      <div style={{ marginBottom: 14, padding: 12, borderRadius: 10, background: 'var(--bg-highlight)', border: '1.5px solid var(--border-highlight)' }}>
        <div style={{ fontSize: '0.78rem', color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 700 }}>Projet</div>
        <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)' }}>{ev.project}</div>
        <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 4 }}>
          {ev.days_staffed}j cumulés en {ev.year}
        </div>
      </div>

      {commentRequired && (
        <div style={{ marginBottom: 16, padding: 14, borderRadius: 10, background: 'var(--bg-warning)', borderLeft: '4px solid var(--border-warning)' }}>
          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-warning)', marginBottom: 6 }}>
            ⚠️ Justification requise
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-warning)', marginBottom: 10 }}>
            Note extrême attribuée pour <strong>{extremes.map(c => c.label.toLowerCase()).join(', ')}</strong>.
            Un commentaire d'au moins 10 caractères est obligatoire avant de valider.
          </div>
          <textarea
            value={form.comment}
            onChange={e => setForm({ ...form, comment: e.target.value })}
            rows={3}
            autoFocus
            placeholder="Un exemple de livrable, un impact client, un moment précis qui illustre cette note…"
            style={{ width: '100%', padding: 10, borderRadius: 8, border: `1.5px solid ${commentOk ? 'var(--border-warning)' : 'var(--border-danger)'}`, fontFamily: 'inherit', fontSize: '0.88rem', resize: 'vertical', background: 'var(--white)' }}
          />
          <div style={{ fontSize: '0.72rem', color: commentOk ? 'var(--text-success)' : 'var(--text-warning)', marginTop: 4, fontWeight: 600 }}>
            {(form.comment || '').trim().length} / 10 caractères minimum
            {commentOk && ' · ✓ ok'}
          </div>
        </div>
      )}

      {CRITERES.map(crit => (
        <div key={crit.key} style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
            <div>
              <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)' }}>{crit.label}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{crit.hint}</div>
            </div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, color: form[crit.key] === 4 ? 'var(--text-success)' : form[crit.key] === 3 ? 'var(--navy)' : form[crit.key] === 2 ? 'var(--text-warning)' : form[crit.key] === 1 ? 'var(--text-danger)' : 'var(--muted)' }}>
              {form[crit.key] || '—'}/4
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {[1, 2, 3, 4].map(n => (
              <button
                key={n}
                onClick={() => setForm({ ...form, [crit.key]: n })}
                style={{
                  flex: 1,
                  padding: '10px 8px',
                  border: `1.5px solid ${form[crit.key] === n ? 'var(--pink)' : 'var(--lavender)'}`,
                  background: form[crit.key] === n ? 'var(--pink)' : 'white',
                  color: form[crit.key] === n ? 'white' : 'var(--navy)',
                  borderRadius: 8,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: '0.95rem',
                  fontFamily: 'inherit',
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}

      {!commentRequired && (
        <div className="form-field" style={{ marginBottom: 10 }}>
          <label style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)' }}>Commentaire</label>
          <textarea
            value={form.comment}
            onChange={e => setForm({ ...form, comment: e.target.value })}
            rows={4}
            placeholder="Points forts, axes d'amélioration, moments marquants…"
            style={{ width: '100%', padding: 10, borderRadius: 8, border: '1.5px solid var(--lavender)', fontFamily: 'inherit', fontSize: '0.88rem', resize: 'vertical' }}
          />
        </div>
      )}

      {error && <div style={{ color: 'var(--text-danger)', fontSize: '0.82rem', marginBottom: 10 }}>⚠️ {error}</div>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12, alignItems: 'center' }}>
        {commentRequired && !commentOk && (
          <span style={{ fontSize: '0.72rem', color: 'var(--text-warning)', fontWeight: 600 }}>
            Complète la justification pour valider
          </span>
        )}
        <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Annuler</button>
        <button className="btn btn-primary" onClick={save} disabled={saving || (commentRequired && !commentOk)}>
          {saving ? 'Enregistrement...' : canValidate ? '💾 Valider l\'évaluation' : '💾 Enregistrer brouillon'}
        </button>
      </div>
    </Modal>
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
