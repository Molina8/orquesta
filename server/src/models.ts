// Modelos disponibles con su número de versión, deducidos de tus propios transcripts (sin listas fijas),
// y el nivel de razonamiento por defecto de cada uno según ~/.claude/settings.json.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HOME } from './config.ts';

export type ModelInfo = { alias: string; id: string | null; label: string; defaultEffort: string | null };
const FAMILIES = ['opus', 'sonnet', 'haiku'];
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

let cache: { at: number; list: ModelInfo[] } | null = null;

const label = (id: string) => {
  const m = id.match(/claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}` : id;
};
const version = (id: string) => { const m = id.match(/-(\d+)(?:-(\d{1,2}))?(?!\d)/); return m ? Number(m[1]) * 100 + Number(m[2] || 0) : 0; };

async function seenModels(): Promise<Map<string, string>> {
  const base = path.join(HOME, '.claude', 'projects');
  const files: { f: string; t: number }[] = [];
  for (const d of await fsp.readdir(base).catch(() => [] as string[])) {
    for (const f of await fsp.readdir(path.join(base, d)).catch(() => [] as string[])) {
      if (!f.endsWith('.jsonl')) continue;
      const full = path.join(base, d, f);
      try { files.push({ f: full, t: fs.statSync(full).mtimeMs }); } catch { /* nada */ }
    }
  }
  files.sort((a, b) => b.t - a.t);
  const best = new Map<string, string>();
  for (const { f } of files.slice(0, 200)) {
    const fh = await fsp.open(f, 'r');
    const size = (await fh.stat()).size;
    const buf = Buffer.alloc(Math.min(size, 96e3));
    await fh.read(buf, 0, buf.length, Math.max(0, size - buf.length)); await fh.close();
    for (const m of buf.toString('utf8').matchAll(/"model":"(claude-([a-z]+)-[0-9-]+)"/g)) {
      const [, id, fam] = m;
      const cur = best.get(fam);
      if (!cur || version(id) > version(cur)) best.set(fam, id.replace(/-\d{8}$/, ''));
    }
  }
  return best;
}

export async function listModels(): Promise<ModelInfo[]> {
  if (cache && Date.now() - cache.at < 3600e3) return cache.list;
  const seen = await seenModels().catch(() => new Map<string, string>());
  let settings: any = {};
  try { settings = JSON.parse(fs.readFileSync(path.join(HOME, '.claude', 'settings.json'), 'utf8')); } catch { /* sin ajustes */ }
  const fams = [...new Set([...FAMILIES, ...seen.keys()])];
  const list = fams.map((fam) => {
    const id = seen.get(fam) || null;
    return { alias: fam, id, label: id ? label(id) : fam[0].toUpperCase() + fam.slice(1), defaultEffort: (id && settings.modelSettings?.[id]?.effortLevel) || settings.effortLevel || null };
  });
  cache = { at: Date.now(), list };
  return list;
}
