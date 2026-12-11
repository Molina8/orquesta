// Bóveda de secretos: contraseñas y claves que la IA nunca ve. Se guardan cifradas en el servidor de Orquesta
// y aquí solo se ven sus nombres. El valor viaja una vez, del campo al servidor, y no pasa por borradores ni por la cola.
import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { api, toast, useStore, type Session } from '../store';
import { Modal, ask } from './ui';

export type Secreto = { id: string; nombre: string; proyecto: string | null; nota?: string; creado: number };

/** Campo para escribir un secreto: oculto, sin autocompletar, sin corrector y sin que lo recojan los gestores de contraseñas. */
export function CampoSecreto({ value, onChange, onEnter, autoFocus, placeholder, disabled, invalido }: { value: string; onChange: (v: string) => void; onEnter?: () => void; autoFocus?: boolean; placeholder?: string; disabled?: boolean; invalido?: boolean }) {
  const [ver, setVer] = useState(false);
  return (
    <div className={'campo-sec' + (invalido ? ' mal' : '')}>
      <input className="input" type={ver ? 'text' : 'password'} value={value} disabled={disabled} aria-invalid={invalido || undefined}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
        autoFocus={autoFocus} placeholder={placeholder || 'Pega aquí el secreto'} name="orq-secreto" autoComplete="off" autoCorrect="off" autoCapitalize="off"
        spellCheck={false} data-1p-ignore="true" data-lpignore="true" data-form-type="other" />
      <button type="button" className="ver" title={ver ? 'Ocultar' : 'Mostrar'} aria-label={ver ? 'Ocultar el secreto' : 'Mostrar el secreto'} aria-pressed={ver} onClick={() => setVer(!ver)}>
        <Icon n={ver ? 'eyeoff' : 'eye'} size={15} />
      </button>
    </div>
  );
}

const fecha = (t: number) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

/** Apartado de Ajustes. */
export function Boveda() {
  const [l, setL] = useState<Secreto[] | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const projects = useStore((s) => s.projects);
  const load = () => api<{ secretos: Secreto[] }>('/api/boveda').then((d) => setL(d.secretos)).catch(() => {});
  useEffect(() => { load(); }, []);
  const nombreProy = (id: string | null) => (id ? projects.find((p) => p.id === id)?.name || 'Proyecto borrado' : 'Todos los proyectos');
  const borrar = async (x: Secreto) => {
    if (!(await ask({ title: `¿Borrar ${x.nombre}?`, text: 'Se borra de la bóveda. Los .env donde ya se escribió no se tocan.', ok: 'Borrar', danger: true }))) return;
    api<{ secretos: Secreto[] }>(`/api/boveda/${x.id}`, { method: 'DELETE' }).then((d) => setL(d.secretos)).catch((e) => toast(e.message, 'err'));
  };
  if (!l) return null;
  const orden = [...l].sort((a, b) => (a.proyecto || '').localeCompare(b.proyecto || '') || a.nombre.localeCompare(b.nombre));
  return <>
    <div className="limits">
      {orden.map((x) => (
        <div key={x.id} className="limit">
          <Icon n="lock" size={16} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="lb" style={{ fontFamily: 'var(--mono, monospace)' }}>{x.nombre} <span className="aj-pill">{nombreProy(x.proyecto)}</span></div>
            <div className="lh">{x.nota ? `${x.nota} · ` : ''}{fecha(x.creado)}</div>
          </div>
          <button className="btn icon" title={`Borrar ${x.nombre}`} aria-label={`Borrar ${x.nombre}`} onClick={() => borrar(x)}><Icon n="trash" size={14} /></button>
        </div>
      ))}
      {!l.length && <div className="limit"><div className="lh">Aún no hay secretos. Cuando un agente necesite una clave, te la pedirá con un formulario y quedará aquí.</div></div>}
      <button className="limit aj-plegable" style={{ color: 'var(--work)' }} onClick={() => setNuevo(true)}><Icon n="plus" size={13} /><span className="lb">Añadir secreto</span></button>
    </div>
    <div className="aj-nota">Se guardan cifrados solo en esta máquina y nunca se envían a la IA: el agente sabe el nombre, no el valor. Los de «Todos los proyectos» sirven en cualquiera; los de un proyecto mandan sobre ellos.</div>
    {nuevo && <NuevoSecreto onClose={(d) => { setNuevo(false); if (d) setL(d); }} />}
  </>;
}

function NuevoSecreto({ onClose }: { onClose: (l?: Secreto[]) => void }) {
  const projects = useStore((s) => s.projects);
  const [nombre, setNombre] = useState('');
  const [valor, setValor] = useState('');
  const [proyecto, setProyecto] = useState('');
  const [nota, setNota] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const guardar = async () => {
    setErr(''); setBusy(true);
    try {
      const d = await api<{ secretos: Secreto[] }>('/api/boveda', { body: { nombre, valor, proyecto: proyecto || null, nota } });
      setValor(''); toast(`${nombre} guardado en la bóveda`, 'ok'); onClose(d.secretos);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal onClose={() => onClose()} width={460}>
      <h3>Añadir secreto</h3>
      <div className="sub">Una contraseña, clave de API o token. Se guarda cifrado en esta máquina y la IA nunca ve su valor.</div>
      <label>Nombre</label>
      <input className="input" style={{ fontFamily: 'var(--mono, monospace)' }} value={nombre} placeholder="STRIPE_SECRET_KEY" autoFocus
        onChange={(e) => setNombre(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} />
      <label>Valor</label>
      <CampoSecreto value={valor} onChange={setValor} onEnter={guardar} />
      <label>Para</label>
      <select className="input" value={proyecto} onChange={(e) => setProyecto(e.target.value)}>
        <option value="">Todos los proyectos</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <label>Nota (opcional)</label>
      <input className="input" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Para qué es" />
      {err && <div className="err">{err}</div>}
      <div className="foot">
        <button className="btn" onClick={() => onClose()}>Cancelar</button>
        <button className="btn go" disabled={busy || !nombre || !valor} onClick={guardar}>Guardar</button>
      </div>
    </Modal>
  );
}

/**
 * Antes de enviar un mensaje que lleva una clave: ofrece guardarla en la bóveda (y en el .env de la sesión) en vez de dársela a la IA.
 * Devuelve el texto a dejar en el compositor (sin la clave), 'enviar' para mandarlo tal cual, o null si se cancela.
 */
export async function ofrecerGuardarClave(s: Session, texto: string, x: { nombre: string; valor: string }): Promise<string | 'enviar' | null> {
  const nombre = await ask({
    title: 'Eso parece una clave',
    text: 'Si la envías, la IA la verá y quedará en el historial. Guárdala en la bóveda: se escribirá en el .env del proyecto y el agente solo sabrá su nombre.',
    input: x.nombre, placeholder: 'NOMBRE_DE_LA_VARIABLE', ok: 'Guardar en la bóveda',
  });
  if (nombre === null) {
    return (await ask({ title: '¿Enviarla tal cual?', text: 'La IA verá la clave y quedará en el historial de la conversación.', ok: 'Enviar igualmente', danger: true })) ? 'enviar' : null;
  }
  const n = nombre.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  try {
    await api('/api/boveda', { body: { nombre: n, valor: x.valor, sesion: s.id, env: true, nota: 'Pegada en el chat' } });
  } catch (e: any) { toast(e.message, 'err'); return null; }
  toast(`${n} guardada en la bóveda y en el .env`, 'ok');
  return texto.split(x.valor).join(`(la clave ${n}, ya guardada en el .env)`);
}
