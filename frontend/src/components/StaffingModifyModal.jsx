import React, { useMemo, useState } from 'react';
import { api } from '../services/api';
import { Modal, Avatar, fmtDate } from './UI';

/**
 * Modal de demande de staffing pour les owners de projet.
 *
 * Deux modes :
 *   1. "modifier"   → édite un assignment existant. Envoie une staffing_request
 *                     type='modification' avec assignment_id.
 *   2. "demander"   → inspiré de Napta : sections Critères / Période /
 *                     Utilisateur / Informations. Peut proposer une personne
 *                     précise (type='personne') ou laisser ouvert (type='poste').
 *
 * Dans tous les cas, la demande part en file d'attente admin pour validation.
 */
export default function StaffingModifyModal({ open, onClose, mission, collabs = [], demandeurId, onSubmitted }) {
  const [mode, setMode] = useState('modifier'); // 'modifier' | 'demander'
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [modifForm, setModifForm] = useState({ jours_par_semaine: '', date_debut: '', date_fin: '', role: '', motif: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Form "demander" (style Napta)
  const [demForm, setDemForm] = useState({
    // Critères
    metier: '',
    skills: [],
    skillInput: '',
    // Période
    date_debut: '',
    date_fin: '',
    unit: 'jours', // jours | pct
    jours_par_semaine: '2',
    taux: '40',
    // Utilisateur
    collaborateur_id: '',
    // Informations
    informations: '',
    commentaires: '',
  });
  const [userQuery, setUserQuery] = useState('');
  const [sections, setSections] = useState({ criteres: false, periodes: true, users: true, infos: false });

  if (!open || !mission) return null;

  const team = (mission.assignments || []).filter(a => !a.statut || a.statut === 'actif');
  const selected = team.find(a => a.id === selectedAssignmentId);
  const resolveCollab = (a) => a.collaborateurs || collabs.find(c => c.id === a.collaborateur_id);
  const fmtJ = (j) => Number(j).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');

  const toggle = (k) => setSections(s => ({ ...s, [k]: !s[k] }));

  const alreadyStaffedIds = new Set(team.map(a => a.collaborateur_id));
  const uq = userQuery.trim().toLowerCase();
  const addableCollabs = useMemo(() => {
    const base = collabs.filter(c => !alreadyStaffedIds.has(c.id));
    if (!uq) return base.slice(0, 40);
    return base.filter(c => `${c.prenom} ${c.nom} ${c.poste || ''} ${c.email || ''}`.toLowerCase().includes(uq)).slice(0, 40);
  }, [collabs, uq, mission.id]);
  const pickedCollab = collabs.find(c => c.id === demForm.collaborateur_id);

  const pickAssignment = (a) => {
    setSelectedAssignmentId(a.id);
    const jps = a.jours_par_semaine != null ? Number(a.jours_par_semaine) : (Number(a.taux_staffing || 0) / 100 * 5);
    setModifForm({
      jours_par_semaine: jps ? String(jps) : '',
      date_debut: a.date_debut || '',
      date_fin: a.date_fin || '',
      role: a.role || '',
      motif: '',
    });
    setError(null);
  };

  const addSkill = () => {
    const v = (demForm.skillInput || '').trim();
    if (!v) return;
    if (demForm.skills.includes(v)) { setDemForm({ ...demForm, skillInput: '' }); return; }
    setDemForm({ ...demForm, skills: [...demForm.skills, v], skillInput: '' });
  };
  const removeSkill = (s) => setDemForm({ ...demForm, skills: demForm.skills.filter(x => x !== s) });

  const submit = async () => {
    setError(null);
    if (mode === 'modifier') {
      if (!selected) { setError('Choisis un collaborateur à modifier'); return; }
      const jps = parseFloat(String(modifForm.jours_par_semaine).replace(',', '.'));
      if (isNaN(jps) || jps <= 0 || jps > 5) { setError('Jours/semaine entre 0,5 et 5'); return; }
      if (modifForm.date_debut && modifForm.date_fin && modifForm.date_fin < modifForm.date_debut) { setError('Date de fin antérieure au début'); return; }
      if (!modifForm.motif.trim()) { setError('Motif obligatoire'); return; }
      setSubmitting(true);
      try {
        await api.createStaffingRequest({
          mission_id: mission.id,
          collaborateur_id: selected.collaborateur_id,
          assignment_id: selected.id,
          demandeur_id: demandeurId || null,
          type: 'modification',
          role: modifForm.role || selected.role || null,
          jours_par_semaine: jps,
          taux_demande: Math.round((jps / 5) * 100),
          date_debut: modifForm.date_debut || null,
          date_fin: modifForm.date_fin || null,
          motif: modifForm.motif.trim(),
        });
        onSubmitted?.();
        onClose();
      } catch (e) { setError(e?.message || 'Erreur'); }
      setSubmitting(false);
      return;
    }

    // mode === 'demander' (Napta-like)
    const jps = demForm.unit === 'pct'
      ? (parseFloat(String(demForm.taux).replace(',', '.')) || 0) / 100 * 5
      : parseFloat(String(demForm.jours_par_semaine).replace(',', '.'));
    if (isNaN(jps) || jps <= 0 || jps > 5) { setError('Charge entre 0,5j/sem et 5j/sem (10%–100%)'); return; }
    if (!demForm.date_debut) { setError('Date de début obligatoire'); return; }
    if (demForm.date_fin && demForm.date_fin < demForm.date_debut) { setError('Date de fin antérieure au début'); return; }
    if (!demForm.informations.trim() && !demForm.metier.trim() && !demForm.skills.length) {
      setError('Précise au moins le métier, une compétence ou une information pour que l\'admin comprenne le besoin.');
      return;
    }
    setSubmitting(true);
    try {
      const motifParts = [];
      if (demForm.informations.trim()) motifParts.push(demForm.informations.trim());
      if (demForm.commentaires.trim()) motifParts.push('— Commentaires : ' + demForm.commentaires.trim());
      await api.createStaffingRequest({
        mission_id: mission.id,
        collaborateur_id: demForm.collaborateur_id || null,
        demandeur_id: demandeurId || null,
        type: demForm.collaborateur_id ? 'personne' : 'poste',
        role: demForm.metier || null,
        metier_demande: demForm.metier || null,
        skills_demandes: demForm.skills,
        jours_par_semaine: jps,
        taux_demande: Math.round((jps / 5) * 100),
        date_debut: demForm.date_debut,
        date_fin: demForm.date_fin || null,
        motif: motifParts.join('\n') || 'Demande de staffing',
      });
      onSubmitted?.();
      onClose();
    } catch (e) { setError(e?.message || 'Erreur'); }
    setSubmitting(false);
  };

  // Compute labels for section headers
  const criteresLabel = [
    demForm.metier && '1 métier',
    demForm.skills.length && `${demForm.skills.length} compétence${demForm.skills.length > 1 ? 's' : ''}`,
  ].filter(Boolean).join(' · ') || '0';

  const periodeLabel = (() => {
    const jps = demForm.unit === 'pct'
      ? (parseFloat(String(demForm.taux).replace(',', '.')) || 0) / 100 * 5
      : parseFloat(String(demForm.jours_par_semaine).replace(',', '.')) || 0;
    if (!demForm.date_debut) return '0';
    return `${fmtJ(jps)}j/sem · ${demForm.unit === 'pct' ? demForm.taux + '%' : Math.round(jps / 5 * 100) + '%'}`;
  })();

  return (
    <Modal open onClose={onClose} title={`✏️ Demande staffing — ${mission.nom}`} wide>
      <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginBottom: 12 }}>
        {mission.clients?.nom || mission.client || '—'} · Toute demande est soumise à validation de l'admin.
      </div>

      {/* Tabs mode */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, borderBottom: '2px solid var(--lavender)' }}>
        {[
          { k: 'modifier', label: '✏️ Modifier un staffing existant' },
          { k: 'demander', label: '➕ Nouvelle demande / ajouter une personne' },
        ].map(opt => (
          <button key={opt.k} type="button" onClick={() => { setMode(opt.k); setError(null); }}
            style={{
              padding: '8px 14px', border: 'none', background: 'none', cursor: 'pointer',
              fontFamily: 'inherit', fontSize: '0.84rem', fontWeight: mode === opt.k ? 700 : 500,
              color: mode === opt.k ? 'var(--pink)' : 'var(--muted)',
              borderBottom: mode === opt.k ? '3px solid var(--pink)' : '3px solid transparent',
              marginBottom: -2,
            }}>
            {opt.label}
          </button>
        ))}
      </div>

      {mode === 'modifier' && (
        <>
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
                  <input type="number" step="0.5" min="0.5" max="5" value={modifForm.jours_par_semaine}
                    onChange={e => setModifForm({ ...modifForm, jours_par_semaine: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Rôle</label>
                  <input value={modifForm.role} onChange={e => setModifForm({ ...modifForm, role: e.target.value })} placeholder="Rôle sur la mission" />
                </div>
                <div className="form-field">
                  <label>Du</label>
                  <input type="date" value={modifForm.date_debut} onChange={e => setModifForm({ ...modifForm, date_debut: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Au</label>
                  <input type="date" value={modifForm.date_fin} onChange={e => setModifForm({ ...modifForm, date_fin: e.target.value })} />
                </div>
              </div>
              <div className="form-field" style={{ marginTop: 8 }}>
                <label>Motif / justification *</label>
                <textarea value={modifForm.motif}
                  onChange={e => setModifForm({ ...modifForm, motif: e.target.value })}
                  placeholder="Pourquoi cette modification ? (contexte, nouvelle contrainte…)"
                  style={{ minHeight: 60 }} />
              </div>
            </div>
          )}
        </>
      )}

      {mode === 'demander' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Section Critères */}
          <Section open={sections.criteres} onToggle={() => toggle('criteres')}
            icon="🎯" title="Critères" badge={criteresLabel}>
            <div className="form-grid">
              <div className="form-field">
                <label>Métier / rôle recherché</label>
                <input value={demForm.metier} onChange={e => setDemForm({ ...demForm, metier: e.target.value })}
                  placeholder="Ex : Développeur back-end, Product Owner…" />
              </div>
            </div>
            <div className="form-field" style={{ marginTop: 8 }}>
              <label>Compétences attendues</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                {demForm.skills.map(s => (
                  <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', background: 'var(--bg-accent)', color: 'var(--navy)', borderRadius: 999, fontSize: '0.78rem', fontWeight: 600 }}>
                    {s}
                    <button onClick={() => removeSkill(s)} style={{ background: 'none', border: 0, cursor: 'pointer', color: 'var(--muted)', fontSize: '0.9rem', padding: 0, lineHeight: 1 }}>×</button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={demForm.skillInput}
                  onChange={e => setDemForm({ ...demForm, skillInput: e.target.value })}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }}
                  placeholder="Ex : React, PostgreSQL…" style={{ flex: 1 }} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={addSkill}>+ Ajouter</button>
              </div>
            </div>
          </Section>

          {/* Section Période */}
          <Section open={sections.periodes} onToggle={() => toggle('periodes')}
            icon="🕐" title="Période" badge={periodeLabel} required>
            <div className="form-grid">
              <div className="form-field">
                <label>Du *</label>
                <input type="date" value={demForm.date_debut} onChange={e => setDemForm({ ...demForm, date_debut: e.target.value })} />
              </div>
              <div className="form-field">
                <label>Au</label>
                <input type="date" value={demForm.date_fin} onChange={e => setDemForm({ ...demForm, date_fin: e.target.value })} />
              </div>
              <div className="form-field">
                <label>Unité</label>
                <select value={demForm.unit} onChange={e => setDemForm({ ...demForm, unit: e.target.value })}>
                  <option value="jours">Jours / semaine</option>
                  <option value="pct">Pourcentage</option>
                </select>
              </div>
              {demForm.unit === 'jours' ? (
                <div className="form-field">
                  <label>Charge (j/sem) *</label>
                  <input type="number" step="0.5" min="0.5" max="5" value={demForm.jours_par_semaine}
                    onChange={e => setDemForm({ ...demForm, jours_par_semaine: e.target.value })} />
                </div>
              ) : (
                <div className="form-field">
                  <label>Taux (%) *</label>
                  <input type="number" step="10" min="10" max="100" value={demForm.taux}
                    onChange={e => setDemForm({ ...demForm, taux: e.target.value })} />
                </div>
              )}
            </div>
          </Section>

          {/* Section Utilisateur */}
          <Section open={sections.users} onToggle={() => toggle('users')}
            icon="👥" title="Utilisateur proposé"
            badge={pickedCollab ? '1' : 'optionnel'}>
            {pickedCollab ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, background: 'var(--offwhite)', borderRadius: 10 }}>
                <Avatar prenom={pickedCollab.prenom} nom={pickedCollab.nom} photoUrl={pickedCollab.photo_url} size={32} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{pickedCollab.prenom} {pickedCollab.nom}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{pickedCollab.poste || ''}{pickedCollab.bu_nom ? ` · ${pickedCollab.bu_nom}` : ''}</div>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => setDemForm({ ...demForm, collaborateur_id: '' })}>Retirer</button>
              </div>
            ) : (
              <>
                <input value={userQuery} onChange={e => setUserQuery(e.target.value)}
                  placeholder="Rechercher un collaborateur…" style={{ marginBottom: 8 }} />
                <div style={{ border: '1.5px solid var(--lavender)', borderRadius: 10, maxHeight: 200, overflowY: 'auto' }}>
                  {addableCollabs.length === 0 ? (
                    <div style={{ padding: 14, textAlign: 'center', color: 'var(--muted)', fontSize: '0.8rem' }}>
                      {uq ? 'Aucun résultat' : 'Tous déjà staffés ou aucun collab'}
                    </div>
                  ) : addableCollabs.map(c => (
                    <div key={c.id} onClick={() => setDemForm({ ...demForm, collaborateur_id: c.id })}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', cursor: 'pointer', borderBottom: '1px solid var(--grey-50, #f3f3f3)' }}>
                      <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={26} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.82rem' }}>{c.prenom} {c.nom}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>{c.poste || '—'}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 6 }}>
                  Laisse vide pour ouvrir le besoin (l'admin cherchera un profil).
                </div>
              </>
            )}
          </Section>

          {/* Section Informations */}
          <Section open={sections.infos} onToggle={() => toggle('infos')}
            icon="ℹ️" title="Informations & commentaires"
            badge={[demForm.informations && 'infos', demForm.commentaires && 'commentaires'].filter(Boolean).join(' + ') || '0'}>
            <div className="form-field">
              <label>Informations complémentaires</label>
              <textarea value={demForm.informations}
                onChange={e => setDemForm({ ...demForm, informations: e.target.value })}
                placeholder="Contexte, contraintes, enjeux de la mission…" style={{ minHeight: 60 }} />
            </div>
            <div className="form-field" style={{ marginTop: 8 }}>
              <label>Commentaires internes</label>
              <textarea value={demForm.commentaires}
                onChange={e => setDemForm({ ...demForm, commentaires: e.target.value })}
                placeholder="Note interne pour l'admin (visible dans la demande)." style={{ minHeight: 50 }} />
            </div>
          </Section>
        </div>
      )}

      {error && <div style={{ padding: 10, background: 'var(--bg-danger)', color: 'var(--text-danger)', borderRadius: 8, marginTop: 12, fontSize: '0.82rem' }}>⚠ {error}</div>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
        <button className="btn btn-primary" onClick={submit}
          disabled={submitting || (mode === 'modifier' ? (!selected || !modifForm.motif.trim()) : !demForm.date_debut)}>
          {submitting ? '⏳...' : '📩 Envoyer la demande'}
        </button>
      </div>
    </Modal>
  );
}

function Section({ icon, title, badge, children, open, onToggle, required }) {
  return (
    <div style={{ border: '1.5px solid var(--lavender)', borderRadius: 12, overflow: 'hidden' }}>
      <button type="button" onClick={onToggle}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px',
          background: 'var(--offwhite)', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
        <span style={{ fontSize: '1.1rem' }}>{icon}</span>
        <span style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.92rem' }}>
          {title}{required && <span style={{ color: 'var(--red)' }}> *</span>}
        </span>
        {badge && (
          <span style={{ marginLeft: 6, padding: '2px 10px', background: 'var(--bg-accent)', color: 'var(--navy)', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700 }}>
            {badge}
          </span>
        )}
        <span style={{ marginLeft: 'auto', color: 'var(--muted)', fontSize: '1.1rem' }}>{open ? '▴' : '▾'}</span>
      </button>
      {open && <div style={{ padding: 14 }}>{children}</div>}
    </div>
  );
}
