// Paleta de órdenes (Ctrl/Cmd+K) y atajos de teclado del escritorio.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons';
import { abrirAjustes } from '../ajustes-estado';
import { searchHistory } from './Historial';
import { act, api, getPrefs, go, setPrefs, toast, usePrefs, useStore } from '../store';
import { STATUS_TEXT, indicator } from '../util';
import { openProjectDialog } from './ProjectDialog';
import { ask } from './ui';

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = mac ? '⌘' : 'Ctrl ';
type Cmd = { id: string; label: string; hint?: string; icon: string; keys?: string; run: () => void };

let openPalette: () => void = () => {};
export const showPalette = () => openPalette();

const currentId = () => location.hash.match(/#\/s\/([\w-]+)/)?.[1];

export function Palette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const sessions = useStore((s) => s.sessions);
  const projects = useStore((s) => s.projects);
  const items = useStore((s) => s.items);
  const prefs = usePrefs();
  const list = useRef<HTMLDivElement>(null);
  openPalette = () => { setQ(''); setI(0); setOpen(true); };

  // Atajos globales.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = mac ? e.metaKey : e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'k') { e.preventDefault(); setOpen((o) => !o); setQ(''); setI(0); return; }
      if (mod && e.shiftKey && k === 'o') { e.preventDefault(); go('nueva'); return; }
      if (mod && k === 'b' && !e.shiftKey) { e.preventDefault(); setPrefs({ sidebar: !getPrefs().sidebar }); return; }
      if (mod && k === 'j') { e.preventDefault(); if (currentId()) setPrefs({ panel: getPrefs().panel === 'terminal' ? null : 'terminal' }); return; }
      if (mod && k === '.') { e.preventDefault(); const id = currentId(); if (id) act(id, 'stop'); return; }
      if (mod && e.shiftKey && k === 'd') { e.preventDefault(); if (currentId()) setPrefs({ panel: getPrefs().panel === 'cambios' ? null : 'cambios' }); return; }
      // ⌘1…9 (o Alt+1…9 en el navegador, donde Ctrl+número cambia de pestaña): ir a la sesión n de la barra lateral.
      if ((mod || e.altKey) && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
        const ids = [...document.querySelectorAll<HTMLElement>('.side [data-sid]')].map((el) => el.dataset.sid!);
        const id = ids[Number(e.code.slice(5)) - 1];
        if (id) { e.preventDefault(); go(`s/${id}`); }
        return;
      }
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        // Sesión anterior / siguiente, en el orden de la barra lateral.
        const ids = [...document.querySelectorAll<HTMLElement>('.side [data-sid]')].map((el) => el.dataset.sid!);
        if (!ids.length) return;
        e.preventDefault();
        const at = ids.indexOf(currentId() || '');
        const next = ids[(at + (e.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length];
        go(`s/${next}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cmds = useMemo<Cmd[]>(() => {
    const cur = currentId();
    const out: Cmd[] = [
      { id: 'new', label: 'Nueva sesión', icon: 'plus', keys: `${MOD}⇧O`, run: () => go('nueva') },
      { id: 'proj', label: 'Nuevo proyecto', icon: 'folder', run: () => openProjectDialog() },
      { id: 'map', label: 'Partitura', hint: 'Quién dirige a quién y la línea de tiempo', icon: 'map', run: () => go('mapa') },
      { id: 'hist', label: 'Historial', hint: 'Archivadas y búsqueda en todas las conversaciones', icon: 'clock', run: () => go('historial') },
      { id: 'aj', label: 'Ajustes', hint: 'Tema, avisos, agentes, límites…', icon: 'settings', keys: `${MOD},`, run: () => abrirAjustes('general') },
      { id: 'con', label: 'Conectores', hint: 'MCP y skills de cada agente', icon: 'plug', run: () => abrirAjustes('conectores') },
      { id: 'ap', label: 'Agente personal', hint: 'Asistentes que te encargan trabajo desde fuera', icon: 'user', run: () => abrirAjustes('agente-personal') },
      { id: 'rec', label: 'Tareas programadas', hint: 'Encargos que se lanzan solos a su hora', icon: 'timer', run: () => go('recetas') },
      { id: 'srv', label: 'Monitor', hint: 'Cómo va la máquina y cuánto gasta cada sesión', icon: 'chart', run: () => abrirAjustes('monitor') },
      { id: 'lim', label: 'Recursos y límites', hint: 'Sesiones a la vez, freno de memoria, parar todo', icon: 'cpu', run: () => abrirAjustes('limites') },
      { id: 'side', label: prefs.sidebar ? 'Esconder la barra lateral' : 'Mostrar la barra lateral', icon: 'sidebar', keys: `${MOD}B`, run: () => setPrefs({ sidebar: !prefs.sidebar }) },
      { id: 'theme', label: prefs.theme === 'light' ? 'Tema oscuro' : 'Tema claro', icon: prefs.theme === 'light' ? 'moon' : 'sun', run: () => setPrefs({ theme: prefs.theme === 'light' ? 'dark' : 'light' }) },
    ];
    if (cur) out.push(
      { id: 'term', label: 'Terminal', icon: 'terminal', keys: `${MOD}J`, run: () => setPrefs({ panel: prefs.panel === 'terminal' ? null : 'terminal' }) },
      { id: 'chg', label: 'Cambios', icon: 'branch', keys: `${MOD}⇧D`, run: () => setPrefs({ panel: prefs.panel === 'cambios' ? null : 'cambios' }) },
      { id: 'files', label: 'Archivos', icon: 'folder', run: () => setPrefs({ panel: prefs.panel === 'archivos' ? null : 'archivos' }) },
      { id: 'web', label: 'Vista previa web', icon: 'globe', run: () => setPrefs({ panel: prefs.panel === 'web' ? null : 'web' }) },
      { id: 'stop', label: 'Parar esta sesión', icon: 'stop', keys: `${MOD}.`, run: () => act(cur, 'stop') },
      { id: 'split', label: prefs.split.length ? 'Cerrar la vista dividida' : 'Ver otra sesión al lado', icon: 'split', run: () => { if (prefs.split.length) setPrefs({ split: [] }); else { const o = sessions.find((x) => x.id !== cur); if (o) setPrefs({ split: [o.id] }); } } },
    );
    out.push({ id: 'panic', label: 'Parar todo', hint: 'Interrumpe todas las sesiones y frena lo nuevo 10 minutos', icon: 'stop', run: () => {
      ask({ title: '¿Parar todo?', text: 'Interrumpe todas las sesiones que estén trabajando y frena lo nuevo durante 10 minutos.', ok: 'Parar todo', danger: true })
        .then((y) => { if (y) api('/api/panic', { body: {} }).then(() => toast('Todo parado', 'ok')); });
    } });
    for (const s of sessions) {
      const ind = s.status === 'ended' ? 'ended' : indicator(s, items[s.id]);
      out.push({ id: 's' + s.id, label: s.name, hint: `${projects.find((p) => p.id === s.projectId)?.name || ''} · ${STATUS_TEXT[ind]}`, icon: s.role === 'directora' ? 'batuta' : 'claude', run: () => go(`s/${s.id}`) });
    }
    out.push({ id: 'chat', label: 'Nuevo chat suelto', hint: 'Sin proyecto, para preguntar o probar algo', icon: 'message', run: () => go('nueva/chats') });
    for (const p of projects.filter((x) => x.id !== 'chats')) out.push({ id: 'p' + p.id, label: `Nueva sesión en ${p.name}`, hint: p.path.replace(/^\/home\/[^/]+/, '~'), icon: 'plus', run: () => go(`nueva/${p.id}`) });
    return out;
  }, [sessions, projects, items, prefs]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return cmds.slice(0, 40);
    const find: Cmd = { id: 'find', label: `Buscar «${q.trim()}» en las conversaciones`, hint: 'Todas, también las archivadas', icon: 'search', run: () => { searchHistory(q.trim()); go('historial'); } };
    return [...cmds.map((c) => {
      const l = c.label.toLowerCase(), h = (c.hint || '').toLowerCase();
      const s = l.startsWith(t) ? 0 : l.includes(t) ? 1 : h.includes(t) ? 2 : -1;
      return { c, s };
    }).filter((x) => x.s >= 0).sort((a, b) => a.s - b.s).slice(0, 39).map((x) => x.c), ...(t.length >= 2 ? [find] : [])];
  }, [cmds, q]);

  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [i]);
  if (!open) return null;
  const run = (c?: Cmd) => { if (!c) return; setOpen(false); c.run(); };
  return createPortal(
    <div className="modal-scrim pal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div className="palette" role="dialog" aria-label="Paleta de órdenes">
        <label className="pal-in"><Icon n="search" size={16} />
          <input autoFocus value={q} placeholder="Busca una sesión, un proyecto o una acción" onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % Math.max(1, shown.length)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + shown.length) % Math.max(1, shown.length)); }
              else if (e.key === 'Enter') { e.preventDefault(); run(shown[i]); }
              else if (e.key === 'Escape') setOpen(false);
            }} /></label>
        <div className="pal-list" ref={list}>
          {shown.map((c, k) => (
            <button key={c.id} className={'pal-it' + (k === i ? ' on' : '')} onMouseMove={() => k !== i && setI(k)} onClick={() => run(c)}>
              <Icon n={c.icon} size={15} /><b>{c.label}</b>{c.hint && <span>{c.hint}</span>}{c.keys && <kbd>{c.keys}</kbd>}
            </button>
          ))}
          {!shown.length && <div className="t3" style={{ padding: 14, fontSize: 13 }}>Nada coincide con «{q}».</div>}
        </div>
        <div className="pal-foot"><span><kbd>↑↓</kbd> moverse</span><span><kbd>↵</kbd> abrir</span><span><kbd>Alt ↑↓</kbd> sesión anterior o siguiente</span><span><kbd>{MOD}K</kbd> paleta</span></div>
      </div>
    </div>, document.body);
}
