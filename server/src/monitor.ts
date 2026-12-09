// Vigilancia del servidor: historial de CPU y RAM, consumo de cada sesión, otros Claude Code abiertos,
// freno automático cuando la RAM aprieta y sesiones dormidas cuando llevan mucho tiempo sin hacer nada.
import fs from 'node:fs';
import { CFG, HOME } from './config.ts';
import { systemStats } from './system.ts';
import { tmux } from './tmux.ts';
import * as S from './sessions.ts';

const TICK = 100; // ticks de reloj por segundo en Linux
const PAGE = 4096;

type Proc = { pid: number; ppid: number; comm: string; cpu: number; rss: number; start: number };
function readProcs(): Map<number, Proc> {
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

let lastProcs = readProcs();
let lastAt = Date.now();
export type SessionUse = { id: string; name: string; status: string; rss: number; cpu: number; procs: number; idleFor: number | null };
export type OtherClaude = { pid: number; rss: number; cpu: number; cwd: string | null; since: number };
let current: { sessions: SessionUse[]; others: OtherClaude[] } = { sessions: [], others: [] };

const descendants = (root: number, kids: Map<number, number[]>) => {
  const out: number[] = []; const stack = [root];
  while (stack.length) { const p = stack.pop()!; out.push(p); stack.push(...(kids.get(p) || [])); }
  return out;
};

async function sample() {
  const procs = readProcs();
  const now = Date.now();
  const dt = (now - lastAt) / 1000;
  const kids = new Map<number, number[]>();
  for (const p of procs.values()) { if (!kids.has(p.ppid)) kids.set(p.ppid, []); kids.get(p.ppid)!.push(p.pid); }
  const cpuOf = (pid: number) => { const a = procs.get(pid), b = lastProcs.get(pid); return a && b && a.start === b.start ? Math.max(0, a.cpu - b.cpu) : 0; };

  const panes = await tmux('list-panes', '-a', '-F', '#{session_name} #{pane_pid}').then((r) => r.stdout).catch(() => '');
  const owned = new Set<number>();
  const sessions: SessionUse[] = [];
  for (const line of String(panes).split('\n')) {
    const [name, pid] = line.trim().split(' ');
    if (!name || !pid) continue;
    const s = [...S.sessions.values()].find((x) => x.row.tmux_name === name);
    const tree = descendants(Number(pid), kids);
    tree.forEach((p) => owned.add(p));
    if (!s) continue;
    const rss = tree.reduce((a, p) => a + (procs.get(p)?.rss || 0), 0);
    const cpu = tree.reduce((a, p) => a + cpuOf(p), 0) / TICK / dt * 100;
    sessions.push({ id: s.id, name: s.row.name, status: s.status, rss, cpu: Math.round(cpu), procs: tree.length, idleFor: s.status === 'idle' && s.row.stopped_at ? now - s.row.stopped_at : null });
  }
  // Agentes ACP (Antigravity, Codex, OpenCode…): procesos hijos de Orquesta, sin tmux.
  for (const s of S.sessions.values()) {
    const pid = s.acp?.pid;
    if (!pid) continue;
    const tree = descendants(pid, kids);
    tree.forEach((p) => owned.add(p));
    const rss = tree.reduce((a, p) => a + (procs.get(p)?.rss || 0), 0);
    const cpu = tree.reduce((a, p) => a + cpuOf(p), 0) / TICK / dt * 100;
    sessions.push({ id: s.id, name: s.row.name, status: s.status, rss, cpu: Math.round(cpu), procs: tree.length, idleFor: s.status === 'idle' && s.row.stopped_at ? now - s.row.stopped_at : null });
  }
  // Otros Claude Code de este usuario (terminal, VS Code, esta propia conversación…), fuera de Orquesta.
  const others: OtherClaude[] = [];
  const uptime = Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
  for (const p of procs.values()) {
    if (owned.has(p.pid) || p.comm !== 'claude') continue;
    if (procs.get(p.ppid)?.comm === 'claude') continue; // solo el proceso principal
    let cwd: string | null = null; try { cwd = fs.readlinkSync(`/proc/${p.pid}/cwd`); } catch { /* de otro usuario */ }
    if (!cwd) continue;
    const tree = descendants(p.pid, kids);
    others.push({
      pid: p.pid, cwd: cwd.replace(HOME, '~'),
      rss: tree.reduce((a, x) => a + (procs.get(x)?.rss || 0), 0),
      cpu: Math.round(tree.reduce((a, x) => a + cpuOf(x), 0) / TICK / dt * 100),
      since: now - (uptime - p.start / TICK) * 1000,
    });
  }
  lastProcs = procs; lastAt = now;
  current = { sessions: sessions.sort((a, b) => b.rss - a.rss), others: others.sort((a, b) => b.rss - a.rss) };
}

// ---------- historial ----------
type Point = { at: number; cpu: number; ram: number; load: number; claude: number };
const short: Point[] = []; // cada 3 s, 30 min
const long: Point[] = [];  // media por minuto, 24 h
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
    if (long.length > 1440) long.shift();
    minute = [];
  }
  return st;
}

// ---------- freno y sesiones dormidas ----------
export const limits = () => ({
  maxActivas: CFG.maxActivas || 4,
  frenoRam: CFG.frenoRam || 85,
  dormirHoras: CFG.dormirHoras ?? 0, // 0 = no dormir nunca
  memoriaSesion: CFG.memoriaSesion || 3, // GB por sesión antes de frenarla (MemoryHigh)
});
let panicUntil = 0;
function watch(st: ReturnType<typeof systemStats>) {
  const l = limits();
  if (Date.now() < panicUntil) return;
  if (st.ram >= l.frenoRam) S.setBrake(true, `La RAM está al ${st.ram} %: lo nuevo espera en cola hasta que baje.`);
  else if (st.ram < l.frenoRam - 5 && S.brake.on && S.brake.reason.startsWith('La RAM')) S.setBrake(false);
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

/** Botón de pánico: para todo lo que esté trabajando y frena lo nuevo durante 10 minutos. */
export async function panic(closeAll: boolean) {
  panicUntil = Date.now() + 10 * 60e3;
  S.setBrake(true, 'Has pulsado el botón de pánico: todo parado durante 10 minutos.');
  for (const s of S.sessions.values()) {
    if (closeAll && s.alive) await S.kill(s);
    else if (s.status === 'working' || s.status === 'needs_you') await S.interrupt(s);
  }
}
export function releaseBrake() { panicUntil = 0; S.setBrake(false); }

export function serverReport() {
  const disk = (p: string) => { try { const f = fs.statfsSync(p); return { total: f.blocks * f.bsize, free: f.bavail * f.bsize }; } catch { return null; } };
  return { now: short[short.length - 1] || null, short, long, sessions: current.sessions, others: current.others, disk: disk('/'), brake: S.brake, limits: limits() };
}

export function startMonitor(onStats: (st: ReturnType<typeof systemStats>) => void) {
  setInterval(async () => {
    try { await sample(); const st = record(); watch(st); onStats(st); } catch (e: any) { console.error('monitor', e.message); }
  }, 3000);
}
