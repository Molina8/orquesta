// Conectores: los servidores MCP y las skills que tiene cada agente en el servidor, para saber qué hay.
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../icons';
import { Marca } from '../marcas';
import { AGENT_LABEL, api, toast, type AgentId } from '../store';

type Skill = { nombre: string; descripcion: string; origen: string };
type Mcp = { nombre: string; tipo: 'local' | 'remoto'; donde: string; origen: string };
type Agente = { agente: AgentId; skills: Skill[]; mcp: Mcp[] };

const NOTA: Partial<Record<AgentId, string>> = {
  claude: 'Además, los conectores de tu cuenta de claude.ai (Gmail, Calendar…) llegan solos al iniciar sesión y no se ven aquí.',
  antigravity: 'Las integradas vienen con Antigravity. Las tuyas van en ~/.gemini/antigravity-cli/skills o en .agents/skills del proyecto.',
  codex: 'Codex lee las skills de ~/.agents/skills (compartidas con otros agentes) y de .agents/skills de cada proyecto.',
  opencode: 'OpenCode también usa las skills de Claude Code (~/.claude/skills) y las compartidas de ~/.agents/skills.',
};

export function Conectores({ embebido }: { embebido?: boolean } = {}) {
  const [d, setD] = useState<Agente[] | null>(null);
  const [sel, setSel] = useState<AgentId>('claude');
  const [busca, setBusca] = useState('');
  useEffect(() => { api<{ agentes: Agente[] }>('/api/conectores').then((r) => setD(r.agentes)).catch((e) => toast(e.message, 'err')); }, []);
  const a = d?.find((x) => x.agente === sel);
  const filtra = <T extends { nombre: string; descripcion?: string }>(l: T[]) => {
    const q = busca.trim().toLowerCase();
    return q ? l.filter((x) => x.nombre.toLowerCase().includes(q) || x.descripcion?.toLowerCase().includes(q)) : l;
  };
  const grupos = useMemo(() => {
    const m = new Map<string, Skill[]>();
    for (const s of filtra(a?.skills || [])) m.set(s.origen, [...(m.get(s.origen) || []), s]);
    const orden = (o: string) => (o === 'tuya' ? 0 : o === 'compartida' ? 1 : o.startsWith('proyecto') ? 2 : o.startsWith('plugin') ? 3 : o === 'de Claude' ? 4 : 5);
    return [...m.entries()].sort((x, y) => orden(x[0]) - orden(y[0]) || x[0].localeCompare(y[0]));
  }, [a, busca]);

 const cuerpo = <>
        {!embebido && <div className="page-h"><h1>Conectores</h1></div>}
        <div className="t2" style={{ fontSize: 13.5, marginBottom: 14, lineHeight: 1.5 }}>Los servidores MCP y las skills que tiene cada agente en este servidor. Para que un agente use una skill, nómbrala en el encargo: «usa la skill figma para…».</div>
        <div className="cn-tabs">{(d || []).map((x) => (
          <button key={x.agente} className={sel === x.agente ? 'on' : ''} onClick={() => setSel(x.agente)}>
            <Marca id={x.agente} size={16} /><span>{AGENT_LABEL[x.agente]}</span><small>{x.skills.length + x.mcp.length}</small></button>))}</div>
        {!d && <div className="t3" style={{ fontSize: 13 }}>Cargando…</div>}
        {a && <>
          <input className="input" placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ margin: '12px 0 4px' }} />
          <h2 className="sub-h cn-h"><Icon n="plug" size={15} />Servidores MCP<span className="t3">{a.mcp.length + 1}</span></h2>
          <div className="cn-list">
            <div className="cn-row"><b>orquesta</b><span className="cn-tag">integrado</span><small>Lo añade Orquesta a cada sesión: crear sesiones hijas, avisarte, ver el estado.</small></div>
            {filtra(a.mcp).map((m) => <div key={m.nombre + m.origen} className="cn-row"><b>{m.nombre}</b><span className="cn-tag">{m.origen}</span>
              <small>{m.tipo === 'remoto' ? `Remoto · ${m.donde}` : `Local · ${m.donde}`}</small></div>)}
          </div>
          <h2 className="sub-h cn-h"><Icon n="puzzle" size={15} />Skills<span className="t3">{a.skills.length}</span></h2>
          {!a.skills.length && <div className="t3" style={{ fontSize: 13 }}>No tiene ninguna todavía.</div>}
          {grupos.map(([origen, l]) => <div key={origen}>
            <div className="cn-g">{origen === 'tuya' ? 'Tuyas' : origen === 'compartida' ? 'Compartidas (~/.agents/skills)' : origen === 'integrada' ? 'Integradas' : origen[0].toUpperCase() + origen.slice(1)}</div>
            <div className="cn-list">{l.map((s) => <div key={s.nombre} className="cn-row"><b>{s.nombre}</b><small>{s.descripcion || 'Sin descripción'}</small></div>)}</div>
          </div>)}
          {NOTA[sel] && <div className="t3" style={{ fontSize: 12.5, margin: '18px 0 8px', lineHeight: 1.5 }}>{NOTA[sel]}</div>}
        </>}
  </>;
  return embebido ? cuerpo : <div className="page"><div className="page-in">{cuerpo}</div></div>;
}
