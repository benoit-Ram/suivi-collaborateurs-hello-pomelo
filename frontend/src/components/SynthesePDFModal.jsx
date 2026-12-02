import React, { useState } from 'react';
import { Modal, fmtDate, countWorkDays, escapeHtml, STATUS_LABELS, ABS_TYPES, ABS_STATUTS } from './UI';
import { api } from '../services/api';

const e = (v) => escapeHtml(v);

/** Agrège un tableau de napta_staffing en lignes projet × jours total. */
function aggregateMissions(rows) {
  const byProject = new Map();
  for (const r of rows || []) {
    const util = typeof r.util_rate === 'string' ? parseFloat(r.util_rate) : r.util_rate;
    if (!Number.isFinite(util) || util <= 0) continue;
    const key = r.project || '(sans projet)';
    if (!byProject.has(key)) byProject.set(key, { project: key, client: r.client, category: r.project_category, bu: r.business_unit_project, days: 0 });
    byProject.get(key).days += util * 5;
  }
  return Array.from(byProject.values()).sort((a, b) => b.days - a.days);
}

function fmtJ(n) { return n.toFixed(1).replace(/\.0$/, '').replace('.', ','); }

const RATING_FIELDS = [
  { key: 'rating_qualite', label: 'Qualité' },
  { key: 'rating_autonomie', label: 'Autonomie' },
  { key: 'rating_communication', label: 'Communication' },
  { key: 'rating_delais', label: 'Délais' },
];

