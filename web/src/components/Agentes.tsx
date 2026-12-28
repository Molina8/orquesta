// Agentes y proveedores: qué agentes hay en la máquina, su inicio de sesión y tus claves de API.
import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { portapapeles } from '../terminal';
import { wsUrl } from '../servidor';
import { Icon } from '../icons';
import { LogoTile } from '../marcas';
import { api, toast, type AgentId, type AgentsView } from '../store';
import { ask } from './ui';

let cache: AgentsView | null = null;
const listeners = new Set<(v: AgentsView) => void>();
/** check: pregunta a los agentes si tienen la sesión iniciada ('force' sin caché, tras iniciar sesión). */
export function loadAgents(force = false, check: boolean | 'force' = false): Promise<AgentsView> {
  if (cache && !force && !check) return Promise.resolve(cache);
  return api<AgentsView>('/api/agentes' + (check ? `?check=${check === 'force' ? 'force' : 1}` : ''))
    .then((v) => { cache = v; listeners.forEach((l) => l(v)); return v; });
}
export function useAgents() {
  const [v, setV] = useState<AgentsView | null>(cache);
  useEffect(() => {
    listeners.add(setV);
    loadAgents().then(setV).catch(() => {});
    loadAgents(false, true).catch(() => {}); // y en segundo plano, el estado real de cada inicio de sesión
    return () => { listeners.delete(setV); };
  }, []);
  return v;
}

