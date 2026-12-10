// Puerta externa: un servidor aparte, solo en 127.0.0.1, que es lo único que se publica a internet (con ngrok o Cloudflare).
// Habla MCP por HTTP (JSON-RPC por POST) para que tu agente personal (Meta Muse, Instinct…) encargue trabajo,
// y el inicio de sesión OAuth que pide la especificación de MCP (oauth.ts).
//
// Privacidad y seguridad:
// - Rutas: POST /mcp, los metadatos de /.well-known, POST /register, GET /authorize, POST /authorize/estado y POST /token.
//   Todo lo demás, 404.
// - Nada de datos en la URL (los túneles guardan las rutas): solo /authorize lleva parámetros, y son los del protocolo OAuth.
// - Sin clave válida (Bearer) no se hace nada en /mcp.
// - No se escribe NADA de lo que llega en los registros: ni cuerpo, ni argumentos, ni claves, ni errores con su texto.
// - Las reglas de lo que se puede hacer viven en externo.ts (modo plan, proyectos permitidos, solo sus encargos…).
import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { HERRAMIENTAS_EXTERNAS, llamarExterno, type DepsExterno } from './externo.ts';
import { ErrorOAuth, type AutorizacionExterna } from './oauth.ts';

export const PUERTA_PORT = Number(process.env.ORQ_PUERTA_PORT || 18112);
const VERSIONES = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MAX_CUERPO = 64 * 1024;
const CORTE = 1024 * 1024; // pasado esto ni se sigue leyendo
const CUENTAN = new Set(['proponer_tarea', 'enviar']);

export type OpcionesPuerta = {
  deps: DepsExterno;
  oauth?: AutorizacionExterna;
  /** Para pruebas: si no se da, vale lo que diga oauth.verificar. */
  /** Devuelve el asistente (client_id) dueño de la clave, o null si no vale. */
  verificarToken?: (t: string) => string | boolean | null;
  limitePorHora?: number;
};

const salir = (res: ServerResponse, code: number, body?: unknown, extra: Record<string, string> = {}) => {
  if (res.headersSent) return;
  if (body === undefined) { res.writeHead(code, { 'Cache-Control': 'no-store', ...extra }); res.end(); return; }
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(body));
};

