// Formatos y agrupación del chat: convierte los pasos de Claude Code en "qué y por qué".
import { ruta } from './servidor';
import type { Item, Session, TareaFondo } from './store';

export const fileUrl = (p: string) => ruta(`/api/file?p=${encodeURIComponent(p)}`);
export const MEDIA_RE = /\.(png|jpe?g|gif|webp|svg|avif|heic|mp4|webm|mov|mp3|wav|m4a|ogg|pdf)$/i;
export const IMG_RE = /\.(png|jpe?g|gif|webp|svg|avif|heic)$/i;
export const VIDEO_RE = /\.(mp4|webm|mov)$/i;
/** Adónde va un enlace del chat: una web local del servidor (localhost:puerto) a la vista previa; el resto, al navegador. */
export function destinoEnlace(href: string): { tipo: 'vista'; puerto: number } | { tipo: 'fuera'; url: string } | null {
  let u: URL;
  try { u = new URL(href); } catch { return null; }
  if (u.protocol === 'mailto:') return { tipo: 'fuera', url: href };
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(u.hostname) && u.port) return { tipo: 'vista', puerto: Number(u.port) };
  return { tipo: 'fuera', url: href };
}

const CLASE_TAREA: Record<string, string> = { shell: 'Comando', subagent: 'Subagente', monitor: 'Vigilancia', workflow: 'Flujo', teammate: 'Compañero', 'cloud session': 'Sesión en la nube', 'MCP task': 'Herramienta' };
/** Cómo se enseña una tarea en segundo plano: qué es, de qué clase y el detalle (el comando, si no es ya el título). */
export function etiquetaTarea(t: TareaFondo) {
  const titulo = t.descripcion || t.comando || t.herramienta || `Tarea ${t.id}`;
  const clase = (CLASE_TAREA[t.tipo] || t.tipo) + (t.agente ? ` · ${t.agente}` : '');
  return { titulo, clase, detalle: t.comando && t.comando !== titulo ? t.comando : '' };
}

/** Lo que se sabe de una tarea al preguntar por ella. */
export type SalidaTarea = { ruta: string | null; texto: string; recortada: boolean; desde?: number | null; ultima?: string };
/** La segunda línea de una tarea: lo último que ha escrito o, si aún no hay nada, qué es. */
export function detalleTarea(clase: string, r: SalidaTarea | null) {
  return r?.ultima ? r.ultima : r?.ruta ? `${clase} · aún no ha escrito nada` : clase;
}
/** Cuánto lleva en marcha: «40 s», «12 min», «1 h 5 min». */
export function lleva(ms: number) {
  const s = Math.max(1, Math.floor(ms / 1000)), m = Math.floor(s / 60);
  return s < 60 ? `${s} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export const base = (p: string) => (p || '').split('/').filter(Boolean).pop() || p;

/** "claude-opus-5-5" → "Opus 5.5" sin listas fijas de modelos. */
export function modelName(id?: string | null) {
  if (!id) return '';
  const g = id.match(/^gpt-([\d.]+)((?:-[a-z]+)*)$/i);
  if (g) return `GPT-${g[1]}${g[2].split('-').filter(Boolean).map((w) => ' ' + w[0].toUpperCase() + w.slice(1)).join('')}`;
  const m = id.match(/(?:claude-)?([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/i);
  if (!m) return id;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}`;
}

