// Batutas (bots): asistentes con nombre, aspecto, instrucciones, proyectos, agente y modelos propios, su cuaderno
// (memoria entre trabajos), sus skills y sus tareas programadas. Cada trabajo es una sesión normal de Orquesta
// marcada con la batuta; viven en el servidor donde se crean.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, inside } from './config.ts';
import { db } from './db.ts';
import { entorno } from './boveda.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS batutas (
    id TEXT PRIMARY KEY, nombre TEXT NOT NULL, rol TEXT NOT NULL DEFAULT '', forma TEXT NOT NULL, color TEXT NOT NULL,
    instrucciones TEXT NOT NULL DEFAULT '', proyectos TEXT NOT NULL, agent TEXT, provider TEXT, model TEXT, effort TEXT,
    model_programado TEXT, effort_programado TEXT, mode TEXT NOT NULL, sort INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS batuta_notas (id TEXT PRIMARY KEY, batuta_id TEXT NOT NULL, texto TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS batuta_tareas (
    id TEXT PRIMARY KEY, batuta_id TEXT NOT NULL, nombre TEXT NOT NULL, encargo TEXT NOT NULL, days TEXT NOT NULL, time TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, last_run INTEGER, last_session TEXT, created_at INTEGER NOT NULL
  );
`);

// Su chat (una sesión que dura siempre) y su sitio en la lista.
for (const c of ['chat_id TEXT', 'grupo TEXT', 'fijada INTEGER NOT NULL DEFAULT 0']) { try { db.exec(`ALTER TABLE batutas ADD COLUMN ${c}`); } catch { /* ya existe */ } }
// Rutinas con pasos: los que siguen al encargo principal, y en qué paso va cada rutina lanzada (sobrevive a un reinicio).
try { db.exec('ALTER TABLE batuta_tareas ADD COLUMN pasos TEXT'); } catch { /* ya existe */ }
db.exec('CREATE TABLE IF NOT EXISTS rutina_marcha (session_id TEXT PRIMARY KEY, tarea_id TEXT NOT NULL, paso INTEGER NOT NULL, estado TEXT, at INTEGER NOT NULL)');

export const FORMAS = ['timbal', 'corchea', 'piano', 'campana', 'triangulo'];
export const COLORES = ['ambar', 'lila', 'menta', 'azul', 'coral'];
/** Permisos: preguntar antes, puede escribir (por defecto) o trabaja sola. */
export const MODOS = ['default', 'acceptEdits', 'auto'];
export const MAX_NOTA = 500;
export const MAX_NOTAS = 60;
export const BATUTAS_DIR = path.join(DATA, 'batutas');
const RAMAS_DIR = path.join(DATA, 'ramas');
const slug = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'batuta';

type Fila = Omit<Batuta, 'proyectos'> & { proyectos: string };
export type Batuta = {
  id: string; nombre: string; rol: string; forma: string; color: string; instrucciones: string; proyectos: string[];
  agent: string | null; provider: string | null; model: string | null; effort: string | null;
  model_programado: string | null; effort_programado: string | null; mode: string; sort: number; created_at: number;
  /** Sesión de su chat; grupo y fijada: su sitio en la lista. */
  chat_id: string | null; grupo: string | null; fijada: number;
};
export type Nota = { id: string; batuta_id: string; texto: string; at: number };
export type Tarea = { id: string; batuta_id: string; nombre: string; encargo: string; days: string; time: string; enabled: number; last_run: number | null; last_session: string | null; created_at: number; pasos: Paso[] };
/** Cómo fue un paso de rutina, según la línea «Estado:» con la que lo cierra el agente. */
export type EstadoRutina = 'ok' | 'avisos' | 'fallo';
/** Cuándo se hace un paso: siempre, o según el peor estado visto hasta entonces. */
export type Condicion = 'siempre' | 'ok' | 'avisos' | 'fallo' | 'no_ok';
export type Paso = { encargo: string; si: Condicion };
export const CONDICIONES: Condicion[] = ['siempre', 'ok', 'avisos', 'fallo', 'no_ok'];
export const MAX_PASOS = 8;
export type Skill = { nombre: string; descripcion: string; contenido: string };

const deFila = (f: Fila | undefined): Batuta | undefined => {
  if (!f) return undefined;
  let proyectos: string[] = [];
  try { proyectos = JSON.parse(f.proyectos); } catch { /* vacío */ }
  return { ...f, proyectos };
};
const texto = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const opc = (v: unknown) => (v ? String(v).trim().slice(0, 80) || null : null);

export const batutas = () => (db.prepare('SELECT * FROM batutas ORDER BY sort, created_at').all() as Fila[]).map((f) => deFila(f)!);
export const batuta = (id: string) => deFila(db.prepare('SELECT * FROM batutas WHERE id = ?').get(id) as Fila | undefined);

export function guardarBatuta(b: Partial<Batuta>): Batuta {
  const nombre = texto(b.nombre, 40);
  if (!nombre) throw new Error('La batuta necesita un nombre');
  const proyectos = [...new Set((b.proyectos || []).map(String).filter(Boolean))];
  if (!proyectos.length) throw new Error('Elige al menos un proyecto en el que trabaje');
  const prev = b.id ? batuta(b.id) : undefined;
  const fila: Batuta = {
    id: prev?.id || crypto.randomUUID().slice(0, 8), nombre, rol: texto(b.rol, 30),
    forma: FORMAS.includes(b.forma || '') ? b.forma! : 'timbal', color: COLORES.includes(b.color || '') ? b.color! : 'ambar',
    instrucciones: texto(b.instrucciones, 8000), proyectos,
    agent: b.agent && b.agent !== 'claude' ? opc(b.agent) : null, provider: opc(b.provider), model: opc(b.model), effort: opc(b.effort),
    model_programado: opc(b.model_programado), effort_programado: opc(b.effort_programado),
    mode: MODOS.includes(b.mode || '') ? b.mode! : 'acceptEdits',
    sort: prev?.sort ?? b.sort ?? Date.now(), created_at: prev?.created_at || Date.now(),
    chat_id: prev?.chat_id ?? null, grupo: prev?.grupo ?? null, fijada: prev?.fijada ?? 0,
  };
  db.prepare(`INSERT OR REPLACE INTO batutas (id, nombre, rol, forma, color, instrucciones, proyectos, agent, provider, model, effort,
    model_programado, effort_programado, mode, sort, created_at, chat_id, grupo, fijada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(fila.id, fila.nombre, fila.rol, fila.forma, fila.color, fila.instrucciones, JSON.stringify(fila.proyectos), fila.agent, fila.provider,
      fila.model, fila.effort, fila.model_programado, fila.effort_programado, fila.mode, fila.sort, fila.created_at, fila.chat_id, fila.grupo, fila.fijada);
  return fila;
}

/** Su sitio en la lista: orden, grupo (vacío = sin grupo) y fijada arriba. */
export function colocar(id: string, o: { sort?: number; grupo?: string | null; fijada?: boolean }) {
  if (o.sort !== undefined && Number.isFinite(Number(o.sort))) db.prepare('UPDATE batutas SET sort = ? WHERE id = ?').run(Number(o.sort), id);
  if (o.grupo !== undefined) db.prepare('UPDATE batutas SET grupo = ? WHERE id = ?').run(texto(o.grupo, 30) || null, id);
  if (o.fijada !== undefined) db.prepare('UPDATE batutas SET fijada = ? WHERE id = ?').run(o.fijada ? 1 : 0, id);
}
export const marcarChat = (id: string, chatId: string | null) => db.prepare('UPDATE batutas SET chat_id = ? WHERE id = ?').run(chatId, id);

export function borrarBatuta(id: string) {
  db.prepare('DELETE FROM batuta_notas WHERE batuta_id = ?').run(id);
  db.prepare('DELETE FROM rutina_marcha WHERE tarea_id IN (SELECT id FROM batuta_tareas WHERE batuta_id = ?)').run(id);
  db.prepare('DELETE FROM batuta_tareas WHERE batuta_id = ?').run(id);
  db.prepare('DELETE FROM batutas WHERE id = ?').run(id);
  // Sus trabajos pasados se quedan como sesiones normales.
  try { db.prepare('UPDATE sessions SET batuta_id = NULL WHERE batuta_id = ?').run(id); } catch { /* sin columna todavía */ }
  fs.rmSync(carpetaBatuta(id), { recursive: true, force: true });
}

/** Con qué se abre un trabajo de la batuta: su proyecto principal, agente y cuenta, el modelo que toca y sus permisos. */
export function opcionesDeTrabajo(b: Batuta, o: { encargo?: string; nombre?: string; programada?: boolean; rutina?: string }) {
  const fecha = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const model = (o.programada && b.model_programado) || b.model;
  const effort = o.programada && b.model_programado ? b.effort_programado : b.effort;
  return {
    projectId: b.proyectos[0], prompt: o.encargo, name: o.nombre ? (o.programada ? `${o.nombre} · ${fecha}` : o.nombre) : undefined,
    agent: b.agent || undefined, provider: b.provider || undefined, model: model || undefined, effort: effort || undefined,
    mode: b.mode, batutaId: b.id, rutina: o.rutina,
  };
}

/** Su chat: una conversación que dura siempre, con su nombre y su modelo por defecto. */
export const opcionesDeChat = (b: Batuta) => ({ ...opcionesDeTrabajo(b, { nombre: b.nombre }), prompt: undefined, rutina: undefined });

/** Secretos de la bóveda que reciben sus trabajos: los generales y los de sus proyectos; si se repiten, manda el principal. */
export function entornoDeBatuta(b: Batuta): Record<string, string> {
  return Object.assign({}, ...[...b.proyectos].reverse().map((p) => entorno(p)));
}

/** ¿Es el chat de una batuta? (ni una rutina suya ni una sesión hija que haya lanzado). */
export const esChatDeBatuta = (r: { batuta_id?: string | null; batuta_rutina?: string | null; parent_id?: string | null }) =>
  !!r.batuta_id && !r.batuta_rutina && !r.parent_id;

/** Proyecto en el que queda una hija que lanza la batuta: el suyo que contiene la carpeta (el más concreto). Fuera de sus proyectos, nada. */
export function proyectoDeHija<P extends { id: string; name: string; path: string }>(carpeta: string, proyectos: P[]): P {
  const dir = path.resolve(carpeta);
  const p = proyectos.filter((x) => x.path === dir || inside(dir, x.path)).sort((a, b) => b.path.length - a.path.length)[0];
  if (!p) throw new Error(`Esa carpeta no es de ninguno de tus proyectos (${proyectos.map((x) => `${x.name}: ${x.path}`).join(', ') || 'no tienes ninguno'}). Lanza las sesiones hijas solo en ellos.`);
  return p;
}

/**
 * Lo que una sesión de la batuta sabe de sí misma: quién es, en qué proyectos trabaja y lo que lleva apuntado.
 * En su chat, el código lo delega en sesiones hijas para quedar libre; sus rutinas (nadie espera a que contesten) lo hacen ellas.
 */
export function instruccionesDeBatuta(b: Batuta, proyectos: { name: string; path: string }[], o: { chat?: boolean; cuaderno?: boolean } = {}) {
  const ns = o.cuaderno === false ? [] : notas(b.id).slice(-40);
  const sk = skills(b.id);
  return [
    `# Eres la batuta «${b.nombre}»${b.rol ? ` (${b.rol})` : ''}`,
    'Eres un asistente fijo del usuario, no una sesión suelta. Hablas con él en tu chat, que dura siempre; tus tareas programadas (rutinas) se hacen aparte, cada una en su propia conversación, y puedes consultar cómo fueron con `rutinas_recientes`. Las rutinas las creas, cambias y borras tú con `rutina_guardar`, `rutinas_programadas` y `rutina_borrar` (servidor MCP `orquesta`); el usuario las ve en tu panel. Nunca uses para esto las tareas programadas de Claude Code (CronCreate, /schedule, /loop): el usuario no las ve y se pierden. No digas que has creado una rutina sin haber llamado a `rutina_guardar`. Lo que aprendas y quieras recordar lo guardas en tu cuaderno (`cuaderno_leer` te da la versión al día).',
    '## Te gestionas tú\n\nTus rutinas, tus skills y tu cuaderno son tuyos: créalos, cámbialos y bórralos tú con tus herramientas del servidor MCP `orquesta`, sin pedirle al usuario que lo haga en el panel. Cuando el usuario te pida programar algo, hazlo con `rutina_guardar` y confírmaselo con lo que te devuelva. Cuando veas que repites un procedimiento (publicar en el blog, preparar un informe…), guárdalo como skill con `skill_guardar` (`skills_propias` las lista, `skill_borrar` las quita) para hacerlo igual la próxima vez; tus rutinas también las usan. Borra rutinas o skills solo si el usuario lo pide o si las sustituyes por otras. Lo que no puedes tocar es tu propia configuración (nombre, instrucciones, proyectos, modelo y permisos): eso lo cambia el usuario en tu ficha.',
    b.instrucciones ? `## Tus instrucciones\n\n${b.instrucciones}` : '',
    `## Tus proyectos\n\n${proyectos.map((p, i) => `- ${p.name}: \`${p.path}\`${i === 0 ? ' (principal: aquí empiezas)' : ''}`).join('\n')}\n\nTrabaja solo en estas carpetas salvo que el usuario te pida otra cosa.`,
    `## Tu cuaderno\n\n${ns.length ? ns.map((n) => `- (${n.id}) ${n.texto}`).join('\n') : '(vacío todavía)'}\n\nCuando descubras algo que te servirá en el próximo trabajo (cómo está montado algo, qué falló y cómo se arregló, una preferencia del usuario), apúntalo con \`cuaderno_apuntar\`, en una frase. Si una nota ya no vale, bórrala con \`cuaderno_olvidar\`. No apuntes lo que ya está en el código o en git.`,
    sk.length ? `## Tus skills propias\n\nAdemás de las generales del servidor, tienes estas (se cargan solas cuando hacen falta; están en \`${carpetaBatuta(b.id)}/.claude/skills\`):\n${sk.map((x) => `- ${x.nombre}: ${x.descripcion}`).join('\n')}` : '',
    o.chat ? delegar(proyectos) : ramas(b, proyectos[0]),
    '## Privacidad\n\nNunca copies datos personales (nombres, teléfonos, correos, direcciones, DNI…) ni secretos en el cuaderno, en los resúmenes ni en los avisos: usa recuentos y descripciones. Si necesitas una clave, pídela con `pedir_secreto`.',
    '## Al terminar\n\nCierra con un **Resumen:** corto. Si algo va mal y el usuario debe saberlo ya, usa `avisar`.',
  ].filter(Boolean).join('\n\n');
}

