import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader, Avatar, Badge, StatCard, EmptyState, fmtDate } from '../../components/UI';
import { api } from '../../services/api';
import { useAuth } from '../../services/AuthContext';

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
  const { isAdmin } = useAuth();
  const impersonateId = isAdmin ? searchParams.get('impersonate') : null;
  const [data, setData] = useState(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.getMyBu(year, impersonateId).then(setData).catch(() => setData(null)).finally(() => setLoading(false));
  }, [year, impersonateId]);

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

  const { bu, team, projets, kpi } = data;
  const years = [2024, 2025, 2026, 2027];

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '24px', paddingBottom: 48 }}>
      <PageHeader
        title={bu.nom}
        subtitle={`Direction de BU · ${bu.directeur_nom}`}
        actions={
          <select value={year} onChange={e => setYear(Number(e.target.value))}
            style={{ padding: '7px 12px', border: '1.5px solid var(--grey-200)', borderRadius: 8, background: 'var(--white)', color: 'var(--blue-900)', fontFamily: "'Fustat', sans-serif", fontSize: '0.88rem' }}>
            {years.map(y => <option key={y} value={y}>Année {y}</option>)}
          </select>
        }
      />

      {/* KPI année */}
      <div className="mobile-grid-2" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 28 }}>
        <StatCard value={kpi.effectif} label="Effectif" color="pink-500" onClick={() => document.getElementById('equipe-section')?.scrollIntoView({ behavior: 'smooth' })} />
        <StatCard value={kpi.projets_actifs} label="Projets actifs" color="pink-500" onClick={() => document.getElementById('projets-section')?.scrollIntoView({ behavior: 'smooth' })} />
        <StatCard value={`${kpi.jours_prevus.toLocaleString('fr-FR')}j`} label={`Jours prévus ${kpi.year}`} color="pink-500" />
        <StatCard value={`${(kpi.ca_total/1000).toFixed(0)}k€`} label="CA piloté" color="pink-500" />
      </div>

      {kpi.ca_napta > 0 && (
        <div style={{ padding: '10px 14px', background: 'var(--bg-info)', color: 'var(--text-info)', borderRadius: 10, marginBottom: 20, fontSize: '0.82rem' }}>
          💡 CA piloté {kpi.year} : <strong>{kpi.ca_total.toLocaleString('fr-FR')} €</strong> — dont
          natif {kpi.ca_natif.toLocaleString('fr-FR')} €
          et Napta {kpi.ca_napta.toLocaleString('fr-FR')} €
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

      {/* Projets */}
      <div id="projets-section" style={{ marginTop: 40 }}>
        <div className="section-title">Projets ({projets.length})</div>
        {projets.length === 0 ? (
          <EmptyState icon="🎯" text="Aucun projet natif rattaché à cette BU dans l'app." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {projets.map(p => (
              <div key={p.id} className="card" style={{ padding: 14, cursor: 'pointer' }} onClick={() => navigate(`/collab/rapport?projet=${p.id}${impersonateId ? `&impersonate=${impersonateId}` : ''}`)}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div style={{ fontWeight: 500, color: 'var(--blue-900)', fontSize: '0.95rem', fontFamily: "'Fustat', sans-serif" }}>{p.nom}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 2 }}>{p.client || '—'}</div>
                  </div>
                  {p.category_nom && <Badge type="pink">{p.category_nom}</Badge>}
                  <Badge type={p.statut === 'en_cours' ? 'green' : p.statut === 'avant_vente' ? 'orange' : p.statut === 'termine' ? 'navy' : 'gray'}>
                    {(p.statut || '').replace('_', '-')}
                  </Badge>
                  {p.tjm && <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>TJM {Math.round(Number(p.tjm))}€</div>}
                  {p.budget_vendu && <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Budget {Math.round(Number(p.budget_vendu)/1000)}k€</div>}
                  <div style={{ fontSize: '0.72rem', color: 'var(--grey-400)' }}>
                    {p.date_debut ? fmtDate(p.date_debut) : '—'} → {p.date_fin ? fmtDate(p.date_fin) : '…'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'center' }}>
          <button className="btn btn-primary" onClick={() => navigate(`/collab/rapport${impersonateId ? `?impersonate=${impersonateId}` : ''}`)}>Voir le rapport détaillé →</button>
        </div>
      </div>
    </div>
  );
}
