// Sesiones: Claude Code interactivo real dentro de tmux, observado con hooks HTTP y el transcript.
import { descongelarId } from './cgrupo.ts';
import { branchInfo, createBranch, ramaSiSePuede, removeBranch } from './ramas.ts';
import { tareasFondo, type TareaFondo } from './tareas.ts';
import type { Contexto } from './contexto.ts';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { ADJ_DIR, BASE, CFG, CHATS_DIR, discoPuesto, inside, CLAUDE, CLAUDE_PROYECTOS, HOME, SESS_DIR, STATUSLINE } from './config.ts';
import { componerInstrucciones } from './instrucciones.ts';
import { batuta as batutaDe, carpetaBatuta, entornoDeBatuta, esChatDeBatuta, instruccionesDeBatuta, marcarChat } from './batutas.ts';
import { logStatus, q, type ProjectRow, type SessionRow } from './db.ts';
import { Transcript, findTranscript, type Item } from './transcript.ts';
import { capture, coserBorrador, colaEnCurso, DIALOGO_ARRANQUE_SI, dialogoDeArranque, dialogoDePermiso, isBusy, keys, menuAbierto, menuDeArranque, teclasPara, liveSessions, modeFromScreen, paste, sleep, textoEnCurso, tmux, yaEscrito } from './tmux.ts';
import { projectFor, CHATS_ID, carpetaNueva, createProject, iniciarGit } from './projects.ts';
import { EFFORTS } from './models.ts';
import { execFile } from 'node:child_process';
import { AcpAgent, esPeticionSeguraAcp, resolverModoAcp, type AcpInfo } from './acp.ts';
import { aplicarModoExterno } from './externo.ts';
import { apuntarModelos, apuntarVentana, relevo, valorar, ventanaDe, type HijaRelevo } from './traspaso.ts';
import { AGENTS, PROVIDERS, acpEnv, agentBin, claudeProviderEnv, marcarSesion, type AgentId, type ProviderId } from './agentes.ts';
import { apuntarCuotaClaude, cuotasSnapshot, refrescarCuotaAntigravity } from './cuotas.ts';
import { herramientas } from './mcp.ts';
import type { Traslado } from './traslado.ts';

const gitBranch = (cwd: string) => new Promise<string | null>((ok) =>
  execFile('git', ['-C', cwd, 'branch', '--show-current'], { timeout: 3000 }, (e, out) => ok(e ? null : out.trim() || null)));

export type Status = 'starting' | 'idle' | 'working' | 'needs_you' | 'ended' | 'queued';
type Pending = { view: any; payload: any; res?: ServerResponse; acp?: (d: { behavior?: string; always?: boolean }) => void; fn?: (d: any) => void; /** Diálogo leído de la terminal (el gancho se cortó). */ pantalla?: boolean; /** Lo que pregunta antes de empezar. */ arranque?: string };
export type Statusline = { model?: string; context?: number; tokens?: number; ventana?: number; rate5h?: number; rate7d?: number; reset5h?: number; reset7d?: number; version?: string; cost?: number; apiMs?: number; at?: number };

export const bus = new EventEmitter();
bus.setMaxListeners(100);

export type Rama = { branch: string; base: string; root: string; dir: string };

export class Session {
  row: SessionRow;
  pending = new Map<string, Pending>();
  transcript: Transcript;
  alive = false;
  statusline: Statusline;
  bgTasks = 0;
  /** Qué tareas siguen en segundo plano (según el último aviso «Stop»). */
  tareas: TareaFondo[] = [];
  asleep = false; // cerrada por el vigilante tras mucho tiempo en reposo
  /** Parada por el pánico o por la RAM: lo que tenga en cola no se le manda solo hasta que se quite la parada. */
  retenida = false;
  /** Congelada por el gestor de memoria: desde cuándo y por qué. Se suelta sola al haber aire, al escribirle, pararla o cerrarla. */
  congelada: { desde: number; motivo: string } | null = null;
  branch: string | null = null;
  queue: { id: string; text: string }[] = []; // mensajes que esperan a que la sesión esté lista (o a que termine, si los encolas)
  busySince = 0;
  /** Peticiones suyas que ya se le contaron a la batuta que la lanzó (para no repetir el aviso). */
  avisadas = new Set<string>();
  /** Vueltas seguidas que se ve un diálogo de permiso en la terminal sin tarjeta en Orquesta. */
  dialogoVisto = 0;
  /** Modo de permisos que se le pondrá en cuanto no tenga ninguna petición en pantalla. */
  modoLuego: string | null = null;
  /** Lo que Claude Code está escribiendo y aún no está en el transcript (leído de su pantalla). */
  borrador: string | null = null;
  /** Agente ACP (Antigravity, Codex, OpenCode…), si la sesión no es de Claude Code. */
  acp: AcpAgent | null = null;
  acpInfo: AcpInfo | null = null;
  get agent(): AgentId { return (this.row.agent as AgentId) || 'claude'; }
  get isAcp() { return AGENTS[this.agent]?.engine === 'acp'; }
  /** Mientras se mide el contexto, los ganchos de /context no deben cambiar el estado. */
  probe = 0;
  /** Cuándo se arrancó o reanudó por última vez: el reposo no cuenta desde antes (una sesión vieja recién reanudada no está «en reposo desde hace días»). */
  arrancadaEn = 0;
  /** Hasta cuándo se contestan solos los diálogos del arranque. */
  aceptaHasta = 0;
  /** Cuándo toca avisar de que no termina de arrancar. */
  avisaDesde = 0;
  /** Rama propia (git worktree), si la sesión se abrió con ella. */
  get contextInfo(): Contexto | null { try { return this.row.contexto ? JSON.parse(this.row.contexto) : null; } catch { return null; } }
  get rama(): Rama | null { try { return this.row.rama ? JSON.parse(this.row.rama) : null; } catch { return null; } }
  constructor(row: SessionRow) {
    this.row = row;
    this.transcript = new Transcript(row.transcript_path);
    try { this.transcript.hidden = new Set(JSON.parse(row.ocultos || '[]')); } catch { /* vacío */ }
    this.transcript.onHide = () => this.save({ ocultos: JSON.stringify([...this.transcript.hidden].slice(-200)) });
    this.statusline = row.statusline ? JSON.parse(row.statusline) : {};
  }
  get id() { return this.row.id; }
  get status() { return this.row.status as Status; }
  save(f: Partial<SessionRow>) { Object.assign(this.row, f); q.updateSession(this.id, f); }
  view() {
    const r = this.row;
    return {
      id: r.id, projectId: r.project_id, parentId: r.parent_id, name: r.name, cwd: r.cwd, status: r.status, alive: this.alive,
      createdAt: r.created_at, lastActivity: r.last_activity, seenAt: r.seen_at, stoppedAt: r.stopped_at, mode: r.mode, model: r.model, effort: r.effort,
      statusline: this.statusline, bgTasks: this.bgTasks, tareas: this.tareas, asleep: this.asleep && r.status === 'ended', branch: this.branch, rama: this.rama ? { branch: this.rama.branch, base: this.rama.base } : null, sort: r.sort, pinned: !!r.pinned, role: r.role || null, origin: r.origin || null, nameAuto: !!r.name_auto, batutaId: r.batuta_id || null, rutina: r.batuta_rutina || null,
      pending: [...this.pending.values()].map((p) => p.view),
      queue: this.queue.map((x) => ({ id: x.id, text: x.text })), retenida: this.retenida && brake.hard, congelada: this.congelada,
      agent: this.agent, moviendo: moviendose(r), mudanzas: trasladoDe(r)?.mudanzas || [], provider: r.provider || null, continuaDe: r.continua_de || null,
      acp: this.isAcp ? {
        context: this.acpInfo?.context ?? null, models: this.acpInfo?.models || [], model: this.acpInfo?.model || r.model,
        modes: this.acpInfo?.modes || [],
        mode: r.mode === 'auto' && this.acpInfo && !this.acpInfo.modes.some((m) => m.id === 'auto') ? 'auto' : (this.acpInfo?.mode || null),
        name: this.acpInfo?.agent,
      } : null,
    };
  }
}

export const sessions = new Map<string, Session>();
const trasladoDe = (r: SessionRow): Traslado | null => { try { return r.traslado ? JSON.parse(r.traslado) : null; } catch { return null; } };
/** ¿La están llevando a otra máquina? Si se quedó a medias hace rato, no: hasta que aquí no se confirma, sigue siendo de aquí. */
export const moviendose = (r: SessionRow) => { const t = trasladoDe(r); return t?.estado === 'saliendo' && Date.now() - t.at < 30 * 60e3; };
/** Las que están cambiando de carpeta en este momento. */
const mudando = new Set<string>();
const sinMover = (s: Session) => {
  if (mudando.has(s.id)) throw Object.assign(new Error('Su proyecto está cambiando de carpeta: espera un momento'), { status: 409 });
  discoPuesto(s.row.cwd); if (s.rama) discoPuesto(s.rama.root);
  if (moviendose(s.row)) throw Object.assign(new Error('Se está moviendo a otro sitio: espera un momento'), { status: 409 }); };
const byToken = new Map<string, Session>();
export const tokenSession = (t: string) => byToken.get(t);

let pendingBroadcast = false;
export function changed() {
  if (pendingBroadcast) return;
  pendingBroadcast = true;
  setImmediate(() => { pendingBroadcast = false; bus.emit('sessions', [...sessions.values()].map((s) => s.view())); });
}

function setStatus(s: Session, status: Status) {
  if (s.probe > Date.now() && (status === 'working' || status === 'idle')) {
    if (status === 'idle') endProbe(s);
    return;
  }
  if (s.status === status) return;
  const prev = s.status;
  const f: Partial<SessionRow> = { status, last_activity: Date.now() };
  if (status === 'working' && prev !== 'needs_you') s.busySince = Date.now();
  const finished = status === 'idle' && (prev === 'working' || prev === 'needs_you');
  if (finished) f.stopped_at = Date.now();
  s.save(f);
  logStatus(s.id, status);
  if (status === 'idle' && s.queue.length) flushQueue(s);
  else if (finished) { reportToParent(s).catch(() => {}); bus.emit('finished', s); }
  if (status === 'needs_you') vigilarEspera(s);
  if (status === 'idle' || status === 'ended') setImmediate(launchQueued);
  changed();
}

