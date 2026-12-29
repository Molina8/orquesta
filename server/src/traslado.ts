// Llevar proyectos y sesiones de una máquina a otra (del servidor a tu Mac y al revés). Los dos motores no se hablan entre ellos:
// uno prepara un paquete, la app lo lleva por partes y el otro lo abre. De git viaja un `git bundle` con lo que falta;
// de la sesión, su conversación, lo que tenía sin commit, sus .env y sus adjuntos. Las claves y las cuentas no viajan.
//
// Mover una sesión: salida (se para y se bloquea) → copiar → recibir (queda guardada, sin verse) → confirmar en el origen → activar.
// El destino solo se activa cuando el origen ya la ha soltado: nunca trabaja en dos sitios. Cada paso se puede repetir.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { ADJ_DIR, CHATS_DIR, CLAUDE, DATA, CFG, HOME, PROJECTS_DIR, discoPuesto, elegirCarpeta, inside } from './config.ts';
import { q, type ProjectRow, type SessionRow } from './db.ts';
import { CHATS_ID, MARCA, proyectoChats } from './projects.ts';
import { RAMAS_DIR, copiarEnv, ramaNueva } from './ramas.ts';
import * as S from './sessions.ts';

/** Si cambia lo que lleva el paquete, sube: dos motores con formatos distintos no se mueven cosas. */
export const FORMATO = 1;
const DIR = path.join(DATA, 'traslados');
/** Lo que se quita de en medio al volver una sesión, por si acaso: se borra al mes. */
const ANTES = path.join(DIR, 'antes');
const DIA = 86400e3;
const run = promisify(execFile);
const fallo = (status: number, m: string) => Object.assign(new Error(m), { status });
// Sin ganchos ni preguntas: esto no es un commit ni un checkout tuyo.
const git = async (cwd: string, args: string[], env: Record<string, string> = {}) =>
  (await run('git', ['-C', cwd, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', ...args], { maxBuffer: 64e6, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...env } })).stdout.trim();
const intenta = (cwd: string, args: string[]) => git(cwd, args).catch(() => '');
const tiene = (cwd: string, sha: string) => git(cwd, ['cat-file', '-e', `${sha}^{commit}`]).then(() => true, () => false);
const antecesor = (cwd: string, a: string, b: string) => git(cwd, ['merge-base', '--is-ancestor', a, b]).then(() => true, () => false);
// Sin COPYFILE_DISABLE, el tar de macOS mete un archivo «._algo» por cada uno.
const tar = (args: string[]) => run('tar', args, { maxBuffer: 8e6, env: { ...process.env, COPYFILE_DISABLE: '1' } });
const real = (p: string) => { try { return fs.realpathSync(p); } catch { return p; } };
const desdeCasa = (p: string) => { const h = [HOME, real(HOME)].find((x) => inside(p, x)); return h ? '~/' + path.relative(h, p) : null; };

// ---------- la ficha de cada traslado, en ~/.orquesta/traslados/<id> ----------
type Ficha = { tipo: 'salida' | 'entrada'; at: number; sesion?: string; bytes?: number; sha256?: string; confirmado?: boolean; hecho?: Hecho };
type Hecho = { proyecto?: ProjectRow; como?: 'nuevo' | 'igual' | 'avanzado' | 'aparte'; sesion?: string };
const lugar = (id: string) => { if (!/^[0-9a-f-]{36}$/.test(id)) throw fallo(404, 'Ese traslado no existe'); return path.join(DIR, id); };
const archivo = (id: string) => path.join(lugar(id), 'paquete.tgz');
function ficha(id: string): Ficha { try { return JSON.parse(fs.readFileSync(path.join(lugar(id), 'ficha.json'), 'utf8')); } catch { throw fallo(404, 'Ese traslado no existe'); } }
const apuntar = (id: string, f: Ficha) => fs.writeFileSync(path.join(lugar(id), 'ficha.json'), JSON.stringify(f), { mode: 0o600 });
function nuevo(f: Omit<Ficha, 'at'>) {
  limpiar();
  const id = crypto.randomUUID();
  fs.mkdirSync(lugar(id), { recursive: true, mode: 0o700 });
  apuntar(id, { ...f, at: Date.now() });
  return id;
}
/** Quita los paquetes de hace más de un día y lo apartado hace más de un mes. */
function limpiar() {
  for (const [d, max] of [[DIR, DIA], [ANTES, 30 * DIA]] as const) {
    let l: string[] = []; try { l = fs.readdirSync(d); } catch { continue; }
    for (const f of l) if (f !== 'antes') try { const p = path.join(d, f); if (Date.now() - fs.statSync(p).mtimeMs > max) fs.rmSync(p, { recursive: true, force: true }); } catch { /* otro lo ha quitado */ }
  }
}
function apartar(p: string) {
  if (!fs.existsSync(p)) return;
  fs.mkdirSync(ANTES, { recursive: true, mode: 0o700 });
  const a = path.join(ANTES, `${Date.now()}-${path.basename(p)}`);
  try { fs.renameSync(p, a); } catch { fs.cpSync(p, a, { recursive: true, verbatimSymlinks: true }); fs.rmSync(p, { recursive: true, force: true }); }
  fs.utimesSync(a, new Date(), new Date());
}

// ---------- qué hay aquí ----------
/** La cuenta de Claude Code, irreconocible: solo sirve para saber si es la misma en los dos sitios. */
async function claudeDeAqui(): Promise<{ sesion: boolean | null; cuenta: string | null }> {
  // Sin la sesión iniciada termina con error, pero lo dice igual.
  const salida = await run(CLAUDE, ['auth', 'status', '--json'], { timeout: 15e3 }).then((r) => r.stdout, (e) => String(e.stdout || ''));
  try {
    const d = JSON.parse(salida), quien = d.orgId || d.email;
    return { sesion: typeof d.loggedIn === 'boolean' ? d.loggedIn : null, cuenta: quien ? crypto.createHash('sha256').update(`orquesta:${quien}`).digest('hex').slice(0, 16) : null };
  } catch { return { sesion: null, cuenta: null }; }
}
async function repo(dir: string) {
  const raiz = await intenta(dir, ['rev-parse', '--show-toplevel']), commit = raiz && await intenta(dir, ['rev-parse', '--verify', '-q', 'HEAD']);
  return commit ? { raiz, commit, rama: await intenta(raiz, ['branch', '--show-current']) } : null;
}
export async function resumen() {
  const [claude, proyectos] = await Promise.all([claudeDeAqui(), Promise.all(q.projects().filter((p) => p.id !== CHATS_ID).map(async (p) => {
    const r = await repo(p.path);
    // Lo que ya hay de ese proyecto, para que el otro lado mande solo lo que falta.
    const refs = r ? [...new Set((await intenta(r.raiz, ['for-each-ref', '--count=300', '--sort=-committerdate', '--format=%(objectname)', 'refs/heads', 'refs/remotes'])).split('\n').filter(Boolean))] : [];
    return { id: p.id, nombre: p.name, ruta: desdeCasa(p.path), commit: r?.commit ?? null, rama: r?.rama || null, refs };
  }))]);
  return { formato: FORMATO, so: process.platform, claude, carpeta: { ruta: desdeCasa(PROJECTS_DIR) || PROJECTS_DIR, elegida: !!CFG.proyectos }, proyectos };
}

// ---------- hacer el paquete ----------
type Autor = { nombre: string; email: string } | null;
type FichaProyecto = { id: string; name: string; icon: string; color: string; sort: number; nombreCarpeta: string; ruta: string | null; sub: string; rama: string; commit: string; primero: string; remoto: string | null; autor: Autor };
type Foto = { head: string; foto: string; arbol: string };
type FichaSesion = {
  id: string; fila: Partial<SessionRow>; proyecto: string; ruta: string | null; casa: string; adjuntos: string; cwd: string; real: string;
  chat: string | null; rama: string | null; base: string | null; sub: string; foto: Foto | null; mudanzas: Mudanza[]; cuenta: string | null; so: string; maquina: string;
};
type Manifiesto = { formato: number; viaje: string; proyecto?: FichaProyecto; sesion?: FichaSesion };
export type Mudanza = { de: string; a: string; at: number };
/** Lo que se guarda con la sesión (columna `traslado`). */
export type Traslado = {
  id: string; estado: 'saliendo' | 'movida' | 'llegando' | 'aqui'; at: number; mudanzas: Mudanza[];
  /** En el origen: cómo quedó su carpeta al irse, para saber al volver si alguien la ha tocado. */
  foto?: Foto; dir?: string;
  /** En el destino: de dónde viene, para contárselo al agente. */
  antes?: { cwd: string; casa: string; so: string };
};
const leer = (r: { traslado?: string | null }): Traslado | null => { try { return r.traslado ? JSON.parse(r.traslado) : null; } catch { return null; } };

async function cerrar(id: string, dir: string, m: Manifiesto) {
  fs.writeFileSync(path.join(dir, 'manifiesto.json'), JSON.stringify(m));
  await tar(['-czf', archivo(id), '-C', dir, '.']);
  fs.rmSync(dir, { recursive: true, force: true });
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(archivo(id)), h);
  return { id, bytes: fs.statSync(archivo(id)).size, sha256: h.digest('hex') };
}
/** Un `git bundle` con esos commits, sin lo que el otro lado ya tiene. Sin nada que mandar, no hay archivo. */
async function bundle(raiz: string, viaje: string, refs: Record<string, string>, tienen: string[], salida: string) {
  const alli: string[] = [];
  for (const sha of tienen.slice(0, 400)) if (/^[0-9a-f]{40,64}$/.test(sha) && await tiene(raiz, sha)) alli.push(sha);
  const nombres = Object.keys(refs).map((r) => `refs/orquesta/viaje/${viaje}/${r}`);
  try {
    for (const [r, sha] of Object.entries(refs)) await git(raiz, ['update-ref', `refs/orquesta/viaje/${viaje}/${r}`, sha]);
    await git(raiz, ['bundle', 'create', '-q', salida, ...nombres, ...(alli.length ? ['--not', ...alli] : [])]);
  } catch (e: any) { if (!/empty bundle/.test(String(e.stderr))) throw e; } finally { for (const r of nombres) await intenta(raiz, ['update-ref', '-d', r]); }
}
/** Deja en el repositorio lo que trae el paquete, bajo refs/orquesta/llegada/<viaje>. */
async function abrirBundle(raiz: string, viaje: string, archivo: string) {
  if (fs.existsSync(archivo)) await git(raiz, ['fetch', '-q', '--no-write-fetch-head', '--no-tags', archivo, `+refs/orquesta/viaje/${viaje}/*:refs/orquesta/llegada/${viaje}/*`]);
}
const quitarLlegada = async (raiz: string, viaje: string) => { for (const r of (await intenta(raiz, ['for-each-ref', '--format=%(refname)', `refs/orquesta/llegada/${viaje}`])).split('\n')) if (r) await intenta(raiz, ['update-ref', '-d', r]); };
function guardarEnv(raiz: string, dir: string) { fs.mkdirSync(path.join(dir, 'env')); copiarEnv(raiz, path.join(dir, 'env')); }

export async function empaquetarProyecto(pid: string, tienen: string[] = []) {
  const p = q.project(pid);
  if (!p || pid === CHATS_ID) throw fallo(404, 'Ese proyecto no existe');
  const r = await repo(p.path);
  if (!r) throw fallo(409, `«${p.name}» no usa git o aún no tiene ningún commit: así no se puede llevar a otro sitio`);
  const id = nuevo({ tipo: 'salida' }), dir = path.join(lugar(id), 'dentro');
  fs.mkdirSync(dir);
  const refs: Record<string, string> = { cabeza: r.commit };
  // Las ramas de las sesiones van con cada sesión.
  for (const l of (await intenta(r.raiz, ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads'])).split('\n')) {
    const [sha, ref] = l.split(' '), b = ref?.replace('refs/heads/', '');
    if (b && !b.startsWith('orquesta/')) refs[`ramas/${b}`] = sha;
  }
  await bundle(r.raiz, id, refs, tienen, path.join(dir, 'repo.bundle'));
  guardarEnv(r.raiz, dir);
  const url = await intenta(r.raiz, ['remote', 'get-url', 'origin']), nombre = await intenta(r.raiz, ['config', 'user.name']), email = await intenta(r.raiz, ['config', 'user.email']);
  return cerrar(id, dir, { formato: FORMATO, viaje: id, proyecto: {
    id: p.id, name: p.name, icon: p.icon, color: p.color, sort: p.sort, nombreCarpeta: path.basename(r.raiz), ruta: desdeCasa(r.raiz), sub: path.relative(r.raiz, real(p.path)),
    rama: r.rama || 'main', commit: r.commit, primero: (await intenta(r.raiz, ['rev-list', '--max-parents=0', 'HEAD'])).split('\n').pop() || '',
    remoto: /^\w+:\/\/|^[\w.-]+@[\w.-]+:/.test(url) ? url.replace(/^(https?:\/\/)[^/@]*@/, '$1') : null, autor: nombre && email ? { nombre, email } : null,
  } });
}

/** Un commit con todo lo que hay en la carpeta, también lo nuevo y lo borrado, sin tocar la carpeta ni lo preparado. */
async function fotografiar(dir: string): Promise<Foto> {
  const indice = path.join(os.tmpdir(), `orquesta-indice-${crypto.randomUUID()}`), env = { GIT_INDEX_FILE: indice };
  try {
    const suyo = await intenta(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
    // Con su misma hora: git la usa para saber qué archivos tiene que volver a leer. Con la de ahora, un cambio del mismo tamaño
    // hecho en el mismo segundo pasaría por no tocado.
    if (suyo && fs.existsSync(suyo)) { fs.copyFileSync(suyo, indice); const h = fs.statSync(suyo); fs.utimesSync(indice, h.atime, h.mtime); }
    await git(dir, ['add', '-A'], env);
    const arbol = await git(dir, ['write-tree'], env), head = await git(dir, ['rev-parse', 'HEAD']);
    if (arbol === await git(dir, ['rev-parse', 'HEAD^{tree}'])) return { head, foto: head, arbol };
    const yo = { GIT_AUTHOR_NAME: 'Orquesta', GIT_AUTHOR_EMAIL: 'orquesta@localhost', GIT_COMMITTER_NAME: 'Orquesta', GIT_COMMITTER_EMAIL: 'orquesta@localhost' };
    return { head, foto: await git(dir, ['commit-tree', arbol, '-p', head, '-m', 'Lo que había sin commit al mover la sesión'], yo), arbol };
  } finally { fs.rmSync(indice, { force: true }); fs.rmSync(indice + '.lock', { force: true }); }
}
const FUERA = ['node_modules', '.venv', 'venv', '__pycache__', '.DS_Store'];

export async function empaquetarSesion(sid: string, o: { tiene?: string[]; parar?: boolean } = {}) {
  const s = S.sessions.get(sid);
  if (!s) throw fallo(404, 'Esa sesión ya no está');
  const r = s.row, antes = leer(r);
  if (S.moviendose(r)) throw fallo(409, 'Esa sesión ya se está moviendo');
  if (s.agent !== 'claude' || r.provider) throw fallo(409, 'De momento solo se pueden mover las sesiones de Claude Code con tu suscripción');
  if (r.batuta_id) throw fallo(409, 'Los bots se quedan en el servidor, que está siempre encendido');
  if (r.parent_id && S.sessions.has(r.parent_id)) throw fallo(409, 'Es una sesión hija: tiene que seguir donde está la que la dirige');
  if ([...S.sessions.values()].some((x) => x.row.parent_id === sid)) throw fallo(409, 'Dirige a otras sesiones: archívalas antes de moverla');
  if (!o.parar && (s.status === 'working' || s.status === 'starting' || s.status === 'needs_you')) throw fallo(409, 'Está trabajando: espera a que termine');
  const chat = r.project_id === CHATS_ID ? path.join(CHATS_DIR, path.relative(CHATS_DIR, r.cwd).split(path.sep)[0]) : null;
  const git_ = chat ? null : await repo(r.cwd);
  if (!chat && !git_) throw fallo(409, 'Su proyecto no usa git o aún no tiene ningún commit: así no se puede llevar a otro sitio');
  if (chat && (!inside(r.cwd, CHATS_DIR) || !fs.existsSync(chat))) throw fallo(409, 'La carpeta de ese chat ya no está');

  const id = nuevo({ tipo: 'salida', sesion: sid }), dir = path.join(lugar(id), 'dentro');
  const mudanzas = antes?.mudanzas || [];
  s.save({ traslado: JSON.stringify({ id, estado: 'saliendo', at: Date.now(), mudanzas } satisfies Traslado) });
  try {
    if (s.alive) { await S.kill(s); await new Promise((ok) => setTimeout(ok, 600)); } // Claude Code termina de escribir la conversación
    fs.mkdirSync(dir);
    const proyecto = q.project(r.project_id || ''), rama = s.rama, foto = git_ ? await fotografiar(git_.raiz) : null;
    if (git_ && foto) {
      await bundle(git_.raiz, id, { cabeza: foto.head, foto: foto.foto }, o.tiene || [], path.join(dir, 'repo.bundle'));
      guardarEnv(git_.raiz, dir);
    }
    if (chat) await tar([...FUERA.map((x) => `--exclude=${x}`), '-cf', path.join(dir, 'carpeta.tar'), '-C', chat, '.']);
    const [jsonl, sub] = S.conversacionDe(r);
    if (jsonl) fs.copyFileSync(jsonl, path.join(dir, 'conversacion.jsonl'), fs.constants.COPYFILE_FICLONE);
    if (sub) fs.cpSync(sub, path.join(dir, 'conversacion'), { recursive: true });
    const adj = path.join(ADJ_DIR, sid.slice(0, 8));
    if (fs.existsSync(adj)) fs.cpSync(adj, path.join(dir, 'adjuntos'), { recursive: true });
    const { name, name_auto, created_at, last_activity, model, effort, mode, statusline, pinned, role, ocultos, contexto, sort } = r;
    const paquete = await cerrar(id, dir, { formato: FORMATO, viaje: id, sesion: {
      id: sid, fila: { name, name_auto, created_at, last_activity, model, effort, mode, statusline, pinned, role, ocultos, contexto, sort },
      proyecto: r.project_id || '', ruta: proyecto && !chat ? desdeCasa(proyecto.path) : null, casa: HOME, adjuntos: ADJ_DIR, cwd: r.cwd, real: real(r.cwd),
      chat: chat ? path.basename(chat) : null, rama: rama?.branch || null, base: rama?.base || git_?.rama || null, sub: path.relative(real(git_?.raiz || chat!), real(r.cwd)),
      foto, mudanzas, cuenta: (await claudeDeAqui()).cuenta, so: process.platform, maquina: os.hostname(),
    } });
    s.save({ traslado: JSON.stringify({ id, estado: 'saliendo', at: Date.now(), mudanzas, foto: foto || undefined, dir: rama?.dir || git_?.raiz } satisfies Traslado) });
    S.changed();
    return { ...paquete, sesion: s.view() };
  } catch (e) {
    s.save({ traslado: antes ? JSON.stringify(antes) : null }); S.changed();
    fs.rmSync(lugar(id), { recursive: true, force: true });
    throw e;
  }
}
/** El archivo de un paquete que sale, para bajarlo por partes. */
export function paqueteDe(id: string) { if (ficha(id).tipo !== 'salida') throw fallo(404, 'Ese traslado no existe'); return archivo(id); }

/** El otro lado ya la tiene guardada: aquí se marca como movida y se archiva. Su carpeta se queda, por si vuelve. */
export async function confirmar(id: string, a: string) {
  const f = ficha(id);
  if (f.tipo !== 'salida' || !f.sesion) throw fallo(404, 'Ese traslado no existe');
  if (f.confirmado) return;
  const s = S.sessions.get(f.sesion), t = s && leer(s.row);
  if (!s || t?.id !== id || !S.moviendose(s.row)) throw fallo(409, 'Esa sesión ha seguido aquí: vuelve a moverla');
  s.save({ traslado: JSON.stringify({ ...t, estado: 'movida', at: Date.now() }) });
  await S.archive(s);
  apuntar(id, { ...f, confirmado: true });
  fs.rmSync(archivo(id), { force: true });
  console.log('movida', f.sesion.slice(0, 8), 'a', a);
}
/** No ha llegado a su sitio: sigue aquí como si nada. Lo mismo vale para tirar un paquete de proyecto o uno a medio llegar. */
export async function cancelar(id: string) {
  const f = ficha(id);
  if (f.confirmado) throw fallo(409, 'Ya se ha movido');
  const s = f.tipo === 'salida' && f.sesion ? S.sessions.get(f.sesion) : null, t = s && leer(s.row);
  if (s && t?.id === id) { s.save({ traslado: t.mudanzas.length ? JSON.stringify({ id, estado: 'aqui', at: t.at, mudanzas: t.mudanzas } satisfies Traslado) : null }); S.changed(); }
  fs.rmSync(lugar(id), { recursive: true, force: true });
}

// ---------- recibirlo ----------
export function entrada(bytes: number, sha256: string) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^[0-9a-f]{64}$/.test(sha256)) throw fallo(400, 'Falta el tamaño o la suma del paquete');
  const libre = fs.statfsSync(DATA), sitio = libre.bavail * libre.bsize;
  if (sitio < bytes * 3 + 500e6) throw fallo(507, 'No hay sitio en el disco');
  const id = nuevo({ tipo: 'entrada', bytes, sha256 });
  fs.writeFileSync(archivo(id), '', { mode: 0o600 });
  return { id };
}
/** Guarda una parte. Si se repite una que ya había llegado, se pisa. */
export async function parte(id: string, desde: number, datos: Buffer) {
  const f = ficha(id), hay = f.tipo === 'entrada' && !f.hecho ? fs.statSync(archivo(id)).size : -1;
  if (hay < 0) throw fallo(409, 'Ese traslado ya se ha abierto');
  if (!Number.isSafeInteger(desde) || desde < 0 || desde > hay || desde + datos.length > f.bytes!) throw fallo(409, `Falta una parte: van ${hay} bytes`);
  await fsp.truncate(archivo(id), desde);
  await fsp.appendFile(archivo(id), datos);
  return { bytes: desde + datos.length };
}

const abriendo = new Map<string, Promise<Hecho>>();
export function recibir(id: string, nombres: { de?: string; a?: string }): Promise<Hecho> {
  const ya = abriendo.get(id);
  if (ya) return ya;
  const p = abrir(id, nombres).finally(() => abriendo.delete(id));
  abriendo.set(id, p);
  return p;
}
async function abrir(id: string, nombres: { de?: string; a?: string }): Promise<Hecho> {
  const f = ficha(id);
  if (f.tipo !== 'entrada') throw fallo(404, 'Ese traslado no existe');
  if (f.hecho) return f.hecho;
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(archivo(id)), h);
  if (h.digest('hex') !== f.sha256) throw fallo(409, 'El paquete no ha llegado bien: vuelve a intentarlo');
  const dir = path.join(lugar(id), 'dentro');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  await tar(['-xzf', archivo(id), '-C', dir]);
  const m: Manifiesto = JSON.parse(fs.readFileSync(path.join(dir, 'manifiesto.json'), 'utf8'));
  if (m.formato !== FORMATO) throw fallo(409, 'Los dos sitios tienen versiones de Orquesta que no se entienden: actualízalos');
  const hecho = m.proyecto ? await recibirProyecto(m.viaje, m.proyecto, dir) : await recibirSesion(id, m.viaje, m.sesion!, dir, nombres);
  apuntar(id, { ...f, hecho });
  fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(archivo(id), { force: true });
  return hecho;
}

/** El mismo proyecto aquí: por su identificador o por estar en la misma ruta desde la carpeta personal. */
const proyectoDeAqui = (id: string, ruta: string | null) => q.project(id) || (ruta ? q.projectByPath(path.join(HOME, ruta.replace(/^~\//, ''))) : undefined);

async function recibirProyecto(viaje: string, p: FichaProyecto, dir: string): Promise<Hecho> {
  if (![p.commit, p.primero].every((x) => /^[0-9a-f]{40,64}$/.test(x))) throw fallo(400, 'El paquete no es de un proyecto');
  await run('git', ['check-ref-format', '--branch', p.rama]).catch(() => { throw fallo(400, 'La rama del proyecto no es válida'); });
  const paquete = path.join(dir, 'repo.bundle'), sub = p.sub && !p.sub.startsWith('..') ? p.sub : '';
  const ya = proyectoDeAqui(p.id, p.ruta && path.join(p.ruta, sub));
  if (ya) {
    discoPuesto(ya.path);
    const r = await repo(ya.path);
    if (r) return { proyecto: ya, como: await ponerAlDia(r, viaje, p, paquete) };
    if (fs.existsSync(path.join(ya.path, '.git'))) throw fallo(409, `No se puede leer el git de ${desdeCasa(ya.path) || ya.path}`);
  }
  // Lo teníamos, pero su carpeta ya no está (o la has movido tú): se vuelve a poner en la de proyectos, y sus sesiones con ella.
  const perdido = ya?.id === p.id ? ya : null, abiertas = perdido ? [...S.sessions.values()].filter((x) => x.row.project_id === p.id && x.alive) : [];
  if (abiertas.some((x) => ['working', 'starting', 'needs_you'].includes(x.status))) throw fallo(409, `Falta la carpeta de «${p.name}» y tiene un chat trabajando: páralo y vuelve a intentarlo`);
  // Todos juntos en la carpeta de proyectos de aquí, estén donde estén en el otro lado.
  discoPuesto(PROJECTS_DIR);
  const quiere = path.join(PROJECTS_DIR, p.nombreCarpeta);
  if (path.dirname(quiere) !== path.resolve(PROJECTS_DIR)) throw fallo(400, 'La carpeta del proyecto no es válida');
  let raiz = quiere, como: Hecho['como'] = 'nuevo', n = 2;
  while (fs.existsSync(raiz) && fs.readdirSync(raiz).length) {
    // ¿Es el mismo repositorio, que ya estaba aquí por su cuenta? Se usa tal cual.
    const r = await repo(raiz);
    if (r && r.raiz === real(raiz) && p.primero && await tiene(raiz, p.primero)) { como = await ponerAlDia(r, viaje, p, paquete); break; }
    raiz = `${quiere}-${n++}`;
  }
  if (como === 'nuevo') {
    fs.mkdirSync(raiz, { recursive: true });
    try {
      await git(raiz, ['init', '-q', '-b', p.rama]); await git(raiz, ['config', MARCA, 'true']);
      await abrirBundle(raiz, viaje, paquete);
      if (!await tiene(raiz, p.commit)) throw new Error('Al paquete le faltan commits');
      const pre = `refs/orquesta/llegada/${viaje}/ramas/`;
      for (const l of (await git(raiz, ['for-each-ref', '--format=%(objectname) %(refname)', pre])).split('\n').filter(Boolean)) {
        const [sha, ref] = l.split(' '); await git(raiz, ['update-ref', `refs/heads/${ref.slice(pre.length)}`, sha]);
      }
      await git(raiz, ['reset', '-q', '--hard', p.commit]);
      if (p.remoto) await git(raiz, ['remote', 'add', 'origin', p.remoto]);
      if (p.autor && !await intenta(raiz, ['config', 'user.email'])) { await git(raiz, ['config', 'user.name', p.autor.nombre]); await git(raiz, ['config', 'user.email', p.autor.email]); }
      await quitarLlegada(raiz, viaje);
    } catch (e) { fs.rmSync(raiz, { recursive: true, force: true }); throw e; } // la acabamos de crear
  }
  for (const f of fs.readdirSync(path.join(dir, 'env'))) if (!fs.existsSync(path.join(raiz, f))) fs.copyFileSync(path.join(dir, 'env', f), path.join(raiz, f));
  const carpeta = sub && fs.existsSync(path.join(raiz, sub)) ? path.join(raiz, sub) : raiz, otro = q.projectByPath(carpeta);
  if (perdido) {
    if (otro && otro.id !== p.id) { q.deleteProject(otro.id); cambiarProyecto(otro.id, p.id); }
    for (const x of abiertas) await S.kill(x);
    q.updateProject(p.id, { path: carpeta });
    const todas = q.todas(), dentro = (d: string) => d === perdido.path || inside(d, perdido.path);
    await S.reubicar(perdido.path, carpeta, p.id, todas.filter((x) => x.project_id === p.id && dentro(x.cwd)));
    // Las ramas propias están en otra carpeta: si el repositorio es el mismo, solo hay que decirles dónde está ahora.
    const ramas = await ramasDe(raiz);
    if (ramas.length) await intenta(raiz, ['worktree', 'repair', ...ramas]);
    for (const x of todas) {
      const r = x.rama && x.project_id === p.id ? JSON.parse(x.rama) : null;
      if (r && !fs.existsSync(r.root)) S.rehacer(x, { rama: JSON.stringify({ ...r, root: raiz }) });
    }
    S.changed();
    return { proyecto: q.project(p.id)!, como };
  }
  // Ya era un proyecto aquí: pasa a llamarse por dentro como en el otro lado, para que se vea que es el mismo.
  if (otro) { q.deleteProject(otro.id); q.insertProject({ ...otro, id: p.id }); cambiarProyecto(otro.id, p.id); return { proyecto: q.project(p.id)!, como }; }
  const row: ProjectRow = { id: p.id, name: p.name, path: carpeta, icon: p.icon, color: p.color, sort: p.sort, collapsed: 0, created_at: Date.now() };
  q.insertProject(row);
  return { proyecto: row, como };
}
function cambiarProyecto(de: string, a: string) {
  q.cambiarProyecto(de, a);
  for (const s of S.sessions.values()) if (s.row.project_id === de) s.row.project_id = a;
  S.changed();
}

// ---------- recoger los proyectos copiados ----------
/** ¿Esta carpeta la hizo Orquesta? Lo dice su marca o, en las que copió la 1.33.0, cómo empieza su historial: ni un `git clone` ni un proyecto tuyo empiezan así. */
async function esNuestra(raiz: string) {
  if (await intenta(raiz, ['config', '--local', '--get', MARCA])) return true;
  try {
    const [uno, dos] = fs.readFileSync(path.join(raiz, '.git', 'logs', 'HEAD'), 'utf8').split('\n'), sha = uno.split(' ')[1];
    return /^0+ /.test(uno) && !uno.includes('\t') && dos.startsWith(`${sha} ${sha} `) && dos.endsWith(`\treset: moving to ${sha}`);
  } catch { return false; }
}
type Recogida = { algo: boolean; quedan: { nombre: string; porque: string }[] };
let recogiendo: Promise<Recogida> | null = null;
/**
 * Lleva a la carpeta de proyectos elegida los que hizo o copió Orquesta y están en otro sitio, con sus sesiones. Los demás no se tocan.
 * Si alguna está trabajando, el suyo se deja para la próxima vez. Mientras no hayas elegido carpeta, no se mueve nada.
 */
export const recoger = async (): Promise<Recogida> => (!CFG.proyectos || !fs.existsSync(PROJECTS_DIR)) ? { algo: false, quedan: [] } : (recogiendo ??= recogerTodos().finally(() => { recogiendo = null; }));
/** Elegir dónde van los proyectos. Se comprueba que se puede escribir ahí antes de mover nada. */
export async function elegir(ruta: string) {
  await recogiendo;
  const d = path.resolve(ruta.replace(/^~(?=\/|$)/, HOME)), r = real(d);
  if (!path.isAbsolute(ruta.replace(/^~(?=\/|$)/, HOME))) throw fallo(400, 'Falta la carpeta');
  if (r === real(HOME)) throw fallo(400, 'Elige una carpeta dentro de tu carpeta personal, no la carpeta personal entera');
  if (r === real(DATA) || inside(r, real(DATA))) throw fallo(400, 'Esa carpeta la usa Orquesta por dentro: elige otra');
  discoPuesto(path.dirname(d));
  // Solo el último nivel: con «recursive», Node se queda dando vueltas si el sitio no admite carpetas.
  try { if (!fs.existsSync(d)) fs.mkdirSync(d); fs.rmdirSync(fs.mkdtempSync(path.join(d, '.orquesta-'))); }
  catch (e: any) {
    throw fallo(409, e.code === 'EPERM' && process.platform === 'darwin' ? 'macOS no deja a Orquesta escribir ahí. Actívalo en Ajustes del Sistema › Privacidad y seguridad › Archivos y carpetas, y vuelve a intentarlo'
      : e.code === 'EROFS' ? 'Ese disco es de solo lectura' : `No se puede escribir en esa carpeta (${e.code || e.message})`);
  }
  if (await intenta(d, ['rev-parse', '--show-toplevel'])) throw fallo(400, 'Esa carpeta es un proyecto: elige la que los contiene a todos');
  elegirCarpeta(d);
  const { quedan } = await recoger();
  return { ruta: desdeCasa(d) || d, elegida: true, quedan };
}
async function recogerTodos(): Promise<Recogida> {
  let algo = false; const quedan: Recogida['quedan'] = [];
  for (const p of q.projects()) {
    if (p.id === CHATS_ID || inside(real(p.path), real(PROJECTS_DIR)) || !q.project(p.id)) continue;
    // También los recién creados, que aún no tienen ningún commit.
    const raiz = await intenta(p.path, ['rev-parse', '--show-toplevel']);
    if (!raiz || !await esNuestra(raiz)) continue;
    try { if (await recogerUno(p, raiz, (await repo(raiz))?.commit)) algo = true; else quedan.push({ nombre: p.name, porque: 'tiene un chat trabajando' }); }
    catch (e: any) { console.error('recoger', p.name, e.message); quedan.push({ nombre: p.name, porque: e.code === 'ENOSPC' ? 'no cabe en el disco' : e.message }); }
  }
  // La carpeta que creaba el motor en un Mac antes de usar ~/Projects.
  const vieja = path.join(HOME, 'proyectos');
  if (process.platform === 'darwin' && PROJECTS_DIR !== vieja) try {
    if (fs.readdirSync(vieja).every((x) => x === '.DS_Store')) fs.rmSync(vieja, { recursive: true });
  } catch { /* no está */ }
  return { algo, quedan };
}
/** Las carpetas de las ramas propias que salen de ese repositorio. */
const ramasDe = async (raiz: string) => (await git(raiz, ['worktree', 'list', '--porcelain'])).split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9)).filter((d) => real(d) !== real(raiz) && fs.existsSync(d));
async function recogerUno(p: ProjectRow, raiz: string, commit?: string) {
  const aqui = (d: string) => real(d) === raiz || inside(real(d), raiz);
  const ramaDe = (x: SessionRow) => { try { return x.rama ? JSON.parse(x.rama) : null; } catch { return null; } };
  const todas = q.todas(), filas = todas.filter((x) => aqui(x.cwd)), conRama = todas.filter((x) => !aqui(x.cwd) && ramaDe(x)?.root && aqui(ramaDe(x).root));
  const abiertas = [...filas, ...conRama].map((x) => S.sessions.get(x.id)).filter((x) => !!x);
  if (abiertas.some((x) => ['working', 'starting', 'needs_you'].includes(x.status) || (x.alive && x.bgTasks) || S.moviendose(x.row))) return false;
  const quiere = path.join(PROJECTS_DIR, path.basename(raiz)), ocupada = (d: string) => fs.existsSync(d) && fs.readdirSync(d).length > 0;

  // Allí ya está ese repositorio y esta copia no tiene nada que no esté en él: se usa el tuyo y la copia se aparta un mes.
  const suyo = ocupada(quiere) ? await repo(quiere) : null;
  if (commit && suyo && suyo.raiz === real(quiere) && !filas.length && !conRama.length && await tiene(quiere, commit) && !await intenta(raiz, ['status', '--porcelain'])) {
    const sub = path.relative(raiz, real(p.path)), carpeta = path.join(quiere, sub), otro = q.projectByPath(carpeta);
    apartar(raiz);
    if (otro) { q.deleteProject(otro.id); cambiarProyecto(otro.id, p.id); }
    q.updateProject(p.id, { path: carpeta });
    return true;
  }
  let destino = quiere; for (let n = 2; ocupada(destino); n++) destino = `${quiere}-${n}`;
  if (fs.existsSync(destino)) fs.rmdirSync(destino); // vacía
  const ramas = await ramasDe(raiz);
  const dentro = q.projects().filter((x) => aqui(x.path)).map((x) => ({ x, sub: path.relative(raiz, real(x.path)) }));
  for (const x of abiertas) if (x.alive) await S.kill(x);
  await S.llevarCarpeta(raiz, destino, filas, async () => {
    for (const { x, sub } of dentro) q.updateProject(x.id, { path: path.join(destino, sub) });
    if (ramas.length) await git(destino, ['worktree', 'repair', ...ramas]);
    return q.project(p.id)!;
  }, conRama);
  for (const x of conRama) S.rehacer(x, { rama: JSON.stringify({ ...ramaDe(x), root: destino }) });
  S.changed();
  return true;
}

/** Avanza la rama del proyecto si aquí no hay nada propio. Si lo hay, no se toca: lo del otro lado queda en refs/remotes/orquesta. */
async function ponerAlDia(r: { raiz: string; commit: string; rama: string }, viaje: string, p: FichaProyecto, paquete: string): Promise<Hecho['como']> {
  if (r.commit === p.commit) return 'igual';
  await abrirBundle(r.raiz, viaje, paquete);
  try {
    if (!await tiene(r.raiz, p.commit)) throw fallo(409, 'Al paquete le faltan commits');
    await git(r.raiz, ['update-ref', `refs/remotes/orquesta/${p.rama}`, p.commit]);
    if (await antecesor(r.raiz, p.commit, r.commit)) return 'igual'; // aquí se ha seguido
    if (r.rama !== p.rama || await intenta(r.raiz, ['status', '--porcelain', '-uno']) || !await antecesor(r.raiz, r.commit, p.commit)) return 'aparte';
    return await git(r.raiz, ['merge', '-q', '--ff-only', p.commit]).then(() => 'avanzado' as const, () => 'aparte' as const);
  } finally { await quitarLlegada(r.raiz, viaje); }
}

async function recibirSesion(id: string, viaje: string, x: FichaSesion, dir: string, nombres: { de?: string; a?: string }): Promise<Hecho> {
  if (!/^[\w-]{8,64}$/.test(x.id)) throw fallo(400, 'El paquete no es de una sesión');
  if (S.sessions.has(x.id)) throw fallo(409, 'Esa sesión ya está aquí');
  const yo = await claudeDeAqui();
  if (yo.sesion === false) throw fallo(409, 'Claude Code no tiene la sesión iniciada en el sitio al que la llevas');
  if (yo.cuenta && x.cuenta && yo.cuenta !== x.cuenta) throw fallo(409, 'Claude Code tiene una cuenta distinta en cada sitio, y una conversación solo se puede seguir con la suya');
  const vieja = q.session(x.id), dejada = vieja && leer(vieja);
  let proyecto: ProjectRow, cwd: string, rama: string | null = null;
  if (x.chat) {
    if (!/^[\w.-]+$/.test(x.chat) || x.chat.startsWith('.')) throw fallo(400, 'El paquete no es de un chat');
    proyecto = proyectoChats();
    const carpeta = path.join(CHATS_DIR, x.chat), nueva = path.join(lugar(id), 'carpeta');
    fs.rmSync(nueva, { recursive: true, force: true }); fs.mkdirSync(nueva, { mode: 0o700 });
    await tar(['-xf', path.join(dir, 'carpeta.tar'), '-C', nueva]);
    apartar(carpeta); fs.renameSync(nueva, carpeta);
    cwd = path.join(carpeta, x.sub);
  } else {
    const p = proyectoDeAqui(x.proyecto, x.ruta), r = p && await repo(p.path);
    if (!p) throw fallo(409, 'Su proyecto aún no está en ese sitio');
    if (!r) throw fallo(409, `La carpeta de «${p.name}» no usa git en ese sitio`);
    proyecto = p;
    await abrirBundle(r.raiz, viaje, path.join(dir, 'repo.bundle'));
    try {
      if (!x.foto || !await tiene(r.raiz, x.foto.head) || !await tiene(r.raiz, x.foto.foto)) throw fallo(409, 'Al paquete le faltan commits: pon al día el proyecto y vuelve a intentarlo');
      const c = await carpetaDeRama(r, x, dejada);
      for (const f of fs.readdirSync(path.join(dir, 'env'))) fs.copyFileSync(path.join(dir, 'env', f), path.join(c.dir, f));
      cwd = path.join(c.dir, x.sub);
      rama = JSON.stringify({ branch: c.branch, base: x.base || r.rama || 'main', root: r.raiz, dir: c.dir });
    } finally { await quitarLlegada(r.raiz, viaje); }
  }
  if (!inside(cwd, path.dirname(cwd)) || !fs.existsSync(cwd)) fs.mkdirSync(cwd, { recursive: true });

  // La conversación: Claude Code la busca por la carpeta donde trabaja.
  const destino = path.join(S.conversDe(real(cwd)), `${x.id}.jsonl`), origen = path.join(dir, 'conversacion.jsonl');
  let transcript: string | null = null;
  if (fs.existsSync(origen)) {
    for (const f of vieja ? S.conversacionDe(vieja) : []) apartar(f);
    apartar(destino); apartar(destino.slice(0, -6));
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const cambios = { cwd: [[x.real, real(cwd)], [x.cwd, real(cwd)]] as [string, string][], adjuntos: [x.adjuntos, ADJ_DIR] as [string, string] };
    await adaptar(origen, destino, cambios);
    const sub = path.join(dir, 'conversacion');
    if (fs.existsSync(sub)) {
      fs.cpSync(sub, destino.slice(0, -6), { recursive: true });
      for (const f of fs.readdirSync(sub, { recursive: true }) as string[]) if (f.endsWith('.jsonl')) await adaptar(path.join(sub, f), path.join(destino.slice(0, -6), f), cambios);
    }
    transcript = destino;
  }
  const adj = path.join(dir, 'adjuntos');
  if (fs.existsSync(adj)) fs.cpSync(adj, path.join(ADJ_DIR, x.id.slice(0, 8)), { recursive: true });

  // Archivada hasta que el origen la suelte: así no se ve ni trabaja en dos sitios.
  const traslado: Traslado = { id, estado: 'llegando', at: Date.now(), mudanzas: [...x.mudanzas, { de: nombres.de || x.maquina, a: nombres.a || os.hostname(), at: Date.now() }].slice(-50), antes: { cwd: x.cwd, casa: x.casa, so: x.so },
    foto: x.foto || undefined, dir: rama ? JSON.parse(rama).dir : undefined }; // si se cancela aquí, al volver a intentarlo se sabe que nadie la ha tocado
  const f = x.fila, fila: SessionRow = {
    id: x.id, project_id: proyecto.id, parent_id: null, name: f.name || 'Conversación', cwd, token: crypto.randomBytes(24).toString('hex'), tmux_name: `orq-${x.id.slice(0, 8)}`,
    created_at: f.created_at || Date.now(), transcript_path: transcript, status: 'ended', model: f.model ?? null, effort: f.effort ?? null, mode: f.mode ?? null, statusline: f.statusline ?? null,
    last_activity: f.last_activity ?? Date.now(), seen_at: Date.now(), stopped_at: null, archived: 1, sort: f.sort || Date.now(), name_auto: f.name_auto ?? 0, role: f.role ?? null,
  };
  if (!vieja) q.insertSession(fila);
  const { id: _id, ...campos } = fila;
  q.updateSession(x.id, { ...campos, rama, pinned: f.pinned ?? 0, ocultos: f.ocultos ?? null, contexto: f.contexto ?? null, traslado: JSON.stringify(traslado) });
  return { sesion: x.id, proyecto };
}

/** La carpeta donde seguirá: la suya si vuelve y nadie la ha tocado; si no, una nueva. Nunca la principal del proyecto. */
async function carpetaDeRama(r: { raiz: string }, x: FichaSesion, dejada: Traslado | null | undefined): Promise<{ branch: string; dir: string }> {
  const { head, foto } = x.foto!;
  const poner = async (dir: string) => { await git(dir, ['reset', '-q', '--hard', foto]); if (head !== foto) await git(dir, ['reset', '-q', '--mixed', head]); };
  let branch = x.rama || '';
  if (branch) {
    if (!/^orquesta\/[\w.-]+$/.test(branch)) throw fallo(400, 'El paquete trae una rama que no es de Orquesta');
    const suya = await intenta(r.raiz, ['rev-parse', '-q', '--verify', `refs/heads/${branch}`]);
    if (suya) {
      const donde = (await git(r.raiz, ['worktree', 'list', '--porcelain'])).split('\n\n').find((b) => b.split('\n').includes(`branch refs/heads/${branch}`))?.match(/^worktree (.+)$/m)?.[1];
      if (donde && inside(donde, real(RAMAS_DIR)) && fs.existsSync(donde)) {
        const ahora = await fotografiar(donde), igual = dejada?.foto && dejada.foto.head === ahora.head && dejada.foto.arbol === ahora.arbol;
        if (igual || (ahora.foto === ahora.head && await antecesor(r.raiz, ahora.head, head))) {
          // Lo que había sin commit ya va dentro de lo que llega: se fue con la sesión.
          await git(donde, ['clean', '-fdq']); await poner(donde);
          return { branch, dir: dejada?.dir && real(dejada.dir) === donde ? dejada.dir : donde };
        }
      } else if (!donde && await antecesor(r.raiz, suya, head)) await git(r.raiz, ['branch', '-D', branch]);
    }
    if (await intenta(r.raiz, ['rev-parse', '-q', '--verify', `refs/heads/${branch}`])) {
      let n = 2; while (await intenta(r.raiz, ['rev-parse', '-q', '--verify', `refs/heads/${branch}-${n}`])) n++;
      branch = `${branch}-${n}`;
    }
  } else branch = (await ramaNueva(r.raiz)).branch;
  const base = path.join(RAMAS_DIR, `${path.basename(r.raiz)}-${branch.replace(/^orquesta\//, '')}`);
  let dir = base; for (let n = 2; fs.existsSync(dir); n++) dir = `${base}-${n}`;
  fs.mkdirSync(RAMAS_DIR, { recursive: true });
  await git(r.raiz, ['worktree', 'prune']);
  await git(r.raiz, ['worktree', 'add', '-q', '--no-track', '-b', branch, dir, head]);
  await poner(dir);
  return { branch, dir };
}

/** Copia una conversación cambiando la carpeta de trabajo de cada línea y, en lo que escribiste tú, dónde están los adjuntos. Lo demás no se toca. */
async function adaptar(de: string, a: string, c: { cwd: [string, string][]; adjuntos: [string, string] }) {
  const out = fs.createWriteStream(a, { mode: 0o600 }), adj = (s: string) => s.split(c.adjuntos[0] + '/').join(c.adjuntos[1] + '/');
  const hondo = (v: any): any => (typeof v === 'string' ? adj(v) : Array.isArray(v) ? v.map(hondo) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, hondo(w)])) : v);
  for await (const l of readline.createInterface({ input: fs.createReadStream(de), crlfDelay: Infinity })) {
    let linea = l;
    if (l.trim()) try {
      let d = JSON.parse(l), toca = false;
      if (typeof d.cwd === 'string') for (const [x, y] of c.cwd) if (d.cwd === x || d.cwd.startsWith(x + path.sep)) { d.cwd = y + d.cwd.slice(x.length); toca = true; break; }
      if (d.type === 'user' && l.includes(c.adjuntos[0] + '/')) { d = { ...d, message: hondo(d.message) }; toca = true; }
      if (toca) linea = JSON.stringify(d);
    } catch { /* línea rara: tal cual */ }
    if (!out.write(linea + '\n')) await new Promise((ok) => out.once('drain', ok));
  }
  await new Promise<void>((ok, ko) => { out.on('error', ko); out.end(() => ok()); });
}

/** El origen ya la ha soltado: aquí se ve y se puede usar. */
export async function activar(id: string) {
  const f = ficha(id), sid = f.hecho?.sesion;
  if (f.tipo !== 'entrada' || !sid) throw fallo(404, 'Ese traslado no existe');
  if (S.sessions.has(sid)) return S.sessions.get(sid)!;
  const r = q.session(sid), t = r && leer(r);
  if (!r || t?.id !== id) throw fallo(409, 'Esa sesión ya no está aquí');
  const campos = { archived: 0, traslado: JSON.stringify({ ...t, estado: 'aqui' }) }, s = new S.Session({ ...r, ...campos });
  await s.transcript.read(); // antes de enseñarla: así se abre con su conversación, y no cuenta como actividad de ahora
  if (S.sessions.has(sid)) return S.sessions.get(sid)!;
  s.save(campos); S.register(s); S.changed();
  return s;
}