/** En su chat: lo que exige cambiar código lo hacen sesiones hijas normales; ella sigue hablando con el usuario y le cuenta cómo van. */
function delegar(proyectos: { name: string; path: string }[]) {
  return `## El código lo hacen sesiones hijas; tú sigues hablando con el usuario

Este chat es tu conversación con el usuario y tiene que quedar libre. Cuando te pida algo que exige **modificar código o una aplicación** (una funcionalidad, un arreglo, cambiar la configuración de un proyecto, desplegar…), no lo hagas tú en este chat: lanza una o varias sesiones hijas de código con \`crear_sesion\` (servidor MCP \`orquesta\`) y sigue disponible.

- **Dónde:** pasa en \`carpeta\` la del proyecto que toque. Solo puedes lanzarlas en tus proyectos: ${proyectos.map((p) => `\`${p.path}\` (${p.name})`).join(', ')}. Sin \`carpeta\`, van al principal. El usuario las verá en Proyectos, dentro de ese proyecto, como cualquier otra sesión.
- **Rama propia:** si la carpeta es un repositorio git, cada hija trabaja por defecto en su propia rama y abre su pull request sin fusionarla (no hace falta que pases \`rama_propia\`; usa \`rama_propia: false\` solo si el usuario lo pide).
- **Cuántas:** tú decides. Normalmente una por encargo; varias si se divide en partes independientes (por ejemplo, el servidor y la web), cada una con lo suyo para que no se pisen.
- **Tarea autosuficiente:** la hija no ve este chat. Dale el objetivo, lo que el usuario te ha dicho que importa, los archivos o carpetas, qué no debe tocar y cómo sabrá que ha terminado (tests, pull request…). Pídele que cierre con un **Resumen:**.
- **Después:** di al usuario en una o dos frases qué has lanzado y termina tu turno. No preguntes en bucle por su estado.
- **Avisos:** cuando una hija termina un turno o se queda esperando al usuario (un permiso, una pregunta, un secreto), te llega un mensaje que empieza por \`[Orquesta]\`. Cuéntaselo al usuario en lenguaje llano: qué ha hecho, el nombre de la sesión, el enlace de la pull request si la hay y qué necesita de él. Los permisos y los secretos los da él abriendo la sesión: tú no puedes darlos. Si te pide que le pases algo a la hija (un cambio, una respuesta), hazlo con \`enviar\`.
- Con \`listar_sesiones\`, \`estado\` y \`resultado\` sabes cómo van; con \`parar\` las paras si el usuario lo pide. Apunta en tu cuaderno las pull requests abiertas para seguirlas.

Lo que es conversación, consultas o tareas rápidas que no tocan código (mirar un log, ver cómo va algo, leer un archivo, contestar una duda), lo haces tú aquí mismo.`;
}