/** Cuando una hija termina un turno, su directora recibe el resultado como mensaje. */
async function reportToParent(s: Session) {
  const parent = s.row.parent_id ? sessions.get(s.row.parent_id) : undefined;
  if (!parent) return;
  // El Stop llega antes de que el transcript tenga escrito el último mensaje: espera y lee lo nuevo.
  await sleep(1500);
  if (!s.isAcp) {
    const fresh = await s.transcript.read().catch(() => []);
    if (fresh.some((i) => !i.hidden)) bus.emit('items', s.id, fresh.filter((i) => !i.hidden));
  }
  if (s.status !== 'idle') return; // ha vuelto a trabajar: ya avisará cuando acabe
  if (brake.hard) {
    // Parada en curso: la directora no debe volver a ponerse en marcha (ni a darle más trabajo). Lo lee al quitar la parada.
    enqueue(parent, `[Orquesta] La sesión hija «${s.row.name}» (${s.id.slice(0, 8)}) se ha parado por el freno de Orquesta (${brake.reason}). No le mandes más trabajo hasta que se quite.`);
    return;
  }
  const its = sessionItems(s);
  let lastUser = -1; for (let i = its.length - 1; i >= 0; i--) if (its[i].kind === 'user') { lastUser = i; break; }
  const turn = its.slice(lastUser + 1).filter((i) => i.kind === 'assistant');
  const last = turn.length ? turn.map((i) => i.text).join('\n\n').slice(-3500) : '(no ha escrito nada)';
  const text = `[Orquesta] La sesión hija «${s.row.name}» (${s.id.slice(0, 8)}) ha terminado su turno. Lo que ha escrito en este turno:\n\n${last}`;
  await send(parent, text, [], comoAvisar(parent)).catch((e) => console.error('avisar a la directora', e.message));
}

/**
 * Cómo le llega a la directora el aviso de una hija. El chat de una batuta es una conversación con el usuario: el aviso
 * espera a que termine lo que le está contestando y entra como turno propio, sin mezclarse con lo que el usuario le dice.
 */
export const comoAvisar = (parent: Session): 'cola' | 'ahora' => (esChatDeBatuta(parent.row) ? 'cola' : 'ahora');

/** Qué espera una petición pendiente, en una frase (para avisos y notificaciones). */
export function titular(v: any): string {
  if (v.kind === 'question') return v.input?.questions?.[0]?.question || 'Te hace una pregunta';
  if (v.kind === 'plan') return 'Tiene un plan listo para que lo revises';
  if (v.kind === 'secreto') return `Necesita un secreto: ${v.input?.nombre}`;
  if (v.tool === 'Bash') return `Pide permiso para: ${v.input?.description || v.input?.command || 'ejecutar un comando'}`;
  if (v.tool === 'Write' || v.tool === 'Edit' || v.tool === 'MultiEdit') return `Pide permiso para editar ${String(v.input?.file_path || '').split('/').pop()}`;
  return `Pide permiso para usar ${v.tool}`;
}

/** Aviso para la batuta cuando una hija suya se queda esperando al usuario; null si ya no espera nada. */
export function avisoDeEspera(s: Session): string | null {
  const ps = [...s.pending.values()];
  if (!ps.length) return null;
  const que = titular(ps[0].view).slice(0, 300);
  return `[Orquesta] La sesión hija «${s.row.name}» (${s.id.slice(0, 8)}) te necesita: está esperando al usuario.\n\n${que}${/[.?!…]$/.test(que) ? '' : '.'}${ps.length > 1 ? ` Tiene ${ps.length} cosas pendientes.` : ''}\n\nCuéntaselo al usuario en lenguaje llano y dile que lo resuelva abriendo la sesión «${s.row.name}»: tú no puedes dar permisos ni secretos.`;
}

/** Medio minuto de margen: si el usuario lo resuelve enseguida (le llega la notificación), la batuta no necesita contárselo. */
export const ESPERA_AVISO = { ms: 30_000 };
/** Cuando una hija de una batuta se queda esperando al usuario, su batuta se entera (una vez por petición). */
function vigilarEspera(s: Session) {
  const parent = s.row.parent_id ? sessions.get(s.row.parent_id) : undefined;
  if (!parent || !esChatDeBatuta(parent.row)) return;
  const t = setTimeout(() => {
    if (s.status !== 'needs_you') return;
    const nuevas = [...s.pending.keys()].filter((k) => !s.avisadas.has(k));
    if (!nuevas.length) return;
    nuevas.forEach((k) => s.avisadas.add(k));
    const text = avisoDeEspera(s);
    if (!text) return;
    // Con la parada puesta, la batuta no debe ponerse en marcha: lo lee al quitarla.
    if (brake.hard) { enqueue(parent, text); return; }
    send(parent, text, [], comoAvisar(parent)).catch((e) => console.error('avisar a la batuta', e.message));
  }, ESPERA_AVISO.ms);
  t.unref?.();
}

// ---------- cola: como mucho N sesiones hijas trabajando a la vez ----------
export const maxActive = () => CFG.maxActivas || 4;
const activeKids = () => [...sessions.values()].filter((x) => x.row.parent_id && x.alive && x.status !== 'idle' && x.status !== 'ended' && x.status !== 'queued').length;
let launching = false;
async function launchQueued() {
  if (launching) return;
  launching = true;
  try {
    for (;;) {
      const next = [...sessions.values()].filter((x) => x.status === 'queued' && !brake.on).sort((a, b) => a.row.created_at - b.row.created_at)[0];
      if (!next || activeKids() >= maxActive()) break;
      await launch(next, false);
    }
  } finally { launching = false; }
}
/**
 * Freno de recursos (lo gestiona el vigilante del servidor y el botón de pánico):
 * - puesto: las sesiones nuevas se crean en pausa (en cola) y no arranca ninguna de la cola.
 * - duro (parada): además, nada se reanuda solo: ni los mensajes en cola ni los avisos a la directora.
 *   Solo sigue la sesión `keep`, si la hay. Lo que escribe el usuario sí llega siempre.
 */
export const brake = { on: false, reason: '', hard: false, keep: null as string | null };
export function setBrake(on: boolean, reason = '', o: { hard?: boolean; keep?: string | null } = {}) {
  const hard = on && !!o.hard;
  const keep = hard ? o.keep ?? null : null;
  if (brake.on === on && brake.reason === (on ? reason : '') && brake.hard === hard && brake.keep === keep) return;
  const antes = { ...brake };
  Object.assign(brake, { on, reason: on ? reason : '', hard, keep });
  if (hard && !antes.hard) for (const s of sessions.values()) s.retenida = s.id !== keep;
  changed();
  // Solo se avisa al ponerse o al pasar a parada, no a cada cambio de texto.
  if (on !== antes.on || (hard && !antes.hard)) bus.emit('brake', on, brake.reason, hard);
  if (antes.hard && !hard) soltarRetenidas();
  if (!on) launchQueued();
}
/** Al quitar la parada, cada sesión libre recibe lo que tenía en cola. */
function soltarRetenidas() {
  for (const s of sessions.values()) {
    if (!s.retenida) continue;
    s.retenida = false;
    if (s.alive && s.status === 'idle' && s.queue.length && s.probe <= Date.now()) flushQueue(s);
  }
  changed();
}

/** Con qué programaría Claude Code por su cuenta: en una batuta se quitan, porque el usuario no vería esas tareas (usa `rutina_guardar`). */
const PROGRAMAR_FUERA = ['CronCreate', 'CronDelete', 'CronList', 'ScheduleWakeup', 'RemoteTrigger'];

export function hookSettings(s: Session) {
  const url = (ev: string) => `${BASE}/hooks/${s.row.token}/${ev}`;
  const h = (ev: string, extra = {}) => [{ matcher: '*', hooks: [{ type: 'http', url: url(ev), ...extra }] }];
  return {
    hooks: {
      SessionStart: h('SessionStart'),
      UserPromptSubmit: h('UserPromptSubmit'),
      PreToolUse: [{ matcher: 'AskUserQuestion', hooks: [{ type: 'http', url: url('PreToolUse'), timeout: 86400 }] }],
      PermissionRequest: h('PermissionRequest', { timeout: 86400 }),
      PostToolUse: h('PostToolUse'),
      Notification: h('Notification'),
      Stop: h('Stop'),
      SubagentStop: h('SubagentStop'),
      SessionEnd: h('SessionEnd'),
    },
    statusLine: { type: 'command', command: `${STATUSLINE} ${BASE}/statusline/${s.row.token}` },
    permissions: { allow: ['mcp__orquesta'], ...(s.row.batuta_id ? { deny: PROGRAMAR_FUERA } : {}) },
    // Las pull requests, sin la firma «Generated with Claude Code». La coautoría de los commits se queda como la tenga el usuario.
    attribution: { pr: '' },
    // Proveedor de API y, en las batutas, los secretos de la bóveda: aquí (archivo privado) y no en la línea de órdenes.
    ...(s.row.provider || s.row.batuta_id ? { env: { ...secretosDe(s), ...(s.row.provider ? claudeProviderEnv(s.row.provider as ProviderId, s.row.model) : {}) } } : {}),
  };
}

function mudanzaDe(r: SessionRow) {
  const t = trasladoDe(r), m = t?.mudanzas.at(-1);
  return t?.estado === 'aqui' && t.antes && m ? { ...m, antes: t.antes, cwd: r.cwd, casa: HOME, so: process.platform } : null;
}
/** Instrucciones añadidas al prompt de sistema: convenciones, reparto o papel de directora y, si es hija, quién la creó. */
function systemPrompt(s: Session, o: { cuaderno?: boolean } = {}) {
  const parent = s.row.parent_id ? q.session(s.row.parent_id) : undefined;
  const b = s.row.batuta_id ? batutaDe(s.row.batuta_id) : undefined;
  const chat = esChatDeBatuta(s.row);
  const batuta = b ? instruccionesDeBatuta(b, b.proyectos.map((id) => q.project(id)).filter((p) => !!p).map((p) => ({ name: p!.name, path: p!.path })), { chat, cuaderno: o.cuaderno }) : null;
  return componerInstrucciones({ role: s.row.role || null, padre: parent ? parent.name : null, rama: s.rama || null, batuta, delega: !!b && chat, mudanza: mudanzaDe(s.row) });
}

/**
 * Huella de con qué arrancó Claude Code: sus instrucciones (sin el cuaderno, que lee al día con `cuaderno_leer`) y sus herramientas.
 * El chat de una batuta dura siempre: si Orquesta se actualiza o cambian sus instrucciones o skills, se queda con lo viejo
 * (p. ej. sin `rutina_guardar`) hasta que se relanza.
 */
