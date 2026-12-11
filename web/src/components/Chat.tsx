// El chat: tus mensajes, el texto de Claude y filas de actividad plegadas con el "qué".
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../icons';
import { act, agentName, api, cargarAnteriores, go, useStore, type Item, type Session } from '../store';
import { BatutaVacia, EncargosBatuta } from './Batutas';
import { kTok } from './CambiarAgente';
import { STATUS_TEXT, etiquetaTarea, ago, buildBlocks, dur, hhmm, indicator, modelName, stepFile, stepText, tasksFrom, tokens, type Block, type Group } from '../util';
import { Markdown } from './Markdown';
import { RamaBar } from './Panels';
import { Thumbs } from './Media';
import { PendingCard, pendingHeadline } from './Pending';
import { SessionIcon, Status } from './ui';
import { corteBorrador, seguirBorrador } from '../borrador';

type Props = { s: Session; onPath: (p: string) => void };

export function Chat({ s, onPath }: Props) {
  const items = useStore((st) => st.items[s.id]);
  const outbox = useStore((st) => st.outbox).filter((o) => o.sessionId === s.id);
  const { blocks, turns } = useMemo(() => buildBlocks(items || [], s), [items, s.status, s.pending.length]);
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  // Historial por tramos: al acercarte arriba se cargan los mensajes anteriores sin que salte la vista.
  const antes = useStore((st) => st.antes[s.id] || 0);
  const [subiendo, setSubiendo] = useState(false);
  const desdeAbajo = useRef<number | null>(null);
  const anteriores = () => {
    const el = ref.current; if (!el || subiendo || !antes) return;
    desdeAbajo.current = el.scrollHeight - el.scrollTop;
    setSubiendo(true);
    cargarAnteriores(s.id).catch(() => {}).finally(() => setSubiendo(false));
  };

  // Pegado abajo mientras no subas tú.
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    if (desdeAbajo.current !== null && !subiendo) { el.scrollTop = el.scrollHeight - desdeAbajo.current; desdeAbajo.current = null; return; }
    if (stick.current) el.scrollTop = el.scrollHeight;
  });
  useEffect(() => { stick.current = true; setAway(false); requestAnimationFrame(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }); }, [s.id]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight; });
    ro.observe(el.firstElementChild as Element);
    return () => ro.disconnect();
  }, [s.id, items === undefined]);
  const onScroll = () => {
    const el = ref.current!; const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    stick.current = atBottom; setAway(!atBottom);
    if (el.scrollTop < 300) anteriores();
  };
  const toBottom = () => { const el = ref.current!; el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); stick.current = true; setAway(false); };

  const working = s.status === 'working' || s.status === 'starting';
  const borrador = useStore((st) => st.borradores[s.id]);
  const lastIsLive = (() => { const b = blocks[blocks.length - 1]; return b?.t === 'group' && b.g.live; })();

  return (
    <>
      <TaskBar items={items || []} working={working} />
      {s.batutaId && !s.rutina && <EncargosBatuta s={s} />}
      <div className="chat" ref={ref} onScroll={onScroll}>
        <div className="col">
          {items === undefined && <div className="chat-empty"><span className="st starting" /></div>}
          {antes > 0 && <button className="ev mas-antiguos" onClick={anteriores} disabled={subiendo}><Icon n="up" size={14} />{subiendo ? 'Cargando mensajes anteriores…' : `Ver mensajes anteriores (${antes})`}</button>}
          {items !== undefined && !blocks.length && !outbox.length && !s.pending.length && s.batutaId && <BatutaVacia s={s} />}
          {items !== undefined && !blocks.length && !outbox.length && !s.pending.length && !s.batutaId && (
            <div className="chat-empty"><SessionIcon s={s} size="big" /><h2>{s.status === 'starting' ? `Arrancando ${agentName(s)}…` : `${agentName(s)} está listo`}</h2>
              <div style={{ fontSize: 13 }}>{s.cwd.replace(/^\/home\/[^/]+/, '~')}</div></div>
          )}
          {s.continuaDe && <Anterior id={s.continuaDe} s={s} onPath={onPath} />}
          {blocks.map((b) => <BlockView key={blockKey(b)} b={b} s={s} onPath={onPath} />)}
          {outbox.map((o) => (
            <div key={o.key} style={{ display: 'contents' }}>
              <div className="u queued">{o.images.length > 0 && <Thumbs urls={o.images} small />}{o.text}</div>
              <div className="u-note">{o.how === 'parar' && o.queued ? 'Parándolo para enviárselo…' : o.queued ? 'Lo leerá al terminar el paso que está haciendo' : s.status === 'starting' ? `Se lo paso en cuanto arranque ${agentName(s)}` : 'Enviando…'}</div>
            </div>
          ))}
          {s.pending.map((p) => <PendingCard key={p.reqId} s={s} p={p} />)}
          {working && borrador && !s.pending.length && <Borrador text={borrador} s={s} onPath={onPath} />}
          {working && !borrador && !s.pending.length && !lastIsLive && <div className="typing"><span className="st working" />{s.status === 'starting' ? 'Arrancando…' : 'Trabajando…'}</div>}
          {s.status === 'idle' && s.bgTasks > 0 && <TareasFondo s={s} />}
          {s.rama && s.status !== 'working' && !s.pending.length && <RamaBar s={s} refresh={null} soloCierre />}
        </div>
      </div>
      <MiniMap turns={turns} scroller={ref} />
      {away && <div style={{ position: 'relative' }}><button className="jump" onClick={toBottom}><Icon n="arrowdown" size={13} />Ir al final</button></div>}
    </>
  );
}

