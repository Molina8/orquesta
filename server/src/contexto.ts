// Reparto de la ventana de contexto: se lee de la versión en Markdown que Claude Code guarda al ejecutar /context.

export type Contexto = {
  at: number; model?: string; used: number; total: number; pct: number;
  cats: { name: string; tokens: number; pct: number }[];
  memory: { path: string; tokens: number }[];
  skills: { name: string; tokens: number }[];
  mcp: { server: string; tools: number; tokens: number }[];
  counts?: string;
};

/** "3.6k" → 3600, "1m" → 1000000, "~480" → 480, "<0.1%" → 0.1 */
const num = (s: string) => {
  const m = String(s).replace(/[~<,\s]/g, '').match(/^([\d.]+)([km]?)/i);
  if (!m) return 0;
  return Math.round(Number(m[1]) * (m[2].toLowerCase() === 'k' ? 1e3 : m[2].toLowerCase() === 'm' ? 1e6 : 1));
};
const pctOf = (s: string) => Number(String(s).replace(/[<%\s]/g, '')) || 0;

/** Filas de la tabla que sigue a un título "### …". */
function table(md: string, title: RegExp): string[][] {
  const lines = md.split('\n');
  const at = lines.findIndex((l) => /^#{2,4}\s/.test(l) && title.test(l));
  if (at < 0) return [];
  const rows: string[][] = [];
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^#{2,4}\s/.test(l)) break;
    if (!l.startsWith('|') || /^\|[\s:-]+\|/.test(l)) continue;
    rows.push(l.slice(1, -1).split('|').map((c) => c.trim()));
  }
  return rows.slice(1); // sin la cabecera
}

/** Herramientas MCP cargadas, sumadas por servidor ("and N more" va a "otras"). */
function mcpByServer(rows: string[][]) {
  const by = new Map<string, { server: string; tools: number; tokens: number }>();
  for (const [tool, server, t] of rows) {
    const more = tool.match(/and (\d+) more/i);
    const k = more ? 'otras' : server || 'otras';
    const e = by.get(k) || { server: k, tools: 0, tokens: 0 };
    e.tools += more ? Number(more[1]) : 1; e.tokens += num(t);
    by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.tokens - a.tokens);
}

export function parseContext(md: string, at: number): Contexto | null {
  if (!/^#+\s*Context Usage/im.test(md)) return null;
  const tok = md.match(/\*\*Tokens:\*\*\s*([\d.,]+[km]?)\s*\/\s*([\d.,]+[km]?)\s*\((\d+(?:\.\d+)?)%\)/i);
  const model = md.match(/\*\*Model:\*\*\s*(\S+)/)?.[1];
  // Las categorías "(deferred)" son herramientas que no están cargadas: no ocupan contexto.
  const cats = table(md, /usage by category/i).filter(([name]) => !/deferred/i.test(name)).map(([name, t, p]) => ({ name, tokens: num(t), pct: pctOf(p) }));
  if (!tok || !cats.length) return null;
  return {
    at, model, used: num(tok[1]), total: num(tok[2]), pct: Number(tok[3]), cats,
    memory: table(md, /memory files/i).map(([, p, t]) => ({ path: p, tokens: num(t) })).filter((x) => x.path),
    skills: table(md, /^#+\s*skills/i).map(([n, , t]) => ({ name: n, tokens: num(t) })).filter((x) => x.name),
    mcp: mcpByServer(table(md, /^#+\s*mcp tools\s*$/i)),
  };
}
