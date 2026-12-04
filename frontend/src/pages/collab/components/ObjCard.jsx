import React from 'react';
import { Badge, STATUS_COLORS, STATUS_LABELS, fmtDate } from '../../../components/UI';

export default function ObjCard({ o, i }) {
  const hist = o.historique || [];
  const borderColor = o.statut === 'atteint' ? 'var(--green)'
    : o.statut === 'non-atteint' ? 'var(--orange)'
    : 'var(--pink)';

  return (
    <div className="card" style={{marginBottom:10,padding:16,borderLeft:`4px solid ${borderColor}`,opacity:o.statut==='atteint'?0.9:1}}>
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:6}}>
        <span style={{background:o.statut==='atteint'?'var(--green)':'var(--pink)',color:'white',borderRadius:'50%',width:24,height:24,display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:'0.75rem',fontWeight:800}}>{o.statut==='atteint'?'✓':i+1}</span>
        <span style={{flex:1,fontWeight:700,color:'var(--navy)'}}>{o.titre}</span>
        <Badge type={STATUS_COLORS[o.statut]}>{STATUS_LABELS[o.statut]}</Badge>
      </div>
      {o.description && <div style={{fontSize:'0.82rem',color:'var(--muted)',marginBottom:8}}>{o.description}</div>}
      {(o.date_debut || o.date_fin) && (
        <div style={{fontSize:'0.72rem',color:'var(--muted)'}}>📅 {fmtDate(o.date_debut)} → {fmtDate(o.date_fin)}</div>
      )}

      {hist.length > 0 && (
        <div style={{marginTop:12}}>
          <div style={{fontSize:'0.72rem',color:'var(--muted)',fontWeight:700,marginBottom:6}}>📜 Historique ({hist.length})</div>
          <div style={{paddingLeft:8,borderLeft:'2px solid var(--lavender)'}}>
            {hist.map((h,idx)=>(
              <div key={idx} style={{marginBottom:6,fontSize:'0.75rem'}}>
                <div style={{fontWeight:700,color:'var(--navy)'}}>{fmtDate(h.date)} — {h.auteur || 'Inconnu'}</div>
                {(h.changes||[]).filter(ch => ch.champ !== 'Progression').map((ch,j)=>(
                  <div key={j} style={{color:'var(--muted)',marginLeft:8}}>
                    {ch.champ === 'Création' ? <span>✨ Création : <strong>{ch.apres}</strong></span>
                      : <span>{ch.champ} : <span style={{textDecoration:'line-through',opacity:0.6}}>{ch.avant}</span> → <strong>{ch.apres}</strong></span>}
                  </div>
                ))}
                {h.commentaire && <div style={{color:'var(--muted)',marginLeft:8,fontStyle:'italic'}}>💬 "{h.commentaire}"</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
