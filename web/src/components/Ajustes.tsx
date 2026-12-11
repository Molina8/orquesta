// Ajustes: todo lo que se configura, en un solo sitio y por grupos.
// En escritorio, una ventana encima de lo que estés haciendo (menú a la izquierda, buscador, apartado a la derecha).
// En móvil, una pantalla con la lista de apartados; cada uno abre la suya.
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../icons';
import { api, go, setPrefs, toast, usePrefs, type SendHow } from '../store';
import { openProjectDialog } from './ProjectDialog';
import { disablePush, enablePush, pushState, type PushState } from '../push';
import { abrirAjustes, cerrarAjustes, filtrarAjustes, useAjustes, type Seccion } from '../ajustes-estado';
import { AgentesSection } from './Agentes';
import { AgentePersonal } from './AgentePersonal';
import { Conectores } from './Conectores';
import { AvisosServidor, Limites, Monitor, Version } from './Servidor';
import { Maquinas } from './Servidores';
import { Boveda } from './Boveda';

type Item = { id: Seccion; icon: string; label: string; lead: string; buscar: string };
const GRUPOS: [string, Item[]][] = [
  ['Preferencias', [
    { id: 'general', icon: 'sun', label: 'General', lead: 'Cómo se ve Orquesta y cómo envías los mensajes.', buscar: 'tema oscuro claro sistema enviar intro cola parar parte mañana resumen cerrar sesión dispositivo' },
    { id: 'avisos', icon: 'bell', label: 'Avisos', lead: 'Cuándo te avisa Orquesta. Las preguntas y permisos siempre avisan.', buscar: 'notificaciones push termina falla memoria uso 80' },
  ]],
  ['Agentes', [
    { id: 'agentes', icon: 'bot', label: 'Agentes y cuentas', lead: 'Con qué agentes trabaja Orquesta y con qué cuenta paga cada uno.', buscar: 'claude codex antigravity opencode iniciar sesión cuenta claves api openrouter xai openai proveedores instalar' },
    { id: 'conectores', icon: 'plug', label: 'Conectores', lead: 'Los servidores MCP y las skills que tiene cada agente en esta máquina.', buscar: 'mcp skills' },
    { id: 'boveda', icon: 'lock', label: 'Bóveda', lead: 'Contraseñas y claves de API que la IA usa sin ver nunca su valor.', buscar: 'secretos contraseñas claves api tokens env cifrado formulario batutas' },
    { id: 'agente-personal', icon: 'user', label: 'Agente personal', lead: 'Asistentes como Meta Muse o Instinct que te encargan trabajo desde fuera, con un conector MCP.', buscar: 'muse instinct puerta túnel ngrok cloudflare conector proyectos permitidos plan' },
  ]],
  ['Máquina', [
    { id: 'limites', icon: 'cpu', label: 'Recursos y límites', lead: 'Cuántas sesiones trabajan a la vez y cuánta memoria pueden usar.', buscar: 'sesiones hijas a la vez freno memoria ram dormir reposo parar todo pánico gestor congelar' },
    { id: 'monitor', icon: 'chart', label: 'Monitor', lead: 'Cómo va la máquina y cuánto gasta cada sesión.', buscar: 'cpu memoria disco gráfica historial sesiones uso claude' },
    { id: 'maquinas', icon: 'server', label: 'Otras máquinas', lead: 'Otras Orquestas a las que te puedes cambiar desde el selector.', buscar: 'servidores ssh url añadir quitar' },
  ]],
  ['', [
    { id: 'acerca', icon: 'info', label: 'Acerca de', lead: 'Versión de Orquesta y actualizaciones.', buscar: 'versión actualizar novedades github' },
  ]],
];
const TODOS = GRUPOS.flatMap(([, l]) => l);

function Contenido({ id }: { id: Seccion }) {
  switch (id) {
    case 'general': return <General />;
    case 'avisos': return <Avisos />;
    case 'agentes': return <AgentesSection />;
    case 'conectores': return <Conectores embebido />;
    case 'agente-personal': return <AgentePersonal />;
    case 'boveda': return <Boveda />;
    case 'limites': return <Limites />;
    case 'monitor': return <Monitor />;
    case 'maquinas': return <Maquinas />;
    case 'acerca': return <Version />;
  }
}

