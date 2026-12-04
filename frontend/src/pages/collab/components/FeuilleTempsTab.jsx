import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../../services/api';
import { useData } from '../../../services/DataContext';

/**
 * Feuille de temps — vue hebdomadaire par projet.
 *
 * Le collab voit, pour chaque semaine, la liste des projets sur lesquels il
 * était prévu (données Napta par défaut). Pour chaque projet :
 *   - prévu (j/sem),
 *   - un champ "jours réels" (par défaut = prévu),
 *   - un statut : à valider / validé / modifié / rejeté,
 *   - une note facultative.
 *
 * Les validations sont persistées dans settings sous la clé
 * `feuille_temps:<collab_id>` → { [weekKey]: { [projectKey]: {...} } }.
 */
function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1 - day);
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}
function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;
}
function fmtDay(d) {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}
function parseUtil(v) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : 0;
}
function isInternal(row) {
  const c = (row.client || '').toLowerCase();
  const cat = (row.project_category || '').toLowerCase();
  const bu = (row.business_unit_project || '').toLowerCase();
  return c.includes('interne') || cat.includes('interne') || bu.includes('interne');
}
function fmtJ(n) {
  return Number(n).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

const STATUT_CONFIG = {
  valide:  { label: '✓ Validé',   bg: 'var(--bg-success)', text: 'var(--text-success)' },
  modifie: { label: '✏ Modifié',  bg: 'var(--bg-warning)', text: 'var(--text-warning)' },
  rejete:  { label: '✗ Rejeté',   bg: 'var(--bg-danger)',  text: 'var(--text-danger)'  },
};

export default function FeuilleTempsTab({ currentCollab }) {
  const { showToast } = useData();
  const [weekStart, setWeekStart] = useState(startOfWeek(new Date()));
  const [weekEnd, setWeekEnd] = useState(() => { const d = new Date(startOfWeek(new Date())); d.setDate(d.getDate() + 4); return d; });
  const [naptaRows, setNaptaRows] = useState(null);
  const [stored, setStored] = useState({}); // { [weekKey]: { [projectKey]: {statut, jours_reel, note} } }
  const [saving, setSaving] = useState(false);

  const weekKey = useMemo(() => isoWeekKey(weekStart), [weekStart]);
  const year = weekStart.getFullYear();

  useEffect(() => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + 4);
    setWeekEnd(d);
  }, [weekStart]);

  useEffect(() => {
    if (!currentCollab?.id) return;
    setNaptaRows(null);
    Promise.all([
      api.naptaGetStaffing(currentCollab.id, year).catch(() => []),
      api.getSettings().catch(() => []),
    ]).then(([napta, settings]) => {
      setNaptaRows(napta || []);
      const settingsMap = {};
      (settings || []).forEach(r => { settingsMap[r.key] = r.value; });
      const key = `feuille_temps:${currentCollab.id}`;
      setStored(settingsMap[key] || {});
    });
  }, [currentCollab?.id, year]);

  // Projets de la semaine courante (agrégé depuis Napta)
  const projects = useMemo(() => {
    if (!naptaRows) return null;
    const map = new Map();
    for (const r of naptaRows) {
      if (r.period !== weekKey) continue;
      const util = parseUtil(r.util_rate);
      if (util === 0) continue;
      const key = r.project || '(sans projet)';
      if (!map.has(key)) {
        map.set(key, { key, project: key, client: r.client || '', internal: isInternal(r), prev_jours: 0, category: r.project_category || '' });
      }
      map.get(key).prev_jours += util * 5;
    }
    return Array.from(map.values()).sort((a, b) => b.prev_jours - a.prev_jours);
  }, [naptaRows, weekKey]);

  const weekDecl = stored[weekKey] || {};
  const setWeekDeclProject = (projectKey, patch) => {
    const nextWeek = { ...(stored[weekKey] || {}) };
    const existing = nextWeek[projectKey] || {};
    nextWeek[projectKey] = { ...existing, ...patch };
    setStored({ ...stored, [weekKey]: nextWeek });
  };

  const persist = async (nextStored) => {
    setSaving(true);
    try {
      await api.upsertSetting(`feuille_temps:${currentCollab.id}`, nextStored);
    } catch (e) {
      showToast('Erreur sauvegarde : ' + (e.message || e));
    } finally { setSaving(false); }
  };

  const validateProject = async (p) => {
    const next = { ...stored };
    const w = { ...(next[weekKey] || {}) };
    w[p.key] = { statut: 'valide', jours_reel: p.prev_jours, note: '', saved_at: new Date().toISOString() };
    next[weekKey] = w;
    setStored(next);
    await persist(next);
  };
  const modifyProject = async (p, jours, note) => {
    const next = { ...stored };
    const w = { ...(next[weekKey] || {}) };
    w[p.key] = { statut: 'modifie', jours_reel: Number(jours), note: note || '', saved_at: new Date().toISOString() };
    next[weekKey] = w;
    setStored(next);
    await persist(next);
  };
  const rejectProject = async (p, note) => {
    const next = { ...stored };
    const w = { ...(next[weekKey] || {}) };
    w[p.key] = { statut: 'rejete', jours_reel: 0, note: note || '', saved_at: new Date().toISOString() };
    next[weekKey] = w;
    setStored(next);
    await persist(next);
  };
  const reopenProject = async (p) => {
    const next = { ...stored };
    const w = { ...(next[weekKey] || {}) };
    delete w[p.key];
    next[weekKey] = w;
    setStored(next);
    await persist(next);
  };

  const validateAll = async () => {
    if (!projects) return;
    const next = { ...stored };
    const w = { ...(next[weekKey] || {}) };
    for (const p of projects) {
      if (w[p.key]) continue; // ne touche pas aux déjà traités
      w[p.key] = { statut: 'valide', jours_reel: p.prev_jours, note: '', saved_at: new Date().toISOString() };
    }
    next[weekKey] = w;
    setStored(next);
    await persist(next);
  };

  const shiftWeek = (w) => { const d = new Date(weekStart); d.setDate(d.getDate() + w * 7); setWeekStart(startOfWeek(d)); };

  if (!currentCollab) return null;

  const totalPrev = projects ? projects.reduce((s, p) => s + p.prev_jours, 0) : 0;
  const totalDeclare = projects ? projects.reduce((s, p) => {
    const d = weekDecl[p.key];
    if (!d) return s; // non validé
    return s + (Number(d.jours_reel) || 0);
  }, 0) : 0;
  const nbTraites = projects ? projects.filter(p => weekDecl[p.key]).length : 0;
  const allTraited = projects && projects.length > 0 && nbTraites === projects.length;

  return (
    <div>
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 16, padding: 12, background: 'var(--offwhite)', borderRadius: 12 }}>
        <div>
          <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--navy)' }}>
            S{weekKey.split('-W')[1]} · {fmtDay(weekStart)} → {fmtDay(weekEnd)}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: 2 }}>
            Prévu : <strong>{fmtJ(totalPrev)}j</strong>
            {' · '}Déclaré : <strong>{fmtJ(totalDeclare)}j</strong>
            {projects && projects.length > 0 && (
              <span> · <strong>{nbTraites}/{projects.length}</strong> projet(s) traité(s)</span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(-1)}>← Semaine</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setWeekStart(startOfWeek(new Date()))}>Cette semaine</button>
          <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(1)}>Semaine →</button>
        </div>
      </div>

      {naptaRows === null ? (
        <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>Chargement…</div>
      ) : !projects || projects.length === 0 ? (
        <div className="card" style={{ padding: '28px 24px', borderLeft: '4px solid var(--blue)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <div style={{ fontSize: '1.8rem' }}>📅</div>
            <div style={{ flex: 1 }}>
              <div style={{ color: 'var(--navy)', fontWeight: 700, fontSize: '0.95rem', marginBottom: 6 }}>
                Aucun projet prévu sur cette semaine
              </div>
              <div style={{ color: 'var(--muted)', fontSize: '0.85rem', marginBottom: 12, lineHeight: 1.5 }}>
                Le staffing prévu est tiré de Napta. Si tu attends une mission, vérifie dans Napta ou avec l'admin.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(-1)}>← Semaine précédente</button>
                <button className="btn btn-ghost btn-sm" onClick={() => shiftWeek(1)}>Semaine suivante →</button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {projects.map(p => {
              const decl = weekDecl[p.key];
              return (
                <ProjectRow
                  key={p.key}
                  project={p}
                  decl={decl}
                  disabled={saving}
                  onValidate={() => validateProject(p)}
                  onModify={(jours, note) => modifyProject(p, jours, note)}
                  onReject={(note) => rejectProject(p, note)}
                  onReopen={() => reopenProject(p)}
                />
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14, flexWrap: 'wrap' }}>
            {!allTraited && (
              <button className="btn btn-primary" onClick={validateAll} disabled={saving}>
                {saving ? '⏳...' : '✓ Valider tous les projets restants'}
              </button>
            )}
            {allTraited && (
              <div style={{ padding: '10px 16px', background: 'var(--bg-success)', color: 'var(--text-success)', borderRadius: 10, fontWeight: 700, fontSize: '0.86rem' }}>
                ✓ Semaine complète — merci !
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function ProjectRow({ project, decl, disabled, onValidate, onModify, onReject, onReopen }) {
  const [mode, setMode] = useState(null); // null | 'modify' | 'reject'
  const [jours, setJours] = useState(String(project.prev_jours).replace('.', ','));
  const [note, setNote] = useState('');

  const statutConf = decl ? STATUT_CONFIG[decl.statut] : null;

  const openModify = () => {
    setJours(decl?.jours_reel != null ? String(decl.jours_reel).replace('.', ',') : String(project.prev_jours).replace('.', ','));
    setNote(decl?.note || '');
    setMode('modify');
  };
  const openReject = () => { setNote(decl?.note || ''); setMode('reject'); };

  const confirmModify = () => {
    const n = parseFloat(String(jours).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 7) return;
    onModify(n, note);
    setMode(null);
  };
  const confirmReject = () => {
    onReject(note);
    setMode(null);
  };

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', borderLeft: `4px solid ${project.internal ? 'var(--navy)' : 'var(--pink)'}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '1.3rem' }}>{project.internal ? '🏠' : '💼'}</span>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '0.95rem' }}>{project.project}</div>
          <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
            {project.client || '—'}{project.category ? ` · ${project.category}` : ''}
          </div>
        </div>
        <div style={{ textAlign: 'center', minWidth: 90 }}>
          <div style={{ fontSize: '0.7rem', color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 700 }}>Prévu</div>
          <div style={{ fontWeight: 700, color: 'var(--navy)', fontSize: '1rem' }}>{fmtJ(project.prev_jours)}j</div>
        </div>
        {decl && (
          <div style={{ textAlign: 'center', minWidth: 90 }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--muted)', textTransform: 'uppercase', fontWeight: 700 }}>Déclaré</div>
            <div style={{ fontWeight: 700, color: statutConf?.text, fontSize: '1rem' }}>{fmtJ(decl.jours_reel || 0)}j</div>
          </div>
        )}
        {statutConf && (
          <span style={{ padding: '4px 10px', background: statutConf.bg, color: statutConf.text, borderRadius: 999, fontSize: '0.74rem', fontWeight: 700 }}>
            {statutConf.label}
          </span>
        )}
        <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
          {!decl && (
            <>
              <button className="btn btn-primary btn-sm" onClick={onValidate} disabled={disabled}>✓ Valider</button>
              <button className="btn btn-ghost btn-sm" onClick={openModify} disabled={disabled}>✏ Modifier</button>
              <button className="btn btn-ghost btn-sm" onClick={openReject} disabled={disabled} style={{ color: 'var(--text-danger)' }}>✗ Rejeter</button>
            </>
          )}
          {decl && (
            <button className="btn btn-ghost btn-sm" onClick={onReopen} disabled={disabled}>↺ Modifier</button>
          )}
        </div>
      </div>

      {decl?.note && !mode && (
        <div style={{ padding: '0 18px 12px', color: 'var(--muted)', fontSize: '0.8rem', fontStyle: 'italic' }}>
          « {decl.note} »
        </div>
      )}

      {mode === 'modify' && (
        <div style={{ padding: '14px 18px', background: 'var(--offwhite)', borderTop: '1px solid var(--lavender)' }}>
          <div className="form-grid">
            <div className="form-field">
              <label>Jours réellement travaillés</label>
              <input type="number" step="0.25" min="0" max="7" value={jours}
                onChange={e => setJours(e.target.value)} placeholder={String(project.prev_jours)} />
            </div>
          </div>
          <div className="form-field" style={{ marginTop: 8 }}>
            <label>Note (optionnelle)</label>
            <textarea value={note} onChange={e => setNote(e.target.value)}
              placeholder="Pourquoi le réel diffère-t-il du prévu ?" style={{ minHeight: 50 }} />
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setMode(null)}>Annuler</button>
            <button className="btn btn-primary btn-sm" onClick={confirmModify}>💾 Enregistrer</button>
          </div>
        </div>
      )}

      {mode === 'reject' && (
        <div style={{ padding: '14px 18px', background: 'var(--offwhite)', borderTop: '1px solid var(--lavender)' }}>
          <div className="form-field">
            <label>Motif du rejet <span style={{ color: 'var(--red)' }}>*</span></label>
            <textarea value={note} onChange={e => setNote(e.target.value)}
              placeholder="Ex : Mission annulée, absence, re-staffing imprévu…" style={{ minHeight: 50 }} />
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setMode(null)}>Annuler</button>
            <button className="btn btn-danger btn-sm" onClick={confirmReject} disabled={!note.trim()}>✗ Confirmer le rejet</button>
          </div>
        </div>
      )}
    </div>
  );
}
