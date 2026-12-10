// Inicio de sesión OAuth 2.1 de la puerta externa, como pide la especificación de autorización de MCP:
// metadatos de descubrimiento (RFC 9728 y RFC 8414), clientes por documento de metadatos (CIMD) o registro dinámico (RFC 7591),
// PKCE S256 obligatorio y claves ligadas a esta puerta (RFC 8707).
//
// Decisiones de seguridad y privacidad:
// - La página pública de /authorize NO pide contraseña: enseña un código y la conexión se aprueba en la app de Orquesta
//   (solo por Tailscale). Así la contraseña nunca viaja por el túnel y nadie puede intentar adivinarla desde internet.
// - Las claves se guardan solo como hash (sha256). Acceso: 1 hora. Renovación: 60 días y cambia en cada uso.
// - Al leer el documento CIMD de un cliente solo se conecta a direcciones públicas por https (nada de tu red ni de Tailscale),
//   comprobándolo en la propia conexión para que un DNS tramposo no lo burle.
// - Nada de lo que llega se escribe en los registros.
import crypto from 'node:crypto';
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import type { DatabaseSync } from 'node:sqlite';

const ACCESO_S = 3600;
const RENOVACION_MS = 60 * 24 * 3600e3;
const PENDIENTE_MS = 10 * 60e3;
const CODIGO_MS = 5 * 60e3;
const MAX_PENDIENTES = 3;
const MAX_PENDIENTES_HORA = 10;
const MAX_SIN_APROBAR = 20;

export class ErrorOAuth extends Error {
  constructor(public error: string, public descripcion: string, public status = 400) { super(`${error}: ${descripcion}`); }
}

export type Pendiente = { id: string; codigo: string; client_id: string; cliente: string; host: string; creada: number };
type PendienteInterna = Pendiente & {
  redirect_uri: string; state?: string; challenge: string; resource: string; tipo: 'dcr' | 'cimd'; redirect_uris: string[];
  estado: 'esperando' | 'aprobada' | 'rechazada'; redirect?: string;
};
type Cliente = { client_id: string; nombre: string; redirect_uris: string[]; tipo: 'dcr' | 'cimd' };

export type OpcionesOAuth = {
  db: DatabaseSync;
  /** Dirección pública de la puerta (p. ej. https://xxx.ngrok-free.dev), o null si no está configurada. */
  base: () => string | null;
  /** Te avisa (al móvil) de que alguien quiere conectarse. */
  avisar: (p: Pendiente) => void;
  /** Descarga el documento CIMD de un cliente (por defecto, solo direcciones públicas por https). */
  buscarDocumento?: (url: string) => Promise<any>;
  ahora?: () => number;
};

// ---------- direcciones ----------

const privadas = new net.BlockList();
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) privadas.addSubnet(ip, n, 'ipv4');
for (const [ip, n] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32], ['100::', 64]] as const) privadas.addSubnet(ip, n, 'ipv6');

/** ¿Es una dirección de internet? (Ni local, ni privada, ni de Tailscale/CGNAT, ni reservada.) */
export function ipPublica(ip: string) {
  const v = net.isIP(ip);
  if (!v) return false;
  if (v === 6) {
    const m = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return ipPublica(m[1]);
    return !privadas.check(ip, 'ipv6');
  }
  return !privadas.check(ip, 'ipv4');
}

/** Dirección válida para un documento CIMD: https, puerto normal, sin usuario, con ruta y con nombre de dominio. */
export function urlDocumentoValida(u: string) {
  let x: URL;
  try { x = new URL(u); } catch { return false; }
  return x.protocol === 'https:' && !x.username && !x.password && !x.port && x.pathname.length > 1 && !x.hash
    && !net.isIP(x.hostname.replace(/^\[|\]$/g, '')) && x.hostname.includes('.');
}

/** Dirección de vuelta aceptable: https sin fragmento, o http solo hacia la propia máquina (herramientas de prueba). */
function redirectValida(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 500) return false;
  let x: URL;
  try { x = new URL(u); } catch { return false; }
  if (x.hash || x.username || x.password) return false;
  if (x.protocol === 'https:') return true;
  return x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname);
}

