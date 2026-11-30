import React, { useState, useEffect, useMemo } from 'react';
import { useData } from '../../services/DataContext';
import { useAuth } from '../../services/AuthContext';
import { api } from '../../services/api';
import { PageHeader, Badge, Avatar, Modal, fmtDate, DEFAULT_ABSENCE_TYPES } from '../../components/UI';
import { generateGuideAdmin, generateGuideCollab } from '../../components/GuidePDF';

const DEFAULT_MISSION_ROLES = [
  { label: 'Directeur Projet', tjm: 900 },
  { label: 'Product Manager', tjm: 700 },
  { label: 'Product Owner', tjm: 650 },
  { label: 'Proxi Product Owner', tjm: 600 },
  { label: 'Lead Designer', tjm: 800 },
  { label: 'Designer (UX/UI)', tjm: 650 },
  { label: 'Tech Lead', tjm: 900 },
  { label: 'Team Lead', tjm: 800 },
  { label: 'Développeur', tjm: 600 },
  { label: 'Ingénieur QA', tjm: 700 },
  { label: 'Lead Devops', tjm: 900 },
  { label: 'Ingénieur Devops', tjm: 700 },
  { label: 'Architecte cloud', tjm: 900 },
  { label: 'Chef de projet ERP', tjm: 900 },
  { label: 'Consultant fonctionnel', tjm: 800 },
  { label: 'Développeur intégrateur', tjm: 900 },
];

const SETTINGS_KEYS = [
  { key: 'equipes', label: 'Équipes', placeholder: 'Nouvelle équipe...' },
  { key: 'bureaux', label: 'Bureaux', placeholder: 'Nouveau bureau...' },
  { key: 'contrats', label: 'Types de contrat', placeholder: 'Nouveau type...' },
  { key: 'typePostes', label: 'Types de poste', placeholder: 'Ex : Senior, Lead...' },
  { key: 'mission_categories', label: 'Catégories de mission', placeholder: 'Ex : Web, Mobile, TMA...' },
  { key: 'competences_list', label: 'Compétences', placeholder: 'Ex : React, Node.js, DevOps...' },
];

