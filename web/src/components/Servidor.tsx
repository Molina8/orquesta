// Piezas de Ajustes sobre la máquina: Monitor (cómo va y cuánto gasta cada sesión), Recursos y límites, Avisos y Versión.
import { ruta } from '../servidor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../icons';
import { api, go, setUpdate, toast, useStore, type Update } from '../store';
import { Markdown } from './Markdown';
import { ago, bytes, dur, hhmm, limpiarNovedades, normalizarUso, resetWhen, untilText } from '../util';
import { Ring, ask } from './ui';
import { VerAvanzado } from './Avanzado';
import { abrirAjustes } from '../ajustes-estado';

type Point = { at: number; cpu: number; ram: number; load: number; claude: number };
type Use = { id: string; name: string; status: string; rss: number; cpu: number; procs: number; idleFor: number | null };
type Other = { pid: number; rss: number; cpu: number; cwd: string | null; since: number };
type Limits = { maxActivas: number; frenoRam: number; paradaRam: number; dormirHoras: number; memoriaSesion: number };
type Nivel = 'holgado' | 'normal' | 'tenso' | 'critico';
type Modo = 'prudente' | 'equilibrado' | 'firme';
type Gestor = { activo: boolean; modo: Modo; nivel: Nivel; senales: { disponible: number; psiSome10: number; psiSome60: number; psiFull10: number; swapIn: number } | null;
  congeladas: { id: string; nombre: string; desde: number; motivo: string }[]; registro: { at: number; tipo: string; id?: string; nombre?: string; texto: string }[] };
type Report = { gestor?: Gestor; now: Point | null; rango?: Rango; desde?: number; history?: Point[]; sessions: Use[]; others: Other[]; disk: { total: number; free: number } | null; brake: { on: boolean; reason: string; hard?: boolean }; limits: Limits; avisos: Record<Aviso, boolean> };
type Aviso = 'termino' | 'fallo' | 'servidor' | 'uso';
const AVISOS: [Aviso, string, string][] = [
  ['termino', 'Cuando una sesión termina', 'Con el resumen de lo que ha hecho'],
  ['fallo', 'Cuando una sesión falla', 'Errores del agente o de la API'],
  ['servidor', 'Cuando el servidor va al límite', 'Al saltar el freno de memoria'],
  ['uso', 'Cuando el uso de Claude pasa del 80 %', 'En la ventana de 5 horas o en la semana'],
];

type Rango = '30m' | '2h' | '6h' | '12h' | '24h';
const RANGOS: [Rango, string][] = [['30m', '30 min'], ['2h', '2 h'], ['6h', '6 h'], ['12h', '12 h'], ['24h', '24 h']];

/** Lo que cuenta el servidor de sí mismo, refrescado cada 3 s mientras se mira (con el historial del rango, si se pide). */
function useReport(rango?: Rango) {
  const [r, setR] = useState<Report | null>(null);
  const load = () => api<Report>(`/api/server${rango ? `?rango=${rango}` : ''}`).then((x) => { if (!rango || x.rango === rango) setR(x); }).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [rango]);
  return { r, setR, load };
}
const quitarFreno = (load: () => void) => api('/api/brake', { method: 'DELETE' }).then(() => { toast('Freno quitado. El automático descansa 10 minutos', 'ok'); load(); });

const pararTodo = async (load: () => void) => {
  const ok = await ask({ title: '¿Parar todo?', text: 'Interrumpe todas las sesiones que estén trabajando y deja todo quieto 10 minutos: las sesiones nuevas se crean en pausa y no se envía nada en cola. Lo que escribas tú sí llega. Las conversaciones no se pierden.', ok: 'Parar todo', danger: true });
  if (ok) api('/api/panic', { body: { closeAll: false } }).then(load);
};

