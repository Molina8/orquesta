// Batutas (bots): el interruptor entre modo código y modo bot, la barra lateral con los muñecos y la ficha de cada batuta
// (sus trabajos, su cuaderno y sus ajustes). Cada trabajo es una sesión normal: se abre y se habla con ella como siempre.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Icon } from '../icons';
import { Marca } from '../marcas';
import { AGENT_LABEL, api, getPrefs, go, setPrefs, toast, usePrefs, useRoute, useStore, type AgentId, type Session } from '../store';
import { EFFORTS, ago, indicator } from '../util';
import { estadoBatuta, ordenTrabajos } from '../batutas-util';
import { munecoSvg, PALETAS, type Estado } from '../munecos';
import { useAgents } from './Agentes';
import { DAYS, DAY_ORDER, daysText, modelosVistos } from './Recetas';
import { sessionSubtitle } from './Sidebar';
import { ask } from './ui';

export type Nota = { id: string; texto: string; at: number };
export type Tarea = { id: string; batuta_id: string; nombre: string; encargo: string; days: string; time: string; enabled: number; last_run: number | null; last_session: string | null };
export type Skill = { nombre: string; descripcion: string; contenido: string };
export type Batuta = {
  id: string; nombre: string; rol: string; forma: string; color: string; instrucciones: string; proyectos: string[];
  agent: string | null; provider: string | null; model: string | null; effort: string | null;
  model_programado: string | null; effort_programado: string | null; mode: string;
  notas: Nota[]; tareas: Tarea[]; skills: Skill[];
};

// ---------- datos: se cargan al usarlos y se recargan cuando el servidor avisa ----------
let lista: Batuta[] | null = null;
const oyentes = new Set<() => void>();
export const cargarBatutas = () => api<{ batutas: Batuta[] }>('/api/batutas').then((r) => { lista = r.batutas; oyentes.forEach((l) => l()); }).catch(() => {});
addEventListener('orq-batutas', () => { cargarBatutas(); });
export function useBatutas() {
  useEffect(() => { if (lista === null) cargarBatutas(); }, []);
  return useSyncExternalStore((l) => { oyentes.add(l); return () => oyentes.delete(l); }, () => lista);
}

