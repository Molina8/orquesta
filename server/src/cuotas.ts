// Consulta y caché de cuotas de suscripción para agentes externos (por ahora Antigravity via `agy usage --json`).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './config.ts';
import { agentBin, hasAgentBin } from './agentes.ts';

export type CuotaAgente = { h5?: number; d7?: number; r5?: number; r7?: number; at: number };
export type CuotasMap = { antigravity?: CuotaAgente };

const CACHE_FILE = path.join(DATA, 'cache', 'cuotas.json');
const MIN_GAP_MS = 30_000;
const PERIOD_MS = 5 * 60_000;

let cache: CuotasMap = {};
let lastTry = 0;
let inFlight: Promise<CuotaAgente | null> | null = null;
let timer: NodeJS.Timeout | null = null;
let listeners: ((c: CuotasMap) => void)[] = [];

try {
  const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  if (raw && typeof raw === 'object') cache = raw;
} catch { /* sin caché previa */ }

function guardarCache() {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache), { mode: 0o600 });
  } catch { /* mejor esfuerzo */ }
}

/** Interpreta la salida de `agy usage --json` en porcentajes usados (0..100) y horas de reinicio. */
export function parseAgyUsage(raw: string, now = Date.now()): CuotaAgente | null {
  let d: any;
  try { d = JSON.parse(raw); } catch { return null; }
  if (d?.status !== 'SUCCESS') return null;
  const groups: any[] = d?.command?.data?.groups;
  if (!Array.isArray(groups) || !groups.length) return null;
  const group = groups.find((g) => /gemini/i.test(String(g?.name || ''))) || groups[0];
  const buckets: any[] = Array.isArray(group?.buckets) ? group.buckets : [];
  let h5: number | undefined, d7: number | undefined, r5: number | undefined, r7: number | undefined;
  for (const b of buckets) {
    const frac = Number(b?.remaining_fraction);
    if (!Number.isFinite(frac)) continue;
    const used = Math.max(0, Math.min(100, Math.round((1 - frac) * 1000) / 10));
    const reset = b?.reset_time ? Date.parse(String(b.reset_time)) : NaN;
    const r = Number.isFinite(reset) ? reset : undefined;
    const tag = `${b?.window || ''} ${b?.id || ''} ${b?.name || ''}`.toLowerCase();
    if (/5.?h|five.?hour/.test(tag)) { h5 = used; r5 = r; }
    else if (/week|7.?d|seman/.test(tag)) { d7 = used; r7 = r; }
  }
  if (h5 === undefined && d7 === undefined) return null;
  return { ...(h5 !== undefined ? { h5, r5 } : {}), ...(d7 !== undefined ? { d7, r7 } : {}), at: now };
}

export function cuotasSnapshot(): CuotasMap {
  return cache.antigravity ? { antigravity: { ...cache.antigravity } } : {};
}

export function onCuotas(fn: (c: CuotasMap) => void) {
  listeners.push(fn);
}

/** Consulta `agy usage --json` en segundo plano sin lanzar procesos solapados. */
export function refrescarCuotaAntigravity(force = false): Promise<CuotaAgente | null> {
  if (!hasAgentBin('antigravity')) return Promise.resolve(null);
  const now = Date.now();
  if (!force && now - lastTry < MIN_GAP_MS) return Promise.resolve(cache.antigravity ?? null);
  if (inFlight) return inFlight;
  lastTry = now;
  inFlight = new Promise<CuotaAgente | null>((resolve) => {
    execFile(agentBin('antigravity'), ['usage', '--json'], { timeout: 15_000 }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const c = parseAgyUsage(stdout);
      if (!c) return resolve(null);
      cache = { ...cache, antigravity: c };
      guardarCache();
      const snap = cuotasSnapshot();
      for (const fn of listeners) fn(snap);
      resolve(c);
    });
  }).finally(() => { inFlight = null; });
  return inFlight;
}

/** Arranca el refresco periódico si hay sesiones de Antigravity o si `agy` ya dio lecturas antes. */
export function iniciarCuotas(haySesionesAgy: () => boolean) {
  if (timer) return;
  if (hasAgentBin('antigravity') && (haySesionesAgy() || cache.antigravity)) {
    setTimeout(() => { refrescarCuotaAntigravity(true).catch(() => {}); }, 2500).unref();
  }
  timer = setInterval(() => {
    if (hasAgentBin('antigravity') && (haySesionesAgy() || cache.antigravity)) {
      refrescarCuotaAntigravity().catch(() => {});
    }
  }, PERIOD_MS);
  timer.unref();
}
