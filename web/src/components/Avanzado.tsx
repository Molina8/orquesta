// Vista avanzada del monitor: en qué se va la memoria, qué programas se comen la RAM y la CPU, de qué sesión son y qué llama la atención.
import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { api, go } from '../store';
import { bytes } from '../util';

type Tipo = 'agente' | 'mcp' | 'navegador' | 'video' | 'dev' | 'orquesta' | 'contenedor' | 'sistema' | 'otro';
type Grupo = { tipo: Tipo; nombre: string; n: number; copias: number; ram: number; swap: number; cpu: number };
type Proc = { pid: number; tipo: Tipo; nombre: string; sesion: string; estado: string; ram: number; swap: number; cpu: number; args: string; usuario: string | null };
type Informe = {
  at: number; cores: number;
  memoria: { total: number; libre: number; programas: number; compartida: number; cache: number; nucleo: number; swap: number; swapTotal: number; enUso: number };
  tipos: (Grupo & { sesiones: number })[];
  sesiones: { id: string | null; nombre: string; n: number; ram: number; swap: number; cpu: number; partes: Grupo[] }[];
  procesos: Proc[];
  pistas: string[];
};

const TIPOS: Record<Tipo, string> = {
  agente: 'Agentes', mcp: 'Servidores MCP', navegador: 'Navegadores', video: 'Vídeo y render', dev: 'Servidores de desarrollo',
  orquesta: 'Orquesta', contenedor: 'Docker', sistema: 'Sistema', otro: 'Otros programas',
};
const ESTADOS: Record<string, string> = { T: 'congelado', t: 'congelado', Z: 'zombi', D: 'esperando al disco' };
type Vista = 'tipo' | 'sesion' | 'proceso';
type Orden = 'ram' | 'cpu';

/** Botón discreto que abre la vista avanzada debajo de las gráficas. Cerrada no pide nada al servidor. */
export function VerAvanzado() {
  const [open, setOpen] = useState(false);
  return <>
    <div className="btns" style={{ marginTop: 14 }}>
      <button className="btn" onClick={() => setOpen(!open)} aria-expanded={open}><Icon n="cpu" size={14} />{open ? 'Ocultar avanzado' : 'Ver avanzado'}</button>
      {!open && <span className="t3" style={{ fontSize: 12.5, alignSelf: 'center' }}>Qué programas se comen la RAM y la CPU, y de qué sesión son.</span>}
    </div>
    {open && <Avanzado />}
  </>;
}

