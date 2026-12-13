// Paneles de la derecha: Terminal (la TUI real o una shell), Cambios (git) y Archivos.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { portapapeles } from '../terminal';
import { wsUrl } from '../servidor';
import { Icon } from '../icons';
import { act, api, go, setPrefs, toast, usePrefs, type Session } from '../store';
import { ask } from './ui';
import { IMG_RE, MEDIA_RE, bytes, fileUrl, referenciaElemento } from '../util';
import { getDraft, setDraft } from '../drafts';
import { openViewer } from './Media';
import { descargar, urlDescarga } from '../descargar';
import { Markdown } from './Markdown';
import { EVENTO_VISTA, PREVIEW_KEY } from '../enlaces';
import { EncargosPanel, encargosDecidido } from './Batutas';

export type PanelKind = 'terminal' | 'cambios' | 'archivos' | 'web' | 'encargos';

export function Panel({ s, kind, filePath, onClose }: { s: Session; kind: PanelKind; filePath?: string | null; onClose: () => void }) {
  const prefs = usePrefs();
  const head = (title: string, sub: string, tools?: React.ReactNode) => (
    <div className="ph-head">
      <Icon n={kind === 'terminal' ? 'terminal' : kind === 'cambios' ? 'branch' : kind === 'web' ? 'globe' : kind === 'encargos' ? 'bot' : 'folder'} className="t2" />
      <div style={{ minWidth: 0 }}><div className="ph-t">{title}</div><div className="ph-s">{sub}</div></div>
      <div className="tools">{tools}
        <button className="tb-btn" onClick={() => setPrefs({ panelWide: !prefs.panelWide })} title={prefs.panelWide ? 'Estrechar' : 'Ensanchar'}><Icon n="expand" /></button>
        <button className="tb-btn" onClick={onClose} aria-label="Cerrar panel"><Icon n="x" /></button>
      </div>
    </div>
  );
  return (
    <aside className="panel">
      {kind === 'terminal' && <TerminalPanel s={s} head={head} />}
      {kind === 'cambios' && <ChangesPanel s={s} head={head} />}
      {kind === 'archivos' && <FilesPanel s={s} head={head} filePath={filePath} />}
      {kind === 'web' && <WebPanel s={s} head={head} />}
      {kind === 'encargos' && <EncargosPanel s={s} head={head} />}
    </aside>
  );
}
type Head = (title: string, sub: string, tools?: React.ReactNode) => React.ReactNode;