/** Se monta una vez en la app: pinta Ajustes cuando está abierto y atiende Ctrl+, y Esc. */
export function AjustesHost({ mobile }: { mobile: boolean }) {
  const abierto = useAjustes();
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); if (abierto) cerrarAjustes(); else abrirAjustes(mobile ? 'lista' : 'general'); }
      else if (e.key === 'Escape' && abierto && !document.querySelector('.modal-scrim:not(.aj-scrim)')) cerrarAjustes();
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [abierto, mobile]);
  if (!abierto) return null;
  return mobile ? <AjustesMovil abierto={abierto} /> : <AjustesEscritorio sec={abierto === 'lista' ? 'general' : abierto} />;
}

function AjustesEscritorio({ sec }: { sec: Seccion }) {
  const [q, setQ] = useState('');
  const item = TODOS.find((x) => x.id === sec)!;
  const visibles = useMemo(() => filtrarAjustes(TODOS, q), [q]);
  return (
    <div className="modal-scrim aj-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrarAjustes(); }}>
      <div className="aj-modal" role="dialog" aria-label="Ajustes">
        <nav className="aj-nav">
          <label className="aj-buscar"><Icon n="search" size={14} />
            <input placeholder="Buscar ajustes" value={q} onChange={(e) => setQ(e.target.value)} autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && visibles?.[0]) { abrirAjustes(visibles[0].id); setQ(''); } if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }} /></label>
          {visibles
            ? <>{visibles.map((x) => <NavItem key={x.id} x={x} on={x.id === sec} onClick={() => { abrirAjustes(x.id); setQ(''); }} />)}
              {!visibles.length && <div className="aj-vacio">Nada con «{q}»</div>}</>
            : GRUPOS.map(([g, l]) => <div key={g || 'mas'}>{g ? <div className="aj-ng">{g}</div> : <div style={{ height: 10 }} />}
              {l.map((x) => <NavItem key={x.id} x={x} on={x.id === sec} onClick={() => abrirAjustes(x.id)} />)}</div>)}
        </nav>
        <section className="aj-pane">
          <header className="aj-head"><span className="t2">Ajustes</span><span className="t3">/</span><b>{item.label}</b>
            <button className="tb-btn" style={{ marginLeft: 'auto' }} onClick={cerrarAjustes} aria-label="Cerrar ajustes" title="Cerrar (Esc)"><Icon n="x" /></button></header>
          <div className="aj-body" key={sec}>
            <h1>{item.label}</h1><div className="aj-lead">{item.lead}</div>
            <Contenido id={sec} />
          </div>
        </section>
      </div>
    </div>
  );
}

const NavItem = ({ x, on, onClick }: { x: Item; on: boolean; onClick: () => void }) => (
  <button className={'aj-ni' + (on ? ' on' : '')} onClick={onClick} aria-current={on ? 'page' : undefined}><Icon n={x.icon} size={15} />{x.label}</button>
);

function AjustesMovil({ abierto }: { abierto: Seccion | 'lista' }) {
  const [q, setQ] = useState('');
  const item = abierto !== 'lista' ? TODOS.find((x) => x.id === abierto)! : null;
  const t = q.trim();
  return (
    <div className="aj-movil">
      <div className="m-chathead">
        <button className="round" style={{ background: 'none' }} onClick={() => (item ? abrirAjustes('lista') : cerrarAjustes())} aria-label="Volver"><Icon n="left" size={22} /></button>
        <div className="ct"><b>{item ? item.label : 'Ajustes'}</b></div><span />
      </div>
      <div className="aj-movil-body">
        {item ? <div className="aj-body"><div className="aj-lead">{item.lead}</div><Contenido id={item.id} /></div> : <>
          <label className="aj-buscar"><Icon n="search" size={15} /><input placeholder="Buscar ajustes" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          {!t && <div className="aj-ml">{([['folder', 'Nuevo proyecto', () => openProjectDialog()], ['timer', 'Tareas programadas', () => go('recetas')], ['map', 'Partitura', () => go('mapa')], ['clock', 'Historial', () => go('historial')]] as const).map(([ic, l, run]) =>
            <button key={l} className="aj-mr" onClick={() => { cerrarAjustes(); run(); }}><span className="aj-mi"><Icon n={ic} size={16} /></span>{l}<Icon n="right" size={15} /></button>)}</div>}
          {GRUPOS.map(([g, l]) => {
            const f = filtrarAjustes(l, q) || l;
            if (!f.length) return null;
            return <div key={g || 'mas'}>{g && <div className="aj-mg">{g}</div>}<div className="aj-ml">
              {f.map((x) => <button key={x.id} className="aj-mr" onClick={() => { setQ(''); abrirAjustes(x.id); }}>
                <span className="aj-mi"><Icon n={x.icon} size={16} /></span>{x.label}<Icon n="right" size={15} /></button>)}
            </div></div>;
          })}
        </>}
      </div>
    </div>
  );
}