const huellaFile = (s: Session) => path.join(SESS_DIR, s.id, 'huella');
const huellaDe = (s: Session) => crypto.createHash('sha256').update(systemPrompt(s, { cuaderno: false })).update(JSON.stringify(herramientas(s.row))).digest('hex');
export function apuntarHuella(s: Session) {
  fs.mkdirSync(path.dirname(huellaFile(s)), { recursive: true, mode: 0o700 });
  writePrivate(huellaFile(s), huellaDe(s));
}
/** ¿Una sesión de batuta que trabaja con instrucciones o herramientas viejas? (Las demás no se relanzan solas.) */
export function desfasada(s: Session) {
  if (!s.row.batuta_id || s.isAcp) return false;
  try { return fs.readFileSync(huellaFile(s), 'utf8') !== huellaDe(s); } catch { return true; }
}

/** Secretos de la bóveda para los trabajos de una batuta (las sesiones normales los piden con el formulario). */
function secretosDe(s: Session): Record<string, string> {
  const b = s.row.batuta_id ? batutaDe(s.row.batuta_id) : undefined;
  return b ? entornoDeBatuta(b) : {};
}

/** Historial por tramos: lo último (si es largo) o el tramo justo antes de un mensaje. Así un chat de meses no atasca la app. */
export function tramo<T extends { id: string }>(items: T[], antesDe?: string, n = 300, umbral = 400) {
  if (!antesDe) return items.length > umbral ? { items: items.slice(-n), antes: items.length - n } : { items, antes: 0 };
  const i = items.findIndex((x) => x.id === antesDe);
  const fin = i < 0 ? 0 : i, ini = Math.max(0, fin - n);
  return { items: items.slice(ini, fin), antes: ini };
}

export function register(s: Session) { sessions.set(s.id, s); byToken.set(s.row.token, s); }

export type CreateOpts = { projectId?: string; cwd?: string; name?: string; model?: string; effort?: string; mode?: string; prompt?: string; attachments?: string[]; parentId?: string; role?: string; /** true: rama propia (error si no hay git); 'auto': rama propia si la carpeta es un repositorio git. */ branch?: boolean | 'auto'; agent?: string; provider?: string; origin?: 'externo'; originClient?: string | null; batutaId?: string; rutina?: string; rama?: string | null; continuaDe?: string | null };
export const startQueued = (s: Session) => { s.retenida = false; return launch(s, false); };

export async function createSession(o: CreateOpts) {
  const project = projectFor(o.projectId, o.cwd);
  const id = crypto.randomUUID();
  let cwd = o.cwd ? path.resolve(o.cwd) : project.path;
  if (project.id === CHATS_ID && !o.cwd) {
    cwd = path.join(CHATS_DIR, id.slice(0, 8));
    fs.mkdirSync(cwd, { recursive: true });
  }
  if (!fs.statSync(cwd).isDirectory()) throw new Error('La carpeta no existe');
  const agent = (o.agent && AGENTS[o.agent as AgentId] ? o.agent : 'claude') as AgentId;
  const provider = o.provider && PROVIDERS[o.provider as ProviderId] && AGENTS[agent].providers.includes(o.provider as ProviderId) ? o.provider as ProviderId : null;
  const model = o.model || (agent === 'opencode' && provider ? PROVIDERS[provider].models[0] : undefined) || null;
  if (provider && agent === 'claude') claudeProviderEnv(provider, model); // falla ya si falta la clave
  if (AGENTS[agent].engine === 'acp') acpEnv(agent, provider, model);
  const given = (o.name || '').trim();
  const name = given || titleFrom(o.prompt) || 'Sesión nueva';
  let rama: Rama | null = null;
  if (o.rama) {
    try { rama = JSON.parse(o.rama); } catch { /* sin rama */ }
  } else if (!carpetaDeChat(cwd)) { // un chat suelto no tiene repositorio del que sacar una rama
    const r = o.branch === 'auto' ? await ramaSiSePuede(cwd, name, id) : o.branch ? await createBranch(cwd, name, id) : null;
    if (r) { rama = { branch: r.branch, base: r.base, root: r.root, dir: r.dir }; cwd = r.cwd; }
  }
  const row: SessionRow = {
    id, project_id: project.id, parent_id: o.parentId || null, name, cwd, token: crypto.randomBytes(24).toString('hex'),
    tmux_name: `orq-${id.slice(0, 8)}`, created_at: Date.now(), transcript_path: null, status: 'starting',
    model, effort: EFFORTS.includes(o.effort || '') ? o.effort! : null, mode: o.mode || null, statusline: null, last_activity: Date.now(), seen_at: Date.now(), stopped_at: null, archived: 0, sort: Date.now(),
    name_auto: given ? 0 : 1, role: o.role || null, rama: rama ? JSON.stringify(rama) : null,
    agent: agent === 'claude' ? null : agent, provider, continua_de: o.continuaDe || null, origin: o.origin ?? null, origin_client: o.origin ? o.originClient ?? null : null,
    batuta_id: o.batutaId || null, batuta_rutina: o.batutaId ? o.rutina || null : null,
  };
  if (agent !== 'claude' || provider) { row.effort = agent === 'claude' ? null : row.effort; }
  q.insertSession(row);
  const s = new Session(row);
  register(s);
  if (o.prompt || o.attachments?.length) enqueue(s, composeText(o.prompt || '', o.attachments || []));
  // Con el freno puesto, toda sesión nueva se crea en pausa; las hijas, además, respetan el tope de sesiones a la vez.
  if (brake.on || (o.parentId && activeKids() >= maxActive())) { s.save({ status: 'queued' }); logStatus(s.id, 'queued'); changed(); return s; }
  await launch(s, false);
  return s;
}

const hasSystemdRun = fs.existsSync('/usr/bin/systemd-run') && !!process.env.XDG_RUNTIME_DIR;
async function launch(s: Session, resume: boolean) {
  sinMover(s);
  s.asleep = false;
  s.arrancadaEn = Date.now(); s.avisaDesde = Date.now() + TARDA; s.dialogoVisto = 0;
  const dir = path.join(SESS_DIR, s.id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(ADJ_DIR, s.id.slice(0, 8)), { recursive: true });
  if (s.isAcp) return launchAcp(s, resume);
  const settingsFile = path.join(dir, 'settings.json');
  writePrivate(settingsFile, JSON.stringify(hookSettings(s), null, 2));
  const mcpFile = path.join(dir, 'mcp.json');
  writePrivate(mcpFile, JSON.stringify({ mcpServers: { orquesta: { type: 'http', url: `${BASE}/mcp/${s.row.token}` } } }, null, 2));
  const promptFile = path.join(dir, 'instrucciones.md');
  writePrivate(promptFile, systemPrompt(s));
  apuntarHuella(s);
  // Sin haberle escrito nunca, aún no hay conversación que retomar.
  const args = [resume && conversacionDe(s.row).length ? '--resume' : '--session-id', s.id, '--name', s.row.name, '--settings', settingsFile, '--add-dir', ADJ_DIR,
    '--mcp-config', mcpFile, '--append-system-prompt-file', promptFile];
  if (!s.row.model && s.statusline.model) s.save({ model: s.statusline.model.toLowerCase().match(/^[a-z]+/)?.[0] || null });
  if (s.row.model) args.push('--model', s.row.model);
  if (s.row.effort && !s.row.provider) args.push('--effort', s.row.effort);
  if (s.row.mode) args.push('--permission-mode', s.row.mode);
  // Las skills propias de la batuta: Claude Code carga las de .claude/skills de cada carpeta que recibe con --add-dir.
  if (s.row.batuta_id) { const d = carpetaBatuta(s.row.batuta_id); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); args.push('--add-dir', d); }
  estrenarClaude();
  await tmux('kill-session', '-t', s.row.tmux_name).catch(() => {});
  // Cada sesión en su propio grupo de control: si se dispara de memoria, el sistema la frena a ella y no al resto.
  const cmd = hasSystemdRun
    ? ['systemd-run', '--user', '--scope', '--quiet', `--unit=orq-${s.id.slice(0, 8)}-${Date.now()}`, '-p', `MemoryHigh=${CFG.memoriaSesion || 3}G`, '-p', 'CPUWeight=80', '--', CLAUDE, ...args]
    : [CLAUDE, ...args];
  await tmux('new-session', '-d', '-s', s.row.tmux_name, '-x', '160', '-y', '48', '-c', s.row.cwd, ...cmd);
  await tmux('set-option', '-g', 'focus-events', 'on').catch(() => {});
  await tmux('set-option', '-g', 'status', 'off').catch(() => {});
  s.alive = true;
  s.save({ status: 'starting', last_activity: Date.now() });
  changed();
  acceptStartupDialogs(s).catch(() => {});
}

/**
 * La primera vez que se abre, Claude Code pregunta por los colores en su terminal y se queda esperando, aunque ya hayas iniciado sesión
 * con `claude auth login`. Aquí nadie ve esa terminal: se le dice que eso ya está hecho. Lo demás de su archivo no se toca.
 */
export function estrenarClaude(f = path.join(process.env.CLAUDE_CONFIG_DIR || HOME, '.claude.json')) {
  try {
    let j: any = {}, modo = 0o600;
    if (fs.existsSync(f)) { f = fs.realpathSync(f); modo = fs.statSync(f).mode & 0o777; j = JSON.parse(fs.readFileSync(f, 'utf8')); }
    if (!j || typeof j !== 'object' || j.hasCompletedOnboarding) return;
    const nuevo = `${f}.orquesta-${process.pid}`;
    fs.writeFileSync(nuevo, JSON.stringify({ ...j, hasCompletedOnboarding: true }, null, 2), { mode: modo });
    fs.renameSync(nuevo, f);
  } catch (e: any) { console.error('estrenar Claude Code', e.message); } // si no se puede, su pregunta sale en el chat
}

const writePrivate = (f: string, data: string) => { fs.writeFileSync(f, data, { mode: 0o600 }); fs.chmodSync(f, 0o600); };

