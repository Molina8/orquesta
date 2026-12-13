// Cabecera para que el navegador guarde el archivo en vez de abrirlo (en el móvil, abrir un PDF
// desde la app instalada lo deja en un visor sin salida).
import path from 'node:path';

export function cabeceraDescarga(file: string) {
  const nombre = path.basename(file).replace(/[\r\n]/g, '_');
  const ascii = nombre.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}