/** Lee el cuerpo hasta MAX_CUERPO; si se pasa, lo descarta (sin guardarlo) y devuelve null. */
const leer = (req: IncomingMessage) => new Promise<string | null>((ok) => {
  const trozos: Buffer[] = []; let n = 0; let grande = false;
  req.on('data', (c: Buffer) => {
    n += c.length;
    if (n > MAX_CUERPO) { grande = true; trozos.length = 0; if (n > CORTE) req.destroy(); return; }
    trozos.push(c);
  });
  req.on('end', () => ok(grande ? null : Buffer.concat(trozos).toString('utf8')));
  req.on('error', () => ok(null));
  req.on('close', () => { if (grande) ok(null); });
});

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Página de /authorize: sin contraseña ni botones; enseña el código y espera a que apruebes en la app. */
function pagina(res: ServerResponse, status: number, cuerpo: string, script = '') {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'`,
  });
  res.end(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orquesta</title>
<style>body{font-family:system-ui,sans-serif;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}main{max-width:26rem;padding:2rem;text-align:center}
.codigo{font-size:3rem;letter-spacing:.4rem;font-weight:600;margin:1rem 0}.suave{color:#aaa;font-size:.95rem}b{color:#fff}</style></head>
<body><main>${cuerpo}</main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`);
}

const SCRIPT_ESPERA = `
const id = document.querySelector('[data-id]').dataset.id, txt = document.getElementById('txt');
async function mirar() {
  try {
    const r = await fetch('/authorize/estado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    const e = await r.json();
    if (e.redirect) { txt.textContent = e.estado === 'aprobada' ? 'Aprobada. Volviendo…' : 'Rechazada. Volviendo…'; location.replace(e.redirect); return; }
    if (e.estado === 'caducada') { txt.textContent = 'La solicitud ha caducado. Vuelve a conectar desde tu agente.'; return; }
  } catch {}
  setTimeout(mirar, 2000);
}
mirar();`;

export function manejadorPuerta(o: OpcionesPuerta) {
  const limite = o.limitePorHora ?? 20;
  const usos: number[] = [];
  const cabeHoy = () => { const h = Date.now() - 3600e3; while (usos.length && usos[0] < h) usos.shift(); return usos.length < limite; };
  const verificar = o.verificarToken ?? ((t: string) => o.oauth?.verificar(t) ?? null);
  const metadatosUrl = () => { try { return o.oauth ? `${o.oauth.metadatosServidor().issuer}/.well-known/oauth-protected-resource` : null; } catch { return null; } };
  const errorOAuth = (res: ServerResponse, e: unknown) => {
    if (e instanceof ErrorOAuth) return salir(res, e.status, { error: e.error, error_description: e.descripcion });
    return salir(res, 500, { error: 'server_error' });
  };

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = req.url || '/';
      const corte = url.indexOf('?');
      const ruta = corte < 0 ? url : url.slice(0, corte);
      const query = corte < 0 ? '' : url.slice(corte + 1);
      const metodo = req.method || 'GET';

      // ---------- inicio de sesión (OAuth) ----------
      if (o.oauth && (ruta.startsWith('/.well-known/') || ['/register', '/authorize', '/authorize/estado', '/token'].includes(ruta))) {
        if (query && ruta !== '/authorize') return salir(res, 400, { error: 'invalid_request', error_description: 'Nada de datos en la URL.' });
        if (metodo === 'GET' && (ruta === '/.well-known/oauth-protected-resource' || ruta === '/.well-known/oauth-protected-resource/mcp')) {
          try { return salir(res, 200, o.oauth.metadatosRecurso()); } catch (e) { return errorOAuth(res, e); }
        }
        if (metodo === 'GET' && (ruta === '/.well-known/oauth-authorization-server' || ruta === '/.well-known/openid-configuration')) {
          try { return salir(res, 200, o.oauth.metadatosServidor()); } catch (e) { return errorOAuth(res, e); }
        }
        if (metodo === 'GET' && ruta === '/authorize') {
          const q = Object.fromEntries(new URLSearchParams(query));
          try {
            const p = await o.oauth.iniciar(q);
            return pagina(res, 200, `<div data-id="${esc(p.id)}" hidden></div>
<h1>Conectar con Orquesta</h1>
<p><b>${esc(p.cliente)}</b> <span class="suave">(${esc(p.host)})</span> quiere encargar trabajo a tu Orquesta.</p>
<p>Abre la app de Orquesta y aprueba la conexión que lleva este código:</p>
<div class="codigo">${esc(p.codigo)}</div>
<p id="txt" class="suave">Esperando a que la apruebes en Orquesta…</p>
<p class="suave">Si no has sido tú, recházala en Orquesta o cierra esta página.</p>`, SCRIPT_ESPERA);
          } catch (e) {
            const d = e instanceof ErrorOAuth ? e.descripcion : 'No se pudo iniciar la conexión.';
            return pagina(res, e instanceof ErrorOAuth ? e.status : 500, `<h1>No se puede conectar</h1><p>${esc(d)}</p>`);
          }
        }
        if (metodo !== 'POST') return salir(res, 405, undefined, { Allow: 'POST' });
        const raw = await leer(req);
        if (raw === null) return salir(res, 413);
        if (ruta === '/register') {
          let b: any; try { b = JSON.parse(raw || '{}'); } catch { return salir(res, 400, { error: 'invalid_client_metadata' }); }
          try { return salir(res, 201, o.oauth.registrar(b)); } catch (e) { return errorOAuth(res, e); }
        }
        if (ruta === '/authorize/estado') {
          let b: any; try { b = JSON.parse(raw || '{}'); } catch { b = {}; }
          return salir(res, 200, o.oauth.estado(b?.id));
        }
        if (ruta === '/token') {
          const f = Object.fromEntries(new URLSearchParams(raw));
          try { return salir(res, 200, await o.oauth.canjear(f)); } catch (e) { return errorOAuth(res, e); }
        }
        return salir(res, 404);
      }

      // ---------- MCP ----------
      if (ruta !== '/mcp') return salir(res, 404);
      if (query) return salir(res, 400, { error: 'Nada de datos en la URL: van en el cuerpo.' });
      if (metodo !== 'POST') return salir(res, 405, undefined, { Allow: 'POST' });

      const m = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i);
      const quien = m ? verificar(m[1]) : null;
      if (!quien) {
        req.resume();
        const meta = metadatosUrl();
        return salir(res, 401, { error: 'Falta una clave válida.' }, { 'WWW-Authenticate': meta ? `Bearer resource_metadata="${meta}"` : 'Bearer realm="orquesta"' });
      }

      const raw = await leer(req);
      if (raw === null) return salir(res, 413);
      let msg: any;
      try { msg = JSON.parse(raw); } catch { return salir(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }); }
      if (msg?.id === undefined || msg.id === null) return salir(res, 202); // notificación
      const ok = (result: unknown) => salir(res, 200, { jsonrpc: '2.0', id: msg.id, result });

      switch (msg.method) {
        case 'initialize': {
          const v = msg.params?.protocolVersion;
          return ok({
            protocolVersion: VERSIONES.includes(v) ? v : VERSIONES[0],
            capabilities: { tools: {} },
            serverInfo: { name: 'orquesta', version: '1.0.0' },
            instructions: 'Orquesta ejecuta trabajo de programación en los proyectos del usuario. Usa «proyectos» para ver dónde puedes encargar, «proponer_tarea» para encargar y «estado»/«resultado» para seguirlo. Orquesta no te avisa cuando un encargo termina: consulta «estado» o «mis_encargos» cuando el usuario pregunte. Su «situacion» distingue terminado de fallado (con el motivo en «fallo») y, si está «esperando», «espera» dice si es un plan, un permiso o una pregunta y su texto: cuéntaselo al usuario y recuérdale que eso se resuelve en su app de Orquesta. Solo ves tus propios encargos. Cuenta al usuario lo que diga cada respuesta, sin inventar pasos (p. ej. no digas que tiene que aprobar un plan si la respuesta no lo dice). Usa Claude Code salvo que el usuario pida otro agente o modelo.',
          });
        }
        case 'ping': return ok({});
        case 'tools/list': return ok({ tools: HERRAMIENTAS_EXTERNAS });
        case 'tools/call': {
          const nombre = String(msg.params?.name || '');
          try {
            if (CUENTAN.has(nombre)) { if (!cabeHoy()) throw new Error(`Demasiados encargos: como mucho ${limite} por hora. Prueba más tarde.`); usos.push(Date.now()); }
            const text = await llamarExterno(nombre, msg.params?.arguments, o.deps, typeof quien === 'string' ? quien : undefined);
            return ok({ content: [{ type: 'text', text }] });
          } catch (e: any) {
            return ok({ content: [{ type: 'text', text: String(e?.message || 'No se pudo hacer.') }], isError: true });
          }
        }
        default: return salir(res, 200, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Método no soportado' } });
      }
    } catch {
      // Sin registrar nada: podría llevar datos de la petición.
      return salir(res, 500);
    }
  };
}

/** Arranca la puerta en 127.0.0.1 (nunca en otras interfaces: el túnel llega desde la propia máquina). */
export function abrirPuerta(o: OpcionesPuerta, port = PUERTA_PORT) {
  const srv = http.createServer(manejadorPuerta(o));
  srv.on('clientError', (_e, socket) => socket.destroy());
  srv.on('error', (e: any) => console.error(`Puerta externa: no se pudo abrir el puerto ${port} (${e?.code || 'error'})`));
  srv.listen(port, '127.0.0.1', () => console.log(`Puerta externa en 127.0.0.1:${port}`));
  return srv;
}
