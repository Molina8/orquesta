// El grupo de control (cgroup v2) de cada sesión: systemd-run la abre en su propio «orq-<id>-<hora>.scope».
// Desde ahí se puede congelar la sesión entera (Claude y todo lo que ha lanzado), pedirle que devuelva memoria y leer cuánto usa.
import fs from 'node:fs';
import { MAC } from './mac.ts';

const RAIZ = '/sys/fs/cgroup';
const SCOPE = /\/orq-([0-9a-f]{8})-\d+\.scope$/;

/** id corto de sesión (8 letras) → carpeta de su grupo, buscando los procesos vivos que están en uno. */
export function scopes(): Map<string, string> {
  const out = new Map<string, string>();
  if (MAC) return out; // no hay grupos de control
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    let cg = '';
    try { cg = fs.readFileSync(`/proc/${d}/cgroup`, 'utf8').trim(); } catch { continue; }
    const linea = cg.split('\n').find((l) => l.startsWith('0::'));
    const m = linea?.slice(3).match(SCOPE);
    if (m && !out.has(m[1])) out.set(m[1], RAIZ + linea!.slice(3));
  }
  return out;
}

const leer = (dir: string, f: string) => { try { return fs.readFileSync(`${dir}/${f}`, 'utf8').trim(); } catch { return ''; } };

export function estadoScope(dir: string) {
  return {
    ram: Number(leer(dir, 'memory.current')) || 0,
    swap: Number(leer(dir, 'memory.swap.current')) || 0,
    congelado: leer(dir, 'cgroup.freeze') === '1',
  };
}

/** Congela (o suelta) todo el grupo. Lo congelado no gasta CPU y el sistema puede pasar su memoria al swap. */
export function congelarScope(dir: string, on: boolean) { fs.writeFileSync(`${dir}/cgroup.freeze`, on ? '1' : '0'); }

/** Pide al núcleo que saque hasta `bytes` de memoria del grupo (al swap o soltando caché). Si no puede más, no pasa nada. */
export function recortarScope(dir: string, bytes: number) {
  if (bytes < 16 * 2 ** 20) return;
  try { fs.writeFileSync(`${dir}/memory.reclaim`, String(Math.floor(bytes))); } catch { /* EAGAIN: no ha podido recortar tanto */ }
}

/** Descongela la sesión con ese id, esté donde esté (por ejemplo, al escribirle). */
export function descongelarId(id: string) {
  const dir = scopes().get(id.slice(0, 8));
  if (dir) try { congelarScope(dir, false); } catch { /* el grupo ya no existe */ }
}