// ---------- Terminal ----------
function cssVar(n: string) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function TerminalPanel({ s, head }: { s: Session; head: Head }) {
  const [mode, setMode] = useState<'claude' | 'shell'>(s.alive ? 'claude' : 'shell');
  const box = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const [gen, setGen] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const touch = matchMedia('(hover: none)').matches;
  const sendKey = (seq: string) => { if (wsRef.current?.readyState === 1) wsRef.current.send(seq); termRef.current?.focus(); };
  useEffect(() => {
    if (!box.current) return;
    setGone(false);
    const light = document.documentElement.dataset.theme === 'light';
    const term = new XTerm({
      fontFamily: cssVar('--mono') || 'monospace', fontSize: 12.5, lineHeight: 1.15, cursorBlink: true, allowProposedApi: true, scrollback: 4000,
      theme: { background: cssVar('--bg-panel'), foreground: cssVar('--text'), cursor: cssVar('--text'), selectionBackground: light ? 'rgba(0,0,0,.15)' : 'rgba(255,255,255,.18)' },
    });
    portapapeles(term);
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(box.current);
    try { fit.fit(); } catch { /* aún sin tamaño */ }
    const q = mode === 'claude' ? `session=${s.id}` : `project=${s.projectId}`;
    const ws = new WebSocket(wsUrl(`/pty?${q}&cols=${term.cols}&rows=${term.rows}`));
    wsRef.current = ws; termRef.current = term;
    ws.onmessage = (e) => term.write(typeof e.data === 'string' ? e.data : new Uint8Array(e.data));
    ws.onclose = () => setGone(true);
    const sub = term.onData((d) => { if (ws.readyState === 1) ws.send(d); });
    const resize = () => { try { fit.fit(); } catch { return; } if (ws.readyState === 1) ws.send('\u0000' + JSON.stringify({ cols: term.cols, rows: term.rows })); };
    const ro = new ResizeObserver(() => resize());
    ro.observe(box.current);
    ws.onopen = () => { resize(); term.focus(); };
    return () => { ro.disconnect(); sub.dispose(); ws.close(); term.dispose(); };
  }, [s.id, mode, s.alive, gen]);
  return <>
    {head('Terminal', mode === 'claude' ? 'Claude Code tal cual, en tmux' : s.cwd.replace(/^\/home\/[^/]+/, '~'),
      <div className="seg" style={{ marginRight: 6 }}>
        <button className={mode === 'claude' ? 'on' : ''} onClick={() => setMode('claude')} disabled={!s.alive}>Claude</button>
        <button className={mode === 'shell' ? 'on' : ''} onClick={() => setMode('shell')}>Shell</button>
      </div>)}
    <div className="term" ref={box} />
    {touch && !gone && <div className="keybar">{KEYS.map(([label, seq]) => <button key={label} onMouseDown={(e) => e.preventDefault()} onClick={() => sendKey(seq)}>{label}</button>)}</div>}
    {gone && <div className="panel-foot"><span className="t2" style={{ fontSize: 13, flex: 1 }}>La terminal se ha cerrado.</span><button className="btn" onClick={() => setGen((g) => g + 1)}>Reabrir</button></div>}
  </>;
}

// Teclas que no tiene el teclado del iPhone.
const KEYS: [string, string][] = [['Esc', '\x1b'], ['Tab', '\t'], ['⇧Tab', '\x1b[Z'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['Ctrl C', '\x03'], ['Intro', '\r']];

// ---------- Cambios ----------
type GitFile = { path: string; add: number; del: number; status: string };
function ChangesPanel({ s, head }: { s: Session; head: Head }) {
  const [st, setSt] = useState<{ repo: boolean; branch: string | null; files: GitFile[] } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [diff, setDiff] = useState('');
  const load = () => api(`/api/git?session=${s.id}`).then((r) => { setSt(r); if (r.files.length && !r.files.some((f: GitFile) => f.path === sel)) setSel(r.files[0].path); if (!r.files.length) setSel(null); });
  useEffect(() => { load(); const t = setInterval(load, s.status === 'working' ? 4000 : 15000); return () => clearInterval(t); }, [s.id, s.status]);
  useEffect(() => { if (sel) api(`/api/diff?session=${s.id}&file=${encodeURIComponent(sel)}`).then((r) => setDiff(r.diff)); else setDiff(''); }, [sel, s.id, st]);
  const lines = useMemo(() => parseDiff(diff), [diff]);
  const total = st?.files.reduce((a, f) => ({ add: a.add + f.add, del: a.del + f.del }), { add: 0, del: 0 });
  return <>
    {head('Cambios', st?.repo ? `${st.branch} · ${st.files.length === 1 ? '1 archivo' : `${st.files.length} archivos`}` : 'Sin repositorio git',
      <button className="tb-btn" onClick={load} title="Actualizar"><Icon n="refresh" /></button>)}
    {s.rama && <RamaBar s={s} refresh={st} />}
    {st && !st.repo && <div className="panel-empty">Esta carpeta no es un repositorio git.<div className="btns" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => act(s.id, 'send', { text: 'Inicializa un repositorio git en esta carpeta con un .gitignore adecuado y haz el primer commit.' })}>Pedir a Claude que lo cree</button></div></div>}
    {st?.repo && !st.files.length && <div className="panel-empty">No hay cambios sin guardar en git.</div>}
    {st?.repo && st.files.length > 0 && <>
      <div className="files">{st.files.map((f) => {
        const parts = f.path.split('/'); const name = parts.pop();
        return <button key={f.path} className={'file' + (sel === f.path ? ' sel' : '')} onClick={() => setSel(f.path)}>
          <span className="badge">{f.status === '?' ? 'N' : f.status}</span>
          <span className="fn">{name}{parts.length > 0 && <span className="fd">{parts.join('/')}</span>}</span>
          <span className="add">+{f.add}</span><span className="del">−{f.del}</span></button>;
      })}</div>
      <div className="panel-body"><div className="diff">{lines.map((l, i) => l.t === 'h'
        ? <div key={i} className="hunk">{l.text}</div>
        : <div key={i} className={'ln' + (l.t === '+' ? ' plus' : l.t === '-' ? ' minus' : '')}><span className="n">{l.n ?? ''}</span><span className="m">{l.t === '+' ? '+' : l.t === '-' ? '−' : ' '}</span><span>{l.text}</span></div>)}</div></div>
      <div className="panel-foot">
        <span className="t2" style={{ fontSize: 12.5, alignSelf: 'center', marginRight: 'auto' }}><span className="add">+{total!.add}</span> <span className="del">−{total!.del}</span></span>
        <button className="btn" onClick={() => { ask({ title: '¿Pedir al agente que deshaga estos cambios?', text: 'Volverá la carpeta al último commit. Antes te dirá qué va a deshacer.', ok: 'Pedirlo' }).then((y) => { if (y) act(s.id, 'send', { text: 'Deshaz los cambios sin guardar en git de esta carpeta y déjala como en el último commit. Antes, dime en una frase qué vas a deshacer.' }); }); }}><Icon n="undo" size={14} />Pedir que lo deshaga</button>
        <button className="btn go" onClick={() => act(s.id, 'send', { text: 'Haz commit de los cambios con un mensaje claro en español que explique qué y por qué.' })}>Hacer commit</button>
      </div>
    </>}
  </>;
}
// ---------- Rama propia ----------
type RamaInfo = { exists: boolean; branch: string; base: string; ahead: number; behind: number; dirty: number; merged: boolean; cerrable?: boolean;
  pr?: { number: number; state: 'OPEN' | 'MERGED' | 'CLOSED'; url: string } | null };
