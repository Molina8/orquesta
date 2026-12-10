// Puerta externa: encargos que llegan de tu agente personal (Meta Muse, Instinct…) por un conector MCP remoto.
// Lo que entra de fuera puede venir de un mensaje manipulado (inyección de prompt), así que las reglas no se negocian:
// siempre en modo plan, solo en proyectos que tú hayas permitido y en la carpeta del proyecto, nunca en otra.
// Privacidad: aquí no se registra nada de lo que llega; el encargo se convierte en una sesión normal que vive en tu disco.
import type { CreateOpts } from './sessions.ts';

type Proyecto = { id: string; name: string; path: string };
export type Encargo = { proyecto: string; tarea: string; nombre?: string; modo?: string; agente?: string; modelo?: string };

/** Agentes que se pueden pedir desde fuera, con los nombres con que el usuario los llamará. Por defecto, Claude Code. */
const AGENTES: { id: 'claude' | 'antigravity' | 'codex' | 'opencode'; nombres: string[] }[] = [
  { id: 'claude', nombres: ['claude', 'claude code', 'claudecode'] },
  { id: 'antigravity', nombres: ['antigravity', 'anti gravity', 'agy'] },
  { id: 'codex', nombres: ['codex', 'openai codex'] },
  { id: 'opencode', nombres: ['opencode', 'open code'] },
];
/** Ids de modelo: letras, números y . _ - / : @ [ ] (p. ej. opus, gemini-4-pro, xai/grok-4.7, claude-opus-5-5[1m]). Nada de espacios ni opciones. */
const MODELO_OK = /^[A-Za-z0-9][\w.:\/@\[\]-]{0,79}$/;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Opciones de la sesión para un encargo externo. Lanza un error si no se puede crear. */
export function opcionesEncargo(e: Encargo, proyectos: Proyecto[], permitidos: string[], conPlan = false): CreateOpts & { origin: 'externo' } {
  const tarea = String(e.tarea ?? '').trim();
  if (!tarea) throw new Error('Falta la tarea: describe qué hay que hacer.');
  const buscado = norm(String(e.proyecto ?? ''));
  const p = proyectos.find((x) => permitidos.includes(x.id) && (norm(x.name) === buscado || x.id === e.proyecto));
  if (!p) throw new Error(`El proyecto «${String(e.proyecto ?? '').slice(0, 60)}» no está permitido para el agente personal.`);
  let agent: string | undefined;
  if (e.agente != null && String(e.agente).trim()) {
    const k = norm(String(e.agente));
    agent = AGENTES.find((x) => x.nombres.includes(k))?.id;
    if (!agent) throw new Error(`No conozco el agente «${String(e.agente).slice(0, 40)}». Agentes disponibles: ${AGENTES.map((x) => x.id).join(', ')}.`);
  }
  let model: string | undefined;
  if (e.modelo != null && String(e.modelo).trim()) {
    model = String(e.modelo).trim();
    if (!MODELO_OK.test(model)) throw new Error('Ese modelo no es válido: usa solo su id (p. ej. opus, sonnet o gemini-4-pro).');
  }
  const nombre = String(e.nombre ?? '').trim() || tarea.split('\n')[0];
  return { projectId: p.id, cwd: p.path, name: nombre.slice(0, 80), prompt: tarea, mode: conPlan ? 'plan' : undefined, origin: 'externo', agent, model };
}

// ---------- modo seguro para los agentes ACP (Antigravity, Codex, OpenCode) ----------

type Modo = { id: string; label?: string };
/** El modo que no toca nada: «plan» si existe; si no, uno de solo lectura. Si el agente no tiene ninguno, null. */
export function modoSeguro(modos: Modo[]): string | null {
  return modos.find((m) => m.id === 'plan')?.id ?? modos.find((m) => /plan/i.test(m.id))?.id
    ?? modos.find((m) => /read.?only|solo.?lectura/i.test(m.id))?.id ?? null;
}

/**
 * Qué modo poner a un encargo externo al arrancar su agente. Falla cerrado:
 * - primer arranque: el modo seguro que anuncie el agente, o error (la sesión no llega a recibir la tarea);
 * - al reanudar: el guardado en la sesión (el seguro, o el que el usuario eligió en la app), aunque el agente no repita sus modos.
 */
