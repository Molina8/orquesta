// Vigilancia del servidor: historial de CPU y RAM, consumo de cada sesión, otros Claude Code abiertos,
// freno automático cuando la RAM aprieta (pausa al 80 %, parada al 93 %) y sesiones dormidas cuando llevan mucho tiempo sin hacer nada.
import fs from 'node:fs';
import path from 'node:path';
import { CFG, DATA, HOME } from './config.ts';
import { aSalvar, cargarHistorial, esRango, guardarHistorial, nivelRam, puntosDe, RANGOS, type Nivel, type Point } from './freno.ts';
import { MAC, carpetasMac, presionMac, procesosMac } from './mac.ts';
import { systemStats } from './system.ts';
import type { Raiz } from './procesos.ts';
import { estadoGestor, frenoGestor } from './gestor.ts';
import { tmux } from './tmux.ts';
import * as S from './sessions.ts';

const TICK = 100; // ticks de reloj por segundo en Linux
const PAGE = 4096;

type Proc = { pid: number; ppid: number; comm: string; cpu: number; rss: number; start: number };
async function readProcs(): Promise<Map<number, Proc>> {
  if (MAC) return new Map((await procesosMac()).map((p) => [p.pid, { pid: p.pid, ppid: p.ppid, comm: p.comm, cpu: p.cpu * TICK, rss: p.rss, start: p.desde }]));
  const out = new Map<number, Proc>();
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
      const close = st.lastIndexOf(')');
      const comm = st.slice(st.indexOf('(') + 1, close);
      const f = st.slice(close + 2).split(' ');
      out.set(Number(d), { pid: Number(d), ppid: Number(f[1]), comm, cpu: Number(f[11]) + Number(f[12]), rss: Number(f[21]) * PAGE, start: Number(f[19]) });
    } catch { /* el proceso acaba de terminar */ }
  }
  return out;
}

let lastProcs = await readProcs();
let lastAt = Date.now();
export type SessionUse = { id: string; name: string; status: string; rss: number; cpu: number; procs: number; idleFor: number | null };
export type OtherClaude = { pid: number; rss: number; cpu: number; cwd: string | null; since: number };
let current: { sessions: SessionUse[]; others: OtherClaude[] } = { sessions: [], others: [] };
/** De qué proceso cuelga cada sesión (su panel de tmux o su agente ACP), para la vista avanzada. */
let raices: Raiz[] = [];
export const raicesSesiones = () => raices;

const descendants = (root: number, kids: Map<number, number[]>) => {
  const out: number[] = []; const stack = [root];
  while (stack.length) { const p = stack.pop()!; out.push(p); stack.push(...(kids.get(p) || [])); }
  return out;
};

