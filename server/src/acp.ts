// Cliente ACP (Agent Client Protocol): habla JSON-RPC por stdin/stdout con un agente oficial sin modificar
// (Antigravity `agy acp`, Codex `codex-acp`, OpenCode `opencode acp`…) y traduce lo que cuenta al chat de Orquesta.
// No toca credenciales: cada agente usa su propio inicio de sesión o la clave de API que le pasamos por entorno.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Item } from './transcript.ts';

export type AcpOption = { id: string; label: string };
export type AcpInfo = {
  agent?: string; version?: string;
  models: AcpOption[]; model?: string; modelVia?: 'config' | 'models'; modelConfigId?: string;
  modes: AcpOption[]; mode?: string;
  canLoad: boolean; images: boolean;
  /** Porcentaje de contexto usado, si el agente lo cuenta. */
  context?: number;
  /** Ventana de contexto y tokens usados, según el propio agente (usage_update). */
  ventana?: number; usados?: number;
};
export type PermissionView = { tool: string; input: any; title: string; always: boolean };
export type AcpDecision = { behavior?: string; always?: boolean };

export type AcpOpts = {
  cmd: string; args: string[]; cwd: string; env: Record<string, string>;
  itemsFile: string;
  /** Envoltorio opcional del proceso (p. ej. systemd-run para limitar memoria). */
  wrap?: (cmd: string, args: string[]) => [string, string[]];
  mcpServers?: { name: string; url: string }[];
  /** Instrucciones de Orquesta (convenciones, reparto…): ACP no tiene prompt de sistema, así que van ocultas en el primer mensaje de cada conversación nueva. */
  instrucciones?: () => string;
  onItems: (items: Item[]) => void;
  onBusy: (busy: boolean) => void;
  onPermission: (view: PermissionView, resolve: (d: AcpDecision) => void) => () => void;
  onInfo: (info: AcpInfo) => void;
  onExit: (why: string) => void;
};

const MAX_ITEMS = 3000;

export class AcpAgent {
  private proc: ChildProcess | null = null;
  private seq = 1;
  private waiting = new Map<number, { ok: (v: any) => void; ko: (e: Error) => void }>();
  private buf = '';
  private stderr = '';
  private saveTimer: NodeJS.Timeout | null = null;
  private current: Item | null = null; // mensaje de la IA que se está escribiendo
  private thinking: Item | null = null;
  private tools = new Map<string, Item>();
  private closers = new Set<() => void>();
  private replaying = false;
  private instrPendientes = false; // conversación nueva: el primer mensaje lleva las instrucciones
  sessionId: string | null = null;
  info: AcpInfo = { models: [], modes: [], canLoad: false, images: false };
  items: Item[] = [];
  busy = false;

  constructor(private o: AcpOpts) {
    try { this.items = JSON.parse(fs.readFileSync(o.itemsFile, 'utf8')); } catch { this.items = []; }
  }

  get alive() { return !!this.proc && this.proc.exitCode === null && !this.proc.killed; }
  get pid() { return this.alive ? this.proc!.pid ?? null : null; }

  /** Entorno del proceso (claves de API, modelo…): se fija antes de cada arranque. */
  setEnv(env: Record<string, string>) { this.o.env = env; }

