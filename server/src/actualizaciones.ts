// Actualizaciones: compara la versión instalada con las releases publicadas en GitHub.
// Se comprueba al arrancar, cada hora y cuando lo pides. Nunca se instala sola: solo cuando pulsas «Actualizar ahora».
// Las releases de Orquesta van con etiqueta v1.2.3; las del instalador de escritorio (escritorio-v*) se ignoran.
import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { CFG, DATA, ROOT } from './config.ts';
import { MAC } from './mac.ts';

export const REPO = process.env.ORQ_REPO || CFG.repo || 'Molina8/orquesta';
export const VERSION: string = JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'package.json'), 'utf8')).version;

export type Update = {
  current: string; repo: string; checkedAt: number;
  latest?: string; newer?: boolean; name?: string; url?: string; notes?: string; publishedAt?: string; error?: string;
};

let last: Update = { current: VERSION, repo: REPO, checkedAt: 0 };
let running: Promise<Update> | null = null;

const parse = (v: string) => v.replace(/^v/, '').split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
export function isNewer(a: string, b: string) {
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

async function fetchLatest(): Promise<Update> {
  const base: Update = { current: VERSION, repo: REPO, checkedAt: Date.now() };
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'orquesta-update-check' },
      signal: AbortSignal.timeout(10e3),
    });
    if (r.status === 404) return { ...base, error: 'No se encuentra el repositorio (¿es privado?)' };
    if (r.status === 403 || r.status === 429) return { ...base, error: 'GitHub limita las consultas; prueba más tarde' };
    if (!r.ok) return { ...base, error: `GitHub respondió ${r.status}` };
    const list: any[] = await r.json();
    const rel = list.filter((x) => !x.draft && !x.prerelease && /^v\d+\.\d+\.\d+$/.test(x.tag_name))
      .sort((a, b) => (isNewer(a.tag_name, b.tag_name) ? -1 : isNewer(b.tag_name, a.tag_name) ? 1 : 0))[0];
    if (!rel) return { ...base, error: 'Aún no hay ninguna release publicada' };
    const latest = rel.tag_name.replace(/^v/, '');
    return { ...base, latest, newer: isNewer(latest, VERSION), name: rel.name || rel.tag_name, url: rel.html_url, notes: String(rel.body || '').trim().slice(0, 20000), publishedAt: rel.published_at };
  } catch (e: any) {
    return { ...base, error: e.name === 'TimeoutError' ? 'GitHub no responde' : `Sin conexión con GitHub (${e.message})` };
  }
}

/** Cada cuánto se pregunta a GitHub. Las versiones salen solas al fusionar una PR, así que el aviso no debe tardar;
 *  una consulta por hora queda muy lejos del límite de GitHub sin sesión (60 por hora). */
export const CADA = 3600e3;

/** Última comprobación; si es vieja (o `force`), vuelve a preguntar a GitHub. */
export function checkUpdates(force = false): Promise<Update> {
  if (!force && Date.now() - last.checkedAt < CADA) return Promise.resolve(last);
  running ??= fetchLatest().then((u) => { last = u; return u; }).finally(() => { running = null; });
  return running;
}
export const lastUpdate = () => last;

/** Comprueba al arrancar y cada hora; avisa (una vez por versión) si hay una nueva. */
export function startUpdateChecks(onNew: (u: Update) => void) {
  let told = '';
  const run = () => checkUpdates(true).then((u) => { if (u.newer && u.latest !== told) { told = u.latest!; onNew(u); } }).catch(() => {});
  setTimeout(run, 15e3);
  setInterval(run, CADA).unref();
}

// ---------- actualizar desde la app ----------
/** El nombre del motor en launchd; el mismo que pone scripts/instalar.sh. */
export const LAUNCHD = 'app.orquesta.motor';
const LOCKS = ['server/package-lock.json', 'web/package-lock.json'];
const q = (x: string) => `'${x.replace(/'/g, `'\\''`)}'`;
/** Órdenes para actualizar la instalación de `dir`. Solo si está en main y sin cambios sin guardar (para no pisar nada). */
export function planActualizacion(dir = ROOT, mac = MAC): string {
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') throw new Error('La instalación no está en la rama main: actualízala a mano');
  // Los package-lock.json los reescribe npm al instalar: no cuentan como cambios tuyos y se reponen antes de traer la versión.
  if (git('status', '--porcelain', '--untracked-files=no', '--', '.', ...LOCKS.map((f) => `:!${f}`))) throw new Error('La instalación tiene cambios sin guardar: actualízala a mano para no perderlos');
  const d = q(dir);
  return `set -e; git -C ${d} checkout -- ${LOCKS.join(' ')}; git -C ${d} pull --ff-only; cd ${d}/server && npm install; cd ${d}/web && npm install && npm run build; ${mac ? `launchctl kickstart -k gui/$(id -u)/${LAUNCHD}` : 'systemctl --user restart orquesta'}`;
}

let lanzada = 0;
/** Lanza la actualización fuera del servicio (systemd-run), porque al final reinicia Orquesta. Deja el registro en ~/.orquesta. */
export function actualizarAhora(): { log: string } {
  if (Date.now() - lanzada < 10 * 60e3) throw new Error('Ya se está actualizando');
  const plan = planActualizacion();
  const log = path.join(DATA, 'actualizacion.log');
  const orden = `{ ${plan}; } > ${q(log)} 2>&1`;
  // En un Mac basta con que vaya en su propio grupo de procesos: launchd no lo cierra al reiniciar el motor.
  const p = MAC ? spawn('/bin/bash', ['-c', orden], { stdio: 'ignore', detached: true }) : spawn('systemd-run', ['--user', '--collect', '--quiet', '--unit', `orquesta-actualizar-${Date.now()}`, 'bash', '-lc', orden], { stdio: 'ignore', detached: true });
  p.unref();
  lanzada = Date.now();
  return { log };
}