/** Situación de la rama propia de la sesión y sus acciones: abrir la pull request, validarla y fusionarla, cerrar cuando ya está fusionada y borrar la rama. */
export function RamaBar({ s, refresh, soloCierre }: { s: Session; refresh: unknown; soloCierre?: boolean }) {
  const [r, setR] = useState<RamaInfo | null>(null);
  useEffect(() => {
    const cargar = () => api<RamaInfo>(`/api/sessions/${s.id}/rama`).then(setR).catch(() => setR(null));
    cargar();
    const t = setInterval(cargar, 60e3); // la PR se fusiona en GitHub sin que la sesión haga nada
    return () => clearInterval(t);
  }, [s.id, s.status, refresh]);
  if (!r || (soloCierre && !r.cerrable)) return null;
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const state = r.ahead === 0 && r.dirty === 0 ? `Igual que ${r.base}`
    : r.merged && r.dirty === 0 ? `Ya está en ${r.base}`
    : [r.ahead ? `${n(r.ahead, 'commit', 'commits')} por llevar a ${r.base}` : '', r.dirty ? n(r.dirty, 'archivo sin commit', 'archivos sin commit') : ''].filter(Boolean).join(' · ');
  const abrirPr = () => act(s.id, 'send', { text: `Abre la pull request de tu rama contra «${r.base}»: haz commit de lo que quede pendiente, sube la rama y créala con gh pr create, con título y descripción en español. Dame el enlace y no la fusiones todavía.` });
  const fusionar = async () => {
    if (!await ask({ title: `¿Validar y fusionar en ${r.base}?`, text: 'La sesión fusionará su pull request (o la abrirá y fusionará si aún no existe) y actualizará la rama principal sin tocar cambios ajenos. Si hay conflictos, te los explicará antes de resolverlos.', ok: 'Validar y fusionar' })) return;
    act(s.id, 'send', { text: `Lo he revisado y lo valido: fusiona tu pull request en «${r.base}» con gh pr merge --merge (si aún no existe, haz commit de lo pendiente, súbela y créala antes). Después actualiza «${r.base}» en la carpeta principal con git pull --ff-only, sin tocar otros cambios que haya allí. Si hay conflictos, explícamelos antes de resolverlos.` });
  };
  const pr = r.pr;
  const prTxt = pr ? `PR #${pr.number} ${pr.state === 'MERGED' ? 'fusionada' : pr.state === 'OPEN' ? 'abierta' : 'cerrada sin fusionar'}` : '';
  const cerrar = async () => {
    if (!(await ask({ title: '¿Cerrar esta sesión?', text: `La ${prTxt.replace('PR', 'pull request')} en GitHub: su trabajo ya está a salvo. Se borra la carpeta de la rama ${r.branch} y la conversación va al Historial.`, ok: 'Cerrar' }))) return;
    api(`/api/sessions/${s.id}/rama`, { method: 'DELETE' }).then(() => go('')).catch((e) => toast(e.message, 'err'));
  };
  const remove = async () => {
    const safe = !!r.cerrable || (r.dirty === 0 && (r.merged || r.ahead === 0));
    const y = await ask(safe
      ? { title: '¿Borrar la rama y archivar la sesión?', text: `Se borra la carpeta de la rama ${r.branch}. Su trabajo ya está en ${r.base}. La conversación queda en el Historial.`, ok: 'Borrar' }
      : { title: '¿Borrar la rama sin llevarla?', text: `${state}. Si la borras, ese trabajo se pierde.`, ok: 'Borrar igualmente', danger: true });
    if (!y) return;
    api(`/api/sessions/${s.id}/rama${safe ? '' : '?forzar=1'}`, { method: 'DELETE' }).then(() => go('')).catch((e) => toast(e.message, 'err'));
  };
  return <div className="rama-bar" style={soloCierre ? { margin: '4px 0' } : undefined}>
    <Icon n="branch" size={14} />
    <div style={{ minWidth: 0, flex: 1 }}><div className="rb-n">{r.branch}</div><div className="rb-s">{!r.exists ? 'La carpeta de la rama ya no existe'
      : pr ? <><a href={pr.url} target="_blank" rel="noreferrer">{prTxt}</a>{r.cerrable ? '' : ` · ${state}`}</> : state}</div></div>
    {r.cerrable && <button className="btn go" onClick={cerrar} title="Borrar la rama y archivar la sesión">Cerrar</button>}
    {!r.cerrable && r.exists && (r.ahead > 0 || r.dirty > 0) && !(r.merged && r.dirty === 0) && <>
      {pr?.state !== 'OPEN' && <button className="btn" onClick={abrirPr} title="Subir la rama y abrir su pull request, sin fusionarla">Abrir pull request</button>}
      <button className="btn go" onClick={fusionar} title="Ya lo has revisado: fusionar la pull request">Validar y fusionar</button>
    </>}
    <button className="btn" onClick={remove} title="Borrar la rama y archivar la sesión"><Icon n="trash" size={14} /></button>
  </div>;
}