  // ---------- arranque ----------
  async start(resumeId?: string | null) {
    this.sessionId = null;
    const [cmd, args] = this.o.wrap ? this.o.wrap(this.o.cmd, this.o.args) : [this.o.cmd, this.o.args];
    const p = spawn(cmd, args, { cwd: this.o.cwd, env: { ...process.env, ...this.o.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc = p;
    p.stdout!.setEncoding('utf8');
    p.stdout!.on('data', (d: string) => this.onData(d));
    p.stderr!.setEncoding('utf8');
    p.stderr!.on('data', (d: string) => { this.stderr = (this.stderr + d).slice(-4000); });
    p.on('error', (e) => this.finish(`No se pudo arrancar ${this.o.cmd}: ${e.message}`));
    p.on('exit', (code, sig) => this.finish(code === 0 || sig === 'SIGTERM' ? '' : `${this.o.cmd} se cerró (${sig || code}). ${this.stderr.trim().split('\n').slice(-3).join(' ')}`));

    const init = await this.call('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'orquesta', title: 'Orquesta', version: '1' },
    });
    const caps = init.agentCapabilities || {};
    this.info.agent = init.agentInfo?.title || init.agentInfo?.name;
    this.info.version = init.agentInfo?.version;
    this.info.canLoad = !!caps.loadSession;
    this.info.images = !!caps.promptCapabilities?.image;
    const mcp = caps.mcpCapabilities?.http ? (this.o.mcpServers || []).map((m) => ({ type: 'http', name: m.name, url: m.url, headers: [] })) : [];

    let r: any;
    if (resumeId && this.info.canLoad) {
      // Al cargar, el agente vuelve a contar la conversación: ya la tenemos guardada, así que no se repite.
      this.replaying = true;
      try { r = await this.call('session/load', { sessionId: resumeId, cwd: this.o.cwd, mcpServers: mcp }); this.sessionId = resumeId; }
      catch { r = null; }
      finally { this.replaying = false; }
    }
    if (!this.sessionId) {
      r = await this.call('session/new', { cwd: this.o.cwd, mcpServers: mcp });
      this.sessionId = r.sessionId;
      this.instrPendientes = true;
      if (resumeId) this.event('local', 'Este agente no puede retomar la conversación anterior: empieza una nueva con el mismo proyecto.');
    }
    this.readOptions(r || {});
    return this.sessionId!;
  }

  /** Modelos y modos que ofrece el agente (dos formatos según la versión del protocolo). */
  private readOptions(r: any) {
    const cfg: any[] = r.configOptions || [];
    const m = cfg.find((c) => c.category === 'model' || c.id === 'model');
    if (m) {
      this.info.models = (m.options || []).flatMap((o: any) => o.options || [o]).map((o: any) => ({ id: String(o.value ?? o.id), label: o.name || String(o.value) }));
      this.info.model = m.currentValue; this.info.modelVia = 'config'; this.info.modelConfigId = m.id;
    } else if (r.models?.availableModels) {
      this.info.models = r.models.availableModels.map((x: any) => ({ id: x.modelId, label: x.name || x.modelId }));
      this.info.model = r.models.currentModelId; this.info.modelVia = 'models';
    }
    if (r.modes?.availableModes) {
      this.info.modes = r.modes.availableModes.map((x: any) => ({ id: x.id, label: x.name || x.id }));
      this.info.mode = r.modes.currentModeId;
    }
    this.o.onInfo(this.info);
  }

  // ---------- lo que pide Orquesta ----------
  async prompt(text: string, images: string[] = []) {
    if (!this.sessionId) throw new Error('El agente aún no está listo');
    this.add({ id: 'u' + crypto.randomBytes(5).toString('hex'), ts: Date.now(), kind: 'user', text, images: images.map((f) => `/api/file?p=${encodeURIComponent(f)}`) });
    const blocks: any[] = [{ type: 'text', text }];
    const instr = this.instrPendientes ? this.o.instrucciones?.() : '';
    this.instrPendientes = false;
    const conInstr = (b: any[]) => (instr ? [{ type: 'text', text: `<instrucciones-de-orquesta>\n${instr}\n</instrucciones-de-orquesta>` }, ...b] : b);
    if (this.info.images) for (const f of images) {
      try {
        const ext = f.split('.').pop()?.toLowerCase();
        const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        blocks.push({ type: 'image', mimeType: mime, data: fs.readFileSync(f).toString('base64') });
      } catch { /* adjunto ilegible */ }
    } else if (images.length) blocks[0].text += '\n' + images.map((f) => `[Imagen adjunta: ${f}]`).join('\n');
    this.setBusy(true);
    this.current = null; this.thinking = null;
    try {
      const r = await this.call('session/prompt', { sessionId: this.sessionId, prompt: conInstr(blocks) });
      if (r?.stopReason === 'cancelled') this.event('interrupted');
      else if (r?.stopReason === 'refusal') this.event('error', 'El modelo se ha negado a continuar.');
      else if (r?.stopReason === 'max_tokens' || r?.stopReason === 'max_turn_requests') this.event('error', 'Se ha quedado sin margen en este turno.');
    } catch (e: any) {
      this.event('error', /auth/i.test(e.message) ? `Hay que iniciar sesión en el agente: ${e.message}` : e.message);
    } finally {
      for (const t of this.tools.values()) if (!t.done) { t.done = true; this.touch(t); }
      this.current = null;
      this.setBusy(false);
    }
  }

  cancel() {
    if (this.sessionId) this.notify('session/cancel', { sessionId: this.sessionId });
    for (const c of [...this.closers]) c();
  }

  async setModel(id: string) {
    if (!this.sessionId) return;
    if (this.info.modelVia === 'config') {
      const r = await this.call('session/set_config_option', { sessionId: this.sessionId, configId: this.info.modelConfigId, value: id, type: 'id' });
      if (r?.configOptions) this.readOptions({ configOptions: r.configOptions, modes: this.info.modes.length ? { availableModes: this.info.modes.map((m) => ({ id: m.id, name: m.label })), currentModeId: this.info.mode } : undefined });
    } else await this.call('session/set_model', { sessionId: this.sessionId, modelId: id });
    this.info.model = id; this.o.onInfo(this.info);
  }

  async setMode(id: string) {
    if (!this.sessionId) return;
    await this.call('session/set_mode', { sessionId: this.sessionId, modeId: id });
    this.info.mode = id; this.o.onInfo(this.info);
  }

  stop() {
    for (const c of [...this.closers]) c();
    this.proc?.kill('SIGTERM');
    const p = this.proc;
    setTimeout(() => { if (p && p.exitCode === null) p.kill('SIGKILL'); }, 3000).unref();
  }

  // ---------- JSON-RPC ----------
  private send(msg: any) { this.proc?.stdin?.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n'); }
  private notify(method: string, params: any) { this.send({ method, params }); }
  private call(method: string, params: any): Promise<any> {
    const id = this.seq++;
    return new Promise((ok, ko) => { this.waiting.set(id, { ok, ko }); this.send({ id, method, params }); });
  }

  private onData(d: string) {
    this.buf += d;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let m: any; try { m = JSON.parse(line); } catch { continue; }
      if (m.id !== undefined && !m.method) {
        const w = this.waiting.get(m.id); if (!w) continue;
        this.waiting.delete(m.id);
        if (m.error) w.ko(new Error(m.error.message || `Error ${m.error.code}`)); else w.ok(m.result);
      } else if (m.method) this.onRequest(m);
    }
  }

  private onRequest(m: any) {
    const reply = (result: any) => this.send({ id: m.id, result });
    const fail = (code: number, message: string) => this.send({ id: m.id, error: { code, message } });
    switch (m.method) {
      case 'session/update': return this.onUpdate(m.params?.update || {});
      case 'session/request_permission': return this.onPermission(m.params || {}, reply);
      default: if (m.id !== undefined) fail(-32601, `Orquesta no implementa ${m.method}`);
    }
  }

  private onPermission(p: any, reply: (r: any) => void) {
    const options: any[] = p.options || [];
    const tc = p.toolCall || p.subject?.toolCall || {};
    const mapped = toolView(tc, this.tools.get(tc.toolCallId));
    // Por orden de preferencia: la primera clase de opción que ofrezca el agente.
    const pick = (kinds: string[]) => kinds.map((k) => options.find((o) => o.kind === k)).find(Boolean);
    let done = false;
    const cancel = () => { if (done) return; done = true; close(); reply({ outcome: { outcome: 'cancelled' } }); };
    const close: () => void = this.o.onPermission(
      { tool: mapped.name, input: mapped.input, title: p.title || tc.title || mapped.name, always: !!pick(['allow_always']) },
      (d) => {
        if (done) return; done = true; this.closers.delete(cancel);
        const opt = d.behavior === 'allow' ? (d.always ? pick(['allow_always', 'allow_once']) : pick(['allow_once', 'allow_always'])) : pick(['reject_once', 'reject_always']);
        reply(opt ? { outcome: { outcome: 'selected', optionId: opt.optionId } } : { outcome: { outcome: 'cancelled' } });
      });
    if (!done) this.closers.add(cancel);
  }

  private onUpdate(u: any): void {
    if (this.replaying) return;
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': {
        const t = u.content?.type === 'text' ? u.content.text : '';
        if (!t) return;
        if (!this.current || (u.messageId && this.current.meta?.mid !== u.messageId)) {
          this.current = { id: 'a' + crypto.randomBytes(5).toString('hex'), ts: Date.now(), kind: 'assistant', text: '', meta: { mid: u.messageId } };
          this.items.push(this.current);
        }
        this.current.text += t; this.touch(this.current);
        return;
      }
      case 'agent_thought_chunk': {
        // El razonamiento se guarda plegado: no ensucia el chat.
        const t = u.content?.type === 'text' ? u.content.text : '';
        if (!t) return;
        if (!this.thinking) { this.thinking = { id: 'k' + crypto.randomBytes(5).toString('hex'), ts: Date.now(), kind: 'tool', name: 'Pensar', input: { title: 'Pensando' }, output: '', done: false, hidden: true }; this.items.push(this.thinking); }
        this.thinking.output += t;
        return;
      }
      case 'tool_call': {
        this.current = null;
        const prev = this.tools.get(u.toolCallId);
        const raw = { ...(prev?.meta?.raw || {}), ...u };
        const v = toolView(raw, prev);
        const it: Item = prev || { id: 't' + crypto.randomBytes(5).toString('hex'), ts: Date.now(), kind: 'tool', toolId: u.toolCallId };
        Object.assign(it, { name: v.name, input: v.input, output: v.output, add: v.add, del: v.del, done: u.status === 'completed' || u.status === 'failed', error: u.status === 'failed', meta: { raw } });
        if (u.kind === 'think') it.hidden = true;
        if (!prev) { this.tools.set(u.toolCallId, it); this.items.push(it); }
        this.touch(it);
        return;
      }
      case 'tool_call_update': {
        const it = this.tools.get(u.toolCallId);
        if (!it) return this.onUpdate({ ...u, sessionUpdate: 'tool_call' });
        const raw = { ...(it.meta?.raw || {}), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined && v !== null)) };
        const v = toolView(raw, it);
        Object.assign(it, { name: v.name, input: v.input, output: v.output, add: v.add, del: v.del, meta: { raw } });
        if (u.status === 'completed' || u.status === 'failed') { it.done = true; it.error = u.status === 'failed'; }
        this.touch(it);
        return;
      }
      case 'plan': {
        const text = (u.entries || []).map((e: any) => `${e.status === 'completed' ? '✓' : e.status === 'in_progress' ? '→' : '·'} ${e.content}`).join('\n');
        this.add({ id: 'p' + crypto.randomBytes(5).toString('hex'), ts: Date.now(), kind: 'event', event: 'local', text: `Plan:\n${text}`, meta: { plan: true } });
        return;
      }
      case 'usage_update': if (u.size) { this.info.context = Math.round((u.used / u.size) * 1000) / 10; this.info.ventana = u.size; this.info.usados = u.used; this.o.onInfo(this.info); } return;
      case 'current_mode_update': this.info.mode = u.currentModeId || u.modeId; this.o.onInfo(this.info); return;
      case 'config_option_update': case 'config_options_update': if (u.configOptions) this.readOptions({ configOptions: u.configOptions }); return;
      default: return;
    }
  }

  // ---------- chat ----------
  /** Aviso de Orquesta en el chat (p. ej. «hay que iniciar sesión»). */
  notice(text: string) { this.event('error', text); }
  private add(it: Item) { this.items.push(it); this.touch(it); }
  private event(event: Item['event'], text?: string) { this.add({ id: 'e' + crypto.randomBytes(5).toString('hex'), ts: Date.now(), kind: 'event', event, text }); }
  private touch(it: Item) {
    if (it.hidden) return;
    this.o.onItems([it]);
    this.save();
  }
  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.items.length > MAX_ITEMS) this.items = this.items.slice(-MAX_ITEMS);
      fs.writeFile(this.o.itemsFile, JSON.stringify(this.items), { mode: 0o600 }, () => {});
    }, 500);
  }
  private setBusy(b: boolean) { if (this.busy === b) return; this.busy = b; this.o.onBusy(b); }

  private finish(why: string) {
    if (!this.proc) return;
    this.proc = null;
    for (const w of this.waiting.values()) w.ko(new Error(why || 'El agente se ha cerrado'));
    this.waiting.clear();
    for (const c of [...this.closers]) c();
    if (why) this.event('error', why);
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    try { fs.writeFileSync(this.o.itemsFile, JSON.stringify(this.items.slice(-MAX_ITEMS)), { mode: 0o600 }); } catch { /* nada */ }
    this.setBusy(false);
    this.o.onExit(why);
  }
}