export function Muneco({ forma, color, estado = 'reposo', s = 48, aviso = 0 }: { forma: string; color: string; estado?: Estado; s?: number; aviso?: number }) {
  const html = useMemo(() => munecoSvg({ forma, color, estado, s, aviso }), [forma, color, estado, s, aviso]);
  return <span className="mu-w" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function useEstadoBatuta(id: string) {
  const sessions = useStore((s) => s.sessions);
  const items = useStore((s) => s.items);
  return useMemo(() => estadoBatuta(ordenTrabajos(sessions, id), items), [sessions, items, id]);
}

const ESTADO_TEXTO: Record<Estado, string> = { reposo: 'En reposo', trabaja: 'Trabajando', necesita: 'Te necesita', listo: 'Tiene trabajo listo para revisar', falla: 'Su último trabajo falló' };

// ---------- interruptor de modo: código (</>) o bots (robot) ----------
const RUTA = (m: string) => `orq-ruta-${m}`;
/** Cambia de modo y vuelve a donde estabas en ese modo. */
export function cambiarModo(m: 'codigo' | 'bot') {
  const antes = getPrefs().modo || 'codigo';
  if (antes === m) return;
  sessionStorage.setItem(RUTA(antes), location.hash);
  setPrefs({ modo: m });
  location.hash = sessionStorage.getItem(RUTA(m)) || '#/';
}

export function ModoSwitch() {
  const modo = usePrefs().modo || 'codigo';
  // Si una batuta te necesita mientras estás en modo código, el robot lleva el punto azul.
  const necesita = useStore((s) => s.sessions.some((x) => x.batutaId && (x.pending.length || x.status === 'needs_you')));
  return <div className="modo" role="tablist" aria-label="Modo">
    <button role="tab" aria-selected={modo === 'codigo'} className={modo === 'codigo' ? 'on' : ''} onClick={() => cambiarModo('codigo')} title="Modo código: proyectos y sesiones"><Icon n="codigo" size={20} /></button>
    <button role="tab" aria-selected={modo === 'bot'} className={modo === 'bot' ? 'on' : ''} onClick={() => cambiarModo('bot')} title={'Modo bot: tus batutas' + (necesita ? ' (alguna te necesita)' : '')}>
      <Icon n="bot" size={20} />{necesita && modo !== 'bot' && <i className="pt pregunta" />}
    </button>
  </div>;
}

// ---------- barra lateral en modo bot ----------
function Celda({ b, sel }: { b: Batuta; sel: boolean }) {
  const e = useEstadoBatuta(b.id);
  return <button className={'bt-cel' + (sel ? ' sel' : '')} onClick={() => go(`b/${b.id}`)} title={`${b.nombre}: ${ESTADO_TEXTO[e.estado].toLowerCase()}`}>
    <Muneco forma={b.forma} color={b.color} estado={e.estado} aviso={e.aviso} s={48} />
    <span className="bn">{b.nombre}</span>{b.rol && <span className="bt-rol">{b.rol}</span>}
  </button>;
}

function FilaTrabajo({ s, b, sel }: { s: Session; b: Batuta; sel: boolean }) {
  const items = useStore((st) => st.items[s.id]);
  const ind = s.status === 'ended' ? '' : indicator(s, items);
  const e = estadoBatuta([s], items ? { [s.id]: items } : {}).estado;
  return <div><button className={'row' + (sel ? ' sel' : '')} onClick={() => go(`s/${s.id}`)}>
    <span className="bt-mini"><Muneco forma={b.forma} color={b.color} estado={e} s={24} /></span>
    <div style={{ minWidth: 0 }}><div className="rt">{s.name}</div><div className="rs">{b.nombre} · {sessionSubtitle(s, ind)}</div></div>
    <span className="rtime">{ago(s.lastActivity)}</span>
  </button></div>;
}

export function BatutasLateral({ sel }: { sel?: string }) {
  const bs = useBatutas();
  const route = useRoute();
  const sessions = useStore((s) => s.sessions);
  const selB = route.view === 'batuta' ? route.id : sessions.find((s) => s.id === sel)?.batutaId;
  const porId = new Map((bs || []).map((b) => [b.id, b]));
  const trabajos = sessions.filter((s) => s.batutaId && porId.has(s.batutaId)).sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0)).slice(0, 30);
  return <div className="side-list">
    <div className="bt-grid">
      {(bs || []).map((b) => <Celda key={b.id} b={b} sel={selB === b.id} />)}
      <button className={'bt-cel' + (selB === 'nueva' ? ' sel' : '')} onClick={() => go('b/nueva')}><span className="bt-nueva"><Icon n="plus" size={18} /></span><span className="bn t2" style={{ fontWeight: 500 }}>Nueva</span></button>
    </div>
    {bs && !bs.length && <div className="empty-side">Una batuta es un asistente fijo: tiene nombre, sus proyectos, su modelo y su cuaderno, y trabaja cuando se lo encargas o a su hora.</div>}
    {trabajos.length > 0 && <><div className="bt-sec">Trabajos recientes</div>{trabajos.map((s) => <FilaTrabajo key={s.id} s={s} b={porId.get(s.batutaId!)!} sel={s.id === sel} />)}</>}
  </div>;
}

// ---------- ficha de una batuta ----------
export function BatutaFicha({ id }: { id: string }) {
  const bs = useBatutas();
  if (bs === null) return <div className="page" />;
  if (id === 'nueva') return <Ficha key="nueva" />;
  const b = bs.find((x) => x.id === id);
  if (!b) return <div className="page"><div className="page-in"><div className="t2">Esa batuta ya no existe.</div></div></div>;
  return <Ficha key={b.id} b={b} />;
}

/** Inicio del modo bot: la primera batuta o, si no hay, la de crear una. */
export function BatutasInicio() {
  const bs = useBatutas();
  if (bs === null) return <div className="page" />;
  return bs.length ? <Ficha key={bs[0].id} b={bs[0]} /> : <Ficha key="nueva" />;
}

