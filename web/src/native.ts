// Puente con la app de escritorio (Tauri): notificaciones del sistema cuando la ventana no está a la vista.
const w = window as any;
export const isDesktopApp = () => !!(w.__TAURI__ || w.__TAURI_INTERNALS__);

let granted: boolean | null = null;
export async function nativeNotify(title: string, body: string) {
  if (!isDesktopApp() || (document.hasFocus() && document.visibilityState === 'visible')) return;
  try {
    const n = w.__TAURI__?.notification;
    if (n) {
      if (granted === null) granted = (await n.isPermissionGranted()) || (await n.requestPermission()) === 'granted';
      if (granted) n.sendNotification({ title, body });
      return;
    }
    await w.__TAURI_INTERNALS__?.invoke('plugin:notification|notify', { options: { title, body } });
  } catch { /* sin permiso o sin plugin */ }
}

/** Contador de sesiones que te esperan en el icono de la app (PWA, macOS; en Windows se ve en el título de la ventana). */
let lastBadge = -1;
export function setBadge(n: number) {
  if (n === lastBadge) return;
  lastBadge = n;
  // PWA instalada (iPhone con iOS 16.4+ y avisos activados, Chrome/Edge): globo con el número en el icono.
  const nav = navigator as any;
  if (nav.setAppBadge) (n ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch?.(() => {});
  if (!isDesktopApp()) return;
  try { w.__TAURI__?.window?.getCurrentWindow?.().setBadgeCount(n || undefined)?.catch?.(() => {}); } catch { /* no disponible */ }
}

/** Abre un enlace de internet fuera de Orquesta: en la app de escritorio, con el navegador del sistema; en el navegador, en otra pestaña. */
export async function abrirFuera(url: string) {
  if (isDesktopApp()) {
    try { await w.__TAURI_INTERNALS__.invoke('plugin:opener|open_url', { url }); return; } catch { /* app antigua sin permiso: se intenta como en el navegador */ }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Los servidores de la app de escritorio: viven en tu ordenador, que se conecta a cada uno directamente. null: navegador o app antigua. */
export type ServidorApp = { id: string; nombre: string; actual: boolean };
export async function servidoresApp(): Promise<ServidorApp[] | null> {
  try { return await (window as any).__TAURI_INTERNALS__.invoke('mis_servidores'); } catch { return null; }
}
/** Va a la pantalla de inicio de la app: a entrar en otro servidor, a añadir uno o a la lista. */
export const irAInicio = (o: { entrar?: string; nuevo?: boolean } = {}): Promise<unknown> => (window as any).__TAURI_INTERNALS__.invoke('ir_a_inicio', o);
