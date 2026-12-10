// Servidor MCP "orquesta" (HTTP, JSON-RPC): herramientas para que una sesión dirija a otras.
// Cada sesión lo recibe con --mcp-config y su propio token en la URL, así sabemos quién llama.
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as S from './sessions.ts';
import { q } from './db.ts';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MAX_DEPTH = 2; // directora → hija → nieta como mucho

const TOOLS = [
  {
    name: 'crear_sesion',
    description: 'Crea una sesión hija (de Claude Code u otro agente) que trabaja en paralelo en una tarea concreta. Devuelve su id. Cuando termine recibirás automáticamente un mensaje [Orquesta] con su resultado; no hace falta que preguntes en bucle.',
    inputSchema: {
      type: 'object', required: ['nombre', 'tarea'],
      properties: {
        nombre: { type: 'string', description: 'Nombre corto y claro, en español (p. ej. «Tests del login»).' },
        tarea: { type: 'string', description: 'Instrucciones completas y autosuficientes: la hija no ve tu conversación.' },
        carpeta: { type: 'string', description: 'Carpeta de trabajo. Por defecto, la tuya.' },
        modelo: { type: 'string', description: 'Con Claude Code: opus, sonnet o haiku (por defecto, el tuyo; haiku para tareas mecánicas). Con otro agente, el id de modelo que use ese agente (p. ej. xai/grok-4.7 en OpenCode).' },
        agente: { type: 'string', enum: ['claude', 'antigravity', 'codex', 'opencode'], description: 'Qué agente hace la tarea. Por defecto, Claude Code. Usa otro solo si el usuario lo pide o si está configurado en Servidor → Agentes.' },
        proveedor: { type: 'string', enum: ['openrouter', 'xai', 'openai'], description: 'Clave de API con la que trabaja (opcional). OpenCode necesita una: xai para Grok.' },
        razonamiento: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max'] },
        modo: { type: 'string', enum: ['default', 'acceptEdits', 'plan', 'auto'], description: 'Permisos. Por defecto, los tuyos.' },
        rama_propia: { type: 'boolean', description: 'Trabaja en su propia rama de git (copia aparte de la carpeta). Úsalo cuando varias hijas vayan a editar el mismo proyecto a la vez, para que no se pisen. Luego tendrás que llevar cada rama a la principal.' },
      },
    },
  },
  { name: 'listar_sesiones', description: 'Lista tus sesiones hijas con su estado (trabajando, te necesita, terminada…).', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'estado', description: 'Estado detallado de una hija: qué está haciendo, si espera permiso del usuario y su último mensaje.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  },
  {
    name: 'enviar', description: 'Envía un mensaje a una hija (si está ocupada, se entrega al terminar su paso actual).',
    inputSchema: { type: 'object', required: ['id', 'mensaje'], properties: { id: { type: 'string' }, mensaje: { type: 'string' } } },
  },
  {
    name: 'resultado', description: 'Último mensaje completo de una hija (normalmente su resumen final).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  },
  {
    name: 'parar', description: 'Interrumpe lo que esté haciendo una hija. Con cerrar=true además cierra su agente.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, cerrar: { type: 'boolean' } } },
  },
  {
    name: 'avisar', description: 'Manda un aviso breve al móvil del usuario (úsalo solo para algo que de verdad deba saber ya).',
    inputSchema: { type: 'object', required: ['mensaje'], properties: { mensaje: { type: 'string' } } },
  },
];

const ESTADO: Record<string, string> = { starting: 'arrancando', idle: 'en reposo', working: 'trabajando', needs_you: 'esperando al usuario', ended: 'cerrada', queued: 'en cola' };

function depth(s: S.Session) {
  let d = 0, cur: string | null = s.row.parent_id;
  while (cur && d < 10) { d++; cur = q.session(cur)?.parent_id || null; }
  return d;
}
const resolveChild = (me: S.Session, id: string) => {
  const c = [...S.sessions.values()].find((x) => x.id === id || x.id.startsWith(id));
  if (!c) throw new Error(`No existe la sesión ${id}`);
  // Solo puedes manejar a tus descendientes.
  let p: string | null = c.row.parent_id;
  while (p) { if (p === me.id) return c; p = q.session(p)?.parent_id || null; }
  throw new Error('Esa sesión no es hija tuya');
};
/** Último mensaje de la hija, sea de Claude Code (transcript) o de un agente ACP (sus mensajes guardados). */
export const ultimoMensaje = (s: S.Session) => [...S.sessionItems(s)].reverse().find((i) => i.kind === 'assistant')?.text || '';
const brief = (c: S.Session) => ({
  id: c.id, nombre: c.row.name, estado: ESTADO[c.status] || c.status,
  pendiente: c.pending.size ? [...c.pending.values()].map((p) => `${p.view.kind}: ${p.view.tool}`).join(', ') : undefined,
});

async function call(me: S.Session, name: string, a: any): Promise<string> {
  switch (name) {
    case 'crear_sesion': {
      if (depth(me) >= MAX_DEPTH) throw new Error('Ya estás en el nivel máximo de anidación: haz la tarea tú directamente.');
      const c = await S.createSession({
        projectId: me.row.project_id || undefined, cwd: a.carpeta || me.row.cwd, name: String(a.nombre || '').slice(0, 80),
        prompt: String(a.tarea || ''), effort: a.razonamiento || undefined, parentId: me.id, branch: !!a.rama_propia,
        // El modelo y el modo de la directora solo se heredan si la hija usa el mismo agente.
        agent: a.agente || undefined, provider: a.proveedor || undefined,
        model: a.modelo || ((a.agente || 'claude') === me.agent ? me.row.model : null) || undefined,
        mode: a.modo || ((a.agente || 'claude') === me.agent ? me.row.mode : null) || undefined,
      });
      return JSON.stringify({ id: c.id, nombre: c.row.name, estado: ESTADO[c.status] || c.status, ...(c.rama ? { rama: c.rama.branch, carpeta: c.row.cwd } : {}), nota: 'Te avisaré con un mensaje [Orquesta] cuando termine.' });
    }
    case 'listar_sesiones': {
      const kids = [...S.sessions.values()].filter((x) => x.row.parent_id === me.id);
      return JSON.stringify(kids.map(brief));
    }
    case 'estado': {
      const c = resolveChild(me, a.id);
      const tools = S.sessionItems(c).filter((i) => i.kind === 'tool');
      const lastTool = tools[tools.length - 1];
      return JSON.stringify({ ...brief(c), ultimo_paso: lastTool ? `${lastTool.name}${lastTool.done ? '' : ' (en curso)'}` : undefined, ultimo_mensaje: ultimoMensaje(c).slice(-1500) });
    }
    case 'enviar': { const c = resolveChild(me, a.id); await S.send(c, String(a.mensaje || '')); return 'Enviado.'; }
    case 'resultado': { const c = resolveChild(me, a.id); return ultimoMensaje(c) || '(todavía no ha escrito nada)'; }
    case 'parar': {
      const c = resolveChild(me, a.id);
      if (a.cerrar) await S.kill(c); else await S.interrupt(c);
      return a.cerrar ? 'Cerrada.' : 'Interrumpida.';
    }
    case 'avisar': S.bus.emit('push', me, String(a.mensaje || '').slice(0, 200)); return 'Aviso enviado.';
  }
  throw new Error(`Herramienta desconocida: ${name}`);
}

const out = (res: ServerResponse, code: number, body?: unknown) => {
  if (body === undefined) { res.writeHead(code); res.end(); return; }
  res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
};

export async function handleMcp(me: S.Session, req: IncomingMessage, res: ServerResponse, raw: string) {
  if (req.method !== 'POST') return out(res, 405);
  let msg: any;
  try { msg = JSON.parse(raw); } catch { return out(res, 400, { jsonrpc: '2.0', error: { code: -32700, message: 'JSON inválido' } }); }
  if (msg.id === undefined || msg.id === null) return out(res, 202); // notificación
  const ok = (result: unknown) => out(res, 200, { jsonrpc: '2.0', id: msg.id, result });
  const err = (code: number, message: string) => out(res, 200, { jsonrpc: '2.0', id: msg.id, error: { code, message } });
  switch (msg.method) {
    case 'initialize': {
      const v = msg.params?.protocolVersion;
      return ok({
        protocolVersion: VERSIONS.includes(v) ? v : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'orquesta', version: '1.0.0' },
        instructions: 'Orquesta: crea y coordina sesiones hijas (Claude Code, Codex, Antigravity u OpenCode) que trabajan en paralelo y que el usuario ve en su app.',
      });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      try {
        const text = await call(me, msg.params?.name, msg.params?.arguments || {});
        return ok({ content: [{ type: 'text', text }] });
      } catch (e: any) {
        return ok({ content: [{ type: 'text', text: e.message }], isError: true });
      }
    }
    default: return err(-32601, `Método no soportado: ${msg.method}`);
  }
}
