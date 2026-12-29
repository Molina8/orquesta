// Instrucciones que Orquesta añade al prompt de sistema de cada sesión.
import fs from 'node:fs';
import { CONVENTIONS, DIRECTORA, REPARTO } from './config.ts';

export type Textos = { convenciones: string; reparto: string; directora: string };
export type Rama = { branch: string; base: string; root: string; dir: string };

const leer = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
export const leerTextos = (): Textos => ({ convenciones: leer(CONVENTIONS), reparto: leer(REPARTO), directora: leer(DIRECTORA) });

/**
 * Convenciones para todas. Las sesiones raíz saben que pueden repartir si el encargo lo pide (no hay que elegirlo al crearlas);
 * la directora explícita (recetas) recibe el papel completo; las hijas no reparten y saben quién las creó; el chat de una batuta
 * delega el código (lo dice su propio texto) en lugar del «por defecto, hazlo tú».
 */
export type Mudada = { de: string; a: string; at: number; antes: { cwd: string; casa: string; so: string }; cwd: string; casa: string; so: string };
const SISTEMA: Record<string, string> = { darwin: 'macOS', linux: 'Linux' };
export function componerInstrucciones(o: { role: string | null; padre: string | null; rama: Rama | null; batuta?: string | null; /** Chat de una batuta: su texto ya dice que el código se delega. */ delega?: boolean; mudanza?: Mudada | null }, t: Textos = leerTextos()) {
  const parts = [t.convenciones];
  if (o.role === 'directora') parts.push(t.directora);
  else if (!o.padre && !o.delega) parts.push(t.reparto);
  if (o.padre) parts.push(`# Eres una sesión hija\n\nTe ha creado la sesión «${o.padre}» para una tarea concreta. Céntrate en ella y no amplíes el alcance. Tu último mensaje llega a la directora tal cual: termina con un **Resumen:** claro de lo que has hecho, dónde y lo que queda.`);
  const r = o.rama;
  if (r) parts.push(`# Trabajas en una rama propia, con pull request

Esta sesión tiene su propia copia del proyecto: la rama \`${r.branch}\` en \`${r.dir}\`, que sale de \`${r.base}\` (carpeta principal: \`${r.root}\`). Trabaja y haz commit solo aquí; no toques la carpeta principal: otras sesiones trabajan en ella.

- Cuando el trabajo esté listo, sube la rama (\`git push -u origin ${r.branch}\`) y abre una pull request contra \`${r.base}\` con \`gh pr create\`, con un título y una descripción claros en español, sin firmas de herramientas («Generated with…»). Dale el enlace al usuario.
- Ponle la etiqueta de versión con \`--label\`: al fusionarla se publica sola una versión nueva según esa etiqueta. Usa \`patch\` si solo arregla algo, \`minor\` si añade algo nuevo (es lo que se publica sin etiqueta), \`major\` si rompe algo de lo que había, o \`sin versión\` si no cambia nada que llegue a quien usa el proyecto (documentación interna, tests…). Si el repositorio no tiene esas etiquetas, ábrela sin etiqueta.
- **No la fusiones** hasta que el usuario lo haya validado. Si te pide cambios, haz más commits en la misma rama y súbelos: la pull request se actualiza sola.
- Cuando el usuario la valide, fusiónala con \`gh pr merge --merge\` (sin \`--delete-branch\`: tu carpeta sigue usando la rama; Orquesta la borra después) y actualiza \`${r.base}\` en la carpeta principal solo si se puede sin tocar cambios ajenos (\`git -C ${r.root} pull --ff-only\`).
- Si el repositorio no tiene remoto en GitHub, en lugar de la pull request explícale al usuario los commits y fusiona en local solo cuando lo valide.

Las dependencias (node_modules, entornos virtuales…) no se copian: si hacen falta para probar, instálalas aquí. Los archivos .env sí se han copiado.`);
  const m = o.mudanza;
  if (m) parts.push(`# Esta conversación se ha movido de máquina

Empezó en otra máquina y desde el ${new Date(m.at).toISOString().slice(0, 10)} trabaja en «${m.a}» (${SISTEMA[m.so] || m.so}); antes estaba en «${m.de}» (${SISTEMA[m.antes.so] || m.antes.so}). Lo dicho antes en la conversación pasó allí: comprueba cómo están las cosas aquí antes de darlo por bueno.

- Tu carpeta es \`${m.cwd}\`. Las rutas de antes ya no valen: \`${m.antes.cwd}\` es ahora esa, y lo que estaba en \`${m.antes.casa}\` puede no existir en \`${m.casa}\`.
- Los archivos del proyecto y sus \`.env\` han venido contigo. Las dependencias (node_modules, entornos virtuales…) no: instálalas si te hacen falta.
- Los programas y servidores que arrancaste allí no están en marcha aquí, y las herramientas instaladas pueden ser otras. Si antes algo no estaba (un navegador, por ejemplo), vuelve a mirarlo.`);
  if (o.batuta) parts.push(o.batuta);
  return parts.filter(Boolean).join('\n\n');
}
