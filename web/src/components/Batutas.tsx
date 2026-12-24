// Batutas (bots): el interruptor entre modo código y modo bot, la lista de batutas a la izquierda (fijadas, grupos,
// orden a mano), su chat (una conversación que dura siempre), sus rutinas y su ficha (Rutinas, Cuaderno y Ajustes).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '../icons';
import { Marca } from '../marcas';
import { useProyectos, AGENT_LABEL, act, api, getPrefs, go, setPrefs, toast, usePrefs, useRoute, useStore, type AgentId, type Session } from '../store';
import { EFFORTS, MODOS_BOT, STATUS_TEXT, ago, indicator, modeInfo, puntoEstado, type Indicator, type Punto } from '../util';
import { abrirAlLado, atencionBatuta, autoAbrirEncargos, rutinasSuperadas, encargosBatuta, estadoBatuta, hijasEnMarcha, lineaEspera, ordenEntre, puntoBatuta, diasCortos, proximaRutina, rutinasProgramadas, seccionesLista, trabajosDeBatuta } from '../batutas-util';
import { munecoSvg, PALETAS, type Estado } from '../munecos';
import { useAgents } from './Agentes';
import { DAYS, DAY_ORDER, daysText, modelosVistos } from './Recetas';
import { sessionSubtitle } from './Sidebar';
import { SelCuenta } from './SelCuenta';
import { PendingCard, pendingHeadline } from './Pending';
import { MenuItem, Popover, SessionGlyph, ask, useMenu } from './ui';
import { abrirAjustes } from '../ajustes-estado';

export type Nota = { id: string; texto: string; at: number };
export type Tarea = { id: string; batuta_id: string; nombre: string; encargo: string; days: string; time: string; enabled: number; last_run: number | null; last_session: string | null };
export type Skill = { nombre: string; descripcion: string; contenido: string };
export type Batuta = {
  id: string; nombre: string; rol: string; forma: string; color: string; instrucciones: string; proyectos: string[];
  agent: string | null; provider: string | null; model: string | null; effort: string | null;
  model_programado: string | null; effort_programado: string | null; mode: string;
  chat_id: string | null; grupo: string | null; fijada: number; sort: number;
  notas: Nota[]; tareas: Tarea[]; skills: Skill[];
};

// ---------- datos: se cargan al usarlos y se recargan cuando el servidor avisa ----------
let lista: Batuta[] | null = null;
const oyentes = new Set<() => void>();
export const cargarBatutas = () => api<{ batutas: Batuta[] }>('/api/batutas').then((r) => { lista = r.batutas; oyentes.forEach((l) => l()); }).catch(() => {});
addEventListener('orq-batutas', () => { cargarBatutas(); });
export function useBatutas() {
  useEffect(() => { if (lista === null) cargarBatutas(); }, []);
  return useSyncExternalStore((l) => { oyentes.add(l); return () => oyentes.delete(l); }, () => lista);
}

/** Abre el chat de la batuta (lo crea la primera vez). */
export const abrirChat = (id: string) => api<{ id: string }>(`/api/batutas/${id}/chat`, { body: {} }).then((r) => go(`s/${r.id}`)).catch((e) => toast(e.message, 'err'));
const colocar = (id: string, o: { sort?: number; grupo?: string | null; fijada?: boolean }) => api(`/api/batutas/${id}/colocar`, { body: o }).catch((e) => toast(e.message, 'err'));

