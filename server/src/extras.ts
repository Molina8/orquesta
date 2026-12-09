// Comandos y skills para "/", búsqueda de archivos para "@", historial de todas las conversaciones y búsqueda global.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { HOME } from './config.ts';

const run = promisify(execFile);
const PROJECTS = path.join(HOME, '.claude', 'projects');

// ---------- "/" comandos y skills ----------
export type Command = { name: string; description: string; kind: 'orden' | 'skill' | 'comando' };
// Órdenes de Claude Code que funcionan bien desde un chat (sin menús interactivos y sin tocar ajustes globales).
const BUILTIN: Command[] = [
  { name: 'compact', description: 'Resume la conversación para liberar contexto', kind: 'orden' },
  { name: 'clear', description: 'Empieza la conversación de cero en esta sesión', kind: 'orden' },
  { name: 'context', description: 'Muestra cuánto contexto se está usando', kind: 'orden' },
  { name: 'init', description: 'Crea un CLAUDE.md con lo que necesita saber del proyecto', kind: 'orden' },
  { name: 'review', description: 'Revisa los cambios actuales', kind: 'orden' },
  { name: 'security-review', description: 'Revisión de seguridad de los cambios pendientes', kind: 'orden' },
  { name: 'cost', description: 'Uso de esta sesión', kind: 'orden' },
];

function frontmatter(file: string) {
  try {
    const head = fs.readFileSync(file, 'utf8').slice(0, 4000);
    const m = head.match(/^---\n([\s\S]*?)\n---/);
    if (!m) return {};
    const get = (k: string) => {
      const r = m[1].match(new RegExp(`^${k}:[ \\t]*(.*)$((?:\\n[ \\t]+.*)*)`, 'm'));
      if (!r) return undefined;
      // Admite valores en bloque de YAML (">-", "|") en las líneas sangradas siguientes.
      const v = /^[>|][-+]?$/.test(r[1].trim()) || !r[1].trim() ? r[2].replace(/\n[ \t]+/g, ' ') : r[1];
      return v.trim().replace(/^["']|["']$/g, '');
    };
    return { name: get('name'), description: get('description') };
  } catch { return {}; }
}
function skillsIn(dir: string, prefix = ''): Command[] {
  const out: Command[] = [];
  for (const d of safeReaddir(dir)) {
    const f = path.join(dir, d, 'SKILL.md');
    if (!fs.existsSync(f)) continue;
    const fm = frontmatter(f);
    out.push({ name: prefix + (fm.name || d), description: fm.description || '', kind: 'skill' });
  }
  return out;
}
function commandsIn(dir: string, prefix = ''): Command[] {
  return safeReaddir(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const fm = frontmatter(path.join(dir, f));
    return { name: prefix + f.replace(/\.md$/, ''), description: fm.description || '', kind: 'comando' as const };
  });
}
const safeReaddir = (d: string) => { try { return fs.readdirSync(d); } catch { return []; } };

export function listCommands(cwd?: string): Command[] {
  const out = [...BUILTIN, ...skillsIn(path.join(HOME, '.claude', 'skills')), ...commandsIn(path.join(HOME, '.claude', 'commands'))];
  if (cwd) out.push(...skillsIn(path.join(cwd, '.claude', 'skills')), ...commandsIn(path.join(cwd, '.claude', 'commands')));
  // Skills de plugins activados.
  let enabled: string[] = [];
  try { enabled = Object.entries(JSON.parse(fs.readFileSync(path.join(HOME, '.claude', 'settings.json'), 'utf8')).enabledPlugins || {}).filter(([, v]) => v).map(([k]) => k); } catch { /* nada */ }
  const cache = path.join(HOME, '.claude', 'plugins', 'cache');
  for (const id of enabled) {
    const [plugin, market] = id.split('@');
    const base = path.join(cache, market || '', plugin);
    const versions = safeReaddir(base).sort();
    const v = versions[versions.length - 1];
    if (!v) continue;
    out.push(...skillsIn(path.join(base, v, 'skills'), `${plugin}:`), ...commandsIn(path.join(base, v, 'commands'), `${plugin}:`));
  }
  const seen = new Set<string>();
  return out.filter((c) => (seen.has(c.name) ? false : (seen.add(c.name), true)));
}

// ---------- "@" archivos del proyecto ----------
const fileCache = new Map<string, { at: number; files: string[] }>();
async function projectFiles(cwd: string) {
  const c = fileCache.get(cwd);
  if (c && Date.now() - c.at < 30000) return c.files;
  let files: string[] = [];
  try {
    const { stdout } = await run('git', ['-C', cwd, 'ls-files', '-co', '--exclude-standard'], { maxBuffer: 50e6 });
    files = stdout.split('\n').filter(Boolean);
  } catch {
    const walk = (d: string, rel: string, depth: number) => {
      if (files.length > 20000 || depth > 8) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__') continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(path.join(d, e.name), r, depth + 1); else files.push(r);
      }
    };
    try { walk(cwd, '', 0); } catch { /* sin permiso */ }
  }
  fileCache.set(cwd, { at: Date.now(), files });
  return files;
}
export async function findFiles(cwd: string, query: string) {
  const files = await projectFiles(cwd);
  const q = query.toLowerCase();
  if (!q) return files.slice(0, 30);
  const scored: { f: string; s: number }[] = [];
  for (const f of files) {
    const lf = f.toLowerCase(), base = lf.split('/').pop()!;
    let s = -1;
    if (base.startsWith(q)) s = 0; else if (base.includes(q)) s = 1; else if (lf.includes(q)) s = 2;
    else { let i = 0; for (const ch of lf) if (ch === q[i]) i++; if (i === q.length) s = 3; }
    if (s >= 0) scored.push({ f, s: s * 1000 + f.length });
  }
  return scored.sort((a, b) => a.s - b.s).slice(0, 30).map((x) => x.f);
}