export default function Settings() {
  const { settings, collabs, showToast, reload } = useData();
  const [newVals, setNewVals] = useState({});
  const [newFerm, setNewFerm] = useState({ label:'', debut:'', fin:'' });
  const [renameModal, setRenameModal] = useState(null); // { key, oldVal }
  const [renameVal, setRenameVal] = useState('');

  const addItem = async (key) => {
    try {
      const val = (newVals[key]||'').trim();
      if (!val) return;
      const list = [...(settings[key]||[])];
      if (list.includes(val)) { showToast('Déjà dans la liste.'); return; }
      list.push(val);
      await api.upsertSetting(key, list);
      setNewVals({...newVals, [key]:''});
      await reload();
      showToast(`"${val}" ajouté !`);
    } catch(e) { showToast('Erreur : ' + e.message); }
  };

  const removeItem = async (key, val) => {
    try {
      const fieldMap = { equipes:'equipe', bureaux:'bureau', contrats:'contrat', typePostes:'type_poste' };
      const field = fieldMap[key];
      if (field && collabs.some(c => (c[field]||'').split(',').map(s=>s.trim()).includes(val))) {
        showToast('Impossible : utilisé par un collaborateur.');
        return;
      }
      const list = (settings[key]||[]).filter(v => v !== val);
      await api.upsertSetting(key, list);
      await reload();
      showToast(`"${val}" supprimé.`);
    } catch(e) { showToast('Erreur : ' + e.message); }
  };

  const openRename = (key, oldVal) => { setRenameModal({ key, oldVal }); setRenameVal(oldVal); };
  const renameItem = async () => {
    try {
      if (!renameModal) return;
      const { key, oldVal } = renameModal;
      const newVal = renameVal;
      if (!newVal || !newVal.trim() || newVal.trim() === oldVal) { setRenameModal(null); return; }
      if ((settings[key]||[]).includes(newVal.trim())) { showToast('Cette valeur existe déjà.'); return; }
      const list = (settings[key]||[]).map(v => v === oldVal ? newVal.trim() : v);
      await api.upsertSetting(key, list);
      const fieldMap = { equipes:'equipe', bureaux:'bureau', contrats:'contrat', typePostes:'type_poste' };
      const field = fieldMap[key];
      if (field) {
        const toUpdate = collabs.filter(c => (c[field]||'').includes(oldVal));
        for (const c of toUpdate) {
          const newFieldVal = key === 'equipes' ? (c[field]||'').split(',').map(s=>s.trim()===oldVal?newVal.trim():s.trim()).join(',') : newVal.trim();
          await api.updateCollaborateur(c.id, { [field]: newFieldVal });
        }
      }
      await reload();
      showToast(`Renommé en "${newVal.trim()}"`);
      setRenameModal(null);
    } catch(e) { showToast('Erreur : ' + e.message); }
  };

  const isUsed = (key, val) => {
    const fieldMap = { equipes:'equipe', bureaux:'bureau', contrats:'contrat', typePostes:'type_poste' };
    const field = fieldMap[key];
    return field && collabs.some(c => (c[field]||'').split(',').map(s=>s.trim()).includes(val));
  };

  // Périodes de fermeture
  const fermetures = settings['periodes_fermeture'] || [];
  const addFermeture = async () => {
    try {
      if (!newFerm.label || !newFerm.debut || !newFerm.fin) { showToast('Remplissez tous les champs.'); return; }
      const list = [...fermetures, { label:newFerm.label, debut:newFerm.debut, fin:newFerm.fin }];
      await api.upsertSetting('periodes_fermeture', list);
      setNewFerm({ label:'', debut:'', fin:'' });
      await reload();
      showToast('Période ajoutée !');
    } catch(e) { showToast('Erreur : ' + e.message); }
  };
  const removeFermeture = async (i) => {
    try {
      const list = [...fermetures]; list.splice(i,1);
      await api.upsertSetting('periodes_fermeture', list);
      await reload();
      showToast('Période supprimée.');
    } catch(e) { showToast('Erreur : ' + e.message); }
  };

  return (
    <div>
      <PageHeader title="Paramètres" subtitle="Listes de référence et configuration" />

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))', gap:20, marginBottom:24 }}>
        {SETTINGS_KEYS.map(({ key, label, placeholder }) => (
          <div key={key} className="card">
            <div className="section-title" style={{ marginTop:0 }}>{label}</div>
            {(settings[key]||[]).map(v => (
              <div key={v} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'9px 12px', border:'1.5px solid var(--lavender)', borderRadius:10, marginBottom:8 }}>
                <span style={{ fontWeight:600, color:'var(--navy)' }}>{v}</span>
                <div style={{ display:'flex', gap:4 }}>
                  <button className="btn btn-ghost btn-sm" style={{padding:'4px 8px'}} onClick={() => openRename(key, v)} aria-label="Renommer">✏️</button>
                  {isUsed(key, v) ? <span title="Utilisé" style={{color:'var(--muted)',fontSize:'0.72rem',padding:'4px 8px',cursor:'help'}}>🔒</span>
                    : <button className="btn btn-danger btn-sm" style={{padding:'4px 8px'}} onClick={() => removeItem(key, v)}>✕</button>}
                </div>
              </div>
            ))}
            <div style={{ display:'flex', gap:8, marginTop:8 }}>
              <input value={newVals[key]||''} onChange={e => setNewVals({...newVals,[key]:e.target.value})} onKeyDown={e => {if(e.key==='Enter')addItem(key)}} placeholder={placeholder}
                style={{ flex:1, border:'1.5px solid var(--lavender)', borderRadius:10, padding:'9px 12px', fontFamily:'inherit', fontSize:'0.9rem', outline:'none' }} />
              <button className="btn btn-primary btn-sm" onClick={() => addItem(key)}>+</button>
            </div>
          </div>
        ))}
      </div>

      {/* Types d'absence */}
      {/* Rôles missions */}
      <MissionRolesEditor roles={settings['mission_roles']||DEFAULT_MISSION_ROLES} onSave={async(list)=>{try{await api.upsertSetting('mission_roles',list);await reload();showToast('Rôles missions mis à jour !');}catch(e){showToast('Erreur: '+e.message);}}} />

      <AbsenceTypesEditor types={settings['absence_types']||DEFAULT_ABSENCE_TYPES} onSave={async(list)=>{try{await api.upsertSetting('absence_types',list);await reload();showToast('Types d\'absence mis à jour !');}catch(e){showToast('Erreur: '+e.message);}}} />

      {/* Questions */}
      <div className="section-title" title="Les modifications s'appliqueront aux entretiens du mois prochain">Questions de l'entretien RH mensuel</div>
      <div style={{background:'var(--bg-warning)',borderRadius:10,padding:'10px 14px',marginBottom:16,fontSize:'0.82rem',color:'var(--text-warning)',fontWeight:600,borderLeft:'4px solid var(--border-warning)'}}>⚠️ Les modifications s'appliqueront aux entretiens du <strong>mois prochain</strong> uniquement. Les entretiens déjà créés ne sont pas impactés.</div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))', gap:20, marginBottom:24 }}>
        {['questions_manager','questions_collab'].map(key => <QuestionEditor key={key} settingsKey={key} label={key==='questions_manager'?'👔 Manager':'👤 Collaborateur'} questions={settings[key]||[]} onSave={async(list)=>{await api.upsertSetting(key,list);await reload();showToast('Questions mises à jour !');}} />)}
      </div>

      {/* Périodes de fermeture */}
      <div className="section-title">Périodes de fermeture entreprise</div>
      <div className="card" style={{marginBottom:24}}>
        {fermetures.map((f,i) => (
          <div key={i} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'9px 12px', border:'1.5px solid var(--lavender)', borderRadius:10, marginBottom:8 }}>
            <span style={{ fontWeight:600, color:'var(--navy)' }}>{f.label} — {fmtDate(f.debut)} → {fmtDate(f.fin)}</span>
            <button className="btn btn-danger btn-sm" style={{padding:'4px 8px'}} onClick={() => removeFermeture(i)}>✕</button>
          </div>
        ))}
        {!fermetures.length && <p style={{color:'var(--muted)',fontSize:'0.85rem',fontStyle:'italic',marginBottom:12}}>Aucune période définie.</p>}
        <div className="form-grid" style={{marginTop:8}}>
          <div className="form-field"><label>Libellé</label><input value={newFerm.label} onChange={e=>setNewFerm({...newFerm,label:e.target.value})} placeholder="Ex: Fermeture Noël" /></div>
          <div className="form-field"><label>Du</label><input type="date" value={newFerm.debut} onChange={e=>setNewFerm({...newFerm,debut:e.target.value})} /></div>
          <div className="form-field"><label>Au</label><input type="date" value={newFerm.fin} onChange={e=>setNewFerm({...newFerm,fin:e.target.value})} /></div>
        </div>
        <div style={{display:'flex',justifyContent:'flex-end',marginTop:8}}><button className="btn btn-primary btn-sm" onClick={addFermeture}>+ Ajouter</button></div>
      </div>

      {/* Report de congés */}
      <div className="section-title">Report de conges</div>
      <div className="card" style={{marginBottom:24}}>
        <p style={{color:'var(--muted)',fontSize:'0.82rem',marginBottom:12}}>Nombre maximum de jours reportables d'une annee sur l'autre (droit francais : 12 jours max).</p>
        <div className="form-grid">
          <div className="form-field">
            <label>Max jours reportables</label>
            <input type="number" min="0" value={settings.max_report_conges ?? 12} onChange={async(e)=>{try{await api.upsertSetting('max_report_conges',parseInt(e.target.value)||0);await reload();showToast('Report mis a jour');}catch(err){showToast('Erreur: '+err.message);}}} />
          </div>
        </div>
      </div>

      {/* Droits & accès — déplacés dans la liste des collaborateurs (/admin/collaborateurs) */}

      {/* Guides utilisateurs */}
      <div className="section-title">Guides utilisateurs</div>
      <div className="card" style={{marginBottom:24}}>
        <p style={{color:'var(--muted)',fontSize:'0.82rem',marginBottom:14}}>Generez les guides au format PDF pour vos equipes. Un document HTML s'ouvrira dans un nouvel onglet — utilisez <strong>Ctrl+P</strong> pour l'imprimer ou le sauvegarder en PDF.</p>
        <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
          <button className="btn btn-primary" onClick={generateGuideAdmin}>📥 Guide Administrateur</button>
          <button className="btn btn-navy" onClick={generateGuideCollab}>📥 Guide Collaborateur</button>
        </div>
      </div>

      {/* Import staffing Napta */}
      <NaptaImporter showToast={showToast} />

      {/* Référentiels Phase 1 : Bureaux, Catégories, Business Units */}
      <ReferentielsAdmin showToast={showToast} collabs={collabs} />

      {/* Évaluations croisées — config + génération */}
      <EvaluationsAdmin showToast={showToast} collabs={collabs} />

      {/* RENAME MODAL */}
      <Modal open={!!renameModal} onClose={()=>setRenameModal(null)} title="Renommer">
        <div className="form-field">
          <label>Nouvelle valeur <span style={{color:'var(--red)'}}>*</span></label>
          <input autoFocus value={renameVal} onChange={e=>setRenameVal(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')renameItem();}} />
        </div>
        <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:16}}>
          <button className="btn btn-ghost" onClick={()=>setRenameModal(null)}>Annuler</button>
          <button className="btn btn-primary" onClick={renameItem} disabled={!renameVal.trim()}>💾 Renommer</button>
        </div>
      </Modal>
    </div>
  );
}

