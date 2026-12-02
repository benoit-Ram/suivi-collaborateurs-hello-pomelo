import React, { useEffect, useMemo, useState } from 'react';
import { useData } from '../../services/DataContext';
import { useAuth } from '../../services/AuthContext';
import { api } from '../../services/api';
import { PageHeader, Modal, Avatar, Badge, EmptyState, fmtDate } from '../../components/UI';

/**
 * Rubrique Annonces (admin).
 * Les annonces sont stockées dans settings.announcements sous forme de tableau d'objets :
 *   { id, titre, contenu, audience: { type: 'all'|'bu'|'collabs', bu_ids?, collab_ids? },
 *     date_debut, date_fin, ton: 'info'|'success'|'warning'|'danger',
 *     auteur_nom, auteur_id, created_at, updated_at }
 *
 * Un collab voit, sur sa page d'accueil, les annonces qui :
 *   - l'incluent dans l'audience (tous, sa BU, ou son id dans la liste)
 *   - sont actives à la date du jour (date_debut <= today <= date_fin, chacune optionnelle)
 */

const TONES = [
  { key: 'info',    label: 'Info',      bg: 'var(--bg-info)',    text: 'var(--text-info)',    icon: '📣' },
  { key: 'success', label: 'Positif',   bg: 'var(--bg-success)', text: 'var(--text-success)', icon: '🎉' },
  { key: 'warning', label: 'Attention', bg: 'var(--bg-warning)', text: 'var(--text-warning)', icon: '⚠️' },
  { key: 'danger',  label: 'Urgent',    bg: 'var(--bg-danger)',  text: 'var(--text-danger)',  icon: '🚨' },
];

const todayISO = () => new Date().toISOString().slice(0, 10);

function statusOf(ann) {
  const t = todayISO();
  if (ann.date_debut && t < ann.date_debut) return 'scheduled';
  if (ann.date_fin && t > ann.date_fin) return 'expired';
  return 'active';
}

function audienceCount(ann, collabs, bus) {
  const a = ann.audience || { type: 'all' };
  if (a.type === 'all') return collabs.length;
  if (a.type === 'bu') return collabs.filter(c => (a.bu_ids || []).includes(c.bu_id)).length;
  if (a.type === 'collabs') return (a.collab_ids || []).length;
  return 0;
}

function audienceLabel(ann, bus) {
  const a = ann.audience || { type: 'all' };
  if (a.type === 'all') return 'Tous les collaborateurs';
  if (a.type === 'bu') {
    const names = (a.bu_ids || []).map(id => bus.find(b => b.id === id)?.nom).filter(Boolean);
    return names.length ? `BU : ${names.join(', ')}` : 'BU (aucune sélectionnée)';
  }
  if (a.type === 'collabs') return `${(a.collab_ids || []).length} personne(s) ciblée(s)`;
  return '—';
}

