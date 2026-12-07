import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '../../services/DataContext';
import { api } from '../../services/api';
import { Avatar, PageHeader, Modal, escapeHtml } from '../../components/UI';
import OrgChart from '../../components/OrgChart';

function TreeNode({ c, childrenMap, depth, navigate }) {
  const children = childrenMap[c.id] || [];
  const isBU = c._isBU;
  const onClick = isBU ? undefined : () => navigate(`/admin/collaborateurs/${c.id}`);
  const label = isBU ? `Équipe ${c.nom}` : `Voir la fiche de ${c.prenom} ${c.nom}`;
  return (
    <div style={{ marginLeft: depth*22, borderLeft: depth?'2px solid var(--lavender)':'none', paddingLeft: depth?14:0, marginTop:8 }}>
      <button type="button" disabled={isBU} onClick={onClick} aria-label={label}
        style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 12px',
          background: isBU ? 'var(--bg-info)' : 'var(--white)', borderRadius:10, marginBottom:6,
          boxShadow:'var(--shadow-sm)', cursor: isBU ? 'default' : 'pointer', transition:'all 0.15s',
          border: isBU ? '1px dashed var(--border-info, var(--lavender))' : 'none', width:'100%', textAlign:'left', fontFamily:'inherit' }}
        onMouseOver={e=>{ if(!isBU) e.currentTarget.style.transform='translateX(3px)'; }}
        onMouseOut={e=>{ e.currentTarget.style.transform=''; }}>
        <Avatar prenom={c.prenom || '🤝'} nom={c.nom} photoUrl={c.photo_url} size={32} />
        <div>
          <div style={{ fontWeight:700, fontSize:'0.82rem', color: isBU ? 'var(--text-info)' : 'var(--navy)' }}>{c.prenom} {c.nom}</div>
          <div style={{ fontSize:'0.7rem', color:'var(--muted)' }}>{c.poste}</div>
        </div>
      </button>
      {children.map(ch => <TreeNode key={ch.id} c={ch} childrenMap={childrenMap} depth={depth+1} navigate={navigate} />)}
    </div>
  );
}

