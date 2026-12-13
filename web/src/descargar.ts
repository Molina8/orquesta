// Descargar un archivo desde el chat. En el móvil, con la app instalada, el atributo `download` no se respeta:
// el PDF se abre en un visor a pantalla completa del que no se puede salir. Allí se usa el menú «Compartir»
// del sistema (guardar en Archivos, mandar por WhatsApp…), y si no lo hay se pide al servidor como descarga.

/** La misma URL, pero el servidor la manda como descarga (Content-Disposition: attachment). */
export const urlDescarga = (u: string) => u.includes('/api/file?') ? u + '&dl=1' : u;

const tactil = () => matchMedia('(pointer: coarse)').matches;
const puedeCompartir = () => tactil() && typeof navigator.canShare === 'function';

// El menú de compartir solo se abre justo tras el toque; si hay que esperar a bajar el archivo, iOS lo rechaza.
// Por eso se prepara antes, al abrir el visor.
let preparado: { u: string; f?: File; p: Promise<File> } | null = null;
const bajar = async (u: string, nombre: string) => {
  const r = await fetch(u, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(String(r.status));
  const b = await r.blob();
  return new File([b], nombre, { type: b.type || 'application/octet-stream' });
};

export function prepararDescarga(u: string, nombre: string) {
  if (!puedeCompartir() || preparado?.u === u) return;
  const p = bajar(u, nombre);
  const actual = { u, p } as { u: string; f?: File; p: Promise<File> };
  preparado = actual;
  p.then((f) => { actual.f = f; }, () => { if (preparado === actual) preparado = null; });
}

/** Para el onClick de un enlace con href={urlDescarga(u)} y download. */
export async function descargar(e: { preventDefault(): void }, u: string, nombre: string) {
  if (!puedeCompartir()) return; // escritorio: descarga normal del enlace
  e.preventDefault();
  try {
    const f = preparado?.u === u && preparado.f ? preparado.f : await bajar(u, nombre);
    if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); return; }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return; // cerró el menú de compartir
  }
  const a = document.createElement('a');
  a.href = urlDescarga(u); a.download = nombre; a.click();
}