export function hhmm(ts: number) { return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }); }
export function when(ts?: number | null) {
  if (!ts) return '';
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return hhmm(ts);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'ayer';
  if (now.getTime() - ts < 6 * 864e5) return d.toLocaleDateString('es-ES', { weekday: 'short' });
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}
export function ago(ts?: number | null) {
  if (!ts) return '';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'ahora';
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return when(ts);
}
export function dur(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  if (m < 60) return r ? `${m} min ${r} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
export const tokens = (n?: number) => (n === undefined ? '' : n >= 1000 ? `${Math.round(n / 1000)}k tokens` : `${n} tokens`);
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 2 ** 30 ? `${Math.round(n / 1048576)} MB` : `${(n / 2 ** 30).toFixed(1)} GB`);

// ---------- herramientas ----------
type Cat = 'bash' | 'read' | 'edit' | 'create' | 'search' | 'web' | 'skill' | 'mcp' | 'other';
const HIDDEN = new Set(['TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TodoWrite', 'ToolSearch', 'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode', 'TaskOutput', 'TaskStop']);
export const isHiddenTool = (n?: string) => HIDDEN.has(n || '');
export const isAgentTool = (n?: string) => n === 'Agent' || n === 'Task';
function cat(name = ''): Cat {
  if (name === 'Bash' || name === 'BashOutput' || name === 'KillShell' || name === 'Monitor') return 'bash';
  if (name === 'Read' || name === 'NotebookRead') return 'read';
  if (name === 'Edit' || name === 'MultiEdit' || name === 'NotebookEdit') return 'edit';
  if (name === 'Write') return 'create';
  if (name === 'Grep' || name === 'Glob' || name === 'LS') return 'search';
  if (name === 'WebFetch' || name === 'WebSearch') return 'web';
  if (name === 'Skill') return 'skill';
  if (name.startsWith('mcp__')) return 'mcp';
  return 'other';
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const VERB: Record<Cat, (n: number) => string> = {
  bash: (n) => `ejecutó ${plural(n, 'comando', 'comandos')}`,
  read: (n) => `leyó ${plural(n, 'archivo', 'archivos')}`,
  edit: (n) => `editó ${plural(n, 'archivo', 'archivos')}`,
  create: (n) => `creó ${plural(n, 'archivo', 'archivos')}`,
  search: (n) => `buscó ${n === 1 ? 'una vez' : `${n} veces`}`,
  web: (n) => `consultó ${plural(n, 'página', 'páginas')}`,
  skill: (n) => `usó ${plural(n, 'habilidad', 'habilidades')}`,
  mcp: (n) => `usó ${plural(n, 'herramienta', 'herramientas')}`,
  other: (n) => `hizo ${plural(n, 'paso', 'pasos')}`,
};
const ORDER: Cat[] = ['edit', 'create', 'bash', 'read', 'search', 'web', 'skill', 'mcp', 'other'];
const LEAD: Record<Cat, string> = { bash: 'terminal', read: 'file', edit: 'pencil', create: 'pencil', search: 'search', web: 'globe', skill: 'zap', mcp: 'zap', other: 'list' };

export function stepText(it: Item): string {
  const i = it.input || {};
  switch (it.name) {
    case 'Bash': return i.description || i.command || 'Comando';
    case 'BashOutput': return 'Leer la salida de un comando en segundo plano';
    case 'KillShell': return 'Parar un comando en segundo plano';
    case 'Read': return `Leer ${base(i.file_path)}`;
    case 'Edit': case 'MultiEdit': return `Editar ${base(i.file_path)}`;
    case 'NotebookEdit': return `Editar ${base(i.notebook_path)}`;
    case 'Write': return `Crear ${base(i.file_path)}`;
    case 'Grep': return `Buscar «${i.pattern}»${i.path ? ` en ${base(i.path)}` : ''}`;
    case 'Glob': return `Buscar archivos ${i.pattern}`;
    case 'WebFetch': try { return `Leer ${new URL(i.url).host}`; } catch { return 'Leer una página'; }
    case 'WebSearch': return `Buscar en la web «${i.query}»`;
    case 'Skill': return `Habilidad ${i.skill || i.name || ''}`;
    case 'mcp__orquesta__listar_sesiones': return 'Mirar cómo van las sesiones hijas';
    case 'mcp__orquesta__estado': return `Ver cómo va ${short(i.id)}`;
    case 'mcp__orquesta__enviar': return `Escribir a ${short(i.id)}: «${String(i.mensaje || '').slice(0, 60)}»`;
    case 'mcp__orquesta__resultado': return `Leer el resultado de ${short(i.id)}`;
    case 'mcp__orquesta__parar': return `${i.cerrar ? 'Cerrar' : 'Parar'} ${short(i.id)}`;
    case 'mcp__orquesta__avisar': return `Avisarte al móvil: «${String(i.mensaje || '').slice(0, 80)}»`;
    default:
      if (it.name?.startsWith('mcp__')) { const [, srv, tool] = it.name.split('__'); return `${tool?.replace(/_/g, ' ')} · ${srv}`; }
      return it.name || 'Paso';
  }
}
/** Nombre de una sesión a partir de su id (o el principio del id). */
let sessionNames: (id: string) => string | undefined = () => undefined;
export const setSessionNames = (f: typeof sessionNames) => { sessionNames = f; };
const short = (id?: string) => (id ? `«${sessionNames(id) || id.slice(0, 8)}»` : 'una hija');
export const stepFile = (it: Item): string | undefined => it.input?.file_path || it.input?.notebook_path;

export type Group = { key: string; steps: Item[]; summary: string; lead: string; desc: string; add: number; del: number; failed: number; live: boolean };
export function summarize(steps: Item[]): Group {
  const counts = new Map<Cat, number>();
  for (const s of steps) {
    const c = cat(s.name);
    if (c === 'read' || c === 'edit' || c === 'create') {
      // Un archivo editado tres veces cuenta como uno.
      const f = stepFile(s);
      if (f && steps.some((o) => o !== s && cat(o.name) === c && stepFile(o) === f && steps.indexOf(o) < steps.indexOf(s))) continue;
    }
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  const parts = ORDER.filter((c) => counts.has(c)).map((c) => VERB[c](counts.get(c)!));
  const summary = parts.join(', ');
  const dom = ORDER.find((c) => counts.has(c)) || 'other';
  const last = steps[steps.length - 1];
  return {
    key: steps[0].id, steps, summary: summary[0].toUpperCase() + summary.slice(1), lead: LEAD[dom], desc: stepText(last),
    add: steps.reduce((a, s) => a + (s.add || 0), 0), del: steps.reduce((a, s) => a + (s.del || 0), 0),
    failed: steps.filter((s) => s.done && s.error).length, live: steps.some((s) => !s.done),
  };
}

// ---------- bloques del chat ----------
export type Block =
  | { t: 'user'; item: Item }
  | { t: 'text'; item: Item }
  | { t: 'group'; g: Group }
  | { t: 'agent'; item: Item }
  | { t: 'event'; item: Item }
  | { t: 'plan'; item: Item }
  | { t: 'child'; item: Item }
  | { t: 'report'; item: Item }
  | { t: 'meta'; key: string; ms: number; model?: string; at: number; turn: number };

export function buildBlocks(items: Item[], s: Session | undefined): { blocks: Block[]; turns: { key: string; state: 'ok' | 'err' | 'needs' }[] } {
  const blocks: Block[] = [];
  let run: Item[] = [];
  const flush = () => { if (run.length) { blocks.push({ t: 'group', g: summarize(run) }); run = []; } };
  let turnStart = 0, lastTs = 0, model: string | undefined, hasOutput = false, turn = 0;
  const turns: { key: string; state: 'ok' | 'err' | 'needs' }[] = [];
  const endTurn = () => {
    flush();
    if (turnStart && hasOutput && lastTs > turnStart) blocks.push({ t: 'meta', key: `meta-${turn}`, ms: lastTs - turnStart, model, at: lastTs, turn });
    hasOutput = false;
  };
  for (const it of items) {
    if (it.kind === 'user') {
      endTurn();
      turn++; turnStart = it.ts;
      blocks.push(it.text?.startsWith('[Orquesta]') ? { t: 'report', item: it } : { t: 'user', item: it });
      turns.push({ key: it.id, state: 'ok' });
      continue;
    }
    lastTs = Math.max(lastTs, it.ts);
    if (it.kind === 'tool') {
      if (isAgentTool(it.name)) { flush(); blocks.push({ t: 'agent', item: it }); hasOutput = true; continue; }
      if (it.name === 'ExitPlanMode') { flush(); blocks.push({ t: 'plan', item: it }); continue; }
      if (it.name === 'mcp__orquesta__crear_sesion') { flush(); blocks.push({ t: 'child', item: it }); hasOutput = true; continue; }
      if (isHiddenTool(it.name)) continue;
      run.push(it); hasOutput = true;
      if (it.error && turns.length) turns[turns.length - 1].state = 'err';
      continue;
    }
    flush();
    if (it.kind === 'assistant') { blocks.push({ t: 'text', item: it }); model = it.model || model; hasOutput = true; }
    else if (it.kind === 'event') {
      blocks.push({ t: 'event', item: it });
      if (it.event === 'error' && turns.length) turns[turns.length - 1].state = 'err';
    }
  }
  const busy = s && (s.status === 'working' || s.status === 'needs_you' || s.status === 'starting');
  if (busy) flush(); else endTurn();
  if (s?.status === 'needs_you' && turns.length) turns[turns.length - 1].state = 'needs';
  return { blocks, turns };
}

// ---------- lista de tareas de Claude ----------
export type Task = { id: string; subject: string; active?: string; status: string };
export function tasksFrom(items: Item[]): Task[] {
  let tasks: Task[] = [];
  for (const it of items) {
    if (it.kind !== 'tool') continue;
    if (it.name === 'TodoWrite' && Array.isArray(it.input?.todos)) {
      tasks = it.input.todos.map((t: any, i: number) => ({ id: String(i + 1), subject: t.content, active: t.activeForm, status: t.status }));
    } else if (it.name === 'TaskCreate') {
      const m = it.output?.match(/#(\d+)/);
      tasks.push({ id: m ? m[1] : String(tasks.length + 1), subject: it.input?.subject || it.input?.description || 'Tarea', active: it.input?.activeForm, status: 'pending' });
    } else if (it.name === 'TaskUpdate') {
      const t = tasks.find((x) => x.id === String(it.input?.taskId));
      if (t) { if (it.input.status) t.status = it.input.status; if (it.input.subject) t.subject = it.input.subject; if (it.input.activeForm) t.active = it.input.activeForm; }
      if (it.input?.status === 'deleted') tasks = tasks.filter((x) => x.id !== String(it.input.taskId));
    }
  }
  return tasks;
}

// ---------- estado de una sesión en la barra lateral ----------
export type Indicator = 'working' | 'needs' | 'done' | 'fail' | 'starting' | 'ended' | 'queued' | '';
export function indicator(s: Session, items?: Item[]): Indicator {
  if (s.status === 'needs_you' || s.pending.length) return 'needs';
  if (s.status === 'working') return 'working';
  if (s.status === 'starting') return 'starting';
  if (s.status === 'queued') return 'queued';
  const last = items?.[items.length - 1];
  if (last?.kind === 'event' && last.event === 'error') return 'fail';
  if (s.status === 'idle' && s.stoppedAt && (!s.seenAt || s.stoppedAt > s.seenAt)) return 'done';
  return '';
}
export const STATUS_TEXT: Record<string, string> = { working: 'Trabajando', needs: 'Te necesita', done: 'Por revisar', fail: 'Falló', starting: 'Arrancando', ended: 'Cerrada', queued: 'En pausa', '': 'En reposo' };

export const MODES = [
  { id: 'manual', label: 'Preguntar', hint: 'Te pide permiso antes de cambiar nada', c: 'var(--att)' },
  { id: 'acceptEdits', label: 'Aceptar ediciones', hint: 'Edita archivos sin preguntar; pregunta para comandos', c: 'var(--work)' },
  { id: 'plan', label: 'Plan', hint: 'Solo investiga y te propone un plan', c: 'var(--queue)' },
  { id: 'auto', label: 'Auto', hint: 'Decide solo y para en lo arriesgado', c: 'var(--ok)' },
];
export const modeInfo = (m?: string | null) => MODES.find((x) => x.id === m) || (m === 'bypassPermissions' ? { id: m, label: 'Sin permisos', hint: 'Lo hace todo sin preguntar', c: 'var(--err)' } : MODES[0]);

const ACP_MODE_META: Record<string, { hint: string; c: string }> = {
  default: { hint: 'Te pide permiso antes de cambiar nada', c: 'var(--att)' },
  manual: { hint: 'Te pide permiso antes de cambiar nada', c: 'var(--att)' },
  'accept-edits': { hint: 'Edita archivos sin preguntar; pregunta para comandos', c: 'var(--work)' },
  acceptedits: { hint: 'Edita archivos sin preguntar; pregunta para comandos', c: 'var(--work)' },
  plan: { hint: 'Solo investiga y te propone un plan', c: 'var(--queue)' },
  auto: { hint: 'Decide solo y para en lo arriesgado', c: 'var(--ok)' },
};
export type AcpModeOption = { id: string; label: string; hint?: string; c: string };
/** Enriquece los modos que anuncia un agente ACP y añade «Auto» de Orquesta si el agente no lo trae. */
export function acpModes(modes: { id: string; label: string }[]): AcpModeOption[] {
  const list: AcpModeOption[] = modes.map((m) => {
    const meta = ACP_MODE_META[m.id.toLowerCase()];
    return { ...m, hint: meta?.hint, c: meta?.c || 'var(--t2)' };
  });
  if (list.length && !list.some((m) => m.id === 'auto')) {
    list.push({ id: 'auto', label: 'Auto', hint: ACP_MODE_META.auto.hint, c: ACP_MODE_META.auto.c });
  }
  return list;
}
const MODEL_HINT: Record<string, string> = { opus: 'El más capaz', sonnet: 'Rápido y equilibrado', haiku: 'El más rápido y barato' };
export const modelHint = (alias: string) => MODEL_HINT[alias] || '';
export const EFFORTS = [
  { id: 'low', label: 'Bajo', hint: 'Responde rápido, piensa poco' },
  { id: 'medium', label: 'Medio', hint: 'Equilibrado; gasta menos uso' },
  { id: 'high', label: 'Alto', hint: 'Piensa más en tareas difíciles' },
  { id: 'xhigh', label: 'Muy alto', hint: 'Para problemas complicados' },
  { id: 'max', label: 'Máximo', hint: 'Todo el razonamiento posible; gasta mucho uso' },
];
export const effortLabel = (e?: string | null) => EFFORTS.find((x) => x.id === e)?.label.toLowerCase() || '';
/** Alias de familia ("opus") a partir de un id o un nombre visible ("claude-opus-5-5", "Opus 5.5"). */
export const familyOf = (m?: string | null) => (m || '').toLowerCase().match(/(opus|sonnet|haiku|[a-z]+)(?=[\s-]\d|$)/)?.[1] || null;
export const COLOR_HEX: Record<string, string> = { coral: '#D97757', amber: '#DDAE5A', green: '#74B58C', teal: '#62B0A8', blue: '#7FA3DE', violet: '#9C92CC', pink: '#D2708F', gray: '#8B9099' };
export const colorBg = (c: string) => `color-mix(in srgb, ${COLOR_HEX[c] || COLOR_HEX.violet} 20%, transparent)`;

// ---------- uso de las suscripciones (ventana de 5 horas y semanal) ----------
export type AgentUsage = { h5?: number; d7?: number; r5?: number; r7?: number; at?: number };
/** Normaliza una lectura de cuota (5 h y semanal). Si una ventana ya se reinició, vale 0 hasta la próxima lectura. */
export function normalizarUso(x: { h5?: number; d7?: number; r5?: number; r7?: number; at?: number } | null | undefined): AgentUsage | null {
  if (!x || !x.at) return null;
  const now = Date.now(), age = now - x.at;
  const win = (v: number | undefined, reset: number | undefined, span: number) => {
    if (v === undefined) return { v: undefined, r: undefined };
    if (reset) return reset <= now ? { v: 0, r: undefined } : { v, r: reset };
    return { v: age < span ? v : undefined, r: undefined }; // lecturas antiguas sin hora de reinicio
  };
  const a = win(x.h5, x.r5, 5 * 3600e3), b = win(x.d7, x.r7, 7 * 864e5);
  return { h5: a.v, r5: a.r, d7: b.v, r7: b.r };
}
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** «hoy a las 18:40», «mañana a las 09:00», «el jueves a las 10:00». Corto: «18:40», «mañ», «jue». */
export function resetWhen(ts: number, short = false) {
  const d = new Date(ts), now = new Date();
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 864e5);
  if (short) return days === 0 ? hhmm(ts) : days === 1 ? 'mañ.' : DIAS[d.getDay()].slice(0, 3);
  return `${days === 0 ? 'hoy' : days === 1 ? 'mañana' : 'el ' + DIAS[d.getDay()]} a las ${hhmm(ts)}`;
}
/** «2 h 10 min», «35 min», «3 días». */
export function untilText(ts: number) {
  const m = Math.max(1, Math.round((ts - Date.now()) / 60e3));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const dd = Math.round(h / 24);
  return dd === 1 ? '1 día' : `${dd} días`;
}

/** Cuenta atrás corta para la barra inferior: «35m», «2h 48m», «4d 6h». */
export function cuentaAtras(ts: number) {
  const m = Math.max(0, Math.floor((ts - Date.now()) / 60e3));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return mm ? `${h}h ${mm}m` : `${h}h`;
  return `${mm}m`;
}

// ---------- agente y cuenta de cada sesión ----------
const NOMBRE_AGENTE: Record<string, string> = { claude: 'Claude', antigravity: 'Antigravity', codex: 'Codex', opencode: 'OpenCode' };
const CUENTA_PROPIA: Record<string, string> = { claude: 'Tu suscripción', antigravity: 'Cuenta de Google', codex: 'Cuenta de ChatGPT', opencode: 'Modelos de OpenCode' };
export const PROVEEDOR: Record<string, string> = { anthropic: 'Anthropic', openrouter: 'OpenRouter', xai: 'xAI', openai: 'OpenAI' };
export type CuentaSesion = { agente: string; nombre: string; cuenta: string; clave: string };

/** Con qué agente y con qué cuenta trabaja una sesión. `clave` agrupa las sesiones que gastan la misma cuota. */
export function cuentaSesion(s: Pick<Session, 'agent' | 'provider'>): CuentaSesion {
  const agente = s.agent || 'claude';
  const p = s.provider || '';
  return { agente, nombre: NOMBRE_AGENTE[agente] || agente, cuenta: p ? PROVEEDOR[p] || p : CUENTA_PROPIA[agente] || 'Su cuenta', clave: p || agente };
}

/** Segunda línea de una sesión en reposo: el modelo, la cuenta si es de pago por uso y la rama solo si es propia. */
export function lineaSesion(s: Session) {
  const modelo = s.statusline?.model || modelName(s.model) || cuentaSesion(s).nombre;
  return [modelo, s.provider ? PROVEEDOR[s.provider] || s.provider : '', s.rama?.branch || ''].filter(Boolean).join(' · ');
}

export type UsoCuenta = CuentaSesion & { sesiones: number; tipo: 'ventanas' | 'sin-datos' | 'pago-por-uso'; uso?: AgentUsage | null };
/** Uso por cuenta: Claude y Antigravity con sus ventanas, las claves de API pagan por uso y del resto no hay cuota oficial. */
export function usoPorCuenta(sessions: Session[], cuotas?: { claude?: AgentUsage; antigravity?: AgentUsage }): UsoCuenta[] {
  const abiertas = sessions.filter((s) => s.status !== 'ended');
  const m = new Map<string, UsoCuenta>();
  const claude = cuentaSesion({});
  m.set('claude', { ...claude, sesiones: 0, tipo: 'ventanas', uso: normalizarUso(cuotas?.claude) });
  const agyUso = normalizarUso(cuotas?.antigravity);
  if (agyUso && (agyUso.h5 !== undefined || agyUso.d7 !== undefined)) {
    m.set('antigravity', { ...cuentaSesion({ agent: 'antigravity' }), sesiones: 0, tipo: 'ventanas', uso: agyUso });
  }
  for (const s of abiertas) {
    const c = cuentaSesion(s);
    const x = m.get(c.clave) || { ...c, sesiones: 0, tipo: s.provider ? 'pago-por-uso' : 'sin-datos' as const };
    x.sesiones++;
    m.set(c.clave, x);
  }
  return [...m.values()];
}

/** Punto de estado de una sesión: amarillo parpadeando si trabaja, azul si espera tu respuesta, verde si terminó y no lo has visto. */
export type Punto = 'trabaja' | 'pregunta' | 'listo' | 'falla' | 'cola';
export function puntoEstado(ind: string): Punto | null {
  return ({ working: 'trabaja', starting: 'trabaja', needs: 'pregunta', done: 'listo', fail: 'falla', queued: 'cola' } as Record<string, Punto>)[ind] || null;
}

/** Texto con el que un elemento elegido en la vista previa entra en tu mensaje: dónde está, su selector y su HTML. */
export function referenciaElemento(x: { port: number; path: string; selector: string; html: string }) {
  return `Elemento de la vista previa (localhost:${x.port}${x.path}), selector \`${x.selector}\`:\n\`\`\`html\n${x.html}\n\`\`\``;
}

