import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';
import { PageHeader, Modal, Avatar, Badge } from '../../components/UI';
import { FiltersBar } from '../../components/FiltersBar';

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
  const navigate = useNavigate();
  const [projets, setProjets] = useState(null);
  const [filters, setFilters] = useState({ bu_id: '', bureau_id: '', category_id: '', statut: '' });
  const [search, setSearch] = useState('');
  const [bus, setBus] = useState([]);
  const [bureaux, setBureaux] = useState([]);
  const [categories, setCategories] = useState([]);
  const [clients, setClients] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [showAutoAssign, setShowAutoAssign] = useState(false);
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
      (p.client || p.client_nom || '').toLowerCase().includes(q) ||
      (p.ao_reference || '').toLowerCase().includes(q)
    );
  }, [projets, search]);

  const [viewMode, setViewMode] = useState('grouped'); // grouped | flat

  // Regroupe par client, puis sépare avant-ventes (sous-groupées par AO) du reste.
  const groupedByClient = useMemo(() => {
    if (!filtered) return [];
    const byClient = new Map();
    filtered.forEach(p => {
      const key = p.client_nom || p.client || 'Client non précisé';
      if (!byClient.has(key)) byClient.set(key, []);
      byClient.get(key).push(p);
    });
    return [...byClient.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([client, list]) => {
        const avantVentes = list.filter(p => p.statut === 'avant_vente');
        const autres = list.filter(p => p.statut !== 'avant_vente');
        // Sous-groupe AO pour les avant-ventes
        const aoGroups = new Map();
        avantVentes.forEach(p => {
          const ao = (p.ao_reference || '').trim() || 'Sans référence AO';
          if (!aoGroups.has(ao)) aoGroups.set(ao, []);
          aoGroups.get(ao).push(p);
        });
        return {
          client,
          total: list.length,
          autres,
          aoGroups: [...aoGroups.entries()].sort((a, b) => a[0].localeCompare(b[0])),
        };
      });
  }, [filtered]);

  return (
    <div>
      <PageHeader
        title="Projets"
        subtitle="Projets natifs — crées et gérés directement dans l'app"
        actions={<>
          <button className="btn btn-ghost" onClick={() => setShowAutoAssign(true)} title="Assigne automatiquement les directeurs BU aux projets sans propriétaire">👥 Auto-assigner les owners</button>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>+ Nouveau projet</button>
        </>}
      />

      {/* Filtres transverses (Phase 7) */}
      <FiltersBar
        value={filters}
        onChange={setFilters}
        search={search}
        onSearchChange={setSearch}
        extra={<>
          <select value={filters.statut || ''} onChange={e => setFilters(f => ({ ...f, statut: e.target.value }))}
                  style={{ padding: '7px 10px', fontSize: '0.82rem', borderRadius: 8, border: '1.5px solid var(--lavender)' }}>
            <option value="">— Statut —</option>
            <option value="en_cours">En cours</option>
            <option value="avant_vente">Avant-vente</option>
            <option value="termine">Terminé</option>
            <option value="archive">Archivé</option>
          </select>
          <div style={{ display: 'flex', gap: 2, padding: 2, background: 'var(--offwhite)', borderRadius: 8, border: '1.5px solid var(--lavender)' }}>
            <button onClick={() => setViewMode('grouped')}
              style={{ padding: '4px 10px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, fontFamily: 'inherit',
                       background: viewMode === 'grouped' ? 'var(--pink)' : 'transparent',
                       color: viewMode === 'grouped' ? 'white' : 'var(--navy)' }}>📁 Groupé</button>
            <button onClick={() => setViewMode('flat')}
              style={{ padding: '4px 10px', borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: '0.74rem', fontWeight: 700, fontFamily: 'inherit',
                       background: viewMode === 'flat' ? 'var(--pink)' : 'transparent',
                       color: viewMode === 'flat' ? 'white' : 'var(--navy)' }}>📄 Liste</button>
          </div>
        </>}
      />

      {projets === null ? (
        <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: 30, textAlign: 'center' }}>
          <div style={{ fontSize: '2rem', marginBottom: 8 }}>🎯</div>
          <div style={{ color: 'var(--navy)', fontWeight: 700, marginBottom: 4 }}>Aucun projet pour ces filtres</div>
          <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Crée ton premier projet avec le bouton en haut à droite.</div>
        </div>
      ) : viewMode === 'flat' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(p => (
            <ProjetCard key={p.id} projet={p} onEdit={() => navigate('/admin/missions/' + p.id)} onEditOwners={() => setEditProjet(p)} />
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {groupedByClient.map(group => (
            <ClientGroup key={group.client} group={group} onEditProjet={(p) => navigate('/admin/missions/' + p.id)} onEditOwners={setEditProjet} />
          ))}
        </div>
      )}

      {showCreate && (
        <ProjetFormModal
          open
          onClose={() => setShowCreate(false)}
          onSaved={() => { setShowCreate(false); load(); showToast('Projet créé'); }}
          bus={bus} bureaux={bureaux} categories={categories} clients={clients} collabs={sortedCollabs}
          existingProjects={projets || []}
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

      {showAutoAssign && (
        <AutoAssignOwnersModal onClose={() => setShowAutoAssign(false)} onApplied={() => { load(); showToast('Owners auto-assignés'); setShowAutoAssign(false); }} />
      )}
    </div>
  );
}

