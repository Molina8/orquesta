// Varios servidores: cada máquina tiene su propia Orquesta (con su cuenta de Claude, sus tmux y sus proyectos).
// Esta Orquesta se conecta a las otras, por SSH (un túnel que gestiona ella) o por URL directa (p. ej. Tailscale),
// y la app pasa por aquí: /srv/<id>/... se reenvía a la otra con su credencial. Así se cambia de servidor desde el
// selector, con un solo inicio de sesión y en la misma web (también en la PWA y en la app de escritorio).
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn as spawnReal, type ChildProcess } from 'node:child_process';
import type { Duplex } from 'node:stream';
import { CFG, DATA, HOME, saveCfg } from './config.ts';

export type Servidor = { id: string; nombre: string; url?: string; ssh?: string; puerto?: number; token: string; at: number };
type Nuevo = { nombre: string; url?: string; ssh?: string; puerto?: number; password: string };

// ---------- túnel SSH ----------
/** La clave SSH propia de Orquesta (se crea la primera vez). La privada no sale de esta máquina. */
export function claveSsh(): { ruta: string; publica: string } {
  const ruta = path.join(DATA, 'ssh', 'id_ed25519');
  if (!fs.existsSync(ruta)) {
    fs.mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'orquesta', '-f', ruta], { stdio: 'ignore' });
  }
  return { ruta, publica: fs.readFileSync(`${ruta}.pub`, 'utf8').trim() };
}

/** Claves con las que probar: las de siempre de ~/.ssh (al pasar `-i`, ssh deja de probarlas solo) y la de Orquesta. */
function identidades(): string[] {
  const l = ['id_ed25519', 'id_ecdsa', 'id_rsa'].map((f) => path.join(HOME, '.ssh', f)).filter((f) => fs.existsSync(f));
  try { l.push(claveSsh().ruta); } catch { /* sin ssh-keygen: se prueba con lo que haya */ }
  return l.flatMap((f) => ['-i', f]);
}

/** Orden para autorizar la clave de Orquesta, que se pega en un ordenador que ya entra en ese servidor. */
export const comandoAutorizar = (host: string, publica: string) =>
  `ssh ${host} "mkdir -p ~/.ssh && (echo; echo '${publica}') >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"`;

/** El error de `ssh`, en claro. Si lo que falta es la clave, lleva en `autorizar` la orden que lo arregla. */
export function explicaSsh(err: string, host: string): Error & { autorizar?: string } {
  const t = err.trim();
  if (/Permission denied|Too many authentication failures/i.test(t)) {
    const e: Error & { autorizar?: string } = new Error('Esta máquina aún no tiene permiso para entrar por SSH en ese servidor');
    try { e.autorizar = comandoAutorizar(host, claveSsh().publica); } catch { /* sin ssh-keygen */ }
    return e;
  }
  if (/Host key verification failed|IDENTIFICATION HAS CHANGED/i.test(t)) return new Error('La identidad de ese servidor ha cambiado desde la última vez. Si lo has reinstalado, borra su línea de ~/.ssh/known_hosts en esta máquina');
  if (/Connection refused/i.test(t)) return new Error('Ese servidor rechaza la conexión SSH: ¿usa otro puerto?');
  if (/timed out|No route to host|unreachable/i.test(t)) return new Error('Ese servidor no responde por SSH: ¿está encendido y es esa la dirección?');
  if (/Could not resolve/i.test(t)) return new Error('No se encuentra ese servidor: revisa el nombre');
  return new Error(t || 'El túnel SSH se ha cerrado');
}

/** Argumentos de `ssh` para un túnel local → Orquesta remota. Sin preguntas (BatchMode) y sin dejar colar opciones. */
export function sshArgs(host: string, local: number, remoto: number): string[] {
  if (!/^[A-Za-z0-9_.@:[\]-]+$/.test(host) || host.startsWith('-')) throw new Error('El host SSH no es válido');
  return ['-N', ...identidades(), '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3',
    '-o', 'ConnectTimeout=10', '-L', `127.0.0.1:${local}:127.0.0.1:${remoto}`, '--', host];
}

const puertoLibre = () => new Promise<number>((ok, ko) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }).on('error', ko);
});
const esperarPuerto = async (port: number, ms = 15e3) => {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const ok = await new Promise<boolean>((r) => { const c = net.connect(port, '127.0.0.1', () => { c.destroy(); r(true); }).on('error', () => r(false)); });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('El túnel SSH no llega a abrirse');
};

