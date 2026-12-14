// Agente personal (Meta Muse, Instinct…): la puerta por la que te encargan trabajo desde fuera.
// Arriba, la puerta (encendida o no, el túnel y la dirección del conector). Debajo, un desplegable por asistente
// con los proyectos en los que puede encargar: cada uno los suyos. Las conexiones nuevas se aprueban aquí.
import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { useProyectos, api, toast, useStore } from '../store';
import { ago } from '../util';
import { ask } from './ui';

type Pendiente = { id: string; codigo: string; client_id: string; cliente: string; host: string; creada: number };
type Conexion = { client_id: string; cliente: string; host: string; desde: number; ultimo_uso: number | null; proyectos: string[] };
type Estado = { activo: boolean; plan: boolean; url: string | null; proyectos: string[]; puerto: number; abierta: boolean; pendientes: Pendiente[]; conexiones: Conexion[] };

const copiar = (t: string) => navigator.clipboard?.writeText(t).then(() => toast('Copiada', 'ok'), () => toast('No se pudo copiar', 'err'));

export function AgentePersonal() {
  const [e, setE] = useState<Estado | null>(null);
  const [url, setUrl] = useState('');
  const [tunel, setTunel] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const projects = useProyectos();
  const load = () => api<Estado>('/api/externo').then((d) => { setE(d); setUrl((u) => u || d.url || ''); }).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  const guardar = (b: Record<string, unknown>) =>
    api<Estado>('/api/externo', { method: 'PATCH', body: b }).then((d) => { setE(d); return d; }).catch((err) => { toast(err.message, 'err'); return null; });
  // Si solo hay un asistente, se ve abierto.
  useEffect(() => { if (e && abierto === null && e.conexiones.length === 1) setAbierto(e.conexiones[0].client_id); }, [e?.conexiones.length]);

  if (!e) return null;
  const conector = e.url ? `${e.url}/mcp` : null;
  const estado = e.abierta ? 'Abierta' : e.activo ? 'Falta el túnel' : 'Cerrada';

  return (
    <>
      {e.pendientes.map((p) => (
        <div key={p.id} className="brake" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
          <Icon n="lock" size={15} />
          <span style={{ flex: '1 1 200px' }}><b>{p.cliente}</b> ({p.host}) quiere conectarse · código <b>{p.codigo}</b></span>
          <button className="btn go" onClick={async () => {
            const ok = await ask({ title: `¿Conectar ${p.cliente}?`, text: `Comprueba que la página que tienes abierta enseña el código ${p.codigo} y que la has abierto tú desde ${p.cliente}. Empezará sin proyectos: luego eliges en cuáles puede encargar.`, ok: 'Conectar' });
            if (ok) api<Estado>('/api/externo/decidir', { body: { id: p.id, aprobar: true } }).then((d) => { setE(d); setAbierto(p.client_id); }).catch((err) => toast(err.message, 'err'));
          }}>Aprobar</button>
          <button className="btn no" onClick={() => api<Estado>('/api/externo/decidir', { body: { id: p.id, aprobar: false } }).then(setE).catch((err) => toast(err.message, 'err'))}>Rechazar</button>
        </div>
      ))}

      <div className="limits">
        <div className="limit">
          <div style={{ minWidth: 0, flex: '1 1 170px' }}>
            <div className="lb">Puerta para asistentes <span className={'aj-pill' + (e.abierta ? ' ok' : '')}>{estado}</span></div>
            <div className="lh">{e.abierta && e.url ? <>Por el túnel <span className="aj-mono">{e.url.replace(/^https:\/\//, '')}</span></> : e.activo ? 'Pon la dirección pública de tu túnel para abrirla' : 'Nadie puede encargar nada desde fuera'}</div>
          </div>
          {conector && <button className="btn aj-copiar" onClick={() => copiar(conector)}><Icon n="link" size={14} />Copiar dirección del conector</button>}
          <button className={'switch' + (e.activo ? ' on' : '')} role="switch" aria-checked={e.activo} aria-label="Puerta para asistentes" onClick={() => guardar({ activo: !e.activo })}><i /></button>
        </div>
        <div className="limit">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="lb">Pedir plan antes de trabajar</div>
            <div className="lh">{e.plan ? 'Los encargos proponen un plan y lo apruebas aquí antes de que toquen nada' : 'Los encargos se ponen a trabajar en cuanto llegan'}</div>
          </div>
          <button className={'switch' + (e.plan ? ' on' : '')} role="switch" aria-checked={e.plan} aria-label="Pedir plan antes de trabajar" onClick={() => guardar({ plan: !e.plan })}><i /></button>
        </div>
        <button className="limit aj-plegable" onClick={() => setTunel(!tunel)} aria-expanded={tunel}>
          <Icon n={tunel ? 'down' : 'right'} size={13} /><span className="lb">Configurar túnel</span>
          {!tunel && <span className="lh" style={{ marginLeft: 'auto' }}>{e.url ? 'ngrok o Cloudflare' : 'Sin configurar'}</span>}
        </button>
        {tunel && <div className="limit" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div style={{ minWidth: 0, flex: '1 1 220px' }}>
            <div className="lb">Dirección pública del túnel</div>
            <div className="lh">La de ngrok (https://xxx.ngrok-free.dev) o Cloudflare, apuntando a 127.0.0.1:{e.puerto}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flex: '1 1 260px' }}>
            <input className="input" style={{ flex: 1 }} value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder="https://xxx.ngrok-free.dev"
              onKeyDown={(ev) => { if (ev.key === 'Enter') guardar({ url }).then((d) => d && toast('Dirección guardada', 'ok')); }} />
            <button className="btn" disabled={url.trim() === (e.url || '')} onClick={() => guardar({ url }).then((d) => d && toast('Dirección guardada', 'ok'))}>Guardar</button>
          </div>
          {conector && <div className="lh" style={{ flexBasis: '100%', wordBreak: 'break-all' }}>Pega en tu asistente, como conector MCP: <b>{conector}</b></div>}
        </div>}
      </div>

      <h2 className="aj-g">Asistentes</h2>
      <div className="limits">
        {e.conexiones.map((c) => {
          const open = abierto === c.client_id;
          const tiene = (id: string) => c.proyectos.includes(id);
          const poner = (ids: string[]) => guardar({ permisos: { client_id: c.client_id, proyectos: ids } });
          return <div key={c.client_id} className="aj-asis">
            <button className="limit aj-asis-h" onClick={() => setAbierto(open ? '' : c.client_id)} aria-expanded={open}>
              <span className="aj-av">{c.cliente.trim()[0]?.toUpperCase() || '?'}</span>
              <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                <div className="lb">{c.cliente} <span className="aj-pill ok">Conectado</span></div>
                <div className="lh">{c.host} · conectado {ago(c.desde)}{c.ultimo_uso ? ` · último uso ${ago(c.ultimo_uso)}` : ''}</div>
              </div>
              <span className="lh">{c.proyectos.length ? `${c.proyectos.length} de ${projects.length} proyectos` : 'Sin proyectos'}</span>
              <Icon n={open ? 'down' : 'right'} size={14} />
            </button>
            {open && <div className="aj-asis-b">
              <div className="lh" style={{ marginBottom: 8 }}>Proyectos en los que puede encargar trabajo</div>
              <div className="aj-chips">
                {projects.map((p) => (
                  <button key={p.id} className={'aj-chip' + (tiene(p.id) ? ' on' : '')} aria-pressed={tiene(p.id)}
                    onClick={() => poner(tiene(p.id) ? c.proyectos.filter((x) => x !== p.id) : [...c.proyectos, p.id])}>
                    {tiene(p.id) && <Icon n="check" size={12} />}{p.name}</button>
                ))}
                {!projects.length && <span className="t3" style={{ fontSize: 13 }}>Todavía no hay proyectos.</span>}
              </div>
              {!c.proyectos.length && <div className="lh" style={{ marginTop: 8, color: 'var(--att)' }}>Sin ningún proyecto no puede encargar nada: marca los que quieras.</div>}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
                <span className="lh" style={{ flex: 1 }}>{e.plan ? 'Primero propone un plan y lo apruebas tú.' : 'Se pone a trabajar con tus permisos de siempre, nunca en modo automático.'}</span>
                <button className="btn no" onClick={async () => {
                  if (await ask({ title: `¿Desconectar ${c.cliente}?`, text: 'Sus claves dejan de valer al momento. Para volver a usarlo tendrás que conectarlo y aprobarlo otra vez.', ok: 'Desconectar', danger: true }))
                    api<Estado>('/api/externo/revocar', { body: { client_id: c.client_id } }).then(setE).catch((err) => toast(err.message, 'err'));
                }}>Desconectar</button>
              </div>
            </div>}
          </div>;
        })}
        {!e.conexiones.length && <div className="limit"><div className="lh">Ningún asistente conectado. {conector ? 'Pega la dirección del conector en tu asistente para enlazarlo.' : 'Abre la puerta y configura el túnel para empezar.'}</div></div>}
        {conector && e.conexiones.length > 0 && <button className="limit aj-plegable" style={{ color: 'var(--work)' }} onClick={() => copiar(conector)}>
          <Icon n="plus" size={13} /><span className="lb">Conectar otro asistente</span><span className="lh" style={{ marginLeft: 'auto' }}>Copia la dirección y pégala en él</span></button>}
      </div>

      <div className="aj-nota">
        Privacidad: Orquesta no guarda nada de lo que llega por la puerta y solo contesta con estados y resúmenes cortos, sin código. Lo que contesta se queda en la nube de tu asistente, y el túnel (ngrok o Cloudflare) ve pasar el tráfico.
      </div>
    </>
  );
}
