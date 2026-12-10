// Agente personal (Meta Muse, Instinct…): la puerta por la que te encarga trabajo desde fuera.
// Aquí se activa, se pone la dirección pública del túnel, se eligen los proyectos permitidos,
// se aprueban las conexiones (la página pública solo enseña un código) y se revocan.
import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { api, toast, useStore } from '../store';
import { ago } from '../util';
import { ask } from './ui';

type Pendiente = { id: string; codigo: string; client_id: string; cliente: string; host: string; creada: number };
type Conexion = { client_id: string; cliente: string; host: string; desde: number; ultimo_uso: number | null };
type Estado = { activo: boolean; plan: boolean; url: string | null; proyectos: string[]; puerto: number; abierta: boolean; pendientes: Pendiente[]; conexiones: Conexion[] };

export function AgentePersonal() {
  const [e, setE] = useState<Estado | null>(null);
  const [url, setUrl] = useState('');
  const projects = useStore((s) => s.projects);
  const load = () => api<Estado>('/api/externo').then((d) => { setE(d); setUrl((u) => u || d.url || ''); }).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  const guardar = (b: Partial<{ activo: boolean; plan: boolean; url: string; proyectos: string[] }>) =>
    api<Estado>('/api/externo', { method: 'PATCH', body: b }).then((d) => { setE(d); return d; }).catch((err) => { toast(err.message, 'err'); return null; });

  if (!e) return null;
  const conector = e.url ? `${e.url}/mcp` : null;
  const permitido = (id: string) => e.proyectos.includes(id);

  return (
    <>
      <h2 className="sub-h" style={{ marginTop: 30, marginBottom: 4 }}>Agente personal</h2>
      <div className="t3" style={{ fontSize: 12.5, marginBottom: 8 }}>
        Deja que tu agente personal (Meta Muse, Instinct…) te encargue trabajo con un conector MCP. Los encargos se ponen a trabajar directamente, solo en los proyectos que permitas y con tus permisos de siempre (nunca en modo automático).
      </div>

      {e.pendientes.map((p) => (
        <div key={p.id} className="brake" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
          <Icon n="lock" size={15} />
          <span style={{ flex: '1 1 200px' }}><b>{p.cliente}</b> ({p.host}) quiere conectarse · código <b>{p.codigo}</b></span>
          <button className="btn go" onClick={async () => {
            const ok = await ask({ title: `¿Conectar ${p.cliente}?`, text: `Comprueba que la página que tienes abierta enseña el código ${p.codigo} y que la has abierto tú desde ${p.cliente}. Podrá encargar trabajo en los proyectos permitidos.`, ok: 'Conectar' });
            if (ok) api<Estado>('/api/externo/decidir', { body: { id: p.id, aprobar: true } }).then(setE).catch((err) => toast(err.message, 'err'));
          }}>Aprobar</button>
          <button className="btn no" onClick={() => api<Estado>('/api/externo/decidir', { body: { id: p.id, aprobar: false } }).then(setE).catch((err) => toast(err.message, 'err'))}>Rechazar</button>
        </div>
      ))}

      <div className="limits">
        <div className="limit">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="lb">Puerta para el agente personal</div>
            <div className="lh">{e.abierta ? `Abierta en 127.0.0.1:${e.puerto}: solo la alcanza tu túnel` : e.activo ? 'Activada, pero falta la dirección pública' : 'Cerrada: nadie puede encargar nada desde fuera'}</div>
          </div>
          <button className={'switch' + (e.activo ? ' on' : '')} role="switch" aria-checked={e.activo} aria-label="Puerta para el agente personal"
            onClick={() => guardar({ activo: !e.activo })}><i /></button>
        </div>

        <div className="limit">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="lb">Pedir plan antes de trabajar</div>
            <div className="lh">{e.plan ? 'Los encargos proponen un plan y lo apruebas aquí antes de que toquen nada' : 'Los encargos se ponen a trabajar en cuanto llegan'}</div>
          </div>
          <button className={'switch' + (e.plan ? ' on' : '')} role="switch" aria-checked={e.plan} aria-label="Pedir plan antes de trabajar" onClick={() => guardar({ plan: !e.plan })}><i /></button>
        </div>

        <div className="limit" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div style={{ minWidth: 0, flex: '1 1 220px' }}>
            <div className="lb">Dirección pública del túnel</div>
            <div className="lh">La de ngrok (https://xxx.ngrok-free.dev) o Cloudflare, apuntando a 127.0.0.1:{e.puerto}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flex: '1 1 260px' }}>
            <input className="input" style={{ flex: 1 }} value={url} onChange={(ev) => setUrl(ev.target.value)} placeholder="https://xxx.ngrok-free.dev"
              onKeyDown={(ev) => { if (ev.key === 'Enter') guardar({ url }).then((d) => d && toast('Dirección guardada', 'ok')); }} />
            <button className="btn" disabled={url.trim() === (e.url || '')} onClick={() => guardar({ url }).then((d) => d && toast('Dirección guardada', 'ok'))}>Guardar</button>
          </div>
        </div>

        {conector && (
          <div className="limit">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="lb">Dirección del conector</div>
              <div className="lh" style={{ wordBreak: 'break-all' }}>Pégala como conector MCP en tu agente: <b>{conector}</b></div>
            </div>
            <button className="btn" onClick={() => navigator.clipboard?.writeText(conector).then(() => toast('Copiada', 'ok'), () => toast('No se pudo copiar', 'err'))}>Copiar</button>
          </div>
        )}
      </div>

      <h2 className="sub-h" style={{ marginTop: 20, marginBottom: 4, fontSize: 14 }}>Proyectos permitidos</h2>
      <div className="limits">
        {projects.map((p) => (
          <div key={p.id} className="limit">
            <div style={{ minWidth: 0, flex: 1 }}><div className="lb">{p.name}</div></div>
            <button className={'switch' + (permitido(p.id) ? ' on' : '')} role="switch" aria-checked={permitido(p.id)} aria-label={`Permitir ${p.name}`}
              onClick={() => guardar({ proyectos: permitido(p.id) ? e.proyectos.filter((x) => x !== p.id) : [...e.proyectos, p.id] })}><i /></button>
          </div>
        ))}
        {!projects.length && <div className="t3" style={{ fontSize: 13, padding: 8 }}>Todavía no hay proyectos.</div>}
      </div>

      <h2 className="sub-h" style={{ marginTop: 20, marginBottom: 4, fontSize: 14 }}>Conexiones</h2>
      <div className="usage-list">
        {e.conexiones.map((c) => (
          <div key={c.client_id} className="ul-row">
            <span className="ul-name">{c.cliente}<small>{c.host} · conectado {ago(c.desde)}{c.ultimo_uso ? ` · último uso ${ago(c.ultimo_uso)}` : ''}</small></span>
            <button className="btn no" onClick={async () => {
              if (await ask({ title: `¿Desconectar ${c.cliente}?`, text: 'Sus claves dejan de valer al momento. Para volver a usarlo tendrás que conectarlo y aprobarlo otra vez.', ok: 'Desconectar', danger: true }))
                api<Estado>('/api/externo/revocar', { body: { client_id: c.client_id } }).then(setE).catch((err) => toast(err.message, 'err'));
            }}>Desconectar</button>
          </div>
        ))}
        {!e.conexiones.length && <div className="t3" style={{ fontSize: 13, padding: 8 }}>Ningún agente conectado.</div>}
      </div>

      <div className="t3" style={{ fontSize: 12.5, marginTop: 8 }}>
        Privacidad: Orquesta no guarda nada de lo que llega por la puerta y solo contesta con estados y resúmenes cortos, sin código. Lo que contesta se queda en la nube de tu agente, y el túnel (ngrok o Cloudflare) ve pasar el tráfico.
      </div>
    </>
  );
}