// ---------- historial de todas las conversaciones del servidor ----------
export type Conversation = { id: string; title: string; cwd: string | null; mtime: number; size: number; prompt: string | null };
let histCache: { at: number; list: Conversation[] } | null = null;

async function readHead(file: string, bytes: number) {
  const fh = await fsp.open(file, 'r');
  try { const b = Buffer.alloc(bytes); const { bytesRead } = await fh.read(b, 0, bytes, 0); return b.subarray(0, bytesRead).toString('utf8'); } finally { await fh.close(); }
}
async function readTail(file: string, size: number, bytes: number) {
  const fh = await fsp.open(file, 'r');
  try { const n = Math.min(size, bytes); const b = Buffer.alloc(n); await fh.read(b, 0, n, size - n); return b.toString('utf8'); } finally { await fh.close(); }
}
const firstPrompt = (text: string) => {
  for (const l of text.split('\n')) {
    if (!l.includes('"type":"user"')) continue;
    try {
      const r = JSON.parse(l);
      if (r.isMeta || r.isSidechain) continue;
      const c = r.message?.content;
      const t = typeof c === 'string' ? c : Array.isArray(c) ? c.find((x: any) => x.type === 'text')?.text : null;
      if (t && !t.startsWith('<') && !t.startsWith('Caveat')) return t.replace(/\[Imagen adjunta: [^\]]+\]/g, '').trim().slice(0, 200);
    } catch { /* línea cortada */ }
  }
  return null;
};

export async function history(): Promise<Conversation[]> {
  if (histCache && Date.now() - histCache.at < 20000) return histCache.list;
  const out: Conversation[] = [];
  for (const d of safeReaddir(PROJECTS)) {
    for (const f of safeReaddir(path.join(PROJECTS, d))) {
      if (!f.endsWith('.jsonl')) continue;
      const file = path.join(PROJECTS, d, f);
      let st; try { st = fs.statSync(file); } catch { continue; }
      if (st.size < 200) continue;
      out.push({ id: f.replace(/\.jsonl$/, ''), title: '', cwd: null, mtime: st.mtimeMs, size: st.size, prompt: null });
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  const list = out.slice(0, 400);
  await Promise.all(list.map(async (c) => {
    const file = transcriptFile(c.id);
    if (!file) return;
    try {
      const head = await readHead(file, 64000);
      const tail = await readTail(file, c.size, 64000);
      c.cwd = head.match(/"cwd":"([^"]+)"/)?.[1] || null;
      const titles = [...(head + tail).matchAll(/"(?:customTitle|aiTitle)":"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
      c.prompt = firstPrompt(head);
      c.title = titles[titles.length - 1] || c.prompt?.split('\n')[0].slice(0, 80) || 'Sin título';
    } catch { /* ilegible */ }
  }));
  histCache = { at: Date.now(), list };
  return list;
}

const fileIndex = new Map<string, string>();
export function transcriptFile(id: string) {
  const c = fileIndex.get(id);
  if (c && fs.existsSync(c)) return c;
  for (const d of safeReaddir(PROJECTS)) {
    const f = path.join(PROJECTS, d, `${id}.jsonl`);
    if (fs.existsSync(f)) { fileIndex.set(id, f); return f; }
  }
  return null;
}

/** Búsqueda global: conversaciones que contienen el texto, con un fragmento alrededor. */
export async function search(query: string) {
  const q = query.trim();
  if (q.length < 2) return [];
  let files: string[] = [];
  try {
    const { stdout } = await run('grep', ['-rliF', '--include=*.jsonl', '--', q, PROJECTS], { maxBuffer: 20e6, timeout: 15000 });
    files = stdout.split('\n').filter(Boolean);
  } catch (e: any) { files = (e.stdout || '').split('\n').filter(Boolean); }
  files = files.filter((f) => !f.includes('/subagents/')).map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, 40).map((x) => x.f);
  const hist = await history();
  const lower = q.toLowerCase();
  const results = [];
  for (const f of files) {
    const id = path.basename(f, '.jsonl');
    const snippets: { who: 'tú' | 'Claude'; text: string; ts: number }[] = [];
    const text = await fsp.readFile(f, 'utf8');
    for (const l of text.split('\n')) {
      if (snippets.length >= 3) break;
      if (!l.toLowerCase().includes(lower)) continue;
      try {
        const r = JSON.parse(l);
        if (r.isSidechain || r.isMeta || (r.type !== 'user' && r.type !== 'assistant')) continue;
        const c = r.message?.content;
        const parts: string[] = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((x: any) => x.type === 'text').map((x: any) => x.text) : [];
        for (const p of parts) {
          const i = p.toLowerCase().indexOf(lower);
          if (i < 0 || p.startsWith('<')) continue;
          const start = Math.max(0, i - 70);
          snippets.push({ who: r.type === 'user' ? 'tú' : 'Claude', text: (start ? '…' : '') + p.slice(start, i + q.length + 110).replace(/\s+/g, ' ') + '…', ts: Date.parse(r.timestamp) || 0 });
          break;
        }
      } catch { /* línea rara */ }
    }
    if (!snippets.length) continue;
    const h = hist.find((x) => x.id === id);
    results.push({ id, title: h?.title || id.slice(0, 8), cwd: h?.cwd || null, mtime: fs.statSync(f).mtimeMs, snippets });
  }
  return results;
}
