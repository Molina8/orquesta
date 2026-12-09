// Servidor activo: '' es el principal (el que sirve esta web); otro id habla con esa Orquesta a través de /srv/<id>.
const CLAVE = 'orq-servidor';
const ls = () => (typeof localStorage === 'undefined' ? null : localStorage);
export const servidorActual = () => ls()?.getItem(CLAVE) || '';

/** Ruta de una petición en el servidor `id`. La lista de servidores y los avisos push son siempre del principal. */
export function rutaEn(id: string, p: string): string {
  if (!id || /^\/api\/(servidores|push)(\/|$|\?)/.test(p)) return p;
  return /^\/(api\/|ws$|ws\?|pty$|pty\?)/.test(p) ? `/srv/${id}${p}` : p;
}
export const ruta = (p: string) => rutaEn(servidorActual(), p);
export const wsUrl = (p: string) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${ruta(p)}`;

/** Cambia de servidor: la app se recarga ya hablando con el otro. */
export function cambiarServidor(id: string) {
  if (id) ls()?.setItem(CLAVE, id); else ls()?.removeItem(CLAVE);
  location.hash = '#/';
  location.reload();
}