const limpiarNombre = (s: unknown) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Cliente sin nombre';
const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const aleatorio = (n = 32) => crypto.randomBytes(n).toString('base64url');

/** Descarga un documento CIMD: solo https público, sin redirecciones, 5 s y 10 KB como mucho. */
export function documentoPorDefecto(url: string): Promise<any> {
  if (!urlDocumentoValida(url)) return Promise.reject(new Error('Dirección no válida'));
  const lookup = (host: string, opts: any, cb: any) => dns.lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some((a) => !ipPublica(a.address))) return cb(new Error('La dirección no es pública'));
    return opts?.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family);
  });
  return new Promise((ok, ko) => {
    const req = https.get(url, { lookup, timeout: 5000, headers: { Accept: 'application/json' } } as any, (res) => {
      if (res.statusCode !== 200) { res.resume(); return ko(new Error(`Respuesta ${res.statusCode}`)); }
      const trozos: Buffer[] = []; let n = 0;
      res.on('data', (c: Buffer) => { n += c.length; if (n > 10 * 1024) { req.destroy(); ko(new Error('Documento demasiado grande')); } else trozos.push(c); });
      res.on('end', () => { try { ok(JSON.parse(Buffer.concat(trozos).toString('utf8'))); } catch { ko(new Error('No es JSON')); } });
    });
    req.on('timeout', () => req.destroy(new Error('Tarda demasiado')));
    req.on('error', ko);
  });
}

// ---------- servidor de autorización ----------

export class AutorizacionExterna {
  private pendientesMap = new Map<string, PendienteInterna>();
  private codigos = new Map<string, { client_id: string; redirect_uri: string; challenge: string; resource: string; expira: number }>();
  private recientes: number[] = [];
  private cacheDocs = new Map<string, { cliente: Cliente; hasta: number }>();
  private ahora: () => number;
  private buscarDocumento: (url: string) => Promise<any>;

  constructor(private o: OpcionesOAuth) {
    this.ahora = o.ahora || Date.now;
    this.buscarDocumento = o.buscarDocumento || documentoPorDefecto;
    o.db.exec(`
      CREATE TABLE IF NOT EXISTS externo_clientes (
        client_id TEXT PRIMARY KEY, nombre TEXT NOT NULL, redirect_uris TEXT NOT NULL, tipo TEXT NOT NULL,
        creado INTEGER NOT NULL, aprobado INTEGER NOT NULL DEFAULT 0, ultimo_uso INTEGER
      );
      CREATE TABLE IF NOT EXISTS externo_tokens (
        hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, tipo TEXT NOT NULL, resource TEXT NOT NULL, expira INTEGER NOT NULL, creado INTEGER NOT NULL
      );
    `);
  }

  private get base() {
    const b = this.o.base();
    if (!b) throw new ErrorOAuth('temporarily_unavailable', 'Falta configurar la dirección pública de la puerta en Orquesta.', 503);
    return b.replace(/\/+$/, '');
  }
  /** Identificador canónico de la puerta: las claves solo valen para él. */
  get recurso() { return `${this.base}/mcp`; }

