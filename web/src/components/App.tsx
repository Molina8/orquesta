// Ventana principal: barra de título, barra lateral, chat y panel; en el iPhone, inicio y chat a pantalla completa.
import { StatusBar } from './StatusBar';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon, ProjIcon, glyphOf } from '../icons';
import { Marca } from '../marcas';
import { useProyectos, AGENT_LABEL, agentName, act, addOutbox, api, esDirectora, dismiss, getPrefs, getState, go, rutaPrevia, setPrefs, subscribe, toast, usePrefs, useRoute, useStore, type AgentId, type Project, type Session } from '../store';
import { LoginButton, agentIcon, useAgents } from './Agentes';
import { NuevoServidorDialog, ServidoresMenu, useNombreServidor } from './Servidores';
import { CambiarAgenteHost, EnlazarDirectoraHost } from './CambiarAgente';
import { Conectores } from './Conectores';
import { CHATS, MEDIA_RE, STATUS_TEXT, ago, colorBg, fileUrl, indicator, modeInfo, cuentaSesion, puntoEstado } from '../util';
import { Chat } from './Chat';
import { Composer } from './Composer';
import { Viewer, openViewer } from './Media';
import { Panel, usePanel } from './Panels';
import { PendingCard, pendingHeadline } from './Pending';
import { ProjectDialog, openProjectDialog } from './ProjectDialog';
import { ByStatus, ProjectMenu, SORT_LABEL, SessionMenu, Sidebar, SortMenu, Usage, sessionSubtitle, useGrouped } from './Sidebar';
import { SelCuenta } from './SelCuenta';
import { Brand, Dialogs, ask, MenuItem, Popover, SessionIcon, Status, useMenu, SessionGlyph } from './ui';
import { Historial } from './Historial';
import { Partitura } from './Partitura';
import { AjustesHost } from './Ajustes';
import { abrirAjustes } from '../ajustes-estado';
import { setBadge } from '../native';
import { SwipeRow, type SwipeAction } from './Swipe';
import { Parte, Recetas, loadRecipes, runRecipe, type Recipe } from './Recetas';
import { MOD, Palette, showPalette } from './Palette';
import { AtencionBatuta, BatutaDeSesion, BatutaFicha, BatutasInicio, BatutasLateral, BotonEncargos, ModoSwitch, RutinasPagina, useEstadoBatuta, useNombreBatuta } from './Batutas';
import { panelPara, rutaDeVuelta } from '../batutas-util';

const mq = matchMedia('(max-width: 820px)');
const useMobile = () => useSyncExternalStore((l) => { mq.addEventListener('change', l); return () => mq.removeEventListener('change', l); }, () => mq.matches);

export function App() {
  const ready = useStore((s) => s.ready);
  const route = useRoute();
  const mobile = useMobile();
  const sessions = useStore((s) => s.sessions);
  const current = route.view === 'session' ? sessions.find((s) => s.id === route.id) : undefined;

  // Suscripción: la sesión abierta y, en escritorio, la de la vista dividida.
  const prefs = usePrefs();
  const split = !mobile && current ? prefs.split.filter((id) => id !== current.id).map((id) => sessions.find((s) => s.id === id)).filter((s): s is Session => !!s).slice(0, 3) : [];
  const splitKey = split.map((s) => s.id).join(',');
  useEffect(() => { subscribe([current?.id, ...split.map((s) => s.id)].filter(Boolean) as string[]); }, [current?.id, splitKey]);
  // Marcar como vista al abrirla o al terminar mientras la miras.
  useEffect(() => {
    if (current && current.stoppedAt && (!current.seenAt || current.stoppedAt > current.seenAt) && document.visibilityState === 'visible') act(current.id, 'seen').catch(() => {});
  }, [current?.id, current?.stoppedAt]);
  const waiting = useStore((st) => st.sessions.filter((x) => x.pending.length || x.status === 'needs_you').length);
  useEffect(() => { document.title = (waiting ? `(${waiting}) ` : '') + (current ? `${current.name} · Orquesta` : 'Orquesta'); setBadge(waiting); }, [current?.name, waiting]);

  // El modo sigue a lo que abres: un trabajo o la ficha de una batuta, modo bot; una sesión normal, modo código.
  const modoDe = route.view === 'batuta' || route.view === 'rutinas' || current?.batutaId ? 'bot' : current ? 'codigo' : null;
  useEffect(() => { if (modoDe && (prefs.modo || 'codigo') !== modoDe) setPrefs({ modo: modoDe }); }, [modoDe]);
  // Enlaces antiguos a #/servidor: ahora es Ajustes › Monitor.
  useEffect(() => { if (route.view === 'server') { abrirAjustes('monitor'); history.replaceState(null, '', '#/'); dispatchEvent(new HashChangeEvent('hashchange')); } }, [route.view]);
  if (!ready) return <div className="splash"><span className="st starting" /></div>;
  return <>
    {mobile ? <MobileShell route={route} current={current} /> : <DesktopShell route={route} current={current} split={split} />}
    <Toasts />
    <Viewer />
    <AjustesHost mobile={mobile} />
    <ProjectDialog />
    <NuevoServidorDialog />
    <Dialogs />
    <CambiarAgenteHost />
    <EnlazarDirectoraHost />
    {!mobile && <Palette />}
  </>;
}

