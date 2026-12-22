// Lector tolerante del transcript (.jsonl) de Claude Code: lo convierte en elementos de chat.
// Ignora lo que no conoce; si el formato cambia, el chat se degrada pero nada se rompe.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CACHE_DIR } from './config.ts';
import { parseContext, type Contexto } from './contexto.ts';

export type Item = {
  id: string; ts: number; kind: 'user' | 'assistant' | 'tool' | 'event';
  text?: string; images?: string[]; model?: string;
  toolId?: string; name?: string; input?: any; done?: boolean; /** Cuándo llegó su resultado. */ doneTs?: number; error?: boolean; output?: string;
  add?: number; del?: number; agent?: { tokens?: number; durationMs?: number; tools?: number; type?: string };
  event?: 'interrupted' | 'compact' | 'error' | 'local'; meta?: any; hidden?: boolean;
};

const fileUrl = (f: string) => `/api/file?p=${encodeURIComponent(f)}`;

function cacheImage(b64: string, mediaType?: string) {
  const ext = ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' } as Record<string, string>)[mediaType || ''] || '.png';
  const hash = crypto.createHash('sha1').update(b64).digest('hex').slice(0, 20);
  const file = path.join(CACHE_DIR, hash + ext);
  if (!fs.existsSync(file)) fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return fileUrl(file);
}
const resultText = (c: any): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : '';
const resultImages = (c: any): string[] =>
  Array.isArray(c) ? c.filter((x) => x.type === 'image' && x.source?.data).map((x) => cacheImage(x.source.data, x.source.media_type)) : [];

const IMG_PATH = /\[Imagen adjunta: ([^\]]+)\]/g;
/** Claude Code guarda lo pegado como <pasted_content id="…">…</pasted_content id="…">: en el chat se ve solo el texto. */
const PASTED = /<pasted_content(?: id="[^"]*")?>\n?([\s\S]*?)\n?<\/pasted_content(?: id="[^"]*")?>/g;

function countPatch(patch: any[]): { add: number; del: number } {
  let add = 0, del = 0;
  for (const h of patch || []) for (const l of h.lines || []) { if (l[0] === '+') add++; else if (l[0] === '-') del++; }
  return { add, del };
}

export class Transcript {
  items: Item[] = [];
  aiTitle: string | null = null;
  private lastLocal: string | null = null;
  /** Elementos que no se enseñan en el chat (los /context que pide Orquesta por su cuenta). */
  hidden = new Set<string>();
  onHide?: (id: string) => void;
  /** Si llega un /context después de este momento, lo ha pedido Orquesta: se oculta. */
  hideCtxSince = 0;
  private hidingCtx = false;
  context: Contexto | null = null;
  /** Lo que se enseña: todo menos lo oculto. */
  get visible() { return this.items.filter((i) => !i.hidden); }
  private index = new Map<string, number>();
  private tools = new Map<string, number>();
  private offset = 0;
  private partial = '';
  constructor(public file: string | null) {}

  private hide(id: string) { if (!this.hidden.has(id)) { this.hidden.add(id); this.onHide?.(id); } }
  private push(item: Item, changed: Map<string, Item>) {
    if (this.hidden.has(item.id)) item.hidden = true;
    const at = this.index.get(item.id);
    if (at !== undefined) { this.items[at] = item; } else { this.index.set(item.id, this.items.length); this.items.push(item); }
    changed.set(item.id, item);
  }

  /** Lee lo nuevo del fichero y devuelve los elementos creados o cambiados. */
  async read(): Promise<Item[]> {
    if (!this.file) return [];
    let st; try { st = await fsp.stat(this.file); } catch { return []; }
    if (st.size < this.offset) { this.reset(); }
    if (st.size === this.offset) return [];
    const fh = await fsp.open(this.file, 'r');
    const buf = Buffer.alloc(st.size - this.offset);
    await fh.read(buf, 0, buf.length, this.offset); await fh.close();
    this.offset = st.size;
    const lines = (this.partial + buf.toString('utf8')).split('\n');
    this.partial = lines.pop() || '';
    const changed = new Map<string, Item>();
    for (const l of lines) if (l.trim()) { try { this.ingest(JSON.parse(l), changed); } catch { /* línea rara */ } }
    return [...changed.values()];
  }
  reset() { this.items = []; this.index.clear(); this.tools.clear(); this.offset = 0; this.partial = ''; }

