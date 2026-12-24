// Acceso de las apps nativas: cada dispositivo entra una vez con la contraseña y recibe un token propio, que manda en
// `Authorization: Bearer`. Aquí solo se guarda su hash; se ve en una lista y se puede revocar sin tocar a los demás.
//
// - El token es `orq_<id>_<secreto>`: el id dice de quién es y el secreto son 32 bytes al azar. Se compara en tiempo constante.
// - Probar secretos contra un dispositivo tiene el mismo límite que la contraseña, por dispositivo: así nadie deja fuera
//   a los demás, y una app con el token revocado que reintenta no bloquea el inicio de sesión.
// - Al revocar se cortan también las conexiones que tuviera abiertas (chat en vivo y terminales).
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { isAuthed } from './config.ts';
import { db } from './db.ts';
import { Intentos } from './intentos.ts';

/** Versión del contrato con las apps (rutas y mensajes de api/contrato). Sube solo si algo deja de ser compatible. */
export const CONTRATO = 1;

db.exec('CREATE TABLE IF NOT EXISTS dispositivos (id TEXT PRIMARY KEY, nombre TEXT NOT NULL, hash TEXT NOT NULL, creado INTEGER NOT NULL, ultimo_uso INTEGER)');

type Fila = { id: string; nombre: string; hash: string; creado: number; ultimo_uso: number | null };
export type Acceso = { ok: true; dispositivo?: string } | { ok: false; espera: number };

const resumen = (secreto: string) => crypto.createHash('sha256').update(secreto).digest();
const intentos = new Map<string, Intentos>();
const conexiones = new Map<string, Set<Duplex>>();
const pases = new Map<string, string>(); // pase de la vista previa → dispositivo; viven lo que el motor
const NO: Acceso = { ok: false, espera: 0 };

export function crearDispositivo(nombre: unknown): { id: string; token: string } {
  const id = crypto.randomBytes(6).toString('hex'), secreto = crypto.randomBytes(32).toString('hex');
  const limpio = String(nombre ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 60) || 'Dispositivo';
  db.prepare('INSERT INTO dispositivos (id, nombre, hash, creado) VALUES (?, ?, ?, ?)').run(id, limpio, resumen(secreto).toString('hex'), Date.now());
  return { id, token: `orq_${id}_${secreto}` };
}

export function verificarToken(token: string): Acceso {
  const m = token.match(/^orq_([0-9a-f]{12})_(.{1,200})$/);
  const f = m && db.prepare('SELECT * FROM dispositivos WHERE id = ?').get(m[1]) as Fila | undefined;
  if (!m || !f) return NO; // revocado o inventado: no hay secreto que adivinar
  const it = intentos.get(f.id) || new Intentos();
  intentos.set(f.id, it);
  const espera = it.espera();
  if (espera) return { ok: false, espera };
  if (!crypto.timingSafeEqual(resumen(m[2]), Buffer.from(f.hash, 'hex'))) { it.fallo(); return { ok: false, espera: it.espera() }; }
  it.bien();
  const ahora = Date.now();
  if (ahora - (f.ultimo_uso || 0) > 60e3) db.prepare('UPDATE dispositivos SET ultimo_uso = ? WHERE id = ?').run(ahora, f.id); // con saber el minuto basta
  return { ok: true, dispositivo: f.id };
}

/** Quién llama: la web (cookie) o un dispositivo (token). Vale igual para la API y para abrir un WebSocket. */
export function acceso(req: IncomingMessage): Acceso {
  if (isAuthed(req)) return { ok: true };
  const t = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  return t ? verificarToken(t) : NO;
}

/**
 * Un pase para la vista previa: la app entra con su token, pero lo que pide después la página (imágenes, scripts) no lleva
 * cabeceras suyas y necesita una cookie. Va un valor al azar que solo vale ahí, nunca el token.
 */
export function crearPase(id: string) {
  for (const [p, d] of pases) if (d === id) return p;
  const p = crypto.randomBytes(24).toString('hex');
  pases.set(p, id);
  return p;
}
export const dispositivoDePase = (pase?: string) => (pase ? pases.get(pase) : undefined);

/** Recuerda la conexión en vivo de un dispositivo, para cortarla si se revoca. */
export function seguirConexion(id: string, socket: Duplex) {
  const l = conexiones.get(id) || new Set<Duplex>();
  conexiones.set(id, l.add(socket));
  socket.once('close', () => { l.delete(socket); if (!l.size && conexiones.get(id) === l) conexiones.delete(id); });
}

export const listarDispositivos = (actual?: string) => (db.prepare('SELECT * FROM dispositivos ORDER BY creado').all() as Fila[])
  .map((f) => ({ id: f.id, nombre: f.nombre, creado: f.creado, ultimoUso: f.ultimo_uso, actual: f.id === actual, conectado: conexiones.has(f.id) }));

export function revocarDispositivo(id: string) {
  const habia = db.prepare('DELETE FROM dispositivos WHERE id = ?').run(id).changes > 0;
  intentos.delete(id);
  for (const [p, d] of pases) if (d === id) pases.delete(p);
  for (const s of conexiones.get(id) || []) s.destroy();
  return habia;
}