export function Muneco({ forma, color, estado = 'reposo', s = 48, aviso = 0 }: { forma: string; color: string; estado?: Estado; s?: number; aviso?: number }) {
  const html = useMemo(() => munecoSvg({ forma, color, estado, s, aviso }), [forma, color, estado, s, aviso]);
  return <span className="mu-w" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** El muñeco con su circulito de estado en la esquina, como los iconos de las sesiones (en reposo, sin circulito). */
function MunecoPunto({ punto, ...m }: Parameters<typeof Muneco>[0] & { punto: Punto | null }) {
  return <span className="mu-p"><Muneco {...m} />{punto && <i className={'pt ' + punto} role="img" aria-label={PUNTO_TEXTO[punto]} />}</span>;
}
const PUNTO_TEXTO: Record<Punto, string> = { trabaja: 'Trabajando', pregunta: 'Te necesita', listo: 'Por revisar', falla: 'Falló', cola: 'En pausa' };

export function useEstadoBatuta(id: string) {
  const sessions = useStore((s) => s.sessions);
  const items = useStore((s) => s.items);
  // También cuentan las hijas que lanzó desde su chat: si una te necesita, el muñeco lo dice.
  return useMemo(() => { const t = trabajosDeBatuta(sessions, id); return { ...estadoBatuta(t, items), punto: puntoBatuta(t, items) }; }, [sessions, items, id]);
}

const ESTADO_TEXTO: Record<Estado, string> = { reposo: 'En reposo', trabaja: 'Trabajando', necesita: 'Te necesita', listo: 'Tiene algo listo para revisar', falla: 'Su última rutina falló' };

// ---------- interruptor de modo: código (</>) o bots (robot) ----------
const RUTA = (m: string) => `orq-ruta-${m}`;
/** Cambia de modo y vuelve a donde estabas en ese modo. */
export function cambiarModo(m: 'codigo' | 'bot') {
  const antes = getPrefs().modo || 'codigo';
  if (antes === m) return;
  sessionStorage.setItem(RUTA(antes), location.hash);
  setPrefs({ modo: m });
  location.hash = sessionStorage.getItem(RUTA(m)) || '#/';
}

export function ModoSwitch() {
  const modo = usePrefs().modo || 'codigo';
  // Si una batuta te necesita mientras estás en modo código, el robot lleva el punto azul.
  const necesita = useStore((s) => s.sessions.some((x) => x.batutaId && (x.pending.length || x.status === 'needs_you')));
  return <div className="modo" role="tablist" aria-label="Modo">
    <button role="tab" aria-selected={modo === 'codigo'} className={modo === 'codigo' ? 'on' : ''} onClick={() => cambiarModo('codigo')} title="Modo código: proyectos y sesiones"><Icon n="codigo" size={20} /></button>
    <button role="tab" aria-selected={modo === 'bot'} className={modo === 'bot' ? 'on' : ''} onClick={() => cambiarModo('bot')} title={'Modo bot: tus batutas' + (necesita ? ' (alguna te necesita)' : '')}>
      <Icon n="bot" size={20} />{necesita && modo !== 'bot' && <i className="pt pregunta" />}
    </button>
  </div>;
}

// ---------- lista de la izquierda en modo bot ----------
type Arrastre = { id: string; sobre?: string; despues?: boolean; grupo?: string } | null;

function FilaBatuta({ b, sel, arr, setArr, soltar, onMenu, grande }: { b: Batuta; sel: boolean; arr: Arrastre; setArr: (a: Arrastre) => void; soltar: (destino: Batuta, despues: boolean) => void; onMenu: (b: Batuta, el: HTMLElement) => void; grande?: boolean }) {
  const e = useEstadoBatuta(b.id);
  const chat = useStore((st) => st.sessions.find((x) => x.id === b.chat_id));
  const items = useStore((st) => (chat ? st.items[chat.id] : undefined));
  const cola = useAtencion(b.id, b.chat_id || '');
  const espera = lineaEspera([...(chat?.pending || []).map((p) => ({ p })), ...cola].map((x) => ({ titular: x.p ? pendingHeadline(x.p) : null })));
  const linea = espera ? espera : chat ? (chat.status === 'needs_you' || chat.status === 'working' || chat.status === 'starting' ? sessionSubtitle(chat, indicator(chat, items)) : e.punto === 'trabaja' ? 'Trabajando en otra sesión' : ultimaFrase(items) || b.rol || 'Escríbele') : b.rol || 'Escríbele para empezar';
  const cls = ['row', 'bt-row', sel ? 'sel' : '', arr?.sobre === b.id ? (arr.despues ? 'drop-after' : 'drop-before') : '', arr?.id === b.id ? 'dragging' : ''].join(' ');
  const { saltar, ...largo } = usePulsacionLarga((el) => onMenu(b, el));
  return <div draggable={!esTactil()}
    onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', b.id); setArr({ id: b.id }); }}
    onDragEnd={() => setArr(null)}
    onDragOver={(ev) => { if (!arr || arr.id === b.id) return; ev.preventDefault(); const r = (ev.currentTarget as HTMLElement).getBoundingClientRect(); const despues = grande ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2; if (arr.sobre !== b.id || arr.despues !== despues) setArr({ id: arr.id, sobre: b.id, despues }); }}
    onDrop={(ev) => { ev.preventDefault(); if (arr && arr.id !== b.id) soltar(b, !!arr.despues); setArr(null); }}>
    {grande ? <button className={'bt-tile' + (sel ? ' sel' : '') + (arr?.sobre === b.id ? (arr.despues ? ' drop-right' : ' drop-left') : '') + (arr?.id === b.id ? ' dragging' : '')}
      {...largo} onClick={(ev) => { if (saltar(ev)) return; abrirChat(b.id); }} onContextMenu={(ev) => { ev.preventDefault(); if (!esTactil()) onMenu(b, ev.currentTarget); }} title={`${b.nombre}: ${ESTADO_TEXTO[e.estado].toLowerCase()}${b.rol ? ' · ' + b.rol : ''}`}>
      <MunecoPunto punto={e.punto} forma={b.forma} color={b.color} estado={e.estado} s={60} /><span className="bn">{b.nombre}</span>
    </button> :
    <button className={cls} {...largo} onClick={(ev) => { if (saltar(ev)) return; abrirChat(b.id); }} onContextMenu={(ev) => { ev.preventDefault(); if (!esTactil()) onMenu(b, ev.currentTarget); }} title={`${b.nombre}: ${ESTADO_TEXTO[e.estado].toLowerCase()}`}>
      <span className="bt-mini"><MunecoPunto punto={e.punto} forma={b.forma} color={b.color} estado={e.estado} s={42} /></span>
      <div style={{ minWidth: 0 }}><div className="rt">{b.nombre}</div><div className={'rs' + (espera ? ' espera' : '')}>{linea}</div></div>
      <span className="rtime">{chat?.lastActivity ? ago(chat.lastActivity) : ''}</span>
      <span className="bt-mas" role="button" aria-label="Más" onClick={(ev) => { ev.stopPropagation(); onMenu(b, ev.currentTarget as HTMLElement); }}><Icon n="more" size={14} /></span>
    </button>}
  </div>;
}
const esTactil = () => matchMedia('(hover: none)').matches;
/** En el móvil el menú de una batuta sale manteniéndola pulsada (como en las apps de mensajes);
 *  un toque normal abre su chat a la primera. Tras abrir el menú, el clic que llega al soltar no cuenta. */
function usePulsacionLarga(abrir: (el: HTMLElement) => void) {
  const t = useRef<{ id: number; x: number; y: number } | null>(null);
  const hecho = useRef(false);
  const cancelar = () => { if (t.current) clearTimeout(t.current.id); t.current = null; };
  return {
    onTouchStart: (ev: React.TouchEvent<HTMLElement>) => {
      hecho.current = false; cancelar();
      const el = ev.currentTarget; const p = ev.touches[0];
      t.current = { x: p.clientX, y: p.clientY, id: window.setTimeout(() => { t.current = null; hecho.current = true; navigator.vibrate?.(10); abrir(el); }, 450) };
    },
    onTouchMove: (ev: React.TouchEvent<HTMLElement>) => {
      const p = ev.touches[0];
      if (t.current && Math.hypot(p.clientX - t.current.x, p.clientY - t.current.y) > 8) cancelar();
    },
    // Al soltar tras abrir el menú, el navegador fabricaría un clic que caería en su fondo y lo cerraría.
    onTouchEnd: (ev: React.TouchEvent<HTMLElement>) => { cancelar(); if (hecho.current) ev.preventDefault(); },
    onTouchCancel: cancelar,
    saltar: (ev: React.MouseEvent) => { if (!hecho.current) return false; hecho.current = false; ev.preventDefault(); return true; },
  };
}
/** Primera línea de lo último que dijo, para la lista (como en una app de mensajes). */
const ultimaFrase = (items?: { kind: string; text?: string }[]) => {
  const t = [...(items || [])].reverse().find((i) => (i.kind === 'assistant' || i.kind === 'user') && i.text)?.text || '';
  return t.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);
};