export function modoAlArrancar(modos: Modo[], guardado: string | null | undefined, reanudar: boolean): string {
  const m = reanudar ? guardado || null : modoSeguro(modos);
  if (!m) throw new Error('Este agente no tiene modo plan ni de solo lectura, así que por seguridad el encargo no se ha arrancado. Pídelo con Claude Code o con otro agente.');
  return m;
}

/** Pone el agente en ese modo antes de que reciba nada. Si el agente lo rechaza, el error sube y la sesión se cierra. */
export async function aplicarModoExterno(a: { info: { modes: Modo[] }; setMode: (id: string) => Promise<void> }, guardado: string | null | undefined, reanudar: boolean) {
  const m = modoAlArrancar(a.info.modes, guardado, reanudar);
  await a.setMode(m);
  return m;
}

// ---------- herramientas de la puerta ----------

/** Lo que la puerta necesita de Orquesta. Se pasa desde fuera para poder probarla sin sesiones reales. */
export type DepsExterno = {
  proyectos: () => Proyecto[];
  /** Proyectos permitidos para el asistente que llama (su client_id); sin él, la lista común. */
  permitidos: (cliente?: string) => string[];
  sesiones: () => {
    id: string; nombre: string; estado: string; origin: string | null | undefined;
    /** Asistente (client_id) que pidió el encargo; null en los antiguos, que ya no ve nadie por la puerta. */
    cliente?: string | null;
    /** Proyecto de la sesión: si el asistente deja de tenerlo permitido, deja de ver el encargo. */
    proyecto?: string | null;
    ultimoTexto: () => string;
    /** Lo que la sesión tiene pendiente del usuario (s.pending[].view). */
    pendientes?: () => { kind: string; tool?: string; input?: any }[];
    /** Motivo del fallo si acabó mal (falloDe), o null. */
    fallo?: () => string | null;
  }[];
  crear: (o: CreateOpts & { origin: 'externo' }) => Promise<{ id: string; nombre: string; estado: string }>;
  enviar: (id: string, texto: string) => Promise<void>;
  /** Modelos que Orquesta ha visto en ese agente (vacío si no lo sabe). */
  modelos?: (agente: string) => string[];
  /** Si el usuario quiere aprobar un plan antes de que trabaje (por defecto, no: se pone a trabajar). */
  conPlan?: () => boolean;
};

/** Lo último que contó la sesión: su último mensaje o, si después hubo un aviso de Orquesta (p. ej. no arrancó), ese aviso. */
export function ultimoTexto(items: { kind: string; text?: string; event?: string }[]) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'assistant' && it.text) return it.text;
    if (it.kind === 'event' && it.event === 'error' && it.text) return `Aviso de Orquesta: ${it.text}`;
  }
  return '';
}

/** Si lo último que pasó en la sesión fue un error (o una interrupción), su motivo; si después contestó, null. */
export function falloDe(items: { kind: string; text?: string; event?: string }[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'assistant' && it.text) return null;
    if (it.kind === 'user') return null;
    if (it.kind === 'event' && it.event === 'error') return recortar(it.text || 'Error sin detalle.', 300) || 'Error sin detalle.';
    if (it.kind === 'event' && it.event === 'interrupted') return 'Se interrumpió antes de terminar.';
  }
  return null;
}

export type Espera = { tipo: 'plan' | 'permiso' | 'pregunta'; texto: string; opciones?: string[] };
const base = (f: unknown) => String(f || '').split('/').pop() || 'un archivo';
/** Qué espera exactamente del usuario, a partir de s.pending[].view (kind = plan | permission | question). Sin comandos ni rutas. */
export function queEspera(views: { kind: string; tool?: string; input?: any }[]): Espera[] {
  return views.map((v): Espera => {
    const inp = v.input && typeof v.input === 'object' ? v.input : {};
    if (v.kind === 'plan') return { tipo: 'plan', texto: recortar(String(inp.plan || ''), 800) || 'Tiene un plan listo para revisar.' };
    if (v.kind === 'question') {
      const qs = Array.isArray(inp.questions) ? inp.questions : [];
      const texto = recortar(qs.map((q: any) => String(q?.question || '')).filter(Boolean).join(' / '), 400) || 'Tiene una pregunta para el usuario.';
      const opciones = (Array.isArray(qs[0]?.options) ? qs[0].options : []).map((o: any) => recortar(String(o?.label || ''), 80)).filter(Boolean).slice(0, 8);
      return opciones.length ? { tipo: 'pregunta', texto, opciones } : { tipo: 'pregunta', texto };
    }
    const t = v.tool || '';
    let que: string;
    if (inp.description) que = `: ${recortar(String(inp.description), 200)}`;
    else if (t === 'Bash') que = ' ejecutar un comando';
    else if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(t)) que = ` editar ${base(inp.file_path || inp.notebook_path)}`;
    else que = ` usar ${recortar(t, 60) || 'una herramienta'}`;
    return { tipo: 'permiso', texto: `Pide permiso para${que}` };
  });
}

