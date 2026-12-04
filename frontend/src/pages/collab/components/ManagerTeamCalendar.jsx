import React, { useState, useEffect } from 'react';
import { api } from '../../../services/api';
import { useData } from '../../../services/DataContext';
import { Modal, ConfirmModal, Badge, getFeriesSet, fmtDate, getAbsenceTypes } from '../../../components/UI';

/**
 * ManagerTeamCalendar
 *
 * Planning mensuel de l'équipe du manager (absences). Les cases d'absence
 * sont cliquables : ouvre un modal qui permet au manager d'approuver,
 * refuser ou éditer dates / type / demi-journée / commentaire.
 * Aucune info financière (prix, TJM) ici.
 */
export default
function ManagerTeamCalendar({ team, manager, settings = {}, teamPendingAbs = [], onAbsenceUpdate }) {
  const { showToast } = useData();
  const [allAbs, setAllAbs] = useState([]);
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth());
  const [editing, setEditing] = useState(null); // { absence, member }
  const [form, setForm] = useState({ type:'', date_debut:'', date_fin:'', demi_journee:'', commentaire:'' });
  const [saving, setSaving] = useState(false);
  const [refuseMotif, setRefuseMotif] = useState('');
  const [deleteId, setDeleteId] = useState(null);

  const absTypes = getAbsenceTypes(settings);
  const managerName = manager ? `${manager.prenom} ${manager.nom}` : '';

  const reload = () => {
    if (!team.length) return;
    const ids = team.map(m => m.id);
    api.getAbsences().then(data => {
      setAllAbs((data||[]).filter(a => ids.includes(a.collaborateur_id) && a.statut !== 'refuse' && a.statut !== 'annule'));
    }).catch(e => console.error('Team calendar error:', e));
  };

  useEffect(() => { reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [team, teamPendingAbs]);

  if (!team.length) return null;

  const prev = () => { if(month===0){setMonth(11);setYear(year-1)}else setMonth(month-1) };
  const next = () => { if(month===11){setMonth(0);setYear(year+1)}else setMonth(month+1) };
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const monthLabel = new Date(year, month, 1).toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
  const feries = getFeriesSet(year);

  const openEdit = (absence, member) => {
    setEditing({ absence, member });
    setForm({
      type: absence.type || Object.keys(absTypes)[0] || 'conge',
      date_debut: absence.date_debut || '',
      date_fin: absence.date_fin || '',
      demi_journee: absence.demi_journee || '',
      commentaire: absence.commentaire || '',
    });
    setRefuseMotif('');
  };

  const close = () => { setEditing(null); setRefuseMotif(''); };

  const bumpParent = () => { if (onAbsenceUpdate) onAbsenceUpdate(); };

  const save = async () => {
    if (!editing) return;
    if (!form.date_debut || !form.date_fin) { showToast('Veuillez renseigner les dates.'); return; }
    if (form.date_fin < form.date_debut) { showToast('Date de fin antérieure à la date de début.'); return; }
    setSaving(true);
    try {
      await api.updateAbsence(editing.absence.id, {
        type: form.type,
        date_debut: form.date_debut,
        date_fin: form.date_fin,
        demi_journee: form.demi_journee || null,
        commentaire: form.commentaire || null,
      });
      showToast('Absence mise à jour');
      close();
      reload();
      bumpParent();
    } catch(e) { showToast('Erreur : ' + e.message); }
    setSaving(false);
  };

  const approve = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await api.updateAbsence(editing.absence.id, {
        statut: 'approuve',
        approved_by: managerName,
        approved_at: new Date().toISOString(),
      });
      showToast('Demande approuvée');
      close();
      reload();
      bumpParent();
    } catch(e) { showToast('Erreur : ' + e.message); }
    setSaving(false);
  };

  const refuse = async () => {
    if (!editing) return;
    if (!refuseMotif.trim()) { showToast('Indique un motif de refus.'); return; }
    setSaving(true);
    try {
      await api.updateAbsence(editing.absence.id, {
        statut: 'refuse',
        motif_refus: refuseMotif.trim(),
        approved_by: managerName,
        approved_at: new Date().toISOString(),
      });
      showToast('Demande refusée, le collab est notifié');
      close();
      reload();
      bumpParent();
    } catch(e) { showToast('Erreur : ' + e.message); }
    setSaving(false);
  };

  const confirmDelete = async () => {
    if (!deleteId) return;
    try {
      await api.deleteAbsence(deleteId);
      showToast('Absence supprimée');
      setDeleteId(null);
      close();
      reload();
      bumpParent();
    } catch(e) { showToast('Erreur : ' + e.message); setDeleteId(null); }
  };

  return (
    <div className="card" style={{marginBottom:20,padding:16}}>
      <div style={{fontSize:'0.78rem',fontWeight:700,textTransform:'uppercase',color:'var(--pink)',marginBottom:12,display:'flex',alignItems:'center',gap:8}}>
        📅 Planning équipe
        <span style={{flex:1,height:1,background:'var(--lavender)'}} />
      </div>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12}}>
        <button className="btn btn-ghost btn-sm" onClick={prev}>←</button>
        <span style={{fontWeight:700,color:'var(--navy)',fontSize:'0.95rem',textTransform:'capitalize'}}>{monthLabel}</span>
        <button className="btn btn-ghost btn-sm" onClick={next}>→</button>
      </div>
      <div style={{overflowX:'auto'}}>
        <table style={{fontSize:'0.72rem',width:'100%',borderCollapse:'collapse'}}>
          <thead><tr><th style={{textAlign:'left',padding:'4px 8px',position:'sticky',left:0,background:'var(--white)',zIndex:1}}>Membre</th>
            {Array.from({length:daysInMonth},(_,i)=>{
              const dow = new Date(year,month,i+1).getDay();
              const isWE = dow===0||dow===6;
              const ds = `${year}-${String(month+1).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`;
              const isFerie = feries.has(ds);
              return <th key={i} style={{padding:'2px 4px',textAlign:'center',color:isWE||isFerie?'var(--lavender)':'var(--muted)',fontWeight:isWE||isFerie?400:700}}>{i+1}</th>;
            })}
          </tr></thead>
          <tbody>{team.map(c => {
            const abs = allAbs.filter(a=>a.collaborateur_id===c.id);
            return <tr key={c.id}><td style={{padding:'4px 8px',fontWeight:600,whiteSpace:'nowrap',color:'var(--navy)',position:'sticky',left:0,background:'var(--white)',zIndex:1}}>{c.prenom}</td>
              {Array.from({length:daysInMonth},(_,d)=>{
                const ds = `${year}-${String(month+1).padStart(2,'0')}-${String(d+1).padStart(2,'0')}`;
                const dow = new Date(year,month,d+1).getDay();
                const isWE = dow===0||dow===6;
                const isFerie = feries.has(ds);
                const a = abs.find(x=>ds>=x.date_debut&&ds<=x.date_fin);
                let bg = isWE||isFerie?'var(--lavender)':'transparent';
                let title = isFerie?'Jour férié':'';
                const clickable = !!a && !isWE && !isFerie;
                if(clickable) {
                  bg = a.statut==='approuve'?'#22C55E':'#F97316';
                  title = `${absTypes[a.type]?.label || a.type}, ${fmtDate(a.date_debut)} au ${fmtDate(a.date_fin)}, ${a.statut==='approuve'?'approuvé':'en attente'}. Clic pour modifier.`;
                }
                return <td
                  key={d}
                  title={title}
                  onClick={clickable ? ()=>openEdit(a, c) : undefined}
                  style={{padding:2,textAlign:'center',background:bg,borderRadius:2,minWidth:18,cursor:clickable?'pointer':'default'}}
                />;
              })}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div style={{display:'flex',gap:16,marginTop:10,fontSize:'0.7rem',color:'var(--muted)',flexWrap:'wrap'}}>
        <span><span style={{display:'inline-block',width:12,height:12,background:'#22C55E',borderRadius:2,verticalAlign:'middle',marginRight:4}} />Approuvé</span>
        <span><span style={{display:'inline-block',width:12,height:12,background:'#F97316',borderRadius:2,verticalAlign:'middle',marginRight:4}} />En attente</span>
        <span><span style={{display:'inline-block',width:12,height:12,background:'var(--lavender)',borderRadius:2,verticalAlign:'middle',marginRight:4}} />Weekend / férié</span>
        <span style={{marginLeft:'auto',opacity:0.8}}>💡 Clique une case colorée pour approuver, refuser ou modifier.</span>
      </div>

      {/* Modal d'édition / validation */}
      {editing && (
        <Modal open={true} onClose={close} title="Absence équipe">
          <div style={{padding:'4px 4px 0'}}>
            <div style={{fontSize:'1rem',fontWeight:700,color:'var(--navy)',marginBottom:4}}>{editing.member.prenom} {editing.member.nom}</div>
            <div style={{display:'flex',gap:8,alignItems:'center',marginBottom:16}}>
              <Badge type={editing.absence.statut==='approuve'?'green':'orange'}>
                {editing.absence.statut==='approuve'?'Approuvée':'En attente'}
              </Badge>
              {editing.absence.demandee_le && <span style={{fontSize:'0.72rem',color:'var(--muted)'}}>Demandée le {fmtDate(editing.absence.created_at)}</span>}
            </div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:12}}>
              <label style={{fontSize:'0.78rem',color:'var(--navy)',fontWeight:600}}>
                Du
                <input type="date" value={form.date_debut} onChange={e=>setForm(f=>({...f,date_debut:e.target.value}))}
                  style={{display:'block',width:'100%',padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',fontSize:'0.88rem',marginTop:4,fontFamily:'inherit'}} />
              </label>
              <label style={{fontSize:'0.78rem',color:'var(--navy)',fontWeight:600}}>
                Au
                <input type="date" value={form.date_fin} onChange={e=>setForm(f=>({...f,date_fin:e.target.value}))}
                  style={{display:'block',width:'100%',padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',fontSize:'0.88rem',marginTop:4,fontFamily:'inherit'}} />
              </label>
            </div>
            <label style={{fontSize:'0.78rem',color:'var(--navy)',fontWeight:600,display:'block',marginBottom:12}}>
              Type
              <select value={form.type} onChange={e=>setForm(f=>({...f,type:e.target.value}))}
                style={{display:'block',width:'100%',padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',fontSize:'0.88rem',marginTop:4,fontFamily:'inherit'}}>
                {Object.entries(absTypes).map(([k,v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            <label style={{fontSize:'0.78rem',color:'var(--navy)',fontWeight:600,display:'block',marginBottom:12}}>
              Demi-journée (si applicable)
              <select value={form.demi_journee} onChange={e=>setForm(f=>({...f,demi_journee:e.target.value}))}
                style={{display:'block',width:'100%',padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',fontSize:'0.88rem',marginTop:4,fontFamily:'inherit'}}>
                <option value="">Journée entière</option>
                <option value="matin">Matin</option>
                <option value="apres-midi">Après-midi</option>
              </select>
            </label>
            <label style={{fontSize:'0.78rem',color:'var(--navy)',fontWeight:600,display:'block',marginBottom:16}}>
              Commentaire
              <textarea value={form.commentaire} onChange={e=>setForm(f=>({...f,commentaire:e.target.value}))} rows={2}
                style={{display:'block',width:'100%',padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',fontSize:'0.88rem',marginTop:4,fontFamily:'inherit',resize:'vertical'}} />
            </label>

            {/* Zone refus : apparaît si l'on tape un motif */}
            {editing.absence.statut === 'en_attente' && (
              <label style={{fontSize:'0.78rem',color:'var(--text-danger)',fontWeight:600,display:'block',marginBottom:12}}>
                Motif de refus (optionnel, requis pour refuser)
                <input type="text" value={refuseMotif} onChange={e=>setRefuseMotif(e.target.value)}
                  placeholder="Ex : période de forte charge, refusé en concertation"
                  style={{display:'block',width:'100%',padding:'6px 10px',borderRadius:8,border:'1.5px solid var(--lavender)',fontSize:'0.88rem',marginTop:4,fontFamily:'inherit'}} />
              </label>
            )}

            <div style={{display:'flex',flexWrap:'wrap',gap:8,justifyContent:'space-between',alignItems:'center',marginTop:16,paddingTop:12,borderTop:'1px solid var(--lavender)'}}>
              <button className="btn btn-ghost btn-sm" onClick={()=>setDeleteId(editing.absence.id)} disabled={saving} style={{color:'var(--text-danger)'}}>🗑 Supprimer</button>
              <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
                <button className="btn btn-ghost btn-sm" onClick={close} disabled={saving}>Fermer</button>
                {editing.absence.statut === 'en_attente' && (
                  <button className="btn btn-danger btn-sm" onClick={refuse} disabled={saving || !refuseMotif.trim()}>Refuser</button>
                )}
                {editing.absence.statut === 'en_attente' && (
                  <button className="btn btn-primary btn-sm" onClick={approve} disabled={saving}>Approuver</button>
                )}
                <button className="btn btn-navy btn-sm" onClick={save} disabled={saving}>Enregistrer</button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {deleteId && (
        <ConfirmModal
          open={true}
          message="Supprimer cette absence ? Le collaborateur n'en sera pas notifié automatiquement."
          onClose={()=>setDeleteId(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
}