  metadatosRecurso() {
    return { resource: this.recurso, authorization_servers: [this.base], bearer_methods_supported: ['header'], resource_name: 'Orquesta' };
  }
  metadatosServidor() {
    const b = this.base;
    return {
      issuer: b, authorization_endpoint: `${b}/authorize`, token_endpoint: `${b}/token`, registration_endpoint: `${b}/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    };
  }

  /** Registro dinámico (RFC 7591). Clientes públicos con PKCE: no se dan secretos. */
  registrar(b: any) {
    const ahora = this.ahora();
    this.o.db.prepare('DELETE FROM externo_clientes WHERE aprobado = 0 AND tipo = ? AND creado < ?').run('dcr', ahora - 24 * 3600e3);
    const sin = (this.o.db.prepare('SELECT COUNT(*) AS n FROM externo_clientes WHERE aprobado = 0').get() as { n: number }).n;
    if (sin >= MAX_SIN_APROBAR) throw new ErrorOAuth('invalid_client_metadata', 'Demasiados registros sin aprobar; prueba mañana.', 429);
    const uris = b?.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(redirectValida)) throw new ErrorOAuth('invalid_redirect_uri', 'redirect_uri no válida: https (o http a localhost), sin fragmento.');
    const c: Cliente = { client_id: aleatorio(24), nombre: limpiarNombre(b?.client_name), redirect_uris: uris, tipo: 'dcr' };
    this.o.db.prepare('INSERT INTO externo_clientes (client_id, nombre, redirect_uris, tipo, creado) VALUES (?, ?, ?, ?, ?)').run(c.client_id, c.nombre, JSON.stringify(uris), 'dcr', ahora);
    return {
      client_id: c.client_id, client_name: c.nombre, redirect_uris: uris, client_id_issued_at: Math.floor(ahora / 1000),
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    };
  }

  private async cliente(client_id: unknown): Promise<Cliente> {
    const id = String(client_id ?? '');
    if (!id || id.length > 300) throw new ErrorOAuth('invalid_client', 'client_id no válido.');
    if (id.startsWith('https://')) {
      const c = this.cacheDocs.get(id);
      if (c && c.hasta > this.ahora()) return c.cliente;
      if (!urlDocumentoValida(id)) throw new ErrorOAuth('invalid_client', 'client_id no es una dirección válida.');
      let d: any;
      try { d = await this.buscarDocumento(id); } catch { throw new ErrorOAuth('invalid_client', 'No se pudo leer el documento del client_id.'); }
      if (!d || typeof d !== 'object' || d.client_id !== id) throw new ErrorOAuth('invalid_client', 'El documento del client_id no coincide con su dirección.');
      const uris = d.redirect_uris;
      if (!Array.isArray(uris) || !uris.length || !uris.every(redirectValida)) throw new ErrorOAuth('invalid_client', 'El documento del client_id no tiene redirect_uris válidas.');
      const cliente: Cliente = { client_id: id, nombre: limpiarNombre(d.client_name), redirect_uris: uris.slice(0, 10), tipo: 'cimd' };
      this.cacheDocs.set(id, { cliente, hasta: this.ahora() + 3600e3 });
      return cliente;
    }
    const r = this.o.db.prepare('SELECT * FROM externo_clientes WHERE client_id = ? AND tipo = ?').get(id, 'dcr') as any;
    if (!r) throw new ErrorOAuth('invalid_client', 'client_id desconocido.');
    return { client_id: r.client_id, nombre: r.nombre, redirect_uris: JSON.parse(r.redirect_uris), tipo: 'dcr' };
  }

  private recursoPedido(r: unknown) {
    if (r === undefined || r === null || r === '') return this.recurso;
    const x = String(r).replace(/\/+$/, '');
    if (x !== this.recurso && x !== this.base) throw new ErrorOAuth('invalid_target', 'resource no es esta puerta.');
    return this.recurso;
  }

  private limpiar() {
    const ahora = this.ahora();
    for (const [k, p] of this.pendientesMap) if (p.creada + PENDIENTE_MS < ahora) this.pendientesMap.delete(k);
    for (const [k, c] of this.codigos) if (c.expira < ahora) this.codigos.delete(k);
    while (this.recientes.length && this.recientes[0] < ahora - 3600e3) this.recientes.shift();
  }

  /** Petición de /authorize: queda pendiente hasta que la apruebes en Orquesta. */
  async iniciar(q: Record<string, any>) {
    this.limpiar();
    void this.base; // falla ya si no hay dirección pública
    if (q.response_type !== 'code') throw new ErrorOAuth('unsupported_response_type', 'Solo response_type=code.');
    const c = await this.cliente(q.client_id);
    if (!redirectValida(q.redirect_uri) || !c.redirect_uris.includes(q.redirect_uri)) throw new ErrorOAuth('invalid_request', 'redirect_uri no registrada para este cliente.');
    if (typeof q.code_challenge !== 'string' || !/^[\w-]{43,128}$/.test(q.code_challenge)) throw new ErrorOAuth('invalid_request', 'Falta code_challenge (PKCE).');
    if (q.code_challenge_method !== 'S256') throw new ErrorOAuth('invalid_request', 'PKCE tiene que ser S256.');
    const resource = this.recursoPedido(q.resource);
    const esperando = [...this.pendientesMap.values()].filter((p) => p.estado === 'esperando').length;
    if (esperando >= MAX_PENDIENTES || this.recientes.length >= MAX_PENDIENTES_HORA) throw new ErrorOAuth('temporarily_unavailable', 'Demasiadas solicitudes de conexión; prueba más tarde.', 429);
    this.recientes.push(this.ahora());
    const p: PendienteInterna = {
      id: aleatorio(), codigo: String(crypto.randomInt(1000, 10000)), client_id: c.client_id, cliente: c.nombre,
      host: new URL(q.redirect_uri).host, creada: this.ahora(), redirect_uri: q.redirect_uri,
      state: typeof q.state === 'string' ? q.state.slice(0, 500) : undefined, challenge: q.code_challenge, resource,
      tipo: c.tipo, redirect_uris: c.redirect_uris, estado: 'esperando',
    };
    this.pendientesMap.set(p.id, p);
    this.o.avisar(this.vista(p));
    return { id: p.id, codigo: p.codigo, cliente: p.cliente, host: p.host };
  }

  private vista = (p: PendienteInterna): Pendiente => ({ id: p.id, codigo: p.codigo, client_id: p.client_id, cliente: p.cliente, host: p.host, creada: p.creada });
  pendientes() { this.limpiar(); return [...this.pendientesMap.values()].filter((p) => p.estado === 'esperando').map(this.vista); }

  /** Lo decides tú en la app de Orquesta. */
  decidir(id: string, aprobar: boolean) {
    this.limpiar();
    const p = this.pendientesMap.get(id);
    if (!p || p.estado !== 'esperando') throw new Error('Esa solicitud ya no está pendiente.');
    const u = new URL(p.redirect_uri);
    if (aprobar) {
      const code = aleatorio();
      this.codigos.set(code, { client_id: p.client_id, redirect_uri: p.redirect_uri, challenge: p.challenge, resource: p.resource, expira: this.ahora() + CODIGO_MS });
      this.o.db.prepare(`INSERT INTO externo_clientes (client_id, nombre, redirect_uris, tipo, creado, aprobado) VALUES (?, ?, ?, ?, ?, 1)
        ON CONFLICT(client_id) DO UPDATE SET aprobado = 1, nombre = excluded.nombre, redirect_uris = excluded.redirect_uris`)
        .run(p.client_id, p.cliente, JSON.stringify(p.redirect_uris), p.tipo, this.ahora());
      u.searchParams.set('code', code);
      p.estado = 'aprobada';
    } else {
      u.searchParams.set('error', 'access_denied');
      u.searchParams.set('error_description', 'El usuario no ha aprobado la conexión.');
      p.estado = 'rechazada';
    }
    if (p.state !== undefined) u.searchParams.set('state', p.state);
    u.searchParams.set('iss', this.base);
    p.redirect = u.toString();
  }

  /** Lo pregunta la página de /authorize (por POST, con el id en el cuerpo). */
  estado(id: unknown): { estado: 'esperando' | 'aprobada' | 'rechazada' | 'caducada'; redirect?: string } {
    this.limpiar();
    const p = typeof id === 'string' ? this.pendientesMap.get(id) : undefined;
    if (!p) return { estado: 'caducada' };
    return p.estado === 'esperando' ? { estado: 'esperando' } : { estado: p.estado, redirect: p.redirect };
  }

  private emitir(client_id: string, resource: string) {
    const ahora = this.ahora();
    const acceso = aleatorio(), renovacion = aleatorio();
    const ins = this.o.db.prepare('INSERT INTO externo_tokens (hash, client_id, tipo, resource, expira, creado) VALUES (?, ?, ?, ?, ?, ?)');
    ins.run(hash(acceso), client_id, 'access', resource, ahora + ACCESO_S * 1000, ahora);
    ins.run(hash(renovacion), client_id, 'refresh', resource, ahora + RENOVACION_MS, ahora);
    this.o.db.prepare('DELETE FROM externo_tokens WHERE expira < ?').run(ahora);
    return { access_token: acceso, token_type: 'Bearer', expires_in: ACCESO_S, refresh_token: renovacion };
  }

  /** Endpoint /token: canje del código (con PKCE) o renovación (rotando la clave de renovación). */
  async canjear(f: Record<string, any>) {
    this.limpiar();
    if (f.grant_type === 'authorization_code') {
      const c = this.codigos.get(String(f.code ?? ''));
      this.codigos.delete(String(f.code ?? '')); // de un solo uso, aunque falle
      if (!c || c.expira < this.ahora()) throw new ErrorOAuth('invalid_grant', 'Código no válido o caducado.');
      if (f.client_id !== undefined && f.client_id !== c.client_id) throw new ErrorOAuth('invalid_grant', 'El código no es de este cliente.');
      if (f.redirect_uri !== c.redirect_uri) throw new ErrorOAuth('invalid_grant', 'redirect_uri no coincide.');
      const v = String(f.code_verifier ?? '');
      if (!/^[\w.~-]{43,128}$/.test(v) || crypto.createHash('sha256').update(v).digest('base64url') !== c.challenge) throw new ErrorOAuth('invalid_grant', 'PKCE no coincide.');
      if (f.resource !== undefined && this.recursoPedido(f.resource) !== c.resource) throw new ErrorOAuth('invalid_target', 'resource no coincide.');
      return this.emitir(c.client_id, c.resource);
    }
    if (f.grant_type === 'refresh_token') {
      const h = hash(String(f.refresh_token ?? ''));
      const r = this.o.db.prepare('SELECT * FROM externo_tokens WHERE hash = ? AND tipo = ?').get(h, 'refresh') as any;
      if (!r || r.expira < this.ahora() || (f.client_id !== undefined && f.client_id !== r.client_id) || r.resource !== this.recurso) throw new ErrorOAuth('invalid_grant', 'Clave de renovación no válida.');
      this.o.db.prepare('DELETE FROM externo_tokens WHERE hash = ?').run(h);
      return this.emitir(r.client_id, r.resource);
    }
    throw new ErrorOAuth('unsupported_grant_type', 'Solo authorization_code y refresh_token.');
  }

  /** ¿Vale esta clave para la puerta? Devuelve el cliente o null. */
  verificar(token: string): string | null {
    let recurso: string;
    try { recurso = this.recurso; } catch { return null; }
    const r = this.o.db.prepare('SELECT client_id, expira, resource FROM externo_tokens WHERE hash = ? AND tipo = ?').get(hash(String(token)), 'access') as any;
    if (!r || r.expira < this.ahora() || r.resource !== recurso) return null;
    this.o.db.prepare('UPDATE externo_clientes SET ultimo_uso = ? WHERE client_id = ?').run(this.ahora(), r.client_id);
    return r.client_id;
  }

  conexiones() {
    const filas = this.o.db.prepare(`SELECT c.client_id, c.nombre, c.redirect_uris, c.creado, c.ultimo_uso FROM externo_clientes c
      WHERE c.aprobado = 1 AND EXISTS (SELECT 1 FROM externo_tokens t WHERE t.client_id = c.client_id AND t.expira > ?) ORDER BY c.creado`).all(this.ahora()) as any[];
    return filas.map((f) => ({ client_id: f.client_id, cliente: f.nombre, host: (() => { try { return new URL(JSON.parse(f.redirect_uris)[0]).host; } catch { return ''; } })(), desde: f.creado, ultimo_uso: f.ultimo_uso }));
  }

  revocar(client_id: string) {
    this.o.db.prepare('DELETE FROM externo_tokens WHERE client_id = ?').run(client_id);
    this.o.db.prepare('DELETE FROM externo_clientes WHERE client_id = ?').run(client_id);
    this.cacheDocs.delete(client_id);
  }
}
