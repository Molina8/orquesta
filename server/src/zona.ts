// Zona horaria del usuario. El servidor suele ir en UTC, pero «a las 9:00» es la hora de quien usa la app:
// la web dice la suya al conectarse y aquí se aplica a todo el proceso (rutinas, tareas programadas y parte de la mañana).
import { CFG, saveCfg } from './config.ts';

export const zona = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
// Node recalcula las fechas en cuanto cambia TZ; no hace falta reiniciar.
if (CFG.zona) process.env.TZ = CFG.zona;

/** Aplica y recuerda la zona de un dispositivo. UTC se ignora: es la de los navegadores automáticos de los propios agentes. */
export function ponerZona(z: unknown): boolean {
  if (typeof z !== 'string' || !z.includes('/') || /^Etc\//.test(z) || z === CFG.zona) return false;
  try { new Intl.DateTimeFormat('es-ES', { timeZone: z }); } catch { return false; }
  process.env.TZ = z;
  saveCfg({ zona: z });
  return true;
}