const GROUPE_LABELS = { staffable: 'Staffable', support: 'Support' };

function QuestionEditor({ settingsKey, label, questions, onSave }) {
  const normalize = (q) => typeof q==='string' ? {label:q,type:'texte',obligatoire:true} : { obligatoire: true, ...q };
  const [list, setList] = useState(questions.map(normalize));
  const [newQ, setNewQ] = useState({label:'',type:'texte',obligatoire:true});
  const [preview, setPreview] = useState(false);

  const save = () => onSave(list);
  const add = () => {
    if (!newQ.label.trim()) return;
    setList([...list, {...newQ, label:newQ.label.trim()}]);
    setNewQ({label:'',type:'texte',obligatoire:true});
  };
  const remove = (i) => { const l=[...list]; l.splice(i,1); setList(l); };
  const move = (i, dir) => {
    const l=[...list]; const ni=i+dir;
    if (ni<0||ni>=l.length) return;
    [l[i],l[ni]]=[l[ni],l[i]]; setList(l);
  };
  const edit = (i, field, val) => {
    const l=[...list]; l[i]={...l[i],[field]:val}; setList(l);
  };
  const toggleGroupe = (i, g) => {
    const l=[...list];
    const cur = Array.isArray(l[i].groupes) ? l[i].groupes : [];
    const next = cur.includes(g) ? cur.filter(x=>x!==g) : [...cur, g];
    // empty array → remove the field (shown to everyone)
    if (next.length === 0) { const { groupes, ...rest } = l[i]; l[i] = rest; }
    else l[i] = { ...l[i], groupes: next };
    setList(l);
  };

  const hasChanges = JSON.stringify(list) !== JSON.stringify(questions.map(normalize));

  return (
    <div className="card">
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <div className="section-title" style={{marginTop:0}}>{label}</div>
        <div style={{display:'flex',gap:6}}>
          <button className="btn btn-ghost btn-sm" onClick={()=>setPreview(!preview)}>{preview?'✏️ Éditer':'👁 Aperçu'}</button>
          {hasChanges && <button className="btn btn-primary btn-sm" onClick={save}>💾 Sauvegarder</button>}
        </div>
      </div>

      {preview ? (
        <div style={{background:'var(--offwhite)',borderRadius:10,padding:16,marginTop:12}}>
          <div style={{fontSize:'0.78rem',color:'var(--muted)',marginBottom:12,fontWeight:600}}>Aperçu du formulaire :</div>
          {list.map((q,i) => (
            <div key={i} style={{marginBottom:12}}>
              <label style={{fontSize:'0.75rem',fontWeight:700,color:'var(--navy)',display:'block',marginBottom:4}}>
                {q.label} {q.obligatoire && <span style={{color:'var(--pink)'}}>*</span>}
              </label>
              {q.type==='notation' ? (
                <div style={{display:'flex',gap:8}}>
                  {[1,2,3,4,5].map(n => <div key={n} style={{width:36,height:36,borderRadius:8,border:'1.5px solid var(--lavender)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:'0.85rem',fontWeight:700,color:'var(--navy)'}}>{n}</div>)}
                </div>
              ) : <div style={{background:'var(--white)',border:'1.5px solid var(--lavender)',borderRadius:8,padding:'10px 12px',fontSize:'0.85rem',color:'var(--muted)',fontStyle:'italic'}}>Réponse libre...</div>}
            </div>
          ))}
        </div>
      ) : <>
        <div style={{fontSize:'0.72rem',color:'var(--muted)',marginBottom:8}}>💡 Cochez "Staffable" ou "Support" pour n'afficher la question qu'à ce groupe. Aucune case = tous les collaborateurs.</div>
        {list.map((q,i) => {
          const groupes = Array.isArray(q.groupes) ? q.groupes : [];
          return (
          <div key={i} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 10px',border:'1.5px solid var(--lavender)',borderRadius:10,marginBottom:6,flexWrap:'wrap'}}>
            <div style={{display:'flex',flexDirection:'column',gap:2}}>
              <button className="btn btn-ghost btn-sm" style={{padding:'1px 4px',lineHeight:1}} onClick={()=>move(i,-1)} disabled={i===0}>▲</button>
              <button className="btn btn-ghost btn-sm" style={{padding:'1px 4px',lineHeight:1}} onClick={()=>move(i,1)} disabled={i===list.length-1}>▼</button>
            </div>
            <input value={q.label} onChange={e=>edit(i,'label',e.target.value)} style={{flex:1,minWidth:140,border:'none',fontFamily:'inherit',fontSize:'0.85rem',fontWeight:600,color:'var(--navy)',outline:'none',background:'transparent'}} />
            <select value={q.type||'texte'} onChange={e=>edit(i,'type',e.target.value)} style={{border:'1.5px solid var(--lavender)',borderRadius:6,padding:'4px 8px',fontSize:'0.75rem',fontFamily:'inherit'}}>
              <option value="texte">Texte</option>
              <option value="notation">Notation 1-5</option>
            </select>
            {['staffable','support'].map(g => (
              <label key={g} style={{display:'flex',alignItems:'center',gap:3,fontSize:'0.7rem',color:groupes.includes(g)?'var(--pink)':'var(--muted)',cursor:'pointer',whiteSpace:'nowrap',fontWeight:700}} title={`Afficher aux ${GROUPE_LABELS[g]}`}>
                <input type="checkbox" checked={groupes.includes(g)} onChange={()=>toggleGroupe(i,g)} style={{accentColor:'var(--pink)'}} /> {GROUPE_LABELS[g]}
              </label>
            ))}
            <label style={{display:'flex',alignItems:'center',gap:4,fontSize:'0.72rem',color:'var(--muted)',cursor:'pointer',whiteSpace:'nowrap'}} title="Question obligatoire">
              <input type="checkbox" checked={q.obligatoire!==false} onChange={e=>edit(i,'obligatoire',e.target.checked)} style={{accentColor:'var(--pink)'}} /> Req.
            </label>
            <button className="btn btn-danger btn-sm" style={{padding:'3px 6px'}} onClick={()=>remove(i)}>✕</button>
          </div>
        );})}
        <div style={{display:'flex',gap:8,marginTop:10,alignItems:'end'}}>
          <input value={newQ.label} onChange={e=>setNewQ({...newQ,label:e.target.value})} onKeyDown={e=>{if(e.key==='Enter')add();}} placeholder="Nouvelle question..."
            style={{flex:1,border:'1.5px solid var(--lavender)',borderRadius:8,padding:'8px 12px',fontFamily:'inherit',fontSize:'0.85rem',outline:'none'}} />
          <select value={newQ.type} onChange={e=>setNewQ({...newQ,type:e.target.value})} style={{border:'1.5px solid var(--lavender)',borderRadius:8,padding:'8px',fontSize:'0.82rem',fontFamily:'inherit'}}>
            <option value="texte">Texte</option>
            <option value="notation">Note 1-5</option>
          </select>
          <button className="btn btn-primary btn-sm" onClick={add}>+</button>
        </div>
      </>}
    </div>
  );
}

function AbsenceTypesEditor({ types, onSave }) {
  const [list, setList] = useState(types.map(t => typeof t === 'string' ? { key: t, label: t, decompte: false } : t));
  const [newType, setNewType] = useState({ label: '', decompte: false });
  const hasChanges = JSON.stringify(list) !== JSON.stringify(types);

  const add = () => {
    if (!newType.label.trim()) return;
    const key = newType.label.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
    if (list.some(t => t.key === key)) return;
    setList([...list, { key, label: newType.label.trim(), decompte: newType.decompte }]);
    setNewType({ label: '', decompte: false });
  };

  const remove = (i) => { const l = [...list]; l.splice(i, 1); setList(l); };
  const toggle = (i) => { const l = [...list]; l[i] = { ...l[i], decompte: !l[i].decompte }; setList(l); };
  const move = (i, dir) => { const l = [...list]; const ni = i + dir; if (ni < 0 || ni >= l.length) return; [l[i], l[ni]] = [l[ni], l[i]]; setList(l); };

  return (
    <>
      <div className="section-title">Types d'absence</div>
      <div className="card" style={{ marginBottom: 24 }}>
        <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 14 }}>
          Configurez les types d'absence disponibles. Cochez "Decompte" si le type deduit du solde de conges.
        </p>
        {list.map((t, i) => (
          <div key={t.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', border: '1.5px solid var(--lavender)', borderRadius: 10, marginBottom: 8 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="btn btn-ghost btn-sm" style={{ padding: '2px 6px', fontSize: '0.7rem' }} onClick={() => move(i, -1)}>▲</button>
              <button className="btn btn-ghost btn-sm" style={{ padding: '2px 6px', fontSize: '0.7rem' }} onClick={() => move(i, 1)}>▼</button>
            </div>
            <span style={{ flex: 1, fontWeight: 600, color: 'var(--navy)' }}>{t.label}</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', color: t.decompte ? 'var(--green)' : 'var(--muted)', fontWeight: 700, cursor: 'pointer' }}>
              <input type="checkbox" checked={t.decompte} onChange={() => toggle(i)} style={{ accentColor: 'var(--green)' }} />
              Decompte
            </label>
            <button className="btn btn-danger btn-sm" style={{ padding: '4px 8px' }} onClick={() => remove(i)}>✕</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
          <input value={newType.label} onChange={e => setNewType({ ...newType, label: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') add(); }} placeholder="Nouveau type..." style={{ flex: 1, border: '1.5px solid var(--lavender)', borderRadius: 8, padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem' }} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', color: 'var(--muted)', fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer' }}>
            <input type="checkbox" checked={newType.decompte} onChange={e => setNewType({ ...newType, decompte: e.target.checked })} style={{ accentColor: 'var(--green)' }} />
            Decompte
          </label>
          <button className="btn btn-primary btn-sm" onClick={add}>+</button>
        </div>
        {hasChanges && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}><button className="btn btn-primary btn-sm" onClick={() => onSave(list)}>💾 Sauvegarder</button></div>}
      </div>
    </>
  );
}

function MissionRolesEditor({ roles, onSave }) {
  const [list, setList] = useState(roles);
  const [newRole, setNewRole] = useState({ label: '', tjm: '' });
  const hasChanges = JSON.stringify(list) !== JSON.stringify(roles);

  const add = () => {
    if (!newRole.label.trim() || !newRole.tjm) return;
    if (list.some(r => r.label.toLowerCase() === newRole.label.trim().toLowerCase())) return;
    setList([...list, { label: newRole.label.trim(), tjm: parseInt(newRole.tjm) }]);
    setNewRole({ label: '', tjm: '' });
  };

  const remove = (i) => { const l = [...list]; l.splice(i, 1); setList(l); };
  const move = (i, dir) => { const l = [...list]; const ni = i + dir; if (ni < 0 || ni >= l.length) return; [l[i], l[ni]] = [l[ni], l[i]]; setList(l); };
  const edit = (i, field, val) => { const l = [...list]; l[i] = { ...l[i], [field]: field === 'tjm' ? parseInt(val) || 0 : val }; setList(l); };

  return (
    <>
      <div className="section-title">Roles missions & TJM indicatifs</div>
      <div className="card" style={{ marginBottom: 24 }}>
        <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 14 }}>
          Definissez les roles disponibles pour les affectations de missions, avec un TJM indicatif par defaut (modifiable par affectation).
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: '0.82rem' }}>
            <thead><tr><th style={{ textAlign: 'left', padding: '8px' }}>Role</th><th style={{ textAlign: 'right', padding: '8px', width: 100 }}>TJM</th><th style={{ width: 80 }}></th></tr></thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--lavender)' }}>
                  <td style={{ padding: '6px 8px' }}>
                    <input value={r.label} onChange={e => edit(i, 'label', e.target.value)} style={{ border: '1px solid var(--lavender)', borderRadius: 6, padding: '4px 8px', fontFamily: 'inherit', fontSize: '0.82rem', width: '100%', fontWeight: 600, color: 'var(--navy)' }} />
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'flex-end' }}>
                      <input type="number" value={r.tjm} onChange={e => edit(i, 'tjm', e.target.value)} style={{ border: '1px solid var(--lavender)', borderRadius: 6, padding: '4px 8px', fontFamily: 'inherit', fontSize: '0.82rem', width: 70, textAlign: 'right', fontWeight: 700 }} />
                      <span style={{ color: 'var(--muted)', fontSize: '0.75rem' }}>€</span>
                    </div>
                  </td>
                  <td style={{ padding: '4px' }}>
                    <div style={{ display: 'flex', gap: 2, justifyContent: 'center' }}>
                      <button className="btn btn-ghost btn-sm" style={{ padding: '2px 4px', fontSize: '0.65rem' }} onClick={() => move(i, -1)}>▲</button>
                      <button className="btn btn-ghost btn-sm" style={{ padding: '2px 4px', fontSize: '0.65rem' }} onClick={() => move(i, 1)}>▼</button>
                      <button className="btn btn-danger btn-sm" style={{ padding: '2px 4px', fontSize: '0.65rem' }} onClick={() => remove(i)}>✕</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
          <input value={newRole.label} onChange={e => setNewRole({ ...newRole, label: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') add(); }} placeholder="Nouveau role..." style={{ flex: 1, border: '1.5px solid var(--lavender)', borderRadius: 8, padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem' }} />
          <input type="number" value={newRole.tjm} onChange={e => setNewRole({ ...newRole, tjm: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') add(); }} placeholder="TJM €" style={{ width: 80, border: '1.5px solid var(--lavender)', borderRadius: 8, padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem', textAlign: 'right' }} />
          <button className="btn btn-primary btn-sm" onClick={add}>+</button>
        </div>
        {hasChanges && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}><button className="btn btn-primary btn-sm" onClick={() => onSave(list)}>💾 Sauvegarder</button></div>}
      </div>
    </>
  );
}