type Pestana = 'trabajos' | 'cuaderno' | 'ajustes';
function Ficha({ b }: { b?: Batuta }) {
  const [tab, setTab] = useState<Pestana>(b ? 'trabajos' : 'ajustes');
  const e = useEstadoBatuta(b?.id || '');
  const projects = useStore((s) => s.projects);
  const sessions = useStore((s) => s.sessions);
  const trabajos = b ? ordenTrabajos(sessions, b.id) : [];
  const [draft, setDraft] = useState<Partial<Batuta>>(() => b || { nombre: '', rol: '', forma: 'timbal', color: 'ambar', instrucciones: '', proyectos: projects[0] ? [projects[0].id] : [], mode: 'acceptEdits' });
  const proyectosDe = (b?.proyectos || []).map((pid) => projects.find((p) => p.id === pid)?.name).filter(Boolean);
  return <div className="page"><div className="page-in">
    <div className="bt-cab">
      <Muneco forma={draft.forma || 'timbal'} color={draft.color || 'ambar'} estado={b ? e.estado : 'reposo'} aviso={e.aviso} s={92} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>{b ? b.nombre : draft.nombre || 'Nueva batuta'}{(b?.rol || (!b && draft.rol)) && <span className="bt-rol">{b ? b.rol : draft.rol}</span>}</h1>
        <div className="t2" style={{ fontSize: 13.5, marginTop: 6 }}>{b ? `${ESTADO_TEXTO[e.estado]}${proyectosDe.length ? ` · ${proyectosDe.join(', ')}` : ''}` : 'Dale un nombre, sus proyectos y cómo trabaja. Luego le encargas cosas o le pones tareas a su hora.'}</div>
      </div>
    </div>
    {b && <Encargo b={b} />}
    {b && <div className="cn-tabs" style={{ marginTop: 18 }}>
      <button className={tab === 'trabajos' ? 'on' : ''} onClick={() => setTab('trabajos')}><span>Trabajos</span>{trabajos.length > 0 && <small>{trabajos.length}</small>}</button>
      <button className={tab === 'cuaderno' ? 'on' : ''} onClick={() => setTab('cuaderno')}><span>Cuaderno</span>{b.notas.length > 0 && <small>{b.notas.length}</small>}</button>
      <button className={tab === 'ajustes' ? 'on' : ''} onClick={() => setTab('ajustes')}><span>Ajustes</span></button>
    </div>}
    {b && tab === 'trabajos' && <Trabajos b={b} trabajos={trabajos} />}
    {b && tab === 'cuaderno' && <Cuaderno b={b} />}
    {(!b || tab === 'ajustes') && <Ajustes b={b} draft={draft} setDraft={setDraft} />}
  </div></div>;
}

function Encargo({ b }: { b: Batuta }) {
  const [t, setT] = useState('');
  const [busy, setBusy] = useState(false);
  const enviar = async () => {
    if (!t.trim() || busy) return;
    setBusy(true);
    try { const s = await api<Session>(`/api/batutas/${b.id}/encargar`, { body: { encargo: t } }); setT(''); go(`s/${s.id}`); }
    catch (err: any) { toast(err.message, 'err'); }
    setBusy(false);
  };
  return <div className="bt-encargo">
    <textarea className="input" rows={2} value={t} onChange={(ev) => setT(ev.target.value)} placeholder={`¿Qué le encargas a ${b.nombre}?`}
      onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); enviar(); } }} />
    <button className="btn go" disabled={!t.trim() || busy} onClick={enviar}><Icon n="play" size={14} />Encargar</button>
  </div>;
}

function Trabajos({ b, trabajos }: { b: Batuta; trabajos: Session[] }) {
  const items = useStore((s) => s.items);
  if (!trabajos.length) return <div className="t2 bt-vacio">Aún no ha hecho ningún trabajo. Encárgale algo arriba o ponle una tarea programada en Ajustes.</div>;
  return <div className="cn-list" style={{ marginTop: 14 }}>{trabajos.map((s) => {
    const ind = s.status === 'ended' ? '' : indicator(s, items[s.id]);
    return <button key={s.id} className="cn-row bt-fila" onClick={() => go(`s/${s.id}`)}>
      <b>{s.name}</b><span className="cn-tag">{ago(s.lastActivity)}</span><small>{b.nombre} · {sessionSubtitle(s, ind)}</small>
    </button>;
  })}</div>;
}

