// Vista previa web: un segundo puerto (solo tailnet, vía `tailscale serve`) que reenvía a un servidor
// de desarrollo local (127.0.0.1:N). El puerto elegido viaja en una cookie; WebSockets incluidos (HMR).
import http, { type IncomingMessage } from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PORT, isAuthed } from './config.ts';
import { acceso, crearPase, dispositivoDePase, seguirConexion, type Acceso } from './dispositivos.ts';
import { SELECTOR_JS } from './selector.ts';

export const PREVIEW_PORT = Number(process.env.ORQ_PREVIEW_PORT || PORT + 1);
const sh = promisify(execFile);
const OWN = new Set([PORT, PREVIEW_PORT]);
const okPort = (n: number) => Number.isInteger(n) && n >= 1024 && n <= 65535 && !OWN.has(n);

const cookies = (req: IncomingMessage) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => {
  const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)];
}));
/** Quita nuestras cookies antes de pasar la petición a la app del usuario. */
const stripOwn = (cookie?: string) => (cookie || '').split(/;\s*/).filter((c) => c && !/^(orq|orqp|orqv)=/.test(c)).join('; ');

/** Quién mira: la web (cookie), o una app nativa con su token la primera vez y con su pase después. */
function quienMira(req: IncomingMessage): Acceso {
  const dispositivo = dispositivoDePase(cookies(req).orqv);
  return dispositivo ? { ok: true, dispositivo } : acceso(req);
}
/** Las cabeceras para la app del usuario: sin nada que dé acceso a Orquesta. */
function paraLaApp(req: IncomingMessage, port: number) {
  const h: http.IncomingHttpHeaders = { ...req.headers, host: `localhost:${port}`, cookie: stripOwn(req.headers.cookie) };
  if (!h.cookie) delete h.cookie;
  if (/^Bearer orq_/i.test(h.authorization || '') || isAuthed({ headers: { authorization: h.authorization } } as IncomingMessage)) delete h.authorization;
  return h;
}

const page = (title: string, msg: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0c0c0e;color:#e8e8ea;font:15px system-ui">
<div style="max-width:360px;text-align:center"><b>${title}</b><p style="color:#9a9aa2;line-height:1.5">${msg}</p></div>`;

/** Puertos que escuchan en esta máquina, con el proceso y su carpeta (para saber de qué proyecto son). */
export async function listPorts() {
  const { stdout } = await sh('ss', ['-ltnpH']).catch(() => ({ stdout: '' }));
  const seen = new Map<number, { port: number; proc: string; pid: number; cwd: string }>();
  for (const line of stdout.split('\n')) {
    const cols = line.trim().split(/\s+/); if (cols.length < 5) continue;
    const local = cols[3]; const port = Number(local.slice(local.lastIndexOf(':') + 1));
    const host = local.slice(0, local.lastIndexOf(':')).replace(/^\[|\]$/g, '');
    if (!okPort(port) || seen.has(port)) continue;
    if (/^claude$|^tailscaled?$/.test(line.match(/users:\(\("([^"]+)"/)?.[1] || '')) continue; // puertos internos de Claude Code o Tailscale
    if (!['127.0.0.1', '0.0.0.0', '*', '::', '::1', 'localhost'].includes(host.replace(/%.*/, ''))) continue;
    const pm = line.match(/users:\(\("([^"]+)",pid=(\d+)/); if (!pm) continue; // procesos de otros usuarios: fuera
    const pid = Number(pm[2]);
    let cwd = ''; try { cwd = fs.readlinkSync(`/proc/${pid}/cwd`); } catch { /* proceso ya cerrado */ }
    seen.set(port, { port, proc: pm[1], pid, cwd });
  }
  return [...seen.values()].sort((a, b) => a.port - b.port);
}

const SELECTOR_TAG = '<script src="/__orquesta/selector.js"></script>';
/** Añade el selector de elementos a una página: justo tras <head>, o al principio si no tiene. */
export function inyectarSelector(html: string) {
  if (html.includes(SELECTOR_TAG)) return html;
  const m = html.match(/<head(\s[^>]*)?>/i);
  return m ? html.slice(0, m.index! + m[0].length) + SELECTOR_TAG + html.slice(m.index! + m[0].length) : SELECTOR_TAG + html;
}

export function crearPreview() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    const quien = quienMira(req);
    if (!quien.ok) { res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page('Vista previa', 'Abre la vista previa desde Orquesta (inicia sesión allí primero).')); }
    // /__orquesta/puerto/5173 → fija el puerto y entra en la raíz de la app.
    const m = url.pathname.match(/^\/__orquesta\/puerto\/(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (!okPort(n)) { res.writeHead(400); return res.end('Puerto no válido'); }
      const secure = req.headers['x-forwarded-proto'] === 'https' || req.headers['tailscale-user-login'] ? '; Secure' : '';
      res.writeHead(302, { Location: url.searchParams.get('ruta') || '/', 'Set-Cookie': [`orqp=${n}`, ...(quien.dispositivo ? [`orqv=${crearPase(quien.dispositivo)}`] : [])].map((c) => `${c}; Path=/; HttpOnly; SameSite=Lax${secure}`), 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (url.pathname === '/__orquesta/selector.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(SELECTOR_JS);
    }
    const port = Number(cookies(req).orqp);
    if (!okPort(port)) { res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page('Vista previa', 'Elige qué servidor ver desde el panel de la sesión.')); }
    const headers = paraLaApp(req, port);
    delete headers['accept-encoding']; // sin comprimir: es local, y así se puede inyectar el selector
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers }, (r) => {
      const esHtml = /text\/html/i.test(String(r.headers['content-type'] || '')) && !r.headers['content-encoding'] && req.method !== 'HEAD';
      if (!esHtml) { res.writeHead(r.statusCode || 502, r.headers); return r.pipe(res); }
      const trozos: Buffer[] = [];
      r.on('data', (c) => trozos.push(c));
      r.on('end', () => {
        const body = Buffer.from(inyectarSelector(Buffer.concat(trozos).toString('utf8')));
        const h = { ...r.headers, 'content-length': String(body.length) };
        delete h['transfer-encoding'];
        res.writeHead(r.statusCode || 502, h); res.end(body);
      });
      r.on('error', () => res.destroy());
    });
    up.on('error', () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page(`Nada en el puerto ${port}`, 'El servidor de desarrollo no responde. ¿Está arrancado? Recarga cuando lo esté.'));
    });
    req.pipe(up);
  });

  server.on('upgrade', (req, socket, head) => {
    const port = Number(cookies(req).orqp);
    const quien = quienMira(req);
    if (!quien.ok || !okPort(port)) return socket.destroy();
    if (quien.dispositivo) seguirConexion(quien.dispositivo, socket);
    const up = net.connect(port, '127.0.0.1', () => {
      const h = paraLaApp(req, port);
      let raw = `${req.method} ${req.url} HTTP/1.1\r\n`;
      for (const [k, v] of Object.entries(h)) if (v !== undefined && v !== '') for (const x of Array.isArray(v) ? v : [v]) raw += `${k}: ${x}\r\n`;
      up.write(raw + '\r\n'); if (head?.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
    });
    up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
  });

  return server;
}

export function startPreview() {
  crearPreview().listen(PREVIEW_PORT, '127.0.0.1', () => console.log(`Vista previa en 127.0.0.1:${PREVIEW_PORT}`));
}