// ───────────────────────────────────────────────────────────
// Import staffing Napta — upload CSV + liste des imports
// ───────────────────────────────────────────────────────────
function NaptaImporter({ showToast }) {
  const { user } = useAuth();
  const [imports, setImports] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [lastResult, setLastResult] = useState(null);

  const reload = () => api.naptaListImports().then(setImports).catch(() => {});
  useEffect(() => { reload(); }, []);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast('Format attendu : .csv');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      showToast('Fichier trop lourd (>20 MB)');
      return;
    }
    setUploading(true);
    setLastResult(null);
    try {
      const text = await file.text();
      const result = await api.naptaImport(file.name, text, user?.email || null, null);
      setLastResult(result);
      showToast(`Import réussi : ${result.rows_count} lignes (${result.matched} matchées, ${result.unmatched} orphelines)`);
      await reload();
    } catch (err) {
      showToast('Erreur import : ' + (err?.message || 'inconnue'));
    } finally {
      setUploading(false);
    }
  };

  const onDelete = async (id, filename) => {
    if (!window.confirm(`Supprimer l'import "${filename}" et toutes ses lignes de staffing ?`)) return;
    try {
      await api.naptaDeleteImport(id);
      showToast('Import supprimé');
      await reload();
    } catch (e) {
      showToast('Erreur suppression : ' + e.message);
    }
  };

  return (
    <>
      <div className="section-title">Staffing Napta</div>
      <div className="card" style={{ marginBottom: 24 }}>
        <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 12 }}>
          Importez un rapport <strong>Suivi individuel du staffing</strong> depuis Napta (format CSV, mode Avancé).
          Les lignes sont rattachées aux collaborateurs par email. Un collab sans email côté app apparaîtra comme "orphelin".
        </p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
          <label className="btn btn-primary" style={{ cursor: uploading ? 'not-allowed' : 'pointer', opacity: uploading ? 0.6 : 1 }}>
            {uploading ? '⏳ Import en cours…' : '📤 Uploader un CSV Napta'}
            <input type="file" accept=".csv,text/csv" onChange={onFile} disabled={uploading} style={{ display: 'none' }} />
          </label>
          {lastResult && (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-success)', fontWeight: 600 }}>
              ✓ {lastResult.rows_count} lignes importées pour {lastResult.year}
            </div>
          )}
        </div>
        {imports.length > 0 && (
          <div>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', textTransform: 'uppercase', marginBottom: 8 }}>Historique</div>
            {imports.map(imp => (
              <div key={imp.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 12px', border: '1.5px solid var(--lavender)', borderRadius: 10, marginBottom: 6, gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, color: 'var(--navy)', fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{imp.filename}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                    Année {imp.year} · {imp.rows_count} lignes · par {imp.uploaded_by || '—'} · {fmtDate(imp.uploaded_at)}
                  </div>
                </div>
                <button className="btn btn-danger btn-sm" style={{ padding: '4px 10px' }} onClick={() => onDelete(imp.id, imp.filename)}>✕</button>
              </div>
            ))}
          </div>
        )}
        {!imports.length && <p style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic' }}>Aucun import pour l'instant.</p>}
      </div>
    </>
  );
}

