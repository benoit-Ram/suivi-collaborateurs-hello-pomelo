import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useData } from '../../services/DataContext';
import { api } from '../../services/api';
import { Avatar, Badge, ProgressBar, EmptyState, Modal, FadeIn, Tabs, fmtDate, STATUS_LABELS, STATUS_COLORS, calculateSolde } from '../../components/UI';
import SynthesePDFModal from '../../components/SynthesePDFModal';
import { StaffingTimeline } from '../../components/StaffingTimeline';
import CollabFormModal from '../../components/CollabFormModal';

function exportCollabCSV(c, getManagerName, buNom) {
  const BOM = '\uFEFF';
  const lines = [
    ['Prénom','Nom','Poste','Email','Bureau','BU','Contrat','Manager','Date entrée'].join(';'),
    [c.prenom,c.nom,c.poste,c.email,c.bureau,buNom,c.contrat,c.manager_id?getManagerName(c.manager_id):'',c.date_entree].map(v=>`"${(v||'').replace(/"/g,'""')}"`).join(';')
  ];
  const blob = new Blob([BOM+lines.join('\n')], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download=`${c.prenom}_${c.nom}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 200);
}

export default function CollabProfile() {
  const { id } = useParams();
  const { collabs, absences, settings, showToast, getManagerName, reload } = useData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [pdfModal, setPdfModal] = useState(false);
  const [editModal, setEditModal] = useState(false);
  // Alias de compatibilité : les anciens liens ?tab=missions / ?tab=onboarding continuent de fonctionner.
  const tabAliases = { missions: 'activite', onboarding: 'admin' };
  const validTabs = ['apercu', 'objectifs', 'activite', 'conges', 'equipe', 'admin'];
  const rawTab = searchParams.get('tab');
  const resolvedTab = tabAliases[rawTab] || rawTab;
  const initialTab = validTabs.includes(resolvedTab) ? resolvedTab : 'apercu';
  const [tab, setTab] = useState(initialTab);
  const changeTab = (next) => {
    setTab(next);
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', next);
    setSearchParams(sp, { replace: true });
  };
  useEffect(() => {
    const urlTab = searchParams.get('tab');
    const resolved = tabAliases[urlTab] || urlTab;
    if (resolved && validTabs.includes(resolved) && resolved !== tab) setTab(resolved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  const [objModal, setObjModal] = useState(false);
  const [objForm, setObjForm] = useState({});
  const [editingObj, setEditingObj] = useState(null);
  const [businessUnits, setBusinessUnits] = useState([]);
  useEffect(() => { api.listBusinessUnits().then(setBusinessUnits).catch(() => setBusinessUnits([])); }, []);
  const navigate = useNavigate();
  const c = collabs.find(x => x.id === id);
  if (!c) return <EmptyState icon="👤" text="Collaborateur non trouvé" />;
  const buNom = (businessUnits.find(b => b.id === c.bu_id) || {}).nom || '';

  const objs = c.objectifs || [];
  const objsEnCours = objs.filter(o => o.statut !== 'atteint');
  const objsAtteints = objs.filter(o => o.statut === 'atteint');
  const manager = c.manager_id ? getManagerName(c.manager_id) : null;

  const openAddObj = () => { setEditingObj(null); setObjForm({ titre:'', description:'', date_debut:'', date_fin:'', statut:'en-cours', progression:0, recurrence:'' }); setObjModal(true); };
  const openEditObj = (o) => { setEditingObj(o.id); setObjForm({ titre:o.titre, description:o.description||'', date_debut:o.date_debut||'', date_fin:o.date_fin||'', statut:o.statut, progression:o.progression||0, recurrence:o.recurrence||'' }); setObjModal(true); };
  const saveObj = async () => {
    if (!objForm.titre) { showToast('Titre obligatoire'); return; }
    const prog = objForm.statut==='atteint'?100:parseInt(objForm.progression)||0;
    const row = { collaborateur_id:id, titre:objForm.titre, description:objForm.description||null, date_debut:objForm.date_debut||null, date_fin:objForm.date_fin||null, statut:objForm.statut, progression:prog, recurrence:objForm.recurrence||null };
    try {
      if (editingObj) {
        const existing = objs.find(o=>o.id===editingObj);
        const changes = [];
        if (existing) {
          if (existing.titre!==objForm.titre) changes.push({champ:'Titre',avant:existing.titre,apres:objForm.titre});
          if (existing.statut!==objForm.statut) changes.push({champ:'Statut',avant:STATUS_LABELS[existing.statut],apres:STATUS_LABELS[objForm.statut]});
          if ((existing.progression||0)!==prog) changes.push({champ:'Progression',avant:(existing.progression||0)+'%',apres:prog+'%'});
          if ((existing.date_debut||'')!==(objForm.date_debut||'')) changes.push({champ:'Date début',avant:fmtDate(existing.date_debut),apres:fmtDate(objForm.date_debut)});
          if ((existing.date_fin||'')!==(objForm.date_fin||'')) changes.push({champ:'Date fin',avant:fmtDate(existing.date_fin),apres:fmtDate(objForm.date_fin)});
        }
        if (changes.length) {
          const hist = [...(existing?.historique||[]), {date:new Date().toISOString().split('T')[0], auteur:'Admin', changes}];
          row.historique = hist;
        }
        await api.updateObjectif(editingObj, row);
      } else {
        row.historique = [{date:new Date().toISOString().split('T')[0], auteur:'Admin', changes:[{champ:'Création',avant:'',apres:objForm.titre}]}];
        await api.createObjectif(row);
      }
      await reload(); setObjModal(false); showToast('Objectif enregistré !');
    } catch(e) { showToast('Erreur: '+e.message); }
  };
  const deleteObj = async (oid) => {
    if (!window.confirm('Supprimer ?')) return;
    try { await api.deleteObjectif(oid); await reload(); showToast('Supprimé'); } catch(e) { showToast('Erreur: '+e.message); }
  };

  const voirComme = () => window.open(`/collab?impersonate=${id}`, '_blank');

  const isManager = (collabs || []).some(x => x.manager_id === c.id);
  const tabs = [
    ['apercu', '📋 Vue d\'ensemble'],
    ['objectifs', '🎯 Objectifs'],
    ['activite', '🚀 Activité'],
    ['conges', '🏖️ Congés'],
    ...(isManager ? [['equipe', '👥 Équipe']] : []),
    ['admin', '⚙️ Admin'],
  ];
  const tabSubtitles = {
    apercu: `Snapshot de ${c.prenom} en 5 secondes · alertes, prochaine absence, missions en cours, objectifs.`,
    objectifs: `Objectifs individuels de ${c.prenom}. Tu peux en ajouter, modifier et suivre la progression.`,
    activite: `Staffing hebdo et cumul par mission de ${c.prenom}, importés depuis Napta.`,
    conges: `Solde, historique et demandes en cours de ${c.prenom}. Pour créer / valider, aller dans Congés & Absences.`,
    equipe: `Les personnes managées par ${c.prenom}. Clique sur l'une d'elle pour ouvrir sa fiche.`,
    admin: `Infos administratives et onboarding. Tu peux modifier les informations générales depuis ici.`,
  };

  return (
    <div>
      <div style={{ display:'flex', gap:6, alignItems:'center', marginBottom:16, fontSize:'0.78rem', color:'var(--muted)', fontWeight:600 }}>
        <a href="/admin" style={{color:'var(--muted)',textDecoration:'none'}}>Dashboard</a>
        <span style={{opacity:0.4}}>›</span>
        <a href="/admin/collaborateurs" style={{color:'var(--muted)',textDecoration:'none'}}>Collaborateurs</a>
        <span style={{opacity:0.4}}>›</span>
        <span style={{color:'var(--navy)'}}>{c.prenom} {c.nom}</span>
      </div>
      <div className="card" style={{ display:'flex', alignItems:'flex-start', gap:16, marginBottom:24, flexWrap:'wrap' }}>
        <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={72} />
        <div style={{ flex:1 }}>
          <div style={{ fontSize:'1.3rem', fontWeight:700, color:'var(--navy)' }}>{c.prenom} {c.nom}</div>
          <div style={{ fontSize:'0.88rem', color:'var(--muted)', marginTop:2 }}>{c.poste}</div>
          <StatusChip c={c} absences={absences} settings={settings} onGoActivite={() => changeTab('activite')} onGoConges={() => changeTab('conges')} navigate={navigate} />
          <div style={{ display:'flex', gap:14, flexWrap:'wrap', marginTop:10, fontSize:'0.78rem', color:'var(--muted)', fontWeight:600 }}>
            {c.email && <span>✉️ {c.email}</span>}
            {c.date_entree && <span>📅 {fmtDate(c.date_entree)}</span>}
            {c.bureau && <span>🏢 {c.bureau}</span>}
            {buNom && <LinkSpan title="Filtrer la liste des collaborateurs sur cette BU" onClick={() => navigate(`/admin/collaborateurs?bu=${c.bu_id}`)}>👥 {buNom}</LinkSpan>}
            {c.contrat && <span>📄 {c.contrat}</span>}
            {manager && c.manager_id && <LinkSpan title="Ouvrir la fiche du manager" onClick={() => navigate(`/admin/collaborateurs/${c.manager_id}`)}>👔 {manager}</LinkSpan>}
            {c.date_fin_essai && <span>⏰ Fin PE: {fmtDate(c.date_fin_essai)}</span>}
            {c.google_drive && <a href={c.google_drive} target="_blank" rel="noreferrer" style={{color:'var(--blue)'}}>📁 Drive</a>}
          </div>
          {(c.competences||[]).length > 0 && <div style={{display:'flex',gap:4,flexWrap:'wrap',marginTop:10}}>
            {c.competences.map(comp => <span key={comp} style={{padding:'3px 8px',borderRadius:6,fontSize:'0.68rem',fontWeight:700,background:'var(--bg-info)',color:'var(--text-info)'}}>{comp}</span>)}
          </div>}
          {c.notes && <div style={{ marginTop:10, padding:'8px 12px', background:'var(--bg-warning)', borderRadius:8, borderLeft:'3px solid var(--border-warning)', fontSize:'0.82rem', color:'var(--text-warning)' }}>Notes: {c.notes}</div>}
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setEditModal(true)}>✏️ Modifier</button>
          <button className="btn btn-navy btn-sm" onClick={voirComme}>👁 {c.prenom}</button>
          <button className="btn btn-ghost btn-sm" onClick={()=>exportCollabCSV(c,getManagerName,buNom)}>📥 CSV</button>
          <button className="btn btn-navy btn-sm" onClick={()=>setPdfModal(true)}>📄 Synthèse PDF</button>
        </div>
      </div>

      <Tabs items={tabs} active={tab} onChange={changeTab} />

      {tabSubtitles[tab] && (
        <div style={{ fontSize: '0.78rem', color: 'var(--muted)', margin: '4px 0 12px 2px', lineHeight: 1.5 }}>
          {tabSubtitles[tab]}
        </div>
      )}

      {tab === 'apercu' && <FadeIn>
        <OverviewTab c={c} absences={absences} settings={settings} collabs={collabs} objs={objs} navigate={navigate} onGoTab={changeTab} />
      </FadeIn>}

      {tab === 'objectifs' && <FadeIn><div>
        <div style={{ display:'flex', justifyContent:'flex-end', marginBottom:16 }}><button className="btn btn-primary btn-sm" onClick={openAddObj}>+ Objectif</button></div>
        {objsEnCours.length > 0 && <><div className="section-title">En cours ({objsEnCours.length})</div>{objsEnCours.map((o,i)=><ObjCard key={o.id} o={o} i={i} onEdit={openEditObj} onDelete={deleteObj} />)}</>}
        {objsAtteints.length > 0 && <><div className="section-title" style={{marginTop:24}}>✅ Atteints ({objsAtteints.length})</div>{objsAtteints.map((o,i)=><ObjCard key={o.id} o={o} i={i} onEdit={openEditObj} onDelete={deleteObj} />)}</>}
        {objs.length===0 && <div className="card" style={{ padding: 24, textAlign: 'center' }}>
          <div style={{ fontSize: '2rem', marginBottom: 8 }}>🎯</div>
          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)', marginBottom: 6 }}>Aucun objectif pour {c.prenom}</div>
          <div style={{ fontSize: '0.82rem', color: 'var(--muted)', maxWidth: 420, margin: '0 auto 14px' }}>
            Un objectif structure ce que {c.prenom} doit accomplir sur une période. Cadence conseillée : un cycle trimestriel, 2 à 4 objectifs max pour rester lisibles.
          </div>
          <button className="btn btn-primary btn-sm" onClick={openAddObj}>+ Créer le premier objectif</button>
        </div>}
        <Modal open={objModal} onClose={()=>setObjModal(false)} title={editingObj?'Modifier':'Nouvel objectif'}>
          <div className="form-grid">
            <div className="form-field full"><label>Titre *</label><input value={objForm.titre||''} onChange={e=>setObjForm({...objForm,titre:e.target.value})} /></div>
            <div className="form-field full"><label>Description</label><textarea value={objForm.description||''} onChange={e=>setObjForm({...objForm,description:e.target.value})} /></div>
            <div className="form-field"><label>Début</label><input type="date" value={objForm.date_debut||''} onChange={e=>setObjForm({...objForm,date_debut:e.target.value})} /></div>
            <div className="form-field"><label>Fin</label><input type="date" value={objForm.date_fin||''} onChange={e=>setObjForm({...objForm,date_fin:e.target.value})} /></div>
            <div className="form-field"><label>Statut</label><select value={objForm.statut||'en-cours'} onChange={e=>setObjForm({...objForm,statut:e.target.value})}>{Object.entries(STATUS_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
            <div className="form-field"><label>Progression ({objForm.progression||0}%)</label><input type="range" min="0" max="100" value={objForm.progression||0} onChange={e=>setObjForm({...objForm,progression:e.target.value})} /></div>
            <div className="form-field full"><label>Récurrence</label><select value={objForm.recurrence||''} onChange={e=>setObjForm({...objForm,recurrence:e.target.value})}><option value="">Aucune</option><option value="hebdo">Hebdomadaire</option><option value="mensuel">Mensuel</option></select></div>
          </div>
          <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:8 }}>
            <button className="btn btn-ghost" onClick={()=>setObjModal(false)}>Annuler</button>
            <button className="btn btn-primary" onClick={saveObj}>Enregistrer</button>
          </div>
        </Modal>
      </div></FadeIn>}

      {tab === 'activite' && <FadeIn><CollabMissionsTab collabId={c.id} /></FadeIn>}

      {tab === 'conges' && <FadeIn>
        <CongesTab c={c} absences={absences} settings={settings} navigate={navigate} />
      </FadeIn>}

      {tab === 'equipe' && isManager && <FadeIn>
        <EquipeTab c={c} collabs={collabs} absences={absences} navigate={navigate} />
      </FadeIn>}

      {tab === 'admin' && <FadeIn>
        <div className="card" style={{ padding: 14, marginBottom: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--navy)' }}>Informations générales</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Nom, email, bureau, contrat, manager, BU, CJM. Les modifications sont immédiates.</div>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => setEditModal(true)}>✏️ Modifier les infos</button>
        </div>
        <OnboardingTab collab={c} onSave={async(data)=>{try{await api.updateCollaborateur(c.id,{onboarding:data});await reload();showToast('Onboarding mis à jour !')}catch(e){showToast('Erreur: '+e.message)}}} />
      </FadeIn>}

      <SynthesePDFModal open={pdfModal} onClose={()=>setPdfModal(false)} collab={c} absences={absences} getManagerName={getManagerName} buNom={buNom} />
      <CollabFormModal
        open={editModal}
        onClose={() => setEditModal(false)}
        onSaved={async () => { await reload(); setEditModal(false); }}
        initial={c}
        settings={settings}
        businessUnits={businessUnits}
        collabs={collabs}
        showToast={showToast}
      />
    </div>
  );
}

function ObjCard({ o, i, onEdit, onDelete }) {
  const pct = o.statut==='atteint'?100:(o.progression||0);
  const colors = { 'en-cours':'linear-gradient(90deg,var(--pink),var(--blue))', 'atteint':'var(--green)', 'non-atteint':'var(--orange)', 'en-attente':'var(--lavender)' };
  const [showHist, setShowHist] = useState(false);
  return (
    <div className="card" style={{ marginBottom:10, padding:16, borderLeft:`4px solid ${o.statut==='atteint'?'var(--green)':'var(--pink)'}`, opacity:o.statut==='atteint'?0.85:1 }}>
      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
        <span style={{ background:o.statut==='atteint'?'var(--green)':'var(--pink)', color:'white', borderRadius:'50%', width:24, height:24, display:'inline-flex', alignItems:'center', justifyContent:'center', fontSize:'0.75rem', fontWeight:800 }}>{o.statut==='atteint'?'✓':i+1}</span>
        <span style={{ flex:1, fontWeight:700, color:'var(--navy)' }}>{o.titre}</span>
        <Badge type={STATUS_COLORS[o.statut]}>{STATUS_LABELS[o.statut]}</Badge>
        {o.recurrence && <Badge type="blue">🔄 {o.recurrence==='hebdo'?'Hebdo':'Mensuel'}</Badge>}
        <button className="btn btn-ghost btn-sm" aria-label="Modifier" onClick={()=>onEdit(o)}>✏️</button>
        <button className="btn btn-danger btn-sm" aria-label="Supprimer" onClick={()=>onDelete(o.id)}>🗑️</button>
      </div>
      {o.description && <div style={{ fontSize:'0.82rem', color:'var(--muted)', marginBottom:8 }}>{o.description}</div>}
      <div style={{marginBottom:6}}><div style={{display:'flex',justifyContent:'space-between',fontSize:'0.7rem',fontWeight:700,color:'var(--muted)',marginBottom:4}}><span>Progression</span><span>{pct}%</span></div><ProgressBar value={pct} color={colors[o.statut]} /></div>
      <div style={{ display:'flex', justifyContent:'space-between', fontSize:'0.72rem', color:'var(--muted)' }}>
        <span>📅 Du {fmtDate(o.date_debut)} au {fmtDate(o.date_fin)}</span>
        {o.historique?.length > 0 && <button onClick={()=>setShowHist(!showHist)} style={{background:'none',border:'none',color:'var(--muted)',fontSize:'0.72rem',fontWeight:700,cursor:'pointer',textDecoration:'underline'}}>📜 Historique ({o.historique.length})</button>}
      </div>
      {showHist && o.historique && <div style={{marginTop:10,paddingTop:10,borderTop:'1px dashed var(--lavender)'}}>
        {[...o.historique].reverse().map((h,hi) => (
          <div key={hi} style={{display:'flex',gap:10,padding:'6px 8px',background:'var(--offwhite)',borderRadius:6,marginBottom:4,fontSize:'0.78rem'}}>
            <span style={{color:'var(--muted)',fontWeight:600,minWidth:70}}>{fmtDate(h.date)}</span>
            <div style={{flex:1}}><strong>{h.auteur}</strong>{h.changes?.map((ch,ci)=><div key={ci} style={{color:'var(--muted)',marginTop:2}}>{ch.champ}: <span style={{textDecoration:'line-through',color:'var(--red)'}}>{ch.avant}</span> → <span style={{color:'var(--green)',fontWeight:600}}>{ch.apres}</span></div>)}</div>
          </div>
        ))}
      </div>}
    </div>
  );
}

function OnboardingTab({ collab, onSave }) {
  const onb = collab.onboarding || {};
  const [form, setForm] = useState({ notes: onb.notes||'', materiel: onb.materiel||'', acces: onb.acces||'' });
  const [customFields, setCustomFields] = useState(onb.customFields || []);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [showHist, setShowHist] = useState(false);
  const historique = onb.historique || [];

  const save = () => {
    const changes = [];
    if (form.notes !== (onb.notes||'')) changes.push({ champ:'Notes', avant: onb.notes||'(vide)', apres: form.notes||'(vide)' });
    if (form.materiel !== (onb.materiel||'')) changes.push({ champ:'Matériel', avant: onb.materiel||'(vide)', apres: form.materiel||'(vide)' });
    if (form.acces !== (onb.acces||'')) changes.push({ champ:'Accès', avant: onb.acces||'(vide)', apres: form.acces||'(vide)' });
    const oldCustom = JSON.stringify(onb.customFields||[]);
    const newCustom = JSON.stringify(customFields);
    if (oldCustom !== newCustom) changes.push({ champ:'Champs personnalisés', avant:'(modifié)', apres:'(modifié)' });

    const newHist = [...historique];
    if (changes.length) newHist.push({ date: new Date().toISOString().split('T')[0], auteur: 'Admin', changes });

    onSave({ ...onb, ...form, customFields, historique: newHist });
  };

  const addField = () => {
    if (!newFieldLabel.trim()) return;
    setCustomFields([...customFields, { label: newFieldLabel.trim(), value: '' }]);
    setNewFieldLabel('');
  };

  const updateField = (i, val) => {
    const f = [...customFields]; f[i] = { ...f[i], value: val }; setCustomFields(f);
  };

  const removeField = (i) => {
    const f = [...customFields]; f.splice(i, 1); setCustomFields(f);
  };

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="section-title" style={{ marginTop: 0 }}>Informations onboarding</div>
        <div className="form-grid">
          <div className="form-field full"><label>Notes d'onboarding</label><textarea value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} placeholder="Informations spécifiques..." /></div>
          <div className="form-field"><label>PC / Matériel fourni</label><input value={form.materiel} onChange={e => setForm({...form, materiel: e.target.value})} placeholder="MacBook Pro 14''" /></div>
          <div className="form-field"><label>Accès créés</label><input value={form.acces} onChange={e => setForm({...form, acces: e.target.value})} placeholder="Gmail, Notion, Slack..." /></div>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="section-title" style={{ marginTop: 0 }}>Éléments personnalisés</div>
        {customFields.map((f, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--navy)', minWidth: 120 }}>{f.label}</span>
            <input value={f.value} onChange={e => updateField(i, e.target.value)} placeholder="..." style={{ flex: 1, border: '1.5px solid var(--lavender)', borderRadius: 8, padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }} />
            <button className="btn btn-danger btn-sm" style={{ padding: '4px 8px' }} onClick={() => removeField(i)}>✕</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <input value={newFieldLabel} onChange={e => setNewFieldLabel(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addField(); }} placeholder="Nom du champ..." style={{ flex: 1, border: '1.5px solid var(--lavender)', borderRadius: 8, padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem', outline: 'none' }} />
          <button className="btn btn-ghost btn-sm" onClick={addField}>+ Ajouter un champ</button>
        </div>
      </div>

      {/* Historique des modifications */}
      {historique.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <div className="section-title" style={{ marginTop: 0, marginBottom: 0 }}>📜 Historique ({historique.length})</div>
            <button onClick={() => setShowHist(!showHist)} style={{ background:'none', border:'none', color:'var(--muted)', fontSize:'0.78rem', fontWeight:700, cursor:'pointer', textDecoration:'underline' }}>{showHist ? 'Masquer' : 'Afficher'}</button>
          </div>
          {showHist && <div style={{ marginTop: 12 }}>
            {[...historique].reverse().map((h, hi) => (
              <div key={hi} style={{ display:'flex', gap:10, padding:'8px 10px', background:'var(--offwhite)', borderRadius:6, marginBottom:4, fontSize:'0.78rem' }}>
                <span style={{ color:'var(--muted)', fontWeight:600, minWidth:70 }}>{fmtDate(h.date)}</span>
                <div style={{ flex:1 }}>
                  <strong>{h.auteur}</strong>
                  {h.changes?.map((ch, ci) => (
                    <div key={ci} style={{ color:'var(--muted)', marginTop:2 }}>
                      {ch.champ} : {ch.avant ? <><span style={{ textDecoration:'line-through', color:'var(--red)' }}>{ch.avant}</span> → </> : ''}
                      <span style={{ color:'var(--green)', fontWeight:600 }}>{ch.apres}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn btn-primary" onClick={save}>💾 Enregistrer</button>
      </div>
    </div>
  );
}

/** Missions d'un collaborateur — vue admin basée sur Napta.
 *  Depuis la pivot Napta, on affiche son staffing hebdo + cumul projets
 *  via le composant StaffingTimeline partagé avec Mon Espace. */
function CollabMissionsTab({ collabId }) {
  const [year, setYear] = React.useState(2026);
  const [availableYears, setAvailableYears] = React.useState([2026]);

  React.useEffect(() => {
    api.naptaGetYears()
      .then(ys => { if (ys?.length) { setAvailableYears(ys); setYear(ys[0]); } })
      .catch(() => {});
  }, []);

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)' }}>Année :</label>
        <select value={year} onChange={e => setYear(parseInt(e.target.value, 10))} style={{ padding: '6px 10px', borderRadius: 8, border: '1.5px solid var(--lavender)', fontSize: '0.85rem', fontFamily: 'inherit' }}>
          {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <span style={{ fontSize: '0.75rem', color: 'var(--muted)', fontStyle: 'italic' }}>
          · Source : staffing Napta importé dans Paramètres
        </span>
      </div>
      <StaffingTimeline collabId={collabId} year={year} />
    </div>
  );
}

/**
 * Onglet "Congés" : solde + liste des absences en lecture seule. Pour créer/valider,
 * un bouton renvoie vers /admin/absences qui porte déjà toute la logique.
 */
function CongesTab({ c, absences, settings, navigate }) {
  const myAbs = (absences || []).filter(a => a.collaborateur_id === c.id);
  const sInfo = calculateSolde(c, myAbs, settings);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = myAbs.filter(a => a.date_fin >= today && (a.statut === 'approuve' || a.statut === 'en_attente'))
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut));
  const past = myAbs.filter(a => a.date_fin < today)
    .sort((a, b) => b.date_debut.localeCompare(a.date_debut))
    .slice(0, 10);

  const Row = ({ a }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--offwhite)' }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--navy)' }}>{a.type || 'Congé'}</div>
        <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>Du {fmtDate(a.date_debut)} au {fmtDate(a.date_fin)}</div>
      </div>
      <Badge type={a.statut === 'approuve' ? 'green' : a.statut === 'refuse' ? 'pink' : 'orange'}>
        {a.statut === 'approuve' ? 'Approuvé' : a.statut === 'refuse' ? 'Refusé' : a.statut === 'en_attente' ? 'En attente' : a.statut}
      </Badge>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card" style={{ padding: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Solde estimé à ce jour</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 700, color: 'var(--navy)', marginTop: 4 }}>{sInfo.solde} <span style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>j</span></div>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 2 }}>
            Initial {sInfo.soldeInit}j · acquis {sInfo.acquis}j · pris {sInfo.pris}j
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => navigate('/admin/absences')}>+ Nouvelle absence</button>
      </div>

      <div className="card" style={{ padding: 14 }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>
          À venir {upcoming.length > 0 && `(${upcoming.length})`}
        </div>
        {upcoming.length === 0
          ? <div style={{ fontSize: '0.82rem', color: 'var(--muted)', fontStyle: 'italic' }}>Aucune absence prévue.</div>
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{upcoming.map(a => <Row key={a.id} a={a} />)}</div>}
      </div>

      <div className="card" style={{ padding: 14 }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>
          Historique (10 derniers)
        </div>
        {past.length === 0
          ? <div style={{ fontSize: '0.82rem', color: 'var(--muted)', fontStyle: 'italic' }}>Aucune absence passée enregistrée pour {c.prenom}.</div>
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{past.map(a => <Row key={a.id} a={a} />)}</div>}
      </div>
    </div>
  );
}

/**
 * Onglet "Équipe" : liste des personnes managées par le collab. Visible uniquement
 * si le collab est effectivement manager (déduit depuis collabs[].manager_id).
 */
function EquipeTab({ c, collabs, absences, navigate }) {
  const managed = (collabs || []).filter(x => x.manager_id === c.id);
  const today = new Date().toISOString().slice(0, 10);
  const pendingFor = (id) => (absences || []).filter(a => a.collaborateur_id === id && (a.statut === 'en_attente' || a.statut === 'annulation_demandee')).length;
  const nextAbsFor = (id) => (absences || []).filter(a => a.collaborateur_id === id && a.date_fin >= today && (a.statut === 'approuve' || a.statut === 'en_attente'))
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut))[0];

  return (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {managed.length} personne{managed.length > 1 ? 's' : ''} managée{managed.length > 1 ? 's' : ''}
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/admin/organigramme?focus=${c.id}`)}>Organigramme →</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {managed.map(m => {
          const pend = pendingFor(m.id);
          const nxt = nextAbsFor(m.id);
          return (
            <button key={m.id} type="button"
              onClick={() => navigate(`/admin/collaborateurs/${m.id}`)}
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 10, border: '1.5px solid var(--lavender)', background: 'var(--white)', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}>
              <Avatar prenom={m.prenom} nom={m.nom} photoUrl={m.photo_url} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--navy)' }}>{m.prenom} {m.nom}</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{m.poste || '—'}</div>
              </div>
              {pend > 0 && <Badge type="orange">⏳ {pend} à valider</Badge>}
              {nxt && <div style={{ fontSize: '0.72rem', color: 'var(--muted)', textAlign: 'right' }}>
                Prochaine abs. <br /><strong style={{ color: 'var(--navy)' }}>{fmtDate(nxt.date_debut)}</strong>
              </div>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Onglet "Vue d'ensemble" : snapshot du collab pour lire sa fiche en 5 secondes.
 * Agrège les infos clefs qui vivent dans les autres onglets.
 */
function OverviewTab({ c, absences, settings, collabs, objs, navigate, onGoTab }) {
  const [staffing, setStaffing] = useState(null); // assignments actifs/à venir
  useEffect(() => {
    let cancelled = false;
    api.getAssignments({ collaborateur_id: c.id })
      .then(all => { if (!cancelled) setStaffing(all || []); })
      .catch(() => { if (!cancelled) setStaffing([]); });
    return () => { cancelled = true; };
  }, [c.id]);

  const today = new Date().toISOString().slice(0, 10);
  const in90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

  const myAbs = (absences || []).filter(a => a.collaborateur_id === c.id);
  const nextAbs = myAbs
    .filter(a => (a.statut === 'approuve' || a.statut === 'en_attente') && a.date_fin >= today)
    .sort((a, b) => a.date_debut.localeCompare(b.date_debut))[0];

  const currentOrSoon = (staffing || []).filter(a => {
    const aEnd = a.date_fin || '9999-12-31';
    return aEnd >= today && a.date_debut <= in90;
  }).sort((a, b) => (a.date_debut || '').localeCompare(b.date_debut || ''));

  const objsEnCours = (objs || []).filter(o => o.statut !== 'atteint').slice(0, 3);
  const managedBy = (collabs || []).filter(x => x.manager_id === c.id);
  const isManager = managedBy.length > 0;

  // Alertes
  const alerts = [];
  const peDate = c.date_fin_essai ? new Date(c.date_fin_essai) : null;
  const peDaysLeft = peDate ? Math.round((peDate - new Date()) / 86400000) : null;
  if (peDaysLeft != null && peDaysLeft >= 0 && peDaysLeft <= 30) {
    alerts.push({ level: 'warning', text: `Fin de période d'essai dans ${peDaysLeft} jour${peDaysLeft > 1 ? 's' : ''} (${fmtDate(c.date_fin_essai)})` });
  }
  const pending = myAbs.filter(a => a.statut === 'en_attente' || a.statut === 'annulation_demandee').length;
  if (pending > 0) {
    alerts.push({ level: 'warning', text: `${pending} demande${pending > 1 ? 's' : ''} de congé en attente de validation`, action: () => navigate('/admin/absences') });
  }
  // Sur-staffing mois courant
  if (staffing) {
    const now = new Date(), yy = now.getFullYear(), mm = now.getMonth();
    const monthStart = `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
    const monthEnd = new Date(yy, mm + 1, 0).toISOString().slice(0, 10);
    const activeThisMonth = staffing.filter(a => (a.date_fin || '9999-12-31') >= monthStart && a.date_debut <= monthEnd);
    const totalPct = activeThisMonth.reduce((s, a) => s + (Number(a.taux_staffing) || 0), 0);
    if (totalPct > 110) alerts.push({ level: 'danger', text: `Sur-staffé à ${Math.round(totalPct)}% ce mois-ci` });
  }

  const Card = ({ title, action, children, empty }) => (
    <div className="card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{title}</div>
        {action}
      </div>
      {empty ? <div style={{ fontSize: '0.82rem', color: 'var(--muted)', fontStyle: 'italic' }}>{empty}</div> : children}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {alerts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {alerts.map((a, i) => (
            <div key={i}
              onClick={a.action}
              style={{
                padding: '8px 12px', borderRadius: 8, cursor: a.action ? 'pointer' : 'default',
                background: a.level === 'danger' ? 'var(--bg-danger)' : 'var(--bg-warning)',
                color: a.level === 'danger' ? 'var(--text-danger)' : 'var(--text-warning)',
                borderLeft: `3px solid ${a.level === 'danger' ? 'var(--border-danger)' : 'var(--border-warning)'}`,
                fontSize: '0.85rem', fontWeight: 700,
              }}>
              {a.level === 'danger' ? '🚨' : '⚠️'} {a.text}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
        <Card title="🏖️ Prochaine absence" empty={!nextAbs && 'Aucune absence prévue'}>
          {nextAbs && (
            <div>
              <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)' }}>
                {nextAbs.type || 'Congé'}
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginTop: 2 }}>
                Du {fmtDate(nextAbs.date_debut)} au {fmtDate(nextAbs.date_fin)}
              </div>
              <Badge type={nextAbs.statut === 'approuve' ? 'green' : 'orange'}>
                {nextAbs.statut === 'approuve' ? '✓ Approuvé' : '⏳ En attente'}
              </Badge>
            </div>
          )}
        </Card>

        <Card
          title={`🚀 Missions en cours & à venir${currentOrSoon.length ? ` (${currentOrSoon.length})` : ''}`}
          action={currentOrSoon.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => onGoTab('activite')}>Voir tout →</button>}
          empty={staffing && currentOrSoon.length === 0 ? 'Aucune mission dans les 90 prochains jours' : (staffing ? null : 'Chargement…')}
        >
          {currentOrSoon.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {currentOrSoon.slice(0, 4).map(a => (
                <button key={a.id} type="button"
                  onClick={() => a.mission_id && navigate('/admin/missions/' + a.mission_id)}
                  style={{ textAlign: 'left', background: 'var(--offwhite)', border: 'none', borderRadius: 6, padding: '6px 10px', cursor: a.mission_id ? 'pointer' : 'default', fontFamily: 'inherit' }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--navy)' }}>
                    {a.missions?.nom || 'Mission'}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                    {a.missions?.clients?.nom ? `${a.missions.clients.nom} · ` : ''}
                    {a.date_debut} → {a.date_fin || '…'}
                    {a.taux_staffing != null && ` · ${Number(a.taux_staffing)}%`}
                  </div>
                </button>
              ))}
              {currentOrSoon.length > 4 && (
                <div style={{ fontSize: '0.75rem', color: 'var(--muted)', textAlign: 'center' }}>
                  +{currentOrSoon.length - 4} autre{currentOrSoon.length - 4 > 1 ? 's' : ''}
                </div>
              )}
            </div>
          )}
        </Card>

        <Card
          title={`🎯 Objectifs en cours${objsEnCours.length ? ` (${objsEnCours.length})` : ''}`}
          action={objsEnCours.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => onGoTab('objectifs')}>Voir tout →</button>}
          empty={objsEnCours.length === 0 && 'Aucun objectif en cours'}
        >
          {objsEnCours.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {objsEnCours.map(o => (
                <div key={o.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--navy)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.titre}</div>
                    <ProgressBar value={o.progression || 0} color="linear-gradient(90deg,var(--pink),var(--blue))" />
                  </div>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--muted)', minWidth: 32, textAlign: 'right' }}>{o.progression || 0}%</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {isManager && (
          <Card
            title={`👥 Managés (${managedBy.length})`}
            action={<button className="btn btn-ghost btn-sm" onClick={() => navigate(`/admin/organigramme?focus=${c.id}`)}>Organigramme →</button>}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {managedBy.slice(0, 6).map(m => (
                <button key={m.id} type="button"
                  onClick={() => navigate(`/admin/collaborateurs/${m.id}`)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 999, background: 'var(--offwhite)', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.72rem', fontWeight: 700, color: 'var(--navy)' }}>
                  {m.prenom} {m.nom}
                </button>
              ))}
              {managedBy.length > 6 && <span style={{ fontSize: '0.75rem', color: 'var(--muted)', alignSelf: 'center' }}>+{managedBy.length - 6}</span>}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

/**
 * Status-chip : une ligne compacte qui résume l'état RH du collab.
 * Chaque chip peut être cliquable vers l'onglet ou la page utile.
 */
function StatusChip({ c, absences, settings, onGoActivite, onGoConges, navigate }) {
  const [staffing, setStaffing] = useState(null); // { pct, count } mois courant

  useEffect(() => {
    let cancelled = false;
    api.getAssignments({ collaborateur_id: c.id })
      .then(all => {
        if (cancelled) return;
        const now = new Date();
        const yy = now.getFullYear(), mm = now.getMonth();
        const monthStart = `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
        const monthEnd = new Date(yy, mm + 1, 0).toISOString().slice(0, 10);
        const active = (all || []).filter(a => {
          const aEnd = a.date_fin || '9999-12-31';
          return a.date_debut <= monthEnd && aEnd >= monthStart;
        });
        const totalPct = active.reduce((s, a) => s + (Number(a.taux_staffing) || 0), 0);
        setStaffing({ pct: Math.round(totalPct), count: active.length });
      })
      .catch(() => { if (!cancelled) setStaffing({ pct: 0, count: 0 }); });
    return () => { cancelled = true; };
  }, [c.id]);

  const myAbs = (absences || []).filter(a => a.collaborateur_id === c.id);
  const solde = calculateSolde(c, myAbs, settings).solde;
  const pending = myAbs.filter(a => a.statut === 'en_attente' || a.statut === 'annulation_demandee').length;
  const today = new Date();
  const peDate = c.date_fin_essai ? new Date(c.date_fin_essai) : null;
  const peDaysLeft = peDate ? Math.round((peDate - today) / 86400000) : null;
  const pePending = peDaysLeft != null && peDaysLeft >= 0 && peDaysLeft <= 90;

  const monthShort = new Date().toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
  const staffColor = staffing == null ? 'var(--muted)'
    : staffing.pct > 100 ? 'var(--text-danger)'
    : staffing.pct >= 80 ? 'var(--text-success)'
    : staffing.pct >= 40 ? 'var(--navy)'
    : 'var(--text-warning)';

  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
      <Chip bg="var(--bg-success)" color="var(--text-success)">● Actif</Chip>
      {pePending && (
        <Chip bg="var(--bg-warning)" color="var(--text-warning)" title={`Fin de période d'essai dans ${peDaysLeft}j`}>
          ⏰ PE → {fmtDate(c.date_fin_essai)}
        </Chip>
      )}
      <Chip bg="var(--offwhite)" color={staffColor} onClick={onGoActivite} title="Voir le détail des missions (onglet Activité)">
        🚀 {staffing == null ? '…' : `${staffing.pct}% staffé ${monthShort}`}
      </Chip>
      <Chip bg="var(--offwhite)" color="var(--navy)" onClick={onGoConges} title="Voir le détail des congés (onglet Congés)">
        🏖️ Solde {solde}j
      </Chip>
      {pending > 0 && (
        <Chip bg="var(--bg-warning)" color="var(--text-warning)" onClick={() => navigate('/admin/absences')} title="Voir les demandes en attente">
          ⏳ {pending} en attente
        </Chip>
      )}
    </div>
  );
}

function Chip({ children, bg, color, onClick, title }) {
  const common = {
    padding: '3px 8px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700,
    background: bg, color, border: '1px solid transparent',
    fontFamily: 'inherit',
  };
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={title}
        style={{ ...common, cursor: 'pointer' }}>
        {children}
      </button>
    );
  }
  return <span style={common} title={title}>{children}</span>;
}

/** Span cliquable, même style que les infos du header. */
function LinkSpan({ children, onClick, title }) {
  return (
    <button type="button" onClick={onClick} title={title}
      style={{
        background: 'none', border: 'none', padding: 0, cursor: 'pointer',
        color: 'inherit', fontFamily: 'inherit', fontSize: 'inherit',
        fontWeight: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2,
      }}>
      {children}
    </button>
  );
}
