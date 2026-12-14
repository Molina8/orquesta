// Barra inferior (escritorio): a la izquierda, el uso de cada suscripción con su barrita y cuándo se reinicia;
// a la derecha, cómo va la máquina. Pulsar el uso abre el detalle por cuenta; pulsar la máquina, Ajustes › Monitor.
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../icons';
import { abrirAjustes } from '../ajustes-estado';
import { Marca } from '../marcas';
import { go, useStore, type Gasto } from '../store';
import { bytes, cuentaAtras, cuentaSesion, resetWhen, untilText, usd, usoPorCuenta, type UsoCuenta } from '../util';
import { UsoCuentas } from './Sidebar';
import { Popover, useMenu } from './ui';

const tono = (p: number) => (p >= 95 ? 'var(--err)' : p >= 80 ? 'var(--att)' : 'var(--t2)');

function Cuenta({ c, gasto }: { c: UsoCuenta; gasto: Gasto }) {
  const id = c.tipo === 'pago-por-uso' ? c.clave : c.agente;
  const g = c.tipo === 'pago-por-uso' ? gasto[c.clave] : undefined;
  if (c.tipo !== 'ventanas') return (
    <span className="sb-c" title={c.tipo === 'pago-por-uso' ? `${c.nombre} con ${c.cuenta}: pagas por uso, sin ventanas` + (g ? `\nHoy ${usd(g.hoy)} · 30 días ${usd(g.mes)} · total ${usd(g.total)}` : '') : `${c.nombre}: no da su cuota a Orquesta`}>
      <Marca id={id} size={13} /><span className="sb-t t3">{c.tipo === 'pago-por-uso' ? (g ? <><b>{usd(g.hoy)}</b> hoy</> : 'API') : 'sin cuota'}</span>
    </span>);
  const u = c.uso;
  const vent = [
    ...(u?.h5 !== undefined || c.agente === 'claude' ? [{ p: u?.h5, r: u?.r5, n: 'ventana de 5 horas' }] : []),
    ...(u?.d7 !== undefined || c.agente === 'claude' ? [{ p: u?.d7, r: u?.r7, n: 'semana' }] : []),
  ];
  const peor = Math.max(0, ...vent.map((v) => v.p ?? 0));
  const tip = vent.map((v) => v.p === undefined ? `${v.n}: sin lectura` : `${v.n}: ${Math.round(v.p)} %` + (v.r ? `, se reinicia ${resetWhen(v.r)} (en ${untilText(v.r)})` : '')).join('\n');
  return (
    <span className="sb-c" title={`${c.nombre}\n${tip}`}>
      <Marca id={id} size={13} />
      <span className="sb-bar"><i style={{ width: `${Math.min(100, peor)}%`, background: peor >= 80 ? tono(peor) : undefined }} /></span>
      <span className="sb-t">{vent.map((v, i) => <span key={i} className="sb-w">
        {i > 0 && <span className="sb-dot">·</span>}
        <b style={v.p !== undefined && v.p >= 80 ? { color: tono(v.p) } : undefined}>{v.p === undefined ? '–' : `${Math.round(v.p)}%`}</b>
        {v.r && <span className="sb-r">{cuentaAtras(v.r)}</span>}
      </span>)}</span>
    </span>);
}

export function StatusBar() {
  const sessions = useStore((s) => s.sessions);
  const cuotas = useStore((s) => s.cuotas);
  const gasto = useStore((s) => s.gasto);
  const sys = useStore((s) => s.system);
  const machine = useStore((s) => s.machine);
  // Cada minuto, para que las cuentas atrás avancen.
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 60e3); return () => clearInterval(t); }, []);
  const cuentas = useMemo(() => usoPorCuenta(sessions, cuotas).filter((c) => c.tipo === 'ventanas' || c.sesiones > 0), [sessions, cuotas, tick]);
  // Proveedores con gasto de API aunque no haya sesión abierta: también cuentan.
  const sueltos = Object.keys(gasto).filter((k) => !cuentas.some((c) => c.clave === k) && gasto[k].hoy > 0);
  const vivas = sessions.filter((s) => s.alive).length;
  const trabajando = sessions.filter((s) => s.status === 'working' || s.status === 'starting').length;
  const menu = useMenu();
  return (
    <footer className="statusbar">
      <button className="sb-uso" onClick={menu.open} title="Uso de cada cuenta">{cuentas.map((c) => <Cuenta key={c.clave} c={c} gasto={gasto} />)}{sueltos.map((k) => <Cuenta key={k} gasto={gasto} c={{ ...cuentaSesion({ agent: 'opencode', provider: k }), sesiones: 0, tipo: 'pago-por-uso' }} />)}</button>
      <span style={{ flex: 1 }} />
      <button className="sb-sys" onClick={() => abrirAjustes('monitor')} title="Monitor: cómo va la máquina">
        {sys && <span title={`CPU ${Math.round(sys.cpu)} %`}><Icon n="cpu" size={13} />{Math.round(sys.cpu)}%</span>}
        {sys && <span title={`Memoria: ${bytes(sys.ramUsed)} de ${bytes(sys.ramTotal)}`} style={sys.ram >= 85 ? { color: 'var(--att)' } : undefined}><Icon n="disk" size={13} />{bytes(sys.ramUsed)}</span>}
        <span title={`${vivas} sesiones abiertas, ${trabajando} trabajando`}><Icon n="terminal" size={13} />{trabajando ? <span><b className="sb-work">{trabajando}</b>/{vivas}</span> : vivas}</span>
        {machine && <span><Icon n="server" size={13} />{machine}</span>}
      </button>
      {menu.anchor && <Popover anchor={menu.anchor} onClose={menu.close} up className="uso-pop">
        <UsoCuentas sessions={sessions} onServidor={() => { menu.close(); abrirAjustes('monitor'); }} /></Popover>}
    </footer>
  );
}
