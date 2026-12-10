// Historial: sesiones archivadas, todas las conversaciones de Claude Code del servidor y búsqueda en todas ellas.
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../icons';
import { api, go, setItems, toast, useStore, type Session } from '../store';
import { ago } from '../util';
import { Chat } from './Chat';
import { borrarSesion } from './Sidebar';

type Conv = { id: string; title: string; cwd: string | null; mtime: number; size: number; prompt: string | null; orquesta: null | 'activa' | 'archivada' };
type Arch = { id: string; name: string; cwd: string; projectId: string | null; lastActivity: number | null; model: string | null };
type Hit = { id: string; title: string; cwd: string | null; mtime: number; snippets: { who: string; text: string; ts: number }[] };
const tilde = (p?: string | null) => (p || '').replace(/^\/home\/[^/]+/, '~');
const IN_USE_MS = 120000; // si el archivo se tocó hace menos de 2 min, probablemente sigue abierta en otro sitio

let cache: { archived: Arch[]; all: Conv[] } | null = null;

/** Búsqueda pedida desde fuera (la paleta): se aplica al abrir el historial. */
let pendingQ = '';
export const searchHistory = (q: string) => { pendingQ = q; };

export function Historial({ id }: { id?: string }) {
  const [data, setData] = useState(cache);
  const [tab, setTab] = useState<'archivadas' | 'todas'>('todas');
  const [q, setQ] = useState(() => { const x = pendingQ; pendingQ = ''; return x; });
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const projects = useStore((s) => s.projects);

  const load = () => api('/api/history').then((d) => { cache = d; setData(d); }).catch((e) => toast(e.message, 'err'));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    setSearching(true);
    const t = setTimeout(() => api(`/api/search?q=${encodeURIComponent(q.trim())}`).then((d) => setHits(d.results)).finally(() => setSearching(false)), 350);
    return () => clearTimeout(t);
  }, [q]);

  if (id) return <Reader id={id} conv={data?.all.find((c) => c.id === id)} onChange={load} />;

  const filter = (t: string) => !q || t.toLowerCase().includes(q.toLowerCase());
  const projectOf = (cwd: string | null) => projects.find((p) => cwd && (cwd === p.path || cwd.startsWith(p.path + '/')));
  return (
    <div className="page">
      <div className="page-in">
        <div className="page-h"><h1>Historial</h1>
          <div className="seg"><button className={tab === 'todas' ? 'on' : ''} onClick={() => setTab('todas')}>Conversaciones</button>
            <button className={tab === 'archivadas' ? 'on' : ''} onClick={() => setTab('archivadas')}>Archivadas{data?.archived.length ? ` · ${data.archived.length}` : ''}</button></div></div>
        <label className="search"><Icon n="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en todas las conversaciones" autoFocus={!matchMedia('(hover: none)').matches} />{searching && <span className="st working" style={{ width: 12, height: 12 }} />}</label>
        {!data && <div className="t3" style={{ padding: 20 }}>Cargando…</div>}

        {hits && <>
          <div className="h-sec">{hits.length ? `${hits.length} conversaciones mencionan «${q.trim()}»` : `Nada menciona «${q.trim()}»`}</div>
          {hits.map((h) => (
            <button key={h.id} className="h-row" onClick={() => go(`historial/${h.id}`)}>
              <div className="h-t">{h.title}</div>
              <div className="h-s">{tilde(h.cwd)} · {ago(h.mtime)}</div>
              {h.snippets.map((s, i) => <div key={i} className="h-snip"><b>{s.who}</b> {highlight(s.text, q.trim())}</div>)}
            </button>
          ))}
        </>}

        {!hits && data && tab === 'todas' && data.all.filter((c) => filter(c.title + ' ' + (c.cwd || ''))).map((c) => {
          const p = projectOf(c.cwd);
          return (
            <button key={c.id} className="h-row" onClick={() => go(c.orquesta === 'activa' ? `s/${c.id}` : `historial/${c.id}`)}>
              <div className="h-t"><span className="el">{c.title}</span>{c.orquesta && <span className="tag">{c.orquesta === 'activa' ? 'En Orquesta' : 'Archivada'}</span>}
                {!c.orquesta && Date.now() - c.mtime < IN_USE_MS && <span className="tag att">Abierta en otro sitio</span>}</div>
              <div className="h-s">{p ? p.name : tilde(c.cwd)} · {ago(c.mtime)} · {Math.max(1, Math.round(c.size / 1024))} KB</div>
            </button>
          );
        })}

        {!hits && data && tab === 'archivadas' && (data.archived.length
          ? data.archived.filter((a) => filter(a.name)).map((a) => {
            const p = projects.find((x) => x.id === a.projectId);
            return (
              <div key={a.id} className="h-row static">
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <div style={{ flex: 1, minWidth: 0 }} role="button" onClick={() => go(`historial/${a.id}`)}>
                    <div className="h-t">{a.name}</div><div className="h-s">{p ? p.name : tilde(a.cwd)} · {ago(a.lastActivity)}</div></div>
                  <button className="btn" onClick={() => api(`/api/sessions/${a.id}/unarchive`, { body: {} }).then(() => go(`s/${a.id}`)).catch((e) => toast(e.message, 'err'))}>Recuperar</button>
                  <button className="btn icon" title="Borrar para siempre" aria-label={`Borrar ${a.name}`} onClick={() => borrarSesion(a).then((y) => { if (y) load(); })}><Icon n="trash" size={14} /></button>
                </div>
              </div>
            );
          })
          : <div className="t3" style={{ padding: '20px 4px', fontSize: 13.5 }}>No has archivado nada todavía.</div>)}
      </div>
    </div>
  );
}

