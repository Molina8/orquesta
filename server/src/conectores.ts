// Conectores: qué skills y servidores MCP tiene cada agente, para verlo en la app.
// Solo lee la configuración pública de cada agente (nombres, descripción, comando o dominio):
// nunca valores de cabeceras, variables de entorno ni argumentos, que pueden llevar claves,
// y nunca los ficheros de credenciales (p. ej. el token de Antigravity), que ni se abren.
import fs from 'node:fs';
import path from 'node:path';

export type Skill = { nombre: string; descripcion: string; origen: string };
export type Mcp = { nombre: string; tipo: 'local' | 'remoto'; donde: string; origen: string };
export type ConectoresAgente = { agente: 'claude' | 'antigravity' | 'codex' | 'opencode'; skills: Skill[]; mcp: Mcp[] };
type Proyecto = { nombre: string; ruta: string };

const leer = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const json = (f: string) => { const t = leer(f); if (!t?.trim()) return null; try { return JSON.parse(t); } catch { return null; } };
/** JSON con comentarios y comas finales (opencode.jsonc). */
const jsonc = (f: string) => {
  const t = leer(f); if (!t) return null;
  const limpio = t.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s ?? '').replace(/,(\s*[}\]])/g, '$1');
  try { return JSON.parse(limpio); } catch { return null; }
};

function frontmatter(t: string) {
  const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const campo = (k: string) => {
    const r = m?.[1].match(new RegExp(`^${k}:[ \\t]*(.*)$`, 'm'));
    if (!r) return '';
    let v = r[1].trim();
    if (v === '>' || v === '|' || v === '>-' || v === '|-') { // texto en varias líneas sangradas
      const resto = m![1].slice(m![1].indexOf(r[0]) + r[0].length).split('\n').slice(1);
      v = resto.filter((l, i) => /^\s+\S/.test(l) && resto.slice(0, i).every((x) => /^\s+\S/.test(x))).map((l) => l.trim()).join(' ');
    }
    return v.replace(/^["']|["']$/g, '');
  };
  return { nombre: campo('name'), descripcion: campo('description') };
}

/** Skills de una carpeta: cada subcarpeta con SKILL.md es una. */
function skillsEn(dir: string, origen: string): Skill[] {
  let ents: fs.Dirent[] = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const out: Skill[] = [];
  for (const e of ents) {
    if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
    const t = leer(path.join(dir, e.name, 'SKILL.md'));
    if (t == null) continue;
    const f = frontmatter(t);
    out.push({ nombre: f.nombre || e.name, descripcion: f.descripcion.slice(0, 300), origen });
  }
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

const host = (u: string) => { try { return new URL(u).host; } catch { return 'remoto'; } };
function mcpDe(nombre: string, c: any, origen: string): Mcp {
  const url = c?.url || c?.serverUrl || c?.httpUrl;
  if (url) return { nombre, tipo: 'remoto', donde: host(url), origen };
  const cmd = Array.isArray(c?.command) ? c.command[0] : c?.command;
  return { nombre, tipo: 'local', donde: cmd ? path.basename(String(cmd)) : 'local', origen };
}
const mcpsDe = (o: any, origen: string): Mcp[] => (o && typeof o === 'object' ? Object.entries(o).map(([n, c]) => mcpDe(n, c, origen)) : []);

/** [mcp_servers.NOMBRE] de ~/.codex/config.toml: solo el nombre y el comando o la URL. */
function mcpCodex(f: string): Mcp[] {
  const t = leer(f); if (!t) return [];
  const out: Mcp[] = [];
  const re = /^\[mcp_servers\.("?)([^"\]\s]+)\1\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/gm;
  for (const m of t.matchAll(re)) {
    const cuerpo = m[3];
    const url = cuerpo.match(/^\s*url\s*=\s*"([^"]+)"/m)?.[1];
    const cmd = cuerpo.match(/^\s*command\s*=\s*"([^"]+)"/m)?.[1];
    out.push(mcpDe(m[2], url ? { url } : { command: cmd }, 'tuyo'));
  }
  return out;
}