type TunelOpts = { spawn?: (cmd: string, args: string[]) => ChildProcess; puerto?: () => Promise<number>; espera?: (intento: number) => number; listo?: (port: number) => Promise<void> };

/** Túnel SSH que se mantiene vivo: si `ssh` se cae, lo vuelve a abrir (esperando cada vez más, hasta 30 s). */
export class Tunel {
  private proc: ChildProcess | null = null;
  private parado = false;
  private intentos = 0;
  private timer: NodeJS.Timeout | null = null;
  port = 0;
  error: string | null = null;
  constructor(private host: string, private remoto: number, private o: TunelOpts = {}) {}
  get url() { return `http://127.0.0.1:${this.port}`; }
  async start() {
    this.parado = false;
    if (!this.port) this.port = await (this.o.puerto || puertoLibre)(); // al reconectar, el mismo puerto
    const p = (this.o.spawn || ((c, a) => spawnReal(c, a, { stdio: ['ignore', 'ignore', 'pipe'] })))('ssh', sshArgs(this.host, this.port, this.remoto));
    this.proc = p;
    let err = '';
    p.stderr?.on('data', (d) => { err = (err + d).slice(-500); });
    let caido!: (e: Error) => void;
    const caida = new Promise<never>((_, ko) => { caido = ko; });
    caida.catch(() => {}); // si se cae ya abierto, lo cuenta `error`
    const fin = () => {
      if (this.proc !== p) return;
      this.proc = null;
      const e = explicaSsh(err, this.host);
      this.error = e.message;
      caido(e);
      if (this.parado) return;
      const ms = (this.o.espera || ((n) => Math.min(30e3, 1e3 * 2 ** n)))(this.intentos++);
      this.timer = setTimeout(() => { this.start().catch(() => {}); }, ms);
      this.timer.unref?.();
    };
    p.on('error', (e) => { err ||= e.message; fin(); }); // p. ej. no hay `ssh` instalado
    p.on('close', fin); // 'close' y no 'exit': así ya se ha leído todo el error
    await Promise.race([(this.o.listo || esperarPuerto)(this.port), caida]);
    this.intentos = 0;
    this.error = null;
  }
  stop() {
    this.parado = true;
    if (this.timer) clearTimeout(this.timer);
    const p = this.proc; this.proc = null;
    p?.kill();
  }
}

// ---------- reenvío ----------
const mod = (u: URL) => (u.protocol === 'https:' ? https : http);
const cabeceras = (req: http.IncomingMessage, u: URL, token: string) => {
  const h: http.OutgoingHttpHeaders = { ...req.headers, host: u.host, cookie: `orq=${token}` };
  delete h['x-forwarded-proto']; delete h['tailscale-user-login'];
  delete h.authorization; // el token de tu dispositivo es de esta Orquesta: no sale hacia otra
  return h;
};

/** Reenvía una petición /srv/<id>/... a la Orquesta remota, con su credencial y sin la cookie de esta. */
export function proxyHttp(req: http.IncomingMessage, res: http.ServerResponse, destino: string, prefijo: string, token: string) {
  const u = new URL(destino);
  const r = mod(u).request({ protocol: u.protocol, hostname: u.hostname, port: u.port, method: req.method, path: (req.url || '/').slice(prefijo.length) || '/', headers: cabeceras(req, u, token) }, (rr) => {
    const h = { ...rr.headers };
    delete h['set-cookie']; // la remota nunca toca la sesión de esta Orquesta
    if (typeof h.location === 'string' && h.location.startsWith('/')) h.location = prefijo + h.location;
    res.writeHead(rr.statusCode || 502, h);
    rr.pipe(res);
  });
  r.setTimeout(60e3, () => r.destroy(new Error('tiempo')));
  r.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'El servidor no responde' }));
  });
  req.pipe(r);
}

