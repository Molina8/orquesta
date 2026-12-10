// Agente personal: junta la puerta externa (puerta.ts), su inicio de sesión (oauth.ts) y la configuración de la app.
// La puerta se abre y se cierra en caliente al activarla o desactivarla en Servidor → Agente personal.
import type { Server } from 'node:http';
import net from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import type { DepsExterno } from './externo.ts';
import { AutorizacionExterna, type Pendiente } from './oauth.ts';
import { abrirPuerta, PUERTA_PORT, type OpcionesPuerta } from './puerta.ts';

export type CfgExterno = { activo?: boolean; url?: string | null; proyectos?: string[]; plan?: boolean; permisos?: Record<string, string[]> };

/** Proyectos en los que puede encargar un asistente: los suyos o, si aún no tiene lista propia, la común de antes. */
export function permitidosDe(c: CfgExterno, cliente?: string): string[] {
  return (cliente && c.permisos?.[cliente]) || c.proyectos || [];
}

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
      pendientes: oauth.pendientes(), conexiones: oauth.conexiones().map((x) => ({ ...x, proyectos: permitidosDe(c, x.client_id) })),
    };
  }

  const validarProyectos = (v: unknown) => {
    const ids = Array.isArray(v) ? v.map(String) : [];
    const existen = new Set(o.proyectos().map((x) => x.id));
    if (ids.some((id) => !existen.has(id))) throw new Error('Ese proyecto no existe.');
    return [...new Set(ids)];
  };
  const conPermisos = (f: (m: Record<string, string[]>) => void) => { const m = { ...(o.cfg().permisos || {}) }; f(m); o.guardar({ permisos: m }); };

  function guardar(b: { activo?: unknown; url?: unknown; proyectos?: unknown; plan?: unknown; permisos?: unknown }) {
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
    if (b.proyectos !== undefined) p.proyectos = validarProyectos(b.proyectos);
    if (b.permisos !== undefined) {
      // Los proyectos de un asistente: { client_id, proyectos }.
      const x = (b.permisos && typeof b.permisos === 'object' ? b.permisos : {}) as { client_id?: unknown; proyectos?: unknown };
      const cid = String(x.client_id ?? '');
      if (!oauth.conexiones().some((c) => c.client_id === cid)) throw new Error('Ese asistente no está conectado.');
      const ids = validarProyectos(x.proyectos);
      p.permisos = { ...(o.cfg().permisos || {}), [cid]: ids };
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
    decidir: (id: string, aprobar: boolean) => {
      const cid = oauth.pendientes().find((x) => x.id === id)?.client_id;
      oauth.decidir(id, aprobar);
      // Lo que llega de fuera puede venir manipulado: un asistente nuevo empieza sin proyectos y tú se los das.
      if (aprobar && cid && !o.cfg().permisos?.[cid]) conPermisos((m) => { m[cid] = []; });
      return vista();
    },
    revocar: (client_id: string) => { oauth.revocar(client_id); conPermisos((m) => { delete m[client_id]; }); return vista(); },
    cerrar: () => { srv?.close(); srv = null; },
  };
}