export function BatutasLateral({ sel }: { sel?: string }) {
  const bs = useBatutas();
  const route = useRoute();
  const sessions = useStore((s) => s.sessions);
  const prefs = usePrefs();
  const [arr, setArr] = useState<Arrastre>(null);
  const menu = useMenu();
  const [deMenu, setDeMenu] = useState<Batuta | null>(null);
  const actual = sessions.find((s) => s.id === sel);
  const selB = route.view === 'batuta' ? route.id : actual && !actual.rutina ? actual.batutaId : undefined;
  const sec = seccionesLista(bs || []);
  const plegados = new Set(prefs.folded);
  const plegar = (g: string) => setPrefs({ folded: plegados.has('g:' + g) ? prefs.folded.filter((x) => x !== 'g:' + g) : [...prefs.folded, 'g:' + g] });
  const grupos = sec.grupos.map((g) => g.nombre);
  // Soltar encima de otra: se coloca a su lado y pasa a su sección (fijadas, sin grupo o su grupo).
  const soltar = (destino: Batuta, despues: boolean) => {
    if (!arr) return;
    const seccion = (destino.fijada ? sec.fijadas : destino.grupo ? sec.grupos.find((g) => g.nombre === destino.grupo)!.batutas : sec.sueltas).filter((x) => x.id !== arr.id);
    const i = seccion.findIndex((x) => x.id === destino.id);
    const [a, b] = despues ? [seccion[i], seccion[i + 1]] : [seccion[i - 1], seccion[i]];
    colocar(arr.id, { sort: ordenEntre(a?.sort, b?.sort), grupo: destino.fijada ? undefined : destino.grupo || '', fijada: !!destino.fijada });
  };
  const soltarEnGrupo = (g: string) => { if (arr) colocar(arr.id, { grupo: g, fijada: false }); setArr(null); };
  const abrirMenu = (b: Batuta, el: HTMLElement) => { setDeMenu(b); menu.open({ currentTarget: el } as any); };
  const fila = (b: Batuta, grande = false) => <FilaBatuta key={b.id} b={b} sel={selB === b.id} arr={arr} setArr={setArr} soltar={soltar} onMenu={abrirMenu} grande={grande} />;
  const rutinasHoy = sessions.filter((s) => s.rutina && s.createdAt > new Date().setHours(0, 0, 0, 0));
  const rutinasActivas = (bs || []).flatMap((b) => b.tareas).filter((t) => t.enabled).length;
  const rutinasMal = rutinasHoy.filter((s) => s.pending.length || s.status === 'needs_you').length;
  return <>
    <div className="side-list bt-lista">
      {sec.fijadas.length > 0 && <div className="bt-fijadas">{sec.fijadas.map((b) => fila(b, true))}</div>}
      {sec.fijadas.length > 0 && (sec.sueltas.length > 0 || grupos.length > 0) && <div className="bt-sep" />}
      {sec.sueltas.map((b) => fila(b))}
      {sec.grupos.map((g) => <section key={g.nombre} className="pg">
        <button className="bt-grupo" onClick={() => plegar(g.nombre)} onDragOver={(ev) => { if (arr) ev.preventDefault(); }} onDrop={(ev) => { ev.preventDefault(); soltarEnGrupo(g.nombre); }}>
          <Icon n="right" size={13} className={'chev-p' + (plegados.has('g:' + g.nombre) ? '' : ' open')} />{g.nombre}<span className="t3">{g.batutas.length}</span>
        </button>
        {!plegados.has('g:' + g.nombre) && g.batutas.map((b) => fila(b))}
      </section>)}
      <button className={'row bt-row bt-nueva-fila' + (route.view === 'batuta' && route.id === 'nueva' ? ' sel' : '')} onClick={() => go('b/nueva')}>
        <span className="bt-mini"><span className="bt-nueva"><Icon n="plus" size={15} /></span></span><div className="rt t2">Nueva batuta</div>
      </button>
      {bs && !bs.length && <div className="empty-side">Una batuta es un asistente fijo: le hablas en su chat, trabaja en sus proyectos con su modelo, recuerda lo importante en su cuaderno y hace sus rutinas a su hora.</div>}
    </div>
    <div className="side-links">
      <button className={'side-link' + (route.view === 'rutinas' ? ' on' : '')} onClick={() => go('rutinas')}><Icon n="timer" size={15} />Rutinas{rutinasActivas > 0 && <span className="t3" title="Rutinas activas">{rutinasActivas}</span>}{rutinasMal > 0 && <i className="pt pregunta" />}</button>
      <button className="side-link solo-ico solo-pc" onClick={() => abrirAjustes('general')} title="Ajustes" aria-label="Ajustes"><Icon n="settings" size={15} /></button>
    </div>
    {menu.anchor && deMenu && <Popover anchor={menu.anchor} onClose={menu.close}>
      <MenuItem icon="pin" label={deMenu.fijada ? 'Soltar' : 'Fijar arriba'} onClick={() => { menu.close(); colocar(deMenu.id, { fijada: !deMenu.fijada }); }} />
      {grupos.filter((g) => g !== deMenu.grupo).map((g) => <MenuItem key={g} icon="folder" label={`Mover a ${g}`} onClick={() => { menu.close(); colocar(deMenu.id, { grupo: g, fijada: false }); }} />)}
      <MenuItem icon="plus" label="Nuevo grupo…" onClick={() => { menu.close(); ask({ title: 'Nuevo grupo', input: '', placeholder: 'Nombre del grupo (p. ej. Clientes)', ok: 'Crear' }).then((g) => { if (g && g.trim()) colocar(deMenu.id, { grupo: g.trim(), fijada: false }); }); }} />
      {deMenu.grupo && <MenuItem icon="x" label={`Sacar de ${deMenu.grupo}`} onClick={() => { menu.close(); colocar(deMenu.id, { grupo: '' }); }} />}
      <div className="sep" />
      <MenuItem icon="timer" label="Rutinas, cuaderno y ajustes" onClick={() => { menu.close(); go(`b/${deMenu.id}`); }} />
    </Popover>}
  </>;
}

// ---------- encargos: las sesiones de código que lanza desde su chat ----------
const esMovil = () => matchMedia('(max-width: 820px)').matches;
const DECIDIDO = 'orq-encargos-decidido';
/** Ya has abierto o cerrado el panel tú: no se vuelve a abrir solo. */
export const encargosDecidido = () => localStorage.setItem(DECIDIDO, '1');

/** Hijas en marcha del chat de una batuta (lo urgente primero), para la tira, los botones de cabecera y el panel. */
export function useHijasEnMarcha(chatId?: string) {
  const sessions = useStore((st) => st.sessions);
  const items = useStore((st) => st.items);
  return useMemo(() => (chatId ? hijasEnMarcha(sessions, chatId, items) : []), [sessions, items, chatId]);
}

/** Abre una hija: en escritorio, al lado del chat de la batuta (vista dividida); en el móvil, a pantalla completa. */
export function abrirHija(id: string) {
  if (esMovil()) { go(`s/${id}`); return; }
  setPrefs({ split: abrirAlLado(getPrefs().split, id) });
}

/** Una hija en la tira o en el panel: la fila de la barra lateral, con su punto de estado, su proyecto y qué hace. */
function FilaHija({ h, ind }: { h: Session; ind: Indicator }) {
  const p = useStore((st) => st.projects.find((x) => x.id === h.projectId));
  const terminada = ind === 'ended';
  const que = terminada ? (h.status === 'ended' ? 'Cerrada' : 'Terminada') : ind === 'done' || ind === 'fail' ? STATUS_TEXT[ind] : sessionSubtitle(h, ind);
  return <button className={'row' + (terminada ? ' ended' : '')} onClick={() => abrirHija(h.id)} title={`Abrir «${h.name}»`}>
    <SessionGlyph s={terminada ? { ...h, status: 'ended' } : h} ind={ind} />
    <div style={{ minWidth: 0 }}>
      <div className="rt">{h.name}</div>
      <div className="rs">{p && <span className="rp">{p.name} · </span>}{que}{h.rama && !terminada ? <span className="rp"> · {h.rama.branch}</span> : null}</div>
    </div>
    {h.lastActivity && ind !== 'working' && ind !== 'starting' ? <span className="rtime">{ago(h.lastActivity)}</span> : <span />}
  </button>;
}

const resumenHijas = (hijas: { ind: string }[]) => {
  const cuenta = (inds: string[], uno: string, varios: string) => { const n = hijas.filter((h) => inds.includes(h.ind)).length; return n ? `${n} ${n === 1 ? uno : varios}` : ''; };
  return [cuenta(['needs'], 'te necesita', 'te necesitan'), cuenta(['fail'], 'falló', 'fallaron'), cuenta(['working', 'starting'], 'trabajando', 'trabajando'),
    cuenta(['queued'], 'en pausa', 'en pausa'), cuenta(['done'], 'por revisar', 'por revisar')].filter(Boolean).join(' · ');
};

/**
 * Tira «Encargos» arriba del chat de la batuta. En escritorio se esconde con el panel abierto (sería la misma lista dos
 * veces); en el móvil no sale. La primera vez que hay hijas, abre el panel (solo en escritorio).
 */
export function EncargosBatuta({ s }: { s: Session }) {
  const hijas = useHijasEnMarcha(s.id);
  const panel = usePrefs().panel;
  const [abierta, setAbierta] = useState(true);
  useEffect(() => {
    if (!autoAbrirEncargos({ hijas: hijas.length, decidido: !!localStorage.getItem(DECIDIDO), movil: esMovil() })) return;
    encargosDecidido();
    setPrefs({ panel: 'encargos' });
  }, [hijas.length]);
  // En el móvil no: el botón de la cabecera ya lleva la cuenta y el punto, y la tira le quitaba sitio al chat.
  if (!hijas.length || esMovil() || panel === 'encargos') return null;
  return <div className="todo-wrap">
    <button className="todo enc" onClick={() => setAbierta(!abierta)} aria-expanded={abierta} title="Sesiones de código que ha lanzado desde este chat">
      <b>Encargos</b>
      <span className="enc-pts">{hijas.map((h) => <i key={h.s.id} className={'pt ' + (puntoEstado(h.ind) || '')} />)}</span>
      <span className="cur">{resumenHijas(hijas)}</span>
      <Icon n={abierta ? 'down' : 'right'} size={13} />
    </button>
    {abierta && <div className="encargos">{hijas.map(({ s: h, ind }) => <FilaHija key={h.id} h={h} ind={ind} />)}</div>}
  </div>;
}