function Cuaderno({ b }: { b: Batuta }) {
  const [t, setT] = useState('');
  const apuntar = () => { if (!t.trim()) return; api(`/api/batutas/${b.id}/notas`, { body: { texto: t } }).then(() => setT('')).catch((e) => toast(e.message, 'err')); };
  return <>
    <div className="t2" style={{ fontSize: 13, margin: '16px 0 10px' }}>Lo que {b.nombre} apunta para acordarse entre trabajos. Lo lee al empezar cada uno. Puedes añadir o borrar notas.</div>
    {b.notas.length > 0 && <div className="cn-list">{[...b.notas].reverse().map((n) => <div key={n.id} className="cn-row bt-nota">
      <span>{n.texto}</span><span className="cn-tag">{ago(n.at)}</span>
      <button className="tb-btn" title="Borrar la nota" aria-label="Borrar la nota" onClick={() => api(`/api/batutas/${b.id}/notas/${n.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'err'))}><Icon n="x" size={14} /></button>
    </div>)}</div>}
    <div className="bt-encargo" style={{ marginTop: 10 }}>
      <input className="input" value={t} onChange={(e) => setT(e.target.value)} placeholder="Añadir una nota (nada de datos personales ni claves)" onKeyDown={(e) => { if (e.key === 'Enter') apuntar(); }} />
      <button className="btn" disabled={!t.trim()} onClick={apuntar}>Apuntar</button>
    </div>
  </>;
}

// ---------- ajustes ----------
const FORMAS = ['timbal', 'corchea', 'piano', 'campana', 'triangulo'];
/** Lo que se edita en Ajustes (el cuaderno, las skills y las tareas se guardan aparte). */
const CAMPOS = ['nombre', 'rol', 'forma', 'color', 'instrucciones', 'proyectos', 'agent', 'provider', 'model', 'effort', 'model_programado', 'effort_programado', 'mode'] as const;
const PERMISOS = [{ id: 'default', label: 'Preguntar antes' }, { id: 'acceptEdits', label: 'Puede escribir' }, { id: 'auto', label: 'Trabaja sola' }];
const h2 = (t: string, n?: number) => <h2 className="sub-h bt-h2">{t}{n ? <span className="t3">{n}</span> : null}</h2>;
const Opcion = ({ lb, lh, children }: { lb: string; lh: string; children: React.ReactNode }) =>
  <div className="limit"><div style={{ flex: '1 1 0%', minWidth: 0 }}><div className="lb">{lb}</div><div className="lh">{lh}</div></div>{children}</div>;

function Ajustes({ b, draft, setDraft }: { b?: Batuta; draft: Partial<Batuta>; setDraft: (d: Partial<Batuta>) => void }) {
  const projects = useStore((s) => s.projects);
  const models = useStore((s) => s.models);
  const sessions = useStore((s) => s.sessions);
  const agents = useAgents();
  const set = (f: Partial<Batuta>) => setDraft({ ...draft, ...f });
  const agent = (draft.agent || 'claude') as AgentId;
  const adef = agents?.agents.find((a) => a.id === agent);
  const cuentas = [...(adef?.ownLogin ? [{ id: '', label: agent === 'claude' ? 'Tu suscripción' : agent === 'opencode' ? 'Modelos de OpenCode' : 'Su cuenta' }] : []),
    ...(adef?.providers || []).filter((id) => agents?.providers.find((x) => x.id === id)?.set).map((id) => ({ id, label: agents!.providers.find((x) => x.id === id)!.label }))];
  const modelos: { id: string; label: string }[] = draft.provider ? (agents?.providers.find((x) => x.id === draft.provider)?.models || []).map((m) => ({ id: m, label: m }))
    : agent === 'claude' ? models.map((m) => ({ id: m.alias, label: m.label })) : modelosVistos(agent, sessions, adef?.models);
  const esClaude = agent === 'claude' && !draft.provider;
  const cambios = !b || CAMPOS.some((k) => JSON.stringify(draft[k] ?? null) !== JSON.stringify(b[k] ?? null));
  const proyectos = draft.proyectos || [];
  const toggleProyecto = (pid: string) => set({ proyectos: proyectos.includes(pid) ? proyectos.filter((x) => x !== pid) : [...proyectos, pid] });
  const guardar = async () => {
    try {
      const datos = Object.fromEntries(CAMPOS.map((k) => [k, draft[k] ?? null]));
      const g = await api<Batuta>('/api/batutas', { body: { ...datos, id: b?.id } });
      await cargarBatutas();
      if (!b) go(`b/${g.id}`); else toast('Guardado', 'ok');
    } catch (e: any) { toast(e.message, 'err'); }
  };
  const borrar = async () => {
    if (!b || !await ask({ title: `¿Borrar a ${b.nombre}?`, text: 'Se borran su cuaderno, sus skills y sus tareas programadas. Sus trabajos pasados se quedan como sesiones normales.', ok: 'Borrar', danger: true })) return;
    api(`/api/batutas/${b.id}`, { method: 'DELETE' }).then(() => go('')).catch((e) => toast(e.message, 'err'));
  };
  const selModelo = (k: 'model' | 'model_programado', ke: 'effort' | 'effort_programado', vacio: string) => <div style={{ display: 'flex', gap: 8 }}>
    <select className="input" style={{ width: 170 }} value={draft[k] || ''} onChange={(e) => set({ [k]: e.target.value || null })}>
      <option value="">{vacio}</option>{modelos.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      {draft[k] && !modelos.some((m) => m.id === draft[k]) && <option value={draft[k]!}>{draft[k]}</option>}</select>
    {esClaude && <select className="input" style={{ width: 120 }} value={draft[ke] || ''} onChange={(e) => set({ [ke]: e.target.value || null })}>
      <option value="">Razonamiento</option>{EFFORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}
  </div>;
  return <>
    {h2('Identidad')}
    <Opcion lb="Nombre y rol" lh="Cómo la ves en la barra y en los avisos">
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" style={{ width: 150 }} placeholder="Nombre" value={draft.nombre || ''} onChange={(e) => set({ nombre: e.target.value })} autoFocus={!b} />
        <input className="input" style={{ width: 170 }} placeholder="Rol (p. ej. Mantenimiento)" value={draft.rol || ''} onChange={(e) => set({ rol: e.target.value })} />
      </div>
    </Opcion>
    <Opcion lb="Aspecto" lh="Forma y color del muñeco">
      <div>
        <div className="bt-formas">{FORMAS.map((f) => <button key={f} className={'bt-forma' + (draft.forma === f ? ' on' : '')} onClick={() => set({ forma: f })} aria-label={f} title={f}>
          <Muneco forma={f} color={draft.color || 'ambar'} s={34} /></button>)}</div>
        <div className="bt-colores">{Object.entries(PALETAS).map(([k, c]) => <button key={k} className={draft.color === k ? 'on' : ''} style={{ background: c[1] }} onClick={() => set({ color: k })} aria-label={k} title={k} />)}</div>
      </div>
    </Opcion>
    <div className="lb" style={{ margin: '14px 0 6px' }}>Instrucciones</div>
    <textarea className="input bt-instr" value={draft.instrucciones || ''} onChange={(e) => set({ instrucciones: e.target.value })}
      placeholder="Qué hace, qué debe vigilar, cómo quieres que te informe y qué no debe tocar nunca." />

    {h2('Proyectos', proyectos.length)}
    <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>Dónde trabaja. Empieza en el principal y puede entrar en los demás.</div>
    <div className="cn-list">{projects.map((p) => {
      const i = proyectos.indexOf(p.id);
      return <div key={p.id} className="cn-row bt-proy">
        <button className={'switch' + (i >= 0 ? ' on' : '')} role="switch" aria-checked={i >= 0} aria-label={p.name} onClick={() => toggleProyecto(p.id)}><i /></button>
        <b>{p.name}</b>{i === 0 && <span className="cn-tag">principal</span>}
        {i > 0 && <button className="bt-link" onClick={() => set({ proyectos: [p.id, ...proyectos.filter((x) => x !== p.id)] })}>hacer principal</button>}
        <small>{p.path.replace(/^\/home\/[^/]+/, '~')}</small>
      </div>;
    })}</div>

    {h2('Agente y modelo')}
    <Opcion lb="Agente" lh="Quién hace sus trabajos">
      <div className="ag-pick">{(agents?.agents || []).filter((a) => a.installed).map((a) => (
        <button key={a.id} className={agent === a.id ? 'on' : ''} onClick={() => set({ agent: a.id === 'claude' ? null : a.id, provider: null, model: null, effort: null, model_programado: null, effort_programado: null })}>
          <Marca id={a.id} size={18} /><span>{a.label}</span></button>))}</div>
    </Opcion>
    {cuentas.length > 1 && <Opcion lb="Cuenta" lh="Con qué cuenta trabaja">
      <div className="seg">{cuentas.map((c) => <button key={c.id || 'propia'} className={(draft.provider || '') === c.id ? 'on' : ''} onClick={() => set({ provider: c.id || null, model: null, model_programado: null })}>{c.label}</button>)}</div>
    </Opcion>}
    <Opcion lb="Modelo por defecto" lh="Para lo que le encargas tú">{selModelo('model', 'effort', 'Por defecto')}</Opcion>
    <Opcion lb="Modelo para las tareas programadas" lh="Uno más ligero gasta menos de tu cuota">{selModelo('model_programado', 'effort_programado', 'El mismo')}</Opcion>
    {agent === 'claude' && <Opcion lb="Permisos" lh="Qué puede hacer sin preguntarte">
      <div className="seg">{PERMISOS.map((m) => <button key={m.id} className={(draft.mode || 'acceptEdits') === m.id ? 'on' : ''} onClick={() => set({ mode: m.id })}>{m.label}</button>)}</div>
    </Opcion>}

    <div className="bt-guardar">
      {b && <button className="btn no" onClick={borrar}><Icon n="trash" size={14} />Borrar batuta</button>}
      <span style={{ flex: 1 }} />
      {b && cambios && <button className="btn" onClick={() => setDraft(b)}>Descartar</button>}
      <button className="btn go" disabled={!cambios || !draft.nombre?.trim() || !proyectos.length} onClick={guardar}>{b ? 'Guardar cambios' : 'Crear batuta'}</button>
    </div>

    {b && <Skills b={b} agent={agent} />}
    {b && <Tareas b={b} />}
  </>;
}

function Skills({ b, agent }: { b: Batuta; agent: AgentId }) {
  const [f, setF] = useState<Skill | null>(null);
  const guardar = () => api(`/api/batutas/${b.id}/skills`, { body: f }).then(() => setF(null)).catch((e) => toast(e.message, 'err'));
  return <>
    {h2('Skills', b.skills.length)}
    <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>
      Instrucciones que carga solo cuando le hacen falta, además de las skills generales del servidor.
      {agent !== 'claude' && ` Por ahora solo las carga Claude Code: con ${AGENT_LABEL[agent]} no se usan.`}
    </div>
    {b.skills.length > 0 && <div className="cn-list">{b.skills.map((s) => <div key={s.nombre} className="cn-row bt-nota">
      <span><b>{s.nombre}</b> <span className="t2">{s.descripcion}</span></span><span className="cn-tag">propia</span>
      <button className="tb-btn" title="Editar" aria-label="Editar" onClick={() => setF(s)}><Icon n="pencil" size={14} /></button>
      <button className="tb-btn" title="Borrar" aria-label="Borrar" onClick={() => ask({ title: `¿Borrar la skill ${s.nombre}?`, ok: 'Borrar', danger: true }).then((y) => { if (y) api(`/api/batutas/${b.id}/skills/${s.nombre}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'err')); })}><Icon n="trash" size={14} /></button>
    </div>)}</div>}
    {f ? <div className="bt-form">
      <div style={{ display: 'flex', gap: 8 }}>
        <input className="input" style={{ width: 200 }} placeholder="nombre-en-minusculas" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        <input className="input" placeholder="Cuándo usarla, en una frase" value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
      </div>
      <textarea className="input bt-instr" placeholder="Los pasos o el conocimiento que necesita, en Markdown" value={f.contenido} onChange={(e) => setF({ ...f, contenido: e.target.value })} />
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><button className="btn" onClick={() => setF(null)}>Cancelar</button><button className="btn go" onClick={guardar}>Guardar skill</button></div>
    </div> : <button className="btn bt-add" onClick={() => setF({ nombre: '', descripcion: '', contenido: '' })}><Icon n="plus" size={14} />Añadir skill</button>}
  </>;
}

