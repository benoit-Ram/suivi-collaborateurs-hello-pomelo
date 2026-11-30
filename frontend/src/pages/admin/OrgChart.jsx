import React, { useMemo, useRef, useState } from 'react';
import { Avatar } from '../../components/UI';

// Dimensions d'une carte collab
const CARD_W = 180;
const CARD_H = 72;
const H_GAP = 60;   // espace horizontal entre niveaux
const V_GAP = 16;   // espace vertical entre cartes

/**
 * Layout d'arbre horizontal façon Reingold–Tilford simplifié.
 * On calcule la hauteur totale du sous-arbre (en unités de rangée) et on centre le parent.
 * Retourne pour chaque id : { x, y, depth, w, h, parentId }.
 */
function layoutTree(roots, childrenMap) {
  const rows = [];
  const positions = new Map();

  function measure(node) {
    const kids = childrenMap[node.id] || [];
    if (kids.length === 0) return 1;
    return kids.reduce((s, k) => s + measure(k), 0);
  }

  // Place récursivement : rowStart = index de la 1ère rangée du sous-arbre.
  function place(node, depth, rowStart, parentId) {
    const kids = childrenMap[node.id] || [];
    const span = measure(node);
    const myRow = rowStart + (span - 1) / 2;
    positions.set(node.id, {
      x: depth * (CARD_W + H_GAP),
      y: myRow * (CARD_H + V_GAP),
      depth,
      parentId,
      node,
    });
    let cur = rowStart;
    kids.forEach(k => {
      const kSpan = measure(k);
      place(k, depth + 1, cur, node.id);
      cur += kSpan;
    });
    rows.push(rowStart + span);
  }

  let cursor = 0;
  roots.forEach(r => {
    const span = measure(r);
    place(r, 0, cursor, null);
    cursor += span;
  });

  const totalRows = cursor;
  const maxDepth = Math.max(0, ...[...positions.values()].map(p => p.depth));
  const width = (maxDepth + 1) * CARD_W + maxDepth * H_GAP;
  const height = Math.max(1, totalRows) * CARD_H + Math.max(0, totalRows - 1) * V_GAP;
  return { positions, width, height };
}