/** Pone en Auto al bot entero: su chat, sus rutinas y sus encargos, y lo que ya esperaba sigue solo. */
const ponerBotEnAuto = (b: Batuta) => api(`/api/batutas/${b.id}/permisos`, { body: { mode: 'auto' } })
  .then(() => toast(`${b.nombre} en Auto: su chat, sus rutinas y sus encargos`, 'ok')).catch((e) => toast(e.message, 'err'));

const useAtencion = (batutaId: string, chatId: string) => {
  const sessions = useStore((st) => st.sessions);
  return useMemo(() => (batutaId ? atencionBatuta(sessions, batutaId, chatId) : []), [sessions, batutaId, chatId]);
};

/** Al pasar a otra petición, un instante sin responder: así un doble toque en «Permitir» no acepta la siguiente sin leerla. */
function TrasPausa({ children }: { children: React.ReactNode }) {
  const [listo, setListo] = useState(false);
  useEffect(() => { const t = setTimeout(() => setListo(true), 500); return () => clearTimeout(t); }, []);
  return <div inert={!listo}>{children}</div>;
}

/**
 * Lo que espera tu respuesta en sus rutinas y encargos, encima de donde escribes: se contesta aquí mismo, una petición
 * detrás de otra, sin entrar en cada sesión.
 */
export function AtencionBatuta({ s }: { s: Session }) {
  const cola = useAtencion(s.batutaId || '', s.id);
  const sessions = useStore((st) => st.sessions);
  const b = useBatutas()?.find((x) => x.id === s.batutaId);
  const [elegida, setElegida] = useState<{ clave: string; i: number } | null>(null);
  const [plegada, setPlegada] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  if (!cola.length) return null;
  const clave = (x: (typeof cola)[number]) => x.p?.reqId || x.s.id;
  // La que miras se queda aunque lleguen otras; al contestarla, la que ocupa su sitio.
  const donde = elegida ? cola.findIndex((x) => clave(x) === elegida.clave) : 0;
  const i = donde >= 0 ? donde : Math.min(elegida!.i, cola.length - 1);
  const actual = cola[i];
  const ir = (n: number) => { const j = (n + cola.length) % cola.length; setElegida({ clave: clave(cola[j]), i: j }); };
  const viejas = rutinasSuperadas(sessions, s.batutaId!);
  const cerrarViejas = async () => {
    if (!(await ask({ title: viejas.length === 1 ? '¿Cerrar la rutina antigua?' : `¿Cerrar ${viejas.length} rutinas antiguas?`, ok: 'Cerrar',
      text: 'Se quedaron esperándote y después ya se hizo la misma rutina otra vez. Lo que pedían se deniega; la conversación se guarda.' }))) return;
    setCerrando(true);
    for (const v of viejas) await act(v.id, 'kill').catch(() => {});
    setCerrando(false);
  };
  // Una rutina antigua ya repetida no se pone en marcha: se cierra.
  const vieja = viejas.some((v) => v.id === actual.s.id);
  const enAuto = b && !vieja ? { nombre: b.nombre, poner: () => ponerBotEnAuto(b) } : null;
  return <section className="aten" aria-label="Te necesita">
    <div className="aten-h">
      <button className="aten-t" onClick={() => setPlegada(!plegada)} aria-expanded={!plegada}>
        <i className="pt pregunta" /><b>{actual.s.name}</b><Icon n={plegada ? 'right' : 'down'} size={13} />
      </button>
      {cola.length > 1 && <span className="aten-n">
        <button className="tb-btn" onClick={() => ir(i - 1)} aria-label="Petición anterior"><Icon n="left" size={15} /></button>
        {i + 1} de {cola.length}
        <button className="tb-btn" onClick={() => ir(i + 1)} aria-label="Petición siguiente"><Icon n="right" size={15} /></button>
      </span>}
      <button className="bt-link" onClick={() => abrirHija(actual.s.id)}>Abrir</button>
    </div>
    {!plegada && <>
      <TrasPausa key={clave(actual)}>
        {actual.p ? <PendingCard s={actual.s} p={actual.p} enAuto={enAuto} />
          : <div className="ask"><div className="q" style={{ marginBottom: 0 }}>Está esperando algo en su terminal. Ábrela para contestarle.</div></div>}
      </TrasPausa>
      {viejas.length > 0 && <div className="aten-f">
        {vieja && <span>Esta rutina ya se ha repetido después.</span>}
        {viejas.length > 0 && <button className="bt-link" disabled={cerrando} onClick={cerrarViejas}>{cerrando ? 'Cerrando…' : viejas.length === 1 ? 'Cerrar la antigua' : `Cerrar las ${viejas.length} antiguas`}</button>}
      </div>}
    </>}
  </section>;
}

/** Botón de cabecera del panel: cuántas hijas hay en marcha y el punto de lo más urgente. */
export function BotonEncargos({ s, on, onClick, className = 'tb-btn' }: { s: Session; on?: boolean; onClick: () => void; className?: string }) {
  const hijas = useHijasEnMarcha(s.id);
  const espera = useAtencion(s.batutaId || '', s.id).length > 0;
  const punto = espera ? 'pregunta' : hijas[0] ? puntoEstado(hijas[0].ind) : null;
  return <button className={className + ' enc-b' + (on ? ' on' : '')} onClick={onClick}
    title={`Encargos y rutinas${hijas.length ? `: ${resumenHijas(hijas)}` : ''}`} aria-label={`Encargos${hijas.length ? ` (${hijas.length})` : ''}`}>
    <Icon n="bot" size={className === 'round' ? 19 : 16} />{hijas.length > 0 && <span className="count">{hijas.length}</span>}
    {punto && <i className={'pt enc-pt ' + punto} />}
  </button>;
}

/** Panel «Encargos» (a la derecha; en el móvil, a pantalla completa): sus hijas por estado y las terminadas del último día. */
export function EncargosPanel({ s, head }: { s: Session; head: (title: string, sub: string, tools?: React.ReactNode) => React.ReactNode }) {
  const sessions = useStore((st) => st.sessions);
  const items = useStore((st) => st.items);
  const b = useBatutas()?.find((x) => x.id === s.batutaId);
  const grupos = useMemo(() => encargosBatuta(sessions, s.id, items), [sessions, items, s.id]);
  const vivas = grupos.filter((g) => g.titulo !== 'Terminadas').flatMap((g) => g.hijas);
  const necesitan = vivas.filter((h) => h.ind === 'needs').length;
  return <>
    {head('Encargos y rutinas', vivas.length ? `${vivas.length} en marcha${necesitan ? ` · ${necesitan} te ${necesitan === 1 ? 'necesita' : 'necesitan'}` : ''}` : 'Nada en marcha')}
    <div className="panel-body enc-panel">
      {!grupos.length && <div className="enc-vacio t2">Cuando le pidas algo que toque código, lanzará sesiones de código y las verás aquí con su estado.</div>}
      {grupos.map((g) => <div key={g.titulo}>
        <div className="st-label">{g.titulo}<span className="t3" style={{ fontWeight: 400 }}>{g.hijas.length}</span></div>
        {g.hijas.map(({ s: h, ind }) => <FilaHija key={h.id} h={h} ind={ind} />)}
      </div>)}
      {b && <RutinasDelPanel b={b} />}
    </div>
    <div className="panel-foot enc-foot">{grupos.length > 0 ? `${esMovil() ? 'Toca una para abrirla.' : 'Toca una para abrirla al lado del chat.'} Las terminadas se van solas al cabo de un día.` : 'Las rutinas se las puedes pedir en el chat («cada lunes a las 9, …»).'}</div>
  </>;
}