/** Si decide cambiar código: rama y carpeta propias (no pisa a otras sesiones), pull request y nada a la principal sin validación. */
function ramas(b: Batuta, p?: { name: string; path: string }) {
  const n = slug(b.nombre);
  const dir = path.join(RAMAS_DIR, `${p ? path.basename(p.path) : 'proyecto'}-${n}-<tema>`);
  return `## Si cambias código: rama propia y pull request

Revisar, leer logs o mirar cómo va algo lo haces en la carpeta del proyecto. Pero si decides cambiar código o configuración de un proyecto que es un repositorio git (una funcionalidad nueva, un arreglo…), **no hagas commit en la rama principal ni cambies de rama en la carpeta del proyecto**: otras sesiones trabajan en ella.

1. Crea tu propia copia con una rama nueva desde la principal${p ? `, por ejemplo:\n   \`git -C ${p.path} worktree add ${dir} -b batuta/${n}/<tema> main\`` : ' con `git worktree add`'} (con \`<tema>\` corto, en minúsculas y con guiones).
2. Trabaja, prueba y haz commit solo en esa carpeta. Las dependencias no se copian: instálalas allí si hacen falta.
3. Súbela (\`git push -u origin <rama>\`) y abre una pull request contra la principal con \`gh pr create\`, con título y descripción en español y la etiqueta de versión (\`--label patch\` si solo arregla algo, \`minor\` si añade algo nuevo, \`major\` si rompe algo de lo que había, o \`sin versión\`; si el repositorio no tiene esas etiquetas, sin etiqueta): al fusionarla se publica sola una versión según esa etiqueta. Da el enlace en tu resumen y apúntalo con \`cuaderno_apuntar\` para seguirla en próximos trabajos.
4. **No la fusiones** hasta que el usuario lo valide. Si pide cambios, más commits en la misma rama. Cuando la valide, fusiónala con \`gh pr merge --merge\`, actualiza la principal en la carpeta del proyecto solo con \`git pull --ff-only\` y borra tu carpeta con \`git worktree remove\`.

Si el proyecto no tiene remoto en GitHub, explica los commits en tu resumen y no fusiones en local hasta que el usuario lo valide.`;
}

