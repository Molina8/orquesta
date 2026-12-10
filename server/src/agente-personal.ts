// Agente personal: junta la puerta externa (puerta.ts), su inicio de sesión (oauth.ts) y la configuración de la app.
// La puerta se abre y se cierra en caliente al activarla o desactivarla en Servidor → Agente personal.
import type { Server } from 'node:http';
import net from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import type { DepsExterno } from './externo.ts';
import { AutorizacionExterna, type Pendiente } from './oauth.ts';
import { abrirPuerta, PUERTA_PORT, type OpcionesPuerta } from './puerta.ts';

export type CfgExterno = { activo?: boolean; url?: string | null; proyectos?: string[]; plan?: boolean };

export function crearAgentePersonal(o: {
  db: DatabaseSync;
  cfg: () => CfgExterno;
  guardar: (p: CfgExterno) => void;
  avisar: (p: Pendiente) => void;
  proyectos: () => { id: string; name: string; path: string }[];
  deps: DepsExterno;
  abrir?: (op: OpcionesPuerta) => Pick<Server, 'close'>;
}) {
  const oauth = new AutorizacionExterna({ db: o.db, base: () => o.cfg().url || null, avisar: o.avisar });
  const abrir = o.abrir || ((op: OpcionesPuerta) => abrirPuerta(op));
  let srv: Pick<Server, 'close'> | null = null;

  /** Abre o cierra la puerta según la configuración. Sin dirección pública no se abre (OAuth la necesita). */
  function sincronizar() {
    const c = o.cfg();
    const debe = !!c.activo && !!c.url;
    if (debe && !srv) srv = abrir({ deps: o.deps, oauth });
    if (!debe && srv) { srv.close(); srv = null; }
  }

  function vista() {
    const c = o.cfg();
    return {
      activo: !!c.activo, plan: !!c.plan, url: c.url || null, proyectos: c.proyectos || [], puerto: PUERTA_PORT, abierta: !!srv,
      pendientes: oauth.pendientes(), conexiones: oauth.conexiones(),
    };
  }

  function guardar(b: { activo?: unknown; url?: unknown; proyectos?: unknown; plan?: unknown }) {
    const p: CfgExterno = {};
    if (b.plan !== undefined) p.plan = !!b.plan;
    if (b.url !== undefined) {
      const u = String(b.url ?? '').trim();
      if (!u) p.url = null;
      else {
        let x: URL;
        try { x = new URL(u); } catch { throw new Error('Esa dirección no es válida: pega la de tu túnel, p. ej. https://xxx.ngrok-free.dev'); }
        if (x.protocol !== 'https:' || x.username || x.password || x.search || x.hash || (x.pathname !== '/' && x.pathname !== '') || net.isIP(x.hostname.replace(/^\[|\]$/g, '')) || !x.hostname.includes('.')) {
          throw new Error('La dirección pública tiene que ser https, con nombre de dominio y sin ruta (p. ej. https://xxx.ngrok-free.dev)');
        }
        p.url = x.origin;
      }
    }
    if (b.proyectos !== undefined) {
      const ids = Array.isArray(b.proyectos) ? b.proyectos.map(String) : [];
      const existen = new Set(o.proyectos().map((x) => x.id));
      if (ids.some((id) => !existen.has(id))) throw new Error('Ese proyecto no existe.');
      p.proyectos = [...new Set(ids)];
    }
    if (b.activo !== undefined) {
      p.activo = !!b.activo;
      const url = p.url !== undefined ? p.url : o.cfg().url;
      if (p.activo && !url) throw new Error('Pon antes la dirección pública de tu túnel (ngrok o Cloudflare).');
    }
    o.guardar(p);
    sincronizar();
    return vista();
  }

  return {
    oauth, sincronizar, vista, guardar,
    decidir: (id: string, aprobar: boolean) => { oauth.decidir(id, aprobar); return vista(); },
    revocar: (client_id: string) => { oauth.revocar(client_id); return vista(); },
    cerrar: () => { srv?.close(); srv = null; },
  };
}