/**
 * Modal admin : auto-assigne les directeurs BU comme owners des projets natifs
 * sans propriétaire. Mode dry-run par défaut : affiche le plan avant d'écrire.
 */
function AutoAssignOwnersModal({ onClose, onApplied }) {
  const [plan, setPlan] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState(null);

  const preview = async () => {
    setLoading(true); setErr(null);
    try { setPlan(await api.autoAssignOwners(false)); } catch (e) { setErr(e?.message || 'Erreur'); }
    finally { setLoading(false); }
  };
  const apply = async () => {
    setLoading(true); setErr(null);
    try { await api.autoAssignOwners(true); onApplied(); } catch (e) { setErr(e?.message || 'Erreur'); setLoading(false); }
  };

  React.useEffect(() => { preview(); }, []);

  return (
    <Modal open onClose={onClose} title="Auto-assigner les owners">
      <div style={{ fontSize: '0.85rem', color: 'var(--muted)', marginBottom: 14, lineHeight: 1.5 }}>
        Pour chaque projet sans propriétaire :
        <ul style={{ margin: '8px 0 0 18px', color: 'var(--navy)' }}>
          <li><strong>Owner primaire</strong> : directeur de la BU du projet</li>
          <li><strong>Co-owners</strong> : directeurs BU des collabs déjà staffés sur le même client (couvre le cross-BU)</li>
        </ul>
        <div style={{ marginTop: 8, fontStyle: 'italic', fontSize: '0.8rem' }}>Idempotent : ignore les projets qui ont déjà un propriétaire.</div>
      </div>

      {loading && !plan && <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Analyse en cours…</div>}
      {plan && (
        <div style={{ padding: 14, background: 'var(--bg-info)', borderRadius: 10, color: 'var(--text-info)', marginBottom: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Plan</div>
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6, fontSize: '0.85rem' }}>
            <li><strong>{plan.summary.projets_sans_owner}</strong> projets sans owner trouvés</li>
            <li><strong>{plan.summary.avec_primary}</strong> recevront un owner primaire (directeur BU)</li>
            <li><strong>{plan.summary.sans_primary}</strong> ne pourront pas avoir d'owner primaire (BU manquante ou sans directeur)</li>
            <li><strong>{plan.summary.total_co_owners}</strong> co-owners seront ajoutés au total</li>
          </ul>
        </div>
      )}
      {err && <div style={{ color: 'var(--text-danger)', fontSize: '0.82rem', marginBottom: 10 }}>⚠️ {err}</div>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onClose} disabled={loading}>Annuler</button>
        <button className="btn btn-primary" onClick={apply} disabled={loading || !plan || plan.summary.avec_primary + plan.summary.total_co_owners === 0}>
          {loading ? 'Application…' : '✓ Appliquer'}
        </button>
      </div>
    </Modal>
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

/**
 * Groupe d'affichage par client : les projets "normaux" en premier, puis
 * une section "Avant-ventes" sous-groupée par ao_reference.
 */
function ClientGroup({ group, onEditProjet, onEditOwners }) {
  const [open, setOpen] = useState(true);
  const avCount = group.aoGroups.reduce((s, [, list]) => s + list.length, 0);
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{
          width: '100%', border: 'none', background: 'var(--offwhite)', cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px',
          fontFamily: 'inherit', textAlign: 'left', borderBottom: open ? '1px solid var(--lavender)' : 'none',
        }}
      >
        <span style={{ fontSize: '1rem', color: 'var(--muted)', transition: 'transform 0.15s', transform: open ? 'rotate(90deg)' : 'rotate(0deg)' }}>▶</span>
        <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)', flex: 1 }}>🏢 {group.client}</span>
        <Badge type="navy">{group.total} projet{group.total > 1 ? 's' : ''}</Badge>
        {avCount > 0 && <Badge type="orange">{avCount} av.-vente{avCount > 1 ? 's' : ''}</Badge>}
      </button>
      {open && (
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Projets non avant-vente, affichés en direct */}
          {group.autres.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {group.autres.map(p => <ProjetCard key={p.id} projet={p} onEdit={() => onEditProjet(p)} onEditOwners={() => onEditOwners(p)} compact />)}
            </div>
          )}
          {/* Avant-ventes : regroupées par AO */}
          {group.aoGroups.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: group.autres.length > 0 ? 6 : 0 }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--orange)' }}>
                📋 Avant-ventes par appel d'offres
              </div>
              {group.aoGroups.map(([ao, list]) => (
                <AoGroup key={ao} ao={ao} list={list} onEditProjet={onEditProjet} onEditOwners={onEditOwners} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AoGroup({ ao, list, onEditProjet, onEditOwners }) {
  const [open, setOpen] = useState(true);
  const isDefault = ao === 'Sans référence AO';
  return (
    <div style={{ border: '1.5px dashed var(--lavender)', borderRadius: 10, padding: 10, background: 'var(--white)' }}>
      <button
        onClick={() => setOpen(!open)}
        style={{
          width: '100%', border: 'none', background: 'transparent', cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 8, padding: '4px 2px',
          fontFamily: 'inherit', textAlign: 'left', marginBottom: open ? 8 : 0,
        }}
      >
        <span style={{ fontSize: '0.8rem', color: 'var(--muted)', transform: open ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}>▶</span>
        <span style={{ fontSize: '0.85rem', fontWeight: 700, color: isDefault ? 'var(--muted)' : 'var(--navy)', flex: 1, fontStyle: isDefault ? 'italic' : 'normal' }}>
          {isDefault ? '— sans référence AO —' : ao}
        </span>
        <Badge type="orange">{list.length} lot{list.length > 1 ? 's' : ''}</Badge>
      </button>
      {open && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.map(p => <ProjetCard key={p.id} projet={p} onEdit={() => onEditProjet(p)} onEditOwners={() => onEditOwners(p)} compact />)}
        </div>
      )}
    </div>
  );
}

function ProjetCard({ projet, onEdit, onEditOwners, compact }) {
  const owners = projet.proprietaires || [];
  const primary = owners.find(o => o.is_primary);
  const secondary = owners.filter(o => !o.is_primary);
  return (
    <div
      className={compact ? '' : 'card'}
      onClick={onEdit}
      style={{
        padding: compact ? '10px 12px' : 14,
        cursor: 'pointer',
        background: compact ? 'var(--offwhite)' : undefined,
        borderRadius: compact ? 8 : undefined,
        border: compact ? '1px solid var(--lavender)' : undefined,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: compact ? '0.9rem' : '1rem', fontWeight: 700, color: 'var(--navy)' }}>{projet.nom}</div>
          {!compact && <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 2 }}>{projet.client_nom || projet.client}</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: compact ? 4 : 8, flexWrap: 'wrap' }}>
            {projet.bu_nom && <Badge type="navy">🏢 {projet.bu_nom}</Badge>}
            {projet.category_nom && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 10, background: 'var(--white)', fontSize: '0.72rem', fontWeight: 700 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: projet.category_couleur || 'var(--muted)' }} />
                {projet.category_nom}
              </span>
            )}
            {projet.bureau_nom && <Badge type="pink">📍 {projet.bureau_nom}</Badge>}
            <Badge type={projet.statut === 'en_cours' ? 'green' : projet.statut === 'termine' ? 'navy' : projet.statut === 'avant_vente' ? 'orange' : 'gray'}>
              {projet.statut.replace('_', '-')}
            </Badge>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {onEditOwners && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onEditOwners(); }}
              title="Gérer les propriétaires du projet"
              style={{
                border: '1px solid var(--lavender)',
                background: 'var(--white)',
                cursor: 'pointer',
                padding: '2px 8px',
                borderRadius: 6,
                fontSize: compact ? '0.68rem' : '0.72rem',
                color: 'var(--navy)',
                fontWeight: 700,
                fontFamily: 'inherit',
              }}
            >
              👥 Owners
            </button>
          )}
          {primary ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Avatar prenom={primary.prenom} nom={primary.nom} size={compact ? 22 : 28} />
              <span style={{ fontSize: compact ? '0.72rem' : '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>{primary.prenom} {primary.nom}</span>
              {!compact && <span style={{ fontSize: '0.65rem', color: 'var(--pink)', fontWeight: 800 }}>★ owner</span>}
            </div>
          ) : (
            <span style={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '3px 8px', borderRadius: 6, background: 'var(--bg-info)', color: 'var(--text-info)' }} title="Projet importé depuis Napta sans propriétaire désigné. Un admin peut auto-assigner les directeurs BU via le bouton en haut de page.">Napta · sans owner</span>
          )}
          {secondary.length > 0 && !compact && (
            <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
              +{secondary.length} propriétaire{secondary.length > 1 ? 's' : ''}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Wizard de création projet en 3 étapes :
 *  1. Essentiels — nom, client, BU, catégorie, bureau, statut
 *  2. Propriétaires — owner principal + co-propriétaires
 *  3. Cadrage — dates, budget, TJM, enveloppe, description
 * La soumission finale crée le projet puis attache les co-propriétaires.
 */
const WIZARD_STEPS = [
  { key: 'essentials', label: 'Essentiels' },
  { key: 'owners', label: 'Propriétaires' },
  { key: 'scoping', label: 'Cadrage' },
];

function ProjetFormModal({ open, onClose, onSaved, bus, bureaux, categories, clients, collabs, showToast, existingProjects = [] }) {
  const [form, setForm] = useState({
    nom: '', client: '', client_id: '', bu_id: '', category_id: '', bureau_id: '',
    date_debut: '', date_fin: '', tjm: '', budget_vendu: '', methode_facturation: 'regie',
    responsable_id: '', description: '',
    projet_parent_id: '', id_externe: '', enveloppe_jours_hommes: '', frais: '',
    statut: 'en_cours', co_proprietaires_ids: [],
    ao_reference: '',
  });
  const [stepIdx, setStepIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const toggleCoOwner = (id) => {
    const cur = form.co_proprietaires_ids || [];
    const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
    setForm({ ...form, co_proprietaires_ids: next });
  };

  const validateStep = (idx) => {
    if (idx === 0) {
      if (!form.nom.trim()) return 'Nom de projet requis';
      if (!form.category_id) return 'Catégorie requise';
      if (!form.bu_id) return 'Business Unit requise';
      const cat = (categories || []).find(c => c.id === form.category_id);
      const catName = cat?.nom;
      if (catName !== 'Projet interne' && !form.client.trim() && !form.client_id) {
        return catName === "Appel d'offre" ? 'Nom du prospect requis' : 'Client requis';
      }
      if (catName === "Appel d'offre" && !form.ao_reference.trim()) {
        return "Référence AO requise";
      }
    }
    return null;
  };

  const next = () => {
    const err = validateStep(stepIdx);
    if (err) { setError(err); return; }
    setError(null);
    setStepIdx(i => Math.min(WIZARD_STEPS.length - 1, i + 1));
  };
  const prev = () => { setError(null); setStepIdx(i => Math.max(0, i - 1)); };

  const save = async () => {
    for (let i = 0; i <= stepIdx; i++) {
      const err = validateStep(i);
      if (err) { setStepIdx(i); setError(err); return; }
    }
    setSaving(true);
    setError(null);
    try {
      const { co_proprietaires_ids, ...rest } = form;
      const dto = { ...rest };
      // Nettoyage selon la catégorie : Projet interne n'a pas de variables de prix ni de client.
      if (isInterne) {
        dto.tjm = null; dto.budget_vendu = null; dto.enveloppe_jours_hommes = null; dto.frais = null;
        dto.methode_facturation = null; dto.client = 'Hello Pomelo (interne)'; dto.client_id = null;
      }
      if (!isAO) dto.ao_reference = null;
      Object.keys(dto).forEach(k => { if (dto[k] === '') delete dto[k]; });
      const created = await api.createProjet(dto);
      for (const coId of (co_proprietaires_ids || [])) {
        if (coId !== form.responsable_id) {
          try { await api.addProprietaire(created.id, { collaborateur_id: coId, is_primary: false }); } catch {}
        }
      }
      onSaved();
    } catch (e) { setError(e?.message || 'Erreur'); }
    finally { setSaving(false); }
  };

  const step = WIZARD_STEPS[stepIdx].key;
  const isLast = stepIdx === WIZARD_STEPS.length - 1;
  const ownerLabel = form.responsable_id ? collabs.find(c => c.id === form.responsable_id) : null;
  const selectedCat = (categories || []).find(c => c.id === form.category_id);
  const catName = selectedCat?.nom || '';
  const isAO = catName === "Appel d'offre";
  const isInterne = catName === 'Projet interne';

  return (
    <Modal open={open} onClose={onClose} title="Nouveau projet">
      {/* Barre de progression des étapes */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {WIZARD_STEPS.map((s, i) => (
          <div key={s.key} style={{ flex: 1, textAlign: 'center' }}>
            <div style={{
              height: 4, borderRadius: 2,
              background: i <= stepIdx ? 'var(--pink)' : 'var(--lavender)',
              transition: 'background 0.2s',
              marginBottom: 6,
            }} />
            <div style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              color: i === stepIdx ? 'var(--pink)' : (i < stepIdx ? 'var(--navy)' : 'var(--muted)'),
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}>
              {i + 1}. {s.label}
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gap: 12, minHeight: 280 }}>
        {step === 'essentials' && (<>
          <Field label="Nom du projet *">
            <input value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} placeholder="Ex: Refonte intranet Acme" autoFocus />
          </Field>
          {!isInterne && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label={isAO ? 'Prospect *' : 'Client (nom libre) *'}>
                <input value={form.client} onChange={e => setForm({ ...form, client: e.target.value })} placeholder={isAO ? 'Nom du prospect — ex : Acme Corp' : 'Ex: Acme Corp'} />
              </Field>
              <Field label={isAO ? 'Prospect référentiel (opt.)' : 'Client référentiel (opt.)'}>
                <select value={form.client_id} onChange={e => {
                  const c = clients.find(x => x.id === e.target.value);
                  setForm({ ...form, client_id: e.target.value, client: c?.nom || form.client });
                }}>
                  <option value="">—</option>
                  {(clients || []).map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
                </select>
              </Field>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
            <Field label="Business Unit *">
              <select value={form.bu_id} onChange={e => setForm({ ...form, bu_id: e.target.value })}>
                <option value="">—</option>
                {bus.map(b => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Field>
            <Field label="Catégorie *">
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Projet parent (opt.)">
              <select value={form.projet_parent_id} onChange={e => setForm({ ...form, projet_parent_id: e.target.value })}>
                <option value="">— aucun —</option>
                {existingProjects.map(p => <option key={p.id} value={p.id}>{p.nom}</option>)}
              </select>
            </Field>
            <Field label="Statut">
              <select value={form.statut} onChange={e => setForm({ ...form, statut: e.target.value })}>
                <option value="en_cours">En cours</option>
                <option value="upsell">Upsell</option>
                <option value="avant_vente">Avant-vente</option>
                <option value="standby">Standby</option>
                <option value="termine">Terminé</option>
                <option value="perdu">Perdu</option>
                <option value="archive">Archivé</option>
              </select>
            </Field>
          </div>
          {isAO && (
            <Field label="Référence AO (nom du prospect / de l'appel d'offres) *">
              <input value={form.ao_reference} onChange={e => setForm({ ...form, ao_reference: e.target.value })} placeholder="Ex: AO-2026-12 / Acme Transformation" />
              <div style={{ fontSize: '0.72rem', color: 'var(--muted)', marginTop: 4 }}>
                Tous les lots d'un même AO seront regroupés sous cette référence dans la liste des projets.
              </div>
            </Field>
          )}
          {isInterne && (
            <div style={{ padding: 10, background: 'var(--bg-info)', borderRadius: 8, fontSize: '0.78rem', color: 'var(--text-info)' }}>
              💡 Projet interne : pas de variables de prix (TJM, budget, marge) ni de client à saisir. Seul un descriptif est demandé à l'étape Cadrage.
            </div>
          )}
        </>)}

        {step === 'owners' && (<>
          <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 4 }}>
            Le propriétaire principal porte la responsabilité opérationnelle du projet. Les co-propriétaires accèdent en écriture (budgets, staffing).
          </div>
          <Field label="Propriétaire principal (owner)">
            <select value={form.responsable_id} onChange={e => setForm({ ...form, responsable_id: e.target.value })}>
              <option value="">— à définir plus tard —</option>
              {collabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
            </select>
          </Field>
          {ownerLabel && (
            <div style={{ padding: '8px 12px', background: 'var(--bg-info)', borderRadius: 8, fontSize: '0.82rem', color: 'var(--text-info)' }}>
              ✓ {ownerLabel.prenom} {ownerLabel.nom} sera propriétaire principal
            </div>
          )}
          <Field label="Co-propriétaires du projet">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: 8, border: '1.5px solid var(--lavender)', borderRadius: 8, maxHeight: 180, overflowY: 'auto' }}>
              {collabs.filter(c => c.id !== form.responsable_id).map(c => {
                const sel = (form.co_proprietaires_ids || []).includes(c.id);
                return (
                  <button type="button" key={c.id} onClick={() => toggleCoOwner(c.id)}
                          style={{ padding: '3px 8px', borderRadius: 12, border: 'none', cursor: 'pointer',
                                   fontSize: '0.72rem', fontWeight: 700,
                                   background: sel ? 'var(--pink)' : 'var(--offwhite)',
                                   color: sel ? 'white' : 'var(--navy)' }}>
                    {sel && '✓ '}{c.prenom} {c.nom}
                  </button>
                );
              })}
            </div>
          </Field>
        </>)}

        {step === 'scoping' && (<>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Date début">
              <input type="date" value={form.date_debut} onChange={e => setForm({ ...form, date_debut: e.target.value })} />
            </Field>
            <Field label="Date fin">
              <input type="date" value={form.date_fin} onChange={e => setForm({ ...form, date_fin: e.target.value })} />
            </Field>
          </div>
          {!isInterne && (<>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="TJM facturé (€)">
                <input type="number" value={form.tjm} onChange={e => setForm({ ...form, tjm: e.target.value })} placeholder="Ex: 650" />
              </Field>
              <Field label="Budget vendu (€)">
                <input type="number" value={form.budget_vendu} onChange={e => setForm({ ...form, budget_vendu: e.target.value })} />
              </Field>
              <Field label="Facturation">
                <select value={form.methode_facturation} onChange={e => setForm({ ...form, methode_facturation: e.target.value })}>
                  <option value="regie">Régie</option>
                  <option value="forfait">Forfait</option>
                  <option value="success_fee">Success fee</option>
                </select>
              </Field>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <Field label="Enveloppe jours-hommes">
                <input type="number" step="0.5" value={form.enveloppe_jours_hommes} onChange={e => setForm({ ...form, enveloppe_jours_hommes: e.target.value })} placeholder="Ex: 42" />
              </Field>
              <Field label="Frais (€)">
                <input type="number" value={form.frais} onChange={e => setForm({ ...form, frais: e.target.value })} placeholder="0" />
              </Field>
              <Field label="ID externe (Napta…)">
                <input value={form.id_externe} onChange={e => setForm({ ...form, id_externe: e.target.value })} placeholder="ID mapping" />
              </Field>
            </div>
          </>)}
          <Field label={isInterne ? 'Descriptif *' : 'Description'}>
            <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={isInterne ? 6 : 3} placeholder={isInterne ? 'Objectif du projet interne, périmètre, livrables attendus…' : 'Contexte, périmètre, livrables attendus…'} />
          </Field>
          {!isInterne && (
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)', fontStyle: 'italic' }}>
              Les postes attendus et le staffing initial se gèrent dans la fiche projet après création.
            </div>
          )}
        </>)}
      </div>

      {error && <div style={{ color: 'var(--text-danger)', fontSize: '0.82rem', marginTop: 10 }}>⚠️ {error}</div>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between', marginTop: 18, alignItems: 'center' }}>
        <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Annuler</button>
        <div style={{ display: 'flex', gap: 8 }}>
          {stepIdx > 0 && <button className="btn btn-ghost" onClick={prev} disabled={saving}>← Précédent</button>}
          {!isLast
            ? <button className="btn btn-primary" onClick={next} disabled={saving}>Suivant →</button>
            : <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Création…' : '💾 Créer le projet'}</button>}
        </div>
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
  const [tab, setTab] = useState('proprietaires');
  const [owners, setOwners] = useState(null);
  const [newOwnerId, setNewOwnerId] = useState('');
  const [assignments, setAssignments] = useState(null);
  const [postes, setPostes] = useState(null);

  const load = () => {
    api.listProprietaires(projet.id).then(setOwners).catch(() => setOwners([]));
    api.getAssignments({ mission_id: projet.id }).then(setAssignments).catch(() => setAssignments([]));
    api.listPostes(projet.id).then(setPostes).catch(() => setPostes([]));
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

      {/* Onglets */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, background: 'var(--offwhite)', padding: 4, borderRadius: 8 }}>
        <TabBtn active={tab === 'proprietaires'} onClick={() => setTab('proprietaires')}>
          👥 Propriétaires {owners?.length > 0 && `(${owners.length})`}
        </TabBtn>
        <TabBtn active={tab === 'staffing'} onClick={() => setTab('staffing')}>
          🎯 Staffing {assignments?.length > 0 && `(${assignments.length})`}
        </TabBtn>
        <TabBtn active={tab === 'postes'} onClick={() => setTab('postes')}>
          💼 Postes {postes?.length > 0 && `(${postes.length})`}
        </TabBtn>
      </div>

      {tab === 'postes' && (
        <PostesSection projet={projet} postes={postes} onReload={() => { load(); onChanged(); }} showToast={showToast} />
      )}

      {tab === 'staffing' && (
        <AssignmentsSection
          projet={projet}
          assignments={assignments}
          collabs={collabs}
          onReload={() => { load(); onChanged(); }}
          showToast={showToast}
        />
      )}

      {tab === 'proprietaires' && <>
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
      </>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}

function TabBtn({ active, children, onClick }) {
  return (
    <button onClick={onClick} style={{
      flex: 1, padding: '8px 12px', borderRadius: 6, border: 'none',
      background: active ? 'var(--pink)' : 'transparent',
      color: active ? 'white' : 'var(--muted)',
      fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
    }}>{children}</button>
  );
}

function AssignmentsSection({ projet, assignments, collabs, onReload, showToast }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    collaborateur_id: '', date_debut: '', date_fin: '',
    taux_staffing: 100, jours_par_semaine: 5, tjm: '', cjm: '', role: '',
  });
  const [saving, setSaving] = useState(false);

  const create = async () => {
    if (!form.collaborateur_id || !form.date_debut) {
      return showToast('⚠️ Collab + date début requis');
    }
    setSaving(true);
    try {
      const dto = {
        mission_id: projet.id,
        collaborateur_id: form.collaborateur_id,
        date_debut: form.date_debut,
        date_fin: form.date_fin || null,
        taux_staffing: Number(form.taux_staffing),
        jours_par_semaine: Number(form.jours_par_semaine),
        tjm: form.tjm === '' ? null : Number(form.tjm),
        cjm: form.cjm === '' ? null : Number(form.cjm),
        role: form.role || null,
        statut: 'actif',
      };
      await api.createAssignment(dto);
      setShowForm(false);
      setForm({ collaborateur_id: '', date_debut: '', date_fin: '', taux_staffing: 100, jours_par_semaine: 5, tjm: '', cjm: '', role: '' });
      onReload();
      showToast('Staffing ajouté');
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
    finally { setSaving(false); }
  };

  const remove = async (id) => {
    try { await api.deleteAssignment(id); onReload(); showToast('Staffing supprimé'); }
    catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h4 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--navy)' }}>🎯 Assignments staffing</h4>
        <button className="btn btn-primary btn-sm" onClick={() => setShowForm(s => !s)}>
          {showForm ? '× Annuler' : '+ Ajouter'}
        </button>
      </div>

      {showForm && (
        <div style={{ background: 'var(--bg-highlight)', padding: 12, borderRadius: 10, marginBottom: 12, border: '1.5px solid var(--border-highlight)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <Field label="Collaborateur *">
              <select value={form.collaborateur_id} onChange={e => {
                const c = collabs.find(x => x.id === e.target.value);
                setForm({ ...form, collaborateur_id: e.target.value, cjm: c?.cjm_defaut ?? form.cjm });
              }}>
                <option value="">—</option>
                {collabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
              </select>
            </Field>
            <Field label="Rôle">
              <input value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} placeholder="Dev, PM..." />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 10 }}>
            <Field label="Date début *">
              <input type="date" value={form.date_debut} onChange={e => setForm({ ...form, date_debut: e.target.value })} />
            </Field>
            <Field label="Date fin">
              <input type="date" value={form.date_fin} onChange={e => setForm({ ...form, date_fin: e.target.value })} />
            </Field>
            <Field label="Jours/semaine">
              <input type="number" min="0" max="5" step="0.5" value={form.jours_par_semaine} onChange={e => setForm({ ...form, jours_par_semaine: e.target.value })} />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <Field label="Taux (%)">
              <input type="number" min="0" max="100" value={form.taux_staffing} onChange={e => setForm({ ...form, taux_staffing: e.target.value })} />
            </Field>
            <Field label="TJM facturé (€)">
              <input type="number" min="0" max="5000" value={form.tjm} onChange={e => setForm({ ...form, tjm: e.target.value })} placeholder={projet.tjm || ''} />
            </Field>
            <Field label="CJM appliqué (€)">
              <input type="number" min="0" max="5000" value={form.cjm} onChange={e => setForm({ ...form, cjm: e.target.value })} placeholder="auto = défaut collab" />
            </Field>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn btn-primary btn-sm" onClick={create} disabled={saving}>{saving ? '...' : '💾 Créer le staffing'}</button>
          </div>
        </div>
      )}

      {assignments === null ? <div style={{ color: 'var(--muted)' }}>Chargement...</div> : assignments.length === 0 ? (
        <div style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic', padding: 8 }}>Aucun staffing. Ajoute le premier collab affecté.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {assignments.map(a => <AssignmentCard key={a.id} a={a} onRemove={() => remove(a.id)} />)}
        </div>
      )}
    </div>
  );
}

function PostesSection({ projet, postes, onReload, showToast }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ nom_poste: '', metier: '', nb_jours: '', nb_personnes: 1, date_debut: '', date_fin: '', taux_demande: 100 });
  const [saving, setSaving] = useState(false);

  const create = async () => {
    if (!form.nom_poste.trim()) return showToast('⚠️ Nom poste requis');
    setSaving(true);
    try {
      const dto = { ...form };
      if (!dto.date_debut) delete dto.date_debut;
      if (!dto.date_fin) delete dto.date_fin;
      await api.addPoste(projet.id, dto);
      setShowForm(false);
      setForm({ nom_poste: '', metier: '', nb_jours: '', nb_personnes: 1, date_debut: '', date_fin: '', taux_demande: 100 });
      onReload();
      showToast('Poste créé');
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
    finally { setSaving(false); }
  };

  const remove = async (id) => {
    try { await api.removePoste(projet.id, id); onReload(); showToast('Poste supprimé'); }
    catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <h4 style={{ margin: 0, fontSize: '0.9rem', color: 'var(--navy)' }}>💼 Postes à pourvoir</h4>
        <button className="btn btn-primary btn-sm" onClick={() => setShowForm(s => !s)}>
          {showForm ? '× Annuler' : '+ Ajouter un poste'}
        </button>
      </div>

      {showForm && (
        <div style={{ background: 'var(--bg-highlight)', padding: 12, borderRadius: 10, marginBottom: 12, border: '1.5px solid var(--border-highlight)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <Field label="Nom du poste *">
              <input value={form.nom_poste} onChange={e => setForm({ ...form, nom_poste: e.target.value })} placeholder="Dev backend senior" />
            </Field>
            <Field label="Métier">
              <input value={form.metier} onChange={e => setForm({ ...form, metier: e.target.value })} placeholder="Développement, PM, Design..." />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <Field label="Jours-hommes">
              <input type="number" step="0.5" value={form.nb_jours} onChange={e => setForm({ ...form, nb_jours: e.target.value })} placeholder="40" />
            </Field>
            <Field label="Nb personnes">
              <input type="number" min="1" value={form.nb_personnes} onChange={e => setForm({ ...form, nb_personnes: Number(e.target.value) })} />
            </Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="Date début">
              <input type="date" value={form.date_debut} onChange={e => setForm({ ...form, date_debut: e.target.value })} />
            </Field>
            <Field label="Date fin">
              <input type="date" value={form.date_fin} onChange={e => setForm({ ...form, date_fin: e.target.value })} />
            </Field>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn btn-primary btn-sm" onClick={create} disabled={saving}>{saving ? '...' : '💾 Créer le poste'}</button>
          </div>
        </div>
      )}

      {postes === null ? <div style={{ color: 'var(--muted)' }}>Chargement...</div>
       : postes.length === 0 ? (
        <div style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic', padding: 8 }}>Aucun poste défini. Ajoute les rôles à staffer pour ce projet.</div>
       ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {postes.map(p => (
            <div key={p.id} style={{ padding: 10, background: 'var(--offwhite)', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.9rem' }}>
                  {p.nom_poste}
                  {p.metier && <span style={{ fontWeight: 400, color: 'var(--muted)' }}> · {p.metier}</span>}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                  {p.nb_personnes} pers. · {p.nb_jours ? `${Number(p.nb_jours)}j-h` : 'enveloppe non renseignée'}
                  {p.date_debut && ` · ${p.date_debut} → ${p.date_fin || '…'}`}
                </div>
              </div>
              <Badge type={p.statut === 'a_pourvoir' ? 'orange' : p.statut === 'pourvu' ? 'green' : 'navy'}>
                {p.statut === 'a_pourvoir' ? '⏳ À pourvoir' : p.statut === 'pourvu' ? '✓ Pourvu' : p.statut}
              </Badge>
              <button className="btn btn-sm" onClick={() => remove(p.id)} style={{ color: 'var(--text-danger)' }}>×</button>
            </div>
          ))}
        </div>
       )}
    </div>
  );
}

function AssignmentCard({ a, onRemove }) {
  const collab = a.collaborateurs;
  const cjmEffectif = a.cjm != null ? Number(a.cjm) : (collab?.cjm_defaut != null ? Number(collab.cjm_defaut) : null);
  const tjm = a.tjm != null ? Number(a.tjm) : null;
  const marge = (tjm != null && cjmEffectif != null) ? tjm - cjmEffectif : null;
  return (
    <div style={{ padding: 10, background: 'var(--offwhite)', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
      {collab && <Avatar prenom={collab.prenom} nom={collab.nom} photoUrl={collab.photo_url} size={32} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)' }}>
          {collab ? `${collab.prenom} ${collab.nom}` : 'Inconnu'}
          {a.role && <span style={{ fontWeight: 400, color: 'var(--muted)' }}> · {a.role}</span>}
        </div>
        <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
          {a.date_debut} → {a.date_fin || '…'}
          {' · '}{Number(a.jours_par_semaine)}j/sem · {Number(a.taux_staffing)}%
        </div>
      </div>
      <div style={{ textAlign: 'right', fontSize: '0.78rem', minWidth: 100 }}>
        {tjm != null && <div><span style={{ color: 'var(--muted)' }}>TJM</span> <strong>{tjm}€</strong></div>}
        {cjmEffectif != null && <div><span style={{ color: 'var(--muted)' }}>CJM</span> <strong>{cjmEffectif}€</strong>{a.cjm == null && ' (déf.)'}</div>}
        {marge != null && <div style={{ color: marge >= 0 ? 'var(--text-success)' : 'var(--text-danger)', fontWeight: 700 }}>
          Marge {marge >= 0 ? '+' : ''}{marge}€
        </div>}
      </div>
      <button className="btn btn-sm" onClick={onRemove} style={{ color: 'var(--text-danger)' }}>×</button>
    </div>
  );
}