/** Sus rutinas en el panel: a qué hora tocan, cuándo es la próxima y cómo fue la última (tocar abre la última vez). */
function RutinasDelPanel({ b }: { b: Batuta }) {
  const sessions = useStore((st) => st.sessions);
  const items = useStore((st) => st.items);
  return <div>
    <div className="st-label">Rutinas<span className="t3" style={{ fontWeight: 400 }}>{b.tareas.length || ''}</span>
      <span style={{ flex: 1 }} /><button className="bt-link" onClick={() => go(`b/${b.id}`)}>{b.tareas.length ? 'Gestionar' : 'Añadir'}</button></div>
    {!b.tareas.length && <div className="enc-vacio t3">Sin rutinas todavía. Pídeselas en el chat o añádelas en su ficha.</div>}
    {b.tareas.map((t) => {
      const ultima = sessions.filter((x) => x.rutina === t.id).sort((x, y) => y.createdAt - x.createdAt)[0];
      const ind = ultima && ultima.status !== 'ended' ? indicator(ultima, items[ultima.id]) : null;
      const enMarcha = ind && ['working', 'starting', 'needs', 'queued'].includes(ind);
      const prox = proximaRutina(t);
      const cuando = `${diasCortos(t.days)} · ${t.time}`;
      const que = enMarcha ? sessionSubtitle(ultima!, ind!) : !t.enabled ? `En pausa · ${cuando}` : prox ? `Próxima ${prox.texto} · ${diasCortos(t.days)}` : cuando;
      return <button key={t.id} className={'row' + (t.enabled ? '' : ' ended')} title={ultima ? `Abrir la última vez de «${t.nombre}»` : `Ver «${t.nombre}» en su ficha`}
        onClick={() => (ultima ? abrirHija(ultima.id) : go(`b/${b.id}`))}>
        <span className="sg rt-ico"><Icon n="timer" size={14} />{ind && puntoEstado(ind) && <i className={'pt ' + puntoEstado(ind)} />}</span>
        <div style={{ minWidth: 0 }}><div className="rt">{t.nombre}</div><div className="rs">{que}</div></div>
        {ultima ? <span className="rtime" title={`Última vez: ${new Date(ultima.createdAt).toLocaleString('es-ES')}`}>{ago(ultima.createdAt)}</span> : <span />}
      </button>;
    })}
  </div>;
}

/** Bienvenida del chat de una batuta, antes del primer mensaje. */
export function BatutaVacia({ s }: { s: Session }) {
  const b = useBatutas()?.find((x) => x.id === s.batutaId);
  if (!b) return null;
  if (s.rutina) return <div className="chat-empty"><Muneco forma={b.forma} color={b.color} s={72} /><h2>Rutina de {b.nombre}</h2></div>;
  return <div className="chat-empty"><Muneco forma={b.forma} color={b.color} s={96} />
    <h2>Habla con {b.nombre}</h2>
    <div style={{ fontSize: 13, maxWidth: 420 }}>{b.rol ? `${b.rol}. ` : ''}Este chat dura siempre: lo que le cuentes y lo que apunte en su cuaderno lo tiene en cuenta la próxima vez.</div>
    <button className="btn" style={{ marginTop: 12 }} onClick={() => go(`b/${b.id}`)}><Icon n="settings" size={14} />Rutinas, cuaderno y ajustes</button>
  </div>;
}

// ---------- rutinas: lo que hicieron las batutas a su hora ----------
const dia = (t: number) => { const d = new Date(t), hoy = new Date(); const ayer = new Date(); ayer.setDate(hoy.getDate() - 1);
  return d.toDateString() === hoy.toDateString() ? 'Hoy' : d.toDateString() === ayer.toDateString() ? 'Ayer' : d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }); };
const hora = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

function ListaRutinas({ batutaId }: { batutaId?: string }) {
  const bs = useBatutas();
  const sessions = useStore((s) => s.sessions);
  const items = useStore((s) => s.items);
  const porId = new Map((bs || []).map((b) => [b.id, b]));
  const rs = sessions.filter((s) => s.rutina && s.batutaId && porId.has(s.batutaId) && (!batutaId || s.batutaId === batutaId)).sort((a, b) => b.createdAt - a.createdAt);
  if (!rs.length) return <div className="t2 bt-vacio">{batutaId ? 'Todavía no ha hecho ninguna rutina.' : 'Todavía no se ha hecho ninguna.'}</div>;
  const dias: { d: string; l: Session[] }[] = [];
  for (const s of rs) { const d = dia(s.createdAt); const g = dias.find((x) => x.d === d); if (g) g.l.push(s); else dias.push({ d, l: [s] }); }
  return <>{dias.map((g) => <div key={g.d}>
    <h3 className="bt-dia">{g.d}</h3>
    <div className="cn-list">{g.l.map((s) => {
      const b = porId.get(s.batutaId!)!;
      const ind = s.status === 'ended' ? '' : indicator(s, items[s.id]);
      return <button key={s.id} className="cn-row bt-fila bt-rutina" onClick={() => go(`s/${s.id}`)}>
        <MunecoPunto punto={puntoBatuta([s], items)} forma={b.forma} color={b.color} estado={estadoBatuta([s], items).estado} s={26} />
        <span className="bt-rutina-t"><b>{s.name.replace(/ · [^·]+$/, '')}</b>{!batutaId && <span className="t2"> · {b.nombre}</span>}<small>{sessionSubtitle(s, ind)}</small></span>
        <span className="cn-tag">{hora(s.createdAt)}</span>
      </button>;
    })}</div>
  </div>)}</>;
}

const cambiarRutina = (t: Tarea, o: Partial<Tarea>) => api('/api/batutas/tareas', { body: { ...t, ...o } }).catch((e) => toast(e.message, 'err'));
const lanzarRutina = (t: Tarea) => api<Session>(`/api/batutas/tareas/${t.id}/lanzar`, { body: {} }).then((s) => go(`s/${s.id}`)).catch((e) => toast(e.message, 'err'));
/** Activar o pausar una rutina, y lanzarla ya: igual en la página Rutinas y en la ficha. */
function MandosRutina({ t }: { t: Tarea }) {
  return <>
    <button className={'switch' + (t.enabled ? ' on' : '')} role="switch" aria-checked={!!t.enabled} aria-label={`Rutina «${t.nombre}» activa`} title={t.enabled ? 'Activa' : 'En pausa'} onClick={() => cambiarRutina(t, { enabled: t.enabled ? 0 : 1 })}><i /></button>
    <button className="tb-btn" title="Lanzar ahora" aria-label={`Lanzar «${t.nombre}» ahora`} onClick={() => lanzarRutina(t)}><Icon n="play" size={14} /></button>
  </>;
}