/**
 * Traduce una herramienta ACP a la forma que ya entiende el chat (Bash, Read, Edit, Write, Grep, WebFetch…),
 * para que los comandos, diffs y permisos se vean igual que los de Claude Code.
 */
export function toolView(t: any, prev?: Item): { name: string; input: any; output?: string; add?: number; del?: number } {
  const raw = t.rawInput || {};
  const loc = t.locations?.[0]?.path;
  const content: any[] = Array.isArray(t.content) ? t.content : [];
  const diff = content.find((c) => c.type === 'diff');
  const text = content.filter((c) => c.type === 'content' && c.content?.type === 'text').map((c) => c.content.text).join('\n')
    || (typeof t.rawOutput === 'string' ? t.rawOutput : t.rawOutput?.output || t.rawOutput?.stdout || '');
  const title = t.title || prev?.input?.title || '';
  const file = diff?.path || loc || raw.path || raw.file_path || raw.filePath;
  const lines = (s?: string) => (s ? s.split('\n').length : 0);
  switch (t.kind) {
    case 'execute': return { name: 'Bash', input: { command: raw.command ? [].concat(raw.command).join(' ') : title, description: title, title }, output: text };
    case 'read': return { name: 'Read', input: { file_path: file || title, title }, output: text };
    case 'edit':
      if (diff && (diff.oldText === null || diff.oldText === undefined)) return { name: 'Write', input: { file_path: file, content: diff.newText || '', title }, add: lines(diff.newText) };
      if (diff) return { name: 'Edit', input: { file_path: file, old_string: diff.oldText, new_string: diff.newText, title }, add: lines(diff.newText), del: lines(diff.oldText) };
      return { name: 'Edit', input: { file_path: file || title, title }, output: text };
    case 'search': return { name: 'Grep', input: { pattern: raw.pattern || raw.query || title, path: raw.path, title }, output: text };
    case 'fetch': return raw.url ? { name: 'WebFetch', input: { url: raw.url, title }, output: text } : { name: 'WebSearch', input: { query: raw.query || title, title }, output: text };
    default: return { name: title || t.kind || 'Paso', input: { ...raw, title }, output: text };
  }
}

