// Varios servidores: cambiar de máquina desde el selector y añadir otras Orquestas (por SSH o por URL).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, toast } from '../store';
import { cambiarServidor, servidorActual } from '../servidor';
import { irAInicio, servidoresApp, type ServidorApp } from '../native';
import { MenuItem, Modal, ask } from './ui';
import { Icon } from '../icons';
import { abrirAjustes } from '../ajustes-estado';

type Vista = { local: string; servidores: { id: string; nombre: string; via: 'ssh' | 'url'; donde: string; error: string | null }[] };

// «Añadir servidor» vive fuera del menú que lo abre: así el menú se cierra sin llevárselo por delante.
let abierto = false;
const oyentes = new Set<() => void>();
const abrirNuevo = (v: boolean) => { abierto = v; oyentes.forEach((l) => l()); };
export function NuevoServidorDialog() {
  const on = useSyncExternalStore((l) => { oyentes.add(l); return () => oyentes.delete(l); }, () => abierto);
  return on ? <NuevoServidor onClose={() => abrirNuevo(false)} /> : null;
}

const cargar = () => api<Vista>('/api/servidores');

/** La lista de la app de escritorio (undefined: aún no se sabe; null: no es la app, o es antigua). */
function useServidoresApp() {
  const [l, setL] = useState<ServidorApp[] | null>();
  useEffect(() => { servidoresApp().then(setL); }, []);
  return l;
}

/** Cómo se llama el servidor en el que estás: en la app de escritorio, con el nombre que le pusiste tú. */
export function useNombreServidor(maquina: string) {
  const l = useServidoresApp();
  return (!servidorActual() && l?.find((s) => s.actual)?.nombre) || maquina;
}

/** El selector de máquina: solo para cambiar entre ellas o añadir otra. Quitar y renombrar, en Ajustes › Otras máquinas. */
export function ServidoresMenu({ close }: { close: () => void }) {
  const [v, setV] = useState<Vista | null>(null);
  useEffect(() => { cargar().then(setV).catch(() => {}); }, []);
  const enApp = useServidoresApp();
  const actual = servidorActual();
  if (!v || enApp === undefined) return <div className="mh">Servidores</div>;
  return <>
    <div className="mh">Servidores</div>
    {enApp ? enApp.map((s) => <MenuItem key={s.id} icon="server" label={s.nombre} on={s.actual && !actual}
      onClick={() => { close(); if (!s.actual) irAInicio({ entrar: s.id }); else if (actual) cambiarServidor(''); }} />)
    : <MenuItem icon="server" label={<span className="srv-l">{v.local}<span className="srv-dot" /></span>} hint="Principal · esta máquina" on={!actual} onClick={() => { close(); if (actual) cambiarServidor(''); }} />}
    {enApp && v.servidores.length > 0 && <div className="mh">A través de {v.local}</div>}
    {v.servidores.map((s) => <MenuItem key={s.id} icon="server" label={<span className="srv-l">{s.nombre}<span className={'srv-dot' + (s.error ? ' off' : '')} /></span>}
      hint={s.error ? `Sin conexión: ${s.error}` : s.via === 'ssh' ? `Por SSH · ${s.donde}` : s.donde}
      on={actual === s.id} onClick={() => { close(); if (actual !== s.id) cambiarServidor(s.id); }} />)}
    <div className="sep" />
    <MenuItem icon="plus" label="Añadir servidor…" onClick={() => { close(); if (enApp) irAInicio({ nuevo: true }); else abrirNuevo(true); }} />
    <MenuItem icon="settings" label="Gestionar servidores" hint={enApp ? undefined : 'En Ajustes'} onClick={() => { close(); if (enApp) irAInicio(); else abrirAjustes('maquinas'); }} />
  </>;
}