/** Plugins de Claude Code instalados: sus skills y sus MCP. */
function pluginsClaude(home: string) {
  const d = json(path.join(home, '.claude/plugins/installed_plugins.json'));
  const skills: Skill[] = [], mcp: Mcp[] = [];
  for (const [id, v] of Object.entries<any>(d?.plugins || {})) {
    const inst = (Array.isArray(v) ? v[0] : v)?.installPath;
    if (!inst) continue;
    const nombre = id.split('@')[0];
    skills.push(...skillsEn(path.join(inst, 'skills'), `plugin ${nombre}`));
    const m = json(path.join(inst, '.mcp.json'));
    mcp.push(...mcpsDe(m?.mcpServers || m, `plugin ${nombre}`));
  }
  return { skills, mcp };
}

const sinRepetir = <T extends { nombre: string }>(l: T[]) => l.filter((x, i) => l.findIndex((y) => y.nombre === x.nombre) === i);

export function conectores(home: string, proyectos: Proyecto[]): ConectoresAgente[] {
  const h = (p: string) => path.join(home, p);
  const deProyectos = (sub: string[]) => proyectos.flatMap((p) => sub.flatMap((s) => skillsEn(path.join(p.ruta, s), `proyecto ${p.nombre}`)));
  const compartidas = skillsEn(h('.agents/skills'), 'compartida');

  const cj = json(h('.claude.json'));
  const pc = pluginsClaude(home);
  const claude: ConectoresAgente = {
    agente: 'claude',
    skills: sinRepetir([...skillsEn(h('.claude/skills'), 'tuya'), ...pc.skills, ...deProyectos(['.claude/skills'])]),
    mcp: sinRepetir([...mcpsDe(cj?.mcpServers, 'tuyo'), ...pc.mcp,
      ...proyectos.flatMap((p) => [...mcpsDe(cj?.projects?.[p.ruta]?.mcpServers, `proyecto ${p.nombre}`), ...mcpsDe(json(path.join(p.ruta, '.mcp.json'))?.mcpServers, `proyecto ${p.nombre}`)])]),
  };

  const codex: ConectoresAgente = {
    agente: 'codex',
    skills: sinRepetir([...compartidas, ...skillsEn(h('.codex/skills'), 'tuya'), ...skillsEn(h('.codex/skills/.system'), 'integrada'), ...deProyectos(['.agents/skills'])]),
    mcp: mcpCodex(h('.codex/config.toml')),
  };

  const oc = jsonc(h('.config/opencode/opencode.jsonc')) || jsonc(h('.config/opencode/opencode.json'));
  const opencode: ConectoresAgente = {
    agente: 'opencode',
    skills: sinRepetir([...skillsEn(h('.config/opencode/skills'), 'tuya'), ...skillsEn(h('.claude/skills'), 'de Claude'), ...compartidas,
      ...deProyectos(['.opencode/skills', '.claude/skills', '.agents/skills'])]),
    mcp: mcpsDe(oc?.mcp, 'tuyo'),
  };

  // Antigravity: solo carpetas de skills y su mcp_config.json. Su token de acceso no se toca.
  const g = (p: string) => h(path.join('.gemini', p));
  const pluginsAg = (dir: string) => { try { return fs.readdirSync(dir).flatMap((n) => skillsEn(path.join(dir, n, 'skills'), `plugin ${n}`)); } catch { return []; } };
  const antigravity: ConectoresAgente = {
    agente: 'antigravity',
    skills: sinRepetir([...skillsEn(g('antigravity-cli/skills'), 'tuya'), ...skillsEn(g('skills'), 'tuya'), ...skillsEn(g('config/skills'), 'tuya'),
      ...pluginsAg(g('config/plugins')), ...pluginsAg(g('antigravity-cli/plugins')),
      ...skillsEn(g('antigravity-cli/builtin/skills'), 'integrada'), ...deProyectos(['.agents/skills', '.agent/skills'])]),
    mcp: mcpsDe(json(g('config/mcp_config.json'))?.mcpServers, 'tuyo'),
  };

  return [claude, antigravity, codex, opencode];
}