  private ingest(rec: any, changed: Map<string, Item>) {
    if (rec.isSidechain) return;
    const ts = rec.timestamp ? Date.parse(rec.timestamp) : Date.now();
    const content = rec.message?.content;

    if (rec.type === 'ai-title' && rec.aiTitle) { this.aiTitle = rec.aiTitle; return; }
    if (rec.type === 'system' && rec.subtype === 'compact_boundary') {
      const m = rec.compactMetadata || {};
      this.push({ id: rec.uuid, ts, kind: 'event', event: 'compact', meta: { trigger: m.trigger, pre: m.preTokens, post: m.postTokens } }, changed);
      return;
    }
    // Órdenes "/" (versiones nuevas: registros system/local_command).
    if (rec.type === 'system' && rec.subtype === 'local_command' && typeof rec.content === 'string') {
      const t = rec.content;
      const cmd = t.match(/<command-name>\/?([^<]+)<\/command-name>/);
      if (cmd) {
        const args = t.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1]?.trim();
        this.hidingCtx = cmd[1].trim() === 'context' && !args && this.hideCtxSince > 0 && ts >= this.hideCtxSince;
        if (this.hidingCtx) this.hide(rec.uuid);
        this.push({ id: rec.uuid, ts, kind: 'user', text: `/${cmd[1].trim()}${args ? ' ' + args : ''}`, images: [] }, changed);
        return;
      }
      const out = t.match(/<local-command-std(?:out|err)>([\s\S]*?)<\/local-command-std(?:out|err)>/);
      const text = out?.[1].replace(/\x1b\[[0-9;]*m/g, '').trim();
      if (text && this.hidingCtx) this.hide(rec.uuid);
      if (text) { this.lastLocal = rec.uuid; this.push({ id: rec.uuid, ts, kind: 'event', event: 'local', text: text.slice(0, 6000) }, changed); }
      return;
    }
    // Versión en Markdown de esa salida (p. ej. /context): sustituye a la de la terminal.
    if (rec.type === 'user' && rec.isMeta && rec.rowSource === 'local' && typeof content === 'string' && this.lastLocal) {
      const ctx = parseContext(content, ts);
      if (ctx) { this.context = ctx; if (this.hidingCtx) { this.hidingCtx = false; this.hideCtxSince = 0; } }
      this.push({ id: this.lastLocal, ts, kind: 'event', event: 'local', text: content.slice(0, 8000), meta: { md: true, ...(ctx ? { context: ctx } : {}) } }, changed);
      this.lastLocal = null;
      return;
    }
    if (rec.type === 'user') {
      if (rec.isMeta || rec.isCompactSummary || rec.isVisibleInTranscriptOnly) return;
      const texts: string[] = []; const images: string[] = [];
      const addText = (t: string) => {
        if (/^\[Request interrupted by user/.test(t)) { this.push({ id: rec.uuid + ':int', ts, kind: 'event', event: 'interrupted' }, changed); return; }
        // Órdenes "/" que escribiste y su salida.
        const cmd = t.match(/<command-name>\/?([^<]+)<\/command-name>/);
        if (cmd) { const args = t.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1]?.trim(); texts.push(`/${cmd[1].trim()}${args ? ' ' + args : ''}`); return; }
        const out = t.match(/<local-command-std(?:out|err)>([\s\S]*?)<\/local-command-std(?:out|err)>/);
        if (out) {
          const text = out[1].replace(/\x1b\[[0-9;]*m/g, '').trim();
          if (text) this.push({ id: rec.uuid + ':out', ts, kind: 'event', event: 'local', text: text.slice(0, 4000) }, changed);
          return;
        }
        if (t.includes('<pasted_content')) t = t.replace(PASTED, '$1'); // lo tuyo, pegado: nunca es un aviso interno
        else if (t.startsWith('<') || t.startsWith('Caveat:')) return; // avisos internos del sistema
        const clean = t.replace(IMG_PATH, (_m, p) => { images.push(fileUrl(p.trim())); return ''; }).trim();
        if (clean) texts.push(clean);
      };
      if (typeof content === 'string') addText(content);
      else if (Array.isArray(content)) {
        for (const c of content) {
          if (c.type === 'text') addText(c.text);
          else if (c.type === 'image' && c.source?.data) images.push(cacheImage(c.source.data, c.source.media_type));
          else if (c.type === 'tool_result') this.toolResult(c, rec.toolUseResult, changed, ts);
        }
      }
      if (texts.length || images.length) this.push({ id: rec.uuid, ts, kind: 'user', text: texts.join('\n'), images }, changed);
      return;
    }
    if (rec.type === 'assistant' && Array.isArray(content)) {
      if (rec.isApiErrorMessage) {
        this.push({ id: rec.uuid, ts, kind: 'event', event: 'error', text: resultText(content) }, changed);
        return;
      }
      content.forEach((c: any, i: number) => {
        const id = `${rec.uuid}:${i}`;
        if (c.type === 'text' && c.text.trim()) this.push({ id, ts, kind: 'assistant', text: c.text, model: rec.message.model }, changed);
        else if (c.type === 'tool_use') {
          const item: Item = { id, ts, kind: 'tool', toolId: c.id, name: c.name, input: c.input, done: false };
          if (c.name === 'Write' && typeof c.input?.content === 'string') item.add = c.input.content.split('\n').length;
          this.push(item, changed);
          this.tools.set(c.id, this.index.get(id)!);
        }
      });
    }
  }

  private toolResult(c: any, tur: any, changed: Map<string, Item>, ts: number) {
    const at = this.tools.get(c.tool_use_id);
    if (at === undefined) return;
    const item = { ...this.items[at] };
    item.done = true;
    item.doneTs = ts;
    item.error = !!c.is_error;
    item.output = resultText(c.content).slice(0, 6000);
    item.images = [...(item.images || []), ...resultImages(c.content)];
    if (tur && typeof tur === 'object') {
      if (Array.isArray(tur.structuredPatch) && tur.structuredPatch.length) Object.assign(item, countPatch(tur.structuredPatch));
      if (tur.totalTokens !== undefined) item.agent = { tokens: tur.totalTokens, durationMs: tur.totalDurationMs, tools: tur.totalToolUseCount, type: tur.agentType };
      if (tur.interrupted) item.error = true;
    }
    this.items[at] = item;
    changed.set(item.id, item);
  }
}

/** Busca el .jsonl de una sesión por su id en ~/.claude/projects. */
export async function findTranscript(home: string, id: string) {
  const base = path.join(home, '.claude', 'projects');
  for (const d of await fsp.readdir(base).catch(() => [] as string[])) {
    const p = path.join(base, d, `${id}.jsonl`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}
