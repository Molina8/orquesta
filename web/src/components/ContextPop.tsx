// Reparto de la ventana de contexto (lo mismo que /context en Claude Code), en una ventana flotante.
import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { api, type Session } from '../store';
import { ago } from '../util';
import { Popover, Ring } from './ui';

type Ctx = {
  at: number; model?: string; used: number; total: number; pct: number;
  cats: { name: string; tokens: number; pct: number }[];
  memory: { path: string; tokens: number }[];
  skills: { name: string; tokens: number }[];
  mcp: { server: string; tools: number; tokens: number }[];
};
type Res = { context: Ctx | null; fresh: boolean; reason?: string };

// Orden fijo de categorías → color (paleta categórica validada, en su orden).
const CATS: { keys: string[]; label: string; hint: string }[] = [
  { keys: ['System prompt'], label: 'Instrucciones del sistema', hint: 'Las de Claude Code y las de Orquesta' },
  { keys: ['System tools'], label: 'Herramientas de Claude Code', hint: 'Leer, editar, Bash, buscar…' },
  { keys: ['MCP tools', 'MCP server instructions'], label: 'Herramientas MCP', hint: 'Las que están cargadas y sus instrucciones' },
  { keys: ['Custom agents'], label: 'Agentes', hint: 'Subagentes que puede lanzar' },
  { keys: ['Memory files'], label: 'Memoria', hint: 'CLAUDE.md y reglas' },
  { keys: ['Skills'], label: 'Skills', hint: 'La descripción de cada una' },
  { keys: ['Messages'], label: 'Conversación', hint: 'Mensajes, respuestas y resultados de herramientas' },
];