// ---------- General ----------
const HOW: { id: SendHow; label: string; hint: string }[] = [
  { id: 'ahora', label: 'Al momento', hint: 'Lo lee al terminar el paso que está haciendo, sin parar' },
  { id: 'cola', label: 'Encolar', hint: 'Espera a que termine y se envía como mensaje nuevo' },
  { id: 'parar', label: 'Parar y enviar', hint: 'Interrumpe lo que hace y le manda esto' },
];
const HORAS: (string | null)[] = [null, '07:30', '08:30', '09:30'];

function General() {
  const prefs = usePrefs();
  const [parte, setParte] = useState<string | null | undefined>(undefined);
  useEffect(() => { api<{ parteHora: string | null }>('/api/recipes').then((d) => setParte(d.parteHora)).catch(() => {}); }, []);
  const how = HOW.find((h) => h.id === prefs.sendHow) || HOW[0];
  return <>
    <div className="limits">
      <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Tema</div><div className="lh">Oscuro, claro o como el sistema</div></div>
        <div className="seg">{([['dark', 'Oscuro'], ['light', 'Claro'], ['auto', 'Sistema']] as const).map(([v, l]) =>
          <button key={v} className={prefs.theme === v ? 'on' : ''} onClick={() => setPrefs({ theme: v })}>{l}</button>)}</div>
      </div>
      <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Al escribir mientras trabaja</div><div className="lh">{how.hint}</div></div>
        <div className="seg">{HOW.map((h) => <button key={h.id} className={prefs.sendHow === h.id ? 'on' : ''} onClick={() => setPrefs({ sendHow: h.id })}>{h.label}</button>)}</div>
      </div>
      <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Parte de la mañana</div><div className="lh">Qué terminó, qué te espera y qué proyectos tienen cambios sin commit</div></div>
        {parte !== undefined && <div className="seg">{HORAS.map((h) => <button key={h || 'no'} className={parte === h ? 'on' : ''}
          onClick={() => api<{ parteHora: string | null }>('/api/parte', { method: 'PATCH', body: { hora: h } }).then((d) => setParte(d.parteHora)).catch((e) => toast(e.message, 'err'))}>{h || 'No'}</button>)}</div>}
      </div>
    </div>
    <h2 className="aj-g">Este dispositivo</h2>
    <div className="limits">
      <PushRow />
      <div className="limit">
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Cerrar sesión aquí</div><div className="lh">Tendrás que volver a poner la contraseña en este dispositivo</div></div>
        <button className="btn" onClick={() => { location.href = '/logout'; }}><Icon n="logout" size={14} />Cerrar sesión</button>
      </div>
    </div>
  </>;
}

/** Avisos en este dispositivo (notificaciones push del navegador o del iPhone). */
function PushRow() {
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => { pushState().then(setPush).catch(() => setPush('unsupported')); }, []);
  if (!push) return null;
  const hint = push === 'unsupported' ? 'Este navegador no puede recibir avisos'
    : push === 'needs-install' ? 'En el iPhone: Compartir → Añadir a pantalla de inicio, y ábrela desde ahí'
    : push === 'denied' ? 'Bloqueados: permítelos en los ajustes del navegador'
    : 'Cuando una sesión te necesita o termina, aunque no tengas la app abierta';
  const on = push === 'on';
  const puede = push === 'on' || push === 'off';
  return <div className="limit">
    <div style={{ minWidth: 0, flex: 1 }}><div className="lb">Avisos en este dispositivo</div><div className="lh">{hint}</div></div>
    {puede && <button className={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label="Avisos en este dispositivo"
      onClick={() => (on ? disablePush() : enablePush()).then(() => { setPush(on ? 'off' : 'on'); toast(on ? 'Avisos desactivados' : 'Avisos activados', 'ok'); }).catch((e) => toast(e.message, 'err'))}><i /></button>}
  </div>;
}

function Avisos() {
  return <>
    <div className="limits"><PushRow /></div>
    <h2 className="aj-g">Qué te avisa</h2>
    <AvisosServidor />
    <div className="aj-nota">No llega nada de una sesión que tienes abierta a la vista.</div>
  </>;
}

// Para quien aún llegue por el enlace antiguo (#/servidor) o por el aviso de una conexión pendiente.
export const seccionDeRuta = (v: string): Seccion | null => (v === 'server' ? 'monitor' : null);