// Claves con forma reconocible: si se pegan en el chat, Orquesta ofrece guardarlas en la bóveda en vez de enviarlas a la IA.
const SECRETOS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'CLAVE_PRIVADA'],
  [/\b[sr]k_(live|test)_[A-Za-z0-9]{16,}/, 'STRIPE_SECRET_KEY'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, 'ANTHROPIC_API_KEY'],
  [/\bsk-or-[A-Za-z0-9_-]{20,}/, 'OPENROUTER_API_KEY'],
  [/\bxai-[A-Za-z0-9]{20,}/, 'XAI_API_KEY'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'OPENAI_API_KEY'],
  [/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'GITHUB_TOKEN'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS_ACCESS_KEY_ID'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'GOOGLE_API_KEY'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'SLACK_TOKEN'],
];
/** La primera clave que aparezca en el texto, con un nombre de variable propuesto para guardarla; si no hay, null. */
export function extraerSecreto(texto: string): { nombre: string; valor: string } | null {
  for (const [re, nombre] of SECRETOS) {
    const m = texto.match(re);
    if (!m) continue;
    // Una clave privada va entera, de BEGIN a END.
    const valor = nombre === 'CLAVE_PRIVADA' ? (texto.slice(m.index!).match(/-----BEGIN [\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/)?.[0] || texto.slice(m.index!)) : m[0];
    return { nombre, valor };
  }
  return null;
}
export const pareceSecreto = (texto: string) => extraerSecreto(texto)?.nombre ?? null;

/** «Dónde se consigue» un secreto: si trae una dirección https, se enlaza y se enseña corta (sin https ni www). */
export function dondeConseguir(donde: string): { antes: string; url: string | null; texto: string; despues: string } {
  const m = donde.match(/https:\/\/[^\s<>"']+[^\s<>"'.,;:)]/);
  if (!m || m.index === undefined) return { antes: donde, url: null, texto: '', despues: '' };
  const texto = m[0].replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '');
  return { antes: donde.slice(0, m.index), url: m[0], texto, despues: donde.slice(m.index + m[0].length) };
}

/** Dólares: «$0.49», «$12.3», «$128». */
export const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n)}`;

/** Las novedades de una versión son la descripción de su pull request: fuera las firmas, que no le dicen nada al usuario. */
export const limpiarNovedades = (md?: string) => (md || '').replace(/\r\n?/g, '\n')
  .split('\n').filter((l) => !/^\s*(🤖\s*Generated with|Co-Authored-By:)/i.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim();

/** El grupo de los chats sueltos (sesiones sin proyecto). Para el servidor es un proyecto más, pero no se elige como tal. */
export const CHATS = 'chats';
export const proyectosReales = <P extends { id: string }>(ps: P[]) => ps.filter((p) => p.id !== CHATS);
/** Los de la barra lateral: «Chats» solo si tiene alguna sesión, y al final. */
export const proyectosVisibles = <P extends { id: string }>(ps: P[], sesiones: { projectId: string | null }[]) =>
  [...proyectosReales(ps), ...(sesiones.some((s) => s.projectId === CHATS) ? ps.filter((p) => p.id === CHATS) : [])];
