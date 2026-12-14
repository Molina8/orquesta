// Barra lateral: proyectos con sus sesiones (o agrupadas por estado) y la píldora de uso.
import { abrirAjustes } from '../ajustes-estado';
import { useEffect, useMemo, useState } from 'react';
import { Icon, ProjIcon } from '../icons';
import { act, agentName, api, go, setPrefs, toast, useEsDirectora, usePrefs, useStore, type Project, type Session } from '../store';
import { CHATS, proyectosVisibles, STATUS_TEXT, ago, colorBg, cuentaSesion, indicator, lineaSesion, normalizarUso, resetWhen, untilText, usd, usoPorCuenta, type Indicator } from '../util';
import { pendingHeadline } from './Pending';
import { MenuItem, Popover, Ring, SessionGlyph, Status, ask, useMenu } from './ui';
import { COLOR_MARCA, Marca } from '../marcas';
import { cambiarAgente, enlazarDirectora } from './CambiarAgente';
import { openProjectDialog } from './ProjectDialog';
import { useDraftKeys } from '../drafts';
import { BatutasLateral, useBatutas } from './Batutas';
import { arbolSesiones } from '../arbol';

export function sessionSubtitle(s: Session, ind: Indicator) {
  if (s.pending.length) return pendingHeadline(s.pending[0]);
  if (ind === 'working') return 'Trabajando…';
  if (ind === 'starting') return 'Arrancando…';
  if (s.status === 'queued') return 'En pausa · empieza cuando haya hueco';
  if (s.asleep) return 'Dormida · despierta al escribirle';
  if (s.status === 'ended') return 'Cerrada';
  return lineaSesion(s);
}

export function useGrouped() {
  const projects = useStore((s) => s.projects);
  const todas = useStore((s) => s.sessions);
  const prefs = usePrefs();
  const items = useStore((s) => s.items);
  // Los trabajos de las batutas viven en el modo bot.
  const sessions = useMemo(() => todas.filter((s) => !s.batutaId), [todas]);
  return useMemo(() => {
    // Prioridad: lo que te necesita, lo que falló, lo terminado sin ver, lo que trabaja, la cola y el resto.
    const RANK: Record<string, number> = { needs: 0, fail: 1, done: 2, working: 3, starting: 3, queued: 4 };
    const rank = (s: Session) => RANK[s.status === 'ended' ? '' : indicator(s, items[s.id])] ?? 5;
    const by = (a: Session, b: Session) => prefs.sort === 'reciente' ? (b.lastActivity || 0) - (a.lastActivity || 0)
      : prefs.sort === 'prioridad' ? (rank(a) - rank(b)) || (b.lastActivity || 0) - (a.lastActivity || 0)
      : a.sort - b.sort;
    const order = (a: Session, b: Session) => (Number(!!b.pinned) - Number(!!a.pinned)) || by(a, b);
    const sorted = [...sessions].sort(order);
    // Las hijas que lanza el chat de una batuta (que vive en el modo bot) salen sueltas en el proyecto donde trabajan.
    const { roots, kids } = arbolSesiones(sorted);
    const best = (pid: string) => Math.min(5, ...sessions.filter((s) => s.projectId === pid).map(rank));
    const projs = proyectosVisibles(projects, sessions).sort((a, b) => prefs.sort === 'prioridad' ? (best(a.id) - best(b.id)) || a.sort - b.sort : (prefs.sort === 'reciente'
      ? Math.max(0, ...sessions.filter((s) => s.projectId === b.id).map((s) => s.lastActivity || 0)) - Math.max(0, ...sessions.filter((s) => s.projectId === a.id).map((s) => s.lastActivity || 0))
      : a.sort - b.sort));
    return { projects: projs, roots, kids, sessions: sorted };
  }, [projects, sessions, prefs.sort, items]);
}

