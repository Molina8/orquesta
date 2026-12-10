// Clics en enlaces del chat. La app de escritorio no abre ventanas nuevas por su cuenta: lo de internet
// se manda al navegador del sistema, y una web local del servidor (localhost:puerto) se ve en la «Vista previa».
// Con Ctrl o Cmd pulsado, también la local va al navegador.
import { destinoEnlace } from './util';
import { abrirFuera } from './native';
import { setPrefs } from './store';

export const PREVIEW_KEY = 'orq-preview';
export const EVENTO_VISTA = 'orq-vista';

/** Pone `puerto` en la vista previa de la sesión y abre el panel. */
export function abrirEnVista(sesion: string, puerto: number) {
  const m = JSON.parse(localStorage.getItem(PREVIEW_KEY) || '{}'); m[sesion] = puerto;
  localStorage.setItem(PREVIEW_KEY, JSON.stringify(m));
  setPrefs({ panel: 'web' });
  dispatchEvent(new CustomEvent(EVENTO_VISTA, { detail: { sesion, puerto } }));
}

function alPulsar(e: MouseEvent) {
  if (e.defaultPrevented || (e.button !== 0 && e.button !== 1)) return;
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a || a.hasAttribute('download')) return;
  const d = destinoEnlace(a.getAttribute('href') || '');
  if (!d) return;
  e.preventDefault();
  const sesion = location.hash.match(/^#\/s\/([\w-]+)/)?.[1];
  if (d.tipo === 'vista' && sesion && !e.ctrlKey && !e.metaKey && e.button === 0) return abrirEnVista(sesion, d.puerto);
  abrirFuera(d.tipo === 'fuera' ? d.url : a.href);
}

export function instalarEnlaces() {
  document.addEventListener('click', alPulsar);
  document.addEventListener('auxclick', alPulsar); // botón central
}
