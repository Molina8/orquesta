// Partitura: quién dirige a quién ahora mismo y, debajo, qué ha estado haciendo cada sesión en el tiempo.
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../icons';
import { api, go, useStore, type Session } from '../store';
import { STATUS_TEXT, ago, hhmm, indicator, modelName } from '../util';
import { pendingHeadline } from './Pending';
import { SessionIcon, Status } from './ui';

type Log = { session_id: string; status: string; at: number };
type TL = { since: number; now: number; before: Log[]; log: Log[]; names: Record<string, { id: string; name: string; project_id: string | null; parent_id: string | null; role: string | null; archived: number }> };
const COLOR: Record<string, string> = { working: 'var(--work)', needs_you: 'var(--att)', starting: 'var(--t3)', queued: 'var(--queue)' };
const LABEL: Record<string, string> = { working: 'Trabajando', needs_you: 'Te necesita', starting: 'Arrancando', queued: 'En cola' };

export function Partitura() {
  const sessions = useStore((s) => s.sessions);
  const items = useStore((s) => s.items);
  const projects = useStore((s) => s.projects);
  const [h, setH] = useState(6);
  const [tl, setTl] = useState<TL | null>(null);
  useEffect(() => {
    const load = () => api<TL>(`/api/timeline?h=${h}`).then(setTl).catch(() => {});
    load(); const t = setInterval(load, 15000); return () => clearInterval(t);
  }, [h]);

  const kids = (id: string) => sessions.filter((s) => s.parentId === id);
  const directors = sessions.filter((s) => s.role === 'directora' || (!s.parentId && kids(s.id).length));
  const loose = sessions.filter((s) => !s.parentId && !directors.includes(s));
  const counts = {
    working: sessions.filter((s) => s.status === 'working').length,
    needs: sessions.filter((s) => s.pending.length).length,
    queued: sessions.filter((s) => s.status === 'queued').length,
  };

  return (
    <div className="page">
      <div className="page-in wide">
        <div className="page-h"><h1>Partitura</h1>
          <span className="t2" style={{ fontSize: 13 }}>{counts.working} trabajando · {counts.needs} te necesitan{counts.queued ? ` · ${counts.queued} en cola` : ''}</span></div>

        {directors.length > 0 && <div className="h-sec">Orquestas</div>}
        {directors.map((d) => <Tree key={d.id} s={d} kids={kids} items={items} depth={0} />)}

        {loose.length > 0 && <>
          <div className="h-sec" style={{ marginTop: directors.length ? 18 : 0 }}>Sesiones</div>
          <div className="loose">{loose.map((s) => {
            const p = projects.find((x) => x.id === s.projectId);
            return <Node key={s.id} s={s} items={items} project={p ? `${p.icon} ${p.name}` : undefined} />;
          })}</div>
        </>}
        {!sessions.length && <div className="t3" style={{ padding: '30px 4px', fontSize: 13.5 }}>No hay sesiones abiertas. Crea una directora para repartir un encargo grande entre varias sesiones.</div>}

        <div className="page-h" style={{ marginTop: 34, marginBottom: 8 }}><h2 className="sub-h">Línea de tiempo</h2>
          <div className="seg">{[1, 6, 24, 72].map((x) => <button key={x} className={h === x ? 'on' : ''} onClick={() => setH(x)}>{x < 24 ? `${x} h` : `${x / 24} d`}</button>)}</div></div>
        {tl && <Timeline tl={tl} live={sessions} />}
      </div>
    </div>
  );
}

function Tree({ s, kids, items, depth }: { s: Session; kids: (id: string) => Session[]; items: Record<string, any>; depth: number }) {
  const list = kids(s.id);
  return (
    <div className={'tree-n' + (depth ? ' kid' : '')}>
      <Node s={s} items={items} />
      {list.length > 0 && <div className="tree-kids">{list.map((k) => <Tree key={k.id} s={k} kids={kids} items={items} depth={depth + 1} />)}</div>}
    </div>
  );
}