/** Lo programado de todas las batutas, también lo que se programan ellas. Pulsar una abre la ficha de su batuta. */
function RutinasProgramadas({ bs }: { bs: Batuta[] }) {
  const sessions = useStore((s) => s.sessions);
  const items = useStore((s) => s.items);
  const l = rutinasProgramadas<Tarea, Batuta>(bs);
  if (!l.length) return <div className="t2 bt-vacio">Nada programado. Pídeselo a una batuta en su chat («cada lunes a las 9, …») o añádelo en su ficha, en la pestaña Rutinas.</div>;
  return <div className="cn-list">{l.map(({ b, t }) => {
    const prox = proximaRutina(t);
    const ultima = sessions.filter((s) => s.id === t.last_session); // cómo va o cómo acabó la última vez
    return <div key={t.id} className={'cn-row bt-fila bt-prog' + (t.enabled ? '' : ' pausa')}>
      <button className="bt-prog-b" onClick={() => go(`b/${b.id}`)} title={`Abrir la ficha de ${b.nombre}`}>
        <MunecoPunto punto={puntoBatuta(ultima, items)} forma={b.forma} color={b.color} estado={estadoBatuta(ultima, items).estado} s={26} />
        <span className="bt-rutina-t"><b>{t.nombre}</b><span className="t2"> · {b.nombre}</span><small>{daysText(t.days)} a las {t.time}{prox ? ` · próxima: ${prox.texto}` : ' · en pausa'}</small></span>
      </button>
      <MandosRutina t={t} />
    </div>;
  })}</div>;
}

export function RutinasPagina() {
  const bs = useBatutas();
  return <div className="page"><div className="page-in">
    <div className="page-h"><h1>Rutinas</h1></div>
    <div className="t2" style={{ fontSize: 13, marginBottom: 6 }}>Lo que tus batutas hacen solas a su hora, lo programes tú o se lo programen ellas.</div>
    {h2('Programadas')}
    {bs && <RutinasProgramadas bs={bs} />}
    {h2('Hechas')}
    <ListaRutinas />
  </div></div>;
}

// ---------- ficha de una batuta: rutinas, cuaderno y ajustes ----------
export function BatutaFicha({ id }: { id: string }) {
  const bs = useBatutas();
  if (bs === null) return <div className="page" />;
  if (id === 'nueva') return <Ficha key="nueva" />;
  const b = bs.find((x) => x.id === id);
  if (!b) return <div className="page"><div className="page-in"><div className="t2">Esa batuta ya no existe.</div></div></div>;
  return <Ficha key={b.id} b={b} />;
}

/** Inicio del modo bot: si no hay batutas, crear la primera; si hay, elegir una de la lista. */
export function BatutasInicio() {
  const bs = useBatutas();
  if (bs === null) return <div className="page" />;
  if (!bs.length) return <Ficha key="nueva" />;
  return <div className="splash"><div className="box" style={{ textAlign: 'center' }}>
    <div className="bt-coro">{bs.slice(0, 5).map((b) => <Muneco key={b.id} forma={b.forma} color={b.color} s={44} />)}</div>
    <h2>Tus batutas</h2><div className="t2" style={{ fontSize: 13 }}>Elige una en la lista para hablar con ella.</div>
  </div></div>;
}

type Pestana = 'rutinas' | 'cuaderno' | 'ajustes';
function Ficha({ b }: { b?: Batuta }) {
  const [tab, setTab] = useState<Pestana>(b ? 'rutinas' : 'ajustes');
  const e = useEstadoBatuta(b?.id || '');
  const projects = useProyectos();
  const [draft, setDraft] = useState<Partial<Batuta>>(() => b || { nombre: '', rol: '', forma: 'timbal', color: 'ambar', instrucciones: '', proyectos: projects[0] ? [projects[0].id] : [], mode: 'auto' });
  const proyectosDe = (b?.proyectos || []).map((pid) => projects.find((p) => p.id === pid)?.name).filter(Boolean);
  return <div className="page"><div className="page-in">
    <div className="bt-cab">
      <MunecoPunto punto={b ? e.punto : null} forma={draft.forma || 'timbal'} color={draft.color || 'ambar'} estado={b ? e.estado : 'reposo'} s={92} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>{b ? b.nombre : draft.nombre || 'Nueva batuta'}{(b?.rol || (!b && draft.rol)) && <span className="bt-rol">{b ? b.rol : draft.rol}</span>}</h1>
        <div className="t2" style={{ fontSize: 13.5, marginTop: 6 }}>{b ? `${ESTADO_TEXTO[e.estado]}${proyectosDe.length ? ` · ${proyectosDe.join(', ')}` : ''}` : 'Dale un nombre, sus proyectos y cómo trabaja. Luego hablas con ella en su chat y le pones rutinas a su hora.'}</div>
      </div>
      {b && <button className="btn go" onClick={() => abrirChat(b.id)}><Icon n="message" size={14} />Abrir chat</button>}
    </div>
    {b && <div className="cn-tabs">
      <button className={tab === 'rutinas' ? 'on' : ''} onClick={() => setTab('rutinas')}><span>Rutinas</span>{b.tareas.length > 0 && <small>{b.tareas.length}</small>}</button>
      <button className={tab === 'cuaderno' ? 'on' : ''} onClick={() => setTab('cuaderno')}><span>Cuaderno</span>{b.notas.length > 0 && <small>{b.notas.length}</small>}</button>
      <button className={tab === 'ajustes' ? 'on' : ''} onClick={() => setTab('ajustes')}><span>Ajustes</span></button>
    </div>}
    {b && tab === 'rutinas' && <><Tareas b={b} />{h2('Lo que ha hecho')}<ListaRutinas batutaId={b.id} /></>}
    {b && tab === 'cuaderno' && <Cuaderno b={b} />}
    {(!b || tab === 'ajustes') && <Ajustes b={b} draft={draft} setDraft={setDraft} />}
  </div></div>;
}

