import React, { useState, useEffect } from 'react';
import { Modal } from './UI';
import { api } from '../services/api';

/**
 * Modal partagé d'édition d'un collaborateur.
 * Utilisé depuis la liste Collaborateurs (add/edit) et depuis la fiche CollabProfile (édition inline).
 *
 * Props :
 *  - open : boolean
 *  - onClose : () => void
 *  - onSaved : (updated) => void (appelé après succès)
 *  - initial : objet collab existant (undefined pour "ajouter")
 *  - settings : settings du DataContext (pour les listes bureaux/contrats/typePostes)
 *  - businessUnits : liste des BU
 *  - collabs : tous les collabs (pour l'option manager)
 *  - showToast
 */
export default function CollabFormModal({ open, onClose, onSaved, initial, settings = {}, businessUnits = [], equipes = [], collabs = [], showToast }) {
  const editing = initial?.id;
  const [form, setForm] = useState(() => initial ? { ...initial, manager_id: initial.manager_id || '' } : emptyForm());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(initial ? { ...initial, manager_id: initial.manager_id || '' } : emptyForm());
  }, [initial]);

  const save = async () => {
    if (!form.prenom || !form.nom || !form.poste) {
      showToast && showToast('Prénom, nom et poste obligatoires');
      return;
    }
    const row = {
      prenom: form.prenom, nom: form.nom, poste: form.poste,
      email: form.email || null, telephone: form.telephone || null,
      date_entree: form.date_entree || null, bureau: form.bureau || null,
      bu_id: form.bu_id || null, equipe_id: form.equipe_id || null,
      contrat: form.contrat || null,
      type_poste: form.type_poste || null, manager_id: form.manager_id || null,
      cjm_defaut: form.cjm_defaut === '' || form.cjm_defaut == null ? null : Number(form.cjm_defaut),
    };
    setSaving(true);
    try {
      const updated = editing ? await api.updateCollaborateur(editing, row) : await api.createCollaborateur(row);
      showToast && showToast('Enregistré !');
      onSaved && onSaved(updated);
    } catch (e) {
      showToast && showToast('Erreur: ' + e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Modifier' : 'Ajouter'}>
      <div className="form-grid">
        {[['prenom', 'Prénom *'], ['nom', 'Nom *'], ['poste', 'Poste *'], ['email', 'Email'], ['telephone', 'Tél'], ['date_entree', 'Date entrée', 'date']].map(([k, l, t]) => (
          <div className="form-field" key={k}><label>{l}</label><input type={t || 'text'} value={form[k] || ''} onChange={e => setForm({ ...form, [k]: e.target.value })} /></div>
        ))}
        <div className="form-field"><label>Bureau</label>
          <select value={form.bureau || ''} onChange={e => setForm({ ...form, bureau: e.target.value })}>
            <option value="">— Choisir —</option>
            {(settings.bureaux || []).map(v => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <div className="form-field"><label>Contrat</label>
          <select value={form.contrat || ''} onChange={e => setForm({ ...form, contrat: e.target.value })}>
            <option value="">— Choisir —</option>
            {(settings.contrats || []).map(v => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <div className="form-field"><label>Type de poste</label>
          <select value={form.type_poste || ''} onChange={e => setForm({ ...form, type_poste: e.target.value })}>
            <option value="">— Choisir —</option>
            {(settings.typePostes || []).map(v => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <div className="form-field full"><label>Business Unit</label>
          <select value={form.bu_id || ''} onChange={e => setForm({ ...form, bu_id: e.target.value })}>
            <option value="">— Aucune —</option>
            {businessUnits.map(b => <option key={b.id} value={b.id}>{b.nom}</option>)}
          </select>
          <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 4 }}>Rattachement unique. Les BU se gèrent dans Paramètres.</div>
        </div>
        <div className="form-field full"><label>Équipe</label>
          <select value={form.equipe_id || ''} onChange={e => setForm({ ...form, equipe_id: e.target.value })}>
            <option value="">— Aucune —</option>
            {equipes.map(eq => <option key={eq.id} value={eq.id}>{eq.nom}</option>)}
          </select>
          <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 4 }}>IRONMAN (staffables HP), Support (non staffables), ou équipe partenaire.</div>
        </div>
        <div className="form-field full"><label>Manager</label>
          <select value={form.manager_id || ''} onChange={e => setForm({ ...form, manager_id: e.target.value })}>
            <option value="">— Aucun —</option>
            {collabs.filter(c => c.id !== editing).map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
          </select>
        </div>
        <div className="form-field">
          <label>CJM défaut (€/jour)</label>
          <input type="number" min="0" max="5000" step="10" placeholder="Ex: 450"
            value={form.cjm_defaut ?? ''} onChange={e => setForm({ ...form, cjm_defaut: e.target.value })} />
          <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 4 }}>Coût journalier moyen. Overridable sur chaque mission.</div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Annuler</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </Modal>
  );
}

function emptyForm() {
  return { prenom: '', nom: '', poste: '', email: '', telephone: '', date_entree: '', bureau: '', bu_id: '', equipe_id: '', contrat: '', type_poste: '', manager_id: '', cjm_defaut: '' };
}
