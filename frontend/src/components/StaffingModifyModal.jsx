import React, { useState } from 'react';
import { api } from '../services/api';
import { Modal, Avatar, fmtDate } from './UI';

/**
 * Modal de demande de modification de staffing.
 *
 * Non-admin UX : l'owner d'un projet choisit un assignment existant et propose
 * une nouvelle valeur (jours/semaine, dates). Crée une staffing_request de
 * type='modification' que l'admin valide.
 *
 * Props :
 *  - open : bool
 *  - onClose : () => void
 *  - mission : { id, nom, clients: {nom?}, assignments: [{id, collaborateur_id, jours_par_semaine, date_debut, date_fin, role, collaborateurs?}] }
 *  - collabs : liste des collabs (pour résoudre les noms si besoin)
 *  - demandeurId : l'id du collab qui fait la demande
 *  - onSubmitted : () => void (rafraîchir la liste des demandes)
 */
export default function StaffingModifyModal({ open, onClose, mission, collabs = [], demandeurId, onSubmitted }) {
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [form, setForm] = useState({ jours_par_semaine: '', date_debut: '', date_fin: '', motif: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  if (!open || !mission) return null;

  const team = (mission.assignments || []).filter(a => !a.statut || a.statut === 'actif');
  const selected = team.find(a => a.id === selectedAssignmentId);

  const resolveCollab = (a) => a.collaborateurs || collabs.find(c => c.id === a.collaborateur_id);

  const pickAssignment = (a) => {
    setSelectedAssignmentId(a.id);
    const jps = a.jours_par_semaine != null ? Number(a.jours_par_semaine) : (Number(a.taux_staffing || 0) / 100 * 5);
    setForm({
      jours_par_semaine: jps ? String(jps) : '',
      date_debut: a.date_debut || '',
      date_fin: a.date_fin || '',
      motif: '',
    });
    setError(null);
  };

  const submit = async () => {
    if (!selected) return;
    const jps = parseFloat(String(form.jours_par_semaine).replace(',', '.'));
    if (isNaN(jps) || jps <= 0 || jps > 5) { setError('Jours/semaine entre 0,5 et 5'); return; }
    if (!form.motif.trim()) { setError('Motif obligatoire'); return; }
    setSubmitting(true);
    setError(null);
    try {
      await api.createStaffingRequest({
        mission_id: mission.id,
        collaborateur_id: selected.collaborateur_id,
        assignment_id: selected.id,
        demandeur_id: demandeurId || null,
        type: 'modification',
        role: selected.role || null,
        jours_par_semaine: jps,
        taux_demande: Math.round((jps / 5) * 100),
        date_debut: form.date_debut || null,
        date_fin: form.date_fin || null,
        motif: form.motif.trim(),
      });
      if (onSubmitted) onSubmitted();
      onClose();
    } catch (e) {
      setError(e?.message || 'Erreur');
    }
    setSubmitting(false);
  };

  const fmtJ = (j) => Number(j).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');

  return (
    <Modal open onClose={onClose} title={`✏️ Proposer une modification — ${mission.nom}`} wide>
      <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginBottom: 12 }}>
        {mission.clients?.nom || mission.client || '—'} · Choisis le collaborateur dont tu veux modifier le staffing. La demande est envoyée à l'admin pour validation.
      </div>

      {team.length === 0 ? (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun collaborateur staffé sur ce projet.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
          {team.map(a => {
            const c = resolveCollab(a);
            const isSelected = selectedAssignmentId === a.id;
            const jps = a.jours_par_semaine != null ? Number(a.jours_par_semaine) : Number(a.taux_staffing || 0) / 100 * 5;
            return (
              <div key={a.id} onClick={() => pickAssignment(a)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                  border: isSelected ? '2px solid var(--pink)' : '2px solid var(--lavender)',
                  background: isSelected ? 'var(--bg-accent)' : 'var(--white)' }}>
                {c && <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={28} />}
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--navy)' }}>
                    {c ? `${c.prenom} ${c.nom}` : '—'}
                    {a.role && <span style={{ fontWeight: 400, color: 'var(--muted)' }}> · {a.role}</span>}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>
                    {fmtJ(jps)}j/sem · {fmtDate(a.date_debut)} → {fmtDate(a.date_fin)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selected && (
        <div style={{ padding: '14px 16px', background: 'var(--offwhite)', borderRadius: 10, marginBottom: 12 }}>
          <div style={{ fontWeight: 700, color: 'var(--navy)', marginBottom: 8, fontSize: '0.88rem' }}>Nouvelle valeur proposée</div>
          <div className="form-grid">
            <div className="form-field">
              <label>Jours / semaine *</label>
              <input type="number" step="0.5" min="0.5" max="5" value={form.jours_par_semaine}
                onChange={e => setForm({ ...form, jours_par_semaine: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Du</label>
              <input type="date" value={form.date_debut}
                onChange={e => setForm({ ...form, date_debut: e.target.value })} />
            </div>
            <div className="form-field">
              <label>Au</label>
              <input type="date" value={form.date_fin}
                onChange={e => setForm({ ...form, date_fin: e.target.value })} />
            </div>
          </div>
          <div className="form-field" style={{ marginTop: 8 }}>
            <label>Motif / justification *</label>
            <textarea value={form.motif}
              onChange={e => setForm({ ...form, motif: e.target.value })}
              placeholder="Pourquoi cette modification ? (contexte, nouvelle contrainte…)"
              style={{ minHeight: 60 }} />
          </div>
        </div>
      )}

      {error && <div style={{ padding: 10, background: 'var(--bg-danger)', color: 'var(--text-danger)', borderRadius: 8, marginBottom: 10, fontSize: '0.82rem' }}>⚠ {error}</div>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn btn-primary" onClick={submit} disabled={!selected || submitting || !form.motif.trim()}>
          {submitting ? '⏳...' : '📩 Envoyer la demande'}
        </button>
      </div>
    </Modal>
  );
}