export default function SynthesePDFModal({ open, onClose, collab, absences, getManagerName, buNom = '' }) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [inclMissions, setInclMissions] = useState(true);
  const [inclEvaluations, setInclEvaluations] = useState(true);
  const [inclEvalComments, setInclEvalComments] = useState(true);
  const [inclObjectifs, setInclObjectifs] = useState(true);
  const [inclObjHist, setInclObjHist] = useState(false);
  const [inclConges, setInclConges] = useState(true);
  const [inclCongesHist, setInclCongesHist] = useState(false);
  const [generating, setGenerating] = useState(false);

  if (!open || !collab) return null;

  const c = collab;
  const manager = c.manager_id ? getManagerName(c.manager_id) : '—';

  const generate = async () => {
    setGenerating(true);
    // Déterminer les années à inclure à partir de la plage (défaut : année courante).
    const now = new Date();
    const yFrom = dateFrom ? new Date(dateFrom).getFullYear() : now.getFullYear();
    const yTo = dateTo ? new Date(dateTo).getFullYear() : now.getFullYear();
    const years = [];
    for (let y = Math.min(yFrom, yTo); y <= Math.max(yFrom, yTo); y++) years.push(y);
    // Pré-fetch missions + évaluations si demandé (en parallèle sur toutes les années).
    let missionsByYear = [];
    let evaluations = [];
    try {
      if (inclMissions) {
        const results = await Promise.all(years.map(y => api.naptaGetStaffing(c.id, y).catch(() => [])));
        missionsByYear = years.map((y, i) => ({ year: y, rows: results[i] || [] }));
      }
      if (inclEvaluations) {
        const evalResults = await Promise.all(years.map(y => api.naptaListEvaluations({ collab_id: c.id, year: y }).catch(() => [])));
        evaluations = evalResults.flat();
      }
    } catch (err) {
      console.error('Synthèse PDF — fetch error:', err);
    }
    setGenerating(false);

    const win = window.open('','_blank');
    if (!win) { alert('Le popup a été bloqué. Autorisez les popups pour générer la synthèse.'); return; }
    win.document.write(`<html><head><title>Synthèse — ${e(c.prenom)} ${e(c.nom)}</title>
    <style>
      body{font-family:Quicksand,Arial,sans-serif;padding:32px;max-width:850px;margin:0 auto;color:#05056D;font-size:14px;line-height:1.6}
      h1{font-size:1.4rem;margin-bottom:4px}
      h2{font-size:1.1rem;color:#D9306B;margin:24px 0 10px;border-bottom:2px solid #E2E1E1;padding-bottom:6px}
      h3{font-size:0.9rem;color:#05056D;margin:14px 0 6px}
      .meta{font-size:0.85rem;color:#747472;margin-bottom:20px}
      .field{margin-bottom:10px}.field-label{font-size:0.72rem;font-weight:700;text-transform:uppercase;color:#747472;margin-bottom:2px}
      .field-value{padding:6px 0;border-bottom:1px solid #E2E1E1}
      .badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:700}
      .badge-green{background:#DCFCE7;color:#166534}.badge-orange{background:#FFF7ED;color:#9A3412}.badge-pink{background:#FFF0F6;color:#D9306B}
      .progress{height:8px;background:#E2E1E1;border-radius:99px;margin:4px 0 8px}.progress-fill{height:100%;border-radius:99px}
      .hist{background:#F8F7F6;padding:8px 12px;border-radius:6px;margin:4px 0;font-size:0.82rem}
      table{width:100%;border-collapse:collapse;font-size:0.85rem;margin:8px 0}th,td{padding:6px 10px;border-bottom:1px solid #E2E1E1;text-align:left}th{font-size:0.72rem;text-transform:uppercase;color:#747472}
      @media print{body{padding:16px}}
    </style></head><body>`);

    // Header
    win.document.write(`<h1>${e(c.prenom)} ${e(c.nom)}</h1>`);
    win.document.write(`<div class="meta">${e(c.poste)} · Manager : ${e(manager)} · ${e(buNom||'')} · ${e(c.bureau||'')}</div>`);
    if (dateFrom || dateTo) win.document.write(`<div class="meta">Période : ${dateFrom?fmtDate(dateFrom):'début'} → ${dateTo?fmtDate(dateTo):'aujourd\'hui'}</div>`);

    // Missions (Napta) — agrégées par projet sur les années couvertes
    if (inclMissions) {
      const totals = missionsByYear.map(y => ({ year: y.year, rows: aggregateMissions(y.rows) }));
      const grandTotal = totals.reduce((s, y) => s + y.rows.reduce((ss, p) => ss + p.days, 0), 0);
      win.document.write(`<h2>🚀 Missions (${fmtJ(grandTotal)} j)</h2>`);
      if (totals.every(t => t.rows.length === 0)) {
        win.document.write(`<p style="color:#747472">Aucune mission staffée sur cette période.</p>`);
      } else {
        totals.forEach(t => {
          if (t.rows.length === 0) return;
          const yearTotal = t.rows.reduce((s, p) => s + p.days, 0);
          win.document.write(`<h3>${t.year} — ${fmtJ(yearTotal)} j</h3>`);
          win.document.write(`<table><thead><tr><th>Projet</th><th>Client</th><th>Catégorie</th><th>BU</th><th style="text-align:right">Jours</th></tr></thead><tbody>`);
          t.rows.forEach(p => {
            win.document.write(`<tr><td><strong>${e(p.project)}</strong></td><td>${e(p.client||'—')}</td><td>${e(p.category||'—')}</td><td>${e(p.bu||'—')}</td><td style="text-align:right">${fmtJ(p.days)}</td></tr>`);
          });
          win.document.write(`</tbody></table>`);
        });
      }
    }

    // Évaluations reçues
    if (inclEvaluations) {
      const evs = (evaluations || []).filter(ev => {
        // Filtrer par période : garder celles terminées dans la plage, ou faute de date, celles de l'année.
        if (!dateFrom && !dateTo) return true;
        const ref = ev.completed_at ? String(ev.completed_at).slice(0,10) : (ev.created_at ? String(ev.created_at).slice(0,10) : null);
        if (!ref) return true;
        if (dateFrom && ref < dateFrom) return false;
        if (dateTo && ref > dateTo) return false;
        return true;
      });
      win.document.write(`<h2>⭐ Évaluations reçues (${evs.length})</h2>`);
      if (evs.length === 0) {
        win.document.write(`<p style="color:#747472">Aucune évaluation reçue sur cette période.</p>`);
      } else {
        // Moyenne globale sur les évaluations complètes
        const scored = evs.filter(ev => RATING_FIELDS.every(f => Number.isFinite(Number(ev[f.key])) && Number(ev[f.key]) > 0));
        if (scored.length > 0) {
          const avg = {};
          RATING_FIELDS.forEach(f => { avg[f.key] = scored.reduce((s, ev) => s + Number(ev[f.key]), 0) / scored.length; });
          const globalAvg = RATING_FIELDS.reduce((s, f) => s + avg[f.key], 0) / RATING_FIELDS.length;
          win.document.write(`<div style="margin-bottom:14px;padding:10px 14px;background:#F8F7F6;border-radius:8px"><strong>Moyenne globale : ${globalAvg.toFixed(2)}/4</strong>`);
          win.document.write(` · ${RATING_FIELDS.map(f => `${e(f.label)} ${avg[f.key].toFixed(2)}`).join(' · ')}</div>`);
        }
        evs.forEach(ev => {
          win.document.write(`<h3>${e(ev.project||'—')} ${ev.year?`(${ev.year})`:''}</h3>`);
          win.document.write(`<div style="font-size:0.82rem;color:#747472;margin-bottom:6px">Évaluateur : <strong>${e(ev.evaluator_name||'—')}</strong>`);
          if (ev.days_staffed) win.document.write(` · ${fmtJ(Number(ev.days_staffed))} j staffés`);
          if (ev.status) win.document.write(` · Statut : ${e(ev.status)}`);
          if (ev.completed_at) win.document.write(` · Complétée le ${fmtDate(String(ev.completed_at).slice(0,10))}`);
          win.document.write(`</div>`);
          win.document.write(`<table><thead><tr>${RATING_FIELDS.map(f => `<th>${e(f.label)}</th>`).join('')}</tr></thead><tbody><tr>`);
          RATING_FIELDS.forEach(f => {
            const v = Number(ev[f.key]);
            win.document.write(`<td style="font-weight:700">${Number.isFinite(v) && v > 0 ? `${v}/4` : '—'}</td>`);
          });
          win.document.write(`</tr></tbody></table>`);
          if (inclEvalComments && ev.comment) {
            win.document.write(`<div style="margin-top:6px;padding:8px 12px;background:#F8F7F6;border-left:3px solid #D9306B;border-radius:4px;font-size:0.85rem;font-style:italic">« ${e(ev.comment)} »</div>`);
          }
        });
      }
    }

    // Objectifs
    if (inclObjectifs) {
      const objs = (c.objectifs||[]).filter(o => {
        if (!dateFrom && !dateTo) return true;
        if (dateFrom && o.date_fin && o.date_fin < dateFrom) return false;
        if (dateTo && o.date_debut && o.date_debut > dateTo) return false;
        return true;
      });
      win.document.write(`<h2>🎯 Objectifs (${objs.length})</h2>`);
      objs.forEach(o => {
        const pct = o.statut==='atteint'?100:(o.progression||0);
        win.document.write(`<h3>${e(o.titre)} — <span class="badge badge-${o.statut==='atteint'?'green':o.statut==='en-cours'?'orange':'pink'}">${e(STATUS_LABELS[o.statut]||o.statut)}</span></h3>`);
        if (o.description) win.document.write(`<div style="color:#747472;margin-bottom:6px">${e(o.description)}</div>`);
        win.document.write(`<div class="progress"><div class="progress-fill" style="width:${pct}%;background:${o.statut==='atteint'?'#22C55E':'linear-gradient(90deg,#D9306B,#0000EA)'}"></div></div>`);
        win.document.write(`<div style="font-size:0.82rem;color:#747472">Progression : ${pct}% · Du ${fmtDate(o.date_debut)} au ${fmtDate(o.date_fin)}</div>`);
        if (inclObjHist && o.historique?.length) {
          win.document.write(`<div style="margin-top:6px;font-size:0.78rem;font-weight:700;color:#747472">Historique :</div>`);
          o.historique.forEach(h => {
            win.document.write(`<div class="hist"><strong>${fmtDate(h.date)} — ${e(h.auteur)}</strong>`);
            (h.changes||[]).forEach(ch => win.document.write(`<br>${e(ch.champ)} : <s>${e(ch.avant)}</s> → <strong>${e(ch.apres)}</strong>`));
            win.document.write(`</div>`);
          });
        }
      });
    }

    // Congés
    if (inclConges) {
      const abs = (absences||[]).filter(a => a.collaborateur_id===c.id).filter(a => {
        if (!dateFrom && !dateTo) return true;
        if (dateFrom && a.date_fin < dateFrom) return false;
        if (dateTo && a.date_debut > dateTo) return false;
        return true;
      });
      win.document.write(`<h2>🏖️ Congés (${abs.length})</h2>`);
      if (abs.length) {
        win.document.write(`<table><thead><tr><th>Type</th><th>Du</th><th>Au</th><th>Jours</th><th>Statut</th></tr></thead><tbody>`);
        abs.forEach(a => {
          win.document.write(`<tr><td>${e(ABS_TYPES[a.type]||a.type)}</td><td>${fmtDate(a.date_debut)}</td><td>${fmtDate(a.date_fin)}</td><td>${countWorkDays(a.date_debut,a.date_fin)}j</td><td>${e(ABS_STATUTS[a.statut]||a.statut)}</td></tr>`);
        });
        win.document.write(`</tbody></table>`);
      } else {
        win.document.write(`<p style="color:#747472">Aucun congé sur cette période.</p>`);
      }
    }

    win.document.write(`<div style="margin-top:40px;font-size:0.75rem;color:#747472;border-top:1px solid #E2E1E1;padding-top:12px">Synthèse générée le ${new Date().toLocaleDateString('fr-FR')} — Hello Pomelo</div></body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 300);
  };

  const CheckOption = ({ label, checked, onChange, detail, detailChecked, onDetailChange, detailLabel = "Inclure l'historique détaillé" }) => (
    <div style={{padding:'10px 14px',border:'1.5px solid var(--lavender)',borderRadius:10,marginBottom:8}}>
      <label style={{display:'flex',alignItems:'center',gap:8,cursor:'pointer',fontWeight:600,color:'var(--navy)',fontSize:'0.88rem'}}>
        <input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)} style={{accentColor:'var(--pink)',width:18,height:18}} />
        {label}
      </label>
      {checked && detail && <label style={{display:'flex',alignItems:'center',gap:6,marginTop:6,marginLeft:26,fontSize:'0.78rem',color:'var(--muted)',cursor:'pointer'}}>
        <input type="checkbox" checked={detailChecked} onChange={e=>onDetailChange(e.target.checked)} style={{accentColor:'var(--pink)'}} />
        {detailLabel}
      </label>}
    </div>
  );

  return (
    <Modal open={true} onClose={onClose} title="📄 Générer une synthèse PDF" wide>
      <div style={{marginBottom:16}}>
        <div style={{fontWeight:700,color:'var(--navy)',marginBottom:4}}>Collaborateur : {c.prenom} {c.nom}</div>
        <div style={{fontSize:'0.82rem',color:'var(--muted)'}}>{c.poste}{buNom ? ` · ${buNom}` : ''}</div>
      </div>

      <div className="section-title">Période</div>
      <div className="form-grid" style={{marginBottom:16}}>
        <div className="form-field"><label>Du</label><input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} /></div>
        <div className="form-field"><label>Au</label><input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} /></div>
      </div>

      <div className="section-title">Contenu à inclure</div>
      <CheckOption label="🚀 Missions" checked={inclMissions} onChange={setInclMissions} />
      <CheckOption
        label="⭐ Évaluations reçues"
        checked={inclEvaluations}
        onChange={setInclEvaluations}
        detail
        detailChecked={inclEvalComments}
        onDetailChange={setInclEvalComments}
        detailLabel="Inclure les commentaires"
      />
      <CheckOption label="🎯 Objectifs" checked={inclObjectifs} onChange={setInclObjectifs} detail detailChecked={inclObjHist} onDetailChange={setInclObjHist} />
      <CheckOption label="🏖️ Congés" checked={inclConges} onChange={setInclConges} detail detailChecked={inclCongesHist} onDetailChange={setInclCongesHist} />

      <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:16}}>
        <button className="btn btn-ghost" onClick={onClose} disabled={generating}>Annuler</button>
        <button className="btn btn-primary" onClick={generate} disabled={generating}>{generating ? '⏳ Génération…' : '📄 Générer le PDF'}</button>
      </div>
    </Modal>
  );
}