export default function Annonces() {
  const { collabs, settings, reload, showToast } = useData();
  const { user } = useAuth();
  const [bus, setBus] = useState([]);
  const [editing, setEditing] = useState(null); // annonce en cours d'édition ou { nouveau: true }
  const [previewAudience, setPreviewAudience] = useState(null); // annonce dont on veut la liste d'audience

  useEffect(() => {
    api.listBusinessUnits().then(setBus).catch(() => setBus([]));
  }, []);

  const announcements = useMemo(() => {
    const raw = settings.announcements;
    return Array.isArray(raw) ? raw : [];
  }, [settings.announcements]);

  const sorted = useMemo(() => {
    return [...announcements].sort((a, b) => {
      const sa = statusOf(a), sb = statusOf(b);
      const rank = { active: 0, scheduled: 1, expired: 2 };
      if (rank[sa] !== rank[sb]) return rank[sa] - rank[sb];
      return (b.created_at || '').localeCompare(a.created_at || '');
    });
  }, [announcements]);

  const saveAll = async (next) => {
    try {
      await api.upsertSetting('announcements', next);
      await reload();
    } catch (e) {
      showToast('Erreur : ' + e.message);
      throw e;
    }
  };

  const handleSave = async (ann) => {
    const now = new Date().toISOString();
    const authorName = user ? `${user.prenom || ''} ${user.nom || ''}`.trim() || user.email : '';
    const toSave = { ...ann, updated_at: now };
    if (!ann.id) {
      toSave.id = `ann_${Math.random().toString(36).slice(2, 10)}_${Date.now()}`;
      toSave.created_at = now;
      toSave.auteur_id = user?.sub || null;
      toSave.auteur_nom = authorName;
    }
    const next = ann.id
      ? announcements.map(a => a.id === ann.id ? toSave : a)
      : [toSave, ...announcements];
    await saveAll(next);
    setEditing(null);
    showToast(ann.id ? 'Annonce mise à jour' : 'Annonce créée');
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Supprimer définitivement cette annonce ?')) return;
    await saveAll(announcements.filter(a => a.id !== id));
    showToast('Annonce supprimée');
  };

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: 24, paddingBottom: 48 }}>
      <PageHeader
        title="Annonces"
        subtitle="Messages affichés sur l'accueil des collaborateurs — ciblage et période configurables"
        actions={
          <button className="btn btn-primary" onClick={() => setEditing({ titre: '', contenu: '', ton: 'info', audience: { type: 'all' }, date_debut: todayISO(), date_fin: '' })}>
            ➕ Nouvelle annonce
          </button>
        }
      />

      {sorted.length === 0 ? (
        <EmptyState
          icon="📢"
          text="Aucune annonce pour l'instant. Crée-en une pour afficher un message sur l'accueil des collaborateurs."
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sorted.map(ann => {
            const status = statusOf(ann);
            const tone = TONES.find(t => t.key === (ann.ton || 'info')) || TONES[0];
            const count = audienceCount(ann, collabs, bus);
            return (
              <div key={ann.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div style={{ display: 'flex', borderLeft: `4px solid ${tone.text}` }}>
                  <div style={{ flex: 1, padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                      <span style={{ fontSize: '1.15rem' }}>{tone.icon}</span>
                      <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.98rem' }}>
                        {ann.titre || <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>(sans titre)</span>}
                      </div>
                      <StatusBadge status={status} />
                    </div>
                    <div style={{ fontSize: '0.86rem', color: 'var(--navy)', whiteSpace: 'pre-wrap', opacity: 0.86, marginBottom: 10 }}>
                      {ann.contenu || <span style={{ color: 'var(--muted)', fontStyle: 'italic' }}>(aucun contenu)</span>}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: '0.74rem', color: 'var(--muted)' }}>
                      <span>👥 <button className="btn-link" style={{ background: 'none', border: 0, color: 'var(--navy)', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: 'inherit' }}
                        onClick={() => setPreviewAudience(ann)}>
                        {audienceLabel(ann, bus)} ({count})
                      </button></span>
                      <span>📅 {ann.date_debut ? fmtDate(ann.date_debut) : 'immédiat'} → {ann.date_fin ? fmtDate(ann.date_fin) : 'sans fin'}</span>
                      {ann.auteur_nom && <span>✍️ {ann.auteur_nom}</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 14, borderLeft: '1px solid var(--lavender)' }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing(ann)}>✏️ Éditer</button>
                    <button className="btn btn-ghost btn-sm" style={{ color: 'var(--text-danger)' }} onClick={() => handleDelete(ann.id)}>🗑️ Supprimer</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <AnnonceEditor
          initial={editing}
          collabs={collabs}
          bus={bus}
          onCancel={() => setEditing(null)}
          onSave={handleSave}
        />
      )}

      {previewAudience && (
        <AudiencePreview
          ann={previewAudience}
          collabs={collabs}
          bus={bus}
          onClose={() => setPreviewAudience(null)}
        />
      )}
    </div>
  );
}

function StatusBadge({ status }) {
  if (status === 'active') return <Badge type="green">En cours</Badge>;
  if (status === 'scheduled') return <Badge type="orange">Programmée</Badge>;
  return <Badge type="gray">Expirée</Badge>;
}

function AnnonceEditor({ initial, collabs, bus, onCancel, onSave }) {
  const [form, setForm] = useState(() => ({
    id: initial.id || null,
    titre: initial.titre || '',
    contenu: initial.contenu || '',
    ton: initial.ton || 'info',
    audience: initial.audience || { type: 'all' },
    date_debut: initial.date_debut || todayISO(),
    date_fin: initial.date_fin || '',
    auteur_id: initial.auteur_id,
    auteur_nom: initial.auteur_nom,
    created_at: initial.created_at,
  }));
  const [collabQuery, setCollabQuery] = useState('');
  const [error, setError] = useState(null);

  const setAudienceType = (type) => {
    if (type === 'all') setForm(f => ({ ...f, audience: { type: 'all' } }));
    else if (type === 'bu') setForm(f => ({ ...f, audience: { type: 'bu', bu_ids: f.audience.bu_ids || [] } }));
    else setForm(f => ({ ...f, audience: { type: 'collabs', collab_ids: f.audience.collab_ids || [] } }));
  };

  const toggleBu = (id) => {
    const cur = form.audience.bu_ids || [];
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
    setForm(f => ({ ...f, audience: { ...f.audience, bu_ids: next } }));
  };

  const toggleCollab = (id) => {
    const cur = form.audience.collab_ids || [];
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
    setForm(f => ({ ...f, audience: { ...f.audience, collab_ids: next } }));
  };

  const submit = () => {
    setError(null);
    if (!form.contenu.trim()) { setError('Le contenu est obligatoire'); return; }
    if (form.audience.type === 'bu' && !(form.audience.bu_ids || []).length) { setError('Sélectionne au moins une BU'); return; }
    if (form.audience.type === 'collabs' && !(form.audience.collab_ids || []).length) { setError('Sélectionne au moins un collaborateur'); return; }
    if (form.date_debut && form.date_fin && form.date_fin < form.date_debut) { setError('Date de fin antérieure au début'); return; }
    onSave(form);
  };

  const q = collabQuery.trim().toLowerCase();
  const filteredCollabs = q
    ? collabs.filter(c => (`${c.prenom} ${c.nom} ${c.email || ''}`).toLowerCase().includes(q))
    : collabs;

  return (
    <Modal open onClose={onCancel} title={form.id ? '✏️ Modifier l\'annonce' : '➕ Nouvelle annonce'} wide>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-field">
          <label>Titre (optionnel)</label>
          <input value={form.titre} onChange={e => setForm({ ...form, titre: e.target.value })} placeholder="Ex : Merge freeze de fin d'année" />
        </div>
        <div className="form-field">
          <label>Contenu <span style={{ color: 'var(--red)' }}>*</span></label>
          <textarea value={form.contenu} onChange={e => setForm({ ...form, contenu: e.target.value })}
            rows={4} placeholder="Message à afficher sur l'accueil. Les retours à la ligne sont conservés." />
        </div>

        <div className="form-field">
          <label>Ton du message</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {TONES.map(t => (
              <button key={t.key} type="button" onClick={() => setForm({ ...form, ton: t.key })}
                className={`btn btn-sm ${form.ton === t.key ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '6px 12px' }}>
                {t.icon} {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="form-grid">
          <div className="form-field">
            <label>Afficher à partir du</label>
            <input type="date" value={form.date_debut} onChange={e => setForm({ ...form, date_debut: e.target.value })} />
          </div>
          <div className="form-field">
            <label>Jusqu'au (optionnel)</label>
            <input type="date" value={form.date_fin} onChange={e => setForm({ ...form, date_fin: e.target.value })} />
          </div>
        </div>

        <div className="form-field">
          <label>Audience</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {[
              { k: 'all', label: '👥 Tous' },
              { k: 'bu', label: '🏢 Business Units' },
              { k: 'collabs', label: '👤 Personnes précises' },
            ].map(opt => (
              <button key={opt.k} type="button" onClick={() => setAudienceType(opt.k)}
                className={`btn btn-sm ${form.audience.type === opt.k ? 'btn-primary' : 'btn-ghost'}`}>
                {opt.label}
              </button>
            ))}
          </div>

          {form.audience.type === 'bu' && (
            <div style={{ border: '1.5px solid var(--lavender)', borderRadius: 10, padding: 10, maxHeight: 200, overflowY: 'auto' }}>
              {bus.length === 0 && <div style={{ color: 'var(--muted)', fontSize: '0.82rem' }}>Aucune BU.</div>}
              {bus.map(b => {
                const checked = (form.audience.bu_ids || []).includes(b.id);
                return (
                  <label key={b.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', cursor: 'pointer', borderRadius: 6 }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleBu(b.id)} />
                    <span style={{ fontWeight: checked ? 700 : 400, color: 'var(--navy)', fontSize: '0.86rem' }}>{b.nom}</span>
                  </label>
                );
              })}
            </div>
          )}

          {form.audience.type === 'collabs' && (
            <div>
              <input value={collabQuery} onChange={e => setCollabQuery(e.target.value)} placeholder="Rechercher…" style={{ marginBottom: 8 }} />
              <div style={{ border: '1.5px solid var(--lavender)', borderRadius: 10, padding: 10, maxHeight: 260, overflowY: 'auto' }}>
                {filteredCollabs.map(c => {
                  const checked = (form.audience.collab_ids || []).includes(c.id);
                  return (
                    <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', cursor: 'pointer', borderRadius: 6 }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleCollab(c.id)} />
                      <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={24} />
                      <span style={{ fontWeight: checked ? 700 : 400, color: 'var(--navy)', fontSize: '0.84rem' }}>{c.prenom} {c.nom}</span>
                      {c.poste && <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>· {c.poste}</span>}
                    </label>
                  );
                })}
              </div>
              {(form.audience.collab_ids || []).length > 0 && (
                <div style={{ marginTop: 8, fontSize: '0.78rem', color: 'var(--muted)' }}>
                  {form.audience.collab_ids.length} personne(s) sélectionnée(s)
                </div>
              )}
            </div>
          )}
        </div>

        {error && <div style={{ padding: 10, background: 'var(--bg-danger)', color: 'var(--text-danger)', borderRadius: 8, fontSize: '0.82rem' }}>⚠ {error}</div>}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn btn-ghost" onClick={onCancel}>Annuler</button>
          <button className="btn btn-primary" onClick={submit}>💾 Enregistrer</button>
        </div>
      </div>
    </Modal>
  );
}

function AudiencePreview({ ann, collabs, bus, onClose }) {
  const a = ann.audience || { type: 'all' };
  let list = [];
  if (a.type === 'all') list = collabs;
  else if (a.type === 'bu') list = collabs.filter(c => (a.bu_ids || []).includes(c.bu_id));
  else list = collabs.filter(c => (a.collab_ids || []).includes(c.id));

  return (
    <Modal open onClose={onClose} title={`👥 Diffusé à ${list.length} personne(s)`}>
      <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: 10 }}>{audienceLabel(ann, bus)}</div>
      {list.length === 0 ? (
        <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun destinataire — vérifie l'audience sélectionnée.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
          {list.map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--offwhite)' }}>
              <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={28} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.86rem' }}>{c.prenom} {c.nom}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{c.poste || '—'}{c.bu_nom ? ` · ${c.bu_nom}` : ''}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