export function Sidebar({ sel }: { sel?: string }) {
  const prefs = usePrefs();
  const { projects, roots, kids, sessions } = useGrouped();
  const items = useStore((s) => s.items);
  const add = useMenu(), sort = useMenu();

  const [drag, setDrag] = useState<{ id: string; over?: string; after?: boolean } | null>(null);
  const manual = prefs.sort === 'manual' && prefs.sideTab === 'proyectos';
  // Arrastrar para reordenar (escritorio, orden manual). Se puede soltar en otro proyecto para moverla.
  const dnd = (s: Session) => !manual || s.parentId ? {} : {
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.id); setDrag({ id: s.id }); },
    onDragEnd: () => setDrag(null),
    onDragOver: (e: React.DragEvent) => {
      if (!drag || drag.id === s.id) return;
      e.preventDefault();
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      if (drag.over !== s.id || drag.after !== after) setDrag({ ...drag, over: s.id, after });
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (!drag || drag.id === s.id) return;
      const list = roots(s.projectId!).filter((x) => x.id !== drag.id && !!x.pinned === !!s.pinned);
      const i = list.findIndex((x) => x.id === s.id);
      const a = drag.after ? list[i] : list[i - 1], b = drag.after ? list[i + 1] : list[i];
      const sort = a && b ? (a.sort + b.sort) / 2 : a ? a.sort + 1000 : b ? b.sort - 1000 : Date.now();
      const moved = sessions.find((x) => x.id === drag.id);
      act(drag.id, 'sort', { sort, projectId: moved?.projectId !== s.projectId ? s.projectId : undefined });
      setDrag(null);
    },
  };
  const folded = new Set(prefs.folded);
  const fold = (id: string) => setPrefs({ folded: folded.has(id) ? prefs.folded.filter((x) => x !== id) : [...prefs.folded, id] });
  const row = (s: Session, child = false, sub?: { n: number; open: boolean }, proj?: Project) => (
    <div key={s.id} data-sid={s.id} {...dnd(s)} className={drag?.over === s.id ? (drag.after ? 'drop-after' : 'drop-before') : drag?.id === s.id ? 'dragging' : undefined}>
      <SessionRow s={s} child={child} sel={s.id === sel} ind={indicator(s, items[s.id])} sub={sub} proj={proj} onFold={() => fold(s.id)} />
    </div>
  );
  // Una sesión y, colgando de ella, sus hijas (si es directora y no las has plegado).
  const node = (s: Session, child = false): any => {
    const ks = kids(s.id);
    const open = !folded.has(s.id);
    if (!ks.length) return row(s, child);
    return (
      <div key={s.id} className="tnode">
        {row(s, child, { n: ks.length, open })}
        {open && <div className="tree sub">{ks.map((k) => node(k, true))}</div>}
      </div>
    );
  };
  const inProject = (pid: string) => sessions.filter((x) => x.projectId === pid);

  const bots = prefs.modo === 'bot';
  return (
    <aside className={'side' + (bots ? ' bots' : '')}>
      {bots ? <BatutasLateral sel={sel} /> : <>
      <div className="side-tabs">
        <div className="seg" role="tablist">
          <button className={prefs.sideTab === 'proyectos' ? 'on' : ''} onClick={() => setPrefs({ sideTab: 'proyectos' })}>Proyectos</button>
          <button className={prefs.sideTab === 'estado' ? 'on' : ''} onClick={() => setPrefs({ sideTab: 'estado' })}>Estado</button>
        </div>
        <button className="sort" onClick={sort.open}><Icon n="sort" size={14} />{SORT_LABEL[prefs.sort as keyof typeof SORT_LABEL] || 'Reciente'}</button>
        <button className="tb-btn" onClick={add.open} aria-label="Nuevo"><Icon n="plus" /></button>
      </div>
      <div className="side-list">
        {!projects.length && <div className="empty-side">Aún no hay proyectos. Crea uno nuevo o añade una carpeta que ya tengas en el servidor.
          <div className="btns"><button className="btn go" onClick={() => openProjectDialog()}>Añadir proyecto</button></div></div>}
        {prefs.sideTab === 'proyectos'
          ? projects.map((p) => {
            const list = inProject(p.id);
            return (
              <section key={p.id} className={'pg' + (p.collapsed ? ' collapsed' : '') + (list.length ? '' : ' empty')}>
                <ProjectHeader p={p} list={list} items={items} />
                {!p.collapsed && list.length > 0 && <div className="tree">{roots(p.id).map((s) => node(s))}</div>}
              </section>
            );
          })
          : <ByStatus sessions={sessions} items={items} row={(x) => row(x, false, undefined, projects.find((p) => p.id === x.projectId))} />}
      </div></>}
      <BrakeNote />
      <UpdateNote />
      {!bots && <div className="side-links">
        <button className="side-link" onClick={() => go('mapa')}><Icon n="map" size={15} />Partitura</button>
        <button className="side-link" onClick={() => go('historial')}><Icon n="clock" size={15} />Historial</button>
        <button className="side-link solo-ico" onClick={() => go('recetas')} title="Tareas programadas" aria-label="Tareas programadas"><Icon n="timer" size={15} /></button>
        <button className="side-link solo-ico" onClick={() => abrirAjustes('general')} title="Ajustes" aria-label="Ajustes"><Icon n="settings" size={15} /></button>
      </div>}

      {add.anchor && <Popover anchor={add.anchor} onClose={add.close} align="right">
        <MenuItem icon="claude" label="Nueva sesión" onClick={() => { add.close(); go('nueva'); }} />
        <MenuItem icon="message" label="Chat suelto" hint="Sin proyecto, para preguntar o probar algo" onClick={() => { add.close(); go(`nueva/${CHATS}`); }} />
        <MenuItem icon="folder" label="Nuevo proyecto" hint="Carpeta nueva en ~/proyectos o una que ya tengas" onClick={() => { add.close(); openProjectDialog(); }} />
      </Popover>}
      {sort.anchor && <SortMenu anchor={sort.anchor} onClose={sort.close} />}
    </aside>
  );
}