/** Monitor: cómo va la máquina, cuánto gasta cada sesión y otros Claude Code abiertos. */
export function Monitor() {
  const [range, setRange] = useState<Rango>(() => (localStorage.getItem('orq-monitor-rango') as Rango) || '30m');
  const elegir = (x: Rango) => { setRange(x); localStorage.setItem('orq-monitor-rango', x); };
  const { r, load } = useReport(range);
  const sys = useStore((s) => s.system);
  const cuotaClaude = useStore((s) => s.cuotas.claude);
  const pts = r?.history || [];
  const span = r?.desde && r.now ? { t0: r.desde, t1: r.now.at } : null;
  const usage = useMemo(() => normalizarUso(cuotaClaude), [cuotaClaude, r]);
  const claudeTotal = r ? r.sessions.reduce((a, s) => a + s.rss, 0) + r.others.reduce((a, s) => a + s.rss, 0) : 0;
  const maxRss = r ? Math.max(1, ...r.sessions.map((s) => s.rss), ...r.others.map((o) => o.rss)) : 1;
  return <>
    {r?.brake.on && <div className="brake"><Icon n="pause" size={15} /><span>{r.brake.reason || 'Freno puesto: lo nuevo espera en cola.'}</span><button className="btn" onClick={() => quitarFreno(load)}>Quitar freno</button></div>}
    <div className="tiles">
      <Tile label="CPU" value={sys ? `${sys.cpu} %` : '–'} sub={sys ? `carga ${sys.load.toFixed(1)} en ${sys.cores} núcleos${sys.temp ? ` · ${sys.temp} °C` : ''}` : ''} p={sys?.cpu} />
      <Tile label="Memoria" value={sys ? `${sys.ram} %` : '–'} sub={sys ? `${(sys.ramUsed / 2 ** 30).toFixed(1)} de ${(sys.ramTotal / 2 ** 30).toFixed(0)} GB${sys.swapTotal ? ` · swap ${((sys.swapUsed || 0) / 2 ** 30).toFixed(1)} de ${(sys.swapTotal / 2 ** 30).toFixed(0)} GB` : ''}` : ''} p={sys?.ram} warn={r?.limits.frenoRam} />
      <Tile label="Agentes" value={bytes(claudeTotal)} sub={`${r?.sessions.length || 0} en Orquesta · ${r?.others.length || 0} fuera`} />
      <Tile label="Disco" value={r?.disk ? `${Math.round((1 - r.disk.free / r.disk.total) * 100)} %` : '–'} sub={r?.disk ? `${bytes(r.disk.free)} libres` : ''} p={r?.disk ? (1 - r.disk.free / r.disk.total) * 100 : undefined} />
      <Tile label="Claude · 5 horas" value={usage?.h5 !== undefined ? `${Math.round(usage.h5)} %` : '–'} p={usage?.h5}
        sub={usage?.r5 ? `se reinicia ${resetWhen(usage.r5)} · en ${untilText(usage.r5)}` : 'de la ventana de 5 horas'} />
      <Tile label="Claude · semana" value={usage?.d7 !== undefined ? `${Math.round(usage.d7)} %` : '–'} p={usage?.d7}
        sub={usage?.r7 ? `se reinicia ${resetWhen(usage.r7)} · en ${untilText(usage.r7)}` : 'de la semana'} />
    </div>

    <div className="page-h" style={{ marginTop: 26, marginBottom: 8 }}><h2 className="sub-h">Historial</h2>
      <div className="seg" role="group" aria-label="Periodo de la gráfica">{RANGOS.map(([k, label]) => <button key={k} className={range === k ? 'on' : ''} aria-pressed={range === k} onClick={() => elegir(k)}>{label}</button>)}</div></div>
    <div className="charts">
      <Chart title="CPU" pts={pts} span={span} k="cpu" color="var(--work)" />
      <Chart title="Memoria" pts={pts} span={span} k="ram" color="var(--queue)" limits={r ? [{ v: r.limits.frenoRam, label: 'pausa' }, { v: r.limits.paradaRam, label: 'parada' }] : []} />
    </div>
    {span && pts.length > 1 && pts[0].at - span.t0 > (span.t1 - span.t0) * 0.05 && <div className="t3" style={{ fontSize: 12.5, marginTop: 6 }}>Hay datos desde las {hhmm(pts[0].at)}: el historial se va llenando con una media por minuto y ya no se pierde al reiniciar.</div>}
    {r?.gestor && <GestorCard g={r.gestor} load={load} />}
    <VerAvanzado />

    <h2 className="sub-h" style={{ marginTop: 30, marginBottom: 8 }}>Sesiones de Orquesta</h2>
    <div className="usage-list">
      {r?.sessions.map((u) => (
        <button key={u.id} className="ul-row" onClick={() => go(`s/${u.id}`)}>
          <span className="ul-name">{u.name}<small>{u.status === 'working' ? 'trabajando' : u.idleFor ? `en reposo ${dur(u.idleFor)}` : u.status === 'needs_you' ? 'te necesita' : 'en reposo'}</small></span>
          <span className="ul-bar"><i style={{ width: `${(u.rss / maxRss) * 100}%` }} /></span>
          <span className="ul-v">{bytes(u.rss)}</span><span className="ul-v t3">{u.cpu} % CPU</span>
        </button>
      ))}
      {r && !r.sessions.length && <div className="t3" style={{ fontSize: 13, padding: 8 }}>No hay ningún agente abierto desde Orquesta.</div>}
    </div>
    <div className="btns"><button className="btn" onClick={() => api('/api/sleep-idle', { body: {} }).then((d) => { toast(d.slept ? `${d.slept === 1 ? 'Dormida 1 sesión' : `Dormidas ${d.slept} sesiones`}` : 'No había sesiones en reposo', 'ok'); load(); })}>
      <Icon n="moon" size={14} />Dormir las que están en reposo</button>
      <span className="t3" style={{ fontSize: 12.5, alignSelf: 'center' }}>Cierra su agente para liberar memoria; la conversación sigue y despierta al escribirle.</span></div>

    {r && r.others.length > 0 && <>
      <h2 className="sub-h" style={{ marginTop: 30, marginBottom: 8 }}>Otros Claude Code en el servidor</h2>
      <div className="usage-list">{r.others.map((o) => (
        <div key={o.pid} className="ul-row">
          <span className="ul-name">{o.cwd}<small>abierto hace {ago(o.since).replace('ahora', 'un momento')}</small></span>
          <span className="ul-bar"><i style={{ width: `${(o.rss / maxRss) * 100}%`, background: 'var(--t3)' }} /></span>
          <span className="ul-v">{bytes(o.rss)}</span><span className="ul-v t3">{o.cpu} % CPU</span>
        </div>))}</div>
    </>}
  </>;
}

