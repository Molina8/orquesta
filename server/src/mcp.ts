// Servidor MCP "orquesta" (HTTP, JSON-RPC): herramientas para que una sesión dirija a otras.
// Cada sesión lo recibe con --mcp-config y su propio token en la URL, así sabemos quién llama.
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { inside } from './config.ts';
import * as S from './sessions.ts';
import { db, q } from './db.ts';
import { falloDe } from './externo.ts';
import * as B from './boveda.ts';
import * as BT from './batutas.ts';
import { zona } from './zona.ts';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MAX_DEPTH = 2; // directora → hija → nieta como mucho

export const TOOLS = [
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
        rama_propia: { type: 'boolean', description: 'Trabaja en su propia rama de git (copia aparte de la carpeta). Úsalo cuando varias hijas vayan a editar el mismo proyecto a la vez, para que no se pisen. Cada hija abrirá su pull request; tú las revisas y el usuario valida antes de fusionar. En el chat de una batuta ya es así por defecto si la carpeta es un repositorio git.' },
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
    name: 'parar', description: 'Interrumpe lo que esté haciendo una hija. Con cerrar=true además cierra su agente, pero la hija SIGUE en la lista del usuario: para quitarla usa `archivar`.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, cerrar: { type: 'boolean' } } },
  },
  {
    name: 'archivar', description: 'Quita hijas tuyas de Orquesta (lo que el usuario suele llamar borrarlas, quitarlas o limpiarlas): cierra su agente y desaparecen de la lista, con sus propias hijas. La conversación queda en Historial y su rama no se toca. Pasa un id, o todas=true para quitarlas todas.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, todas: { type: 'boolean' } } },
  },
  {
    name: 'pedir_secreto',
    description: 'Pide al usuario una contraseña, clave de API o token con un formulario seguro de Orquesta. Nunca pidas secretos en el chat: usa esto. Tú no verás el valor: Orquesta lo guarda cifrado en su bóveda y, si el usuario quiere, lo escribe en el .env de tu carpeta (que añade a .gitignore). Después, úsalo desde el código leyendo la variable de entorno; no intentes leer ni mostrar el valor. Espera a que el usuario responda.',
    inputSchema: {
      type: 'object', required: ['nombre', 'motivo'],
      properties: {
        nombre: { type: 'string', description: 'Nombre de la variable de entorno, p. ej. STRIPE_SECRET_KEY.' },
        motivo: { type: 'string', description: 'Para qué lo necesitas, en una frase y en español. Lo verá el usuario.' },
        donde: { type: 'string', description: 'Dónde se consigue (opcional), p. ej. una URL del panel del servicio.' },
      },
    },
  },
  {
    name: 'avisar', description: 'Manda un aviso breve al móvil del usuario (úsalo solo para algo que de verdad deba saber ya).',
    inputSchema: { type: 'object', required: ['mensaje'], properties: { mensaje: { type: 'string' } } },
  },
];

