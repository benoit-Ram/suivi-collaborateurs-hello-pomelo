import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, Avatar, Badge, StatCard, EmptyState, fmtDate } from '../../components/UI';
import { api } from '../../services/api';
import { useAuth } from '../../services/AuthContext';
import StaffingModifyModal from '../../components/StaffingModifyModal';

/**
 * Vue "Ma BU" pour un directeur de BU.
 * Affiche :
 *  - KPI année : effectif, projets actifs, jours prévus, CA piloté
 *  - Équipe rattachée (collabs avec equipe ~= nom de la BU)
 *  - Projets de la BU (missions.bu_id = BU)
 *
 * Accessible depuis le header collab via le bouton "🏢 Ma BU" quand
 * l'utilisateur dirige au moins une BU.
 */
export default function MyBu() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { isAdmin, user } = useAuth();
  const impersonateId = isAdmin ? searchParams.get('impersonate') : null;
  const [data, setData] = useState(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [modifyMission, setModifyMission] = useState(null);
  const [allCollabs, setAllCollabs] = useState([]);
  const demandeurId = impersonateId || user?.sub || null;

  useEffect(() => {
    setLoading(true);
    api.getMyBu(year, impersonateId).then(setData).catch(() => setData(null)).finally(() => setLoading(false));
  }, [year, impersonateId]);

  useEffect(() => {
    api.getCollaborateurs().then(setAllCollabs).catch(() => setAllCollabs([]));
  }, []);

  const openModify = async (projetId) => {
    try {
      const mission = await api.getMission(projetId);
      setModifyMission(mission);
    } catch (e) {
      alert('Erreur : ' + (e?.message || 'Impossible de charger le projet'));
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '24px' }}>
        <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>Chargement…</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '24px' }}>
        <EmptyState icon="🏢" text="Tu n'es directeur d'aucune Business Unit. Cette page est réservée aux directeurs de BU." />
      </div>
    );
  }

  const { bu, team, projets, kpi, is_director: isDirector } = data;
  const years = [2024, 2025, 2026, 2027];

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '24px', paddingBottom: 48 }}>
      <PageHeader
        title={bu.nom}
        subtitle={isDirector ? `Direction de BU · ${bu.directeur_nom}` : `Business Unit · Directeur : ${bu.directeur_nom}`}
        actions={
          <select value={year} onChange={e => setYear(Number(e.target.value))}
            style={{ padding: '7px 12px', border: '1.5px solid var(--grey-200)', borderRadius: 8, background: 'var(--white)', color: 'var(--blue-900)', fontFamily: "'Fustat', sans-serif", fontSize: '0.88rem' }}>
            {years.map(y => <option key={y} value={y}>Année {y}</option>)}
          </select>
        }
      />

      {/* KPI année — finances uniquement pour le directeur */}
      <div className="mobile-grid-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 28 }}>
        <StatCard value={kpi.effectif} label="Effectif" color="pink-500" onClick={() => document.getElementById('equipe-section')?.scrollIntoView({ behavior: 'smooth' })} />
        <StatCard value={kpi.projets_actifs} label="Projets actifs" color="pink-500" onClick={() => document.getElementById('projets-section')?.scrollIntoView({ behavior: 'smooth' })} />
        <StatCard value={`${kpi.jours_prevus.toLocaleString('fr-FR')}j`} label={`Jours prévus ${kpi.year}`} color="pink-500" />
        {isDirector && <StatCard value={`${(kpi.ca_total/1000).toFixed(0)}k€`} label="CA piloté" color="pink-500" />}
      </div>

      {isDirector && kpi.ca_napta > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--bg-info)', color: 'var(--text-info)', borderRadius: 10, marginBottom: 20, fontSize: '0.82rem' }}>
          💡 CA piloté {kpi.year} : <strong>{kpi.ca_total.toLocaleString('fr-FR')} €</strong> — dont
          natif {kpi.ca_natif.toLocaleString('fr-FR')} €
          et Napta {kpi.ca_napta.toLocaleString('fr-FR')} €
        </div>
      )}

      {/* Staffing BU — calendrier simple par consultant × semaines */}
      <BuStaffingCalendar bu={bu} team={team} projets={projets} year={year} />

      {!isDirector && (
        <div style={{ padding: '10px 14px', background: 'var(--grey-50)', color: 'var(--muted)', borderRadius: 10, marginBottom: 20, fontSize: '0.78rem' }}>
          🔒 Les données financières (TJM, budget, CA) sont réservées au directeur de la BU.
        </div>
      )}

      {/* Équipe */}
      <div id="equipe-section" style={{ marginTop: 32 }}>
        <div className="section-title">Équipe ({team.length})</div>
        {team.length === 0 ? (
          <EmptyState icon="👥" text="Aucun collaborateur rattaché à cette BU." />
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {team.map(c => (
              <div key={c.id} className="card"
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, cursor: 'pointer', transition: 'transform 0.15s, box-shadow 0.15s' }}
                onMouseOver={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = 'var(--shadow-md)'; }}
                onMouseOut={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = 'var(--shadow-sm)'; }}
              >
                <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={44} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.9rem', fontFamily: "'Fustat', sans-serif", lineHeight: 1.1 }}>{c.prenom} {c.nom}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 4 }}>{c.poste || '—'}</div>
                  {c.bureau && <div style={{ fontSize: '0.7rem', color: 'var(--grey-400)', marginTop: 2 }}>📍 {c.bureau}</div>}
                </div>
                {c.cjm_defaut && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--muted)', textAlign: 'right' }}>
                    <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontFamily: "'Archia', sans-serif" }}>{Math.round(Number(c.cjm_defaut))}€</div>
                    <div style={{ fontSize: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}>CJM</div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* (placeholder) Projets */}
      <div id="projets-section" style={{ marginTop: 40 }}>
        <div className="section-title">Projets ({projets.length})</div>
        {projets.length === 0 ? (
          <EmptyState icon="🎯" text="Aucun projet natif rattaché à cette BU dans l'app." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {projets.map(p => (
              <div key={p.id} className="card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 180, cursor: 'pointer' }} onClick={() => navigate(`/collab/rapport?projet=${p.id}${impersonateId ? `&impersonate=${impersonateId}` : ''}`)}>
                    <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.95rem', fontFamily: "'Fustat', sans-serif" }}>{p.nom}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 2 }}>{p.client || '—'}</div>
                  </div>
                  {p.category_nom && <Badge type="pink">{p.category_nom}</Badge>}
                  <Badge type={p.statut === 'en_cours' ? 'green' : p.statut === 'avant_vente' ? 'orange' : p.statut === 'termine' ? 'navy' : 'gray'}>
                    {(p.statut || '').replace('_', '-')}
                  </Badge>
                  {isDirector && p.tjm && <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>TJM {Math.round(Number(p.tjm))}€</div>}
                  {isDirector && p.budget_vendu && <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Budget {Math.round(Number(p.budget_vendu)/1000)}k€</div>}
                  <div style={{ fontSize: '0.72rem', color: 'var(--grey-400)' }}>
                    {p.date_debut ? fmtDate(p.date_debut) : '—'} → {p.date_fin ? fmtDate(p.date_fin) : '…'}
                  </div>
                  <button className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} onClick={() => openModify(p.id)} title="Proposer une modification de staffing">
                    ✏️ Modifier staffing
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'center' }}>
          <button className="btn btn-primary" onClick={() => navigate(`/collab/rapport${impersonateId ? `?impersonate=${impersonateId}` : ''}`)}>Voir le rapport détaillé →</button>
        </div>
      </div>

      <StaffingModifyModal
        open={!!modifyMission}
        onClose={() => setModifyMission(null)}
        mission={modifyMission}
        collabs={allCollabs}
        demandeurId={demandeurId}
        onSubmitted={() => alert('✓ Demande envoyée à l\'admin')}
      />
    </div>
  );
}