/** Agente ACP: un proceso propio que habla por stdin/stdout, sin tmux (es la vía que permiten sus términos). */
function acpFor(s: Session): AcpAgent {
  if (s.acp) return s.acp;
  const def = AGENTS[s.agent];
  const dir = path.join(SESS_DIR, s.id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const a = new AcpAgent({
    cmd: agentBin(s.agent), args: def.args, cwd: s.row.cwd, env: {},
    itemsFile: path.join(dir, 'chat.json'),
    wrap: hasSystemdRun ? (cmd, args) => ['systemd-run', ['--user', '--scope', '--quiet', `--unit=orq-${s.id.slice(0, 8)}-${Date.now()}`, '-p', `MemoryHigh=${CFG.memoriaSesion || 3}G`, '-p', 'CPUWeight=80', '--', cmd, ...args]] : undefined,
    mcpServers: [{ name: 'orquesta', url: `${BASE}/mcp/${s.row.token}` }],
    instrucciones: () => systemPrompt(s),
    onItems: (items) => { s.save({ last_activity: Date.now() }); bus.emit('items', s.id, items); },
    onBusy: (busy) => { setStatus(s, busy ? 'working' : 'idle'); if (!busy && s.agent === 'antigravity' && !s.row.provider) refrescarCuotaAntigravity().catch(() => {}); },
    onInfo: (info) => { s.acpInfo = info; if (!s.row.provider) apuntarModelos(s.agent, info.models); if (info.ventana && !s.row.provider) apuntarVentana(s.agent, info.model, info.ventana); if (info.model && info.model !== s.row.model) s.save({ model: info.model }); changed(); },
    onPermission: (v, resolve) => addPendingAcp(s, v, resolve),
    onExit: () => { s.alive = false; if (s.status !== 'queued') setStatus(s, 'ended'); changed(); },
  });
  s.acp = a;
  return a;
}

async function launchAcp(s: Session, resume: boolean) {
  const a = acpFor(s);
  a.setEnv({ ...secretosDe(s), ...acpEnv(s.agent, (s.row.provider as ProviderId) || null, s.row.model) });
  s.alive = true;
  s.save({ status: 'starting', last_activity: Date.now() });
  changed();
  try {
    const sid = await a.start(resume ? s.row.acp_session : null);
    if (!s.row.provider) marcarSesion(s.agent, true);
    if (s.agent === 'antigravity' && !s.row.provider) refrescarCuotaAntigravity().catch(() => {});
    s.save({ acp_session: sid });
    // El modelo elegido al crearla (si el agente lo deja cambiar por ACP).
    if (s.row.model && a.info.models.some((m) => m.id === s.row.model) && a.info.model !== s.row.model) await a.setModel(s.row.model).catch(() => {});
    // Encargos de la puerta externa: en modo plan (o solo lectura) antes de recibir la tarea; si no se puede, no arranca.
    if (s.row.origin === 'externo' && s.row.mode) s.save({ mode: await aplicarModoExterno(a, s.row.mode, resume) });
    else if (s.row.mode) {
      const res = resolverModoAcp(a.info.modes, s.row.mode);
      if (res.acpMode && a.info.mode !== res.acpMode) await a.setMode(res.acpMode).catch(() => {});
      if (!res.autoOrquesta && res.acpMode && res.acpMode !== s.row.mode) s.save({ mode: res.acpMode });
    }
    setStatus(s, 'idle');
  } catch (e: any) {
    a.stop();
    s.alive = false;
    setStatus(s, 'ended');
    if (/auth/i.test(e.message) && !s.row.provider) marcarSesion(s.agent, false);
    const msg = /auth/i.test(e.message) ? `${AGENTS[s.agent].label} necesita que inicies sesión: Servidor → Agentes y proveedores → Iniciar sesión.` : `No se pudo abrir ${AGENTS[s.agent].label}: ${e.message}`;
    a.notice(msg);
  }
  changed();
}

function addPendingAcp(s: Session, v: { tool: string; input: any; title: string; always: boolean }, resolve: (d: { behavior?: string; always?: boolean }) => void) {
  if (s.row.mode === 'auto' && esPeticionSeguraAcp(v, s.row.cwd, [ADJ_DIR, os.tmpdir()])) {
    resolve({ behavior: 'allow' });
    return () => {};
  }
  const reqId = crypto.randomUUID().slice(0, 8);
  const view = { reqId, kind: 'permission', tool: v.tool, input: { ...v.input, description: v.input?.description || v.title }, suggestions: v.always ? [{ acp: true }] : [], at: Date.now() };
  s.pending.set(reqId, { view, payload: {}, acp: resolve });
  setStatus(s, 'needs_you'); changed();
  bus.emit('attention', s, view);
  // Si el agente retira la pregunta (cancelación), desaparece de Orquesta.
  return () => { if (s.pending.delete(reqId)) { setStatus(s, s.pending.size ? 'needs_you' : (s.acp?.busy ? 'working' : 'idle')); changed(); } };
}

/** Tarjeta pendiente que se resuelve llamando a `fn` (p. ej. el formulario de secretos). Devuelve cómo retirarla. */
export function addPendingFn(s: Session, kind: string, input: any, fn: (d: any) => void) {
  const reqId = crypto.randomUUID().slice(0, 8);
  const view = { reqId, kind, tool: kind, input, suggestions: [], at: Date.now() };
  s.pending.set(reqId, { view, payload: {}, fn });
  setStatus(s, 'needs_you'); changed();
  bus.emit('attention', s, view);
  return () => { if (s.pending.delete(reqId)) { setStatus(s, s.pending.size ? 'needs_you' : 'working'); changed(); } };
}

/** Separa del texto las líneas de adjuntos (para los agentes ACP, que reciben las imágenes aparte). */
const splitAtts = (text: string) => {
  const lines = text.split('\n');
  const imgs = lines.filter((l) => l.startsWith('[Imagen adjunta: ')).map((l) => l.slice(17, -1));
  return { text: lines.filter((l) => !l.startsWith('[Imagen adjunta: ')).join('\n'), imgs };
};

export async function resumeSession(s: Session) {
  if (s.alive) return;
  await launch(s, true);
}

// Diálogos del primer arranque ("¿confías en esta carpeta?", "--add-dir"): solo en carpetas abiertas desde Orquesta.
async function acceptStartupDialogs(s: Session) {
  const yes = DIALOGO_ARRANQUE_SI;
  s.aceptaHasta = Date.now() + 21e3;
  // Vigila 20 s sin mirar el estado: SessionStart puede llegar antes que el diálogo y la reconciliación puede ver la sesión un instante cerrada.
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const screen = await capture(s.row.tmux_name).catch(() => '');
    if (!yes.test(screen)) continue;
    const opts = screen.split('\n').filter((l) => /^\s*(❯\s*)?(\d+\.\s*)?(Yes|No)\b/.test(l));
    const cursor = opts.findIndex((l) => l.includes('❯'));
    const target = opts.findIndex((l) => yes.test(l));
    if (cursor < 0 || target < 0) continue;
    for (let k = 0; k < Math.abs(target - cursor); k++) await keys(s.row.tmux_name, target > cursor ? 'Down' : 'Up');
    await sleep(200);
    await keys(s.row.tmux_name, 'Enter');
    await sleep(800);
    // Lo que se escribió mientras estaba el diálogo esperaba en cola: ya puede ir.
    if (s.status === 'idle' && s.queue.length && s.probe <= Date.now()) flushQueue(s);
  }
}

/** Desde cuándo está quieta: su último turno terminado o, si se reanudó después, el arranque. */
export const reposoDesde = (s: { row: Pick<SessionRow, 'stopped_at' | 'last_activity'>; arrancadaEn: number }) =>
  Math.max(s.row.stopped_at || s.row.last_activity || 0, s.arrancadaEn || 0);

const titleFrom = (t?: string) => {
  const line = (t || '').trim().split('\n')[0].replace(/\s+/g, ' ');
  if (!line) return '';
  return line.length > 52 ? line.slice(0, 50).replace(/\s+\S*$/, '') + '…' : line;
};
const composeText = (text: string, atts: string[]) =>
  [text.trim(), ...atts.filter((a) => path.resolve(a).startsWith(ADJ_DIR + path.sep)).map((a) => `[Imagen adjunta: ${a}]`)].filter(Boolean).join('\n');

function enqueue(s: Session, text: string, front = false) {
  const x = { id: crypto.randomBytes(4).toString('hex'), text };
  if (front) s.queue.unshift(x); else s.queue.push(x);
  changed();
}

async function flushQueue(s: Session) {
  if (brake.hard && s.retenida) return; // parada: espera a que se quite
  const x = s.queue.shift();
  if (!x) return;
  changed();
  // Se llama sin esperar: si la sesión se cierra mientras se pega, el fallo no debe tumbar Orquesta entera.
  try { await sendText(s, x.text); } catch (e: any) { console.error('cola', s.id.slice(0, 8), e.message); }
}

/** Quita un mensaje de la cola, o lo manda ya (Claude lo lee al terminar el paso que está haciendo). */
export async function queueAction(s: Session, id: string, action: 'remove' | 'now') {
  const i = s.queue.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [x] = s.queue.splice(i, 1);
  changed();
  if (action === 'now') await sendText(s, x.text);
}

async function sendText(s: Session, text: string) {
  if (s.isAcp) {
    const { text: t, imgs } = splitAtts(text);
    setStatus(s, 'working');
    acpFor(s).prompt(t, imgs).catch((e) => console.error('acp', s.id.slice(0, 8), e.message));
    return;
  }
  const pantalla = await capture(s.row.tmux_name).catch(() => '');
  // Con un permiso esperando en la terminal, el texto pegado podría elegir una opción («1» = sí): espera en cola.
  if (dialogoDePermiso(pantalla)) { enqueue(s, text); return; }
  // Diálogo del arranque (carpeta de confianza, --add-dir): lo acepta acceptStartupDialogs y luego manda la cola.
  if (dialogoDeArranque(pantalla)) { enqueue(s, text, true); return; }
  // Un menú abierto en la terminal (/chrome, /model…) se comería el mensaje: se cierra antes de pegar.
  for (let i = 0; i < 3 && menuAbierto(await capture(s.row.tmux_name).catch(() => '')); i++) {
    await keys(s.row.tmux_name, 'Escape');
    await sleep(300);
  }
  await paste(s.row.tmux_name, text);
  setStatus(s, 'working');
}

/**
 * Manda un mensaje. Con la sesión trabajando hay tres formas:
 * - 'ahora': se pega ya y Claude Code lo lee al terminar el paso actual (corrige el rumbo sin parar).
 * - 'cola': espera en Orquesta y se envía como turno nuevo cuando la sesión termine.
 * - 'parar': interrumpe y se envía en cuanto la sesión queda libre.
 */
export async function send(s: Session, text: string, attachments: string[] = [], how: 'ahora' | 'cola' | 'parar' = 'ahora') {
  const full = composeText(text, attachments);
  if (!full) return;
  sinMover(s);
  s.retenida = false; // un mensaje expreso la pone en marcha aunque haya parada
  soltar(s, 'Descongelada porque le has escrito.');
  if (s.status === 'queued') { enqueue(s, full); return; }
  if (!s.alive) { enqueue(s, full); await resumeSession(s); return; }
  if (s.status === 'starting' || s.probe > Date.now()) { enqueue(s, full); return; }
  const busy = s.status === 'working' || s.status === 'needs_you';
  // Los agentes ACP no leen mensajes a mitad de turno: «al momento» equivale a encolar.
  if (busy && (how === 'cola' || (s.isAcp && how === 'ahora'))) { enqueue(s, full); return; }
  if (busy && how === 'parar') { enqueue(s, full, true); await interrupt(s); return; }
  // Batuta con instrucciones o herramientas viejas: se relanza la misma conversación (--resume) y el mensaje le llega al arrancar.
  if (!busy && !s.bgTasks && !s.pending.size && desfasada(s)) { enqueue(s, full); await kill(s); await launch(s, true); return; }
  if (s.row.name === 'Sesión nueva') { s.save({ name: titleFrom(text) || s.row.name }); changed(); }
  await sendText(s, full);
}

