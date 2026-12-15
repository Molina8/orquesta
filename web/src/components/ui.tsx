import logoSvg from '../../public/logo.svg?raw';
// Piezas pequeñas: menús emergentes, diálogos, anillos de uso e indicadores de estado.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons';
import { COLOR_MARCA, Marca } from '../marcas';
import { STATUS_TEXT, puntoEstado } from '../util';
import { useEsDirectora } from '../store';
import type { Indicator } from '../util';

export function Popover({ anchor, onClose, children, align = 'left', up, className }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; align?: 'left' | 'right'; up?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const place = () => {
      if (!ref.current) return;
      const r = anchor.getBoundingClientRect(), m = ref.current.getBoundingClientRect();
      let left = align === 'right' ? r.right - m.width : r.left;
      left = Math.max(10, Math.min(left, window.innerWidth - m.width - 10));
      let top = up ? r.top - m.height - 6 : r.bottom + 6;
      if (!up && top + m.height > window.innerHeight - 10) top = r.top - m.height - 6;
      if (top < 10) top = 10;
      setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
    };
    place();
    // Si el contenido cambia de tamaño (p. ej. al terminar de cargar), se recoloca.
    const ro = new ResizeObserver(place); ro.observe(ref.current);
    return () => ro.disconnect();
  }, [anchor, align, up]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(<>
    <div className="scrim" onClick={onClose} />
    <div ref={ref} className={'menu' + (className ? ' ' + className : '')} role={className ? 'dialog' : 'menu'} style={pos ? pos : { left: -9999, top: -9999 }}>{children}</div>
  </>, document.body);
}

export function MenuItem({ icon, label, hint, on, danger, onClick }: { icon?: string; label: ReactNode; hint?: string; on?: boolean; danger?: boolean; onClick: () => void }) {
  return (
    <button className={'mi' + (on ? ' on' : '') + (danger ? ' danger' : '')} role="menuitem" onClick={onClick}>
      {icon && <Icon n={icon} />}
      <span style={{ flex: 1, minWidth: 0 }}>{label}{hint && <small>{hint}</small>}</span>
      {on && <span className="ck"><Icon n="check" /></span>}
    </button>
  );
}

/** Diálogo. Con `fijo` no se cierra al pulsar fuera (formularios en los que perderías lo escrito).
 *  Nunca dentro de un Popover: su capa de cierre queda por encima y cualquier clic lo cerraría. */
export function Modal({ onClose, children, width, fijo }: { onClose: () => void; children: ReactNode; width?: number; fijo?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="modal-scrim" onMouseDown={(e) => { if (!fijo && e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" style={width ? { width: `min(${width}px, 100%)` } : undefined}>{children}</div>
    </div>, document.body);
}

export const Ring = ({ p, c }: { p: number; c?: string }) => <i className="ring" style={{ ['--p' as any]: Math.round(p || 0), ['--c' as any]: c }} />;

export function Status({ ind }: { ind: Indicator }) {
  const punto = puntoEstado(ind);
  return <span className={'st ' + (ind || 'idle')} title={STATUS_TEXT[ind] || ind}>{punto && <i className={'pt ' + punto} />}</span>;
}

/** Hook: un menú anclado a un botón. */
export function useMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return { anchor, open: (e: { currentTarget: HTMLElement }) => setAnchor(e.currentTarget), close: () => setAnchor(null) };
}

// ---------- diálogos propios (sustituyen a prompt/confirm del navegador) ----------
type AskOpts = { title: string; text?: ReactNode; input?: string; placeholder?: string; ok?: string; danger?: boolean };
type AskState = AskOpts & { resolve: (v: string | boolean | null) => void };
let asking: AskState | null = null;
const askListeners = new Set<() => void>();
/** Pregunta con un diálogo. Con `input` devuelve el texto (o null si cancelas); sin él, true/false. */
export function ask(o: AskOpts & { input: string }): Promise<string | null>;
export function ask(o: AskOpts): Promise<boolean>;
export function ask(o: AskOpts): Promise<any> {
  return new Promise((resolve) => { asking = { ...o, resolve }; askListeners.forEach((l) => l()); });
}
export function Dialogs() {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((n) => n + 1); askListeners.add(l); return () => { askListeners.delete(l); }; }, []);
  const [val, setVal] = useState('');
  const cur = asking;
  useEffect(() => { if (cur) setVal(cur.input ?? ''); }, [cur]);
  if (!cur) return null;
  const done = (v: string | boolean | null) => { asking = null; cur.resolve(v); force((n) => n + 1); };
  const cancel = () => done(cur.input !== undefined ? null : false);
  const ok = () => { if (cur.input !== undefined) { if (val.trim()) done(val.trim()); } else done(true); };
  return (
    <Modal onClose={cancel} width={420}>
      <form onSubmit={(e) => { e.preventDefault(); ok(); }}>
        <h3 className="dlg-t">{cur.title}</h3>
        {cur.text && <div className="dlg-x">{cur.text}</div>}
        {cur.input !== undefined && <input className="input" style={{ marginTop: 12 }} autoFocus value={val} placeholder={cur.placeholder} onChange={(e) => setVal(e.target.value)}
          onFocus={(e) => e.currentTarget.select()} />}
        <div className="foot">
          <button type="button" className="btn" onClick={cancel}>Cancelar</button>
          <button type="submit" className={'btn ' + (cur.danger ? 'danger' : 'go')} autoFocus={cur.input === undefined}>{cur.ok || 'Aceptar'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Icono de una sesión: batuta si es directora (o ha repartido en hijas), el logotipo de su agente si no. */
export function SessionIcon({ s, size }: { s?: { id?: string; role?: string | null; status?: string; agent?: string | null }; size?: 'sm' | 'big' }) {
  const dir = useEsDirectora(s);
  const ag = s?.agent || 'claude';
  const px = size === 'big' ? 36 : size === 'sm' ? 12 : 15;
  return <span className={['ico', size, dir ? 'dir' : '', s?.status === 'ended' ? 'off' : ''].filter(Boolean).join(' ')} style={dir ? undefined : { ['--c' as any]: COLOR_MARCA[ag] }}>
    {dir ? <Icon n="batuta" /> : <Marca id={ag} size={px} color={size === 'big' ? '#fff' : 'inherit'} />}
  </span>;
}

/** Glifo de una sesión en la lista: el logotipo de su agente y, encima, su estado (trabajando, te necesita, por revisar…). */
export function SessionGlyph({ s, ind }: { s: { agent?: string | null; status?: string }; ind: Indicator }) {
  const ag = s.agent || 'claude';
  const punto = s.status === 'ended' ? null : puntoEstado(ind);
  return <span className={'sg' + (s.status === 'ended' ? ' ended' : '')} style={{ ['--c' as any]: COLOR_MARCA[ag] }}>
    <Marca id={ag} size={14} color="inherit" />
    {punto && <i className={'pt ' + punto} />}
  </span>;
}

/** Logo de Orquesta: símbolo y nombre. */
const LOGO = logoSvg.replace(/#F4F4F2/g, 'var(--logo-white, #F4F4F2)').replace('<svg ', '<svg aria-hidden="true" ');
export function Brand({ row }: { row?: boolean }) {
  return <div className={'brand' + (row ? ' row' : '')}><span className="brand-mark" dangerouslySetInnerHTML={{ __html: LOGO }} /><span className="wordmark">Orquesta</span></div>;
}