/** Traduce un modo de Orquesta (`auto`, `acceptEdits`, `manual`, `plan`…) al modo real que entiende el agente ACP. */
export function resolverModoAcp(modos: AcpOption[], deseado: string): { acpMode: string | null; autoOrquesta: boolean } {
  if (!modos.length) return { acpMode: null, autoOrquesta: deseado === 'auto' };
  const exact = modos.find((m) => m.id === deseado);
  if (exact) return { acpMode: exact.id, autoOrquesta: false };
  const find = (re: RegExp) => modos.find((m) => re.test(m.id))?.id || null;
  if (deseado === 'auto') {
    const base = find(/^accept[-_]?edits$/i) || find(/accept.?edit/i) || find(/^default$/i) || modos[0].id;
    return { acpMode: base, autoOrquesta: true };
  }
  if (/^accept[-_]?edits$/i.test(deseado)) return { acpMode: find(/^accept[-_]?edits$/i) || find(/accept.?edit/i), autoOrquesta: false };
  if (deseado === 'manual' || deseado === 'default') return { acpMode: find(/^(default|manual)$/i) || modos[0].id, autoOrquesta: false };
  if (deseado === 'plan') return { acpMode: find(/^plan$/i) || find(/plan/i), autoOrquesta: false };
  return { acpMode: null, autoOrquesta: false };
}