type ShellProps = { route: ReturnType<typeof useRoute>; current?: Session; split?: Session[] };

function DesktopShell({ route, current, split = [] }: ShellProps) {
  const prefs = usePrefs();
  const { panel, toggle, close } = usePanel();
  const [filePath, setFilePath] = useState<string | null>(null);
  const panelVisto = current ? panelPara(panel, current) : null;
  const showPanel = !!panelVisto;
  const onPath = usePathOpener(current, (p) => { setFilePath(p); setPrefs({ panel: 'archivos' }); });
  const cls = ['win', prefs.sidebar ? '' : 'no-side', showPanel ? 'with-panel' : '', showPanel && prefs.panelWide ? 'panel-wide' : '', panelVisto === 'encargos' ? 'panel-enc' : ''].join(' ');
  return (
    <div className={cls}>
      <TitleBar current={current} panel={panelVisto} toggle={toggle} />
      <Sidebar sel={current?.id} />
      <main className={'main' + (route.view === 'session' && current && split.length ? ` split n${split.length + 1}` : '')}>
        {route.view === 'session' && current && (split.length
          ? <><div className="pane"><SessionView s={current} onPath={onPath} /></div>
            {split.map((x) => <div key={x.id} className="pane"><PaneHead s={x} /><SessionView s={x} onPath={onPath} /></div>)}</>
          : <SessionView s={current} onPath={onPath} />)}
        {route.view === 'session' && !current && <Gone />}
        {route.view === 'new' && <NewSession projectId={route.projectId} />}
        {route.view === 'home' && (prefs.modo === 'bot' ? <BatutasInicio /> : <Welcome />)}
        {route.view === 'batuta' && <BatutaFicha id={route.id} />}
        {route.view === 'rutinas' && <RutinasPagina />}
        {route.view === 'history' && <Historial id={route.id} />}
        {route.view === 'map' && <Partitura />}
        {route.view === 'recipes' && <Recetas />}
        {route.view === 'connectors' && <Conectores />}
      </main>
      {showPanel && current && <Panel s={current} kind={panelVisto!} filePath={filePath} onClose={close} />}
      <StatusBar />
    </div>
  );
}

function TitleBar({ current, panel, toggle }: { current?: Session; panel: string | null; toggle: (k: any) => void }) {
  const prefs = usePrefs();
  const machine = useNombreServidor(useStore((s) => s.machine));
  const connected = useStore((s) => s.connected);
  const project = useStore((s) => s.projects.find((p) => p.id === current?.projectId));
  const batuta = useNombreBatuta(current?.batutaId);
  const menu = useMenu(), sess = useMenu(), splitMenu = useMenu();
  const others = useStore((s) => s.sessions).filter((x) => x.id !== current?.id);
  const [files, setFiles] = useState<number | null>(null);
  useEffect(() => {
    if (!current) return;
    const load = () => api(`/api/git?session=${current.id}`).then((r) => setFiles(r.repo ? r.files.length : null)).catch(() => setFiles(null));
    load(); const t = setInterval(load, 10000); return () => clearInterval(t);
  }, [current?.id, current?.status]);
  return (
    <div className="titlebar">
      <div className="tb-left">
        <button className="tb-btn" onClick={() => setPrefs({ sidebar: !prefs.sidebar })} aria-label="Barra lateral"><Icon n="sidebar" /></button>
        <button className="tb-btn box machine" onClick={menu.open} title="Cambiar de servidor"><span className={'dot-online' + (connected ? '' : ' off')} />{machine}<Icon n="updown" size={12} /></button>
        <ModoSwitch />
        <button className="tb-btn" onClick={showPalette} title={`Buscar y órdenes (${MOD}K)`}><Icon n="search" /></button>
      </div>
      <div className="tb-title">
        {current && <>
          {current.batutaId ? <BatutaDeSesion s={current} /> : <SessionIcon s={current} size="sm" />}
          <button className="name" onClick={sess.open} style={{ fontWeight: 500 }}>{current.name}</button>
          {batuta && current.rutina && <span className="t3" style={{ fontWeight: 400, whiteSpace: 'nowrap' }}>· rutina de {batuta}</span>}
          {current.batutaId && <button className="tb-btn" onClick={() => go(`b/${current.batutaId}`)} title="Rutinas, cuaderno y ajustes de la batuta" aria-label="Ficha de la batuta"><Icon n="settings" size={15} /></button>}
          {project && !current.batutaId && <span className="t3" style={{ fontWeight: 400, whiteSpace: 'nowrap' }}>· {project.name}</span>}
          <span className="quien" title="Agente y cuenta con los que trabaja esta sesión">{cuentaSesion(current).nombre}<i>·</i>{cuentaSesion(current).cuenta}</span>
        </>}
      </div>
      <div className="tb-right">
        {current && <>
          {current.batutaId && !current.rutina && <BotonEncargos s={current} on={panel === 'encargos'} onClick={() => toggle('encargos')} />}
          <button className={'tb-btn' + (prefs.split.length ? ' on' : '')} onClick={splitMenu.open} title="Ver varias sesiones a la vez"><Icon n="split" /></button>
          <button className={'tb-btn' + (panel === 'terminal' ? ' on' : '')} onClick={() => toggle('terminal')} title="Terminal"><Icon n="terminal" /></button>
          <button className={'tb-btn' + (panel === 'cambios' ? ' on' : '')} onClick={() => toggle('cambios')} title="Cambios"><Icon n="branch" />{files ? <span className="count">{files}</span> : null}</button>
          <button className={'tb-btn' + (panel === 'archivos' ? ' on' : '')} onClick={() => toggle('archivos')} title="Archivos"><Icon n="folder" /></button>
          <button className={'tb-btn' + (panel === 'web' ? ' on' : '')} onClick={() => toggle('web')} title="Vista previa web"><Icon n="globe" /></button>
        </>}
        <button className="tb-btn" onClick={() => abrirAjustes('general')} title={`Ajustes (${MOD},)`} aria-label="Ajustes"><Icon n="settings" /></button>
      </div>
      {menu.anchor && <Popover anchor={menu.anchor} onClose={menu.close}><AppMenu close={menu.close} /></Popover>}
      {sess.anchor && current && <SessionMenu s={current} anchor={sess.anchor} onClose={sess.close} />}
      {splitMenu.anchor && <Popover anchor={splitMenu.anchor} onClose={splitMenu.close} align="right">
        {prefs.split.length < 3 && <>
          <div className="mh">{prefs.split.length ? 'Añadir otra al lado' : 'Abrir al lado'}</div>
          {others.filter((x) => !prefs.split.includes(x.id)).length ? others.filter((x) => !prefs.split.includes(x.id)).map((x) => <MenuItem key={x.id} label={x.name} hint={x.cwd.replace(/^\/home\/[^/]+/, '~')} onClick={() => { splitMenu.close(); setPrefs({ split: [...prefs.split, x.id] }); }} />)
            : <div className="mh">No hay otras sesiones</div>}
        </>}
        {prefs.split.length > 0 && <>{prefs.split.length < 3 && <div className="sep" />}<MenuItem icon="x" label="Cerrar la vista dividida" onClick={() => { splitMenu.close(); setPrefs({ split: [] }); }} /></>}
      </Popover>}
    </div>
  );
}