export default function OrgChart({ collabs, childrenMap, roots, onSelect }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 20, y: 20 });
  const [drag, setDrag] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const scrollerRef = useRef(null);

  const layout = useMemo(() => layoutTree(roots, childrenMap), [roots, childrenMap]);

  const highlightedPath = useMemo(() => {
    if (!highlight) return new Set();
    const set = new Set([highlight]);
    // ancestors
    let cur = highlight;
    while (cur) {
      const p = layout.positions.get(cur)?.parentId;
      if (p) set.add(p);
      cur = p;
    }
    // descendants
    const addKids = (id) => {
      (childrenMap[id] || []).forEach(k => {
        set.add(k.id);
        addKids(k.id);
      });
    };
    addKids(highlight);
    return set;
  }, [highlight, childrenMap, layout]);

  const startDrag = (e) => {
    if (e.button !== 0) return;
    setDrag({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };
  const moveDrag = (e) => {
    if (!drag) return;
    setPan({ x: e.clientX - drag.x, y: e.clientY - drag.y });
  };
  const endDrag = () => setDrag(null);

  const fit = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const zx = (el.clientWidth - 40) / layout.width;
    const zy = (el.clientHeight - 40) / layout.height;
    const z = Math.min(1, Math.max(0.2, Math.min(zx, zy)));
    setZoom(z);
    setPan({ x: 20, y: 20 });
  };

  // Lignes de connexion : coude horizontal avec un point milieu.
  const paths = [];
  layout.positions.forEach(({ x, y, parentId }, id) => {
    if (!parentId) return;
    const parent = layout.positions.get(parentId);
    if (!parent) return;
    const x1 = parent.x + CARD_W;
    const y1 = parent.y + CARD_H / 2;
    const x2 = x;
    const y2 = y + CARD_H / 2;
    const mx = x1 + H_GAP / 2;
    paths.push({ id, d: `M${x1},${y1} L${mx},${y1} L${mx},${y2} L${x2},${y2}` });
  });

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--lavender)', background: 'var(--offwhite)' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--navy)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>🌳 Vue hiérarchique</span>
        <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>Glissez pour naviguer · Cliquez sur une carte pour ouvrir le profil</span>
        <div style={{ flex: 1 }} />
        <button className="btn btn-ghost btn-sm" onClick={() => setZoom(z => Math.min(2, z + 0.15))}>＋</button>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--muted)', minWidth: 42, textAlign: 'center' }}>{Math.round(zoom * 100)}%</div>
        <button className="btn btn-ghost btn-sm" onClick={() => setZoom(z => Math.max(0.3, z - 0.15))}>−</button>
        <button className="btn btn-ghost btn-sm" onClick={fit}>⛶ Ajuster</button>
      </div>

      {/* Scroller */}
      <div
        ref={scrollerRef}
        onMouseDown={startDrag}
        onMouseMove={moveDrag}
        onMouseUp={endDrag}
        onMouseLeave={endDrag}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          const delta = e.deltaY > 0 ? -0.1 : 0.1;
          setZoom(z => Math.min(2, Math.max(0.3, z + delta)));
        }}
        style={{
          position: 'relative',
          height: 'min(70vh, 640px)',
          overflow: 'hidden',
          background: 'repeating-linear-gradient(0deg, var(--white) 0 23px, var(--offwhite) 23px 24px), repeating-linear-gradient(90deg, var(--white) 0 23px, var(--offwhite) 23px 24px)',
          cursor: drag ? 'grabbing' : 'grab',
        }}
      >
        <div style={{
          position: 'absolute',
          left: pan.x,
          top: pan.y,
          transform: `scale(${zoom})`,
          transformOrigin: '0 0',
          width: layout.width,
          height: layout.height,
          willChange: 'transform',
        }}>
          {/* Connexions */}
          <svg width={layout.width} height={layout.height} style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}>
            {paths.map(p => {
              const active = highlight && highlightedPath.has(p.id);
              return <path key={p.id} d={p.d} fill="none" stroke={active ? 'var(--pink)' : 'var(--lavender)'} strokeWidth={active ? 2.5 : 1.5} />;
            })}
          </svg>

          {/* Cartes collab */}
          {[...layout.positions.entries()].map(([id, { x, y, node }]) => {
            const kids = childrenMap[id] || [];
            const isHL = highlight === id;
            const dim = highlight && !highlightedPath.has(id);
            return (
              <div
                key={id}
                onMouseEnter={() => setHighlight(id)}
                onMouseLeave={() => setHighlight(null)}
                onClick={(e) => { e.stopPropagation(); onSelect?.(id); }}
                style={{
                  position: 'absolute',
                  left: x,
                  top: y,
                  width: CARD_W,
                  height: CARD_H,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 12px',
                  background: 'var(--white)',
                  borderRadius: 12,
                  border: isHL ? '2px solid var(--pink)' : '1.5px solid var(--lavender)',
                  boxShadow: isHL ? '0 8px 24px rgba(255,50,133,0.25)' : 'var(--shadow-sm)',
                  cursor: 'pointer',
                  transition: 'box-shadow 0.15s, border-color 0.15s, opacity 0.15s',
                  opacity: dim ? 0.35 : 1,
                  boxSizing: 'border-box',
                }}
              >
                <Avatar prenom={node.prenom} nom={node.nom} photoUrl={node.photo_url} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--navy)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {node.prenom} {node.nom}
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {node.poste || '—'}
                  </div>
                  {kids.length > 0 && (
                    <div style={{ fontSize: '0.62rem', color: 'var(--pink)', fontWeight: 700, marginTop: 2 }}>
                      {kids.length} direct{kids.length > 1 ? 's' : ''}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Légende si aucun collab */}
        {roots.length === 0 && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)', fontSize: '0.85rem' }}>
            Aucun collaborateur
          </div>
        )}
      </div>
    </div>
  );
}