/** Botón y diálogo de inicio de sesión de un agente, para usarlo donde haga falta (Servidor, Nueva sesión…). */
export function LoginButton({ agent, primary }: { agent: AgentsView['agents'][number]; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const yaDentro = agent.loggedIn === true;
  return <>
    {yaDentro
      ? <button className="btn ghost sm" onClick={() => setOpen(true)} title="Iniciar sesión con otra cuenta">Cambiar de cuenta</button>
      : <button className={'btn' + (primary ? ' go' : '')} onClick={() => setOpen(true)}><Icon n="login" size={14} />Iniciar sesión</button>}
    {open && <LoginDialog agent={{ id: agent.id, label: agent.label, hint: agent.loginHint }} onClose={() => { setOpen(false); loadAgents(true, 'force').catch(() => {}); }} />}
  </>;
}

export const agentIcon = (a?: string) => (a || 'claude') as AgentId;

export function AgentesSection() {
  const v = useAgents();
  if (!v) return null;
  return <>
    <h2 className="aj-g">Agentes</h2>
    <div className="agents">
      {v.agents.map((a) => (
        <div key={a.id} className={'agent' + (a.installed ? '' : ' off')}>
          <LogoTile id={a.id} />
          <div className="ag-main">
            <div className="ag-h"><b>{a.label}</b>
              {!a.installed ? <span className="tag">No instalado</span>
                : a.loggedIn === true ? <span className="tag ok">{a.canLogin ? 'Sesión iniciada' : 'Listo'}</span>
                : a.loggedIn === false ? <span className="tag att">Falta iniciar sesión</span>
                : <span className="tag">{a.canLogin ? 'Comprobando…' : 'Instalado'}</span>}
            </div>
            {a.note && <div className="t2 ag-note">{a.note}</div>}
            {a.id === 'claude' && a.installed && a.loggedIn === false && <div className="ag-note">Para iniciar sesión, abre una terminal en el servidor y escribe <code>claude auth login</code></div>}
            {!a.installed && <div className="ag-note">Para instalarlo en el servidor: <code>{a.install}</code></div>}
          </div>
          {a.installed && a.canLogin && <LoginButton agent={a} primary={a.loggedIn === false} />}
        </div>
      ))}
    </div>
    <div className="aj-nota">Los que no son Claude Code se usan tal cual, por su protocolo oficial (ACP): Orquesta no lee sus credenciales.</div>
    <h2 className="aj-g">Claves de API</h2>
    <div className="agents">{v.providers.map((p) => <ProviderRow key={p.id} p={p} />)}</div>
    <div className="aj-nota">Con clave de API pagas por lo que gastas, sin ventanas de uso. Se guardan solo en el servidor (<code>~/.orquesta/config.json</code>, privado) y se pasan al agente al abrir la sesión.</div>
  </>;
}

function ProviderRow({ p }: { p: AgentsView['providers'][number] }) {
  const [edit, setEdit] = useState(false);
  const [key, setKey] = useState('');
  const [test, setTest] = useState<{ ok: boolean; detail: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!key.trim()) return;
    setBusy(true);
    try { await api(`/api/proveedores/${p.id}`, { method: 'PUT', body: { key } }); await loadAgents(true); setEdit(false); setKey(''); probar(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const probar = () => { setTest(null); api<{ ok: boolean; detail: string }>(`/api/proveedores/${p.id}/probar`, { method: 'POST' }).then(setTest).catch((e) => setTest({ ok: false, detail: e.message })); };
  return (
    <div className="agent">
      <LogoTile id={p.id} size={30} />
      <div className="ag-main">
        <div className="ag-h"><b>{p.label}</b>{p.set ? <span className="tag ok">{p.masked}</span> : <span className="tag">Sin clave</span>}
          {test && <span className={'tag ' + (test.ok ? 'ok' : 'err')}>{test.detail}</span>}</div>
        <div className="t2 ag-note">{p.hint} <a href={p.keyUrl} target="_blank" rel="noreferrer">Conseguir una clave</a></div>
        {edit && <div className="ag-key">
          <input className="field" type="password" autoComplete="off" placeholder={`Pega tu clave de ${p.label}`} value={key} autoFocus
            onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(false); }} />
          <button className="btn go" disabled={busy || !key.trim()} onClick={save}>Guardar</button>
          <button className="btn" onClick={() => { setEdit(false); setKey(''); }}>Cancelar</button>
        </div>}
      </div>
      {!edit && <div className="ag-btns">
        {p.set && <button className="btn" onClick={probar}>Probar</button>}
        <button className="btn" onClick={() => setEdit(true)}>{p.set ? 'Cambiar' : 'Añadir clave'}</button>
        {p.set && <button className="btn icon" title="Borrar la clave" aria-label="Borrar la clave" onClick={async () => {
          if (await ask({ title: `¿Borrar la clave de ${p.label}?`, text: 'Las sesiones que la usan dejarán de poder abrirse hasta que pongas otra.', ok: 'Borrar', danger: true })) {
            api(`/api/proveedores/${p.id}`, { method: 'DELETE' }).then(() => { setTest(null); return loadAgents(true); }).catch((e) => toast(e.message, 'err'));
          }
        }}><Icon n="trash" size={14} /></button>}
      </div>}
    </div>
  );
}

/** Terminal con la orden oficial de inicio de sesión del agente (p. ej. `agy acp --login`). */
function LoginDialog({ agent, onClose }: { agent: { id: AgentId; label: string; hint?: string }; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const term = new XTerm({ fontFamily: css('--mono') || 'monospace', fontSize: 13, cursorBlink: true, scrollback: 2000, theme: { background: css('--bg-menu'), foreground: css('--text'), cursor: css('--text') } });
    portapapeles(term);
    const fit = new FitAddon(); term.loadAddon(fit); term.open(box.current);
    try { fit.fit(); } catch { /* sin tamaño aún */ }
    const ws = new WebSocket(wsUrl(`/pty?login=${agent.id}&cols=${term.cols}&rows=${term.rows}`));
    ws.onmessage = (e) => term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    ws.onclose = () => setEnded(true);
    ws.onopen = () => term.focus();
    const sub = term.onData((d) => { if (ws.readyState === 1) ws.send(d); });
    return () => { sub.dispose(); ws.close(); term.dispose(); };
  }, [agent.id]);
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal login-dlg">
        <div className="dlg-h"><h3>Iniciar sesión en {agent.label}</h3><button className="tb-btn" onClick={onClose} aria-label="Cerrar"><Icon n="x" /></button></div>
        {agent.hint && <div className="t2" style={{ fontSize: 13, margin: '0 0 10px' }}>{agent.hint}</div>}
        <div className="login-term" ref={box} />
        <div className="dlg-f">{ended ? <span className="t2">Terminado. Si ha ido bien, ya puedes crear sesiones con {agent.label}.</span> : <span className="t3">Los enlaces se pueden abrir desde aquí o copiarlos al móvil.</span>}
          <button className="btn go" onClick={onClose}>{ended ? 'Hecho' : 'Cerrar'}</button></div>
      </div>
    </div>
  );
}