/** Cómo ordenar los proyectos: lo comparten el escritorio y el móvil. */
export function SortMenu({ anchor, onClose, align }: { anchor: any; onClose: () => void; align?: 'right' }) {
  const prefs = usePrefs();
  const pick = (sort: 'manual' | 'reciente' | 'prioridad') => { onClose(); setPrefs({ sort }); };
  return <Popover anchor={anchor} onClose={onClose} align={align}>
    <div className="mh">Ordenar proyectos</div>
    <MenuItem label="Manual" hint="En el orden en que los creaste" on={prefs.sort === 'manual'} onClick={() => pick('manual')} />
    <MenuItem label="Reciente" hint="Lo último que se movió, arriba" on={prefs.sort === 'reciente'} onClick={() => pick('reciente')} />
    <MenuItem label="Prioridad" hint="Arriba lo que te necesita, falló o terminó sin ver" on={prefs.sort === 'prioridad'} onClick={() => pick('prioridad')} />
  </Popover>;
}
export const SORT_LABEL = { manual: 'Manual', reciente: 'Reciente', prioridad: 'Prioridad' } as const;

export function ByStatus({ sessions, items, row }: { sessions: Session[]; items: Record<string, any>; row: (s: Session) => any }) {
  const groups: [string, Indicator[]][] = [['Te necesitan', ['needs']], ['Trabajando', ['working', 'starting']], ['Por revisar', ['done', 'fail']], ['En reposo', ['']], ['Cerradas', ['ended']]];
  const ind = (s: Session): Indicator => (s.status === 'ended' ? 'ended' : indicator(s, items[s.id]));
  return <>{groups.map(([label, inds]) => {
    const list = sessions.filter((s) => inds.includes(ind(s))).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)); // lo más reciente arriba
    if (!list.length) return null;
    return <div key={label}><div className="st-label">{label}<span className="t3" style={{ fontWeight: 400 }}>{list.length}</span></div>{list.map((s) => row(s))}</div>;
  })}</>;
}