/**
 * Pide a Claude Code el reparto del contexto (/context) sin que aparezca en el chat.
 * Solo con la sesión libre: si está trabajando o esperándote, devuelve la última lectura.
 */
export async function requestContext(s: Session): Promise<{ context: Contexto | null; fresh: boolean; reason?: string }> {
  const cached = s.contextInfo;
  if (s.isAcp) return { context: null, fresh: false, reason: 'no-disponible' };
  if (!s.alive) return { context: cached, fresh: false, reason: 'cerrada' };
  if (s.status !== 'idle') return { context: cached, fresh: false, reason: s.status === 'working' ? 'trabajando' : 'ocupada' };
  // Si no ha pasado nada desde la última lectura, sigue siendo exacta: no gastamos contexto en repetirla.
  const last = s.transcript.visible.at(-1);
  if (cached && (!last || last.ts <= cached.at)) return { context: cached, fresh: true };
  const since = Date.now() - 1500;
  s.transcript.hideCtxSince = since;
  s.probe = Date.now() + 15_000;
  setTimeout(() => { if (s.probe && s.probe <= Date.now()) endProbe(s); }, 15_500);
  await paste(s.row.tmux_name, '/context');
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const c = s.contextInfo;
    if (c && c.at >= since) return { context: c, fresh: true };
  }
  s.transcript.hideCtxSince = 0;
  return { context: cached, fresh: false, reason: 'sin-respuesta' };
}

function endProbe(s: Session) {
  if (!s.probe) return;
  s.probe = 0;
  if (s.status === 'idle' && s.queue.length) flushQueue(s);
}

/** Si el gestor de memoria la tenía congelada, la suelta (lo que le hagas tú manda). */
function soltar(s: Session, porque: string) {
  if (!s.congelada) return;
  descongelarId(s.id);
  s.congelada = null;
  bus.emit('descongelada', s.id, porque);
  changed();
}

export async function interrupt(s: Session) {
  soltar(s, 'Descongelada para pararla.');
  if (s.isAcp) { s.acp?.cancel(); return; }
  await keys(s.row.tmux_name, 'Escape');
  for (const [reqId] of s.pending) decide(s, reqId, { behavior: 'deny', message: 'Interrumpido desde Orquesta.' });
}

export async function kill(s: Session) {
  soltar(s, 'Descongelada para cerrarla.'); // congelada no atendería la orden de cierre
  for (const [reqId] of s.pending) decide(s, reqId, { behavior: 'deny', message: 'Sesión cerrada.' });
  if (s.isAcp) { s.acp?.stop(); s.alive = false; setStatus(s, 'ended'); changed(); return; }
  await tmux('kill-session', '-t', s.row.tmux_name).catch(() => {});
  s.alive = false; setStatus(s, 'ended'); changed();
}

/** Duerme una sesión: cierra su Claude Code para liberar memoria. La conversación sigue y despierta al escribirle. */
export async function sleepSession(s: Session) { await kill(s); s.asleep = true; changed(); }

export async function archive(s: Session) {
  if (s.alive) await kill(s);
  s.save({ archived: 1 });
  sessions.delete(s.id); byToken.delete(s.row.token);
  changed();
}

/** Borra una conversación de verdad: de Orquesta, su historial de Claude Code y, si es suya, su rama. */
export async function borrar(id: string, o: { forzar?: boolean } = {}) {
  const s = sessions.get(id), row = s?.row || q.session(id);
  if (!row) throw new Error('Esa sesión no existe');
  let rama: Rama | null = null;
  try { rama = row.rama ? JSON.parse(row.rama) : null; } catch { /* sin rama */ }
  // La rama solo se quita si nadie más trabaja en ella y no se pierde nada (salvo que lo pidas).
  if (rama && (!fs.existsSync(rama.dir) || q.ramaCompartida(id, row.rama!))) rama = null;
  if (rama && !o.forzar) {
    const i = await branchInfo(rama.root, rama.dir, rama.branch, rama.base);
    if (!i.cerrable && (i.dirty || (!i.merged && i.ahead))) {
      const que = [i.ahead && !i.merged ? `${i.ahead} commit${i.ahead === 1 ? '' : 's'} sin llevar a ${rama.base}` : '', i.dirty ? `${i.dirty} archivo${i.dirty === 1 ? '' : 's'} sin commit` : ''].filter(Boolean).join(' y ');
      throw Object.assign(new Error(`Su rama ${rama.branch} tiene ${que}`), { status: 409 });
    }
  }
  if (s) { if (s.alive) await kill(s); sessions.delete(id); byToken.delete(row.token); }
  if (rama) await removeBranch(rama.root, rama.dir, rama.branch, rama.base, !!o.forzar).catch((e) => console.warn('No pude quitar la rama', rama!.branch, e.message));
  for (const f of conversacionDe(row)) fs.rmSync(f, { recursive: true, force: true });
  fs.rmSync(path.join(SESS_DIR, id), { recursive: true, force: true });
  q.deleteSession(id);
  const chat = carpetaDeChat(row.cwd);
  if (chat && !q.todas().some((x) => carpetaDeChat(x.cwd) === chat)) fs.rmSync(chat, { recursive: true, force: true });
  changed();
}

/** La carpeta del chat suelto en el que está `cwd`, o null si no es de ningún chat. */
function carpetaDeChat(cwd: string): string | null {
  if (!inside(cwd, CHATS_DIR)) return null;
  return path.join(CHATS_DIR, path.relative(CHATS_DIR, cwd).split(path.sep)[0]);
}

/** Cómo llama Claude Code a la carpeta donde guarda las conversaciones de un directorio. */
export const conversDe = (cwd: string) => path.join(CLAUDE_PROYECTOS, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
/** La ruta sin enlaces. Si la carpeta ya no está, la de lo que queda por encima: así es como la apuntó Claude Code cuando existía. */
const real = (p: string): string => { try { return fs.realpathSync(p); } catch { const d = path.dirname(p); return d === p ? p : path.join(real(d), path.basename(p)); } };

async function moverCarpeta(de: string, a: string) {
  fs.mkdirSync(path.dirname(a), { recursive: true });
  try { fs.renameSync(de, a); } catch (e: any) {
    if (e.code !== 'EXDEV') throw e;
    // A otro disco: se copia aparte y solo cuando está entera se le pone su nombre y se quita la de antes.
    const llegando = `${a}.llegando`;
    fs.rmSync(llegando, { recursive: true, force: true });
    try { await fsp.cp(de, llegando, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true }); fs.renameSync(llegando, a); }
    catch (x) { fs.rmSync(llegando, { recursive: true, force: true }); throw x; }
    await fsp.rm(de, { recursive: true, force: true });
  }
}

/**
 * Un chat suelto pasa a ser proyecto: su carpeta se va a ~/proyectos/<nombre> (con git) y con ella sus sesiones.
 * Las conversaciones de Claude Code van por carpeta, así que también se mueven para poder reanudarlas.
 */
export async function convertirEnProyecto(s: Session, nombre: string) {
  const origen = s.row.project_id === CHATS_ID ? carpetaDeChat(s.row.cwd) : null;
  if (!origen) throw new Error('Esa sesión no es un chat suelto');
  const destino = carpetaNueva(nombre);
  const filas = q.todas().filter((r) => carpetaDeChat(r.cwd) === origen);
  const abiertas = filas.map((r) => sessions.get(r.id)).filter((x): x is Session => !!x);
  if (abiertas.some((x) => x.status === 'working' || x.status === 'starting' || x.status === 'needs_you')) throw new Error('Espera a que termine lo que está haciendo y vuelve a intentarlo');
  if (filas.some((r) => r.rama)) throw new Error('Alguna de sus sesiones tiene una rama propia: ciérrala antes de convertirlo');
  for (const x of abiertas) if (x.alive) await kill(x);
  const p = await llevarCarpeta(origen, destino, filas, async () => { await iniciarGit(destino); return createProject({ path: destino, name: nombre }); });
  changed();
  return p;
}

/** Cambia una carpeta de sitio con las sesiones que trabajan en ella, ya cerradas. `luego` deja listo el proyecto antes de reabrirlas; `quietas`, otras que tampoco pueden despertar mientras. */
export async function llevarCarpeta(origen: string, destino: string, filas: SessionRow[], luego: () => Promise<ProjectRow>, quietas: SessionRow[] = []) {
  const antes = dondeEstan(origen, filas);
  for (const r of [...filas, ...quietas]) mudando.add(r.id);
  try {
    await moverCarpeta(origen, destino);
    const p = await luego();
    await colocar(antes, destino, p.id);
    return p;
  } finally { for (const r of [...filas, ...quietas]) mudando.delete(r.id); }
}
const dondeEstan = (origen: string, filas: SessionRow[]) => filas.map((r) => ({ r, cwd: path.relative(real(origen), real(r.cwd)), de: conversDe(real(r.cwd)) }));
/** Las conversaciones van por carpeta: al cambiar la suya, se mueven con ella. */
async function colocar(antes: ReturnType<typeof dondeEstan>, destino: string, proyecto: string) {
  for (const { r, cwd: rel, de } of antes) {
    const cwd = path.join(destino, rel), a = conversDe(real(cwd));
    if (fs.existsSync(de) && !fs.existsSync(a)) await moverCarpeta(de, a);
    const transcript = r.transcript_path?.startsWith(de + path.sep) ? a + r.transcript_path.slice(de.length) : r.transcript_path;
    rehacer(r, { cwd, project_id: proyecto, transcript_path: transcript });
  }
}
/** Lo mismo cuando la carpeta ya está en su sitio nuevo: solo se llevan las sesiones. */
export const reubicar = (origen: string, destino: string, proyecto: string, filas: SessionRow[]) => colocar(dondeEstan(origen, filas), destino, proyecto);
/** Cambia una sesión y la rehace en memoria: la conversación y el agente se vuelven a abrir desde la carpeta nueva. */
export function rehacer(r: SessionRow, f: Partial<SessionRow>) {
  q.updateSession(r.id, f);
  const viva = sessions.get(r.id);
  if (viva) { const n = new Session({ ...viva.row, ...f }); n.queue = viva.queue; register(n); }
}