const NIVELES: Record<Nivel, [string, string]> = {
  holgado: ['Holgado', 'var(--ok)'], normal: ['Normal', 'var(--work)'], tenso: ['Tenso', 'var(--att)'], critico: ['Crítico', 'var(--err)'],
};
const QUE_HACE: Record<Nivel, string> = {
  holgado: 'Hay memoria de sobra: no toca nada.',
  normal: 'Duerme las sesiones que llevan horas en reposo sin mirarlas, y descongela de una en una si había alguna.',
  tenso: 'Duerme las sesiones en reposo que más ocupan y pausa las nuevas hasta recuperar margen.',
  critico: 'Además congela sesiones que trabajan (primero las hijas), siempre dejando en marcha la tuya más reciente.',
};
const ICONO_REG: Record<string, string> = { dormir: 'moon', congelar: 'pause', descongelar: 'play', nivel: 'chart', error: 'alert' };

/** El gestor de memoria: en qué nivel ve la máquina, qué tiene congelado y qué ha ido decidiendo. */
function GestorCard({ g, load }: { g: Gestor; load: () => void }) {
  const [todo, setTodo] = useState(false);
  const [n, color] = NIVELES[g.nivel];
  const s = g.senales;
  return <>
    <div className="page-h" style={{ marginTop: 26, marginBottom: 8 }}><h2 className="sub-h">Gestor de memoria</h2>
      <span className="t3" style={{ fontSize: 12.5 }}>{g.activo ? `Modo ${g.modo} · cada 30 s` : 'Apagado'} · <button className="gs-link" onClick={() => abrirAjustes('limites')}>cambiar</button></span></div>
    <div className="gestor">
      <div className="gs-top">
        <span className="gs-nivel" style={{ color, borderColor: color }}><i style={{ background: color }} />{n}</span>
        <span className="t2" style={{ fontSize: 13, flex: 1, minWidth: 0 }}>{g.activo ? QUE_HACE[g.nivel] : 'No toca nada; solo quedan los límites de pausa y parada.'}</span>
      </div>
      {s && <div className="gs-sen">
        <span title="Memoria que los programas pueden usar sin quitársela a nadie"><b>{Math.round(s.disponible)} %</b> disponible</span>
        <span title="% del tiempo que algún programa ha esperado por memoria en los últimos 10 s (y 60 s)"><b>{s.psiSome10.toFixed(0)} %</b> esperando memoria{s.psiSome60 >= 1 ? ` (${s.psiSome60.toFixed(0)} % en 1 min)` : ''}</span>
        <span title="Lo que se está trayendo del swap: si es alto, todo va lento"><b>{s.swapIn} MB/s</b> desde el swap</span>
      </div>}
      {g.congeladas.length > 0 && <div className="gs-cong">
        {g.congeladas.map((c) => <div key={c.id} className="gs-c">
          <Icon n="pause" size={13} /><button className="gs-n" onClick={() => go(`s/${c.id}`)}>{c.nombre}</button>
          <span className="t3">desde las {hhmm(c.desde)}</span>
          <button className="btn" onClick={() => api(`/api/sessions/${c.id}/descongelar`, { body: {} }).then(load)}>Descongelar</button>
        </div>)}
      </div>}
      {g.registro.length > 0 ? <div className="gs-reg">
        {g.registro.slice(0, todo ? undefined : 5).map((e, i) => <div key={i}>
          <span className="t3 gs-h">{hhmm(e.at)}</span><Icon n={ICONO_REG[e.tipo] || 'info'} size={13} />
          <span>{e.nombre && <b>{e.nombre}</b>}{e.nombre ? ' · ' : ''}{e.texto}</span>
        </div>)}
        {g.registro.length > 5 && <button className="av-mas" onClick={() => setTodo(!todo)}>{todo ? 'Ver menos' : `Ver las ${g.registro.length} últimas decisiones`}</button>}
      </div> : <div className="t3" style={{ fontSize: 12.5 }}>Todavía no ha tenido que hacer nada.</div>}
    </div>
  </>;
}