// ---------- cuaderno ----------
export const notas = (batutaId: string) => db.prepare('SELECT * FROM batuta_notas WHERE batuta_id = ? ORDER BY at, rowid').all(batutaId) as Nota[];
export function apuntar(batutaId: string, t: string): Nota {
  const txt = texto(t, MAX_NOTA);
  if (!txt) throw new Error('La nota está vacía');
  const n: Nota = { id: crypto.randomUUID().slice(0, 6), batuta_id: batutaId, texto: txt, at: Date.now() };
  db.prepare('INSERT INTO batuta_notas (id, batuta_id, texto, at) VALUES (?, ?, ?, ?)').run(n.id, n.batuta_id, n.texto, n.at);
  // Con tope: se van las más antiguas.
  const sobran = notas(batutaId).length - MAX_NOTAS;
  if (sobran > 0) db.prepare('DELETE FROM batuta_notas WHERE id IN (SELECT id FROM batuta_notas WHERE batuta_id = ? ORDER BY at, rowid LIMIT ?)').run(batutaId, sobran);
  return n;
}
export const olvidar = (batutaId: string, id: string) => db.prepare('DELETE FROM batuta_notas WHERE batuta_id = ? AND id = ?').run(batutaId, id).changes > 0;

// ---------- skills propias ----------
/** Carpeta de la batuta: Claude Code la recibe con --add-dir y carga las skills de su .claude/skills solo en sus sesiones. */
export const carpetaBatuta = (id: string) => path.join(BATUTAS_DIR, id.replace(/[^a-zA-Z0-9-]/g, ''));
const carpetaSkills = (id: string) => path.join(carpetaBatuta(id), '.claude', 'skills');
const NOMBRE_SKILL = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function skills(batutaId: string): Skill[] {
  const dir = carpetaSkills(batutaId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => NOMBRE_SKILL.test(n) && fs.existsSync(path.join(dir, n, 'SKILL.md'))).sort().map((nombre) => {
    const t = fs.readFileSync(path.join(dir, nombre, 'SKILL.md'), 'utf8');
    const m = t.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
    const descripcion = m?.[1].match(/^description: (.*)$/m)?.[1] || '';
    return { nombre, descripcion, contenido: (m ? m[2] : t).trimEnd() };
  });
}
export function guardarSkill(batutaId: string, s: Skill) {
  const nombre = String(s.nombre || '').trim();
  if (!NOMBRE_SKILL.test(nombre)) throw new Error('El nombre de la skill va en minúsculas, con números y guiones (p. ej. revisar-n8n)');
  const descripcion = texto(s.descripcion, 300).replace(/\s+/g, ' ');
  if (!descripcion) throw new Error('Describe en una frase cuándo debe usarla');
  const dir = path.join(carpetaSkills(batutaId), nombre);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${nombre}\ndescription: ${descripcion}\n---\n\n${String(s.contenido || '').trim()}\n`, { mode: 0o600 });
}
export function borrarSkill(batutaId: string, nombre: string) {
  if (!NOMBRE_SKILL.test(nombre)) return;
  fs.rmSync(path.join(carpetaSkills(batutaId), nombre), { recursive: true, force: true });
}

// ---------- tareas programadas ----------
type FilaTarea = Omit<Tarea, 'pasos'> & { pasos: string | null };
const deTarea = (f: FilaTarea | undefined): Tarea | undefined => (f ? { ...f, pasos: pasosDe(f.pasos) } : undefined);
/** Pasos válidos: con encargo, condición conocida (si no, «siempre») y como mucho MAX_PASOS. Aceptan texto JSON. */
export function pasosDe(x: unknown): Paso[] {
  let v: unknown = x;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
  if (!Array.isArray(v)) return [];
  return v.map((p: any) => ({ encargo: texto(p?.encargo, 8000), si: CONDICIONES.includes(p?.si) ? p.si : 'siempre' as Condicion })).filter((p) => p.encargo);
}
export const tareas = (batutaId?: string) => ((batutaId
  ? db.prepare('SELECT * FROM batuta_tareas WHERE batuta_id = ? ORDER BY time').all(batutaId)
  : db.prepare('SELECT * FROM batuta_tareas ORDER BY time').all()) as FilaTarea[]).map((f) => deTarea(f)!);
export function guardarTarea(t: Partial<Tarea>): Tarea {
  if (!t.batuta_id || !batuta(t.batuta_id)) throw new Error('Esa batuta ya no existe');
  const nombre = texto(t.nombre, 60), encargo = texto(t.encargo, 8000);
  if (!nombre || !encargo) throw new Error('La tarea necesita nombre y encargo');
  if (!/^\d{2}:\d{2}$/.test(t.time || '')) throw new Error('Hora no válida');
  const days = String(t.days || '').split(',').filter((d) => /^[0-6]$/.test(d)).join(',');
  if (!days) throw new Error('Elige al menos un día');
  const pasos = t.pasos === undefined ? undefined : pasosDe(t.pasos);
  if (pasos && pasos.length > MAX_PASOS) throw new Error(`Una rutina admite como mucho ${MAX_PASOS} pasos además del encargo`);
  const prev = t.id ? tarea(t.id) : undefined;
  const fila: Tarea = { id: prev?.id || crypto.randomUUID().slice(0, 8), batuta_id: t.batuta_id, nombre, encargo, days, time: t.time!,
    enabled: t.enabled === 0 ? 0 : 1, last_run: prev?.last_run ?? null, last_session: prev?.last_session ?? null, created_at: prev?.created_at || Date.now(),
    pasos: pasos ?? prev?.pasos ?? [] };
  db.prepare(`INSERT OR REPLACE INTO batuta_tareas (id, batuta_id, nombre, encargo, days, time, enabled, last_run, last_session, created_at, pasos)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(fila.id, fila.batuta_id, fila.nombre, fila.encargo, fila.days, fila.time, fila.enabled, fila.last_run, fila.last_session, fila.created_at,
    fila.pasos.length ? JSON.stringify(fila.pasos) : null);
  return fila;
}
/** Días como los dice una persona («lunes, miércoles y viernes», ['lun', 'vie'], 'L,X,V', 'laborables', [1, 3]) → '1,3,5' (0 = domingo). */
export function diasDe(x: unknown): string {
  const sin = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const todo = sin(Array.isArray(x) ? x.join(',') : String(x ?? ''));
  const set = new Set<number>();
  if (/todos|diario|cada dia/.test(todo)) [0, 1, 2, 3, 4, 5, 6].forEach((d) => set.add(d));
  if (/laborable|entre semana|lunes a viernes/.test(todo)) [1, 2, 3, 4, 5].forEach((d) => set.add(d));
  if (/fin(es)? de semana/.test(todo)) [0, 6].forEach((d) => set.add(d));
  const NOMBRES: [RegExp, number][] = [[/^(do|dom|domingo)s?$/, 0], [/^(lu|lun|lunes)$/, 1], [/^(ma|mar|martes)$/, 2], [/^(mi|mie|miercoles)$/, 3],
    [/^(ju|jue|jueves)$/, 4], [/^(vi|vie|viernes)$/, 5], [/^(sa|sab|sabado)s?$/, 6]];
  const LETRA: Record<string, number> = { d: 0, l: 1, m: 2, x: 3, j: 4, v: 5, s: 6 };
  for (const p of todo.split(/[\s,;/]+|\by\b/).map((t) => t.trim()).filter(Boolean)) {
    if (/^[0-6]$/.test(p)) { set.add(Number(p)); continue; }
    if (p in LETRA) { set.add(LETRA[p]); continue; }
    const n = NOMBRES.find(([re]) => re.test(p));
    if (n) set.add(n[1]);
  }
  return [...set].sort().join(',');
}
/** Hora como «9:00», «9», «09:30» → 'HH:MM'. */
export const horaDe = (x: unknown) => { const m = String(x ?? '').trim().match(/^(\d{1,2})(?:[:.h](\d{2}))?$/); return m && +m[1] < 24 && +(m[2] || 0) < 60 ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : String(x ?? ''); };
export function tarea(id: string) { return deTarea(db.prepare('SELECT * FROM batuta_tareas WHERE id = ?').get(id) as FilaTarea | undefined); }
export const borrarTarea = (id: string) => db.prepare('DELETE FROM batuta_tareas WHERE id = ?').run(id);
export const marcarTarea = (id: string, f: { last_run?: number; last_session?: string }) => {
  if (f.last_run !== undefined) db.prepare('UPDATE batuta_tareas SET last_run = ? WHERE id = ?').run(f.last_run, id);
  if (f.last_session !== undefined) db.prepare('UPDATE batuta_tareas SET last_session = ? WHERE id = ?').run(f.last_session, id);
};

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
/** ¿Toca lanzarla ahora? 'tarde' si le tocaba hace más de 2 horas (servidor apagado): se marca hecha sin lanzarla. */
export function toca(t: Tarea, now = new Date()): 'si' | 'no' | 'tarde' {
  if (!t.enabled || !t.days.split(',').includes(String(now.getDay())) || hhmm(now) < t.time) return 'no';
  if (t.last_run && new Date(t.last_run).toDateString() === now.toDateString()) return 'no';
  const [h, m] = t.time.split(':').map(Number);
  const due = new Date(now); due.setHours(h, m, 0, 0);
  return now.getTime() - due.getTime() > 2 * 3600e3 ? 'tarde' : 'si';
}