async function sample() {
  const procs = await readProcs();
  const now = Date.now();
  const dt = (now - lastAt) / 1000;
  const kids = new Map<number, number[]>();
  for (const p of procs.values()) { if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid)!.push(p.pid); }
  const cpuOf = (pid: number) => { const a = procs.get(pid), b = lastProcs.get(pid); return a && b && a.start === b.start ? Math.max(0, a.cpu - b.cpu) : 0; };

  const panes = await tmux('list-panes', '-a', '-F', '#{session_name} #{pane_pid}').then((r) => r.stdout).catch(() => '');
  const owned = new Set<number>();
  const sessions: SessionUse[] = [];
  const roots: Raiz[] = [];
  for (const line of String(panes).split('\n')) {
    const [name, pid] = line.trim().split(' ');
    if (!name || !pid) continue;
    const s = [...S.sessions.values()].find((x) => x.row.tmux_name === name);
    const tree = descendants(Number(pid), kids);
    tree.forEach((p) => owned.add(p));
    if (!s) continue;
    roots.push({ pid: Number(pid), id: s.id, nombre: s.row.name });
    const rss = tree.reduce((a, p) => a + (procs.get(p)?.rss || 0), 0);
    const cpu = tree.reduce((a, p) => a + cpuOf(p), 0) / TICK / dt * 100;
    sessions.push({ id: s.id, name: s.row.name, status: s.status, rss, cpu: Math.round(cpu), procs: tree.length, idleFor: s.status === 'idle' && s.row.stopped_at ? now - S.reposoDesde(s) : null });
  }
  // Agentes ACP (Antigravity, Codex, OpenCode…): procesos hijos de Orquesta, sin tmux.
  for (const s of S.sessions.values()) {
    const pid = s.acp?.pid;
    if (!pid) continue;
    roots.push({ pid, id: s.id, nombre: s.row.name });
    const tree = descendants(pid, kids);
    tree.forEach((p) => owned.add(p));
    const rss = tree.reduce((a, p) => a + (procs.get(p)?.rss || 0), 0);
    const cpu = tree.reduce((a, p) => a + cpuOf(p), 0) / TICK / dt * 100;
    sessions.push({ id: s.id, name: s.row.name, status: s.status, rss, cpu: Math.round(cpu), procs: tree.length, idleFor: s.status === 'idle' && s.row.stopped_at ? now - S.reposoDesde(s) : null });
  }
  // Otros Claude Code de este usuario (terminal, VS Code, esta propia conversación…), fuera de Orquesta.
  const others: OtherClaude[] = [];
  const uptime = MAC ? 0 : Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
  const fuera = [...procs.values()].filter((p) => p.comm === 'claude' && !owned.has(p.pid) && procs.get(p.ppid)?.comm !== 'claude'); // solo el proceso principal
  const carpetas = MAC ? await carpetasMac(fuera.map((p) => p.pid)) : null;
  for (const p of fuera) {
    let cwd: string | null = carpetas?.get(p.pid) ?? null; if (!carpetas) try { cwd = fs.readlinkSync(`/proc/${p.pid}/cwd`); } catch { /* de otro usuario */ }
    if (!cwd) continue;
    const tree = descendants(p.pid, kids);
    others.push({
      pid: p.pid, cwd: cwd.replace(HOME, '~'),
      rss: tree.reduce((a, x) => a + (procs.get(x)?.rss || 0), 0),
      cpu: Math.round(tree.reduce((a, x) => a + cpuOf(x), 0) / TICK / dt * 100),
      since: MAC ? p.start : now - (uptime - p.start / TICK) * 1000,
    });
  }
  lastProcs = procs; lastAt = now; raices = roots;
  current = { sessions: sessions.sort((a, b) => b.rss - a.rss), others: others.sort((a, b) => b.rss - a.rss) };
}

// ---------- historial ----------
// Lo fino (cada 3 s, media hora) vive en memoria; la media por minuto de las últimas 24 h se guarda en disco
// para que un reinicio del servidor (una actualización, por ejemplo) no deje la gráfica en blanco.
const HIST_FILE = path.join(DATA, 'monitor.json');
const short: Point[] = [];
const long: Point[] = cargarHistorial(HIST_FILE);
let minute: Point[] = [];
function record() {
  const st = systemStats();
  const claude = current.sessions.reduce((a, s) => a + s.rss, 0) + current.others.reduce((a, s) => a + s.rss, 0);
  const p = { at: Date.now(), cpu: st.cpu, ram: st.ram, load: st.load, claude };
  short.push(p); if (short.length > 600) short.shift();
  minute.push(p);
  if (minute.length >= 20) {
    const avg = (k: keyof Point) => minute.reduce((a, x) => a + (x[k] as number), 0) / minute.length;
    long.push({ at: p.at, cpu: Math.round(avg('cpu')), ram: Math.round(avg('ram')), load: avg('load'), claude: avg('claude') });
    while (long.length && long[0].at < p.at - RANGOS['24h']) long.shift();
    minute = [];
    try { guardarHistorial(HIST_FILE, long); } catch (e: any) { console.error('guardar historial', e.message); }
  }
  return st;
}

// ---------- freno, parada y sesiones dormidas ----------
export const limits = () => {
  const frenoRam = CFG.frenoRam || 80;
  return {
    maxActivas: CFG.maxActivas || 4,
    frenoRam, // desde aquí, las sesiones nuevas se crean en pausa
    paradaRam: Math.max(CFG.paradaRam || 93, frenoRam), // desde aquí, se para lo que está en curso menos una sesión
    dormirHoras: CFG.dormirHoras ?? 0, // 0 = no dormir nunca
    memoriaSesion: CFG.memoriaSesion || 3, // GB por sesión antes de frenarla (MemoryHigh)
  };
};
let nivel: Nivel = 'libre';
let panicUntil = 0;
let respiro = 0; // has quitado el freno a mano: el automático no vuelve a ponerse hasta entonces (salvo parada)
const PANICO = 'Has pulsado el botón de pánico: todo parado durante 10 minutos.';

