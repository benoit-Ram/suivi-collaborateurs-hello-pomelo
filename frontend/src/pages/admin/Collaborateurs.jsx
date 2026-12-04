import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../../services/DataContext';
import { useAuth } from '../../services/AuthContext';
import { api } from '../../services/api';
import { Avatar, PageHeader, Modal, ConfirmModal, FadeIn, Skeleton, fmtDate, anciennete } from '../../components/UI';

const SUPER_ADMIN_EMAIL = 'benoit@hello-pomelo.com';

export default function Collaborateurs() {
  const { collabs, settings, showToast, getManagerName, reload } = useData();
  const { isSuperAdmin, reloadCollabs } = useAuth();
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('nom');
  const [sortAsc, setSortAsc] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [businessUnits, setBusinessUnits] = useState([]);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const buFilter = searchParams.get('bu') || '';

  useEffect(() => { api.listBusinessUnits().then(setBusinessUnits).catch(() => setBusinessUnits([])); }, []);
  const buById = useMemo(() => Object.fromEntries((businessUnits||[]).map(b => [b.id, b])), [businessUnits]);
  const buFilterNom = buFilter ? (buById[buFilter]?.nom) : null;
  const clearBuFilter = () => { const sp = new URLSearchParams(searchParams); sp.delete('bu'); setSearchParams(sp, { replace: true }); };

  // Auto-open edit modal from URL param
  useEffect(() => {
    const editId = searchParams.get('edit');
    if (editId && collabs.length) {
      const c = collabs.find(x => x.id === editId);
      if (c) { setEditing(c.id); setForm({ ...c, manager_id: c.manager_id||'' }); setModalOpen(true); }
    }
  }, [searchParams, collabs]);

  const sort = (key) => { if (sortKey === key) setSortAsc(!sortAsc); else { setSortKey(key); setSortAsc(true); } };
  const sortIcon = (key) => sortKey === key ? (sortAsc ? ' ▲' : ' ▼') : ' ↕';

  let list = collabs
    .filter(c => !buFilter || c.bu_id === buFilter)
    .filter(c => !search || (c.prenom+' '+c.nom+' '+c.poste+' '+(c.email||'')).toLowerCase().includes(search.toLowerCase()));
  list = [...list].sort((a, b) => {
    let va, vb;
    if (sortKey === 'nom') { va = (a.nom||'').toLowerCase(); vb = (b.nom||'').toLowerCase(); }
    else if (sortKey === 'poste') { va = (a.poste||''); vb = (b.poste||''); }
    else if (sortKey === 'bu') { va = (buById[a.bu_id]?.nom || 'zzz').toLowerCase(); vb = (buById[b.bu_id]?.nom || 'zzz').toLowerCase(); }
    else if (sortKey === 'manager') { va = a.manager_id ? getManagerName(a.manager_id) : 'zzz'; vb = b.manager_id ? getManagerName(b.manager_id) : 'zzz'; }
    else if (sortKey === 'dateEntree') { va = a.date_entree||'9999'; vb = b.date_entree||'9999'; }
    return (va < vb ? -1 : va > vb ? 1 : 0) * (sortAsc ? 1 : -1);
  });

  const openAdd = () => { setEditing(null); setForm({ prenom:'',nom:'',poste:'',email:'',telephone:'',date_entree:'',bureau:'',bu_id:'',contrat:'',type_poste:'',manager_id:'',cjm_defaut:'' }); setModalOpen(true); };
  const openEdit = (c) => { setEditing(c.id); setForm({ ...c, manager_id: c.manager_id||'' }); setModalOpen(true); };

  const save = async () => {
    if (!form.prenom || !form.nom || !form.poste) { showToast('Prénom, nom et poste obligatoires'); return; }
    const row = { prenom:form.prenom, nom:form.nom, poste:form.poste, email:form.email||null, telephone:form.telephone||null, date_entree:form.date_entree||null, bureau:form.bureau||null, bu_id:form.bu_id||null, contrat:form.contrat||null, type_poste:form.type_poste||null, manager_id:form.manager_id||null, cjm_defaut: form.cjm_defaut === '' || form.cjm_defaut == null ? null : Number(form.cjm_defaut) };
    const openedFromProfile = !!(editing && searchParams.get('edit'));
    try {
      if (editing) await api.updateCollaborateur(editing, row);
      else await api.createCollaborateur(row);
      await reload(); setModalOpen(false); showToast('Enregistré !');
      if (openedFromProfile) navigate(-1);
    } catch(e) { showToast('Erreur: '+e.message); }
  };

  const [confirmDel, setConfirmDel] = useState(null);
  const [reassignTo, setReassignTo] = useState('');
  const managedBy = confirmDel ? collabs.filter(c => c.manager_id === confirmDel) : [];

  // Anciens collabs (archivés lors de la suppression)
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState(null);
  useEffect(() => {
    if (!showArchived || archived !== null) return;
    api.getArchivedCollaborateurs().then(setArchived).catch(() => setArchived([]));
  }, [showArchived, archived]);
  const refreshArchived = () => { setArchived(null); if (showArchived) api.getArchivedCollaborateurs().then(setArchived).catch(() => setArchived([])); };

  const del = async () => {
    if (!confirmDel) return;
    // Reassign managed people first
    if (managedBy.length > 0) {
      for (const m of managedBy) {
        try { await api.updateCollaborateur(m.id, { manager_id: reassignTo || null }); } catch(e) { showToast(`Erreur réassignation ${m.prenom}: ${e.message}`); }
      }
    }
    try { await api.deleteCollaborateur(confirmDel); await reload(); refreshArchived(); showToast('Supprimé (archivé)'); } catch(e) { showToast('Erreur: '+e.message); }
    setConfirmDel(null); setReassignTo('');
  };

  return (
    <div>
      <PageHeader title="Collaborateurs" subtitle="Gérer les membres de l'équipe" />
      {buFilter && <div style={{ marginBottom: 10, padding: '6px 12px', background: 'var(--bg-info)', color: 'var(--text-info)', borderRadius: 8, fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        🔎 Filtré sur BU : {buFilterNom || buFilter}
        <button type="button" onClick={clearBuFilter} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700, fontSize: '0.9rem', padding: 0 }} title="Retirer le filtre">✕</button>
      </div>}
      <div style={{ display:'flex', justifyContent:'space-between', gap:10, marginBottom:16, flexWrap:'wrap' }}>
        <input type="text" placeholder="🔍 Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ flex:1, maxWidth:400, border:'1.5px solid var(--lavender)', borderRadius:10, padding:'10px 16px', fontFamily:'inherit', fontSize:'0.9rem', outline:'none', background:'var(--offwhite)', color:'var(--navy)' }} />
        <button className="btn btn-primary" onClick={openAdd}>+ Ajouter</button>
      </div>
      <div className="card" style={{ overflow:'auto', maxHeight:'calc(100vh - 240px)' }}>
        <table style={{ minWidth: 820 }}>
          <thead style={{ position:'sticky', top:0, zIndex:3, background:'var(--white)', boxShadow:'0 1px 0 var(--lavender)' }}><tr>
            <th style={{cursor:'pointer',background:'var(--white)', position:'sticky', left:0, zIndex:2, boxShadow:'1px 0 0 var(--lavender)'}} onClick={()=>sort('nom')}>Collaborateur{sortIcon('nom')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('poste')}>Poste{sortIcon('poste')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('bu')}>BU{sortIcon('bu')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('manager')}>Manager{sortIcon('manager')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('dateEntree')}>Entrée{sortIcon('dateEntree')}</th>
            {isSuperAdmin && <th style={{textAlign:'center',background:'var(--white)'}} title="Admin · Missions">Accès</th>}
            <th style={{background:'var(--white)'}}>Actions</th>
          </tr></thead>
          <tbody>{list.map(c => {
            const isSA = (c.email||'').toLowerCase() === SUPER_ADMIN_EMAIL;
            const isAdm = c.is_admin === true;
            const hasMissions = c.missions_access === true;
            const toggle = async (field, next, label) => {
              try {
                await api.updateCollaborateur(c.id, { [field]: next });
                await reload();
                if (field === 'is_admin') await reloadCollabs();
                showToast(`${label} ${next ? 'activé' : 'désactivé'} pour ${c.prenom}`);
              } catch(e) { showToast('Erreur: '+e.message); }
            };
            const posteVide = !c.poste || /^à définir$/i.test(c.poste.trim());
            return <tr key={c.id} onClick={()=>navigate(`/admin/collaborateurs/${c.id}`)} style={{cursor:'pointer'}}>
              <td style={{position:'sticky', left:0, background:'var(--white)', boxShadow:'1px 0 0 var(--lavender)', zIndex:1}}>
                <div style={{display:'flex',alignItems:'center',gap:10}}>
                  <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={32} />
                  <div><div style={{fontWeight:700}}>{c.prenom} {c.nom}</div><div style={{fontSize:'0.72rem',color:'var(--muted)'}}>{c.email}</div></div>
                </div>
              </td>
              <td>
                {posteVide
                  ? <button
                      onClick={(e)=>{e.stopPropagation(); openEdit(c);}}
                      title="Cliquez pour renseigner le poste"
                      style={{border:'none',background:'var(--bg-warning)',color:'var(--text-warning)',padding:'4px 10px',borderRadius:6,fontSize:'0.72rem',fontWeight:700,cursor:'pointer',fontFamily:'inherit'}}>
                      ⚠ Poste à renseigner
                    </button>
                  : c.poste}
              </td>
              <td>{buById[c.bu_id]?.nom || <span style={{color:'var(--muted)'}}>—</span>}</td>
              <td>{c.manager_id ? getManagerName(c.manager_id) : <span style={{color:'var(--muted)'}}>—</span>}</td>
              <td>
                <div style={{fontSize:'0.82rem'}}>{fmtDate(c.date_entree)}</div>
                {c.date_entree && <div style={{fontSize:'0.68rem',color:'var(--muted)'}}>{anciennete(c.date_entree)}</div>}
              </td>
              {isSuperAdmin && <td style={{textAlign:'center'}} onClick={e=>e.stopPropagation()}>
                <AccessPopover
                  isSA={isSA}
                  isAdm={isAdm}
                  hasMissions={hasMissions}
                  onToggle={toggle}
                />
              </td>}
              <td onClick={e=>e.stopPropagation()}><div style={{display:'flex',gap:6}}>
                <button className="btn btn-ghost btn-sm" aria-label="Modifier" onClick={()=>openEdit(c)}>✏️</button>
                <button className="btn btn-danger btn-sm" aria-label="Supprimer" onClick={()=>setConfirmDel(c.id)}>🗑️</button>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {/* Anciens collaborateurs (archivés lors de leur suppression) */}
      <div style={{ marginTop: 20 }}>
        <button
          onClick={() => setShowArchived(s => !s)}
          className="btn btn-ghost btn-sm"
          style={{ fontSize: '0.78rem' }}
        >
          {showArchived ? '▾' : '▸'} Anciens collaborateurs {archived && archived.length > 0 ? `(${archived.length})` : ''}
        </button>
        {showArchived && (
          <div className="card" style={{ marginTop: 8, overflow: 'auto', maxHeight: 420 }}>
            {archived === null ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: '0.86rem' }}>Chargement…</div>
            ) : archived.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: '0.86rem', fontStyle: 'italic' }}>
                Aucun collaborateur n'a été archivé (= aucune suppression enregistrée depuis le déploiement de l'archive).
              </div>
            ) : (
              <table style={{ minWidth: 820 }}>
                <thead style={{ position: 'sticky', top: 0, background: 'var(--white)', zIndex: 2, boxShadow: '0 1px 0 var(--lavender)' }}>
                  <tr>
                    <th>Collaborateur</th>
                    <th>Poste</th>
                    <th>BU</th>
                    <th>Manager</th>
                    <th>Entrée → sortie</th>
                    <th>Archivé le</th>
                    <th>Par</th>
                  </tr>
                </thead>
                <tbody>
                  {archived.map(a => (
                    <tr key={a.archive_id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <Avatar prenom={a.prenom} nom={a.nom} photoUrl={a.photo_url} size={28} />
                          <div>
                            <div style={{ fontWeight: 700 }}>{a.prenom} {a.nom}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>{a.email || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td>{a.poste || '—'}</td>
                      <td>{a.bu_nom || <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                      <td>{a.manager_nom || <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                      <td style={{ fontSize: '0.82rem' }}>
                        {fmtDate(a.date_entree) || '—'}
                        {a.date_sortie ? ` → ${fmtDate(a.date_sortie)}` : ''}
                      </td>
                      <td style={{ fontSize: '0.82rem' }}>{fmtDate(String(a.archived_at).slice(0, 10))}</td>
                      <td style={{ fontSize: '0.82rem' }}>{a.archived_by_nom || <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      <Modal open={modalOpen} onClose={()=>setModalOpen(false)} title={editing ? 'Modifier' : 'Ajouter'}>
        <div className="form-grid">
          {[['prenom','Prénom *'],['nom','Nom *'],['poste','Poste *'],['email','Email'],['telephone','Tél'],['date_entree','Date entrée','date']].map(([k,l,t])=>(
            <div className="form-field" key={k}><label>{l}</label><input type={t||'text'} value={form[k]||''} onChange={e=>setForm({...form,[k]:e.target.value})} /></div>
          ))}
          <div className="form-field"><label>Bureau</label>
            <select value={form.bureau||''} onChange={e=>setForm({...form,bureau:e.target.value})}>
              <option value="">— Choisir —</option>
              {(settings.bureaux||[]).map(v=><option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="form-field"><label>Contrat</label>
            <select value={form.contrat||''} onChange={e=>setForm({...form,contrat:e.target.value})}>
              <option value="">— Choisir —</option>
              {(settings.contrats||[]).map(v=><option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="form-field"><label>Type de poste</label>
            <select value={form.type_poste||''} onChange={e=>setForm({...form,type_poste:e.target.value})}>
              <option value="">— Choisir —</option>
              {(settings.typePostes||[]).map(v=><option key={v} value={v}>{v}</option>)}
            </select>
          </div>
          <div className="form-field full"><label>Business Unit</label>
            <select value={form.bu_id||''} onChange={e=>setForm({...form,bu_id:e.target.value})}>
              <option value="">— Aucune —</option>
              {businessUnits.map(b=><option key={b.id} value={b.id}>{b.nom}</option>)}
            </select>
            <div style={{fontSize:'0.72rem',color:'var(--muted)',marginTop:4}}>Rattachement unique. Les BU se gèrent dans Paramètres.</div>
          </div>
          <div className="form-field full"><label>Manager</label>
            <select value={form.manager_id||''} onChange={e=>setForm({...form,manager_id:e.target.value})}>
              <option value="">— Aucun —</option>
              {collabs.filter(c=>c.id!==editing).map(c=><option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
            </select>
          </div>
          <div className="form-field">
            <label>CJM défaut (€/jour)</label>
            <input
              type="number"
              min="0"
              max="5000"
              step="10"
              placeholder="Ex: 450"
              value={form.cjm_defaut ?? ''}
              onChange={e => setForm({...form, cjm_defaut: e.target.value})}
            />
            <div style={{fontSize:'0.72rem',color:'var(--muted)',marginTop:4}}>Coût journalier moyen. Overridable sur chaque mission.</div>
          </div>
        </div>
        <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:8}}>
          <button className="btn btn-ghost" onClick={()=>setModalOpen(false)}>Annuler</button>
          <button className="btn btn-primary" onClick={save}>Enregistrer</button>
        </div>
      </Modal>
      {confirmDel && <Modal open={true} onClose={()=>{setConfirmDel(null);setReassignTo('');}}>
        <div style={{textAlign:'center',marginBottom:16}}>
          <div style={{fontSize:'2rem',marginBottom:8}}>⚠️</div>
          <div style={{fontSize:'0.95rem',fontWeight:700,color:'var(--navy)'}}>Supprimer ce collaborateur ?</div>
          <div style={{fontSize:'0.82rem',color:'var(--muted)',marginTop:4}}>Cette action est irréversible.</div>
        </div>
        {managedBy.length > 0 && <div style={{background:'var(--bg-warning)',borderRadius:10,padding:'12px 16px',marginBottom:16,borderLeft:'4px solid var(--border-warning)'}}>
          <div style={{fontSize:'0.82rem',fontWeight:700,color:'var(--text-warning)',marginBottom:8}}>Ce collaborateur manage {managedBy.length} personne{managedBy.length>1?"s":""} :</div>
          <div style={{fontSize:'0.82rem',color:'var(--text-warning)',marginBottom:10}}>{managedBy.map(m=>`${m.prenom} ${m.nom}`).join(', ')}</div>
          <div className="form-field"><label>Nouveau manager pour ces personnes</label>
            <select value={reassignTo} onChange={e=>setReassignTo(e.target.value)} style={{width:'100%'}}>
              <option value="">— Aucun manager —</option>
              {collabs.filter(c=>c.id!==confirmDel).map(c=><option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
            </select>
          </div>
        </div>}
        <div style={{display:'flex',gap:10,justifyContent:'center'}}>
          <button className="btn btn-ghost" onClick={()=>{setConfirmDel(null);setReassignTo('');}}>Annuler</button>
          <button className="btn btn-danger" onClick={del}>Confirmer la suppression</button>
        </div>
      </Modal>}
    </div>
  );
}

/**
 * Pastille Accès + popover compact qui regroupe les 3 toggles (Admin, Missions, Objectifs).
 * Évite d'exploser la table avec 3 colonnes de switches.
 */
function AccessPopover({ isSA, isAdm, hasMissions, onToggle }) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const count = (isAdm?1:0) + (hasMissions?1:0);
  const Row = ({ label, on, field, locked }) => (
    <label style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,padding:'8px 10px',borderRadius:8,cursor:locked?'not-allowed':'pointer',background: on ? 'var(--bg-info)' : 'transparent'}}>
      <span style={{fontSize:'0.82rem',fontWeight:600,color:'var(--navy)'}}>{label}</span>
      <span style={{position:'relative',display:'inline-block',width:38,height:20,opacity:locked?0.5:1}}>
        <input type="checkbox" checked={on} disabled={locked} onChange={()=>{ if(!locked) onToggle(field, !on, label); }} style={{opacity:0,width:0,height:0}} />
        <span style={{position:'absolute',inset:0,borderRadius:10,background:on?'var(--green)':'var(--lavender)',transition:'background 0.2s'}} />
        <span style={{position:'absolute',top:2,left:on?20:2,width:16,height:16,borderRadius:8,background:'var(--white)',boxShadow:'0 1px 3px rgba(0,0,0,0.2)',transition:'left 0.2s'}} />
      </span>
    </label>
  );
  return (
    <div ref={ref} style={{position:'relative',display:'inline-block'}}>
      <button
        onClick={() => setOpen(!open)}
        style={{
          padding:'4px 10px', borderRadius:16, border:'1.5px solid var(--lavender)', background: count>0 ? 'var(--bg-info)' : 'var(--white)',
          color: count>0 ? 'var(--navy)' : 'var(--muted)', fontSize:'0.72rem', fontWeight:700, cursor:'pointer', fontFamily:'inherit'
        }}
        title="Modifier les accès"
      >
        {count === 0 ? 'Aucun' : `${count} activé${count>1?'s':''}`} ▾
      </button>
      {open && (
        <div style={{position:'absolute',top:'calc(100% + 6px)',right:0,width:220,background:'var(--white)',border:'1.5px solid var(--lavender)',borderRadius:12,boxShadow:'var(--shadow-lg, 0 12px 32px rgba(5,5,109,0.18))',padding:8,zIndex:20}}>
          <Row label="Admin" on={isAdm} field="is_admin" locked={isSA} />
          <Row label="Missions" on={hasMissions} field="missions_access" />
          {isSA && <div style={{fontSize:'0.68rem',color:'var(--muted)',padding:'4px 10px',fontStyle:'italic'}}>🔒 Super Admin — rôle verrouillé</div>}
        </div>
      )}
    </div>
  );
}