const k = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)} M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e5 ? 0 : 1).replace('.', ',')} k` : String(n));
const pc = (p: number) => (p > 0 && p < 0.1 ? '<0,1 %' : `${(Math.round(p * 10) / 10).toString().replace('.', ',')} %`);

export function ContextButton({ s, ctx }: { s: Session; ctx: number }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return <>
    <button className="chip" title="Ver cómo se reparte el contexto" aria-label={`Contexto usado: ${Math.round(ctx)} %. Ver el reparto`} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
      <Ring p={ctx} c={ctx >= 70 ? 'var(--att)' : undefined} />{Math.round(ctx)}%
    </button>
    {anchor && <Popover anchor={anchor} onClose={() => setAnchor(null)} up className="ctx-pop"><ContextPanel s={s} /></Popover>}
  </>;
}

function ContextPanel({ s }: { s: Session }) {
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState('');
  const [hover, setHover] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { api<Res>(`/api/sessions/${s.id}/context`, { body: {} }).then(setRes).catch((e) => setErr(e.message)); }, [s.id]);

  if (err) return <div className="ctx-note">{err}</div>;
  if (!res) return <div className="ctx-load"><span className="st starting" />Midiendo el contexto…</div>;
  const c = res.context;
  if (!c) return <div className="ctx-note">{res.reason === 'trabajando' ? 'Está trabajando: el reparto se puede ver cuando termine el turno.' : res.reason === 'cerrada' ? 'La sesión está cerrada. Escríbele para despertarla y vuelve a mirar.' : 'No se ha podido leer el reparto ahora mismo. Prueba otra vez en un momento.'}</div>;

  const used = CATS.map((cat, i) => {
    const rows = c.cats.filter((x) => cat.keys.includes(x.name));
    return { ...cat, i, tokens: rows.reduce((a, x) => a + x.tokens, 0), pct: rows.reduce((a, x) => a + x.pct, 0) };
  });
  const known = CATS.flatMap((x) => x.keys).concat(['Free space', 'Autocompact buffer']);
  const other = c.cats.filter((x) => !known.includes(x.name));
  if (other.length) used.push({ keys: [], label: 'Otros', hint: other.map((o) => o.name).join(', '), i: 7, tokens: other.reduce((a, x) => a + x.tokens, 0), pct: other.reduce((a, x) => a + x.pct, 0) });
  const free = c.cats.find((x) => x.name === 'Free space');
  const buffer = c.cats.find((x) => x.name === 'Autocompact buffer');
  const shown = used.filter((u) => u.tokens > 0);
  const sum = shown.reduce((a, u) => a + u.tokens, 0) || 1;

  return <div className="ctx">
    <div className="ctx-h"><b>Contexto</b><span>{k(c.used)} de {k(c.total)} · {pc(c.pct)}</span></div>
    {!res.fresh && <div className="ctx-stale"><Icon n="clock" size={12} />{res.reason === 'trabajando' ? 'Está trabajando: es' : res.reason === 'cerrada' ? 'Está cerrada: es' : 'Es'} la lectura de {ago(c.at)}</div>}
    <div className="ctx-bar" role="img" aria-label={`Lo que ocupa el contexto: ${shown.map((u) => `${u.label} ${k(u.tokens)}`).join(', ')}`}>
      {shown.map((u) => <i key={u.label} className={'c' + (u.i + 1) + (hover === u.i ? ' on' : '') + (hover !== null && hover !== u.i ? ' dim' : '')}
        style={{ flexGrow: u.tokens / sum }} onMouseEnter={() => setHover(u.i)} onMouseLeave={() => setHover(null)} title={`${u.label}: ${k(u.tokens)}`} />)}
    </div>
    <div className="ctx-sub">Lo que ocupa el contexto ahora mismo</div>
    <div className="ctx-rows">
      {shown.map((u) => <div key={u.label} className={'ctx-row' + (hover === u.i ? ' on' : '')} onMouseEnter={() => setHover(u.i)} onMouseLeave={() => setHover(null)} title={u.hint}>
        <span className={'sw c' + (u.i + 1)} /><span className="nm">{u.label}</span><span className="tk">{k(u.tokens)}</span><span className="pc">{pc(u.pct)}</span>
      </div>)}
      <div className="ctx-sep" />
      {free && <div className="ctx-row muted"><span className="sw free" /><span className="nm">Libre</span><span className="tk">{k(free.tokens)}</span><span className="pc">{pc(free.pct)}</span></div>}
      {buffer && <div className="ctx-row muted" title="Margen que Claude Code reserva: al llegar ahí resume la conversación solo"><span className="sw buf" /><span className="nm">Reserva para resumir</span><span className="tk">{k(buffer.tokens)}</span><span className="pc">{pc(buffer.pct)}</span></div>}
    </div>
    {(c.memory.length > 0 || c.skills.length > 0 || c.mcp.length > 0) && <div className="ctx-more">
      {c.memory.length > 0 && <Detail id="mem" open={open} setOpen={setOpen} title={`Memoria · ${c.memory.length === 1 ? '1 archivo' : `${c.memory.length} archivos`}`}
        rows={c.memory.map((m) => [m.path.replace(/^\/home\/[^/]+/, '~'), m.tokens])} />}
      {c.mcp.length > 0 && <Detail id="mcp" open={open} setOpen={setOpen} title="Herramientas MCP cargadas"
        rows={c.mcp.map((m) => [`${m.server.replace(/^claude_ai_/, '').replace(/_/g, ' ')} · ${m.tools === 1 ? '1 herramienta' : `${m.tools} herramientas`}`, m.tokens])} />}
      {c.skills.length > 0 && <Detail id="sk" open={open} setOpen={setOpen} title="Skills que más ocupan"
        rows={c.skills.map((m) => [m.name.replace(/^and (\d+) more$/, 'y $1 más'), m.tokens])} />}
    </div>}
  </div>;
}

function Detail({ id, open, setOpen, title, rows }: { id: string; open: string | null; setOpen: (v: string | null) => void; title: string; rows: [string, number][] }) {
  const on = open === id;
  return <div className="ctx-d">
    <button className="ctx-dh" aria-expanded={on} onClick={() => setOpen(on ? null : id)}><Icon n={on ? 'down' : 'right'} size={12} />{title}</button>
    {on && <div className="ctx-dl">{rows.map(([n, t], i) => <div key={i} className="ctx-dr"><span title={n}>{n}</span><span>{k(t)}</span></div>)}</div>}
  </div>;
}
