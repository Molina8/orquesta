// Lo que en Linux sale de /proc, en un Mac: procesos, memoria, carpetas y puertos, con los programas que trae el sistema.
// Los números se leen con LC_ALL=C para que las fechas y los decimales no dependan del idioma.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Nivel } from './freno.ts';

export const MAC = process.platform === 'darwin';
const OPC = { encoding: 'utf8' as const, maxBuffer: 32e6, timeout: 10e3, env: { ...process.env, LC_ALL: 'C' } };
const sh = promisify(execFile);

/** rss en bytes, cpu en segundos usados desde que arrancó, desde = cuándo arrancó. */
export type ProcMac = { pid: number; ppid: number; uid: number; estado: string; rss: number; cpu: number; desde: number; comm: string; args: string };

/** «1:02.50», «123:45.60» o «2:03:04.00» en segundos. */
const segundos = (t: string) => Math.round(t.split(':').reduce((a, x) => a * 60 + Number(x), 0) * 100) / 100;

/** Las dos listas de ps: `pid comm` y `pid ppid uid stat rss time lstart args`. Van aparte porque las rutas llevan espacios. */
export function leerPs(nombres: string, datos: string): ProcMac[] {
  const exe = new Map<number, string>();
  for (const l of nombres.split('\n')) { const m = l.match(/^\s*(\d+)\s+(.+?)\s*$/); if (m) exe.set(Number(m[1]), m[2]); }
  const out: ProcMac[] = [];
  for (const l of datos.split('\n')) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\d+)\s+([\d:.]+)\s+(\w{3} \w{3} +\d+ [\d:]+ \d{4})\s*(.*)$/);
    if (!m) continue;
    const pid = Number(m[1]), args = m[8].trim(), ruta = exe.get(pid) ?? args.split(' ')[0];
    // El ejecutable de Claude Code se llama como su versión: ~/.local/share/claude/versions/2.1.358
    const comm = /\/claude\/versions\/\d[^/]*$/.test(ruta) ? 'claude' : ruta.split('/').pop() || ruta;
    out.push({ pid, ppid: Number(m[2]), uid: Number(m[3]), estado: m[4][0], rss: Number(m[5]) * 1024, cpu: segundos(m[6]), desde: Date.parse(m[7]), comm, args });
  }
  return out;
}

export async function procesosMac(): Promise<ProcMac[]> {
  const [a, b] = await Promise.all([sh('/bin/ps', ['-axww', '-o', 'pid=,comm='], OPC), sh('/bin/ps', ['-axww', '-o', 'pid=,ppid=,uid=,stat=,rss=,time=,lstart=,args='], OPC)]);
  return leerPs(a.stdout, b.stdout);
}

/** La memoria con los nombres de /proc/meminfo, en bytes. Usado = programas + reservada por el sistema + comprimida, como el Monitor de Actividad. */
export function leerMemoria(total: number, vmStat: string, swap: string): Record<string, number> {
  const pagina = Number(vmStat.match(/page size of (\d+)/)?.[1] || 16384);
  const p = (k: string) => Number(vmStat.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] || 0) * pagina;
  const programas = Math.max(0, p('Anonymous pages') - p('Pages purgeable'));
  const usado = programas + p('Pages wired down') + p('Pages occupied by compressor');
  const libre = p('Pages free'), disponible = Math.max(0, total - usado);
  const sw = (k: string) => Number(swap.match(new RegExp(`${k} = ([\\d.]+)M`))?.[1] || 0) * 2 ** 20;
  return { MemTotal: total, MemFree: Math.min(libre, disponible), MemAvailable: disponible, AnonPages: programas, Cached: Math.max(0, disponible - libre), SwapTotal: sw('total'), SwapFree: sw('free') };
}
const leer = (cmd: string, ...args: string[]) => { try { return execFileSync(cmd, args, { ...OPC, timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
export const memoriaMac = () => leerMemoria(os.totalmem(), leer('/usr/bin/vm_stat'), leer('/usr/sbin/sysctl', '-n', 'vm.swapusage'));

/** macOS llena la memoria a propósito y comprime, así que un porcentaje alto es normal. Lo que avisa es su propio nivel: 1, 2 o 4. */
export const nivelPresion = (n: number): Nivel => (n >= 4 ? 'parada' : n >= 2 ? 'freno' : 'libre');
export const presionMac = () => nivelPresion(parseInt(leer('/usr/sbin/sysctl', '-n', 'kern.memorystatus_vm_pressure_level'), 10));

export function leerLsofCwd(t: string) {
  const out = new Map<number, string>(); let pid = 0;
  for (const l of t.split('\n')) { if (l[0] === 'p') pid = Number(l.slice(1)); else if (l[0] === 'n') out.set(pid, l.slice(1)); }
  return out;
}
/** La carpeta de trabajo de cada proceso. lsof sale con error si uno ya ha acabado, pero da los demás. */
export async function carpetasMac(pids: number[]): Promise<Map<number, string>> {
  if (!pids.length) return new Map();
  return leerLsofCwd(await lsof('-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn'));
}
const lsof = (...args: string[]) => sh('/usr/sbin/lsof', args, OPC).then((r) => r.stdout, (e) => String(e.stdout || ''));

export function leerLsofPuertos(t: string) {
  const out: { pid: number; proc: string; host: string; port: number }[] = []; let pid = 0, proc = '';
  for (const l of t.split('\n')) {
    if (l[0] === 'p') pid = Number(l.slice(1)); else if (l[0] === 'c') proc = l.slice(1);
    else if (l[0] === 'n') { const i = l.lastIndexOf(':'); out.push({ pid, proc, host: l.slice(1, i).replace(/^\[|\]$/g, ''), port: Number(l.slice(i + 1)) }); }
  }
  return out;
}
export const puertosMac = async () => leerLsofPuertos(await lsof('-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'));

/** El programa con el que node-pty abre terminales en un Mac. En el paquete de npm viene sin permiso de ejecución. */
export const AYUDANTE_PTY = path.resolve(import.meta.dirname, '..', 'node_modules', 'node-pty', 'prebuilds', `darwin-${process.arch}`, 'spawn-helper');
/** Al arrancar, no al instalar: así también vale después de cada actualización. */
export function prepararTerminal() {
  if (MAC) try { fs.chmodSync(AYUDANTE_PTY, 0o755); } catch { /* compilado aquí: ya lo tiene */ }
}