/** Recursos y límites: cuántas trabajan a la vez, el freno de memoria y el botón de pánico. */
export function Limites() {
  const { r, load } = useReport();
  const setLimit = (k: keyof Limits, v: number) => api('/api/limits', { method: 'PATCH', body: { [k]: v } }).then(load).catch((e) => toast(e.message, 'err'));
  if (!r) return null;
  return <>
    <div className="limits">
      <Limit label="Sesiones hijas trabajando a la vez" hint="Las demás esperan en cola" value={r.limits.maxActivas} opts={[2, 3, 4, 6, 8]} fmt={(v) => String(v)} set={(v) => setLimit('maxActivas', v)} />
    </div>
    <h2 className="aj-g">Gestor de memoria</h2>
    {r.gestor && <div className="limits">
      <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Gestionar la memoria solo</div><div className="lh">Cada 30 s mira cómo respira la máquina y duerme, congela o descongela sesiones de Orquesta. Lo de fuera (otras apps, Docker) no lo toca</div></div>
        <button className={'switch' + (r.gestor.activo ? ' on' : '')} role="switch" aria-checked={r.gestor.activo} aria-label="Gestionar la memoria solo"
          onClick={() => api('/api/gestor', { method: 'PATCH', body: { activo: !r.gestor!.activo } }).then(load).catch((e) => toast(e.message, 'err'))}><i /></button>
      </div>
      {r.gestor.activo && <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Cuándo actúa</div><div className="lh">{r.gestor.modo === 'prudente' ? 'Pronto: duerme lo que lleva 1 h en reposo y aprieta antes' : r.gestor.modo === 'firme' ? 'Tarde: deja más rato las sesiones (4 h) y aprieta solo al final' : 'En medio: 2 h en reposo y aprieta cuando la memoria va justa'}</div></div>
        <div className="seg">{(['prudente', 'equilibrado', 'firme'] as Modo[]).map((m) => <button key={m} className={r.gestor!.modo === m ? 'on' : ''}
          onClick={() => api('/api/gestor', { method: 'PATCH', body: { modo: m } }).then(load).catch((e) => toast(e.message, 'err'))}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div>
      </div>}
    </div>}
    <h2 className="aj-g">Memoria</h2>
    <div className="limits">
      <Limit label="Pausar sesiones nuevas" hint="Las nuevas se crean en pausa y empiezan al bajar" value={r.limits.frenoRam} opts={[75, 80, 85, 90]} fmt={(v) => `${v} %`} set={(v) => setLimit('frenoRam', v)} />
      <Limit label="Parar lo que está en curso" hint="Para todo menos una sesión y duerme las de reposo" value={r.limits.paradaRam} opts={[90, 93, 95, 97]} fmt={(v) => `${v} %`} set={(v) => setLimit('paradaRam', v)} />
      <Limit label="Memoria por sesión" hint="Por encima, el sistema la frena a ella sola (aplica al abrirla)" value={r.limits.memoriaSesion} opts={[2, 3, 4, 6]} fmt={(v) => `${v} GB`} set={(v) => setLimit('memoriaSesion', v)} />
      <Limit label="Dormir sesiones en reposo" hint="Cierra su agente tras ese tiempo sin hacer nada" value={r.limits.dormirHoras} opts={[0, 2, 6, 24]} fmt={(v) => (v ? `${v} h` : 'Nunca')} set={(v) => setLimit('dormirHoras', v)} />
    </div>
    <h2 className="aj-g">Emergencia</h2>
    <div className="limits">
      <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Parar todo</div><div className="lh">Interrumpe todas las sesiones y deja todo quieto 10 minutos: nada en cola se envía solo y lo nuevo se crea en pausa. Las conversaciones no se pierden.</div></div>
        <button className="btn no" onClick={() => pararTodo(load)}><Icon n="stop" size={14} />Parar todo</button>
      </div>
      {r.brake.on && <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">{r.brake.hard ? 'Parada en curso' : 'Freno puesto'}</div><div className="lh">{r.brake.reason || 'Lo nuevo espera en cola.'}</div></div>
        <button className="btn" onClick={() => quitarFreno(load)}>Quitar freno</button>
      </div>}
    </div>
  </>;
}

/** Avisos que manda el servidor (a todos tus dispositivos con avisos activados). */
export function AvisosServidor() {
  const { r, setR } = useReport();
  if (!r) return null;
  return <div className="limits">
    {AVISOS.map(([k, label, hint]) => (
      <div key={k} className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">{label}</div><div className="lh">{hint}</div></div>
        <button className={'switch' + (r.avisos?.[k] ? ' on' : '')} role="switch" aria-checked={!!r.avisos?.[k]} aria-label={label}
          onClick={() => { setR({ ...r, avisos: { ...r.avisos, [k]: !r.avisos[k] } }); api('/api/avisos', { method: 'PATCH', body: { [k]: !r.avisos[k] } }).catch((e) => toast(e.message, 'err')); }}><i /></button>
      </div>))}
  </div>;
}

function Tile({ label, value, sub, p, warn }: { label: string; value: string; sub: string; p?: number; warn?: number }) {
  const c = p === undefined ? undefined : p >= (warn || 90) ? 'var(--err)' : p >= (warn ? warn - 10 : 75) ? 'var(--att)' : undefined;
  return (
    <div className="tile">
      <div className="tl-l">{p !== undefined && <Ring p={p} c={c} />}{label}</div>
      <div className="tl-v">{value}</div>
      <div className="tl-s">{sub}</div>
    </div>
  );
}

function Limit({ label, hint, value, opts, fmt, set }: { label: string; hint: string; value: number; opts: number[]; fmt: (v: number) => string; set: (v: number) => void }) {
  return (
    <div className="limit">
      <div style={{ minWidth: 0, flex: 1 }}><div className="lb">{label}</div><div className="lh">{hint}</div></div>
      <div className="seg">{opts.map((o) => <button key={o} className={value === o ? 'on' : ''} onClick={() => set(o)}>{fmt(o)}</button>)}</div>
    </div>
  );
}

/** Gráfica de área de una sola serie (0–100 %), con cruz y valor al pasar el ratón o el dedo.
 * El eje abarca siempre el periodo elegido: si faltan datos se ve el hueco, en vez de estirar lo que haya. */
function Chart({ title, pts, span, k, color, limits = [] }: { title: string; pts: Point[]; span: { t0: number; t1: number } | null; k: 'cpu' | 'ram'; color: string; limits?: { v: number; label: string }[] }) {
  const H = 150, pad = { l: 30, r: 18, t: 12, b: 20 };
  const ref = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); return () => ro.disconnect(); }, []);
  const [hover, setHover] = useState<number | null>(null);
  if (pts.length < 2) return <div className="chart" ref={box}><div className="ch-t">{title}</div><div className="t3" style={{ fontSize: 12.5, padding: '50px 0', textAlign: 'center' }}>Recogiendo datos…</div></div>;
  const t0 = span?.t0 ?? pts[0].at, t1 = Math.max(span?.t1 ?? 0, pts[pts.length - 1].at);
  const x = (t: number) => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
  // Donde el servidor estuvo apagado (más de 3 min sin datos) la línea se corta.
  const tramos: Point[][] = [];
  pts.forEach((p, i) => { if (!i || p.at - pts[i - 1].at > 3 * 60e3) tramos.push([]); tramos[tramos.length - 1].push(p); });
  const line = (ps: Point[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
  const area = (ps: Point[]) => `${line(ps)}L${x(ps[ps.length - 1].at).toFixed(1)},${y(0)}L${x(ps[0].at).toFixed(1)},${y(0)}Z`;
  const cur = hover !== null ? pts[hover] : pts[pts.length - 1];
  const ticks = [0, 1, 2, 3].map((i) => t0 + ((t1 - t0) * i) / 3);
  const move = (cx: number) => {
    const b = ref.current!.getBoundingClientRect();
    const tx = t0 + ((cx - b.left) / b.width * W - pad.l) / (W - pad.l - pad.r) * (t1 - t0);
    let best = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].at - tx) < Math.abs(pts[best].at - tx)) best = i;
    setHover(best);
  };
  return (
    <div className="chart" ref={box}>
      <div className="ch-t">{title}<span><b>{cur[k]} %</b> · {hhmm(cur.at)}</span></div>
      <svg ref={ref} width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} en el tiempo`}
        onMouseMove={(e) => move(e.clientX)} onMouseLeave={() => setHover(null)} onTouchMove={(e) => move(e.touches[0].clientX)} onTouchEnd={() => setHover(null)}>
        {[0, 50, 100].map((v) => <g key={v}><line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="grid" /><text x={pad.l - 6} y={y(v) + 3.5} className="ax" textAnchor="end">{v}</text></g>)}
        {limits.map((l) => <g key={l.label}><line x1={pad.l} x2={W - pad.r} y1={y(l.v)} y2={y(l.v)} className="lim" /><text x={W - pad.r - 2} y={y(l.v) - 4} className="ax" textAnchor="end">{l.label} {l.v} %</text></g>)}
        {tramos.map((ps, i) => <g key={i}>
          <path d={area(ps)} fill={color} opacity={0.14} />
          <path d={line(ps)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        </g>)}
        {hover !== null && <g><line x1={x(cur.at)} x2={x(cur.at)} y1={pad.t} y2={H - pad.b} className="cross" /><circle cx={x(cur.at)} cy={y(cur[k])} r={4} fill={color} stroke="var(--bg)" strokeWidth={2} /></g>}
        {ticks.map((t, i) => <text key={i} x={x(t)} y={H - 5} className="ax" textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}>{hhmm(t)}</text>)}
      </svg>
    </div>
  );
}

/** Versión instalada y la última publicada en GitHub, con botón para volver a mirar. */
export function Version() {
  const u = useStore((s) => s.update);
  const [busy, setBusy] = useState(false);
  const check = () => {
    setBusy(true);
    api<Update>('/api/actualizaciones?force=1').then((x) => { setUpdate(x); if (!x.newer && !x.error) toast(`Tienes la última versión (${x.current})`, 'ok'); })
      .catch((e) => toast(e.message, 'err')).finally(() => setBusy(false));
  };
  // Al abrir el apartado se mira si hace falta (el servidor solo pregunta a GitHub si su dato es viejo).
  useEffect(() => { api<Update>('/api/actualizaciones').then(setUpdate).catch(() => {}); }, []);
  const [instalando, setInstalando] = useState(false);
  const instalar = async () => {
    if (!u || !(await ask({ title: `¿Actualizar a Orquesta ${u.latest}?`, text: 'El servidor descarga la versión nueva y se reinicia (tarda un minuto). Tus sesiones siguen vivas: viven en tmux.', ok: 'Actualizar ahora' }))) return;
    setInstalando(true);
    try { await api('/api/actualizaciones/instalar', { body: {} }); } catch (e: any) { setInstalando(false); return toast(e.message, 'err'); }
    const antes = u.current, fin = Date.now() + 5 * 60e3;
    const mirar = async () => {
      const x = await fetch(ruta('/api/actualizaciones')).then((r) => r.json()).catch(() => null);
      if (x?.current && x.current !== antes) return location.reload();
      if (Date.now() > fin) { setInstalando(false); return toast('La actualización está tardando: mira ~/.orquesta/actualizacion.log en el servidor', 'err'); }
      setTimeout(mirar, 3000);
    };
    setTimeout(mirar, 5000);
  };
  const status = !u?.checkedAt ? 'Sin comprobar todavía'
    : u.error ? u.error
    : u.newer ? `Hay una versión nueva: ${u.latest}`
    : `Es la última (${u.latest})`;
  const notas = limpiarNovedades(u?.notes);
  return <>
    <div className={'version' + (u?.newer ? ' new' : '')}>
      <div className="version-t">
        <div><b>Orquesta {u?.current || ''}</b> · <span className={u?.newer ? '' : 't2'}>{status}</span></div>
        <div className="t3" style={{ fontSize: 12.5, marginTop: 2 }}>
          {u?.checkedAt ? `Comprobado ${ago(u.checkedAt)} en ` : 'Se mira al arrancar y cada hora en '}
          <a href={`https://github.com/${u?.repo || 'Molina8/orquesta'}/releases`} target="_blank" rel="noreferrer">github.com/{u?.repo || 'Molina8/orquesta'}</a>
        </div>
      </div>
      {u?.newer && <button className="btn go" onClick={instalar} disabled={instalando}><Icon n="download" size={14} />{instalando ? 'Actualizando…' : 'Actualizar ahora'}</button>}
      {!u?.newer && <button className="btn" onClick={check} disabled={busy}><Icon n="refresh" size={14} />{busy ? 'Buscando…' : 'Buscar actualizaciones'}</button>}
    </div>
    {notas && <>
      <h2 className="aj-g">Novedades de la {u!.latest}</h2>
      <div className="version-notes"><Markdown text={notas} /></div>
      {u!.url && <div className="aj-nota"><a href={u!.url} target="_blank" rel="noreferrer">Ver esta versión en GitHub</a></div>}
    </>}
  </>;
}