/** Reenvía un WebSocket (chat en vivo, terminales) a la Orquesta remota. */
export function proxyUpgrade(req: http.IncomingMessage, sock: Duplex, head: Buffer, destino: string, prefijo: string, token: string) {
  const u = new URL(destino);
  const r = mod(u).request({ protocol: u.protocol, hostname: u.hostname, port: u.port, method: 'GET', path: (req.url || '/').slice(prefijo.length) || '/', headers: cabeceras(req, u, token) });
  r.on('upgrade', (rr, rsock, rhead) => {
    const lines = ['HTTP/1.1 101 Switching Protocols'];
    for (let i = 0; i < rr.rawHeaders.length; i += 2) lines.push(`${rr.rawHeaders[i]}: ${rr.rawHeaders[i + 1]}`);
    sock.write(lines.join('\r\n') + '\r\n\r\n');
    if (rhead?.length) sock.write(rhead);
    if (head?.length) rsock.write(head);
    rsock.pipe(sock); sock.pipe(rsock);
    const fin = () => { rsock.destroy(); sock.destroy(); };
    rsock.on('error', fin); sock.on('error', fin); rsock.on('close', fin); sock.on('close', fin);
  });
  r.on('response', (rr) => { sock.end(`HTTP/1.1 ${rr.statusCode} ${rr.statusMessage}\r\n\r\n`); });
  r.on('error', () => sock.destroy());
  r.end();
}

// ---------- registro ----------
/** Entra en la Orquesta remota con su contraseña y devuelve su credencial (la cookie de sesión). */
export async function loginRemoto(url: string, password: string): Promise<string> {
  const u = new URL('/login', url);
  const r = await new Promise<http.IncomingMessage>((ok, ko) => {
    const q = mod(u).request(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15e3 }, ok);
    q.on('error', (e) => ko(Object.assign(new Error(`No se puede llegar a ${url}: ${e.message}`), { sinOrquesta: true })));
    q.on('timeout', () => q.destroy(new Error('no responde')));
    q.end(new URLSearchParams({ password }).toString());
  });
  r.resume();
  const cookie = ([] as string[]).concat(r.headers['set-cookie'] || []).map((c) => c.match(/^orq=([^;]+)/)?.[1]).find(Boolean);
  if (cookie) return cookie;
  if (String(r.headers.location || '').includes('e=2')) throw new Error('Demasiados intentos en ese servidor: espera unos minutos');
  throw new Error('La contraseña de esa Orquesta no es correcta (no es la de root: es la que usas para entrar en la Orquesta de ese servidor)');
}

const lista = (): Servidor[] => CFG.servidores || [];
const guardar = (l: Servidor[]) => saveCfg({ servidores: l });
const tuneles = new Map<string, Tunel>();
export const tokenDe = (id: string) => lista().find((s) => s.id === id)?.token || null;
export const servidor = (id: string) => lista().find((s) => s.id === id) || null;

/** URL a la que reenviar las peticiones de un servidor (abre su túnel SSH si hace falta). */
export async function destino(s: Servidor): Promise<string> {
  if (s.url) return s.url;
  let t = tuneles.get(s.id);
  if (!t) { t = new Tunel(s.ssh!, s.puerto || 18110); tuneles.set(s.id, t); await t.start().catch((e) => { t!.error = e.message; throw e; }); }
  return t.url;
}

export async function añadirServidor(n: Nuevo): Promise<Servidor> {
  const nombre = String(n.nombre || '').trim().slice(0, 40);
  if (!nombre) throw new Error('Ponle un nombre');
  if (!n.url && !n.ssh) throw new Error('Indica una URL o un host SSH');
  const s: Servidor = { id: nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) + '-' + crypto.randomBytes(3).toString('hex'), nombre, token: '', at: Date.now() };
  if (n.url) s.url = new URL(n.url).origin;
  else { s.ssh = n.ssh!.trim(); s.puerto = Number(n.puerto) || 18110; sshArgs(s.ssh, 1, s.puerto); }
  try {
    s.token = await loginRemoto(await destino(s), n.password || '');
  } catch (e: any) {
    tuneles.get(s.id)?.stop(); tuneles.delete(s.id);
    if (s.ssh && e.sinOrquesta) throw new Error(`El SSH funciona, pero en ese servidor no responde ninguna Orquesta en el puerto ${s.puerto}. ¿Está instalada y en marcha?`);
    throw e;
  }
  guardar([...lista(), s]);
  return s;
}

export function quitarServidor(id: string) {
  tuneles.get(id)?.stop(); tuneles.delete(id);
  guardar(lista().filter((s) => s.id !== id));
}

/** Lo que ve la app: sin credenciales. */
export const servidoresVista = () => lista().map((s) => ({ id: s.id, nombre: s.nombre, via: s.url ? 'url' : 'ssh', donde: s.url || `${s.ssh}${s.puerto && s.puerto !== 18110 ? ` (puerto ${s.puerto})` : ''}`, error: tuneles.get(s.id)?.error || null }));

export function cerrarTuneles() { for (const t of tuneles.values()) t.stop(); tuneles.clear(); }