function ProjectHeader({ p, list, items }: { p: Project; list: Session[]; items: Record<string, any> }) {
  const more = useMenu();
  const toggle = () => api(`/api/projects/${p.id}`, { method: 'PATCH', body: { collapsed: !p.collapsed } });
  // Resumen para cuando está plegado: lo más urgente de sus sesiones.
  const inds = list.filter((s) => s.status !== 'ended').map((s) => indicator(s, items[s.id]));
  const top: Indicator | null = (['needs', 'fail', 'working', 'done'] as Indicator[]).find((i) => inds.includes(i)) ?? null;
  const live = list.filter((s) => s.alive).length;
  return (
    <div className="proj" onContextMenu={(e) => { e.preventDefault(); more.open(e as any); }}>
      <button className="proj-b" onClick={list.length ? toggle : () => go(`nueva/${p.id}`)} aria-expanded={list.length ? !p.collapsed : undefined}
        title={`${p.path}\n${list.length ? (p.collapsed ? 'Desplegar' : 'Plegar') : 'Sin sesiones · toca para empezar una'}`}>
        <Icon n="right" size={13} className="chev-p" />
        <ProjIcon icon={p.icon} color={p.color} />
        <span className="pn">{p.name}</span>
        <span className="pm">
          {!!p.collapsed && top && <Status ind={top} />}
          {list.length > 0 && <span className="pc" title={`${list.length} sesiones · ${live} abiertas`}>{list.length}</span>}
        </span>
      </button>
      <span className="pa">
        <span role="button" tabIndex={0} title="Nueva sesión aquí" onClick={() => go(`nueva/${p.id}`)}><Icon n="plus" size={14} /></span>
        <span role="button" tabIndex={0} title="Más" onClick={more.open}><Icon n="more" size={14} /></span>
      </span>
      {more.anchor && <ProjectMenu p={p} anchor={more.anchor} onClose={more.close} />}
    </div>
  );
}

/** Acciones de un proyecto (tres puntos o clic derecho): las comparten el escritorio y el móvil. */
export function ProjectMenu({ p, anchor, onClose, align }: { p: Project; anchor: any; onClose: () => void; align?: 'right' }) {
  const toggle = () => api(`/api/projects/${p.id}`, { method: 'PATCH', body: { collapsed: !p.collapsed } });
  if (p.id === CHATS) return <Popover anchor={anchor} onClose={onClose} align={align}>
    <div className="mh">Chats sin proyecto</div>
    <MenuItem icon="message" label="Nuevo chat suelto" onClick={() => { onClose(); go(`nueva/${CHATS}`); }} />
    <MenuItem icon={p.collapsed ? 'down' : 'right'} label={p.collapsed ? 'Desplegar' : 'Plegar'} onClick={() => { onClose(); toggle(); }} />
  </Popover>;
  return <Popover anchor={anchor} onClose={onClose} align={align}>
    <div className="mh" title={p.path}>{p.path.replace(/^\/home\/[^/]+/, '~')}</div>
    <MenuItem icon="claude" label="Nueva sesión" onClick={() => { onClose(); go(`nueva/${p.id}`); }} />
    <MenuItem icon="pencil" label="Nombre, icono y color" onClick={() => { onClose(); openProjectDialog(p); }} />
    <MenuItem icon={p.collapsed ? 'down' : 'right'} label={p.collapsed ? 'Desplegar' : 'Plegar'} onClick={() => { onClose(); toggle(); }} />
    <div className="sep" />
    <MenuItem icon="trash" danger label="Quitar de Orquesta" hint="Cierra sus sesiones; la carpeta no se toca" onClick={() => {
      onClose();
      ask({ title: `¿Quitar «${p.name}» de Orquesta?`, text: <>Se cerrarán sus sesiones. La carpeta <code>{p.path}</code> no se borra.</>, ok: 'Quitar', danger: true })
        .then((y) => { if (y) api(`/api/projects/${p.id}`, { method: 'DELETE' }); });
    }} />
  </Popover>;
}