type DL = { t: ' ' | '+' | '-' | 'h'; text: string; n?: number };
function parseDiff(d: string): DL[] {
  const out: DL[] = []; let o = 0, n = 0;
  for (const l of d.split('\n')) {
    if (l.startsWith('@@')) { const m = l.match(/-(\d+)(?:,\d+)? \+(\d+)/); if (m) { o = +m[1]; n = +m[2]; } out.push({ t: 'h', text: l.replace(/^@@[^@]*@@\s?/, '') || l }); }
    else if (/^(diff |index |--- |\+\+\+ |new file|deleted file|similarity|rename|old mode|new mode|\\ No newline)/.test(l)) continue;
    else if (l.startsWith('+')) out.push({ t: '+', text: l.slice(1), n: n++ });
    else if (l.startsWith('-')) out.push({ t: '-', text: l.slice(1), n: o++ });
    else if (l.startsWith(' ')) { out.push({ t: ' ', text: l.slice(1), n: n++ }); o++; }
  }
  return out;
}

// ---------- Archivos ----------
type Entry = { name: string; rel: string; dir: boolean; size: number };
function FilesPanel({ s, head, filePath }: { s: Session; head: Head; filePath?: string | null }) {
  const [dir, setDir] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [file, setFile] = useState<string | null>(null);
  const [content, setContent] = useState<{ text: string | null; reason?: string; size: number } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [raw, setRaw] = useState(false);
  const [gen, setGen] = useState(0);
  useEffect(() => {
    if (!filePath) return;
    const rel = filePath.startsWith(s.cwd + '/') ? filePath.slice(s.cwd.length + 1) : null;
    if (rel) { setDir(rel.split('/').slice(0, -1).join('/')); setFile(rel); }
  }, [filePath, s.cwd]);
  useEffect(() => { api(`/api/tree?session=${s.id}&dir=${encodeURIComponent(dir)}`).then(setEntries).catch(() => setEntries([])); }, [dir, s.id, gen]);
  useEffect(() => {
    if (!file) { setContent(null); return; }
    if (MEDIA_RE.test(file)) { setContent(null); return; }
    api(`/api/text?session=${s.id}&rel=${encodeURIComponent(file)}`).then(setContent).catch((e) => setContent({ text: null, reason: e.message, size: 0 }));
  }, [file, s.id, gen]);
  const shown = entries.filter((e) => hidden || !e.name.startsWith('.'));
  const isMd = !!file && /\.(md|markdown)$/i.test(file);
  const crumbs = dir ? dir.split('/') : [];
  const full = file ? `${s.cwd}/${file}` : '';
  return <>
    {head('Archivos', s.cwd.replace(/^\/home\/[^/]+/, '~'), <>
      {isMd && <button className={'tb-btn' + (raw ? ' on' : '')} onClick={() => setRaw(!raw)} title={raw ? 'Ver formateado' : 'Ver texto'}><Icon n="hash" /></button>}
      {!file && <button className={'tb-btn' + (hidden ? ' on' : '')} onClick={() => setHidden(!hidden)} title={hidden ? 'Esconder ocultos' : 'Mostrar ocultos'}><Icon n="eye" /></button>}
      <button className="tb-btn" onClick={() => setGen((g) => g + 1)} title="Actualizar"><Icon n="refresh" /></button></>)}
    <div className="crumbs">
      <button onClick={() => { setDir(''); setFile(null); }}>{s.cwd.split('/').pop()}</button>
      {crumbs.map((c, i) => <span key={i} style={{ display: 'contents' }}><Icon n="right" size={11} /><button onClick={() => { setDir(crumbs.slice(0, i + 1).join('/')); setFile(null); }}>{c}</button></span>)}
      {file && <><Icon n="right" size={11} /><b style={{ color: 'var(--text)', fontWeight: 500 }}>{file.split('/').pop()}</b></>}
    </div>
    <div className="panel-body">
      {!file && <div className="tree">
        {dir && <button onClick={() => setDir(dir.split('/').slice(0, -1).join('/'))}><Icon n="left" />..</button>}
        {shown.map((e) => <button key={e.rel} onClick={() => (e.dir ? setDir(e.rel) : setFile(e.rel))}>
          <Icon n={e.dir ? 'folder' : IMG_RE.test(e.name) ? 'image' : 'file'} />{e.name}{!e.dir && <span className="sz">{bytes(e.size)}</span>}</button>)}
        {!shown.length && <div className="panel-empty">Carpeta vacía</div>}
      </div>}
      {file && MEDIA_RE.test(file) && <div className="preview-img">{IMG_RE.test(file)
        ? <img src={fileUrl(full)} alt="" onClick={() => openViewer([fileUrl(full)], 0, [full])} style={{ cursor: 'zoom-in' }} />
        : /\.(mp4|webm|mov)$/i.test(file) ? <video src={fileUrl(full)} controls playsInline style={{ width: '100%', borderRadius: 8 }} />
        : /\.(mp3|wav|m4a|ogg)$/i.test(file) ? <audio src={fileUrl(full)} controls style={{ width: '100%' }} />
        : <button className="btn" onClick={() => openViewer([fileUrl(full)], 0, [full])}>Abrir {file.split('/').pop()}</button>}</div>}
      {file && content && (content.text === null
        ? <div className="panel-empty">{content.reason}<div className="btns" style={{ justifyContent: 'center' }}><a className="btn" href={urlDescarga(fileUrl(full))} download={file.split('/').pop()} onClick={(e) => descargar(e, fileUrl(full), file.split('/').pop()!)}>Descargar</a></div></div>
        : isMd && !raw ? <div className="md-view"><Markdown text={content.text} cwd={file.includes('/') ? `${s.cwd}/${file.slice(0, file.lastIndexOf('/'))}` : s.cwd} /></div>
        : <div className="code-view">{content.text.split('\n').map((l, i) => <div key={i} className="ln"><span className="n">{i + 1}</span><span>{l}</span></div>)}</div>)}
    </div>
    {file && <div className="panel-foot"><button className="btn" onClick={() => setFile(null)}><Icon n="left" size={14} />Volver</button><span style={{ flex: 1 }} /><a className="btn" href={urlDescarga(fileUrl(full))} download={file.split('/').pop()} onClick={(e) => descargar(e, fileUrl(full), file.split('/').pop()!)}><Icon n="download" size={14} />Descargar</a></div>}
  </>;
}