const id = { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'Id del encargo (vale el principio).' } } };
export const HERRAMIENTAS_EXTERNAS = [
  { name: 'proyectos', description: 'Lista los proyectos del usuario en los que puedes encargar trabajo.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'proponer_tarea',
    description: 'Encarga una tarea a Orquesta en uno de los proyectos permitidos y devuelve el id del encargo. La respuesta dice si ya se ha puesto a trabajar o si el usuario ha pedido aprobar antes un plan: díselo tal cual, sin inventar pasos.',
    inputSchema: {
      type: 'object', required: ['proyecto', 'tarea'],
      properties: {
        proyecto: { type: 'string', description: 'Nombre del proyecto, tal como lo da «proyectos».' },
        tarea: { type: 'string', description: 'Qué hay que hacer, con todo el contexto necesario: la sesión no ve tu conversación.' },
        nombre: { type: 'string', description: 'Nombre corto del encargo (opcional).' },
        agente: { type: 'string', enum: AGENTES.map((x) => x.id), description: 'Qué agente hace el trabajo. Omítelo salvo que el usuario pida uno expresamente: por defecto, Claude Code.' },
        modelo: { type: 'string', description: 'Id del modelo, solo si el usuario lo pide (p. ej. opus o sonnet con Claude Code, gemini-4-pro con Antigravity). Omítelo para usar el modelo por defecto del agente. Nota: con haiku, Claude Code planea con Sonnet y vuelve a haiku al aprobar el plan.' },
      },
    },
  },
  { name: 'mis_encargos', description: 'Lista los encargos que has hecho tú desde aquí, con su situación, qué esperan y si fallaron.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'estado', inputSchema: id,
    description: 'Estado de un encargo. «situacion» es uno de: arrancando, en_cola, trabajando, esperando, terminado, fallado, cerrado. Si es «esperando», «espera» dice qué exactamente (tipo plan, permiso o pregunta, con su texto y opciones): el usuario lo resuelve en su app de Orquesta. Si es «fallado», «fallo» dice el motivo.',
  },
  { name: 'resultado', description: 'Resumen del último mensaje de un encargo (sin código).', inputSchema: id },
  {
    name: 'enviar', description: 'Añade una indicación a un encargo tuyo (se entrega al terminar su paso actual). No sirve para aprobar planes ni permisos: eso lo hace el usuario en Orquesta.',
    inputSchema: { type: 'object', required: ['id', 'mensaje'], properties: { id: { type: 'string' }, mensaje: { type: 'string' } } },
  },
];

const ESTADOS: Record<string, string> = { starting: 'arrancando', idle: 'terminado', working: 'trabajando', needs_you: 'esperando a que el usuario apruebe en Orquesta', ended: 'cerrado', queued: 'en cola' };
const SITUACION: Record<string, string> = { starting: 'arrancando', queued: 'en_cola', working: 'trabajando', needs_you: 'esperando', idle: 'terminado', ended: 'cerrado' };
const ESPERA: Record<Espera['tipo'], string> = {
  plan: 'esperando a que el usuario apruebe el plan en Orquesta',
  permiso: 'esperando a que el usuario conceda un permiso en Orquesta',
  pregunta: 'esperando a que el usuario responda una pregunta en Orquesta',
};
const MAX_RESPUESTA = 1200;

/** Lo que sale hacia la nube del agente personal: sin bloques de código, sin rutas completas y corto. */
export function recortar(t: string, max = MAX_RESPUESTA) {
  const limpio = t
    .replace(/```[\s\S]*?(```|$)/g, '[código omitido]')
    .replace(/`[^`\n]{60,}`/g, '[código omitido]')
    .replace(/(?:~|\.{0,2})?\/(?:[\w.@+-]+\/)+([\w.@+-]+)/g, '$1')
    .replace(/\n{3,}/g, '\n\n').trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1).trimEnd()}…` : limpio;
}