function SessionRow({ s, child, sel, ind, sub, proj, onFold }: { s: Session; child: boolean; sel: boolean; ind: Indicator; sub?: { n: number; open: boolean }; proj?: Project; onFold?: () => void }) {
  const more = useMenu();
  const ended = s.status === 'ended';
  const dir = useEsDirectora(s);
  const draft = useDraftKeys().includes(s.id) && !sel;
  const deBatuta = useDeBatuta(s);
  return (
    <>
      <button className={'row' + (child ? ' child' : '') + (sel ? ' sel' : '') + (ended ? ' ended' : '')} onClick={() => go(`s/${s.id}`)}
        onContextMenu={(e) => { e.preventDefault(); more.open(e as any); }} title={`${STATUS_TEXT[ended ? 'ended' : ind]} · ${cuentaSesion(s).nombre} · ${cuentaSesion(s).cuenta}`}>
        <SessionGlyph s={s} ind={ind} />
        <div style={{ minWidth: 0 }}>
          <div className="rt">{s.pinned && <Icon n="pin" size={11} className="pin" />}{dir && <Icon n="batuta" size={12} className="dir-i" />}{s.origin === 'externo' && <span title="La empezó tu agente personal"><Icon n="bot" size={12} className="dir-i" /></span>}{deBatuta && <span title={`La lanzó ${deBatuta} desde su chat`}><Icon n="bot" size={12} className="dir-i" /></span>}{s.name}</div>
          <div className="rs">{proj && <span className="rp">{proj.name} · </span>}{draft && !s.pending.length && <span className="draft"><Icon n="pencil" size={10} />Borrador · </span>}{sessionSubtitle(s, ind)}</div>
        </div>
        {sub && <span role="button" tabIndex={0} className={'kids' + (sub.open ? ' open' : '')} title={sub.open ? 'Plegar sus hijas' : 'Ver sus hijas'}
          onClick={(e) => { e.stopPropagation(); onFold?.(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onFold?.(); } }}>
          {sub.n}<Icon n="right" size={11} />
        </span>}
        {!sub && s.lastActivity && ind !== 'working' && <span className="rtime">{ago(s.lastActivity)}</span>}
      </button>
      {more.anchor && <SessionMenu s={s} anchor={more.anchor} onClose={more.close} />}
    </>
  );
}

/** Si la sesión la lanzó el chat de una batuta, el nombre de la batuta. */
function useDeBatuta(s: Session) {
  const batutaId = useStore((st) => (s.parentId ? st.sessions.find((x) => x.id === s.parentId)?.batutaId : null));
  const bs = useBatutas();
  return batutaId ? bs?.find((b) => b.id === batutaId)?.nombre || 'una batuta' : null;
}

async function convertirEnProyecto(s: Session) {
  const nombre = await ask({ title: 'Convertir en proyecto', text: 'Ponle nombre: su carpeta se mueve a ~/proyectos, con git, y la conversación sigue donde estaba.', input: s.name, ok: 'Crear proyecto' });
  if (!nombre) return;
  api(`/api/sessions/${s.id}/convertir`, { body: { nombre } }).then(() => toast('Ya es un proyecto', 'ok')).catch((e) => toast(e.message, 'err'));
}

/** Borra una conversación para siempre. Si su rama tiene trabajo sin llevar a ningún sitio, lo avisa y vuelve a preguntar. */
export async function borrarSesion(x: { id: string; name: string; projectId?: string | null }) {
  const suelto = x.projectId === CHATS ? ' También su carpeta, con lo que haya dentro.' : '';
  if (!(await ask({ title: `¿Borrar «${x.name}» para siempre?`, text: 'Se borra de Orquesta y también la conversación guardada de Claude Code.' + suelto + ' No se puede deshacer.', ok: 'Borrar', danger: true }))) return false;
  const borrar = (forzar: boolean) => api(`/api/sessions/${x.id}${forzar ? '?forzar=1' : ''}`, { method: 'DELETE' });
  try { await borrar(false); } catch (e: any) {
    if (e.status !== 409) { toast(e.message, 'err'); return false; }
    if (!(await ask({ title: '¿Borrar también su trabajo?', text: `${e.message}. Si la borras, ese trabajo se pierde.`, ok: 'Borrar igualmente', danger: true }))) return false;
    try { await borrar(true); } catch (e2: any) { toast(e2.message, 'err'); return false; }
  }
  if (location.hash.includes(x.id)) go('');
  return true;
}