// ───────────────────────────────────────────────────────────
// Config évaluations croisées : génération + BU directors + overrides
// ───────────────────────────────────────────────────────────
function EvaluationsAdmin({ showToast, collabs }) {
  const [years, setYears] = useState([]);
  const [selectedYear, setSelectedYear] = useState(2026);
  const [generating, setGenerating] = useState(false);
  const [lastGen, setLastGen] = useState(null);

  const [buDirectors, setBuDirectors] = useState([]);
  const [businessUnits, setBusinessUnits] = useState([]);
  const [newBu, setNewBu] = useState({ business_unit: '', director_id: '' });

  const [projectMgrs, setProjectMgrs] = useState([]);
  const [newPm, setNewPm] = useState({ project_name: '', manager_id: '' });

  const reloadAll = () => {
    api.naptaListBuDirectors().then(setBuDirectors).catch(() => setBuDirectors([]));
    api.naptaListBusinessUnits().then(setBusinessUnits).catch(() => setBusinessUnits([]));
    api.naptaListProjectManagers().then(setProjectMgrs).catch(() => setProjectMgrs([]));
    api.naptaGetYears().then(ys => { setYears(ys || []); if (ys?.length) setSelectedYear(ys[0]); }).catch(() => {});
  };
  useEffect(reloadAll, []);

  const onGenerate = async () => {
    if (!window.confirm(`Générer / mettre à jour les évaluations pour ${selectedYear} ?\n\nChaque couple (collab × projet) avec plus de 5 jours cumulés aura une évaluation en statut 'pending'. Les évaluations déjà complétées ne sont pas touchées.`)) return;
    setGenerating(true);
    setLastGen(null);
    try {
      const result = await api.naptaGenerateEvaluations(selectedYear);
      setLastGen(result);
      showToast(`✓ ${result.created} créées, ${result.updated} mises à jour, ${result.skipped} déjà faites`);
    } catch (e) {
      showToast('Erreur génération : ' + e.message);
    } finally {
      setGenerating(false);
    }
  };

  const onSaveBu = async () => {
    if (!newBu.business_unit || !newBu.director_id) { showToast('BU et directeur requis'); return; }
    try {
      await api.naptaUpsertBuDirector(newBu.business_unit, newBu.director_id);
      setNewBu({ business_unit: '', director_id: '' });
      await reloadAll();
      showToast('Directeur BU enregistré');
    } catch (e) { showToast('Erreur : ' + e.message); }
  };
  const onDeleteBu = async (bu) => {
    if (!window.confirm(`Supprimer le directeur pour "${bu}" ?`)) return;
    try { await api.naptaDeleteBuDirector(bu); await reloadAll(); showToast('Supprimé'); }
    catch (e) { showToast('Erreur : ' + e.message); }
  };

  const onSavePm = async () => {
    if (!newPm.project_name || !newPm.manager_id) { showToast('Projet et manager requis'); return; }
    try {
      await api.naptaUpsertProjectManager(newPm.project_name, newPm.manager_id, null);
      setNewPm({ project_name: '', manager_id: '' });
      await reloadAll();
      showToast('Manager projet enregistré');
    } catch (e) { showToast('Erreur : ' + e.message); }
  };
  const onDeletePm = async (name) => {
    if (!window.confirm(`Supprimer l'override pour "${name}" ?`)) return;
    try { await api.naptaDeleteProjectManager(name); await reloadAll(); showToast('Supprimé'); }
    catch (e) { showToast('Erreur : ' + e.message); }
  };

  const collabName = (id) => {
    const c = collabs?.find(x => x.id === id);
    return c ? `${c.prenom} ${c.nom}` : id;
  };
  const sortedCollabs = (collabs || []).slice().sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));
  const availableBus = businessUnits.filter(b => !buDirectors.some(d => d.business_unit === b));

  return (
    <>
      <div className="section-title">Évaluations croisées — Napta</div>

      {/* Génération */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}>🚀 Générer les évaluations pending</div>
        <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 12 }}>
          Crée une évaluation en attente pour chaque couple <strong>(collab × projet)</strong> avec plus de 5 jours cumulés dans l'année.
          L'évaluateur est résolu selon la cascade : <strong>override manager projet</strong> → <strong>directeur de la BU</strong> → <strong>manager hiérarchique du collab</strong>.
          À relancer après chaque nouvel import CSV Napta.
        </p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>Année :</label>
          <select value={selectedYear} onChange={e => setSelectedYear(parseInt(e.target.value, 10))} style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem' }}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" onClick={onGenerate} disabled={generating || !selectedYear}>
            {generating ? '⏳ Génération...' : '🚀 Générer / rafraîchir'}
          </button>
          {lastGen && (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-success)', fontWeight: 600 }}>
              ✓ {lastGen.created} créées · {lastGen.updated} màj · {lastGen.skipped} déjà faites (total éligibles : {lastGen.total})
            </div>
          )}
        </div>
      </div>

      {/* Directeurs de BU */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}>🏢 Directeurs de Business Unit</div>
        <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 12 }}>
          Par défaut, l'évaluateur d'un collab sur un projet est le directeur de la BU du projet (si défini).
        </p>
        {buDirectors.map(d => (
          <div key={d.business_unit} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 12px', border: '1.5px solid var(--lavender)', borderRadius: 10, marginBottom: 6 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, color: 'var(--navy)', fontSize: '0.88rem' }}>{d.business_unit}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>→ {collabName(d.director_id)}</div>
            </div>
            <button className="btn btn-danger btn-sm" style={{ padding: '4px 10px' }} onClick={() => onDeleteBu(d.business_unit)}>✕</button>
          </div>
        ))}
        {!buDirectors.length && <p style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic' }}>Aucun directeur configuré.</p>}
        {availableBus.length > 0 && (
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <select value={newBu.business_unit} onChange={e => setNewBu({ ...newBu, business_unit: e.target.value })} style={{ flex: 1, minWidth: 180, padding: '8px 12px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}>
              <option value="">-- Choisir une BU --</option>
              {availableBus.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select value={newBu.director_id} onChange={e => setNewBu({ ...newBu, director_id: e.target.value })} style={{ flex: 1, minWidth: 180, padding: '8px 12px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}>
              <option value="">-- Choisir un directeur --</option>
              {sortedCollabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
            </select>
            <button className="btn btn-primary btn-sm" onClick={onSaveBu}>+ Ajouter</button>
          </div>
        )}
      </div>

      {/* Overrides manager projet */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}>🎯 Overrides manager projet</div>
        <p style={{ color: 'var(--muted)', fontSize: '0.82rem', marginBottom: 12 }}>
          Si un projet a un manager spécifique différent du directeur de BU, override ici (ex : directeur de projet, chef de pôle).
        </p>
        {projectMgrs.map(p => (
          <div key={p.project_name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 12px', border: '1.5px solid var(--lavender)', borderRadius: 10, marginBottom: 6 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, color: 'var(--navy)', fontSize: '0.88rem' }}>{p.project_name}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>→ {collabName(p.manager_id)}</div>
            </div>
            <button className="btn btn-danger btn-sm" style={{ padding: '4px 10px' }} onClick={() => onDeletePm(p.project_name)}>✕</button>
          </div>
        ))}
        {!projectMgrs.length && <p style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic' }}>Aucun override configuré.</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          <input type="text" value={newPm.project_name} onChange={e => setNewPm({ ...newPm, project_name: e.target.value })} placeholder="Nom exact du projet Napta..." style={{ flex: 1, minWidth: 180, padding: '8px 12px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }} />
          <select value={newPm.manager_id} onChange={e => setNewPm({ ...newPm, manager_id: e.target.value })} style={{ flex: 1, minWidth: 180, padding: '8px 12px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}>
            <option value="">-- Choisir un manager --</option>
            {sortedCollabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
          </select>
          <button className="btn btn-primary btn-sm" onClick={onSavePm}>+ Ajouter</button>
        </div>
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════
// Référentiels Phase 1 — Bureaux, Catégories, Business Units
// ═══════════════════════════════════════════════════════════════
function ReferentielsAdmin({ showToast, collabs }) {
  const sortedCollabs = useMemo(
    () => [...(collabs || [])].sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`)),
    [collabs],
  );
  return (
    <div style={{ marginTop: 32, paddingTop: 24, borderTop: '2px solid var(--border)' }}>
      <h2 style={{ margin: '0 0 6px 0' }}>📚 Référentiels staffing</h2>
      <p style={{ color: 'var(--muted)', fontSize: '0.88rem', marginBottom: 20 }}>
        Fondations pour remplacer Napta : bureaux géographiques, catégories de projet, business units.
      </p>
      <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <BureauxAdmin showToast={showToast} />
        <CategoriesAdmin showToast={showToast} />
        <BusinessUnitsAdmin showToast={showToast} collabs={sortedCollabs} />
      </div>
    </div>
  );
}

function SimpleListAdmin({ title, items, onCreate, onDelete, placeholder, extraField, renderItem }) {
  const [nom, setNom] = useState('');
  const [code, setCode] = useState('');
  const [extra, setExtra] = useState('');
  const add = async () => {
    if (!nom.trim()) return;
    try {
      const dto = { nom: nom.trim(), code: code.trim() || undefined };
      if (extraField) dto[extraField.key] = extra || undefined;
      await onCreate(dto);
      setNom(''); setCode(''); setExtra('');
    } catch (e) { /* toast déjà géré dans le parent */ }
  };
  return (
    <div className="card" style={{ padding: 16 }}>
      <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem' }}>{title}</h3>
      {items === null ? <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Chargement...</div> : (
        <div style={{ maxHeight: 220, overflowY: 'auto', marginBottom: 12 }}>
          {items.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic', padding: 8 }}>Aucune entrée.</div>
          ) : items.map(it => (
            <div key={it.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: 6, background: 'var(--offwhite)', marginBottom: 4 }}>
              <div style={{ fontSize: '0.88rem', color: 'var(--navy)' }}>
                {renderItem ? renderItem(it) : <><strong>{it.nom}</strong>{it.code && <span style={{ color: 'var(--muted)', marginLeft: 6 }}>({it.code})</span>}</>}
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => onDelete(it.id)} style={{ color: 'var(--text-danger)' }}>×</button>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <input placeholder={placeholder || 'Nom'} value={nom} onChange={e => setNom(e.target.value)} style={{ flex: '1 1 120px', padding: '6px 8px', fontSize: '0.85rem' }} />
        <input placeholder="Code (opt.)" value={code} onChange={e => setCode(e.target.value)} style={{ width: 80, padding: '6px 8px', fontSize: '0.85rem' }} />
        {extraField && <input placeholder={extraField.placeholder} value={extra} onChange={e => setExtra(e.target.value)} style={{ width: 80, padding: '6px 8px', fontSize: '0.85rem' }} />}
        <button className="btn btn-primary btn-sm" onClick={add}>+ Ajouter</button>
      </div>
    </div>
  );
}

function BureauxAdmin({ showToast }) {
  const [items, setItems] = useState(null);
  const load = () => api.listBureaux().then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  return <SimpleListAdmin
    title="📍 Bureaux géographiques"
    items={items}
    placeholder="Ville (Paris, Lyon...)"
    onCreate={async dto => { try { await api.createBureau(dto); load(); showToast('Bureau créé'); } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); throw e; } }}
    onDelete={async id => { try { await api.deleteBureau(id); load(); showToast('Bureau supprimé'); } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); } }}
  />;
}

function CategoriesAdmin({ showToast }) {
  const [items, setItems] = useState(null);
  const load = () => api.listCategories().then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  return <SimpleListAdmin
    title="🏷️ Catégories de projet"
    items={items}
    placeholder="Nom (Conseil, Build...)"
    extraField={{ key: 'couleur', placeholder: '#4F46E5' }}
    renderItem={it => (
      <span>
        <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: it.couleur || 'var(--muted)', marginRight: 6, verticalAlign: 'middle' }} />
        <strong>{it.nom}</strong>
      </span>
    )}
    onCreate={async dto => { try { await api.createCategorie(dto); load(); showToast('Catégorie créée'); } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); throw e; } }}
    onDelete={async id => { try { await api.deleteCategorie(id); load(); showToast('Catégorie supprimée'); } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); } }}
  />;
}

function BusinessUnitsAdmin({ showToast, collabs }) {
  const [items, setItems] = useState(null);
  const [nom, setNom] = useState('');
  const [code, setCode] = useState('');
  const [dir, setDir] = useState('');
  const load = () => api.listBusinessUnits().then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, []);
  const add = async () => {
    if (!nom.trim()) return;
    try {
      await api.createBusinessUnit({ nom: nom.trim(), code: code.trim() || undefined, directeur_id: dir || undefined });
      setNom(''); setCode(''); setDir('');
      load();
      showToast('BU créée');
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };
  const del = async (id) => {
    try { await api.deleteBusinessUnit(id); load(); showToast('BU supprimée'); }
    catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };
  const updateDir = async (bu, directeur_id) => {
    try { await api.updateBusinessUnit(bu.id, { directeur_id: directeur_id || null }); load(); showToast('Directeur mis à jour'); }
    catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };
  return (
    <div className="card" style={{ padding: 16 }}>
      <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem' }}>🏢 Business Units</h3>
      {items === null ? <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Chargement...</div> : (
        <div style={{ maxHeight: 220, overflowY: 'auto', marginBottom: 12 }}>
          {items.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: '0.82rem', fontStyle: 'italic', padding: 8 }}>Aucune BU.</div>
          ) : items.map(bu => (
            <div key={bu.id} style={{ padding: '6px 8px', borderRadius: 6, background: 'var(--offwhite)', marginBottom: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: '0.88rem', color: 'var(--navy)' }}>
                  <strong>{bu.nom}</strong>{bu.code && <span style={{ color: 'var(--muted)', marginLeft: 6 }}>({bu.code})</span>}
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => del(bu.id)} style={{ color: 'var(--text-danger)' }}>×</button>
              </div>
              <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Directeur :</span>
                <select value={bu.directeur_id || ''} onChange={e => updateDir(bu, e.target.value)} style={{ flex: 1, padding: '4px 6px', fontSize: '0.78rem' }}>
                  <option value="">—</option>
                  {collabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <input placeholder="Nom BU" value={nom} onChange={e => setNom(e.target.value)} style={{ flex: '1 1 100px', padding: '6px 8px', fontSize: '0.85rem' }} />
        <input placeholder="Code" value={code} onChange={e => setCode(e.target.value)} style={{ width: 70, padding: '6px 8px', fontSize: '0.85rem' }} />
        <select value={dir} onChange={e => setDir(e.target.value)} style={{ flex: '1 1 120px', padding: '6px 8px', fontSize: '0.85rem' }}>
          <option value="">Directeur (opt.)</option>
          {collabs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
        </select>
        <button className="btn btn-primary btn-sm" onClick={add}>+ Ajouter</button>
      </div>
    </div>
  );
}
