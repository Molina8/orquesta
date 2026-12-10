// Instrucciones que Orquesta añade al prompt de sistema de cada sesión.
import fs from 'node:fs';
import { CONVENTIONS, DIRECTORA, REPARTO } from './config.ts';

export type Textos = { convenciones: string; reparto: string; directora: string };
export type Rama = { branch: string; base: string; root: string; dir: string };

const leer = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
export const leerTextos = (): Textos => ({ convenciones: leer(CONVENTIONS), reparto: leer(REPARTO), directora: leer(DIRECTORA) });

/**
 * Convenciones para todas. Las sesiones raíz saben que pueden repartir si el encargo lo pide (no hay que elegirlo al crearlas);
 * la directora explícita (recetas) recibe el papel completo; las hijas no reparten y saben quién las creó.
 */
export function componerInstrucciones(o: { role: string | null; padre: string | null; rama: Rama | null; batuta?: string | null }, t: Textos = leerTextos()) {
  const parts = [t.convenciones];
  if (o.role === 'directora') parts.push(t.directora);
  else if (!o.padre) parts.push(t.reparto);
  if (o.padre) parts.push(`# Eres una sesión hija\n\nTe ha creado la sesión «${o.padre}» para una tarea concreta. Céntrate en ella y no amplíes el alcance. Tu último mensaje llega a la directora tal cual: termina con un **Resumen:** claro de lo que has hecho, dónde y lo que queda.`);
  const r = o.rama;
  if (r) parts.push(`# Trabajas en una rama propia\n\nEsta sesión tiene su propia copia del proyecto: la rama \`${r.branch}\` en \`${r.dir}\`, que sale de \`${r.base}\` (carpeta principal: \`${r.root}\`). Trabaja y haz commit solo aquí; no toques la carpeta principal salvo que el usuario te pida llevar la rama a \`${r.base}\`. Las dependencias (node_modules, entornos virtuales…) no se copian: si hacen falta para probar, instálalas aquí. Los archivos .env sí se han copiado.`);
  if (o.batuta) parts.push(o.batuta);
  return parts.filter(Boolean).join('\n\n');
}