/** El historial de Claude Code de una sesión (.jsonl y su carpeta de subagentes), solo si está donde Claude Code los guarda. */
export function conversacionDe(row: SessionRow): string[] {
  const raiz = path.resolve(CLAUDE_PROYECTOS);
  const dentro = (f: string) => path.resolve(f).startsWith(raiz + path.sep);
  let jsonl = row.transcript_path && row.transcript_path.endsWith('.jsonl') && dentro(row.transcript_path) ? path.resolve(row.transcript_path) : null;
  if (!jsonl && /^[\w-]+$/.test(row.id)) {
    try { for (const d of fs.readdirSync(raiz)) { const f = path.join(raiz, d, `${row.id}.jsonl`); if (fs.existsSync(f)) { jsonl = f; break; } } } catch { /* sin carpeta */ }
  }
  if (!jsonl) return [];
  const sub = jsonl.slice(0, -'.jsonl'.length);
  return fs.existsSync(sub) && dentro(sub) ? [jsonl, sub] : [jsonl];
}

export async function setMode(s: Session, target: string) {
  if (s.isAcp) {
    const res = resolverModoAcp(s.acp?.info.modes || [], target);
    if (s.acp?.alive && res.acpMode && s.acp.info.mode !== res.acpMode) await s.acp.setMode(res.acpMode);
    s.save({ mode: res.autoOrquesta ? 'auto' : (res.acpMode || target) });
    changed();
    return;
  }
  s.modoLuego = null;
  if (!s.alive) { s.save({ mode: target }); changed(); return; }
  if (target === 'default') target = 'manual'; // así lo llama la pantalla de Claude Code
  // Con un permiso en pantalla, Mayús+Tab no cambia de modo: elige una opción del diálogo. Se cambia al resolverlo.
  if (s.pending.size || dialogoDePermiso(await capture(s.row.tmux_name).catch(() => ''))) { s.modoLuego = target; return; }
  for (let i = 0; i < 6; i++) {
    const cur = modeFromScreen(await capture(s.row.tmux_name).catch(() => ''));
    if (cur === target) break;
    await keys(s.row.tmux_name, 'BTab');
    await sleep(450);
  }
  const now = modeFromScreen(await capture(s.row.tmux_name).catch(() => ''));
  s.save({ mode: now || s.row.mode });
  changed();
  if (now !== target) throw new Error('Ese modo no está disponible en esta sesión');
}

/**
 * Cambia modelo o razonamiento solo para esta sesión. No usa /model ni /effort: esos comandos guardan
 * el valor como predeterminado global en ~/.claude/settings.json. En su lugar se reabre la misma
 * conversación con --resume y los parámetros nuevos (tarda unos segundos).
 */
export async function setModel(s: Session, o: { model?: string; effort?: string }) {
  const f: Partial<SessionRow> = {};
  if (o.model) f.model = o.model;
  if (o.effort && EFFORTS.includes(o.effort)) f.effort = o.effort;
  if (s.alive && (s.status === 'working' || s.status === 'needs_you' || s.status === 'starting')) throw new Error('Espera a que termine para cambiarlo');
  if (s.isAcp) { s.save({ model: o.model || s.row.model }); if (o.model && s.acp?.alive) await s.acp.setModel(o.model); changed(); return; }
  s.save(f);
  if (s.alive) {
    await tmux('kill-session', '-t', s.row.tmux_name).catch(() => {});
    s.alive = false;
    await launch(s, true);
  }
  changed();
}

export function markSeen(s: Session) { s.save({ seen_at: Date.now() }); changed(); }
export function rename(s: Session, name: string) { s.save({ name: name.trim().slice(0, 120) || s.row.name, name_auto: 0 }); changed(); }
export function pin(s: Session, pinned: boolean) { s.save({ pinned: pinned ? 1 : 0 }); changed(); }

/** Saca una sesión del archivo. No la arranca: se reabre sola al escribirle. */
export function unarchive(id: string) {
  const live = sessions.get(id);
  if (live) return live;
  const row = q.session(id);
  if (!row) throw new Error('Esa sesión no existe');
  const t = trasladoDe(row);
  if (t?.estado === 'movida') throw Object.assign(new Error('Esa sesión se ha movido a otro sitio: tráela desde allí'), { status: 409 });
  if (t?.estado === 'llegando') throw Object.assign(new Error('Esa sesión aún no ha terminado de llegar'), { status: 409 });
  q.updateSession(id, { archived: 0, status: 'ended' });
  const s = new Session({ ...row, archived: 0, status: 'ended' });
  register(s); changed();
  return s;
}

/** Trae a Orquesta una conversación que se empezó fuera (terminal, VS Code…) para seguirla aquí con --resume. */
export function adopt(o: { id: string; file: string; cwd: string; title: string; projectId?: string }) {
  if (q.session(o.id)) return unarchive(o.id);
  if (!fs.existsSync(o.cwd)) throw new Error('La carpeta de esa conversación ya no existe');
  const project = projectFor(o.projectId, o.cwd);
  const row: SessionRow = {
    id: o.id, project_id: project.id, parent_id: null, name: o.title.slice(0, 120) || 'Conversación', cwd: o.cwd,
    token: crypto.randomBytes(24).toString('hex'), tmux_name: `orq-${o.id.slice(0, 8)}`, created_at: fs.statSync(o.file).birthtimeMs || Date.now(),
    transcript_path: o.file, status: 'ended', model: null, mode: null, statusline: null, last_activity: Date.now(), seen_at: Date.now(),
    stopped_at: null, effort: null, archived: 0, sort: Date.now(), name_auto: 1, role: null,
  };
  q.insertSession(row);
  const s = new Session(row);
  register(s); changed();
  return s;
}

// ---------- hooks ----------
function addPending(s: Session, kind: string, payload: any, res: ServerResponse) {
  const reqId = crypto.randomUUID().slice(0, 8);
  const view = { reqId, kind, tool: payload.tool_name, input: payload.tool_input, suggestions: payload.permission_suggestions || [], at: Date.now() };
  s.pending.set(reqId, { view, payload, res });
  res.on('close', () => { if (s.pending.delete(reqId)) { setStatus(s, s.pending.size ? 'needs_you' : 'working'); changed(); } });
  setStatus(s, 'needs_you'); changed();
  bus.emit('attention', s, view);
}

/**
 * Permiso que Claude Code muestra en su terminal sin que Orquesta tenga la tarjeta: pasa cuando se corta el gancho
 * HTTP que lo trae (Orquesta se reinicia al actualizarse). Se rehace la tarjeta leyendo la pantalla y la respuesta
 * se da pulsando la opción en la terminal. Se exige verlo dos vueltas seguidas para no adelantarse al gancho.
 */
/** Lo que tarda como mucho en arrancar sin que haya que decir nada. */
const TARDA = Number(process.env.ORQ_TARDA) || 45e3;
const OTRAS = { intro: 'Pulsar Intro en su terminal', otra: 'Volver a arrancar', espera: 'Seguir esperando' };
/** Si antes de empezar pregunta algo que no se contesta solo, o no termina de arrancar, sale en el chat: nadie está viendo su terminal. */
function recuperarArranque(s: Session, screen: string) {
  const mia = [...s.pending.entries()].find(([, p]) => p.arranque);
  if (s.status !== 'starting' && !mia) return false;
  const m = dialogoDeArranque(screen) && Date.now() < s.aceptaHasta ? null : menuDeArranque(screen);
  const tarda = !m && Date.now() > s.avisaDesde, clave = m ? m.texto + m.opciones.join() : tarda ? 'tarda' : '';
  if (mia) {
    if (mia[1].arranque === clave) return true;
    // Se contestó en la propia terminal, o ha seguido solo.
    s.pending.delete(mia[0]); s.dialogoVisto = 0; setStatus(s, 'starting'); changed();
  }
  if (!clave) { s.dialogoVisto = 0; return true; }
  if (++s.dialogoVisto < 2) return true;
  s.dialogoVisto = 0;
  const ultimas = screen.split('\n').map((l) => l.trim()).filter((l) => l && !/─{8,}|╌{8,}|[█▓▒░]|\.{8,}/.test(l)).slice(-8).join('\n');
  const question = m ? m.texto || 'Claude Code pregunta antes de empezar' : `Claude Code no termina de arrancar. En su terminal pone:\n${ultimas || '(nada)'}`;
  const input = { questions: [{ question, header: 'Al arrancar', multiSelect: false, options: (m ? m.opciones : Object.values(OTRAS)).map((label) => ({ label, description: '' })) }] };
  const reqId = crypto.randomUUID().slice(0, 8), view = { reqId, kind: 'question', tool: 'AskUserQuestion', input, suggestions: [], at: Date.now() };
  s.pending.set(reqId, { view, payload: {}, arranque: clave, fn: (r) => { setStatus(s, 'starting'); contestarArranque(s, Object.values(r.answers || {})[0] as string).catch((e) => console.error('arranque', s.id.slice(0, 8), e.message)); } });
  setStatus(s, 'needs_you'); changed();
  bus.emit('attention', s, view);
  return true;
}
async function contestarArranque(s: Session, elegida = '') {
  s.avisaDesde = Date.now() + TARDA;
  if (elegida === OTRAS.otra) return launch(s, true);
  if (elegida === OTRAS.intro) await keys(s.row.tmux_name, 'Enter');
  else {
    const m = menuDeArranque(await capture(s.row.tmux_name)), i = m ? m.opciones.indexOf(elegida) : -1;
    if (!m || i < 0) return; // si sigue ahí, vuelve a salir
    for (const k of teclasPara(m.cursor, i)) { await keys(s.row.tmux_name, k); await sleep(80); }
  }
  // Después puede venir la de confiar en la carpeta, que se contesta sola.
  acceptStartupDialogs(s).catch(() => {});
}

function recuperarDialogo(s: Session, screen: string) {
  const d = dialogoDePermiso(screen);
  const mia = [...s.pending.entries()].find(([, p]) => p.pantalla);
  if (!d) {
    s.dialogoVisto = 0;
    // Se respondió en la propia terminal: la tarjeta sobra.
    if (mia) { s.pending.delete(mia[0]); setStatus(s, s.pending.size ? 'needs_you' : 'working'); changed(); }
    return;
  }
  if (mia || [...s.pending.values()].some((p) => p.res)) return;
  if (++s.dialogoVisto < 2) return;
  const reqId = crypto.randomUUID().slice(0, 8);
  const view = { reqId, kind: 'permission', tool: d.tool, input: { pantalla: true, titulo: d.titulo, detalle: d.detalle }, suggestions: d.siempre >= 0 ? [{ pantalla: true }] : [], at: Date.now() };
  s.pending.set(reqId, { view, payload: {}, pantalla: true, fn: (r) => elegirEnPantalla(s, r).catch((e) => console.error('permiso en pantalla', s.id.slice(0, 8), e.message)) });
  setStatus(s, 'needs_you'); changed();
  bus.emit('attention', s, view);
}