// ---------- Vista previa web ----------
type Port = { port: number; proc: string; cwd: string; sessions: string[] };
type Ports = { ports: Port[]; publicPort: number; localPort: number; mainLocal: number };
/** Ve el servidor de desarrollo que arranca la sesión (p. ej. Vite en 5173) a través del puerto de vista previa del tailnet. */
function WebPanel({ s, head }: { s: Session; head: Head }) {
  const [data, setData] = useState<Ports | null>(null);
  const [port, setPort] = useState<number | null>(() => Number(JSON.parse(localStorage.getItem(PREVIEW_KEY) || '{}')[s.id]) || null);
  const [gen, setGen] = useState(0);
  const [all, setAll] = useState(false);
  const load = () => api<Ports>('/api/ports').then(setData).catch(() => setData({ ports: [], publicPort: 8451, localPort: 0, mainLocal: 0 }));
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  const choose = (n: number | null) => {
    const m = JSON.parse(localStorage.getItem(PREVIEW_KEY) || '{}'); if (n) m[s.id] = n; else delete m[s.id];
    localStorage.setItem(PREVIEW_KEY, JSON.stringify(m)); setPort(n); setGen((g) => g + 1);
  };
  // Entrando directo a la máquina (sin Tailscale) se usa el puerto interno.
  const base = data ? `${location.protocol}//${location.hostname}:${location.port === String(data.mainLocal) ? data.localPort : data.publicPort}` : '';
  const src = port && base ? `${base}/__orquesta/puerto/${port}` : '';
  // Seleccionar un elemento de la página: el visor (otro origen) nos manda su selector y su HTML.
  const frame = useRef<HTMLIFrameElement>(null);
  const [picking, setPicking] = useState(false);
  const origin = src ? new URL(src).origin : '';
  const pedir = (on: boolean) => frame.current?.contentWindow?.postMessage({ orq: 'pick', on }, origin);
  useEffect(() => {
    if (!origin) return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow || !e.data?.orq) return;
      const d = e.data;
      if (d.orq === 'pick-off') setPicking(false);
      if (d.orq === 'picked' && port && typeof d.selector === 'string' && typeof d.html === 'string') {
        setPicking(false);
        const ref = referenciaElemento({ port, path: String(d.path || '/'), selector: d.selector, html: d.html });
        const g = getDraft(s.id);
        setDraft(s.id, { text: g.text.trim() ? g.text.trimEnd() + '\n\n' + ref + '\n' : ref + '\n', atts: g.atts }, false);
        toast('Elemento añadido a tu mensaje', 'ok');
      }
    };
    addEventListener('message', onMsg);
    return () => removeEventListener('message', onMsg);
  }, [origin, port, s.id]);
  useEffect(() => setPicking(false), [port, gen]);
  // Un enlace a localhost:puerto pulsado en el chat cambia lo que se ve aquí.
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.sesion === s.id) { setPort(d.puerto); setGen((g) => g + 1); } };
    addEventListener(EVENTO_VISTA, on);
    return () => removeEventListener(EVENTO_VISTA, on);
  }, [s.id]);
  const mine = (data?.ports || []).filter((p) => p.sessions.includes(s.id));
  const others = (data?.ports || []).filter((p) => !p.sessions.includes(s.id));
  const home = (c: string) => c.replace(/^\/home\/[^/]+/, '~');
  if (port && src) return <>
    {head(`localhost:${port}`, picking ? 'Haz clic en un elemento · Esc para salir' : 'Vista previa en vivo', <>
      <button className={'tb-btn' + (picking ? ' on' : '')} onClick={() => { pedir(!picking); setPicking(!picking); }}
        title={picking ? 'Dejar de seleccionar' : 'Seleccionar un elemento para referenciarlo en tu mensaje'}><Icon n="pointer" /></button>
      <button className="tb-btn" onClick={() => setGen((g) => g + 1)} title="Recargar"><Icon n="refresh" /></button>
      <a className="tb-btn" href={src} target="_blank" rel="noreferrer" title="Abrir en una pestaña"><Icon n="link" /></a>
      <button className="tb-btn" onClick={() => choose(null)} title="Elegir otro"><Icon n="left" /></button>
    </>)}
    <iframe key={gen} ref={frame} className="web-frame" src={src} title={`Vista previa ${port}`} onLoad={() => { if (picking) pedir(true); }} />
  </>;
  const row = (p: Port) => <button key={p.port} className="port-row" onClick={() => choose(p.port)}>
    <b>:{p.port}</b><span>{p.proc}</span><span className="t2">{home(p.cwd)}</span></button>;
  return <>
    {head('Vista previa', home(s.cwd))}
    <div className="web-pick">
      {!data ? <div className="t2">Buscando servidores…</div> : <>
        {mine.length ? mine.map(row) : <div className="empty-note">No hay ningún servidor arrancado en este proyecto. Pídele al agente que lo levante (por ejemplo «arranca el servidor de desarrollo») y aparecerá aquí.</div>}
        {others.length > 0 && <button className="lnk" onClick={() => setAll(!all)}>{all ? 'Ocultar' : 'Ver'} otros puertos de la máquina ({others.length})</button>}
        {all && others.map(row)}
        <form className="port-manual" onSubmit={(e) => { e.preventDefault(); const n = Number(new FormData(e.currentTarget).get('p')); if (n) choose(n); }}>
          <input name="p" inputMode="numeric" placeholder="Otro puerto…" /><button className="btn">Ver</button>
        </form>
      </>}
    </div>
  </>;
}

export function usePanel() {
  const prefs = usePrefs();
  // Abrir o cerrar tú el de encargos cuenta como decisión: ya no se abre solo.
  const decide = (k: PanelKind | null) => { if (k === 'encargos' || prefs.panel === 'encargos') encargosDecidido(); };
  return {
    panel: prefs.panel,
    toggle: (k: PanelKind) => { decide(k); setPrefs({ panel: prefs.panel === k ? null : k }); },
    close: () => { decide(null); setPrefs({ panel: null }); },
  };
}