export default function Organigramme({ embedded = false }) {
  const { collabs, showToast, reload } = useData();
  const navigate = useNavigate();
  const [selCollab, setSelCollab] = useState('');
  const [selManager, setSelManager] = useState('');
  const [searchCollab, setSearchCollab] = useState('');
  const [searchManager, setSearchManager] = useState('');
  const [bus, setBus] = useState([]);
  useEffect(() => { api.listBusinessUnits().then(setBus).catch(() => setBus([])); }, []);

  // Salariés et partenaires sont séparés : l'orga hiérarchique n'a de sens
  // que pour les salariés. Les partenaires sont listés en-dessous, groupés
  // par BU, car ils n'ont pas de manager interne.
  const salaries = collabs.filter(c => c.type !== 'partenaire');
  const partenaires = collabs.filter(c => c.type === 'partenaire');

  // Construit l'arbre des salariés. Trois cas font qu'un collab devient
  // racine implicite :
  //  - pas de manager_id (ex: PDG)
  //  - manager_id pointe vers un id inconnu (import partiel, archivé…)
  //  - manager_id === id (self-managed, pattern Lucca pour les top-managers)
  const existingIds = new Set(salaries.map(c => c.id));
  const isValidParent = (c) => c.manager_id && c.manager_id !== c.id && existingIds.has(c.manager_id);
  const childrenMap = {};
  salaries.forEach(c => {
    if (isValidParent(c)) { (childrenMap[c.manager_id] = childrenMap[c.manager_id]||[]).push(c); }
  });
  const roots = salaries
    .filter(c => !isValidParent(c))
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || ''));

  // Partenaires groupés par BU (pour la section du bas)
  const buIndex = Object.fromEntries((bus || []).map(b => [b.id, b.nom]));
  const partenairesByBu = partenaires.reduce((acc, p) => {
    const key = p.bu_id || '__sans_bu';
    (acc[key] = acc[key] || []).push(p);
    return acc;
  }, {});
  const partenairesBuEntries = Object.entries(partenairesByBu)
    .map(([buId, list]) => ({
      buId,
      buName: buId === '__sans_bu' ? 'Sans BU' : (buIndex[buId] || 'BU inconnue'),
      list: list.sort((a, b) => (a.nom || '').localeCompare(b.nom || '')),
    }))
    .sort((a, b) => a.buName.localeCompare(b.buName));

  // Intègre les BU partenaires dans l'orga : chaque BU devient une racine
  // virtuelle (id `bu-<uuid>`) avec les partenaires de la BU comme enfants.
  // OrgChart et TreeNode voient de simples "collabs". onSelect filtre ces
  // racines virtuelles pour éviter de naviguer vers /admin/collaborateurs/bu-...
  const buRoots = partenairesBuEntries.map(({ buId, buName, list }) => ({
    id: `bu-${buId}`,
    prenom: '',
    nom: buName,
    poste: 'Équipe partenaires',
    photo_url: null,
    _isBU: true,
    _list: list,
  }));
  const chartCollabs = [...salaries, ...buRoots, ...partenaires];
  const chartChildrenMap = { ...childrenMap };
  buRoots.forEach(bu => { chartChildrenMap[bu.id] = bu._list; });
  const chartRoots = [...roots, ...buRoots];
  const handleChartSelect = (id) => {
    if (typeof id === 'string' && id.startsWith('bu-')) return;
    navigate(`/admin/collaborateurs/${id}`);
  };

  const filteredCollab = searchCollab.length >= 2 ? collabs.filter(c => (c.prenom+' '+c.nom).toLowerCase().includes(searchCollab.toLowerCase())) : [];
  const filteredManager = searchManager.length >= 2 ? collabs.filter(c => c.id !== selCollab && (c.prenom+' '+c.nom).toLowerCase().includes(searchManager.toLowerCase())) : [];

  const saveRelation = async () => {
    if (!selCollab) { showToast('Choisissez un collaborateur.'); return; }
    if (selCollab === selManager) { showToast('Un collaborateur ne peut pas être son propre manager.'); return; }
    try {
      await api.updateCollaborateur(selCollab, { manager_id: selManager || null });
      await reload();
      setSelCollab(''); setSelManager(''); setSearchCollab(''); setSearchManager('');
      showToast('Relation enregistrée !');
    } catch(e) { showToast('Erreur: '+e.message); }
  };

  const collabName = (id) => { const c = collabs.find(x=>x.id===id); return c ? `${c.prenom} ${c.nom}` : ''; };

  const exportPDF = () => {
    const win = window.open('','_blank');
    if (!win) { showToast('Le popup a été bloqué. Autorisez les popups pour exporter.'); return; }
    const now = new Date();
    const dateStr = now.toLocaleDateString('fr-FR', { day:'2-digit', month:'long', year:'numeric' });
    const timeStr = now.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' });

    const renderNode = (c, depth) => {
      const children = childrenMap[c.id] || [];
      const indent = depth * 28;
      const borderLeft = depth ? 'border-left:2px solid #E2E1E1;' : '';
      const paddingLeft = depth ? 'padding-left:16px;' : '';
      let html = `<div style="margin-left:${indent}px;${borderLeft}${paddingLeft}margin-top:${depth?6:12}px;">`;
      html += `<div style="display:flex;align-items:center;gap:10px;padding:8px 14px;background:#F8F7F6;border-radius:10px;margin-bottom:4px;">`;
      const initials = (c.prenom||'')[0] + (c.nom||'')[0];
      html += `<div style="width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#D9306B,#0000EA);color:white;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.75rem;">${escapeHtml(initials)}</div>`;
      html += `<div><div style="font-weight:700;font-size:0.85rem;color:#05056D;">${escapeHtml(c.prenom)} ${escapeHtml(c.nom)}</div>`;
      html += `<div style="font-size:0.72rem;color:#747472;">${escapeHtml(c.poste||'')}</div></div></div>`;
      children.forEach(ch => { html += renderNode(ch, depth + 1); });
      html += '</div>';
      return html;
    };

    win.document.write(`<html><head><title>Organigramme — Hello Pomelo</title>
    <style>
      body{font-family:Quicksand,Arial,sans-serif;padding:32px 40px;max-width:900px;margin:0 auto;color:#05056D;font-size:14px;line-height:1.5}
      h1{font-size:1.4rem;margin-bottom:2px}
      .meta{font-size:0.82rem;color:#747472;margin-bottom:24px}
      .stats{display:flex;gap:24px;margin-bottom:24px;padding:14px 20px;background:#F8F7F6;border-radius:12px;border-left:4px solid #D9306B}
      .stat-item{text-align:center}.stat-val{font-size:1.3rem;font-weight:700;color:#D9306B}.stat-label{font-size:0.7rem;color:#747472;text-transform:uppercase;font-weight:600}
      @media print{body{padding:16px 20px} .stats{break-inside:avoid}}
    </style></head><body>`);

    // Header
    win.document.write(`<h1>Organigramme</h1>`);
    win.document.write(`<div class="meta">Hello Pomelo · Export du ${dateStr} à ${timeStr}</div>`);

    // Stats
    const nbManagers = new Set(salaries.filter(c=>c.manager_id).map(c=>c.manager_id)).size;
    const nbBu = new Set(collabs.map(c=>c.bu_id).filter(Boolean)).size;
    win.document.write(`<div class="stats">`);
    win.document.write(`<div class="stat-item"><div class="stat-val">${salaries.length}</div><div class="stat-label">Salariés</div></div>`);
    win.document.write(`<div class="stat-item"><div class="stat-val">${partenaires.length}</div><div class="stat-label">Partenaires</div></div>`);
    win.document.write(`<div class="stat-item"><div class="stat-val">${nbManagers}</div><div class="stat-label">Managers</div></div>`);
    win.document.write(`<div class="stat-item"><div class="stat-val">${nbBu}</div><div class="stat-label">BU</div></div>`);
    win.document.write(`</div>`);

    // Tree salariés
    win.document.write(`<h2 style="font-size:1rem;margin:16px 0 8px;color:#111821;">Salariés</h2>`);
    if (roots.length) {
      roots.forEach(r => { win.document.write(renderNode(r, 0)); });
    } else {
      win.document.write(`<p style="color:#747472;font-style:italic;">Aucun salarié.</p>`);
    }

    // Partenaires par BU
    if (partenaires.length) {
      win.document.write(`<h2 style="font-size:1rem;margin:28px 0 8px;color:#111821;">Partenaires</h2>`);
      partenairesBuEntries.forEach(({ buName, list }) => {
        win.document.write(`<div style="font-size:0.78rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#57152C;margin:16px 0 6px;">${escapeHtml(buName)} · ${list.length}</div>`);
        list.forEach(p => {
          win.document.write(`<div style="display:flex;align-items:center;gap:10px;padding:6px 12px;background:#F8F7F6;border-radius:8px;margin-bottom:4px;">`);
          const initials = (p.prenom||'')[0] + (p.nom||'')[0];
          win.document.write(`<div style="width:28px;height:28px;border-radius:50%;background:linear-gradient(135deg,#D9306B,#0000EA);color:white;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.68rem;">${escapeHtml(initials)}</div>`);
          win.document.write(`<div><div style="font-weight:700;font-size:0.82rem;color:#111821;">${escapeHtml(p.prenom)} ${escapeHtml(p.nom)}</div>`);
          win.document.write(`<div style="font-size:0.7rem;color:#747472;">${escapeHtml(p.email||p.poste||'')}</div></div></div>`);
        });
      });
    }

    // Footer
    win.document.write(`<div style="margin-top:40px;font-size:0.75rem;color:#747472;border-top:1px solid #E2E1E1;padding-top:12px;">Organigramme généré le ${dateStr} à ${timeStr} — Hello Pomelo</div>`);
    win.document.write(`</body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 300);
  };

  const [viewMode, setViewMode] = useState('chart'); // chart | tree
  const [editOpen, setEditOpen] = useState(false);

  const closeEdit = () => {
    setEditOpen(false);
    setSelCollab(''); setSelManager(''); setSearchCollab(''); setSearchManager('');
  };
  const saveAndClose = async () => { await saveRelation(); setEditOpen(false); };

  return (
    <div>
      {!embedded && <PageHeader title="Organigramme" subtitle="Hiérarchie de l'équipe" />}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16, gap:10, flexWrap:'wrap' }}>
        <div style={{ display:'flex', gap:6, background:'var(--offwhite)', padding:4, borderRadius:10 }}>
          <button
            onClick={() => setViewMode('chart')}
            style={{ padding:'8px 14px', borderRadius:8, border:'none', fontFamily:'inherit', fontSize:'0.78rem', fontWeight:700, cursor:'pointer',
              background: viewMode==='chart' ? 'var(--pink)' : 'transparent', color: viewMode==='chart' ? 'white' : 'var(--navy)' }}>
            🌳 Vue visuelle
          </button>
          <button
            onClick={() => setViewMode('tree')}
            style={{ padding:'8px 14px', borderRadius:8, border:'none', fontFamily:'inherit', fontSize:'0.78rem', fontWeight:700, cursor:'pointer',
              background: viewMode==='tree' ? 'var(--pink)' : 'transparent', color: viewMode==='tree' ? 'white' : 'var(--navy)' }}>
            📄 Liste
          </button>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button className="btn btn-ghost" onClick={() => setEditOpen(true)} title="Modifier une relation manager / managé">✏️ Modifier une relation</button>
          <button className="btn btn-ghost" onClick={exportPDF}>📄 Exporter en PDF</button>
        </div>
      </div>

      {viewMode === 'chart' && (
        <div style={{ marginBottom:24 }}>
          <OrgChart collabs={chartCollabs} childrenMap={chartChildrenMap} roots={chartRoots} onSelect={handleChartSelect} />
        </div>
      )}

      {viewMode === 'tree' && (
        <div className="card" style={{ marginBottom:24 }}>
          <div className="section-title" style={{marginTop:0}}>Liste hiérarchique</div>
          {chartRoots.length ? chartRoots.map(r => <TreeNode key={r.id} c={r} childrenMap={chartChildrenMap} depth={0} navigate={navigate} />) : <p style={{color:'var(--muted)'}}>Aucun collaborateur</p>}
        </div>
      )}

      {/* Partenaires : hors de la hiérarchie interne, groupés par BU. */}
      {partenaires.length > 0 && (
        <div className="card" style={{ marginBottom:24 }}>
          <div className="section-title" style={{marginTop:0, display:'flex', alignItems:'center', gap:10}}>
            <span>🤝 Partenaires</span>
            <span style={{fontSize:'0.72rem',fontWeight:600,color:'var(--muted)'}}>{partenaires.length} {partenaires.length > 1 ? 'partenaires' : 'partenaire'}</span>
          </div>
          {partenairesBuEntries.map(({ buId, buName, list }) => (
            <div key={buId} style={{marginBottom:18}}>
              <div style={{fontSize:'0.78rem',fontWeight:700,textTransform:'uppercase',letterSpacing:'0.06em',color:'var(--text-info)',marginBottom:8,display:'flex',alignItems:'center',gap:8}}>
                <span style={{padding:'2px 8px',borderRadius:4,background:'var(--bg-info)'}}>{buName}</span>
                <span style={{fontSize:'0.72rem',fontWeight:600,color:'var(--muted)',textTransform:'none',letterSpacing:0}}>{list.length}</span>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill, minmax(220px, 1fr))',gap:8}}>
                {list.map(p => (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => navigate(`/admin/collaborateurs/${p.id}`)}
                    aria-label={`Voir la fiche de ${p.prenom} ${p.nom}`}
                    style={{display:'flex',alignItems:'center',gap:10,padding:'8px 12px',background:'var(--white)',borderRadius:10,border:'1px solid var(--lavender)',cursor:'pointer',textAlign:'left',fontFamily:'inherit',transition:'transform 0.15s, box-shadow 0.15s'}}
                    onMouseOver={e=>{e.currentTarget.style.transform='translateY(-1px)';e.currentTarget.style.boxShadow='var(--shadow-sm)';}}
                    onMouseOut={e=>{e.currentTarget.style.transform='';e.currentTarget.style.boxShadow='';}}
                  >
                    <Avatar prenom={p.prenom} nom={p.nom} photoUrl={p.photo_url} size={32} />
                    <div style={{minWidth:0,flex:1}}>
                      <div style={{fontWeight:700,fontSize:'0.82rem',color:'var(--navy)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{p.prenom} {p.nom}</div>
                      <div style={{fontSize:'0.68rem',color:'var(--muted)',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{p.email || p.poste}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={editOpen} onClose={closeEdit} title="Modifier une relation manager">
        <div style={{ fontSize:'0.82rem', color:'var(--muted)', marginBottom:14 }}>
          Choisissez un collaborateur et désignez son nouveau manager (laissez vide pour en retirer).
        </div>
        <div className="form-field" style={{marginBottom:14}}>
          <label>Collaborateur</label>
          <div style={{position:'relative'}}>
            <input value={searchCollab} onChange={e=>{setSearchCollab(e.target.value);setSelCollab('');}} placeholder="Taper 2 lettres…" autoFocus />
            {selCollab && <div style={{fontSize:'0.78rem',color:'var(--text-success)',fontWeight:700,marginTop:4}}>✓ {collabName(selCollab)}</div>}
            {filteredCollab.length > 0 && !selCollab && <div style={{position:'absolute',top:'100%',left:0,right:0,background:'var(--white)',borderRadius:10,boxShadow:'var(--shadow-lg)',zIndex:10,maxHeight:200,overflowY:'auto',marginTop:4,border:'1px solid var(--lavender)'}}>
              {filteredCollab.map(c=><div key={c.id} onMouseDown={()=>{setSelCollab(c.id);setSearchCollab(c.prenom+' '+c.nom);}} style={{padding:'8px 14px',cursor:'pointer',fontSize:'0.85rem'}} onMouseOver={e=>e.currentTarget.style.background='var(--hover-surface, var(--offwhite))'} onMouseOut={e=>e.currentTarget.style.background='transparent'}>{c.prenom} {c.nom} — {c.poste}</div>)}
            </div>}
          </div>
        </div>
        <div className="form-field" style={{marginBottom:20}}>
          <label>Manager</label>
          <div style={{position:'relative'}}>
            <input value={searchManager} onChange={e=>{setSearchManager(e.target.value);setSelManager('');}} placeholder="Taper 2 lettres (vide = aucun)…" />
            {selManager && <div style={{fontSize:'0.78rem',color:'var(--text-success)',fontWeight:700,marginTop:4}}>✓ {collabName(selManager)}</div>}
            {filteredManager.length > 0 && !selManager && <div style={{position:'absolute',top:'100%',left:0,right:0,background:'var(--white)',borderRadius:10,boxShadow:'var(--shadow-lg)',zIndex:10,maxHeight:200,overflowY:'auto',marginTop:4,border:'1px solid var(--lavender)'}}>
              {filteredManager.map(c=><div key={c.id} onMouseDown={()=>{setSelManager(c.id);setSearchManager(c.prenom+' '+c.nom);}} style={{padding:'8px 14px',cursor:'pointer',fontSize:'0.85rem'}} onMouseOver={e=>e.currentTarget.style.background='var(--hover-surface, var(--offwhite))'} onMouseOut={e=>e.currentTarget.style.background='transparent'}>{c.prenom} {c.nom} — {c.poste}</div>)}
            </div>}
          </div>
        </div>
        <div style={{display:'flex',gap:10,justifyContent:'flex-end'}}>
          <button className="btn btn-ghost" onClick={closeEdit}>Annuler</button>
          <button className="btn btn-primary" onClick={saveAndClose} disabled={!selCollab}>Enregistrer la relation</button>
        </div>
      </Modal>
    </div>
  );
}
