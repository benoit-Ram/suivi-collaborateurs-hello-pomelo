import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';
import { PageHeader, Modal, Avatar, Badge } from '../../components/UI';

/**
 * Admin — Projets (Phase 2).
 *
 * Nouvelle vue CRUD des projets natifs de l'app (table `missions`).
 * À terme destinée à remplacer `/admin/missions` (vue Napta) une fois la
 * migration Napta → Projets natifs terminée.
 *
 * Features :
 * - Liste des projets avec BU / Catégorie / Bureau / Propriétaires
 * - Filtres transverses (BU, bureau, catégorie, statut)
 * - Création d'un projet (modal avec selects référentiels)
 * - Édition des propriétaires (ajout, retrait, promotion primary)
 */
export default function Projets() {
  const { collabs, showToast } = useData();
  const [projets, setProjets] = useState(null);
  const [filters, setFilters] = useState({ bu_id: '', bureau_id: '', category_id: '', statut: '' });
  const [search, setSearch] = useState('');
  const [bus, setBus] = useState([]);
  const [bureaux, setBureaux] = useState([]);
  const [categories, setCategories] = useState([]);
  const [clients, setClients] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [editProjet, setEditProjet] = useState(null);

  const sortedCollabs = useMemo(
    () => [...(collabs || [])].sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`)),
    [collabs],
  );

  const load = () => {
    setProjets(null);
    api.listProjets(filters).then(setProjets).catch(() => setProjets([]));
  };

  useEffect(() => {
    Promise.all([
      api.listBusinessUnits().catch(() => []),
      api.listBureaux().catch(() => []),
      api.listCategories().catch(() => []),
      api.getClients().catch(() => []),
    ]).then(([b, bg, c, cl]) => { setBus(b); setBureaux(bg); setCategories(c); setClients(cl || []); });
  }, []);

  useEffect(load, [filters]);

  const filtered = useMemo(() => {
    if (!projets) return null;
    const q = search.trim().toLowerCase();
    if (!q) return projets;
    return projets.filter(p =>
      (p.nom || '').toLowerCase().includes(q) ||
      (p.client || p.client_nom || '').toLowerCase().includes(q)
    );
  }, [projets, search]);

  return (
    <div>
      <PageHeader
        title="Projets"
        subtitle="Projets natifs — crées et gérés directement dans l'app"
        actions={<button className="btn btn-primary" onClick={() => setShowCreate(true)}>+ Nouveau projet</button>}
      />

      {/* Filtres transverses */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', background: 'var(--offwhite)', padding: 12, borderRadius: 12, marginBottom: 14 }}>
        <input
          placeholder="Recherche nom/client..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ flex: '1 1 180px', padding: '7px 10px', fontSize: '0.85rem', borderRadius: 8, border: '1.5px solid var(--lavender)' }}
        />
        <FilterSelect label="BU" value={filters.bu_id} onChange={v => setFilters(f => ({ ...f, bu_id: v }))} options={bus.map(x => ({ v: x.id, l: x.nom }))} />
        <FilterSelect label="Bureau" value={filters.bureau_id} onChange={v => setFilters(f => ({ ...f, bureau_id: v }))} options={bureaux.map(x => ({ v: x.id, l: x.nom }))} />
        <FilterSelect label="Catégorie" value={filters.category_id} onChange={v => setFilters(f => ({ ...f, category_id: v }))} options={categories.map(x => ({ v: x.id, l: x.nom }))} />
        <FilterSelect label="Statut" value={filters.statut} onChange={v => setFilters(f => ({ ...f, statut: v }))} options={[{ v: 'en_cours', l: 'En cours' }, { v: 'termine', l: 'Terminé' }, { v: 'archive', l: 'Archivé' }]} />
      </div>

      {projets === null ? (
        <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: 30, textAlign: 'center' }}>
          <div style={{ fontSize: '2rem', marginBottom: 8 }}>🎯</div>
          <div style={{ color: 'var(--navy)', fontWeight: 700, marginBottom: 4 }}>Aucun projet pour ces filtres</div>
          <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Crée ton premier projet avec le bouton en haut à droite.</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(p => (
            <ProjetCard key={p.id} projet={p} onEdit={() => setEditProjet(p)} />
          ))}
        </div>
      )}

      {showCreate && (
        <ProjetFormModal
          open
          onClose={() => setShowCreate(false)}
          onSaved={() => { setShowCreate(false); load(); showToast('Projet créé'); }}
          bus={bus} bureaux={bureaux} categories={categories} clients={clients} collabs={sortedCollabs}
          showToast={showToast}
        />
      )}

      {editProjet && (
        <ProjetDetailModal
          projet={editProjet}
          onClose={() => setEditProjet(null)}
          onChanged={() => { load(); }}
          collabs={sortedCollabs}
          showToast={showToast}
        />
      )}
    </div>
  );
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} style={{ padding: '7px 10px', fontSize: '0.82rem', borderRadius: 8, border: '1.5px solid var(--lavender)' }}>
      <option value="">— {label} —</option>
      {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
    </select>
  );
}

function ProjetCard({ projet, onEdit }) {
  const owners = projet.proprietaires || [];
  const primary = owners.find(o => o.is_primary);
  const secondary = owners.filter(o => !o.is_primary);
  return (
    <div className="card" style={{ padding: 14, cursor: 'pointer' }} onClick={onEdit}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--navy)' }}>{projet.nom}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 2 }}>{projet.client_nom || projet.client}</div>
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            {projet.bu_nom && <Badge type="navy">🏢 {projet.bu_nom}</Badge>}
            {projet.category_nom && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 10, background: 'var(--offwhite)', fontSize: '0.72rem', fontWeight: 700 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: projet.category_couleur || 'var(--muted)' }} />
                {projet.category_nom}
              </span>
            )}
            {projet.bureau_nom && <Badge type="pink">📍 {projet.bureau_nom}</Badge>}
            <Badge type={projet.statut === 'en_cours' ? 'green' : projet.statut === 'termine' ? 'navy' : 'orange'}>{projet.statut}</Badge>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {primary ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Avatar prenom={primary.prenom} nom={primary.nom} size={28} />
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>{primary.prenom} {primary.nom}</span>
              <span style={{ fontSize: '0.65rem', color: 'var(--pink)', fontWeight: 800 }}>★ owner</span>
            </div>
          ) : (
            <span style={{ fontSize: '0.78rem', color: 'var(--muted)', fontStyle: 'italic' }}>Aucun owner</span>
          )}
          {secondary.length > 0 && (
            <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
              +{secondary.length} propriétaire{secondary.length > 1 ? 's' : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ProjetFormModal({ open, onClose, onSaved, bus, bureaux, categories, clients, collabs, showToast }) {
  const [form, setForm] = useState({
    nom: '', client: '', client_id: '', bu_id: '', category_id: '', bureau_id: '',
    date_debut: '', date_fin: '', tjm: '', budget_vendu: '', methode_facturation: '',
    responsable_id: '', description: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const save = async () => {
    if (!form.nom.trim()) return setError('nom requis');
    if (!form.client.trim() && !form.client_id) return setError('client requis');
    setSaving(true);
    setError(null);
    try {
      const dto = { ...form };
      Object.keys(dto).forEach(k => { if (dto[k] === '') delete dto[k]; });
      await api.createProjet(dto);
      onSaved();
    } catch (e) { setError(e?.message || 'Erreur'); }
    finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Nouveau projet">
      <div style={{ display: 'grid', gap: 12 }}>
        <Field label="Nom du projet *">
          <input value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} />
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Client (nom libre) *">
            <input value={form.client} onChange={e => setForm({ ...form, client: e.target.value })} placeholder="Ex: Acme Corp" />
          </Field>
          <Field label="Client référentiel (opt.)">
            <select value={form.client_id} onChange={e => {
              const c = clients.find(x => x.id === e.target.value);
              setForm({ ...form, client_id: e.target.value, client: c?.nom || form.client });
            }}>
              <option value="">—</option>
              {(clients || []).map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          <Field label="Business Unit *">
            <select value={form.bu_id} onChange={e => setForm({ ...form, bu_id: e.target.value })}>
              <option value="">—</option>
              {bus.map(b => <option key={b.id} value={b.id}>{b.nom}</option>)}
            </select>
          </Field>
          <Field label="Catégorie">
            <select value={form.category_id} onChange={e => setForm({ ...form, category_id: e.target.value })}>
              <option value="">—</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </Field>
          <Field label="Bureau">
            <select value={form.bureau_id} onChange={e => setForm({ ...form, bureau_id: e.target.value })}>
              <option value="">—</option>
              {bureaux.map(b => <option key={b.id} value={b.id}>{b.nom}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Propriétaire principal (owner)">
          <select value={form.responsable_id} onChange={e => setForm({ ...form, responsable_id: e.target.value })}>
            <option value="">— aucun pour l'instant —</option>
            {collabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
          </select>
        </Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Date début">
            <input type="date" value={form.date_debut} onChange={e => setForm({ ...form, date_debut: e.target.value })} />
          </Field>
          <Field label="Date fin">
            <input type="date" value={form.date_fin} onChange={e => setForm({ ...form, date_fin: e.target.value })} />
          </Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <Field label="TJM facturé (€)">
            <input type="number" value={form.tjm} onChange={e => setForm({ ...form, tjm: e.target.value })} />
          </Field>
          <Field label="Budget vendu (€)">
            <input type="number" value={form.budget_vendu} onChange={e => setForm({ ...form, budget_vendu: e.target.value })} />
          </Field>
          <Field label="Facturation">
            <select value={form.methode_facturation} onChange={e => setForm({ ...form, methode_facturation: e.target.value })}>
              <option value="">—</option>
              <option value="regie">Régie</option>
              <option value="forfait">Forfait</option>
              <option value="success_fee">Success fee</option>
            </select>
          </Field>
        </div>
        <Field label="Description">
          <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={3} />
        </Field>
      </div>
      {error && <div style={{ color: 'var(--text-danger)', fontSize: '0.82rem', marginTop: 10 }}>⚠️ {error}</div>}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Annuler</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Création...' : '💾 Créer le projet'}</button>
      </div>
    </Modal>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', marginBottom: 4 }}>{label}</label>
      {children}
    </div>
  );
}

function ProjetDetailModal({ projet, onClose, onChanged, collabs, showToast }) {
  const [owners, setOwners] = useState(null);
  const [newOwnerId, setNewOwnerId] = useState('');

  const load = () => {
    api.listProprietaires(projet.id).then(setOwners).catch(() => setOwners([]));
  };
  useEffect(load, [projet.id]);

  const addOwner = async () => {
    if (!newOwnerId) return;
    try {
      await api.addProprietaire(projet.id, { collaborateur_id: newOwnerId, is_primary: owners?.length === 0 });
      setNewOwnerId('');
      load();
      onChanged();
      showToast('Propriétaire ajouté');
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  const promote = async (pairingId) => {
    try {
      await api.setPrimaryProprietaire(projet.id, pairingId);
      load(); onChanged();
      showToast('Owner principal mis à jour');
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  const remove = async (pairingId) => {
    try {
      await api.removeProprietaire(projet.id, pairingId);
      load(); onChanged();
      showToast('Propriétaire retiré');
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  const availableCollabs = (collabs || []).filter(c => !owners?.some(o => o.collaborateur_id === c.id));

  return (
    <Modal open onClose={onClose} title={projet.nom}>
      <div style={{ padding: 10, background: 'var(--bg-highlight)', borderRadius: 10, marginBottom: 14, fontSize: '0.85rem' }}>
        <div><strong>Client :</strong> {projet.client_nom || projet.client}</div>
        {projet.bu_nom && <div><strong>BU :</strong> {projet.bu_nom}</div>}
        {projet.category_nom && <div><strong>Catégorie :</strong> {projet.category_nom}</div>}
        {projet.bureau_nom && <div><strong>Bureau :</strong> {projet.bureau_nom}</div>}
      </div>

      <h4 style={{ margin: '0 0 8px 0', fontSize: '0.9rem', color: 'var(--navy)' }}>👥 Propriétaires</h4>
      {owners === null ? <div style={{ color: 'var(--muted)' }}>Chargement...</div> : owners.length === 0 ? (
        <div style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic', padding: 8 }}>Aucun propriétaire. Ajoutez-en un ci-dessous.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
          {owners.map(o => (
            <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', background: 'var(--offwhite)', borderRadius: 8 }}>
              <Avatar prenom={o.prenom} nom={o.nom} photoUrl={o.photo_url} size={30} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)' }}>{o.prenom} {o.nom}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{o.poste}</div>
              </div>
              {o.is_primary ? (
                <Badge type="pink">★ Primary</Badge>
              ) : (
                <button className="btn btn-sm btn-ghost" onClick={() => promote(o.id)}>Promouvoir</button>
              )}
              <button className="btn btn-sm" onClick={() => remove(o.id)} style={{ color: 'var(--text-danger)' }}>×</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <select value={newOwnerId} onChange={e => setNewOwnerId(e.target.value)} style={{ flex: 1, padding: '7px 10px', fontSize: '0.85rem', borderRadius: 8, border: '1.5px solid var(--lavender)' }}>
          <option value="">— Ajouter un propriétaire —</option>
          {availableCollabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
        </select>
        <button className="btn btn-primary btn-sm" onClick={addOwner} disabled={!newOwnerId}>+ Ajouter</button>
      </div>

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
