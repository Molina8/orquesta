// Estado global: conexión en tiempo real con el servidor y preferencias de la interfaz.
import { cambiarServidor, ruta, servidorActual, wsUrl } from './servidor';
/** 401: en el principal, a iniciar sesión; en otro servidor (p. ej. le cambiaron la contraseña), de vuelta al principal. */
const sinAcceso = () => { if (servidorActual()) { alert('Ese servidor ya no acepta la conexión: vuelve a añadirlo.'); cambiarServidor(''); } else location.href = '/login.html'; };
import { useMemo, useSyncExternalStore } from 'react';
import { proyectosReales, setSessionNames } from './util';
import { asentar, type Pendiente } from './outbox';
import { nativeNotify } from './native';

export type Project = { id: string; name: string; path: string; icon: string; color: string; sort: number; collapsed: number; created_at: number };
export type Pending = { reqId: string; kind: 'question' | 'permission' | 'plan' | 'secreto'; tool: string; input: any; suggestions: any[]; at: number };
export type Session = {
  id: string; projectId: string | null; parentId: string | null; name: string; cwd: string;
  status: 'starting' | 'idle' | 'working' | 'needs_you' | 'ended' | 'queued'; alive: boolean;
  createdAt: number; lastActivity: number | null; seenAt: number | null; stoppedAt: number | null;
  mode: string | null; model: string | null; effort?: string | null; bgTasks: number; tareas?: TareaFondo[]; sort: number; branch?: string | null;
  statusline: { model?: string; context?: number; rate5h?: number; rate7d?: number; reset5h?: number; reset7d?: number; version?: string; at?: number };
  pending: Pending[]; asleep?: boolean; pinned?: boolean; role?: string | null; origin?: string | null; nameAuto?: boolean;
  rama?: { branch: string; base: string } | null;
  queue?: { id: string; text: string }[]; /** Parada por el freno: lo que tiene en cola espera a que se quite. */ retenida?: boolean;
  /** Congelada por el gestor de memoria. */ congelada?: { desde: number; motivo: string } | null;
  agent?: AgentId; provider?: string | null; continuaDe?: string | null;
  acp?: { context?: number | null; models: { id: string; label: string }[]; model?: string | null; modes: { id: string; label: string }[]; mode?: string | null; name?: string } | null;
  /** Batuta (bot) de la que es este trabajo. */
  batutaId?: string | null;
  /** Si es una rutina (tarea programada) de su batuta: el id de la tarea. */
  rutina?: string | null;
};
/** Una tarea que sigue en segundo plano (comando, subagente, vigilancia…). */
export type TareaFondo = { id: string; tipo: string; estado: string; descripcion: string; comando?: string; agente?: string; herramienta?: string };
export type AgentId = 'claude' | 'antigravity' | 'codex' | 'opencode';
export type AgentsView = {
  agents: { id: AgentId; label: string; engine: 'claude' | 'acp'; installed: boolean; canLogin: boolean; loginHint?: string; loggedIn: boolean | null; providers: string[]; ownLogin: boolean; install: string; web: string; note?: string; models?: { id: string; label: string }[] }[];
  providers: { id: string; label: string; keyUrl: string; hint: string; models: string[]; set: boolean; masked: string | null }[];
};
export const AGENT_LABEL: Record<AgentId, string> = { claude: 'Claude Code', antigravity: 'Antigravity', codex: 'Codex', opencode: 'OpenCode' };
/** Nombre del agente de una sesión (Claude Code si no dice otro). */
export const agentName = (s?: { agent?: string | null } | null) => AGENT_LABEL[(s?.agent || 'claude') as AgentId] || 'El agente';
export type Item = {
  id: string; ts: number; kind: 'user' | 'assistant' | 'tool' | 'event';
  text?: string; images?: string[]; model?: string;
  toolId?: string; name?: string; input?: any; done?: boolean; error?: boolean; output?: string;
  add?: number; del?: number; agent?: { tokens?: number; durationMs?: number; tools?: number; type?: string };
  event?: 'interrupted' | 'compact' | 'error' | 'local'; meta?: any;
};
export type System = { cpu: number; ram: number; ramUsed: number; ramTotal: number; load: number; cores: number; swapUsed?: number; swapTotal?: number; temp?: number | null };
export type Toast = { id: number; text: string; kind?: 'err' | 'needs' | 'ok'; sessionId?: string };
export type SendHow = 'ahora' | 'cola' | 'parar';
export type Outbox = Pendiente;