const RIESGO_BASH = [
  /\b(sudo|su|doas|pkexec)\b/,
  /\b(mkfs|fdisk|parted|shutdown|reboot|poweroff|halt)\b/,
  /\bdd\s+if=/,
  /\b(curl|wget)\b[^|\n]*\|\s*(ba|z|da)?sh\b/i,
  /\bgit\s+(push\s+[^\n]*(-f|--force|--force-with-lease)|reset\s+--hard|clean\s+-[a-zA-Z]*f)/,
  /\b(chmod|chown)\s+-[a-zA-Z]*R\b/,
  /(^|\s|>)(\/etc\/|~\/\.ssh|\/root\/)/,
];

function dentroDe(file: string, base: string, cwd: string) {
  const r = path.resolve(cwd, file);
  const b = path.resolve(base);
  return r === b || r.startsWith(b + path.sep);
}

/** Decide en modo `auto` si una petición de permiso ACP es segura o debe pausar y preguntar al usuario. */
export function esPeticionSeguraAcp(v: PermissionView, cwd: string, extraDirs: string[] = [os.tmpdir()]): boolean {
  if (['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch'].includes(v.tool)) return true;
  if (v.tool === 'Edit' || v.tool === 'Write' || v.tool === 'MultiEdit') {
    const file = String(v.input?.file_path || v.input?.path || '').trim();
    if (!file) return false;
    return dentroDe(file, cwd, cwd) || extraDirs.some((d) => dentroDe(file, d, cwd));
  }
  if (v.tool === 'Bash') {
    const cmd = String(v.input?.command || '').trim();
    if (!cmd || RIESGO_BASH.some((re) => re.test(cmd))) return false;
    if (/\brm\b/.test(cmd) && /(\s-[a-zA-Z]*[rR][a-zA-Z]*|--recursive)\b/.test(cmd)) {
      if (/(^|\s)(~|\$HOME|\$\{HOME\}|\.\.|\*)(\s|\/|$)/.test(cmd)) return false;
      const abs = cmd.match(/(?:^|\s)(\/[^\s;|&"'`]*)/g) || [];
      const subDe = (p: string, base: string) => path.resolve(cwd, p).startsWith(path.resolve(base) + path.sep);
      for (const raw of abs) {
        const p = raw.trim();
        if (!subDe(p, cwd) && !extraDirs.some((d) => subDe(p, d))) return false;
      }
    }
    return true;
  }
  return v.tool.startsWith('mcp__orquesta');
}

/**
 * ¿Tiene el agente la sesión iniciada? Se lo pregunta por ACP, su interfaz oficial: abre una sesión y la cierra.
 * Nunca mira sus archivos de credenciales. 'login' = pide autenticarse; 'error' = no arranca o no responde.
 */
export async function probarSesion(cmd: string, args: string[], cwd: string, env: Record<string, string>, ms = 20e3): Promise<'ok' | 'login' | 'error'> {
  let resultado: 'ok' | 'login' | 'error' = 'error';
  const a = new AcpAgent({
    cmd, args, cwd, env, itemsFile: '/dev/null',
    onItems: () => {}, onBusy: () => {}, onPermission: () => () => {}, onInfo: () => {}, onExit: () => {},
  });
  (a as any).save = () => {}; // la sonda no guarda chat
  try {
    await Promise.race([a.start(), new Promise((_, ko) => setTimeout(() => ko(new Error('sin respuesta')), ms).unref())]);
    resultado = 'ok';
  } catch (e: any) {
    resultado = /auth/i.test(e.message || '') ? 'login' : 'error';
  } finally {
    a.stop();
  }
  return resultado;
}