function watch(st: ReturnType<typeof systemStats>) {
  const l = limits();
  const antes = nivel;
  nivel = MAC ? presionMac() : nivelRam(st.ram, nivel, l);
  const now = Date.now();
  if (panicUntil && now >= panicUntil) panicUntil = 0; // el pánico se quita solo a los 10 minutos
  if (!panicUntil) {
    if (nivel === 'parada' && antes !== 'parada') { respiro = 0; pararPorRam().catch((e) => console.error('parada', e.message)); }
    else if (nivel === 'parada' && now >= respiro) {
      if (!S.brake.hard || S.brake.reason === PANICO) S.setBrake(true, razonParada(), { hard: true, keep: S.brake.keep });
    } else if (nivel === 'freno' && now >= respiro) S.setBrake(true, MAC ? 'El Mac anda justo de memoria: las sesiones nuevas se crean en pausa hasta que se recupere.' : `La RAM ha pasado del ${l.frenoRam} %: las sesiones nuevas se crean en pausa hasta que baje del ${l.frenoRam - 5} %.`);
    else if (frenoGestor() && now >= respiro) S.setBrake(true, frenoGestor()!);
    else if (S.brake.on) S.setBrake(false);
  }
  if (l.dormirHoras > 0) {
    for (const u of current.sessions) {
      const s = S.sessions.get(u.id);
      if (s && u.idleFor && u.idleFor > l.dormirHoras * 3600e3 && !s.pending.size && !s.bgTasks) {
        console.log('dormir', s.row.name);
        S.sleepSession(s).catch(() => {});
      }
    }
  }
}

const razonParada = () => MAC ? 'El Mac se ha quedado sin memoria: se ha parado lo que estaba en curso menos una sesión hasta que se recupere.' : `La RAM ha llegado al ${limits().paradaRam} %: se ha parado lo que estaba en curso menos una sesión hasta que baje del ${limits().paradaRam - 5} %.`;
/** RAM al límite: para lo que está en curso menos una sesión (la tuya que miraste la última) y duerme las que están en reposo, que liberan memoria. */
async function pararPorRam() {
  const todas = [...S.sessions.values()];
  const keep = aSalvar(todas.map((s) => ({ id: s.id, parentId: s.row.parent_id, status: s.status, seenAt: s.row.seen_at })));
  S.setBrake(true, razonParada(), { hard: true, keep });
  console.log('parada por RAM', keep ? `(sigue ${S.sessions.get(keep)?.row.name})` : '');
  for (const s of todas) {
    if (s.id === keep || !s.alive || s.congelada) continue; // congelada por el gestor: ya está quieta, no hace falta soltarla para pararla
    if (s.status === 'working' || s.status === 'needs_you') await S.interrupt(s).catch(() => {});
    else if (s.status === 'idle' && !s.pending.size && !s.bgTasks && !s.queue.length) await S.sleepSession(s).catch(() => {});
  }
}

/** Botón de pánico: para todo lo que esté trabajando, sin excepción, y retiene lo nuevo durante 10 minutos. */
export async function panic(closeAll: boolean) {
  panicUntil = Date.now() + 10 * 60e3;
  S.setBrake(true, PANICO, { hard: true });
  for (const s of S.sessions.values()) {
    if (closeAll && s.alive) await S.kill(s);
    else if (s.congelada) continue; // ya está quieta
    else if (s.status === 'working' || s.status === 'needs_you') await S.interrupt(s);
  }
}
/** Quitar el freno a mano: el automático descansa 10 minutos (la parada por RAM vuelve si sigue al límite). */
export function releaseBrake() { panicUntil = 0; respiro = Date.now() + 10 * 60e3; S.setBrake(false); }

export function serverReport(rango?: unknown) {
  const disk = (p: string) => { try { const f = fs.statfsSync(p); return { total: f.blocks * f.bsize, free: f.bavail * f.bsize }; } catch { return null; } };
  return {
    now: short[short.length - 1] || null,
    ...(esRango(rango) ? { rango, desde: Date.now() - RANGOS[rango], history: puntosDe(rango, short, long) } : {}),
    sessions: current.sessions, others: current.others, disk: disk('/'), brake: S.brake, limits: limits(), gestor: estadoGestor(),
  };
}

export function startMonitor(onStats: (st: ReturnType<typeof systemStats>) => void) {
  setInterval(async () => {
    try { await sample(); const st = record(); watch(st); onStats(st); } catch (e: any) { console.error('monitor', e.message); }
  }, 3000);
}