/** Herramientas que solo ven las sesiones de una batuta: su cuaderno, sus rutinas y sus skills. */
export const TOOLS_BATUTA = [
  {
    name: 'cuaderno_apuntar',
    description: 'Apunta en tu cuaderno de batuta algo que te servirá en próximos trabajos (cómo está montado algo, qué falló y cómo se arregló, una preferencia del usuario). Una frase. Nunca datos personales ni secretos.',
    inputSchema: { type: 'object', required: ['nota'], properties: { nota: { type: 'string', description: `La nota, en español (máximo ${BT.MAX_NOTA} caracteres).` } } },
  },
  { name: 'cuaderno_leer', description: 'Tu cuaderno de batuta, al día (incluye lo que apuntaron tus rutinas después de que empezara esta conversación).', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'rutinas_recientes', description: 'Cómo fueron tus últimas rutinas (tareas programadas): cuándo, cómo acabaron y su resumen. Úsalo cuando el usuario pregunte qué hiciste a tu hora.',
    inputSchema: { type: 'object', properties: { cuantas: { type: 'number', description: 'Cuántas (por defecto 8, máximo 20).' } } },
  },
  {
    name: 'rutinas_programadas', description: 'Tus rutinas (tareas programadas de Orquesta): id, nombre, días, hora, si está activa, cuándo fue la última vez y el encargo.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'rutina_guardar',
    description: 'Crea una rutina tuya (o cambia una que ya tengas, pasando su id): a esa hora, Orquesta abre una conversación nueva tuya con el encargo y la hace sola. El usuario la ve en tu panel y en tu ficha. Úsala siempre para programar trabajo; no uses las tareas programadas de Claude Code (CronCreate, /schedule, /loop), que el usuario no ve y se pierden.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Para cambiar una que ya existe. Sin id, se crea una nueva. Al cambiarla, lo que no pases se queda como estaba.' },
        nombre: { type: 'string', description: 'Nombre corto (p. ej. «Informe semanal»).' },
        encargo: { type: 'string', description: 'El encargo completo y autosuficiente: la rutina no ve este chat. Qué hacer, dónde, qué no tocar y cuándo avisar al usuario.' },
        dias: { description: 'Qué días: ["lunes","miércoles"], "lunes, miércoles y viernes", "laborables", "todos los días" o números (0 = domingo).', anyOf: [{ type: 'string' }, { type: 'array', items: {} }] },
        hora: { type: 'string', description: 'Hora del usuario en HH:MM (p. ej. 09:00), tal como la dice: no la conviertas a UTC.' },
        activa: { type: 'boolean', description: 'false para dejarla en pausa (por defecto, activa).' },
      },
    },
  },
  {
    name: 'rutina_borrar', description: 'Borra una de tus rutinas (su id sale en `rutinas_programadas`). Hazlo solo si el usuario lo pide.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  },
  {
    name: 'skills_propias', description: 'Tus skills propias (procedimientos que guardaste para repetirlos igual): nombre, cuándo usarla y su contenido.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'skill_guardar',
    description: 'Crea una skill tuya (o la reescribe si ya existe con ese nombre): un procedimiento que repites, explicado paso a paso para hacerlo igual la próxima vez. Se carga sola cuando hace falta en tu chat y en tus rutinas. Úsala en lugar de crear archivos en .claude/skills a mano.',
    inputSchema: {
      type: 'object', required: ['nombre', 'descripcion', 'contenido'],
      properties: {
        nombre: { type: 'string', description: 'En minúsculas, con números y guiones (p. ej. publicar-blog).' },
        descripcion: { type: 'string', description: 'Una frase: cuándo debe usarse (es lo que decide que se cargue).' },
        contenido: { type: 'string', description: 'Las instrucciones en Markdown: pasos, archivos, comprobaciones y qué no tocar. Sin secretos ni datos personales.' },
      },
    },
  },
  {
    name: 'skill_borrar', description: 'Borra una de tus skills. Hazlo solo si el usuario lo pide o si la sustituyes por otra.',
    inputSchema: { type: 'object', required: ['nombre'], properties: { nombre: { type: 'string' } } },
  },
  {
    name: 'cuaderno_olvidar', description: 'Borra de tu cuaderno una nota que ya no vale (su id va entre paréntesis en tus instrucciones).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  },
];

/** Las herramientas que ve una sesión: las de todas y, si es de una batuta, las suyas. */
export const herramientas = (r: { batuta_id?: string | null }) => (r.batuta_id ? [...TOOLS, ...TOOLS_BATUTA] : TOOLS);

/** Formulario de secretos: espera a que el usuario lo rellene en Orquesta. Devuelve el texto para el agente, sin el valor. */
export function pedirSecreto(me: S.Session, a: any, alCerrar?: (f: () => void) => void): Promise<string> {
  const nombre = String(a.nombre || '').trim();
  try { B.validar(nombre); } catch (e) { return Promise.reject(e); }
  const proyecto = me.row.project_id || null;
  const input = {
    nombre, motivo: String(a.motivo || '').slice(0, 300), donde: a.donde ? String(a.donde).slice(0, 300) : undefined,
    carpeta: me.row.cwd, proyecto, guardado: B.leer(nombre, proyecto) !== null,
  };
  return new Promise((ok, ko) => {
    const retirar = S.addPendingFn(me, 'secreto', input, (d: { behavior?: string; message?: string; valor?: string; usar?: boolean; ambito?: string; env?: boolean }) => {
      if (d.behavior === 'deny') return ok(`El usuario no ha querido dar ${nombre}${d.message ? `: ${d.message}` : ''}. No lo pidas en el chat; sigue sin él o pregúntale qué prefiere.`);
      try {
        const valor = d.usar ? B.leer(nombre, proyecto) : String(d.valor || '');
        if (!valor) throw new Error('No hay ningún valor guardado con ese nombre');
        const ambito = d.ambito === 'todos' || !proyecto ? null : proyecto;
        if (!d.usar) B.guardar({ nombre, valor, proyecto: ambito, nota: input.motivo });
        const env = d.env !== false;
        if (env) B.escribirEnv(me.row.cwd, nombre, valor);
        ok(`Listo: el usuario ${d.usar ? 'ha dado' : 'ha guardado'} ${nombre} ${d.usar ? 'desde' : 'en'} la bóveda de Orquesta` + (env ? ` y en ${me.row.cwd}/.env (ignorado por git).` : '. No está en ningún archivo de tu carpeta: si lo necesitas allí, díselo al usuario.')
          + ' Tú no conoces su valor: úsalo leyendo la variable de entorno desde el código y no intentes leerlo, imprimirlo ni copiarlo en otros archivos o mensajes.');
      } catch (e) { ko(e); }
    });
    alCerrar?.(() => { retirar(); ko(new Error('Petición cancelada')); });
  });
}

/** Últimas rutinas de una batuta (también las archivadas), con cómo acabaron y su último mensaje. */
function rutinasDe(batutaId: string, n: number) {
  const filas = db.prepare('SELECT id, name, created_at FROM sessions WHERE batuta_id = ? AND batuta_rutina IS NOT NULL ORDER BY created_at DESC LIMIT ?').all(batutaId, n) as { id: string; name: string; created_at: number }[];
  return filas.map((f) => {
    const s = S.sessions.get(f.id);
    const items = s ? S.sessionItems(s) : [];
    return { nombre: f.name, cuando: new Date(f.created_at).toLocaleString('es-ES'), estado: s ? ESTADO[s.status] || s.status : 'archivada', fallo: falloDe(items) || undefined, resumen: s ? ultimoMensaje(s).slice(-800) : undefined };
  });
}

const proximaVez = (t: BT.Tarea) => BT.proxima(t)?.toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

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

/**
 * Con qué se crea una hija. Queda en el proyecto que contiene su carpeta (así se ve en Proyectos donde trabaja).
 * Una batuta solo puede lanzarlas en sus proyectos; las de su chat trabajan en su propia rama si la carpeta es un repositorio git.
 */
export function opcionesDeHija(me: S.Session, a: any): S.CreateOpts {
  const b = me.row.batuta_id ? BT.batuta(me.row.batuta_id) : undefined;
  let projectId = me.row.project_id || undefined;
  let cwd: string;
  if (b) {
    const suyos = b.proyectos.map((id) => q.project(id)).filter((p) => !!p).map((p) => p!);
    cwd = path.resolve(a.carpeta || suyos[0]?.path || me.row.cwd);
    projectId = BT.proyectoDeHija(cwd, suyos).id;
  } else {
    cwd = path.resolve(a.carpeta || me.row.cwd);
    const dueño = a.carpeta ? q.projects().filter((p) => p.path === cwd || inside(cwd, p.path)).sort((x, y) => y.path.length - x.path.length)[0] : undefined;
    if (dueño) projectId = dueño.id;
  }
  const branch: boolean | 'auto' = a.rama_propia !== undefined ? !!a.rama_propia : BT.esChatDeBatuta(me.row) ? 'auto' : false;
  return {
    projectId, cwd, name: String(a.nombre || '').slice(0, 80),
    prompt: String(a.tarea || ''), effort: a.razonamiento || undefined, parentId: me.id, branch,
    // El modelo y el modo de la directora solo se heredan si la hija usa el mismo agente.
    agent: a.agente || undefined, provider: a.proveedor || undefined,
    model: a.modelo || ((a.agente || 'claude') === me.agent ? me.row.model : null) || undefined,
    mode: a.modo || ((a.agente || 'claude') === me.agent ? me.row.mode : null) || undefined,
  };
}

async function call(me: S.Session, name: string, a: any, alCerrar?: (f: () => void) => void): Promise<string> {
  switch (name) {
    case 'pedir_secreto': return pedirSecreto(me, a, alCerrar);
    case 'crear_sesion': {
      if (depth(me) >= MAX_DEPTH) throw new Error('Ya estás en el nivel máximo de anidación: haz la tarea tú directamente.');
      const c = await S.createSession(opcionesDeHija(me, a));
      const proyecto = c.row.project_id ? q.project(c.row.project_id)?.name : undefined;
      return JSON.stringify({ id: c.id, nombre: c.row.name, estado: ESTADO[c.status] || c.status, proyecto, ...(c.rama ? { rama: c.rama.branch, carpeta: c.row.cwd } : {}), nota: 'Te avisaré con un mensaje [Orquesta] cuando termine.' });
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
    case 'archivar': {
      if (!a.id && a.todas !== true) throw new Error('Di qué hija (id) o pasa todas=true');
      const hijasDe = (id: string) => [...S.sessions.values()].filter((x) => x.row.parent_id === id);
      const lista = a.id ? [resolveChild(me, String(a.id))] : hijasDe(me.id);
      let n = 0;
      // Primero las de más abajo, para que ninguna se quede sin madre en la lista.
      const quitar = async (s: S.Session) => { for (const h of hijasDe(s.id)) await quitar(h); await S.archive(s); n++; };
      for (const c of lista) await quitar(c);
      return n ? `${n === 1 ? 'Quitada 1 sesión' : `Quitadas ${n} sesiones`} de la lista. Siguen en Historial.` : 'No tienes ninguna hija en la lista.';
    }
    case 'avisar': S.bus.emit('push', me, String(a.mensaje || '').slice(0, 200)); return 'Aviso enviado.';
    case 'rutinas_programadas': case 'rutina_guardar': case 'rutina_borrar': {
      const b = me.row.batuta_id ? BT.batuta(me.row.batuta_id) : undefined;
      if (!b) throw new Error('Esta sesión no es de ninguna batuta: no tiene rutinas.');
      if (name === 'rutinas_programadas') {
        const ts = BT.tareas(b.id);
        return ts.length ? JSON.stringify(ts.map((t) => ({ id: t.id, nombre: t.nombre, dias: t.days, hora: t.time, activa: !!t.enabled,
          proxima: proximaVez(t), ultima_vez: t.last_run && t.last_session ? new Date(t.last_run).toLocaleString('es-ES') : undefined, encargo: t.encargo }))) + '\n(días: 0 = domingo, 1 = lunes … 6 = sábado)' : 'No tienes rutinas programadas.';
      }
      const prev = a.id ? BT.tarea(String(a.id)) : undefined;
      if (a.id && (!prev || prev.batuta_id !== b.id)) throw new Error(`No tienes ninguna rutina con id ${a.id}`);
      if (name === 'rutina_borrar') { BT.borrarTarea(prev!.id); S.bus.emit('batutas'); return `Rutina «${prev!.nombre}» borrada.`; }
      const igual = !prev && BT.tareas(b.id).find((x) => x.nombre.toLowerCase() === String(a.nombre || '').trim().toLowerCase());
      if (igual) throw new Error(`Ya tienes una rutina «${igual.nombre}» (${igual.id}), ${BT.cuandoToca(igual)}. Para cambiarla, pasa ese id; si es otra distinta, ponle otro nombre.`);
      const t = BT.guardarTarea({
        id: prev?.id, batuta_id: b.id, nombre: a.nombre ?? prev?.nombre, encargo: a.encargo ?? prev?.encargo,
        days: a.dias !== undefined ? BT.diasDe(a.dias) : prev?.days, time: a.hora !== undefined ? BT.horaDe(a.hora) : prev?.time,
        enabled: a.activa === false ? 0 : a.activa === true ? 1 : prev ? prev.enabled : 1,
      });
      S.bus.emit('batutas');
      return [`Rutina ${prev ? 'cambiada' : 'creada'} (${t.id}): «${t.nombre}», ${BT.cuandoToca(t)}${t.enabled ? '' : ', en pausa'}.`,
        t.enabled ? `Próxima vez: ${proximaVez(t)} (hora de ${zona()}).` : '',
        'El usuario ya la ve en la página Rutinas y en tu ficha.',
        b.mode === 'auto' ? '' : 'Con tus permisos actuales se parará a pedir permiso cuando necesite ejecutar comandos: díselo al usuario. Si quiere que la haga sin esperarle, puede poner «Auto» en los permisos de tu chat (vale para todo el bot).'].filter(Boolean).join(' ');
    }
    case 'skills_propias': case 'skill_guardar': case 'skill_borrar': {
      const b = me.row.batuta_id ? BT.batuta(me.row.batuta_id) : undefined;
      if (!b) throw new Error('Esta sesión no es de ninguna batuta: no tiene skills propias.');
      if (name === 'skills_propias') {
        const sk = BT.skills(b.id);
        return sk.length ? sk.map((x) => `## ${x.nombre}\n${x.descripcion}\n\n${x.contenido}`).join('\n\n') : 'No tienes skills propias todavía.';
      }
      const nombre = String(a.nombre || '').trim();
      if (name === 'skill_borrar') {
        if (!BT.skills(b.id).some((x) => x.nombre === nombre)) throw new Error(`No tienes ninguna skill llamada ${nombre}`);
        BT.borrarSkill(b.id, nombre); S.bus.emit('batutas');
        return `Skill «${nombre}» borrada.`;
      }
      const ya = BT.skills(b.id).some((x) => x.nombre === nombre);
      BT.guardarSkill(b.id, { nombre, descripcion: String(a.descripcion || ''), contenido: String(a.contenido || '') });
      S.bus.emit('batutas');
      return `Skill «${nombre}» ${ya ? 'reescrita' : 'creada'}. El usuario la ve en tu ficha; se carga sola en tus próximos mensajes y en tus rutinas.`;
    }
    case 'cuaderno_apuntar': case 'cuaderno_olvidar': case 'cuaderno_leer': case 'rutinas_recientes': {
      const b = me.row.batuta_id ? BT.batuta(me.row.batuta_id) : undefined;
      if (!b) throw new Error('Esta sesión no es de ninguna batuta: no tiene cuaderno.');
      if (name === 'cuaderno_leer') { const ns = BT.notas(b.id); return ns.length ? ns.map((n) => `- (${n.id}) ${n.texto}`).join('\n') : 'El cuaderno está vacío.'; }
      if (name === 'rutinas_recientes') return JSON.stringify(rutinasDe(b.id, Math.min(20, Number(a.cuantas) || 8)));
      if (name === 'cuaderno_olvidar') return BT.olvidar(b.id, String(a.id || '')) ? 'Nota borrada.' : 'No encuentro esa nota.';
      const n = BT.apuntar(b.id, String(a.nota || ''));
      S.bus.emit('batutas');
      return `Apuntado (${n.id}).`;
    }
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
    case 'tools/list': return ok({ tools: herramientas(me.row) });
    case 'tools/call': {
      try {
        const text = await call(me, msg.params?.name, msg.params?.arguments || {}, (f) => res.on('close', () => { if (!res.writableEnded) f(); }));
        return ok({ content: [{ type: 'text', text }] });
      } catch (e: any) {
        return ok({ content: [{ type: 'text', text: e.message }], isError: true });
      }
    }
    default: return err(-32601, `Método no soportado: ${msg.method}`);
  }
}
