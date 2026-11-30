import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useData } from '../../services/DataContext';
import { PageHeader, Badge, Avatar, Modal } from '../../components/UI';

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
  const [filter, setFilter] = useState('en_attente');
  const [refusing, setRefusing] = useState(null);
  const [refusMotif, setRefusMotif] = useState('');

  const load = () => {
    setRequests(null);
    api.getStaffingRequests(filter ? { statut: filter } : {}).then(setRequests).catch(() => setRequests([]));
  };
  useEffect(load, [filter]);

  const approve = async (id) => {
    try { await api.approveStaffingRequest(id); showToast('Demande approuvée · assignment créé'); load(); }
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
        {[['', 'Toutes'], ['en_attente', 'En attente'], ['approuve', 'Acceptées'], ['refuse', 'Rejetées'], ['annule', 'Annulées']].map(([v, l]) => (
          <button
            key={v}
            onClick={() => setFilter(v)}
            style={{
              padding: '8px 14px', borderRadius: 8, border: 'none', fontFamily: 'inherit', cursor: 'pointer',
              background: filter === v ? 'var(--pink)' : 'var(--offwhite)',
              color: filter === v ? 'white' : 'var(--navy)',
              fontWeight: 700, fontSize: '0.82rem',
            }}
          >{l}</button>
        ))}
      </div>

      {requests === null ? <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Chargement...</div>
       : requests.length === 0 ? (
        <div className="card" style={{ padding: 30, textAlign: 'center' }}>
          <div style={{ fontSize: '2rem' }}>📥</div>
          <div style={{ color: 'var(--navy)', fontWeight: 700, marginTop: 8 }}>Aucune demande {filter && `(${filter})`}</div>
        </div>
       ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {requests.map(r => <RequestCard key={r.id} r={r} onApprove={() => approve(r.id)} onRefuse={() => setRefusing(r.id)} />)}
        </div>
       )}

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
  const statusColor = r.statut === 'en_attente' ? 'orange' : r.statut === 'approuve' ? 'green' : 'red';
  return (
    <div className="card" style={{ padding: 14, borderLeft: `4px solid var(--${statusColor === 'orange' ? 'orange' : statusColor === 'green' ? 'green' : 'red'})` }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4, flexWrap: 'wrap' }}>
            <Badge type={isPoste ? 'navy' : 'pink'}>{isPoste ? '💼 POSTE' : '👤 PERSONNE'}</Badge>
            {r.action && r.action !== 'creation' && (
              <Badge type={r.action === 'suppression' ? 'red' : 'orange'}>
                {r.action === 'suppression' ? '🗑️ Suppression' : '✏️ Modification'}
              </Badge>
            )}
            {(!r.action || r.action === 'creation') && <Badge type="navy">➕ Staffing créé</Badge>}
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
            <div style={{ color: 'var(--muted)', marginTop: 4 }}>
              📅 {r.date_debut || '?'} → {r.date_fin || '…'}
              {' · '}{r.jours_par_semaine ? `${Number(r.jours_par_semaine)}j/sem` : ''}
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
