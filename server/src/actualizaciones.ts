// Actualizaciones: compara la versión instalada con las releases publicadas en GitHub.
// Solo se mira (no se instala nada solo): se comprueba al arrancar, cada 12 horas y cuando lo pides.
// Las releases de Orquesta van con etiqueta v1.2.3; las del instalador de escritorio (escritorio-v*) se ignoran.
import fs from 'node:fs';
import path from 'node:path';
import { CFG, ROOT } from './config.ts';

export const REPO = process.env.ORQ_REPO || (CFG as any).repo || 'Molina8/orquesta';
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
    return { ...base, latest, newer: isNewer(latest, VERSION), name: rel.name || rel.tag_name, url: rel.html_url, notes: String(rel.body || '').trim().slice(0, 4000), publishedAt: rel.published_at };
  } catch (e: any) {
    return { ...base, error: e.name === 'TimeoutError' ? 'GitHub no responde' : `Sin conexión con GitHub (${e.message})` };
  }
}

/** Última comprobación; si es vieja (o `force`), vuelve a preguntar a GitHub. */
export function checkUpdates(force = false): Promise<Update> {
  if (!force && Date.now() - last.checkedAt < 6 * 3600e3) return Promise.resolve(last);
  running ??= fetchLatest().then((u) => { last = u; return u; }).finally(() => { running = null; });
  return running;
}
export const lastUpdate = () => last;

/** Comprueba al arrancar y cada 12 h; avisa (una vez por versión) si hay una nueva. */
export function startUpdateChecks(onNew: (u: Update) => void) {
  let told = '';
  const run = () => checkUpdates(true).then((u) => { if (u.newer && u.latest !== told) { told = u.latest!; onNew(u); } }).catch(() => {});
  setTimeout(run, 15e3);
  setInterval(run, 12 * 3600e3).unref();
}