export type AgentUsage = { h5?: number; d7?: number; r5?: number; r7?: number; at?: number };
export type Cuotas = { claude?: AgentUsage; antigravity?: AgentUsage };
/** Dólares gastados con claves de API (OpenCode), por proveedor. */
export type Gasto = Record<string, { hoy: number; mes: number; total: number }>;

export type Update = { current: string; repo: string; checkedAt: number; latest?: string; newer?: boolean; name?: string; url?: string; notes?: string; publishedAt?: string; error?: string };
export type ModelInfo = { alias: string; id: string | null; label: string; defaultEffort: string | null };
type State = {
  models: ModelInfo[];
  connected: boolean; ready: boolean; machine: string; colors: string[];
  projects: Project[]; sessions: Session[]; system: System | null; cuotas: Cuotas; gasto: Gasto;
  items: Record<string, Item[]>; /** Cuántos mensajes más antiguos quedan por cargar en cada sesión. */ antes: Record<string, number>; toasts: Toast[]; outbox: Outbox[]; /** Lo que Claude está escribiendo y aún no es un mensaje (por sesión). */ borradores: Record<string, string>; brake: { on: boolean; reason: string; hard?: boolean };
  update: Update | null;
};

let state: State = { models: [], connected: false, ready: false, machine: '', colors: [], projects: [], sessions: [], system: null, cuotas: {}, gasto: {}, items: {}, antes: {}, toasts: [], outbox: [], borradores: {}, brake: { on: false, reason: '' }, update: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
setSessionNames((id) => state.sessions.find((s) => s.id === id || s.id.startsWith(id))?.name);
export const getState = () => state;
/** Mete elementos de chat ajenos a una sesión viva (p. ej. una conversación del historial en modo lectura). */
export const setItems = (id: string, items: Item[]) => set({ items: { ...state.items, [id]: items } });
/** Directora: la que se creó así (recetas) o la que ha repartido trabajo en hijas. No se elige al crear la sesión. */
export const esDirectora = (s: { id?: string; role?: string | null } | undefined, sessions: { parentId: string | null }[]) =>
  !!s && (s.role === 'directora' || (!!s.id && sessions.some((k) => k.parentId === s.id)));
export const useEsDirectora = (s: { id?: string; role?: string | null } | undefined) => useStore((st) => esDirectora(s, st.sessions));

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => sel(state));
}
/** Los proyectos que se pueden elegir (sin el grupo de chats). */
export function useProyectos() {
  const todos = useStore((s) => s.projects);
  return useMemo(() => proyectosReales(todos), [todos]);
}

// ---------- conexión ----------
let ws: WebSocket | null = null;
let subs: string[] = [];
let retry = 0;
export function connect() {
  ws = new WebSocket(wsUrl('/ws'));
  ws.onopen = () => { retry = 0; set({ connected: true }); sendSubs(); reportView(); sendZona(); loadModels(); };
  ws.onclose = () => {
    set({ connected: false });
    fetch(ruta('/api/state')).then((r) => { if (r.status === 401) sinAcceso(); }).catch(() => {});
    setTimeout(connect, Math.min(8000, 500 * 2 ** retry++));
  };
  ws.onmessage = (e) => handle(JSON.parse(e.data));
}
const loadModels = () => fetch(ruta('/api/models')).then((r) => r.json()).then((d) => { if (d.models) set({ models: d.models }); }).catch(() => {});
const sendSubs = () => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'sub', ids: subs })); };
export function subscribe(ids: string[]) {
  const next = [...new Set(ids)].sort();
  if (next.join() === subs.join()) return;
  subs = next; sendSubs();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ws && ws.readyState > 1) connect(); reportView(); });
/** La hora de las rutinas es la de este dispositivo, no la del servidor (que suele ir en UTC). */
const sendZona = () => ws?.send(JSON.stringify({ t: 'zona', zona: Intl.DateTimeFormat().resolvedOptions().timeZone }));
/** Dice al servidor qué sesión estás mirando, para no mandarte avisos de lo que ya ves. */
function reportView() {
  if (ws?.readyState !== 1) return;
  ws.send(JSON.stringify({ t: 'view', id: route?.view === 'session' ? route.id : null, visible: document.visibilityState === 'visible' }));
}

/** Guarda lo último que se sabe de actualizaciones y avisa una vez por versión en este dispositivo. */
export function setUpdate(u: Update) {
  set({ update: u });
  if (u.newer && u.latest && localStorage.getItem('orq-aviso-version') !== u.latest) {
    localStorage.setItem('orq-aviso-version', u.latest);
    toast(`Hay una versión nueva de Orquesta: ${u.latest} (tienes la ${u.current}). Mírala en Ajustes › Acerca de.`, 'ok');
  }
}