async function elegirEnPantalla(s: Session, r: { behavior?: string; always?: boolean; message?: string }) {
  const d = dialogoDePermiso(await capture(s.row.tmux_name));
  if (!d) return; // ya no está: se contestó en la terminal
  const hasta = r.behavior !== 'allow' ? d.no : r.always && d.siempre >= 0 ? d.siempre : d.si;
  for (const k of teclasPara(d.cursor, hasta)) { await keys(s.row.tmux_name, k); await sleep(80); }
  // Al denegar, Claude Code espera un mensaje nuevo: el motivo, si lo hay, se le manda como tal.
  if (r.behavior !== 'allow' && r.message) { await sleep(600); await paste(s.row.tmux_name, r.message); }
}

const json = (res: ServerResponse, code: number, obj: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

export function handleHook(s: Session, event: string, payload: any, res: ServerResponse) {
  s.save({ last_activity: Date.now() });
  if (payload.transcript_path && s.transcript.file !== payload.transcript_path) {
    s.transcript.file = payload.transcript_path; s.save({ transcript_path: payload.transcript_path });
  }
  switch (event) {
    case 'SessionStart':
      for (const [k, p] of s.pending) if (p.arranque) { s.pending.delete(k); if (!s.pending.size) setStatus(s, 'starting'); changed(); }
      if (s.status === 'starting') setStatus(s, 'idle');
      return json(res, 200, {});
    case 'UserPromptSubmit': case 'PostToolUse': if (s.status !== 'needs_you') setStatus(s, 'working'); return json(res, 200, {});
    case 'Stop':
      s.tareas = tareasFondo(payload.background_tasks); s.bgTasks = s.tareas.length;
      setStatus(s, 'idle'); changed(); return json(res, 200, {});
    case 'SessionEnd': s.alive = false; setStatus(s, 'ended'); return json(res, 200, {});
    case 'Notification':
      bus.emit('notice', s, String(payload.message || ''));
      return json(res, 200, {});
    case 'PreToolUse':
      if (payload.tool_name === 'AskUserQuestion') return addPending(s, 'question', { ...payload, via: 'PreToolUse' }, res);
      return json(res, 200, {});
    case 'PermissionRequest':
      if (payload.tool_name === 'AskUserQuestion') return addPending(s, 'question', { ...payload, via: 'PermissionRequest' }, res);
      return addPending(s, payload.tool_name === 'ExitPlanMode' ? 'plan' : 'permission', { ...payload, via: 'PermissionRequest' }, res);
    default: return json(res, 200, {});
  }
}

export function decide(s: Session, reqId: string, d: { behavior?: string; always?: boolean; message?: string; answers?: Record<string, string>; valor?: string; ambito?: string; env?: boolean }) {
  const p = s.pending.get(reqId);
  if (!p) throw new Error('Esa petición ya no está pendiente');
  const { payload, res, view } = p;
  if (p.acp) { s.pending.delete(reqId); p.acp(d); setStatus(s, s.pending.size ? 'needs_you' : 'working'); changed(); return; }
  if (p.fn) { s.pending.delete(reqId); setStatus(s, s.pending.size ? 'needs_you' : 'working'); changed(); p.fn(d); return; }
  let out;
  if (view.kind === 'question' && d.behavior !== 'deny') {
    const updatedInput = { ...payload.tool_input, answers: d.answers || {} };
    out = payload.via === 'PreToolUse'
      ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput } }
      : { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput } } };
  } else if (d.behavior === 'allow') {
    const decision: any = { behavior: 'allow' };
    if (view.kind === 'plan') decision.updatedInput = payload.tool_input;
    if (d.always && view.suggestions.length) decision.updatedPermissions = view.suggestions;
    out = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } };
  } else if (payload.via === 'PreToolUse') {
    out = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: d.message || 'El usuario no ha querido responder.' } };
  } else {
    out = { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: d.message || 'El usuario lo ha denegado desde Orquesta.' } } };
  }
  s.pending.delete(reqId);
  json(res!, 200, out);
  setStatus(s, s.pending.size ? 'needs_you' : 'working'); changed();
}

/** Aviso único al cruzar el 80 % de uso (5 h o semana); se rearma al bajar del 70 %. */
const usageWarned = new Map<string, { h5: boolean; d7: boolean }>();
export function checkUsage(h5?: number, d7?: number, agente = 'claude') {
  const w = usageWarned.get(agente) || { h5: false, d7: false };
  usageWarned.set(agente, w);
  for (const [k, v] of [['h5', h5], ['d7', d7]] as const) {
    if (v === undefined || v === null) continue;
    if (v >= 80 && !w[k]) { w[k] = true; bus.emit('usage', k, v, agente); }
    else if (v < 70) w[k] = false;
  }
}

export function statusline(s: Session, d: any) {
  const antes = s.statusline.apiMs, apiMs: number | undefined = d.cost?.total_api_duration_ms;
  s.statusline = {
    apiMs,
    model: d.model?.display_name, context: d.context_window?.used_percentage,
    tokens: d.context_window?.total_input_tokens, ventana: d.context_window?.context_window_size,
    rate5h: d.rate_limits?.five_hour?.used_percentage, rate7d: d.rate_limits?.seven_day?.used_percentage,
    // Cuándo se reinicia cada ventana (Claude Code lo da en segundos Unix; aquí, en milisegundos).
    reset5h: d.rate_limits?.five_hour?.resets_at ? d.rate_limits.five_hour.resets_at * 1000 : undefined,
    reset7d: d.rate_limits?.seven_day?.resets_at ? d.rate_limits.seven_day.resets_at * 1000 : undefined,
    version: d.version, cost: d.cost?.total_cost_usd, at: Date.now(),
  };
  s.save({ statusline: JSON.stringify(s.statusline) });
  if (!s.row.provider && s.statusline.ventana) apuntarVentana('claude', familiaClaude(d.model?.id || s.row.model), s.statusline.ventana);
  if (!s.row.provider && s.agent === 'claude') {
    const l = s.statusline;
    apuntarCuotaClaude({ h5: l.rate5h, d7: l.rate7d, r5: l.reset5h, r7: l.reset7d }, { fresh: antes !== undefined && apiMs !== undefined && apiMs > antes });
    const c = cuotasSnapshot().claude;
    const viva = (v?: number, r?: number) => (r && r <= Date.now() ? 0 : v);
    checkUsage(viva(c?.h5, c?.r5), viva(c?.d7, c?.r7));
  }
  if (s.status === 'starting') setStatus(s, 'idle');
  changed();
}

// ---------- bucles: transcript y reconciliación con la pantalla ----------
/** Importa una vez las sesiones de la prueba técnica (meta.json) a la base de datos. */
function importLegacy() {
  if (q.sessions().length) return;
  for (const id of fs.readdirSync(SESS_DIR)) {
    const f = path.join(SESS_DIR, id, 'meta.json');
    if (!fs.existsSync(f)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(f, 'utf8'));
      const project = projectFor(undefined, m.cwd);
      q.insertSession({
        id: m.id, project_id: project.id, parent_id: null, name: m.name, cwd: m.cwd, token: m.token, tmux_name: m.tmuxName,
        created_at: m.createdAt, transcript_path: m.transcriptPath || null, status: m.status, model: null, mode: null,
        statusline: m.statusline ? JSON.stringify(m.statusline) : null, last_activity: m.createdAt, seen_at: Date.now(), stopped_at: null, effort: null, archived: 0, sort: m.createdAt,
      });
      fs.renameSync(f, f + '.importado');
    } catch (e: any) { console.error('importar', id, e.message); }
  }
}

/** La primera vez, la cuota de la cuenta sale de lo que ya habían apuntado las sesiones (también las archivadas). */
function sembrarCuotaClaude() {
  if (cuotasSnapshot().claude) return;
  const lecturas = [...q.sessions(), ...q.archived()].filter((r) => !r.provider && !r.agent && r.statusline)
    .map((r) => { try { return JSON.parse(r.statusline!) as Statusline; } catch { return {} as Statusline; } })
    .filter((l) => l.at).sort((a, b) => a.at! - b.at!);
  for (const l of lecturas) apuntarCuotaClaude({ h5: l.rate5h, d7: l.rate7d, r5: l.reset5h, r7: l.reset7d }, { now: Date.now() });
}