export function SessionMenu({ s, anchor, onClose, align }: { s: Session; anchor: HTMLElement; onClose: () => void; align?: 'left' | 'right' }) {
  return (
    <Popover anchor={anchor} onClose={onClose} align={align}>
      <MenuItem icon="pencil" label="Renombrar" onClick={() => { onClose(); ask({ title: 'Renombrar sesión', input: s.name, ok: 'Guardar' }).then((n) => { if (n) act(s.id, 'rename', { name: n }); }); }} />
      {s.projectId === CHATS && !s.parentId && <MenuItem icon="folder" label="Convertir en proyecto…" hint="Su carpeta pasa a ~/proyectos y la conversación sigue" onClick={() => { onClose(); convertirEnProyecto(s); }} />}
      <MenuItem icon="swap" label="Cambiar de agente…" hint="Sigue con otro agente y le pasa el contexto" onClick={() => { onClose(); cambiarAgente(s); }} />
      <MenuItem icon="link" label={s.parentId ? 'Cambiar directora…' : 'Enlazar a directora…'} hint="Une esta sesión como hija de otra" onClick={() => { onClose(); enlazarDirectora(s); }} />
      <MenuItem icon="pin" label={s.pinned ? 'Dejar de fijar' : 'Fijar arriba'} onClick={() => { onClose(); act(s.id, 'pin', { pinned: !s.pinned }); }} />
      {s.status === 'queued' && <MenuItem icon="play" label="Empezar ya" hint="Sin esperar a que haya hueco" onClick={() => { onClose(); act(s.id, 'start'); }} />}
      {s.status === 'queued' ? null : s.alive
        ? <MenuItem icon="stop" label={`Cerrar ${agentName(s)}`} hint="La conversación se guarda y puedes reanudarla" onClick={() => { onClose(); act(s.id, 'kill'); }} />
        : <MenuItem icon="play" label="Reanudar" hint="Vuelve a abrir esta conversación" onClick={() => { onClose(); act(s.id, 'resume'); }} />}
      <div className="sep" />
      <MenuItem icon="archive" danger label="Archivar" hint="Desaparece de la lista" onClick={() => { onClose(); ask({ title: `¿Archivar «${s.name}»?`, text: 'La encontrarás en Historial y podrás recuperarla.', ok: 'Archivar' }).then((y) => { if (y) { act(s.id, 'archive'); if (location.hash.includes(s.id)) go(''); } }); }} />
      <MenuItem icon="trash" danger label="Borrar" hint="Para siempre, sin pasar por el Historial" onClick={() => { onClose(); borrarSesion(s); }} />
    </Popover>
  );
}

export function Usage({ onClick }: { onClick?: () => void }) {
  const sys = useStore((s) => s.system);
  const sessions = useStore((s) => s.sessions);
  const cuotas = useStore((s) => s.cuotas);
  // Uso de la suscripción principal: la lectura más reciente y cuándo se reinicia cada ventana.
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60e3); return () => clearInterval(t); }, []);
  const uClaude = useMemo(() => normalizarUso(cuotas.claude), [cuotas.claude, tick]);
  const uAgy = useMemo(() => normalizarUso(cuotas.antigravity), [cuotas.antigravity, tick]);
  const usarAgy = !uClaude && !!uAgy && (uAgy.h5 !== undefined || uAgy.d7 !== undefined);
  const agente = usarAgy ? 'antigravity' : 'claude';
  const nombreAg = usarAgy ? 'Antigravity' : 'Claude';
  const u = usarAgy ? uAgy : uClaude;
  const [hover, setHover] = useState(false);
  const menu = useMenu();
  const c = (p: number | undefined, label: React.ReactNode, work?: boolean, tip?: string) => (
    <span title={tip}><span><Ring p={p || 0} c={(p || 0) >= 85 ? 'var(--err)' : (p || 0) >= 70 ? 'var(--att)' : work ? 'var(--work)' : undefined} /><b>{p === undefined ? '–' : `${Math.round(p)}%`}</b></span><small>{label}</small></span>
  );
  const win = (p: number | undefined, reset: number | undefined, name: string, short: string) =>
    c(p, <><Marca id={agente} size={9} />{reset ? `${short} · ${resetWhen(reset, true)}` : short}</>, false,
      p === undefined ? `${nombreAg}, ${name}: aún no hay lectura` : `${nombreAg}, ${name}: ${Math.round(p)} %` + (reset ? `. Se reinicia ${resetWhen(reset)} (dentro de ${untilText(reset)}).` : ''));
  return <>
    <button className="usage" onClick={menu.open} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      title="Uso de cada cuenta" data-hover={hover}>
      {(!usarAgy || u?.h5 !== undefined) && win(u?.h5, u?.r5, 'la ventana de 5 horas', '5 h')}{win(u?.d7, u?.r7, 'la semana', 'sem')}{c(sys?.cpu, 'CPU', true)}{c(sys?.ram, 'RAM', true)}
    </button>
    {menu.anchor && <Popover anchor={menu.anchor} onClose={menu.close} up className="uso-pop"><UsoCuentas sessions={sessions} onServidor={() => { menu.close(); onClick?.(); }} /></Popover>}
  </>;
}