function handle(m: any) {
  switch (m.t) {
    case 'update': setUpdate(m.update); break;
    case 'state': {
      const prev = state.sessions;
      set({ ready: true, machine: m.machine, colors: m.colors, projects: m.projects, sessions: m.sessions, system: m.system, cuotas: m.cuotas || state.cuotas, gasto: m.gasto || state.gasto, brake: m.brake || state.brake });
      if (m.update) setUpdate(m.update);
      if (prev.length) notifyChanges(prev, m.sessions);
      dispatchEvent(new Event('orq-batutas'));
      break;
    }
    case 'gasto': set({ gasto: m.gasto || {} }); break;
    case 'cuotas': set({ cuotas: m.cuotas || {} }); break;
    case 'batutas': dispatchEvent(new Event('orq-batutas')); break;
    case 'projects': set({ projects: m.list }); break;
    case 'sessions': notifyChanges(state.sessions, m.list); set({ sessions: m.list }); break;
    case 'system': set({ system: m.system, ...(m.brake ? { brake: m.brake } : {}) }); break;
    case 'snapshot': set({ items: { ...state.items, [m.id]: m.items }, antes: { ...state.antes, [m.id]: m.antes || 0 } }); settleOutbox(m.id); break;
    case 'items': {
      const cur = state.items[m.id] || [];
      const idx = new Map(cur.map((it, i) => [it.id, i]));
      const next = cur.slice();
      for (const it of m.items as Item[]) { const i = idx.get(it.id); if (i === undefined) { idx.set(it.id, next.length); next.push(it); } else next[i] = it; }
      set({ items: { ...state.items, [m.id]: next } });
      settleOutbox(m.id);
      break;
    }
    case 'borrador': {
      const { [m.id]: _fuera, ...resto } = state.borradores;
      set({ borradores: m.text ? { ...resto, [m.id]: m.text } : resto });
      break;
    }
    case 'notice': if (m.text && !/waiting for your input|needs your permission|needs your attention/i.test(m.text)) toast(m.text, undefined, m.id); break;
  }
}

// Avisos dentro de la app cuando una sesión te necesita o termina (las notificaciones push llegan en la Fase 4).
function notifyChanges(prev: Session[], next: Session[]) {
  const before = new Map(prev.map((s) => [s.id, s]));
  for (const s of next) {
    const p = before.get(s.id);
    if (!p || s.id === currentSessionId()) continue;
    if (s.status === 'needs_you' && p.status !== 'needs_you') { toast(`${s.name} te necesita`, 'needs', s.id); nativeNotify(s.name, 'Te necesita'); }
    else if (s.status === 'idle' && p.status === 'working' && !s.parentId) { toast(`${s.name} ha terminado`, 'ok', s.id); nativeNotify(s.name, 'Ha terminado'); }
  }
}

// ---------- mensajes enviados que aún no aparecen en el transcript ----------
// La regla está en outbox.ts: cada mensaje tuyo nuevo en el chat retira al provisional más antiguo.
const usados = new Set<string>();
export function addOutbox(o: Omit<Outbox, 'base'>) {
  const items = state.items[o.sessionId];
  set({ outbox: [...state.outbox, { ...o, base: items ? items.filter((i) => i.kind === 'user').length : null }] });
}
export function dropOutbox(key: string) { set({ outbox: state.outbox.filter((o) => o.key !== key) }); }
function settleOutbox(id: string) {
  const out = asentar(state.outbox, id, state.items[id] || [], usados);
  if (out !== state.outbox) set({ outbox: out });
}
setInterval(() => { const now = Date.now(); const out = state.outbox.filter((o) => now - o.at < 120000); if (out.length !== state.outbox.length) set({ outbox: out }); }, 10000);

// ---------- avisos ----------
let toastId = 0;
export function toast(text: string, kind?: Toast['kind'], sessionId?: string) {
  const t = { id: ++toastId, text, kind, sessionId };
  set({ toasts: [...state.toasts.slice(-3), t] });
  setTimeout(() => dismiss(t.id), kind === 'needs' ? 9000 : 5000);
}
export const dismiss = (id: number) => set({ toasts: state.toasts.filter((t) => t.id !== id) });