function Avanzado() {
  const [r, setR] = useState<Informe | null>(null);
  const [err, setErr] = useState('');
  const [vista, setVista] = useState<Vista>('tipo');
  const [orden, setOrden] = useState<Orden>('ram');
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const alternar = (k: string) => setAbiertos((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  useEffect(() => {
    let vivo = true;
    const load = () => api<Informe>('/api/server/procesos').then((x) => { if (vivo) { setR(x); setErr(''); } }).catch((e) => vivo && setErr(e.message));
    load(); const t = setInterval(load, 3000);
    return () => { vivo = false; clearInterval(t); };
  }, []);
  if (!r) return <div className="t3" style={{ fontSize: 13, padding: '18px 2px' }}>{err || 'Mirando qué hay en marcha…'}</div>;

  const cpu = (c: number) => { const v = c / r.cores; return c <= 0 ? '–' : v < 1 ? '<1 %' : `${Math.round(v)} %`; };
  const cpuTitulo = (c: number) => `${(c / 100).toFixed(1).replace('.', ',')} núcleos de ${r.cores}`;
  const clave = (x: { ram: number; swap: number; cpu: number }) => (orden === 'ram' ? x.ram + x.swap : x.cpu);
  const ordenar = <T extends { ram: number; swap: number; cpu: number }>(xs: T[]) => [...xs].sort((a, b) => clave(b) - clave(a));
  const filas = vista === 'tipo' ? r.tipos : vista === 'sesion' ? r.sesiones : r.procesos;
  const max = Math.max(1, ...filas.map(clave));
  const Barra = ({ x }: { x: { ram: number; swap: number; cpu: number } }) => orden === 'ram'
    ? <span className="ul-bar av-bar"><i style={{ width: `${(x.ram / max) * 100}%` }} /><i className="sw" style={{ width: `${(x.swap / max) * 100}%` }} /></span>
    : <span className="ul-bar av-bar"><i style={{ width: `${(x.cpu / max) * 100}%`, background: 'var(--work)' }} /></span>;
  const Valores = ({ x }: { x: { ram: number; swap: number; cpu: number } }) => <>
    <span className="ul-v">{bytes(x.ram)}</span>
    <span className={'ul-v' + (x.swap ? ' t2' : ' t3')}>{x.swap ? bytes(x.swap) : '–'}</span>
    <span className="ul-v t2" title={cpuTitulo(x.cpu)}>{cpu(x.cpu)}</span>
  </>;
  const copias = (g: Grupo) => (g.copias > 1 ? `${g.copias} copias` : '') + (g.n > g.copias ? `${g.copias > 1 ? ' · ' : ''}${g.n} procesos` : '');

  // Por tipo: un bloque por tipo, con su total, y dentro cada programa.
  const porTipo = () => {
    const bloques = new Map<Tipo, typeof r.tipos>();
    for (const g of ordenar(r.tipos)) { if (!bloques.has(g.tipo)) bloques.set(g.tipo, []); bloques.get(g.tipo)!.push(g); }
    const total = (gs: typeof r.tipos) => gs.reduce((a, g) => ({ ram: a.ram + g.ram, swap: a.swap + g.swap, cpu: a.cpu + g.cpu }), { ram: 0, swap: 0, cpu: 0 });
    return ordenar([...bloques.entries()].map(([tipo, gs]) => ({ tipo, gs, ...total(gs) }))).map((b) => (
      <div key={b.tipo} className="av-bloque">
        <div className="ul-row av av-h"><span className="ul-name">{TIPOS[b.tipo]}</span><span /><Valores x={b} /></div>
        {b.gs.slice(0, abiertos.has(b.tipo) ? undefined : 8).map((g) => (
          <div key={g.nombre} className="ul-row av">
            <span className="ul-name">{g.nombre}<small>{[copias(g), g.sesiones > 1 ? `en ${g.sesiones} sesiones` : ''].filter(Boolean).join(' · ') || ' '}</small></span>
            <Barra x={g} /><Valores x={g} />
          </div>))}
        {b.gs.length > 8 && <button className="av-mas" onClick={() => alternar(b.tipo)}>{abiertos.has(b.tipo) ? 'Ver menos' : `Ver ${b.gs.length - 8} más`}</button>}
      </div>));
  };

  // Por sesión: cada sesión (y lo de fuera) con su desglose al pulsarla.
  const porSesion = () => ordenar(r.sesiones).map((s) => {
    const k = 's:' + s.nombre, open = abiertos.has(k);
    return <div key={k} className="av-bloque">
      <button className="ul-row av" onClick={() => alternar(k)} aria-expanded={open}>
        <span className="ul-name"><Icon n={open ? 'down' : 'right'} size={12} /> {s.nombre}<small>{s.n} procesos</small></span>
        <Barra x={s} /><Valores x={s} />
      </button>
      {open && <>
        {ordenar(s.partes).map((g) => (
          <div key={g.tipo + g.nombre} className="ul-row av sub">
            <span className="ul-name">{g.nombre}<small>{[TIPOS[g.tipo], copias(g)].filter(Boolean).join(' · ')}</small></span>
            <Barra x={g} /><Valores x={g} />
          </div>))}
        {s.id && <button className="av-mas" onClick={() => go(`s/${s.id}`)}>Abrir la sesión</button>}
      </>}
    </div>;
  });

  // Procesos: los que más gastan, uno a uno, con su orden completa al pulsarlos.
  const porProceso = () => ordenar(r.procesos).slice(0, 50).map((p) => {
    const k = 'p:' + p.pid, open = abiertos.has(k), estado = ESTADOS[p.estado];
    return <div key={k}>
      <button className="ul-row av" onClick={() => alternar(k)} aria-expanded={open}>
        <span className="ul-name">{p.nombre}{estado && <span className="av-estado">{estado}</span>}<small>{p.sesion}</small></span>
        <Barra x={p} /><Valores x={p} />
      </button>
      {open && <div className="cmd av-cmd">{`${p.args}\n\nPID ${p.pid} · ${TIPOS[p.tipo]}${p.usuario ? ` · usuario ${p.usuario}` : ''}`}</div>}
    </div>;
  });

  const m = r.memoria;
  const trozos: [string, number, string, string][] = [
    ['Programas', m.programas, 'var(--queue)', 'Lo que piden los programas: es lo que hay que vigilar'],
    ['Compartida', m.compartida, 'var(--work)', 'Memoria que comparten varios programas (navegadores, sobre todo)'],
    ['Núcleo', m.nucleo, 'var(--t3)', 'Lo que usa Linux para sí mismo'],
    ['Caché', m.cache, 'var(--s3)', 'Archivos leídos hace poco: el sistema la suelta sola cuando hace falta'],
    ['Libre', m.libre, 'transparent', 'Sin usar'],
  ];
  return <div className="av">
    <h2 className="sub-h" style={{ marginTop: 22, marginBottom: 8 }}>Dónde está la memoria</h2>
    <div className="av-mem" role="img" aria-label="Reparto de la memoria">
      {trozos.map(([l, v, c]) => v > 0 && <i key={l} style={{ width: `${(v / m.total) * 100}%`, background: c }} title={`${l}: ${bytes(v)}`} />)}
    </div>
    <div className="av-ley">
      {trozos.map(([l, v, c, h]) => <div key={l} title={h}><i style={{ background: c }} /><span>{l}</span><b>{bytes(v)}</b></div>)}
    </div>
    <div className="t3" style={{ fontSize: 12.5, marginTop: 8, lineHeight: 1.5 }}>
      La gráfica marca el {m.enUso} %: todo menos lo libre y la caché, que se libera sola.
      {m.swapTotal > 0 && <> Además hay <b className="t2">{bytes(m.swap)}</b> en swap (de {bytes(m.swapTotal)}): memoria que el sistema ha pasado al disco porque no se tocaba. No cuenta en el %, pero si un programa la vuelve a necesitar, va lento.</>}
    </div>

    {r.pistas.length > 0 && <div className="av-pistas">
      {r.pistas.map((p, i) => <div key={i}><Icon n="info" size={14} /><span>{p}</span></div>)}
    </div>}

    <div className="page-h" style={{ marginTop: 22, marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
      <h2 className="sub-h">Qué está gastando</h2>
      <div className="seg" role="group" aria-label="Agrupar">
        {([['tipo', 'Por tipo'], ['sesion', 'Por sesión'], ['proceso', 'Procesos']] as [Vista, string][]).map(([k, l]) =>
          <button key={k} className={vista === k ? 'on' : ''} aria-pressed={vista === k} onClick={() => setVista(k)}>{l}</button>)}
      </div>
      <div className="seg" role="group" aria-label="Ordenar por">
        {([['ram', 'RAM'], ['cpu', 'CPU']] as [Orden, string][]).map(([k, l]) =>
          <button key={k} className={orden === k ? 'on' : ''} aria-pressed={orden === k} onClick={() => setOrden(k)}>{l}</button>)}
      </div>
    </div>
    <div className="usage-list av-list">
      <div className="ul-row av av-cab"><span>{vista === 'proceso' ? 'Proceso · sesión' : vista === 'sesion' ? 'Sesión' : 'Programa'}</span><span /><span className="ul-v">RAM</span><span className="ul-v">Swap</span><span className="ul-v">CPU</span></div>
      {vista === 'tipo' ? porTipo() : vista === 'sesion' ? porSesion() : porProceso()}
    </div>
    <div className="t3" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
      RAM es la memoria propia de cada programa (sin contar lo compartido, para no sumarlo dos veces). CPU es el % de toda la máquina; pasa el ratón para verlo en núcleos. Se actualiza cada 3 segundos mientras está abierto.
    </div>
  </div>;
}