export function start() {
  sembrarCuotaClaude();
  importLegacy();
  for (const row of q.sessions()) {
    const s = new Session({ ...row, status: row.status === 'needs_you' ? 'working' : row.status });
    // Los agentes ACP son procesos hijos de Orquesta: si se reinicia, se cierran y se retoman al escribirles.
    if (s.isAcp) { acpFor(s); if (s.status !== 'queued') s.save({ status: 'ended' }); }
    register(s);
  }
  repararHuerfanas();
  setInterval(async () => {
    for (const s of sessions.values()) {
      if (s.isAcp) continue;
      try {
        if (!s.transcript.file && s.status !== 'ended' && s.status !== 'queued') {
          const f = await findTranscript(HOME, s.id);
          if (f) { s.transcript.file = f; s.save({ transcript_path: f }); }
        }
        const items = await s.transcript.read();
        // El mensaje de verdad sustituye al borrador en el mismo instante: nunca se ven los dos.
        if (s.borrador && items.some((i) => i.kind === 'assistant' && i.text && yaEscrito(s.borrador!, [i.text]))) ponerBorrador(s, null);
        if (items.length) {
          // Lo que pide Orquesta por su cuenta (/context) no cuenta como actividad de la sesión.
          if (items.some((i) => !i.hidden)) s.save({ last_activity: Date.now() });
          if (items.some((i) => !i.hidden)) bus.emit('items', s.id, items.filter((i) => !i.hidden));
          const c = s.transcript.context;
          if (c && c.at > (s.contextInfo?.at || 0)) { s.save({ contexto: JSON.stringify(c) }); bus.emit('context', s.id, c); }
        }
        const t = s.transcript.aiTitle;
        if (s.row.name_auto && t && t !== s.row.name) { s.save({ name: t.slice(0, 120) }); changed(); }
      } catch (e: any) { console.error('transcript', s.id.slice(0, 8), e.message); }
    }
  }, 300);

  // Texto en curso: mientras trabaja, lo que Claude Code va pintando se enseña ya, como en la terminal.
  let leyendo = false;
  setInterval(async () => {
    if (leyendo) return;
    leyendo = true;
    try {
      for (const s of sessions.values()) {
        if (s.isAcp) continue;
        if (s.status !== 'working' || !s.alive) { if (s.borrador) ponerBorrador(s, null); continue; }
        const screen = await capture(s.row.tmux_name).catch(() => '');
        if (!screen) continue;
        let b = coserBorrador(s.borrador, textoEnCurso(screen), colaEnCurso(screen));
        if (b && yaEscrito(b, textosDelTurno(s))) b = null;
        if (b !== s.borrador) ponerBorrador(s, b);
      }
    } catch (e: any) { console.error('borrador', e.message); } finally { leyendo = false; }
  }, 250);

  let tick = 0;
  const reconcile = async () => {
    const live = await liveSessions();
    if (tick++ % 5 === 0) {
      for (const s of sessions.values()) {
        const b = await gitBranch(s.row.cwd);
        if (b !== s.branch) { s.branch = b; changed(); }
      }
    }
    for (const s of sessions.values()) {
      if (s.status === 'queued' || s.isAcp) continue;
      const alive = live.has(s.row.tmux_name);
      if (alive !== s.alive) { s.alive = alive; if (!alive) setStatus(s, 'ended'); changed(); }
      if (!alive) continue;
      if (s.status === 'ended') setStatus(s, 'idle');
      const screen = await capture(s.row.tmux_name).catch(() => '');
      if (!screen) continue;
      const mode = modeFromScreen(screen);
      if (mode && mode !== s.row.mode) { s.save({ mode }); changed(); }
      if (recuperarArranque(s, screen)) continue;
      recuperarDialogo(s, screen);
      if (s.modoLuego && !s.pending.size && !dialogoDePermiso(screen)) await setMode(s, s.modoLuego).catch((e) => console.error('modo', s.id.slice(0, 8), e.message));
      const busy = isBusy(screen);
      // Interrumpir (Esc) no dispara Stop: si la TUI ya no dice "esc to interrupt", está libre.
      if (s.status === 'working' && !busy && !s.pending.size && Date.now() - (s.row.last_activity || 0) > 3000) setStatus(s, 'idle');
      // Si alguien escribe directamente en la terminal, también lo vemos.
      if (s.status === 'idle' && busy) setStatus(s, 'working');
    }
  };
  reconcile();
  setInterval(() => reconcile().catch((e) => console.error('reconcile', e.message)), 2000);
}

function ponerBorrador(s: Session, texto: string | null) {
  s.borrador = texto;
  bus.emit('borrador', s.id, texto);
}
/** Textos de Claude desde el último mensaje del usuario: lo que ya está escrito de verdad en este turno. */
function textosDelTurno(s: Session): string[] {
  const its = s.transcript.visible;
  const out: string[] = [];
  for (let i = its.length - 1; i >= 0 && its[i].kind !== 'user'; i--) if (its[i].kind === 'assistant' && its[i].text) out.push(its[i].text!);
  return out;
}

export const sessionItems = (s: Session): Item[] => (s.isAcp ? acpFor(s).items.filter((i) => !i.hidden) : s.transcript.visible);

// ---------- cambiar de agente (relevo) ----------
const familiaClaude = (m?: string | null) => m?.toLowerCase().match(/opus|sonnet|haiku/)?.[0] || m || null;
const gitCorto = (cwd: string) => new Promise<string>((ok) => execFile('git', ['-C', cwd, 'status', '--short'], { timeout: 8000 }, (e, out) => ok(e ? '' : out)));
export type Destino = { agent: AgentId; provider?: string | null; model?: string | null };
const nombreAgente = (agent: AgentId, model?: string | null) => `${AGENTS[agent].label}${model ? ` (${model})` : ''}`;
const ESTADO_RELEVO: Record<string, string> = { starting: 'arrancando', idle: 'en reposo', working: 'trabajando', needs_you: 'esperando al usuario', ended: 'cerrada', queued: 'en cola' };

/** Reasigna las hijas de una sesión archivada por relevo a su continuación. */
export function reparentChildren(oldParentId: string, newParentId: string) {
  for (const c of sessions.values()) if (c.row.parent_id === oldParentId) c.save({ parent_id: newParentId });
  q.reparent(oldParentId, newParentId);
}

/** Enlaza (o suelta, con null) una sesión como hija de otra sesión activa. */
export function setParent(s: Session, parentId: string | null) {
  if (parentId) {
    const padre = sessions.get(parentId);
    if (!padre) throw new Error('Esa sesión directora no está activa');
    if (padre.id === s.id) throw new Error('Una sesión no puede ser hija de sí misma');
    let cur: string | null = padre.row.parent_id;
    let d = 0;
    while (cur && d++ < 20) {
      if (cur === s.id) throw new Error('No se puede enlazar así porque crearía un bucle');
      cur = sessions.get(cur)?.row.parent_id || q.session(cur)?.parent_id || null;
    }
  }
  s.save({ parent_id: parentId || null });
  changed();
}

/** Si una sesión hija apunta a una madre ya archivada por cambio de agente, la reenlaza a su continuación activa. */
export function repararHuerfanas() {
  const reemplazo = new Map<string, string>();
  for (const s of sessions.values()) {
    let cur = s.row.continua_de || null;
    const seen = new Set<string>();
    while (cur && !seen.has(cur) && seen.size < 20) {
      seen.add(cur);
      if (!sessions.has(cur)) reemplazo.set(cur, s.id);
      cur = q.session(cur)?.continua_de || null;
    }
  }
  let tocar = false;
  for (const c of sessions.values()) {
    const oldP = c.row.parent_id;
    if (!oldP || sessions.has(oldP)) continue;
    const nuevoP = reemplazo.get(oldP);
    if (!nuevoP) continue;
    c.save({ parent_id: nuevoP });
    q.reparent(oldP, nuevoP);
    tocar = true;
  }
  if (tocar) changed();
}

function hijasDeParaRelevo(parentId: string): HijaRelevo[] {
  return [...sessions.values()].filter((x) => x.row.parent_id === parentId).map((x) => {
    const modelo = x.statusline.model || x.acpInfo?.models.find((m) => m.id === x.acpInfo?.model)?.label || x.row.model || null;
    const resumen = [...sessionItems(x)].reverse().find((i) => i.kind === 'assistant' && i.text?.trim())?.text?.trim() || null;
    return {
      id: x.id, nombre: x.row.name, estado: ESTADO_RELEVO[x.status] || x.status, agente: AGENTS[x.agent].label,
      modelo, rama: x.rama?.branch || null,
      pendiente: x.pending.size ? [...x.pending.values()].map((p) => titular(p.view)).join('; ') : null,
      resumen,
    };
  });
}

async function datosRelevo(s: Session, d: Destino) {
  const items = sessionItems(s);
  const project = q.project(s.row.project_id || '');
  const modelo = s.statusline.model || s.acpInfo?.models.find((m) => m.id === s.acpInfo?.model)?.label || s.row.model;
  const hijas = hijasDeParaRelevo(s.id);
  const ctx = { de: nombreAgente(s.agent, modelo), a: nombreAgente(d.agent, d.model), proyecto: project?.name || path.basename(s.row.cwd), cwd: s.row.cwd, rama: s.rama?.branch || null, cambios: await gitCorto(s.row.cwd), hijas };
  const ventana = d.provider ? { tokens: 128_000, segura: false } : ventanaDe(d.agent, d.agent === 'claude' ? familiaClaude(d.model) : d.model);
  return { items, ctx, ventana };
}

/** Qué pasaría al cambiar de agente: cuánto ocupa la conversación, cuánto el relevo y cuánto admite el destino. */
export async function previsualizarCambio(s: Session, d: Destino) {
  if (!AGENTS[d.agent]) throw new Error('Ese agente no existe');
  const { items, ctx, ventana } = await datosRelevo(s, d);
  const completo = relevo(items, ctx, Number.MAX_SAFE_INTEGER);
  const reciente = relevo(items, ctx, Math.floor(ventana.tokens * 0.3));
  return {
    de: ctx.de, a: ctx.a, hijas: ctx.hijas?.length || 0,
    conversacion: s.isAcp ? s.acpInfo?.usados ?? null : s.statusline.tokens ?? null,
    relevo: completo.tokens, mensajes: completo.total, ventana: ventana.tokens, ventanaSegura: ventana.segura,
    valoracion: valorar(completo.tokens, ventana.tokens),
    reciente: { tokens: reciente.tokens, incluidos: reciente.incluidos },
  };
}

/** Cambia de agente: abre el nuevo en la misma carpeta y rama con el relevo, conserva (o migra) las hijas y archiva la anterior. */
export async function cambiarAgente(s: Session, d: Destino & { modo: 'completo' | 'reciente' | 'limpio'; migrarHijas?: boolean }) {
  if (!AGENTS[d.agent]) throw new Error('Ese agente no existe');
  const { items, ctx, ventana } = await datosRelevo(s, d);
  const presupuesto = d.modo === 'reciente' ? Math.floor(ventana.tokens * 0.3) : Math.floor(ventana.tokens * 0.8);
  const r = relevo(items, ctx, presupuesto, d.modo === 'limpio' ? 'limpio' : 'completo');
  const nueva = await createSession({
    projectId: s.row.project_id || undefined, cwd: s.row.cwd, name: s.row.name, agent: d.agent,
    provider: d.provider || undefined, model: d.model || undefined, prompt: r.texto,
    parentId: s.row.parent_id || undefined, role: s.row.role || undefined,
    batutaId: s.row.batuta_id || undefined, rutina: s.row.batuta_rutina || undefined,
    rama: s.row.rama || null, continuaDe: s.id,
  });
  nueva.save({ name_auto: 0, sort: s.row.sort, pinned: s.row.pinned || 0, rama: s.row.rama || null, continua_de: s.id });
  const hijas = [...sessions.values()].filter((x) => x.row.parent_id === s.id);
  reparentChildren(s.id, nueva.id);
  if (esChatDeBatuta(s.row) && s.row.batuta_id) marcarChat(s.row.batuta_id, nueva.id);
  await archive(s);
  if (d.migrarHijas) {
    for (const h of hijas) await cambiarAgente(h, d);
  }
  changed();
  return nueva;
}

/** Mensajes de una sesión aunque esté archivada (para ver la conversación anterior a un relevo). */
export async function mensajesDe(id: string): Promise<Item[]> {
  const vivo = sessions.get(id);
  if (vivo) return sessionItems(vivo);
  const row = q.session(id);
  if (!row) throw new Error('No existe esa sesión');
  const s = new Session(row);
  if (s.isAcp) return acpFor(s).items.filter((i) => !i.hidden);
  await s.transcript.read().catch(() => []);
  return s.transcript.visible;
}