type Ses = ReturnType<DepsExterno['sesiones']>[number];
/**
 * Solo los encargos de este asistente: creados por la puerta, pedidos por él (mismo client_id) y en un proyecto que aún tenga permitido.
 * Los antiguos, de antes de registrar quién los pidió (cliente null), no los ve ningún asistente.
 */
function suyos(d: DepsExterno, cliente?: string) {
  const quien = cliente ?? null;
  const ok = new Set(d.permitidos(cliente));
  return d.sesiones().filter((x) => x.origin === 'externo' && (x.cliente ?? null) === quien && !!x.proyecto && ok.has(x.proyecto));
}
/** Uno de sus encargos, por id completo o por su principio; nunca entre los demás. */
function suyo(d: DepsExterno, sid: unknown, cliente?: string) {
  const k = String(sid ?? '').trim();
  const s = k.length >= 4 ? suyos(d, cliente).find((x) => x.id === k || x.id.startsWith(k)) : undefined;
  if (!s) throw new Error(`No existe ningún encargo tuyo con id ${k.slice(0, 40)}`);
  return s;
}
function ficha(s: Ses) {
  const espera = s.estado === 'needs_you' ? queEspera(s.pendientes?.() || []) : [];
  const fallo = s.estado === 'idle' || s.estado === 'ended' ? s.fallo?.() || null : null;
  const situacion = fallo ? 'fallado' : SITUACION[s.estado] || s.estado;
  const estado = fallo ? 'ha fallado' : espera.length ? ESPERA[espera[0].tipo] : ESTADOS[s.estado] || s.estado;
  return { id: s.id, nombre: s.nombre, estado, situacion, ...(espera.length ? { espera } : {}), ...(fallo ? { fallo } : {}) };
}

export async function llamarExterno(nombre: string, a: any, d: DepsExterno, cliente?: string): Promise<string> {
  a = a && typeof a === 'object' ? a : {};
  switch (nombre) {
    case 'proyectos': {
      const ok = d.permitidos(cliente);
      return JSON.stringify(d.proyectos().filter((p) => ok.includes(p.id)).map((p) => p.name));
    }
    case 'proponer_tarea': {
      const plan = !!d.conPlan?.();
      const o = opcionesEncargo({ proyecto: a.proyecto, tarea: a.tarea, nombre: a.nombre, agente: a.agente, modelo: a.modelo }, d.proyectos(), d.permitidos(cliente), plan);
      const conocidos = o.agent && o.agent !== 'claude' && o.model ? d.modelos?.(o.agent) || [] : [];
      if (conocidos.length && !conocidos.includes(o.model!)) throw new Error(`${o.agent} no tiene el modelo ${o.model}. Modelos disponibles: ${conocidos.join(', ')}.`);
      const c = await d.crear({ ...o, originClient: cliente ?? null });
      return JSON.stringify({ id: c.id, nombre: c.nombre, estado: ESTADOS[c.estado] || c.estado, nota: plan ? 'Primero propondrá un plan y el usuario lo aprobará en su app de Orquesta.' : 'Ya se ha puesto a trabajar; el usuario no tiene que aprobar nada. Orquesta no te avisa cuando termina: consulta «estado» cuando el usuario pregunte o pasados unos minutos.' });
    }
    case 'mis_encargos': return JSON.stringify(suyos(d, cliente).map(ficha));
    case 'estado': { const s = suyo(d, a.id, cliente); return JSON.stringify({ ...ficha(s), ultimo_mensaje: recortar(s.ultimoTexto(), 400) || undefined }); }
    case 'resultado': { const s = suyo(d, a.id, cliente); return recortar(s.ultimoTexto()) || '(todavía no ha escrito nada)'; }
    case 'enviar': {
      const s = suyo(d, a.id, cliente);
      const m = String(a.mensaje ?? '').trim();
      if (!m) throw new Error('El mensaje está vacío.');
      await d.enviar(s.id, m.slice(0, 4000));
      return 'Enviado.';
    }
  }
  throw new Error(`Herramienta desconocida: ${String(nombre).slice(0, 40)}`);
}