/** Lo que Claude está escribiendo ahora mismo. El servidor lo lee de su terminal cada cuarto de segundo; aquí se
 *  desvela palabra a palabra a ritmo constante (acelera si se queda atrás), y el mensaje de verdad lo sustituye al llegar. */
function Borrador({ text, s, onPath }: { text: string; s: Session; onPath: (p: string) => void }) {
  // Al abrir un chat a medias se ve de golpe lo que ya había; a partir de ahí, fluye.
  const r = useRef({ text, n: text.length });
  const [hasta, setHasta] = useState(() => corteBorrador(text, text.length));
  useEffect(() => {
    const st = r.current;
    // Lo ya enseñado no se vuelve a escribir: si la lectura nueva cambia algo, se corrige en el sitio.
    if (!text.startsWith(st.text.slice(0, Math.floor(st.n)))) st.n = seguirBorrador(st.text, st.n, text);
    st.text = text;
    const ya = corteBorrador(text, st.n);
    setHasta((h) => (h === ya ? h : ya));
    let raf = 0, antes = performance.now();
    const paso = (ahora: number) => {
      const dt = Math.min(0.1, (ahora - antes) / 1000); antes = ahora;
      const falta = st.text.length - st.n;
      if (falta <= 0) return;
      st.n = Math.min(st.text.length, st.n + Math.max(45, falta * 2.5) * dt); // caracteres por segundo
      // Solo palabras enteras y tablas enteras.
      const corte = corteBorrador(st.text, st.n);
      setHasta((h) => (h === corte ? h : corte));
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return <div className="borrador"><Markdown text={text.slice(0, hasta)} onPath={onPath} cwd={s.cwd} /></div>;
}

const blockKey = (b: Block) => (b.t === 'group' ? 'g' + b.g.key : b.t === 'meta' ? b.key : b.t + b.item.id);

const BlockView = memo(function BlockView({ b, s, onPath }: { b: Block; s: Session; onPath: (p: string) => void }) {
  switch (b.t) {
    case 'user': if (b.item.text?.startsWith(MARCA_RELEVO)) return <RelevoCard text={b.item.text} s={s} />;
      return <div className="u" data-turn={b.item.id}>{(b.item.images?.length || 0) > 0 && <Thumbs urls={b.item.images!} tall />}{b.item.text}</div>;
    case 'text': {
      // El resumen final que piden las convenciones ("**Resumen:** …") se muestra destacado.
      const t = b.item.text || '';
      const m = t.match(/(^|\n)\s*(?:\*\*Resumen:?\*\*:?|Resumen:)\s*/);
      if (!m || m.index === undefined) return <Markdown text={t} onPath={onPath} cwd={s.cwd} />;
      const before = t.slice(0, m.index).trim(), after = t.slice(m.index + m[0].length).trim();
      return <>{before && <Markdown text={before} onPath={onPath} cwd={s.cwd} />}
        <div className="recap"><div className="rh">Resumen</div><Markdown text={after} onPath={onPath} cwd={s.cwd} /></div></>;
    }
    case 'group': return <Activity g={b.g} onPath={onPath} />;
    case 'agent': return <AgentRow it={b.item} />;
    case 'plan': return <div className="recap"><div className="rh">Plan</div><Markdown text={b.item.input?.plan || ''} cwd={s.cwd} /></div>;
    case 'event': return <EventRow it={b.item} />;
    case 'child': return <ChildCard it={b.item} />;
    case 'report': return <ReportRow it={b.item} s={s} />;
    case 'meta': return <div className="meta">Trabajó {dur(b.ms)}{b.model ? ` · ${modelName(b.model)}` : ''} · {hhmm(b.at)}</div>;
  }
});

function Activity({ g, onPath }: { g: Group; onPath: (p: string) => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const imgs = g.steps.flatMap((s) => s.images || []);
  return (
    <div className={'act-wrap' + (open ? ' open' : '')}>
      <button className={'act' + (g.live ? ' live' : '')} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="lead">{g.live ? <span className="st working" /> : <Icon n={g.lead} />}</span>
        <span className="sum">{g.summary}</span>
        <span className="desc">{g.desc}</span>
        <span className="res">
          {g.add > 0 && <span className="add">+{g.add}</span>}
          {g.del > 0 && <span className="del">−{g.del}</span>}
          {g.failed > 0 && <span className="bad"><Icon n="xc" size={13} />{g.failed === 1 ? '1 falló' : `${g.failed} fallaron`}</span>}
        </span>
        <span className="chev"><Icon n="right" /></span>
      </button>
      {open && (
        <div className="steps">
          {g.steps.map((it) => (
            <div key={it.id}>
              <button className="step" onClick={() => setStep(step === it.id ? null : it.id)}>
                {!it.done ? <span className="st working" style={{ width: 14, height: 14 }} /> : it.error ? <Icon n="x" className="ko" size={13} /> : <Icon n="check" className="ok" size={13} />}
                <span className="sd">{stepText(it)}</span>
                <span className="res" style={{ fontSize: 11.5 }}>{it.add ? <span className="add">+{it.add}</span> : null} {it.del ? <span className="del">−{it.del}</span> : null}</span>
              </button>
              {step === it.id && <StepDetail it={it} onPath={onPath} />}
            </div>
          ))}
        </div>
      )}
      {imgs.length > 0 && <Thumbs urls={imgs} style={{ marginTop: 10 }} />}
    </div>
  );
}

/** Tareas que siguen en segundo plano: cuáles son y, al pulsar una, lo último que ha escrito. */
function TareasFondo({ s }: { s: Session }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const tareas = s.tareas || [];
  const n = s.bgTasks;
  return (
    <div>
      <button className="ev" style={{ cursor: tareas.length ? 'pointer' : 'default' }} onClick={() => tareas.length && setOpen(!open)} aria-expanded={open}>
        <Icon n="clock" />{n === 1 ? '1 tarea sigue en segundo plano' : `${n} tareas siguen en segundo plano`}
        {tareas.length > 0 && <Icon n={open ? 'down' : 'right'} size={13} />}
      </button>
      {open && <div className="steps">
        {tareas.map((t) => {
          const e = etiquetaTarea(t);
          return <div key={t.id}>
            <button className="step" onClick={() => setSel(sel === t.id ? null : t.id)} title={e.detalle || e.titulo}>
              <span className="st working" style={{ width: 14, height: 14 }} />
              <span className="sd"><b>{e.titulo}</b> · {e.clase}</span>
              <span className="res t3" style={{ fontSize: 11.5 }}>{t.id}</span>
            </button>
            {sel === t.id && <SalidaTarea s={s} id={t.id} detalle={e.detalle} />}
          </div>;
        })}
      </div>}
    </div>
  );
}

function SalidaTarea({ s, id, detalle }: { s: Session; id: string; detalle: string }) {
  const [r, setR] = useState<{ ruta: string | null; texto: string; recortada: boolean } | null>(null);
  const cargar = () => api<{ ruta: string | null; texto: string; recortada: boolean }>(`/api/sessions/${s.id}/tarea?id=${encodeURIComponent(id)}`).then(setR).catch(() => setR({ ruta: null, texto: '', recortada: false }));
  // Mientras está abierta, se actualiza sola cada pocos segundos.
  useEffect(() => { cargar(); const t = setInterval(cargar, 4000); return () => clearInterval(t); }, [s.id, id]);
  const pre = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const el = pre.current; if (el) el.scrollTop = el.scrollHeight; }, [r?.texto]);
  return (
    <div className="step-out" ref={pre}>
      {detalle && <div className="cmdl">$ {detalle}</div>}
      {!r ? 'Cargando…' : r.texto ? (r.recortada ? '…\n' : '') + r.texto : r.ruta ? 'Todavía no ha escrito nada' : 'Esta tarea no deja una salida que se pueda leer desde aquí'}
    </div>
  );
}

function StepDetail({ it, onPath }: { it: Item; onPath: (p: string) => void }) {
  const i = it.input || {};
  const file = stepFile(it);
  let head: string | null = null;
  if (it.name === 'Bash') head = '$ ' + i.command;
  else if (it.name === 'Grep') head = `grep ${i.pattern}${i.path ? ' ' + i.path : ''}`;
  else if (it.name === 'WebFetch') head = i.url;
  let body = it.output || '';
  if (it.name === 'Edit') body = diffText(i.old_string, i.new_string);
  else if (it.name === 'MultiEdit') body = (i.edits || []).map((e: any) => diffText(e.old_string, e.new_string)).join('\n···\n');
  else if (it.name === 'Write') body = (i.content || '').split('\n').slice(0, 60).map((l: string) => '+ ' + l).join('\n');
  else if (it.name === 'Read') body = '';
  return (
    <div className="step-out">
      {file && <div className="cmdl"><code className="link" onClick={() => onPath(file)}>{file}</code></div>}
      {head && <div className="cmdl">{head}</div>}
      {body ? body.slice(0, 5000) : !head && !file ? 'Sin salida' : null}
    </div>
  );
}
const diffText = (a = '', b = '') => [...a.split('\n').map((l) => '− ' + l), ...b.split('\n').map((l) => '+ ' + l)].join('\n');

function AgentRow({ it }: { it: Item }) {
  const [open, setOpen] = useState(false);
  const a = it.agent;
  return (
    <div className={'act-wrap' + (open ? ' open' : '')}>
      <button className="act agent" onClick={() => setOpen(!open)}>
        <span className="lead">{!it.done ? <span className="st working" /> : <Icon n="bot" />}</span>
        <span className="who">Agente</span>
        <span className="desc">{it.input?.description || it.input?.subagent_type || 'Subtarea'}</span>
        <span className="res">
          {a && <span className="tok">{[a.durationMs ? dur(a.durationMs) : '', tokens(a.tokens)].filter(Boolean).join(' · ')}</span>}
          {it.done && (it.error ? <span className="bad"><Icon n="xc" size={14} /></span> : <span className="add"><Icon n="checkc" size={14} /></span>)}
        </span>
        <span className="chev"><Icon n="right" /></span>
      </button>
      {open && <div className="steps"><div className="step-out" style={{ marginLeft: 0 }}>
        <div className="cmdl">{it.input?.prompt?.slice(0, 1500)}</div>{it.output ? it.output.slice(0, 5000) : 'Trabajando…'}</div></div>}
    </div>
  );
}

/** Una sesión hija creada por la directora: su estado en vivo y un enlace. */
function ChildCard({ it }: { it: Item }) {
  let id: string | undefined;
  try { id = JSON.parse(it.output || '{}').id; } catch { /* aún sin resultado */ }
  const child = useStore((st) => st.sessions.find((x) => x.id === id));
  const items = useStore((st) => (id ? st.items[id] : undefined));
  const name = child?.name || it.input?.nombre || 'Sesión hija';
  if (it.done && it.error) return <div className="ev err"><Icon n="alert" size={14} />No se pudo crear «{name}»: {(it.output || '').slice(0, 200)}</div>;
  const ind = child ? (child.status === 'ended' ? 'ended' : indicator(child, items)) : 'starting';
  const sub = !child ? (it.done ? 'Archivada' : 'Creando…') : child.pending.length ? pendingHeadline(child.pending[0]) : `${STATUS_TEXT[ind]}${child.lastActivity ? ' · ' + ago(child.lastActivity) : ''}`;
  return (
    <div className={'child-card' + (ind === 'needs' ? ' needs' : '')}>
      <SessionIcon s={child} size="sm" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="cn">{name}{child?.model && <span className="t3"> · {modelName(child.model) || child.model}</span>}</div>
        <div className="cs">{sub}</div>
      </div>
      {child?.status === 'queued' && <button className="btn" onClick={() => act(child.id, 'start')}>Empezar ya</button>}
      <Status ind={ind === 'ended' ? '' : ind} />
      {child && <button className="btn" onClick={() => go(`s/${child.id}`)}>Abrir</button>}
    </div>
  );
}

/** Mensaje automático de Orquesta a la directora (o a la batuta): una hija ha terminado o se ha quedado esperándote. */
function ReportRow({ it, s }: { it: Item; s: Session }) {
  const [open, setOpen] = useState(false);
  // Si llegan varios avisos mientras la directora trabaja, Claude Code los junta en un solo mensaje.
  const parts = (it.text || '').split(/(?=\[Orquesta\] )/).map((t) => ({ m: t.match(/«(.+?)» \(([0-9a-f]{8})\)/), body: t.split('\n\n').slice(1).join('\n\n').trim() }));
  const names = parts.map((p) => p.m?.[1]).filter(Boolean) as string[];
  const first = parts[0]?.m;
  const child = useStore((st) => st.sessions.find((x) => first && x.id.startsWith(first[2])));
  const body = parts.map((p) => (parts.length > 1 ? `**${p.m?.[1] || 'Hija'}**\n\n` : '') + p.body).join('\n\n---\n\n');
  const espera = /^\[Orquesta\] [^\n]* te necesita/.test(it.text || '');
  const quien = s.batutaId ? 'a la batuta' : 'a la directora';
  const desc = espera ? `te necesita: se lo ha contado ${quien}` : names.length > 1 ? `han terminado y le han pasado el resultado ${quien}` : `ha terminado y le ha pasado el resultado ${quien}`;
  return (
    <div className={'act-wrap' + (open ? ' open' : '')} data-turn={it.id}>
      <button className="act agent aviso" onClick={() => setOpen(!open)}>
        <span className="lead">{espera ? <i className="pt pregunta" /> : <Icon n="checkc" />}</span>
        <span className="who">{names.length ? names.join(' y ') : 'Una hija'}</span>
        <span className="desc">{desc}</span>
        <span className="res">{child && names.length === 1 && <span className="lnk" role="link" onClick={(e) => { e.stopPropagation(); go(`s/${child.id}`); }}>Abrir</span>}</span>
        <span className="chev"><Icon n="right" /></span>
      </button>
      {open && <div className="steps"><div className="step-out md-in"><Markdown text={body} /></div></div>}
    </div>
  );
}

function EventRow({ it }: { it: Item }) {
  if (it.event === 'interrupted') return <div className="ev"><Icon n="stop" size={14} />Interrumpido por ti</div>;
  if (it.event === 'compact') {
    const m = it.meta || {};
    const k = (n?: number) => (n ? `${Math.round(n / 1000)}k` : '?');
    return <div className="ev"><Icon n="compact" size={14} />Conversación compactada · {m.trigger === 'auto' ? 'Automática' : 'Manual'}{m.pre ? ` · ${k(m.pre)} → ${k(m.post)} tokens` : ''}</div>;
  }
  if (it.event === 'local') return <LocalOut text={it.text || ''} md={!!it.meta?.md} />;
  return <div className="ev err"><Icon n="alert" size={14} />{(it.text || 'Error de la API').slice(0, 300)}</div>;
}

/** Salida de una orden como /context o /cost: plegada si es larga. */
function LocalOut({ text, md }: { text: string; md?: boolean }) {
  const [open, setOpen] = useState(false);
  const lines = text.trim().split('\n');
  if (!text.trim()) return null;
  // Plegado: las primeras líneas, sin cortar una tabla por la mitad.
  let cut = md ? lines.findIndex((l, i) => i >= 6 || l.trim().startsWith('|')) : 4;
  if (cut < 0) cut = lines.length;
  const long = lines.length > cut;
  const shown = long && !open ? lines.slice(0, cut).join('\n') : text.trim();
  return (
    <div className="local-out">
      {md ? <Markdown text={shown} /> : <pre>{shown}</pre>}
      {long && <button className="lnk" onClick={() => setOpen(!open)}>{open ? 'Ver menos' : `Ver todo (${lines.length} líneas)`}</button>}
    </div>
  );
}

function TaskBar({ items, working }: { items: Item[]; working: boolean }) {
  const tasks = useMemo(() => tasksFrom(items), [items]);
  const [open, setOpen] = useState(false);
  if (!tasks.length) return null;
  const done = tasks.filter((t) => t.status === 'completed').length;
  if (done === tasks.length && !working) return null;
  const cur = tasks.find((t) => t.status === 'in_progress') || tasks.find((t) => t.status !== 'completed');
  return (
    <div className="todo-wrap">
      <button className="todo" onClick={() => setOpen(!open)}>
        <b>Plan</b><span className="bar"><i style={{ width: `${(done / tasks.length) * 100}%` }} /></span>
        <span className="cur">{done} de {tasks.length}{cur ? ` · ${cur.status === 'in_progress' ? cur.active || cur.subject : cur.subject}` : ''}</span>
        <Icon n={open ? 'down' : 'right'} size={13} />
      </button>
      {open && <div className="todo-list">{tasks.map((t) => (
        <div key={t.id} className={t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'now' : ''}>
          {t.status === 'completed' ? <Icon n="check" size={13} /> : t.status === 'in_progress' ? <span className="st working" style={{ width: 13, height: 13 }} /> : <Icon n="clock" size={13} />}{t.subject}
        </div>))}</div>}
    </div>
  );
}

function MiniMap({ turns, scroller }: { turns: { key: string; state: string }[]; scroller: React.RefObject<HTMLDivElement | null> }) {
  if (turns.length < 3) return null;
  const shown = turns.slice(-14);
  const go = (key: string) => scroller.current?.querySelector(`[data-turn="${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="minimap">
      {shown.map((t, i) => (
        <button key={t.key} onClick={() => go(t.key)} title="Ir a este turno"><i className={t.state === 'needs' ? 'a' : t.state === 'err' ? 'e' : i === shown.length - 1 ? 'cur' : ''} /></button>
      ))}
    </div>
  );
}


// ---------- cambio de agente ----------
const MARCA_RELEVO = '# Relevo de Orquesta';

/** El relevo que recibió el agente nuevo: plegado, porque es largo. */
function RelevoCard({ text, s }: { text: string; s: Session }) {
  const [open, setOpen] = useState(false);
  const de = text.match(/llevaba \*\*(.+?)\*\*/)?.[1];
  const omitidos = text.match(/Se omiten (\d+) mensajes/)?.[1];
  return <div className="relevo-card">
    <button className="rc-h" onClick={() => setOpen(!open)}>
      <Icon n="swap" size={15} /><span><b>Relevo{de ? ` de ${de}` : ''} a {agentName(s)}</b>
        <small>Le pasó el encargo, la conversación{omitidos ? ` (sin los ${omitidos} mensajes más antiguos)` : ''} y los cambios de git · {kTok(Math.ceil(text.length / 3.5))} tokens</small></span>
      <Icon n="right" size={14} className={'chev' + (open ? ' open' : '')} />
    </button>
    {open && <div className="rc-body"><Markdown text={text.slice(MARCA_RELEVO.length).trim()} cwd={s.cwd} /></div>}
  </div>;
}

/** La conversación con el agente anterior, de solo lectura y plegada. */
function Anterior({ id, s, onPath }: { id: string; s: Session; onPath: (p: string) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const abrir = () => {
    setOpen(!open);
    if (!items) api<{ items: Item[] }>(`/api/sessions/${id}/mensajes`).then((r) => setItems(r.items)).catch((e) => setErr(e.message));
  };
  const blocks = useMemo(() => (items ? buildBlocks(items, { ...s, status: 'idle', pending: [] }).blocks : []), [items]);
  return <div className="anterior">
    <button className="ant-h" onClick={abrir}><Icon n="clock" size={14} />{open ? 'Ocultar la conversación anterior' : 'Ver la conversación anterior'}<Icon n="right" size={13} className={'chev' + (open ? ' open' : '')} /></button>
    {open && <div className="ant-body">
      {err ? <div className="t3">{err}</div> : !items ? <div className="t3">Cargando…</div>
        : blocks.map((b) => <BlockView key={'ant' + blockKey(b)} b={b} s={s} onPath={onPath} />)}
    </div>}
  </div>;
}
