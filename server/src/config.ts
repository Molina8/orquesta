// Rutas, configuración y autenticación de Orquesta.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const HOME = os.homedir();
export const ROOT = path.resolve(import.meta.dirname, '..', '..'); // ~/orquesta
export const DATA = process.env.ORQ_DATA || path.join(HOME, '.orquesta');
export const SESS_DIR = path.join(DATA, 'sesiones');
export const ADJ_DIR = path.join(DATA, 'adjuntos');
export const CACHE_DIR = path.join(DATA, 'cache');
/** Donde van los proyectos: ~/proyectos y, en un Mac, ~/Projects, con el nombre que ya tenga. */
export function carpetaProyectos(casa: string, so: string = process.platform) {
  if (so !== 'darwin') return path.join(casa, 'proyectos');
  let ya: string | undefined; try { ya = fs.readdirSync(casa).find((x) => x.toLowerCase() === 'projects'); } catch { /* sin permiso */ }
  return path.join(casa, ya || 'Projects');
}
/** Cambia al elegir otra (`elegirCarpeta`). Puede estar en un disco externo, y ese disco no estar conectado. */
export let PROJECTS_DIR = process.env.ORQ_PROYECTOS || carpetaProyectos(HOME);
/** Chats sueltos, sin proyecto: cada uno trabaja en su propia carpeta de aquí dentro. */
export const CHATS_DIR = path.join(DATA, 'chats');
/** Donde guarda Claude Code sus conversaciones (.jsonl). */
export const CLAUDE_PROYECTOS = process.env.ORQ_CLAUDE_PROYECTOS || path.join(HOME, '.claude', 'projects');
export const WEB_DIST = path.join(ROOT, 'web', 'dist');
export const CONVENTIONS = path.join(ROOT, 'claude', 'convenciones.md');
export const DIRECTORA = path.join(ROOT, 'claude', 'directora.md');
export const REPARTO = path.join(ROOT, 'claude', 'reparto.md');
export const STATUSLINE = path.join(ROOT, 'server', 'statusline.sh');
export const PORT = Number(process.env.ORQ_PORT || 18110);
export const CLAUDE = process.env.ORQ_CLAUDE || path.join(HOME, '.local/bin/claude');
export const BASE = `http://127.0.0.1:${PORT}`;
export const MACHINE = process.env.ORQ_NOMBRE || os.hostname();

for (const d of [DATA, SESS_DIR, ADJ_DIR, CACHE_DIR, CHATS_DIR]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
// Datos privados: tokens de sesión, claves de API y conversaciones. Aunque tu carpeta personal sea legible por otros
// usuarios del sistema, estas no lo son (también se corrigen instalaciones antiguas creadas con permisos abiertos).
for (const d of [DATA, SESS_DIR, ADJ_DIR, CACHE_DIR]) try { fs.chmodSync(d, 0o700); } catch { /* sin permiso */ }
try { for (const id of fs.readdirSync(SESS_DIR)) fs.chmodSync(path.join(SESS_DIR, id), 0o700); } catch { /* nada */ }
for (const f of ['orquesta.db', 'orquesta.db-wal', 'orquesta.db-shm']) try { fs.chmodSync(path.join(DATA, f), 0o600); } catch { /* aún no existe */ }

const CFG_FILE = path.join(DATA, 'config.json');
if (!fs.existsSync(CFG_FILE)) {
  const words = ['sol', 'mar', 'pino', 'luna', 'roca', 'rio', 'nube', 'faro', 'olmo', 'trigo'];
  const pick = () => words[crypto.randomInt(words.length)];
  const password = `${pick()}-${pick()}-${pick()}-${crypto.randomInt(100, 999)}`;
  fs.writeFileSync(CFG_FILE, JSON.stringify({ password, secret: crypto.randomBytes(32).toString('hex') }, null, 2), { mode: 0o600 });
}
export const CFG: { password: string; secret: string; maxActivas?: number; frenoRam?: number; paradaRam?: number; dormirHoras?: number; memoriaSesion?: number; vapid?: any; parteHora?: string | null; /** Zona horaria del usuario (p. ej. Europe/Madrid). */ zona?: string; /** La carpeta de proyectos que has elegido. */ proyectos?: string; parteEnviado?: string; previewPublic?: number; vozModelo?: string; avisos?: Record<string, boolean>; proveedores?: Record<string, { key: string; at: number }>; servidores?: any[]; repo?: string; gestor?: { activo?: boolean; modo?: string }; externo?: { activo?: boolean; url?: string | null; proyectos?: string[]; plan?: boolean; permisos?: Record<string, string[]> } } = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
export function saveCfg(patch: Partial<typeof CFG>) { Object.assign(CFG, patch); fs.writeFileSync(CFG_FILE, JSON.stringify(CFG, null, 2), { mode: 0o600 }); }
if (CFG.proyectos) PROJECTS_DIR = CFG.proyectos;
try { fs.mkdirSync(PROJECTS_DIR, { recursive: true, mode: 0o700 }); } catch { /* en un disco que no está conectado */ }
export function elegirCarpeta(d: string) { saveCfg({ proyectos: d }); PROJECTS_DIR = d; }
/** Falla con un mensaje claro si falta algo que está en un disco externo sin conectar. */
export function discoPuesto(ruta: string) {
  const disco = process.platform === 'darwin' && /^\/Volumes\/([^/]+)/.exec(ruta);
  if (disco && !fs.existsSync(ruta)) throw Object.assign(new Error(fs.existsSync(disco[0]) ? `No encuentro ${ruta} en el disco «${disco[1]}»` : `El disco «${disco[1]}» no está conectado`), { status: 409 });
}
export const AUTH_TOKEN = crypto.createHmac('sha256', CFG.secret).update('orquesta-ok').digest('hex');

/** Compara sin que el tiempo que tarda diga en qué se parecen. */
function iguales(a: string, b: string) {
  const h = (t: string) => crypto.createHash('sha256').update(t).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}
export const isAuthed = (req: IncomingMessage) =>
  (req.headers.cookie || '').split(/;\s*/).some((c) => c.startsWith('orq=') && iguales(c, `orq=${AUTH_TOKEN}`)) ||
  iguales(req.headers.authorization || '', `Bearer ${AUTH_TOKEN}`);

export const checkPassword = (pw: string | null) => !!pw && iguales(pw, CFG.password);

export const inside = (p: string, dir: string) => {
  const r = path.relative(dir, p);
  return !!r && !r.startsWith('..') && !path.isAbsolute(r);
};