/** Ajustes › Otras máquinas: la lista completa, entrar en una, quitarla o añadir otra. */
export function Maquinas() {
  const [v, setV] = useState<Vista | null>(null);
  const enApp = useServidoresApp();
  const load = () => cargar().then(setV).catch(() => {});
  useEffect(() => { load(); }, []);
  const actual = servidorActual();
  const quitar = async (s: Vista['servidores'][number]) => {
    if (!(await ask({ title: `¿Quitar ${s.nombre}?`, text: 'Solo se quita de esta lista: en ese servidor no se toca nada.', ok: 'Quitar', danger: true }))) return;
    await api(`/api/servidores/${s.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'err'));
    if (actual === s.id) cambiarServidor(''); else load();
  };
  if (!v) return null;
  return <>
    <div className="limits">
      <div className="limit">
        <Icon n="server" size={16} />
        <div style={{ minWidth: 0, flex: 1 }}><div className="lb">{v.local} <span className="aj-pill ok">Principal</span></div><div className="lh">Esta máquina</div></div>
        {actual ? <button className="btn" onClick={() => cambiarServidor('')}>Entrar</button> : <span className="lh">Estás aquí</span>}
      </div>
      {v.servidores.map((s) => (
        <div key={s.id} className="limit">
          <Icon n="server" size={16} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="lb">{s.nombre} {s.error ? <span className="aj-pill">Sin conexión</span> : <span className="aj-pill ok">Conectado</span>}</div>
            <div className="lh">{s.error ? s.error : s.via === 'ssh' ? `Por SSH · ${s.donde}` : s.donde}</div>
          </div>
          {actual === s.id ? <span className="lh">Estás aquí</span> : <button className="btn" onClick={() => cambiarServidor(s.id)}>Entrar</button>}
          <button className="btn icon" title={`Quitar ${s.nombre}`} aria-label={`Quitar ${s.nombre}`} onClick={() => quitar(s)}><Icon n="trash" size={14} /></button>
        </div>
      ))}
      <button className="limit aj-plegable" style={{ color: 'var(--work)' }} onClick={() => (enApp ? irAInicio({ nuevo: true }) : abrirNuevo(true))}><Icon n="plus" size={13} /><span className="lb">Añadir servidor</span></button>
    </div>
    <div className="aj-nota">Otras máquinas con Orquesta instalada, cada una con su cuenta y sus proyectos. Cambias entre ellas desde el selector de arriba a la izquierda.</div>
  </>;
}

function NuevoServidor({ onClose }: { onClose: () => void }) {
  const [via, setVia] = useState<'ssh' | 'url'>('ssh');
  const [nombre, setNombre] = useState('');
  const [donde, setDonde] = useState('');
  const [puerto, setPuerto] = useState('18110');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [autorizar, setAutorizar] = useState(''); // orden que da permiso a esta máquina en el otro servidor
  const [busy, setBusy] = useState(false);
  const guardar = async () => {
    setErr(''); setAutorizar(''); setBusy(true);
    try {
      const body = via === 'ssh' ? { nombre, ssh: donde, puerto: Number(puerto) || 18110, password } : { nombre, url: donde, password };
      const r = await api<Vista>('/api/servidores', { body });
      const s = r.servidores[r.servidores.length - 1];
      toast(`${s.nombre} añadido`, 'ok');
      cambiarServidor(s.id);
    } catch (e: any) { setErr(e.message); setAutorizar(e.autorizar || ''); } finally { setBusy(false); }
  };
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && !busy && nombre && donde) guardar(); };
  return (
    <Modal onClose={onClose} width={480} fijo>
      <h3>Añadir servidor</h3>
      <div className="sub">Otra máquina con Orquesta instalada, con su propia cuenta de Claude y sus proyectos. Luego cambias entre ellas desde este selector.</div>
      <div className="seg" style={{ display: 'inline-flex', marginBottom: 4 }}>
        <button className={via === 'ssh' ? 'on' : ''} onClick={() => setVia('ssh')}>Por SSH</button>
        <button className={via === 'url' ? 'on' : ''} onClick={() => setVia('url')}>Por URL</button>
      </div>
      <label>Nombre</label>
      <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Taren" autoFocus onKeyDown={enter} />
      {via === 'ssh' ? <>
        <label>Host SSH</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" style={{ flex: 1 }} value={donde} onChange={(e) => setDonde(e.target.value)} placeholder="usuario@taren o un alias de ~/.ssh/config" onKeyDown={enter} />
          <input className="input" style={{ width: 90 }} value={puerto} onChange={(e) => setPuerto(e.target.value.replace(/\D/g, ''))} title="Puerto de Orquesta en ese servidor" onKeyDown={enter} />
        </div>
        <div className="t3" style={{ fontSize: 12, marginTop: 6 }}>Quien se conecta es la máquina donde corre esta Orquesta, no el ordenador desde el que la miras. Si aún no tiene permiso, al conectar te diremos cómo dárselo. El número es el puerto de Orquesta allí.</div>
      </> : <>
        <label>URL</label>
        <input className="input" value={donde} onChange={(e) => setDonde(e.target.value)} placeholder="http://taren:18110 (por Tailscale, por ejemplo)" onKeyDown={enter} />
      </>}
      <label>Contraseña de la Orquesta de ese servidor</label>
      <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={enter} />
      <div className="t3" style={{ fontSize: 12, marginTop: 6 }}>La que usas para entrar en la Orquesta de allí, no la de root. Se usa una vez y no se guarda.</div>
      {err && <div className="err">{err}</div>}
      {autorizar && <div className="srv-aut">
        <div>Pega esto en la terminal de un ordenador que ya entre en ese servidor, y vuelve a probar:</div>
        <pre>{autorizar}</pre>
        <button className="btn" onClick={() => navigator.clipboard?.writeText(autorizar).then(() => toast('Copiado', 'ok'), () => toast('No se pudo copiar', 'err'))}><Icon n="link" size={14} />Copiar</button>
      </div>}
      <div className="foot">
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn go" disabled={busy || !nombre || !donde} onClick={guardar}>{busy ? 'Conectando…' : 'Añadir y entrar'}</button>
      </div>
    </Modal>
  );
}
