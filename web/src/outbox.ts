// Mensajes que acabas de enviar y aún no han salido en el chat ("Enviando…").
// Regla sencilla: cada mensaje tuyo NUEVO que aparece en el chat retira al provisional más antiguo de esa sesión.
// No se compara el texto: el agente lo puede guardar distinto (etiquetas de pegado, espacios, adjuntos).
import type { SendHow } from './store';

export type Pendiente = {
  key: string; sessionId: string; text: string; images: string[]; at: number; queued: boolean; how?: SendHow;
  /** Cuántos mensajes tuyos tenía el chat al enviar; null si aún no se había cargado. */
  base: number | null;
};
type Msg = { id: string; kind: string; ts: number; text?: string };

/** Devuelve la bandeja sin los provisionales que ya tienen su mensaje real. `usados` recuerda qué mensajes ya retiraron uno. */
export function asentar<T extends Pendiente>(outbox: T[], sessionId: string, items: Msg[], usados: Set<string>): T[] {
  const mios = items.filter((i) => i.kind === 'user');
  const quitar = new Set<T>();
  for (const o of outbox) {
    if (o.sessionId !== sessionId) continue;
    const nuevos = o.base === null ? mios.filter((m) => m.ts >= o.at - 5000) : mios.slice(o.base);
    const m = nuevos.find((x) => !usados.has(x.id));
    if (!m) break; // los siguientes son más recientes: tampoco tienen el suyo todavía
    usados.add(m.id); quitar.add(o);
  }
  return quitar.size ? outbox.filter((o) => !quitar.has(o)) : outbox;
}
