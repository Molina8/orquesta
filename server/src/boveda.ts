// Bóveda de secretos: contraseñas y claves que el usuario da por el formulario de secretos y que la IA nunca ve.
// Viven solo en esta máquina, cifrados con AES-256-GCM en ~/.orquesta/boveda.json; la clave va aparte, en
// boveda.key (600), para que una copia o un volcado de uno solo de los dos archivos no sirva de nada.
// Cada secreto es de un proyecto o de todos (proyecto null). Las Batutas sacan de aquí su entorno con entorno().
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DATA } from './config.ts';
import { q } from './db.ts';

const FILE = path.join(DATA, 'boveda.json');
const KEY_FILE = path.join(DATA, 'boveda.key');
export const NOMBRE_OK = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const MAX = 16 * 1024;

type Cifrado = { iv: string; tag: string; datos: string };
type Entrada = { id: string; nombre: string; proyecto: string | null; nota?: string; creado: number } & Cifrado;
export type Secreto = Omit<Entrada, keyof Cifrado>;

function clave(): Buffer {
  try { const k = fs.readFileSync(KEY_FILE); if (k.length === 32) return k; } catch { /* aún no existe */ }
  const k = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, k, { mode: 0o600 });
  return k;
}
const cargar = (): Entrada[] => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return []; } };
// Valores descifrados solo para tapar(): se rehacen cuando cambia la bóveda.
let paraTapar: { nombre: string; v: string }[] | null = null;
const escribir = (l: Entrada[]) => {
  paraTapar = null;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(l, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
};
// El nombre y el proyecto van como datos asociados: no se puede mover un valor cifrado a otra entrada.
const aad = (e: { id: string; nombre: string; proyecto: string | null }) => Buffer.from(`${e.id}\0${e.nombre}\0${e.proyecto ?? ''}`);
function cifrar(e: { id: string; nombre: string; proyecto: string | null }, valor: string): Cifrado {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave(), iv);
  c.setAAD(aad(e));
  const datos = Buffer.concat([c.update(valor, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), datos: datos.toString('base64') };
}
function descifrar(e: Entrada): string {
  const d = crypto.createDecipheriv('aes-256-gcm', clave(), Buffer.from(e.iv, 'base64'));
  d.setAAD(aad(e));
  d.setAuthTag(Buffer.from(e.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(e.datos, 'base64')), d.final()]).toString('utf8');
}
const publico = ({ iv: _i, tag: _t, datos: _d, ...m }: Entrada): Secreto => m;

export function validar(nombre: unknown, valor?: unknown) {
  if (typeof nombre !== 'string' || !NOMBRE_OK.test(nombre)) throw new Error('El nombre debe ser como el de una variable de entorno: letras, números y _, sin empezar por número (p. ej. STRIPE_SECRET_KEY).');
  if (valor !== undefined && (typeof valor !== 'string' || !valor || valor.length > MAX)) throw new Error('El secreto está vacío o es demasiado largo.');
}

/** Guarda (o reemplaza, si ya hay uno con ese nombre en ese ámbito) y devuelve sus datos sin el valor. */
export function guardar(o: { nombre: string; valor: string; proyecto: string | null; nota?: string }): Secreto {
  validar(o.nombre, o.valor);
  const l = cargar().filter((e) => !(e.nombre === o.nombre && e.proyecto === (o.proyecto ?? null)));
  const base = { id: crypto.randomUUID().slice(0, 12), nombre: o.nombre, proyecto: o.proyecto ?? null, ...(o.nota ? { nota: String(o.nota).slice(0, 200) } : {}), creado: Date.now() };
  const e: Entrada = { ...base, ...cifrar(base, o.valor) };
  l.push(e); escribir(l);
  return publico(e);
}
export const listar = (): Secreto[] => cargar().map(publico);
export function borrar(id: string) {
  const l = cargar();
  if (!l.some((e) => e.id === id)) throw new Error('Ese secreto no existe');
  escribir(l.filter((e) => e.id !== id));
}
/** Valor de un secreto visto desde un proyecto: el del proyecto o, si no hay, el global. Solo para uso interno. */
export function leer(nombre: string, proyecto: string | null): string | null {
  const l = cargar();
  const e = l.find((x) => x.nombre === nombre && proyecto && x.proyecto === proyecto) || l.find((x) => x.nombre === nombre && x.proyecto === null);
  return e ? descifrar(e) : null;
}
/** Variables de entorno de un proyecto (globales + las suyas, que mandan). Para lanzar Batutas y sesiones. */
export function entorno(proyecto: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  const l = cargar();
  for (const e of l) if (e.proyecto === null) out[e.nombre] = descifrar(e);
  if (proyecto) for (const e of l) if (e.proyecto === proyecto) out[e.nombre] = descifrar(e);
  return out;
}
/** Lo que ya se lee en el nombre o la ruta de un proyecto (un usuario que se llama igual, por ejemplo) no es secreto, y taparlo ahí rompe el nombre. */
const aLaVista = (v: string) => q.projects().some((p) => p.name.includes(v) || p.path.includes(v));
/** Cambia por •••• cualquier valor guardado que aparezca en un texto que se va a enseñar. */
export function tapar(texto: string): string {
  if (!texto) return texto;
  paraTapar ??= cargar().flatMap((e) => { try { return [{ nombre: e.nombre, v: descifrar(e) }]; } catch { return []; } }).filter((x) => x.v.length >= 6);
  let out = texto;
  for (const { nombre, v } of paraTapar) {
    let visto: boolean | undefined;
    // También en su forma escapada, por si el texto es JSON.
    for (const forma of new Set([v, JSON.stringify(v).slice(1, -1)])) if (out.includes(forma) && !(visto ??= aLaVista(v))) out = out.split(forma).join(`•••• (${nombre})`);
  }
  return out;
}

const comillas = (v: string) => /^[A-Za-z0-9_./:@+,=-]*$/.test(v) ? v
  : '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/\n/g, '\\n') + '"';

/** Escribe NOMBRE=valor en el .env de una carpeta (reemplazando la línea si ya estaba) y se asegura de que git lo ignore. */
export function escribirEnv(dir: string, nombre: string, valor: string) {
  validar(nombre, valor);
  const f = path.join(dir, '.env');
  let lineas: string[] = [];
  try { lineas = fs.readFileSync(f, 'utf8').split('\n'); if (lineas[lineas.length - 1] === '') lineas.pop(); } catch { /* nuevo */ }
  const linea = `${nombre}=${comillas(valor)}`;
  const i = lineas.findIndex((l) => new RegExp(`^\\s*(export\\s+)?${nombre}\\s*=`).test(l));
  if (i >= 0) lineas[i] = linea; else lineas.push(linea);
  fs.writeFileSync(f, lineas.join('\n') + '\n', { mode: 0o600 });
  fs.chmodSync(f, 0o600);
  ignorarEnGit(dir);
}
function ignorarEnGit(dir: string) {
  try { execFileSync('git', ['-C', dir, 'rev-parse', '--git-dir'], { stdio: 'ignore', timeout: 3000 }); } catch { return; } // no es un repo
  try { execFileSync('git', ['-C', dir, 'check-ignore', '-q', '.env'], { stdio: 'ignore', timeout: 3000 }); return; } catch { /* no ignorado */ }
  const g = path.join(dir, '.gitignore');
  let t = ''; try { t = fs.readFileSync(g, 'utf8'); } catch { /* nuevo */ }
  fs.writeFileSync(g, t + (t && !t.endsWith('\n') ? '\n' : '') + '.env\n');
}
