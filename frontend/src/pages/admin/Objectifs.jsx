import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '../../services/DataContext';
import { api } from '../../services/api';
import { PageHeader, Badge, ProgressBar, EmptyState, Modal, fmtDate, STATUS_LABELS, STATUS_COLORS } from '../../components/UI';

export default function Objectifs() {
  const { collabs, settings, showToast, reload } = useData();
  const navigate = useNavigate();
  const [tab, setTab] = useState('individuel');
  const [selectedCollab, setSelectedCollab] = useState('');
  const [objModal, setObjModal] = useState(false);
  const [editingObj, setEditingObj] = useState(null);
  const [objCollabId, setObjCollabId] = useState('');
  const [objForm, setObjForm] = useState({});
  const [teamObjBu, setTeamObjBu] = useState('');
  const [newTeamObj, setNewTeamObj] = useState({ titre:'', date_debut:'', date_fin:'' });
  const [businessUnits, setBusinessUnits] = useState([]);

  useEffect(() => { api.listBusinessUnits().then(setBusinessUnits).catch(() => setBusinessUnits([])); }, []);

  // Les objectifs de BU sont stockés sous la clé settings `team_objectifs_<bu_id>`.
  // Historique : auparavant indexés par nom d'équipe (texte libre). Depuis la fusion
  // BU/équipe, la clé utilise l'id uuid de la BU.
  const teamObjs = teamObjBu ? (settings['team_objectifs_'+teamObjBu]||[]).map(o =>
    typeof o === 'string' ? { titre:o, dateDebut:'', dateFin:'', progression:0 } : o
  ) : [];

  const addTeamObj = async () => {
    if (!newTeamObj.titre.trim()) { showToast('Titre obligatoire'); return; }
    const list = [...teamObjs, { titre:newTeamObj.titre.trim(), dateDebut:newTeamObj.date_debut, dateFin:newTeamObj.date_fin, progression:0 }];
    await api.upsertSetting('team_objectifs_'+teamObjBu, list);
    setNewTeamObj({ titre:'', date_debut:'', date_fin:'' });
    await reload();
    showToast('Objectif de BU ajouté !');
  };

  const removeTeamObj = async (index) => {
    const list = [...teamObjs]; list.splice(index,1);
    await api.upsertSetting('team_objectifs_'+teamObjBu, list);
    await reload();
    showToast('Supprimé');
  };

  const editTeamObjProg = async (index, prog) => {
    const list = [...teamObjs]; list[index] = { ...list[index], progression: parseInt(prog)||0 };
    await api.upsertSetting('team_objectifs_'+teamObjBu, list);
    await reload();
  };

  return (
    <div>
      <PageHeader title="Objectifs" subtitle="Objectifs individuels et par BU" />

      <div style={{ display:'flex', gap:6, marginBottom:24, background:'var(--offwhite)', padding:6, borderRadius:12, maxWidth:400 }}>
        {[['individuel','👤 Individuels'],['bu','👥 Par BU']].map(([k,l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ flex:1, padding:'10px 16px', borderRadius:10, border:'none', fontFamily:'inherit', fontSize:'0.82rem', fontWeight:700, cursor:'pointer', background: tab===k?'var(--pink)':'transparent', color: tab===k?'white':'var(--muted)', border: tab===k?'none':'1.5px solid var(--lavender)', boxShadow: tab===k?'0 4px 14px rgba(255,50,133,0.3)':'none' }}>{l}</button>
        ))}
      </div>

      {tab === 'individuel' && <div>
        <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap',marginBottom:16}}>
          <select value={selectedCollab} onChange={e => setSelectedCollab(e.target.value)} style={{ border:'1.5px solid var(--lavender)', borderRadius:10, padding:'10px 14px', fontFamily:'inherit', fontSize:'0.9rem', minWidth:280 }}>
            <option value="">— Tous les collaborateurs —</option>
            {collabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom} — {c.poste}</option>)}
          </select>
          <div style={{fontSize:'0.78rem',color:'var(--muted)'}}>
            Le tableau liste tous les collaborateurs avec leurs objectifs. Statut et progression sont éditables en ligne.
          </div>
        </div>

        <div className="card" style={{padding:0,overflowX:'auto'}}>
          <table style={{width:'100%',borderCollapse:'separate',borderSpacing:0,fontSize:'0.82rem',minWidth:860}}>
            <thead>
              <tr style={{background:'var(--grey-50)'}}>
                <th style={{padding:'10px 12px',textAlign:'left',borderBottom:'2px solid var(--grey-100)',minWidth:180}}>Collaborateur</th>
                <th style={{padding:'10px 12px',textAlign:'left',borderBottom:'2px solid var(--grey-100)'}}>Objectif</th>
                <th style={{padding:'10px 12px',textAlign:'left',borderBottom:'2px solid var(--grey-100)',minWidth:130}}>Statut</th>
                <th style={{padding:'10px 12px',textAlign:'left',borderBottom:'2px solid var(--grey-100)',minWidth:180}}>Progression</th>
                <th style={{padding:'10px 12px',textAlign:'left',borderBottom:'2px solid var(--grey-100)',minWidth:150}}>Dates</th>
                <th style={{padding:'10px 12px',textAlign:'right',borderBottom:'2px solid var(--grey-100)',minWidth:110}}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(selectedCollab ? [collabs.find(c => c.id === selectedCollab)].filter(Boolean) : collabs).map(c => {
                const objs = c.objectifs || [];
                const nRows = Math.max(objs.length, 1);
                return (
                  <React.Fragment key={c.id}>
                    {objs.length === 0 ? (
                      <tr style={{borderTop:'1px solid var(--grey-100)'}}>
                        <td style={{padding:'10px 12px',verticalAlign:'top'}}>
                          <div style={{fontWeight:700,color:'var(--blue)',cursor:'pointer'}} onClick={()=>navigate(`/admin/collaborateurs/${c.id}`)}>{c.prenom} {c.nom}</div>
                          <div style={{fontSize:'0.7rem',color:'var(--muted)'}}>{c.poste || '—'}</div>
                        </td>
                        <td colSpan={4} style={{padding:'10px 12px',color:'var(--muted)',fontStyle:'italic'}}>Aucun objectif</td>
                        <td style={{padding:'10px 12px',textAlign:'right'}}>
                          <button className="btn btn-primary btn-sm" onClick={()=>{setObjCollabId(c.id);setEditingObj(null);setObjForm({titre:'',description:'',date_debut:'',date_fin:'',statut:'en-cours',progression:0,recurrence:''});setObjModal(true);}}>+ Objectif</button>
                        </td>
                      </tr>
                    ) : objs.map((o, idx) => (
                      <tr key={o.id} style={{borderTop: idx === 0 ? '1px solid var(--grey-100)' : '1px solid var(--grey-50)'}}>
                        {idx === 0 && (
                          <td rowSpan={nRows} style={{padding:'10px 12px',verticalAlign:'top',borderRight:'1px solid var(--grey-100)'}}>
                            <div style={{fontWeight:700,color:'var(--blue)',cursor:'pointer'}} onClick={()=>navigate(`/admin/collaborateurs/${c.id}`)}>{c.prenom} {c.nom}</div>
                            <div style={{fontSize:'0.7rem',color:'var(--muted)',marginBottom:6}}>{c.poste || '—'}</div>
                            <button className="btn btn-primary btn-sm" style={{fontSize:'0.7rem',padding:'4px 8px'}} onClick={()=>{setObjCollabId(c.id);setEditingObj(null);setObjForm({titre:'',description:'',date_debut:'',date_fin:'',statut:'en-cours',progression:0,recurrence:''});setObjModal(true);}}>+ Objectif</button>
                          </td>
                        )}
                        <td style={{padding:'8px 12px'}}>
                          <div style={{fontWeight:600,color:'var(--navy)'}}>{o.titre}</div>
                          {o.recurrence && <Badge type="blue">🔄 {o.recurrence}</Badge>}
                        </td>
                        <td style={{padding:'8px 12px'}}>
                          <select
                            value={o.statut}
                            onChange={async e => {
                              const nextStatut = e.target.value;
                              const nextProg = nextStatut === 'atteint' ? 100 : (o.progression || 0);
                              const changes = [{champ:'Statut',avant:STATUS_LABELS[o.statut],apres:STATUS_LABELS[nextStatut]}];
                              if (nextStatut === 'atteint' && (o.progression||0) !== 100) changes.push({champ:'Progression',avant:(o.progression||0)+'%',apres:'100%'});
                              const hist = [...(o.historique||[]), {date:new Date().toISOString().split('T')[0],auteur:'Admin',changes}];
                              try { await api.updateObjectif(o.id, {statut:nextStatut, progression:nextProg, historique:hist}); await reload(); showToast('Statut mis à jour'); } catch(err){ showToast('Erreur: '+err.message); }
                            }}
                            style={{padding:'4px 8px',border:'1px solid var(--lavender)',borderRadius:6,fontSize:'0.78rem',fontFamily:'inherit'}}>
                            {Object.entries(STATUS_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
                          </select>
                        </td>
                        <td style={{padding:'8px 12px',minWidth:160}}>
                          <div style={{display:'flex',alignItems:'center',gap:8}}>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={o.statut==='atteint' ? 100 : (o.progression||0)}
                              onChange={async e => {
                                const v = Math.max(0, Math.min(100, parseInt(e.target.value)||0));
                                if (v === (o.progression||0)) return;
                                const changes = [{champ:'Progression',avant:(o.progression||0)+'%',apres:v+'%'}];
                                const hist = [...(o.historique||[]), {date:new Date().toISOString().split('T')[0],auteur:'Admin',changes}];
                                try { await api.updateObjectif(o.id, {progression:v, historique:hist}); await reload(); } catch(err){ showToast('Erreur: '+err.message); }
                              }}
                              disabled={o.statut==='atteint'}
                              style={{width:58,padding:'4px 6px',border:'1px solid var(--lavender)',borderRadius:6,fontSize:'0.78rem',textAlign:'right',fontFamily:'inherit'}}
                            />
                            <span style={{fontSize:'0.72rem',color:'var(--muted)'}}>%</span>
                            <div style={{flex:1,minWidth:60}}>
                              <ProgressBar value={o.statut==='atteint'?100:(o.progression||0)} />
                            </div>
                          </div>
                        </td>
                        <td style={{padding:'8px 12px',fontSize:'0.72rem',color:'var(--muted)'}}>
                          {fmtDate(o.date_debut)} → {fmtDate(o.date_fin)}
                        </td>
                        <td style={{padding:'8px 12px',textAlign:'right'}}>
                          <button className="btn btn-ghost btn-sm" style={{padding:'4px 8px'}} aria-label="Modifier" onClick={()=>{setObjCollabId(c.id);setEditingObj(o.id);setObjForm({titre:o.titre,description:o.description||'',date_debut:o.date_debut||'',date_fin:o.date_fin||'',statut:o.statut,progression:o.progression||0,recurrence:o.recurrence||''});setObjModal(true);}}>✏️</button>
                          <button className="btn btn-danger btn-sm" style={{padding:'4px 8px',marginLeft:4}} aria-label="Supprimer" onClick={async()=>{if(!window.confirm('Supprimer ?'))return;try{await api.deleteObjectif(o.id);await reload();showToast('Supprimé');}catch(err){showToast('Erreur: '+err.message);}}}>🗑️</button>
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <Modal open={objModal} onClose={()=>setObjModal(false)} title={editingObj?'Modifier l\'objectif':'Nouvel objectif'}>
          <div className="form-grid">
            <div className="form-field full"><label>Titre *</label><input value={objForm.titre||''} onChange={e=>setObjForm({...objForm,titre:e.target.value})} /></div>
            <div className="form-field full"><label>Description</label><textarea value={objForm.description||''} onChange={e=>setObjForm({...objForm,description:e.target.value})} /></div>
            <div className="form-field"><label>Début</label><input type="date" value={objForm.date_debut||''} onChange={e=>setObjForm({...objForm,date_debut:e.target.value})} /></div>
            <div className="form-field"><label>Fin</label><input type="date" value={objForm.date_fin||''} onChange={e=>setObjForm({...objForm,date_fin:e.target.value})} /></div>
            <div className="form-field"><label>Statut</label><select value={objForm.statut||'en-cours'} onChange={e=>setObjForm({...objForm,statut:e.target.value})}>{Object.entries(STATUS_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
            <div className="form-field"><label>Progression ({objForm.progression||0}%)</label><input type="range" min="0" max="100" value={objForm.progression||0} onChange={e=>setObjForm({...objForm,progression:e.target.value})} style={{accentColor:'var(--pink)'}} /></div>
            <div className="form-field full"><label>Récurrence</label><select value={objForm.recurrence||''} onChange={e=>setObjForm({...objForm,recurrence:e.target.value})}><option value="">Aucune</option><option value="hebdo">Hebdomadaire</option><option value="mensuel">Mensuel</option></select></div>
          </div>
          <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:8}}>
            <button className="btn btn-ghost" onClick={()=>setObjModal(false)}>Annuler</button>
            <button className="btn btn-primary" onClick={async()=>{
              if (!objForm.titre) { showToast('Titre obligatoire'); return; }
              const prog = objForm.statut==='atteint'?100:parseInt(objForm.progression)||0;
              const row = {collaborateur_id:objCollabId,titre:objForm.titre,description:objForm.description||null,date_debut:objForm.date_debut||null,date_fin:objForm.date_fin||null,statut:objForm.statut,progression:prog,recurrence:objForm.recurrence||null};
              try {
                if (editingObj) {
                  const c2 = collabs.find(x=>x.id===objCollabId);
                  const existing = (c2?.objectifs||[]).find(o=>o.id===editingObj);
                  const changes = [];
                  if (existing) {
                    if (existing.titre!==objForm.titre) changes.push({champ:'Titre',avant:existing.titre,apres:objForm.titre});
                    if (existing.statut!==objForm.statut) changes.push({champ:'Statut',avant:STATUS_LABELS[existing.statut],apres:STATUS_LABELS[objForm.statut]});
                    if ((existing.progression||0)!==prog) changes.push({champ:'Progression',avant:(existing.progression||0)+'%',apres:prog+'%'});
                  }
                  if (changes.length) row.historique = [...(existing?.historique||[]),{date:new Date().toISOString().split('T')[0],auteur:'Admin',changes}];
                  await api.updateObjectif(editingObj, row);
                } else {
                  row.historique = [{date:new Date().toISOString().split('T')[0],auteur:'Admin',changes:[{champ:'Création',avant:'',apres:objForm.titre}]}];
                  await api.createObjectif(row);
                }
                await reload(); setObjModal(false); showToast('Objectif enregistré !');
              } catch(e) { showToast('Erreur: '+e.message); }
            }}>Enregistrer</button>
          </div>
        </Modal>
      </div>}

      {tab === 'bu' && <div>
        <div style={{ marginBottom:16 }}>
          <select value={teamObjBu} onChange={e => setTeamObjBu(e.target.value)}
            style={{ border:'1.5px solid var(--lavender)', borderRadius:10, padding:'10px 14px', fontFamily:'inherit', fontSize:'0.9rem', minWidth:250 }}>
            <option value="">— Choisir une BU —</option>
            {businessUnits.map(b => <option key={b.id} value={b.id}>{b.nom}</option>)}
          </select>
        </div>

        {!teamObjBu ? (
          <div className="card" style={{overflowX:'auto'}}>
            <table><thead><tr><th>Business Unit</th><th>Objectifs</th></tr></thead>
            <tbody>{businessUnits.map(bu => {
              const n = (settings['team_objectifs_'+bu.id]||[]).length;
              return <tr key={bu.id}><td style={{fontWeight:700}}>{bu.nom}</td><td>{n} objectif{n>1?'s':''}</td></tr>;
            })}</tbody></table>
          </div>
        ) : <>
          {teamObjs.length === 0 && <p style={{ color:'var(--muted)', fontSize:'0.85rem', fontStyle:'italic', marginBottom:12 }}>Aucun objectif pour cette BU.</p>}
          {teamObjs.map((o, i) => (
            <div key={i} className="card" style={{ marginBottom:8, padding:14, borderLeft:'4px solid var(--blue)' }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:6 }}>
                <span style={{ fontWeight:700, color:'var(--navy)', flex:1 }}>{o.titre}</span>
                <Badge type="blue">BU</Badge>
                <button className="btn btn-danger btn-sm" style={{padding:'4px 8px'}} onClick={() => removeTeamObj(i)}>✕</button>
              </div>
              <div style={{marginBottom:6}}>
                <div style={{display:'flex',justifyContent:'space-between',fontSize:'0.7rem',fontWeight:700,color:'var(--muted)',marginBottom:4}}><span>Progression</span><span>{o.progression||0}%</span></div>
                <input type="range" min="0" max="100" value={o.progression||0} onChange={e => editTeamObjProg(i, e.target.value)} style={{width:'100%',accentColor:'var(--blue)'}} />
              </div>
              {(o.dateDebut || o.dateFin) && <div style={{ fontSize:'0.72rem', color:'var(--muted)' }}>📅 {fmtDate(o.dateDebut)} → {fmtDate(o.dateFin)}</div>}
            </div>
          ))}
          <div className="card" style={{marginTop:12}}>
            <div className="form-grid">
              <div className="form-field"><label>Titre</label><input value={newTeamObj.titre} onChange={e => setNewTeamObj({...newTeamObj, titre:e.target.value})} placeholder="Objectif de BU..." /></div>
              <div className="form-field"><label>Début</label><input type="date" value={newTeamObj.date_debut} onChange={e => setNewTeamObj({...newTeamObj, date_debut:e.target.value})} /></div>
              <div className="form-field"><label>Fin</label><input type="date" value={newTeamObj.date_fin} onChange={e => setNewTeamObj({...newTeamObj, date_fin:e.target.value})} /></div>
            </div>
            <div style={{display:'flex',justifyContent:'flex-end',marginTop:8}}><button className="btn btn-primary btn-sm" onClick={addTeamObj}>+ Ajouter</button></div>
          </div>
        </>}
      </div>}
    </div>
  );
}
