// Árbol de sesiones de cada proyecto (barra lateral), sin tocar el DOM: se prueba sin navegador.
import type { Session } from './store';

/**
 * Raíces de un proyecto y, colgando de cada sesión, sus hijas. Una hija cuelga de su directora solo si las dos se ven en
 * el mismo proyecto; si no (la directora es el chat de una batuta, que vive en el modo bot, o la lanzó en otro proyecto),
 * sale suelta en el proyecto donde trabaja.
 */
export function arbolSesiones(sorted: Session[]) {
  const porId = new Map(sorted.map((s) => [s.id, s]));
  const cuelga = (s: Session) => !!s.parentId && porId.get(s.parentId)?.projectId === s.projectId;
  return {
    roots: (pid: string) => sorted.filter((s) => s.projectId === pid && !cuelga(s)),
    kids: (sid: string) => sorted.filter((s) => s.parentId === sid && cuelga(s)),
  };
}
