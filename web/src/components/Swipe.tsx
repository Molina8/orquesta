// Fila deslizable (iPhone): arrastrar a la izquierda descubre acciones rápidas.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons';

export type SwipeAction = { label: string; icon: string; tone?: 'danger' | 'warn'; run: () => void };
let closeOpen: (() => void) | null = null;

export function SwipeRow({ actions, children }: { actions: SwipeAction[]; children: ReactNode }) {
  const W = actions.length * 72;
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const start = useRef<{ x: number; y: number; base: number; dir: '' | 'h' | 'v' } | null>(null);
  const moved = useRef(false);
  const close = () => setX(0);
  const settle = () => {
    const st = start.current; start.current = null; setDrag(false);
    if (!st || st.dir !== 'h') return;
    const open = x < -W / 3;
    setX(open ? -W : 0);
    if (open) closeOpen = close;
  };
  useEffect(() => () => { if (closeOpen === close) closeOpen = null; }, []);
  return (
    <div className="swipe">
      <div className="swipe-acts" style={{ width: W, visibility: x === 0 && !drag ? 'hidden' : undefined }} aria-hidden={x === 0}>
        {actions.map((a) => <button key={a.label} className={a.tone || ''} tabIndex={x === 0 ? -1 : 0} onClick={() => { close(); a.run(); }}><Icon n={a.icon} size={18} /><span>{a.label}</span></button>)}
      </div>
      <div className={'swipe-fg' + (drag ? ' drag' : '')} style={{ transform: `translateX(${x}px)` }}
        onClickCapture={(e) => { if (moved.current || x !== 0) { e.stopPropagation(); e.preventDefault(); moved.current = false; close(); } }}
        onTouchStart={(e) => {
          if (closeOpen && closeOpen !== close) closeOpen();
          const t = e.touches[0]; start.current = { x: t.clientX, y: t.clientY, base: x, dir: '' }; moved.current = false;
        }}
        onTouchMove={(e) => {
          const st = start.current; if (!st) return;
          const t = e.touches[0]; const dx = t.clientX - st.x, dy = t.clientY - st.y;
          if (!st.dir) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; st.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'; }
          if (st.dir !== 'h') return;
          moved.current = true; setDrag(true);
          setX(Math.max(-W - 30, Math.min(0, st.base + dx)));
        }}
        onTouchEnd={() => settle()}
        // iOS cancela el toque si mantienes pulsado (lupa, menú): la fila se coloca igual, no se queda a medias.
        onTouchCancel={() => settle()}
        onContextMenu={(e) => e.preventDefault()}>
        {children}
      </div>
    </div>
  );
}
