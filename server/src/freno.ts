// Reglas del vigilante de memoria y del historial del monitor, sin efectos: así se pueden probar solas.
import fs from 'node:fs';

export type Point = { at: number; cpu: number; ram: number; load: number; claude: number };

/** Nivel de la RAM:
 * - libre: todo normal.
 * - freno (desde frenoRam, 80 % de serie): las sesiones nuevas se crean en pausa.
 * - parada (desde paradaRam, 93 % de serie): se para lo que está en curso menos una sesión.
 * Para soltar un nivel hay que bajar 5 puntos de su umbral: así no va y viene con cada lectura. */
export type Nivel = 'libre' | 'freno' | 'parada';
export function nivelRam(ram: number, actual: Nivel, l: { frenoRam: number; paradaRam: number }): Nivel {
  if (ram >= l.paradaRam || (actual === 'parada' && ram >= l.paradaRam - 5)) return 'parada';
  if (ram >= l.frenoRam || (actual !== 'libre' && ram >= l.frenoRam - 5)) return 'freno';
  return 'libre';
}

/** La sesión que sigue trabajando en una parada: de las que están en curso, una tuya (no hija) y la que miraste la última. */
export function aSalvar(ss: { id: string; parentId: string | null; status: string; seenAt: number | null }[]): string | null {
  const enCurso = ss.filter((s) => s.status === 'working' || s.status === 'needs_you');
  enCurso.sort((a, b) => Number(!!a.parentId) - Number(!!b.parentId) || (b.seenAt || 0) - (a.seenAt || 0));
  return enCurso[0]?.id ?? null;
}

// ---------- historial ----------
export const RANGOS = { '30m': 30 * 60e3, '2h': 2 * 3600e3, '6h': 6 * 3600e3, '12h': 12 * 3600e3, '24h': 24 * 3600e3 };
export type Rango = keyof typeof RANGOS;
export const esRango = (r: unknown): r is Rango => typeof r === 'string' && r in RANGOS;

/** Los puntos de un rango: media hora con el detalle de cada 3 s; el resto, con la media por minuto.
 * Lo fino solo existe desde que arrancó el servidor, así que lo de antes se completa con la media guardada. */
export function puntosDe(rango: Rango, short: Point[], long: Point[], now = Date.now()): Point[] {
  const desde = now - RANGOS[rango];
  const fino = rango === '30m' ? short.filter((p) => p.at >= desde) : [];
  const corte = fino[0]?.at ?? Infinity;
  const out = long.filter((p) => p.at >= desde && p.at < corte);
  if (fino.length) return out.concat(fino);
  // La media por minuto va hasta un minuto atrás: el último dato fino la lleva hasta ahora.
  const ultimo = short.at(-1);
  if (ultimo && ultimo.at >= desde && (!out.length || ultimo.at > out.at(-1)!.at)) out.push(ultimo);
  return out;
}

/** Lee el historial guardado, sin lo de hace más de 24 h. Si falta o está roto, empieza de cero. */
export function cargarHistorial(file: string, now = Date.now()): Point[] {
  try {
    const pts = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(pts)) return [];
    return pts.filter((p) => p && typeof p.at === 'number' && p.at >= now - RANGOS['24h'] && p.at <= now);
  } catch { return []; }
}

/** Guarda el historial de golpe (archivo temporal y renombrar): un corte a medias no deja un archivo roto. */
export function guardarHistorial(file: string, pts: Point[]) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(pts), { mode: 0o600 });
  fs.renameSync(tmp, file);
}