// ─── CALENDRIER DE STAFFING BU ─────────────────────────────────────────────
// Pivot consultant × mois des jours staffés sur les projets de la BU.
// Combine assignments natifs + lignes Napta synthétiques ; sans aucune
// information financière, utilisable par toute l'équipe.

function monthKey(d) { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function monthLabel(key) { const [y,m]=key.split('-').map(Number); return new Date(y, m-1, 1).toLocaleDateString('fr-FR',{month:'short'}); }
function daysInMonth(key) { const [y,m]=key.split('-').map(Number); return new Date(y, m, 0).getDate(); }
function workDaysInMonth(key) {
  const [y,m]=key.split('-').map(Number);
  let c=0; const dim=new Date(y,m,0).getDate();
  for (let d=1; d<=dim; d++) { const g=new Date(y,m-1,d).getDay(); if (g!==0 && g!==6) c++; }
  return c;
}
function overlapDaysByMonth(dateDebut, dateFin, year) {
  // Pour chaque mois de l'année, retourne la fraction de jours ouvrés chevauchés.
  const out = {};
  const yStart = new Date(year, 0, 1);
  const yEnd = new Date(year, 11, 31);
  const start = dateDebut ? new Date(dateDebut) : yStart;
  const end = dateFin ? new Date(dateFin) : yEnd;
  const effStart = start > yStart ? start : yStart;
  const effEnd = end < yEnd ? end : yEnd;
  if (effStart > effEnd) return out;
  for (let m = 0; m < 12; m++) {
    const mStart = new Date(year, m, 1);
    const mEnd = new Date(year, m+1, 0);
    const from = mStart > effStart ? mStart : effStart;
    const to = mEnd < effEnd ? mEnd : effEnd;
    if (from > to) continue;
    let wd = 0;
    for (let d = new Date(from); d <= to; d.setDate(d.getDate()+1)) {
      const g = d.getDay(); if (g !== 0 && g !== 6) wd++;
    }
    out[`${year}-${String(m+1).padStart(2,'0')}`] = wd;
  }
  return out;
}

function BuStaffingCalendar({ bu, team, projets, year }) {
  const [assignments, setAssignments] = useState(null);
  const [synth, setSynth] = useState(null);
  const [internCatId, setInternCatId] = useState(null);
  // Jours (par défaut) ou % de capacité du mois.
  const [unit, setUnit] = useState(() => {
    try { return localStorage.getItem('hp_staffing_unit') === 'pct' ? 'pct' : 'jours'; } catch { return 'jours'; }
  });
  const toggleUnit = () => {
    const next = unit === 'jours' ? 'pct' : 'jours';
    setUnit(next);
    try { localStorage.setItem('hp_staffing_unit', next); } catch { /* ignore */ }
  };

  useEffect(() => {
    Promise.all([
      api.getAssignments().catch(() => []),
      api.naptaSyntheticAssignments(year).catch(() => []),
      api.listCategories().catch(() => []),
    ]).then(([a, s, cats]) => {
      setAssignments(a || []);
      setSynth(s || []);
      const inter = (cats || []).find(c => c.nom === 'Projet interne');
      setInternCatId(inter ? inter.id : null);
    });
  }, [year]);

  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i+1).padStart(2,'0')}`);
  // Staffing = projets facturables (Projet clients / Appel d'offre). Les projets
  // internes ne comptent pas.
  const billableProjets = (projets || []).filter(p => !internCatId || p.category_id !== internCatId);
  const missionIds = new Set(billableProjets.map(p => p.id));
  const teamIds = new Set((team || []).map(c => c.id));

  // Agrégation : {collabId: {monthKey: jours}}
  const grid = {};
  team.forEach(c => { grid[c.id] = {}; months.forEach(m => { grid[c.id][m] = 0; }); });

  const addDays = (collabId, monthKey, days) => {
    if (!grid[collabId]) return;
    if (grid[collabId][monthKey] === undefined) return;
    grid[collabId][monthKey] += days;
  };

  // Assignments natifs sur les missions de la BU
  (assignments || []).forEach(a => {
    if (!missionIds.has(a.mission_id)) return;
    if (!teamIds.has(a.collaborateur_id)) return;
    const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
    const dayFrac = jpSem / 5;
    const overlap = overlapDaysByMonth(a.date_debut, a.date_fin, year);
    Object.entries(overlap).forEach(([m, wd]) => addDays(a.collaborateur_id, m, wd * dayFrac));
  });

  // Napta synthétique : filtre par nom BU (mission.bu_nom contient bu.nom)
  (synth || []).forEach(a => {
    if (!teamIds.has(a.collaborateur_id)) return;
    const mission = a.mission;
    const matches = mission && (mission.bu_id === bu.id || (mission.bu_nom || '').toLowerCase() === (bu.nom || '').toLowerCase());
    if (!matches) return;
    const jpSem = Number(a.jours_par_semaine || (Number(a.taux_staffing || 0) / 100 * 5));
    const dayFrac = jpSem / 5;
    const overlap = overlapDaysByMonth(a.date_debut, a.date_fin, year);
    Object.entries(overlap).forEach(([m, wd]) => addDays(a.collaborateur_id, m, wd * dayFrac));
  });

  // Coloration selon % du mois staffé
  const colorFor = (j, m) => {
    const cap = workDaysInMonth(m);
    const pct = cap > 0 ? (j / cap) : 0;
    if (j === 0) return { bg: 'transparent', c: 'var(--grey-300)' };
    if (pct < 0.5) return { bg: 'var(--warning-50)', c: 'var(--warning-700)' };
    if (pct <= 1.2) return { bg: 'var(--success-50)', c: 'var(--success-700)' };
    return { bg: 'var(--bg-info)', c: 'var(--text-info)' };
  };

  const totalByCollab = (c) => months.reduce((s, m) => s + (grid[c.id]?.[m] || 0), 0);

  const fmtVal = (j, m) => {
    if (j <= 0) return '—';
    if (unit === 'pct') {
      const cap = workDaysInMonth(m);
      return cap > 0 ? `${Math.round((j / cap) * 100)}%` : '—';
    }
    return j.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
  };

  return (
    <div style={{ marginTop: 32 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="section-title" style={{ margin: 0 }}>Calendrier de staffing {year}</div>
        <button onClick={toggleUnit} className="btn btn-ghost btn-sm" style={{ fontSize: '0.72rem' }} title="Basculer jours ↔ %">
          {unit === 'jours' ? '📊 Jours' : '% Capacité'} ⇄
        </button>
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginBottom: 10, marginTop: 6 }}>
        {unit === 'jours'
          ? `Jours staffés par mois sur les projets facturables de la BU (${billableProjets.length} sur ${projets.length} projets). Les projets internes ne sont pas comptés.`
          : `% de la capacité mensuelle staffée sur les projets facturables (${billableProjets.length} sur ${projets.length} projets).`}
      </div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.78rem', minWidth: 760 }}>
            <thead>
              <tr>
                <th style={{ padding: '10px 14px', textAlign: 'left', position: 'sticky', left: 0, background: 'var(--grey-50)', zIndex: 2, minWidth: 180, borderBottom: '2px solid var(--grey-100)' }}>Consultant</th>
                {months.map(m => (
                  <th key={m} style={{ padding: '8px 6px', textAlign: 'center', color: 'var(--grey-600)', fontSize: '0.64rem', textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: '2px solid var(--grey-100)', background: 'var(--grey-50)', minWidth: 48 }}>{monthLabel(m)}</th>
                ))}
                <th style={{ padding: '8px 10px', textAlign: 'right', color: 'var(--blue-900)', borderBottom: '2px solid var(--grey-100)', background: 'var(--grey-50)', borderLeft: '2px solid var(--blue-900)', minWidth: 68 }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {team.length === 0 ? (
                <tr><td colSpan={months.length + 2} style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Aucun collaborateur rattaché</td></tr>
              ) : team.map(c => {
                const total = totalByCollab(c);
                return (
                  <tr key={c.id}>
                    <td style={{ padding: '8px 14px', position: 'sticky', left: 0, background: 'var(--white)', boxShadow: '1px 0 0 var(--grey-100)', borderBottom: '1px solid var(--grey-100)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Avatar prenom={c.prenom} nom={c.nom} photoUrl={c.photo_url} size={28} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.82rem' }}>{c.prenom} {c.nom}</div>
                          {c.poste && <div style={{ fontSize: '0.66rem', color: 'var(--muted)' }}>{c.poste}</div>}
                        </div>
                      </div>
                    </td>
                    {months.map(m => {
                      const j = grid[c.id]?.[m] || 0;
                      const { bg, c: col } = colorFor(j, m);
                      return (
                        <td key={m} style={{ padding: '6px 4px', textAlign: 'center', borderBottom: '1px solid var(--grey-100)', fontVariantNumeric: 'tabular-nums' }}>
                          <div style={{ background: bg, color: col, borderRadius: 6, padding: '4px 0', fontWeight: 500, fontSize: '0.78rem' }}>
                            {fmtVal(j, m)}
                          </div>
                        </td>
                      );
                    })}
                    <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 500, fontVariantNumeric: 'tabular-nums', color: 'var(--blue-900)', borderLeft: '2px solid var(--blue-900)', borderBottom: '1px solid var(--grey-100)', background: 'var(--grey-50)' }}>
                      {total.toFixed(2).replace(/\.?0+$/, '').replace('.', ',')}j
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, marginTop: 10, fontSize: '0.7rem', color: 'var(--muted)', flexWrap: 'wrap' }}>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--warning-50)', borderRadius: 3, marginRight: 4, verticalAlign: 'middle' }} /> &lt; 50% du mois</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--success-50)', borderRadius: 3, marginRight: 4, verticalAlign: 'middle' }} /> 50 – 120%</span>
        <span><span style={{ display: 'inline-block', width: 10, height: 10, background: 'var(--bg-info)', borderRadius: 3, marginRight: 4, verticalAlign: 'middle' }} /> Sur-staffing</span>
      </div>
    </div>
  );
}