function AppMenu({ close }: { close: () => void }) {
  return <ServidoresMenu close={close} />;
}

/** Cabecera de la segunda sesión en la vista dividida. */
function PaneHead({ s }: { s: Session }) {
  const items = useStore((st) => st.items[s.id]);
  const ind = s.status === 'ended' ? '' : indicator(s, items);
  return (
    <div className="pane-head">
      <SessionIcon s={s} size="sm" />
      <button className="name" onClick={() => go(`s/${s.id}`)} title="Abrir a pantalla completa">{s.name}</button>
      <Status ind={ind} />
      <span style={{ flex: 1 }} />
      <button className="tb-btn" title="Pasarla al panel principal" onClick={() => { const cur = location.hash.match(/#\/s\/([\w-]+)/)?.[1]; const sp = getPrefs().split; setPrefs({ split: cur ? sp.map((x) => (x === s.id ? cur : x)) : sp.filter((x) => x !== s.id) }); go(`s/${s.id}`); }}><Icon n="refresh" size={14} /></button>
      <button className="tb-btn" title="Quitar de la vista dividida" onClick={() => setPrefs({ split: getPrefs().split.filter((x) => x !== s.id) })}><Icon n="x" size={14} /></button>
    </div>
  );
}

function SessionView({ s, onPath }: { s: Session; onPath: (p: string) => void }) {
  const batuta = useNombreBatuta(s.batutaId);
  return <>
    <Chat s={s} onPath={onPath} />
    {s.status === 'ended' && <div className="ended-bar"><Icon n="stop" size={14} />{agentName(s)} está cerrado en esta sesión. Si escribes, se reanuda.<button className="btn" onClick={() => act(s.id, 'resume')}>Reanudar</button></div>}
    {s.batutaId && !s.rutina && <AtencionBatuta s={s} />}
    <Composer s={s} autoFocus placeholder={batuta ? `Escribe a ${batuta}` : undefined} />
  </>;
}

function Gone() {
  return <div className="splash"><div className="box"><h2>Esa sesión ya no está</h2><div className="t2" style={{ fontSize: 13 }}>Puede que la hayas archivado.</div>
    <div className="btns"><button className="btn" onClick={() => go('')}>Volver</button></div></div></div>;
}

function Welcome() {
  const sessions = useStore((s) => s.sessions);
  const projects = useProyectos();
  const needs = sessions.filter((s) => s.pending.length);
  return (
    <div className="splash"><div className="box">
      <Brand />
      <div className="t2" style={{ fontSize: 13, textAlign: 'center' }}>{sessions.filter((s) => s.status === 'working').length} trabajando · {needs.length} te necesitan · {projects.length === 1 ? "1 proyecto" : `${projects.length} proyectos`}</div>
      {needs.map((s) => <button key={s.id} className="pick" style={{ marginTop: 8, borderColor: 'var(--att-border)' }} onClick={() => go(`s/${s.id}`)}><Status ind="needs" />{s.name}<span className="t2">{ago(s.pending[0]?.at)}</span></button>)}
      <div className="btns" style={{ marginTop: 16, flexWrap: 'nowrap', justifyContent: 'center' }}>
        <button className="btn go" onClick={() => go('nueva')}><Icon n="plus" size={14} />Nueva sesión</button>
        <button className="btn" onClick={() => go(`nueva/${CHATS}`)} title="Sin proyecto, para preguntar o probar algo"><Icon n="message" size={14} />Chat suelto</button>
        <button className="btn" onClick={() => openProjectDialog()}>Nuevo proyecto</button>
        <button className="btn" onClick={() => go('recetas')}><Icon n="timer" size={14} />Tareas programadas</button>
      </div>
      <div style={{ width: 'min(560px, 90vw)', marginTop: 22 }}><Parte /></div>
    </div></div>
  );
}

// ---------- nueva sesión ----------
function NewSession({ projectId }: { projectId?: string }) {
  const projects = useProyectos();
  const [pid, setPid] = useState(projectId || projects[0]?.id || CHATS);
  const suelto = pid === CHATS; // sin proyecto: en su propia carpeta
  const [name, setName] = useState('');
  const [model, setModel] = useState<string | null>(localStorage.getItem('orq-modelo'));
  const [effort, setEffort] = useState<string | null>(localStorage.getItem('orq-razonamiento'));
  const [mode, setMode] = useState<string | null>(localStorage.getItem('orq-modo') || 'auto');
  const [busy, setBusy] = useState(false);
  // Rama propia con pull request por defecto: nada llega a la rama principal sin que lo valides. Sin git, trabaja en la carpeta.
  const [branch, setBranch] = useState(true);
  const pick = useMenu(), agentMenu = useMenu();
  // Agente, cuenta (tu suscripción o una clave de API) y modelo; se recuerda lo último que elegiste.
  const agents = useAgents();
  const [agent, setAgentRaw] = useState<AgentId>((localStorage.getItem('orq-agente') as AgentId) || 'claude');
  const [provider, setProviderRaw] = useState<string>(localStorage.getItem(`orq-cuenta-${agent}`) || '');
  const [agentModel, setAgentModel] = useState<string>(localStorage.getItem(`orq-modelo-${agent}-${provider}`) || '');
  const setAgent = (a: AgentId) => { setAgentRaw(a); localStorage.setItem('orq-agente', a); const pr = localStorage.getItem(`orq-cuenta-${a}`) || ''; setProviderRaw(pr); setAgentModel(localStorage.getItem(`orq-modelo-${a}-${pr}`) || ''); };
  const setProvider = (pr: string) => { setProviderRaw(pr); localStorage.setItem(`orq-cuenta-${agent}`, pr); setAgentModel(localStorage.getItem(`orq-modelo-${agent}-${pr}`) || ''); };
  const adef = agents?.agents.find((a) => a.id === agent);
  const accounts = [...(adef?.ownLogin ? [{ id: '', label: agent === 'claude' ? 'Tu suscripción' : agent === 'opencode' ? 'Modelos de OpenCode' : 'Su propio inicio de sesión', ok: true }] : []),
    ...(adef?.providers || []).map((id) => { const pv = agents?.providers.find((x) => x.id === id); return { id, label: pv?.label || id, ok: !!pv?.set }; })];
  // Sin cuenta válida elegida (p. ej. OpenCode sin suscripción), la primera clave que tengas.
  useEffect(() => { if (!agents || !adef) return; if (!accounts.some((a) => a.id === provider && a.ok)) { const first = accounts.find((a) => a.ok); if (first && first.id !== provider) setProvider(first.id); } }, [agents, agent]);
  const custom = agent !== 'claude' || !!provider; // el modelo lo escribe el usuario (o lo elige luego en el chat)
  const suggestions = provider ? agents?.providers.find((x) => x.id === provider)?.models || [] : agent !== 'claude' ? (adef?.models || []).map((m) => m.id) : [];
  useEffect(() => { if (projectId) setPid(projectId); }, [projectId]);
  const p = projects.find((x) => x.id === pid);
  const start = async (prompt: string, attachments: string[], urls: string[] = []) => {
    if (!p && !suelto) { openProjectDialog(); return; }
    setBusy(true);
    try {
      const s = await api('/api/sessions', { body: { projectId: suelto ? CHATS : p!.id, name: name || undefined, prompt, attachments, branch: branch && !suelto ? 'auto' : undefined,
        agent, provider: provider || undefined,
        model: (custom ? agentModel.trim() : model) || undefined, effort: custom ? undefined : effort || undefined, mode: mode || undefined } });
      if (custom && agentModel.trim()) localStorage.setItem(`orq-modelo-${agent}-${provider}`, agentModel.trim());
      // El primer mensaje se ve en el chat desde ya, aunque el agente aún esté arrancando.
      if ((prompt.trim() || urls.length) && s.status !== 'queued') addOutbox({ key: String(Date.now()), sessionId: s.id, text: prompt.trim(), images: urls, at: Date.now(), queued: false });
      go(`s/${s.id}`);
    } catch (e: any) { toast(e.message, 'err'); setBusy(false); }
  };
  return <>
    <div className="splash"><div className="box">
      <SessionIcon s={{ agent }} size="big" />
      <h2>{AGENT_LABEL[agent]}</h2>
      <div className="t2" style={{ fontSize: 12.5 }}>{suelto ? 'En una carpeta propia; luego puedes convertirlo en proyecto' : p ? p.path.replace(/^\/home\/[^/]+/, '~') : 'Elige dónde va a trabajar'}</div>
      <button className="pick" style={{ marginTop: 14 }} onClick={pick.open}>
        {suelto ? <><ProjIcon icon="message" color="gray" />Chat suelto, sin proyecto</> : p ? <><ProjIcon icon={p.icon} color={p.color} />{p.name}</> : 'Elegir proyecto'}<span className="t2"><Icon n="updown" size={13} /></span>
      </button>
      <button className="pick" style={{ marginTop: 8 }} onClick={agentMenu.open} title="Qué agente hace el trabajo">
        <Marca id={agent} size={15} />{AGENT_LABEL[agent]}<span className="t2"><Icon n="updown" size={13} /></span>
      </button>
      {accounts.length > 1 && <SelCuenta cuentas={accounts} value={provider} onChange={setProvider} style={{ marginTop: 8 }} />}
      {custom && <><input className="field" style={{ marginTop: 8 }} list="orq-modelos" value={agentModel} onChange={(e) => setAgentModel(e.target.value)}
        placeholder={suggestions.length ? `Modelo (p. ej. ${suggestions[0]})` : 'Modelo (opcional: si no, el que tenga el agente; se puede cambiar en el chat)'} />
        <datalist id="orq-modelos">{suggestions.map((m) => <option key={m} value={m} />)}</datalist></>}
      {adef && !adef.installed && <div className="t2" style={{ fontSize: 12.5, marginTop: 8, textAlign: 'center' }}>{adef.label} no está instalado en el servidor. Mira Servidor → Agentes y proveedores.</div>}
      {adef?.installed && adef.canLogin && adef.loggedIn === false && !provider && <div className="login-need">
        <Icon n="alert" size={15} /><span>{adef.label} no tiene la sesión iniciada en el servidor.</span><LoginButton agent={adef} primary />
      </div>}
      {!accounts.some((a) => a.ok) && adef?.installed && <div className="t2" style={{ fontSize: 12.5, marginTop: 8, textAlign: 'center' }}>Para usar {adef.label} añade una clave de API en Servidor → Agentes y proveedores.</div>}
      <input className="field" style={{ marginTop: 8 }} placeholder="Título (opcional: si no, sale de tu primer mensaje)" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="t3" style={{ fontSize: 12, marginTop: 6, textAlign: 'center' }}>Si el encargo crece y se puede dividir, {AGENT_LABEL[agent]} lo repartirá entre varias sesiones a la vez. Pídeselo o dile que lo haga solo.</div>
      {!suelto && <button className="opt-row" role="switch" aria-checked={branch} onClick={() => setBranch(!branch)}>
        <Icon n="branch" size={14} /><span><b>Rama propia y pull request</b><small>Trabaja en una copia aparte, en su propia rama, y te abre una pull request para que la revises antes de llevarla a la principal. Si la carpeta no usa git, trabaja directamente en ella.</small></span>
        <span className={'switch' + (branch ? ' on' : '')}><i /></span>
      </button>}
      {!suelto && <RecipeChips projectId={p?.id} />}
      {busy && <div className="checks"><div className="cur"><span className="st working" style={{ width: 14, height: 14 }} />Arrancando {AGENT_LABEL[agent]}</div></div>}
    </div></div>
    <Composer onSend={start} model={model} effort={effort} mode={mode} autoFocus placeholder="¿Qué hacemos?"
      setEffort={custom ? undefined : (e) => { setEffort(e); localStorage.setItem('orq-razonamiento', e); }}
      setModel={custom ? undefined : (m) => { setModel(m); localStorage.setItem('orq-modelo', m); }}
      setMode={(m) => { setMode(m); localStorage.setItem('orq-modo', m); }} />
    {agentMenu.anchor && <Popover anchor={agentMenu.anchor} onClose={agentMenu.close}>
      <div className="mh">Agente</div>
      {(agents?.agents || []).map((a) => <MenuItem key={a.id} label={<span style={{ display: 'flex', gap: 9, alignItems: 'center' }}><Marca id={a.id} size={16} />{a.label}</span>} on={a.id === agent}
        hint={!a.installed ? 'No instalado en el servidor' : a.id === 'claude' ? 'Tu suscripción de Claude u OpenRouter' : a.id === 'antigravity' ? 'Google: Gemini y más, con tu cuenta' : a.id === 'codex' ? 'OpenAI: con tu cuenta de ChatGPT o clave de API' : 'Anthropic (Claude), Grok (xAI), OpenRouter u OpenAI con tu clave'}
        onClick={() => { agentMenu.close(); setAgent(a.id); }} />)}
    </Popover>}
    {pick.anchor && <Popover anchor={pick.anchor} onClose={pick.close}>
      <MenuItem label={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><ProjIcon icon="message" color="gray" />Chat suelto, sin proyecto</span>} on={suelto} onClick={() => { setPid(CHATS); pick.close(); }} />
      <div className="sep" />
      {projects.map((x) => <MenuItem key={x.id} label={<span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><ProjIcon icon={x.icon} color={x.color} />{x.name}</span>} on={x.id === pid} onClick={() => { setPid(x.id); pick.close(); }} />)}
      <div className="sep" />
      <MenuItem icon="plus" label="Nuevo proyecto" onClick={() => { pick.close(); openProjectDialog(undefined, (np) => setPid(np.id)); }} />
    </Popover>}
  </>;
}

/** Recetas a mano al crear una sesión: un toque y se lanza en el proyecto elegido. */
function RecipeChips({ projectId }: { projectId?: string }) {
  const [list, setList] = useState<Recipe[]>([]);
  useEffect(() => { loadRecipes().then((d) => setList(d.recipes)).catch(() => {}); }, []);
  if (!list.length) return null;
  return <div className="rchips">{list.slice(0, 8).map((r) => <button key={r.id} className="rchip" title={r.prompt} onClick={() => runRecipe(r, r.project_id ? undefined : projectId)}><Icon n={glyphOf(r.icon)} size={13} />{r.name}</button>)}</div>;
}

// ---------- iPhone ----------
function MobileShell({ route, current }: ShellProps) {
  const { panel, toggle, close } = usePanel();
  const [filePath, setFilePath] = useState<string | null>(null);
  const onPath = usePathOpener(current, (p) => { setFilePath(p); setPrefs({ panel: 'archivos' }); });
  if (route.view === 'new') return <div className="win"><MobileHead title="Nueva sesión" /><main className="main"><NewSession projectId={route.projectId} /></main></div>;
  if (route.view === 'session' && current) return (
    <div className="win">
      <MobileChatHead s={current} toggle={toggle} />
      <main className="main"><SessionView s={current} onPath={onPath} /></main>
      {panelPara(panel, current) && <Panel s={current} kind={panel!} filePath={filePath} onClose={close} />}
    </div>
  );
  if (route.view === 'session') return <div className="win"><MobileHead title="" /><main className="main"><Gone /></main></div>;
  if (route.view === 'batuta') return <div className="win"><MobileHead title={route.id === 'nueva' ? 'Nueva batuta' : 'Ficha'} /><main className="main"><BatutaFicha id={route.id} /></main></div>;
  if (route.view === 'rutinas') return <div className="win"><MobileHead title="Rutinas" /><main className="main"><RutinasPagina /></main></div>;
  if (getPrefs().modo === 'bot') return <div className="m-home"><MobileTop bots /><main className="m-bots"><BatutasLateral /></main></div>;
  if (route.view === 'connectors') return <div className="win"><MobileHead title="Conectores" /><main className="main"><Conectores /></main></div>;
  if (route.view === 'recipes') return <div className="win"><MobileHead title="Tareas programadas" /><main className="main"><Recetas /></main></div>;
  if (route.view === 'map') return <div className="win"><MobileHead title="Partitura" /><main className="main"><Partitura /></main></div>;
  if (route.view === 'history') return <div className="win">{!route.id && <MobileHead title="Historial" />}<main className="main"><Historial id={route.id} /></main></div>;
  return <MobileHome />;
}

function MobileHead({ title }: { title: string }) {
  return <div className="m-chathead"><button className="round" style={{ background: 'none' }} onClick={() => go('')} aria-label="Volver"><Icon n="left" size={22} /></button>
    <div className="ct"><b>{title}</b></div><span /></div>;
}

function MobileChatHead({ s, toggle }: { s: Session; toggle: (k: any) => void }) {
  const items = useStore((st) => st.items[s.id]);
  const project = useStore((st) => st.projects.find((p) => p.id === s.projectId));
  const more = useMenu(), sess = useMenu();
  const ind = s.status === 'ended' ? 'ended' : indicator(s, items);
  const chatBatuta = !!s.batutaId && !s.rutina;
  // El chat de un bot descansa mientras una rutina o un encargo suyo te espera: la cabecera lo dice.
  const esperaBot = useEstadoBatuta(chatBatuta ? s.batutaId! : '').estado === 'necesita' && ind !== 'working';
  const punto = esperaBot ? 'pregunta' : puntoEstado(ind); // los mismos colores que en las listas
  return (
    <div className={'m-chathead' + (chatBatuta ? ' con-enc' : '')}>
      <button className="round" style={{ background: 'none' }} onClick={() => go(rutaDeVuelta(s, getState().sessions, rutaPrevia()))} aria-label="Volver"><Icon n="left" size={22} /></button>
      <button className="ct" onClick={sess.open}><b>{s.name}</b><span>{punto ? <i className={'pt ' + punto} /> : <span className="dotc" />}{esperaBot ? STATUS_TEXT.needs : ind === 'ended' ? 'Cerrada' : STATUS_TEXT[ind]}{project ? ` · ${project.name}` : ''}</span></button>
      {chatBatuta && <BotonEncargos s={s} className="round" onClick={() => toggle('encargos')} />}
      <button className="round" onClick={more.open} aria-label="Más"><Icon n="more" /></button>
      {more.anchor && <Popover anchor={more.anchor} onClose={more.close} align="right">
        <MenuItem icon="terminal" label="Terminal" onClick={() => { more.close(); toggle('terminal'); }} />
        <MenuItem icon="branch" label="Cambios" onClick={() => { more.close(); toggle('cambios'); }} />
        <MenuItem icon="folder" label="Archivos" onClick={() => { more.close(); toggle('archivos'); }} />
        <MenuItem icon="globe" label="Vista previa web" onClick={() => { more.close(); toggle('web'); }} />
        <div className="sep" />
        <div className="mh">Permisos: {modeInfo(s.mode).label}{s.statusline?.model ? ` · ${s.statusline.model}` : ''}</div>
      </Popover>}
      {sess.anchor && <SessionMenu s={s} anchor={sess.anchor} onClose={sess.close} align="right" />}
    </div>
  );
}

/** Cabecera fija del inicio móvil: la misma en modo código y en modo bot, para que cambiar de modo no dé saltos.
 *  Solo cambian las cuentas: sesiones sueltas en código, trabajos de las batutas en bot. */
function MobileTop({ bots = false }: { bots?: boolean }) {
  const machine = useStore((s) => s.machine);
  const todas = useStore((s) => s.sessions);
  const menu = useMenu();
  const sessions = todas.filter((s) => (bots ? !!s.batutaId : !s.batutaId));
  const needs = sessions.filter((s) => s.pending.length).length;
  const working = sessions.filter((s) => s.status === 'working').length;
  return <div className="m-fija">
    <div className="m-head"><h1 aria-label="Orquesta"><Brand row /></h1>
      <div style={{ display: 'flex', gap: 10 }}><ModoSwitch /><button className="round" onClick={() => abrirAjustes('lista')} aria-label="Ajustes"><Icon n="settings" /></button></div></div>
    <div className="m-sub"><button className="m-maq" onClick={menu.open} aria-label="Cambiar de servidor">{machine}<Icon n="updown" size={11} /></button> · {working} trabajando{needs ? ` · ${needs} te necesitan` : ''}</div>
    {menu.anchor && <Popover anchor={menu.anchor} onClose={menu.close} align="right"><AppMenu close={menu.close} /></Popover>}
  </div>;
}

function MobileHome() {
  const items = useStore((s) => s.items);
  const { projects, roots, kids, sessions } = useGrouped();
  const sortMenu = useMenu();
  const prefs = usePrefs();
  const needs = sessions.filter((s) => s.pending.length);
  const row = (s: Session, kid = false, conProyecto = false) => {
    const proj = conProyecto ? projects.find((p) => p.id === s.projectId) : undefined;
    const ind = s.status === 'ended' ? '' : indicator(s, items[s.id]);
    const actions: SwipeAction[] = [
      ...(s.status === 'working' ? [{ label: 'Parar', icon: 'stop', tone: 'warn' as const, run: () => act(s.id, 'stop') }] : []),
      { label: s.pinned ? 'Soltar' : 'Fijar', icon: 'pin', run: () => act(s.id, 'pin', { pinned: !s.pinned }) },
      { label: 'Archivar', icon: 'archive', tone: 'danger', run: () => ask({ title: `¿Archivar «${s.name}»?`, text: 'La encontrarás en Historial y podrás recuperarla.', ok: 'Archivar' }).then((y) => { if (y) act(s.id, 'archive'); }) },
    ];
    return (
      <SwipeRow key={s.id} actions={actions}>
        <button className={'m-row' + (kid ? ' kid' : '')} onClick={() => go(`s/${s.id}`)}>
          <SessionGlyph s={s} ind={ind} />
          <div style={{ minWidth: 0 }}><div className="rt">{s.pinned && <Icon n="pin" size={11} className="pin" />}{esDirectora(s, sessions) && <Icon n="batuta" size={13} className="dir-i" />}{s.origin === 'externo' && <span title="La empezó tu agente personal"><Icon n="bot" size={12} className="dir-i" /></span>}{s.name}</div><div className="rs">{proj && <span className="rp"><ProjIcon icon={proj.icon} color={proj.color} size={14} />{proj.name} · </span>}{sessionSubtitle(s, ind)}</div></div>
          <div className="when">{ago(s.lastActivity)}</div>
        </button>
      </SwipeRow>
    );
  };
  return (
    <div className="m-home">
      <MobileTop />
      <div className="m-scroll">
        <div style={{ margin: '4px 16px 6px' }}><Parte compact /></div>
        {needs.length > 0 && <>
          <div className="m-sec" style={{ color: 'var(--att)' }}><span className="st needs" style={{ width: 10 }} />Te necesitan</div>
          {needs.map((s) => <NeedsCard key={s.id} s={s} />)}
        </>}
        <div className="m-tabs">
          <div className="seg" role="tablist">
            <button className={prefs.sideTab !== 'estado' ? 'on' : ''} onClick={() => setPrefs({ sideTab: 'proyectos' })}>Proyectos</button>
            <button className={prefs.sideTab === 'estado' ? 'on' : ''} onClick={() => setPrefs({ sideTab: 'estado' })}>Estado</button>
          </div>
          {prefs.sideTab !== 'estado' && <button className="sort" onClick={sortMenu.open}><Icon n="sort" size={14} />{SORT_LABEL[prefs.sort as keyof typeof SORT_LABEL] || 'Reciente'}</button>}
        </div>
        {prefs.sideTab === 'estado' && <div className="m-estado"><ByStatus sessions={sessions} items={items} row={(x) => row(x, false, true)} /></div>}
        {prefs.sideTab !== 'estado' && projects.map((p) => {
          const list = roots(p.id);
          const plegado = !!p.collapsed && list.length > 0;
          const plegar = () => api(`/api/projects/${p.id}`, { method: 'PATCH', body: { collapsed: !p.collapsed } });
          return (
            <div key={p.id} className={'m-pg' + (plegado ? ' collapsed' : '')}>
              <div className="m-sec">
                <button className="m-sec-b" onClick={list.length ? plegar : () => go(`nueva/${p.id}`)} aria-expanded={list.length ? !plegado : undefined}>
                  <Icon n="right" size={14} className="chev-p" /><ProjIcon icon={p.icon} color={p.color} /><span>{p.name}</span>
                  {list.length > 0 && <small>{list.length}</small>}
                </button>
                <MasProyecto p={p} />
                <button style={{ color: 'var(--t2)', display: 'flex', padding: 6 }} onClick={() => go(`nueva/${p.id}`)} aria-label={`Nueva sesión en ${p.name}`}><Icon n="plus" /></button></div>
              {!plegado && <div className="m-list">{list.map((s) => {
                const ks = kids(s.id);
                return <div key={s.id}>{row(s)}{ks.length > 0 && <div className="m-kids">{ks.map((k) => row(k, true))}</div>}</div>;
              })}
                {!list.length && <div className="t3" style={{ fontSize: 13, padding: '4px 10px 8px' }}>Sin sesiones</div>}</div>}
            </div>
          );
        })}
        {!projects.length && <div className="empty-side" style={{ padding: 18 }}>Aún no hay proyectos.<div className="btns"><button className="btn go" onClick={() => openProjectDialog()}>Añadir proyecto</button></div></div>}
      </div>
      <div className="m-dock"><Usage onClick={() => abrirAjustes('monitor')} /></div>
      <button className="fab" onClick={() => go('nueva')} aria-label="Nueva sesión"><Icon n="plus" /></button>
      {sortMenu.anchor && <SortMenu anchor={sortMenu.anchor} onClose={sortMenu.close} align="right" />}
    </div>
  );
}

function MasProyecto({ p }: { p: Project }) {
  const m = useMenu();
  return <>
    <button style={{ color: 'var(--t2)', display: 'flex', padding: 6 }} onClick={m.open} aria-label={`Acciones de ${p.name}`}><Icon n="more" /></button>
    {m.anchor && <ProjectMenu p={p} anchor={m.anchor} onClose={m.close} align="right" />}
  </>;
}

function NeedsCard({ s }: { s: Session }) {
  const p = s.pending[0];
  const [sheet, setSheet] = useState(false);
  return <>
    <div className="needs-card">
      <div className="nh"><SessionIcon s={s} size="sm" />{s.name}<span className="t3">· {ago(p.at)}</span></div>
      <div className="nq">{p.kind === 'permission' ? <>Quiere <b>{pendingHeadline(p).replace(/^./, (c: string) => c.toLowerCase())}</b></> : pendingHeadline(p)}</div>
      <div className="btns">
        {p.kind === 'permission' && <button className="btn go" onClick={() => act(s.id, 'decide', { reqId: p.reqId, behavior: 'allow' })}>Permitir</button>}
        <button className={'btn' + (p.kind !== 'permission' ? ' go' : '')} onClick={() => setSheet(true)}>{p.kind === 'question' ? 'Responder' : p.kind === 'plan' ? 'Ver plan' : p.kind === 'secreto' ? 'Darlo' : 'Ver detalles'}</button>
        <button className="btn" onClick={() => go(`s/${s.id}`)}>Abrir</button>
      </div>
    </div>
    {sheet && <>
      <div className="sheet-scrim" onClick={() => setSheet(false)} />
      <div className="sheet"><div className="grab" /><PendingCard s={s} p={p} /></div>
    </>}
  </>;
}

function usePathOpener(current: Session | undefined, openFile: (p: string) => void) {
  return (p: string) => {
    const full = p.replace(/^~/, '/home/' + (current?.cwd.split('/')[2] || ''));
    if (MEDIA_RE.test(full)) { openViewer([fileUrl(full)], 0, [full]); return; }
    if (current && full.startsWith(current.cwd + '/')) openFile(full);
    else window.open(fileUrl(full), '_blank');
  };
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  if (!toasts.length) return null;
  return <div className="toast-box">{toasts.map((t) => (
    <button key={t.id} className={'toast' + (t.kind === 'err' ? ' err' : '')} onClick={() => { dismiss(t.id); if (t.sessionId) go(`s/${t.sessionId}`); }}>
      {t.kind === 'needs' ? <span className="st needs" /> : t.kind === 'ok' ? <span className="st done"><Icon n="check" /></span> : t.kind === 'err' ? <span className="st fail"><Icon n="x" /></span> : <span className="st"><Icon n="bell" size={14} /></span>}
      <span>{t.text}</span>
    </button>
  ))}</div>;
}
