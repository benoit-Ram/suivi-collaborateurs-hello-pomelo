import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../../services/DataContext';
import { useAuth } from '../../services/AuthContext';
import { api } from '../../services/api';
import { Avatar, PageHeader, Modal, ConfirmModal, FadeIn, Skeleton, fmtDate } from '../../components/UI';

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
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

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

  let list = collabs.filter(c => !search || (c.prenom+' '+c.nom+' '+c.poste+' '+(c.email||'')).toLowerCase().includes(search.toLowerCase()));
  list = [...list].sort((a, b) => {
    let va, vb;
    if (sortKey === 'nom') { va = (a.nom||'').toLowerCase(); vb = (b.nom||'').toLowerCase(); }
    else if (sortKey === 'poste') { va = (a.poste||''); vb = (b.poste||''); }
    else if (sortKey === 'equipe') { va = (a.equipe||'zzz'); vb = (b.equipe||'zzz'); }
    else if (sortKey === 'manager') { va = a.manager_id ? getManagerName(a.manager_id) : 'zzz'; vb = b.manager_id ? getManagerName(b.manager_id) : 'zzz'; }
    else if (sortKey === 'dateEntree') { va = a.date_entree||'9999'; vb = b.date_entree||'9999'; }
    return (va < vb ? -1 : va > vb ? 1 : 0) * (sortAsc ? 1 : -1);
  });

  const openAdd = () => { setEditing(null); setForm({ prenom:'',nom:'',poste:'',email:'',telephone:'',date_entree:'',bureau:'',equipe:'',contrat:'',type_poste:'',groupe_entretien:'staffable',manager_id:'',cjm_defaut:'' }); setModalOpen(true); };
  const openEdit = (c) => { setEditing(c.id); setForm({ ...c, manager_id: c.manager_id||'' }); setModalOpen(true); };

  const save = async () => {
    if (!form.prenom || !form.nom || !form.poste) { showToast('Prénom, nom et poste obligatoires'); return; }
    const row = { prenom:form.prenom, nom:form.nom, poste:form.poste, email:form.email||null, telephone:form.telephone||null, date_entree:form.date_entree||null, bureau:form.bureau||null, equipe:form.equipe||null, contrat:form.contrat||null, type_poste:form.type_poste||null, groupe_entretien:form.groupe_entretien||null, manager_id:form.manager_id||null, cjm_defaut: form.cjm_defaut === '' || form.cjm_defaut == null ? null : Number(form.cjm_defaut) };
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

  const del = async () => {
    if (!confirmDel) return;
    // Reassign managed people first
    if (managedBy.length > 0) {
      for (const m of managedBy) {
        try { await api.updateCollaborateur(m.id, { manager_id: reassignTo || null }); } catch(e) { showToast(`Erreur réassignation ${m.prenom}: ${e.message}`); }
      }
    }
    try { await api.deleteCollaborateur(confirmDel); await reload(); showToast('Supprimé'); } catch(e) { showToast('Erreur: '+e.message); }
    setConfirmDel(null); setReassignTo('');
  };

  return (
    <div>
      <PageHeader title="Collaborateurs" subtitle="Gérer les membres de l'équipe" />
      <div style={{ display:'flex', justifyContent:'space-between', gap:10, marginBottom:16, flexWrap:'wrap' }}>
        <input type="text" placeholder="🔍 Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
          style={{ flex:1, maxWidth:400, border:'1.5px solid var(--lavender)', borderRadius:10, padding:'10px 16px', fontFamily:'inherit', fontSize:'0.9rem', outline:'none', background:'var(--offwhite)', color:'var(--navy)' }} />
        <button className="btn btn-primary" onClick={openAdd}>+ Ajouter</button>
      </div>
      <div className="card" style={{ overflow:'auto', maxHeight:'calc(100vh - 240px)' }}>
        <table>
          <thead style={{ position:'sticky', top:0, zIndex:2, background:'var(--white)', boxShadow:'0 1px 0 var(--lavender)' }}><tr>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('nom')}>Collaborateur{sortIcon('nom')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('poste')}>Poste{sortIcon('poste')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('equipe')}>Équipe{sortIcon('equipe')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('manager')}>Manager{sortIcon('manager')}</th>
            <th style={{cursor:'pointer',background:'var(--white)'}} onClick={()=>sort('dateEntree')}>Entrée{sortIcon('dateEntree')}</th>
            {isSuperAdmin && <th style={{textAlign:'center',background:'var(--white)'}}>Admin</th>}
            {isSuperAdmin && <th style={{textAlign:'center',background:'var(--white)'}}>Missions <span style={{background:'#FDE68A',color:'#92400E',fontSize:'0.5rem',fontWeight:800,padding:'0px 3px',borderRadius:3}}>bêta</span></th>}
            {isSuperAdmin && <th style={{textAlign:'center',background:'var(--white)'}} title="Active l'onglet Objectifs dans le portail collab.">Objectifs</th>}
            {isSuperAdmin && <th style={{textAlign:'center',background:'var(--white)'}} title="Active l'onglet Entretien RH dans le portail collab.">Entretiens</th>}
            {isSuperAdmin && <th style={{textAlign:'center',background:'var(--white)'}} title="Staffable = questions staffables. Désactivé = support.">Staffable</th>}
            <th style={{background:'var(--white)'}}>Actions</th>
          </tr></thead>
          <tbody>{list.map(c => {
            const isSA = (c.email||'').toLowerCase() === SUPER_ADMIN_EMAIL;
            const isAdm = c.is_admin === true;
            const hasMissions = c.missions_access === true;
            const hasObjectifs = c.objectifs_access === true; // opt-in
            const hasEntretiens = c.entretiens_access === true; // opt-in
            const isStaffable = c.groupe_entretien === 'staffable';
            const toggleStyle = (disabled) => ({position:'relative',display:'inline-block',width:40,height:22,cursor:disabled?'not-allowed':'pointer'});
            const trackStyle = (on) => ({position:'absolute',inset:0,borderRadius:11,background:on?'var(--green)':'var(--lavender)',transition:'background 0.2s'});
            const thumbStyle = (on) => ({position:'absolute',top:2,left:on?20:2,width:18,height:18,borderRadius:9,background:'var(--white)',boxShadow:'0 1px 3px rgba(0,0,0,0.2)',transition:'left 0.2s'});
            return <tr key={c.id}>
              <td><div style={{display:'flex',alignItems:'center',gap:10}}>
                <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={32} />
                <div><div style={{fontWeight:700}}>{c.prenom} {c.nom}</div><div style={{fontSize:'0.72rem',color:'var(--muted)'}}>{c.email}</div></div>
              </div></td>
              <td>{c.poste}</td>
              <td>{c.equipe || '—'}</td>
              <td>{c.manager_id ? getManagerName(c.manager_id) : '—'}</td>
              <td>{fmtDate(c.date_entree)}</td>
              {isSuperAdmin && <td style={{textAlign:'center'}}>
                {isSA ? <span style={{fontSize:'0.6rem',color:'var(--muted)'}} title="Super Admin — non modifiable">🔒</span> :
                <label style={toggleStyle(false)}>
                  <input type="checkbox" checked={isAdm} onChange={async()=>{
                    try {
                      await api.updateCollaborateur(c.id, { is_admin: !isAdm });
                      await reload(); await reloadCollabs();
                      showToast(!isAdm ? `${c.prenom} est admin` : `${c.prenom} n'est plus admin`);
                    } catch(e) { showToast('Erreur: '+e.message); }
                  }} style={{opacity:0,width:0,height:0}} />
                  <span style={trackStyle(isAdm)} /><span style={thumbStyle(isAdm)} />
                </label>}
              </td>}
              {isSuperAdmin && <td style={{textAlign:'center'}}>
                <label style={toggleStyle(false)}>
                  <input type="checkbox" checked={hasMissions} onChange={async()=>{
                    try {
                      await api.updateCollaborateur(c.id, { missions_access: !hasMissions });
                      await reload();
                      showToast(!hasMissions ? `Missions activé pour ${c.prenom}` : `Missions désactivé pour ${c.prenom}`);
                    } catch(e) { showToast('Erreur: '+e.message); }
                  }} style={{opacity:0,width:0,height:0}} />
                  <span style={trackStyle(hasMissions)} /><span style={thumbStyle(hasMissions)} />
                </label>
              </td>}
              {isSuperAdmin && <td style={{textAlign:'center'}}>
                <label style={toggleStyle(false)} title={hasObjectifs ? 'Onglet Objectifs visible' : 'Onglet Objectifs caché'}>
                  <input type="checkbox" checked={hasObjectifs} onChange={async()=>{
                    try {
                      await api.updateCollaborateur(c.id, { objectifs_access: !hasObjectifs });
                      await reload();
                      showToast(!hasObjectifs ? `Objectifs activé pour ${c.prenom}` : `Objectifs désactivé pour ${c.prenom}`);
                    } catch(e) { showToast('Erreur: '+e.message); }
                  }} style={{opacity:0,width:0,height:0}} />
                  <span style={trackStyle(hasObjectifs)} /><span style={thumbStyle(hasObjectifs)} />
                </label>
              </td>}
              {isSuperAdmin && <td style={{textAlign:'center'}}>
                <label style={toggleStyle(false)} title={hasEntretiens ? 'Onglet Entretien RH visible' : 'Onglet Entretien RH caché'}>
                  <input type="checkbox" checked={hasEntretiens} onChange={async()=>{
                    try {
                      await api.updateCollaborateur(c.id, { entretiens_access: !hasEntretiens });
                      await reload();
                      showToast(!hasEntretiens ? `Entretiens activé pour ${c.prenom}` : `Entretiens désactivé pour ${c.prenom}`);
                    } catch(e) { showToast('Erreur: '+e.message); }
                  }} style={{opacity:0,width:0,height:0}} />
                  <span style={trackStyle(hasEntretiens)} /><span style={thumbStyle(hasEntretiens)} />
                </label>
              </td>}
              {isSuperAdmin && <td style={{textAlign:'center'}}>
                <label style={toggleStyle(false)} title={isStaffable ? 'Staffable — questions staffables' : 'Support — questions support'}>
                  <input type="checkbox" checked={isStaffable} onChange={async()=>{
                    try {
                      const next = isStaffable ? 'support' : 'staffable';
                      await api.updateCollaborateur(c.id, { groupe_entretien: next });
                      await reload();
                      showToast(`${c.prenom} : ${next === 'staffable' ? 'staffable ✓' : 'support'}`);
                    } catch(e) { showToast('Erreur: '+e.message); }
                  }} style={{opacity:0,width:0,height:0}} />
                  <span style={trackStyle(isStaffable)} /><span style={thumbStyle(isStaffable)} />
                </label>
              </td>}
              <td><div style={{display:'flex',gap:6}}>
                <button className="btn btn-ghost btn-sm" onClick={()=>navigate(`/admin/collaborateurs/${c.id}`)}>Voir</button>
                <button className="btn btn-ghost btn-sm" aria-label="Modifier" onClick={()=>openEdit(c)}>✏️</button>
                <button className="btn btn-danger btn-sm" aria-label="Supprimer" onClick={()=>setConfirmDel(c.id)}>🗑️</button>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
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
          <div className="form-field"><label>Staffable</label>
            <label style={{display:'flex',alignItems:'center',gap:8,padding:'8px 0',cursor:'pointer',fontSize:'0.85rem',color:'var(--navy)'}} title="Coché = staffable (questions staffables). Décoché = support.">
              <input type="checkbox" checked={form.groupe_entretien==='staffable'} onChange={e=>setForm({...form,groupe_entretien:e.target.checked?'staffable':'support'})} style={{accentColor:'var(--pink)',width:18,height:18}} />
              <span style={{fontSize:'0.78rem',color:'var(--muted)'}}>{form.groupe_entretien==='staffable' ? 'Staffable — reçoit les questions staffables' : 'Support — reçoit les questions support'}</span>
            </label>
          </div>
          <div className="form-field full"><label>Équipe(s)</label>
            <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
              {(settings.equipes||[]).map(eq=>{
                const selected = (form.equipe||'').split(',').map(s=>s.trim()).filter(Boolean);
                const checked = selected.includes(eq);
                return <label key={eq} style={{display:'flex',alignItems:'center',gap:6,padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',cursor:'pointer',fontSize:'0.82rem',background:checked?'var(--bg-accent)':'var(--white)'}}>
                  <input type="checkbox" checked={checked} onChange={()=>{
                    const next = checked ? selected.filter(s=>s!==eq) : [...selected,eq];
                    setForm({...form, equipe: next.join(',')});
                  }} style={{accentColor:'var(--pink)',width:16,height:16}} />
                  {eq}
                </label>;
              })}
            </div>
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
