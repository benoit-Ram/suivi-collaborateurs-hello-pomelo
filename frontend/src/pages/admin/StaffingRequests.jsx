import React, { useEffect, useState, useMemo } from 'react';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';
import { PageHeader, Badge, Avatar, Modal, fmtDate } from '../../components/UI';

/**
 * Admin — Inbox des demandes de staffing (Phase 4).
 *
 * Owner / Directeur BU créent des demandes (type=poste ou type=personne).
 * Admin les traite ici : approuver crée automatiquement un assignment sur la mission,
 * refuser demande un motif.
 */
export default function StaffingRequests() {
  const { collabs, showToast } = useData();
  const [requests, setRequests] = useState(null);
  const [allRequests, setAllRequests] = useState([]);
  const [filter, setFilter] = useState('en_attente');
  const [refusing, setRefusing] = useState(null);
  const [refusMotif, setRefusMotif] = useState('');
  const [approveModal, setApproveModal] = useState(null); // request being approved

  const load = () => {
    setRequests(null);
    // Charge toutes les demandes pour les compteurs par tab, et filtre côté affichage.
    api.getStaffingRequests({}).then(rows => {
      setAllRequests(rows || []);
      setRequests((rows || []).filter(r => !filter || r.statut === filter));
    }).catch(() => { setAllRequests([]); setRequests([]); });
  };
  useEffect(load, [filter]);

  const counts = useMemo(() => {
    const c = { '': allRequests.length, en_attente: 0, approuve: 0, refuse: 0, annule: 0 };
    allRequests.forEach(r => { if (c[r.statut] !== undefined) c[r.statut] += 1; });
    return c;
  }, [allRequests]);

  // Détection de conflit : le collab est-il déjà staffé à plus de 100% sur la période ?
  const conflictFor = (req) => {
    if (!req.collaborateur_id || !req.date_debut) return null;
    const collab = collabs.find(c => c.id === req.collaborateur_id);
    if (!collab) return null;
    const overlaps = allRequests.filter(r =>
      r.id !== req.id &&
      r.statut === 'approuve' &&
      r.collaborateur_id === req.collaborateur_id &&
      (!r.date_fin || !req.date_debut || r.date_fin >= req.date_debut) &&
      (!r.date_debut || !req.date_fin || r.date_debut <= req.date_fin)
    );
    const totalTaux = overlaps.reduce((s, r) => s + (Number(r.taux_demande) || 0), 0) + (Number(req.taux_demande) || 0);
    if (totalTaux > 100) return { collab, total: totalTaux, overlaps };
    return null;
  };

  const approve = async (id) => {
    try { await api.approveStaffingRequest(id); showToast('Demande approuvée · assignment créé'); setApproveModal(null); load(); }
    catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  const confirmRefuse = async () => {
    if (!refusMotif.trim()) return;
    try {
      await api.refuseStaffingRequest(refusing, refusMotif);
      showToast('Demande refusée');
      setRefusing(null); setRefusMotif('');
      load();
    } catch (e) { showToast('⚠️ ' + (e.message || 'Erreur')); }
  };

  return (
    <div>
      <PageHeader title="Demandes de staffing" subtitle="Inbox — valider ou refuser les demandes des owners projet" />

      <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        {[['', 'Toutes'], ['en_attente', 'En attente'], ['approuve', 'Acceptées'], ['refuse', 'Rejetées'], ['annule', 'Annulées']].map(([v, l]) => {
          const n = counts[v] || 0;
          const active = filter === v;
          return (
            <button
              key={v}
              onClick={() => setFilter(v)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '8px 12px', borderRadius: 8, border: 'none', fontFamily: 'inherit', cursor: 'pointer',
                background: active ? 'var(--pink)' : 'var(--offwhite)',
                color: active ? 'white' : 'var(--navy)',
                fontWeight: 700, fontSize: '0.82rem',
              }}
            >
              {l}
              <span style={{
                minWidth: 20, padding: '1px 6px', borderRadius: 10, fontSize: '0.68rem', fontWeight: 800,
                background: active ? 'rgba(255,255,255,0.25)' : (v === 'en_attente' && n > 0 ? 'var(--orange)' : 'var(--lavender)'),
                color: active ? 'white' : (v === 'en_attente' && n > 0 ? 'white' : 'var(--navy)'),
              }}>{n}</span>
            </button>
          );
        })}
      </div>

      {requests === null ? <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>
       : requests.length === 0 ? (
        <div className="card" style={{ padding: 30, textAlign: 'center' }}>
          <div style={{ fontSize: '2rem' }}>📥</div>
          <div style={{ color: 'var(--navy)', fontWeight: 700, marginTop: 8 }}>Aucune demande {filter && `(${filter})`}</div>
        </div>
       ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {requests.map(r => <RequestCard key={r.id} r={r} onApprove={() => setApproveModal(r)} onRefuse={() => setRefusing(r.id)} />)}
        </div>
       )}

      {approveModal && (() => {
        const conflict = conflictFor(approveModal);
        const m = approveModal.missions;
        const collab = approveModal.collaborateurs;
        return (
          <Modal open onClose={() => setApproveModal(null)} title="Confirmer l'approbation">
            <div style={{display:'flex',flexDirection:'column',gap:12}}>
              <div style={{padding:12,background:'var(--offwhite)',borderRadius:10,fontSize:'0.88rem',color:'var(--navy)'}}>
                <div style={{fontWeight:700,marginBottom:4}}>{m?.nom || 'Projet'}</div>
                <div style={{color:'var(--muted)',fontSize:'0.78rem'}}>{m?.clients?.nom || m?.client}</div>
                <div style={{marginTop:8,fontSize:'0.82rem'}}>
                  {approveModal.type === 'poste'
                    ? <>🎯 Besoin : <strong>{approveModal.metier_demande || approveModal.role || '—'}</strong></>
                    : <>👤 <strong>{collab ? `${collab.prenom} ${collab.nom}` : 'Personne'}</strong></>}
                </div>
                <div style={{marginTop:6,color:'var(--muted)',fontSize:'0.78rem'}}>
                  📅 {fmtDate(approveModal.date_debut)} → {fmtDate(approveModal.date_fin)}
                  {approveModal.taux_demande ? ` · ${Number(approveModal.taux_demande)}%` : ''}
                </div>
              </div>
              {conflict && (
                <div style={{padding:12,background:'var(--bg-danger)',color:'var(--text-danger)',borderRadius:10,borderLeft:'4px solid var(--border-danger)',fontSize:'0.85rem'}}>
                  <div style={{fontWeight:700,marginBottom:4}}>⚠ Conflit de staffing</div>
                  <div>{conflict.collab.prenom} {conflict.collab.nom} dépasserait <strong>{conflict.total}%</strong> sur la période ({conflict.overlaps.length} assignment{conflict.overlaps.length>1?'s':''} déjà approuvé{conflict.overlaps.length>1?'s':''}).</div>
                </div>
              )}
              <div style={{fontSize:'0.78rem',color:'var(--muted)',fontStyle:'italic'}}>Un assignment sera créé dans la mission. Opération réversible depuis la fiche projet.</div>
              <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
                <button className="btn btn-ghost" onClick={() => setApproveModal(null)}>Annuler</button>
                <button className="btn btn-primary" onClick={() => approve(approveModal.id)}>{conflict ? 'Approuver malgré tout' : '✓ Confirmer'}</button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {refusing && (
        <Modal open onClose={() => { setRefusing(null); setRefusMotif(''); }} title="Refuser cette demande">
          <div className="form-field">
            <label>Motif du refus *</label>
            <textarea value={refusMotif} onChange={e => setRefusMotif(e.target.value)} rows={3} placeholder="Précisez la raison..." />
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12 }}>
            <button className="btn btn-ghost" onClick={() => { setRefusing(null); setRefusMotif(''); }}>Annuler</button>
            <button className="btn btn-danger" onClick={confirmRefuse} disabled={!refusMotif.trim()}>Refuser</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function RequestCard({ r, onApprove, onRefuse }) {
  const mission = r.missions;
  const collab = r.collaborateurs;
  const demandeur = r.demandeurs;
  const isPoste = r.type === 'poste';
  const isModif = r.type === 'modification';
  const cible = r.assignment_cible;
  const statusColor = r.statut === 'en_attente' ? 'orange' : r.statut === 'approuve' ? 'green' : 'red';
  const fmtJ = (j) => (j == null || j === '' ? '—' : Number(j).toFixed(2).replace(/\.?0+$/, '').replace('.', ','));
  return (
    <div className="card" style={{ padding: 14, borderLeft: `4px solid var(--${statusColor === 'orange' ? 'orange' : statusColor === 'green' ? 'green' : 'red'})` }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4, flexWrap: 'wrap' }}>
            {isModif ? <Badge type="orange">✏️ MODIFICATION</Badge>
              : <Badge type={isPoste ? 'navy' : 'pink'}>{isPoste ? '💼 POSTE' : '👤 PERSONNE'}</Badge>}
            {!isModif && r.action && r.action !== 'creation' && (
              <Badge type={r.action === 'suppression' ? 'red' : 'orange'}>
                {r.action === 'suppression' ? '🗑️ Suppression' : '✏️ Modification'}
              </Badge>
            )}
            {!isModif && (!r.action || r.action === 'creation') && <Badge type="navy">➕ Staffing créé</Badge>}
            <Badge type={statusColor === 'orange' ? 'orange' : statusColor === 'green' ? 'green' : 'red'}>
              {r.statut === 'en_attente' ? 'En attente' : r.statut === 'approuve' ? 'Acceptée' : r.statut === 'annule' ? 'Annulée' : 'Rejetée'}
            </Badge>
          </div>
          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--navy)' }}>{mission?.nom || 'Projet inconnu'}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{mission?.clients?.nom || mission?.client}</div>

          <div style={{ marginTop: 10, fontSize: '0.85rem' }}>
            {isPoste ? (
              <div>🎯 Besoin : <strong>{r.metier_demande || r.role || '—'}</strong></div>
            ) : (
              collab ? <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Avatar prenom={collab.prenom} nom={collab.nom} photoUrl={collab.photo_url} size={24} />
                <strong>{collab.prenom} {collab.nom}</strong>
                <span style={{ color: 'var(--muted)' }}>· {collab.poste}</span>
              </div> : 'Personne non précisée'
            )}
            {isModif && cible && (
              <div style={{ marginTop: 6, padding: 8, background: 'var(--offwhite)', borderRadius: 6, fontSize: '0.78rem', color: 'var(--muted)' }}>
                <div style={{ fontWeight: 700, color: 'var(--navy)', marginBottom: 2 }}>Avant → après</div>
                <div>
                  Jours/sem : <strong>{fmtJ(cible.jours_par_semaine)}</strong> → <strong style={{ color: 'var(--pink)' }}>{fmtJ(r.jours_par_semaine)}</strong>
                </div>
                <div>
                  Dates : {cible.date_debut || '?'} → {cible.date_fin || '…'}
                  {(r.date_debut !== cible.date_debut || r.date_fin !== cible.date_fin) &&
                    <> ⟶ <strong style={{ color: 'var(--pink)' }}>{r.date_debut || '?'} → {r.date_fin || '…'}</strong></>}
                </div>
              </div>
            )}
            <div style={{ color: 'var(--muted)', marginTop: 4 }}>
              📅 {r.date_debut || '?'} → {r.date_fin || '…'}
              {' · '}{r.jours_par_semaine ? `${fmtJ(r.jours_par_semaine)}j/sem` : ''}
              {r.taux_demande ? ` · ${Number(r.taux_demande)}%` : ''}
            </div>
            {r.motif && <div style={{ marginTop: 8, padding: 8, background: 'var(--offwhite)', borderRadius: 6, fontSize: '0.82rem', fontStyle: 'italic' }}>« {r.motif} »</div>}
            {r.motif_refus && <div style={{ marginTop: 8, padding: 8, background: 'var(--bg-danger)', color: 'var(--text-danger)', borderRadius: 6, fontSize: '0.82rem' }}>❌ {r.motif_refus}</div>}
            {demandeur && <div style={{ marginTop: 6, fontSize: '0.72rem', color: 'var(--muted)' }}>Demandée par <strong>{demandeur.prenom} {demandeur.nom}</strong></div>}
          </div>
        </div>
        {r.statut === 'en_attente' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button className="btn btn-primary btn-sm" onClick={onApprove}>✓ Approuver</button>
            <button className="btn btn-danger btn-sm" onClick={onRefuse}>✗ Refuser</button>
          </div>
        )}
      </div>
    </div>
  );
}