/** Uso de cada cuenta: las ventanas de Claude/Antigravity y lo que se sabe del resto. */
export function UsoCuentas({ sessions, onServidor }: { sessions: Session[]; onServidor: () => void }) {
  const cuotas = useStore((s) => s.cuotas);
  const gasto = useStore((s) => s.gasto);
  const cuentas = usoPorCuenta(sessions, cuotas);
  const barra = (p: number | undefined, nombre: string, reset?: number) => (
    <div className="uso-win">
      <div className="uso-h"><span>{nombre}</span><b>{p === undefined ? '–' : `${Math.round(p)} %`}</b></div>
      <div className="uso-bar"><i style={{ width: `${Math.min(100, p || 0)}%`, background: (p || 0) >= 85 ? 'var(--err)' : (p || 0) >= 70 ? 'var(--att)' : 'var(--c)' }} /></div>
      <div className="uso-r">{reset ? `Se reinicia ${resetWhen(reset)} · en ${untilText(reset)}` : 'Aún no hay lectura'}</div>
    </div>
  );
  return <div className="uso-cuentas">
    <div className="mh">Uso por cuenta</div>
    {cuentas.map((c) => (
      <div key={c.clave} className="uso-c" style={{ ['--c' as any]: COLOR_MARCA[c.agente] }}>
        <div className="uso-t"><span className="sg" style={{ ['--c' as any]: COLOR_MARCA[c.tipo === 'pago-por-uso' ? c.clave : c.agente] }}><Marca id={c.tipo === 'pago-por-uso' ? c.clave : c.agente} size={13} color="inherit" /></span>
          <div><b>{c.nombre}</b><small>{c.cuenta}</small></div>
          <span className="t3">{c.sesiones ? `${c.sesiones} ${c.sesiones === 1 ? 'sesión' : 'sesiones'}` : 'sin sesiones'}</span></div>
        {c.tipo === 'ventanas' && <>
          {(c.uso?.h5 !== undefined || c.agente === 'claude') && barra(c.uso?.h5, 'Ventana de 5 horas', c.uso?.r5)}
          {(c.uso?.d7 !== undefined || c.agente === 'claude') && barra(c.uso?.d7, 'Semana', c.uso?.r7)}
        </>}
        {c.tipo === 'pago-por-uso' && <div className="uso-nota">Clave de API: pagas por lo que gastas, sin ventanas de uso.{gasto[c.clave] && <><br />Hoy <b>{usd(gasto[c.clave].hoy)}</b> · 30 días <b>{usd(gasto[c.clave].mes)}</b> · total <b>{usd(gasto[c.clave].total)}</b></>}</div>}
        {c.tipo === 'sin-datos' && <div className="uso-nota">{c.agente === 'antigravity' ? 'Todavía no hay lectura de cuota de Antigravity.' : `${c.nombre} todavía no le pasa su cuota a Orquesta.`}</div>}
      </div>
    ))}
    <div className="sep" />
    <MenuItem icon="chart" label="Monitor" hint="Cómo va la máquina y cuánto gasta cada sesión" onClick={onServidor} />
  </div>;
}

function BrakeNote() {
  const brake = useStore((s) => s.brake);
  if (!brake.on) return null;
  return <button className="brake-note" onClick={() => abrirAjustes('limites')} title={brake.reason}><Icon n="pause" size={13} />{brake.hard ? 'Parada: todo quieto' : 'Freno puesto: lo nuevo en pausa'}</button>;
}

function UpdateNote() {
  const u = useStore((s) => s.update);
  if (!u?.newer) return null;
  return <button className="brake-note update-note" onClick={() => abrirAjustes('acerca')} title={`Tienes la ${u.current}`}><Icon n="download" size={13} />Orquesta {u.latest} disponible</button>;
}