function Tareas({ b }: { b: Batuta }) {
  const [f, setF] = useState<Partial<Tarea> | null>(null);
  const dias = new Set((f?.days || '').split(',').filter(Boolean).map(Number));
  const toggle = (d: number) => { const n = new Set(dias); if (n.has(d)) n.delete(d); else n.add(d); setF({ ...f, days: [...n].join(',') }); };
  const guardar = () => api('/api/batutas/tareas', { body: { ...f, batuta_id: b.id } }).then(() => setF(null)).catch((e) => toast(e.message, 'err'));
  const lanzar = (t: Tarea) => api<Session>(`/api/batutas/tareas/${t.id}/lanzar`, { body: {} }).then((s) => go(`s/${s.id}`)).catch((e) => toast(e.message, 'err'));
  return <>
    {h2('Tareas programadas', b.tareas.length)}
    <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>Trabajos que hace sola a su hora{b.model_programado ? `, con ${b.model_programado}` : ''}. Te avisa al terminar.</div>
    {b.tareas.length > 0 && <div className="cn-list">{b.tareas.map((t) => <div key={t.id} className="cn-row bt-nota">
      <span><b>{t.nombre}</b> <span className="t2">{daysText(t.days).toLowerCase()} · {t.time}{t.last_run ? ` · última vez ${ago(t.last_run)}` : ''}</span></span>
      <button className={'switch' + (t.enabled ? ' on' : '')} role="switch" aria-checked={!!t.enabled} title={t.enabled ? 'Activa' : 'Pausada'} onClick={() => api('/api/batutas/tareas', { body: { ...t, enabled: t.enabled ? 0 : 1 } }).catch((e) => toast(e.message, 'err'))}><i /></button>
      <button className="tb-btn" title="Lanzar ahora" aria-label="Lanzar ahora" onClick={() => lanzar(t)}><Icon n="play" size={14} /></button>
      <button className="tb-btn" title="Editar" aria-label="Editar" onClick={() => setF(t)}><Icon n="pencil" size={14} /></button>
      <button className="tb-btn" title="Borrar" aria-label="Borrar" onClick={() => ask({ title: `¿Borrar la tarea «${t.nombre}»?`, ok: 'Borrar', danger: true }).then((y) => { if (y) api(`/api/batutas/tareas/${t.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'err')); })}><Icon n="trash" size={14} /></button>
    </div>)}</div>}
    {f ? <div className="bt-form">
      <input className="input" placeholder="Nombre (p. ej. «Ensayo de la mañana»)" value={f.nombre || ''} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
      <textarea className="input bt-instr" placeholder="El encargo, completo: qué revisar y cuándo avisarte" value={f.encargo || ''} onChange={(e) => setF({ ...f, encargo: e.target.value })} />
      <div className="cuando">
        <div className="days">{DAY_ORDER.map((d) => <button key={d} className={dias.has(d) ? 'on' : ''} onClick={() => toggle(d)}>{DAYS[d]}</button>)}</div>
        <input className="input" type="time" value={f.time || '08:00'} onChange={(e) => setF({ ...f, time: e.target.value })} style={{ width: 120 }} />
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={() => setF(null)}>Cancelar</button><button className="btn go" onClick={guardar}>Guardar tarea</button>
      </div>
    </div> : <button className="btn bt-add" onClick={() => setF({ nombre: '', encargo: '', days: '1,2,3,4,5', time: '08:00' })}><Icon n="plus" size={14} />Añadir tarea</button>}
  </>;
}

/** En el título de un trabajo: el muñeco de su batuta en lugar del icono de sesión… */
export function BatutaDeSesion({ s }: { s: Session }) {
  const b = useBatutas()?.find((x) => x.id === s.batutaId);
  const items = useStore((st) => st.items[s.id]);
  if (!b) return null;
  return <Muneco forma={b.forma} color={b.color} estado={estadoBatuta([s], items ? { [s.id]: items } : {}).estado} s={22} />;
}
/** …y su nombre en lugar del proyecto. */
export const useNombreBatuta = (id?: string | null) => useBatutas()?.find((x) => x.id === id)?.nombre;
