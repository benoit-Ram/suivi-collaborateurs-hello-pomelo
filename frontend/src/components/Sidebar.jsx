import React, { useState, useEffect, useRef, useCallback } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useData } from '../services/DataContext';
import { useAuth } from '../services/AuthContext';
import { api } from '../services/api';
import { Avatar, useKeyboard, useDarkMode } from './UI';
import { APP_VERSION, BUILD_DATE } from '../version';

export default function Sidebar() {
  const { collabs, absences } = useData();
  const { user, logout } = useAuth();
  const [search, setSearch] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [dark, setDark] = useDarkMode();
  const [collapsed, setCollapsed] = useState(localStorage.getItem('hp_sidebar_collapsed')==='true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const searchRef = useRef(null);

  const pendingAbs = absences.filter(a => a.statut === 'en_attente').length;

  useKeyboard('ctrl+k', useCallback(() => { searchRef.current?.focus(); }, []));

  useEffect(() => {
    const isMobile = window.innerWidth <= 768;
    document.documentElement.style.setProperty('--sidebar-w', (collapsed || isMobile) ? '0px' : '240px');
    localStorage.setItem('hp_sidebar_collapsed', collapsed ? 'true' : 'false');
  }, [collapsed]);

  // Reset sidebar-w on resize (mobile ↔ desktop)
  useEffect(() => {
    const onResize = () => {
      const isMobile = window.innerWidth <= 768;
      document.documentElement.style.setProperty('--sidebar-w', (collapsed || isMobile) ? '0px' : '240px');
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [collapsed]);

  // Close sidebar on navigation (mobile)
  const handleNav = (to) => {
    setMobileOpen(false);
    navigate(to);
  };

  const [searchExtra, setSearchExtra] = useState({missions:[],clients:[]});
  useEffect(() => {
    if (search.length < 2) { setSearchExtra({missions:[],clients:[]}); return; }
    const timer = setTimeout(() => {
      Promise.all([api.getMissions(), api.getClients()])
        .then(([m,c]) => setSearchExtra({missions:m||[], clients:c||[]}))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const q = search.toLowerCase();
  const collabResults = search.length >= 2 ? collabs.filter(c => (c.prenom+' '+c.nom+' '+c.poste+' '+(c.email||'')).toLowerCase().includes(q)).slice(0,5) : [];
  const missionResults = search.length >= 2 ? searchExtra.missions.filter(m => (m.nom+(m.clients?.nom||m.client||'')+(m.categorie||'')).toLowerCase().includes(q)).slice(0,3) : [];
  const clientResults = search.length >= 2 ? searchExtra.clients.filter(c => (c.nom+(c.secteur||'')).toLowerCase().includes(q)).slice(0,3) : [];
  const hasResults = collabResults.length > 0 || missionResults.length > 0 || clientResults.length > 0;

  const navItems = [
    { to: '/admin', icon: '🏠', label: 'Tableau de bord', end: true },
    { to: '/admin/collaborateurs', icon: '👥', label: 'Collaborateurs' },
    { to: '/admin/objectifs', icon: '🎯', label: 'Objectifs' },
    { to: '/admin/absences', icon: '🏖️', label: 'Congés', badge: pendingAbs },
    { to: '/admin/annonces', icon: '📣', label: 'Annonces' },
    { to: '/admin/missions', icon: '🚀', label: 'Missions' },
    { to: '/admin/staffing', icon: '📅', label: 'Staffing' },
    { to: '/admin/staffing-requests', icon: '📥', label: 'Demandes staffing' },
    { to: '/admin/rapport', icon: '📊', label: 'Rapport' },
    { to: '/admin/settings', icon: '⚙️', label: 'Paramètres' },
  ];

  const sidebarContent = (
    <>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding: collapsed?'16px 8px':'24px 20px', borderBottom:'1px solid rgba(255,255,255,0.1)' }}>
        <NavLink to="/admin" onClick={()=>setMobileOpen(false)} style={{ textDecoration:'none', flex:1, display:'flex', alignItems:'center', gap:10 }}>
          <img src="/symbol.svg" alt="Hello Pomelo" style={{ height:28, width:28, flexShrink:0 }} />
          {!collapsed && <div style={{ minWidth:0 }}>
            <div style={{ color:'white', fontWeight:500, fontSize:'0.95rem', letterSpacing:'-0.03em', fontFamily:"'Archia', 'Fustat', sans-serif", lineHeight:1 }}>Hello Pomelo</div>
            <div style={{ color:'rgba(255,255,255,0.6)', fontSize:'0.68rem', marginTop:4, fontFamily:"'Fustat', sans-serif", letterSpacing:'0.06em', textTransform:'uppercase' }}>Suivi Collaborateurs</div>
          </div>}
        </NavLink>
        <button type="button" onClick={()=>setCollapsed(!collapsed)} className="hide-on-mobile" style={{background:'none',border:'none',color:'#949492',cursor:'pointer',fontSize:'0.9rem',padding:4,flexShrink:0}} title={collapsed?'Ouvrir le menu':'Réduire le menu'} aria-label={collapsed?'Ouvrir le menu latéral':'Réduire le menu latéral'}>{collapsed?'▶':'◀'}</button>
      </div>

      {!collapsed && <div style={{ padding:'8px 12px', position:'relative' }}>
        <input value={search} onChange={e => { setSearch(e.target.value); setShowResults(true); }}
          onFocus={() => setShowResults(true)}
          onBlur={() => setTimeout(()=>setShowResults(false), 200)}
          ref={searchRef}
          placeholder="🔍 Rechercher... (Ctrl+K)"
          aria-label="Rechercher collaborateurs, clients ou missions"
          type="search"
          style={{ width:'100%', padding:'10px 12px', borderRadius:8, border:'none', fontFamily:'inherit', fontSize:'0.85rem', background:'rgba(255,255,255,0.12)', color:'white', outline:'none' }} />
        {showResults && hasResults && (
          <div role="listbox" aria-label="Résultats de recherche" style={{ position:'absolute', top:'100%', left:12, right:12, background:'var(--white)', borderRadius:10, boxShadow:'var(--shadow-lg)', zIndex:200, maxHeight:350, overflowY:'auto', marginTop:4 }}>
            {collabResults.length > 0 && <>
              <div style={{padding:'6px 14px',fontSize:'0.6rem',fontWeight:700,textTransform:'uppercase',color:'var(--muted)',borderBottom:'1px solid var(--lavender)'}}>👤 Collaborateurs</div>
              {collabResults.map(c => (
                <button key={c.id} type="button" role="option" onMouseDown={() => { handleNav(`/admin/collaborateurs/${c.id}`); setSearch(''); }}
                  style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 14px', cursor:'pointer', transition:'background 0.15s', width:'100%', textAlign:'left', background:'transparent', border:'none', fontFamily:'inherit' }}
                  onMouseOver={e=>e.currentTarget.style.background='var(--hover-surface, #F0F0FF)'} onMouseOut={e=>e.currentTarget.style.background='transparent'}>
                  <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={24} />
                  <div><div style={{fontWeight:700,fontSize:'0.82rem',color:'var(--navy)'}}>{c.prenom} {c.nom}</div><div style={{fontSize:'0.68rem',color:'var(--muted)'}}>{c.poste}</div></div>
                </button>
              ))}
            </>}
            {clientResults.length > 0 && <>
              <div style={{padding:'6px 14px',fontSize:'0.6rem',fontWeight:700,textTransform:'uppercase',color:'var(--muted)',borderBottom:'1px solid var(--lavender)'}}>🏢 Clients</div>
              {clientResults.map(c => (
                <button key={c.id} type="button" role="option" onMouseDown={() => { handleNav('/admin/missions'); setSearch(''); }}
                  style={{ padding:'8px 14px', cursor:'pointer', transition:'background 0.15s', width:'100%', textAlign:'left', background:'transparent', border:'none', fontFamily:'inherit', display:'block' }}
                  onMouseOver={e=>e.currentTarget.style.background='var(--hover-surface, #F0F0FF)'} onMouseOut={e=>e.currentTarget.style.background='transparent'}>
                  <div style={{fontWeight:700,fontSize:'0.82rem',color:'var(--navy)'}}>{c.nom}</div>
                  {c.secteur && <div style={{fontSize:'0.68rem',color:'var(--muted)'}}>{c.secteur}</div>}
                </button>
              ))}
            </>}
            {missionResults.length > 0 && <>
              <div style={{padding:'6px 14px',fontSize:'0.6rem',fontWeight:700,textTransform:'uppercase',color:'var(--muted)',borderBottom:'1px solid var(--lavender)'}}>🚀 Missions</div>
              {missionResults.map(m => (
                <button key={m.id} type="button" role="option" onMouseDown={() => { handleNav('/admin/missions'); setSearch(''); }}
                  style={{ padding:'8px 14px', cursor:'pointer', transition:'background 0.15s', width:'100%', textAlign:'left', background:'transparent', border:'none', fontFamily:'inherit', display:'block' }}
                  onMouseOver={e=>e.currentTarget.style.background='var(--hover-surface, #F0F0FF)'} onMouseOut={e=>e.currentTarget.style.background='transparent'}>
                  <div style={{fontWeight:700,fontSize:'0.82rem',color:'var(--navy)'}}>{m.nom}</div>
                  <div style={{fontSize:'0.68rem',color:'var(--muted)'}}>{m.clients?.nom||m.client||'—'}{m.categorie?' · '+m.categorie:''}</div>
                </button>
              ))}
            </>}
          </div>
        )}
      </div>}

      <div style={{ flex:1, padding:collapsed?'8px 4px':'16px 12px', display:'flex', flexDirection:'column', gap:4 }}>
        {!collapsed && <span style={{ fontSize:'0.65rem', fontWeight:700, textTransform:'uppercase', letterSpacing:'0.1em', color:'#949492', padding:'12px 8px 6px' }}>Navigation</span>}
        {navItems.map(item => (
          <NavLink key={item.to} to={item.to} end={item.end} onClick={()=>setMobileOpen(false)} title={collapsed?item.label:''}
            style={({ isActive }) => ({ display:'flex', alignItems:'center', gap:collapsed?0:10, padding:collapsed?'10px 0':'12px 12px', justifyContent:collapsed?'center':'flex-start', borderRadius:10, cursor:'pointer', transition:'all 0.15s', color: isActive?'#D9306B':'rgba(255,255,255,0.65)', background: isActive?'rgba(255,50,133,0.2)':'transparent', fontSize:'0.88rem', fontWeight:600, textDecoration:'none', fontFamily:'inherit', position:'relative' })}>
            <span style={{ fontSize:collapsed?'1.2rem':'1rem', width:20, textAlign:'center' }}>{item.icon}</span>
            {!collapsed && <span style={{ flex:1 }}>{item.label}</span>}
            {item.badge > 0 && <span style={{ background:'var(--pink)', color:'white', fontSize:'0.6rem', fontWeight:800, padding:'1px 5px', borderRadius:99, position:collapsed?'absolute':'static', top:collapsed?2:undefined, right:collapsed?2:undefined }}>{item.badge}</span>}
            {item.beta && !collapsed && <span style={{ background:'#FDE68A', color:'#92400E', fontSize:'0.5rem', fontWeight:800, padding:'1px 4px', borderRadius:4, marginLeft:'auto' }}>bêta</span>}
          </NavLink>
        ))}
      </div>

      {/* User info — hidden when collapsed */}
      {!collapsed && user && (
        <div style={{ padding:'12px 16px', borderTop:'1px solid rgba(255,255,255,0.1)' }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:10 }}>
            {user.picture ? <img src={user.picture} alt="" style={{ width:32, height:32, borderRadius:'50%', objectFit:'cover' }} />
              : <div style={{ width:32, height:32, borderRadius:'50%', background:'linear-gradient(135deg,#D9306B,#D9306B)', display:'flex', alignItems:'center', justifyContent:'center', color:'white', fontSize:'0.75rem', fontWeight:700 }}>{(user.name||'').split(' ').map(w=>w[0]||'').join('').toUpperCase().slice(0,2)}</div>}
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ color:'white', fontSize:'0.8rem', fontWeight:700, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{user.name}</div>
              <div style={{ color:'#949492', fontSize:'0.65rem', fontWeight:600 }}>{user.isSuperAdmin ? 'Super Admin' : 'Admin'}</div>
            </div>
          </div>
          <div style={{ display:'flex', gap:6 }}>
            <button onClick={() => { setMobileOpen(false); navigate('/collab'); }} style={{ flex:1, padding:'7px 0', borderRadius:8, border:'1px solid rgba(255,255,255,0.15)', background:'transparent', color:'rgba(255,255,255,0.7)', fontSize:'0.7rem', fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>👤 Mon espace</button>
            <button onClick={() => { logout(); navigate('/'); }} style={{ flex:1, padding:'7px 0', borderRadius:8, border:'1px solid rgba(255,255,255,0.15)', background:'transparent', color:'rgba(255,255,255,0.7)', fontSize:'0.7rem', fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>Déconnexion</button>
          </div>
        </div>
      )}
      <div style={{ padding:collapsed?'8px 4px':'8px 16px', borderTop:'1px solid rgba(255,255,255,0.06)', display:'flex', justifyContent:collapsed?'center':'space-between', alignItems:'center' }}>
        {!collapsed && <span style={{ fontSize:'0.55rem', color:'#949492', fontWeight:600 }}>© 2026 · v{APP_VERSION} · {BUILD_DATE}</span>}
        <button type="button" onClick={() => setDark(!dark)} aria-label={dark?'Passer en thème clair':'Passer en thème sombre'} style={{ background:'none', border:'none', fontSize:'1rem', cursor:'pointer' }}>{dark?'☀️':'🌙'}</button>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile hamburger toggle — hidden by default, shown via CSS on mobile */}
      <button type="button" aria-label={mobileOpen?'Fermer le menu':'Ouvrir le menu'} className="sidebar-mobile-toggle" onClick={()=>setMobileOpen(!mobileOpen)} style={{
        position:'fixed', top:12, left:12, zIndex:301,
        width:44, height:44, borderRadius:12, border:'none', cursor:'pointer',
        background: mobileOpen ? 'var(--pink)' : '#111821', color:'white',
        fontSize:'1.2rem', alignItems:'center', justifyContent:'center',
        boxShadow:'0 4px 14px rgba(5,5,109,0.3)'
      }}>
        {mobileOpen ? '✕' : '☰'}
      </button>

      {/* Mobile overlay */}
      {mobileOpen && <div onClick={()=>setMobileOpen(false)} style={{
        position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:199
      }} />}

      {/* Desktop sidebar — hidden via CSS on mobile */}
      {/* Toggle button when collapsed */}
      {collapsed && <button type="button" aria-label="Ouvrir le menu latéral" onClick={()=>setCollapsed(false)} className="sidebar-desktop" style={{ position:'fixed', top:12, left:12, zIndex:101, width:40, height:40, borderRadius:10, border:'none', background:'#111821', color:'white', fontSize:'1.1rem', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 4px 14px rgba(5,5,109,0.3)' }}>☰</button>}

      <nav className="sidebar-desktop" style={{ width:'var(--sidebar-w)', height:'100vh', background:'#111821', display:collapsed?'none':'flex', flexDirection:'column', position:'fixed', left:0, top:0, zIndex:100, transition:'width 0.2s', overflowY:'auto' }}>
        {sidebarContent}
      </nav>

      {/* Mobile sidebar (slide-in) — only rendered when open */}
      {mobileOpen && (
        <nav style={{
          width:'min(280px, 85vw)', minHeight:'100vh', background:'#111821',
          display:'flex', flexDirection:'column',
          position:'fixed', left:0, top:0, zIndex:300,
          boxShadow:'4px 0 24px rgba(0,0,0,0.3)', overflowY:'auto'
        }}>
          <div style={{height:60}} />
          {sidebarContent}
        </nav>
      )}
    </>
  );
}