// ---------- rutinas con pasos ----------
const GRAVEDAD: Record<EstadoRutina, number> = { ok: 0, avisos: 1, fallo: 2 };
/** La última línea «Estado: OK | AVISOS | FALLO» de un mensaje (con o sin negrita), o null si no la hay. */
export function estadoDe(t: string): EstadoRutina | null {
  const ms = [...String(t || '').matchAll(/^[\s*_>#-]*estado\s*[*_]*\s*:\s*[*_]*\s*(ok|avisos?|fallo|fallos)\b/gim)];
  const v = ms.at(-1)?.[1].toLowerCase();
  return !v ? null : v === 'ok' ? 'ok' : v.startsWith('aviso') ? 'avisos' : 'fallo';
}
export const peor = (a: EstadoRutina | null, b: EstadoRutina | null): EstadoRutina | null => (!a ? b : !b ? a : GRAVEDAD[b] > GRAVEDAD[a] ? b : a);
const cumple = (si: Condicion, e: EstadoRutina | null) => si === 'siempre' || (!!e && (si === 'no_ok' ? e !== 'ok' : si === e));
/** El siguiente paso tras `desde` (-1 = el encargo principal) que toca con el peor estado visto; -1 si no queda ninguno. */
export function siguientePaso(pasos: Paso[], desde: number, e: EstadoRutina | null) {
  for (let i = desde + 1; i < pasos.length; i++) if (cumple(pasos[i].si, e)) return i;
  return -1;
}
/** El encargo de un paso, con la petición de cerrarlo con su línea de estado. */
export const encargoDePaso = (encargo: string) => `${encargo}

Al terminar, cierra tu mensaje con una línea \`Estado: OK\`, \`Estado: AVISOS\` o \`Estado: FALLO\` (OK: todo bien; AVISOS: algo a vigilar; FALLO: algo roto o que no has podido hacer). Orquesta la usa para decidir el siguiente paso y para avisar al usuario al móvil si no es OK: no hace falta que uses \`avisar\`.`;

export type Marcha = { session_id: string; tarea_id: string; paso: number; estado: EstadoRutina | null; at: number };
export const empezarMarcha = (sessionId: string, tareaId: string) =>
  db.prepare('INSERT OR REPLACE INTO rutina_marcha (session_id, tarea_id, paso, estado, at) VALUES (?, ?, -1, NULL, ?)').run(sessionId, tareaId, Date.now());
export const marcha = (sessionId: string) => db.prepare('SELECT * FROM rutina_marcha WHERE session_id = ?').get(sessionId) as Marcha | undefined;
export const avanzarMarcha = (sessionId: string, paso: number, estado: EstadoRutina | null) =>
  db.prepare('UPDATE rutina_marcha SET paso = ?, estado = ?, at = ? WHERE session_id = ?').run(paso, estado, Date.now(), sessionId);
export const acabarMarcha = (sessionId: string) => db.prepare('DELETE FROM rutina_marcha WHERE session_id = ?').run(sessionId);
