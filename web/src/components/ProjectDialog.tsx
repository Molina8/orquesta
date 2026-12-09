// Crear o editar un proyecto: carpeta nueva en ~/proyectos o una carpeta que ya existe, con icono y color.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon } from '../icons';
import { api, go, useStore, type Project } from '../store';
import { COLOR_HEX, colorBg } from '../util';
import { Modal } from './ui';

type D = { project?: Project; then?: (p: Project) => void } | null;
let dialog: D = null;
const ls = new Set<() => void>();
export const openProjectDialog = (project?: Project, then?: (p: Project) => void) => { dialog = { project, then }; ls.forEach((l) => l()); };
const close = () => { dialog = null; ls.forEach((l) => l()); };

const EMOJIS = ['📁', '🎼', '📸', '🛒', '🍰', '⏱', '🎬', '🧪', '🤖', '📊', '🧾', '💬', '🎨', '🛠', '🌐', '📱', '🔒', '📚', '🚀', '🧠', '🏠', '💡', '🎧', '🗂', '⚙️', '🦊', '🌱', '🍕', '🧩', '✉️'];

export function ProjectDialog() {
  const d = useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => dialog);
  if (!d) return null;
  return <Inner key={d.project?.id || 'nuevo'} project={d.project} then={d.then} />;
}

function Inner({ project, then }: { project?: Project; then?: (p: Project) => void }) {
  const colors = useStore((s) => s.colors);
  const [tab, setTab] = useState<'nueva' | 'existente'>('nueva');
  const [name, setName] = useState(project?.name || '');
  const [icon, setIcon] = useState(project?.icon || '📁');
  const [color, setColor] = useState(project?.color || 'violet');
  const [dir, setDir] = useState<{ path: string; parent: string | null; entries: { name: string; path: string; git: boolean; project: boolean }[] } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const browse = (p?: string) => api(`/api/dirs${p ? `?p=${encodeURIComponent(p)}` : ''}`).then(setDir).catch((e) => setErr(e.message));
  useEffect(() => { if (tab === 'existente' && !dir) browse(); }, [tab]);

  const save = async () => {
    setErr(''); setBusy(true);
    try {
      let p: Project;
      if (project) p = await api(`/api/projects/${project.id}`, { method: 'PATCH', body: { name, icon, color } });
      else if (tab === 'existente') {
        if (!picked) throw new Error('Elige una carpeta');
        p = await api('/api/projects', { body: { path: picked, name: name || undefined, icon, color } });
      } else p = await api('/api/projects', { body: { name, icon, color } });
      close();
      if (then) then(p); else if (!project) go(`nueva/${p.id}`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal onClose={close} width={480}>
      <h3>{project ? 'Editar proyecto' : 'Nuevo proyecto'}</h3>
      <div className="sub">{project ? project.path.replace(/^\/home\/[^/]+/, '~') : 'Un proyecto es una carpeta del mini PC donde trabajan tus sesiones.'}</div>
      {!project && <div className="seg" style={{ display: 'inline-flex', marginBottom: 4 }}>
        <button className={tab === 'nueva' ? 'on' : ''} onClick={() => setTab('nueva')}>Carpeta nueva</button>
        <button className={tab === 'existente' ? 'on' : ''} onClick={() => setTab('existente')}>Carpeta existente</button>
      </div>}

      {!project && tab === 'existente' && dir && <>
        <label>Carpeta {picked && <span style={{ color: 'var(--text)' }}>· {picked.replace(/^\/home\/[^/]+/, '~')}</span>}</label>
        <div className="dirs">
          {dir.parent && <button onClick={() => browse(dir.parent!)}><Icon n="left" />{dir.path.replace(/^\/home\/[^/]+/, '~')}</button>}
          {dir.entries.map((e) => (
            <button key={e.path} className={picked === e.path ? 'on' : ''} onClick={() => { setPicked(e.path); if (!name || name === picked?.split('/').pop()) setName(e.name); }} onDoubleClick={() => browse(e.path)}>
              <Icon n="folder" />{e.name}<span className="tag">{e.project ? 'ya es proyecto' : e.git ? 'git' : ''}</span>
              <span role="button" onClick={(ev) => { ev.stopPropagation(); browse(e.path); }} style={{ color: 'var(--t3)', display: 'flex' }}><Icon n="right" size={14} /></span>
            </button>
          ))}
          {!dir.entries.length && <div className="t2" style={{ padding: 8, fontSize: 13 }}>No hay subcarpetas</div>}
        </div>
      </>}

      <label>Nombre</label>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tab === 'nueva' ? 'Se creará en ~/proyectos/…' : 'Nombre que verás en Orquesta'} autoFocus={tab === 'nueva'}
        onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
      <label>Icono</label>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <span className="pi" style={{ width: 40, height: 40, borderRadius: 10, fontSize: 21, background: colorBg(color) }}>{icon}</span>
        <div className="emojis" style={{ flex: 1 }}>{EMOJIS.map((e) => <button key={e} className={icon === e ? 'on' : ''} onClick={() => setIcon(e)}>{e}</button>)}</div>
      </div>
      <label>Color</label>
      <div className="swatches">{(colors.length ? colors : Object.keys(COLOR_HEX)).map((c) => (
        <button key={c} className={'swatch' + (color === c ? ' on' : '')} style={{ background: COLOR_HEX[c] }} onClick={() => setColor(c)} aria-label={c} />
      ))}</div>
      {err && <div className="err">{err}</div>}
      <div className="foot">
        <button className="btn" onClick={close}>Cancelar</button>
        <button className="btn go" disabled={busy} onClick={save}>{project ? 'Guardar' : tab === 'nueva' ? 'Crear proyecto' : 'Añadir proyecto'}</button>
      </div>
    </Modal>
  );
}