function Cuaderno({ b }: { b: Batuta }) {
  const [t, setT] = useState('');
  const apuntar = () => { if (!t.trim()) return; api(`/api/batutas/${b.id}/notas`, { body: { texto: t } }).then(() => setT('')).catch((e) => toast(e.message, 'err')); };
  return <>
    <div className="t2" style={{ fontSize: 13, margin: '16px 0 10px' }}>Lo que {b.nombre} apunta para acordarse de una conversación a otra y entre sus rutinas. Puedes añadir o borrar notas.</div>
    {b.notas.length > 0 && <div className="cn-list">{[...b.notas].reverse().map((n) => <div key={n.id} className="cn-row bt-nota">
      <span>{n.texto}</span><span className="cn-tag">{ago(n.at)}</span>
      <button className="tb-btn" title="Borrar la nota" aria-label="Borrar la nota" onClick={() => api(`/api/batutas/${b.id}/notas/${n.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'err'))}><Icon n="x" size={14} /></button>
    </div>)}</div>}
    <div className="bt-encargo" style={{ marginTop: 10 }}>
      <input className="input" value={t} onChange={(e) => setT(e.target.value)} placeholder="Añadir una nota (nada de datos personales ni claves)" onKeyDown={(e) => { if (e.key === 'Enter') apuntar(); }} />
      <button className="btn" disabled={!t.trim()} onClick={apuntar}>Apuntar</button>
    </div>
  </>;
}

// ---------- ajustes ----------
const FORMAS = ['timbal', 'corchea', 'piano', 'campana', 'triangulo'];
/** Lo que se edita en Ajustes (el cuaderno, las skills y las tareas se guardan aparte). */
const CAMPOS = ['nombre', 'rol', 'forma', 'color', 'instrucciones', 'proyectos', 'agent', 'provider', 'model', 'effort', 'model_programado', 'effort_programado', 'mode'] as const;
const h2 = (t: string, n?: number) => <h2 className="sub-h bt-h2">{t}{n ? <span className="t3">{n}</span> : null}</h2>;
const Opcion = ({ lb, lh, children }: { lb: string; lh: string; children: React.ReactNode }) =>
  <div className="limit bt-op"><div className="bt-op-t"><div className="lb">{lb}</div><div className="lh">{lh}</div></div>{children}</div>;

function Ajustes({ b, draft, setDraft }: { b?: Batuta; draft: Partial<Batuta>; setDraft: (d: Partial<Batuta>) => void }) {
  const projects = useProyectos();
  const models = useStore((s) => s.models);
  const sessions = useStore((s) => s.sessions);
  const agents = useAgents();
  const set = (f: Partial<Batuta>) => setDraft({ ...draft, ...f });
  const agent = (draft.agent || 'claude') as AgentId;
  const adef = agents?.agents.find((a) => a.id === agent);
  const cuentas = [...(adef?.ownLogin ? [{ id: '', label: agent === 'claude' ? 'Tu suscripción' : agent === 'opencode' ? 'Modelos de OpenCode' : 'Su cuenta' }] : []),
    ...(adef?.providers || []).filter((id) => agents?.providers.find((x) => x.id === id)?.set).map((id) => ({ id, label: agents!.providers.find((x) => x.id === id)!.label }))];
  const modelos: { id: string; label: string }[] = draft.provider ? (agents?.providers.find((x) => x.id === draft.provider)?.models || []).map((m) => ({ id: m, label: m }))
    : agent === 'claude' ? models.map((m) => ({ id: m.alias, label: m.label })) : modelosVistos(agent, sessions, adef?.models);
  const esClaude = agent === 'claude' && !draft.provider;
  const cambios = !b || CAMPOS.some((k) => JSON.stringify(draft[k] ?? null) !== JSON.stringify(b[k] ?? null));
  const proyectos = draft.proyectos || [];
  const toggleProyecto = (pid: string) => set({ proyectos: proyectos.includes(pid) ? proyectos.filter((x) => x !== pid) : [...proyectos, pid] });
  const guardar = async () => {
    try {
      const datos = Object.fromEntries(CAMPOS.map((k) => [k, draft[k] ?? null]));
      const g = await api<Batuta>('/api/batutas', { body: { ...datos, id: b?.id } });
      await cargarBatutas();
      if (!b) abrirChat(g.id); else toast('Guardado', 'ok');
    } catch (e: any) { toast(e.message, 'err'); }
  };
  const borrar = async () => {
    if (!b || !await ask({ title: `¿Borrar a ${b.nombre}?`, text: 'Se borran su cuaderno, sus skills y sus tareas programadas. Sus trabajos pasados se quedan como sesiones normales.', ok: 'Borrar', danger: true })) return;
    api(`/api/batutas/${b.id}`, { method: 'DELETE' }).then(() => go('')).catch((e) => toast(e.message, 'err'));
  };
  const selModelo = (k: 'model' | 'model_programado', ke: 'effort' | 'effort_programado', vacio: string) => <div className="bt-par">
    <select className="input bt-ancho" value={draft[k] || ''} onChange={(e) => set({ [k]: e.target.value || null })}>
      <option value="">{vacio}</option>{modelos.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      {draft[k] && !modelos.some((m) => m.id === draft[k]) && <option value={draft[k]!}>{draft[k]}</option>}</select>
    {esClaude && <select className="input bt-estrecho" value={draft[ke] || ''} onChange={(e) => set({ [ke]: e.target.value || null })}>
      <option value="">Razonamiento</option>{EFFORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}
  </div>;
  return <>
    {h2('Identidad')}
    <Opcion lb="Nombre y rol" lh="Cómo la ves en la barra y en los avisos">
      <div className="bt-par">
        <input className="input bt-estrecho" placeholder="Nombre" value={draft.nombre || ''} onChange={(e) => set({ nombre: e.target.value })} autoFocus={!b} />
        <input className="input bt-ancho" placeholder="Rol (p. ej. Mantenimiento)" value={draft.rol || ''} onChange={(e) => set({ rol: e.target.value })} />
      </div>
    </Opcion>
    <Opcion lb="Aspecto" lh="Forma y color del muñeco">
      <div className="bt-aspecto">
        <div className="bt-formas">{FORMAS.map((f) => <button key={f} className={'bt-forma' + (draft.forma === f ? ' on' : '')} onClick={() => set({ forma: f })} aria-label={f} title={f}>
          <Muneco forma={f} color={draft.color || 'ambar'} s={34} /></button>)}</div>
        <div className="bt-colores">{Object.entries(PALETAS).map(([k, c]) => <button key={k} className={draft.color === k ? 'on' : ''} style={{ background: c[1] }} onClick={() => set({ color: k })} aria-label={k} title={k} />)}</div>
      </div>
    </Opcion>
    <div className="lb" style={{ margin: '14px 0 6px' }}>Instrucciones</div>
    <textarea className="input bt-instr" value={draft.instrucciones || ''} onChange={(e) => set({ instrucciones: e.target.value })}
      placeholder="Qué hace, qué debe vigilar, cómo quieres que te informe y qué no debe tocar nunca." />
    <Opcion lb="Permisos" lh={`${MODOS_BOT.find((m) => m.id === (draft.mode || 'acceptEdits'))?.hint || ''}. Vale para su chat, sus rutinas y sus encargos`}>
      <div className="seg">{MODOS_BOT.map((m) => <button key={m.id} className={(draft.mode || 'acceptEdits') === m.id ? 'on' : ''} onClick={() => set({ mode: m.id })}>{m.label}</button>)}</div>
    </Opcion>

    {h2('Proyectos', proyectos.length)}
    <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>Dónde trabaja. Empieza en el principal y puede entrar en los demás.</div>
    <div className="cn-list">{projects.map((p) => {
      const i = proyectos.indexOf(p.id);
      return <div key={p.id} className="cn-row bt-proy">
        <button className={'switch' + (i >= 0 ? ' on' : '')} role="switch" aria-checked={i >= 0} aria-label={p.name} onClick={() => toggleProyecto(p.id)}><i /></button>
        <b>{p.name}</b>{i === 0 && <span className="cn-tag">principal</span>}
        {i > 0 && <button className="bt-link" onClick={() => set({ proyectos: [p.id, ...proyectos.filter((x) => x !== p.id)] })}>hacer principal</button>}
        <small>{p.path.replace(/^\/home\/[^/]+/, '~')}</small>
      </div>;
    })}</div>

    {h2('Agente y modelo')}
    <Opcion lb="Agente" lh="Quién hace sus trabajos">
      <div className="ag-pick">{(agents?.agents || []).filter((a) => a.installed).map((a) => (
        <button key={a.id} className={agent === a.id ? 'on' : ''} onClick={() => set({ agent: a.id === 'claude' ? null : a.id, provider: null, model: null, effort: null, model_programado: null, effort_programado: null })}>
          <Marca id={a.id} size={18} /><span>{a.label}</span></button>))}</div>
    </Opcion>
    {cuentas.length > 1 && <Opcion lb="Cuenta" lh="Con qué cuenta trabaja">
      <SelCuenta cuentas={cuentas} value={draft.provider || ''} onChange={(id) => set({ provider: id || null, model: null, model_programado: null })} />
    </Opcion>}
    <Opcion lb="Modelo por defecto" lh="Para lo que le encargas tú">{selModelo('model', 'effort', 'Por defecto')}</Opcion>
    <Opcion lb="Modelo para las tareas programadas" lh="Uno más ligero gasta menos de tu cuota">{selModelo('model_programado', 'effort_programado', 'El mismo')}</Opcion>

    <div className={'bt-guardar' + (cambios ? ' hay' : '')}>
      {b && <button className="btn no" onClick={borrar}><Icon n="trash" size={14} />Borrar batuta</button>}
      <span style={{ flex: 1 }} />
      {b && cambios && <button className="btn" onClick={() => setDraft(b)}>Descartar</button>}
      <button className="btn go" disabled={!cambios || !draft.nombre?.trim() || !proyectos.length} onClick={guardar}>{b ? 'Guardar cambios' : 'Crear batuta'}</button>
    </div>

    {b && <Skills b={b} agent={agent} />}
  </>;
}

function Skills({ b, agent }: { b: Batuta; agent: AgentId }) {
  const [f, setF] = useState<Skill | null>(null);
  const guardar = () => api(`/api/batutas/${b.id}/skills`, { body: f }).then(() => setF(null)).catch((e) => toast(e.message, 'err'));
  return <>
    {h2('Skills', b.skills.length)}
    <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>
      Instrucciones que carga solo cuando le hacen falta, además de las skills generales del servidor.
      {agent !== 'claude' && ` Por ahora solo las carga Claude Code: con ${AGENT_LABEL[agent]} no se usan.`}
    </div>
    {b.skills.length > 0 && <div className="cn-list">{b.skills.map((s) => <div key={s.nombre} className="cn-row bt-nota">
      <span><b>{s.nombre}</b> <span className="t2">{s.descripcion}</span></span><span className="cn-tag">propia</span>
      <button className="tb-btn" title="Editar" aria-label="Editar" onClick={() => setF(s)}><Icon n="pencil" size={14} /></button>
      <button className="tb-btn" title="Borrar" aria-label="Borrar" onClick={() => ask({ title: `¿Borrar la skill ${s.nombre}?`, ok: 'Borrar', danger: true }).then((y) => { if (y) api(`/api/batutas/${b.id}/skills/${s.nombre}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'err')); })}><Icon n="trash" size={14} /></button>
    </div>)}</div>}
    {f ? <div className="bt-form">
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" style={{ width: 200 }} placeholder="nombre-en-minusculas" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        <input className="input" placeholder="Cuándo usarla, en una frase" value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
      </div>
      <textarea className="input bt-instr" placeholder="Los pasos o el conocimiento que necesita, en Markdown" value={f.contenido} onChange={(e) => setF({ ...f, contenido: e.target.value })} />
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><button className="btn" onClick={() => setF(null)}>Cancelar</button><button className="btn go" onClick={guardar}>Guardar skill</button></div>
    </div> : <button className="btn bt-add" onClick={() => setF({ nombre: '', descripcion: '', contenido: '' })}><Icon n="plus" size={14} />Añadir skill</button>}
  </>;
}