// ---------- API ----------
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: Blob | File } = {}): Promise<T> {
  const r = await fetch(ruta(path), {
    method: opts.method || (opts.body || opts.raw ? 'POST' : 'GET'),
    headers: opts.raw ? { 'Content-Type': 'application/octet-stream' } : opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.raw || (opts.body ? JSON.stringify(opts.body) : undefined),
  });
  if (r.status === 401) { sinAcceso(); throw new Error('Inicia sesión'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Error ${r.status}`), { status: r.status, autorizar: data.autorizar as string | undefined });
  return data;
}
/** Carga el tramo de mensajes anterior al primero que tenemos (al subir en el chat). */
const cargando = new Set<string>();
export async function cargarAnteriores(id: string) {
  const cur = state.items[id];
  if (!cur?.length || !state.antes[id] || cargando.has(id)) return;
  cargando.add(id);
  try {
    const r = await api<{ items: Item[]; antes: number }>(`/api/sessions/${id}/items?antes=${encodeURIComponent(cur[0].id)}`);
    const ya = new Set((state.items[id] || []).map((x) => x.id));
    set({ items: { ...state.items, [id]: [...r.items.filter((x) => !ya.has(x.id)), ...(state.items[id] || [])] }, antes: { ...state.antes, [id]: r.antes } });
  } finally { cargando.delete(id); }
}

export const act = (id: string, action: string, body: unknown = {}) =>
  api(`/api/sessions/${id}/${action}`, { body }).catch((e) => { toast(e.message, 'err'); throw e; });

export async function upload(file: File | Blob, sessionId?: string, name?: string) {
  const n = name || (file as File).name || 'imagen.png';
  return api<{ path: string; url: string }>(`/api/upload?session=${sessionId || 'nueva'}&name=${encodeURIComponent(n)}`, { raw: file });
}

// ---------- navegación (hash) ----------
export type Route = { view: 'home' } | { view: 'session'; id: string } | { view: 'new'; projectId?: string } | { view: 'history'; id?: string } | { view: 'server' } | { view: 'map' } | { view: 'connectors' } | { view: 'recipes' } | { view: 'batuta'; id: string } | { view: 'rutinas' };
export function parseRoute(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 's' && b) return { view: 'session', id: b };
  if (a === 'nueva') return { view: 'new', projectId: b || undefined };
  if (a === 'historial') return { view: 'history', id: b || undefined };
  if (a === 'servidor') return { view: 'server' };
  if (a === 'mapa') return { view: 'map' };
  if (a === 'recetas') return { view: 'recipes' };
  if (a === 'conectores') return { view: 'connectors' };
  if (a === 'b' && b) return { view: 'batuta', id: b };
  if (a === 'rutinas') return { view: 'rutinas' };
  return { view: 'home' };
}
export const go = (path: string) => { if (location.hash !== '#/' + path) location.hash = '/' + path; };
let route = parseRoute();
const routeListeners = new Set<() => void>();
let previa = '';
/** La ruta desde la que se llegó a la actual (vacía si se abrió directamente). */
export const rutaPrevia = () => previa;
window.addEventListener('hashchange', (e) => { previa = e.oldURL ? new URL(e.oldURL).hash : ''; route = parseRoute(); routeListeners.forEach((l) => l()); reportView(); });
export const useRoute = () => useSyncExternalStore((l) => { routeListeners.add(l); return () => routeListeners.delete(l); }, () => route);
const currentSessionId = () => (route.view === 'session' && document.visibilityState === 'visible' ? route.id : null);

// ---------- preferencias ----------
export type Prefs = { theme: 'dark' | 'light' | 'auto'; sideTab: 'proyectos' | 'estado'; sort: 'manual' | 'reciente' | 'prioridad'; sidebar: boolean; panel: null | 'terminal' | 'cambios' | 'archivos' | 'web' | 'encargos'; panelWide: boolean; split: string[]; folded: string[]; sendHow: SendHow; /** Modo código (proyectos y sesiones) o modo bot (batutas). */ modo?: 'codigo' | 'bot' };
const PREFS_KEY = 'orq-prefs';
let prefs: Prefs = { theme: 'dark', sideTab: 'proyectos', sort: 'manual', sidebar: true, panel: null, panelWide: false, split: [], folded: [], sendHow: 'ahora', ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
// Antes la vista dividida guardaba una sola sesión.
if (!Array.isArray(prefs.folded)) prefs.folded = [];
if (!Array.isArray(prefs.split)) prefs.split = prefs.split ? [prefs.split as unknown as string] : [];
const prefListeners = new Set<() => void>();
export const getPrefs = () => prefs;
export const usePrefs = () => useSyncExternalStore((l) => { prefListeners.add(l); return () => prefListeners.delete(l); }, () => prefs);
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  if (p.theme) { localStorage.setItem('orq-tema', p.theme); applyTheme(); }
  prefListeners.forEach((l) => l());
}
export function applyTheme() {
  const light = prefs.theme === 'light' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches);
  if (light) document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#FAFAF9' : '#0E1015');
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