function highlight(text: string, q: string) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

/** Una conversación en modo lectura, con el botón para seguirla en Orquesta. */
function Reader({ id, conv, onChange }: { id: string; conv?: Conv; onChange: () => void }) {
  const key = 'h:' + id;
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/api/transcript?id=${id}`).then((d) => setItems(key, d.items)).catch((e) => setErr(e.message)); }, [id]);
  const fake = useMemo(() => ({
    id: key, projectId: null, parentId: null, name: conv?.title || 'Conversación', cwd: conv?.cwd || '/', status: 'ended', alive: false,
    createdAt: 0, lastActivity: conv?.mtime || 0, seenAt: null, stoppedAt: null, mode: null, model: null, bgTasks: 0, sort: 0, statusline: {}, pending: [],
  } as Session), [id, conv]);
  const inUse = conv && !conv.orquesta && Date.now() - conv.mtime < IN_USE_MS;
  const cont = async () => {
    setBusy(true);
    try {
      const s = conv?.orquesta === 'archivada' ? await api(`/api/sessions/${id}/unarchive`, { body: {} }) : await api('/api/adopt', { body: { id } });
      onChange(); go(`s/${s.id}`);
    } catch (e: any) { toast(e.message, 'err'); setBusy(false); }
  };
  return <>
    <div className="reader-bar">
      <button className="tb-btn" onClick={() => go('historial')} aria-label="Volver"><Icon n="left" /></button>
      <div style={{ minWidth: 0, flex: 1 }}><b>{conv?.title || 'Conversación'}</b><span>{tilde(conv?.cwd)}{conv ? ` · ${ago(conv.mtime)}` : ''}</span></div>
      {conv?.orquesta === 'activa'
        ? <button className="btn go" onClick={() => go(`s/${id}`)}>Abrir</button>
        : <button className="btn go" disabled={busy || !!inUse} onClick={cont} title={inUse ? 'Se modificó hace menos de 2 minutos: ciérrala allí antes de seguirla aquí' : ''}>
          {conv?.orquesta === 'archivada' ? 'Recuperar' : 'Continuar en Orquesta'}</button>}
    </div>
    {inUse && <div className="ended-bar" style={{ borderTop: 0 }}><Icon n="alert" size={14} />Parece abierta ahora mismo en otro sitio (terminal o VS Code). Ciérrala allí antes de continuarla aquí.</div>}
    {err ? <div className="splash"><div className="box"><h2>No se pudo abrir</h2><div className="t2">{err}</div></div></div> : <Chat s={fake} onPath={() => {}} />}
  </>;
}