function Tareas({ b }: { b: Batuta }) {
  const [f, setF] = useState<Partial<Tarea> | null>(null);
  const form = useRef<HTMLDivElement>(null);
  // Al tocar una de la lista, el formulario sale debajo: se trae a la vista (en el móvil quedaba fuera).
  useEffect(() => { if (f) form.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [f?.id, !f]);
  const dias = new Set((f?.days || '').split(',').filter(Boolean).map(Number));
  const toggle = (d: number) => { const n = new Set(dias); if (n.has(d)) n.delete(d); else n.add(d); setF({ ...f, days: [...n].join(',') }); };
  const guardar = () => api('/api/batutas/tareas', { body: { ...f, batuta_id: b.id } }).then(() => setF(null)).catch((e) => toast(e.message, 'err'));
  return <>
    {h2('Programadas', b.tareas.length)}
    <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>Lo que hace sola a su hora{b.model_programado ? `, con ${b.model_programado}` : ''}. También se lo puedes pedir en su chat.</div>
    {b.tareas.length > 0 && b.mode !== 'auto' && <div className="bt-aviso"><span>Con «{modeInfo(b.mode === 'default' ? 'manual' : b.mode).label}» se para a pedirte permiso.</span><button className="btn" onClick={() => ponerBotEnAuto(b)}>Poner en Auto</button></div>}
    {b.tareas.length > 0 && <div className="cn-list">{b.tareas.map((t) => { const prox = proximaRutina(t); return <div key={t.id} className={'cn-row bt-fila bt-prog' + (t.enabled ? '' : ' pausa')}>
      <button className="bt-prog-b" onClick={() => setF(t)} title={`Editar «${t.nombre}»`}>
        <span className="bt-rutina-t"><b>{t.nombre}</b><small>{daysText(t.days)} a las {t.time}{prox ? ` · próxima: ${prox.texto}` : ' · en pausa'}</small></span>
      </button>
      <MandosRutina t={t} />
    </div>; })}</div>}
    {f ? <div className="bt-form" ref={form}>
      <input className="input" placeholder="Nombre (p. ej. «Ensayo de la mañana»)" value={f.nombre || ''} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
      <textarea className="input bt-instr" placeholder="El encargo, completo: qué revisar y cuándo avisarte" value={f.encargo || ''} onChange={(e) => setF({ ...f, encargo: e.target.value })} />
      <div className="cuando">
        <div className="days">{DAY_ORDER.map((d) => <button key={d} className={dias.has(d) ? 'on' : ''} onClick={() => toggle(d)}>{DAYS[d]}</button>)}</div>
        <input className="input" type="time" value={f.time || '08:00'} onChange={(e) => setF({ ...f, time: e.target.value })} style={{ width: 120 }} />
      </div>
      <div className="cuando">
        {f.id && <button className="btn no" onClick={() => ask({ title: `¿Borrar la rutina «${f.nombre}»?`, ok: 'Borrar', danger: true }).then((y) => { if (y) api(`/api/batutas/tareas/${f.id}`, { method: 'DELETE' }).then(() => setF(null)).catch((e) => toast(e.message, 'err')); })}><Icon n="trash" size={14} />Borrar</button>}
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={() => setF(null)}>Cancelar</button><button className="btn go" onClick={guardar}>Guardar</button>
      </div>
    </div> : <button className="btn bt-add" onClick={() => setF({ nombre: '', encargo: '', days: '1,2,3,4,5', time: '08:00' })}><Icon n="plus" size={14} />Añadir rutina</button>}
  </>;
}

/** En el título de un trabajo: el muñeco de su batuta en lugar del icono de sesión… */
export function BatutaDeSesion({ s }: { s: Session }) {
  const b = useBatutas()?.find((x) => x.id === s.batutaId);
  const items = useStore((st) => st.items[s.id]);
  if (!b) return null;
  const it = items ? { [s.id]: items } : {};
  return <MunecoPunto punto={puntoBatuta([s], it)} forma={b.forma} color={b.color} estado={estadoBatuta([s], it).estado} s={26} />;
}
/** …y su nombre en lugar del proyecto. */
export const useNombreBatuta = (id?: string | null) => useBatutas()?.find((x) => x.id === id)?.nombre;
