// Cambiar de agente dentro de una sesión: el nuevo recibe un relevo con el encargo, la conversación y el estado de git.
import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { Marca } from '../marcas';
import { api, go, toast, useStore, type AgentId, type Session } from '../store';
import { claudeUsage, normalizarUso, resetWhen, untilText } from '../util';
import { LoginButton, useAgents } from './Agentes';
import { Modal } from './ui';

type Vista = { de: string; a: string; conversacion: number | null; relevo: number; mensajes: number; ventana: number; ventanaSegura: boolean; valoracion: 'cabe' | 'justo' | 'no-cabe'; reciente: { tokens: number; incluidos: number } };
export const kTok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)} M` : n >= 1000 ? `${Math.round(n / 1000)} k` : String(n));

let abrir: ((s: Session) => void) | null = null;
export const cambiarAgente = (s: Session) => abrir?.(s);

/** Se monta una vez en la app; se abre con cambiarAgente(sesión). */
export function CambiarAgenteHost() {
  const [s, setS] = useState<Session | null>(null);
  useEffect(() => { abrir = setS; return () => { abrir = null; }; }, []);
  return s ? <Dialogo s={s} onClose={() => setS(null)} /> : null;
}

function Dialogo({ s, onClose }: { s: Session; onClose: () => void }) {
  const agents = useAgents();
  const sessions = useStore((st) => st.sessions);
  const cuotas = useStore((st) => st.cuotas);
  const actual = s.agent || 'claude';
  const [agent, setAgent] = useState<AgentId>(actual === 'claude' ? 'antigravity' : 'claude');
  const adef = agents?.agents.find((a) => a.id === agent);
  const cuentas = [...(adef?.ownLogin ? [{ id: '', label: agent === 'claude' ? 'Tu suscripción' : agent === 'opencode' ? 'Modelos de OpenCode' : 'Su cuenta' }] : []),
    ...(adef?.providers || []).filter((id) => agents?.providers.find((x) => x.id === id)?.set).map((id) => ({ id, label: agents!.providers.find((x) => x.id === id)!.label }))];
  const [provider, setProvider] = useState('');
  useEffect(() => { if (!cuentas.some((c) => c.id === provider)) setProvider(cuentas[0]?.id ?? ''); }, [agent, agents]);
  const modelos = provider ? agents?.providers.find((x) => x.id === provider)?.models || [] : [];
  const model = modelos[0] || '';
  const [v, setV] = useState<Vista | null>(null);
  const [modo, setModo] = useState<'completo' | 'reciente' | 'limpio'>('completo');
  const [busy, setBusy] = useState(false);
  const mismo = agent === actual && provider === (s.provider || '');
  useEffect(() => {
    setV(null); if (mismo || !adef?.installed) return;
    const qs = new URLSearchParams({ agent, ...(provider ? { provider } : {}), ...(model ? { model } : {}) });
    api<Vista>(`/api/sessions/${s.id}/cambiar?${qs}`).then((x) => { setV(x); setModo(x.valoracion === 'no-cabe' ? 'reciente' : 'completo'); }).catch((e) => toast(e.message, 'err'));
  }, [agent, provider, mismo, adef?.installed]);

  const usoActual = !s.provider ? (actual === 'claude' ? claudeUsage(sessions) : actual === 'antigravity' ? normalizarUso(cuotas.antigravity) : null) : null;
  const sinCuota = usoActual && ((usoActual.h5 ?? 0) >= 100 || (usoActual.d7 ?? 0) >= 100);
  const vuelve = usoActual ? ((usoActual.d7 ?? 0) >= 100 ? usoActual.r7 : usoActual.r5) : undefined;
  const nombreActual = actual === 'antigravity' ? 'Antigravity' : 'Claude';
  const sinSesion = adef?.canLogin && adef.loggedIn === false && !provider;

  const cambiar = async () => {
    setBusy(true);
    try {
      const n = await api<Session>(`/api/sessions/${s.id}/cambiar`, { body: { agent, provider: provider || null, model: model || null, modo } });
      onClose(); go(`s/${n.id}`);
      toast(`La sesión sigue con ${v?.a || agent}`, 'ok');
    } catch (e: any) { toast(e.message, 'err'); setBusy(false); }
  };
  const pct = v ? Math.min(100, (v.relevo / v.ventana) * 100) : 0;
  return (
    <Modal onClose={onClose} width={520}>
      <h3>Cambiar de agente</h3>
      <div className="sub">La sesión sigue con otro agente en la misma carpeta{s.rama ? ` y rama (${s.rama.branch})` : ''}. Le pasamos el encargo, la conversación y los cambios de git, para que continúe donde se quedó.</div>
      {sinCuota && <div className="login-need"><Icon n="alert" size={15} /><span>{nombreActual} se ha quedado sin cuota{vuelve ? `: vuelve ${resetWhen(vuelve)} (en ${untilText(vuelve)})` : ''}.</span></div>}
      <label>Agente</label>
      <div className="ag-pick">
        {(agents?.agents || []).map((a) => (
          <button key={a.id} className={agent === a.id ? 'on' : ''} disabled={!a.installed} onClick={() => setAgent(a.id)} title={a.installed ? '' : 'No está instalado en el servidor'}>
            <Marca id={a.id} size={18} /><span>{a.label}</span>{a.id === actual && <small>actual</small>}
          </button>
        ))}
      </div>
      {cuentas.length > 1 && <>
        <label>Cuenta</label>
        <div className="seg">{cuentas.map((c) => <button key={c.id || 'propia'} className={provider === c.id ? 'on' : ''} onClick={() => setProvider(c.id)}>{c.label}</button>)}</div>
      </>}
      {mismo && <div className="t3" style={{ marginTop: 12, fontSize: 13 }}>Es el agente que ya usa esta sesión.</div>}
      {sinSesion && <div className="login-need"><Icon n="alert" size={15} /><span>{adef!.label} no tiene la sesión iniciada en el servidor.</span><LoginButton agent={adef!} primary /></div>}
      {!mismo && !v && adef?.installed && <div className="t3" style={{ marginTop: 14, fontSize: 13 }}>Calculando el contexto…</div>}
      {v && <div className={'relevo-v ' + v.valoracion}>
        <div className="rv-h"><span>Contexto que se pasa</span><b>{kTok(v.relevo)} de {kTok(v.ventana)} tokens{v.ventanaSegura ? '' : ' (estimado)'}</b></div>
        <div className="uso-bar"><i style={{ width: `${pct}%` }} /></div>
        <div className="rv-t">
          {v.mensajes} mensajes{v.conversacion ? ` · en ${v.de} ocupa ${kTok(v.conversacion)}, pero las salidas de las herramientas no se pasan` : ''}.
          {v.valoracion === 'cabe' && ` Cabe de sobra en ${v.a}.`}
          {v.valoracion === 'justo' && ` Cabe, pero ${v.a} tendrá poco margen para trabajar.`}
          {v.valoracion === 'no-cabe' && ` No cabe bien en ${v.a}: elige qué hacer.`}
          {!v.ventanaSegura && ` La ventana de ${v.a} es una estimación hasta que Orquesta la vea en una sesión.`}
        </div>
      </div>}
      {v && v.valoracion !== 'cabe' && <div className="opciones">
        {v.valoracion === 'justo' && <Opcion on={modo === 'completo'} onClick={() => setModo('completo')} t="Pasar toda la conversación" d={`${kTok(v.relevo)} tokens`} />}
        <Opcion on={modo === 'reciente'} onClick={() => setModo('reciente')} t="Pasar solo lo más reciente" d={`El encargo y los últimos ${v.reciente.incluidos} de ${v.mensajes} mensajes (${kTok(v.reciente.tokens)})`} />
        <Opcion on={modo === 'limpio'} onClick={() => setModo('limpio')} t="Empezar limpia" d="Solo el encargo inicial y los cambios de git" />
      </div>}
      <div className="foot">
        {sinCuota && vuelve ? <button className="btn" onClick={onClose}>Esperar a {nombreActual}</button> : <button className="btn" onClick={onClose}>Cancelar</button>}
        <button className="btn go" disabled={!v || busy || !!sinSesion} onClick={cambiar}>{busy ? 'Cambiando…' : `Seguir con ${adef?.label || ''}`}</button>
      </div>
    </Modal>
  );
}

function Opcion({ on, onClick, t, d }: { on: boolean; onClick: () => void; t: string; d: string }) {
  return <button className={'opt-row' + (on ? ' on' : '')} onClick={onClick}><span className={'radio' + (on ? ' on' : '')} /><span><b>{t}</b><small>{d}</small></span></button>;
}