function Node({ s, items, project }: { s: Session; items: Record<string, any>; project?: string }) {
  const ind = s.status === 'ended' ? 'ended' : indicator(s, items[s.id]);
  const sub = s.pending.length ? pendingHeadline(s.pending[0]) : [project, STATUS_TEXT[ind], ago(s.lastActivity)].filter(Boolean).join(' · ');
  return (
    <button className={'node' + (ind === 'needs' ? ' needs' : '')} onClick={() => go(`s/${s.id}`)}>
      <SessionIcon s={s} size="sm" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="nn">{s.name}{s.model && <span className="t3"> · {modelName(s.statusline?.model || s.model) || s.model}</span>}</div>
        <div className="ns">{sub}</div>
      </div>
      <Status ind={ind === 'ended' ? '' : ind} />
    </button>
  );
}

function Timeline({ tl, live }: { tl: TL; live: Session[] }) {
  const rows = useMemo(() => {
    const by = new Map<string, Log[]>();
    for (const b of tl.before) by.set(b.session_id, [{ ...b, at: tl.since }]);
    for (const l of tl.log) { if (!by.has(l.session_id)) by.set(l.session_id, []); by.get(l.session_id)!.push(l); }
    const out: { id: string; name: string; role: string | null; segs: { from: number; to: number; status: string }[] }[] = [];
    for (const [id, logs] of by) {
      const meta = tl.names[id];
      if (!meta) continue;
      const segs = logs.map((l, i) => ({ from: Math.max(l.at, tl.since), to: logs[i + 1]?.at ?? tl.now, status: l.status })).filter((x) => COLOR[x.status] && x.to > x.from);
      if (segs.length) out.push({ id, name: live.find((x) => x.id === id)?.name || meta.name, role: meta.role, segs });
    }
    return out.sort((a, b) => a.segs[0].from - b.segs[0].from);
  }, [tl, live]);
  const span = tl.now - tl.since;
  const x = (t: number) => `${((t - tl.since) / span) * 100}%`;
  const ticks = useMemo(() => {
    const step = span <= 3600e3 ? 15 * 60e3 : span <= 6 * 3600e3 ? 3600e3 : span <= 24 * 3600e3 ? 4 * 3600e3 : 12 * 3600e3;
    const out: number[] = [];
    for (let t = Math.ceil(tl.since / step) * step; t < tl.now; t += step) out.push(t);
    return out;
  }, [tl]);
  if (!rows.length) return <div className="t3" style={{ padding: '14px 4px', fontSize: 13.5 }}>Nada ha trabajado en este intervalo.</div>;
  return (
    <div className="tl">
      <div className="tl-axis"><span />
        <div className="tl-track">{ticks.map((t) => <span key={t} style={{ left: x(t) }}>{span > 24 * 3600e3 ? new Date(t).toLocaleDateString('es-ES', { weekday: 'short', hour: '2-digit' }) : hhmm(t)}</span>)}</div></div>
      {rows.map((r) => (
        <button key={r.id} className="tl-row" onClick={() => live.some((x) => x.id === r.id) ? go(`s/${r.id}`) : go(`historial/${r.id}`)}>
          <span className="tl-name">{r.role === 'directora' && <Icon n="batuta" size={12} />}{r.name}</span>
          <div className="tl-track">
            {ticks.map((t) => <i key={t} className="tick" style={{ left: x(t) }} />)}
            {r.segs.map((g, i) => <b key={i} title={`${LABEL[g.status]} · ${hhmm(g.from)}–${hhmm(g.to)}`}
              className={g.status === 'queued' ? 'q' : ''} style={{ left: x(g.from), width: `max(2px, ${((g.to - g.from) / span) * 100}%)`, background: COLOR[g.status] }} />)}
          </div>
        </button>
      ))}
      <div className="tl-legend">{Object.entries(LABEL).map(([k, v]) => <span key={k}><i style={{ background: COLOR[k] }} />{v}</span>)}</div>
    </div>
  );
}
